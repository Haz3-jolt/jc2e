// The cinema's effects on the printed board, one beat at a time (drawn into the table stage, in board points): rings round what the beat is about, an arrow for
// a cascade hop or the Elephant's march, the Closed token dropping onto its order, coins flying from the Balance pawn to where the money goes, the real dice
// tumbling onto the beat's faces, and a printed badge ("−£4", "8 vs 5"). Everything is pointer-events: none and restarts on every beat (the parent keys it).
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { BOARD_H, BOARD_W, ORDER_TOKEN_SIZE } from '../../../boardLayout.js'
import type { Pt } from '../../../boardLayout.js'
import { Art, Coin } from '../../Art.js'
import { Die } from '../../TablePieces.js'
import { EASE, arcPoints, easeOut, effectiveSpeed, ms, tumbleFaces } from '../motion.js'
import type { CoinFlight } from '../motion_plan.js'
import type { ArrowFx, BadgeFx, DiceFx, DropFx, FxPlan, RingFx } from './fx_plan.js'

const clampN = (n: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, n))
const COIN = 26
const FLIGHT_MS = 700

function CoinPiece({ f }: { f: CoinFlight }) {
  const ref = useRef<HTMLDivElement>(null)
  const [gone, setGone] = useState(false)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || typeof el.animate !== 'function' || effectiveSpeed() <= 0) { setGone(true); return }
    const dist = Math.hypot(f.to[0] - f.from[0], f.to[1] - f.from[1])
    const pts = arcPoints(f.from, f.to, clampN(36 + dist * 0.2, 40, 150), 9)
    const kf: Keyframe[] = pts.map((q, i) => {
      const t = i / (pts.length - 1)
      const p = pts[Math.round(easeOut(t) * (pts.length - 1))] ?? q
      return { offset: t, translate: `${p[0] - f.to[0]}px ${p[1] - f.to[1]}px`, scale: String(1 + 0.3 * Math.sin(Math.PI * t)), rotate: `${(f.i % 2 ? -1 : 1) * 320 * t}deg`, opacity: f.vanish ? (t < 0.7 ? 1 : 1 - (t - 0.7) / 0.3) : f.appear ? Math.min(1, t * 4) : 1 }
    })
    const dur = ms(FLIGHT_MS + f.i * 40)
    const a = el.animate(kf, { duration: dur, delay: ms(f.i * 90), easing: 'linear', fill: 'both' })
    const fin = () => { if (f.vanish) setGone(true) }
    a.addEventListener('finish', fin)
    return () => { a.removeEventListener('finish', fin); a.cancel() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  if (gone) return null
  return <div ref={ref} class="cin-coin" style={{ left: `${f.to[0]}px`, top: `${f.to[1]}px`, opacity: 0 }}><Coin value={f.value} size={COIN} front /></div>
}

const FR = 9
function DiceRow({ d, size, still }: { d: DiceFx; size: number; still: boolean }) {
  const seed = d.faces.reduce((a, n, i) => a * 7 + n + i, d.id.length)
  const frames = d.faces.map((f, i) => (d.kind === 'storm' ? [0, 1, 2, 3, 4, 3, 0, 2, f] : tumbleFaces(f, FR, seed + i * 13)))
  const [fr, setFr] = useState(still || effectiveSpeed() <= 0 ? FR - 1 : 0)
  useEffect(() => {
    if (fr >= FR - 1) return
    let n = 0
    const t = setInterval(() => { n++; setFr(Math.min(n, FR - 1)); if (n >= FR - 1) clearInterval(t) }, Math.max(16, ms(70)))
    return () => clearInterval(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const per = Math.min(5, d.faces.length)
  const pitch = size * 1.2
  const done = fr >= FR - 1
  return (
    <div class="cin-dice" style={{ left: `${d.at[0]}px`, top: `${d.at[1] - size * 1.5}px` }} data-faces={d.faces.join(',')}>
      {d.faces.map((f, i) => {
        const row = Math.floor(i / per)
        const col = i % per
        const x = (col - (Math.min(per, d.faces.length - row * per) - 1) / 2) * pitch
        const y = row * pitch
        return <TumblingDie key={i} x={x} y={y} size={size} i={i} storm={d.kind === 'storm'} value={done ? f : (frames[i]![fr] ?? f)} done={done} still={still} />
      })}
    </div>
  )
}
function TumblingDie({ x, y, size, i, storm, value, done, still }: { x: number; y: number; size: number; i: number; storm: boolean; value: number; done: boolean; still: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || typeof el.animate !== 'function' || effectiveSpeed() <= 0 || still) return
    const dir = i % 2 ? -1 : 1
    const a = el.animate([
      { translate: `${-size * 1.8 * dir}px ${-size * 1.5}px`, rotate: `${-360 * dir}deg`, scale: '0.5', opacity: 0 },
      { translate: `${-size * 0.5 * dir}px ${size * 0.15}px`, rotate: `${-90 * dir}deg`, scale: '1.12', opacity: 1, offset: 0.45 },
      { translate: `${size * 0.1 * dir}px ${-size * 0.35}px`, rotate: `${25 * dir}deg`, scale: '1.05', offset: 0.7 },
      { translate: '0px 0px', rotate: '0deg', scale: '1', opacity: 1 },
    ], { duration: ms(600), delay: ms(i * 60), easing: EASE.out, fill: 'both' })
    return () => a.cancel()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return <div ref={ref} class={`cin-die${done ? ' done' : ''}`} style={{ left: `${x}px`, top: `${y}px` }}><Die value={value} kind={storm ? 'storm' : 'd6'} size={size} title="" /></div>
}

/** A curved arrow from a to b: the line draws itself, then the head appears. */
function Arrow({ a, sw }: { a: ArrowFx; sw: number }) {
  const [x0, y0] = a.from
  const [x1, y1] = a.to
  const dx = x1 - x0
  const dy = y1 - y0
  const len = Math.hypot(dx, dy) || 1
  const bend = clampN(len * 0.18, 18, 90)
  const cx = (x0 + x1) / 2 - (dy / len) * bend
  const cy = (y0 + y1) / 2 + (dx / len) * bend
  // tangent at the end for the head
  const tx = x1 - cx
  const ty = y1 - cy
  const tl = Math.hypot(tx, ty) || 1
  const ux = tx / tl
  const uy = ty / tl
  const hl = sw * 4.2
  const hw = sw * 2.6
  const head = `M${x1} ${y1} L${x1 - ux * hl - uy * hw} ${y1 - uy * hl + ux * hw} L${x1 - ux * hl + uy * hw} ${y1 - uy * hl - ux * hw} Z`
  return (
    <g class={`cin-arrow ${a.tone}`}>
      <path class="halo" d={`M${x0} ${y0} Q${cx} ${cy} ${x1} ${y1}`} pathLength={1} style={{ strokeWidth: sw + 3 }} />
      <path class="line" d={`M${x0} ${y0} Q${cx} ${cy} ${x1} ${y1}`} pathLength={1} style={{ strokeWidth: sw }} />
      <path class="head" d={head} />
    </g>
  )
}

function Ring({ r, sw }: { r: RingFx; sw: number }) {
  const R = Math.min(26, r.rect.w / 2, r.rect.h / 2)
  const pad = 6
  return (
    <g class={`cin-ring ${r.tone}`}>
      <rect class="halo" x={r.rect.x - pad} y={r.rect.y - pad} width={r.rect.w + pad * 2} height={r.rect.h + pad * 2} rx={R + pad} style={{ strokeWidth: sw + 3 }} />
      <rect class="line" x={r.rect.x - pad} y={r.rect.y - pad} width={r.rect.w + pad * 2} height={r.rect.h + pad * 2} rx={R + pad} style={{ strokeWidth: sw }} />
    </g>
  )
}

function Drop({ d }: { d: DropFx }) {
  return <div class="cin-drop" style={{ left: `${d.at[0]}px`, top: `${d.at[1]}px` }}><Art k="tokens/order_closed" width={ORDER_TOKEN_SIZE[0]} alt="" /></div>
}
function Badge({ b, size }: { b: BadgeFx; size: number }) {
  return <div class={`cin-badge ${b.tone}`} style={{ left: `${b.at[0]}px`, top: `${b.at[1]}px`, fontSize: `${size}px` }}>{b.text}</div>
}

export function CinemaFx(p: { plan: FxPlan; k: number; jumped: boolean }) {
  const { plan, k } = p
  const sw = clampN(3.5 / k, 5, 13)
  const badge = clampN(17 / k, 22, 60)
  const die = clampN(42 / k, 44, 90)
  const still = p.jumped // Skip event: the table just goes there, no flights, no tumbling
  return (
    <div class="cin-fx" aria-hidden="true">
      <svg class="cin-svg" width={BOARD_W} height={BOARD_H} viewBox={`0 0 ${BOARD_W} ${BOARD_H}`} focusable="false">
        {plan.rings.map((r) => <Ring key={r.id} r={r} sw={sw} />)}
        {still ? null : plan.arrows.map((a) => <Arrow key={a.id} a={a} sw={sw * 1.2} />)}
      </svg>
      {still ? null : plan.drops.map((d) => <Drop key={d.id} d={d} />)}
      {still ? null : plan.coins.map((c) => <CoinPiece key={c.id} f={c} />)}
      {plan.dice.map((d) => <DiceRow key={d.id} d={d} size={die} still={still} />)}
      {plan.badges.map((b) => <Badge key={b.id} b={b} size={badge} />)}
    </div>
  )
}
export type { Pt }
