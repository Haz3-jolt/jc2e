// Small SVG pieces drawn on the map (and reused by the map key, the region details and the armies panel).
// Real punch-out tokens and printed icons are placed with <SvgArt/> (a manifest image, centred on x,y); the few pieces
// that have no print art (towers, the Elephant, flags, wooden discs) are drawn as single-colour ink engravings with
// hatched shading, in the style of the printed board. Pieces sit on fixed printed artwork, so they use fixed colours.
import type { ComponentChildren, JSX } from 'preact'
import { asset, assetPath } from '../lib/assets.js'
import { empireColor } from '../lib/mapState.js'

export const INK = '#2a2118'
export const PAPER = '#f7efdc'
export const BRASS = '#b08a2e'
export const OXBLOOD = '#8c1d18'

/** Hatching patterns used by the engraved pieces (referenced by id from every SVG in the page). Rendered once by the Board. */
export function EngraveDefs() {
  return (
    <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true" focusable="false">
      <defs>
        <pattern id="jc-hatch" patternUnits="userSpaceOnUse" width="1.5" height="1.5" patternTransform="rotate(40)"><line x1="0" y1="0" x2="0" y2="1.5" stroke={INK} stroke-width=".42" /></pattern>
        <pattern id="jc-hatch2" patternUnits="userSpaceOnUse" width="1" height="1" patternTransform="rotate(-35)"><line x1="0" y1="0" x2="0" y2="1" stroke={INK} stroke-width=".45" /></pattern>
      </defs>
    </svg>
  )
}

/** A manifest image (token, icon, tile) placed in SVG space, centred on x,y, `w` wide (height keeps the real aspect ratio). */
export function SvgArt(p: { k: string; x?: number; y?: number; w: number; rot?: number; opacity?: number; class?: string; fallback?: ComponentChildren; title?: string }) {
  const a = asset(p.k)
  const { x = 0, y = 0 } = p
  if (!a) return <>{p.fallback ?? null}</>
  const h = (p.w * a.h) / a.w
  const thumb = a.file.startsWith('tiles/') && p.w <= 70 ? assetPath(`tiles/t/${a.file.slice(6)}`) : null // 128 px copy of a round tile
  return (
    <image
      href={thumb ?? assetPath(a.file)} onError={thumb ? (e: Event) => (e.currentTarget as SVGImageElement).setAttribute('href', assetPath(a.file)) : undefined} x={x - p.w / 2} y={y - h / 2} width={p.w} height={h} class={p.class} opacity={p.opacity}
      transform={p.rot ? `rotate(${p.rot} ${x} ${y})` : undefined} preserveAspectRatio="xMidYMid meet" pointer-events="none"
    >
      {p.title ? <title>{p.title}</title> : null}
    </image>
  )
}
/** Height an <SvgArt> of width w would have (for stacking). */
export const artH = (k: string, w: number): number => { const a = asset(k); return a ? (w * a.h) / a.w : w }

/** A tower drawn as an engraved stack of masonry courses (no print art: the real piece is a 3D model), `levels` high, base at y+19. */
export function TowerStack(p: { x?: number; y?: number; levels: number; scale?: number }) {
  const { x = 0, y = 0, levels, scale = 1 } = p
  const n = Math.max(0, levels)
  const lh = Math.min(12, 46 / Math.max(1, n))
  const shown = Math.min(n, 14)
  return (
    <g transform={`translate(${x} ${y}) scale(${scale})`} class="tower-stack">
      {Array.from({ length: shown }, (_, i) => {
        const w = Math.max(12, 32 - i * 2.6)
        const top = 19 - (i + 1) * lh
        const h = lh - 1
        return (
          <g key={i}>
            <rect x={-w / 2} y={top} width={w} height={h} class="tw-level" />
            <rect x={0} y={top + 0.4} width={w / 2 - 0.4} height={h - 0.8} class="tw-shade" />
            {i === 0 && lh > 6 ? <path d={`M-2.6,${top + h} V${top + h - Math.min(6, h * 0.65)} a2.6,2.6 0 0 1 5.2,0 V${top + h}`} class="tw-door" /> : lh > 7 ? <rect x={-0.9} y={top + h * 0.25} width={1.8} height={Math.min(4.5, h * 0.5)} class="tw-win" /> : null}
            {i === shown - 1 ? [-1, 0, 1].map((k) => <rect key={k} x={k * (w / 3) - 1.9} y={top - 3.4} width={3.8} height={3.6} class="tw-merlon" />) : null}
          </g>
        )
      })}
      {n === 0 ? <path d="M-10,14 H10" class="tw-none" /> : null}
    </g>
  )
}

/** Empire flag on a pole (a metal flag in the real game; no print art). Capital = star; dominated = the capital's initial. */
export function Pennant(p: { x?: number; y?: number; color: number; capital: boolean; letter?: string }) {
  const { x = 0, y = 0 } = p
  const c = empireColor(p.color)
  return (
    <g transform={`translate(${x} ${y})`} class="pennant">
      <line x1={0} y1={0} x2={0} y2={-34} class="pole" />
      <path d="M0,-34 H26 L20,-25.5 L26,-17 H0 Z" fill={c} class="flag" />
      {p.capital ? <path d="M11,-31 l1.9,4.1 4.5,.5 -3.3,3 .9,4.4 -4-2.2 -4,2.2 .9,-4.4 -3.3,-3 4.5,-.5 z" class="flag-star" transform="translate(1 .5) scale(.8)" /> : <text x={10} y={-21.2} class="flag-letter">{p.letter ?? ''}</text>}
    </g>
  )
}

/** One unrest cube: the printed brown cube. */
export function UnrestCube(p: { x: number; y: number; size?: number }) {
  const s = p.size ?? 10
  return <SvgArt k="icons/icon_unrest_cube" x={p.x} y={p.y} w={s * 1.05} fallback={<rect x={p.x - s / 2} y={p.y - s / 2} width={s} height={s} rx={1.5} class="cube" />} />
}

/** A drawn ship (fallback when the token art is not available). ~30pt wide. */
export function ShipIcon(p: { x?: number; y?: number; fill: string; sail?: string; dashed?: boolean; fatigued?: boolean; scale?: number; label?: string }) {
  const { x = 0, y = 0, scale = 1.35 } = p
  return (
    <g transform={`translate(${x} ${y}) scale(${scale}) ${p.fatigued ? 'rotate(-14)' : ''}`} class={`ship ${p.fatigued ? 'fatigued' : ''} ${p.dashed ? 'dashed' : ''}`}>
      <path d="M-11,2.5 H11 L7,8.5 H-7 Z" fill={p.fill} class="ship-hull" />
      <line x1={0} y1={-11} x2={0} y2={2.5} class="ship-mast" />
      <path d="M1.5,-10 L10,0.5 H1.5 Z" fill={p.sail ?? PAPER} class="ship-sail" />
      <path d="M-1.5,-7 L-8,0.5 H-1.5 Z" fill={p.sail ?? PAPER} class="ship-sail" />
      {p.label ? <text x={0} y={7.4} class="ship-label">{p.label}</text> : null}
    </g>
  )
}

/** The Elephant (STL model in the real game, so no print art): an engraved ink-and-hatch piece facing left, flip to face right. */
export function ElephantIcon(p: { x?: number; y?: number; scale?: number; flip?: boolean }) {
  const { x = 0, y = 0, scale = 1.6 } = p
  return (
    <g transform={`translate(${x} ${y}) scale(${p.flip ? -scale * 0.7 : scale * 0.7} ${scale * 0.7}) translate(2 0)`} class="elephant-icon">
      <path class="eh-far" d="M-4.5,5 L-4,14.5 Q-4,16 -2.2,16 Q-0.4,16 -0.4,14.5 L0,5Z M11,5 L11.2,14.5 Q11.2,16 13,16 Q14.8,16 14.8,14.5 L15,4Z" />
      <path class="eh-far-h" d="M-4.5,5 L-4,14.5 Q-4,16 -2.2,16 Q-0.4,16 -0.4,14.5 L0,5Z M11,5 L11.2,14.5 Q11.2,16 13,16 Q14.8,16 14.8,14.5 L15,4Z" />
      <path class="eh-body" d="M-8,-9.5 C-3,-14.5 9,-15 15,-10 C20,-6 19.5,2 17.2,6.5 C16,8 14,7.2 12,6.6 C8,5.6 3,6 -2,6.4 C-7,6 -11,2 -10.5,-3 C-10.4,-6 -9.5,-8 -8,-9.5Z" />
      <path class="eh-hatch" d="M10,-13 C16,-11 19.5,-5 18.5,2 C18,4.5 17.5,6 17,6.6 C13,5.4 8,5 2,6 C8,3 13,-4 10,-13Z" />
      <path class="eh-belly" d="M-2,6.4 C3,5.6 8,5.6 12,6.6 C8,4 3,4 -2,6.4Z" />
      <path class="eh-cloth" d="M-3,-13.4 C3,-15.6 10,-15 14,-11.5 L12.8,-5.5 C9,-8.8 2.5,-9.6 -2.2,-8Z" />
      <path class="eh-lace" d="M-2.6,-11 C3,-12.7 8.5,-12.4 12.5,-9.6" />
      <path class="eh-body" d="M-3,4 L-3.4,14.8 Q-3.4,17 -1,17 Q1.6,17 1.6,14.8 L2,4Z M12,4 L12,14.8 Q12,17 14.4,17 Q17,17 17,14.8 L17.2,3Z" />
      <path class="eh-hatch" d="M0.2,5 L1.9,5 L1.7,15 Q1.5,16.6 0,16.8Z M15,4 L17,4 L16.9,15 Q16.7,16.6 15.4,16.8Z" />
      <path class="eh-ear" d="M-8,-9 C-3,-11.5 -.2,-5 -1,0.5 C-1.5,4 -4.5,5.6 -7,3.6 C-9.5,1.2 -10,-5.5 -8,-9Z" />
      <path class="eh-hatch2" d="M-8,-9 C-3,-11.5 -.2,-5 -1,0.5 C-1.5,4 -4.5,5.6 -7,3.6 C-9.5,1.2 -10,-5.5 -8,-9Z" />
      <path class="eh-line" d="M-7.5,-6.5 C-4.5,-7 -2.7,-3 -3.2,1 M-7,-2 C-5.2,-2 -4.4,0 -4.8,2.6" />
      <path class="eh-body" d="M-8.5,-9 C-14,-10 -19,-6 -19.5,-1 C-19.8,2 -20.5,5 -20.8,8.5 C-21,12 -19,15.2 -16.4,14.6 C-14.6,14.2 -14.8,12.4 -16.2,12.2 C-17.4,12 -17.8,10.4 -17.5,8 C-17,4.5 -15.5,2 -13,0.5 C-10.5,-1 -7.5,-4 -8.5,-9Z" />
      <path class="eh-line" d="M-19.3,2.5 C-19.2,5 -19,7 -18.8,8.6 M-18,2 C-18,4.5 -17.9,6.5 -17.6,8 M-16.2,1.6 C-16.4,4 -16.6,6 -16.5,7.6 M-14.6,-6.3 C-13,-7 -11.6,-6.8 -10.6,-6" />
      <path class="eh-tusk-o" d="M-18.6,0.6 C-23.6,1 -24.8,6 -22.4,8.4" />
      <path class="eh-tusk" d="M-18.6,0.6 C-23.6,1 -24.8,6 -22.4,8.4" />
      <circle class="eh-eye" cx={-15.6} cy={-4.4} r={0.95} />
      <path class="eh-tail" d="M19,-5 C22,-2 22,3 20,7.4 M20,7.4 l-1.4,2.6 M20,7.4 l.1,2.9 M20,7.4 l1.6,2.2" />
    </g>
  )
}

/** The Company seal: an octagon (used as the outline of a dome space). */
export function Octagon(p: { r?: number; x?: number; y?: number; class?: string; style?: JSX.CSSProperties }) {
  const { r = 31, x = 0, y = 0 } = p
  const pts = Array.from({ length: 8 }, (_, k) => `${(x + r * Math.cos(Math.PI / 8 + (k * Math.PI) / 4)).toFixed(1)},${(y + r * Math.sin(Math.PI / 8 + (k * Math.PI) / 4)).toFixed(1)}`).join(' ')
  return <polygon points={pts} class={p.class} style={p.style} />
}

/** Loot token drawn (fallback when the real token art is not available). */
export function LootCoin(p: { x?: number; y?: number; value: number; state: 'loot' | 'controlled' | 'spent'; r?: number }) {
  const { x = 0, y = 0, r = 12 } = p
  return (
    <g transform={`translate(${x} ${y})`} class={`loot loot-${p.state}`}>
      <circle r={r} class="loot-coin" />
      <circle r={r - 3} class="loot-rim" />
      <text y={4} class="loot-txt">£{p.value}</text>
    </g>
  )
}

/** The real loot / control token of a region at (x,y), `w` wide: £ face while the loot is there, the control oval once the region is held, the face-down emblem once taken. */
export function LootToken(p: { region: string; value: number; state: 'loot' | 'controlled' | 'spent'; x?: number; y?: number; w?: number }) {
  const { x = 0, y = 0, w = 22 } = p
  const k = p.state === 'loot' ? `tokens/loot_${p.region}` : p.state === 'controlled' ? `tokens/control_${p.region}` : `tokens/loot_${p.region}_emblem`
  const a = asset(k)
  const tw = p.state === 'controlled' ? w * 1.25 : w
  const th = a ? (tw * a.h) / a.w : tw
  return (
    <g class={`loot-token loot-${p.state}`}>
      {a && p.state !== 'controlled' ? <rect x={x - tw / 2 - 2.2} y={y - th / 2 - 2.2} width={tw + 4.4} height={th + 4.4} rx={4} class="loot-plinth" /> : null}
      <SvgArt k={k} x={x} y={y} w={p.state === 'controlled' ? w * 1.25 : w} fallback={<LootCoin x={x} y={y} value={p.value} state={p.state} />} />
    </g>
  )
}
