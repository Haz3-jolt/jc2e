// Hotspot label placement (pure). A label is HTML text on the stage, so its size is in board points; the Hotspots layer sets its font size to
// `LABEL_PX / k` so it is about 13.5 CSS px on screen at any camera zoom, and this function chooses on which side of its ring each label goes so that
// no two labels, and no label and another ring, overlap on screen. A label that has no free side is `hidden` (it shows on hover / keyboard focus).
export const LABEL_PX = 13.5
const PAD_X = 8
const PAD_Y = 3
const GAP = 6

export interface HotItem {
  id: string
  /** centre, board points */
  cx: number
  cy: number
  /** rect size in board points; 0 for a round ring */
  w: number
  h: number
  /** radius (board points) of a round ring */
  r: number
  text: string
}
export type LabelSide = 'in' | 'above' | 'below' | 'left' | 'right' | 'hidden'
interface Box { x0: number; y0: number; x1: number; y1: number }

const hit = (a: Box, b: Box): boolean => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1

/** Estimated on-screen size (px) of a label: a proportional sans at LABEL_PX, 0.56 em per character. */
export function labelSize(text: string, px = LABEL_PX): { w: number; h: number } {
  return { w: Math.ceil(text.length * px * 0.56) + 2 * PAD_X, h: Math.ceil(px * 1.2) + 2 * PAD_Y }
}

/** `k` = CSS px per board point, `bounds` = the board in board points (labels stay on it), `win` = the part of the board the camera shows, in stage px (k * board points): labels prefer to be fully inside it. */
export function placeLabels(items: readonly HotItem[], k: number, bounds: { w: number; h: number }, preferLeftFrom = Infinity, win?: { x0: number; y0: number; x1: number; y1: number }): Map<string, LabelSide> {
  const out = new Map<string, LabelSide>()
  const shape = (it: HotItem): Box => {
    const hw = (it.w > 0 ? it.w / 2 : it.r) * k
    const hh = (it.h > 0 ? it.h / 2 : it.r) * k
    return { x0: it.cx * k - hw, y0: it.cy * k - hh, x1: it.cx * k + hw, y1: it.cy * k + hh }
  }
  const shapes = items.map(shape)
  const placed: Box[] = []
  const W = bounds.w * k
  const H = bounds.h * k
  items.forEach((it, i) => {
    if (!it.text) { out.set(it.id, 'hidden'); return }
    const s = shapes[i]!
    const { w, h } = labelSize(it.text)
    const cx = (s.x0 + s.x1) / 2
    const cy = (s.y0 + s.y1) / 2
    const cand: [LabelSide, Box][] = []
    // a big ring (a printed box) holds its label inside, where it covers nothing else
    if (it.w > 0 && s.x1 - s.x0 >= w + 10 && s.y1 - s.y0 >= h + 10) cand.push(['in', { x0: cx - w / 2, y0: cy - h / 2, x1: cx + w / 2, y1: cy + h / 2 }])
    const above: [LabelSide, Box] = ['above', { x0: cx - w / 2, y0: s.y0 - GAP - h, x1: cx + w / 2, y1: s.y0 - GAP }]
    const below: [LabelSide, Box] = ['below', { x0: cx - w / 2, y0: s.y1 + GAP, x1: cx + w / 2, y1: s.y1 + GAP + h }]
    const right: [LabelSide, Box] = ['right', { x0: s.x1 + GAP, y0: cy - h / 2, x1: s.x1 + GAP + w, y1: cy + h / 2 }]
    const left: [LabelSide, Box] = ['left', { x0: s.x0 - GAP - w, y0: cy - h / 2, x1: s.x0 - GAP, y1: cy + h / 2 }]
    if (it.cx >= preferLeftFrom) cand.push(left, above, below, right)
    else cand.push(above, below, right, left)
    const free = (b: Box): boolean => b.x0 >= 0 && b.y0 >= 0 && b.x1 <= W && b.y1 <= H && !placed.some((p) => hit(p, b)) && !shapes.some((o, j) => j !== i && hit(o, b))
    // prefer a side whose label is fully inside the visible window (the camera), else any free side on the board
    const inWin = (b: Box): boolean => !win || (b.x0 >= win.x0 + 4 && b.x1 <= win.x1 - 4 && b.y0 >= win.y0 + 4 && b.y1 <= win.y1 - 4)
    const pick = cand.find(([, b]) => free(b) && inWin(b)) ?? cand.find(([, b]) => free(b))
    if (pick) { out.set(it.id, pick[0]); placed.push(pick[1]) } else out.set(it.id, 'hidden')
  })
  return out
}
