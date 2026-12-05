// The decision's board targets that name TABLE ANCHORS (ui.boardTargets.anchors: anchor name -> option index). Each becomes a ring on the printed board you click.
import { BOARD_H, BOARD_W, allAnchors } from '../../boardLayout.js'
import { useStore } from '../../lib/store.js'
import { useTable, At } from './kit.js'
import { armyPlacement } from './layers/armies_slots.js'
import { LABEL_PX, placeLabels, type HotItem } from './layers/hot_labels.js'
import { scaleOf, tableView } from './view.js'

/** pieces that stand close together on a tray / row / grid: a smaller ring so neighbours stay separate */
const SMALL = /\.(ships|ready|exhausted|slots|officersInTraining)\./
/** the unbought alliances: tokens ~25pt apart on the hexagon, so the smallest ring */
const ALLIANCE = /^armies\.(bombay|madras|bengal)\.alliances\./
let cache: Map<string, { x: number; y: number; w: number; h: number }> | null = null
const anchorByName = (n: string) => {
  if (!cache) { cache = new Map(); for (const a of allAnchors()) cache.set(a.name, a.kind === 'rect' ? a : { ...a, w: 0, h: 0 }) }
  return cache.get(n)
}

export function Hotspots() {
  const t = useTable()
  // CSS px per board point (rounded so a zoom animation does not re-render on every sub-pixel step)
  const k = useStore(tableView, (v) => Math.round(scaleOf(v) * 400) / 400)
  // the camera window in stage px, rounded to 8 px so a pan does not re-render on every pixel
  const win = useStore(tableView, (v) => { const q = scaleOf(v); return `${Math.round((v.cx * q - v.vw / 2) / 8) * 8},${Math.round((v.cy * q - v.vh / 2) / 8) * 8},${Math.round(v.vw / 8) * 8},${Math.round(v.vh / 8) * 8}` })
  if (!t || !t.targets.anchors) return null
  const labels = t.targets.anchorLabels ?? {}
  const entries = Object.entries(t.targets.anchors)
  const rows = entries.flatMap(([name, idx]) => {
    const a = anchorByName(name)
    if (!a) return []
    const isRect = a.w > 0 && a.h > 0
    let c: [number, number] = [a.x + a.w / 2, a.y + a.h / 2]
    // an unbought alliance stands where the Armies layer lays it on the hexagon (a triangle / pair), not on its printed slot point
    const isAlliance = ALLIANCE.test(name)
    if (isAlliance) { const it = armyPlacement(t.s, name.split('.')[1] as 'bombay').items.find((x) => x.anchor === name); if (it) c = [it.p[0], it.p[1]] }
    const size = isRect ? null : isAlliance ? 'xs' : SMALL.test(name) ? 'sm' : 'dot'
    const r = size === 'xs' ? 13 : size === 'sm' ? 20 : 29
    return [{ name, idx, a, isRect, c, size, r, label: labels[name] as string | undefined }]
  })
  const items: HotItem[] = rows.map((q) => ({ id: q.name, cx: q.c[0], cy: q.c[1], w: q.isRect ? q.a.w : 0, h: q.isRect ? q.a.h : 0, r: q.r, text: q.label ?? '' }))
  const [wx, wy, ww, wh] = win.split(',').map(Number) as [number, number, number, number]
  const side = placeLabels(items, k, { w: BOARD_W, h: BOARD_H }, 2200, { x0: wx, y0: wy, x1: wx + ww, y1: wy + wh })
  // labels stay ~LABEL_PX on screen at any zoom; the ring stroke too (but never thinner than the printed 3 pt)
  const fs = LABEL_PX / k
  const bw = Math.max(3, 2.2 / k)
  return (
    <>
      {rows.map((q) => {
        const sd = side.get(q.name) ?? 'hidden'
        return (
          <At key={q.name} p={q.c} z={900} class="t-hot-at">
            <button type="button" class={`t-hot ${q.isRect ? 'rect' : 'dot'}${q.size === 'xs' ? ' xs' : q.size === 'sm' ? ' sm' : ''}`}
              style={{ ...(q.isRect ? { width: `${q.a.w}px`, height: `${q.a.h}px` } : null), borderWidth: `${bw}px` }}
              aria-label={q.label ?? 'Choose here'} title={q.label ?? undefined} onClick={() => { if (t.targets.anchorActions?.[q.name]?.() !== true) t.choose(q.idx) }}>
              {q.label ? <span class={`t-hot-label at-${sd}`} style={{ fontSize: `${fs}px` }}>{q.label}</span> : null}
            </button>
          </At>
        )
      })}
    </>
  )
}
