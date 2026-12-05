// The camera tween. The stage's transform is always written as the TARGET of the camera (Table.tsx); when that target changed because of a programmed
// move (a decision to frame, Fit, Follow, the +/- buttons, the spectator's glide, the dock opening: `auto` or `smooth`), this animates the stage from
// where it is on screen now to the target with the Web Animations API: it runs on the compositor (no re-render of the 700 pieces per frame), follows an
// ease-out curve through (centre, log zoom) so a zoom stays centred on the point it is heading for, and is interrupted the moment the user touches the table
// (a drag, the wheel, a pinch) or sets the pace to Instant. See NOTES/table_motion.md.
import { useLayoutEffect, useRef } from 'preact/hooks'
import { DUR, easeOut, effectiveSpeed, ms } from './motion.js'
import { fitScale, setView, type TableView } from './view.js'

type Cam = TableView & { vw: number; vh: number }
const ID = 'cam'
const clamp = (n: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, n))
const running = (el: Element): Animation | undefined => (typeof el.getAnimations === 'function' ? el.getAnimations().find((a) => a.id === ID) : undefined)

/** The stage transform of a camera (px translate + scale), the same formula Table.tsx renders. */
export function camTransform(c: Cam): string {
  const k = fitScale(c.vw, c.vh) * c.zoom
  return `translate(${c.vw / 2 - c.cx * k}px, ${c.vh / 2 - c.cy * k}px) scale(${k})`
}

/** Keyframes (about 15 samples of the eased path) from camera `a` to camera `b`. Pure: exported for the test. */
export function camKeyframes(a: Cam, b: Cam, samples = 15): { transform: string; offset: number }[] {
  const out: { transform: string; offset: number }[] = []
  const lz0 = Math.log(a.zoom)
  const lz1 = Math.log(b.zoom)
  for (let i = 0; i <= samples; i++) {
    const t = i / samples
    const e = easeOut(t)
    if (i === 0 || i === samples) { out.push({ offset: t, transform: camTransform(i === 0 ? a : b) }); continue }
    out.push({ offset: t, transform: camTransform({ cx: a.cx + (b.cx - a.cx) * e, cy: a.cy + (b.cy - a.cy) * e, zoom: Math.exp(lz0 + (lz1 - lz0) * e), vw: a.vw + (b.vw - a.vw) * e, vh: a.vh + (b.vh - a.vh) * e }) })
  }
  return out
}
/** How long a move takes: longer for a far pan and a big zoom, 300-760 ms at speed 1. */
export function camDuration(a: Cam, b: Cam): number {
  const k = fitScale(b.vw, b.vh) * b.zoom
  const pan = clamp((Math.hypot(b.cx - a.cx, b.cy - a.cy) * k) / Math.max(b.vw, b.vh), 0, 1)
  const zoom = clamp(Math.abs(Math.log(b.zoom / a.zoom)) / 1.6, 0, 1)
  return Math.round(DUR.md * 0.8 + 260 * pan + 140 * zoom)
}

/** The camera as it looks on screen right now (read back from the running animation), or null when none runs. */
function shown(el: HTMLElement, c: Cam): Cam | null {
  if (!running(el) || typeof DOMMatrix === 'undefined') return null
  const m = new DOMMatrix(getComputedStyle(el).transform)
  const k = m.a
  if (!(k > 0)) return null
  return { cx: (c.vw / 2 - m.e) / k, cy: (c.vh / 2 - m.f) / k, zoom: k / fitScale(c.vw, c.vh), vw: c.vw, vh: c.vh }
}

/** The user took the camera (a drag, the wheel, a pinch): stop the tween where it is and make that the camera, so nothing jumps. */
export function stopCamera(el: HTMLElement | null, c: Cam): void {
  if (!el) return
  const a = running(el)
  if (!a) return
  const now = shown(el, c)
  a.cancel()
  if (now) setView({ cx: now.cx, cy: now.cy, zoom: now.zoom }, false, false)
}

/** Tween the stage whenever the camera target changes by a programmed move. `v` is the camera state Table.tsx renders. */
export function useCameraTween(ref: { current: HTMLElement | null }, v: Cam & { auto: boolean; smooth: boolean }): void {
  const prev = useRef<Cam | null>(null)
  useLayoutEffect(() => {
    const el = ref.current
    const p = prev.current
    prev.current = { cx: v.cx, cy: v.cy, zoom: v.zoom, vw: v.vw, vh: v.vh }
    if (!el || !p) return
    if (p.cx === v.cx && p.cy === v.cy && p.zoom === v.zoom && p.vw === v.vw && p.vh === v.vh) return
    const old = running(el)
    if (!(v.auto || v.smooth) || effectiveSpeed() <= 0 || typeof el.animate !== 'function') { old?.cancel(); return }
    const from = shown(el, v) ?? p
    old?.cancel()
    const dur = ms(camDuration(from, v))
    if (dur < 16) return
    el.animate(camKeyframes(from, v), { duration: dur, easing: 'linear', id: ID })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v.cx, v.cy, v.zoom, v.vw, v.vh])
}
