// Shared queries and table readers of the Crown's Company-Operation policies (Crown Handbook p4-9, rules p45-46).
// Everything here is a PURE function of the game state (policies, favor conditions and tests all call it).
import { byClimate, climateRow, crownTable } from '../data/crown.js'
import { HOME_PORT, HOME_REGION, ORDER_DEFS, ORDER_NEIGHBORS, PRESIDENCY_ZONE, presidentOf } from '../data/index.js'
import { shipsInZoneWithChina } from '../mech/world.js'
import type { Climate, GameState, OfficeId, PlayerId, Presidency, RegionId } from '../types.js'
import { PRESIDENCIES, REGIONS } from '../types.js'
import { crownWriters } from './cards.js'
import { fewest, most } from './choose.js'

export const crownSeatOf = (s: GameState): PlayerId => s.crown!.seat
export const climateOf = (s: GameState): Climate => s.crown!.climate
export const isCrown = (s: GameState, p: PlayerId | null | undefined): boolean => !!s.crown && p === s.crown.seat
export const isHuman = (s: GameState, p: PlayerId | null | undefined): boolean => !!s.crown && p !== null && p !== undefined && s.crown.humans.includes(p)

// ───────────────────────────── offices / Presidencies ─────────────────────────────
export const presidentHolderOf = (s: GameState, p: Presidency): PlayerId | null => s.offices[presidentOf(p)].holder
/** "A Crown Presidency": the Crown holds the President office (the Crown Handbook does not define the term; same reading as the Presidency Operations policies). */
export const isCrownPresidency = (s: GameState, p: Presidency): boolean => presidentHolderOf(s, p) === s.crown?.seat
/** "A player Presidency": a human holds the President office. */
export const isPlayerPresidency = (s: GameState, p: Presidency): boolean => {
  const h = presidentHolderOf(s, p)
  return h !== null && h !== s.crown?.seat
}
export const crownPresidencies = (s: GameState): Presidency[] => PRESIDENCIES.filter((p) => isCrownPresidency(s, p))
/** The Director of Trade office, or the Governor General office once it is in play. */
export const dotOffice = (s: GameState): OfficeId => (s.offices.governor_general.inPlay ? 'governor_general' : 'director_of_trade')
/** "Crown Governor General". */
export const crownIsGG = (s: GameState): boolean => s.offices.governor_general.inPlay && s.offices.governor_general.holder === s.crown?.seat
/** "A Presidency with a Crown Governor": a Governor office of a region associated with the Presidency is held by the Crown. */
export function hasCrownGovernor(s: GameState, p: Presidency): boolean {
  return REGIONS.some((r) => {
    if (!s.regions[r].controlled || s.regions[r].presidency !== p) return false
    const o = s.offices[`governor_${r}` as OfficeId]
    return !!o && o.inPlay && o.holder === s.crown?.seat
  })
}
/** Does the Crown hold the office? (Chairman excluded: it has no treasury.) */
export const crownHoldsOffice = (s: GameState, o: OfficeId): boolean => s.offices[o].inPlay && s.offices[o].holder === s.crown?.seat

// ───────────────────────────── measures ─────────────────────────────
export const openHomePort = (s: GameState, p: Presidency): boolean => !s.orders[HOME_PORT[p]]!.closed
/** Ships of the Presidency's sea zone (China ships count as Eastern, rules p25). */
export const shipsOf = (s: GameState, p: Presidency): number => shipsInZoneWithChina(s, PRESIDENCY_ZONE[p])
export const crownWritersOf = (s: GameState, p: Presidency): number => crownWriters(s, p)
export function playerWritersOf(s: GameState, p: Presidency): number {
  const humans = s.crown!.humans
  let n = s.writers[p].filter((x) => humans.includes(x)).length
  for (const o of Object.values(s.orders)) if (o.writer && o.writer.presidency === p && humans.includes(o.writer.player)) n++
  return n
}
export function allWritersOf(s: GameState, p: Presidency): number {
  let n = s.writers[p].length
  for (const o of Object.values(s.orders)) if (o.writer && o.writer.presidency === p) n++
  return n
}
/** Is the order still fillable by the Company this turn? (mirror of ops/trade.ts companyFillable, but read-only) */
function fillable(s: GameState, pres: Presidency, id: string): boolean {
  const o = s.orders[id]!
  if (o.closed || o.writer !== null) return false
  if (PRESIDENCIES.some((q) => q !== pres && HOME_REGION[q] === ORDER_DEFS[id]!.region)) return false
  const e = s.ext.presidency as { turn: number; fills: Record<string, { company?: boolean }> } | undefined
  return !(e && e.turn === s.turn && e.fills[id]?.company)
}
/**
 * "Trade route length" (rules p46): "the maximum number of orders a President could fill in one go, irrespective of number of ships": the size of the set of
 * fillable orders connected to the Presidency's home port through the dotted links (0 when the home port itself cannot be filled).
 */
export function tradeRouteLength(s: GameState, pres: Presidency): number {
  const start = HOME_PORT[pres]
  if (!fillable(s, pres, start)) return 0
  const seen = new Set<string>([start])
  const stack = [start]
  while (stack.length) {
    const id = stack.pop()!
    for (const nb of ORDER_NEIGHBORS[id]!) if (!seen.has(nb) && fillable(s, pres, nb)) (seen.add(nb), stack.push(nb))
  }
  return seen.size
}

// ───────────────────────────── Armies ─────────────────────────────
/** Officers of `q` in the Army box of `a` (the Commander sits outside the box). */
export const boxOfficers = (s: GameState, a: Presidency, q: PlayerId): number => s.armies[a].pieces.filter((x) => x.kind === 'officer' && x.owner === q).length
/** Piece counts per player in an Army box, optionally with one extra officer of `add`. */
function boxCounts(s: GameState, a: Presidency, add?: PlayerId): { crown: number; topHuman: number } {
  const seat = s.crown!.seat
  const crown = boxOfficers(s, a, seat) + (add === seat ? 1 : 0)
  let top = 0
  for (const h of s.crown!.humans) top = Math.max(top, boxOfficers(s, a, h) + (add === h ? 1 : 0))
  return { crown, topHuman: top }
}
/** "The Crown has a majority of pieces in the Army box": more officers of its own than any single other player (at least 1; rules p46: majority = comparatively more). */
export function crownHasMajority(s: GameState, a: Presidency, add?: PlayerId): boolean {
  const c = boxCounts(s, a, add)
  return c.crown >= 1 && c.crown > c.topHuman
}
/** "A Presidency that creates a new Crown majority": adding one officer of `q` gives the Crown a majority it did not have. */
export const createsCrownMajority = (s: GameState, a: Presidency, q: PlayerId): boolean => !crownHasMajority(s, a) && crownHasMajority(s, a, q)
/** "...creates a Crown equality with a player holding a majority of pieces": the Crown ties with a player who held more before. */
export function createsCrownEquality(s: GameState, a: Presidency, q: PlayerId): boolean {
  if (q !== s.crown!.seat) return false
  const before = boxCounts(s, a)
  const after = boxCounts(s, a, q)
  return before.topHuman > before.crown && after.crown >= 1 && after.crown === after.topHuman
}
/** "...where Crown has a majority of pieces and does not lose a Crown majority" (assigning an officer of `q` keeps it). */
export const keepsCrownMajority = (s: GameState, a: Presidency, q: PlayerId): boolean => crownHasMajority(s, a) && crownHasMajority(s, a, q)
export const crownIsCommander = (s: GameState, a: Presidency): boolean => s.armies[a].commander === s.crown?.seat
export const playerIsCommander = (s: GameState, a: Presidency): boolean => {
  const c = s.armies[a].commander
  return c !== null && c !== s.crown?.seat
}

// ───────────────────────────── generic "most / fewest" over Presidencies ─────────────────────────────
/** Presidencies tied for the most (>=1) of a measure ("most", rules p46). */
export const mostP = (_s: GameState, f: (p: Presidency) => number, among: readonly Presidency[] = PRESIDENCIES): Presidency[] => most(among.map((p) => [p, f(p)] as const))
/** Presidencies tied for the fewest (zero included) of a measure. */
export const fewestP = (_s: GameState, f: (p: Presidency) => number, among: readonly Presidency[] = PRESIDENCIES): Presidency[] => fewest(among.map((p) => [p, f(p)] as const))

// ───────────────────────────── handbook numbers (read from the verified JSON) ─────────────────────────────
export const BULL = 0, STAG = 1, LION = 2, BEAR = 3, PEACOCK = 4
export const cell = <T>(table: string, s: GameState, row?: string): T => byClimate<T>(table, climateOf(s), row)
/** Cubes of a per-climate favor column (negative = the player pays). null = the favor does not exist in that climate. */
export function favorCubes(table: string, column: string, s: GameState): number | null {
  const row = climateRow<Record<string, unknown>>(table, climateOf(s))
  const v = row[column]
  return typeof v === 'number' ? v : null
}
export const tableRows = (id: string): any[] => crownTable(id).rows
export const REGION_LIST: readonly RegionId[] = REGIONS
