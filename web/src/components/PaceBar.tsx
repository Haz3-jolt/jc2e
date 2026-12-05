// Pace: Flow (default) | Step, and WAIT. On the table screen it is `PlaybackBar` (the top bar's playback group): [Wait] [Playback v] and one calm line next to them:
//   Flow  a note (a negotiation window that opened by itself because the moment concerns you: who is about to do what, why it concerns you, a countdown ring, "Go on"),
//         or, while Wait is on, what is being held; nothing else. No Confirm anywhere.
//   Step  (optional, chosen in the Playback popover) who is about to act and the big Confirm, as before.
// Keys: W and Space toggle Wait (Space only when nothing owns it: not in a field, on a button, in a dialog or while the cinema is playing); in Step Space / Enter confirm.
// `PaceBar` is the older card form (kept for its tests and any other screen). State and rules live in agents/pace.ts.
// Real art only: the family piece of the seat about to act and the printed phase badge from the manifest.
// The bar says WHO is about to do WHAT KIND of thing; it never shows what the seat has decided or why (the decision has not been made yet).
import { useEffect, useRef } from 'preact/hooks'
import { agentUi, visibleInUi } from '../agents/driver_session.js'
import { confirmPace, effectiveMode, endNote, extendNote, holdWords, newMessagesSince, paceUi, setPaceMode, setWaiting, skipToMyTurn, toggleWait } from '../agents/pace.js'
import type { FlowNote, PaceHold, Parked } from '../agents/pace.js'
import { assignFamilies } from '../lib/families.js'
import { playerName } from '../lib/format.js'
import { useStore } from '../lib/store.js'
import { humanSeats, session } from '../session.js'
import { ui } from '../ui.js'
import { Art } from './Art.js'
import { FamilyPiece } from './TablePieces.js'
import { cinema } from './table/cinema/cinema_state.js'
import { dock, setSheet } from './table/dock_state.js'
import { openChat, shortcutApplies } from './table/hud_state.js'
import { PlaybackMenu } from './table/SpectateDock.js'
import '../styles/pace.css'

/** A printed-style play arrow (SVG, no glyph): the triangle of a "play" key. */
function PlayArrow(p: { size?: number }) {
  const s = p.size ?? 18
  return (
    <svg class="pace-arrow" width={s} height={s} viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <path d="M5 2.5 L17 10 L5 17.5 Z" fill="currentColor" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" />
    </svg>
  )
}

/** Show the chat (the messenger popover over the board) or the Trade tab (and the panel, if it was folded or collapsed): that is where the person talks, whispers and answers offers while the table is open. */
export function openChatTab(tab: 'chat' | 'trade' = 'chat'): void {
  if (tab === 'chat') { openChat(); return }
  ui.set({ tab })
  if (dock.get().mode === 'min') dock.set({ mode: 'open', autoFolded: false })
  if (dock.get().narrow && dock.get().sheet === 'peek') setSheet('half')
}

/** Flow | Step, always on the table in a game with agents (the older card form). Remembered. */
function PaceSwitch() {
  const mode = useStore(paceUi, (u) => effectiveMode(u))
  const skipping = useStore(paceUi, (u) => u.skip)
  const next = mode === 'step' ? 'flow' : 'step'
  return (
    <div class="pace-sw" role="group" aria-label="Pace of the AI and bot players">
      <span class="pace-sw-k" aria-hidden="true">Pace</span>
      <span class="pace-seg">
        <button type="button" class={mode === 'flow' ? 'on' : ''} aria-pressed={mode === 'flow'} title="Flow: the others play on by themselves; press W to Wait" onClick={() => setPaceMode('flow')}>Flow</button>
        <button type="button" class={mode === 'step' ? 'on' : ''} aria-pressed={mode === 'step'} title="Step: the table stops before every bot or agent action, so you can negotiate first; you press Confirm to let it go" onClick={() => setPaceMode('step')}>Step</button>
      </span>
      <button type="button" class="pace-cycle" aria-label={`Pace ${mode}: switch to ${next}`} title={mode === 'step' ? 'Step: the table stops before every bot or agent action. Click for Flow.' : 'Flow: the others play on by themselves. Click for Step.'} onClick={() => setPaceMode(next)}>{mode === 'step' ? 'Step' : 'Flow'}</button>
      {skipping ? <span class="pace-skip" role="status">Playing on to your turn…</span> : null}
    </div>
  )
}

const OWN_KEY = 'input, textarea, select, button, a, summary, [contenteditable="true"], [role="textbox"], [role="button"], [role="tab"], [role="dialog"]'
/** Does this key press confirm the stop? Space / Enter, unmodified, not repeating, and not meant for an element that owns the key (a line being typed, a button, a link, a dialog). */
export function confirmKeyApplies(e: { key: string; repeat?: boolean; defaultPrevented?: boolean; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean; shiftKey?: boolean; target?: unknown }): boolean {
  if (e.repeat || e.defaultPrevented || (e.key !== ' ' && e.key !== 'Enter')) return false
  if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return false
  const t = e.target as { closest?: (q: string) => unknown; isContentEditable?: boolean } | null | undefined
  if (t && (t.isContentEditable || t.closest?.(OWN_KEY))) return false
  return !ui.get().modal
}
function useConfirmKeys(open: boolean): void {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (!confirmKeyApplies(e)) return
      e.preventDefault()
      confirmPace()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])
}

function Stop(p: { hold: PaceHold }) {
  const hold = p.hold
  const s = useStore(session, (x) => x.state)
  const viewer = useStore(session, (x) => x.viewer)
  const noHumans = useStore(session, (x) => humanSeats(x).length === 0)
  const hasHuman = useStore(paceUi, (u) => u.human)
  const chat = useStore(agentUi, (x) => x.chat)
  const btn = useRef<HTMLButtonElement>(null)
  const open = hold.stage === 'open'
  useConfirmKeys(open)
  // a new stop takes the keyboard focus when nothing else has it (never from a line being typed)
  useEffect(() => {
    const a = document.activeElement
    if (open && (!a || a === document.body) && btn.current) btn.current.focus({ preventScroll: true })
  }, [hold.id, open])
  // phone: a full-height sheet (left open after your own decision) would hide this bar, and with it Confirm; a new stop brings the sheet down to half
  useEffect(() => {
    const d = dock.get()
    if (open && d.narrow && d.sheet === 'full') setSheet('half')
  }, [hold.id, open])
  if (!s) return null
  const w = holdWords(s, hold)
  const fam = hold.actor === 'crown' ? null : assignFamilies(s)[hold.seat]
  const seen = chat.filter((m) => visibleInUi(m, viewer, noHumans))
  const n = newMessagesSince(seen, hold.chatBase, viewer, noHumans)
  const last = n > 0 ? [...seen].reverse().find((m) => m.id > hold.chatBase && m.from !== 'system' && m.from !== viewer) : undefined
  const asked = hold.asked.map((id) => playerName(s, id))
  const status = !open ? 'Closing the table: the last answers come in, then the move is made.'
    : hold.polling ? 'The players are being asked whether it is worth speaking…'
    : asked.length ? `${asked.join(', ')} ${asked.length === 1 ? 'was' : 'were'} asked whether it was worth speaking.` : 'Nobody needed asking at this stop.'
  return (
    <section class={`pace-stop${open ? '' : ' closing'}`} style={{ '--fam': fam?.colour ?? 'var(--accent)' }} role="region" aria-label="Table open" aria-busy={!open || hold.polling} data-pace="stop" data-seat={hold.seat}>
      <div class="pace-who" aria-hidden="true">
        <FamilyPiece family={fam?.id ?? 'crown'} design={hold.seat} size={46} title="" />
        {w.badge ? <Art k={w.badge} height={32} alt="" class="pace-badge" fallback={null} /> : null}
      </div>
      <div class="pace-text">
        <p class="pace-kicker">{w.kicker}<span class="pace-phase">. {w.phaseTitle}, turn {hold.turn}</span></p>
        <p class="pace-head" role="status" aria-live="polite">{w.headline}</p>
        {w.role ? <p class="pace-role">{w.role}</p> : null}
        <p class="pace-status">
          <span class="pace-asked">{status}</span>
          {n > 0 ? <> <button type="button" class="pace-new" onClick={() => openChatTab('chat')} title="Open the Chat tab">{n} new {n === 1 ? 'message' : 'messages'}</button></> : null}
        </p>
        {last && last.from !== 'system' ? <p class="pace-last"><b>{playerName(s, last.from)}{last.to === 'all' ? '' : ' (whisper)'}:</b> {last.text}</p> : null}
        <p class="pace-hint">Talk, whisper, make offers, play cards or call in promises first. Nothing moves until you press Confirm.</p>
      </div>
      <div class="pace-btns">
        <button type="button" class="pace-go" ref={btn} disabled={!open} onClick={() => confirmPace()} title="Let it go: the seat decides now (shortcut: Space or Enter)" aria-keyshortcuts="Space Enter">
          <PlayArrow size={20} /> <span>Confirm</span>
        </button>
        <span class="pace-more">
          <button type="button" class="pace-b" onClick={() => openChatTab('chat')}>Talk</button>
          {hasHuman ? <button type="button" class="pace-b" disabled={!open} onClick={skipToMyTurn} title="Let the AI and bot players play on by themselves until you have to decide">Skip to my turn</button> : null}
          <button type="button" class="pace-b" disabled={!open} onClick={() => setPaceMode('flow')} title="Switch to Flow: no more stops">Flow</button>
        </span>
      </div>
    </section>
  )
}

// ───────────────────────────── the top bar's playback group ─────────────────────────────
/** Wait / Resume: the one always-reachable control of the table (Flow). Freezes the table at once; calls in flight finish, their actions wait. */
function WaitButton() {
  const waiting = useStore(paceUi, (u) => u.waiting)
  return (
    <button type="button" class={`pb-wait${waiting ? ' on' : ''}`} aria-pressed={waiting} aria-keyshortcuts="W Space" data-pace="wait" onClick={() => toggleWait()}
      title={waiting ? 'The table is frozen. Resume to let the others play on (W or Space)' : 'Freeze the table to talk, think or negotiate; the others wait until you resume (W or Space)'}>
      <svg class="pb-wait-i" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
        {waiting ? <path d="M4 2.5 L13 8 L4 13.5 Z" fill="currentColor" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" /> : <path d="M4.5 2.5 V13.5 M11.5 2.5 V13.5" stroke="currentColor" stroke-width="3" stroke-linecap="butt" fill="none" />}
      </svg>
      <span>{waiting ? <><span class="pb-wait-w">Waiting. </span>Resume</> : 'Wait'}</span>
    </button>
  )
}

/** Does this key press toggle Wait? W, or Space, unmodified, not repeating, and not meant for something that owns the key (a line being typed, a button, a link, a dialog, the cinema's Space). */
export function waitKeyApplies(e: { key: string; repeat?: boolean; defaultPrevented?: boolean; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean; shiftKey?: boolean; target?: unknown }): boolean {
  if (ui.get().modal) return false
  if (e.key.toLowerCase() === 'w') return !e.shiftKey && shortcutApplies(e, 'w')
  return confirmKeyApplies({ ...e, key: e.key === ' ' ? ' ' : '?' }) && !cinema.get().active // Space belongs to the cinema while it plays
}
function useWaitKeys(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!paceUi.get().agents || effectiveMode() !== 'flow' || !waitKeyApplies(e)) return
      e.preventDefault()
      toggleWait()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}

/** The Pace row of the Playback popover: Flow | Step. */
function PaceRow() {
  const mode = useStore(paceUi, (u) => effectiveMode(u))
  return (
    <div class="pbm-grp" role="group" aria-label="Pace of the AI and bot players">
      <span class="pbm-k">Pace</span>
      <span class="pbm-seg">
        <button type="button" class={mode === 'flow' ? 'on' : ''} aria-pressed={mode === 'flow'} title="Flow: the game keeps moving by itself; press W (or Wait) to stop it" onClick={() => setPaceMode('flow')}>Flow</button>
        <button type="button" class={mode === 'step' ? 'on' : ''} aria-pressed={mode === 'step'} title="Step: the table stops before every bot or agent action until you press Confirm" onClick={() => setPaceMode('step')}>Step</button>
      </span>
      <span class="pbm-hint">{mode === 'flow' ? 'The game keeps moving. Press W (or Wait) to stop it and talk.' : 'The table stops before every move of the others; you press Confirm.'}</span>
    </div>
  )
}

/** The ring that runs out: the note closes by itself when it is empty. Restarts (keyed) when the note is extended; the length is set in ms. */
function Ring(p: { note: FlowNote }) {
  return (
    <svg class="pb-ring" width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <circle class="pb-ring-bg" cx="12" cy="12" r="9" fill="none" stroke-width="3" />
      <circle key={p.note.run} class="pb-ring-fg" cx="12" cy="12" r="9" fill="none" stroke-width="3" style={{ '--dur': `${Math.max(1, p.note.durationMs)}ms` }} />
    </svg>
  )
}

/** A note: a negotiation window that opened by itself because this moment concerns you. Calm: one line, a ring, "Go on". Typing in the chat keeps it open. */
function NoteLine(p: { note: FlowNote }) {
  const note = p.note
  const s = useStore(session, (x) => x.state)
  const fam = s && note.seat !== null ? assignFamilies(s)[note.seat] : null
  // typing anywhere in a field (the chat line, a whisper) keeps the window open
  useEffect(() => {
    const onInput = (e: Event) => {
      const t = e.target as { closest?: (q: string) => unknown } | null
      if (t?.closest?.('input, textarea, [contenteditable="true"]')) extendNote()
    }
    document.addEventListener('input', onInput, true)
    return () => document.removeEventListener('input', onInput, true)
  }, [note.id])
  return (
    <div class="pb-stop pb-note" style={{ '--fam': fam?.colour ?? 'var(--accent)' }} role="region" aria-label="Negotiation window" data-pace="note" data-kind={note.kind} title={`${note.headline}. ${note.why}. It closes by itself; typing in the chat keeps it open, Wait freezes the table.`}>
      <span class="pb-who">
        <Ring note={note} />
        {fam ? <span class="pb-piece" aria-hidden="true"><FamilyPiece family={fam.id} design={note.seat ?? 0} size={28} title="" /></span> : null}
        <span class="pb-txt">
          <span class="pb-head" role="status" aria-live="polite">{note.headline}</span>
          <span class="pb-sub">{note.why}. Talk now, or let it go.</span>
        </span>
      </span>
      <button type="button" class="pb-go" onClick={() => endNote()} aria-label="Go on without talking" title="Close this window now">Go on</button>
    </div>
  )
}

/** What Wait is holding: who is about to act (kind only; the decision is not shown). */
function WaitingLine(p: { parked: Parked | null }) {
  const s = useStore(session, (x) => x.state)
  const parked = p.parked
  if (!s || !parked) return null
  const w = holdWords(s, { seat: parked.seat ?? 0, actor: parked.actor, phaseStart: false, phase: parked.phase, pendingKind: parked.pendingKind })
  const fam = parked.actor === 'crown' || parked.seat === null ? null : assignFamilies(s)[parked.seat]
  return (
    <div class="pb-stop pb-frozen" style={{ '--fam': fam?.colour ?? 'var(--accent)' }} role="region" aria-label="The table is frozen" data-pace="waiting">
      <span class="pb-who">
        {fam ? <span class="pb-piece" aria-hidden="true"><FamilyPiece family={fam.id} design={parked.seat ?? 0} size={28} title="" /></span> : null}
        <span class="pb-txt">
          <span class="pb-head" role="status" aria-live="polite">{w.headline}</span>
          <span class="pb-sub">{parked.stage === 'ready' ? 'It has decided; the move waits for you.' : 'Held. Talk, whisper, make offers, then Resume.'}</span>
        </span>
      </span>
    </div>
  )
}

/** The stop, in one line: who is about to do what, and the big Confirm button at the end of the bar (Fitts, Serial Position). Space / Enter confirm; a new stop takes the keyboard focus. */
function StopLine(p: { hold: PaceHold }) {
  const hold = p.hold
  const s = useStore(session, (x) => x.state)
  const viewer = useStore(session, (x) => x.viewer)
  const noHumans = useStore(session, (x) => humanSeats(x).length === 0)
  const chat = useStore(agentUi, (x) => x.chat)
  const btn = useRef<HTMLButtonElement>(null)
  const open = hold.stage === 'open'
  useConfirmKeys(open)
  useEffect(() => {
    const a = document.activeElement
    if (open && (!a || a === document.body) && btn.current) btn.current.focus({ preventScroll: true })
  }, [hold.id, open])
  useEffect(() => {
    const d = dock.get()
    if (open && d.narrow && d.sheet === 'full') setSheet('half')
  }, [hold.id, open])
  if (!s) return null
  const w = holdWords(s, hold)
  const fam = hold.actor === 'crown' ? null : assignFamilies(s)[hold.seat]
  const seen = chat.filter((m) => visibleInUi(m, viewer, noHumans))
  const n = newMessagesSince(seen, hold.chatBase, viewer, noHumans)
  const asked = hold.asked.map((id) => playerName(s, id))
  const status = !open ? 'Closing the table: the last answers come in, then the move is made.'
    : hold.polling ? 'The players are being asked whether it is worth speaking…'
    : asked.length ? `${asked.join(', ')} ${asked.length === 1 ? 'was' : 'were'} asked whether it was worth speaking.` : 'Nobody needed asking at this stop.'
  const sub = !open ? 'Closing…' : hold.polling ? 'Asking the table…' : hold.phaseStart ? 'Negotiate first' : 'Talk first, then Confirm'
  return (
    <div class={`pb-stop${open ? '' : ' closing'}`} style={{ '--fam': fam?.colour ?? 'var(--accent)' }} role="region" aria-label="Table open" aria-busy={!open || hold.polling} data-pace="stop" data-seat={hold.seat}
      title={`${w.kicker}. ${w.phaseTitle}, turn ${hold.turn}. ${status} Talk, whisper, make offers, play cards or call in promises first. Nothing moves until you press Confirm.`}>
      <span class="pb-who">
        <span class="pb-piece" aria-hidden="true"><FamilyPiece family={fam?.id ?? 'crown'} design={hold.seat} size={28} title="" /></span>
        <span class="pb-txt">
          <span class="pb-head" role="status" aria-live="polite">{w.headline}</span>
          <span class="pb-sub">{hold.polling || !open ? <i class="pb-spin" aria-hidden="true" /> : null}{sub}</span>
        </span>
      </span>
      {n > 0 ? <button type="button" class="pb-new" onClick={() => openChatTab('chat')} aria-label={`${n} new ${n === 1 ? 'message' : 'messages'}: open the chat`} title="Open the chat">{n} new</button> : null}
      <button type="button" class="pb-confirm" ref={btn} disabled={!open} onClick={() => confirmPace()} title="Let it go: the seat decides now (shortcut: Space or Enter)" aria-keyshortcuts="Space Enter">
        <PlayArrow size={18} /> <span>Confirm</span>
      </button>
    </div>
  )
}

function SkipRow() {
  const hasHuman = useStore(paceUi, (u) => u.human)
  const open = useStore(paceUi, (u) => u.hold?.stage === 'open')
  if (!hasHuman) return null
  return <button type="button" class="pbm-act wide" disabled={!open} onClick={skipToMyTurn} title="Let the AI and bot players play on by themselves until you have to decide">Skip to my turn</button>
}

/** Z1 centre: [Wait] [Playback v] and one line: a note (Flow, only when the moment concerns you), what Wait holds, or in Step who is about to act and the big Confirm.
 * Everything else about playback (pace Flow | Step, speed, pause, replay, camera) is in the popover. */
export function PlaybackBar() {
  const agents = useStore(paceUi, (u) => u.agents)
  const hold = useStore(paceUi, (u) => u.hold)
  const note = useStore(paceUi, (u) => u.note)
  const waiting = useStore(paceUi, (u) => u.waiting)
  const parked = useStore(paceUi, (u) => u.parked)
  const mode = useStore(paceUi, (u) => effectiveMode(u))
  const over = useStore(session, (x) => !!x.state && x.state.phase === 'over')
  const pace = agents && !over
  const flow = pace && mode === 'flow'
  useWaitKeys()
  // the game ended or a game without agents: nothing stays frozen
  useEffect(() => { if (!pace) setWaiting(false) }, [pace])
  return (
    <div class={`pb${pace && (hold || note || waiting) ? ' holding' : ''}${waiting ? ' waiting' : ''}`} role="group" aria-label="Playback" data-hud="playback">
      {flow ? <WaitButton /> : null}
      <PlaybackMenu lead={pace ? <PaceRow /> : null} extra={pace && hold ? <SkipRow /> : null} />
      {flow && note && !waiting ? <NoteLine note={note} /> : null}
      {flow && waiting ? <WaitingLine parked={parked} /> : null}
      {pace && mode === 'step' && hold ? <StopLine hold={hold} /> : null}
    </div>
  )
}

export function PaceBar() {
  const agents = useStore(paceUi, (u) => u.agents)
  const hold = useStore(paceUi, (u) => u.hold)
  const over = useStore(session, (x) => !!x.state && x.state.phase === 'over')
  if (!agents || over) return null
  return (
    <div class={`pace${hold ? ' holding' : ''}`} data-pace="bar">
      <PaceSwitch />
      {hold ? <Stop hold={hold} /> : null}
    </div>
  )
}
