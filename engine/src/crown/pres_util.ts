// Shared helpers of the Presidency Operations Crown policies / favors (Crown Handbook p10-13): table readers, per-turn memo of paid favors.
import { byClimate } from '../data/crown.js'
import type { Game } from '../game.js'
import { presidentHolder } from '../ops/pres_common.js'
import type { Climate, GameState, Presidency } from '../types.js'

export const climateOf = (s: GameState): Climate => s.crown!.climate
/** Climates by name (0 bull, 1 stag, 2 lion, 3 bear, 4 peacock). */
export const isBullStag = (c: Climate): boolean => c <= 1
export const isBearPeacock = (c: Climate): boolean => c >= 3
/** "A Crown Presidency": the Crown holds the President office. */
export const crownIsPresident = (s: GameState, pres: Presidency): boolean => presidentHolder(s, pres) === s.crown?.seat

// ───────────────────────────── handbook tables (numbers come from the verified JSON) ─────────────────────────────
export const adminRequiredDice = (s: GameState): number => byClimate<number>('governor_administer_dice', climateOf(s), 'administer_required_dice')
export const tradeRequiredDice = (s: GameState): number => byClimate<number>('trade_required_dice', climateOf(s), 'trade_required_dice')
export const chinaRequiredDice = (s: GameState): number => byClimate<number>('trade_in_china_required_dice', climateOf(s), 'china_required_dice')
export const deployRequiredDice = (s: GameState, companyControlled: boolean): number =>
  byClimate<number>('deploy_required_dice', climateOf(s), companyControlled ? 'company_controlled_region' : 'non_company_controlled_region')
/** Cubes a player pays for the Crown President to consent to a Local Alliance (0 = consents for free). */
export const consentCost = (s: GameState): number => -byClimate<number>('commander_local_alliance_consent_bribes', climateOf(s), 'consent_local_alliance_from_crown_president')

// ───────────────────────────── per-turn memo (favors paid earlier in the turn that later decisions of the same action still need) ─────────────────────────────
interface PresMemo {
  turn: number
  /** dice-requirement adjustments, keyed 'trade:<pres>' | 'admin:<region>' | 'china' | 'dep:<pres>:<n>' */
  adj: Record<string, number>
  /** players that paid promise cubes to make the Crown purchase Local Alliances, keyed by Presidency */
  paidAlliance: Record<string, number[]>
  /** counter for unique reward-window keys */
  seq?: number
}
const empty = (turn: number): PresMemo => ({ turn, adj: {}, paidAlliance: {} })
/** Pure reader (stale memo of an earlier turn reads as empty). */
export function readMemo(s: GameState): PresMemo {
  const m = s.crown?.memo.pres as PresMemo | undefined
  return m && m.turn === s.turn ? m : empty(s.turn)
}
/** Mutating accessor for favors / hooks (resets the memo when the turn changed). */
export function writeMemo(g: Game): PresMemo {
  const c = g.s.crown!
  let m = c.memo.pres as PresMemo | undefined
  if (!m || m.turn !== g.s.turn) m = c.memo.pres = empty(g.s.turn)
  return m
}
export const adjOf = (s: GameState, key: string): number => readMemo(s).adj[key] ?? 0
export function addAdj(g: Game, key: string, delta: number): void {
  const m = writeMemo(g)
  m.adj[key] = (m.adj[key] ?? 0) + delta
}
/** A required dice number never drops below 1. */
export const clampDice = (n: number): number => Math.max(1, n)
