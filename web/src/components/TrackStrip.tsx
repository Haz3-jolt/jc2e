// The real printed board strips (Standing, Debt, Balance, VP, Turn, Votes) with markers laid over the exact space centres recorded in the manifest,
// and the real Power tree with the four Power tokens on their current positions. (Owner: dial_tracks.)
// Everything is positioned in percentages of the strip, so it scales with the container and never shifts layout (aspect-ratio is fixed).
import type { ComponentChildren } from 'preact'
import { useEffect, useRef } from 'preact/hooks'
import type { PolicyTarget } from '../../../engine/src/types.js'
import { asset, assetPath } from '../lib/assets.js'
import { Art, useManifestTick } from './Art.js'
import '../styles/tracks.css'

export interface StripMarker {
  /** space key as printed in the manifest centres map ("0".."40", "-3", …) or a number */
  at: number | string
  colour?: string
  /** a tiny label inside the marker (seat number, "C" …) */
  label?: string
  shape?: 'disc' | 'cube'
  title?: string
  /** drawn translucent (a preview / past position) */
  ghost?: boolean
}
export interface TrackStripProps {
  /** manifest key, e.g. 'board/track_standing' */
  k: string
  markers: StripMarker[]
  /** crop window [x0,y0,x1,y1] in the DISPLAYED (already rotated) orientation, in image pixels of the displayed orientation */
  crop?: [number, number, number, number]
  /** rotate the printed strip so it lies horizontally: 90 = clockwise (top ends at the right), -90 = counter-clockwise (top ends at the left) */
  rotate?: 0 | 90 | -90
  /** marker diameter in image pixels (of the unrotated image) */
  size?: number
  /** show only this many spaces at natural size; the strip scrolls sideways and follows the first marker */
  visible?: number
  label: string
  class?: string
  onClick?: () => void
}

type Centres = Record<string, [number, number]>

/** Map a point of the unrotated image into the displayed (rotated) orientation. */
function rot(r: 0 | 90 | -90, w: number, h: number, x: number, y: number): [number, number] {
  if (r === 90) return [h - y, x]
  if (r === -90) return [y, w - x]
  return [x, y]
}

export function TrackStrip(p: TrackStripProps) {
  useManifestTick()
  const a = asset(p.k)
  const scroller = useRef<HTMLDivElement>(null)
  const r = p.rotate ?? 0
  const lead = p.markers[0]
  const leadKey = lead ? String(lead.at) : ''
  useEffect(() => {
    const el = scroller.current
    if (!el || !p.visible || !a || !lead) return
    const c = (a.centers as Centres | undefined)?.[leadKey]
    if (!c) return
    const [vw] = r === 0 ? [a.w] : [a.h]
    const [mx] = rot(r, a.w, a.h, c[0], c[1])
    const x0 = p.crop ? p.crop[0] : 0
    const frac = (mx - x0) / ((p.crop ? p.crop[2] - p.crop[0] : vw) || 1)
    try { el.scrollTo({ left: Math.max(0, frac * el.scrollWidth - el.clientWidth / 2), behavior: 'smooth' }) } catch { el.scrollLeft = Math.max(0, frac * el.scrollWidth - el.clientWidth / 2) }
  }, [leadKey, p.visible, r, a?.file])
  if (!a) return null
  const centres = (a.centers ?? {}) as Centres
  const rw = r === 0 ? a.w : a.h, rh = r === 0 ? a.h : a.w
  const [cx0, cy0, cx1, cy1] = p.crop ?? [0, 0, rw, rh]
  const vw = cx1 - cx0, vh = cy1 - cy0
  const k = 100 / vw // cqw per image pixel
  // transform that carries the unrotated image into the cropped, rotated view (in cqw)
  const tr =
    r === 0 ? `translate(${-cx0 * k}cqw, ${-cy0 * k}cqw)`
    : r === 90 ? `translate(${(a.h - cx0) * k}cqw, ${-cy0 * k}cqw) rotate(90deg)`
    : `translate(${-cx0 * k}cqw, ${(a.w - cy0) * k}cqw) rotate(-90deg)`
  // pitch (px between neighbouring spaces along the strip) → scroll scale
  const keys = Object.keys(centres).filter((x) => /^-?\d+$/.test(x))
  let pitch = 0
  if (keys.length > 1) {
    const pts = keys.map((x) => rot(r, a.w, a.h, centres[x]![0], centres[x]![1]))
    const horiz = Math.abs(pts[0]![0] - pts[pts.length - 1]![0]) >= Math.abs(pts[0]![1] - pts[pts.length - 1]![1])
    const sorted = pts.map((q) => (horiz ? q[0] : q[1])).sort((m, n) => m - n)
    pitch = (sorted[sorted.length - 1]! - sorted[0]!) / (sorted.length - 1)
  }
  const boxWidth = p.visible && pitch > 0 ? `${Math.max(100, (vw / (pitch * p.visible)) * 100)}%` : '100%'
  const d = p.size ?? Math.round((pitch || vw / 10) * 0.55)
  // several markers on one space fan out a little so none is hidden
  const seen: Record<string, number> = {}
  return (
    <div class={`ts ${p.class ?? ''}`} role="img" aria-label={p.label} onClick={p.onClick}>
      <div class="ts-scroll" ref={scroller}>
        <div class="ts-box" style={{ width: boxWidth }}>
          <div class="ts-view" style={{ aspectRatio: `${vw} / ${vh}` }}>
            <img class="ts-img" src={assetPath(a.file)} alt="" width={a.w} height={a.h} loading="lazy" decoding="async" draggable={false}
              style={{ width: `${a.w * k}cqw`, height: `${a.h * k}cqw`, transform: tr }} />
            {p.markers.map((m, i) => {
              const c = centres[String(m.at)]
              if (!c) return null
              const [mx, my] = rot(r, a.w, a.h, c[0], c[1])
              const n = (seen[String(m.at)] = (seen[String(m.at)] ?? -1) + 1)
              const off = n * d * 0.34
              return (
                <i key={i} class={`ts-mk ts-${m.shape ?? 'disc'} ${m.ghost ? 'ghost' : ''}`} title={m.title}
                  style={{ left: `${((mx - cx0 + off) / vw) * 100}%`, top: `${((my - cy0 - off * 0.5) / vh) * 100}%`, width: `${(d / vw) * 100}%`, '--mc': m.colour ?? '#8c1d18' }}>
                  {m.label ? <b>{m.label}</b> : null}
                </i>
              )
            })}
          </div>
        </div>
      </div>
    </div>
  )
}

// ───────────────────────────── the Power tree ─────────────────────────────
const POS_KEYS = ['social', 'company_share', 'shipping', 'manufacturing'] as const
const POWER_VALUE = [2, 1, 0, 0]
export const POWER_NAME: Record<PolicyTarget, string> = { social: 'Social', company_share: 'Company Share', shipping: 'Shipping', manufacturing: 'Manufacturing' }

/** The printed Power tree with a real token on each of the four positions. Positions: 0 top (2), 1 second (1), 2 bottom-left (0), 3 bottom-right (0). */
export function PowerTreeArt(p: {
  tokens: PolicyTarget[]
  /** positions currently picked (swap picker) */
  picked?: number[]
  /** positions that cannot be chosen */
  disabledPos?: number[]
  onPick?: (pos: number) => void
  /** highlight the token of this target (e.g. the one a Power policy would raise) */
  highlight?: PolicyTarget | null
  /** print each marker's name under its token (pickers) */
  labels?: boolean
  class?: string
}) {
  useManifestTick()
  const a = asset('board/power_tree')
  if (!a) return null
  const centres = (a.centers ?? {}) as Centres
  const tw = 0.24 // token width as a fraction of the image width
  return (
    <figure class={`ptree-art ${p.class ?? ''}`} role="group" aria-label={`Power track: ${p.tokens.map((t, i) => `${POWER_NAME[t]} is worth ${POWER_VALUE[i]}`).join(', ')}`}>
      <div class="pta-view" style={{ aspectRatio: `${a.w} / ${a.h}` }}>
        <img class="pta-img" src={assetPath(a.file)} alt="" width={a.w} height={a.h} loading="lazy" decoding="async" draggable={false} />
        {p.tokens.map((t, pos) => {
          const c = centres[POS_KEYS[pos]!]
          if (!c) return null
          const locked = p.disabledPos?.includes(pos)
          const picked = p.picked?.includes(pos)
          const cls = `pta-tok ${picked ? 'picked' : ''} ${locked ? 'locked' : ''} ${p.highlight === t ? 'hl' : ''}`
          const st = { left: `${(c[0] / a.w) * 100}%`, top: `${(c[1] / a.h) * 100}%`, width: `${tw * 100 * (212 / 256)}%` }
          const img = <Art k={`tokens/power_${t}`} alt={POWER_NAME[t]} width="100%" class="power-tok" fallback={<span class="pta-fb">{POWER_NAME[t]}</span>} loading="eager" />
          return p.onPick && !locked ? (
            <button key={t} type="button" class={cls} style={st} aria-pressed={!!picked} aria-label={`${POWER_NAME[t]}, power ${POWER_VALUE[pos]}`} onClick={() => p.onPick!(pos)}>{img}{p.labels ? <span class="pta-lbl">{POWER_NAME[t]}</span> : null}</button>
          ) : (
            <span key={t} class={cls} style={st} title={`${POWER_NAME[t]}: power ${POWER_VALUE[pos]}`}>{img}{p.labels ? <span class="pta-lbl">{POWER_NAME[t]}</span> : null}</span>
          )
        })}
      </div>
    </figure>
  )
}

/** Small helper: a labelled frame for a strip (plain printed heading, no chrome). */
export function StripFrame(p: { title: ComponentChildren; right?: ComponentChildren; children: ComponentChildren }) {
  return (
    <div class="ts-frame">
      <div class="ts-head"><span class="ts-title">{p.title}</span>{p.right ? <span class="ts-right">{p.right}</span> : null}</div>
      {p.children}
    </div>
  )
}
