// The RELATIONS LEDGER of an agent seat: what other seats did TO it and BY it (refused consent, voted against its law, took an office it contested, played
// blackmail on it, broke or kept a promise, declined or accepted an offer, gifts, loans ...), kept BY THE SYSTEM so the model does not have to remember.
// Pure data + pure functions (no store, no session): grudge.ts holds the persona weights and feeds it; runtime.ts prints `relationsPrompt` into the seat's own
// private memory block (never into another seat's request; the facts themselves are public log facts, the ledger of a seat is its own view of them).
//
//   event    {turn, other seat, dir ('to_me' = they did it to me, 'by_me'), kind, sev 1..5, val -1|0|+1, text}
//   bounds   the newest MAX_EVENTS stay in full; older minor ones are folded into one tally per other seat; severe ones (sev >= 4) are never folded
//            (up to MAX_SEVERE); the prompt section is cut to about MAX_CHARS (about 800 tokens)
//   undo     events carry the engine's actionCount (`ac`): `rewind` drops the ones of an undone future
import type { Action, GameState, PlayerId } from '../../../engine/src/types.js'
import { LAWS, OFFICE_DEFS } from '../../../engine/src/data/index.js'
import { sharesOf } from '../../../engine/src/mech/basic.js'
import { safeName } from './view_text.js'

export type RelKind =
  | 'refused_consent' | 'gave_consent'
  | 'voted_against' | 'voted_with'
  | 'backed_rival' | 'backed_you'
  | 'took_office' | 'hired_you' | 'passed_over'
  | 'blackmailed' | 'impeached' | 'attacked'
  | 'promise_broken' | 'promise_kept' | 'promise_withdrawn'
  | 'loan_stiffed' | 'loan_repaid'
  | 'declined_offer' | 'countered_offer' | 'passed_offer' | 'accepted_offer'
  | 'gift'
export type RelDir = 'to_me' | 'by_me'

export interface RelEvent {
  id: number
  /** engine actionCount after the action that caused it (0 for things outside the engine) */
  ac: number
  turn: number
  other: PlayerId
  dir: RelDir
  kind: RelKind
  /** 1 minor, 2 notable, 3 serious, 4 severe, 5 extreme */
  sev: 1 | 2 | 3 | 4 | 5
  /** -1 hurts, +1 helps, 0 a fact without a side (a counter-offer, a pass) */
  val: -1 | 0 | 1
  text: string
  /** the same event repeated (merged) */
  n?: number
  /** gifts of cash: the pounds so far (merged £1 steps) */
  cash?: number
}
/** Older minor events folded together, per other seat. */
export interface Tally {
  /** counts by `dir:kind` */
  by: Record<string, number>
  /** sum of val * sev, to_me only, undecayed */
  score: number
  first: number
  last: number
}
export interface Reason {
  turn: number
  other: PlayerId | null
  text: string
}
export interface Relations {
  v: 1
  seq: number
  events: RelEvent[]
  old: Record<string, Tally>
  /** the private reasons the model wrote for punishing / forgiving (debrief only) */
  reasons: Reason[]
}
export const emptyRelations = (): Relations => ({ v: 1, seq: 1, events: [], old: {}, reasons: [] })

export const REL_LIMITS = { events: 40, severe: 24, perPairOld: 30, reasons: 14, textChars: 170, promptChars: 3300 } as const
const clip = (s: string, n: number): string => (s.length <= n ? s : s.slice(0, Math.max(0, n - 1)).trimEnd() + '…')
const one = (s: string): string => s.replace(/\s+/g, ' ').trim()

// ───────────────────────────── labels ─────────────────────────────
interface Label {
  /** counted phrase when `other` did it to me ("refused you consent") */
  to: string
  /** counted phrase when I did it to `other` ("you refused their consent") */
  by: string
}
export const LABELS: Record<RelKind, Label> = {
  refused_consent: { to: 'refused you consent', by: 'you refused their consent' },
  gave_consent: { to: 'gave you consent', by: 'you gave them consent' },
  voted_against: { to: 'voted against your law', by: 'you voted against their law' },
  voted_with: { to: 'voted with your law', by: 'you voted with their law' },
  backed_rival: { to: 'backed your rival for Chairman', by: 'you backed their rival for Chairman' },
  backed_you: { to: 'backed you for Chairman', by: 'you backed them for Chairman' },
  took_office: { to: 'took an office you contested', by: 'you took an office they contested' },
  hired_you: { to: 'hired your man', by: 'you hired their man' },
  passed_over: { to: 'passed over your candidate', by: 'you passed over their candidate' },
  blackmailed: { to: 'played blackmail on you', by: 'you played blackmail on them' },
  impeached: { to: 'had your officeholder impeached', by: 'you had their officeholder impeached' },
  attacked: { to: 'attacked your holdings', by: 'you attacked their holdings' },
  promise_broken: { to: 'broke a promise to you', by: 'you broke a promise to them' },
  promise_kept: { to: 'kept a promise to you', by: 'you kept a promise to them' },
  promise_withdrawn: { to: 'withdrew a promise to you', by: 'you withdrew a promise to them' },
  loan_stiffed: { to: 'did not repay you', by: 'you did not repay them' },
  loan_repaid: { to: 'repaid you', by: 'you repaid them' },
  declined_offer: { to: 'declined your offer', by: 'you declined their offer' },
  countered_offer: { to: 'countered your offer', by: 'you countered their offer' },
  passed_offer: { to: 'passed on your offer', by: 'you passed on their offer' },
  accepted_offer: { to: 'accepted your offer', by: 'you accepted their offer' },
  gift: { to: 'gave you a gift', by: 'you gave them a gift' },
}
export const REL_KINDS = Object.keys(LABELS) as RelKind[]

// ───────────────────────────── weights (persona set in grudge.ts) ─────────────────────────────
export interface RelWeights {
  /** turns after which a minor grievance / favour counts half */
  half: number
  /** severe ones (sev >= 4) decay by this many times slower (and never below `floor`) */
  severeSlow: number
  floor: number
  /** multiplier on grievances and on goodwill */
  neg: number
  pos: number
}
export const DEFAULT_WEIGHTS: RelWeights = { half: 4, severeSlow: 3, floor: 0.35, neg: 1, pos: 1 }

const decay = (age: number, sev: number, w: RelWeights): number => {
  const a = Math.max(0, age)
  if (sev >= 4) return Math.max(w.floor, Math.pow(0.5, a / (w.half * w.severeSlow)))
  return Math.pow(0.5, a / Math.max(0.5, w.half))
}

// ───────────────────────────── recording ─────────────────────────────
export function addEvent(rel: Relations, e: Omit<RelEvent, 'id' | 'text'> & { text: string }): RelEvent | null {
  if (!Number.isInteger(e.other) || e.other < 0) return null
  const text = clip(one(e.text), REL_LIMITS.textChars)
  // the same thing twice in a turn (a £1 gift repeated, a vote cast again) is one line with a count
  const last = rel.events[rel.events.length - 1]
  if (last && last.other === e.other && last.dir === e.dir && last.kind === e.kind && last.turn === e.turn && last.text === text) {
    last.n = (last.n ?? 1) + 1
    last.ac = Math.max(last.ac, e.ac)
    return last
  }
  const ev: RelEvent = { ...e, text, id: rel.seq++ }
  rel.events.push(ev)
  fold(rel)
  return ev
}

/** Keep the ledger bounded: minor old events fold into the per-seat tally; severe ones stay (up to REL_LIMITS.severe, then the oldest fold too). */
export function fold(rel: Relations): void {
  const severe = rel.events.filter((e) => e.sev >= 4)
  let overSevere = severe.length - REL_LIMITS.severe
  while (rel.events.length > REL_LIMITS.events || overSevere > 0) {
    const i = rel.events.findIndex((e) => e.sev < 4 || overSevere > 0)
    if (i < 0) break
    const [e] = rel.events.splice(i, 1)
    if (e!.sev >= 4) overSevere--
    const key = String(e!.other)
    const t = (rel.old[key] ??= { by: {}, score: 0, first: e!.turn, last: e!.turn })
    const k = `${e!.dir}:${e!.kind}`
    t.by[k] = (t.by[k] ?? 0) + (e!.n ?? 1)
    if (e!.dir === 'to_me') t.score += e!.val * e!.sev * (e!.n ?? 1)
    t.first = Math.min(t.first, e!.turn)
    t.last = Math.max(t.last, e!.turn)
  }
}

/** Drop what an undone future recorded (every event with `ac` above the live state's actionCount). */
export function rewind(rel: Relations, ac: number): boolean {
  const n = rel.events.length
  rel.events = rel.events.filter((e) => e.ac <= ac)
  return rel.events.length !== n
}

export function addReason(rel: Relations, turn: number, other: PlayerId | null, text: string): void {
  const t = clip(one(text), 260)
  if (!t) return
  if (rel.reasons.some((r) => r.text === t)) return
  rel.reasons.push({ turn, other, text: t })
  while (rel.reasons.length > REL_LIMITS.reasons) rel.reasons.shift()
}

// ───────────────────────────── standing ─────────────────────────────
export interface Standing {
  other: PlayerId
  /** goodwill minus grievance, weighted and decayed (about -12 .. +12) */
  net: number
  word: string
  /** counted events (live + folded) by `dir:kind` */
  counts: Record<string, number>
  turns: Record<string, number[]>
  lastTurn: number
  severe: boolean
}
export function standingWord(net: number): string {
  if (net <= -7) return 'HOSTILE: deep distrust'
  if (net <= -3.5) return 'DISTRUST'
  if (net <= -1.2) return 'wary'
  if (net < 1.2) return 'neutral'
  if (net < 3.5) return 'some goodwill'
  if (net < 7) return 'goodwill (verify)'
  return 'strong goodwill (still verify)'
}
export function standingOf(rel: Relations, other: PlayerId, now: number, w: RelWeights = DEFAULT_WEIGHTS): Standing {
  let net = 0
  const counts: Record<string, number> = {}
  const turns: Record<string, number[]> = {}
  let last = 0
  let severe = false
  for (const e of rel.events) {
    if (e.other !== other) continue
    const k = `${e.dir}:${e.kind}`
    counts[k] = (counts[k] ?? 0) + (e.n ?? 1)
    ;(turns[k] ??= []).push(e.turn)
    last = Math.max(last, e.turn)
    if (e.sev >= 4 && e.val < 0 && e.dir === 'to_me') severe = true
    if (e.dir !== 'to_me' || e.val === 0) continue
    net += e.val * e.sev * (e.n ?? 1) * (e.val < 0 ? w.neg : w.pos) * decay(now - e.turn, e.sev, w)
  }
  const o = rel.old[String(other)]
  if (o) {
    for (const [k, n] of Object.entries(o.by)) counts[k] = (counts[k] ?? 0) + n
    last = Math.max(last, o.last)
    net += o.score * (o.score < 0 ? w.neg : w.pos) * decay(now - o.last, 2, w)
  }
  return { other, net: Math.round(net * 10) / 10, word: standingWord(net), counts, turns, lastTurn: last, severe }
}

export function otherSeats(rel: Relations): PlayerId[] {
  const s = new Set<number>()
  for (const e of rel.events) s.add(e.other)
  for (const k of Object.keys(rel.old)) s.add(Number(k))
  return [...s].filter((n) => Number.isInteger(n)).sort((a, b) => a - b)
}

// ───────────────────────────── text ─────────────────────────────
const nm = (s: GameState, seat: number): string => (s.players[seat] ? safeName(s.players[seat]!.name, `Player ${seat}`) : `seat ${seat}`)

function countsText(st: Standing, dir: RelDir, val: -1 | 1 | 0, rel: Relations): string[] {
  const out: string[] = []
  for (const kind of REL_KINDS) {
    const n = st.counts[`${dir}:${kind}`]
    if (!n) continue
    const sample = rel.events.find((e) => e.other === st.other && e.dir === dir && e.kind === kind)
    const v = sample ? sample.val : valOfKind(kind)
    if (v !== val) continue
    const t = (st.turns[`${dir}:${kind}`] ?? []).slice(-3)
    out.push(`${dir === 'to_me' ? LABELS[kind].to : LABELS[kind].by}${n > 1 ? ` x${n}` : ''}${t.length ? ` (${t.map((x) => 'T' + x).join(', ')})` : ''}`)
  }
  return out
}
const NEG_KINDS = new Set<RelKind>(['refused_consent', 'voted_against', 'backed_rival', 'took_office', 'passed_over', 'blackmailed', 'impeached', 'attacked', 'promise_broken', 'promise_withdrawn', 'loan_stiffed', 'declined_offer'])
const NEUTRAL_KINDS = new Set<RelKind>(['countered_offer', 'passed_offer'])
const valOfKind = (k: RelKind): -1 | 0 | 1 => (NEG_KINDS.has(k) ? -1 : NEUTRAL_KINDS.has(k) ? 0 : 1)

/** One line per other seat: how it stands, what they did to you, what they did for you, what you did to them. */
export function pairLine(rel: Relations, state: GameState, other: PlayerId, now: number, w: RelWeights = DEFAULT_WEIGHTS): string | null {
  const st = standingOf(rel, other, now, w)
  const against = countsText(st, 'to_me', -1, rel)
  const forMe = countsText(st, 'to_me', 1, rel)
  const facts = countsText(st, 'to_me', 0, rel)
  const mine = [...countsText(st, 'by_me', -1, rel), ...countsText(st, 'by_me', 0, rel), ...countsText(st, 'by_me', 1, rel)]
  if (!against.length && !forMe.length && !facts.length && !mine.length) return null
  const parts: string[] = []
  if (against.length) parts.push('Against you: ' + against.join(', '))
  if (forMe.length) parts.push('For you: ' + forMe.join(', '))
  if (facts.length) parts.push('Also: ' + facts.join(', '))
  if (mine.length) parts.push('You to them: ' + mine.slice(0, 4).join(', '))
  const sign = st.net > 0 ? '+' : ''
  return `- ${nm(state, other)} (seat ${other}): ${st.word} (net ${sign}${st.net}${st.severe ? ', includes a severe wrong' : ''}). ${parts.join('. ')}.`
}

export function eventLine(e: RelEvent, state: GameState): string {
  const mark = e.val < 0 ? `-${e.sev}` : e.val > 0 ? `+${e.sev}` : `${e.sev}`
  return `- T${e.turn}${e.dir === 'by_me' ? ' (by you)' : ''} ${e.text}${e.n && e.n > 1 ? ` (x${e.n})` : ''} [${mark}]`
}

/**
 * The relations section of one seat's private memory. Sorted by what matters (hostile first), recent events in full (severe ones always listed), bounded to
 * about REL_LIMITS.promptChars characters. `now` = the current turn.
 */
export function relationsPrompt(rel: Relations | undefined, state: GameState, seat: PlayerId, w: RelWeights = DEFAULT_WEIGHTS, maxChars: number = REL_LIMITS.promptChars): string {
  const L: string[] = []
  L.push('## YOUR RELATIONS LEDGER (private; kept by the system from the public log, your own deals, the promise record and the table talk: you need not remember it)')
  const others = rel ? otherSeats(rel).filter((o) => o !== seat) : []
  if (!rel || !others.length) {
    L.push('(Nothing yet: nobody has wronged you or helped you in a way that is on record. Grievances and favours will appear here as they happen.)')
    return L.join('\n')
  }
  const now = state.turn
  const rows = others
    .map((o) => ({ o, st: standingOf(rel, o, now, w) }))
    .sort((a, b) => a.st.net - b.st.net || b.st.lastTurn - a.st.lastTurn)
  L.push('How you stand with each seat (net = goodwill minus grievance, weighted for your temperament; recent things weigh more, severe wrongs fade slowly):')
  const pairs: string[] = []
  for (const r of rows) {
    const line = pairLine(rel, state, r.o, now, w)
    if (line) pairs.push(line)
  }
  const recent = rel.events.filter((e) => e.other !== seat && (e.dir === 'to_me' || e.sev >= 2)) // what you did to them is in the pair lines; only the weightier ones are listed in full
  // the recent list: severe ones always, then the newest, newest last
  const sev = recent.filter((e) => e.sev >= 4)
  const rest = recent.filter((e) => e.sev < 4)
  const newest = rest.slice(-9)
  const chosen = new Set<number>([...sev.map((e) => e.id), ...newest.map((e) => e.id)])
  const list = recent.filter((e) => chosen.has(e.id))
  let evLines = list.map((e) => eventLine(e, state))
  let body = [...pairs, 'Events in full (newest last; [-n] hurts you, [+n] helps you, n = how serious):', ...evLines]
  // bound: drop the oldest non-severe event lines first, then shorten the pair list
  while (L.join('\n').length + body.join('\n').length > maxChars && evLines.length > 3) {
    const i = list.findIndex((e, j) => e.sev < 4 && evLines[j] !== '')
    if (i < 0) break
    list.splice(i, 1)
    evLines = list.map((e) => eventLine(e, state))
    body = [...pairs, 'Events in full (newest last; [-n] hurts you, [+n] helps you, n = how serious):', ...evLines]
  }
  while (L.join('\n').length + body.join('\n').length > maxChars && pairs.length > 2) {
    pairs.pop()
    body = [...pairs, 'Events in full (newest last; [-n] hurts you, [+n] helps you, n = how serious):', ...evLines]
  }
  L.push(...body)
  return L.join('\n')
}

/** Debrief lines (after the game): the same standing per seat, no cut-offs, and the private reasons the model wrote. */
export function relationsDebrief(rel: Relations | undefined, state: GameState, seat: PlayerId, w: RelWeights = DEFAULT_WEIGHTS): { lines: string[]; events: string[]; reasons: string[] } {
  if (!rel) return { lines: [], events: [], reasons: [] }
  const lines: string[] = []
  for (const o of otherSeats(rel).filter((x) => x !== seat)) {
    const l = pairLine(rel, state, o, state.turn, w)
    if (l) lines.push(l.replace(/^- /, ''))
  }
  const reasons = rel.reasons.map((r) => `T${r.turn}${r.other !== null ? ' ' + nm(state, r.other) : ''}: ${r.text}`)
  return { lines, events: rel.events.filter((e) => e.other !== seat).map((e) => eventLine(e, state).replace(/^- /, '')), reasons }
}

// ───────────────────────────── from engine moves ─────────────────────────────
/** One thing that happened to / by a seat, before it is stored. */
export interface RelDraft {
  seat: PlayerId
  other: PlayerId
  dir: RelDir
  kind: RelKind
  sev: 1 | 2 | 3 | 4 | 5
  val: -1 | 0 | 1
  text: string
  /** a gift of cash: the pounds */
  cash?: number
}
export interface MoveLike {
  action: Action
  before: GameState
  after: GameState
  /** the engine's log lines of this action, when known */
  log?: { text: string }[]
}

const isPlayer = (s: GameState, seat: unknown): seat is PlayerId => typeof seat === 'number' && Number.isInteger(seat) && !!s.players[seat] && !s.players[seat]!.isCrown
const sevOf = (n: number): 1 | 2 | 3 | 4 | 5 => (Math.max(1, Math.min(5, Math.round(n))) as 1 | 2 | 3 | 4 | 5)
const officeName = (id: unknown): string => OFFICE_DEFS[id as keyof typeof OFFICE_DEFS]?.name ?? String(id ?? 'an office').replace(/_/g, ' ')
const lawName = (id: unknown): string => LAWS[String(id)]?.name ?? String(id ?? 'the law').replace(/^law_/, '').replace(/_/g, ' ')

/** Both sides of one act: `doer` did `kind` to `victim`. */
function pair(out: RelDraft[], s: GameState, doer: PlayerId, victim: PlayerId, kind: RelKind, sev: 1 | 2 | 3 | 4 | 5, val: -1 | 0 | 1, toText: string, byText: string): void {
  if (doer === victim) return
  out.push({ seat: victim, other: doer, dir: 'to_me', kind, sev, val, text: toText })
  if (byText) out.push({ seat: doer, other: victim, dir: 'by_me', kind, sev, val, text: byText }) // routine acts (an ordinary hire) leave nothing in the doer's own ledger
}

/** Transient memory the extraction needs between two actions (not saved). */
export interface MoveMemory {
  /** recent transfers {from, to, ac, what, cash}: a gift is only a gift when nothing came back at once (a swap is two transfers) */
  xfers: { from: PlayerId; to: PlayerId; ac: number; kind: string; cash: number; turn: number }[]
}
export const newMoveMemory = (): MoveMemory => ({ xfers: [] })

export interface MoveResult {
  drafts: RelDraft[]
  /** retract earlier gift events (they turned out to be one leg of a swap): matching (from -> to) transfers at these actionCounts */
  retract: { from: PlayerId; to: PlayerId; ac: number }[]
}

/**
 * Read one applied action (and the state around it) as relations events. Structured data first (the action, the pending decision it answered); the engine's log
 * lines only for what the action does not say (a hostile takeover). Never throws: a move this does not understand yields nothing.
 */
export function readMove(ev: MoveLike, mm: MoveMemory = newMoveMemory()): MoveResult {
  const out: RelDraft[] = []
  const retract: MoveResult['retract'] = []
  try {
    readMoveInner(ev, mm, out, retract)
  } catch {
    /* a move the ledger does not understand is simply not recorded */
  }
  return { drafts: out, retract }
}

function readMoveInner(ev: MoveLike, mm: MoveMemory, out: RelDraft[], retract: MoveResult['retract']): void {
  const a = ev.action
  const b = ev.before
  const s = ev.after
  const actor = a.player
  const pd = b.pending
  const ac = s.actionCount ?? 0
  const N = (x: number): string => nm(s, x)
  const type = String(a.type)

  // ── consent to somebody's nepotism (hiring) ──
  if (type === 'hiring_consent' && typeof a.consent === 'boolean' && pd?.kind === 'hiring_consent' && isPlayer(s, actor)) {
    const hirer = (pd.data as { hirer?: unknown }).hirer
    const office = officeName((pd.data as { office?: unknown }).office)
    if (isPlayer(s, hirer) && hirer !== actor) {
      if (a.consent === false) pair(out, s, actor, hirer, 'refused_consent', 3, -1, `${N(actor)} REFUSED their consent when you proposed your own family member as ${office}`, `you refused ${N(hirer)}'s nepotism consent for ${office}`)
      else pair(out, s, actor, hirer, 'gave_consent', 2, 1, `${N(actor)} consented to your own family member as ${office}`, `you consented to ${N(hirer)}'s own family member as ${office}`)
    }
    return
  }
  // ── consent to the Chairman's extra debt advance / to a firm proposal ──
  if ((type === 'consent' || type === 'refuse') && isPlayer(s, actor) && pd) {
    const gave = type === 'consent'
    if (pd.kind === 'ops_chairman_consent') {
      const chair = (pd.data as { chairman?: unknown }).chairman
      if (isPlayer(s, chair) && chair !== actor) {
        if (gave) pair(out, s, actor, chair, 'gave_consent', 1, 1, `${N(actor)} consented to the Chairman advancing Company Debt again`, `you consented to ${N(chair)}'s extra Debt advance`)
        else pair(out, s, actor, chair, 'refused_consent', 2, -1, `${N(actor)} REFUSED consent to your extra Debt advance as Chairman`, `you refused ${N(chair)}'s extra Debt advance`)
      }
    } else if (pd.kind === 'firms_consent') {
      const proposer = (pd.data as { proposer?: unknown }).proposer
      const what = String(((pd.data as { proposal?: { type?: unknown } }).proposal ?? {}).type ?? 'proposal').replace(/_/g, ' ')
      if (isPlayer(s, proposer) && proposer !== actor) {
        if (gave) pair(out, s, actor, proposer, 'gave_consent', 2, 1, `${N(actor)} consented to your firm ${what}`, `you consented to ${N(proposer)}'s firm ${what}`)
        else pair(out, s, actor, proposer, 'refused_consent', what.includes('takeover') ? 3 : 2, -1, `${N(actor)} REFUSED consent to your firm ${what}`, `you refused ${N(proposer)}'s firm ${what}`)
      }
    }
    return
  }
  // ── a vote on the Prime Minister's law ──
  if (type === 'parl_vote' && isPlayer(s, actor) && (a.side === 'for' || a.side === 'against')) {
    const pm = b.parliament.pm
    const law = lawName(b.parliament.current?.lawId ?? (pd?.data as { law?: unknown } | undefined)?.law)
    const votes = Math.abs((s.parliament.current?.support ?? 0) - (b.parliament.current?.support ?? 0)) || 1
    if (isPlayer(s, pm) && pm !== actor) {
      if (a.side === 'against') pair(out, s, actor, pm, 'voted_against', votes >= 4 ? 3 : 2, -1, `${N(actor)} voted AGAINST your law ${law} (${votes} vote${votes === 1 ? '' : 's'})`, `you voted against ${N(pm)}'s law ${law}`)
      else pair(out, s, actor, pm, 'voted_with', votes >= 4 ? 2 : 1, 1, `${N(actor)} voted FOR your law ${law} (${votes} vote${votes === 1 ? '' : 's'})`, `you voted for ${N(pm)}'s law ${law}`)
    }
    if (isPlayer(s, a.onBehalf) && a.onBehalf !== actor) {
      /* a coalition vote asks the target's consent: that answer is read below (parl_coalition) */
    }
  }
  if (type === 'parl_coalition' && typeof a.consent === 'boolean' && isPlayer(s, actor) && pd?.kind === 'parl_coalition') {
    const voter = (pd.data as { voter?: unknown }).voter
    if (isPlayer(s, voter) && voter !== actor) {
      if (a.consent) pair(out, s, actor, voter, 'gave_consent', 1, 1, `${N(actor)} let you cast coalition votes against the law in their name`, `you let ${N(voter)} cast coalition votes in your name`)
      else pair(out, s, actor, voter, 'refused_consent', 1, -1, `${N(actor)} refused to let you cast coalition votes in their name`, `you refused ${N(voter)}'s coalition votes in your name`)
    }
  }
  // ── the Chairman election ──
  if (type === 'hiring_vote' && isPlayer(s, actor) && pd?.kind === 'hiring_vote' && isPlayer(s, a.candidate) && a.candidate !== actor) {
    const cand = a.candidate as PlayerId
    const tally = ((pd.data as { tally?: Record<string, number> }).tally ?? {}) as Record<string, number>
    const shares = Math.max(1, Number((pd.data as { shares?: unknown }).shares) || 1)
    pair(out, s, actor, cand, 'backed_you', shares >= 2 ? 2 : 1, 1, `${N(actor)} (${shares} share${shares === 1 ? '' : 's'}) backed you for Chairman`, `you backed ${N(cand)} for Chairman`)
    for (const [k, v] of Object.entries(tally)) {
      const rival = Number(k)
      if (!(v > 0) || rival === cand || rival === actor || !isPlayer(s, rival)) continue
      pair(out, s, actor, rival, 'backed_rival', 2, -1, `${N(actor)} backed ${N(cand)} for Chairman against you`, `you backed ${N(cand)} for Chairman against ${N(rival)}`)
    }
    if (s.chairman !== b.chairman && isPlayer(s, s.chairman)) {
      for (const [k, v] of Object.entries(tally)) {
        const loser = Number(k)
        if (!(v > 0) || loser === s.chairman || !isPlayer(s, loser)) continue
        pair(out, s, s.chairman as PlayerId, loser, 'took_office', 3, -1, `${N(s.chairman as PlayerId)} won the Chairman's office that you were backed for`, `you won the Chairman's office that ${N(loser)} was contesting`)
      }
    }
  }
  // ── hiring: who is chosen, who is passed over ──
  if (type === 'hiring_pick' && isPlayer(s, actor) && pd?.kind === 'hiring_pick') {
    const cand = a.candidate as { owner?: unknown } | undefined
    const owner = cand?.owner
    const office = officeName((pd.data as { office?: unknown }).office)
    const pool = ((pd.data as { candidates?: { owner?: unknown }[] }).candidates ?? []).map((c) => c.owner).filter((o): o is PlayerId => isPlayer(s, o))
    if (isPlayer(s, owner)) {
      if (owner !== actor) pair(out, s, actor, owner, 'hired_you', 2, 1, `${N(actor)} chose your candidate as ${office}`, '')
      // being passed over is only worth a line when the hirer chose their OWN family member over yours (nepotism); every ordinary hire passes over somebody
      if (owner === actor) for (const o of new Set(pool)) if (o !== owner && o !== actor) pair(out, s, actor, o, 'passed_over', /^(president_|director_of_trade|chairman)/.test(String((pd.data as { office?: unknown }).office)) ? 2 : 1, -1, `${N(actor)} filled ${office} with their own family member and passed over your candidate`, '')
    }
  }
  // ── blackmail, impeachment, takeover ──
  if (type === 'play_blackmail' && isPlayer(s, actor)) {
    const id = String(a.id ?? '')
    if (/scandal/.test(id)) {
      const office = a.office as keyof GameState['offices']
      const holder = b.offices[office]?.holder
      if (isPlayer(s, holder)) pair(out, s, actor, holder, 'blackmailed', 4, -1, `${N(actor)} played a Scandal on your office of ${officeName(office)}, forcing you out`, `you played a Scandal on ${N(holder)}'s office of ${officeName(office)}`)
    } else if (/fraud/.test(id)) {
      for (const p of s.players) if (!p.isCrown && p.id !== actor && sharesOf(s, p.id) > 0) pair(out, s, actor, p.id, 'attacked', 2, -1, `${N(actor)} played Company Fraud and skimmed the Company Balance you hold shares in`, `you played Company Fraud on the Company (${N(p.id)} holds shares)`)
    } else if (/hiring_preference/.test(id) && isPlayer(s, pd?.player)) {
      pair(out, s, actor, pd!.player as PlayerId, 'attacked', 1, -1, `${N(actor)} played Hiring Preference and forced your hire`, `you played Hiring Preference on ${N(pd!.player as PlayerId)}`)
    }
  }
  if (type === 'parl_impeach_pick' && isPlayer(s, actor)) {
    const holder = b.offices[a.office as keyof GameState['offices']]?.holder
    if (isPlayer(s, holder)) pair(out, s, actor, holder, 'impeached', 3, -1, `${N(actor)} (Prime Minister) impeached your ${officeName(a.office)}`, `you impeached ${N(holder)}'s ${officeName(a.office)}`)
  }
  for (const l of ev.log ?? []) {
    const m = /^Player (\d+) takes over the firm of player (\d+)/.exec(l.text)
    if (m && isPlayer(s, Number(m[1])) && isPlayer(s, Number(m[2]))) pair(out, s, Number(m[1]), Number(m[2]), 'attacked', 4, -1, `${N(Number(m[1]))} took over your firm (a hostile takeover)`, `you took over ${N(Number(m[2]))}'s firm`)
  }
  // ── the Prime Minister's office changed hands ──
  if (b.parliament.pm !== s.parliament.pm && isPlayer(s, b.parliament.pm) && isPlayer(s, s.parliament.pm)) {
    pair(out, s, s.parliament.pm as PlayerId, b.parliament.pm as PlayerId, 'took_office', 3, -1, `${N(s.parliament.pm as PlayerId)} took the Prime Minister's office from you`, `you took the Prime Minister's office from ${N(b.parliament.pm as PlayerId)}`)
  }
  // ── transfers: gifts (a swap is two transfers going opposite ways within a few actions: not gifts) ──
  if (type.startsWith('xfer_') && isPlayer(s, a.from) && isPlayer(s, a.to) && a.from !== a.to) {
    const from = a.from as PlayerId
    const to = a.to as PlayerId
    const cash = type === 'xfer_cash' ? Math.max(0, Number(a.amount) || 0) : 0
    mm.xfers = mm.xfers.filter((x) => ac - x.ac <= 6)
    const back = mm.xfers.find((x) => x.from === to && x.to === from && ac - x.ac <= 5)
    if (back) {
      retract.push({ from: back.from, to: back.to, ac: back.ac })
      mm.xfers = mm.xfers.filter((x) => x !== back)
      return
    }
    mm.xfers.push({ from, to, ac, kind: type, cash, turn: s.turn })
    const what = type === 'xfer_cash' ? `£${cash}` : type === 'xfer_enterprise' ? 'an enterprise' : type === 'xfer_share' ? 'a Company share' : type === 'xfer_firm_share' ? 'a firm share' : type === 'xfer_promise' ? 'a promise card' : type === 'xfer_blackmail' ? 'a blackmail card' : 'something'
    const sev = type === 'xfer_cash' ? (cash >= 5 ? 3 : cash >= 2 ? 2 : 1) : type === 'xfer_promise' || type === 'xfer_blackmail' ? 2 : 3
    pair(out, s, from, to, 'gift', sevOf(sev), 1, `${N(from)} gave you ${what}`, `you gave ${N(to)} ${what}`)
    if (cash) for (const d of out) if (d.kind === 'gift') d.cash = cash
  }
}

// ───────────────────────────── load ─────────────────────────────
const KINDS = new Set<string>(REL_KINDS)
/** Validate a ledger read from a save (anything malformed is dropped; never throws). */
export function sanitizeRelations(raw: unknown): Relations | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const o = raw as Record<string, unknown>
  const num = (v: unknown, d = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : d)
  const out = emptyRelations()
  for (const e of Array.isArray(o.events) ? o.events : []) {
    if (!e || typeof e !== 'object') continue
    const x = e as RelEvent
    if (!KINDS.has(x.kind) || typeof x.text !== 'string' || !Number.isInteger(x.other)) continue
    out.events.push({
      id: Math.trunc(num(x.id)), ac: num(x.ac), turn: num(x.turn), other: x.other, dir: x.dir === 'by_me' ? 'by_me' : 'to_me', kind: x.kind,
      sev: sevOf(num(x.sev, 1)), val: x.val === -1 || x.val === 1 ? x.val : 0, text: clip(x.text, REL_LIMITS.textChars), ...(typeof x.n === 'number' && x.n > 1 ? { n: Math.trunc(x.n) } : {}), ...(typeof x.cash === 'number' && x.cash > 0 ? { cash: Math.trunc(x.cash) } : {}),
    })
  }
  const old = (o.old ?? {}) as Record<string, Tally>
  for (const [k, t] of Object.entries(old)) {
    if (!t || typeof t !== 'object' || !/^\d+$/.test(k)) continue
    const by: Record<string, number> = {}
    for (const [kk, n] of Object.entries(t.by ?? {})) if (typeof n === 'number' && KINDS.has(kk.split(':')[1] ?? '')) by[kk] = n
    out.old[k] = { by, score: num(t.score), first: num(t.first), last: num(t.last) }
  }
  for (const r of Array.isArray(o.reasons) ? o.reasons : []) {
    const x = r as Reason
    if (x && typeof x.text === 'string') out.reasons.push({ turn: num(x.turn), other: Number.isInteger(x.other) ? x.other : null, text: clip(x.text, 260) })
  }
  out.reasons = out.reasons.slice(-REL_LIMITS.reasons)
  out.seq = Math.max(num(o.seq, 1), ...out.events.map((e) => e.id + 1), 1)
  fold(out)
  return out
}
