// Crown Handbook p3 "Hiring": favors for shares, Chairman election (incl. Deregulation variants), hiring when you are hiring / when the Crown is hiring,
// Director of Trade / Governor General selection, candidate priority, nepotism favors.
//
// Interpretation (recorded in NOTES/crown.md):
//  * Chairman election: the Crown votes all its shares for itself when it holds the majority (or an equality and is the former Chairman); otherwise it supports
//    nobody unless a favor (bribe / persuade) names a player. As former Chairman (hiring_fallback) it picks itself under the same condition, else the favored
//    player, else a free choice of the soloist / Button holder.
//  * "+3 (+6 Deregulation)": a human with the majority (or equality and former Chairman) who votes for the Crown gets the cubes when casting that vote.
//  * Crown hiring: its own family first, then writers > officers (incl. Commanders / officers-in-training) > Governors, ties by the AI card (Presidency
//    priority; region priority for Governors); Director of Trade / Governor General: first eligible officeholder along the ribbon from the Chairman in the AI
//    card's direction.
//  * Nepotism the Crown is asked to consent to is refused unless the -2 favor was bought. Nepotism the soloist is asked to consent to for the Crown: mandatory
//    (+2) while the Crown holds >= 2 cubes, else optional (+2). Two-player: each human who is a candidate-owner and both consent unanimously: +1 each.
import { OFFICE_DEFS, OPERATION_ORDER } from '../data/index.js'
import { climateRow } from '../data/crown.js'
import { Game, assert } from '../game.js'
import { availablePieces, matureTradableShares, sharesOf, totalShares } from '../mech/basic.js'
import { receiveBlocked } from '../phases/cards_prestige.js'
import { NEGOTIATION } from '../phases/negotiation.js'
import type { Candidate } from '../phases/hiring.js'
import type { Action, GameState, PlayerId } from '../types.js'
import { crownRegionOf } from './early_util.js'
import { tiePresidency, tieRegion, walkDirection } from './choose.js'
import { registerFavors, setMod, type FavorCtx } from './favors.js'
import { freeChoice, registerCrownPolicy, type CrownCtx } from './registry.js'
import { crownCubes, crownOf, gainCubes, humanSeats, isSolo, isTwoPlayer } from './state.js'

const seatOf = (s: GameState): PlayerId => crownOf(s).seat
export const crownMajority = (s: GameState): boolean => sharesOf(s, seatOf(s)) * 2 > totalShares(s)
/** "If the Crown has majority of shares (or an equality and is former Chairman)": it elects itself. */
export const crownElectsSelf = (s: GameState): boolean => {
  const n = sharesOf(s, seatOf(s)) * 2
  return n > totalShares(s) || (n === totalShares(s) && n > 0 && s.formerChairman === seatOf(s))
}
/** A human with the Chairman majority (or an equality and former Chairman). */
const humanDominant = (s: GameState, p: PlayerId): boolean => {
  const n = sharesOf(s, p) * 2
  return n > totalShares(s) || (n === totalShares(s) && n > 0 && s.formerChairman === p)
}

// ───────────────────────────── hooks called from phases/hiring.ts ─────────────────────────────
/** Human `hirer` chose `chosen`: hiring a Crown family member over any non-Crown family member gives +1 cube. */
export function crownHirePicked(g: Game, hirer: PlayerId, chosen: Candidate, pool: readonly Candidate[]): void {
  const s = g.s
  if (!s.crown || s.players[hirer]!.isCrown || chosen.owner !== seatOf(s)) return
  if (pool.some((c) => c.owner !== seatOf(s))) gainCubes(g, hirer, 1)
}
/** Which answers the human `who` may give when the Crown (`hirer`) asks for consent to nepotism: [true] when it is mandatory. */
export function nepotismMustConsent(s: GameState, hirer: PlayerId): boolean {
  return !!s.crown && hirer === seatOf(s) && isSolo(s) && crownCubes(s) >= 2
}
/** `who` answered the Crown's nepotism consent question. */
export function crownNepotismAnswered(g: Game, who: PlayerId, hirer: PlayerId, consent: boolean): void {
  const s = g.s
  if (!s.crown || hirer !== seatOf(s)) return
  if (!consent) assert(!nepotismMustConsent(s, hirer), 'you must consent to the Crown hiring its own family (it holds 2 or more promise cubes)')
  else if (isSolo(s)) gainCubes(g, who, 2)
}
/** Nepotism by the Crown went through with unanimous consent: two-player +1 each when both players had to consent. */
export function crownNepotismDone(g: Game, hirer: PlayerId, consented: readonly PlayerId[]): void {
  const s = g.s
  if (!s.crown || hirer !== seatOf(s) || !isTwoPlayer(s)) return
  const hs = humanSeats(s)
  if (hs.every((h) => consented.includes(h))) for (const h of hs) gainCubes(g, h, 1)
}
/** Human `voter` cast their vote for `candidate` in the Chairman election: +3 (+6 under Deregulation) for electing the Crown with a majority. */
export function crownVoteCast(g: Game, voter: PlayerId, candidate: PlayerId | null | undefined): void {
  const s = g.s
  if (!s.crown || candidate !== seatOf(s) || s.players[voter]!.isCrown || !humanDominant(s, voter)) return
  gainCubes(g, voter, s.company.deregulated ? 6 : 3)
}

// ───────────────────────────── candidate choice ─────────────────────────────
const classOf = (c: Candidate): number => {
  if (c.kind === 'writer') return 0
  if (c.kind === 'officer' || c.kind === 'oit' || c.kind === 'commander') return 1
  return OFFICE_DEFS[c.office].kind === 'governor' ? 2 : 3
}
/** Ordering position of an office along the Company Operation ribbon from the Chairman, in the AI card's direction. */
const ribbonIndex = (s: GameState, office: string): number => walkDirection(s, OPERATION_ORDER, 'chairman').indexOf((office === 'governor_general' ? 'director_of_trade' : office) as never)
/** "The Crown always hires their own family if able", candidate priority writers > officers > Governors, AI card ties; DoT / GG: first officeholder on the ribbon. */
export function pickCandidate(s: GameState, hireOffice: string, options: readonly Action[]): Action | undefined {
  if (!options.length) return undefined
  const seat = seatOf(s)
  const own = options.filter((o) => (o.candidate as Candidate).owner === seat)
  let pool = own.length ? own : [...options]
  const cand = (o: Action) => o.candidate as Candidate
  const kind = OFFICE_DEFS[hireOffice as keyof typeof OFFICE_DEFS]?.kind
  if ((kind === 'director' || kind === 'governor_general') && pool.every((o) => cand(o).kind === 'office')) {
    const best = Math.min(...pool.map((o) => ribbonIndex(s, (cand(o) as { office: string }).office)))
    return pool.find((o) => ribbonIndex(s, (cand(o) as { office: string }).office) === best)
  }
  const best = Math.min(...pool.map((o) => classOf(cand(o))))
  pool = pool.filter((o) => classOf(cand(o)) === best)
  if (best === 2) {
    const r = tieRegion(s, pool.map((o) => crownRegionOf((cand(o) as { office: string }).office)))
    return pool.find((o) => crownRegionOf((cand(o) as { office: string }).office) === r) ?? pool[0]
  }
  if (best <= 1) {
    const prs = pool.map((o) => (cand(o) as { presidency?: string }).presidency).filter((x): x is 'bombay' | 'madras' | 'bengal' => !!x)
    const pr = tiePresidency(s, prs)
    return pool.find((o) => (cand(o) as { presidency?: string }).presidency === pr) ?? pool[0]
  }
  return pool[0]
}

registerCrownPolicy('hiring_pick', (c) => {
  const d = c.pending.data as { office: string }
  const forced = c.mods.pick as Candidate | undefined
  if (forced) {
    const k = JSON.stringify(forced)
    const hit = c.options.find((o) => JSON.stringify(o.candidate) === k)
    if (hit) return hit
  }
  return pickCandidate(c.s, d.office, c.options)
})
registerCrownPolicy('hiring_consent', (c) => c.options.find((o) => o.consent === !!c.mods.consent))

function voteFor(c: CrownCtx): number | null {
  const elect = c.mods.elect as number | undefined
  if (elect !== undefined) return elect
  return crownElectsSelf(c.s) ? c.seat : null
}
registerCrownPolicy('hiring_vote', (c) => {
  const v = voteFor(c)
  return c.options.find((o) => (o.candidate ?? null) === v)
})
registerCrownPolicy('hiring_fallback', (c) => {
  const v = voteFor(c)
  if (v !== null) return c.options.find((o) => o.candidate === v)
  return freeChoice(c.options, 'The former Chairman (the Crown) must pick the new Chairman: choose for it')
})

// ───────────────────────────── favors ─────────────────────────────
const START = 'hiring_start'
const take = (s: GameState): number => climateRow<{ take_share_from_crown_cubes: number }>('hiring_share_trade', crownOf(s).climate).take_share_from_crown_cubes
const give = (s: GameState): number => climateRow<{ give_share_to_crown_cubes: number }>('hiring_share_trade', crownOf(s).climate).give_share_to_crown_cubes
const courtShares = (s: GameState, p: PlayerId): number => s.court.filter((x) => x === p).length
function moveShare(c: FavorCtx, from: PlayerId, to: PlayerId): void {
  const mature = matureTradableShares(c.g.s, from) > 0
  NEGOTIATION.xfer_share!.apply(c.g, { type: 'xfer_share', player: from, from, to, immature: !mature })
}
const canElect = (c: FavorCtx, p: PlayerId): boolean => c.g.s.court.includes(p)
registerFavors([
  {
    id: 'crown_give_1', text: 'Give £1 to the Crown (it holds a majority of Company shares)', cost: 1, windows: [START],
    available: (c, p) => crownMajority(c.g.s) && c.g.s.players[p]!.cash >= 1,
    apply(c, p) {
      c.g.s.players[p]!.cash -= 1
      c.g.s.players[seatOf(c.g.s)]!.cash += 1
    },
  },
  {
    id: 'crown_take_share', text: 'Take a share from the Crown', cost: -1, windows: [START],
    available: (c, p) => courtShares(c.g.s, seatOf(c.g.s)) > 0 && availablePieces(c.g.s, p) > 0 && !receiveBlocked(c.g.s, p, 'share'),
    cubes: (c) => take(c.g.s),
    apply: (c, p) => moveShare(c, seatOf(c.g.s), p),
  },
  {
    id: 'crown_give_share', text: 'Give a share to the Crown', cost: 2, windows: [START],
    available: (c, p) => courtShares(c.g.s, p) > 0 && availablePieces(c.g.s, seatOf(c.g.s)) > 0,
    cubes: (c) => give(c.g.s),
    apply: (c, p) => moveShare(c, p, seatOf(c.g.s)),
  },
  {
    id: 'crown_bribe_chairman', text: 'Bribe the Crown (it has the majority) to elect you Chairman (-12 under Deregulation)', cost: -3, windows: ['hiring_vote', 'hiring_fallback'],
    available: (c, p) => crownElectsSelf(c.g.s) && canElect(c, p),
    cubes: (c) => (c.g.s.company.deregulated ? -12 : -3),
    apply: (c, p) => setMod(c, 'elect', p),
  },
  {
    id: 'crown_persuade_chairman', text: '[2P] Persuade the Crown (no majority) to support your election (X = Crown shares)', only: 'two', cost: -1, windows: ['hiring_vote', 'hiring_fallback'],
    available: (c, p) => !crownElectsSelf(c.g.s) && sharesOf(c.g.s, seatOf(c.g.s)) > 0 && canElect(c, p),
    cubes: (c) => -sharesOf(c.g.s, seatOf(c.g.s)),
    apply: (c, p) => setMod(c, 'elect', p),
  },
  {
    id: 'crown_consent_nepotism', text: 'Consent for Nepotism', cost: -2, windows: ['hiring_consent'], repeatable: false, // paying twice changes nothing
    available: (c, p) => c.data.hirer === p,
    apply: (c) => setMod(c, 'consent', true),
  },
  {
    id: 'crown_hiring_decision', text: 'Make a hiring decision for the Crown', cost: -3, windows: ['hiring_pick'],
    params: (c) => ((c.data.candidates ?? []) as Candidate[]).map((candidate) => ({ candidate })),
    apply: (c, _p, params) => setMod(c, 'pick', params.candidate),
  },
])
