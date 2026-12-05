// The cinema player: while the last move's beats play, ONE cluster at the bottom centre of the table (data-hud="cinema") says what is happening.
//   Auto (default): the moments advance BY THEMSELVES (readable cadence from the speed setting, a progress ring on Next, the event tile is read for words/4 seconds), the
//   person intervenes: Hold (H / W) freezes the countdown, Space / click on the board / → = next now, Esc = skip all. Operation results do not come here at all (ambient.ts).
//   Click-through: the old behaviour, [Skip event] [Skip all] [Play on] [Next], Space / Enter / → = Next, holding Space plays the rest of the event / line.
// The bar: progress ("Events in India, event 2 of 3, step 4/9"), the narration line, the controls, Auto | Click, Full | Brief and, in Revenue, the ledger strip.
// The event tile lies over the map until read (EventCard), the camera frames every beat's
// places (camera.ts), the board itself shows the beat's snapshot (kit.tsx useGameView) so the existing pieces hop, glide and drop between consecutive snapshots,
// and CinemaFx adds what a snapshot cannot show: rings, arrows, coin flights, dice, badges. Nothing here changes the game. See NOTES/cinema.md.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import type { GameState } from '../../../../../engine/src/types.js'
import { createPortal } from 'preact/compat'
import { REGION_BBOX } from '../../../boardLayout.js'
import type { Pt, Rect } from '../../../boardLayout.js'
import { assignFamilies } from '../../../lib/families.js'
import { useStore } from '../../../lib/store.js'
import { paceUi } from '../../../agents/pace.js'
import { ui } from '../../../ui.js'
import { FamilyPiece } from '../../TablePieces.js'
import { closeChat } from '../chat_state.js'
import { chatPop } from '../chat_state.js'
import { dock, dockPads, type DockState } from '../dock_state.js'
import { effectiveSpeed, ms } from '../motion.js'
import { FIT, anchorsBBox, focusRect, scaleOf, setView, tableView } from '../view.js'
import { beatFocus, atLeast, beatActor } from './camera.js'
import { cinema, currentBeat, groupOf, endCinema, holdCinema, nextBeat, playerMounted, prevViewOf, progressOf, reopenCard, segRange, setAuto, setCinemaMode, setCinemaPlay, skipAll, skipEvent, drawBeatOf, type CinemaState } from './cinema_state.js'
import { ambient, ambientPlan } from './ambient.js'
import { beatDwell, cardReadMs, createCountdown } from './cinema_flow.js'
import { CinemaFx } from './CinemaFx.js'
import { EventCard, boardToScreen } from './EventCard.js'
import { Ledger } from './Ledger.js'
import { headline, ledgerUpTo, narration, tileCard } from './narrate.js'
import { planFx } from './fx_plan.js'
import './cinema_dev.js'
import '../../../styles/table_cinema.css'

/** Marks the table shell while the cinema plays (the stylesheet fades the decision dock and puts the board's own hotspots to sleep). */
function useShellMark(): void {
  useLayoutEffect(() => {
    const el = document.querySelector('.tshell')
    el?.setAttribute('data-cinema', 'on')
    return () => el?.removeAttribute('data-cinema')
  }, [])
}

/** The decision dock steps aside while the cinema plays (the board gets the room: wide screens fold the panel, narrow ones drop the sheet to its headline) and comes back after. Not remembered: dock.set only. */
function useDockAway(): void {
  useLayoutEffect(() => {
    const d = dock.get()
    let back: Partial<DockState> | null = null
    if (d.narrow) { if (d.sheet !== 'peek') { back = { sheet: d.sheet }; dock.set({ sheet: 'peek', dragH: null }) } }
    else if (d.mode === 'open') { back = { mode: 'open', autoFolded: false }; dock.set({ mode: 'min', autoFolded: false }) }
    // the dock opens its sheet by itself for a decision that is answered on it (Dock.tsx): while the cinema plays the decision waits, so the sheet is put back down
    const keep = dock.subscribe(() => { const x = dock.get(); if (x.narrow && x.sheet !== 'peek') dock.set({ sheet: 'peek', dragH: null }) })
    return () => { keep(); if (back) dock.set(back) }
  }, [])
}

/** Is a keyboard event for the cinema (not for a field being typed in, not for a button elsewhere that the key would press)? */
const FIELD = 'input, textarea, select, [contenteditable="true"], [role="textbox"]'
function keyIsOurs(e: KeyboardEvent): boolean {
  if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return false
  const t = e.target as HTMLElement | null
  if (t?.closest?.(FIELD)) return false
  if (t?.closest?.('.shield, .modal-backdrop, [data-hud="chat"], [data-hud="menu-pop"], [data-hud="playback-pop"]')) return false
  // a focused button / link outside the cinema takes Space / Enter for itself; ours (the Next button, the card's Continue) are clicked natively
  if (t?.closest?.('button, a[href], summary') && !t.closest('[data-hud="cinema"], .cin-dim')) return false
  return true
}
/** Clicks on these never count as "click anywhere to go on" (buttons, the hud, dialogs, the people's popovers). */
const NOT_A_SKIP = 'button, a, input, textarea, select, summary, label, [data-hud], .cin-dim, .cin-card-text, .shield, .modal-backdrop, [role="dialog"], [role="button"]'
/** The table's global Wait (top bar / W / Space) also freezes a replay that plays: the replay is part of the table. (flow_verify) */
function useWaitHold(): void {
  const waiting = useStore(paceUi, (u) => u.waiting)
  const active = useStore(cinema, (c) => c.active)
  useEffect(() => { if (active) holdCinema(waiting) }, [waiting, active])
}
function useCinemaKeys(): void {
  useEffect(() => {
    let holding = false
    let t0 = 0
    let downAt: { x: number; y: number } | null = null
    const ours = (e: KeyboardEvent): boolean => {
      const c = cinema.get()
      if (!c.active || !keyIsOurs(e)) return false
      const t = e.target as HTMLElement | null
      // inside the cinema's own buttons the browser clicks them itself (one press = one click)
      if (t?.closest?.('[data-hud="cinema"], .cin-dim') && t.closest('button') && (e.key === ' ' || e.key === 'Enter')) return false
      return true
    }
    const down = (e: KeyboardEvent) => {
      const c = cinema.get()
      if (e.key === 'ArrowRight' && keyIsOurs(e) && c.active) { e.preventDefault(); nextBeat(); return }
      // Esc = skip all; H / W = hold (auto only: in click-through nothing is counting down)
      if (e.key === 'Escape' && c.active && keyIsOurs(e)) { e.preventDefault(); skipAll(); return }
      if ((e.key === 'h' || e.key === 'H' || e.key === 'w' || e.key === 'W') && c.active && c.play === 'auto' && keyIsOurs(e) && !e.repeat) { e.preventDefault(); holdCinema(); return }
      if (e.key !== ' ' && e.key !== 'Enter') return
      if (!ours(e)) return
      e.preventDefault()
      if (e.repeat) {
        // held (click-through): play the rest of this event / line on its own (not through the event card, which has to be read)
        if (!holding && c.play === 'click' && Date.now() - t0 > 380) { holding = true; if (!c.cardOpen) setAuto(true) }
        return
      }
      t0 = Date.now()
      holding = false
      nextBeat()
    }
    const up = (e: KeyboardEvent) => {
      if (e.key === ' ' && cinema.get().active && keyIsOurs(e) && !(e.target as HTMLElement | null)?.closest?.('[data-hud="cinema"], .cin-dim')) e.preventDefault() // the key-up must not press a focused button
      if ((e.key === ' ' || e.key === 'Enter') && holding) { holding = false; setAuto(false) }
    }
    // a click on the board itself (not a drag of the camera, not a button) goes on to the next moment, like a hand sweeping the table
    const pd = (e: PointerEvent) => { downAt = { x: e.clientX, y: e.clientY } }
    const click = (e: MouseEvent) => {
      const c = cinema.get()
      if (!c.active || c.play !== 'auto' || e.defaultPrevented) return
      const t = e.target as HTMLElement | null
      if (!t?.closest?.('.table-vp') || t.closest(NOT_A_SKIP)) return
      if (downAt && Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 6) return
      nextBeat()
    }
    window.addEventListener('keydown', down, true)
    window.addEventListener('keyup', up, true)
    window.addEventListener('pointerdown', pd, true)
    window.addEventListener('click', click)
    return () => { window.removeEventListener('keydown', down, true); window.removeEventListener('keyup', up, true); window.removeEventListener('pointerdown', pd, true); window.removeEventListener('click', click) }
  }, [])
}

/** The part of the table's camera work that is the cinema's: frame what the beat is about; in Play-on a hand-placed camera is left alone for a few seconds. */
function frameFor(c: CinemaState): Rect | null {
  const beat = currentBeat(c)
  if (!beat) return null
  const prev = prevViewOf(c)
  if (beat.kind === 'event_draw') {
    const dd = beat.data as { region?: string | null; tileType?: string }
    const r = (dd.tileType === 'foreign_invasion' || dd.tileType === 'shuffle' ? null : dd.region) as keyof typeof REGION_BBOX | null | undefined
    if (!c.cardOpen && r && REGION_BBOX[r]) return atLeast(REGION_BBOX[r], 640, 380) // the card is aside: look at where it strikes
    return beatFocus(beat, prev).frame // the whole map, the card lies over it
  }
  const f = beatFocus(beat, prev).frame
  return f ? atLeast(f, 640, 380) : null
}
/** Room for the bar: the frame grows on the side the bar will sit on, so what the beat is about (the Balance pawn on the bottom track, a ringed office) is not under it. */
function withBarRoom(r: Rect, c: CinemaState): Rect {
  if (c.cardOpen || dock.get().narrow) return r
  const t = tableView.get()
  const barH = (ledgerUpTo(c.beats, c.idx).lines.length ? 126 : 86) + 16
  let e = 0
  for (let i = 0; i < 3; i++) {
    const k = Math.min(t.vw / (r.w + 140), t.vh / (r.h + 140 + e))
    e = Math.max(0, barH / k - 70)
  }
  if (e <= 0) return r
  return chooseSide(c, barH - 16) === 'top' ? { x: r.x, y: r.y - e, w: r.w, h: r.h + e } : { x: r.x, y: r.y, w: r.w, h: r.h + e }
}
function decisionNames(): string[] {
  const t = ui.get().boardTargets
  return t.focus ?? (t.anchors ? Object.keys(t.anchors) : [])
}
function useCameraFollow(c: CinemaState): void {
  const lock = useRef(0)
  useEffect(() => {
    const vp = document.querySelector('.table-vp')
    const on = () => { lock.current = Date.now() + 5000 }
    vp?.addEventListener('pointerdown', on, true)
    vp?.addEventListener('wheel', on, true)
    return () => { vp?.removeEventListener('pointerdown', on, true); vp?.removeEventListener('wheel', on, true) }
  }, [])
  useEffect(() => {
    if (c.auto && Date.now() < lock.current) return
    const r = frameFor(c)
    if (r) focusRect(withBarRoom(r, c), 70, true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c.seq])
  // the end: the camera goes back to what the decision now pending is about (or the whole board)
  useEffect(() => () => {
    const names = decisionNames()
    const box = names.length ? anchorsBBox(names) : null
    if (box) focusRect(box, 140, true)
    else setView(FIT, true)
  }, [])
}

/** The bar sits at the bottom of the board, but a beat that happens down there (the Balance track, the bottom offices) would be hidden behind it: then it goes to the top. Judged on screen with the camera's TARGET view. */
function chooseSide(c: CinemaState, barH: number): 'bottom' | 'top' {
  const beat = currentBeat(c)
  if (!beat || c.cardOpen || dock.get().narrow) return 'bottom' // a phone's board is short: the room under it is free
  const f = beatFocus(beat, prevViewOf(c))
  const rects = f.rings.map((r) => r.rect)
  if (!rects.length) return 'bottom'
  const W = window.innerWidth
  const H = window.innerHeight
  const padR = dockPads().r
  const padB = dockPads().b
  const bw = Math.min(760, W - padR - 2 * (40 + 24))
  const left = (W - padR - bw) / 2
  const slotBottom = { x0: left, x1: left + bw, y0: H - padB - 12 - barH, y1: H - padB - 12 }
  const slotTop = { x0: left, x1: left + bw, y0: 44 + 12, y1: 44 + 12 + barH }
  const cover = (slot: typeof slotBottom): number => {
    let sum = 0
    for (const r of rects) {
      const a = boardToScreen([r.x, r.y])
      const b = boardToScreen([r.x + r.w, r.y + r.h])
      const w = Math.min(b.x, slot.x1) - Math.max(a.x, slot.x0)
      const h = Math.min(b.y, slot.y1) - Math.max(a.y, slot.y0)
      const area = Math.max(1, (b.x - a.x) * (b.y - a.y))
      if (w > 0 && h > 0) sum += (w * h) / area // the FRACTION of each ringed thing the bar would hide: a small pawn under it counts as much as a big box half under it
    }
    return sum
  }
  return cover(slotBottom) > cover(slotTop) ? 'top' : 'bottom'
}

/** A family's purse is off the printed board: its chip in the strip. A coin on its way there flies out of the bottom of the camera, above the chip (a board point). */
function offboardPoint(anchor: string, s: GameState): Pt | null {
  const m = /^(?:player|firm):(\d+)$/.exec(anchor)
  if (!m || typeof document === 'undefined') return null
  const fam = assignFamilies(s)[Number(m[1])]
  const chips = [...document.querySelectorAll<HTMLElement>('.matchips .matchip')]
  const chip = chips.find((el) => (el.getAttribute('aria-label') ?? '').startsWith(`${fam?.isCrown ? 'The Crown' : fam?.name ?? ''} family mat`))
  const vp = document.querySelector('.table-vp')?.getBoundingClientRect()
  if (!chip || !vp) return null
  const r = chip.getBoundingClientRect()
  const v = tableView.get()
  const k = scaleOf(v)
  return [v.cx + (r.left + r.width / 2 - vp.left - v.vw / 2) / k, v.cy + (v.vh / 2 + 30) / k]
}

/** Play on (click-through only): after a beat's dwell the next one comes, until the end of the current event / line. */
function useAutoplay(c: CinemaState): void {
  useEffect(() => {
    if (!c.auto || c.cardOpen || c.play !== 'click') return
    const [, z] = segRange(c.beats, c.idx)
    if (c.idx >= z) { setAuto(false); return }
    const b = c.beats[c.idx]
    const dice = b && /_roll$|^storm|^event_dice|^london/.test(b.kind)
    const t = setTimeout(nextBeat, Math.max(260, ms(dice ? 1500 : 1000)))
    return () => clearTimeout(t)
  }, [c.auto, c.idx, c.seq, c.cardOpen, c.play])
}

const reducedMotion = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
/** How long the moment on screen stays before Auto moves on: the event card is read (words / 4 per second, 2.5 to 7 s, plus its flip), a beat dwells by the speed setting. */
function dwellOf(c: CinemaState): number {
  const beat = currentBeat(c)
  if (!beat) return 0
  if (c.cardOpen) {
    const d = c.beats[drawBeatOf(c.beats, c.idx)]
    const card = d ? tileCard(d) : null
    return (card ? cardReadMs(card) : 2500) + ms(560)
  }
  return beatDwell(beat, effectiveSpeed(), reducedMotion())
}
/** Auto: the countdown that ends the moment by itself. Held (Hold / H), or the tab hidden: it stands still and carries on from where it stood. */
function useAutoAdvance(c: CinemaState, dur: number): boolean {
  const [hidden, setHidden] = useState(typeof document !== 'undefined' && document.hidden)
  useEffect(() => {
    const on = () => setHidden(document.hidden)
    document.addEventListener('visibilitychange', on)
    return () => document.removeEventListener('visibilitychange', on)
  }, [])
  const key = `${c.seq}:${c.cardOpen ? 1 : 0}`
  const cd = useRef<ReturnType<typeof createCountdown>>()
  if (!cd.current) cd.current = createCountdown(nextBeat)
  const paused = c.held || hidden
  const on = c.active && c.play === 'auto'
  useEffect(() => { cd.current!.sync(key, dur, on && !paused) }, [key, dur, on, paused])
  useEffect(() => () => cd.current?.stop(), [])
  return paused
}

/** The progress ring: a circle that empties over the moment's time (CSS, paused with the countdown). */
function TimerRing(p: { k: string; dur: number; paused: boolean }) {
  return (
    <svg class="cin-timer" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <circle class="trk" cx="10" cy="10" r="8" />
      <circle key={p.k} class="arc" cx="10" cy="10" r="8" pathLength={1} style={{ animationDuration: `${p.dur}ms`, animationPlayState: p.paused ? 'paused' : 'running' }} />
    </svg>
  )
}

function Narration(p: { c: CinemaState }) {
  const beat = currentBeat(p.c)
  if (!beat) return null
  const actor = beatActor(beat)
  const fam = actor !== null ? assignFamilies(beat.state)[actor] : undefined
  const prog = progressOf(p.c.beats, p.c.idx)
  return (
    <div class="cin-text" aria-live="polite">
      <div class="cin-prog">{prog?.text ?? ''}</div>
      <div class="cin-line">
        {fam ? <span class="cin-who"><FamilyPiece family={fam.id} design={actor ?? 0} size={22} title="" /></span> : null}
        <span><b class="cin-head">{headline(beat)}.</b> {narration(beat)}</span>
      </div>
    </div>
  )
}

const SKIP_LABEL: Record<ReturnType<typeof groupOf>, string> = { events: 'Skip event', revenue: 'Skip revenue', london: 'Skip London', bonuses: 'Skip bonuses', upkeep: 'Skip upkeep', operation: 'Skip this' }
function Controls(p: { c: CinemaState; dur: number; paused: boolean }) {
  const { c } = p
  const [, z] = segRange(c.beats, c.idx)
  const last = c.idx >= c.beats.length - 1
  const atEnd = c.idx >= z
  const auto = c.play === 'auto'
  const skip = <button type="button" class="btn ghost" onClick={skipEvent} title={atEnd && !last ? 'Skip the next one too' : 'Jump to the end of this part'}>{SKIP_LABEL[groupOf(c.beats[c.idx]!)]}</button>
  const all = <button type="button" class="btn ghost" onClick={skipAll} title="Stop the replay and show the result (Esc)">Skip all{auto ? <> <kbd aria-hidden="true">Esc</kbd></> : null}</button>
  if (auto) {
    return (
      <div class="cin-ctl auto">
        <button type="button" class="btn ghost cin-hold" aria-pressed={c.held} onClick={() => holdCinema()} title="Freeze the replay so you can talk or think; press again to go on (H)">{c.held ? 'Resume' : 'Hold'} <kbd aria-hidden="true">H</kbd></button>
        {skip}
        {all}
        <button type="button" class="btn primary cin-next" onClick={nextBeat} title="Go on now (Space, or click the board)"><TimerRing k={`${c.seq}:${c.cardOpen ? 1 : 0}`} dur={p.dur} paused={p.paused} />{last ? 'Done' : 'Next'} <kbd aria-hidden="true">Space</kbd></button>
      </div>
    )
  }
  return (
    <div class="cin-ctl">
      {skip}
      {all}
      <button type="button" class="btn ghost cin-auto" aria-pressed={c.auto} onClick={() => setAuto(!c.auto)} disabled={atEnd} title="Play on by itself to the end of this event (or hold Space)">{c.auto ? 'Pause' : 'Play on'}</button>
      <button type="button" class="btn primary cin-next" onClick={nextBeat}>{last ? 'Done' : 'Next'} <kbd aria-hidden="true">Space</kbd></button>
    </div>
  )
}

function ModeToggle() {
  const mode = useStore(cinema, (x) => x.mode)
  const play = useStore(cinema, (x) => x.play)
  return (
    <div class="cin-modes">
      <div class="cin-mode" role="radiogroup" aria-label="How the replay plays">
        {(['auto', 'click'] as const).map((m) => <button key={m} type="button" role="radio" aria-checked={play === m} class={play === m ? 'on' : ''} onClick={() => setCinemaPlay(m)} title={m === 'auto' ? 'It goes on by itself; Hold or Space when you want to look' : 'One click for every moment'}>{m === 'auto' ? 'Auto' : 'Click'}</button>)}
      </div>
      <div class="cin-mode" role="radiogroup" aria-label="Replay detail">
        {(['full', 'brief'] as const).map((m) => <button key={m} type="button" role="radio" aria-checked={mode === m} class={mode === m ? 'on' : ''} onClick={() => setCinemaMode(m)} title={m === 'full' ? 'Every moment' : 'One moment per event or line'}>{m === 'full' ? 'Full' : 'Brief'}</button>)}
      </div>
    </div>
  )
}

function CinemaPlayer() {
  const c = useStore(cinema, (x) => x)
  const k = useStore(tableView, (v) => scaleOf(v))
  const [stage, setStage] = useState<Element | null>(null)
  useShellMark()
  useDockAway()
  useCinemaKeys()
  useWaitHold()
  useCameraFollow(c)
  useAutoplay(c)
  const dur = useMemo(() => dwellOf(c), [c.seq, c.cardOpen, c.active])
  const paused = useAutoAdvance(c, dur)
  const [side, setSide] = useState<'bottom' | 'top'>('bottom')
  const hasLedger = !!ledgerUpTo(c.beats, c.idx).lines.length
  useEffect(() => { setSide(chooseSide(c, hasLedger ? 126 : 86)) }, [c.seq, c.cardOpen])
  useLayoutEffect(() => { setStage(document.querySelector('.tshell .table-stage')) }, [])
  useEffect(() => { if (chatPop.get().open) closeChat() }, []) // the chat popover would sit on the cluster: one popover at a time, and the cinema is the one being watched
  const beat = currentBeat(c)
  const prev = prevViewOf(c)
  const plan = useMemo(() => (beat ? planFx(beat, prev, `s${c.seq}`, { offboard: (a) => offboardPoint(a, beat.state) }) : null), [c.seq])
  const draw = drawBeatOf(c.beats, c.idx)
  const drawBeat = draw >= 0 ? c.beats[draw] : null
  const ledger = beat ? ledgerUpTo(c.beats, c.idx) : null
  useEffect(() => { if (!beat) endCinema() }, [beat]) // nothing to show must never keep the table waiting
  if (!beat) return null
  return (
    <>
      {stage && plan ? createPortal(<CinemaFx key={c.seq} plan={plan} k={k} jumped={c.jumped} />, stage) : null}
      {drawBeat ? <EventCard key={`card${draw}`} beat={drawBeat} open={c.cardOpen} onContinue={nextBeat} onOpen={reopenCard} timer={c.play === 'auto' ? { k: `${c.seq}:${c.cardOpen ? 1 : 0}`, dur, paused, held: c.held, onHold: () => holdCinema() } : undefined} /> : null}
      {c.cardOpen ? null : (
        <div class={`cin-bar ${side}`} data-hud="cinema" role="region" aria-label="What just happened">
          {ledger && ledger.lines.length ? <Ledger lines={ledger.lines} balance={ledger.balance} start={ledger.start} /> : null}
          <Narration c={c} />
          <Controls c={c} dur={dur} paused={paused} />
          <ModeToggle />
        </div>
      )}
    </>
  )
}

/** The extras of Operation results (rings, arrows, badges) over the LIVE board: they never take the controls, nobody waits for them. */
function AmbientLayer() {
  const seq = useStore(ambient, (x) => x.seq)
  const k = useStore(tableView, (v) => scaleOf(v))
  const [stage, setStage] = useState<Element | null>(null)
  useLayoutEffect(() => { if (!stage && seq) setStage(document.querySelector('.tshell .table-stage')) }, [seq])
  if (!stage || !seq) return null
  const plan = ambientPlan(ambient.get())
  if (!plan.rings.length && !plan.arrows.length && !plan.drops.length && !plan.badges.length) return null
  return createPortal(<CinemaFx plan={plan} k={k} jumped={false} />, stage)
}

export function Cinema() {
  const active = useStore(cinema, (x) => x.active)
  useLayoutEffect(() => { playerMounted(1); return () => playerMounted(-1) }, [])
  return <>{active ? <CinemaPlayer /> : null}<AmbientLayer /></>
}
