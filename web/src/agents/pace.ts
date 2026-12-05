// PACE: Flow | Step, and WAIT.
//
// FLOW (the default) is how a real table plays: the game keeps moving at a readable pace by itself; the person intervenes, not the other way round. Nothing asks
// "Confirm". Two things can hold the table:
//   WAIT      a persistent control (top bar, key W / Space) that freezes the table at once. Calls to the models that are already in flight finish, but their
//             ACTIONS are held until Resume. While it is on, the person can talk, whisper, make offers, play cards.
//   a NOTE    a short negotiation window that opens BY ITSELF, only at moments that concern the person (pace_concern.ts: the decision names you, the Chairman splits
//             the Balance and you hold a treasury, a hiring vote you are in, an offer or a whisper aimed at you, a move that took something from you). It is a calm
//             banner with a countdown ring that runs out by itself (about 8 s); typing in the chat or a new line for you extends it; Wait freezes it; "Go on" ends it.
// The agents' own table-talk windows (windows.ts) run next to the game: in Flow the decider is held for them at most `windowCapMs` (6 s), unless Wait is on or the
// window concerns the person; late answers still arrive as chat.
//
// STEP (optional, in the Playback popover) is the old behaviour for people who want it: the table stops before every bot / agent action ("Table open") until Confirm.
//
//   windows.ts      Negotiation.pace = paceGate               (called from Negotiation.gate for a held decider, after its windows were opened)
//                   Negotiation.windowCapMs = flowWindowCapMs (Flow: do not hold the decider for slow table talk)
//   driver_session  runner: paceStepping() / paceEnd() / paceHumanTurn() / paceHoldPoint() (between a decision and its apply) / resetPace(why); build() -> setPaceGame()
//   PaceBar.tsx     the top bar's playback group: [Wait] [Playback v] and the banner (note | waiting | Step stop)
//
// PRIVACY: what the banner says comes from the PENDING DECISION's kind and the public state only (who decides, what kind of decision). It never reads a seat's memory,
// reasoning or chosen option: the decision has not been made yet.
import type { GameState, Pending, PlayerId } from '../../../engine/src/types.js'
import { humanize, playerName } from '../lib/format.js'
import { guideFor } from '../lib/guide/index.js'
import { createStore } from '../lib/store.js'
import { PHASE_INFO } from '../lib/phaseInfo.js'
import { humanSeats, session } from '../session.js'
import { decisionConcern, messageConcern, moveConcern, type Concern } from './pace_concern.js'
import { deciderOf } from './orchestrate.js'
import type { ChatMessage } from './types.js'
import type { NegWindow } from './windows.js'

// ───────────────────────────── the setting ─────────────────────────────
export type PaceMode = 'flow' | 'step'
export const PACE_KEY = 'jc2e.pace.v1'
export const isPaceMode = (v: unknown): v is PaceMode => v === 'flow' || v === 'step'
/** The words of an older version: Auto was the mode without stops, which is Flow now. */
const normalise = (v: unknown): PaceMode | null => (v === 'auto' ? 'flow' : isPaceMode(v) ? v : null)

function loadChoice(): PaceMode | null {
  try {
    return normalise(typeof localStorage !== 'undefined' ? localStorage.getItem(PACE_KEY) : null)
  } catch {
    return null // private mode / no storage: the default applies
  }
}

/** How long a window may stay open in Step mode (the person is in no hurry; late answers would be dropped after the usual 25 s). */
export const STEP_TIMEBOX_MS = 90000

/** Flow timing. The speed (Slow / Normal / Fast / Instant, the Playback popover) sets the gap between two moves of the others (session.botDelayMs) and, with it, how long a note
 * stays and how long the table waits for table talk. `scale` shrinks every duration (tests). */
export const FLOW = {
  noteMs: { slow: 10000, normal: 8000, fast: 5000, instant: 3000 },
  /** the most a decider is held for the agents' table-talk windows in Flow */
  windowCapMs: { slow: 6000, normal: 6000, fast: 4000, instant: 2500 },
  /** typing in the chat, or a line for you, keeps the note open this much longer (from now) */
  extendMs: 6000,
  /** a note never stays open longer than this in all */
  maxNoteMs: 30000,
  scale: 1,
}
export type SpeedKey = 'slow' | 'normal' | 'fast' | 'instant'
export const speedKeyOf = (ms: number): SpeedKey => (ms >= 800 ? 'slow' : ms >= 300 ? 'normal' : ms >= 100 ? 'fast' : 'instant')
const speedNow = (): SpeedKey => speedKeyOf(session.get().botDelayMs)
const scaled = (ms: number): number => Math.max(1, Math.round(ms * FLOW.scale))

export type HoldActor = 'agent' | 'bot' | 'crown'
export type HoldStage = 'open' | 'closing'
/** The Step stop. */
export interface PaceHold {
  id: number
  seat: PlayerId
  actor: HoldActor
  pendingId: number
  pendingKind: string
  turn: number
  phase: string
  /** the phase has just started: "Phase begins: negotiate first" */
  phaseStart: boolean
  /** the windows that opened with this stop are still being answered */
  polling: boolean
  /** the agents that were asked at this stop, known once the windows have answered (public: who was polled, never what they answered) */
  asked: PlayerId[]
  /** the newest chat id when the table opened: "N new messages" counts what came after it */
  chatBase: number
  since: number
  stage: HoldStage
}
/** What the table is holding back right now (public facts only). */
export interface Parked {
  seat: PlayerId | null
  actor: HoldActor
  pendingKind: string
  turn: number
  phase: string
  /** 'before': the seat has not decided yet. 'ready': it has decided and the move waits to be made. */
  stage: 'before' | 'ready'
  since: number
}
/** The auto-opened negotiation window: a banner with a countdown ring. */
export interface FlowNote {
  id: number
  /** bumped on every extension: the ring restarts on it */
  run: number
  kind: Concern['kind']
  human: PlayerId
  /** the seat the note is about (the one about to act, or who spoke), for its family piece */
  seat: PlayerId | null
  /** the line in bold: who is about to do what / what happened */
  headline: string
  /** why it concerns you */
  why: string
  since: number
  until: number
  /** the length of the current run of the ring, ms */
  durationMs: number
}
export interface PaceUi {
  /** the person's explicit choice (remembered); null = nothing chosen yet, the default (Flow) applies */
  choice: PaceMode | null
  /** the running game has agent seats (Pace exists only then) */
  agents: boolean
  /** ... and a person at the table */
  human: boolean
  /** a real UI is showing the table (a browser). Headless runs (tests, scripted games) have nobody to read a note, so none opens. */
  interactive: boolean
  /** "Skip to my turn" (Step): Flow until a person has to decide */
  skip: boolean
  /** the Step stop */
  hold: PaceHold | null
  /** Wait is on: the table is frozen until Resume */
  waiting: boolean
  /** the note on screen (Flow) */
  note: FlowNote | null
  /** what the runner is holding back right now because of Wait or a note */
  parked: Parked | null
}
export const paceUi = createStore<PaceUi>({ choice: loadChoice(), agents: false, human: false, interactive: typeof document !== 'undefined', skip: false, hold: null, waiting: false, note: null, parked: null })

/** The mode in force for the running game: the remembered choice, else Flow. Games without agents are always Flow (Pace does not exist for them). */
export function effectiveMode(u: PaceUi = paceUi.get()): PaceMode {
  if (!u.agents) return 'flow'
  return u.choice ?? 'flow'
}
/** The game stops before bot / agent actions right now (Step, and not skipping to the person's turn). */
export const paceStepping = (u: PaceUi = paceUi.get()): boolean => effectiveMode(u) === 'step' && !u.skip
/** Flow in force with a person who can read a note. */
const notesOn = (u: PaceUi = paceUi.get()): boolean => u.agents && u.human && u.interactive && effectiveMode(u) === 'flow'
const isHeld = (u: PaceUi = paceUi.get()): boolean => u.waiting || u.note !== null
/** The table is held right now: a Step stop, Wait, or a note (the runner's safety timer must not run past it). */
export const paceHolding = (): boolean => paceUi.get().hold !== null || isHeld()
/** Wait is on (the cinema and anything else that plays by itself may honour it). */
export const paceWaiting = (): boolean => paceUi.get().waiting

export function setPaceMode(mode: PaceMode | 'auto'): void {
  const m = normalise(mode)
  if (!m) return
  paceUi.set({ choice: m, skip: false })
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(PACE_KEY, m)
  } catch { /* not remembered */ }
  if (m === 'flow') release('go')
  else { endNote(); setWaiting(false) } // Step has its own stop: Wait and notes are Flow's
}
/** Flow until a person has to decide, then Step is back. Releases the stop on screen. */
export function skipToMyTurn(): void {
  const u = paceUi.get()
  if (!u.agents || !u.human) return
  paceUi.set({ skip: true })
  release('go')
}

// ───────────────────────────── Wait ─────────────────────────────
/** Everything the runner has parked on Wait / a note: released together by `recheck`. */
const parkedWaiters = new Set<(v: PaceVerdict) => void>()
function recheck(): void {
  if (isHeld()) return
  if (paceUi.get().parked) paceUi.set({ parked: null })
  const ws = [...parkedWaiters]
  parkedWaiters.clear()
  for (const w of ws) w('go')
}
/** Freeze the table (on) or let it go on (off). Only in a game with agents, in Flow. The calls in flight finish; their actions are held. */
export function setWaiting(on: boolean): boolean {
  const u = paceUi.get()
  if (on && !(u.agents && effectiveMode(u) === 'flow')) return false
  if (u.waiting === on) return on
  if (on) {
    endNote(false)
    paceUi.set({ waiting: true })
  } else {
    paceUi.set({ waiting: false })
    recheck()
  }
  return on
}
/** W / Space / the Wait button. Returns the new state. */
export function toggleWait(): boolean {
  return setWaiting(!paceUi.get().waiting)
}

/**
 * The runner calls this where an action is about to be made (before a held seat decides, and between a finished decision and its apply):
 * it resolves at once when nothing holds the table, else when Wait is off and the note is over. 'cancel' when the world was rewound meanwhile.
 */
export function paceHoldPoint(p: Omit<Parked, 'since' | 'stage'> & { stage?: Parked['stage'] }): Promise<PaceVerdict> {
  if (!isHeld()) return Promise.resolve('go')
  paceUi.set({ parked: { ...p, stage: p.stage ?? 'before', since: Date.now() } })
  return new Promise<PaceVerdict>((resolve) => parkedWaiters.add(resolve))
}

// ───────────────────────────── notes ─────────────────────────────
let noteSeq = 0
let noteTimer: ReturnType<typeof setTimeout> | null = null
const seen = new Set<string>()

function armNote(): void {
  if (noteTimer) clearTimeout(noteTimer)
  const n = paceUi.get().note
  if (!n) { noteTimer = null; return }
  noteTimer = setTimeout(() => endNote(), Math.max(0, n.until - Date.now()))
}
/** Close the note (time ran out, "Go on", Step, a person's turn, a rewind). `release` false: Wait takes over, nothing is let go. */
export function endNote(release = true): void {
  if (noteTimer) { clearTimeout(noteTimer); noteTimer = null }
  if (paceUi.get().note) paceUi.set({ note: null })
  if (release) recheck()
}
/** Keep the note open: the person is typing, or a line for them arrived. From now, never beyond `maxNoteMs` after it opened. */
export function extendNote(ms: number = scaled(FLOW.extendMs)): boolean {
  const n = paceUi.get().note
  if (!n) return false
  const now = Date.now()
  const until = Math.min(n.since + scaled(FLOW.maxNoteMs), Math.max(n.until, now + ms))
  if (until <= n.until) return true
  paceUi.set({ note: { ...n, run: n.run + 1, until, durationMs: until - now } })
  armNote()
  return true
}
function openNote(c: Concern, headline: string, seat: PlayerId | null): void {
  if (!notesOn() || seen.has(c.key)) return
  seen.add(c.key)
  if (seen.size > 600) for (const k of [...seen].slice(0, 200)) seen.delete(k)
  const u = paceUi.get()
  if (u.waiting) return // already frozen: the person has the table
  if (u.note) { extendNote(); return } // one note at a time: a second concern keeps the first one open a little longer
  const dur = scaled(FLOW.noteMs[speedNow()])
  const now = Date.now()
  paceUi.set({ note: { id: ++noteSeq, run: 0, kind: c.kind, human: c.human, seat, headline, why: c.why, since: now, until: now + dur, durationMs: dur } })
  armNote()
}

/** Is a person the one who has to decide right now (then the game waits for them anyway: no note)? */
function personDecides(s: GameState | null): boolean {
  if (!s || !s.pending) return false
  const d = deciderOf(s)
  return d !== null && session.get().seatKinds[d] === 'human'
}
/** A new table-talk line (from the agents' tables): an offer or a whisper for a person opens a note, unless they are the one to decide anyway. */
export function paceOnChat(m: ChatMessage): void {
  const u = paceUi.get()
  if (!notesOn(u)) return
  const s = session.get()
  if (personDecides(s.state)) return
  const c = messageConcern(m, humanSeats(s), (seat) => s.seatKinds[seat] === 'human')
  if (!c || !s.state) return
  const from = m.from === 'system' ? '' : playerName(s.state, m.from)
  openNote(c, c.kind === 'offer' ? `${from} has made you an offer` : `${from} is speaking to you`, typeof m.from === 'number' ? m.from : null)
}
/** The runner saw the open window of a person (it is their turn, or the game is over / rewound). */
export function paceHumanTurn(): void {
  if (paceUi.get().skip) paceUi.set({ skip: false })
  if (paceUi.get().note) endNote()
}

// ───────────────────────────── the stop (Step) ─────────────────────────────
let holdSeq = 0
let waiter: ((v: PaceVerdict) => void) | null = null
export type PaceVerdict = 'go' | 'cancel'

/** What the gate gives the hook (windows.ts PaceGateInfo, structurally). */
export interface PaceGateInfo {
  decider: PlayerId
  seatKind: 'agent' | 'bot' | 'crown'
  state: GameState
  windows: readonly NegWindow[]
  phaseStart: boolean
  /** resolves when the windows opened with this stop have all answered (or timed out) */
  settled: Promise<{ seats: PlayerId[] } | null>
  /** the newest chat message id when the table opened (the caller knows the chat) */
  chatBase?: number
  /** the state the previous gate call saw, and who made the move in between (Flow: did that move take something from a person?) */
  prev?: GameState | null
  actor?: PlayerId | null
}

/**
 * The hook the negotiation gate calls for a held (agent / bot) decider.
 *  Step:  the stop. Resolves 'go' when the person presses Confirm (or switches to Flow / skips to their turn), 'cancel' when the world was rewound.
 *  Flow:  resolves at once unless Wait is on or the moment concerns a person (then a note opens and it resolves when the note is over / Wait is off).
 * The Step hold stays on screen in stage 'closing' until `paceEnd()`.
 */
export function paceGate(info: PaceGateInfo): Promise<PaceVerdict> {
  if (!paceStepping()) return flowGate(info)
  const st = info.state
  const hold: PaceHold = {
    id: ++holdSeq,
    seat: info.decider,
    actor: info.seatKind,
    pendingId: st.pending?.id ?? -1,
    pendingKind: st.pending?.kind ?? '',
    turn: st.turn,
    phase: st.phase,
    phaseStart: info.phaseStart,
    polling: true,
    asked: [],
    chatBase: info.chatBase ?? 0,
    since: Date.now(),
    stage: 'open',
  }
  waiter?.('cancel') // a stale stop (should not happen): never leave a promise hanging
  paceUi.set({ hold })
  void info.settled.then((r) => {
    const h = paceUi.get().hold
    if (h && h.id === hold.id) paceUi.set({ hold: { ...h, polling: false, asked: (r?.seats ?? h.asked).filter((x) => x !== hold.seat) } })
  })
  return new Promise<PaceVerdict>((resolve) => {
    waiter = resolve
  })
}
function flowGate(info: PaceGateInfo): Promise<PaceVerdict> {
  const st = info.state
  if (notesOn() && st.pending) {
    const humans = humanSeats(session.get())
    const c = decisionConcern(st, info.decider, humans) ?? moveConcern(info.prev ?? null, st, info.actor ?? null, humans)
    if (c) {
      const hw = holdWords(st, { seat: info.decider, actor: info.seatKind, phaseStart: false, phase: st.phase, pendingKind: st.pending.kind })
      openNote(c, c.kind === 'lost' ? c.why : hw.headline, info.decider)
    }
  }
  return paceHoldPoint({ seat: info.decider, actor: info.seatKind, pendingKind: st.pending?.kind ?? '', turn: st.turn, phase: st.phase })
}
function release(v: PaceVerdict): boolean {
  const w = waiter
  if (!w) return false
  waiter = null
  const h = paceUi.get().hold
  if (h) paceUi.set({ hold: v === 'go' ? { ...h, stage: 'closing' } : null })
  w(v)
  return true
}
/** ▶ Confirm (Step): the held seat decides now. Returns false when nothing was waiting. */
export function confirmPace(): boolean {
  const h = paceUi.get().hold
  if (!h || h.stage !== 'open') return false
  if (session.get().botsPaused) session.set({ botsPaused: false }) // Confirm while paused is a Resume for this one move
  return release('go')
}
/** The runner is past the stop (the seat decided, or the decision went stale): take the bar down. */
export function paceEnd(): void {
  if (paceUi.get().hold) paceUi.set({ hold: null })
}
/** The game was rewound / replaced / left: no stop and no note survives it, and a skip is over. Wait stays (it is the person's own switch). Called by the session reset hook. */
export function resetPace(): void {
  release('cancel')
  if (noteTimer) { clearTimeout(noteTimer); noteTimer = null }
  seen.clear()
  const ws = [...parkedWaiters]
  parkedWaiters.clear()
  paceUi.set({ hold: null, skip: false, note: null, parked: null })
  for (const w of ws) w('cancel')
}
export function setPaceGame(agents: boolean, human: boolean): void {
  paceUi.set({ agents, human })
}
export function clearPaceGame(): void {
  resetPace()
  paceUi.set({ agents: false, human: false, waiting: false })
}
/** Timebox override for the negotiation windows (windows.ts `timeboxOverride`): in Step the table stays open, replies are not dropped after 25 s. */
export const paceTimeboxMs = (): number | null => (paceStepping() ? STEP_TIMEBOX_MS : null)
/** Flow: the most a decider is held for the agents' table talk (windows.ts `windowCapMs`); null = hold for all of it (Step, headless, no UI). */
export function flowWindowCapMs(): number | null {
  const u = paceUi.get()
  if (!u.agents || !u.interactive || effectiveMode(u) !== 'flow') return null
  return scaled(FLOW.windowCapMs[speedNow()])
}

// ───────────────────────────── the words ─────────────────────────────
/** What a pending decision IS, as a verb phrase after "is about to" (kinds only: never an option, never a choice). */
export const PHRASE: Record<string, string> = {
  setup_draft: 'pick a starting card',
  crown_choose: 'choose for the Crown',
  family_action: 'choose a family action',
  enlist_writer: 'enlist a writer',
  ops_chairman_action: 'allocate the Balance',
  ops_chairman_consent: 'answer a request for consent',
  ops_director_action: 'decide on a Special Envoy',
  ops_director_transfer: 'transfer a writer or ship',
  ops_director_envoy: 'choose the Envoy reward',
  ops_shipping_action: 'lease, fit or buy ships',
  ops_military_assign: 'assign the armies',
  ops_military_commander: 'appoint a commander',
  ops_military_transfer: 'move officers or regiments',
  ops_gg_action: 'act as Governor-General',
  ops_gg_choice: 'choose as Governor-General',
  ops_china_action: 'act in China',
  pres_next: 'choose which position acts next',
  pres_trade_regions: 'declare the regions to trade in',
  pres_trade_spend: 'decide how much to spend on dice',
  pres_trade_place: 'place a writer on an order',
  pres_trade_tie: 'break a tie in the trade',
  pres_alliance: 'decide on a local alliance',
  pres_alliance_consent: 'answer a request for an alliance',
  pres_deploy: 'deploy the army',
  pres_deploy_pieces: 'choose the pieces to deploy',
  pres_admin: 'run the Presidency',
  pres_admin_choose: 'choose for the Presidency',
  econ_dividends: 'decide on dividends',
  econ_retire: 'retire pensioners to prizes',
  econ_royal_protection: 'decide on royal protection',
  econ_upkeep: 'pay upkeep',
  events_defend: 'decide how to defend against an event',
  parl_law: 'choose a law for Parliament',
  parl_old_ideas: 'take a law from the discard pile',
  parl_policy: 'turn the policy dial',
  parl_fail_policy: 'turn the policy dial after a failed law',
  parl_vote: 'vote on the law',
  parl_continue: 'decide whether to vote again or resolve',
  parl_coalition: 'decide on a coalition',
  parl_special_call: 'answer the special call',
  // (flow_verify: these used to fall back to the engine's sentence, which read "is about to you cannot pay the window tax of £1; ...")
  parl_tax_return: 'return pieces to the supply to pay the tax',
  parl_window_return: 'return pieces to the supply to pay the window tax',
  parl_taxcoll: 'decide on a window tax',
  parl_taxcoll_consent: 'answer a request for consent to a window tax',
  parl_boc: 'decide on the Board of Control',
  parl_mo_appoint: 'appoint a Commander',
  parl_mo_consent: 'answer a request for consent to a Commander',
  parl_mo_demote: 'decide on demoting a Commander',
  parl_impeach_pick: 'pick an officeholder to impeach',
  parl_power_swap: 'swap two markers on the Power track',
  parl_war_army: 'choose a piece to return from the army',
  parl_war_ship: 'choose a ship to return',
  hiring_vote: 'vote for the Chairman',
  hiring_pick: 'pick who fills an office',
  hiring_consent: 'answer a request for consent to a hire',
  hiring_fallback: 'fill an office',
  london_retire: 'decide on a retirement',
  london_prestige: 'take or discard a card from the London Display',
  firms_action: 'run a firm',
  firms_strategy: 'set a firm’s strategy',
  firms_consent: 'answer a request for consent to a firm’s investment',
  firms_dividend: 'decide on a firm’s dividend',
  firms_emergency: 'deal with a firm in trouble',
  firms_special_retire: 'retire from a firm',
  cards_reroll_offer: 'decide whether to play a card',
  cards_cancel_offer: 'decide whether to play a card',
  cards_force_trade: 'decide whether to play a card',
  cards_fraud_offer: 'decide whether to play a card',
  crown_favor: 'answer the Crown’s favor window',
}

const lowerFirst = (s: string): string => (s ? s.charAt(0).toLowerCase() + s.slice(1) : s)
const clip = (s: string, n: number): string => (s.length <= n ? s : s.slice(0, Math.max(0, n - 1)).trimEnd() + '…')

/** The verb phrase for this pending decision: the table above, else the engine's own prompt in plain words (the part after "Name:"). */
export function actionPhrase(state: GameState, p: Pending): string {
  const known = PHRASE[p.kind]
  if (known) return known
  let t = humanize(String(p.prompt ?? '')).trim()
  const colon = t.indexOf(':')
  if (colon > 0 && colon < 40 && !/[?.]/.test(t.slice(0, colon))) t = t.slice(colon + 1).trim()
  t = t.replace(/[?.]+$/, '')
  void state
  return t ? clip(lowerFirst(t), 90) : 'decide'
}

export const ACTOR_TAG: Record<HoldActor, string> = { agent: 'agent', bot: 'bot', crown: 'the Crown' }

export interface HoldWords {
  /** "Hastings (agent) is about to allocate the Balance" */
  headline: string
  /** the kicker: "Table open" or, at the first stop of a phase, "Phase begins: negotiate first" */
  kicker: string
  /** the role in the plain words of the Guide ("The Chairman (Hastings)") */
  role: string
  /** the phase title, and the manifest key of its printed badge */
  phaseTitle: string
  badge: string | null
  name: string
}
/** Everything the bar says, from the public state and the kind of the pending decision. */
export function holdWords(state: GameState, hold: Pick<PaceHold, 'seat' | 'actor' | 'phaseStart' | 'phase' | 'pendingKind'>): HoldWords {
  const name = playerName(state, hold.seat)
  const p = state.pending
  const phrase = hold.actor === 'crown' ? 'act' : p && p.kind === hold.pendingKind ? actionPhrase(state, p) : (PHRASE[hold.pendingKind] ?? 'decide')
  let role = ''
  let badge: string | null = null
  try {
    const g = guideFor(state)
    role = g.text?.who ?? ''
    badge = g.phase.badge ?? null
  } catch { /* the guide never blocks the bar */ }
  const title = (PHASE_INFO as Record<string, { title: string }>)[hold.phase]?.title ?? hold.phase
  return {
    headline: hold.actor === 'crown' ? `The Crown is about to ${phrase}` : `${name} (${ACTOR_TAG[hold.actor]}) is about to ${phrase}`,
    kicker: hold.phaseStart ? 'Phase begins: negotiate first' : 'Table open',
    role,
    phaseTitle: title,
    badge,
    name,
  }
}

/** The lines that reached the person while the table was open: everything after the stop, public or addressed to / sent by the viewer, that the viewer did not write. */
export function newMessagesSince<M extends { id: number; from: PlayerId | 'system'; to: 'all' | PlayerId }>(chat: readonly M[], base: number, viewer: PlayerId | null, noHumans: boolean): number {
  let n = 0
  for (const m of chat) {
    if (m.id <= base || m.from === 'system') continue
    if (viewer !== null && m.from === viewer) continue
    if (!(m.to === 'all' || noHumans || (viewer !== null && m.to === viewer))) continue // someone else's whisper
    n++
  }
  return n
}
