// Beat helpers for Revenue / London Attrition / Bonuses / Upkeep & Refresh (see src/beats.ts and engine/NOTES/beats_revenue.md).
// Everything here is read-only narration: it never touches the RNG or the real state, and does nothing unless apply() was called with { beats: true }.
import { cloneJson } from '../clone.js'
import { OFFICE_DEFS } from '../data/index.js'
import { playerName, type BeatKind, type Flow } from '../beats.js'
import type { Game } from '../game.js'
import { adjustStanding } from '../mech/basic.js'
import type { GameState, PlayerId, Presidency } from '../types.js'

export const pound = (n: number): string => `£${n}`
export const presName = (p: Presidency): string => `${p[0]!.toUpperCase()}${p.slice(1)}`
export const playerAnchor = (p: PlayerId): string => `player:${p}`
export const officeAnchor = (o: string): string => `office:${o}`
export const firmAnchor = (p: PlayerId): string => `firm:${p}`
export const plural = (n: number, one: string, many = one + 's'): string => `${n} ${n === 1 ? one : many}`
export { playerName }

/**
 * Emit a beat whose snapshot is the CURRENT state with `patch` applied to the copy (the real state is never touched).
 * Revenue pays its expenses category by category in the beats although the engine deducts them in one go; the patch shows the Balance after each step.
 * No-op unless beats are on.
 */
export function beatAt(g: Game, patch: ((s: GameState) => void) | null, kind: BeatKind, data: Record<string, unknown>, text: string, actor?: PlayerId | null): void {
  if (!g.beatsOn) return
  const st = cloneJson(g.s)
  patch?.(st)
  const a = actor !== undefined ? actor : typeof data.player === 'number' ? (data.player as number) : null
  g.beats.push({ i: g.beats.length, kind, phase: g.s.phase, actor: a, text, data, state: st })
}

/** `data` fields every money-moving beat of this module carries: the first flow as from / to / amount, plus the full `flows` list. */
export function flowFields(flows: Flow[]): { from?: string; to?: string; flows: Flow[] } {
  const f0 = flows[0]
  return f0 ? { from: f0.from, to: f0.to, flows } : { flows }
}

/**
 * Move the Standing marker (== adjustStanding) and narrate it (standing beat, flagged `failed` when this very move failed the Company).
 * Returns nothing; the real state is changed exactly as adjustStanding does.
 */
export function moveStanding(g: Game, delta: number, reason: string, text?: string): void {
  const c = g.s.company
  const before = c.standing
  const wasFailed = g.s.companyFailed
  adjustStanding(g, delta, reason)
  if (!g.beatsOn) return
  const after = c.standing
  const failed = !wasFailed && g.s.companyFailed
  if (after === before && !failed) return
  const moved = after - before
  const base = text ?? `Company Standing ${moved < 0 ? 'falls' : 'rises'} from ${before} to ${after}: ${reason}.`
  g.beat('standing', { before, after, delta: moved, reason, ...(failed ? { failed: true } : {}) }, failed ? `${base} THE COMPANY HAS FAILED.` : base)
}

// ───────────────────────────── catch-all for money moved by code that has no beats of its own ─────────────────────────────
const NARRATED_PHASES = new Set<string>(['events', 'revenue', 'bonuses', 'upkeep', 'london', 'operation'])
/** Every tracked money pot (Balance, family cash, office treasuries, firm treasuries) of a state. */
export function trackedMoney(s: GameState): Record<string, number> {
  const L: Record<string, number> = { balance: s.company.balance }
  for (const p of s.players) {
    L[playerAnchor(p.id)] = p.cash
    if (p.firm) L[firmAnchor(p.id)] = p.firm.london + p.firm.india
  }
  for (const [o, off] of Object.entries(s.offices)) L[officeAnchor(o)] = off.treasury
  return L
}
function anchorLabel(s: GameState, a: string): string {
  if (a === 'balance') return 'the Company Balance'
  if (a === 'bank') return 'the bank'
  if (a === 'debt') return 'the emergency loans'
  const [kind, id] = a.split(':')
  if (kind === 'player') return playerName(s, Number(id))
  if (kind === 'firm') return `${playerName(s, Number(id))}'s firm`
  if (kind === 'office') return `the treasury of the ${OFFICE_DEFS[id as keyof typeof OFFICE_DEFS]?.name ?? 'office'}`
  return a
}
/**
 * Run `fn` and, if it moved money that no beat inside it narrated, emit ONE `money` beat with exact `flows` (the pots that lost money pay the pots that gained it;
 * what is left over goes to / comes from the bank). "Narrated" = already in the snapshot of the last beat `fn` emitted. Used for Crown favors, firm emergency
 * measures and other code without beats of its own. A plain call to `fn` when beats are off or the phase is not one the cinema plays.
 */
export function watchMoney(g: Game, reason: string, label: string, fn: () => void, actor?: PlayerId | null): void {
  if (!g.beatsOn || !NARRATED_PHASES.has(g.s.phase)) return fn() // only the phases the cinema plays (other phases do not narrate their money)
  const n0 = g.beats.length
  const before = trackedMoney(g.s)
  const debt0 = g.s.company.debt
  fn()
  const base = g.beats.length > n0 ? trackedMoney(g.beats[g.beats.length - 1]!.state) : before
  const after = trackedMoney(g.s)
  const ups: { a: string; n: number }[] = []
  const downs: { a: string; n: number }[] = []
  for (const k of new Set([...Object.keys(base), ...Object.keys(after)])) {
    const d = (after[k] ?? 0) - (base[k] ?? 0)
    if (d > 0) ups.push({ a: k, n: d })
    else if (d < 0) downs.push({ a: k, n: -d })
  }
  const flows: Flow[] = []
  for (const dn of downs) {
    for (const up of ups) {
      if (dn.n === 0) break
      const m = Math.min(dn.n, up.n)
      if (m === 0) continue
      flows.push({ from: dn.a, to: up.a, amount: m, reason })
      dn.n -= m
      up.n -= m
    }
    if (dn.n > 0) flows.push({ from: dn.a, to: 'bank', amount: dn.n, reason })
  }
  const source = g.s.company.debt > debt0 ? 'debt' : 'bank' // emergency loans paid for it
  for (const up of ups) if (up.n > 0) flows.push({ from: source, to: up.a, amount: up.n, reason })
  if (flows.length === 0) return
  const s = g.s
  const f0 = flows[0]!
  const touchesBalance = flows.some((f) => f.from === 'balance' || f.to === 'balance')
  const text = `${label}: ${flows.map((f) => `${pound(f.amount)} goes from ${anchorLabel(s, f.from)} to ${anchorLabel(s, f.to)}`).join('; ')}.`
  g.beat('money', { from: f0.from, to: f0.to, amount: f0.amount, reason, flows, ...(touchesBalance ? { balanceBefore: base.balance ?? 0, balanceAfter: s.company.balance } : {}) }, text, actor)
}
