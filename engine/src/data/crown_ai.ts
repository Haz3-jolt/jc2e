// The 10 Crown AI cards (bridge_front_10 / bridge_front_11 fronts, bridge_bridge_10 / bridge_bridge_11 backs), verified against the page images.
//
// FRONT (faceup `aiCurrent`): shaded London Season slot, climate chart, black ('1st') and white ('2nd') Presidency arrows, a pointing finger
//   (direction) and the region-priority strip.
// BACK (facedown deck, only the TOP card matters): three Presidency bands (top / middle / bottom) and two direction circles, one at the
//   'upper' and one at the 'lower' finger position (black circle = clockwise, red circle = counter-clockwise; verified on the arrow heads).
//   The arrows / finger of the faceup card point across at the matching band / circle of the back of the deck's top card (rules p45).
//
// Front <-> back pairing: the print sheets are mirrored, i.e. front sheet page k column c pairs with back sheet page k column 4-c.
//   card 1 = fronts p10 (row1,col3) <-> backs p10 (row1,col1); cards 2,3,4 = fronts p10 row2 cols 1..3 <-> backs p10 row2 cols 3,2,1;
//   cards 5,6,7 = fronts p10 row3 cols 1..3 <-> backs p10 row3 cols 3,2,1; cards 8,9,10 = fronts p11 row1 cols 1..3 <-> backs p11 row1 cols 3,2,1.
import type { Climate, Presidency, RegionId } from '../types.js'

/** printed region icon -> region (verified with the rules' p45 example: Madras, Mysore, Bombay, Punjab, Delhi, Maratha, Hyderabad, Bengal). */
export const REGION_ICON: Record<string, RegionId> = {
  tortoise: 'madras',
  lion_mask: 'mysore',
  fish: 'bombay',
  turban: 'punjab',
  crossed_shields_spears: 'delhi',
  crossed_sabres: 'maratha',
  hookah: 'hyderabad',
  tiger: 'bengal',
}

export type AiMeasure =
  | 'expectations' // Company Expectations (£ value above the Standing marker)
  | 'regions_presidencies' // Presidencies with control of a region
  | 'debt'
  | 'seas_2_ships'
  | 'company_shares'
  | 'crown_treasury'
  | 'crown_writers_2' // Presidencies with >= 2 Crown writers
  | 'crown_commanders'
  | 'fitted_ships'

/** One chart row: the measured value v matches when min <= v <= max (and, if `dereg` is set, only when Deregulation is / is not in effect). */
export interface AiChartRow {
  min: number
  max: number
  climate: Climate
  /** true: only under Deregulation; false: only without; undefined: either. */
  dereg?: boolean
}
export type Slot = 0 | 1 | 2 // top, middle, bottom (or left, middle, right for the London Season slot)

export interface AiCardDef {
  id: number
  /** printed chart title */
  title: string
  measure: AiMeasure
  chart: AiChartRow[]
  /** shaded London Season slot: 0 left, 1 middle, 2 right (also used for drawing Law cards, handbook p15) */
  shaded: Slot
  /** vertical slot of the black '1st' arrow and the white '2nd' arrow on the front: 0 top, 1 middle, 2 bottom */
  arrowFirst: Slot
  arrowSecond: Slot
  /** where the pointing finger sits on the front: between top and middle ('upper') or between middle and bottom ('lower') */
  finger: 'upper' | 'lower'
  /** region priority strip, leftmost first */
  regions: RegionId[]
  /** back of the card: Presidency bands top->bottom, and the circles at the upper / lower position ('cw' = black, 'ccw' = red) */
  back: { presidencies: [Presidency, Presidency, Presidency]; upper: 'cw' | 'ccw'; lower: 'cw' | 'ccw' }
}

const C = { bull: 0, stag: 1, lion: 2, bear: 3, peacock: 4 } as const
const R = (...icons: string[]): RegionId[] => icons.map((i) => REGION_ICON[i]!)
const BBM: [Presidency, Presidency, Presidency] = ['bombay', 'madras', 'bengal']
const BBgM: [Presidency, Presidency, Presidency] = ['bombay', 'bengal', 'madras']
const MBgB: [Presidency, Presidency, Presidency] = ['madras', 'bengal', 'bombay']
const BgBM: [Presidency, Presidency, Presidency] = ['bengal', 'bombay', 'madras']

export const AI_CARDS: Record<number, AiCardDef> = {
  1: {
    id: 1, title: 'Company Expectations', measure: 'expectations',
    chart: [{ min: 0, max: 4, climate: C.peacock }, { min: 5, max: 6, climate: C.lion }, { min: 7, max: 99, climate: C.bull }],
    shaded: 0, arrowFirst: 0, arrowSecond: 2, finger: 'upper',
    regions: R('tortoise', 'lion_mask', 'fish', 'turban', 'crossed_shields_spears', 'crossed_sabres', 'hookah', 'tiger'),
    back: { presidencies: BBM, upper: 'cw', lower: 'ccw' },
  },
  2: {
    id: 2, title: 'Presidencies with Control of a Region', measure: 'regions_presidencies',
    chart: [{ min: 0, max: 1, climate: C.peacock }, { min: 2, max: 2, climate: C.bear }, { min: 3, max: 3, climate: C.bull }],
    shaded: 1, arrowFirst: 0, arrowSecond: 1, finger: 'upper',
    regions: R('lion_mask', 'fish', 'turban', 'tiger', 'crossed_shields_spears', 'crossed_sabres', 'hookah', 'tortoise'),
    back: { presidencies: BBM, upper: 'ccw', lower: 'cw' },
  },
  3: {
    id: 3, title: 'Company Debt', measure: 'debt',
    chart: [{ min: 0, max: 0, climate: C.stag }, { min: 1, max: 4, climate: C.bull }, { min: 5, max: 99, climate: C.peacock }],
    shaded: 2, arrowFirst: 0, arrowSecond: 2, finger: 'upper',
    regions: R('fish', 'turban', 'crossed_shields_spears', 'hookah', 'crossed_sabres', 'tiger', 'tortoise', 'lion_mask'),
    back: { presidencies: BBM, upper: 'cw', lower: 'ccw' },
  },
  4: {
    id: 4, title: 'Company Expectations', measure: 'expectations',
    chart: [{ min: 0, max: 6, climate: C.bear }, { min: 7, max: 8, climate: C.stag }, { min: 9, max: 99, climate: C.bull }],
    shaded: 0, arrowFirst: 2, arrowSecond: 1, finger: 'upper',
    regions: R('turban', 'crossed_sabres', 'crossed_shields_spears', 'hookah', 'tiger', 'tortoise', 'lion_mask', 'fish'),
    back: { presidencies: BBgM, upper: 'ccw', lower: 'cw' },
  },
  5: {
    id: 5, title: 'Seas with >=2 Ships', measure: 'seas_2_ships',
    chart: [{ min: 0, max: 1, climate: C.lion }, { min: 2, max: 2, climate: C.stag }, { min: 3, max: 3, climate: C.bull }],
    shaded: 1, arrowFirst: 1, arrowSecond: 0, finger: 'upper',
    regions: R('turban', 'hookah', 'crossed_sabres', 'tiger', 'tortoise', 'lion_mask', 'fish', 'crossed_shields_spears'),
    back: { presidencies: MBgB, upper: 'cw', lower: 'ccw' },
  },
  6: {
    id: 6, title: 'Total Company Shares', measure: 'company_shares',
    chart: [
      { min: 0, max: 6, climate: C.bull, dereg: false },
      { min: 0, max: 6, climate: C.peacock, dereg: true },
      { min: 7, max: 8, climate: C.bear },
      { min: 9, max: 99, climate: C.lion },
    ],
    shaded: 2, arrowFirst: 1, arrowSecond: 2, finger: 'lower',
    regions: R('hookah', 'crossed_shields_spears', 'tiger', 'tortoise', 'lion_mask', 'fish', 'crossed_sabres', 'turban'),
    back: { presidencies: MBgB, upper: 'cw', lower: 'ccw' },
  },
  7: {
    id: 7, title: 'Crown Treasury', measure: 'crown_treasury',
    chart: [{ min: 0, max: 7, climate: C.bear }, { min: 8, max: 16, climate: C.peacock }, { min: 17, max: 999, climate: C.stag }],
    shaded: 0, arrowFirst: 1, arrowSecond: 0, finger: 'lower',
    regions: R('crossed_sabres', 'tiger', 'tortoise', 'lion_mask', 'fish', 'crossed_shields_spears', 'turban', 'hookah'),
    back: { presidencies: MBgB, upper: 'cw', lower: 'ccw' },
  },
  8: {
    id: 8, title: 'Presidencies with >=2 Crown Writers', measure: 'crown_writers_2',
    chart: [{ min: 0, max: 0, climate: C.peacock }, { min: 1, max: 2, climate: C.stag }, { min: 3, max: 3, climate: C.lion }],
    shaded: 1, arrowFirst: 2, arrowSecond: 1, finger: 'lower',
    regions: R('tiger', 'tortoise', 'lion_mask', 'fish', 'hookah', 'turban', 'crossed_sabres', 'crossed_shields_spears'),
    back: { presidencies: BgBM, upper: 'cw', lower: 'ccw' },
  },
  9: {
    id: 9, title: 'Crown Commanders', measure: 'crown_commanders',
    chart: [{ min: 0, max: 0, climate: C.lion }, { min: 1, max: 2, climate: C.bear }, { min: 3, max: 3, climate: C.peacock }],
    shaded: 2, arrowFirst: 2, arrowSecond: 0, finger: 'lower',
    regions: R('crossed_shields_spears', 'tiger', 'fish', 'tortoise', 'lion_mask', 'turban', 'hookah', 'crossed_sabres'),
    back: { presidencies: BgBM, upper: 'ccw', lower: 'cw' },
  },
  10: {
    id: 10, title: 'Fitted Ships', measure: 'fitted_ships',
    chart: [{ min: 0, max: 5, climate: C.lion }, { min: 6, max: 8, climate: C.stag }, { min: 9, max: 99, climate: C.bear }],
    shaded: 1, arrowFirst: 2, arrowSecond: 1, finger: 'lower',
    regions: R('hookah', 'fish', 'turban', 'lion_mask', 'crossed_sabres', 'crossed_shields_spears', 'tiger', 'tortoise'),
    back: { presidencies: BgBM, upper: 'ccw', lower: 'cw' },
  },
}
export const AI_CARD_IDS: number[] = Object.keys(AI_CARDS).map(Number).sort((a, b) => a - b)
