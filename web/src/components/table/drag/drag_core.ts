// The pointer machinery of DragKit: one pointerdown listener on the window (capture) picks up whatever `[data-drag-src]` piece lies under the pointer, a ghost copy
// follows the pointer (position:fixed, only its transform changes: no Preact render while it moves), the zones the piece may go to (`[data-drop]`) are highlighted by an
// attribute and the nearest one under the pointer is "over". Release over a zone = its `drop`; anywhere else = the ghost flies back and the piece shakes.
//
// Why a window listener and a geometry hit test instead of handlers on the pieces: the pieces are other layers' elements (a halo over a pawn, a piece on the mat, a chip in the
// strip), the rings of the decision's hotspots lie ABOVE them (z 900) and the hotspots still have to receive their click. A press that never moves past the threshold is left
// alone (no preventDefault): it is a click and reaches the piece / ring under the pointer as before. Only once the pointer has moved is it a drag: the click that follows is
// swallowed. The press itself is not given to the camera (Table.tsx pans on pointerdown), so dragging a piece never pans the board; dragging anywhere else still does.
import { createElement, render } from 'preact'
import { createStore } from '../../../lib/store.js'
import { scaleOf, tableView } from '../view.js'
import { DragGhost } from './DragGhost.js'
import { NO_PLAN, type DragPiece, type DragPlan, type DropZone } from './drag_types.js'

export const dragStore = createStore<{ plan: DragPlan; active: DragPiece | null }>({ plan: NO_PLAN, active: null })
const registry = new Map<string, DragPiece>()
/** Publish what can be picked up now (the stage's DragLayer calls this when the plan changes). */
export function setDragPlan(plan: DragPlan): void {
  registry.clear()
  for (const b of plan.board) registry.set(b.piece.id, b.piece)
  if (plan.family) registry.set(plan.family.id, plan.family)
  if (plan.bead) registry.set(plan.bead.id, plan.bead)
  dragStore.set({ plan })
}

/** the pointer must travel this far (CSS px) before a press becomes a drag (so a click, or a shaky tap, stays a click) */
export const DRAG_THRESHOLD = { mouse: 6, touch: 9 }
/** how long a press on a coin pile is held before it carries the whole pile (ms) */
export const HOLD_MS = 550
/** a drop zone also takes a pointer this close to its edge (CSS px) */
export const DROP_SLOP = 10

export interface Box { left: number; top: number; width: number; height: number }
export interface Candidate { name: string; box: Box }
/** The zone the pointer is on: the candidate whose box (grown by `slop`) holds the point, the one whose centre is nearest (relative to its size) when several do. Pure. */
export function hitZone(x: number, y: number, cands: readonly Candidate[], slop = DROP_SLOP): string | null {
  let best: string | null = null
  let bestD = Infinity
  for (const c of cands) {
    const b = c.box
    if (b.width < 2 || b.height < 2) continue
    if (x < b.left - slop || x > b.left + b.width + slop || y < b.top - slop || y > b.top + b.height + slop) continue
    const d = Math.hypot(x - (b.left + b.width / 2), y - (b.top + b.height / 2)) / Math.max(b.width, b.height)
    if (d < bestD) { bestD = d; best = c.name }
  }
  return best
}

/** the ghost's on-screen size: board pieces scale with the camera but stay easy to hold */
export const ghostPx = (art: number, onBoard: boolean | undefined, k: number): number => Math.max(32, Math.min(60, Math.round(art * (onBoard ? k : 1))))
const reduced = (): boolean => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches

interface Cur {
  id: number
  piece: DragPiece
  el: HTMLElement
  touch: boolean
  x0: number; y0: number; x: number; y: number
  started: boolean
  held: boolean
  shift: boolean
  holdT: ReturnType<typeof setTimeout> | undefined
  ghost: HTMLElement | null
  over: string | null
  /** the boxes of the zones that lie on the raised mat, measured at pick-up (the mat is faded out while the piece is carried over the board: see `matAway`) */
  matBoxes: Box[]
  hasBoard: boolean
  away: boolean
}
let cur: Cur | null = null

const rectBox = (r: DOMRect): Box => ({ left: r.left, top: r.top, width: r.width, height: r.height })
/** the piece under the pointer: the smallest `[data-drag-src]` element holding the point */
function sourceAt(x: number, y: number, touch: boolean): { el: HTMLElement; piece: DragPiece } | null {
  const pad = touch ? 10 : 3
  let best: { el: HTMLElement; piece: DragPiece; a: number } | null = null
  for (const el of document.querySelectorAll<HTMLElement>('[data-drag-src]')) {
    const piece = registry.get(el.getAttribute('data-drag-src') ?? '')
    if (!piece) continue
    const r = el.getBoundingClientRect()
    if (r.width < 2 || r.height < 2 || x < r.left - pad || x > r.right + pad || y < r.top - pad || y > r.bottom + pad) continue
    const a = r.width * r.height
    if (!best || a < best.a) best = { el, piece, a }
  }
  return best
}
const zoneEls = (piece: DragPiece): { el: HTMLElement; zone: DropZone }[] => {
  const byName = new Map(piece.zones.map((z) => [z.name, z]))
  const out: { el: HTMLElement; zone: DropZone }[] = []
  for (const el of document.querySelectorAll<HTMLElement>('[data-drop]')) {
    const z = byName.get(el.getAttribute('data-drop') ?? '')
    if (z) out.push({ el, zone: z })
  }
  return out
}

const carriesAll = (c: Cur): boolean => !!c.piece.coins && (c.held || c.shift)
function paintGhost(c: Cur): void {
  if (!c.ghost) return
  const art = c.piece.art
  const px = ghostPx(art.size, c.piece.onBoard, scaleOf(tableView.get()))
  render(createElement(DragGhost, { art, px, label: c.piece.coins ? `£${carriesAll(c) ? c.piece.coins.all : c.piece.coins.one}` : undefined }), c.ghost)
}
const place = (c: Cur): string => `translate3d(${c.x}px, ${c.y}px, 0) translate(-50%, -50%)`
/** The raised mat lies over the lower half of the board, where the Presidency boxes and the Stock Exchange are. A family piece that can go to the mat's roundels AND to the board keeps the mat
 *  up only while it is near a roundel; a piece that can only go to the board makes the mat fade out as soon as it is picked up. */
const MAT_NEAR = 70
function matAway(c: Cur): void {
  if (!c.hasBoard) return
  const near = c.matBoxes.some((b) => c.x > b.left - MAT_NEAR && c.x < b.left + b.width + MAT_NEAR && c.y > b.top - MAT_NEAR && c.y < b.top + b.height + MAT_NEAR)
  const away = !near
  if (away === c.away) return
  c.away = away
  if (away) document.body.setAttribute('data-dg-mat', 'away')
  else document.body.removeAttribute('data-dg-mat')
}
function track(c: Cur): void {
  matAway(c)
  if (c.ghost) c.ghost.style.transform = `${place(c)} rotate(-5deg) scale(1.12)`
  const els = zoneEls(c.piece)
  const hit = hitZone(c.x, c.y, els.map(({ el, zone }) => ({ name: zone.name, box: rectBox(el.getBoundingClientRect()) })))
  c.over = hit
  for (const { el, zone } of els) {
    const v = zone.name === hit ? 'over' : 'ok'
    if (el.getAttribute('data-dg') !== v) el.setAttribute('data-dg', v)
  }
}

function begin(c: Cur): void {
  c.started = true
  clearTimeout(c.holdT)
  document.body.classList.add('dg-dragging')
  document.body.setAttribute('data-dg-kind', c.piece.kind)
  c.el.setAttribute('data-dg-lifted', '1')
  c.hasBoard = c.piece.zones.some((z) => z.rect)
  c.matBoxes = zoneEls(c.piece).filter((z) => !z.zone.rect).map(({ el }) => rectBox(el.getBoundingClientRect()))
  const g = document.createElement('div')
  g.className = 'dg-ghost'
  g.setAttribute('aria-hidden', 'true')
  document.body.appendChild(g)
  c.ghost = g
  paintGhost(c)
  dragStore.set({ active: c.piece })
}

function end(c: Cur): void {
  clearTimeout(c.holdT)
  window.removeEventListener('pointermove', onMove, true)
  window.removeEventListener('pointerup', onUp, true)
  window.removeEventListener('pointercancel', onCancel, true)
  window.removeEventListener('keydown', onKey, true)
  window.removeEventListener('keyup', onKey, true)
  c.el.removeAttribute('data-dg-held')
  c.el.removeAttribute('data-dg-lifted')
  document.body.classList.remove('dg-dragging')
  document.body.removeAttribute('data-dg-kind')
  document.body.removeAttribute('data-dg-mat')
  for (const el of document.querySelectorAll('[data-dg]')) el.removeAttribute('data-dg')
  if (cur === c) cur = null
  if (c.started) dragStore.set({ active: null })
}
/** the click that follows a real drag (pointerup over the piece) must not open the ship card / press the ring under it */
function swallowClick(): void {
  const stop = (e: Event) => { e.stopPropagation(); e.preventDefault() }
  window.addEventListener('click', stop, true)
  setTimeout(() => window.removeEventListener('click', stop, true), 120)
}
function fly(ghost: HTMLElement, from: string, to: string, ms: number, fade: boolean): void {
  const gone = () => ghost.remove()
  if (reduced() || typeof ghost.animate !== 'function') return gone()
  const a = ghost.animate([{ transform: from, opacity: 1 }, { transform: to, opacity: fade ? 0 : 1 }], { duration: ms, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'forwards' })
  a.onfinish = gone
  setTimeout(gone, ms + 200) // (a hidden tab never finishes an animation)
}
function snapBack(c: Cur, from: { x: number; y: number }, shake: boolean): void {
  const el = c.el
  const g = c.ghost
  if (g) {
    const r = el.isConnected ? el.getBoundingClientRect() : null
    const to = r && r.width ? `translate3d(${r.left + r.width / 2}px, ${r.top + r.height / 2}px, 0) translate(-50%, -50%)` : `translate3d(${from.x}px, ${from.y}px, 0) translate(-50%, -50%)`
    fly(g, `translate3d(${from.x}px, ${from.y}px, 0) translate(-50%, -50%) rotate(-5deg) scale(1.12)`, to, 190, !r)
  }
  if (shake && !reduced()) {
    el.setAttribute('data-dg-shake', '1')
    setTimeout(() => el.removeAttribute('data-dg-shake'), 420)
  }
}

function onMove(e: PointerEvent): void {
  const c = cur
  if (!c || e.pointerId !== c.id) return
  // the button was let go where no pointerup reached us (outside the window, over a frame): the drag is over, the piece goes back
  if (e.pointerType === 'mouse' && e.buttons === 0) return onCancel(e)
  c.x = e.clientX; c.y = e.clientY
  if (!c.started) {
    if (Math.hypot(c.x - c.x0, c.y - c.y0) < (c.touch ? DRAG_THRESHOLD.touch : DRAG_THRESHOLD.mouse)) return
    c.shift = e.shiftKey
    begin(c)
  } else if (c.shift !== e.shiftKey) {
    c.shift = e.shiftKey
    paintGhost(c)
  }
  track(c)
}
function onUp(e: PointerEvent): void {
  const c = cur
  if (!c || e.pointerId !== c.id) return
  if (!c.started) return end(c) // a click: nobody stopped it
  c.x = e.clientX; c.y = e.clientY
  track(c)
  const zone = c.over ? c.piece.zones.find((z) => z.name === c.over) : undefined
  const all = carriesAll(c)
  const at = { x: c.x, y: c.y }
  const targetEl = zone ? zoneEls(c.piece).find((x) => x.zone === zone)?.el : undefined
  const tr = targetEl?.getBoundingClientRect()
  end(c)
  swallowClick()
  let ok = false
  if (zone) { try { ok = zone.drop({ all }) } catch { ok = false } }
  if (ok && c.ghost) {
    const to = tr ? `translate3d(${tr.left + tr.width / 2}px, ${tr.top + tr.height / 2}px, 0) translate(-50%, -50%) scale(.6)` : `${place(c)} scale(.6)`
    fly(c.ghost, `${place(c)} rotate(-5deg) scale(1.12)`, to, 150, true)
  } else snapBack(c, at, true)
}
function onCancel(e: PointerEvent): void {
  const c = cur
  if (!c || e.pointerId !== c.id) return
  const at = { x: c.x, y: c.y }
  const started = c.started
  end(c)
  if (started) snapBack(c, at, false)
}
function onKey(e: KeyboardEvent): void {
  const c = cur
  if (!c) return
  if (e.key === 'Escape' && c.started) {
    e.preventDefault(); e.stopPropagation()
    const at = { x: c.x, y: c.y }
    end(c)
    snapBack(c, at, false)
    swallowClick()
  } else if (e.key === 'Shift' && c.started && c.shift !== (e.type === 'keydown')) {
    c.shift = e.type === 'keydown'
    paintGhost(c)
  }
}
function onDown(e: PointerEvent): void {
  if (cur || !e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return
  const touch = e.pointerType === 'touch' || e.pointerType === 'pen'
  const hit = sourceAt(e.clientX, e.clientY, touch)
  if (!hit) return
  e.stopPropagation() // the camera pans on pointerdown (Table.tsx): a press on a piece is not a pan
  const c: Cur = { id: e.pointerId, piece: hit.piece, el: hit.el, touch, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, started: false, held: false, shift: e.shiftKey, holdT: undefined, ghost: null, over: null, matBoxes: [], hasBoard: false, away: false }
  cur = c
  if (c.piece.coins) c.holdT = setTimeout(() => { if (cur === c && !c.started) { c.held = true; c.el.setAttribute('data-dg-held', '1') } }, HOLD_MS)
  window.addEventListener('pointermove', onMove, true)
  window.addEventListener('pointerup', onUp, true)
  window.addEventListener('pointercancel', onCancel, true)
  window.addEventListener('keydown', onKey, true)
  window.addEventListener('keyup', onKey, true)
}

/** Listen for picks (the stage's DragLayer calls this once while it is mounted). */
export function installDrag(): () => void {
  window.addEventListener('pointerdown', onDown, true)
  return () => {
    window.removeEventListener('pointerdown', onDown, true)
    if (cur) { const c = cur; end(c); c.ghost?.remove() }
  }
}

/** Dev / tests: a drag in progress (null when idle). */
export const dragging = (): DragPiece | null => (cur?.started ? cur.piece : null)
