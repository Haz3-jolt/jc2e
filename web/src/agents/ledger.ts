// The PROMISE LEDGER: who promised what to whom, when, and how it ended. Pure functions over plain JSON (no store, no session): chat.ts keeps the array in the
// saved chat log, react.ts feeds it the moves of the game.
//
// NOTHING HERE ENFORCES ANYTHING. The engine binds immediate transfers and cards only; a promise is talk. The ledger just remembers the talk and, for a few
// MACHINE-CHECKABLE kinds, notices whether the promisor's own later moves matched it (auto 'kept' / 'broken'). Everything else stays 'open' until its author marks it
// (kept / broken / withdrawn). The ledger is public information (reputation) with one exception: a promise whispered in a DM is visible to the two parties only.
//
// Checkable kinds (the author attaches them as structured terms, or `inferTerms` reads them out of plain wording; wording that fits none is kind 'word'):
//   give_cash   "I will give you £N (by next turn)"        kept: xfer_cash from the promisor to the promisee adds up to N by the deadline turn; broken: the deadline passes first
//   give_item   "I will hand you a share / an enterprise"  kept: a matching xfer_* from the promisor to the promisee by the deadline; broken: the deadline passes first
//   vote        "I will vote for / against the law (X)"    kept: the promisor casts a parl_vote on that side; broken: casts the other side (or none); moot: no vote came by the deadline
//   consent     "I consent / refuse (to nepotism / the extra Debt advance)"  kept / broken on their hiring_consent / ops_chairman_consent answer; moot: the occasion never came
import type { Action, GameState, PlayerId } from '../../../engine/src/types.js'

export type PromiseKind = 'give_cash' | 'give_item' | 'vote' | 'consent' | 'word'
export type PromiseStatus = 'open' | 'kept' | 'broken' | 'withdrawn' | 'moot'
export const PROMISE_STATUSES: readonly PromiseStatus[] = ['open', 'kept', 'broken', 'withdrawn', 'moot']

export interface PromiseTerms {
  kind: PromiseKind
  /** give_cash: pounds */
  n?: number
  /** give_item: which kind of thing ('any' = any transfer of an item) */
  item?: 'enterprise' | 'share' | 'any'
  /** vote */
  side?: 'for' | 'against'
  /** vote: a word of the law's id/name to match (optional; absent = whatever law is voted by the deadline) */
  law?: string
  /** consent: true = I will consent, false = I will refuse */
  consent?: boolean
  /** last turn (inclusive) in which the promise can still be kept */
  byTurn: number
}

export interface PromiseEntry {
  id: number
  turn: number
  atAction: number
  from: PlayerId
  /** a seat, or 'all' (said at the table) */
  to: 'all' | PlayerId
  /** the words (sanitised) */
  text: string
  terms: PromiseTerms
  status: PromiseStatus
  /** how it was settled: the author's own marking, or the automatic check */
  by?: 'author' | 'auto'
  /** why / what the check saw ("£2 of £3 given") */
  note?: string
  resolvedTurn?: number
  /** give_cash: pounds handed over so far */
  progress?: number
  /** a DM promise: only the two parties see it */
  private: boolean
}

// ───────────────────────────── terms ─────────────────────────────
const NEG = /\b(won'?t|will not|never|not going to|no way|refuse to give|cannot|can'?t)\b/i
const NEXT = /\b(next (turn|round|session|year)|following (turn|round)|by next|after this turn|within a turn)\b/i
const TWO = /\b(two|2) (turns|rounds)\b/i
const POUNDS = /£\s?(\d{1,3})\b|\b(\d{1,3})\s?(?:pounds?|quid|sterling)\b/i

const deadline = (text: string, turn: number, dflt: number): number => (TWO.test(text) ? turn + 2 : NEXT.test(text) ? turn + 1 : dflt)

/**
 * Read machine-checkable terms out of plain wording. Deliberately conservative: when in doubt the promise is kind 'word' (never auto-judged).
 * A promise to the whole table ('all') cannot be a give_* (nobody is the recipient), so those stay 'word'.
 */
export function inferTerms(text: string, turn: number, to: 'all' | PlayerId = 'all'): PromiseTerms {
  const t = String(text ?? '')
  const word: PromiseTerms = { kind: 'word', byTurn: Number.MAX_SAFE_INTEGER }
  if (!t.trim() || NEG.test(t)) return word
  const lower = t.toLowerCase()
  const pounds = POUNDS.exec(t)
  if (pounds && to !== 'all' && /\b(give|send|pay|repay|lend|loan|hand|transfer|gift|front|slip|stump|cover|return)\b/.test(lower)) {
    const n = Number(pounds[1] ?? pounds[2])
    if (n > 0) return { kind: 'give_cash', n, byTurn: deadline(lower, turn, turn + 1) }
  }
  if (to !== 'all' && /\b(give|send|hand|transfer|gift|pass)\b/.test(lower) && /\b(share|enterprise|workshop|shipyard|luxury|promise card|stock)\b/.test(lower)) {
    const item: PromiseTerms['item'] = /\bshare|stock\b/.test(lower) ? 'share' : /\b(enterprise|workshop|shipyard|luxury)\b/.test(lower) ? 'enterprise' : 'any'
    return { kind: 'give_item', item, byTurn: deadline(lower, turn, turn + 1) }
  }
  const vote = /\bvote\s+(for|with|in favou?r of|against)\b|\boppose (the|your|this) (law|bill)\b/.exec(lower)
  if (vote) {
    const against = vote[1] === 'against' || vote[0].startsWith('oppose')
    const law = /\b(?:law|bill|act)\s+(?:of\s+)?([a-z][a-z' ]{2,28}?)(?:[.,;:!?]|\s+(?:and|but|if|when|next|this|then)\b|$)/.exec(lower)?.[1]?.trim()
    return { kind: 'vote', side: against ? 'against' : 'for', ...(law ? { law } : {}), byTurn: deadline(lower, turn, turn) }
  }
  if (/\b(nepotism|extra (debt )?advance)\b/.test(lower) && /\b(refuse|withhold|block|veto|deny|oppose)\b/.test(lower)) {
    return { kind: 'consent', consent: false, byTurn: deadline(lower, turn, turn) }
  }
  if (/\b(nepotism|extra (debt )?advance|advancing (company )?debt)\b/.test(lower) && /\b(consent|agree|allow|approve|permit|accept|yes|back)\b/.test(lower)) {
    return { kind: 'consent', consent: true, byTurn: deadline(lower, turn, turn) }
  }
  return word
}

/** Normalise terms an author (UI form, model) attached: unknown or malformed pieces fall back to 'word'. */
export function cleanTerms(raw: unknown, turn: number): PromiseTerms | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  const kind = o.kind
  const by = typeof o.byTurn === 'number' && Number.isFinite(o.byTurn) ? Math.max(turn, Math.trunc(o.byTurn)) : undefined
  if (kind === 'give_cash') {
    const n = Math.trunc(Number(o.n))
    return n > 0 && n <= 999 ? { kind, n, byTurn: by ?? turn + 1 } : { kind: 'word', byTurn: Number.MAX_SAFE_INTEGER }
  }
  if (kind === 'give_item') return { kind, item: o.item === 'enterprise' || o.item === 'share' ? o.item : 'any', byTurn: by ?? turn + 1 }
  if (kind === 'vote') return { kind, side: o.side === 'against' ? 'against' : 'for', ...(typeof o.law === 'string' && o.law.trim() ? { law: o.law.trim().toLowerCase().slice(0, 40) } : {}), byTurn: by ?? turn }
  if (kind === 'consent') return { kind, consent: o.consent !== false, byTurn: by ?? turn }
  return { kind: 'word', byTurn: Number.MAX_SAFE_INTEGER }
}

export function newPromise(id: number, turn: number, atAction: number, from: PlayerId, to: 'all' | PlayerId, text: string, terms?: PromiseTerms | null): PromiseEntry {
  let t = terms ?? inferTerms(text, turn, to)
  if (to === 'all' && (t.kind === 'give_cash' || t.kind === 'give_item')) t = { kind: 'word', byTurn: Number.MAX_SAFE_INTEGER }
  return { id, turn, atAction, from, to, text, terms: t, status: 'open', private: to !== 'all' }
}

/** One line for the checkable terms ("give £3 by turn 4", "vote for the law", "consent to nepotism"). */
export function termsText(t: PromiseTerms): string {
  switch (t.kind) {
    case 'give_cash': return `give £${t.n} by turn ${t.byTurn}`
    case 'give_item': return `hand over ${t.item === 'any' || !t.item ? 'an item' : t.item === 'share' ? 'a share' : 'an enterprise'} by turn ${t.byTurn}`
    case 'vote': return `vote ${t.side}${t.law ? ` the law "${t.law}"` : ' the law'}${t.byTurn < Number.MAX_SAFE_INTEGER ? ` by turn ${t.byTurn}` : ''}`
    case 'consent': return `${t.consent ? 'consent' : 'refuse'} when asked (by turn ${t.byTurn})`
    default: return 'a word (not checkable)'
  }
}
export const isCheckable = (t: PromiseTerms): boolean => t.kind !== 'word'

// ───────────────────────────── watching the game ─────────────────────────────
export interface MoveEvent {
  action: Action
  before: GameState
  after: GameState
}
const ITEM_XFER: Record<string, 'enterprise' | 'share' | 'any'> = { xfer_enterprise: 'enterprise', xfer_share: 'share', xfer_firm_share: 'share', xfer_promise: 'any', xfer_blackmail: 'any' }
const norm = (s: unknown): string => String(s ?? '').toLowerCase().replace(/[_\-]+/g, ' ').replace(/\s+/g, ' ').trim()

const settle = (p: PromiseEntry, status: PromiseStatus, turn: number, note: string): PromiseEntry => ({ ...p, status, by: 'auto', note, resolvedTurn: turn })

/** What one applied action means for one open promise (null = nothing). */
function judge(p: PromiseEntry, ev: MoveEvent): PromiseEntry | null {
  const a = ev.action
  const turn = ev.before.turn
  if (p.status !== 'open' || a.player !== p.from || p.terms.kind === 'word') return null
  const t = p.terms
  const toMe = (x: unknown): boolean => p.to === 'all' || x === p.to
  switch (t.kind) {
    case 'give_cash': {
      if (a.type !== 'xfer_cash' || a.from !== p.from || a.to !== p.to) return null
      const progress = (p.progress ?? 0) + Math.max(0, Number(a.amount) || 0)
      return progress >= (t.n ?? 1) ? { ...settle(p, 'kept', turn, `£${progress} handed over`), progress } : { ...p, progress, note: `£${progress} of £${t.n} handed over` }
    }
    case 'give_item': {
      const cls = ITEM_XFER[a.type]
      if (!cls || a.from !== p.from || !toMe(a.to)) return null
      if (t.item && t.item !== 'any' && cls !== t.item) return null
      return settle(p, 'kept', turn, `${a.type.replace('xfer_', '')} handed over`)
    }
    case 'vote': {
      if (a.type !== 'parl_vote') return null
      const law = (ev.before.pending?.data as { law?: unknown } | undefined)?.law
      if (t.law && !norm(law).includes(norm(t.law)) && !norm(t.law).includes(norm(law))) return null
      return a.side === t.side ? settle(p, 'kept', turn, `voted ${a.side}`) : settle(p, 'broken', turn, `voted ${a.side === 'none' ? 'for nobody (abstained)' : a.side}`)
    }
    case 'consent': {
      if (a.type === 'hiring_consent' && typeof a.consent === 'boolean') return a.consent === (t.consent !== false) ? settle(p, 'kept', turn, a.consent ? 'consented' : 'refused') : settle(p, 'broken', turn, a.consent ? 'consented' : 'refused')
      if (a.type === 'consent' || a.type === 'refuse') {
        const gave = a.type === 'consent'
        if (ev.before.pending?.kind !== 'ops_chairman_consent') return null
        return gave === (t.consent !== false) ? settle(p, 'kept', turn, gave ? 'consented' : 'refused') : settle(p, 'broken', turn, gave ? 'consented' : 'refused')
      }
      return null
    }
  }
  return null
}

/** Feed one applied action to the ledger. Returns the new array and the entries whose status changed. */
export function observeMove(entries: PromiseEntry[], ev: MoveEvent): { entries: PromiseEntry[]; changed: PromiseEntry[] } {
  const changed: PromiseEntry[] = []
  let any = false
  const out = entries.map((p) => {
    const n = judge(p, ev)
    if (!n) return p
    any = true
    if (n.status !== p.status) changed.push(n)
    return n
  })
  return { entries: any ? out : entries, changed }
}

/** The clock moved (call after each applied action, cheap): open checkable promises whose deadline turn has passed are settled. */
export function sweep(entries: PromiseEntry[], state: GameState): { entries: PromiseEntry[]; changed: PromiseEntry[] } {
  const over = state.phase === 'over'
  const changed: PromiseEntry[] = []
  let any = false
  const out = entries.map((p) => {
    if (p.status !== 'open') return p
    // a promise still open when the game ends can no longer be kept or broken: moot (words that were never checkable, and deadlines the game ended before)
    if (p.terms.kind === 'word') {
      if (!over) return p
      any = true
      const m = settle(p, 'moot', state.turn, 'the game ended with it still open')
      changed.push(m)
      return m
    }
    if (!(state.turn > p.terms.byTurn || over)) return p
    any = true
    const pastDeadline = state.turn > p.terms.byTurn
    const n =
      (p.terms.kind === 'give_cash' || p.terms.kind === 'give_item') && !pastDeadline
        ? settle(p, 'moot', state.turn, 'the game ended before its deadline')
        : p.terms.kind === 'give_cash' || p.terms.kind === 'give_item'
          ? settle(p, 'broken', state.turn, p.terms.kind === 'give_cash' ? `only £${p.progress ?? 0} of £${p.terms.n} arrived by turn ${p.terms.byTurn}` : `nothing arrived by turn ${p.terms.byTurn}`)
          : settle(p, 'moot', state.turn, 'the occasion never came')
    changed.push(n)
    return n
  })
  return { entries: any ? out : entries, changed }
}

/** The author's own marking (kept / broken / withdrawn). Only an open promise changes, only by its author. */
export function markPromise(entries: PromiseEntry[], id: number, status: PromiseStatus, by: PlayerId, turn: number): { entries: PromiseEntry[]; changed: PromiseEntry | null } {
  const i = entries.findIndex((p) => p.id === id)
  const p = entries[i]
  if (!p || p.status !== 'open' || p.from !== by || status === 'open') return { entries, changed: null }
  const n: PromiseEntry = { ...p, status, by: 'author', resolvedTurn: turn }
  return { entries: [...entries.slice(0, i), n, ...entries.slice(i + 1)], changed: n }
}

// ───────────────────────────── reading the ledger ─────────────────────────────
/** May `seat` (a player) read this entry? Public ones: everybody; a DM promise: the two parties. `all` = nobody is a player here (spectating) or reveal-all. */
export const canReadPromise = (p: PromiseEntry, seat: PlayerId | null, all = false): boolean => all || !p.private || (seat !== null && (p.from === seat || p.to === seat))

export interface Reputation {
  kept: number
  broken: number
  withdrawn: number
  open: number
  moot: number
}
export function reputation(entries: PromiseEntry[], seat: PlayerId, as: PlayerId | null, all = false): Reputation {
  const r: Reputation = { kept: 0, broken: 0, withdrawn: 0, open: 0, moot: 0 }
  for (const p of entries) if (p.from === seat && canReadPromise(p, as, all)) r[p.status]++
  return r
}

const clip = (s: string, n: number): string => (s.length <= n ? s : s.slice(0, Math.max(0, n - 1)).trimEnd() + '…')
const nameOf = (s: GameState, seat: number): string => s.players[seat]?.name ?? `seat ${seat}`

/**
 * The ledger as prompt lines for one agent seat (public record plus the DM promises it is a party to): open promises first (newest), then the record of each seat
 * (kept / broken). Deterministic, short, and empty when nothing was ever promised. `max` bounds the number of promise lines.
 */
export function ledgerLines(entries: PromiseEntry[], state: GameState, seat: PlayerId, max = 10): string[] {
  const vis = entries.filter((p) => canReadPromise(p, seat))
  if (!vis.length) return []
  const L: string[] = []
  const status = (p: PromiseEntry): string => (p.status === 'open' ? (isCheckable(p.terms) ? 'OPEN, checked by the app' : 'OPEN, unchecked') : `${p.status.toUpperCase()}${p.note ? ` (${p.note})` : ''}`)
  const rows = [...vis.filter((p) => p.status === 'open'), ...vis.filter((p) => p.status !== 'open')].slice(0, max)
  for (const p of rows) {
    const who = p.from === seat ? 'You' : nameOf(state, p.from)
    const to = p.to === 'all' ? 'the table' : p.to === seat ? 'you' : nameOf(state, p.to)
    L.push(`T${p.turn} ${who} promised ${to}${p.private ? ' (private)' : ''}, saying '${clip(p.text, 100)}' (${status(p)})`)
  }
  const seats = [...new Set(vis.map((p) => p.from))].sort((a, b) => a - b)
  const rec = seats.map((s) => {
    const r = reputation(vis, s, seat)
    return `${s === seat ? 'You' : nameOf(state, s)}: kept ${r.kept}, broken ${r.broken}, still open ${r.open}${r.withdrawn ? `, withdrawn ${r.withdrawn}` : ''}`
  })
  L.push('Record: ' + rec.join(' | '))
  return L
}
