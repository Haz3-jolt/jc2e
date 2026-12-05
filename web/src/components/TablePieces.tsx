// The physical pieces that have NO printed artwork in the PDFs, redrawn as small reusable components in the printed / wooden style of
// the real game (flat inks with hard banding, thin outlines, a slab of wood thickness; nothing glossy). Sources: Wood Manifest PDF
// (family members and their 18 portrait designs, victory point markers, cubes, pawns, dice, beads), Flags PDF (metal flags) and the
// STL models (Elephant, Dome, Tower level) rendered by web/scripts/assets/pieces_stl.py. Colours come from lib/familyColors.ts.
// Conventions: `size` is the LONGEST side of the piece in CSS px (pawn: height, family member: height, disc/cube/die/bead: edge,
// flag: height, elephant / dome / tower: width). Real sizes are in PIECE_MM so a board can scale pieces to each other.
// Every piece is role="img" with an aria-label (override with `title`). Owner: table_pieces. (Pieces.tsx is taken by map_tokens.)
import type { JSX } from 'preact'
import { useRef } from 'preact/hooks'
import {
  CUBE_COLORS, FAMILY_COLORS, FLAG_METALS, PAWN_COLORS, darken, familyColor, lighten, mix,
  type CubeKind, type FlagMetal, type PawnColor, type PieceFamilyKey,
} from '../lib/familyColors.js'
import { assetPath } from '../lib/assets.js'
import '../styles/pieces.css'

/** Real dimensions in millimetres (Wood Manifest / Flags PDF). `h` = the dimension `size` stands for in these components. */
export const PIECE_MM = {
  family: { w: 20, h: 23.425, thick: 6 },
  vp: { w: 15, h: 15, thick: 6 },
  firmCube: { w: 12, h: 12 },
  uprisingCube: { w: 10, h: 10 },
  promiseCube: { w: 12, h: 12 },
  pawn: { w: 15, h: 28 },
  die: { w: 16, h: 16 },
  bead: { w: 15, h: 15 },
  flag: { w: 16, h: 20 },
} as const
/** px size for a piece at a given board scale: `pxFor('pawn', 1.6)` = 44.8 px tall pawn when 1 mm = 1.6 px. */
export const pxFor = (k: keyof typeof PIECE_MM, pxPerMm: number): number => PIECE_MM[k].h * pxPerMm

export interface PieceProps {
  size?: number
  /** accessible name / tooltip; each piece has a sensible default */
  title?: string
  class?: string
  style?: JSX.CSSProperties
}

let uidN = 0
/** A document-unique id prefix per component instance (gradients / clip paths), stable across re-renders. */
function useUid(prefix: string): string {
  const r = useRef('')
  if (!r.current) r.current = `${prefix}${++uidN}`
  return r.current
}
const px = (n: number) => `${Math.round(n * 100) / 100}px`
const cssVars = (o: Record<string, string | number>): JSX.CSSProperties => o as unknown as JSX.CSSProperties
export const pieceUrl = (name: string): string => assetPath(`pieces/${name}.webp`)
const rootProps = (p: PieceProps, label: string, extra = '') => ({
  role: 'img' as const, 'aria-label': p.title ?? label, title: p.title, class: `pc ${extra} ${p.class ?? ''}`.trim(),
})
const OUT = 'var(--pc-edge)'

// ───────────────────────────────── pawns ─────────────────────────────────
/** A turned wooden pawn (Wood Manifest p3: rounded like a chess piece, 15 mm base, 28 mm tall). red / black / silver. */
export function Pawn(p: PieceProps & { color?: PawnColor }) {
  const color = p.color ?? 'red'
  const size = p.size ?? 48
  const c = PAWN_COLORS[color]
  const id = useUid('pcpawn')
  // hard-banded cylinder shading (like a wood-cut): rim shadow, base, highlight, base, core shadow
  const mid = mix(c.base, c.lo, 0.35)
  const bands: [number, string][] = color === 'silver'
    ? [[0, c.lo], [0.1, mix(c.base, c.lo, 0.5)], [0.22, c.base], [0.34, c.hi], [0.46, c.base], [0.58, mix(c.hi, c.base, 0.5)], [0.72, c.base], [0.86, mix(c.base, c.lo, 0.55)], [1, c.lo]]
    : [[0, mix(c.base, c.lo, 0.7)], [0.11, mid], [0.24, c.base], [0.4, c.hi], [0.5, c.base], [0.66, mid], [0.84, mix(c.base, c.lo, 0.75)], [1, c.lo]]
  const stops: JSX.Element[] = []
  bands.forEach(([o, col], i) => {
    const next = bands[i + 1]
    stops.push(<stop key={`a${i}`} offset={o} stop-color={col} />)
    if (next) stops.push(<stop key={`b${i}`} offset={next[0]} stop-color={col} />)
  })
  const body =
    'M28 5.5A14.5 14.5 0 0 1 42.5 20A14.5 14.5 0 0 1 34.6 32.9C35.3 50 41 68 46 84L50 84L50 95L6 95L6 84L10 84C15 68 20.7 50 21.4 32.9A14.5 14.5 0 0 1 13.5 20A14.5 14.5 0 0 1 28 5.5Z'
  return (
    <svg {...rootProps(p, `${color} pawn`, 'pc-pawn')} viewBox="0 0 56 100" width={px(size * 0.56)} height={px(size)} style={p.style} focusable="false">
      <defs>
        <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="6" y1="0" x2="50" y2="0">{stops}</linearGradient>
      </defs>
      <ellipse cx="28" cy="96" rx="25" ry="2.8" class="pc-shadow" />
      <path d={body} fill={`url(#${id})`} stroke={OUT} stroke-width="0.9" vector-effect="non-scaling-stroke" stroke-linejoin="round" />
      <path d="M6 84H50" stroke={OUT} stroke-width="0.7" vector-effect="non-scaling-stroke" opacity=".55" />
      <path d="M22.5 33.5H33.5" stroke={OUT} stroke-width="0.6" vector-effect="non-scaling-stroke" opacity=".35" />
    </svg>
  )
}

// ───────────────────────────────── family members ─────────────────────────────────
/** Index 0..17 of the portrait design for a seat / piece number (wraps). */
export const designIndex = (n: number): number => ((Math.trunc(n) % 18) + 18) % 18
/** The wooden family member (Wood Manifest p1): a 20 x 23.4 mm oval, 6 mm thick, pale body colour with one of 18 portraits in the dark colour. */
export function FamilyPiece(p: PieceProps & { family: PieceFamilyKey | string; design?: number; dim?: boolean }) {
  const size = p.size ?? 48
  const c = familyColor(p.family)
  const d = designIndex(p.design ?? 0)
  const side = darken(c.bg, 0.28)
  return (
    <span
      {...rootProps(p, `${c.name} family member`, `pc-fam${p.dim ? ' pc-dim' : ''}`)}
      style={{ ...cssVars({ '--pc-s': px(size), '--pc-bg': c.bg, '--pc-fg': c.ink, '--pc-side': side, '--pc-mask': `url(${pieceUrl(`face_${String(d).padStart(2, '0')}`)})` }), ...p.style }}
    >
      <span class="pc-fam-body"><span class="pc-fam-ink" /></span>
    </span>
  )
}

// ───────────────────────────────── victory point marker ─────────────────────────────────
/** The family's victory point marker (Wood Manifest p2): a 15 mm, 6 mm thick disc in the family colour pair with "+20" printed on it. */
export function VpMarker(p: PieceProps & { family: PieceFamilyKey | string; label?: string }) {
  const size = p.size ?? 36
  const c = familyColor(p.family)
  const label = p.label ?? '+20'
  const side = darken(c.bg, 0.3)
  return (
    <svg {...rootProps(p, `${c.name} victory point marker`, 'pc-vp')} viewBox="0 0 100 100" width={px(size)} height={px(size)} style={p.style} focusable="false">
      <ellipse cx="50" cy="55" rx="46" ry="43" fill={side} stroke={OUT} stroke-width="0.9" vector-effect="non-scaling-stroke" />
      <circle cx="50" cy="48" r="45" fill={c.bg} stroke={OUT} stroke-width="0.9" vector-effect="non-scaling-stroke" />
      <circle cx="50" cy="48" r="39.5" fill="none" stroke={c.ink} stroke-width="0.7" vector-effect="non-scaling-stroke" opacity=".35" />
      {label ? (
        <text x="50" y="62" text-anchor="middle" fill={c.ink} class="pc-vp-text" font-size={label.length > 3 ? 30 : 42}>{label}</text>
      ) : null}
    </svg>
  )
}

// ───────────────────────────────── cubes ─────────────────────────────────
/**
 * Wooden cubes (Wood Manifest p2-3). fatigue / unrest = the 30 orange (471C) 10 mm cubes (one piece type: fatigue on office cards, unrest
 * on regions), promise = the 12 red (200C) Crown promise cubes, firm = the 12 mm family-coloured firm cubes (needs `family`).
 */
export function Cube(p: PieceProps & { kind: CubeKind; family?: PieceFamilyKey | string }) {
  const size = p.size ?? 32
  const fam = familyColor(p.family)
  const base = p.kind === 'promise' ? CUBE_COLORS.promise.base : p.kind === 'firm' ? fam.bg : CUBE_COLORS.uprising.base
  const edge = p.kind === 'firm' ? mix(fam.ink, fam.bg, 0.3) : darken(base, 0.5)
  const label = p.kind === 'fatigue' ? 'fatigue cube' : p.kind === 'unrest' ? 'unrest cube' : p.kind === 'promise' ? 'Crown promise cube' : `${fam.name} firm cube`
  const top = lighten(base, p.kind === 'firm' ? 0.55 : 0.3), right = darken(base, p.kind === 'firm' ? 0.2 : 0.25)
  return (
    <svg {...rootProps(p, label, 'pc-cube')} viewBox="0 0 100 100" width={px(size)} height={px(size)} style={p.style} focusable="false">
      <ellipse cx="50" cy="93" rx="40" ry="5" class="pc-shadow" />
      <path d="M50 6L93 28L50 50L7 28Z" fill={top} />
      <path d="M7 28L50 50L50 94L7 72Z" fill={base} />
      <path d="M50 50L93 28L93 72L50 94Z" fill={right} />
      <path d="M50 6L93 28L93 72L50 94L7 72L7 28Z M7 28L50 50L93 28 M50 50V94" fill="none" stroke={edge} stroke-width="0.9" vector-effect="non-scaling-stroke" stroke-linejoin="round" opacity=".85" />
      <path d="M13 40L44 56M13 52L44 68 M56 62L87 46" fill="none" stroke={edge} stroke-width="0.6" vector-effect="non-scaling-stroke" opacity=".16" />
    </svg>
  )
}

// ───────────────────────────────── glass opportunity bead ─────────────────────────────────
/**
 * The glass opportunity marker (Wood Manifest p4: 6 clear 15 mm glass beads, one per family). They are clear in the box, so the family
 * only tints the glass and the swirl (so the six can be told apart on the table); without `family` it is plain clear glass.
 */
export function Bead(p: PieceProps & { family?: PieceFamilyKey | string }) {
  const size = p.size ?? 32
  const hasFam = !!p.family
  const c = hasFam ? familyColor(p.family) : { bg: '#cfe0e6', ink: '#5d7d8b', name: 'Clear' }
  const id = useUid('pcbead')
  return (
    <svg {...rootProps(p, hasFam ? `${c.name} opportunity bead` : 'opportunity bead', 'pc-bead')} viewBox="0 0 100 100" width={px(size)} height={px(size)} style={p.style} focusable="false">
      <defs>
        <clipPath id={id}><circle cx="50" cy="50" r="44" /></clipPath>
      </defs>
      <ellipse cx="53" cy="95" rx="34" ry="4" class="pc-shadow" />
      <circle cx="50" cy="50" r="46" fill={c.bg} fill-opacity=".62" stroke={mix(c.ink, c.bg, 0.15)} stroke-width="1" vector-effect="non-scaling-stroke" />
      <g clip-path={`url(#${id})`} fill="none" stroke={c.ink} stroke-linecap="round">
        <path d="M10 62C26 44 38 76 54 56S78 40 92 54" stroke-width="7" opacity=".28" />
        <path d="M12 40C30 26 44 50 60 34S80 24 90 34" stroke-width="4" opacity=".22" />
        <path d="M22 84C38 68 52 88 70 72" stroke-width="5" opacity=".2" />
        <circle cx="50" cy="50" r="30" stroke-width="0.8" vector-effect="non-scaling-stroke" opacity=".3" />
        <path d="M70 68A30 30 0 0 1 36 78" stroke="#ffffff" stroke-width="5" opacity=".38" />
      </g>
      <path d="M22 40A30 30 0 0 1 44 20" fill="none" stroke="#ffffff" stroke-width="7" stroke-linecap="round" opacity=".85" />
      <circle cx="63" cy="26" r="3" fill="#ffffff" opacity=".8" />
    </svg>
  )
}

// ───────────────────────────────── dice ─────────────────────────────────
const PIPS: Record<number, [number, number][]> = {
  1: [[50, 50]],
  2: [[29, 29], [71, 71]],
  3: [[29, 29], [50, 50], [71, 71]],
  4: [[29, 29], [71, 29], [29, 71], [71, 71]],
  5: [[29, 29], [71, 29], [50, 50], [29, 71], [71, 71]],
  6: [[29, 27], [71, 27], [29, 50], [71, 50], [29, 73], [71, 73]],
}
/** Marbling swirls: a few fixed variants so a row of dice does not look stamped. */
const MARBLE: string[] = [
  'M-5 70C20 40 35 90 60 55S95 30 108 45L108 108L-5 108Z',
  'M-5 30C25 55 40 5 62 38S92 80 108 62L108 -5L-5 -5Z',
  'M20 -5C10 30 50 40 45 62S70 92 60 108L108 108L108 -5Z',
  'M-5 55C30 30 50 75 78 50S96 18 108 24L108 108L-5 108Z',
  'M-5 20C30 10 40 50 68 40S92 62 108 90L108 -5L-5 -5Z',
  'M-5 85C28 78 38 38 66 52S88 20 108 18L108 108L-5 108Z',
]
/** A stormy-sky glyph: cloud with a lightning bolt, drawn in a 0..24 box. */
function Storm(p: { x: number; y: number; s: number; letter?: string; fill: string }) {
  return (
    <g transform={`translate(${p.x} ${p.y}) scale(${p.s})`} fill={p.fill}>
      {p.letter ? <text x="14" y="9" text-anchor="middle" font-size="11" class="pc-die-text">{p.letter}</text> : null}
      <path d="M5.5 25a4.2 4.2 0 0 1 .4-8.3 5.6 5.6 0 0 1 10.6-1.3 4.3 4.3 0 0 1 1.5 8.4z" transform="translate(0 -3)" />
      <path d="M13.6 17.2L9 25.6h3.4L10.4 33l7.4-9.2h-3.6l2.4-6.6z" transform="translate(0 -0.5)" />
    </g>
  )
}
/** Pip dice: the 10 regular dice are red / black marbled with white pips; the storm die is blue marbled (faces below). */
export function Die(p: PieceProps & { value: number | string; kind?: 'd6' | 'storm' }) {
  const kind = p.kind ?? 'd6'
  const size = p.size ?? 40
  const id = useUid('pcdie')
  const storm = kind === 'storm'
  const base = storm ? '#2c4c8c' : '#b0141f'
  const swirl = storm ? '#18306a' : '#16090c'
  const swirl2 = storm ? '#5a82cc' : '#ee2f3a'
  // storm die: value is the face index into the engine's STORM_DIE (0 2W, 1 3S, 2 2E, 3 1+W/S/E, 4 blank 4, 5 blank 4) or 'W' | 'S' | 'E' | 'WSE' | 'blank'
  const sIdx = typeof p.value === 'string' ? ({ W: 0, S: 1, E: 2, WSE: 3, blank: 4 } as Record<string, number>)[p.value] ?? 4 : Math.max(0, Math.min(5, Math.trunc(p.value)))
  const v = typeof p.value === 'number' ? Math.max(1, Math.min(6, Math.trunc(p.value))) : 1
  const seed = storm ? sIdx : v - 1
  const sFaces = [
    { n: '2', z: ['W'] }, { n: '3', z: ['S'] }, { n: '2', z: ['E'] }, { n: '1', z: ['W', 'S', 'E'] }, { n: '4', z: [] }, { n: '4', z: [] },
  ]
  const f = sFaces[sIdx] ?? sFaces[4]!
  const label = storm ? `storm die: ${f.n}${f.z.length ? ' with ' + f.z.join('+') + ' storm' : ''}` : `die showing ${v}`
  return (
    <svg {...rootProps(p, label, `pc-die ${storm ? 'pc-die-storm' : ''}`)} viewBox="0 0 100 100" width={px(size)} height={px(size)} style={p.style} focusable="false">
      <defs>
        <clipPath id={id}><rect x="5" y="4" width="90" height="88" rx="17" /></clipPath>
      </defs>
      <rect x="5" y="9" width="90" height="88" rx="17" fill={darken(base, 0.5)} stroke={OUT} stroke-width="0.9" vector-effect="non-scaling-stroke" />
      <g clip-path={`url(#${id})`}>
        <rect x="0" y="0" width="100" height="100" fill={base} />
        <path d={MARBLE[seed % MARBLE.length]} fill={swirl} opacity=".72" />
        <path d={MARBLE[(seed + 3) % MARBLE.length]} fill={swirl2} opacity=".22" transform="translate(100 100) rotate(180)" />
      </g>
      <rect x="5" y="4" width="90" height="88" rx="17" fill="none" stroke={OUT} stroke-width="0.9" vector-effect="non-scaling-stroke" />
      <rect x="9.5" y="8.5" width="81" height="79" rx="13" fill="none" stroke="#ffffff" stroke-width="0.8" vector-effect="non-scaling-stroke" opacity=".22" />
      {!storm
        ? (PIPS[v] ?? []).map(([x, y], i) => (
            <g key={i}>
              <circle cx={x} cy={y - 1} r="8.6" fill="#000" opacity=".28" />
              <circle cx={x} cy={y - 2} r="7.8" fill="#f7f2e6" />
            </g>
          ))
        : f.z.length === 0
          ? <text x="50" y="68" text-anchor="middle" font-size="62" fill="#f7f2e6" class="pc-die-text">{f.n}</text>
          : f.z.length === 1
            ? (
              <g fill="#f7f2e6">
                <text x="33" y="70" text-anchor="middle" font-size="62" class="pc-die-text">{f.n}</text>
                <Storm x={58} y={20} s={1.5} letter={f.z[0]} fill="#f7f2e6" />
              </g>
            )
            : (
              <g fill="#f7f2e6">
                <text x="28" y="68" text-anchor="middle" font-size="60" class="pc-die-text">{f.n}</text>
                {f.z.map((z, i) => <Storm key={z} x={52} y={5 + i * 27} s={1.02} letter={z} fill="#f7f2e6" />)}
              </g>
            )}
    </svg>
  )
}

// ───────────────────────────────── flags ─────────────────────────────────
const FLAG_GRAD: Record<FlagMetal, [number, string][]> = {
  gold: [[0, '#ffd23c'], [0.1, '#fbc41f'], [0.3, '#f3dd7a'], [0.48, '#c8921c'], [0.66, '#e6b83a'], [0.85, '#fbeea0'], [1, '#f2d778']],
  silver: [[0, '#c8c4c6'], [0.12, '#b5b0b3'], [0.34, '#f4f4f6'], [0.55, '#a9a7ae'], [0.78, '#e2e1e6'], [1, '#8f8e96']],
  bronze: [[0, '#3f2212'], [0.1, '#5e3a1f'], [0.3, '#a9794a'], [0.5, '#ecd9b2'], [0.72, '#b88b58'], [1, '#7a4f2a']],
}
const CLOTH: Record<FlagMetal, string> = {
  gold: 'M2 .3C5 -.8 8 1.6 10.5 .8C12.5 .2 14.5 .2 16 .6L16 9.6C14.5 10.4 12.5 10.2 10.5 9.6C8 9 5 11 2 9.8Z',
  silver: 'M2 .3C5 -.5 8 1.4 10.5 .7C12.5 .2 14.5 .4 16 .8L12 5L16 9.4C14.5 10 12.5 9.8 10.5 9.4C8 8.8 5 10.4 2 9.6Z',
  bronze: 'M2 .2C7 .5 12 2 16.2 4.6C12 4.8 6 6.4 2 10Z',
}
/**
 * A metal empire flag (Flags.pdf: 20 mm pole, 16 mm cloth, three finishes). `color` is the engine flag colour 0/1/2 or a name
 * (gold, silver, bronze); `star` = the capital's larger starred flag, otherwise the short dominated-region flag.
 */
export function Flag(p: PieceProps & { color?: number | FlagMetal; star?: boolean }) {
  const size = p.size ?? 48
  const metal: FlagMetal = typeof p.color === 'string' ? p.color : FLAG_METALS[(((p.color ?? 0) % 3) + 3) % 3]!
  const id = useUid('pcflag')
  const star = !!p.star
  const stops = FLAG_GRAD[metal]
  const sx = metal === 'bronze' ? 5.3 : 7.6, sy = metal === 'bronze' ? 3.7 : 4.9
  const starPts = Array.from({ length: 10 }, (_, i) => {
    const r = i % 2 ? 1.0 : 2.3, a = -Math.PI / 2 + (i * Math.PI) / 5
    return `${(sx + r * Math.cos(a)).toFixed(2)},${(sy + r * Math.sin(a)).toFixed(2)}`
  }).join(' ')
  return (
    <svg {...rootProps(p, `${metal} flag${star ? ' with star (capital)' : ''}`, 'pc-flag')} viewBox="-0.6 -1.4 17.6 22.6" width={px((size * 17.6) / 22.6)} height={px(size)} style={p.style} focusable="false">
      <defs>
        <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="16" y2="0">
          {stops.map(([o, c], i) => <stop key={i} offset={o} stop-color={c} />)}
        </linearGradient>
      </defs>
      <ellipse cx="1" cy="20.6" rx="2.6" ry=".55" class="pc-shadow" />
      <rect x="0" y="0" width="2" height="20.2" rx=".7" fill={`url(#${id})`} stroke={OUT} stroke-width="0.8" vector-effect="non-scaling-stroke" />
      <g transform={star ? undefined : 'translate(2 0) scale(.62 .86) translate(-2 0)'}>
        <path d={CLOTH[metal]} fill={`url(#${id})`} stroke={OUT} stroke-width="0.8" vector-effect="non-scaling-stroke" stroke-linejoin="round" />
      </g>
      {star ? <polygon points={starPts} fill="#5d6268" opacity=".92" /> : null}
    </svg>
  )
}

// ───────────────────────────────── the STL pieces: Elephant, Dome, Tower ─────────────────────────────────
/** World-space proportions of the STL models (mm in the file units), used to stack levels under a dome. */
export const STL_UNITS = { dome: { w: 222.7, h: 102.7 }, tower: { w: 182.6, h: 77.0 }, elephant: { w: 618.1, h: 388.2 } } as const

function Ink(p: { name: string; style?: JSX.CSSProperties; class?: string }) {
  return <span class={`pc-inkmask ${p.class ?? ''}`} style={{ ...cssVars({ '--pc-mask': `url(${pieceUrl(p.name)})` }), ...p.style }} />
}

/** The resin Elephant of the Crisis (STL) as a single-ink engraving, side elevation facing right (`facing="left"` mirrors it). */
export function Elephant(p: PieceProps & { facing?: 'left' | 'right'; wash?: boolean }) {
  const size = p.size ?? 96
  const h = (size * 264) / 420
  return (
    <span {...rootProps(p, 'the Elephant', `pc-stl pc-elephant${p.facing === 'left' ? ' pc-flip' : ''}`)} style={{ ...cssVars({ '--pc-w': px(size), '--pc-h': px(h) }), ...p.style }}>
      {p.wash !== false ? <Ink name="elephant_fill" class="pc-wash" /> : null}
      <Ink name="elephant" />
    </span>
  )
}

/** Geometry of a tower of `levels` levels with an optional dome (+ flag room) on top, in model units; exported for layouts and tests. */
export function stackGeometry(levels: number, dome: boolean, flag = false) {
  const n = Math.max(0, Math.min(20, Math.trunc(levels)))
  const w = dome ? STL_UNITS.dome.w : STL_UNITS.tower.w
  const flagH = dome && flag ? STL_UNITS.dome.h * 0.95 : 0
  const h = n * STL_UNITS.tower.h + (dome ? STL_UNITS.dome.h : 0) + flagH
  return { levels: n, w, h, flagH }
}

function Stack(p: PieceProps & { levels: number; dome: boolean; flag?: number | FlagMetal | null }) {
  const size = p.size ?? 72
  const hasFlag = p.flag !== undefined && p.flag !== null
  const g = stackGeometry(p.levels, p.dome, hasFlag)
  const u = size / g.w
  const levelEls: JSX.Element[] = []
  for (let i = 0; i < g.levels; i++) {
    levelEls.push(
      <span key={i} class="pc-abs" style={{ left: px(((g.w - STL_UNITS.tower.w) / 2) * u), bottom: px(i * STL_UNITS.tower.h * u), width: px(STL_UNITS.tower.w * u), height: px(STL_UNITS.tower.h * u) }}>
        <Ink name="tower" class="pc-wash pc-wash-tower" />
        <Ink name="tower" />
      </span>,
    )
  }
  const domeBottom = g.levels * STL_UNITS.tower.h * u
  const topY = (g.levels * STL_UNITS.tower.h + (p.dome ? STL_UNITS.dome.h : 0)) * u
  const label = p.dome ? `dome${g.levels ? ` on a tower of ${g.levels} level${g.levels === 1 ? '' : 's'}` : ''}` : `tower of ${g.levels} level${g.levels === 1 ? '' : 's'}`
  const flagSize = g.flagH * u
  return (
    <span {...rootProps(p, label, 'pc-stl pc-stack')} style={{ ...cssVars({ '--pc-w': px(size), '--pc-h': px(g.h * u) }), ...p.style }}>
      {levelEls}
      {p.dome ? (
        <span class="pc-abs" style={{ left: 0, bottom: px(domeBottom), width: px(STL_UNITS.dome.w * u), height: px(STL_UNITS.dome.h * u) }}>
          <Ink name="dome_fill" class="pc-wash" />
          <Ink name="dome" />
        </span>
      ) : null}
      {p.dome && hasFlag ? (
        <span class="pc-abs pc-stack-flag" style={{ left: px(size / 2 - 0.55 * flagSize * 0.78), bottom: px(topY - 0.1 * flagSize) }}>
          <Flag color={p.flag as number | FlagMetal} star size={flagSize} />
        </span>
      ) : null}
    </span>
  )
}
/** A region's strength tower: `levels` tower levels (the dome does not count as a level) under a dome; `flag` puts an empire flag on top. */
export function Dome(p: PieceProps & { levels?: number; flag?: number | FlagMetal | null }) {
  return <Stack {...p} levels={p.levels ?? 0} dome flag={p.flag} />
}
/** `levels` tower levels without a dome (one level at levels = 1). */
export function Tower(p: PieceProps & { levels?: number }) {
  return <Stack {...p} levels={p.levels ?? 1} dome={false} />
}

/** Every family id with a wooden colour pair (for iteration in galleries and legends). */
export const PIECE_FAMILIES = (Object.keys(FAMILY_COLORS) as PieceFamilyKey[]).filter((k) => k !== 'crown')
