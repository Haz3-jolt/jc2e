// The sea on the table, laid out for ships that can be SEEN: every ship token is 1.6x the old 34 pt (54 pt wide) and the three ship trays, the China lane and the
// "In port" box were re-laid on the empty sea so that nothing overlaps a storm cloud, a zone letter, a coast, an Army box, the red ribbon or the phase discs.
//
// The printed board has no ship trays, so these rectangles are ours (checked on the table image at 2x). `applySeaLayout()` writes them into the shared
// `boardLayout` objects (seaZones[z].tray / .ships and china.*) IN PLACE at import time (idempotent): every consumer that names a tray by anchor
// (`seaZones.W.tray`, `seaZones.W.ships.<k>`, `china.rect`, `china.ships`: the decision views, the camera focus, the Guide, the spectator, the hotspot rings)
// then lands on the same place the ships are drawn, without any of those files changing. boardLayout.ts itself is untouched.
import * as L from '../../../boardLayout.js'
import type { Pt, Rect } from '../../../boardLayout.js'

/** Width of a ship token on the table (board points). The old board used 34. */
export const SHIP_W = 54
/** The ship art is 256 x 233 px. */
export const SHIP_H = Math.round((SHIP_W * 233) / 256)
/** Ships in the In port box (not at sea) are smaller so all 22 family ships fit the free sea beside the coast. */
export const PORT_SHIP_W = 38
export const PORT_SHIP_H = Math.round((PORT_SHIP_W * 233) / 256)

export type TrayId = 'W' | 'S' | 'E'
interface TrayDef { rect: Rect; cols: number; rows: number; px: number; py: number }

/** Ship trays on clear sea. Slots shingle a little (pitch < token size) so a crowd stays inside its sea, row by row, left to right. */
export const TRAY_DEFS: Readonly<Record<TrayId, TrayDef>> = {
  // below the printed "W" and its storm cloud, left of the west coast
  W: { rect: { x: 1346, y: 688, w: 212, h: 134 }, cols: 4, rows: 3, px: 52, py: 42 },
  // south of the Madras coast, clear of the "S" letter / cloud above and of the Bengal Presidency box below
  S: { rect: { x: 1892, y: 788, w: 262, h: 144 }, cols: 5, rows: 3, px: 51, py: 44 },
  // under the printed "E" letter and its cloud, right of the Bengal coast, above the China lane
  E: { rect: { x: 1980, y: 564, w: 184, h: 124 }, cols: 4, rows: 3, px: 43, py: 37 },
}

/** Slot centres of a tray, row-major. */
export function traySlots(id: TrayId): Pt[] {
  const t = TRAY_DEFS[id]
  const x0 = t.rect.x + SHIP_W / 2 + 1
  const y0 = t.rect.y + SHIP_H / 2 + 1
  const out: Pt[] = []
  for (let r = 0; r < t.rows; r++) for (let c = 0; c < t.cols; c++) out.push([x0 + c * t.px, y0 + r * t.py])
  return out
}

/** The China lane: the Superintendent of Trade overlay at the left, the ships of its treasury (Company ships only) in two columns to its right. */
export const CHINA_LANE: { rect: Rect; office: Rect; holder: Pt; ships: Pt[] } = {
  rect: { x: 2000, y: 688, w: 168, h: 98 },
  office: { x: 2004, y: 692, w: 54, h: 40 },
  holder: [2031, 714],
  ships: [[2092, 716], [2137, 716], [2092, 758], [2137, 758]],
}

/** "In port": ships waiting at their shipyard or fitted to a firm, a ruled box on the empty sea south of the W tray. */
export const PORT_BOX: { rect: Rect; caption: Pt; cols: number; rows: number; px: number; py: number } = {
  rect: { x: 1346, y: 828, w: 318, h: 109 },
  caption: [1380, 841],
  cols: 8,
  rows: 3,
  px: 36,
  py: 27,
}
/** 8 x 3 slots hold all 22 family ships, so the box never overflows. */
export const portSlotAt = (i: number): Pt => [PORT_BOX.rect.x + 8 + PORT_SHIP_W / 2 + (i % PORT_BOX.cols) * PORT_BOX.px, PORT_BOX.rect.y + 19 + PORT_SHIP_H / 2 + Math.floor(i / PORT_BOX.cols) * PORT_BOX.py]

let applied = false
/** Write the sea layout into boardLayout's shared objects (in place, once). */
export function applySeaLayout(): void {
  if (applied) return
  applied = true
  for (const id of ['W', 'S', 'E'] as const) {
    const z = L.seaZones[id]
    Object.assign(z.tray, TRAY_DEFS[id].rect)
    z.ships.length = 0
    z.ships.push(...traySlots(id))
  }
  Object.assign(L.china.rect, CHINA_LANE.rect)
  Object.assign(L.china.office, CHINA_LANE.office)
  const h = L.china.holder as unknown as [number, number]
  h[0] = CHINA_LANE.holder[0]
  h[1] = CHINA_LANE.holder[1]
  L.china.ships.length = 0
  L.china.ships.push(...CHINA_LANE.ships)
}
applySeaLayout()
