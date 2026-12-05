// Spectating the other seats on the table: a store + controller that turn each applied action into ONE ticker line (Z5), a highlight on the printed board
// and a glide of the camera. The controls are one Playback popover (<PlaybackMenu/>: Follow / Free, bot speed, Pause, Step, Replay, Frame decision) that the top bar
// opens (PaceBar.tsx PlaybackBar); the family chips are the bottom strip's (MiniBar.tsx; double-click one = `focusFamily`). Pure rules live in spectate.ts; the rings and
// trails are drawn by layers/SpectateLayer.tsx. See NOTES/table_spectate.md and NOTES/ux_layout.md.
import type { ComponentChildren } from 'preact'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { isOver } from '../../../../engine/src/engine.js'
import type { PlayerId } from '../../../../engine/src/types.js'
import { assignFamilies } from '../../lib/families.js'
import { playerName } from '../../lib/format.js'
import { createStore, useStore } from '../../lib/store.js'
import { moveFeed, session, stepBot, type MoveEvent } from '../../session.js'
import { AgentDock } from '../AgentBits.js'
import { FamilyPiece, designIndex, pieceUrl } from '../TablePieces.js'
import { familyColor } from '../../lib/familyColors.js'
import { assetPath } from '../../lib/assets.js'
import { describeMove, frameAnchors, holdings, type Change, type Move } from './spectate.js'
import { ui } from '../../ui.js'
import { FIT, anchorsBBox, fitAll, focusRect, setView } from './view.js'
import '../../styles/table_spectate.css'

// ───────────────────────────── store ─────────────────────────────
/** What the board is highlighting right now: the changes of one move (rings, trails, badges) or a family's holdings (rings only). */
export interface Mark {
  key: string
  changes: Change[]
  color: string
  /** the family that acted (null for a holdings mark: the rings take the family's own colour) */
  actor: PlayerId | null
  holdings: boolean
}
export interface TickerItem { id: number; move: Move; at: number }
export interface SpectateState {
  /** the camera glides to other seats' moves (Follow) or stays where you put it (Free) */
  follow: boolean
  /** the camera is yours until this time (ms): you panned or zoomed a moment ago */
  lockUntil: number
  ticker: TickerItem[]
  mark: Mark | null
  /** the last move worth replaying (any seat) */
  last: Move | null
  /** one line in the ticker's place ("Benyon: offices") when you asked to find a family's pieces */
  caption: string
  captionAt: number
  /** the notices scroll (owner, round 13: "an unfurled parchment which can be CLOSED and not shown by default"): the recent moves, newest first */
  history: TickerItem[]
  /** moves told since the scroll was last unrolled */
  unseen: number
}
export const spectate = createStore<SpectateState>({ follow: true, lockUntil: 0, ticker: [], mark: null, last: null, caption: '', captionAt: 0, history: [], unseen: 0 })
const NOTICES_KEY = 'jc2e.notices.open'
const readOpen = (): boolean => { try { return typeof localStorage !== 'undefined' && localStorage.getItem(NOTICES_KEY) === '1' } catch { return false } }
/** the scroll is rolled up unless you unrolled it (remembered) */
export const notices = createStore<{ open: boolean }>({ open: readOpen() })
export function setNoticesOpen(open: boolean): void {
  notices.set({ open })
  if (open) spectate.set({ unseen: 0 })
  try { localStorage.setItem(NOTICES_KEY, open ? '1' : '0') } catch { /* private mode */ }
}
const MAX_HISTORY = 12

export const PACES = [
  { id: 'slow', label: 'Slow', ms: 1100 },
  { id: 'normal', label: 'Normal', ms: 450 },
  { id: 'fast', label: 'Fast', ms: 150 },
  { id: 'instant', label: 'Instant', ms: 0 },
] as const
export const paceOf = (ms: number): (typeof PACES)[number]['id'] | null => PACES.find((p) => p.ms === ms)?.id ?? null
export const setPace = (ms: number): void => session.set({ botDelayMs: ms })

/** ONE line at a time: the newest move replaces the one before (Selective Attention: the board is what to look at) */
const MAX_TICKER = 3
/** how long a ticker line stays (the fade runs in its last 1.4 s: styles/table_spectate.css .spec-item) */
export const TICKER_MS = 6000
const MARK_MS = 4600
const LOCK_MS = 7000
const INSTANT_GAP = 320

// ───────────────────────────── camera ─────────────────────────────
/** Frame what a move touched. The table's own stage transition glides it (auto = true). */
export function frameMove(m: { frame: Move['frame']; wide: boolean }): void {
  if (m.frame) focusRect(m.frame, 100, true)
  else if (m.wide) setView(FIT, true)
}
/** The camera is yours for a few seconds (you panned or zoomed): the Follow camera keeps its hands off. */
export function lockCamera(ms = LOCK_MS): void {
  spectate.set({ lockUntil: Date.now() + ms })
}
const humanDecisionPending = (): boolean => {
  const s = session.get()
  const p = s.state?.pending?.player
  return p !== null && p !== undefined && s.seatKinds[p] === 'human'
}
/** a move with nothing on the board to look at (a bot choosing "trade", an abstention) */
export const isQuiet = (m: Move): boolean => !m.frame && !m.wide && !m.changes.some((c) => c.anchors.length || c.from?.length)

let camBusyUntil = 0
let camTimer: ReturnType<typeof setTimeout> | null = null
function followCamera(m: Move): void {
  const st = spectate.get()
  if (!st.follow || Date.now() < st.lockUntil || humanDecisionPending() || (!m.frame && !m.wide)) return
  const run = () => { camTimer = null; camBusyUntil = Date.now() + 650; if (Date.now() >= spectate.get().lockUntil && spectate.get().follow && !humanDecisionPending()) frameMove(m) } // QA: a glide queued behind the last one fired AFTER a human decision had framed its own hotspots
  if (camTimer) clearTimeout(camTimer)
  const wait = camBusyUntil - Date.now()
  if (wait > 0) camTimer = setTimeout(run, wait)
  else run()
}

// ───────────────────────────── marks and the ticker ─────────────────────────────
let markTimer: ReturnType<typeof setTimeout> | null = null
let markSeq = 0
function setMark(m: Mark): void {
  spectate.set({ mark: m })
  if (markTimer) clearTimeout(markTimer)
  markTimer = setTimeout(() => { if (spectate.get().mark?.key === m.key) spectate.set({ mark: null }) }, MARK_MS)
}
const markOf = (m: Move): Mark => ({ key: `m${m.id}.${++markSeq}`, changes: m.changes.filter((c) => c.anchors.length || c.from?.length).slice(0, 8), color: m.color, actor: m.actor, holdings: false })

function pushTicker(m: Move): void {
  const now = Date.now()
  let list = spectate.get().ticker.filter((t) => now - t.at < TICKER_MS)
  const last = list[list.length - 1]
  if (last && last.move.actor === m.actor && isQuiet(last.move)) list = list.slice(0, -1) // a bot's "chooses to trade" gives way to what it does next
  list = [...list, { id: m.id, move: m, at: now }].slice(-MAX_TICKER)
  let hist = spectate.get().history
  const top = hist[hist.length - 1]
  if (top && top.move.actor === m.actor && isQuiet(top.move)) hist = hist.slice(0, -1)
  hist = [...hist, { id: m.id, move: m, at: now }].slice(-MAX_HISTORY)
  const unseen = notices.get().open || isQuiet(m) ? spectate.get().unseen : spectate.get().unseen + 1
  spectate.set({ ticker: list, history: hist, unseen })
}

/** Show a spectated move: the ticker line, the highlight, the camera. */
function show(m: Move, camera: boolean): void {
  pushTicker(m)
  if (!isQuiet(m)) setMark(markOf(m))
  if (camera) followCamera(m)
}

let pending: Move | null = null
let flushTimer: ReturnType<typeof setTimeout> | null = null
function handle(ev: MoveEvent): void {
  const s = session.get()
  const m = describeMove(ev, { seatKinds: s.seatKinds })
  if (m.silent) return
  spectate.set({ last: m })
  if (m.local) return
  if (s.botDelayMs === 0 && (m.kind === 'bot' || m.kind === 'agent')) {
    // Instant: hundreds of moves a second. The ticker shows the latest every few hundred ms and the camera stays put.
    pending = m
    if (!flushTimer) flushTimer = setTimeout(() => { flushTimer = null; if (pending) show(pending, false); pending = null }, INSTANT_GAP)
    return
  }
  show(m, true)
}

/** Listen to the move feed (and to the viewport for "the user is panning"). Returns the cleanup. */
export function startSpectate(vp: HTMLElement | null): () => void {
  let lastId = moveFeed.get().seq
  const unsub = moveFeed.subscribe(() => {
    for (const ev of moveFeed.get().events) {
      if (ev.id <= lastId) continue
      lastId = ev.id
      handle(ev)
    }
  })
  const onUser = (e: Event) => {
    if ((e.target as HTMLElement | null)?.closest?.('.spec-dock, [data-hud]')) return
    lockCamera()
  }
  const prune = setInterval(() => {
    const st = spectate.get()
    const now = Date.now()
    if (st.ticker.some((x) => now - x.at >= TICKER_MS)) spectate.set({ ticker: st.ticker.filter((x) => now - x.at < TICKER_MS) })
    if (st.caption && now - st.captionAt >= 6000) spectate.set({ caption: '' })
  }, 1000)
  vp?.addEventListener('pointerdown', onUser, true)
  vp?.addEventListener('wheel', onUser, { capture: true, passive: true })
  return () => {
    unsub()
    clearInterval(prune)
    vp?.removeEventListener('pointerdown', onUser, true)
    vp?.removeEventListener('wheel', onUser, true)
    if (markTimer) clearTimeout(markTimer)
    if (camTimer) clearTimeout(camTimer)
    if (flushTimer) clearTimeout(flushTimer)
    flushTimer = null
    pending = null
  }
}

// ───────────────────────────── actions of the controls ─────────────────────────────
/** Click on a ticker line: look at that move again (glide there, ring the pieces). */
export function focusMove(m: Move): void {
  spectate.set({ lockUntil: 0 })
  setMark(markOf(m))
  frameMove(m)
}
/** "Replay last move": the same highlight, trails and badges again, and the camera back to it. */
export function replayLast(): boolean {
  const m = spectate.get().last
  if (!m) return false
  focusMove(m)
  return true
}
/** Step while paused: play bot actions until one of them shows something (or a person has to decide). */
export function stepMoves(max = 60): boolean {
  let any = false
  for (let i = 0; i < max; i++) {
    const before = moveFeed.get().seq
    if (!stepBot()) break
    any = true
    const ev = moveFeed.get().events[moveFeed.get().events.length - 1]
    if (moveFeed.get().seq === before || !ev) break
    const m = describeMove(ev, { seatKinds: session.get().seatKinds })
    if (!m.silent && !(m.kind === 'bot' && isQuiet(m))) break
  }
  return any
}

let chipCycle: { player: PlayerId; i: number; at: number } | null = null
/** A family chip: frame everything that family holds on the board (click again within a few seconds: its offices, then its writers, ...). */
export function focusFamily(player: PlayerId): void {
  const s = session.get().state
  if (!s) return
  const name = playerName(s, player)
  const groups = holdings(s, player)
  const now = Date.now()
  const i = chipCycle && chipCycle.player === player && now - chipCycle.at < 8000 ? (chipCycle.i + 1) % (groups.length + 1) : 0
  chipCycle = { player, i, at: now }
  const chosen = i === 0 ? groups : [groups[i - 1]!]
  const anchors = chosen.flatMap((g) => g.anchors)
  spectate.set({ lockUntil: 0, caption: !groups.length ? `${name} has nothing on the board yet` : i === 0 ? `${name}: all pieces` : `${name}: ${chosen[0]!.label}`, captionAt: now })
  const { frame, wide } = frameAnchors(anchors)
  const fam = assignFamilies(s)[player]
  setMark({ key: `h${++markSeq}`, changes: anchors.map((a) => ({ kind: 'misc' as const, anchors: [a], player, text: '', badge: '', w: 1, cam: true })), color: fam?.colour ?? '#444', actor: player, holdings: true })
  if (frame || wide) frameMove({ frame, wide })
}

// ───────────────────────────── the controls on the board ─────────────────────────────
/** QA: the ticker floats over the board and can sit on top of a decision's hotspot (or its label): while it does, it fades and lets clicks through (class `under`). */
function useClearOfHotspots<T extends HTMLElement>(): { current: T | null } {
  const ref = useRef<T | null>(null)
  useEffect(() => {
    const id = setInterval(() => {
      const el = ref.current
      if (!el) return
      const vp = el.closest('.table-vp')
      const r = el.getBoundingClientRect()
      let hit = false
      if (vp && r.width > 0 && el.childElementCount > 0) {
        for (const h of vp.querySelectorAll('.t-hot, .t-hot-label')) {
          const b = h.getBoundingClientRect()
          if (b.width > 0 && b.right > r.left && b.left < r.right && b.bottom > r.top + 2 && b.top < r.bottom) { hit = true; break }
        }
      }
      el.classList.toggle('under', hit)
    }, 250)
    return () => clearInterval(id)
  }, [])
  return ref
}

/** Z5: the notices scroll (round 13). Rolled up by default: a small rolled parchment with the count of moves told since you last read it. Unrolled, a
 *  parchment of the recent moves, newest first; a line looks at its move again; rolling it up (the cross or Esc inside) puts it away. A family-find caption
 *  you asked for still shows for a moment on a slip of the same paper. */
export function Ticker() {
  const live = useStore(spectate, (x) => x.ticker)
  const hist = useStore(spectate, (x) => x.history)
  const unseen = useStore(spectate, (x) => x.unseen)
  const caption = useStore(spectate, (x) => x.caption)
  const captionAt = useStore(spectate, (x) => x.captionAt)
  const open = useStore(notices, (x) => x.open)
  const s = useStore(session, (x) => x.state)
  const ref = useClearOfHotspots<HTMLDivElement>()
  if (!s) return <div class="spec-tick ntc" ref={ref} data-hud="ticker" />
  const showCaption = !!caption && Date.now() - captionAt < 6000
  const pops = [...live].reverse()
  const rows = [...hist].reverse()
  return (
    <div class={`spec-tick ntc ${open ? 'open' : ''}`} ref={ref} data-hud="ticker" role="status" aria-live="polite" aria-label="What the other players just did">
      <button type="button" class={`ntc-tab${unseen ? ' has' : ''}`} aria-expanded={open} onClick={() => setNoticesOpen(!open)}
        title={open ? 'Put the notices away' : 'Recent notices'} aria-label={open ? 'Put the notices away' : `Recent notices${unseen ? `, ${unseen} unread` : ''}`}>
        <LetterGlyph />
        {unseen && !open ? <b class="ntc-tab-n">{unseen > 9 ? '9+' : unseen}</b> : null}
      </button>
      {open ? (
        <section class="ntc-pane" aria-label="Recent notices" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setNoticesOpen(false) } }}>
          <h2 class="ntc-pane-t">Recent notices</h2>
          {rows.length === 0 ? <p class="ntc-empty">Nothing has happened at the table yet.</p> : (
            <ol class="ntc-col">{rows.map((t) => <li key={t.id}><Notice move={t.move} /></li>)}</ol>
          )}
        </section>
      ) : (
        <ol class="ntc-col ntc-live">
          {pops.map((t) => <li key={t.id} style={{ '--life': `${TICKER_MS}ms` }}><Notice move={t.move} onClose={() => dismissNotice(t.id)} /></li>)}
          {showCaption ? <li key={`c${captionAt}`} style={{ '--life': '6000ms' }}><div class="ntc-pop ntc-cap"><span class="ntc-txt"><span class="ntc-hl">{caption}</span></span></div></li> : null}
        </ol>
      )}
    </div>
  )
}

/** One notice, in the manner of a strategy game's side pop-up: the family's round portrait over the slip's left edge, what they did, and the detail; press it to look at the move again. */
function Notice(p: { move: Move; onClose?: () => void }) {
  const m = p.move
  const c = familyColor(m.family)
  const crown = m.family === 'crown'
  const face = String(designIndex(m.actor ?? 0)).padStart(2, '0')
  return (
    <div class="ntc-pop" style={{ '--fam': c.bg, '--fam-ink': c.ink }}>
      <button type="button" class="ntc-go" title="Look at this move again" onClick={() => focusMove(m)}>
        <span class="ntc-medal" aria-hidden="true"><span class={crown ? 'ntc-face crown' : 'ntc-face'} style={{ '--face': `url(${crown ? assetPath('icons/icon_crown.webp') : pieceUrl(`face_${face}`)})` }} /></span>
        <span class="ntc-txt"><span class="ntc-hl">{m.headline}</span>{m.detail ? <span class="ntc-d">{m.detail}</span> : null}</span>
      </button>
      {p.onClose ? (
        <button type="button" class="ntc-x" onClick={p.onClose} title="Dismiss" aria-label="Dismiss this notice">
          <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" focusable="false"><path d="M3 3l10 10M13 3L3 13" /></svg>
        </button>
      ) : null}
    </div>
  )
}

/** A folded letter under a wax seal (SVG, crisp at any size): the tab that opens the recent notices. */
function LetterGlyph() {
  return (
    <svg class="ntc-glyph" viewBox="0 0 28 22" width="28" height="22" aria-hidden="true" focusable="false">
      <rect x="1.5" y="2.5" width="25" height="17" rx="1" fill="#efe2c3" stroke="#8a6a3c" stroke-width=".8" />
      <path d="M2 3.2l12 9 12-9" fill="none" stroke="#8a6a3c" stroke-width=".9" />
      <circle cx="14" cy="12.4" r="4" fill="#9c1c22" stroke="#5e0d12" stroke-width=".7" />
      <circle cx="14" cy="12.4" r="1.7" fill="none" stroke="#e7a3a0" stroke-width=".6" opacity=".8" />
    </svg>
  )
}

export function dismissNotice(id: number): void {
  spectate.set({ ticker: spectate.get().ticker.filter((t) => t.id !== id) })
}

/** Frame what the open decision is about (the whole board when it names nothing): the old "Follow decision" camera button. */
export function frameDecision(): void {
  const t = ui.get().boardTargets
  const names = t.focus ?? (t.anchors ? Object.keys(t.anchors) : [])
  const box = names.length ? anchorsBBox(names) : null
  if (box) focusRect(box, 140, false)
  else fitAll()
}

/** A speed-dial glyph (three sliders) for the playback settings; a play arrow while the bots are paused (the state you are in is the thing to notice). */
function PlayIcon(p: { paused: boolean }) {
  return p.paused ? (
    <svg class="pbm-ico" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M3 1.8 L14 8 L3 14.2 Z" fill="currentColor" /></svg>
  ) : (
    <svg class="pbm-ico" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path d="M2 4 H14 M2 8 H14 M2 12 H14" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" fill="none" />
      <circle cx="10.5" cy="4" r="1.9" fill="var(--paper)" stroke="currentColor" stroke-width="1.5" />
      <circle cx="5.5" cy="8" r="1.9" fill="var(--paper)" stroke="currentColor" stroke-width="1.5" />
      <circle cx="9.5" cy="12" r="1.9" fill="var(--paper)" stroke="currentColor" stroke-width="1.5" />
    </svg>
  )
}

/** The Playback popover (the ONE place for speed, pause, step, replay and the camera): opened from the top bar, closed by Escape, a click outside or the button again. `lead` is a group above the others (the pace bar's Flow | Step), `extra` is more rows for the speed group (the pace bar's "Skip to my turn"). */
export function PlaybackMenu(p: { open?: boolean; lead?: ComponentChildren; extra?: ComponentChildren } = {}) {
  const [open, setOpen] = useState(!!p.open)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  const btn = useRef<HTMLButtonElement>(null)
  const pop = useRef<HTMLDivElement>(null)
  const follow = useStore(spectate, (x) => x.follow)
  const hasLast = useStore(spectate, (x) => !!x.last)
  const paused = useStore(session, (x) => x.botsPaused)
  const delay = useStore(session, (x) => x.botDelayMs)
  const hasBots = useStore(session, (x) => x.seatKinds.includes('bot') || x.seatKinds.includes('agent'))
  const botTurn = useStore(session, (x) => {
    const q = x.state?.pending?.player
    return !!x.state && !isOver(x.state) && q !== null && q !== undefined && x.seatKinds[q] === 'bot'
  })
  const hasFocus = useStore(ui, (x) => !!(x.boardTargets.focus?.length || (x.boardTargets.anchors && Object.keys(x.boardTargets.anchors).length)))
  const pace = paceOf(delay)
  const paceLabel = PACES.find((x) => x.id === pace)?.label ?? `${delay} ms`
  // anchored under the button, kept inside the window
  useLayoutEffect(() => {
    if (!open || !btn.current || typeof window === 'undefined') return
    const r = btn.current.getBoundingClientRect()
    const w = Math.min(300, window.innerWidth - 16)
    setPos({ left: Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2)), top: r.bottom + 6 })
  }, [open])
  useEffect(() => {
    if (!open) return
    const onDown = (e: Event) => { const t = e.target as Node; if (!pop.current?.contains(t) && !btn.current?.contains(t)) setOpen(false) }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); btn.current?.focus() } }
    pop.current?.querySelector<HTMLElement>('button:not(:disabled)')?.focus()
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('pointerdown', onDown); document.removeEventListener('keydown', onKey) }
  }, [open])
  return (
    <span class="pbm">
      <button type="button" ref={btn} class={`pbm-btn${paused ? ' warn' : ''}${open ? ' on' : ''}`} aria-haspopup="dialog" aria-expanded={open} aria-controls="playback-pop"
        aria-label={`Playback: ${paused ? 'paused' : `speed ${paceLabel}`}. ${open ? 'Close' : 'Open'} the playback settings`} title="Playback: speed, pause, replay and the camera" onClick={() => setOpen(!open)}>
        <PlayIcon paused={paused} />
        <span class="pbm-t">{paused ? 'Paused' : hasBots ? paceLabel : 'Camera'}</span>
        <span class="pbm-car" aria-hidden="true">▾</span>
      </button>
      {open ? (
        <div id="playback-pop" ref={pop} class="pbm-pop" role="dialog" aria-label="Playback" data-hud="playback-pop" style={pos ? { left: `${pos.left}px`, top: `${pos.top}px` } : undefined}>
          {p.lead}
          {hasBots ? (
            <div class="pbm-grp" role="group" aria-label="Bot speed">
              <span class="pbm-k" title="The gap between two moves of the others">Speed</span>
              <span class="pbm-seg">
                {PACES.map((x) => <button key={x.id} type="button" class={pace === x.id ? 'on' : ''} aria-pressed={pace === x.id} onClick={() => setPace(x.ms)}>{x.label}</button>)}
              </span>
              <span class="pbm-row">
                <button type="button" class={`pbm-act${paused ? ' warn' : ''}`} aria-pressed={paused} title={paused ? 'The bots are paused: click to let them play' : 'Pause the bots'} onClick={() => session.set({ botsPaused: !paused })}>{paused ? 'Resume' : 'Pause'}</button>
                {paused ? <button type="button" class="pbm-act" disabled={!botTurn} title="Play the next bot move, then wait" onClick={() => stepMoves()}>Step</button> : null}
              </span>
              {p.extra}
            </div>
          ) : null}
          <div class="pbm-grp" role="group" aria-label="Camera">
            <span class="pbm-k">Camera</span>
            <span class="pbm-seg">
              <button type="button" class={follow ? 'on' : ''} aria-pressed={follow} title="The camera glides to what the other players do" onClick={() => spectate.set({ follow: true, lockUntil: 0 })}>Follow</button>
              <button type="button" class={!follow ? 'on' : ''} aria-pressed={!follow} title="The camera stays where you put it" onClick={() => spectate.set({ follow: false })}>Free</button>
            </span>
            <span class="pbm-row">
              <button type="button" class="pbm-act" disabled={!hasLast} title="Show the last move again" onClick={() => replayLast()}>Replay</button>
              <button type="button" class="pbm-act" disabled={!hasFocus} title="Zoom to what the decision is about" onClick={() => frameDecision()}>Frame decision</button>
            </span>
          </div>
        </div>
      ) : null}
    </span>
  )
}

/** Everything the spectator part puts on the table's viewport (mounted into it by SpectateLayer): the ticker, and the agents' status and error banner. The family chips, the speed / pause / replay row and the pace bar moved to the top bar and the bottom strip (NOTES/ux_layout.md). */
export function SpectateDock() {
  const has = useStore(session, (x) => x.state !== null)
  if (!has) return null
  return (
    <div class="spec-dock" data-spectate="dock">
      <AgentDock />
      <Ticker />
    </div>
  )
}


if (typeof window !== 'undefined') (window as unknown as Record<string, unknown>).__spectate = { spectate, moveFeed, focusFamily, replayLast, stepMoves, setPace }
