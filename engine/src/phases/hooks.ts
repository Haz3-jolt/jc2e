// Cross-cutting rule hooks that depend on cards in play (spouse restrictions, law modifiers).
// Phase modules call these instead of hard-coding card text. The cards/laws modules own the full behaviour;
// these are the minimal, well-understood pieces needed by the core loop.
import { PRESTIGE, PRIZES } from '../data/index.js'
import type { Game } from '../game.js'
import type { FamilyAction, GameState, PlayerId } from '../types.js'
import { applyTakeEffects, brokerAllows } from './cards_prestige.js'
import { cs } from './cards_state.js'

// Crown Handbook p2: the Crown automaton ignores the text effects of Spouse cards (it keeps their retirement discounts and VP).
const has = (g: Game, p: PlayerId, spouse: string) => !g.s.players[p]!.isCrown && g.s.players[p]!.spouses.includes(spouse)

/** Prize indexes a player may retire to. */
export function allowedPrizes(g: Game, p: PlayerId): number[] {
  let all = PRIZES.map((z) => z.index)
  if (has(g, p, 'spouse_lord_highgate')) all = all.filter((i) => PRIZES[i]!.vp >= 8) // "only the 8 or 12 victory point prizes"
  return all
}

/** Reason a family action is forbidden for this player by a spouse, or null. `viaExtra`: the action is a law's extra action. */
export function familyActionBlocked(g: Game, p: PlayerId, action: FamilyAction, viaExtra = false): string | null {
  if (action === 'enlist_officer' && has(g, p, 'spouse_william_collins') && !viaExtra) return 'William Collins forbids enlisting officers'
  if (action === 'enlist_writer' && has(g, p, 'spouse_mr_rochester') && !viaExtra) return 'Mr. Rochester forbids enlisting writers'
  if (action === 'purchase_workshop' && has(g, p, 'spouse_john_thorpe')) return 'John Thorpe forbids workshops'
  if (action === 'purchase_shipyard' && has(g, p, 'spouse_violet_effingham')) return 'Violet Effingham forbids shipyards'
  if (action === 'seek_share' && has(g, p, 'spouse_joseph_sedley')) return 'Joseph Sedley forbids Company shares'
  return null
}

/** Called after a player takes a prestige/blackmail card (spouse side effects etc.). */
export function onTakePrestige(g: Game, p: PlayerId, id: string): void {
  applyTakeEffects(g, p, id) // Glencora, Esther, Newcome, Sedley, forced trades, scandal-on-take offer
}

/** Extra retirement discounts from Letters of Introduction (equal to every other player's spouse discounts) while it is active. */
export function extraDiscounts(s: GameState, p: PlayerId): { id: string; amount: number }[] {
  const l = cs(s).letters[p]
  if (!l) return []
  const active = (s.phase === 'london' && l.phase === 'london' && l.turn === s.turn) || (s.phase === 'final' && l.phase === 'final')
  if (!active) return []
  const out: { id: string; amount: number }[] = []
  for (const o of s.players) {
    if (o.id === p) continue
    for (const sp of o.spouses) if ((PRESTIGE[sp]?.discount ?? 0) > 0) out.push({ id: `letters:${o.id}:${sp}`, amount: PRESTIGE[sp]!.discount })
  }
  return out
}

/** Why `p` may not take display card `id` (spouse restriction), or null. Esther Summerson cannot take blackmail. */
export function cannotTakeCard(g: Game, p: PlayerId, id: string): string | null {
  if (id.startsWith('bm_') && has(g, p, 'spouse_esther_summerson')) return 'Esther Summerson forbids taking blackmail cards'
  return null
}

/** Price of a Stock Exchange slot for a player (Stock Broker enterprise: every space costs £?). */
export function seekSharePrice(g: Game, p: PlayerId, _slot: number, base: number): number {
  // Stock Broker: "when seeking shares, treat every space as if it costs £1" (owner, or a player the owner permitted this turn)
  return brokerAllows(g.s, p) ? Math.min(base, 1) : base
}
