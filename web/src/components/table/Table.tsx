// The table: the real printed board as one image, with every piece of the game laid on it in board points. A camera (zoom / pan / auto-focus) moves over it.
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks'
import { BOARD_H, BOARD_W, TABLE_IMG, TABLE_IMG_SMALL } from '../../boardLayout.js'
import { useStore } from '../../lib/store.js'
import { ui } from '../../ui.js'
import { dock, dockPads, freeArea } from './dock_state.js'
import { Hotspots } from './Hotspots.js'
import { LAYERS } from './layers/index.js'
import { stopCamera, useCameraTween } from './camera_tween.js'
import { FIT, anchorsBBox, fitAll, focusRect, panBy, scaleOf, setView, tableView, zoomAt } from './view.js'
import '../../styles/table.css'
import '../../styles/table_shell.css'

/** Camera follows the decision: frame the anchors a decision names (`boardTargets.focus`, else its hotspots); a manual pan/zoom wins until the next decision. */
function useAutoFocus() {
  const targets = useStore(ui, (x) => x.boardTargets)
  const key = JSON.stringify([targets.focus ?? null, targets.anchors ? Object.keys(targets.anchors) : null])
  const vw = useStore(tableView, (x) => x.vw)
  useEffect(() => {
    const names = targets.focus ?? (targets.anchors ? Object.keys(targets.anchors) : [])
    if (!names.length) return
    const box = anchorsBBox(names)
    if (box) focusRect(box, 140, true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, vw > 0])
}

/** The anchor names the open decision wants framed (empty when it names none). */
const decisionNames = (): string[] => {
  const t = ui.get().boardTargets
  return t.focus ?? (t.anchors ? Object.keys(t.anchors) : [])
}
/** Camera button: frame what the current decision is about (back to the whole board when it names nothing). */
function followDecision(): void {
  const names = decisionNames()
  const box = names.length ? anchorsBBox(names) : null
  if (box) focusRect(box, 140, false)
  else fitAll()
}

/** The part of the board (in board points) the camera shows right now (the empty table around a small board is not part of it). */
function visibleRect(t: { cx: number; cy: number; zoom: number; vw: number; vh: number }): { x: number; y: number; w: number; h: number } {
  const k = scaleOf(t)
  const x0 = Math.max(0, t.cx - t.vw / 2 / k)
  const y0 = Math.max(0, t.cy - t.vh / 2 / k)
  const x1 = Math.min(BOARD_W, t.cx + t.vw / 2 / k)
  const y1 = Math.min(BOARD_H, t.cy + t.vh / 2 / k)
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
}
/** The dock opened / closed / was resized, so the visible part of the table changed. A camera that follows the decision (or the Guide) keeps showing what it showed: the same board area is fitted into the new free space. Fit stays Fit; a hand-placed camera keeps its centre. */
function reframe(prev: { x: number; y: number; w: number; h: number }): void {
  const t = tableView.get()
  const names = decisionNames()
  const box = names.length ? anchorsBBox(names) : null
  if (box && t.auto) focusRect(box, 140, true)
  else if (t.zoom <= 1.001) setView(FIT, true)
  else if (t.auto) focusRect(prev, 0, true)
  else setView({}, false)
}

if (typeof window !== 'undefined') (window as unknown as Record<string, unknown>).__table = { focusRect, fitAll, tableView, zoomAt }

export function Table() {
  const vp = useRef<HTMLDivElement>(null)
  const v = useStore(tableView, (x) => x)
  useAutoFocus()
  const hasFocus = useStore(ui, (x) => !!(x.boardTargets.focus?.length || (x.boardTargets.anchors && Object.keys(x.boardTargets.anchors).length)))

  // The camera works on the part of the viewport the dock leaves free (its top-left corner): vw / vh are the viewport minus dockPads(), so
  // focusRect / fitAll from anywhere (decision views, the Guide) frame inside what you can see. The board image itself still spans the viewport.
  const measureRef = useRef<() => void>(() => {})
  useLayoutEffect(() => {
    const el = vp.current
    if (!el) return
    const measure = () => {
      const r = el.getBoundingClientRect()
      if (r.width <= 0) return
      const f = freeArea(r.width, r.height)
      tableView.set({ vw: f.vw, vh: f.vh })
    }
    measureRef.current = measure
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const padKey = useStore(dock, (d) => { const p = dockPads(d); return `${p.r}|${p.b}` })
  const firstPad = useRef(true)
  useEffect(() => {
    if (firstPad.current) { firstPad.current = false; return } // the first measure already used the dock's pads
    const prev = visibleRect(tableView.get())
    measureRef.current()
    reframe(prev)
  }, [padKey])
  // programmed camera moves (a decision, Fit, Follow, +/-, the dock) tween on the compositor (camera_tween.ts); a drag / wheel / pinch interrupts the tween and never lags
  const stage = useRef<HTMLDivElement>(null)
  useCameraTween(stage, v)
  const takeCamera = () => stopCamera(stage.current, tableView.get())

  // pointer: one finger / mouse drags, two fingers pinch; a click that did not move still reaches the pieces under it
  const ptrs = useRef(new Map<number, { x: number; y: number }>())
  const drag = useRef({ moved: false, d0: 0, z0: 1 })
  const onDown = (e: PointerEvent) => {
    takeCamera()
    ptrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    drag.current.moved = false
    if (ptrs.current.size === 2) {
      const [a, b] = [...ptrs.current.values()]
      drag.current.d0 = Math.hypot(a!.x - b!.x, a!.y - b!.y)
      drag.current.z0 = tableView.get().zoom
    }
  }
  const onMove = (e: PointerEvent) => {
    const p = ptrs.current.get(e.pointerId)
    if (!p) return
    const dx = e.clientX - p.x
    const dy = e.clientY - p.y
    if (ptrs.current.size === 1) {
      if (!drag.current.moved && Math.hypot(dx, dy) < 5) return
      if (!drag.current.moved) { drag.current.moved = true; vp.current?.setPointerCapture(e.pointerId) }
      if (tableView.get().zoom <= 1.001) { p.x = e.clientX; p.y = e.clientY; return }
      panBy(dx, dy)
    } else if (ptrs.current.size === 2) {
      drag.current.moved = true
      p.x = e.clientX; p.y = e.clientY
      const [a, b] = [...ptrs.current.values()]
      const d = Math.hypot(a!.x - b!.x, a!.y - b!.y)
      const r = vp.current!.getBoundingClientRect()
      const f = (drag.current.z0 * d) / Math.max(1, drag.current.d0) / tableView.get().zoom
      zoomAt(f, (a!.x + b!.x) / 2 - r.left, (a!.y + b!.y) / 2 - r.top)
      return
    }
    p.x = e.clientX; p.y = e.clientY
  }
  const onUp = (e: PointerEvent) => { ptrs.current.delete(e.pointerId) }
  const onWheel = (e: WheelEvent) => {
    if (e.ctrlKey || e.metaKey || tableView.get().zoom > 1.001) takeCamera()
    const t = tableView.get()
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault()
      const r = vp.current!.getBoundingClientRect()
      zoomAt(Math.exp(-e.deltaY * 0.01), e.clientX - r.left, e.clientY - r.top)
    } else if (t.zoom > 1.001) {
      e.preventDefault()
      panBy(-e.deltaX, -e.deltaY)
    }
  }
  useEffect(() => {
    const el = vp.current
    if (!el) return
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])
  const onClickCapture = (e: MouseEvent) => { if (drag.current.moved) { e.stopPropagation(); e.preventDefault(); drag.current.moved = false } }

  const k = scaleOf(v)
  const pads = dockPads()
  const stageStyle = { transform: `translate(${v.vw / 2 - v.cx * k}px, ${v.vh / 2 - v.cy * k}px) scale(${k})` }
  const img = v.vw > 1700 || k > 0.62 ? TABLE_IMG : TABLE_IMG_SMALL
  return (
    <section class="table" aria-label="The game board" style={{ '--pad-r': `${pads.r}px`, '--pad-b': `${pads.b}px` }}>
      <div class="table-vp" ref={vp} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onClickCapture={onClickCapture}>
        <div class="table-stage" ref={stage} style={{ width: `${BOARD_W}px`, height: `${BOARD_H}px`, ...stageStyle }}>
          <img class="table-img" src={img.src} width={BOARD_W} height={BOARD_H} alt="The John Company game board" draggable={false} decoding="async" style={{ backgroundImage: `url(${TABLE_IMG_SMALL.src})`, backgroundSize: '100% 100%' }} />
          {LAYERS.map(({ id, C }) => <C key={id} />)}
          <Hotspots />
        </div>
        <div class="table-cam" role="group" aria-label="Camera">
          <button type="button" onClick={fitAll} title="Show the whole board" aria-label="Show the whole board">Fit</button>
          <button type="button" onClick={followDecision} disabled={!hasFocus} title="Zoom to what the decision is about">Follow decision</button>
        </div>
        <div class="table-ctl" role="group" aria-label="Board zoom">
          <button type="button" aria-label="Zoom in" onClick={() => zoomAt(1.5, v.vw / 2, v.vh / 2, true)}>+</button>
          <button type="button" aria-label="Zoom out" onClick={() => zoomAt(1 / 1.5, v.vw / 2, v.vh / 2, true)}>−</button>
        </div>
      </div>
    </section>
  )
}
