// The real Prime Minister dial: the printed wheel (mats/pm_dial_wheel) with the real arm (mats/pm_dial_arm) turned about its pivot to the
// current policy space. Candidate spaces can be previewed with ghost arms and picked by clicking their sector. (Owner: dial_tracks.)
//
// Geometry (verified against engine DIAL): the 14 sectors are equal (360/14 degrees); sector 0 (Tax + window tax on Social, the top hat)
// is centred at the top and the index grows clockwise (1 = Power/Company share, 2 = Bonus/cog, 3 = Power/anchor marked 1758, … 7 = Tax/cog
// marked 1813 at the bottom, 11 = Power/cog marked 1710, 13 = Power/anchor). The arm art points straight up at angle 0.
import { useRef } from 'preact/hooks'
import { DIAL } from '../../../engine/src/data/index.js'
import { asset, assetPath } from '../lib/assets.js'
import { Art, useManifestTick } from './Art.js'
import '../styles/tracks.css'

const CONS: Record<string, string> = { tax: 'Tax', power: 'Power', bonus: 'Bonus' }
const TARG: Record<string, string> = { social: 'Social', company_share: 'Company Share', shipping: 'Shipping', manufacturing: 'Manufacturing' }
export const DIAL_STEP = 360 / DIAL.length
/** Clockwise angle in degrees (0 = straight up) of the centre of dial space `i`. */
export const dialAngle = (i: number): number => i * DIAL_STEP

export interface DialCandidate {
  index: number
  /** short mark drawn on the black rim next to the space (e.g. an arrow) */
  tag?: string
  /** accessible label, e.g. "Turn clockwise to" */
  label?: string
  onPick?: () => void
}
export interface DialWheelProps {
  /** where the arm points now */
  current: number
  /** spaces on offer: they get a ghost arm, a dashed outline and (if onPick) become clickable */
  candidates?: DialCandidate[]
  /** a candidate space that is chosen (solid outline) */
  selected?: number | null
  /** draw the window-tax icon on this space (a Tax Collectors add-on) */
  windowAt?: number | null
  class?: string
  /** plain-language caption under the wheel */
  caption?: string
}

const R0 = 206, R1 = 412, RM = 309 // ring radii in the 900-unit wheel art
const pt = (r: number, deg: number): [number, number] => [450 + r * Math.sin((deg * Math.PI) / 180), 450 - r * Math.cos((deg * Math.PI) / 180)]
function sector(i: number): string {
  const a0 = dialAngle(i) - DIAL_STEP / 2 + 0.4, a1 = dialAngle(i) + DIAL_STEP / 2 - 0.4
  const [x0, y0] = pt(R1, a0), [x1, y1] = pt(R1, a1), [x2, y2] = pt(R0, a1), [x3, y3] = pt(R0, a0)
  return `M${x0.toFixed(1)} ${y0.toFixed(1)}A${R1} ${R1} 0 0 1 ${x1.toFixed(1)} ${y1.toFixed(1)}L${x2.toFixed(1)} ${y2.toFixed(1)}A${R0} ${R0} 0 0 0 ${x3.toFixed(1)} ${y3.toFixed(1)}Z`
}
export const spaceLabel = (i: number): string => {
  const d = DIAL[i]!
  return `${CONS[d.consequence]} on ${TARG[d.target]}${d.windowTax ? ' + window tax' : ''}`
}

function Arm(p: { angle: number; ghost?: boolean }) {
  const a = asset('mats/pm_dial_arm')
  if (!a) return null
  const ratio = (a.wheel_diameter_ratio as number | undefined) ?? 0.4516
  const [px, py] = (a.pivot as [number, number] | undefined) ?? [0.4976, 0.8198]
  const h = ratio * 100, w = h * (a.w / a.h)
  return (
    <img class={`dw-arm ${p.ghost ? 'ghost' : ''}`} src={assetPath(a.file)} alt="" width={a.w} height={a.h} draggable={false} loading="eager"
      style={{ width: `${w}cqw`, height: `${h}cqw`, left: `${50 - px * w}cqw`, top: `${50 - py * h}cqw`, transformOrigin: `${px * 100}% ${py * 100}%`, transform: `rotate(${p.angle}deg)` }} />
  )
}

export function DialWheel(p: DialWheelProps) {
  useManifestTick()
  // keep an unwrapped angle so the arm turns the short way (13 -> 0 is one step, not a full spin back)
  const acc = useRef<{ idx: number; deg: number } | null>(null)
  const target = dialAngle(p.current)
  if (!acc.current) acc.current = { idx: p.current, deg: target }
  else if (acc.current.idx !== p.current) {
    let delta = (target - acc.current.deg) % 360
    if (delta > 180) delta -= 360
    if (delta < -180) delta += 360
    acc.current = { idx: p.current, deg: acc.current.deg + delta }
  }
  const wheel = asset('mats/pm_dial_wheel')
  if (!wheel) return null
  const cands = p.candidates ?? []
  const winIcon = asset('icons/icon_window_tax')
  return (
    <figure class={`dw-wrap ${p.class ?? ''}`} style={{ margin: 0 }}>
      <div class="dw" role="group" aria-label={`Policy dial, pointing at ${spaceLabel(p.current)}`}>
        <img class="dw-wheel" src={assetPath(wheel.file)} alt="" width={wheel.w} height={wheel.h} draggable={false} loading="eager" />
        <svg class="dw-svg" viewBox="0 0 900 900" aria-hidden={cands.some((c) => c.onPick) ? undefined : 'true'}>
          {DIAL.map((_, i) => {
            const c = cands.find((x) => x.index === i)
            const sel = p.selected === i
            const cls = `dw-seg ${c ? 'offer' : ''} ${sel ? 'sel' : ''} ${i === p.current ? 'now' : ''} ${c?.onPick ? 'pick' : ''}`
            return (
              <path key={i} d={sector(i)} class={cls}
                role={c?.onPick ? 'button' : undefined} tabIndex={c?.onPick ? 0 : undefined}
                aria-label={c?.onPick ? `${c.label ?? 'Choose'}: ${spaceLabel(i)}` : undefined}
                onClick={c?.onPick}
                onKeyDown={c?.onPick ? (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); c.onPick!() } } : undefined}>
                <title>{`${spaceLabel(i)}${i === p.current ? ' (current policy)' : ''}`}</title>
              </path>
            )
          })}
          {cands.filter((c) => c.tag).map((c) => {
            const [x, y] = pt(431, dialAngle(c.index))
            return <text key={c.index} x={x} y={y} class="dw-tag">{c.tag}</text>
          })}
          {p.windowAt !== null && p.windowAt !== undefined && winIcon ? (() => {
            const [x, y] = pt(RM + 62, dialAngle(p.windowAt))
            return <image class="dw-win" href={assetPath(winIcon.file)} x={x - 34} y={y - 34} width={68} height={68} />
          })() : null}
        </svg>
        {cands.filter((c) => c.index !== p.current).map((c) => <Arm key={`g${c.index}`} angle={dialAngle(c.index)} ghost />)}
        <Arm angle={acc.current.deg} />
      </div>
      {p.caption ? <figcaption class="dw-cap">{p.caption}</figcaption> : null}
    </figure>
  )
}

/** Compact legend: what the three banners on the wheel mean (real printed banner icons). */
export function DialKeys() {
  return (
    <div class="dw-keys">
      <span><Art k="icons/icon_policy_tax" alt="" width={30} /> Tax</span>
      <span><Art k="icons/icon_policy_bonus" alt="" width={30} /> Bonus</span>
      <span><Art k="icons/icon_policy_power" alt="" width={30} /> Power</span>
      <span><Art k="icons/icon_window_tax" alt="" width={16} /> window tax</span>
    </div>
  )
}
