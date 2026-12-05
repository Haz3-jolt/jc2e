// Pure helpers that turn a GameState into what the map shows (shared by Board, RegionDetail and ArmiesPanel; unit-tested).
import { ALLIANCE_BY_ID, EVENT_TILES, ORDER_DEFS, REGION_DEFS } from '../../../engine/src/data/index.js'
import { empireMembers, empireStrength } from '../../../engine/src/mech/world.js'
import { unrestValue } from '../../../engine/src/phases/events_attack.js'
import type { ArmyPiece, GameState, OfficeId, PlayerId, Presidency, RegionId, SeaZone } from '../../../engine/src/types.js'
import { PRESIDENCIES, SEA_ZONES } from '../../../engine/src/types.js'
import { playerName, regionName } from './format.js'

/** Presidency colours follow the Army boxes printed on the board (Bombay teal, Madras amber, Bengal terracotta). */
export const PRES_COLORS: Record<Presidency, string> = { bombay: '#2f8f8a', madras: '#c98a1a', bengal: '#b4523b' }
export const presName = (p: Presidency | string): string => `${p[0]!.toUpperCase()}${p.slice(1)}`
/** Empire flag colours by flag.color index (three flags exist). Chosen to read on every region tint. */
export const EMPIRE_COLORS = ['#7c3aed', '#0891b2', '#db2777', '#65a30d', '#2563eb', '#ea580c']
export const empireColor = (i: number): string => EMPIRE_COLORS[i % EMPIRE_COLORS.length]!
export const EMPIRE_COLOR_NAMES = ['Violet', 'Cyan', 'Pink', 'Green', 'Blue', 'Orange']

export type OrderStatus = 'open' | 'closed' | 'filled'
export const orderStatus = (s: GameState, id: string): OrderStatus => (s.orders[id]!.closed ? 'closed' : s.orders[id]!.filled ? 'filled' : 'open')

/** Sea zones that were hit by storms this turn (read from the log: the engine does not keep the storm die face). */
export function stormZones(s: GameState): SeaZone[] {
  for (let i = s.log.length - 1; i >= 0; i--) {
    const e = s.log[i]!
    if (e.turn < s.turn) break
    const m = /^Storm die: (?:storms in ([WSE, ]+)|no storms);/.exec(e.text)
    if (m) return (m[1] ?? '').split(',').map((z) => z.trim()).filter((z): z is SeaZone => (SEA_ZONES as readonly string[]).includes(z))
  }
  return []
}

/** Region painted on the back of the top event tile (public). Not where the next event strikes: the flipped tile's event happens in the region on the
 *  back of the tile beneath it, which nobody sees until the flip (rules, Events in India; engine topStackRegion after the draw). */
export function nextEventRegion(s: GameState): RegionId | null {
  const top = s.events.stack[0]
  return top ? (EVENT_TILES[top]?.region ?? null) : null
}

export interface OrderInfo {
  id: string
  region: RegionId
  value: number
  smallValue: number
  homePort: boolean
  status: OrderStatus
  writer: { player: PlayerId; presidency: Presidency } | null
}
export function orderInfo(s: GameState, id: string): OrderInfo {
  const d = ORDER_DEFS[id]!
  const o = s.orders[id]!
  return { id, region: d.region, value: d.value, smallValue: d.smallValue, homePort: d.homePort, status: orderStatus(s, id), writer: o.writer }
}

export type RegionRole = 'company' | 'capital' | 'dominated' | 'sovereign'
export interface RegionInfo {
  id: RegionId
  name: string
  role: RegionRole
  tower: number
  /** combined tower strength of the whole empire (or the region alone) */
  strength: number
  empire: null | { capital: RegionId; members: RegionId[]; color: number }
  unrest: number
  unrestEach: number
  controlled: boolean
  presidency: Presidency | null
  governor: null | { office: OfficeId; holder: PlayerId | null }
  loot: { state: 'loot' | 'controlled' | 'spent'; value: number }
  /** cash a successful Deploy here would yield from towers + loot token (before the minimum rule) */
  lootNow: number
  orders: OrderInfo[]
  building: boolean
  exportIcons: number
  elephant: 'tail' | 'facing' | 'centre' | null
  nextEvent: boolean
  homePresidency: Presidency | null
}

export function regionInfo(s: GameState, r: RegionId): RegionInfo {
  const reg = s.regions[r]
  const def = REGION_DEFS[r]
  const f = reg.flag
  const capital = f ? (f.kind === 'capital' ? r : f.capital) : null
  const empire = f && capital ? { capital, members: empireMembers(s, capital), color: f.color } : null
  const gov = `governor_${r}` as OfficeId
  const role: RegionRole = reg.controlled ? 'company' : f ? (f.kind === 'capital' ? 'capital' : 'dominated') : 'sovereign'
  const tower = reg.controlled ? 0 : reg.tower
  const e = s.elephant
  return {
    id: r, name: regionName(r), role, tower,
    strength: reg.controlled ? 0 : empireStrength(s, r),
    empire,
    unrest: reg.unrest, unrestEach: unrestValue(s),
    controlled: reg.controlled, presidency: reg.presidency,
    governor: reg.controlled && s.offices[gov]?.inPlay ? { office: gov, holder: s.offices[gov]!.holder } : null,
    loot: { state: reg.loot, value: def.lootValue },
    lootNow: reg.controlled ? 0 : 4 * reg.tower + (reg.loot === 'loot' ? def.lootValue : 0),
    orders: def.orders.map((id) => orderInfo(s, id)),
    building: reg.buildingShip, exportIcons: def.exportIcons,
    elephant: e.region === r ? (e.facing ? 'tail' : 'centre') : e.facing === r ? 'facing' : null,
    nextEvent: nextEventRegion(s) === r,
    homePresidency: def.homePresidency,
  }
}

/** Everything the three sea zones hold, for drawing ship tokens. */
export interface ShipToken {
  key: string
  kind: 'player' | 'company' | 'leased' | 'china'
  owner?: PlayerId | null
  name?: string
  fatigued?: boolean
}
export function zoneShips(s: GameState, z: SeaZone): ShipToken[] {
  const out: ShipToken[] = []
  for (const [name, sh] of Object.entries(s.ships)) {
    if (sh.location !== z) continue
    out.push({ key: `p:${name}`, kind: 'player', name, owner: s.enterprises[`ship:${name}`]?.owner ?? null, fatigued: sh.fatigued })
  }
  for (let i = 0; i < s.companyShips[z]; i++) out.push({ key: `c:${i}`, kind: 'company' })
  for (let i = 0; i < s.extraShips[z]; i++) out.push({ key: `x:${i}`, kind: 'leased' })
  if (z === 'E') for (let i = 0; i < s.offices.superintendent_china.ships; i++) out.push({ key: `cn:${i}`, kind: 'china' })
  return out
}
export const SHIP_KIND_LABEL: Record<ShipToken['kind'], string> = { player: 'Family ship', company: 'Company ship', leased: 'Leased extra ship', china: 'China office ship' }

/** Armies: what the panel shows per Presidency. */
export interface ArmySummary {
  pres: Presidency
  commander: PlayerId | null
  officers: { owner: PlayerId; ready: number; exhausted: number }[]
  regiments: { ready: number; exhausted: number }
  alliances: { id: string; name: string; strength: number; cost: number; purchased: boolean; exhausted: boolean }[]
  /** strength the Army can bring to a defence right now */
  readyStrength: number
  writers: PlayerId[]
  expense: number
}
export function armySummary(s: GameState, pres: Presidency): ArmySummary {
  const a = s.armies[pres]
  const byOwner = new Map<PlayerId, { ready: number; exhausted: number }>()
  let regReady = 0
  let regEx = 0
  let strength = 0
  const alliances: ArmySummary['alliances'] = []
  let expense = 0
  const sepoy = s.company.passedLaws.includes('law_sepoy_recruitment')
  for (const p of a.pieces as ArmyPiece[]) {
    if (p.kind === 'officer') {
      const o = byOwner.get(p.owner) ?? { ready: 0, exhausted: 0 }
      if (p.exhausted) o.exhausted++
      else o.ready++
      byOwner.set(p.owner, o)
      expense++
    } else if (p.kind === 'regiment') {
      if (p.exhausted) regEx++
      else regReady++
      if (!sepoy) expense++
    } else {
      const d = ALLIANCE_BY_ID[p.id]!
      // exhausted=true: unpurchased or spent (bottom half of the Army box); false: purchased and available
      alliances.push({ id: p.id, name: d.name, strength: d.strength, cost: d.cost, purchased: !p.exhausted, exhausted: p.exhausted })
    }
    if (!p.exhausted) strength += p.kind === 'alliance' ? ALLIANCE_BY_ID[p.id]!.strength : 1
  }
  return {
    pres, commander: a.commander,
    officers: [...byOwner.entries()].map(([owner, v]) => ({ owner, ...v })).sort((x, y) => x.owner - y.owner),
    regiments: { ready: regReady, exhausted: regEx },
    alliances, readyStrength: strength, writers: s.writers[pres], expense,
  }
}
export const allArmySummaries = (s: GameState): ArmySummary[] => PRESIDENCIES.map((p) => armySummary(s, p))

/** One-line description of the Elephant for the legend / aria. */
export function elephantText(s: GameState): string {
  const e = s.elephant
  if (!e.facing) return `The Elephant stands in the middle of ${regionName(e.region)}: a rebellion is looming there.`
  return `The Elephant stands on the border of ${regionName(e.region)}, facing ${regionName(e.facing)}: ${regionName(e.region)} is getting ready to invade ${regionName(e.facing)}.`
}

export const empireName = (s: GameState, capital: RegionId): string => `${regionName(capital)} empire`
/** One character naming a family on a token: its first letter, or the seat number for default "Player 2" names. */
export const initial = (s: GameState, p: PlayerId): string => {
  const n = playerName(s, p).trim()
  const m = /^player\s*(\d+)$/i.exec(n)
  return m ? m[1]! : (n[0] ?? '?').toUpperCase()
}
