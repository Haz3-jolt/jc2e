// Game session: the single source of truth for the UI. Wraps the engine, keeps the action history (so a game is
// {config, actions} and can be replayed/undone/saved), runs bot seats, and tracks who may see private information.
import { chooseAction, makeRng } from '../../engine/src/bot.js'
import { apply, isOver, legalActions, legalSideActions, newGame } from '../../engine/src/engine.js'
import { checkInvariants } from '../../engine/src/invariants.js'
import type { Action, CrownDifficulty, GameConfig, GameLogEntry, GameState, PlayerId, ScenarioId } from '../../engine/src/types.js'
import type { Beat } from './lib/beats_types.js'
import { createStore } from './lib/store.js'
import { PLAYER_ONLY } from './lib/flags.js'
import { exportChat, importChat, resetChat } from './agents/chat.js' // table talk (agents/chat.ts): saved with the game

export type SeatKind = 'human' | 'bot' | 'agent'
/** An LLM seat (kind 'agent'): which model plays it and which persona archetype ('random' / undefined: seeded from the game seed; shown only after the game). */
export interface AgentSeatSetup {
  model: 'claude-sonnet-5-5' | 'claude-haiku-5-5'
  archetype?: string
}
export interface SeatConfig {
  name: string
  kind: SeatKind
  /** which of the six printed families this seat plays (lib/families.ts FamilyId); the engine only sees `name` */
  family?: string
  /** only for kind 'agent' (agents/driver_session.ts) */
  agent?: AgentSeatSetup
}
export type Mode = 'std' | 'solo' | 'two'
export interface NewGameSetup {
  scenario: ScenarioId
  mode: Mode
  seats: SeatConfig[] // human/bot seats (the Crown is never listed)
  difficulty: CrownDifficulty
  seed: number
  draftSetup: boolean
  crownRandomDeal: boolean
  /** agent seats (agents/driver_session.ts): difficulty of the seeded personas, and the free fake model (no API calls) */
  agentDifficulty?: 'novice' | 'standard' | 'sharp'
  agentFake?: boolean
}

export interface Session {
  setup: NewGameSetup | null
  config: GameConfig | null
  /** every action applied so far (human and bot); {config, actions} fully determines the game */
  actions: Action[]
  /** the player (seat) that made each action, parallel to `actions` (used by undo) */
  actors: (PlayerId | null)[]
  /** parallel to `actions`: actions applied inside one `batch()` share a non-zero group id, so one Undo takes the whole batch back (0 = not batched) */
  groups: number[]
  state: GameState | null
  options: Action[]
  side: Action[]
  lastLog: GameLogEntry[]
  error: string
  /** monotonically increasing: bumped on every state change (cheap change detection for components) */
  rev: number
  /** seat kinds by player id, aligned with state.players (Crown seat = 'crown') */
  seatKinds: ('human' | 'bot' | 'agent' | 'crown')[]
  /** the agent table's own save (memories, chat; agents/driver_session.ts) as loaded with the game; null when the game has no agents */
  agents: unknown | null
  viewer: PlayerId | null
  revealAll: boolean
  botDelayMs: number
  botsPaused: boolean
}

export const session = createStore<Session>({
  setup: null, config: null, actions: [], actors: [], groups: [], state: null, options: [], side: [], lastLog: [], error: '', rev: 0,
  seatKinds: [], agents: null, viewer: null, revealAll: false, botDelayMs: 450, botsPaused: false,
})

// ── hooks for the LLM agents (agents/driver_session.ts); everything agent-specific lives there ──
export type ResetReason = 'start' | 'undo' | 'load' | 'leave'
const resetHooks = new Set<(why: ResetReason) => void>()
/** Called synchronously after the game was replaced (start / load / leave) or rewound (undo): the agent table cancels in-flight model calls and rebuilds. Returns the unsubscribe. */
export function onSessionReset(fn: (why: ResetReason) => void): () => void {
  resetHooks.add(fn)
  return () => resetHooks.delete(fn)
}
function notifyReset(why: ResetReason): void {
  if (why !== 'undo') autoSteps.clear() // a new / loaded / left game: no step of the old one is a "forced step" any more
  for (const f of [...resetHooks]) {
    try { f(why) } catch { /* a hook must never break the game */ }
  }
}
let agentSaveProvider: (() => unknown) | null = null
/** The agent table's snapshot is written into every save (exportSave / autosave) while a provider is set. */
export function setAgentSaveProvider(fn: (() => unknown) | null): void {
  agentSaveProvider = fn
}
let botsDriven = false
/** true while another runner (the agent runner) plays the rule-bot seats too, so that they wait for the table talk before them: startBotRunner stands down. */
export function setBotsDriven(on: boolean): void {
  botsDriven = on
  if (!on) session.set({}) // wake startBotRunner
}

const SAVE_KEY = 'jc2e.save.v1'
// Autosave is scoped per browser tab (visual_fixes): every tab writes its own game under `jc2e.save.v1.<tab id>` (the id lives in sessionStorage, so it survives a reload of
// that tab but is not shared with other tabs), plus the shared 'last game' key above that the Setup screen's "Continue saved game" button offers. A reload resumes the
// tab's own game only; it never auto-resumes whatever another tab saved last.
const TAB_KEY = 'jc2e.tab'
let tabId: string | null = null
function tabSaveKey(): string | null {
  try {
    if (!tabId) {
      tabId = sessionStorage.getItem(TAB_KEY)
      if (!tabId) { tabId = Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4); sessionStorage.setItem(TAB_KEY, tabId) }
    }
    return `${SAVE_KEY}.${tabId}`
  } catch {
    return null
  }
}
/** true while the page is still booting: the first loadSavedGame() call (main.tsx's automatic resume on reload) only reads THIS tab's save; later calls (the Setup button) read the last game. */
let booting = true
if (typeof queueMicrotask === 'function') queueMicrotask(() => { booting = false }); else setTimeout(() => { booting = false }, 0)

export function defaultSetup(): NewGameSetup {
  if (PLAYER_ONLY) return { scenario: '1710', mode: 'std', difficulty: 'normal', seed: Math.floor(Math.random() * 1e6), draftSetup: false, crownRandomDeal: false, seats: [
    { name: 'Hastings', kind: 'human', family: 'hastings' }, { name: 'Benyon', kind: 'human', family: 'benyon' }, { name: 'Walsh', kind: 'human', family: 'walsh' }, { name: 'Larkins', kind: 'human', family: 'larkins' },
  ] }
  return {
    scenario: '1710', mode: 'std', difficulty: 'normal', seed: Math.floor(Math.random() * 1e6), draftSetup: false, crownRandomDeal: false,
    seats: [
      { name: 'Hastings', kind: 'human', family: 'hastings' },
      { name: 'Benyon', kind: 'agent', agent: { model: 'claude-sonnet-5-5' }, family: 'benyon' },
      { name: 'Walsh', kind: 'agent', agent: { model: 'claude-sonnet-5-5' }, family: 'walsh' },
      { name: 'Larkins', kind: 'agent', agent: { model: 'claude-sonnet-5-5' }, family: 'larkins' },
    ],
  }
}

export function configFromSetup(setup: NewGameSetup): GameConfig {
  const humans = setup.mode === 'solo' ? 1 : setup.mode === 'two' ? 2 : setup.seats.length
  const names = setup.seats.slice(0, humans).map((s) => s.name)
  const base: GameConfig = { scenario: setup.scenario, players: setup.mode === 'std' ? setup.seats.length : humans + 1, seed: setup.seed, names }
  if (setup.draftSetup && setup.mode === 'std') base.draftSetup = true // the engine refuses the draft variant together with the Crown
  if (setup.mode !== 'std') {
    base.crown = true
    base.difficulty = setup.difficulty
    if (setup.crownRandomDeal) base.crownRandomDeal = true
  }
  return base
}

function kindsFor(setup: NewGameSetup, state: GameState): Session['seatKinds'] {
  if (PLAYER_ONLY) return state.players.map((p) => (p.isCrown ? 'crown' : 'human')) // player-only build: no agent / bot seats exist, not even in a save made by the dev build
  const humanSeats = setup.mode === 'solo' ? 1 : setup.mode === 'two' ? 2 : setup.seats.length
  return state.players.map((p, i) => (p.isCrown ? 'crown' : setup.mode === 'std' ? (setup.seats[i]?.kind ?? 'bot') : i < humanSeats ? (setup.seats[i]?.kind === 'agent' ? 'agent' : 'human') : 'bot'))
}

function derive(state: GameState): Pick<Session, 'options' | 'side'> {
  if (isOver(state)) return { options: [], side: [] }
  return { options: legalActions(state), side: legalSideActions(state) }
}

/** Seats that may act on the pending decision right now: its player, except in a shared Crown favor window, where either player who has not passed may act. */
export function actorsNow(state: GameState): PlayerId[] {
  const pd = state.pending
  if (!pd || pd.player === null || pd.player === undefined) return []
  if (pd.kind === 'crown_favor') {
    const d = pd.data as { actors?: PlayerId[]; passed?: PlayerId[] }
    const live = (d.actors ?? []).filter((a) => !(d.passed ?? []).includes(a))
    if (live.length) return live
  }
  return [pd.player]
}

function pickViewer(kinds: Session['seatKinds'], state: GameState, prev: PlayerId | null): PlayerId | null {
  const humans = kinds.map((k, i) => (k === 'human' ? i : -1)).filter((i) => i >= 0)
  if (humans.length === 1) return humans[0]!
  const p = state.pending?.player
  if (p !== null && p !== undefined && humans.includes(p)) return prev !== null && actorsNow(state).includes(prev) ? prev : null // changed hands: shield decides
  return prev
}

export function startGame(setup: NewGameSetup): void {
  const config = configFromSetup(setup)
  try {
    const state = newGame(config)
    const seatKinds = kindsFor(setup, state)
    session.set({
      setup, config, actions: [], actors: [], groups: [], state, ...derive(state), lastLog: state.log.slice(-5), error: '', rev: session.get().rev + 1,
      seatKinds, agents: null, viewer: pickViewer(seatKinds, state, null),
    })
    resetChat()
    notifyReset('start')
    saveable = true
    currentSlot = null
    autosave()
  } catch (e) {
    session.set({ error: `Could not start the game: ${(e as Error).message}` })
  }
}

let curBatch = 0
let batchSeq = Date.now() // never collides with the ids stored in an older save
/** Run several engine actions that one click of the UI stands for (a whole allocation, ...): a single Undo takes all of them back. */
export function batch<T>(fn: () => T): T {
  const prev = curBatch
  curBatch = prev || ++batchSeq
  try {
    return fn()
  } finally {
    curBatch = prev
  }
}

// ── move feed (spectate): every applied action with the state before and after it and the engine's log lines, newest last (components/table/spectate.ts reads it) ──
export interface MoveEvent {
  id: number
  actor: PlayerId | null
  action: Action
  before: GameState
  after: GameState
  log: GameLogEntry[]
  /** who held the device when the action was taken (null: nobody yet / shield up) */
  viewer: PlayerId | null
  at: number
}
export const moveFeed = createStore<{ events: MoveEvent[]; seq: number }>({ events: [], seq: 0 })
const MOVE_KEEP = 12
function pushMove(e: Omit<MoveEvent, 'id' | 'at'>): void {
  const f = moveFeed.get()
  const seq = f.seq + 1
  moveFeed.set({ seq, events: [...f.events, { ...e, id: seq, at: Date.now() }].slice(-MOVE_KEEP) })
}

// ── cinema hook (components/table/cinema/cinema_state.ts registers itself; nothing here knows what a beat looks like) ──
// While the cinema plays an apply's beats, the table shows beat snapshots instead of the live state, the runners (bots, agents) wait, and the move feed stays quiet.
export interface CinemaHook {
  /** ask the engine for beats on this apply (a person is at the table, a browser is showing it, the setting is not Off) */
  wants(s: Session): boolean
  /** the cinema is playing: runners must not act */
  busy(): boolean
  /** hand over the beats of an apply that already happened (BEFORE session.set, so the very first render shows beat 0). True when the cinema took them. */
  push(beats: Beat[], before: GameState, after: GameState): boolean
}
let cinemaHook: CinemaHook | null = null
export function setCinemaHook(h: CinemaHook | null): void {
  cinemaHook = h
}
/** true while the cinema plays: the bot runner and the agent runner stand still until it ends (it wakes them with a session.set({})) */
export const cinemaBusy = (): boolean => !!cinemaHook && cinemaHook.busy()

export function act(a: Action): boolean {
  const s = session.get()
  if (!s.state) return false
  try {
    const wantBeats = !!cinemaHook && cinemaHook.wants(s)
    const r = wantBeats ? apply(s.state, a, { beats: true }) : apply(s.state, a)
    const actors = [...s.actors, a.player ?? null]
    const groups = [...(s.groups ?? []), curBatch]
    const actions = [...s.actions, a]
    const inv = checkInvariants(r.state)
    let played = false
    try {
      played = wantBeats && !!r.beats?.length && cinemaHook!.push(r.beats, s.state, r.state)
    } catch { /* the cinema must never break a move */ }
    session.set({
      state: r.state, ...derive(r.state), actions, actors, groups, lastLog: r.log, error: inv.length ? `Invariant: ${inv.join('; ')}` : '', rev: s.rev + 1,
      viewer: pickViewer(s.seatKinds, r.state, s.viewer),
    })
    autosave()
    if (!played) pushMove({ actor: a.player ?? null, action: a, before: s.state, after: r.state, log: r.log, viewer: s.viewer }) // a played move is narrated by the cinema instead
    return true
  } catch (e) {
    session.set({ error: (e as Error).message })
    return false
  }
}

/** Indexes (into `actions`) of human-seat actions the table applied by itself because they were the only legal option (lib/autoadvance.ts). They are not a choice: Undo steps over them back to the player's own last move.
 *  Viewer-local and not saved (after a reload a forced step is simply taken back with the move before it only if it is still marked; otherwise it re-advances by itself). */
const autoSteps = new Set<number>()
/** Apply `a` as a step the table takes by itself (see autoSteps). */
export function actAuto(a: Action): boolean {
  const n = session.get().actions.length
  autoSteps.add(n) // marked BEFORE the apply: subscribers (the undo toast) see the new action during it
  const ok = act(a)
  if (!ok) autoSteps.delete(n)
  return ok
}
/** true when the action at `index` was applied by the table itself (a lone legal option). */
export const isAutoStep = (index: number): boolean => autoSteps.has(index)

/** Rebuild the state from the start by replaying actions (deterministic). */
function replay(config: GameConfig, actions: Action[]): GameState {
  let st = newGame(config)
  for (const a of actions) st = apply(st, a).state
  return st
}

/** Undo back to just before the last action taken by a human seat (or one action if none). */
export function undo(): void {
  const s = session.get()
  if (!s.config || !s.setup || s.actions.length === 0) return
  let cut = s.actions.length - 1
  while (cut > 0 && (s.seatKinds[s.actors[cut] ?? -1] !== 'human' || autoSteps.has(cut))) cut-- // steps the table took by itself (a lone legal option) are not a choice: Undo goes back to the player's own move
  const g = s.groups?.[cut] ?? 0
  while (g !== 0 && cut > 0 && s.groups[cut - 1] === g) cut-- // the whole batch goes back together
  const actions = s.actions.slice(0, cut)
  const actors = s.actors.slice(0, cut)
  const groups = (s.groups ?? []).slice(0, cut)
  const state = replay(s.config, actions)
  for (const i of [...autoSteps]) if (i >= cut) autoSteps.delete(i)
  session.set({ state, ...derive(state), actions, actors, groups, lastLog: [], error: '', rev: s.rev + 1, viewer: pickViewer(s.seatKinds, state, s.viewer) })
  notifyReset('undo')
  autosave()
}

/** Whose decision Undo would take back: the owner of the last human action (null when there is nothing to undo). */
export function undoOwner(s: Session): PlayerId | null {
  let cut = s.actions.length - 1
  if (cut < 0) return null
  while (cut > 0 && (s.seatKinds[s.actors[cut] ?? -1] !== 'human' || autoSteps.has(cut))) cut--
  return s.actors[cut] ?? null
}
/** Undo's label: in hot-seat play it names the other person whose last move it would take back. */
export function undoLabel(s: Session): string {
  const o = undoOwner(s)
  const name = o !== null && s.state ? s.state.players[o]?.name : undefined
  return humanSeats(s).length > 1 && o !== null && o !== s.viewer && name ? `Undo ${name}'s last move` : 'Undo'
}

export function exportSave(): string {
  const s = session.get()
  const agents = agentSaveProvider ? agentSaveProvider() : s.agents
  const chat = exportChat()
  return JSON.stringify({ v: 1, setup: s.setup, config: s.config, actions: s.actions, actors: s.actors, groups: s.groups ?? [], ...(agents ? { agents } : {}), ...(chat ? { chat } : {}) })
}
export function importSave(json: string): boolean {
  try {
    const d = JSON.parse(json) as { setup: NewGameSetup; config: GameConfig; actions: Action[]; actors?: (PlayerId | null)[]; groups?: number[]; agents?: unknown; chat?: unknown }
    const state = replay(d.config, d.actions)
    const seatKinds = kindsFor(d.setup, state)
    saveable = true
    session.set({
      setup: d.setup, config: d.config, actions: d.actions, actors: d.actors ?? d.actions.map(() => null), groups: d.groups ?? d.actions.map(() => 0), state, ...derive(state),
      lastLog: [], error: '', rev: session.get().rev + 1, seatKinds, agents: d.agents ?? null, viewer: pickViewer(seatKinds, state, null),
    })
    importChat(d.chat)
    notifyReset('load')
    return true
  } catch (e) {
    session.set({ error: `Could not load that save: ${(e as Error).message}` })
    return false
  }
}

function autosave(): void {
  try {
    const s = session.get()
    if (!saveable || !s.state || !s.config || !s.setup) return
    if (!currentSlot) currentSlot = newSlotId()
    writeSlot(currentSlot, exportSave(), slotMeta(s, currentSlot, false))
    setTabSlot(currentSlot)
  } catch {
    /* storage may be unavailable (private mode); the game still works */
  }
}

// ── save slots: every game autosaves into its own slot; named saves are copies (DESIGN.md "Load game") ──
const SLOT_INDEX = 'jc2e.slots.v1'
const SLOT_KEY = (id: string) => `jc2e.slot.v1.${id}`
const TAB_SLOT = 'jc2e.tabslot'
/** Autosave slots kept; older ones are dropped first when storage is full or past this count. Named saves are never dropped automatically. */
const MAX_AUTOSAVES = 20
export interface SaveSlot {
  id: string
  /** a name the player gave it ('Save as...'); autosaves have none */
  name: string | null
  named: boolean
  scenario: ScenarioId
  mode: Mode
  turn: number
  finalTurn: number
  phase: string
  /** family ids of the human seats, then of every seat in order */
  you: string[]
  families: string[]
  agents: number
  moves: number
  savedAt: number
  over: boolean
}
let currentSlot: string | null = null
/** false for a fixture (a state loaded without its move list): it cannot be replayed, so it is never saved */
let saveable = true
const newSlotId = (): string => Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
function slotMeta(s: Session, id: string, named: boolean, name: string | null = null): SaveSlot {
  const st = s.state!
  const seats = s.setup!.seats
  return {
    id, name, named, scenario: s.config!.scenario, mode: s.setup!.mode, turn: st.turn, finalTurn: st.finalTurn, phase: st.phase,
    you: seats.filter((x) => x.kind === 'human').map((x) => x.family ?? x.name.toLowerCase()),
    families: seats.map((x) => x.family ?? x.name.toLowerCase()),
    agents: seats.filter((x) => x.kind === 'agent').length,
    moves: s.actions.length, savedAt: Date.now(), over: isOver(st),
  }
}
function readIndex(): SaveSlot[] {
  try {
    const j = localStorage.getItem(SLOT_INDEX)
    const list = j ? (JSON.parse(j) as SaveSlot[]) : []
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}
function writeIndex(list: SaveSlot[]): void {
  localStorage.setItem(SLOT_INDEX, JSON.stringify(list))
}
function writeSlot(id: string, json: string, meta: SaveSlot): void {
  let list = readIndex().filter((x) => x.id !== id)
  const prev = readIndex().find((x) => x.id === id)
  const m = prev?.named ? { ...meta, named: true, name: prev.name } : meta
  list.unshift(m)
  // keep at most MAX_AUTOSAVES autosaves (never the current one)
  const autos = list.filter((x) => !x.named)
  for (const old of autos.slice(MAX_AUTOSAVES)) { localStorage.removeItem(SLOT_KEY(old.id)); list = list.filter((x) => x.id !== old.id) }
  for (;;) {
    try {
      localStorage.setItem(SLOT_KEY(id), json)
      writeIndex(list)
      return
    } catch (e) {
      // storage full: drop the oldest autosave that is not this game, then retry
      const victim = [...list].reverse().find((x) => !x.named && x.id !== id)
      if (!victim) throw e
      localStorage.removeItem(SLOT_KEY(victim.id))
      list = list.filter((x) => x.id !== victim.id)
    }
  }
}
function setTabSlot(id: string): void {
  try { sessionStorage.setItem(TAB_SLOT, id) } catch { /* no session storage */ }
}
function tabSlot(): string | null {
  try { return sessionStorage.getItem(TAB_SLOT) } catch { return null }
}
/** One-time move of the old single-save keys into slots. */
function migrateLegacySaves(): void {
  try {
    if (localStorage.getItem(SLOT_INDEX)) return
    const j = localStorage.getItem(SAVE_KEY)
    writeIndex([])
    if (!j) return
    const d = JSON.parse(j) as { setup: NewGameSetup; config: GameConfig; actions: Action[] }
    const state = replay(d.config, d.actions)
    const id = newSlotId()
    const fake = { ...session.get(), state, config: d.config, setup: d.setup, actions: d.actions } as Session
    localStorage.setItem(SLOT_KEY(id), j)
    writeIndex([slotMeta(fake, id, false)])
    const k = tabSaveKey()
    if (k && localStorage.getItem(k) === j) setTabSlot(id)
  } catch {
    /* an unreadable old save is left where it was */
  }
}
/** Every save, most recent first. */
export function listSaves(): SaveSlot[] {
  migrateLegacySaves()
  return readIndex().sort((a, b) => b.savedAt - a.savedAt)
}
export const latestSave = (): SaveSlot | null => listSaves()[0] ?? null
/** Open a save slot; the game then keeps autosaving into it (a named save continues in a fresh autosave slot, so the named one stays as it was). */
export function loadSlot(id: string): boolean {
  try {
    const j = localStorage.getItem(SLOT_KEY(id))
    if (!j) { session.set({ error: 'That save is no longer there.' }); return false }
    const meta = readIndex().find((x) => x.id === id)
    if (!importSave(j)) return false
    currentSlot = meta?.named ? newSlotId() : id
    autosave()
    return true
  } catch (e) {
    session.set({ error: `Could not load that save: ${(e as Error).message}` })
    return false
  }
}
/** Open a save file from disk: it becomes a new slot (never overwrites the game that was open). */
export function importSaveFile(json: string): boolean {
  const prev = currentSlot
  currentSlot = null
  if (!importSave(json)) { currentSlot = prev; return false }
  autosave()
  return true
}
export function deleteSlot(id: string): void {
  try {
    localStorage.removeItem(SLOT_KEY(id))
    writeIndex(readIndex().filter((x) => x.id !== id))
    if (tabSlot() === id) sessionStorage.removeItem(TAB_SLOT)
  } catch {
    /* storage unavailable */
  }
  if (currentSlot === id) currentSlot = null
  session.set({})
}
/** 'Save as...': a named copy of the game as it is now. Returns its id (null without a game or storage). */
export function saveNamed(name: string): string | null {
  const s = session.get()
  if (!s.state || !s.config || !s.setup) return null
  try {
    const id = newSlotId()
    writeSlot(id, exportSave(), slotMeta(s, id, true, name.trim() || null))
    session.set({})
    return id
  } catch {
    return null
  }
}
/** Write the autosave now (the table-talk layer calls it, debounced, when only the chat changed: agents/react.ts). A no-op without a game. */
export function saveGameNow(): void {
  if (session.get().state) autosave()
}
export function hasSavedGame(): boolean {
  return listSaves().length > 0
}
/** One line about the autosaved game for the Setup screen ("1710, solo vs the Crown, turn ~3, 74 moves"), or null. */
export function savedGameInfo(): { scenario: string; mode: string; moves: number } | null {
  const l = latestSave()
  return l ? { scenario: l.scenario, mode: l.mode, moves: l.moves } : null
}
/** Drop the most recent save (the Setup screen's 'Discard it' after a save fails to open). */
export function discardSavedGame(): void {
  const l = latestSave()
  if (l) deleteSlot(l.id)
  session.set({ error: '' })
}
/** `auto` = the automatic resume after a reload (default while the page is booting): only this tab's own game; otherwise the most recent save. */
export function loadSavedGame(auto: boolean = booting): boolean {
  migrateLegacySaves()
  const id = auto ? tabSlot() : latestSave()?.id
  return id ? loadSlot(id) : false
}
export function leaveGame(): void {
  currentSlot = null
  try { sessionStorage.removeItem(TAB_SLOT) } catch { /* no session storage */ }
  session.set({ state: null, config: null, setup: null, actions: [], actors: [], groups: [], options: [], side: [], lastLog: [], error: '', agents: null })
  resetChat()
  notifyReset('leave')
}

// ── viewer / privacy ──
export const isHumanSeat = (s: Session, p: PlayerId | null | undefined): boolean => p !== null && p !== undefined && s.seatKinds[p] === 'human'
export const humanSeats = (s: Session): PlayerId[] => s.seatKinds.map((k, i) => (k === 'human' ? i : -1)).filter((i) => i >= 0)
/** True when the device must be handed to another human before their decision is shown. */
export function needsHandover(s: Session): boolean {
  const p = s.state?.pending?.player
  if (!s.state || p === null || p === undefined) return false
  return humanSeats(s).length > 1 && isHumanSeat(s, p) && !(s.viewer !== null && actorsNow(s.state!).includes(s.viewer)) && !s.revealAll
}
export function claimViewer(p: PlayerId): void {
  session.set({ viewer: p })
}
/** May the current viewer see `owner`'s face-down information (blackmail identities, secret firm strategy)? */
export function canSeePrivate(s: Session, owner: PlayerId): boolean {
  return s.revealAll || humanSeats(s).length === 0 || s.viewer === owner
}

// ── bot runner ──
let timer: ReturnType<typeof setTimeout> | null = null
const botRng = makeRng(20261023)
export function startBotRunner(): () => void {
  const tick = () => {
    if (timer) {
      clearTimeout(timer)
      timer = null
    }
    const s = session.get()
    const st = s.state
    if (!st || isOver(st) || s.botsPaused || !st.pending || botsDriven || cinemaBusy()) return
    const p = st.pending.player
    if (p === null || s.seatKinds[p] !== 'bot') return
    timer = setTimeout(() => {
      const cur = session.get()
      if (!cur.state?.pending || cur.rev !== s.rev || cur.botsPaused || botsDriven || cinemaBusy()) return
      const options = cur.options
      if (options.length === 0) return
      act(chooseAction(cur.state, options, botRng))
    }, Math.max(0, s.botDelayMs))
  }
  const unsub = session.subscribe(tick)
  tick()
  return () => {
    unsub()
    if (timer) clearTimeout(timer)
  }
}
/** Play exactly one pending bot action now (the board's Step button while the bots are paused). False when the pending decision is not a bot's. */
export function stepBot(): boolean {
  const s = session.get()
  const st = s.state
  if (!st || isOver(st) || !st.pending || cinemaBusy()) return false
  const p = st.pending.player
  if (p === null || s.seatKinds[p] !== 'bot' || s.options.length === 0) return false
  return act(chooseAction(st, s.options, botRng))
}

// ── fixtures (development): load an arbitrary engine state to look at one decision in isolation ──
export function loadState(state: GameState, config: GameConfig): void {
  const setup = defaultSetup()
  const seatKinds = state.players.map((p) => (p.isCrown ? 'crown' : 'human')) as Session['seatKinds']
  const pending = state.pending?.player
  saveable = false
  currentSlot = null
  session.set({
    setup, config, actions: [], actors: [], groups: [], state, ...derive(state), lastLog: [], error: '', rev: session.get().rev + 1,
    seatKinds, agents: null, viewer: pending ?? seatKinds.findIndex((k) => k === 'human'), botsPaused: true,
  })
  notifyReset('load')
}
export async function loadFixture(name: string): Promise<void> {
  const r = await fetch(`/fixtures/${name.endsWith('.json') ? name : name + '.json'}`)
  if (!r.ok) throw new Error(`fixture ${name} not found`)
  const d = (await r.json()) as { state: GameState; config: GameConfig }
  loadState(d.state, d.config)
}
