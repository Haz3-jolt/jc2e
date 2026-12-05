// The table camera: which part of the 2353 x 1191 board is visible. zoom 1 = the whole board fits the viewport; centre in board points.
import { BOARD_H, BOARD_W, allAnchors, type Rect } from '../../boardLayout.js'
import { createStore } from '../../lib/store.js'

export interface TableView { cx: number; cy: number; zoom: number }
export const MAX_ZOOM = 6
export const FIT: TableView = { cx: BOARD_W / 2, cy: BOARD_H / 2, zoom: 1 }
/** auto: the camera follows a decision (a hand-placed camera has auto = false). smooth: the change is a programmed move, so the camera tweens to it (camera_tween.ts); a drag / wheel / pinch sets it false and the camera follows the hand with no lag. */
export const tableView = createStore<TableView & { vw: number; vh: number; auto: boolean; smooth: boolean }>({ ...FIT, vw: 1000, vh: 506, auto: true, smooth: false })

export const fitScale = (vw: number, vh: number): number => Math.min(vw / BOARD_W, vh / BOARD_H)
/** CSS px per board point. */
export const scaleOf = (v: { vw: number; vh: number; zoom: number }): number => fitScale(v.vw, v.vh) * v.zoom

/** Keep the centre so the visible window stays inside the board (or centred when the window is larger than the board). */
export function clampView(v: TableView, vw: number, vh: number): TableView {
  const zoom = Math.max(1, Math.min(MAX_ZOOM, v.zoom))
  const k = fitScale(vw, vh) * zoom
  const halfW = vw / k / 2
  const halfH = vh / k / 2
  const cx = halfW >= BOARD_W / 2 ? BOARD_W / 2 : Math.max(halfW, Math.min(BOARD_W - halfW, v.cx))
  const cy = halfH >= BOARD_H / 2 ? BOARD_H / 2 : Math.max(halfH, Math.min(BOARD_H - halfH, v.cy))
  return { cx, cy, zoom }
}
export function setView(v: Partial<TableView>, auto = false, smooth = true): void {
  const t = tableView.get()
  const n = clampView({ cx: v.cx ?? t.cx, cy: v.cy ?? t.cy, zoom: v.zoom ?? t.zoom }, t.vw, t.vh)
  tableView.set({ ...n, auto, smooth })
}
export const fitAll = (): void => setView(FIT, false)

/** Frame a rectangle (board points) with a margin. */
export function focusRect(r: Rect, margin = 90, auto = true): void {
  const t = tableView.get()
  const w = r.w + margin * 2
  const h = r.h + margin * 2
  const k = Math.min(t.vw / w, t.vh / h)
  setView({ cx: r.x + r.w / 2, cy: r.y + r.h / 2, zoom: k / fitScale(t.vw, t.vh) }, auto)
}

/** Zoom by a factor around a point given in viewport pixels (so the point under the cursor stays put). */
export function zoomAt(factor: number, px: number, py: number, smooth = false): void {
  const t = tableView.get()
  const k0 = scaleOf(t)
  const bx = t.cx + (px - t.vw / 2) / k0
  const by = t.cy + (py - t.vh / 2) / k0
  const zoom = Math.max(1, Math.min(MAX_ZOOM, t.zoom * factor))
  const k1 = fitScale(t.vw, t.vh) * zoom
  setView({ cx: bx - (px - t.vw / 2) / k1, cy: by - (py - t.vh / 2) / k1, zoom }, false, smooth)
}
export function panBy(dxPx: number, dyPx: number): void {
  const t = tableView.get()
  const k = scaleOf(t)
  setView({ cx: t.cx - dxPx / k, cy: t.cy - dyPx / k }, false, false)
}

// ── anchors by name ──
let byName: Map<string, { x: number; y: number; w: number; h: number }> | null = null
function anchorMap() {
  if (byName) return byName
  byName = new Map()
  for (const a of allAnchors()) byName.set(a.name, a.kind === 'rect' ? { x: a.x, y: a.y, w: a.w, h: a.h } : { x: a.x, y: a.y, w: 0, h: 0 })
  return byName
}
export const anchorRect = (name: string): Rect | undefined => anchorMap().get(name)
/** Bounding box of every anchor whose name equals or starts with (name + '.') one of `names`. */
export function anchorsBBox(names: readonly string[]): Rect | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const [k, r] of anchorMap()) {
    if (!names.some((n) => k === n || k.startsWith(n + '.'))) continue
    x0 = Math.min(x0, r.x); y0 = Math.min(y0, r.y); x1 = Math.max(x1, r.x + r.w); y1 = Math.max(y1, r.y + r.h)
  }
  return x0 === Infinity ? null : { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
}
