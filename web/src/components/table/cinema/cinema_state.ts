// The cinema's state: the beats of the last apply(s), where the player is in them, and the few rules about how a person moves through them.
// UI-only: the real game state has already advanced (session.state is final); while the cinema is active the table draws the beat's SNAPSHOT instead
// (kit.tsx useGameView / useTable), the bot and agent runners wait (session.cinemaBusy), and the move feed stays quiet. A reload, an undo, a load
// or a new game simply ends it. See NOTES/cinema.md.
import { BEAT_GROUP, type Beat } from '../../../lib/beats_types.js'
import { createStore } from '../../../lib/store.js'
import { onSessionReset, session, setCinemaHook, type Session } from '../../../session.js'
import type { GameState } from '../../../../../engine/src/types.js'
import { effectiveSpeed } from '../motion.js'
import { clearAmbient, pushAmbient } from './ambient.js'
import { isAmbientApply, isBlockingBeat, isCinemaPlay, type CinemaPlay } from './cinema_flow.js'

/** Full: every moment. Brief: one moment per event / revenue line. Off: no cinema (the old instant resolve). (How it is played, by itself or one click per moment, is `play`.) */
export type CinemaMode = 'full' | 'brief' | 'off'
export const CINEMA_KEY = 'jc2e.cinema.v1'
export const CINEMA_PLAY_KEY = 'jc2e.cinema.play.v1'
export const isCinemaMode = (v: unknown): v is CinemaMode => v === 'full' || v === 'brief' || v === 'off'
function loadMode(): CinemaMode {
  try {
    const v = typeof localStorage !== 'undefined' ? localStorage.getItem(CINEMA_KEY) : null
    return isCinemaMode(v) ? v : 'full'
  } catch {
    return 'full'
  }
}

function loadPlay(): CinemaPlay {
  try {
    const v = typeof localStorage !== 'undefined' ? localStorage.getItem(CINEMA_PLAY_KEY) : null
    return isCinemaPlay(v) ? v : 'auto'
  } catch {
    return 'auto'
  }
}

export interface CinemaState {
  mode: CinemaMode
  /** auto (default): the beats advance by themselves, Operation results never block; click: one click per beat, everything blocks (the old behaviour) */
  play: CinemaPlay
  /** the person holds the replay (Hold / H): the countdown stands still until Resume */
  held: boolean
  active: boolean
  /** the beats being played (already filtered for Brief), oldest first */
  beats: Beat[]
  /** every beat of the apply(s), unfiltered (switching Full / Brief while playing re-filters from it) */
  all: Beat[]
  /** the one being shown; -1 only for a cinema that was started with nothing to show yet */
  idx: number
  /** the table as it stood before the first beat (shown at idx -1) */
  before: GameState | null
  /** the event tile is lying big over the map (the card step of an event_draw beat) */
  cardOpen: boolean
  /** plays on by itself until the end of the current event / line (Space held, or the Play button) */
  auto: boolean
  /** bumped on every move: effects (camera, dice, flights) restart on it */
  seq: number
  /** the last move jumped over beats (Skip event): no flights for it, the table just goes there */
  jumped: boolean
}

export const cinema = createStore<CinemaState>({ mode: loadMode(), play: loadPlay(), held: false, active: false, beats: [], all: [], idx: -1, before: null, cardOpen: false, auto: false, seq: 0, jumped: false })

let detailBeforeOff: CinemaMode = 'full'
/** The Replay switch: Auto | Click-through | Off (Off is the detail `off`; Auto / Click bring the remembered detail back). */
export type CinemaPlayChoice = CinemaPlay | 'off'
export const playChoiceOf = (c: Pick<CinemaState, 'mode' | 'play'>): CinemaPlayChoice => (c.mode === 'off' ? 'off' : c.play)
export function setCinemaPlay(p: CinemaPlayChoice): void {
  if (p === 'off') { const m = cinema.get().mode; if (m !== 'off') detailBeforeOff = m; setCinemaMode('off'); return }
  if (cinema.get().play !== p) {
    cinema.set({ play: p, held: false })
    try { localStorage.setItem(CINEMA_PLAY_KEY, p) } catch { /* not remembered */ }
  }
  if (cinema.get().mode === 'off') setCinemaMode(detailBeforeOff)
}
/** Hold / Resume (H, the Hold button): the replay's countdown stands still. */
export function holdCinema(on?: boolean): void {
  const c = cinema.get()
  if (!c.active) return
  const held = on ?? !c.held
  if (held !== c.held) cinema.set({ held })
}

export function setCinemaMode(mode: CinemaMode): void {
  const c = cinema.get()
  if (c.mode === mode) return
  cinema.set({ mode })
  if (mode === 'off') { if (c.mode !== 'off') detailBeforeOff = c.mode; endCinema(); clearAmbient() }
  else if (c.active) {
    // switched while playing: the beats still to come are re-filtered, the one on screen stays
    const list = mode === 'brief' ? briefFilter(c.all) : c.all
    const cur = c.beats[c.idx]
    let idx = cur ? list.indexOf(cur) : -1
    if (idx < 0 && cur) { const at = c.all.indexOf(cur); idx = list.findIndex((b) => c.all.indexOf(b) >= at); if (idx < 0) idx = list.length - 1 }
    cinema.set({ beats: list, idx: Math.max(0, idx) })
  }
  try {
    localStorage.setItem(CINEMA_KEY, mode)
  } catch {
    /* not remembered */
  }
}

// ───────────────────────────── pure helpers (tested) ─────────────────────────────
export type BeatGroup = (typeof BEAT_GROUP)[keyof typeof BEAT_GROUP]
export const GROUP_LABEL: Record<BeatGroup, string> = {
  events: 'Events in India', revenue: 'Revenue', london: 'London Season', bonuses: 'Bonuses', upkeep: 'Upkeep & Refresh', operation: 'Company Operation',
}
export const groupOf = (b: Beat): BeatGroup => BEAT_GROUP[b.kind] ?? 'events'
const eventNoOf = (b: Beat): number | undefined => {
  const n = (b.data as { eventNo?: unknown }).eventNo
  return typeof n === 'number' ? n : undefined
}
/** Beats that belong together: one event tile (its draw and everything it does), the whole Revenue, one London roll ... */
export const segKey = (b: Beat): string => {
  const g = groupOf(b)
  if (g !== 'events') return g
  const n = eventNoOf(b)
  return n === undefined ? 'events:storm' : `events:${n}`
}
/** [first, last] index of the segment that contains `i`. */
export function segRange(beats: readonly Beat[], i: number): [number, number] {
  if (!beats.length) return [0, 0]
  const k = Math.max(0, Math.min(beats.length - 1, i))
  const key = segKey(beats[k]!)
  let a = k
  let z = k
  while (a > 0 && segKey(beats[a - 1]!) === key) a--
  while (z < beats.length - 1 && segKey(beats[z + 1]!) === key) z++
  return [a, z]
}

/** What Brief keeps: events: the storm die, each tile's draw and its LAST moment; revenue: one moment per line (not the plain money / track moves); everything else: its results. */
export function briefFilter(beats: readonly Beat[]): Beat[] {
  const out: Beat[] = []
  beats.forEach((b, i) => {
    const g = groupOf(b)
    let keep = false
    if (g === 'events') {
      const last = i === beats.length - 1 || segKey(beats[i + 1]!) !== segKey(b)
      // the Elephant's march closes most tiles, but the RESULT (an invasion falls, orders close) is the moment before it: keep both
      let result = false
      if (!last && b.kind !== 'elephant') { let j = i + 1; while (j < beats.length && segKey(beats[j]!) === segKey(b) && beats[j]!.kind === 'elephant') j++; result = j >= beats.length || segKey(beats[j]!) !== segKey(b) }
      keep = b.kind === 'event_draw' || b.kind === 'storm' || last || result
    } else if (g === 'revenue') keep = !['money', 'standing', 'debt'].includes(b.kind)
    else if (g === 'operation') keep = !['trade_fill', 'deploy_start', 'deploy_loss'].includes(b.kind)
    else keep = true
    if (keep) out.push(b)
  })
  return out.length ? out : beats.slice(-1)
}

/** The snapshot the table should draw right now (null = the live state). */
export function viewOf(c: CinemaState): GameState | null {
  if (!c.active) return null
  return c.idx < 0 ? c.before : (c.beats[c.idx]?.state ?? c.before)
}
/** The snapshot shown just before the current one (what the animation comes from). */
export function prevViewOf(c: CinemaState): GameState | null {
  return c.idx <= 0 ? c.before : (c.beats[c.idx - 1]?.state ?? c.before)
}
export const currentBeat = (c: CinemaState = cinema.get()): Beat | null => (c.active ? (c.beats[c.idx] ?? null) : null)

export interface Progress { label: string; group: BeatGroup; event?: number; events?: number; step: number; steps: number; text: string }
/** "Events in India, event 2 of 3, step 4/9" */
export function progressOf(beats: readonly Beat[], idx: number): Progress | null {
  const b = beats[idx]
  if (!b) return null
  const [a, z] = segRange(beats, idx)
  const g = groupOf(b)
  const info = b.data as { eventNo?: number; eventTotal?: number }
  const event = g === 'events' ? info.eventNo : undefined
  const events = g === 'events' ? info.eventTotal : undefined
  const step = idx - a + 1
  const steps = z - a + 1
  const parts = [GROUP_LABEL[g]]
  if (event !== undefined && events !== undefined) parts.push(`event ${event} of ${events}`)
  parts.push(`step ${step}/${steps}`)
  return { label: GROUP_LABEL[g], group: g, event, events, step, steps, text: parts.join(', ') }
}

// ───────────────────────────── moving through the beats ─────────────────────────────
const beatCard = (b: Beat | undefined): boolean => b?.kind === 'event_draw'
/** The beat that drew the event tile the beat at `idx` belongs to (its card stays in the corner while the tile resolves), or -1. */
export function drawBeatOf(beats: readonly Beat[], idx: number): number {
  const b = beats[idx]
  if (!b || groupOf(b) !== 'events') return -1
  const key = segKey(b)
  for (let i = idx; i >= 0 && segKey(beats[i]!) === key; i--) if (beatCard(beats[i])) return i
  return -1
}

function go(i: number, jumped = false): void {
  const c = cinema.get()
  if (!c.active) return
  const idx = Math.max(0, Math.min(c.beats.length - 1, i))
  const b = c.beats[idx]
  const card = beatCard(b) && !jumped
  cinema.set({ idx, cardOpen: card, seq: c.seq + 1, jumped, auto: card ? false : c.auto })
}

/**
 * Take the beats of an apply. Returns true when the cinema took the move over (it blocks the table and narrates it).
 * In Auto, a move whose beats are all Operation-style results is NOT taken: its extras (rings, arrows, badges) are laid over the live board and the move feed carries on
 * (ticker, camera, flights, the agents hearing of it) and the table never waits. `blocking` forces the replay (the dev helpers).
 */
export function startCinema(beats: Beat[], before: GameState, opts: { blocking?: boolean } = {}): boolean {
  if (!beats.length) return false
  const c = cinema.get()
  if (!c.active && c.play === 'auto' && !opts.blocking && isAmbientApply(beats)) {
    pushAmbient(beats, before)
    return false
  }
  // an Operation move that ends the phase goes straight on into Bonuses / Revenue / Events: only the part that blocks is the replay, the Operation results before it are laid over the board (ambient)
  if (!c.active && c.play === 'auto' && !opts.blocking) {
    const f = beats.findIndex(isBlockingBeat)
    if (f > 0) {
      pushAmbient(beats.slice(0, f), before)
      return startCinema(beats.slice(f), beats[f - 1]!.state, { blocking: true })
    }
  }
  if (c.active) {
    // another apply while the cinema plays (a programmatic caller): its beats follow the ones still to be seen
    const all = [...c.all, ...beats]
    cinema.set({ all, beats: c.mode === 'brief' ? briefFilter(all) : [...c.beats, ...beats] })
    return true
  }
  const list = c.mode === 'brief' ? briefFilter(beats) : beats
  const first = list[0]
  cinema.set({ active: true, beats: list, all: beats, idx: 0, before, cardOpen: beatCard(first), auto: false, seq: c.seq + 1, jumped: false })
  return true
}

/** One moment forward. At the event card: closes the card (the tile goes to the corner). At the end: the cinema ends. */
export function nextBeat(): void {
  const c = cinema.get()
  if (!c.active) return
  if (c.cardOpen) { cinema.set({ cardOpen: false, seq: c.seq + 1, jumped: false }); return }
  if (c.idx >= c.beats.length - 1) { endCinema(); return }
  go(c.idx + 1)
}
/** Jump to the end of the current event / line (and, when already there, of the next one). */
export function skipEvent(): void {
  const c = cinema.get()
  if (!c.active) return
  const [, z] = segRange(c.beats, c.idx)
  if (c.idx < z) { go(z, true); return }
  if (c.cardOpen) { cinema.set({ cardOpen: false, seq: c.seq + 1, jumped: true }); return }
  if (z >= c.beats.length - 1) { endCinema(); return }
  go(segRange(c.beats, z + 1)[1], true)
}
export const skipAll = (): void => endCinema()
export function setAuto(auto: boolean): void {
  if (cinema.get().auto !== auto) cinema.set({ auto })
}
export function reopenCard(): void {
  const c = cinema.get()
  if (c.active && drawBeatOf(c.beats, c.idx) >= 0 && !c.cardOpen) cinema.set({ cardOpen: true, auto: false, seq: c.seq + 1 })
}

/** Leave the cinema: the table draws the live state again, the bots and agents are woken. */
export function endCinema(): void {
  if (!cinema.get().active) return
  cinema.set({ active: false, beats: [], all: [], idx: -1, before: null, cardOpen: false, auto: false, held: false, jumped: false, seq: cinema.get().seq + 1 })
  session.set({}) // wake startBotRunner and the agent runner (both listen to the session)
}

// ───────────────────────────── the hook the session calls ─────────────────────────────
let players = 0
/** <Cinema/> (the player) is on screen: only then may a cinema start (the classic dashboard has no player, so a game there never waits for one). */
export function playerMounted(delta: 1 | -1): void {
  players = Math.max(0, players + delta)
  if (players === 0) endCinema()
}
const reducedMotion = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
function wants(s: Session): boolean {
  if (typeof document === 'undefined' || players === 0) return false // headless (tests, scripted games) or no player: no cinema, no beats
  const c = cinema.get()
  if (c.mode === 'off') return false
  // Auto at the Instant pace: nobody wants to wait, the move feed narrates (reduced motion keeps a still, readable replay)
  if (c.play === 'auto' && effectiveSpeed() <= 0 && !reducedMotion()) return false
  return s.seatKinds.includes('human')
}
setCinemaHook({
  wants,
  busy: () => cinema.get().active,
  push: (beats, before) => startCinema(beats, before),
})
// undo / load / new game / leave: whatever was playing is moot
onSessionReset(() => { if (cinema.get().active) endCinema(); clearAmbient() })
