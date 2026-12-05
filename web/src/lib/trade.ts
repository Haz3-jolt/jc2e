// Pure trade logic: bundles, availability, planning a deal as a sequence of the engine's own xfer_* side actions, and effects.
// The UI never constructs an action: every step of a plan is an element of legalSideActions(state) at that moment
// (cash is moved with the engine's "£1" and "all my cash" options). A plan is validated by applying it to a copy first.
import { BLACKMAIL, PRESTIGE } from '../../../engine/src/data/index.js'
import { apply, legalSideActions } from '../../../engine/src/engine.js'
import { availablePieces, sharesOf } from '../../../engine/src/mech/basic.js'
import { enterpriseVotes, powerOf, powerValueOf } from '../../../engine/src/mech/scoring.js'
import { receiveBlocked } from '../../../engine/src/phases/cards_prestige.js'
import type { Action, EnterpriseState, GameState, PlayerId, PromiseCard } from '../../../engine/src/types.js'
import { playerName } from './format.js'

// ───────────────────────────── bundles ─────────────────────────────
/** Things one family hands over in a deal. */
export interface Bundle {
  cash: number
  enterprises: string[]
  /** Company shares (count) */
  shares: number
  promises: string[]
  blackmail: string[]
  /** firm shares, one entry per share: the firm manager's id */
  firmShares: number[]
}
export const emptyBundle = (): Bundle => ({ cash: 0, enterprises: [], shares: 0, promises: [], blackmail: [], firmShares: [] })
export const bundleIsEmpty = (b: Bundle): boolean =>
  b.cash === 0 && b.shares === 0 && b.enterprises.length + b.promises.length + b.blackmail.length + b.firmShares.length === 0
export const bundleCount = (b: Bundle): number => (b.cash > 0 ? 1 : 0) + (b.shares > 0 ? 1 : 0) + b.enterprises.length + b.promises.length + b.blackmail.length + b.firmShares.length
/** `from` gives `give` to `to` and receives `get` from them. */
export interface Deal {
  from: PlayerId
  to: PlayerId
  give: Bundle
  get: Bundle
}
export const mirrorDeal = (d: Deal): Deal => ({ from: d.to, to: d.from, give: d.get, get: d.give })

// ───────────────────────────── describing items ─────────────────────────────
export interface EntInfo {
  name: string
  /** manifest key of the printed icon for this kind of enterprise */
  icon: string
  votes: number
  vp: number
  /** £ per turn in the Bonuses phase */
  income: number
  /** value (0-2) of the enterprise's type on the Power track right now */
  power: number
  /** one line of rules text */
  text: string
}
export function entInfo(s: GameState, e: EnterpriseState): EntInfo {
  const power = powerValueOf(s, e.type)
  switch (e.kind) {
    case 'workshop':
      return { name: 'Workshop', icon: 'icons/icon_manufacturing', votes: 2, vp: 0, income: e.invested ? 0 : 1, power, text: e.invested ? 'Invested in a firm (keeps its 2 votes).' : '£1 bonus every turn; 1 VP at the end if the Company fails.' }
    case 'shipyard': {
      const fitted = !!e.ship && s.ships[e.ship]?.location !== 'yard'
      return { name: `Shipyard${e.ship ? `, ${e.ship}` : ''}`, icon: 'icons/icon_shipping', votes: 1, vp: 0, income: fitted ? 1 : 0, power, text: fitted ? 'Its ship is fitted: £1 bonus every turn.' : 'No ship fitted yet: no bonus until one sails.' }
    }
    case 'luxury':
      return { name: 'Luxury', icon: 'icons/icon_social', votes: 0, vp: 2, income: 0, power, text: '2 VP (they move with the card) and a window-tax icon.' }
    default: {
      const d = PRESTIGE[e.id]
      return { name: d?.name ?? 'Prestige enterprise', icon: 'icons/icon_vote', votes: d?.votes ?? 0, vp: d?.vp ?? 0, income: 0, power: power + (d?.power ?? 0), text: d?.text ?? '' }
    }
  }
}

export interface BlackmailInfo {
  name: string
  text: string
  power: number
  /** is the face of this card visible to `as`? */
  known: boolean
}
const peekedBy = (s: GameState, id: string): number[] => ((s.ext.cards as { peek?: Record<string, number[]> } | undefined)?.peek?.[id] ?? [])
/** May family `as` see which blackmail card `id` (held face-down by `owner`) is? Never mutates the state. */
export function knowsBlackmail(s: GameState, as: PlayerId | null, owner: PlayerId, id: string, revealAll = false): boolean {
  if (revealAll) return true
  const held = s.players[owner]?.blackmail.find((b) => b.id === id)
  if (held?.faceUp) return true
  return as !== null && (as === owner || peekedBy(s, id).includes(as))
}
export function blackmailInfo(s: GameState, as: PlayerId | null, owner: PlayerId, id: string, revealAll = false): BlackmailInfo {
  const known = knowsBlackmail(s, as, owner, id, revealAll)
  const d = BLACKMAIL[id]
  return known && d ? { name: d.name, text: d.text, power: d.power, known } : { name: 'Face-down blackmail card', text: 'Nobody but its owner (and anyone they let peek) knows what it is.', power: 0, known: false }
}

export type PromiseKind = PromiseCard['kind']
export const PROMISE_TITLES: Record<PromiseKind, string> = {
  take_2_or_less: 'Take £2 or less',
  take_london_card: 'Take a card from the London Display',
  officeholder_bonus: "Take my officeholder's bonus",
  vote_with_enterprises: 'Vote with my enterprises',
  consent_nepotism: 'My consent for nepotism',
}
export const PROMISE_WHEN: Record<PromiseKind, string> = {
  take_2_or_less: 'Any time.',
  take_london_card: "Only at the start of the guarantor's Prestige Cards step in the London Season.",
  officeholder_bonus: 'Only during the Company Operation phase, after the guarantor earned a bonus.',
  vote_with_enterprises: 'Holding the card is enough: you cast their enterprise votes yourself when Parliament votes.',
  consent_nepotism: 'Only while an office is being hired and you are the hiring player.',
}
/** what a promise card does, with the guarantor's name and (where it matters) current numbers */
export function promiseEffect(s: GameState, c: PromiseCard): string {
  const g = playerName(s, c.guarantor)
  switch (c.kind) {
    case 'take_2_or_less':
      return `Take £2 from ${g} (or all they have if less: they hold £${s.players[c.guarantor]?.cash ?? 0}).`
    case 'take_london_card':
      return `Before ${g} chooses in the London Season, take any card from the Display, with all its effects.`
    case 'officeholder_bonus': {
      const ledger = ((s.ext.cards as { bonusLedger?: { turn: number; player: number; amount: number }[] } | undefined)?.bonusLedger ?? []).filter((b) => b.turn === s.turn && b.player === c.guarantor)
      const total = ledger.reduce((n, b) => n + b.amount, 0)
      return `Take the personal bonus ${g}'s officeholders earned this Operation phase${total ? ` (£${total} so far)` : ''}, up to their cash.`
    }
    case 'vote_with_enterprises':
      return `When you vote in Parliament you may also cast the votes of ${g}'s enterprises (${enterpriseVotes(s, c.guarantor)} now).`
    case 'consent_nepotism':
      return `Hire a relative of the candidate's family: ${g}'s consent to nepotism is waived for that hire.`
  }
}
export function promiseLabel(s: GameState, c: PromiseCard): string {
  return `${PROMISE_TITLES[c.kind]} (${playerName(s, c.guarantor)})`
}

export function entLabel(s: GameState, e: EnterpriseState): string {
  return entInfo(s, e).name
}

// ───────────────────────────── availability ─────────────────────────────
export interface Avail<T> {
  item: T
  ok: boolean
  /** why it cannot go to this person */
  reason?: string
}
export interface Giveable {
  cash: number
  enterprises: Avail<EnterpriseState>[]
  shares: number
  sharesReason?: string
  promises: Avail<PromiseCard>[]
  blackmail: Avail<{ id: string }>[]
  firmShares: Avail<number>[]
}
const hasOpt = (side: Action[], f: (a: Action) => boolean): boolean => side.some(f)

/** What `from` could hand to `to` right now, according to the engine's own side-action list. */
export function giveable(s: GameState, side: Action[], from: PlayerId, to: PlayerId): Giveable {
  const toName = playerName(s, to)
  const enterprises = Object.values(s.enterprises)
    .filter((e) => e.owner === from)
    .map((e): Avail<EnterpriseState> => {
      const ok = hasOpt(side, (a) => a.type === 'xfer_enterprise' && a.from === from && a.to === to && a.id === e.id)
      const why = e.kind === 'workshop' || e.kind === 'shipyard' ? receiveBlocked(s, to, e.kind) : null
      return { item: e, ok, reason: ok ? undefined : (why ? `${toName}: ${why}` : 'Cannot be transferred right now') }
    })
  const shares = s.court.filter((x) => x === from).length
  const shareOpt = hasOpt(side, (a) => a.type === 'xfer_share' && a.from === from && a.to === to)
  let sharesReason: string | undefined
  if (shares > 0 && !shareOpt) {
    const why = receiveBlocked(s, to, 'share')
    sharesReason = why ?? (availablePieces(s, to) < 1 ? `${toName} has no free family piece to take a share` : 'Cannot be transferred right now')
  }
  const promises = s.promises
    .filter((c) => c.holder === from)
    .map((c): Avail<PromiseCard> => ({ item: c, ok: hasOpt(side, (a) => a.type === 'xfer_promise' && a.from === from && a.to === to && a.id === c.id) }))
  const blackmail = s.players[from]!.blackmail
    .filter((b) => !b.faceUp)
    .map((b): Avail<{ id: string }> => {
      const ok = hasOpt(side, (a) => a.type === 'xfer_blackmail' && a.from === from && a.to === to && a.id === b.id)
      return { item: { id: b.id }, ok, reason: ok ? undefined : (receiveBlocked(s, to, 'blackmail') ?? `${toName} cannot own blackmail`) }
    })
  const firmShares: Avail<number>[] = []
  for (const f of firmsOf(s)) {
    const n = f.shares.filter((x) => x === from).length
    for (let i = 0; i < n; i++) {
      const ok = hasOpt(side, (a) => a.type === 'xfer_firm_share' && a.from === from && a.to === to && a.firm === f.manager)
      firmShares.push({ item: f.manager, ok, reason: ok ? undefined : `${toName} has no free family piece to take a share` })
    }
  }
  return { cash: s.players[from]!.cash, enterprises, shares, sharesReason, promises, blackmail, firmShares }
}
function firmsOf(s: GameState): { manager: PlayerId; shares: PlayerId[] }[] {
  return s.players.flatMap((p) => (p.firm ? [{ manager: p.id, shares: p.firm.shares }] : []))
}

/** Things nobody can trade (rules p8). */
export const NOT_TRADEABLE = 'Officeholders, writers, officers, pieces on prizes, spouses, passed laws, played (face-up) blackmail, the Prime Minister and trophies cannot be traded. The Chairman’s share stays put.'

// ───────────────────────────── planning ─────────────────────────────
interface Step {
  type: 'xfer_cash' | 'xfer_enterprise' | 'xfer_blackmail' | 'xfer_share' | 'xfer_promise' | 'xfer_firm_share'
  from: PlayerId
  to: PlayerId
  id?: string
  firm?: number
  /** cash: move £1, or everything the giver has */
  cash?: 'one' | 'all'
  text: string
}
function stepsFor(s: GameState, from: PlayerId, to: PlayerId, b: Bundle): Step[] {
  const out: Step[] = []
  const whole = b.cash === s.players[from]!.cash && b.cash > 1
  if (b.cash > 0) {
    if (whole) out.push({ type: 'xfer_cash', from, to, cash: 'all', text: `£${b.cash}` })
    else for (let i = 0; i < b.cash; i++) out.push({ type: 'xfer_cash', from, to, cash: 'one', text: '£1' })
  }
  for (const id of b.enterprises) out.push({ type: 'xfer_enterprise', from, to, id, text: s.enterprises[id] ? entLabel(s, s.enterprises[id]!) : id })
  for (let i = 0; i < b.shares; i++) out.push({ type: 'xfer_share', from, to, text: 'a Company share' })
  for (const m of b.firmShares) out.push({ type: 'xfer_firm_share', from, to, firm: m, text: `a share in ${playerName(s, m)}'s firm` })
  for (const id of b.promises) out.push({ type: 'xfer_promise', from, to, id, text: 'a promise card' })
  for (const id of b.blackmail) out.push({ type: 'xfer_blackmail', from, to, id, text: 'a face-down blackmail card' })
  return out
}
function pick(side: Action[], st: Step, s: GameState): Action | undefined {
  const cands = side.filter((a) => a.type === st.type && a.from === st.from && a.to === st.to && (st.id === undefined || a.id === st.id) && (st.firm === undefined || a.firm === st.firm))
  if (st.type === 'xfer_cash') {
    const cash = s.players[st.from]!.cash
    return cands.find((a) => (st.cash === 'all' ? a.amount === cash : a.amount === 1))
  }
  if (st.type === 'xfer_share') return cands.find((a) => a.immature === false) ?? cands[0]
  return cands[0]
}
function whyNot(s: GameState, st: Step): string {
  const g = playerName(s, st.from)
  const r = playerName(s, st.to)
  switch (st.type) {
    case 'xfer_cash':
      return `${g} does not have that much cash.`
    case 'xfer_enterprise': {
      const e = st.id ? s.enterprises[st.id] : undefined
      if (!e || e.owner !== st.from) return `${g} no longer owns ${e ? entLabel(s, e) : 'that enterprise'}.`
      return (e.kind === 'workshop' || e.kind === 'shipyard' ? receiveBlocked(s, st.to, e.kind) : null) ?? `${entLabel(s, e)} cannot be transferred to ${r}.`
    }
    case 'xfer_share':
      return receiveBlocked(s, st.to, 'share') ?? (availablePieces(s, st.to) < 1 ? `${r} has no free family piece to take the share.` : `${g} has no Company share to trade.`)
    case 'xfer_firm_share':
      return availablePieces(s, st.to) < 1 ? `${r} has no free family piece to take the firm share.` : `${g} has no share in that firm.`
    case 'xfer_blackmail':
      return receiveBlocked(s, st.to, 'blackmail') ?? `${g} does not hold that card face down.`
    case 'xfer_promise':
      return `${g} does not hold that promise card.`
  }
}

export type Plan = { ok: true; actions: Action[]; before: GameState; after: GameState } | { ok: false; error: string }
function run(s: GameState, steps: Step[]): Plan {
  let st = s
  const actions: Action[] = []
  for (const step of steps) {
    const side = legalSideActions(st)
    const a = pick(side, step, st)
    if (!a) return { ok: false, error: whyNot(st, step) }
    try {
      st = apply(st, a).state
    } catch (e) {
      return { ok: false, error: (e as Error).message }
    }
    actions.push(a)
  }
  return { ok: true, actions, before: s, after: st }
}
/** Turn a deal into the engine's own side actions, trying the two orders (a swap of shares may need the first to free a piece). */
export function planDeal(s: GameState, d: Deal): Plan {
  if (d.from === d.to) return { ok: false, error: 'Choose someone else to trade with.' }
  if (bundleIsEmpty(d.give) && bundleIsEmpty(d.get)) return { ok: false, error: 'Nothing in the deal yet.' }
  if (d.give.cash > s.players[d.from]!.cash) return { ok: false, error: `${playerName(s, d.from)} has only £${s.players[d.from]!.cash}.` }
  if (d.get.cash > s.players[d.to]!.cash) return { ok: false, error: `${playerName(s, d.to)} has only £${s.players[d.to]!.cash}.` }
  if (s.phase === 'final' || s.phase === 'over') return { ok: false, error: 'The game is over: no more negotiating.' }
  const give = stepsFor(s, d.from, d.to, d.give)
  const get = stepsFor(s, d.to, d.from, d.get)
  const a = run(s, [...give, ...get])
  if (a.ok) return a
  const b = run(s, [...get, ...give])
  return b.ok ? b : a
}

// ───────────────────────────── effects ─────────────────────────────
export interface Effect {
  cash: number
  vp: number
  votes: number
  power: number
  shares: number
}
export const effectOf = (before: GameState, after: GameState, p: PlayerId): Effect => ({
  cash: after.players[p]!.cash - before.players[p]!.cash,
  vp: after.players[p]!.vp - before.players[p]!.vp,
  votes: enterpriseVotes(after, p) - enterpriseVotes(before, p),
  power: powerOf(after, p) - powerOf(before, p),
  shares: sharesOf(after, p) - sharesOf(before, p),
})
export const signed = (n: number, unit = ''): string => `${n > 0 ? '+' : n < 0 ? '−' : '±'}${Math.abs(n)}${unit}`
/** short phrases for the non-zero parts of an effect */
export function effectLines(e: Effect): { label: string; n: number; text: string }[] {
  const rows: [string, number, string][] = [['Cash', e.cash, '£'], ['VP', e.vp, ' VP'], ['Power', e.power, ' power'], ['Votes', e.votes, ' votes'], ['Shares', e.shares, ' shares']]
  return rows.filter(([, n]) => n !== 0).map(([label, n, u]) => ({ label, n, text: u === '£' ? `${n > 0 ? '+' : '−'}£${Math.abs(n)}` : signed(n, u) }))
}

/** One-line prose list of a bundle ("£3, Workshop, 2 Company shares"). `as` decides whether blackmail faces are named. */
export function bundleText(s: GameState, b: Bundle, owner: PlayerId, as: PlayerId | null, revealAll = false): string {
  const parts: string[] = []
  if (b.cash) parts.push(`£${b.cash}`)
  for (const id of b.enterprises) if (s.enterprises[id]) parts.push(entLabel(s, s.enterprises[id]!))
  if (b.shares) parts.push(`${b.shares} Company share${b.shares > 1 ? 's' : ''}`)
  for (const m of b.firmShares) parts.push(`share in ${playerName(s, m)}'s firm`)
  for (const id of b.promises) {
    const c = s.promises.find((p) => p.id === id)
    if (c) parts.push(promiseLabel(s, c))
  }
  for (const id of b.blackmail) parts.push(blackmailInfo(s, as, owner, id, revealAll).name)
  return parts.join(', ') || 'nothing'
}

/** Drop selections that are no longer valid (state moved on). */
export function pruneBundle(s: GameState, b: Bundle, owner: PlayerId): Bundle {
  return {
    cash: Math.min(b.cash, s.players[owner]?.cash ?? 0),
    enterprises: b.enterprises.filter((id) => s.enterprises[id]?.owner === owner),
    shares: Math.min(b.shares, s.court.filter((x) => x === owner).length),
    promises: b.promises.filter((id) => s.promises.find((c) => c.id === id)?.holder === owner),
    blackmail: b.blackmail.filter((id) => s.players[owner]?.blackmail.some((x) => x.id === id && !x.faceUp)),
    firmShares: b.firmShares.filter((m) => (s.players[m]?.firm?.shares.filter((x) => x === owner).length ?? 0) > 0),
  }
}
