// Helpers shared by the ops-core units (chairman, director, shipping, military, china).
import { LIMITS, OFFICE_DEFS, REGION_DEFS } from '../data/index.js'
import type { Game } from '../game.js'
import type { GameState, OfficeId, PlayerId, RegionId, SeaZone } from '../types.js'
import { REGIONS, SEA_ZONES } from '../types.js'

/** Where a ship can be placed: a sea zone or the China office. */
export type ShipPlace = SeaZone | 'china'
export const SHIP_PLACES: ShipPlace[] = [...SEA_ZONES, 'china']

export const sub = <T>(g: Game): T => g.s.ctx.sub as T

/** The 14 double-sided tokens are either an Extra ship or a Company ship (rules p4): total tokens in use. */
export function shipTokensInUse(s: GameState): number {
  let n = s.offices.superintendent_china.ships
  for (const z of SEA_ZONES) n += s.extraShips[z] + s.companyShips[z]
  for (const r of REGIONS) if (s.regions[r].buildingShip) n++
  return n
}
export function shipTokenSupply(s: GameState): number {
  return Math.max(0, LIMITS.extraShips - shipTokensInUse(s))
}
/** China is a legal ship destination only once the office exists. */
export function chinaOpen(s: GameState): boolean {
  return s.offices.superintendent_china.inPlay
}
export function placeableZones(s: GameState): ShipPlace[] {
  return chinaOpen(s) ? SHIP_PLACES : [...SEA_ZONES]
}
/** Place a Company ship (consumes a token). Caller checks supply. */
export function placeCompanyShip(g: Game, where: ShipPlace): void {
  if (where === 'china') g.s.offices.superintendent_china.ships += 1
  else g.s.companyShips[where] += 1
}
export function placeExtraShip(g: Game, zone: SeaZone): void {
  g.s.extraShips[zone] += 1
}

/** Export icons in Company-controlled regions (rules p25). */
export function exportIcons(s: GameState): number {
  return REGIONS.reduce((n, r) => n + (s.regions[r].controlled ? REGION_DEFS[r].exportIcons : 0), 0)
}
export function controlled(s: GameState): RegionId[] {
  return REGIONS.filter((r) => s.regions[r].controlled)
}

/** Office treasuries that may receive cash: in play, with a treasury, not the Chairman. */
export function treasuryOffices(s: GameState, except?: OfficeId): OfficeId[] {
  return (Object.keys(s.offices) as OfficeId[]).filter(
    (o) => o !== 'chairman' && o !== except && s.offices[o].inPlay && OFFICE_DEFS[o].hasTreasury,
  )
}

/** Representative amounts 1..max (all of them when small). */
export function amounts(max: number, all = 10): number[] {
  if (max <= 0) return []
  if (max <= all) return Array.from({ length: max }, (_, i) => i + 1)
  const set = new Set<number>([1, 2, 3, Math.ceil(max / 2), max - 1, max])
  return [...set].filter((x) => x >= 1 && x <= max).sort((a, b) => a - b)
}
export function otherPlayersOrder(g: Game, from: PlayerId): PlayerId[] {
  return g.clockwise(from).slice(1)
}
