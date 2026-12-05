/**
 * boardLayout.ts - exact slot geometry of the PRINTED John Company board, in board points.
 *
 * The table is one image of the whole printed board (web/assets/board/table.webp, 3400x1721 px; table_1600.webp for phones).
 * Everything here is in PDF POINTS of `assests/Board/John Company Game Board.pdf` (page 2353 x 1191): lay an
 * `<svg viewBox="0 0 2353 1191">` over the image and place every piece with these numbers. One board point = 1.4449 px of table.webp.
 *
 * Derivation (see web/NOTES/board_layout.md): the six tracks that were drawn as vectors (VP, negative VP, Standing, Debt, Votes, Pass/Fail)
 * and the Power tree nodes come straight from the PDF's vector drawings (`page.get_drawings()`); text-anchored things come from
 * `get_text`; the raster-only art (boxes, balance track, turn ribbon, ovals on the map) was measured on a 300 dpi render by centroid /
 * edge fitting and then checked on overlays (`python web/scripts/assets/board_overlay.py`).  The map section was converted from
 * src/mapLayout.ts (a crop whose origin is x=1338,y=0) and refined by fitting the printed order ovals.
 *
 * Conventions: `Pt` = [x, y] centre of a slot (a piece is drawn centred on it); `Rect` = {x, y, w, h} with x,y the top-left.
 * Slots in a "row"/"grid" are listed in fill order (left->right, then top->bottom).
 * Names: `allAnchors()` flattens everything into uniquely named anchors (`standing.3`, `office.president_madras.treasury.spot`, ...).
 */

import { assetPath } from './lib/assets.js'
export type Pt = readonly [number, number]
export interface Rect { x: number; y: number; w: number; h: number }
/** Anything slotsAlong understands: an array of spaces (index = space number) or a record keyed by space number (votes: -10..10). */
export type TrackLike = readonly Pt[] | Readonly<Record<number, Pt>>

export const BOARD_W = 2353
export const BOARD_H = 1191
/** The rendered table images (same art; the 1600 px one is for phones). viewBox for overlays is BOARD_W x BOARD_H. */
export const TABLE_IMG = { key: 'board/table', src: assetPath('board/table.webp'), w: 3400, h: 1721 } as const
export const TABLE_IMG_SMALL = { key: 'board/table_1600', src: assetPath('board/table_1600.webp'), w: 1600, h: 810 } as const
export const VIEWBOX = `0 0 ${BOARD_W} ${BOARD_H}`
/** Origin of the map crop used by mapLayout.ts (its coordinates + this = board points). */
export const MAP_ORIGIN: Pt = [1338, 0]

// ───────────────────────────── helpers ─────────────────────────────
const r1 = (v: number): number => Math.round(v * 10) / 10
const pt = (x: number, y: number): Pt => [r1(x), r1(y)]
const rect = (x: number, y: number, w: number, h: number): Rect => ({ x: r1(x), y: r1(y), w: r1(w), h: r1(h) })
/** n points starting at (x,y) stepping (dx,dy). */
const line = (x: number, y: number, dx: number, dy: number, n: number): Pt[] => Array.from({ length: n }, (_, i) => pt(x + dx * i, y + dy * i))
/** cols x rows grid of slot centres, row by row; `skip(c,r)` removes cells. */
const grid = (x: number, y: number, dx: number, dy: number, cols: number, rows: number, skip?: (c: number, r: number) => boolean): Pt[] => {
  const o: Pt[] = []
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (!skip?.(c, r)) o.push(pt(x + dx * c, y + dy * r))
  return o
}

export const rectCenter = (r: Rect): Pt => [r1(r.x + r.w / 2), r1(r.y + r.h / 2)]
export const rectRight = (r: Rect): number => r.x + r.w
export const rectBottom = (r: Rect): number => r.y + r.h
export const ptInRect = (p: Pt, r: Rect, pad = 0): boolean => p[0] >= r.x - pad && p[0] <= r.x + r.w + pad && p[1] >= r.y - pad && p[1] <= r.y + r.h + pad
export const rectInRect = (a: Rect, b: Rect, pad = 0): boolean => a.x >= b.x - pad && a.y >= b.y - pad && a.x + a.w <= b.x + b.w + pad && a.y + a.h <= b.y + b.h + pad

/**
 * The slots of a track from space `from` to space `to` inclusive (ascending or descending), e.g. `slotsAlong(layout.tracks.balance, 3, 9)`
 * to draw a path / highlight a stretch of the Balance track. Spaces missing from the track are skipped.
 */
export function slotsAlong(track: TrackLike, from: number, to: number): Pt[] {
  const out: Pt[] = []
  const step = from <= to ? 1 : -1
  for (let i = from; step > 0 ? i <= to : i >= to; i += step) {
    const p = (track as Record<number, Pt>)[i]
    if (p) out.push(p)
  }
  return out
}

/**
 * Offsets for `n` pieces sharing one space (pawns on a track space, pieces on a map order...): a tight fan around the slot centre,
 * `i` = index of this piece. Keeps the first piece exactly on the printed space.
 */
export function fanOffset(i: number, n: number, pitch = 9): Pt {
  if (n <= 1) return [0, 0]
  const a = (i / n) * Math.PI * 2 - Math.PI / 2
  const r = Math.min(pitch, pitch * (n / 3))
  return [r1(Math.cos(a) * r), r1(Math.sin(a) * r)]
}

// ───────────────────────────── tracks ─────────────────────────────
/** Typical physical size (board points) of the piece that sits on each track space, for drawing pawns. */
export const TRACK_SPACE_R = { standing: 24.1, debt: 24.1, balance: 20, vp: 22.6, votes: 20.9, turn: 21 } as const

/** Company Standing 0..7 (0 = F failure, 1 starred, 4 = S special). Vector circles, centre y 134.2, pitch 61.17. */
export const standing: readonly Pt[] = line(596.35, 134.2, 61.17, 0, 8)
/** Company Debt 0..8 (5..8 lined, 8 starred). Vector circles, centre y 269.15, pitch 53.77. */
export const debt: readonly Pt[] = line(596.35, 269.15, 53.77, 0, 9)
/** Company Balance 0..40 along the bottom (printed squares; measured on the 300 dpi render, pitch 54.27). */
export const balance: readonly Pt[] = line(54.3, 1137.9, 54.266, 0, 41)
/** Victory points 0..20 along the top (vector diamonds, pitch 48.655). */
export const vp: readonly Pt[] = line(53.95, 53.15, 48.655, 0, 21)
/** Negative victory points -1,-2,-3 (the black diamonds under the VP 0 space). */
export const vpNeg: Readonly<Record<1 | 2 | 3, Pt>> = { 1: pt(53.95, 101.6), 2: pt(53.95, 150.1), 3: pt(53.95, 198.8) }
/**
 * Votes track on the right edge, signed vote lead -10..10: +10 (printed "10") is the space under the PASS box at the top,
 * -10 the space above the FAIL box at the bottom, 0 in the middle (y 595.1). Vector circles, pitch 49.29.
 */
export const votes: Readonly<Record<number, Pt>> = Object.fromEntries(Array.from({ length: 21 }, (_, i) => [10 - i, pt(2304.05, 102.8 + 49.29 * i)]))
/** The Pass and Fail boxes (printed ovals) at the two ends of the votes track. */
export const votePass: Rect = rect(2277.5, 39.4, 53.1, 24.4)
export const voteFail: Rect = rect(2277.5, 1127.6, 53.1, 24.3)
/** Turn track 1..8 (red discs on the left ribbon; pitch 48.3). Start marks: turn 1 = 1710, 3 = 1758, 5 = 1813. */
export const turn: Readonly<Record<number, Pt>> = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [i + 1, pt(328.6, 256 + 48.3 * i)]))
export const TURN_START_MARKS: Readonly<Record<string, number>> = { '1710': 1, '1758': 3, '1813': 5 }
/** The printed scenario end-of-game ticks on the turn ribbon: the game ends after turn 5 (1710), 7 (1758) or 8 (1813). */
export const turnEndMarks: Readonly<Record<'1710' | '1758' | '1813', Pt>> = { '1710': pt(328.6, 473.6), '1758': pt(328.6, 571), '1813': pt(328.6, 620) }

/** Power tree node boxes (vector rects 64x50.4). Index = engine POWER_VALUES order: 0 social (2 power), 1 company_share (1), 2 shipping (0), 3 manufacturing (0). */
export const POWER_NODE_ORDER = ['social', 'company_share', 'shipping', 'manufacturing'] as const
export const powerTree: readonly Pt[] = [pt(462.65, 136.3), pt(462.65, 204.6), pt(423.9, 272.4), pt(501.4, 272.4)]
export const powerNodeSize: readonly [number, number] = [64, 50.4]
/** The printed "2" and "1" power badges left of the tree. */
export const powerBadge: Readonly<Record<'2' | '1', Pt>> = { '2': pt(402.6, 137), '1': pt(403.3, 204.4) }

/**
 * Phase ribbon: the red ribbon around the board is the phase track; one cartouche per phase in play order: down the left side
 * (London Season .. Hiring), along the bottom (the seven office ovals, left to right) and down the right side (Upkeep .. China).
 * `phase.<id>` = centre of the cartouche, where the silver phase pawn sits.
 */
export const PHASE_ORDER = ['london_season', 'family', 'firms', 'hiring', 'chairman', 'director_of_trade', 'manager_of_shipping', 'military_affairs', 'crown_bombay', 'crown_madras', 'crown_bengal', 'upkeep_refresh', 'parliament_meets', 'events_in_india', 'revenue', 'bonuses', 'china'] as const
export type PhaseId = (typeof PHASE_ORDER)[number]
export const phase: Readonly<Record<PhaseId, Pt>> = {
  london_season: pt(328.8, 688), family: pt(328.8, 790.5), firms: pt(328.8, 891), hiring: pt(328.8, 990.5),
  chairman: pt(417.2, 1075.5), director_of_trade: pt(689.8, 1075.5), manager_of_shipping: pt(905.8, 1075.5), military_affairs: pt(1119.5, 1075.5),
  crown_bombay: pt(1334.3, 1075.5), crown_madras: pt(1632.8, 1075.5), crown_bengal: pt(1929.9, 1075.5),
  upkeep_refresh: pt(2227.1, 463.5), parliament_meets: pt(2227.1, 577.5), events_in_india: pt(2227.1, 684), revenue: pt(2227.1, 784), bonuses: pt(2227.1, 897.2), china: pt(2227.1, 994.8),
}

// ───────────────────────────── prizes (far left) ─────────────────────────────
export interface PrizeBox {
  /** The painted prize box (the whole painting). Prize 1 is the top one (cost 2) .. prize 5 the bottom one (cost 20). */
  rect: Rect
  /** Six family-piece slots in a row along the grass at the bottom of the painting. */
  slots: Pt[]
  /** The purple cost circle (top left). */
  cost: Pt
  /** The upkeep circle right of the cost, or null where nothing is printed (prize 1). */
  upkeep: Pt | null
  /** The victory-point diamond (top right), or null where none is printed (prize 1). */
  vp: Pt | null
  /** The window-tax icons along the top (0..4, centred on x=153). */
  windows: Pt[]
}
const prizeRects: Rect[] = [rect(32.4, 237.1, 239.3, 158.2), rect(32.4, 411.6, 239.3, 158.2), rect(32.4, 585.8, 239.3, 158.5), rect(32.4, 760.1, 242.7, 158.4), rect(32.4, 934.5, 242.7, 158.5)]
/** prizes[0] = prize_1 (top, cost 2) .. prizes[4] = prize_5 (bottom, cost 20). */
export const prizes: readonly PrizeBox[] = prizeRects.map((r, i) => ({
  rect: r,
  slots: line(62, r.y + r.h - 22, 32, 0, 6),
  cost: pt(r.x + 24.3, r.y + 25.4),
  upkeep: i === 0 ? null : pt(r.x + 51, r.y + 25.1),
  vp: i === 0 ? null : pt(250, r.y + 25.3),
  windows: i === 0 ? [] : line(153.3 - 10 * (i - 1) , r.y + 25, 20, 0, i),
}))

// ───────────────────────────── Court of Directors, Stock Exchange ─────────────────────────────
export interface StockOval {
  /** STOCK_PRICES index 0..4 (prices 2,3,3,4,5 left to right; the ovals alternate low/high along the printed arrows). */
  price: number
  center: Pt
  rx: number
  ry: number
}
/** The whole printed Court box: the five Stock Exchange ovals on top, the Court of Directors area below. */
export const court = {
  rect: rect(382.6, 638, 241.4, 402.5),
  /** The lower "Court of Directors" part (also the Chairman's office space). */
  lower: rect(382.6, 804, 241.4, 236.5),
  /** The five Stock Exchange ovals, engine STOCK_PRICES order. One family piece (or Company share marker) sits on each. */
  stock: [
    { price: 2, center: pt(421.9, 754.8), rx: 28, ry: 33 },
    { price: 3, center: pt(462.4, 685.7), rx: 28, ry: 33 },
    { price: 3, center: pt(502.9, 755.0), rx: 28, ry: 33 },
    { price: 4, center: pt(543.8, 685.7), rx: 28, ry: 33 },
    { price: 5, center: pt(584.8, 754.8), rx: 28, ry: 33 },
  ] as StockOval[],
  /** The Chairman's family piece (also the Chairman's share): on the Chairman's roundel in the red ribbon, like every office holder (owner, round 12). */
  chairman: phase.chairman,
  /** 20 slots (5 x 4) for the family pieces that sit in the Court of Directors. */
  slots: grid(410, 892, 45, 38, 5, 4),
}

/** Pensioners box (left of Vacant Offices): 18 slots (3 x 6) under the tab. */
export const pensioners = { rect: rect(655.5, 637.5, 121.5, 270), slots: grid(687, 700, 32, 36, 3, 6) }
/** Vacant Offices box: where the face-down stack of unused office cards lies. */
export const vacantOffices = { rect: rect(777, 637.5, 278, 270), stack: rect(841, 677, 150, 210) }
/** The End Game Scoring reference panel (nothing sits on it). */
export const endGameScoring = { rect: rect(86.8, 88.2, 263.7, 135.6) }
/** London Season Display: three face-up cards (5:7). `cards[0]` is the left one. */
export const londonSeason = {
  rect: rect(381.1, 316, 673.3, 290.3),
  cards: [rect(409, 346, 172, 240), rect(632, 346, 172, 240), rect(855, 346, 172, 240)],
}

// ───────────────────────────── armies ─────────────────────────────
export type ArmyId = 'bombay' | 'madras' | 'bengal'
export interface ArmyBox {
  rect: Rect
  /** The oval with the tricorn left of the name banner: the Commander slot. */
  commander: Pt
  /** The "top half" of the box (above the banner): ready (active) officers / regiments / alliances. */
  readyRect: Rect
  ready: Pt[]
  /** The striped half under the banner: exhausted pieces. */
  exhaustedRect: Rect
  exhausted: Pt[]
  /** The printed hexagon (bottom right) and, per local alliance, the line of text it sits on. */
  allianceHex: Rect
  alliances: Record<string, Pt>
}
const armyTop: Record<ArmyId, number> = { bombay: 30.7, madras: 333.6, bengal: 636.5 }
const armyHex: Record<ArmyId, { hex: Rect; slots: Record<string, Pt> }> = {
  bombay: { hex: rect(1278, 248, 54, 47), slots: { rajput_prince: pt(1305, 267), sikhs: pt(1305, 278.4) } },
  madras: { hex: rect(1281, 551, 54, 47), slots: { nizam: pt(1308, 569.3), arcot: pt(1308, 581.8) } },
  bengal: { hex: rect(1281, 855, 54, 47), slots: { awadh: pt(1308, 865.5), jagat_seths: pt(1308, 877.3), orissa: pt(1308, 889.6) } },
}
/** Unbought alliances lie side by side, never piled (owner, round 7): the first on the printed hexagon, the k-th `k * ALLIANCE_STEP` to its left. */
export const ALLIANCE_SIZE = 52
export const ALLIANCE_STEP = ALLIANCE_SIZE + 6
const mkArmy = (id: ArmyId): ArmyBox => {
  const t = armyTop[id]
  const hx = armyHex[id].hex
  const n = Object.keys(armyHex[id].slots).length
  // a tired piece's slot (about 30 pt) that would lie under one of the army's alliances is left out
  const underAlliance = (c: number, r: number): boolean => {
    const x = 1108 + 34 * c, y = t + 190 + 32 * r
    return Array.from({ length: n }, (_, k) => k).some((k) => {
      const ax = hx.x + hx.w / 2 - k * ALLIANCE_STEP, ay = hx.y + hx.h / 2
      return Math.abs(x - ax) < ALLIANCE_SIZE / 2 + 15 && Math.abs(y - ay) < hx.h / 2 + 15
    })
  }
  return {
    rect: rect(1084, t, 255, 272.4),
    commander: pt(1121, t + 136),
    readyRect: rect(1092, t + 6, 240, 100),
    ready: grid(1108, t + 22, 34, 34, 7, 3),
    exhaustedRect: rect(1092, t + 164, 240, 104),
    exhausted: grid(1108, t + 190, 34, 32, 7, 3, underAlliance),
    allianceHex: armyHex[id].hex,
    alliances: armyHex[id].slots,
  }
}
export const armies: Readonly<Record<ArmyId, ArmyBox>> = { bombay: mkArmy('bombay'), madras: mkArmy('madras'), bengal: mkArmy('bengal') }

// ───────────────────────────── offices along the red ribbon ─────────────────────────────
export type OfficeBoxId = 'chairman' | 'director_of_trade' | 'manager_of_shipping' | 'military_affairs' | 'president_bombay' | 'president_madras' | 'president_bengal'
export interface OfficeBox {
  /** Printed box above the ribbon = where the office card lies (the Governor General overlay replaces Director of Trade). */
  card: Rect
  /** Where the office holder's family piece stands. */
  holder: Pt
  /** Four spots for orange fatigue cubes (cards carry fatigue). */
  fatigue: Pt[]
  /** The office treasury: box + the centre of the printed coin stack where the coin pile goes. Absent for Chairman and Military Affairs. */
  treasury?: { rect: Rect; spot: Pt }
  /** Presidency Writers box (right half of the Presidency box) with 15 slots. */
  writers?: { rect: Rect; slots: Pt[] }
  /** Military Affairs: the Officers-in-Training area (printed fort and pistol) with 8 slots. */
  officersInTraining?: { rect: Rect; slots: Pt[] }
  /** Centre of the red ribbon cartouche (same as phase.<office>). */
  ribbon: Pt
}
const OB_TOP = 940
const OB_H = 110
const fatigueRow = (c: Rect): Pt[] => line(c.x + c.w - 64, c.y + 16, 16, 0, 4)
const coinBox = (cx: number, cy = 998.5): { rect: Rect; spot: Pt } => ({ rect: rect(cx - 43, cy - 32, 86, 64), spot: pt(cx, cy) })
const mkBox = (x: number, w: number, extra: Partial<OfficeBox> & Pick<OfficeBox, 'ribbon'>): OfficeBox => {
  const card = rect(x, OB_TOP, w, OB_H)
  return { card, holder: pt(x + 24, OB_TOP + 34), fatigue: fatigueRow(card), ...extra }
}
/** coinX / writersX = centres of the printed coin-stack and quill-hand art (measured on the raster). */
const presidency = (x: number, w: number, coinX: number, writersX: number, ribbon: Pt): OfficeBox => mkBox(x, w, {
  ribbon,
  treasury: coinBox(coinX),
  writers: { rect: rect(writersX - 70, 962, 140, 84), slots: grid(writersX - 48, 972, 24, 28, 5, 3) },
})
export const offices: Readonly<Record<OfficeBoxId, OfficeBox>> = {
  chairman: {
    card: court.lower, holder: court.chairman, ribbon: phase.chairman,
    fatigue: line(560, 830, 16, 0, 4),
  },
  director_of_trade: mkBox(656, 182, { ribbon: phase.director_of_trade, treasury: coinBox(743.6) }),
  manager_of_shipping: mkBox(870, 183, { ribbon: phase.manager_of_shipping, treasury: coinBox(961.7) }),
  military_affairs: mkBox(1085, 183, {
    ribbon: phase.military_affairs,
    officersInTraining: { rect: rect(1128, 962, 136, 80), slots: grid(1144, 980, 34, 38, 4, 2) },
  }),
  president_bombay: presidency(1299, 266, 1373.2, 1485.6, phase.crown_bombay),
  president_madras: presidency(1597, 265, 1670.9, 1783.2, phase.crown_madras),
  president_bengal: presidency(1897, 265, 1968.6, 2080.9, phase.crown_bengal),
}

// ───────────────────────────── sea zones, China ─────────────────────────────
export type SeaZoneId = 'W' | 'S' | 'E'
export interface SeaZoneBox {
  /** Printed zone letter / label centre. */
  label: Pt
  /** The printed storm cloud. */
  storm: Pt
  /** Ship tray (clear sea, kept off the red ribbon); `ships` = ship-token slots (token ~36 pt wide): W 5x2, S 6x2, E 4x3, row-major. */
  tray: Rect
  ships: Pt[]
}
const zoneTray = (t: Rect, cols: number, rows: number, y0: number, dy: number): Pt[] => {
  const pitch = (t.w - 16) / cols
  return grid(t.x + 8 + pitch / 2, t.y + y0, pitch, dy, cols, rows)
}
const trayW = rect(1346, 700, 196, 104)
const trayS = rect(1894, 790, 224, 104)
const trayE = rect(2000, 566, 168, 112)
export const seaZones: Readonly<Record<SeaZoneId, SeaZoneBox>> = {
  W: { label: pt(1405, 650), storm: pt(1454, 622), tray: trayW, ships: zoneTray(trayW, 5, 2, 34, 38) },
  S: { label: pt(1935, 740), storm: pt(1961, 715), tray: trayS, ships: zoneTray(trayS, 6, 2, 34, 38) },
  E: { label: pt(2090, 535), storm: pt(2119, 508), tray: trayE, ships: zoneTray(trayE, 4, 3, 24, 34) },
}
/** The China lane: the printed sea route runs to the lower right; ships "in China" and the Superintendent of Trade overlay sit here (nothing is printed in this spot). */
export const china = {
  rect: rect(2040, 688, 128, 98),
  /** The Superintendent of Trade in China office overlay (+ its holder piece). */
  office: rect(2046, 694, 54, 40),
  holder: pt(2073, 714),
  ships: grid(2064, 760, 40, 0, 3, 1),
}

// ───────────────────────────── the map (from mapLayout.ts, origin 1338,0) ─────────────────────────────
export type RegionId = 'punjab' | 'delhi' | 'bengal' | 'maratha' | 'bombay' | 'hyderabad' | 'mysore' | 'madras'
export const REGION_IDS: readonly RegionId[] = ['punjab', 'delhi', 'bengal', 'maratha', 'bombay', 'hyderabad', 'mysore', 'madras']
/** Centre of every printed order oval, fitted on the printed outline. Closed / Filled order tokens are drawn centred here at ORDER_TOKEN_SIZE. */
export const ORDER_POS: Readonly<Record<string, Pt>> = {
  punjab_1: pt(1494, 72.4), delhi_1: pt(1707.7, 59.4), delhi_2: pt(1848.4, 110.4), delhi_3: pt(1657.5, 130),
  bengal_1: pt(2031.6, 214), bengal_2: pt(2185.2, 304.8),
  maratha_1: pt(1867.9, 208.2), maratha_2: pt(1713.8, 313.7), maratha_3: pt(1948.3, 380.7),
  bombay_1: pt(1529.1, 176.6), bombay_2: pt(1594.8, 307.3), bombay_3: pt(1508, 402.1),
  hyderabad_1: pt(1808.6, 507.4), mysore_1: pt(1627.7, 575.6), mysore_2: pt(1686.2, 664),
  madras_1: pt(1833.4, 661.6), madras_2: pt(1786, 738),
}
/** Outer size of a printed order oval (w, h) - the footprint of a closed/filled order token. */
export const ORDER_TOKEN_SIZE: readonly [number, number] = [56, 66]
/** Centre of each region's printed octagon: Company seal / tower stack / flag are drawn here (octagon about 62 pt across). */
export const DOME_POS: Readonly<Record<RegionId, Pt>> = {
  punjab: pt(1385, 86), delhi: pt(1907, 62), bengal: pt(2145, 200), maratha: pt(1764, 198),
  bombay: pt(1540, 490), hyderabad: pt(1675, 505), mysore: pt(1583, 690), madras: pt(1785, 815),
}
export const DOME_SIZE = 62
const off = (p: Pt, dx: number, dy: number): Pt => pt(p[0] + dx, p[1] + dy)
/** Control / loot token slot (27 pt wide token) - clear of printed ovals and export crates. */
export const LOOT_POS: Readonly<Record<RegionId, Pt>> = {
  punjab: off(DOME_POS.punjab, 56, 30), delhi: off(DOME_POS.delhi, 52, 54), bengal: off(DOME_POS.bengal, -52, 34), maratha: off(DOME_POS.maratha, -52, 34),
  bombay: off(DOME_POS.bombay, 52, 34), hyderabad: off(DOME_POS.hyderabad, 48, 54), mysore: off(DOME_POS.mysore, 52, 34), madras: off(DOME_POS.madras, -52, 34),
}
/** Governor overlay / chip slot under the dome. */
export const GOVERNOR_POS: Readonly<Record<RegionId, Pt>> = Object.fromEntries(REGION_IDS.map((r) => [r, off(DOME_POS[r], 0, 46)])) as Record<RegionId, Pt>
/** Flag (empire capital / dominated) slot left of the dome. */
export const FLAG_POS: Readonly<Record<RegionId, Pt>> = Object.fromEntries(REGION_IDS.map((r) => [r, off(DOME_POS[r], -40, 8)])) as Record<RegionId, Pt>
/** Anchor (centre) of the 4 x 2 block of orange unrest-cube spots in each region (a clear patch of land). */
export const UNREST_ANCHOR: Readonly<Record<RegionId, Pt>> = {
  punjab: pt(1430, 145), delhi: pt(1790, 35), bengal: pt(2090, 150), maratha: pt(1830, 300),
  bombay: pt(1440, 240), hyderabad: pt(1690, 440), mysore: pt(1680, 738), madras: pt(1730, 610),
}
export const UNREST_PITCH = 13
/** Eight cube spots per region (4 per row, 2 rows, row-major). */
export const UNREST_SPOTS: Readonly<Record<RegionId, Pt[]>> = Object.fromEntries(
  REGION_IDS.map((r) => [r, grid(UNREST_ANCHOR[r][0] - 1.5 * UNREST_PITCH, UNREST_ANCHOR[r][1] - UNREST_PITCH / 2, UNREST_PITCH, UNREST_PITCH, 4, 2)]),
) as Record<RegionId, Pt[]>
/** A clear spot inside each region: the Elephant rests / arrows start here; also a good place for a name tag. */
export const ELEPHANT_SPOT: Readonly<Record<RegionId, Pt>> = {
  punjab: pt(1450, 150), delhi: pt(1778, 95), bengal: pt(2113, 120), maratha: pt(1838, 285),
  bombay: pt(1510, 265), hyderabad: pt(1753, 450), mysore: pt(1668, 755), madras: pt(1773, 615),
}
/** Where the printed region name sits (centre of the lettering). */
export const REGION_LABEL: Readonly<Record<RegionId, Pt>> = {
  punjab: pt(1390, 130), delhi: pt(1790, 70), bengal: pt(2160, 100), maratha: pt(1780, 260),
  bombay: pt(1440, 215), hyderabad: pt(1760, 425), mysore: pt(1590, 650), madras: pt(1740, 790),
}

/** Region outlines traced from the printed watercolour of each region (300-dpi board render, 2 px/pt; the region's own order ovals and octagon folded in, so a piece on the coast
 * belongs to its region), simplified to 0.9 pt. They sit on the inner edge of the printed white borders. Clipped at x=1338 on the left (the Army boxes start there). Use for hit-testing / highlighting. */
export const REGION_POLY: Readonly<Record<RegionId, readonly (readonly [number, number])[]>> = {
  punjab: [[1343,179.5],[1346,179],[1354,173.5],[1382,166],[1424,162.5],[1442,167],[1451,164],[1461,151],[1471,143],[1480,141],[1498,130],[1506,128.5],[1512.5,129.5],[1530,110],[1536,101],[1540,91.5],[1552.5,77],[1550.5,71.5],[1552,64.5],[1551.5,57],[1556,51],[1561,48.5],[1564,36],[1575,25],[1583.5,21.5],[1590,21],[1598,14],[1610.5,9.5],[1613,0],[1338,0],[1338,29],[1338,30],[1338,32],[1338,35.5],[1338.5,40.5],[1338.5,141.5],[1343,152]],
  delhi: [[1522.5,126.5],[1548,127],[1561,131.5],[1571.5,133],[1594.5,141.5],[1598.5,145.5],[1600,150.5],[1604,155.5],[1605,162],[1609.5,169],[1610.5,177.5],[1614,183.5],[1618,196.5],[1620.5,199],[1628,191],[1661,173.5],[1671,172.5],[1686.5,163.5],[1691.5,158.5],[1698.5,155.5],[1719.5,150.5],[1737.5,152],[1774,150.5],[1795.5,151.5],[1804,149],[1810,149],[1817.5,144.5],[1827.5,142.5],[1834,144],[1839,149],[1855,157],[1862.5,163],[1864,166],[1862.5,173],[1858.5,177],[1852.5,180],[1851,182.5],[1853.5,183],[1859,179.5],[1863.5,178.5],[1871.5,178.5],[1884,183.5],[1885,182],[1872.5,175.5],[1868,169.5],[1868,165.5],[1872.5,159.5],[1885,158],[1890,159.5],[1894.5,163],[1898.5,160.5],[1912.5,157],[1920,153],[1927.5,152.5],[1941,142.5],[1948.5,141.5],[1956.5,138.5],[1962.5,138.5],[1977.5,129.5],[1981,126],[1985.5,110.5],[1975,102],[1973.5,98.5],[1973.5,93],[1981,77.5],[1980,64.5],[1984,48.5],[1980.5,42],[1980,34.5],[1958,17],[1956.5,14],[1956.5,9],[1958,6],[1956.5,0],[1617.5,0],[1616.5,8],[1611.5,14.5],[1598.5,19],[1591.5,25.5],[1584.5,26.5],[1575,30.5],[1568,39],[1565,47],[1561,50.5],[1554.5,51.5],[1554.5,57.5],[1556.5,61.5],[1555,69],[1557,74],[1556.5,79.5],[1552.5,86],[1544.5,93.5],[1536,110],[1522.5,124.5]],
  bengal: [[1961,0],[1962,7.5],[1960,11.5],[1960.5,15],[1966.5,17.5],[1983.5,32.5],[1985,35.5],[1985,41],[1988.5,46.5],[1988.5,53.5],[1985,64],[1985.5,78.5],[1978,94],[1978,97.5],[1981,101.5],[1988.5,107],[1990,114.5],[1986,127],[1980.5,134],[1964.5,143],[1955,145],[1954,167.5],[1956,179.5],[1958,217],[1954.5,222],[1954.5,227],[1976,236.5],[1981,243],[1981,247.5],[1978,253],[1970,260],[1969,262],[1969.5,270.5],[1963.5,278],[1958.5,279.5],[1953.5,278],[1950.5,275],[1948,267],[1946.5,266.5],[1941.5,273.5],[1941,281.5],[1949.5,284.5],[1954,281],[1960.5,280.5],[1966,284.5],[1968.5,290],[1975,283],[1986.5,282.5],[2009,274.5],[2016,273.5],[2030.5,277.5],[2043,273.5],[2058.5,271],[2065.5,273.5],[2084,284],[2091,291.5],[2097,301],[2103,304.5],[2110,312],[2125.5,305],[2139,303],[2141.5,301],[2143.5,295],[2147.5,291],[2152.5,289.5],[2156.5,290.5],[2160.5,295],[2160.5,311.5],[2166,324.5],[2173,331],[2182,334.5],[2190.5,334],[2197,331],[2204,324.5],[2208,317],[2210,301],[2209,295],[2205,286],[2199,279.5],[2193.5,276.5],[2190,272],[2195,256],[2219.5,231.5],[2231,227],[2233,221.5],[2236,218.5],[2241,217],[2246.5,218],[2255.5,211],[2265,211],[2269.5,209.5],[2274,210.5],[2281.5,205.5],[2281.5,199],[2283.5,191.5],[2288,186],[2288,166.5],[2285,163],[2282.5,156],[2283,145.5],[2288,137.5],[2288,117],[2282.5,106],[2282.5,98.5],[2288,88],[2288,65],[2281,63],[2276.5,57],[2276.5,46],[2281,40],[2288,38],[2288,0]],
  maratha: [[2107,319.5],[2102.5,311.5],[2091.5,303],[2081,288.5],[2059,276.5],[2043.5,279],[2033.5,283],[2024.5,282.5],[2017.5,279],[2010,280],[1986.5,288],[1968,284.5],[1963,280.5],[1961.5,273.5],[1963,270.5],[1963.5,260],[1965,257],[1973.5,250],[1976,244.5],[1969.5,239.5],[1954,234],[1948.5,227],[1948.5,221.5],[1952,213.5],[1948.5,171],[1949.5,148.5],[1948,147.5],[1941.5,148.5],[1930,157.5],[1921.5,158.5],[1908.5,164.5],[1894.5,168],[1890,167],[1885.5,163.5],[1875,163.5],[1866,166],[1860,165],[1837,154],[1830,148],[1821,149],[1810.5,154],[1793.5,157],[1777.5,155.5],[1767,156.5],[1714.5,156],[1697.5,161],[1687.5,169],[1674.5,176],[1668.5,178],[1662.5,178],[1630.5,195.5],[1624.5,203],[1618.5,220],[1617.5,243],[1618.5,260.5],[1628,270],[1640,287],[1640.5,294],[1646,301],[1653,325],[1654.5,335],[1660,344],[1660.5,348],[1669,354.5],[1676.5,355.5],[1690,363],[1698.5,365],[1703.5,371],[1706.5,380],[1707,387.5],[1714,398.5],[1716.5,398.5],[1723,390.5],[1730.5,386.5],[1738.5,384.5],[1746,379.5],[1757,377.5],[1764.5,374.5],[1769.5,374.5],[1786.5,381],[1805,390],[1810.5,395.5],[1813,404],[1818,410],[1830,419],[1844.5,424.5],[1853.5,431.5],[1862.5,441.5],[1864.5,446],[1880.5,460],[1883.5,460.5],[1892.5,457],[1899,458.5],[1903.5,463.5],[1907.5,472],[1924,482.5],[1932.5,482],[1941,485.5],[1943,485],[1954,477],[1965,464.5],[1976.5,457.5],[1980.5,453],[1988.5,450.5],[1991.5,447.5],[1994,441],[2005.5,431.5],[2016,420],[2020.5,413],[2027,406.5],[2041,398],[2047,389.5],[2055,388.5],[2062.5,383],[2071,379.5],[2076,379],[2080,375.5],[2086.5,373.5],[2089,368],[2095,362],[2095,357],[2096.5,354],[2100,350.5],[2104.5,349],[2106.5,346],[2107,340.5],[2104,333.5],[2103.5,327.5]],
  bombay: [[1338,163.5],[1338,168.5],[1338,173.5],[1338,187],[1338,188],[1345,194],[1349.5,200],[1349,213],[1352,216],[1358.5,218.5],[1365,226],[1371.5,228.5],[1376,235],[1382.5,233],[1387.5,234.5],[1390.5,237.5],[1392,244.5],[1386.5,251],[1382.5,252],[1377.5,251],[1373.5,247.5],[1372,244],[1367.5,246.5],[1365,251],[1366,261.5],[1372,268.5],[1393,287],[1407.5,306.5],[1417,314.5],[1420,319.5],[1428.5,322.5],[1441,329.5],[1450.5,329],[1456.5,327],[1461,323.5],[1468.5,322.5],[1488.5,313],[1493,309.5],[1495,300.5],[1500,296],[1506.5,295.5],[1512,299.5],[1513.5,302.5],[1513.5,312],[1517.5,318],[1521,327.5],[1521.5,340],[1514.5,352.5],[1514,359.5],[1510,368],[1506.5,371.5],[1493,377.5],[1488,383.5],[1484,392.5],[1483,405.5],[1487,418.5],[1494.5,427.5],[1501,431],[1512.5,432.5],[1517.5,438.5],[1518,446],[1523.5,458.5],[1523.5,462],[1511.5,478],[1509.5,484.5],[1509.5,495.5],[1511.5,502],[1516,509.5],[1522.5,515.5],[1534.5,522],[1537.5,534],[1545.5,553.5],[1547.5,554],[1555,549.5],[1565.5,547],[1571,544],[1580,543.5],[1610,536],[1625.5,527.5],[1634.5,524.5],[1634.5,512],[1629,505],[1626.5,498],[1617.5,491.5],[1602.5,485],[1597.5,479],[1596.5,470.5],[1599.5,458.5],[1599,439.5],[1590.5,428],[1589.5,416.5],[1593.5,398],[1604,385],[1607.5,378],[1623.5,361.5],[1628.5,359],[1630,355],[1634,351],[1641.5,348.5],[1648.5,351.5],[1656,350.5],[1656,346.5],[1650.5,336.5],[1648,319],[1642,303.5],[1636,295],[1635.5,288.5],[1613.5,260.5],[1613.5,220],[1618,205],[1606,178.5],[1605,169.5],[1600.5,162.5],[1598.5,150.5],[1593.5,146],[1585,142],[1567.5,136.5],[1557.5,135],[1550.5,132],[1519,131],[1511,134],[1502,132.5],[1487.5,140.5],[1483,144.5],[1472.5,147.5],[1466,151],[1463.5,156.5],[1453.5,167.5],[1440.5,171.5],[1426,167],[1411,167],[1402,169],[1381,170.5],[1352,177.5],[1347,176],[1342.5,170],[1342.5,159],[1338,161]],
  hyderabad: [[1597.5,400.5],[1594.5,411],[1593.5,421.5],[1595,427.5],[1603,438.5],[1603.5,461.5],[1601,471.5],[1601.5,476.5],[1604,480.5],[1620,487.5],[1630.5,496],[1633,503],[1638.5,509.5],[1640,523.5],[1654.5,534.5],[1657,543],[1663.5,550.5],[1663.5,556],[1665,557.5],[1677,555.5],[1685.5,547.5],[1697.5,544.5],[1702.5,546],[1706,549.5],[1708.5,556.5],[1721,565.5],[1761.5,566],[1776.5,561.5],[1787.5,567],[1796.5,575.5],[1803,576],[1815,582.5],[1819,582.5],[1821,580.5],[1822.5,573],[1831,562.5],[1839,559.5],[1844,560.5],[1853.5,558.5],[1858.5,559.5],[1863,556.5],[1865,548],[1872.5,539],[1877.5,537.5],[1886,538.5],[1892.5,537.5],[1896.5,535],[1902.5,534],[1915,527],[1918,524],[1918,521.5],[1914,516],[1915.5,509],[1922.5,503.5],[1930.5,494],[1935.5,491],[1932.5,488.5],[1924,489.5],[1920,488.5],[1912.5,482],[1904.5,478.5],[1901,475],[1897,464.5],[1894.5,463],[1883,467],[1878,465.5],[1873,459.5],[1860.5,450],[1854.5,440.5],[1840.5,427.5],[1831,424.5],[1817.5,416],[1809,406.5],[1807,398],[1804,395],[1794.5,389.5],[1779,384.5],[1767.5,379],[1748.5,383],[1742,388],[1726,394.5],[1719.5,400],[1713,400.5],[1710.5,399.5],[1703.5,391.5],[1700.5,378],[1696.5,369],[1688,367.5],[1674.5,359.5],[1666,358.5],[1661.5,356.5],[1650,356.5],[1640.5,353],[1635,355.5],[1632,361.5],[1622.5,368.5],[1620.5,372],[1610.5,381],[1607.5,387.5]],
  mysore: [[1526.5,521.5],[1525.5,523],[1528.5,535.5],[1534.5,548],[1538.5,561.5],[1544.5,571.5],[1548,584],[1548,588.5],[1555,596],[1558.5,603.5],[1564,609],[1566.5,614],[1567.5,621.5],[1572,630],[1574,639],[1579,647.5],[1579,653.5],[1577.5,656.5],[1574,660],[1563.5,666],[1554.5,678],[1552,690],[1554.5,702],[1559,709.5],[1567,716.5],[1576.5,721.5],[1596,722.5],[1613,739.5],[1614.5,742.5],[1615,752.5],[1612.5,757.5],[1617,764],[1617.5,776.5],[1619,779.5],[1623.5,781],[1627,784.5],[1629.5,791],[1636.5,801.5],[1637.5,806],[1640,807],[1644.5,813],[1646.5,823.5],[1640.5,831],[1645.5,835],[1647,838],[1650.5,857],[1656.5,871],[1667,880.5],[1672.5,892.5],[1681.5,898],[1690.5,907],[1697.5,909.5],[1708,908],[1713,904],[1726.5,898],[1735.5,888],[1737,883],[1724.5,897],[1717,899],[1707.5,905.5],[1697.5,907],[1691.5,905],[1684,897],[1672.5,888.5],[1666.5,875],[1666.5,871],[1668,868],[1675.5,862],[1681.5,847.5],[1682.5,834.5],[1681,823],[1683,817.5],[1699,801],[1706,796],[1719,764],[1721.5,741.5],[1723,738.5],[1731,731],[1731.5,721],[1733,718],[1738.5,714],[1746,714],[1746,712.5],[1736.5,704.5],[1733,698.5],[1734.5,690],[1744.5,665],[1743.5,660],[1722.5,642],[1706,634.5],[1701.5,628.5],[1701.5,600.5],[1704.5,594.5],[1704.5,579],[1710,569],[1712.5,560],[1706,556.5],[1699.5,548.5],[1687.5,551.5],[1681.5,558.5],[1676.5,560.5],[1668.5,561.5],[1663.5,560],[1660.5,557],[1659,550],[1654,543.5],[1655.5,536.5],[1658.5,533.5],[1663.5,532],[1687,532.5],[1694,525],[1684,529.5],[1664.5,528],[1652,518.5],[1650.5,515.5],[1650.5,509],[1648,507.5],[1646.5,508],[1647.5,521],[1646,524],[1641,528],[1628.5,530.5],[1616.5,537],[1610,536.5],[1600.5,543],[1578.5,548.5],[1571.5,548.5],[1546.5,557.5],[1541.5,556],[1538,552.5],[1531,537],[1529,526.5]],
  madras: [[1778.5,567],[1760.5,570.5],[1726.5,571],[1715.5,568.5],[1712.5,571.5],[1708.5,580.5],[1708.5,595.5],[1705.5,601],[1705.5,627.5],[1709.5,632],[1724,638.5],[1738,648],[1746.5,657],[1748.5,661.5],[1748.5,667],[1737,696.5],[1735.5,730.5],[1734,734],[1725,742],[1722,765],[1709.5,798],[1701,804],[1686.5,819.5],[1685,823.5],[1686.5,831],[1686,847.5],[1679.5,864],[1675.5,868],[1671.5,869.5],[1678.5,885.5],[1687.5,891],[1696.5,900],[1704.5,899],[1714,892.5],[1723.5,889],[1728,883],[1728,878],[1732.5,872],[1732.5,866.5],[1734,863.5],[1747.5,853.5],[1762,848],[1768,850],[1772,845.5],[1775.5,844.5],[1785,846],[1794.5,844.5],[1802.5,840.5],[1810.5,832.5],[1814.5,824.5],[1816,815],[1814.5,805.5],[1809,795],[1810.5,786],[1809,780],[1809.5,760.5],[1807,757],[1807,754],[1811,741.5],[1810.5,728],[1825.5,705.5],[1827,694.5],[1830,692],[1838.5,691],[1847,686.5],[1852,681.5],[1857,671],[1858,658],[1857,652],[1853,643],[1845,635],[1838.5,632],[1827.5,631],[1823.5,626.5],[1823.5,612],[1819.5,600],[1821,588],[1814,587.5],[1803.5,581.5],[1795,579.5],[1785.5,571]],
}
const bboxOf = (poly: readonly (readonly [number, number])[]): Rect => {
  const xs = poly.map((p) => p[0]); const ys = poly.map((p) => p[1])
  const x0 = Math.min(...xs); const y0 = Math.min(...ys)
  return rect(x0, y0, Math.max(...xs) - x0, Math.max(...ys) - y0)
}
export const REGION_BBOX: Readonly<Record<RegionId, Rect>> = Object.fromEntries(REGION_IDS.map((r) => [r, bboxOf(REGION_POLY[r])])) as Record<RegionId, Rect>
/** Point-in-polygon test against a region outline. */
export function pointInRegion(r: RegionId, p: Pt): boolean {
  const poly = REGION_POLY[r]
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]!; const [xj, yj] = poly[j]!
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

/** Distance (board points) from `p` to the outline of region `r` (0 inside). Domes and order ovals sit on coasts, so the outlines are only reliable to ~40 pt there. */
export function distanceToRegion(r: RegionId, p: Pt): number {
  if (pointInRegion(r, p)) return 0
  const poly = REGION_POLY[r]
  let best = Infinity
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, ay] = poly[j]!; const [bx, by] = poly[i]!
    const dx = bx - ax; const dy = by - ay
    const t = Math.max(0, Math.min(1, ((p[0] - ax) * dx + (p[1] - ay) * dy) / (dx * dx + dy * dy || 1)))
    best = Math.min(best, Math.hypot(p[0] - (ax + t * dx), p[1] - (ay + t * dy)))
  }
  return best
}

// ───────────────────────────── everything, named ─────────────────────────────
export const tracks = { standing, debt, balance, vp, vpNeg, votes, turn, powerTree } as const

/** The whole layout as one tree (the debug overlay, the tests and `allAnchors()` walk this). */
export const layout = {
  tracks,
  votePass, voteFail, powerBadge, phase, turnEndMarks,
  prizes, court, pensioners, vacantOffices, endGameScoring, londonSeason,
  armies, offices, seaZones, china,
  map: { orders: ORDER_POS, domes: DOME_POS, loot: LOOT_POS, governor: GOVERNOR_POS, flag: FLAG_POS, unrest: UNREST_SPOTS, elephant: ELEPHANT_SPOT, label: REGION_LABEL, bbox: REGION_BBOX },
} as const

export type Anchor =
  | { name: string; kind: 'pt'; x: number; y: number }
  | { name: string; kind: 'rect'; x: number; y: number; w: number; h: number }

const isPt = (v: unknown): v is Pt => Array.isArray(v) && v.length === 2 && typeof v[0] === 'number' && typeof v[1] === 'number'
const isRect = (v: unknown): v is Rect => typeof v === 'object' && v !== null && !Array.isArray(v) && ['x', 'y', 'w', 'h'].every((k) => typeof (v as Record<string, unknown>)[k] === 'number')

/** Flatten the layout into uniquely named anchors (`tracks.balance.12`, `armies.bombay.exhausted.3`, `offices.president_madras.treasury.spot` ...). */
export function allAnchors(): Anchor[] {
  const out: Anchor[] = []
  const walk = (name: string, v: unknown): void => {
    if (v === null || v === undefined || typeof v === 'number' || typeof v === 'string') return
    if (isPt(v)) { out.push({ name, kind: 'pt', x: v[0], y: v[1] }); return }
    if (isRect(v)) { out.push({ name, kind: 'rect', x: v.x, y: v.y, w: v.w, h: v.h }); return }
    if (Array.isArray(v)) { v.forEach((c, i) => walk(`${name}.${i}`, c)); return }
    if (typeof v === 'object') for (const [k, c] of Object.entries(v)) walk(`${name}.${k}`, c)
  }
  walk('', layout)
  return out.map((a) => ({ ...a, name: a.name.replace(/^\./, '') }))
}
