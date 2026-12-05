// Table building blocks: everything on the table is positioned in BOARD POINTS (the 2353 x 1191 coordinate system of boardLayout.ts)
// inside the stage, which the camera scales. Pieces glide / fade in / hop along a track by themselves (Web Animations, see MotionProps and NOTES/table_motion.md).
import type { ComponentChildren, JSX } from 'preact'
import { useLayoutEffect, useRef } from 'preact/hooks'
import type { GameState } from '../../../../engine/src/types.js'
import type { Pt, Rect } from '../../boardLayout.js'
import { useStore } from '../../lib/store.js'
import { act, session } from '../../session.js'
import { ui, type BoardTargets } from '../../ui.js'
import { cinema, viewOf } from './cinema/cinema_state.js'
import { cancelExit, canAnimate, pieceLeaving, pieceMounted, pieceUnmounted, playExit, playMove, type ExitSpec } from './motion.js'
import '../../styles/table.css'
import '../../styles/table_motion.css'

/** The game as the table should draw it right now: the cinema's snapshot of the beat being shown while it plays (cinema/cinema_state.ts), else the live state. Every layer that draws the board reads this. */
export function useGameView(): GameState | null {
  const live = useStore(session, (x) => x.state)
  const snap = useStore(cinema, viewOf)
  return snap ?? live
}
const NO_OPTIONS: ReturnType<typeof session.get>['options'] = []
const NO_TARGETS: BoardTargets = {}
/** Reactive view of the game for a layer: state, the pending decision's options and the board targets. While the cinema plays the state is the beat's snapshot and nothing is clickable (the decision waits). */
export function useTable(): { s: GameState; options: ReturnType<typeof session.get>['options']; targets: BoardTargets; choose: (idx: number | undefined) => boolean } | null {
  const live = useStore(session, (x) => x.state)
  const snap = useStore(cinema, viewOf)
  const liveOptions = useStore(session, (x) => x.options)
  const liveTargets = useStore(ui, (x) => x.boardTargets)
  const s = snap ?? live
  if (!s) return null
  if (snap) return { s, options: NO_OPTIONS, targets: NO_TARGETS, choose: () => false }
  return { s, options: liveOptions, targets: liveTargets, choose: (idx) => (idx !== undefined && liveOptions[idx] ? act(liveOptions[idx]!) : false) }
}

/** Dev handle for scripted visual checks (the stores themselves, e.g. `__tbl.session.set({ rev: __tbl.session.get().rev + 1 })` after editing the state in place). */
if (typeof window !== 'undefined') (window as unknown as Record<string, unknown>).__tbl = { session, ui }

/** What a piece may say about how it moves (all optional; kit.At and kit.Box do the rest). See NOTES/table_motion.md. */
export interface MotionProps {
  /** where the piece comes from when it first appears (board points): it travels from there while it fades in (a card from the deck, a coin from the treasury) */
  from?: Pt
  /** waypoints (board points) it passes when its position changes: a pawn hops through the spaces between instead of sliding across the board */
  via?: readonly Pt[]
  /** the physical class of the piece (e.g. `member:2`): a piece that leaves one layer while one of its class appears in another glides across */
  pclass?: string
  /** set by <Presence/> while the piece is leaving */
  exit?: ExitSpec
  /** never animate this piece (it is redrawn constantly, or it is not a piece) */
  still?: boolean
}
/** The motion of one absolutely placed piece: enter (fade / scale in, from `from`), glide when its point changes (FLIP on the compositor, through `via`), exit (Presence). Pieces animate only after the table has settled, at most a handful per commit. */
function useMotion(ref: { current: HTMLElement | null }, at: Pt, m: MotionProps, kind: string): void {
  const cur = useRef({ at, m, kind })
  cur.current = { at, m, kind }
  const last = useRef<Pt | null>(null)
  useLayoutEffect(() => {
    const el = ref.current
    last.current = cur.current.at
    if (!el || cur.current.m.still) return
    pieceMounted(el, cur.current.at, { from: cur.current.m.from, pclass: cur.current.m.pclass, fadeOnly: cur.current.kind.includes('t-hot-at') })
    return () => pieceUnmounted(last.current ?? cur.current.at, cur.current.m.pclass)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useLayoutEffect(() => {
    const el = ref.current
    const prev = last.current
    if (!el || !prev) return
    if (prev[0] === at[0] && prev[1] === at[1]) return
    last.current = at
    if (m.still || m.exit || !canAnimate()) return
    playMove(el, prev, at, m.via)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [at[0], at[1]])
  const leaving = !!m.exit
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    if (m.exit) {
      pieceLeaving(el, cur.current.at, m.pclass)
      playExit(el, cur.current.at, m.exit)
    } else cancelExit(el)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leaving])
}

export interface AtProps extends MotionProps {
  /** centre, board points */
  p: Pt
  z?: number
  class?: string
  title?: string
  style?: JSX.CSSProperties
  /** draws the piece lifted (it is the thing the player is placing) */
  lift?: boolean
  children?: ComponentChildren
}
/** Centre a piece on a board point. Pass a stable `key` per physical piece so it glides instead of re-mounting. */
export function At(p: AtProps) {
  const ref = useRef<HTMLDivElement>(null)
  useMotion(ref, p.p, p, p.class ?? '')
  return (
    <div ref={ref} class={`t-at ${p.lift ? 'lift' : ''} ${p.exit ? 't-exiting' : ''} ${p.class ?? ''}`} title={p.title} style={{ left: `${p.p[0]}px`, top: `${p.p[1]}px`, zIndex: p.z, ...p.style }}>
      {p.children}
    </div>
  )
}
/** Marker read by <Presence/>: only pieces that can play an exit are held while they leave. */
(At as unknown as { presence: boolean }).presence = true

/** A rectangle on the board (top-left origin), e.g. a printed box a stack of pieces sits in. Moves and fades like At. */
export function Box(p: { r: Rect; class?: string; title?: string; z?: number; style?: JSX.CSSProperties; children?: ComponentChildren } & MotionProps) {
  const ref = useRef<HTMLDivElement>(null)
  useMotion(ref, [p.r.x, p.r.y], p, p.class ?? '')
  return (
    <div ref={ref} class={`t-box ${p.exit ? 't-exiting' : ''} ${p.class ?? ''}`} title={p.title} style={{ left: `${p.r.x}px`, top: `${p.r.y}px`, width: `${p.r.w}px`, height: `${p.r.h}px`, zIndex: p.z, ...p.style }}>
      {p.children}
    </div>
  )
}
(Box as unknown as { presence: boolean }).presence = true

/** Small text printed straight on the board (a number under a stack, a count badge): ink on the parchment, no chrome. */
export function Ink(p: { p: Pt; children: ComponentChildren; size?: number; class?: string; title?: string; z?: number } & MotionProps) {
  return <At p={p.p} z={p.z} title={p.title} class={`t-ink ${p.class ?? ''}`} style={{ fontSize: `${p.size ?? 20}px` }} from={p.from} via={p.via} exit={p.exit} still={p.still} pclass={p.pclass}>{p.children}</At>
}
(Ink as unknown as { presence: boolean }).presence = true

/** `n` pieces at one spot: fan them out a little so every one stays visible. Returns offsets in board points. */
export function fan(i: number, n: number, pitch = 10): Pt {
  const o = (i - (n - 1) / 2) * pitch
  return [o, -o * 0.35]
}
