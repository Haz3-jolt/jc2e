// Shared mechanics: India map (regions, empires, orders, cascade), armies, ships.
import { ALLIANCE_BY_ID, LIMITS, ORDER_DEFS, ORDER_NEIGHBORS, REGION_DEFS } from '../data/index.js'
import { Game } from '../game.js'
import { orderLabel, playerName, regionName, type ClosedOrder } from '../beats.js'
import type { ArmyPiece, GameState, PlayerId, Presidency, RegionId, SeaZone } from '../types.js'
import { PRESIDENCIES, REGIONS, SEA_ZONES } from '../types.js'

// ───────────────────────────── regions & empires ─────────────────────────────
export function isControlled(s: GameState, r: RegionId): boolean {
  return s.regions[r].controlled
}
/** Sovereign: not Company-controlled and either capital or not in any empire (a dome without a small flag). */
export function isSovereign(s: GameState, r: RegionId): boolean {
  const reg = s.regions[r]
  return !reg.controlled && (reg.flag === null || reg.flag.kind === 'capital')
}
export function isDominated(s: GameState, r: RegionId): boolean {
  const f = s.regions[r].flag
  return !s.regions[r].controlled && f !== null && f.kind === 'dominated'
}
export function capitalOf(s: GameState, r: RegionId): RegionId {
  const f = s.regions[r].flag
  return f && f.kind === 'dominated' ? f.capital : r
}
export function empireMembers(s: GameState, capital: RegionId): RegionId[] {
  const out: RegionId[] = [capital]
  for (const r of REGIONS) {
    const f = s.regions[r].flag
    if (f && f.kind === 'dominated' && f.capital === capital) out.push(r)
  }
  return out
}
export function isEmpireCapital(s: GameState, r: RegionId): boolean {
  const f = s.regions[r].flag
  return f !== null && f.kind === 'capital'
}
/** Tower levels of the region itself (0 for Company-controlled regions). */
export function towerOf(s: GameState, r: RegionId): number {
  return s.regions[r].controlled ? 0 : s.regions[r].tower
}
/** Combined strength of the region's whole empire (or just itself if it is not in one). */
export function empireStrength(s: GameState, r: RegionId): number {
  const cap = capitalOf(s, r)
  return empireMembers(s, cap).reduce((n, m) => n + towerOf(s, m), 0)
}
export function empireCount(s: GameState): number {
  return REGIONS.filter((r) => isEmpireCapital(s, r) && empireMembers(s, r).length > 1).length
}
export function totalTowerLevels(s: GameState): number {
  return REGIONS.reduce((n, r) => n + s.regions[r].tower, 0)
}
export function towerSupply(s: GameState): number {
  return LIMITS.towerLevels - totalTowerLevels(s)
}
export function addTowerLevel(g: Game, r: RegionId, n = 1): number {
  const add = Math.max(0, Math.min(n, towerSupply(g.s)))
  g.s.regions[r].tower += add
  return add
}
export function removeTowerLevel(g: Game, r: RegionId, n = 1): void {
  g.s.regions[r].tower = Math.max(0, g.s.regions[r].tower - n)
}
/** The 30 orange cubes are one shared pool: fatigue on office cards plus unrest on Company regions (rules p2). */
export function cubesInUse(s: GameState): number {
  return REGIONS.reduce((m, x) => m + s.regions[x].unrest, 0) + Object.values(s.offices).reduce((m, o) => m + o.fatigue, 0)
}
export function addUnrest(g: Game, r: RegionId, n = 1): void {
  g.s.regions[r].unrest += Math.max(0, Math.min(n, LIMITS.unrest - cubesInUse(g.s)))
}
/** Regions currently Company-controlled. */
export function controlledRegions(s: GameState): RegionId[] {
  return REGIONS.filter((r) => s.regions[r].controlled)
}
/** The Presidency a region is associated with (Company-controlled), or its own if it is a home region. */
export function presidencyOfRegion(s: GameState, r: RegionId): Presidency | null {
  return s.regions[r].presidency
}
export function neighbors(r: RegionId): RegionId[] {
  return REGION_DEFS[r].neighborsClockwise
}

// ───────────────────────────── orders ─────────────────────────────
export function ordersOf(r: RegionId): string[] {
  return REGION_DEFS[r].orders
}
/** Orders in a region sorted north→south. */
export function ordersNorthToSouth(r: RegionId): string[] {
  return [...REGION_DEFS[r].orders].sort((a, b) => ORDER_DEFS[a]!.northRank - ORDER_DEFS[b]!.northRank)
}
export function isOpen(s: GameState, orderId: string): boolean {
  return !s.orders[orderId]!.closed
}
/** A fillable order: open, no writer, no filled token. */
export function isEmptyOpen(s: GameState, orderId: string): boolean {
  const o = s.orders[orderId]!
  return !o.closed && !o.filled && o.writer === null
}
export function openOrdersIn(s: GameState, r: RegionId): string[] {
  return ordersNorthToSouth(r).filter((id) => isOpen(s, id))
}
/** Why orders are closing (beats only; no effect on the game). `cause` is a CloseCause; the rest describes a cascade hop. */
export interface CloseWhy {
  cause: string
  /** cascade hop: region the cascade came from, the order there whose dotted line leads on, and the order it leads to. */
  from?: RegionId
  via?: string
  linked?: string
  /** cause of the whole chain (cascade hops). */
  root?: string
}
/** Close one order without a beat. Returns what was lost (null when it was already closed). */
function closeQuiet(g: Game, id: string): ClosedOrder | null {
  const o = g.s.orders[id]!
  if (o.closed) return null
  const res: ClosedOrder = { id, region: ORDER_DEFS[id]!.region, writerLost: null, hadFilled: o.filled }
  if (o.writer) {
    g.log(`Writer of player ${o.writer.player} lost at ${id}`)
    res.writerLost = { player: o.writer.player, presidency: o.writer.presidency }
    o.writer = null
  }
  o.filled = false
  o.closed = true
  return res
}
function causeSentence(why: WhySpec | undefined): string {
  switch (why?.cause) {
    case 'turmoil':
      return 'Turmoil strikes'
    case 'cascade':
      return `The cascade from ${regionName(why.from!)} spreads`
    case 'rebellion_fell':
      return 'The rebels take over'
    case 'foreign_invasion':
      return 'The invaders overrun'
    case 'region_loss':
      return 'The fall of the region closes'
    default:
      return 'Trouble closes'
  }
}
type WhySpec = CloseWhy | undefined
/** One beat for a set of orders that just closed. */
function beatClosed(g: Game, closed: ClosedOrder[], why: WhySpec): void {
  if (!g.beatsOn || closed.length === 0) return
  const first = closed[0]!
  const region = first.region
  const open = openOrdersIn(g.s, region).length
  const lost = closed.filter((c) => c.writerLost)
  const what =
    closed.length === 1 ? orderLabel(first.id) : `${closed.length} orders in ${regionName(region)}`
  let text = `${causeSentence(why)}: ${what} ${closed.length === 1 ? 'closes' : 'close'}`
  if (why?.cause === 'cascade' && why.linked && why.linked !== first.id) text += ` (the order the dotted route leads to was already closed)`
  text += '.'
  for (const c of lost) text += ` ${playerName(g.s, c.writerLost!.player)}'s writer there is lost.`
  const data: Record<string, unknown> = { cause: why?.cause ?? 'other', orderId: first.id, region, orders: closed, openLeft: open }
  if (why?.from) data.from = why.from
  if (why?.via) data.via = why.via
  if (why?.linked) data.linked = why.linked
  if (why?.root) data.root = why.root
  addEventInfo(g, data)
  g.beat('order_close', data, text, lost.length ? lost[0]!.writerLost!.player : null)
}
/** Events-phase bookkeeping carried on every Events beat (no state change). */
export function addEventInfo(g: Game, data: Record<string, unknown>): void {
  if (g.s.phase !== 'events') return
  const c = g.s.ctx as { remaining?: number; total?: number }
  if (typeof c.remaining === 'number') {
    const total = typeof c.total === 'number' ? c.total : c.remaining
    data.eventNo = Math.max(1, total - c.remaining)
    data.eventTotal = total
  }
}
/** Close one order. A writer on it returns to its owner's supply; a filled token flips to a closed token. */
export function closeOrderById(g: Game, id: string, why?: CloseWhy): void {
  const r = closeQuiet(g, id)
  if (r) beatClosed(g, [r], why)
}
/** Close several orders of one region with a single beat (the order of effects is the order of `ids`). */
export function closeOrdersBatch(g: Game, ids: string[], why?: CloseWhy): void {
  const done: ClosedOrder[] = []
  for (const id of ids) {
    const r = closeQuiet(g, id)
    if (r) done.push(r)
  }
  beatClosed(g, done, why)
}
export function openOrderById(g: Game, id: string): void {
  g.s.orders[id]!.closed = false
}
/**
 * Close the northernmost open order of `region`; if all its orders are already closed, Cascade.
 * `cascaded` tracks regions that already overflowed while resolving the current event tile (each region overflows once).
 * `why` (beats only) says what is closing it; a cascade hop passes cause 'cascade'.
 */
export function closeNorthernmost(g: Game, region: RegionId, cascaded: Set<RegionId>, why?: CloseWhy): void {
  const open = openOrdersIn(g.s, region)
  if (open.length > 0) {
    closeOrderById(g, open[0]!, why)
    return
  }
  cascade(g, region, cascaded, why)
}
/** Close every open order connected to this region's orders; if a connected order is already closed, close the
 *  northernmost open order of that region instead (cascading again if needed). */
export function cascade(g: Game, region: RegionId, cascaded: Set<RegionId>, why?: CloseWhy): void {
  if (cascaded.has(region)) return
  cascaded.add(region)
  g.log(`Cascade from ${region}`)
  const root = why?.root ?? why?.cause ?? 'other'
  if (g.beatsOn) {
    const data: Record<string, unknown> = { region, cause: root }
    if (why?.from) data.from = why.from
    if (why?.via) data.via = why.via
    addEventInfo(g, data)
    const text = why?.from
      ? `${regionName(region)} has no open orders left either, so the cascade continues from there.`
      : `${regionName(region)} has no open orders left: the cascade spills over into its neighbours.`
    g.beat('cascade', data, text)
  }
  const connected: string[] = []
  const viaOf: Record<string, string> = {}
  for (const id of ordersOf(region)) {
    for (const n of ORDER_NEIGHBORS[id]!) {
      if (ORDER_DEFS[n]!.region !== region && !connected.includes(n)) {
        connected.push(n)
        viaOf[n] = id
      }
    }
  }
  for (const c of connected) {
    const hop: CloseWhy = { cause: 'cascade', root, from: region, via: viaOf[c], linked: c }
    if (isOpen(g.s, c)) closeOrderById(g, c, hop)
    else closeNorthernmost(g, ORDER_DEFS[c]!.region, cascaded, hop)
  }
}
export function openAllOrders(g: Game, r: RegionId): void {
  for (const id of ordersOf(r)) g.s.orders[id]!.closed = false
}
export function allOrdersClosed(s: GameState, r: RegionId): boolean {
  return ordersOf(r).every((id) => s.orders[id]!.closed)
}

// ───────────────────────────── armies ─────────────────────────────
export function armyPieces(s: GameState, a: Presidency): ArmyPiece[] {
  return s.armies[a].pieces
}
/** Strength an Army can currently contribute to a defense: ready officers and regiments count 1, ready alliances count their strength. */
export function readyArmyStrength(s: GameState, a: Presidency): number {
  let n = 0
  for (const p of s.armies[a].pieces) {
    if (p.exhausted) continue
    n += p.kind === 'alliance' ? ALLIANCE_BY_ID[p.id]!.strength : 1
  }
  return n
}
export function officerCount(s: GameState, a: Presidency, owner?: PlayerId): number {
  return s.armies[a].pieces.filter((p) => p.kind === 'officer' && (owner === undefined || p.owner === owner)).length
}
/** Total non-alliance pieces (officers + regiments) in an army, optionally per owner (regiments belong to nobody). */
export function armyPieceCount(s: GameState, a: Presidency, owner: PlayerId): number {
  return s.armies[a].pieces.filter((p) => p.kind === 'officer' && p.owner === owner).length
}
export function regimentSupply(s: GameState): number {
  let used = 0
  for (const a of PRESIDENCIES) used += s.armies[a].pieces.filter((p) => p.kind === 'regiment').length
  // Rules p6: players may use proxies if they run out of regiments, so the supply never blocks an action.
  return Math.max(1, LIMITS.regiments - used)
}
export function addRegiment(g: Game, a: Presidency): boolean {
  g.s.armies[a].pieces.push({ kind: 'regiment', exhausted: false })
  return true
}

// ───────────────────────────── ships ─────────────────────────────
/** Ships that count toward a sea zone: fitted player ships, extra ships, Company ships. */
export function shipsInZone(s: GameState, z: SeaZone): number {
  let n = s.extraShips[z] + s.companyShips[z]
  for (const sh of Object.values(s.ships)) if (sh.location === z) n++
  return n
}
/** Ships in the zone plus China-office ships (which count as East Indian for storms/expenses/events/laws). */
export function shipsInZoneWithChina(s: GameState, z: SeaZone): number {
  return shipsInZone(s, z) + (z === 'E' ? s.offices.superintendent_china.ships : 0)
}
export function allShipsCount(s: GameState): number {
  return SEA_ZONES.reduce((n, z) => n + shipsInZoneWithChina(s, z), 0)
}
/** Number of player ships not yet fitted (still on their shipyard). */
export function unfittedPlayerShips(s: GameState): string[] {
  return Object.entries(s.ships)
    .filter(([name, sh]) => sh.location === 'yard' && s.enterprises[`ship:${name}`]?.owner !== null)
    .map(([name]) => name)
}
