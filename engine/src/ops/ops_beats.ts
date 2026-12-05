// Beat helpers for the Company Operation modules (see src/beats.ts and engine/NOTES/beats_ops.md).
// Everything here is read-only narration: it never touches the RNG or the state, and does nothing unless the apply() was called with { beats: true }.
import { ALLIANCE_BY_ID, OFFICE_DEFS, ORDER_DEFS } from '../data/index.js'
import { diceWord, orderLabel, playerName, regionName, trophyWord, type Flow, type OpTopic } from '../beats.js'
import type { Game } from '../game.js'
import type { ArmyPiece, OfficeId, PlayerId, Presidency, RegionId } from '../types.js'

export const presName = (p: Presidency): string => `${p[0]!.toUpperCase()}${p.slice(1)}`
export const officeLabel = (o: OfficeId): string => OFFICE_DEFS[o]?.name ?? String(o)
export const officeAnchor = (o: OfficeId): string => `office:${o}`
export const playerAnchor = (p: PlayerId): string => `player:${p}`
export const pound = (n: number): string => `£${n}`
export const zoneName = (z: string): string => (z === 'W' ? 'western' : z === 'S' ? 'southern' : z === 'E' ? 'eastern' : z === 'china' ? 'China' : z)
export { diceWord, orderLabel, playerName, regionName, trophyWord }
export const cap = (t: string): string => (t ? t[0]!.toUpperCase() + t.slice(1) : t)
export const orderRegion = (id: string): RegionId => ORDER_DEFS[id]!.region

/** "a regiment", "Player 2's officer", "the Sikhs". */
export function pieceLabel(g: Game, pc: ArmyPiece): string {
  if (pc.kind === 'regiment') return 'a regiment'
  if (pc.kind === 'alliance') return ALLIANCE_BY_ID[pc.id]?.name ?? 'an alliance'
  return `${playerName(g.s, pc.owner)}'s officer`
}
/** "2 regiments, Player 1's officer, the Sikhs". */
export function piecesLabel(g: Game, pcs: ArmyPiece[]): string {
  const counts = new Map<string, number>()
  for (const pc of pcs) {
    const k = pc.kind === 'regiment' ? 'regiment' : pc.kind === 'alliance' ? (ALLIANCE_BY_ID[pc.id]?.name ?? 'an alliance') : `officer:${pc.owner}`
    counts.set(k, (counts.get(k) ?? 0) + 1)
  }
  return [...counts]
    .map(([k, n]) => {
      if (k === 'regiment') return n === 1 ? 'a regiment' : `${n} regiments`
      if (k.startsWith('officer:')) {
        const who = playerName(g.s, Number(k.slice(8)))
        return n === 1 ? `${who}'s officer` : `${n} of ${who}'s officers`
      }
      return k
    })
    .join(', ')
}
/** Structured description of committed pieces (index into the Army, kind, owner / alliance id, dice). */
export function pieceInfo(g: Game, pc: ArmyPiece, index: number): { index: number; kind: 'officer' | 'regiment' | 'alliance'; owner?: PlayerId; id?: string; name?: string; dice: number } {
  if (pc.kind === 'officer') return { index, kind: 'officer', owner: pc.owner, dice: 1 }
  if (pc.kind === 'regiment') return { index, kind: 'regiment', dice: 1 }
  const a = ALLIANCE_BY_ID[pc.id]!
  return { index, kind: 'alliance', id: pc.id, name: a.name, dice: a.strength }
}

/** Emit a money beat (kind 'payout' by default). `extra` is merged into data. Amount 0 emits nothing. */
export function moneyBeat(
  g: Game,
  kind: 'payout' | 'debt',
  flows: Flow[],
  text: string,
  extra: Record<string, unknown> = {},
  actor?: PlayerId | null,
): void {
  if (!g.beatsOn) return
  flows = flows.filter((f) => f.amount > 0)
  if (flows.length === 0) return
  const delta = flows.reduce((n, f) => n + (f.to === 'balance' ? f.amount : 0) - (f.from === 'balance' ? f.amount : 0), 0)
  const touchesBalance = flows.some((f) => f.to === 'balance' || f.from === 'balance')
  const balanceAfter = g.s.company.balance
  const f0 = flows[0]!
  const data: Record<string, unknown> = {
    from: f0.from,
    to: f0.to,
    amount: f0.amount,
    reason: f0.reason,
    ...extra,
    flows,
    ...(touchesBalance ? { balanceBefore: balanceAfter - delta, balanceAfter } : {}),
  }
  g.beat(kind, data, cap(text), actor)
}
/** Shorthand: one flow, one payout beat. */
export function payout(g: Game, from: string, to: string, amount: number, reason: string, text: string, extra: Record<string, unknown> = {}, actor?: PlayerId | null): void {
  moneyBeat(g, 'payout', [{ from, to, amount, reason }], text, { ...extra, ...(extra.player === undefined && typeof actor === 'number' ? { player: actor } : {}) }, actor)
}
/** An op_effect beat (non-money result). */
export function effect(g: Game, topic: OpTopic, text: string, data: Record<string, unknown> = {}, actor?: PlayerId | null): void {
  if (!g.beatsOn) return
  g.beat('op_effect', { topic, ...data }, cap(text), actor)
}

/**
 * Run `fn` (an enterprise power that may pay a player, e.g. Foundry / Shipbuilders in phases/cards_prestige.ts) and report every family treasury that grew as a payout beat.
 * Does nothing special when beats are off.
 */
export function watchCash(g: Game, reason: string, label: string, fn: () => void): void {
  if (!g.beatsOn) return fn()
  const before = g.s.players.map((p) => p.cash)
  fn()
  const flows: Flow[] = []
  g.s.players.forEach((p, i) => {
    const d = p.cash - before[i]!
    if (d > 0) flows.push({ from: 'bank', to: `player:${p.id}`, amount: d, reason })
  })
  if (flows.length === 0) return
  const who = flows.map((f) => `${playerName(g.s, Number(f.to.slice(7)))} takes £${f.amount}`).join(', ')
  moneyBeat(g, 'payout', flows, `${label}: ${who}`, { player: Number(flows[0]!.to.slice(7)) })
}
