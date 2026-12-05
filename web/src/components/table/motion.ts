// Motion for the table (no JSX): easing / duration tokens, the global speed, the animation primitives used by kit.At / kit.Box, and pure helpers
// (hop paths, arcs, deterministic dice faces, stable physical-piece keys, camera easing). See NOTES/table_motion.md.
//
// Rules of the house: only `transform`-class properties (the individual `translate` / `scale` / `rotate` properties, so the centring `transform` of a piece
// is never touched) and `opacity`, run through the Web Animations API (compositor friendly, interruptible, no layout), 150-600 ms, never blocking input
// (every animated thing is `pointer-events: none` while it moves, nothing waits for an animation to end), a hard budget per commit so a big redraw
// (new game, undo) snaps instead of animating 700 nodes, and everything off under prefers-reduced-motion / the Instant pace (`--t-speed: 0`).
import type { Pt } from '../../boardLayout.js'

// ───────────────────────────── tokens (mirrored as CSS vars in styles/table_motion.css) ─────────────────────────────
export const EASE = {
  /** things that arrive: fast start, soft landing (the camera and pieces use this one) */
  out: 'cubic-bezier(.3, .7, .2, 1)',
  /** things that travel a distance: ease both ends */
  inOut: 'cubic-bezier(.45, .05, .25, 1)',
  /** things that leave */
  in: 'cubic-bezier(.5, 0, .8, .4)',
  /** a small overshoot for things that land (a coin, a die) */
  pop: 'cubic-bezier(.2, .9, .3, 1.25)',
} as const
/** base durations, ms, at speed 1 */
export const DUR = { xs: 140, sm: 220, md: 380, lg: 560 } as const

const clamp = (n: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, n))

// ───────────────────────────── the global speed (Slow / Normal / Fast / Instant, from the bot pace) ─────────────────────────────
let speedV = 1
let reducedV = false
let armedAt = Infinity
let usedV = 0
let budgetOpen = false

/** Motion multiplier for a bot delay in ms (SpectateDock PACES: slow 1100, normal 450, fast 150, instant 0): 0 = no animation at all. */
export const speedForDelay = (delayMs: number): number => (delayMs <= 0 ? 0 : clamp(Math.sqrt(delayMs / 450), 0.45, 1.8))
export const setSpeed = (v: number): void => { speedV = Math.max(0, v) }
export const setReduced = (r: boolean): void => { reducedV = r }
/** The multiplier in force: 0 under prefers-reduced-motion and at the Instant pace. */
export const effectiveSpeed = (): number => (reducedV ? 0 : speedV)
/** A duration in ms after the speed multiplier. */
export const ms = (base: number): number => Math.round(base * effectiveSpeed())
/** Pieces start to animate only once the table has been on screen for a moment (a fresh table, a new game or an undo redraw everything at once: that snaps). */
export const arm = (afterMs = 600): void => { armedAt = Date.now() + afterMs }
export const disarm = (): void => { armedAt = Infinity }
export const isArmed = (): boolean => Date.now() >= armedAt
export const canAnimate = (): boolean => typeof document !== 'undefined' && effectiveSpeed() > 0 && isArmed()
/** At most `cap` animated things per commit: the (cap+1)-th snaps. */
export function takeBudget(cap = 48): boolean {
  if (!budgetOpen) { budgetOpen = true; queueMicrotask(() => { usedV = 0; budgetOpen = false }) }
  if (usedV >= cap) return false
  usedV++
  return true
}

// ───────────────────────────── landing pads ─────────────────────────────
// A flight (a coin from the balance pawn to a treasury) tells the table where and when it lands, so the piece that appears there (the new coin on
// the pile) waits for it instead of popping up before the flying coin arrives.
interface Pad { x: number; y: number; r: number; at: number }
let pads: Pad[] = []
export function reserveLanding(c: Pt, r: number, landAt: number): void {
  const now = Date.now()
  pads = pads.filter((p) => p.at > now).concat({ x: c[0], y: c[1], r, at: landAt })
}
/** ms until a flight lands on this point (0: none is on its way). */
export function landingDelay(p: Pt): number {
  const now = Date.now()
  let d = 0
  for (const q of pads) if (q.at > now && Math.hypot(q.x - p[0], q.y - p[1]) <= q.r) d = Math.max(d, q.at - now)
  return d
}

// ───────────────────────────── animation primitives ─────────────────────────────
export interface EnterSpec {
  /** where the piece comes from, board points (it travels from there to its place while it fades in) */
  from?: Pt
  /** the piece is a hotspot ring or a label: fade only */
  fadeOnly?: boolean
  delay?: number
}
export interface ExitSpec {
  /** where the piece goes while it fades out, board points (default: it shrinks where it stands) */
  to?: Pt
  ms?: number
}
const tag = (a: Animation, id: string): Animation => { a.id = id; return a }
const running = (el: Element, id: string): Animation | undefined => (typeof el.getAnimations === 'function' ? el.getAnimations().find((a) => a.id === id) : undefined)
const px = (p: readonly [number, number]): string => `${p[0]}px ${p[1]}px`

export function playEnter(el: HTMLElement, at: Pt, spec: EnterSpec = {}): Animation | null {
  if (typeof el.animate !== 'function' || !takeBudget()) return null
  const delay = spec.delay ?? 0
  const off: Pt = spec.from ? [spec.from[0] - at[0], spec.from[1] - at[1]] : [0, 0]
  const travel = Math.hypot(off[0], off[1])
  const dur = ms(spec.from ? clamp(DUR.md + travel * 0.3, DUR.md, 700) : spec.fadeOnly ? DUR.xs : DUR.sm + 60)
  // a single keyframe: the animation runs from it to whatever the piece normally looks like (a ghost piece is translucent, its end is not opacity 1)
  const kf: Keyframe[] = spec.fadeOnly ? [{ opacity: 0 }] : [{ opacity: 0, scale: spec.from ? '0.85' : '0.55', translate: px(off) }]
  return tag(el.animate(kf, { duration: dur, delay: ms(delay), easing: spec.from ? EASE.inOut : EASE.out, fill: 'backwards' }), 'enter')
}

/** Glide a piece whose layout position just changed from `from` to `to`: its box is already at `to`, the visual offset runs from (from - to) to 0 on the compositor. `via` = waypoints (board points): a pawn hops space by space. */
export function playMove(el: HTMLElement, from: Pt, to: Pt, via?: readonly Pt[]): Animation | null {
  if (typeof el.animate !== 'function' || !takeBudget()) return null
  // a move already in flight: carry on from where the piece is on screen right now
  let rx = 0
  let ry = 0
  const old = running(el, 'move')
  if (old) {
    const m = /(-?[\d.]+)px (-?[\d.]+)px/.exec(getComputedStyle(el).translate)
    if (m) { rx = Number(m[1]); ry = Number(m[2]) }
    old.cancel()
  }
  const pts: Pt[] = [[from[0] - to[0] + rx, from[1] - to[1] + ry], ...(via ?? []).map((v): Pt => [v[0] - to[0], v[1] - to[1]]), [0, 0]]
  let total = 0
  const seg: number[] = []
  for (let i = 1; i < pts.length; i++) { const d = Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]); seg.push(d); total += d }
  if (total < 0.5) return null
  const hops = via?.length ?? 0
  const base = hops ? clamp(180 + (hops + 1) * 105, 320, 900) : clamp(DUR.md + total * 0.28, 300, 640)
  const kf: Keyframe[] = []
  let acc = 0
  pts.forEach((p, i) => {
    if (i > 0) acc += seg[i - 1]!
    const end = i === 0 || i === pts.length - 1
    kf.push({ offset: total ? acc / total : i / (pts.length - 1), translate: px(p), scale: end || !hops ? '1' : '1.12' })
  })
  kf[0]!.offset = 0
  kf[kf.length - 1]!.offset = 1
  return tag(el.animate(kf, { duration: ms(base), easing: hops ? EASE.inOut : EASE.out }), 'move')
}

/** Leave: fade and shrink (towards `to` when it is given). The element stays mounted until whoever holds it (Presence) removes it. */
export function playExit(el: HTMLElement, at: Pt, spec: ExitSpec = {}): Animation | null {
  if (typeof el.animate !== 'function') return null
  const off: Pt = spec.to ? [spec.to[0] - at[0], spec.to[1] - at[1]] : [0, 0]
  return tag(el.animate([{ opacity: 0, scale: spec.to ? '0.8' : '0.5', translate: px(off) }], { duration: spec.ms ?? ms(DUR.sm), easing: spec.to ? EASE.inOut : EASE.in, fill: 'forwards' }), 'exit')
}
export function cancelExit(el: Element): void { running(el, 'exit')?.cancel() }

// ───────────────────────────── pieces that changed layer (a family member from the Pensioners to a prize) ─────────────────────────────
// A piece may name its physical class (`pclass`, e.g. `member:2`): when one of that class disappears from one layer and one appears in another in the same
// commit, the new one glides from where the old one stood instead of fading in while the old one fades out.
interface Mounted { el: HTMLElement; at: Pt; pclass: string; spec: EnterSpec }
interface Gone { pclass: string; at: Pt; el?: HTMLElement }
let mounts: Mounted[] = []
let gone: Gone[] = []
let leaving: Gone[] = []
let flushQueued = false
function scheduleFlush(): void {
  if (flushQueued) return
  flushQueued = true
  queueMicrotask(() => {
    flushQueued = false
    const ms_ = mounts; const gs = gone
    mounts = []; gone = []
    for (const m of ms_) {
      let i = gs.findIndex((g) => g.pclass === m.pclass)
      if (i >= 0) { const g = gs.splice(i, 1)[0]!; playMove(m.el, g.at, m.at); continue }
      i = leaving.findIndex((g) => g.pclass === m.pclass)
      if (i >= 0) { const g = leaving.splice(i, 1)[0]!; if (g.el) { cancelExit(g.el); g.el.style.visibility = 'hidden' } playMove(m.el, g.at, m.at); continue }
      playEnter(m.el, m.at, m.spec)
    }
    leaving = []
  })
}
export function pieceMounted(el: HTMLElement, at: Pt, spec: EnterSpec & { pclass?: string }): void {
  if (!canAnimate()) return
  const delay = landingDelay(at)
  const s: EnterSpec = { ...spec, delay: Math.max(spec.delay ?? 0, delay / Math.max(0.01, effectiveSpeed())) }
  if (spec.pclass) { mounts.push({ el, at, pclass: spec.pclass, spec: s }); scheduleFlush() } else playEnter(el, at, s)
}
export function pieceUnmounted(at: Pt, pclass: string | undefined): void {
  if (!pclass || !canAnimate()) return
  gone.push({ pclass, at })
  scheduleFlush()
}
/** a piece held by Presence is leaving: a same-class piece appearing elsewhere in this commit takes over from its place */
export function pieceLeaving(el: HTMLElement, at: Pt, pclass: string | undefined): void {
  if (!pclass) return
  leaving.push({ pclass, at, el })
}

// ───────────────────────────── pure helpers ─────────────────────────────
/** The waypoints a pawn passes between track space `from` and `to` (exclusive of both), at most `max` of them (a long run skips evenly). */
export function hopPath(track: readonly Pt[], from: number, to: number, max = 8): Pt[] {
  if (from === to || !Number.isFinite(from) || !Number.isFinite(to)) return []
  const dir = to > from ? 1 : -1
  const mid: Pt[] = []
  for (let i = from + dir; i !== to; i += dir) { const p = track[i]; if (p) mid.push(p) }
  if (mid.length <= max) return mid
  const out: Pt[] = []
  for (let k = 0; k < max; k++) out.push(mid[Math.round(((k + 1) * (mid.length + 1)) / (max + 1)) - 1]!)
  return out
}

/** `n` points along a quadratic arc from a to b, lifted by `lift` board points at the middle (up on screen). Includes both ends. */
export function arcPoints(a: Pt, b: Pt, lift: number, n = 7): Pt[] {
  const c: Pt = [(a[0] + b[0]) / 2, Math.min(a[1], b[1]) - lift]
  return Array.from({ length: n }, (_, i) => {
    const t = i / (n - 1)
    const u = 1 - t
    return [u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1]] as Pt
  })
}

/** Evaluate a cubic-bezier easing (x1 y1 x2 y2) at progress t (Newton + bisection). */
export function bezier(x1: number, y1: number, x2: number, y2: number): (t: number) => number {
  const cx = 3 * x1; const bx = 3 * (x2 - x1) - cx; const ax = 1 - cx - bx
  const cy = 3 * y1; const by = 3 * (y2 - y1) - cy; const ay = 1 - cy - by
  const sx = (t: number) => ((ax * t + bx) * t + cx) * t
  const sy = (t: number) => ((ay * t + by) * t + cy) * t
  const dx = (t: number) => (3 * ax * t + 2 * bx) * t + cx
  return (x: number) => {
    if (x <= 0) return 0
    if (x >= 1) return 1
    let t = x
    for (let i = 0; i < 6; i++) { const e = sx(t) - x; if (Math.abs(e) < 1e-5) return sy(t); const d = dx(t); if (Math.abs(d) < 1e-6) break; t -= e / d }
    let lo = 0; let hi = 1; t = x
    for (let i = 0; i < 24; i++) { const e = sx(t); if (Math.abs(e - x) < 1e-5) break; if (e < x) lo = t; else hi = t; t = (lo + hi) / 2 }
    return sy(t)
  }
}
export const easeOut = bezier(0.3, 0.7, 0.2, 1)

/** A tiny deterministic generator (no Math.random: a replay of the same move tumbles the same way). */
export function lcg(seed: number): () => number {
  let s = (Math.trunc(seed) ^ 0x9e3779b9) >>> 0
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296 }
}
/** The faces a die shows while it tumbles and then the one it lands on (always ends on `final`, never shows the same face twice in a row). */
export function tumbleFaces(final: number, frames: number, seed: number, faces = 6): number[] {
  const r = lcg(seed * 31 + final)
  const out: number[] = []
  for (let i = 0; i < frames - 1; i++) {
    let v = 1 + Math.floor(r() * faces)
    if (i > 0 && v === out[i - 1]) v = (v % faces) + 1
    out.push(v)
  }
  if (out.length && out[out.length - 1] === final) out[out.length - 1] = (final % faces) + 1
  out.push(final)
  return out
}

/** Up to 5 coin values (largest first) that stand for `amount` pounds in a flight. */
export function flightCoins(amount: number, cap = 5): number[] {
  let left = Math.max(0, Math.floor(amount))
  const out: number[] = []
  for (const v of [10, 5, 2, 1]) while (left >= v && out.length < cap) { out.push(v); left -= v }
  return out.length ? out : amount > 0 ? [1] : []
}

// ───────────────────────────── stable physical-piece keys ─────────────────────────────
// Layers used to key a piece by its slot, so a piece that moved to another slot was a different element and popped. A piece is the same piece
// while its owner (group) is the same: `assignKeys` keeps a key where the piece stayed in its slot, hands the keys of pieces that left a slot
// to pieces of the same group that arrived in another (they glide), and mints a fresh key for the rest.
export interface KeyEntry { key: string; group: string; slot: string }
export function assignKeys<T>(prev: readonly KeyEntry[], items: readonly T[], group: (t: T) => string, slot: (t: T) => string, mint: (group: string) => string): KeyEntry[] {
  const out: (KeyEntry | null)[] = items.map(() => null)
  const used = new Set<string>()
  const bySlot = new Map<string, KeyEntry>()
  for (const e of prev) bySlot.set(`${e.group}\u0000${e.slot}`, e)
  items.forEach((it, i) => {
    const e = bySlot.get(`${group(it)}\u0000${slot(it)}`)
    if (e && !used.has(e.key)) { used.add(e.key); out[i] = e }
  })
  const free = new Map<string, KeyEntry[]>()
  for (const e of prev) if (!used.has(e.key)) { const a = free.get(e.group); if (a) a.push(e); else free.set(e.group, [e]) }
  items.forEach((it, i) => {
    if (out[i]) return
    const g = group(it)
    const e = free.get(g)?.shift()
    out[i] = e ? { key: e.key, group: g, slot: slot(it) } : { key: mint(g), group: g, slot: slot(it) }
  })
  return out.map((e, i) => ({ key: e!.key, group: group(items[i]!), slot: slot(items[i]!) }))
}
