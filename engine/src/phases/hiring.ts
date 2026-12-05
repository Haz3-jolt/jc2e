// III. Hiring (rules p14-16, plus p17 Vacant Offices, p18 China, p26 Governor General).
//
// Offices are hired in ascending card-back order among offices that are in play and vacant. Each office has a hirer
// and a candidate pool (see candidatesFor). Promotions vacate the candidate's old office (hired later in the same phase
// when its turn comes) and carry its fatigue over. Nepotism needs the consent of every OTHER player with a candidate
// in the pool. The Chairman is elected by shares (hiring_vote, fallback hiring_fallback).
//
// State lives in s.ext.hiring = { cur: Hire | null, skipped: OfficeId[] } so the same machinery serves both the
// Hiring phase and an immediate hire (beginHire / hireActive, used when the China office is created mid-turn).
import { OFFICE_DEFS, REGION_DEFS } from '../data/index.js'
import { Game, assert, illegal } from '../game.js'
import { appoint, ensurePiece, officeName, sharesOf, totalShares, vacantOffices } from '../mech/basic.js'
import type { PendingHandler, PhaseModule } from '../protocol.js'
import type { Action, GameState, OfficeId, PlayerId, Presidency } from '../types.js'
import { PRESIDENCIES } from '../types.js'
import { nepotismWaived } from './contracts.js'
import { finishPhase } from './flow.js'
import { openFavorWindow } from '../crown/favors.js'
import { crownHirePicked, crownNepotismAnswered, crownNepotismDone, crownVoteCast, nepotismMustConsent } from '../crown/early_hiring.js'

// ───────────────────────────── types ─────────────────────────────
export type Candidate =
  | { kind: 'office'; office: OfficeId; owner: PlayerId }
  | { kind: 'writer'; presidency: Presidency; owner: PlayerId }
  | { kind: 'officer'; presidency: Presidency; owner: PlayerId; exhausted: boolean }
  | { kind: 'oit'; owner: PlayerId }
  | { kind: 'commander'; presidency: Presidency; owner: PlayerId }

interface Hire {
  office: OfficeId
  immediate: boolean
  stage: 'init' | 'pick' | 'consent' | 'vote' | 'fallback'
  /** a consenter refused: the hirer's own family members are barred for this office */
  refused: boolean
  consented: PlayerId[]
  queue: PlayerId[]
  pick: Candidate | null
  /** chairman election */
  voters: PlayerId[]
  vi: number
  tally: Record<string, number>
  required: number
  chooser: PlayerId | null
}
interface HState {
  cur: Hire | null
  skipped: OfficeId[]
}
function hs(g: Game): HState {
  if (!g.s.ext.hiring) g.s.ext.hiring = { cur: null, skipped: [] } satisfies HState
  return g.s.ext.hiring as HState
}
const key = (c: Candidate): string => JSON.stringify([c.kind, (c as { office?: string }).office ?? '', (c as { presidency?: string }).presidency ?? '', c.owner, (c as { exhausted?: boolean }).exhausted ?? false])
const P = (p: PlayerId) => `Player ${p}`

// ───────────────────────────── pools ─────────────────────────────
function govPresidency(s: GameState, office: OfficeId): Presidency | null {
  const r = OFFICE_DEFS[office].region
  if (!r) return null
  return REGION_DEFS[r].homePresidency ?? s.regions[r].presidency
}
function writersOf(s: GameState, pres: Presidency): Candidate[] {
  const seen = new Set<number>()
  const out: Candidate[] = []
  for (const w of s.writers[pres]) if (!seen.has(w)) (seen.add(w), out.push({ kind: 'writer', presidency: pres, owner: w }))
  return out
}
function officersOf(s: GameState, pres: Presidency): Candidate[] {
  const seen = new Set<string>()
  const out: Candidate[] = []
  for (const pc of s.armies[pres].pieces) {
    if (pc.kind !== 'officer') continue
    const k = `${pc.owner}/${pc.exhausted}`
    if (!seen.has(k)) (seen.add(k), out.push({ kind: 'officer', presidency: pres, owner: pc.owner, exhausted: pc.exhausted }))
  }
  return out
}
function allWriters(s: GameState): Candidate[] {
  return PRESIDENCIES.flatMap((p) => writersOf(s, p))
}
/** Holders of offices in play, optionally excluding some kinds. */
function officeholders(s: GameState, exclude: (o: OfficeId) => boolean): Candidate[] {
  const out: Candidate[] = []
  for (const o of Object.keys(s.offices) as OfficeId[]) {
    const st = s.offices[o]
    if (!st.inPlay || st.holder === null || exclude(o)) continue
    out.push({ kind: 'office', office: o, owner: st.holder })
  }
  return out
}
function dedupe(cs: Candidate[]): Candidate[] {
  const seen = new Set<string>()
  return cs.filter((c) => !seen.has(key(c)) && (seen.add(key(c)), true))
}

/** Who hires `office` (null = the hiring office is vacant / does not exist => skip). */
export function hirerOf(s: GameState, office: OfficeId): PlayerId | null {
  const def = OFFICE_DEFS[office]
  switch (def.kind) {
    case 'chairman':
      return s.formerChairman
    case 'director':
    case 'governor_general':
    case 'manager_shipping':
    case 'military_affairs':
    case 'superintendent':
      return s.offices.chairman.holder
    case 'president':
      return s.offices.governor_general.inPlay ? s.offices.governor_general.holder : s.offices.director_of_trade.holder
    case 'governor': {
      const pres = govPresidency(s, office)
      return pres ? s.offices[`president_${pres}` as OfficeId].holder : null
    }
  }
}
/** The candidate pool for `office` (not including the Chairman election). */
export function candidatesFor(s: GameState, office: OfficeId): Candidate[] {
  const def = OFFICE_DEFS[office]
  switch (def.kind) {
    case 'chairman':
      return []
    case 'director':
    case 'governor_general': {
      const holders = officeholders(s, (o) => o === 'chairman' || OFFICE_DEFS[o].kind === 'governor' || o === office)
      return holders.length ? holders : allWriters(s)
    }
    case 'manager_shipping':
    case 'superintendent':
      return dedupe(allWriters(s))
    case 'military_affairs': {
      const cmd: Candidate[] = []
      for (const pr of PRESIDENCIES) {
        const c = s.armies[pr].commander
        if (c !== null) cmd.push({ kind: 'commander', presidency: pr, owner: c })
      }
      if (cmd.length) return cmd
      const off = dedupe(PRESIDENCIES.flatMap((pr) => officersOf(s, pr)))
      if (off.length) return off
      return dedupe([...s.officersInTraining].map((o) => ({ kind: 'oit', owner: o }) as Candidate))
    }
    case 'president': {
      const pres = def.presidency!
      const govs = officeholders(s, (o) => OFFICE_DEFS[o].kind !== 'governor' || govPresidency(s, o) !== pres)
      return [...writersOf(s, pres), ...govs]
    }
    case 'governor': {
      const pres = govPresidency(s, office)
      if (!pres) return []
      return [...writersOf(s, pres), ...officersOf(s, pres)]
    }
  }
}

/** Players other than the hirer who own a candidate (they must consent to nepotism). */
function consenters(s: GameState, hirer: PlayerId, pool: Candidate[]): PlayerId[] {
  return [...new Set(pool.map((c) => c.owner).filter((o) => o !== hirer))].sort((a, b) => a - b)
}
function availableCandidates(g: Game, h: Hire): Candidate[] {
  const hirer = hirerOf(g.s, h.office)
  const pool = candidatesFor(g.s, h.office)
  if (hirer === null) return []
  return h.refused ? pool.filter((c) => c.owner !== hirer) : pool
}

// ───────────────────────────── installing ─────────────────────────────
function describe(c: Candidate): string {
  switch (c.kind) {
    case 'office':
      return `${P(c.owner)}'s ${officeName(c.office)}`
    case 'writer':
      return `${P(c.owner)}'s writer (${c.presidency})`
    case 'officer':
      return `${P(c.owner)}'s officer (${c.presidency})`
    case 'oit':
      return `${P(c.owner)}'s officer-in-training`
    case 'commander':
      return `${P(c.owner)}'s Commander (${c.presidency})`
  }
}
function removeCandidate(g: Game, c: Candidate): number {
  const s = g.s
  let fatigue = 0
  switch (c.kind) {
    case 'office': {
      const from = s.offices[c.office]
      assert(from.holder === c.owner, 'candidate no longer holds that office')
      fatigue = from.fatigue
      from.holder = null
      from.fatigue = 0
      break
    }
    case 'writer': {
      const i = s.writers[c.presidency].indexOf(c.owner)
      assert(i >= 0, 'writer not found')
      s.writers[c.presidency].splice(i, 1)
      break
    }
    case 'officer': {
      const i = s.armies[c.presidency].pieces.findIndex((p) => p.kind === 'officer' && p.owner === c.owner && p.exhausted === c.exhausted)
      assert(i >= 0, 'officer not found')
      s.armies[c.presidency].pieces.splice(i, 1)
      break
    }
    case 'oit': {
      const i = s.officersInTraining.indexOf(c.owner)
      assert(i >= 0, 'officer-in-training not found')
      s.officersInTraining.splice(i, 1)
      break
    }
    case 'commander':
      assert(s.armies[c.presidency].commander === c.owner, 'commander not found')
      s.armies[c.presidency].commander = null
      break
  }
  return fatigue
}
function install(g: Game, h: Hire, c: Candidate): void {
  const fatigue = removeCandidate(g, c)
  appoint(g, h.office, c.owner)
  g.s.offices[h.office].fatigue += fatigue
  g.log(`${officeName(h.office)} hired: ${describe(c)}${fatigue ? ` (fatigue ${fatigue} carried over)` : ''}`, { office: h.office, candidate: c })
  endHire(g, h, false)
}
function endHire(g: Game, h: Hire, skip: boolean): void {
  const st = hs(g)
  if (skip && !h.immediate) st.skipped.push(h.office)
  st.cur = null
}
function skipOffice(g: Game, h: Hire, why: string): void {
  g.log(`${officeName(h.office)} stays vacant: ${why}`)
  endHire(g, h, true)
}

// ───────────────────────────── chairman election ─────────────────────────────
function electChairman(g: Game, h: Hire, winner: PlayerId, how: string): void {
  const s = g.s
  const i = s.court.indexOf(winner)
  assert(i >= 0, 'the new Chairman needs a Company share')
  s.court.splice(i, 1)
  // Prefer moving a share created this turn (immature): the Chairman slot piece cannot be traded/invested anyway.
  const im = s.immatureShares.indexOf(winner)
  if (im >= 0) s.immatureShares.splice(im, 1)
  appoint(g, 'chairman', winner)
  g.log(`${P(winner)} becomes Chairman (${how})`)
  endHire(g, h, false)
}
function initElection(g: Game, h: Hire): void {
  const s = g.s
  const total = totalShares(s)
  const former = s.formerChairman
  if (total === 0) {
    if (former !== null && ensurePiece(g, former)) {
      appoint(g, 'chairman', former)
      g.log(`Empty Court: former Chairman ${P(former)} becomes Chairman automatically`)
      endHire(g, h, false)
    } else skipOffice(g, h, 'empty Court and no former Chairman able to place a piece')
    return
  }
  const holders = g.players.filter((p) => sharesOf(s, p.id) > 0).map((p) => p.id)
  if (holders.length === 1) {
    // only one possible Chairman: nothing to decide
    electChairman(g, h, holders[0]!, 'only Company share-holder')
    return
  }
  h.required = Math.floor(total / 2) + 1
  h.chooser = former ?? [...holders].sort((a, b) => sharesOf(s, b) - sharesOf(s, a) || a - b)[0]!
  h.voters = g.clockwise(h.chooser).filter((p) => holders.includes(p))
  h.vi = 0
  h.tally = {}
  h.stage = 'vote'
  g.log(`Chairman election: ${P(h.chooser)} declares ${h.required} of ${total} shares are needed`)
}

/** Players who hold a Company share RIGHT NOW (trades are legal at any time, so h.voters is only the starting roster). */
function currentHolders(g: Game, h: Hire): PlayerId[] {
  const order = h.chooser !== null ? g.clockwise(h.chooser) : g.players.map((p) => p.id)
  return order.filter((p) => sharesOf(g.s, p) > 0)
}

// ───────────────────────────── driver ─────────────────────────────
function newHire(office: OfficeId, immediate: boolean): Hire {
  return { office, immediate, stage: 'init', refused: false, consented: [], queue: [], pick: null, voters: [], vi: 0, tally: {}, required: 0, chooser: null }
}
function needsConsent(g: Game, h: Hire, c: Candidate): PlayerId[] {
  const hirer = hirerOf(g.s, h.office)
  if (hirer === null || c.owner !== hirer) return []
  return consenters(g.s, hirer, candidatesFor(g.s, h.office)).filter((p) => !nepotismWaived(g, hirer, hirer, p))
}

/** Advance the current hire until it ends or a decision is pending. */
function drive(g: Game): void {
  const st = hs(g)
  for (let guard = 0; st.cur && !g.s.pending; guard++) {
    if (guard > 1000) throw new Error('hiring: drive did not settle')
    const h = st.cur
    if (h.stage === 'init') {
      if (g.s.offices[h.office].holder !== null || !g.s.offices[h.office].inPlay) {
        endHire(g, h, true)
        continue
      }
      if (h.office === 'chairman') {
        initElection(g, h)
        continue
      }
      const hirer = hirerOf(g.s, h.office)
      if (hirer === null) {
        skipOffice(g, h, 'the hiring office is vacant')
        continue
      }
      if (candidatesFor(g.s, h.office).length === 0) {
        skipOffice(g, h, 'no eligible candidates')
        continue
      }
      h.stage = 'pick'
      continue
    }
    if (h.stage === 'pick') {
      const hirer = hirerOf(g.s, h.office)!
      const cands = availableCandidates(g, h)
      if (cands.length === 1 && needsConsent(g, h, cands[0]!).length === 0) {
        install(g, h, cands[0]!)
        continue
      }
      g.pend('hiring_pick', hirer, `${P(hirer)}: hire the ${officeName(h.office)}`, { office: h.office, candidates: cands })
      return
    }
    if (h.stage === 'consent') {
      const hirer = hirerOf(g.s, h.office)!
      // a "Consent to Nepotism" promise called in after the proposal waives that guarantor's consent
      h.queue = h.queue.filter((p) => !nepotismWaived(g, hirer, hirer, p))
      if (h.queue.length === 0) {
        crownNepotismDone(g, hirer, h.consented) // two-player Crown favor: unanimous consent
        install(g, h, h.pick!)
        continue
      }
      g.pend('hiring_consent', h.queue[0]!, `${P(h.queue[0]!)}: do you consent to ${P(hirer)} hiring their own ${describe(h.pick!)} as ${officeName(h.office)}?`, {
        office: h.office,
        hirer,
        candidate: h.pick,
      })
      return
    }
    if (h.stage === 'vote') {
      // skip voters who no longer hold a share (traded away mid-election)
      while (h.vi < h.voters.length && sharesOf(g.s, h.voters[h.vi]!) === 0) h.vi++
      if (h.vi >= h.voters.length) {
        h.stage = 'fallback'
        g.log('Chairman election: no candidate obtained the necessary support')
        continue
      }
      const v = h.voters[h.vi]!
      g.pend('hiring_vote', v, `${P(v)}: support a candidate for Chairman (${h.required} shares needed)`, {
        office: 'chairman',
        required: h.required,
        tally: h.tally,
        shares: sharesOf(g.s, v),
        candidates: currentHolders(g, h),
      })
      return
    }
    if (h.stage === 'fallback') {
      g.pend('hiring_fallback', h.chooser, `${P(h.chooser!)}: as former Chairman, pick any player with a Company share as the new Chairman`, {
        office: 'chairman',
        candidates: currentHolders(g, h),
      })
      return
    }
  }
}

/** Start an immediate hire of `office` (rules p18: the China office is hired at once). */
export function beginHire(g: Game, office: OfficeId): void {
  const st = hs(g)
  assert(!st.cur, 'a hire is already in progress')
  st.cur = newHire(office, true)
  drive(g)
}
export function hireActive(g: Game): boolean {
  return !!(g.s.ext.hiring as HState | undefined)?.cur
}

// ───────────────────────────── handlers ─────────────────────────────
const cur = (g: Game, kind: string): Hire => {
  const h = hs(g).cur
  if (!h) illegal(`no hire in progress for ${kind}`)
  return h
}

const handlers: Record<string, PendingHandler> = {
  hiring_pick: {
    options(g, p) {
      const h = cur(g, 'pick')
      return availableCandidates(g, h).map((c) => ({ type: 'hiring_pick', player: p.player!, candidate: c }))
    },
    apply(g, p, a) {
      const h = cur(g, 'pick')
      assert(a.type === 'hiring_pick' && a.candidate, 'expected hiring_pick with a candidate')
      const raw = a.candidate as Candidate
      const c = availableCandidates(g, h).find((x) => key(x) === key(raw))
      assert(c, 'that candidate is not available')
      crownHirePicked(g, p.player!, c, availableCandidates(g, h)) // Crown favor: +1 for hiring a Crown family member over a non-Crown one
      const need = needsConsent(g, h, c).filter((x) => !h.consented.includes(x))
      if (need.length === 0) {
        install(g, h, c)
      } else {
        h.pick = c
        h.queue = need
        h.stage = 'consent'
        g.log(`${P(p.player!)} proposes their own ${describe(c)} as ${officeName(h.office)}: consent needed from ${need.map(P).join(', ')}`)
      }
      drive(g)
    },
  },
  hiring_consent: {
    options(g, p) {
      return [
        { type: 'hiring_consent', player: p.player!, consent: true },
        ...(nepotismMustConsent(g.s, (p.data as { hirer: PlayerId }).hirer) ? [] : [{ type: 'hiring_consent', player: p.player!, consent: false }]),
      ]
    },
    apply(g, p, a) {
      const h = cur(g, 'consent')
      assert(a.type === 'hiring_consent' && typeof a.consent === 'boolean', 'expected hiring_consent true/false')
      const who = p.player!
      assert(h.queue[0] === who, 'not your consent to give')
      crownNepotismAnswered(g, who, (p.data as { hirer: PlayerId }).hirer, a.consent) // Crown favor: mandatory / optional consent for +2
      h.queue.shift()
      if (a.consent) {
        h.consented.push(who)
        g.log(`${P(who)} consents to nepotism`)
      } else {
        g.log(`${P(who)} refuses consent: ${officeName(h.office)} must be filled by someone else`)
        h.refused = true
        h.pick = null
        h.queue = []
        h.stage = 'pick'
      }
      drive(g)
    },
  },
  hiring_vote: {
    options(g, p) {
      const h = cur(g, 'vote')
      const out: Action[] = currentHolders(g, h).map((c) => ({ type: 'hiring_vote', player: p.player!, candidate: c }))
      out.push({ type: 'hiring_vote', player: p.player!, candidate: null })
      return out
    },
    apply(g, p, a) {
      const h = cur(g, 'vote')
      assert(a.type === 'hiring_vote', 'expected hiring_vote')
      const who = p.player!
      h.vi++
      if (a.candidate === null || a.candidate === undefined) {
        g.log(`${P(who)} supports nobody for Chairman`)
      } else {
        assert(Number.isInteger(a.candidate) && currentHolders(g, h).includes(a.candidate), 'candidate must be a player with a Company share')
        const n = sharesOf(g.s, who)
        crownVoteCast(g, who, a.candidate) // Crown favor: +3 (+6 under Deregulation) for electing the Crown with a majority
        h.tally[a.candidate] = (h.tally[a.candidate] ?? 0) + n
        g.log(`${P(who)} (${n} share${n > 1 ? 's' : ''}) supports ${P(a.candidate)} for Chairman`)
        if (h.tally[a.candidate]! >= h.required) {
          electChairman(g, h, a.candidate, `${h.tally[a.candidate]} of ${totalShares(g.s)} shares`)
        }
      }
      drive(g)
    },
  },
  hiring_fallback: {
    options(g, p) {
      const h = cur(g, 'fallback')
      return currentHolders(g, h).map((c) => ({ type: 'hiring_fallback', player: p.player!, candidate: c }))
    },
    apply(g, _p, a) {
      const h = cur(g, 'fallback')
      assert(a.type === 'hiring_fallback' && Number.isInteger(a.candidate) && currentHolders(g, h).includes(a.candidate), 'pick a player with a Company share')
      electChairman(g, h, a.candidate, 'chosen by the former Chairman')
      drive(g)
    },
  },
}

const module: PhaseModule = {
  phase: 'hiring',
  advance(g) {
    const s = g.s
    const st = hs(g)
    if (s.step === 'start') {
      if (openFavorWindow(g, 'hiring_start')) return // Crown favors: "once the New Company Shares step is complete (and not before)"
      st.cur = null
      st.skipped = []
      g.step('run')
      return
    }
    if (st.cur) {
      drive(g)
      return
    }
    const next = vacantOffices(s).find((o) => !st.skipped.includes(o))
    if (!next) {
      st.skipped = []
      finishPhase(g)
      return
    }
    st.cur = newHire(next, false)
    drive(g)
  },
  handlers,
}
export default module
