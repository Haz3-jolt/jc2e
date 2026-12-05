// The real wooden-piece colours of the six families (and the pawns / cubes), taken from the Wood Manifest PDF
// (assests/Hard Components/John Company Wood Manifest.pdf, pages 1-3). Every family has a BACKGROUND colour (the pale body of the
// piece) and a DESIGN colour (the dark ink of the portrait / the "+20"); the manifest lists them as Pantone pairs. The hex values are
// the sRGB fills that the PDF itself uses for the colour swatches (read from the vector drawings, not eyeballed).
// Mapping of Pantone pair -> family: see web/NOTES/table_pieces.md (matched by hue against the family boards in assets/mats and the
// existing `pieces` colour names in lib/families.ts: blue / pink / white / yellow / green / purple). Owner: table_pieces.

export type PieceFamilyId = 'hastings' | 'benyon' | 'paxton' | 'larkins' | 'walsh' | 'sykes'
/** Family ids plus the Crown (its pieces are the red wood of the Crown promise cubes / pawns). */
export type PieceFamilyKey = PieceFamilyId | 'crown'

export interface FamilyColor {
  /** pale body colour of the wooden piece (Pantone "background") */
  bg: string
  /** dark design colour printed on it (Pantone "design") */
  ink: string
  name: string
  /** wood colour as the lib/families.ts `pieces` field names it */
  wood: string
  pantoneBg: string
  pantoneInk: string
}

export const FAMILY_COLORS: Record<PieceFamilyKey, FamilyColor> = {
  hastings: { bg: '#97daea', ink: '#006680', name: 'Hastings', wood: 'blue', pantoneBg: '304C', pantoneInk: '315C' },
  benyon: { bg: '#ffb2b9', ink: '#cd3363', name: 'Benyon', wood: 'pink', pantoneBg: '176C', pantoneInk: '7635C' },
  paxton: { bg: '#dad9d7', ink: '#101820', name: 'Paxton', wood: 'white', pantoneBg: 'Cool Gray 1C', pantoneInk: 'Black 6 C' },
  larkins: { bg: '#f9e08e', ink: '#9c6018', name: 'Larkins', wood: 'yellow', pantoneBg: '1205C', pantoneInk: '1395C' },
  walsh: { bg: '#abdb92', ink: '#2a5135', name: 'Walsh', wood: 'green', pantoneBg: '358C', pantoneInk: '350C' },
  sykes: { bg: '#c6b4e3', ink: '#870064', name: 'Sykes', wood: 'purple', pantoneBg: '2635C', pantoneInk: '2425C' },
  // not a printed family: the Crown's red wood (200C) with a pale design, so it reads as a seventh colour
  crown: { bg: '#c20430', ink: '#f6e9d0', name: 'The Crown', wood: 'red', pantoneBg: '200C', pantoneInk: '-' },
}

export const FAMILY_IDS_ORDER: PieceFamilyId[] = ['hastings', 'benyon', 'paxton', 'larkins', 'walsh', 'sykes']

export type PawnColor = 'red' | 'black' | 'silver'
/** Pawns (page 3): 3 red 200C, 2 black Black 6 C, 1 metallic silver. `hi` / `lo` are the banding tones used to turn the pawn. */
export const PAWN_COLORS: Record<PawnColor, { base: string; hi: string; lo: string; pantone: string; count: number; use: string }> = {
  red: { base: '#c20430', hi: '#e0405e', lo: '#8a0322', pantone: '200C', count: 3, use: 'Company Standing, Balance and Debt' },
  black: { base: '#101820', hi: '#37424f', lo: '#05080b', pantone: 'Black 6 C', count: 2, use: 'game turn and votes' },
  silver: { base: '#bfc0c4', hi: '#f4f4f6', lo: '#85868d', pantone: 'Metallic Silver', count: 1, use: 'current phase' },
}

export type CubeKind = 'fatigue' | 'unrest' | 'promise' | 'firm'
/** Cubes (pages 2-3): the 30 orange 471C cubes are both fatigue (on office cards) and unrest (on regions): one piece, 10 mm. */
export const CUBE_COLORS = {
  uprising: { base: '#bc6225', pantone: '471C', mm: 10, count: 30 },
  promise: { base: '#c20430', pantone: '200C', mm: 12, count: 12 },
  firm: { mm: 12, count: 12, note: 'family background colour, 2 per family' },
} as const

/** Flag finishes (Flags.pdf): the empires' metal flags are gold, silver and bronze; the engine's flag `color` is 0, 1, 2 in this order. */
export type FlagMetal = 'gold' | 'silver' | 'bronze'
export const FLAG_METALS: FlagMetal[] = ['gold', 'silver', 'bronze']

/** The wooden-piece colours for any family id (unknown ids fall back to the Paxton grey so nothing ever renders undefined). */
export function familyColor(id: string | null | undefined): FamilyColor {
  return (id && (FAMILY_COLORS as Record<string, FamilyColor>)[id]) || FAMILY_COLORS.paxton
}

// ── small colour helpers (hex only) ──
const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)))
export function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '')
  const f = h.length === 3 ? h.split('').map((c) => c + c).join('') : h
  const n = parseInt(f, 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
export function rgbToHex(r: number, g: number, b: number): string {
  return '#' + [r, g, b].map((v) => clamp(v).toString(16).padStart(2, '0')).join('')
}
/** Linear mix of two hex colours, t = 0 gives a, t = 1 gives b. */
export function mix(a: string, b: string, t: number): string {
  const x = hexToRgb(a), y = hexToRgb(b)
  return rgbToHex(x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t)
}
export const lighten = (hex: string, t: number): string => mix(hex, '#ffffff', t)
export const darken = (hex: string, t: number): string => mix(hex, '#000000', t)
