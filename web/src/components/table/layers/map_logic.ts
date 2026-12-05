// Pure map logic for the table's MapLayer: where each piece of the map stands, as board points. No rendering here (unit-tested in test/table_map.test.tsx).
import type { GameState, RegionId, SeaZone } from '../../../../../engine/src/types.js'
import { REGIONS } from '../../../../../engine/src/types.js'
import * as L from '../../../boardLayout.js'
import { regionName } from '../../../lib/format.js'
import { nextEventRegion, zoneShips, type RegionInfo, type ShipToken } from '../../../lib/mapState.js'
import { PORT_BOX, portSlotAt } from './sea_layout.js'

export type Pt = L.Pt
export const slug = (n: string): string => n.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')

/** Tower levels drawn on the octagon (a region stronger than this still shows a full tower plus an Ink number). */
export const MAX_LEVELS = 6
/** Tower + dome piece width (board points). */
export const STACK_SIZE = 46
/** The stack stands on the lower half of the octagon and grows upward. */
export const STACK_BASE_DY = 22

/** Token art key of the piece sitting on a region's loot slot. */
export function lootKey(r: RegionId, state: RegionInfo['loot']['state']): string {
  return state === 'loot' ? `tokens/loot_${r}` : state === 'controlled' ? `tokens/control_${r}` : `tokens/loot_${r}_emblem`
}
export const lootSlot = (r: RegionId): Pt => L.LOOT_POS[r]
/** The flag of a dominated region stands left of the dome, but never over the Army boxes that start at x = 1338 (Punjab's octagon is at the left edge). */
export const FLAG_MIN_X = 1356
export const flagSlot = (r: RegionId): Pt => [Math.max(FLAG_MIN_X, L.FLAG_POS[r][0]), L.FLAG_POS[r][1]]

/** Where the half-built Company ship token lies, relative to the octagon: clear of the loot slot, the governor, the flag and the order ovals (checked on the overlay). */
const BUILD_OFF: Readonly<Record<RegionId, Pt>> = {
  punjab: [48, -34], delhi: [-50, 40], bengal: [52, -44], maratha: [50, 34], bombay: [-56, -34], hyderabad: [-52, 36], mysore: [-56, -34], madras: [52, 36],
}
export function buildingSlot(r: RegionId): Pt {
  const d = L.DOME_POS[r]
  return [d[0] + BUILD_OFF[r][0], d[1] + BUILD_OFF[r][1]]
}

/** A Closed / Filled token is a chip on the oval's upper-right rim, half the printed size: the big £ value in the oval and the small export value stay readable
 *  (a full-size token hid the value the player needs to read on a closed order). */
export const CHIP_W = 28
export const CHIP_DX = 23
export const CHIP_DY = -26
export const chipSpot = (pos: readonly [number, number]): Pt => [pos[0] + CHIP_DX, pos[1] + CHIP_DY]

/** Elephant piece width (board points): about the width of one region's octagon plus a crate, the size of a real wooden piece next to the tokens. */
export const ELEPHANT_W = 70
const ELEPHANT_H = (ELEPHANT_W * 264) / 420
/** Things printed or drawn on the map that the Elephant must not stand on: [centre, radius]. Domes (octagon + the printed crate beside it), loot / control slots, flags, governors, order ovals. */
export function keepOuts(): { p: Pt; r: number }[] {
  const out: { p: Pt; r: number }[] = []
  for (const r of L.REGION_IDS) {
    const d = L.DOME_POS[r]
    out.push({ p: d, r: 36 }, { p: [d[0] + 50, d[1] + 2], r: 24 }, { p: L.LOOT_POS[r], r: 22 }, { p: L.FLAG_POS[r], r: 18 }, { p: L.GOVERNOR_POS[r], r: 24 })
    if (r === 'bengal') out.push({ p: [d[0] + 50, d[1] + 28], r: 22 }, { p: [d[0] + 50, d[1] - 24], r: 22 })
  }
  for (const id of Object.keys(L.ORDER_POS)) { const o = L.ORDER_POS[id]!; out.push({ p: o, r: 34 }, { p: chipSpot(o), r: 16 }) }
  return out
}
/** Moves a desired Elephant centre to the nearest nearby spot where its footprint touches no keep-out (a ring search; the piece stays near the border it stands on). */
export function clearElephant(want: Pt, outs = keepOuts()): Pt {
  const cost = (p: Pt): number => {
    let c = 0
    for (const k of outs) {
      // the footprint is a wide rectangle: distance from the keep-out centre to the rectangle
      const dx = Math.max(Math.abs(p[0] - k.p[0]) - ELEPHANT_W / 2, 0)
      const dy = Math.max(Math.abs(p[1] - k.p[1]) - ELEPHANT_H / 2, 0)
      const d = Math.hypot(dx, dy)
      if (d < k.r) c += k.r - d
    }
    return c
  }
  let best = want
  let bestC = cost(want)
  if (bestC === 0) return want
  for (let rad = 6; rad <= 72; rad += 6) {
    for (let a = 0; a < 24; a++) {
      const p: Pt = [want[0] + Math.cos((a / 24) * Math.PI * 2) * rad, want[1] + Math.sin((a / 24) * Math.PI * 2) * rad * 0.8]
      const c = cost(p) + rad * 0.05
      if (c < bestC) { bestC = c; best = p }
      if (bestC < 0.06 * rad) return best
    }
  }
  return best
}

/** Where the Elephant stands: in the middle of its region, or on the border facing the next region (the point where the line to that region's spot leaves the outline), nudged off whatever is printed or standing there. */
export function elephantPlacement(e: GameState['elephant']): { p: Pt; facing: 'left' | 'right'; border: boolean } {
  const a = L.ELEPHANT_SPOT[e.region]
  if (!e.facing) return { p: clearElephant(a), facing: 'right', border: false }
  const b = L.ELEPHANT_SPOT[e.facing]
  let tOut = 1
  for (let t = 0; t <= 1.0001; t += 0.02) {
    const p: Pt = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
    if (!L.pointInRegion(e.region, p)) { tOut = t; break }
  }
  const t = Math.max(0, tOut - 0.06)
  return { p: clearElephant([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]), facing: b[0] >= a[0] ? 'right' : 'left', border: true }
}

export interface ShipSlot { tok: ShipToken; p: Pt }
export interface SeaPlan {
  zone: SeaZone
  slots: ShipSlot[]
  /** ships that did not fit the tray (the last slot shows a count instead) */
  more: number
  morePos: Pt
  total: number
}
/** Ships of one sea zone laid on its tray slots (China-office ships are drawn by OfficesLayer on the China lane). */
export function seaPlan(s: GameState, z: SeaZone): SeaPlan {
  const spots = L.seaZones[z].ships
  const ships = zoneShips(s, z).filter((t) => t.kind !== 'china')
  const fits = ships.length <= spots.length
  const shown = fits ? ships : ships.slice(0, spots.length - 1)
  return {
    zone: z,
    slots: shown.map((tok, i) => ({ tok, p: spots[i]! })),
    more: fits ? 0 : ships.length - shown.length,
    morePos: spots[spots.length - 1]!,
    total: ships.length,
  }
}
export const shipKey = (t: ShipToken): string => (t.kind === 'player' ? `tokens/ship_${slug(t.name ?? '')}_${t.fatigued ? 'fatigued' : 'fresh'}` : t.kind === 'leased' ? 'tokens/ship_extra' : 'tokens/ship_company')

/** Hover text of a region (what the pieces on it say, in words). */
export function regionTitle(info: RegionInfo): string {
  const bits: string[] = []
  if (info.controlled) bits.push(`Company-controlled${info.presidency ? ` (${info.presidency[0]!.toUpperCase()}${info.presidency.slice(1)} Presidency)` : ''}`)
  else if (info.empire) bits.push(info.role === 'capital' ? `capital of an empire of ${info.empire.members.length} regions` : `dominated by ${regionName(info.empire.capital)}`)
  else bits.push('independent')
  if (!info.controlled) bits.push(`tower ${info.tower}${info.empire ? `, empire strength ${info.strength}` : ''}`)
  if (info.unrest) bits.push(`${info.unrest} unrest cube${info.unrest === 1 ? '' : 's'}`)
  if (info.loot.state === 'loot') bits.push(`loot £${info.loot.value}`)
  if (info.building) bits.push('a Company ship is half built here')
  return `${info.name}: ${bits.join('; ')}`
}

export const regionOfOrder = (id: string): RegionId => id.slice(0, id.lastIndexOf('_')) as RegionId
export const isRegionId = (v: string): v is RegionId => (REGIONS as readonly string[]).includes(v)

/** Union rectangle of what the old-style board targets (orders / regions / zones) name, for the camera. */
export function targetBox(t: { orders?: Record<string, number>; regions?: Record<string, number>; zones?: Record<string, number> }): L.Rect | null {
  const rs: L.Rect[] = []
  for (const id of Object.keys(t.orders ?? {})) { const p = L.ORDER_POS[id]; if (p) rs.push({ x: p[0] - 34, y: p[1] - 38, w: 68, h: 76 }) }
  for (const r of Object.keys(t.regions ?? {})) if (isRegionId(r)) rs.push(L.REGION_BBOX[r])
  for (const z of Object.keys(t.zones ?? {})) { if (z === 'china') rs.push(L.china.rect); else { const b = L.seaZones[z as L.SeaZoneId]; if (b) rs.push(b.tray) } }
  if (!rs.length) return null
  const x0 = Math.min(...rs.map((r) => r.x)); const y0 = Math.min(...rs.map((r) => r.y))
  const x1 = Math.max(...rs.map((r) => r.x + r.w)); const y1 = Math.max(...rs.map((r) => r.y + r.h))
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
}

// ───────────────────────────── ships waiting in port, the next event ─────────────────────────────
/** Ships that are not at sea: waiting at their shipyard (`yard`) or fitted to a firm (`firm:<owner>`). The printed board has no place for them, so they lie in "In port",
 *  a small ruled box on the empty sea south of the West Indian Ocean tray (our own placement, like the Debtors' Prison; same real ship tokens). Yard ships first. */
export const PORT = {
  rect: PORT_BOX.rect as L.Rect,
  caption: PORT_BOX.caption as Pt,
  cols: PORT_BOX.cols,
  pitch: PORT_BOX.px,
  rows: PORT_BOX.rows,
}
export const portSlot = (i: number): Pt => portSlotAt(i)
export interface PortShip { tok: ShipToken; where: 'yard' | 'firm'; owner: number | null }
export function portShips(s: GameState): PortShip[] {
  const out: PortShip[] = []
  for (const where of ['yard', 'firm'] as const) {
    for (const [name, sh] of Object.entries(s.ships)) {
      const loc = sh.location as string
      if (where === 'yard' ? loc !== 'yard' : !loc.startsWith('firm:')) continue
      const owner = where === 'firm' ? Number(loc.slice(5)) : (s.enterprises[`ship:${name}`]?.owner ?? null)
      out.push({ tok: { key: `p:${name}`, kind: 'player', name, owner, fatigued: sh.fatigued }, where, owner })
    }
  }
  return out
}
export interface PortPlan { slots: { ship: PortShip; p: Pt }[]; more: number; total: number }
/** Every family ship has its own permanent berth in the box (its place in the name order), so a ship that sails leaves a gap instead of making the others shuffle,
 *  and the same ship is always in the same place. 8 x 3 berths hold all 22 ships. */
export function portPlan(s: GameState): PortPlan {
  const ships = portShips(s)
  const cap = PORT.cols * PORT.rows
  const order = Object.keys(s.ships)
  const berth = (name: string | undefined): number => order.indexOf(name ?? '')
  const shown = ships.filter((x) => berth(x.tok.name) >= 0 && berth(x.tok.name) < cap)
  return { slots: shown.map((ship) => ({ ship, p: portSlot(berth(ship.tok.name)) })), more: ships.length - shown.length, total: ships.length }
}

/** The painted back of the top Events tile (the printed Events pile is not on the board): a small round tile lies near the region the next event strikes. */
export const NEXT_EVENT_W = 38
/** Clear land per region (found by a clearance search over the outline: off the domes, crates, loot / flag / governor slots, order ovals and chips, the unrest block, the printed name, the Elephant's spot). */
export const NEXT_EVENT_SPOT: Readonly<Record<RegionId, Pt>> = {
  punjab: [1430, 28], delhi: [1646, 24], bengal: [2040, 104], maratha: [1912, 264], bombay: [1438, 292], hyderabad: [1684, 390], mysore: [1682, 602], madras: [1764, 680],
}
export function nextEventPlan(s: GameState): { region: RegionId; tile: string; p: Pt } | null {
  const r = nextEventRegion(s)
  const tile = s.events.stack[0]
  if (!r || !tile) return null
  return { region: r, tile, p: NEXT_EVENT_SPOT[r] }
}
