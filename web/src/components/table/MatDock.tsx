// The player-mat dock. Collapsed it is only a slim strip of family chips along the bottom edge of the window (the mini-bar's chips); hovering a chip
// pulls that family's MAT up over the map, clicking pins it (close button, Escape, or click another chip to switch). The mat is the real printed family
// board / firm charter with the family's pieces laid on it (mat_layout.ts / mat_pieces.tsx). When the open decision names things on the mat
// (ui.boardTargets.anchors 'mat.<slot>') the dock raises the decider's mat by itself and lowers it afterwards unless it is pinned.
// Mats are rendered only while raised.
import type { ComponentChildren } from 'preact'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import type { GameState, OfficeId, PlayerId } from '../../../../engine/src/types.js'
import { assignFamilies, familyUrl } from '../../lib/families.js'
import { officeName, playerName } from '../../lib/format.js'
import { useStore } from '../../lib/store.js'
import { canSeePrivate, isHumanSeat, session } from '../../session.js'
import { closeModal, ui } from '../../ui.js'
import { CardThumb, LANDSCAPE_K } from '../CardParts.js'
import { cardViewerIsOpen } from '../CardViewer.js'
import { FamilyPiece } from '../TablePieces.js'
import { isLandscape } from '../../lib/cardfaces.js'
import { cinema, viewOf } from './cinema/cinema_state.js'
import { dock, dockPads, MINI_H, panelWidth } from './dock_state.js'
import { isMatAnchor, matFrame, planMat, type MatFace, type MatMode } from './mat_layout.js'
import { MatCanvas, matPeek } from './mat_pieces.js'
import { dragStore } from './drag/drag_core.js'
import { closeMat, hoverMat, matdock, pinMat, raisedOf, setFace, togglePin } from './mat_state.js'
import '../../styles/table_mats.css'

// ───────────────────────────── geometry (pure, tested) ─────────────────────────────
export interface MatFit { k: number; mode: MatMode; w: number; h: number; left: number; top: number }
export const MAT_HEAD_H = 40
/** the column the board's zoom buttons take at the right edge of the free area (--hud-btn + --hud-gap in table_hud.css, with room to spare) */
const ZOOM_COL = 56
/** Where the raised mat goes: the biggest scale that fits above the strip (and left of the decision panel when there is room), centred in that space. */
export function fitMat(win: { w: number; h: number }, padsR: number, narrow: boolean, frame: { w: number; h: number }, tbar = 44): MatFit {
  if (narrow) {
    const k = Math.max(0.42, Math.min(1, (win.w - 12 - 16) / frame.w)) // (16 px: the body's scrollbar)
    const topY = tbar + 46
    return { k, mode: 'compact', w: Math.min(win.w - 12, frame.w * k + 16), h: frame.h * k + MAT_HEAD_H, left: Math.max(6, (win.w - Math.min(win.w - 12, frame.w * k + 16)) / 2), top: topY }
  }
  const maxH = Math.min(win.h - MINI_H - tbar - 14 - MAT_HEAD_H, Math.max(240, Math.round(win.h * 0.44)))
  let availW = win.w - padsR - 24 - ZOOM_COL // (the zoom corner of the board, table_hud.css Z4, stays uncovered)
  const kOf = (aw: number) => Math.min(1, aw / frame.w, maxH / frame.h)
  if (kOf(availW) < 0.4) availW = win.w - 24 // not enough room beside the decision panel: the mat may cover part of it (ux_audit: 0.45 -> 0.40, so a 1280 px window still keeps the panel clear)
  const k = kOf(availW)
  const w = frame.w * k
  const left = Math.max(12, 12 + (availW - w) / 2)
  return { k, mode: 'wide', w, h: frame.h * k + MAT_HEAD_H, left, top: 0 }
}

// ───────────────────────────── chips ─────────────────────────────
let enterT: ReturnType<typeof setTimeout> | undefined
let leaveT: ReturnType<typeof setTimeout> | undefined
const mouse = (e: Event): boolean => (e as PointerEvent).pointerType === 'mouse' || (e as PointerEvent).pointerType === undefined
function chipEnter(id: PlayerId): void {
  clearTimeout(leaveT)
  if (matdock.get().pinned !== null) return
  clearTimeout(enterT)
  enterT = setTimeout(() => hoverMat(id), 80)
}
function chipLeave(): void {
  clearTimeout(enterT)
  clearTimeout(leaveT)
  leaveT = setTimeout(() => hoverMat(null), 260)
}

/** The key of the decision now pending (so a dismissed auto-raise stays down until the next one). */
export const decisionKey = (): string => {
  const s = session.get()
  const p = s.state?.pending
  return p ? `${p.kind}|${p.player}|${s.actions.length}` : ''
}

function Chip(p: { s: GameState; cash?: number; id: PlayerId; raised: boolean; pinned: boolean; me: boolean; acting: boolean; call: boolean; extra?: ComponentChildren; onLocate?: (id: PlayerId) => void }) {
  const { s, id } = p
  const fam = assignFamilies(s)[id]
  const name = playerName(s, id)
  const famName = fam?.isCrown ? 'The Crown' : fam?.name ?? name
  const cash = p.cash ?? s.players[id]!.cash // (while the cinema plays: the purse as of the beat being shown, not the end of the Revenue)
  const carries = useStore(dragStore, (x) => x.plan.family?.owner === id) // the family piece of whoever decides can be picked up here (components/table/drag)
  return (
    <button
      type="button"
      data-seat={id}
      class={`matchip ${p.raised ? 'up' : ''} ${p.pinned ? 'pinned' : ''} ${p.me ? 'me' : ''} ${p.acting ? 'acting' : ''} ${p.call ? 'call' : ''}`}
      style={{ '--pc': fam?.colour ?? 'var(--accent)' }}
      aria-expanded={p.raised}
      aria-pressed={p.pinned}
      aria-label={`${famName} family mat${p.me ? ' (yours)' : ''}${p.acting ? ', to act' : ''}, £${cash}`}
      title={`${famName}${p.me ? ' (you)' : ''}${p.acting ? ', to act' : ''}: hover to look, click to keep the mat open${p.onLocate ? ', double-click (or press F) to find its pieces on the board' : ''}`}
      onPointerEnter={(e) => { if (mouse(e)) chipEnter(id) }}
      onPointerLeave={(e) => { if (mouse(e)) chipLeave() }}
      onFocus={() => chipEnter(id)}
      onBlur={chipLeave}
      onClick={() => togglePin(id)}
      onDblClick={p.onLocate ? () => p.onLocate!(id) : undefined}
      onKeyDown={p.onLocate ? (e) => { if (e.key.toLowerCase() === 'f' && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); p.onLocate!(id) } } : undefined}
    >
      {carries ? <span class="dg-src matchip-pick" data-drag-src="family" title="Drag a family piece onto the place it goes"><FamilyPiece family={fam?.id ?? 'crown'} design={id} size={30} title={`${famName}`} /></span>
        : <FamilyPiece family={fam?.id ?? 'crown'} design={id} size={30} title={`${famName}`} />}
      {/* the family's printed name plate (owner, round 11); the name stays in the text for search and screen readers */}
      <span class="matchip-n"><img class="matchip-plate" src={familyUrl(fam?.head ?? 'families/crown_head.webp')} width={fam?.isCrown ? 760 : 600} height={fam?.isCrown ? 177 : 163} alt="" decoding="async" /><span class="matchip-name">{famName}</span></span>
      <HeldCards s={s} id={id} />
      <span class="matchip-c" aria-hidden="true"><img src={familyUrl('families/coin_1.webp')} width={15} height={15} alt="" loading="lazy" decoding="async" />£{cash}</span>
      {p.extra}
      {p.acting ? <span class="matchip-act" aria-hidden="true" /> : null}
    </button>
  )
}

/** The office cards a family holds, kept with it in the bottom row (the lifted card lands here when the family is hired). */
function HeldCards(p: { s: GameState; id: PlayerId }) {
  const held = (Object.entries(p.s.offices) as [string, { inPlay: boolean; holder: PlayerId | null }][]).filter(([, o]) => o.inPlay && o.holder === p.id).map(([k]) => k)
  if (!held.length) return null
  return (
    <span class="matchip-cards" aria-label={`Holds ${held.map((o) => officeName(o as OfficeId)).join(', ')}`}>
      {held.slice(0, 4).map((o, i) => <img key={o} src={familyUrl(`cards/office_${o}.webp`)} alt="" title={officeName(o as OfficeId)} style={{ '--i': i }} loading="lazy" decoding="async" />)}
    </span>
  )
}

/** One chip per family, in seat order. */
export function MatChips(p: { extra?: (id: PlayerId) => ComponentChildren; onLocate?: (id: PlayerId) => void } = {}) {
  const s = useStore(session, (x) => x.state)
  const rev = useStore(session, (x) => x.rev)
  const m = useStore(matdock, (x) => x)
  const viewer = useStore(session, (x) => x.viewer)
  const snap = useStore(cinema, viewOf)
  void rev
  if (!s) return null
  const up = raisedOf(m)
  const acting = s.pending?.player ?? null
  // your own family first (the viewer at the table, else the first human seat), then the others in seat order
  const kinds = session.get().seatKinds
  const mine = viewer !== null && s.players[viewer] && !s.players[viewer]!.isCrown ? viewer : kinds.indexOf('human')
  const order = [...s.players].sort((a, b) => Number(b.id === mine) - Number(a.id === mine) || a.id - b.id)
  return (
    <div class="matchips" role="group" aria-label="Family mats">
      {order.map((pl) => <Chip key={pl.id} s={s} cash={snap?.players[pl.id]?.cash} id={pl.id} raised={up === pl.id} pinned={m.pinned === pl.id} me={viewer === pl.id} acting={acting === pl.id} call={m.call === pl.id} extra={p.extra?.(pl.id)} onLocate={p.onLocate} />)}
    </div>
  )
}

// ───────────────────────────── the hover card ─────────────────────────────
function Peek() {
  const pk = useStore(matPeek, (x) => x.peek)
  if (!pk) return null
  const land = isLandscape(pk.id)
  const w = land ? 360 : 240
  const h = land ? 236 : 375
  const vw = typeof window === 'undefined' ? 1500 : window.innerWidth
  const vh = typeof window === 'undefined' ? 900 : window.innerHeight
  const left = Math.max(8, Math.min(vw - w - 8, pk.x - w / 2))
  const top = Math.max(8, pk.y - h - 22)
  return (
    <div class="mat-peek" style={{ left: `${left}px`, top: `${top}px`, width: `${w}px` }} aria-hidden="true">
      <CardThumb id={pk.id} size={land ? w / LANDSCAPE_K : w} showBack={pk.showBack} inert loading="eager" />
      {pk.note ? <span class="mat-peek-note">{pk.note}</span> : null}
    </div>
  )
}

// ───────────────────────────── the raised mat ─────────────────────────────
function useWin(): { w: number; h: number } {
  const [w, setW] = useState(() => ({ w: typeof window === 'undefined' ? 1500 : window.innerWidth, h: typeof window === 'undefined' ? 900 : window.innerHeight }))
  useEffect(() => {
    const f = () => setW({ w: window.innerWidth, h: window.innerHeight })
    window.addEventListener('resize', f)
    return () => window.removeEventListener('resize', f)
  }, [])
  return w
}

/** Face tabs: the printed family board, or (with a Deregulation firm) the firm charter on its back. */
function FaceTabs(p: { id: PlayerId; face: MatFace; firm: boolean }) {
  if (!p.firm) return null
  return (
    <div class="mat-faces" role="group" aria-label="Which side of the mat">
      <button type="button" class={p.face === 'board' ? 'on' : ''} aria-pressed={p.face === 'board'} onClick={() => setFace(p.id, 'board')}>Family board</button>
      <button type="button" class={p.face === 'charter' ? 'on' : ''} aria-pressed={p.face === 'charter'} onClick={() => setFace(p.id, 'charter')}>Firm charter</button>
    </div>
  )
}

function MatPanel(p: { id: PlayerId; narrow: boolean; open: boolean }) {
  const { id, narrow } = p
  const s = useStore(session, (x) => x.state)
  const rev = useStore(session, (x) => x.rev)
  const viewer = useStore(session, (x) => x.viewer)
  const reveal = useStore(session, (x) => x.revealAll)
  const m = useStore(matdock, (x) => x)
  const padsR = useStore(dock, (d) => dockPads(d).r)
  const padsB = useStore(dock, (d) => dockPads(d).b)
  const hint = useStore(ui, (x) => x.boardTargets.hint)
  const anyHot = useStore(ui, (x) => Object.keys(x.boardTargets.anchors ?? {}).some(isMatAnchor))
  const decider = useStore(session, (x) => x.state?.pending?.player ?? null)
  const hot = anyHot && decider === id
  const win = useWin()
  void rev
  const pl = s?.players[id]
  const face: MatFace = !pl || pl.isCrown || !pl.firm ? 'board' : m.face[id] ?? 'board'
  const frame = matFrame(narrow ? 'compact' : 'wide', face, !!pl?.isCrown)
  const fit = fitMat(win, padsR, narrow, frame)
  const sess = session.get()
  const plan = useMemo(
    () => (s && pl ? planMat({ s, owner: id, see: canSeePrivate(sess, id), peek: peekSet(s, sess.viewer), mode: fit.mode, face }) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [s, rev, id, viewer, reveal, face, fit.mode],
  )
  const drag = useRef<{ x: number; y: number; dx: number; dy: number } | null>(null)
  const body = useRef<HTMLDivElement>(null)
  // a phone shows the tableau first: bring the first ring into view
  useEffect(() => {
    if (!narrow || !hot) return
    const t = setTimeout(() => body.current?.querySelector('.mat-hot')?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 350)
    return () => clearTimeout(t)
  }, [narrow, hot, id])
  if (!s || !pl || !plan) return null
  const fam = plan.family
  const pinned = m.pinned === id
  const name = playerName(s, id)
  const acting = s.pending?.player === id
  const style = narrow
    ? { top: `${fit.top}px`, left: `${fit.left}px`, width: `${fit.w}px`, maxHeight: `calc(100svh - ${fit.top + padsB}px)` }
    : { left: `${fit.left}px`, bottom: `${MINI_H}px`, width: `${fit.w}px`, transform: pinned && (m.drag.dx || m.drag.dy) ? `translate(${m.drag.dx}px, ${m.drag.dy}px)` : undefined }
  const onDown = (e: PointerEvent) => {
    if (narrow || !pinned || (e.target as HTMLElement).closest('button')) return
    drag.current = { x: e.clientX, y: e.clientY, dx: m.drag.dx, dy: m.drag.dy }
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  }
  const onMove = (e: PointerEvent) => {
    const d = drag.current
    if (!d) return
    matdock.set({ drag: { dx: d.dx + e.clientX - d.x, dy: Math.min(0, d.dy + e.clientY - d.y) } })
  }
  const onUp = () => { drag.current = null }
  return (
    <section
      class={`matpanel ${p.open ? 'open' : ''} ${narrow ? 'narrow' : ''} ${pinned ? 'pinned' : ''} ${hot ? 'hot' : ''}`}
      style={{ ...style, '--pc': fam.colour } as never}
      aria-label={`${fam.name} family mat`}
      data-hud="mat-pop"
      onPointerEnter={(e) => { if (mouse(e)) { clearTimeout(leaveT) } }}
      onPointerLeave={(e) => { if (mouse(e)) chipLeave() }}
      onFocusIn={() => clearTimeout(leaveT)}
      onFocusOut={() => chipLeave()}
    >
      <header class={`matpanel-h ${pinned && !narrow ? 'grab' : ''}`} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
        <FamilyPiece family={fam.id} design={id} size={24} title={fam.name} />
        <h2 class="matpanel-t">{pl.isCrown ? 'The Crown' : `${fam.name} family`}{name.toLowerCase() !== fam.name.toLowerCase() && !pl.isCrown ? <span class="matpanel-who">, {name}</span> : null}</h2>
        {viewer === id ? <span class="matpanel-tag">your mat</span> : null}
        {acting ? <span class="matpanel-tag act">to act</span> : null}
        <FaceTabs id={id} face={face} firm={!!pl.firm && !pl.isCrown} />
        <span class="grow" />
        {hot ? <span class="matpanel-hint">{hint ?? 'Choose on your mat'}</span> : null}
        {/* owner, round 12: a pin, not the word; no Close (the mat goes down by itself when you move away, or with Escape) */}
        <button type="button" class={`matpanel-pin ${pinned ? 'on' : ''}`} aria-pressed={pinned} aria-label={pinned ? 'Unpin the mat' : 'Pin the mat open'} onClick={() => (pinned ? closeMat() : pinMat(id))} title={pinned ? 'Pinned: press to let the mat go back down' : 'Pin the mat open above the map'}>
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false"><path d="M9 3h6l-1 6 4 4H6l4-4z" /><path d="M12 13v8" /></svg>
        </button>
      </header>
      <div class="matpanel-body" key={`${id}:${face}`} ref={body}>
        <MatCanvas plan={plan} k={fit.k} />
      </div>
    </section>
  )
}

/** Blackmail cards the viewer has been shown by a card effect (Letters of Introduction and friends): ids of `ext.cards.peek` that list the viewer. */
function peekSet(s: GameState, viewer: PlayerId | null): ReadonlySet<string> {
  const peek = ((s.ext.cards as { peek?: Record<string, number[]> } | undefined)?.peek) ?? {}
  return new Set(Object.entries(peek).filter(([, who]) => viewer !== null && who.includes(viewer)).map(([id]) => id))
}

// ───────────────────────────── the dock ─────────────────────────────
/** Raises the mat of the player who has to decide when the decision puts hotspots on it. */
function useAutoRaise(narrow: boolean): void {
  // 'mat': every ring of the decision is on a mat; 'mixed': some are on the board too; 'board': none on a mat; 'none'
  const where = useStore(ui, (x) => {
    const t = x.boardTargets
    const a = Object.keys(t.anchors ?? {})
    const board = a.some((n) => !isMatAnchor(n)) || [t.orders, t.regions, t.zones, t.offices].some((m) => m && Object.keys(m).length)
    if (!a.some(isMatAnchor)) return board ? 'board' : 'none'
    return board ? 'mixed' : 'mat'
  })
  const key = useStore(session, (x) => (x.state?.pending ? `${x.state.pending.kind}|${x.state.pending.player}|${x.actions.length}` : ''))
  const dismissed = useStore(matdock, (x) => x.dismissed)
  useEffect(() => {
    const s = session.get()
    const p = s.state?.pending?.player
    const mine = p !== undefined && p !== null && isHumanSeat(s, p)
    matdock.set({ auto: mine && where === 'mat' && dismissed !== key ? p! : null, call: mine && where === 'mixed' ? p! : null })
    // QA (review:v3): a phone's mat covers the whole map; when the next step of your decision (where to put the writer, which share) is on the board, a pinned mat lets go
    if (narrow && mine && where === 'board' && matdock.get().pinned !== null) matdock.set({ pinned: null, hover: null, drag: { dx: 0, dy: 0 } })
  }, [where, key, dismissed, narrow])
}

/** Escape closes the raised mat (unless the card viewer or a modal has it first). */
function useEscape(): void {
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || cardViewerIsOpen() || ui.get().modal) return
      if (raisedOf(matdock.get()) !== null) closeMat(decisionKey())
    }
    window.addEventListener('keydown', f)
    return () => window.removeEventListener('keydown', f)
  }, [])
}

/** The family sheet that other parts of the UI open (a name in the log, the player modal) now pins the mat instead. */
function useModalRedirect(): void {
  const modal = useStore(ui, (x) => x.modal)
  useEffect(() => {
    if (modal?.kind === 'player' && modal.id !== undefined) {
      closeModal()
      pinMat(Number(modal.id))
    }
  }, [modal])
}

/** The raised mat (animated in and out) and, on narrow screens, the chip strip along the top of the window. Mounted by TableShell. */
export function MatDock(p: { narrow?: boolean }) {
  const narrow = !!p.narrow
  const m = useStore(matdock, (x) => x)
  const up = raisedOf(m)
  useAutoRaise(narrow)
  useEscape()
  useModalRedirect()
  // keep the mat mounted while it slides down, then drop it (nothing renders while no mat is raised)
  const [shown, setShown] = useState<PlayerId | null>(null)
  const [open, setOpen] = useState(false)
  useLayoutEffect(() => {
    if (up !== null) {
      setShown(up)
      const r = setTimeout(() => setOpen(true), 24) // (not requestAnimationFrame: a background tab never runs it)
      return () => clearTimeout(r)
    }
    setOpen(false)
    const t = setTimeout(() => setShown(null), 320)
    return () => clearTimeout(t)
  }, [up])
  return (
    <>
      {shown !== null ? <MatPanel id={up ?? shown} narrow={narrow} open={open && up !== null} /> : null}
      <Peek />
    </>
  )
}
