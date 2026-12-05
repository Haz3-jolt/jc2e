// The log drawer (wide screens: a right-hand panel, hidden by default; narrow: the bottom sheet, which still carries the decision) and the board note
// (FrontDecision.tsx: a decision answered on the board, held at the right edge): their state and how much of the table they cover.
// The table camera works on the part of the table the dock leaves free: Table.tsx measures its viewport minus `dockPads()`, so every caller of
// focusRect / fitAll (the Guide, decision views, the layers) frames inside the visible area without knowing the dock exists.
import { createStore } from '../../lib/store.js'

/** `open`: the panel is out (wide screens). `min`: only a slim handle on the right edge. */
export type DockMode = 'open' | 'min'
/** Bottom sheet (narrow screens): just the headline, half the screen, or nearly all of it. */
export type SheetSize = 'peek' | 'half' | 'full'

export interface DockState {
  /** TableShell is mounted: until then (any other user of <Table/>) nothing is covered. */
  active: boolean
  mode: DockMode
  sheet: SheetSize
  /** the screen is narrow: the dock is a bottom sheet instead of a right-hand panel */
  narrow: boolean
  /** live sheet height while a finger drags it (null otherwise) */
  dragH: number | null
  /** window inner height, for the sheet sizes */
  winH: number
  /** wide screens: the panel folds itself while only bots are deciding (the board then shows everything the others do) and opens again for your decisions; off once you open it yourself during a bots' turn */
  autoFold: boolean
  /** the panel is folded because of autoFold (not by you): it opens by itself at your next decision */
  autoFolded: boolean
  /** wide screens: a decision answered on the board is shown in the board note at the right edge (FrontDecision.tsx); the camera frames beside it */
  front: 'none' | 'board'
}

export const NARROW_MAX = 900
/** the panel width as the stylesheet sets it: clamp(320px, 26vw, 420px) above 1200 px, 320 px between 901 and 1200. */
export const panelWidth = (winW: number): number => (winW > 1200 ? Math.max(340, Math.min(420, Math.round(winW * 0.26))) : 320)
export const HANDLE_W = 40
/** the board note's width (styles/front_decision.css .fd-board .fd-sheet) */
export const NOTE_W = 380
/** the height of the bottom strip (Z2: the family strip); styles/table_hud.css --mini-h is the same number */
export const MINI_H = 48
export const SHEET_PEEK = 96
const EDGE = 12

// v2: the panel is only the log now, and hidden until you open it (owner, round 7)
const KEY = 'jc2e.dock.v2'
function load(): DockMode {
  try {
    return localStorage.getItem(KEY) === 'open' ? 'open' : 'min'
  } catch {
    return 'min'
  }
}

const win = (): { w: number; h: number } => (typeof window === 'undefined' ? { w: 1500, h: 900 } : { w: window.innerWidth, h: window.innerHeight })

export const dock = createStore<DockState>({
  active: false, mode: load(), sheet: 'half', narrow: typeof window !== 'undefined' && window.innerWidth <= NARROW_MAX, dragH: null, winH: win().h, autoFold: true, autoFolded: false, front: 'none',
})

/** You opened or collapsed the panel. Opening it while the bots play keeps it open (autoFold off); collapsing it is yours to undo. */
export function setDockMode(mode: DockMode, pending = true): void {
  dock.set(mode === 'open' && !pending ? { mode, autoFolded: false, autoFold: false } : { mode, autoFolded: false })
  try {
    localStorage.setItem(KEY, mode)
  } catch {
    /* not remembered */
  }
}
export const setSheet = (sheet: SheetSize): void => dock.set({ sheet, dragH: null })

/** Sheet height in px for a size. */
export function sheetHeight(size: SheetSize, winH: number): number {
  if (size === 'peek') return SHEET_PEEK
  if (size === 'half') return Math.max(SHEET_PEEK + 80, Math.round(winH * 0.46))
  return Math.max(SHEET_PEEK + 80, winH - 100) // (100 = the 44 px bar + the 46 px chip strip under it + a gap: the full sheet stops below them)
}
/** The nearest sheet size for a dragged height (a fast flick is the caller's job). */
export function nearestSheet(h: number, winH: number): SheetSize {
  const sizes: SheetSize[] = ['peek', 'half', 'full']
  return sizes.reduce((best, s) => (Math.abs(sheetHeight(s, winH) - h) < Math.abs(sheetHeight(best, winH) - h) ? s : best), 'half' as SheetSize)
}

/** Pixels of the table viewport (right, bottom) the dock and the mini-bar cover. */
export function dockPads(d: DockState = dock.get()): { r: number; b: number } {
  if (!d.active) return { r: 0, b: 0 }
  if (d.narrow) return { r: 0, b: sheetHeight(d.sheet === 'full' ? 'half' : d.sheet, d.winH) + 8 }
  const log = d.mode === 'open' ? panelWidth(win().w) + EDGE : HANDLE_W + 4
  const note = d.front === 'board' ? HANDLE_W + 4 + NOTE_W + EDGE : 0
  return { r: Math.max(log, note) + 4, b: MINI_H }
}

/** What the dock does by itself when the decision changes: `human` = a human decision is now pending. Wide screens only; narrow ones keep the sheet where you left it (Dock.tsx opens it for a decision that is answered on the panel). */
export function foldPlan(d: DockState, human: boolean, over: boolean): Partial<DockState> | null {
  // wide screens: the panel is only the log, hidden by default; decisions come to the front (FrontDecision.tsx), so it never opens or folds by itself
  void d; void human; void over
  return null
}

/** The part of a viewport of (w, h) px that the dock leaves free: what the camera frames inside. */
export function freeArea(w: number, h: number, pads: { r: number; b: number } = dockPads()): { vw: number; vh: number } {
  return { vw: Math.max(200, w - pads.r), vh: Math.max(120, h - pads.b) }
}

if (typeof window !== 'undefined') {
  let t: ReturnType<typeof setTimeout> | undefined
  window.addEventListener('resize', () => {
    clearTimeout(t)
    t = setTimeout(() => {
      const w = window.innerWidth
      dock.set({ narrow: w <= NARROW_MAX, winH: window.innerHeight })
    }, 60)
  })
}
