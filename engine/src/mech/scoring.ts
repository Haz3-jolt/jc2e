// Shared mechanics: enterprises, Power, votes, windows (queries only; no mutation).
import { BLACKMAIL, POWER_VALUES, PRESTIGE, PRIZES } from '../data/index.js'
import type { EnterpriseState, EnterpriseType, GameState, PlayerId, PolicyTarget } from '../types.js'
import { sharesOf } from './basic.js'

export function enterprisesOf(s: GameState, p: PlayerId): EnterpriseState[] {
  return Object.values(s.enterprises).filter((e) => e.owner === p)
}
export function enterprisesOfType(s: GameState, p: PlayerId, t: EnterpriseType): EnterpriseState[] {
  return enterprisesOf(s, p).filter((e) => e.type === t)
}
/** The Power track is a tree (board): position 0 Social on top, 1 Company Share below it, 2 and 3 (Shipping, Manufacturing) both under position 1.
 *  Adjacent position pairs: top-second, second-each-bottom, bottom-left-bottom-right. */
export const POWER_ADJACENT: readonly (readonly [number, number])[] = [[0, 1], [1, 2], [2, 3], [1, 3]]
export function powerPositionsAdjacent(a: number, b: number): boolean {
  return POWER_ADJACENT.some(([x, y]) => (x === a && y === b) || (x === b && y === a))
}
/** Power value (2/1/0/0) of a target at its current position on the Power track. */
export function powerValueOf(s: GameState, target: PolicyTarget): number {
  const i = s.power.tokens.indexOf(target)
  return POWER_VALUES[i] ?? 0
}
/** Window icons printed on one enterprise: luxuries 1, Scottish Castle 2 (PRESTIGE.windows). SINGLE source of truth for window icons. */
export function windowsOnEnterpriseState(e: EnterpriseState): number {
  if (e.kind === 'luxury') return 1
  if (e.kind === 'prestige') return PRESTIGE[e.id]?.windows ?? 0
  return 0
}
/** Window-tax icons on a player's enterprises (prizes are added by windowsWithPrizes). */
export function enterpriseWindows(s: GameState, p: PlayerId): number {
  return enterprisesOf(s, p).reduce((n, e) => n + windowsOnEnterpriseState(e), 0)
}
/** All window icons of a player: enterprises + family members on prizes. Used by every tie-break (London, firms, final) and by window tax. */
export function windowsWithPrizes(s: GameState, p: PlayerId): number {
  let n = enterpriseWindows(s, p)
  for (let i = 0; i < s.prizes.length; i++) n += s.prizes[i]!.filter((x) => x === p).length * PRIZES[i]!.windows
  return n
}
/** Votes a player's enterprises can cast in Parliament (base icons; conditional card text handled by the Parliament module). */
export function enterpriseVotes(s: GameState, p: PlayerId): number {
  let n = 0
  for (const e of enterprisesOf(s, p)) {
    if (e.kind === 'shipyard') n += 1
    else if (e.kind === 'workshop') n += 2 // an invested workshop keeps its two vote cubes (printed on the invested side)
    else if (e.kind === 'prestige') n += PRESTIGE[e.id]?.votes ?? 0
  }
  return n
}
/** Power as used for the end-game Power Award. */
export function powerOf(s: GameState, p: PlayerId): number {
  let n = 0
  for (const e of enterprisesOf(s, p)) {
    n += powerValueOf(s, e.type) // an invested workshop keeps its manufacturing icon (invested side of the card)
  }
  n += sharesOf(s, p) * powerValueOf(s, 'company_share')
  n += s.players[p]!.lawTokens
  if (s.parliament.pm === p) n += 2
  n += s.players[p]!.trophies
  for (const b of s.players[p]!.blackmail) n += BLACKMAIL[b.id]?.power ?? 0
  // exactly one spouse card (Becky Sharp) is worth power (rules p9); PRESTIGE.power is 0 for all others
  for (const sp of s.players[p]!.spouses) n += PRESTIGE[sp]?.power ?? 0
  // the Scottish Castle carries a round Power icon (3) on top of its social-enterprise Power track value (card image, rules p9 icon legend)
  for (const e of enterprisesOf(s, p)) if (e.kind === 'prestige') n += PRESTIGE[e.id]?.power ?? 0
  return n
}
export function shipyardOf(s: GameState, shipName: string): EnterpriseState | undefined {
  return s.enterprises[`ship:${shipName}`]
}
export function fittedShipsOf(s: GameState, p: PlayerId): number {
  let n = 0
  for (const e of enterprisesOf(s, p)) {
    if (e.kind === 'shipyard' && e.ship && s.ships[e.ship]!.location !== 'yard') n++
  }
  return n
}
