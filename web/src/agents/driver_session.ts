// The agents inside the UI session: builds the AgentTable for a game with 'agent' seats, runs it (instead of the bot runner), keeps the UI-facing stores
// (thinking dots, speech, errors, cost) and carries the agents' memory in the save file. All logic lives here; session.ts only has the small hooks
// (onSessionReset, setAgentSaveProvider, setBotsDriven). See NOTES/agents_session.md.
//
//   main.tsx:  startBotRunner(); startAgentSession()
//   Setup.tsx: a seat of kind 'agent' (+ SeatConfig.agent {model, archetype}) -> startGame(setup) -> the reset hook builds the table
import { chooseAction, makeRng } from '../../../engine/src/bot.js'
import { isOver } from '../../../engine/src/engine.js'
import type { PlayerId } from '../../../engine/src/types.js'
import { createStore } from '../lib/store.js'
import { act, cinemaBusy, humanSeats, onSessionReset, session, setAgentSaveProvider, setBotsDriven } from '../session.js'
import type { NewGameSetup, ResetReason } from '../session.js'
import { createHttpClient, fetchLlmStatus } from './llm_client.js'
import type { LlmStatus } from './llm_client.js'
import { tableChat } from './chat_api.js'
import { createAgentTable, deciderOf } from './orchestrate.js'
import type { AgentTable, TableHost, TableOptions, TableSnapshot } from './orchestrate.js'
import { budgetFor, modelPrefs, windowModelOf } from './model_prefs.js'
import { archetypeById, makePersona } from './persona.js'
import { clearPaceGame, extendNote, flowWindowCapMs, paceEnd, paceGate, paceHoldPoint, paceHolding, paceHumanTurn, paceOnChat, paceStepping, paceTimeboxMs, resetPace, setPaceGame } from './pace.js'
import type { Persona } from './persona.js'
import { setAgentsPresent, setTableTalkMode, tableTalkMode } from './talk_mode.js'
import { zeroUsage } from './types.js'
import type { AgentSeatConfig, ChatMessage, LlmClient, TableTalkMode, UsageTotals } from './types.js'
import { startRelationsFeed } from './relations_feed.js'
import { createNegotiation, installNegotiation, negotiationGate as windowsGate } from './windows.js'
import type { Negotiation, NegotiationSnapshot } from './windows.js'

// ───────────────────────────── preferences ─────────────────────────────
/** Menu "Table talk": Quiet / Normal / Lively. The single source of truth is agents/talk_mode.ts (shared with the negotiation windows); applies at once to a running game. */
export const setTalkMode = (m: TableTalkMode): void => setTableTalkMode(m)
export const currentTalkMode = (): TableTalkMode => tableTalkMode()

// ───────────────────────────── UI state ─────────────────────────────
export type StallKind = 'api' | 'invalid' | 'budget' | 'internal'
export interface Stall {
  id: number
  seat: PlayerId
  kind: StallKind
  message: string
}
export interface FallbackNote {
  id: number
  seat: PlayerId
  reason: string
  at: number
}
export interface AgentUi {
  /** the running game has agent seats */
  active: boolean
  seats: PlayerId[]
  /** seats with a model call in flight right now (a decision or a negotiation window) */
  thinking: PlayerId[]
  /** the table talk, oldest first (everything; filter with visibleInUi) */
  chat: ChatMessage[]
  stall: Stall | null
  /** seats the rule bot plays because the user chose "Use fallback bot" */
  fallbackSeats: PlayerId[]
  /** the rule bot played for an agent (repeated model failure / budget): shown, never silent */
  fallbacks: FallbackNote[]
  usage: { total: UsageTotals; bySeat: Record<number, UsageTotals> }
  guard: 'ok' | 'soft' | 'hard'
  /** the spend guard in force (model_prefs.ts: the user's soft budget; windows stop at soft, decisions fall back to the rule bot at hard) */
  budget: { softUsd: number; hardUsd: number }
  /** the model is the free stand-in (no API calls) */
  fake: boolean
  api: LlmStatus | null
  apiChecked: boolean
}
const idleUi = (): AgentUi => ({ active: false, seats: [], thinking: [], chat: [], stall: null, fallbackSeats: [], fallbacks: [], usage: { total: zeroUsage(), bySeat: {} }, guard: 'ok', budget: budgetFor(modelPrefs.get().softBudgetUsd), fake: false, api: null, apiChecked: false })
export const agentUi = createStore<AgentUi>(idleUi())

let table: AgentTable | null = null
let runner: Runner | null = null
let stopRelFeed: (() => void) | null = null
let neg: Negotiation | null = null
let unsubReset: (() => void) | null = null
let unsubPrefs: (() => void) | null = null
let stallSeq = 0
let noteSeq = 0
const thinkCount = new Map<PlayerId, number>()
const fallbackSeatSet = new Set<PlayerId>()

/** the live table (null when the game has no agents) */
export const getAgentTable = (): AgentTable | null => table
export const isAgentSeat = (seat: PlayerId | null | undefined): boolean => seat !== null && seat !== undefined && session.get().seatKinds[seat] === 'agent'
export const agentSeatIds = (): PlayerId[] => session.get().seatKinds.map((k, i) => (k === 'agent' ? i : -1)).filter((i) => i >= 0)

/** Can the viewer read this line? Everyone sees public talk; a whisper only its sender and addressee (and a table without people sees all, like hidden cards). */
export function visibleInUi(m: ChatMessage, viewer: PlayerId | null, noHumans: boolean): boolean {
  if (m.to === 'all' || noHumans) return true
  return viewer !== null && (m.to === viewer || m.from === viewer)
}

const refreshUsage = (): void => {
  if (!table) return
  agentUi.set({ usage: table.driver.usage(), guard: table.guard() })
}

// ───────────────────────────── personas ─────────────────────────────
/** The agent seats of a setup with their seeded personas. The game seed drives them (same seed: same table, also after a reload). Names of archetypes are shown only after the game. */
export function agentSeatConfigs(setup: NewGameSetup, players: number): AgentSeatConfig[] {
  const out: AgentSeatConfig[] = []
  setup.seats.forEach((seat, i) => {
    if (seat.kind !== 'agent') return
    const model = seat.agent?.model ?? 'claude-sonnet-5-5'
    const arch = seat.agent?.archetype && seat.agent.archetype !== 'random' && archetypeById(seat.agent.archetype) ? seat.agent.archetype : undefined
    const persona = makePersona(setup.seed, i, { difficulty: setup.agentDifficulty ?? 'standard', model, seats: players, ...(arch ? { archetype: arch } : {}) })
    out.push({ seat: i, persona, model })
  })
  return out
}
export function personaOf(seat: PlayerId): Persona | null {
  try {
    return table?.driver.config(seat).persona ?? null
  } catch {
    return null
  }
}

// ───────────────────────────── the host (the live session) ─────────────────────────────
function liveHost(): TableHost {
  const rng = makeRng(20261023)
  return {
    state: () => {
      const st = session.get().state
      if (!st) throw new Error('no game is running')
      return st
    },
    options: () => session.get().options,
    side: () => session.get().side,
    seatKind: (seat) => {
      const k = session.get().seatKinds[seat]
      if (k === 'agent') return fallbackSeatSet.has(seat) ? 'bot' : 'agent'
      return k === 'human' || k === 'crown' ? k : 'bot'
    },
    applySide: (seat, a) => a.player === seat && act(a),
    applyMain: (_seat, a) => act(a),
    choose: () => {
      const s = session.get()
      return chooseAction(s.state!, s.options, rng)
    },
  }
}

// ───────────────────────────── the negotiation gate ─────────────────────────────
type Gate = (state: import('../../../engine/src/types.js').GameState) => Promise<unknown> | unknown
let gateOverride: Gate | null = null
/** Replace the table-talk gate of windows.ts (tests, or a different negotiation layer). null: the real `negotiationGate` of windows.ts, which is a no-op until a Negotiation is installed. */
export function setNegotiationGate(g: Gate | null): void {
  gateOverride = g
}
async function negotiationGate(state: Parameters<Gate>[0]): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined
  let release: () => void = () => undefined
  // the safety timer never runs past a PACE hold (a Step stop, Wait, a note): the person is in no hurry, and nothing may move while they hold the table
  const arm = (): void => { timer = setTimeout(() => (paceHolding() ? arm() : release()), 40000) }
  const limit = new Promise<void>((r) => { release = r; arm() })
  try {
    await Promise.race([Promise.resolve(gateOverride ? gateOverride(state) : windowsGate(state)), limit])
  } catch (e) {
    if ((e as { name?: string }).name === 'AbortError') throw e // undo / load while the table was open: the runner looks again
    /* a failing gate never blocks the game */
  } finally {
    if (timer) clearTimeout(timer)
  }
}

// ───────────────────────────── the runner ─────────────────────────────
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
const classify = (reason: string): StallKind => (/^API failure|HTTP|LLM proxy|unreachable|budget/i.test(reason) ? (/budget/i.test(reason) ? 'budget' : 'api') : /internal error/i.test(reason) ? 'internal' : 'invalid')
export const STALL_TITLE: Record<StallKind, string> = {
  api: 'The model API is not answering',
  invalid: 'The model keeps giving answers the game cannot use',
  budget: 'The budget limit for model calls is reached',
  internal: 'Something went wrong while an agent was deciding',
}

interface Runner {
  stop(): void
  kick(): void
  /** the seat the loop is waiting on right now */
  busy(): boolean
}

function startRunner(t: AgentTable, getNeg: () => Negotiation | null): Runner {
  let stopped = false
  let running = false
  let dirty = false
  let announced = -1
  let lastMoveAt = 0
  let flight: AbortController | null = null
  const rbRng = makeRng(20261023)
  const kick = (): void => {
    if (stopped) return
    if (running) { dirty = true; return }
    void loop()
  }
  /** one decision of an agent seat or of a rule-bot seat, after the table talk before it */
  async function playOne(seat: PlayerId, kind: string, pendingId: number): Promise<void> {
    const now = session.get()
    const st = now.state
    if (!st || st.pending?.id !== pendingId) return // a deal in the windows, an undo ...: look again
    let action
    if (kind === 'agent') {
      const ac = (flight = new AbortController())
      const res = await t.driver.decide(st, seat, now.options, now.side, {
        signal: ac.signal,
        chat: t.chat,
        actionCount: st.actionCount ?? 0,
        applySide: (a) => (t.host.applySide(seat, a) ? { state: t.host.state(), options: t.host.options(), side: t.host.side() } : null),
      })
      flight = null
      const neg = getNeg()
      for (const u of res.say ?? []) {
        if (neg) neg.chat.addMessage({ from: seat, to: u.to, text: u.text, kind: u.kind })
        else t.post(seat, u.to, u.text, u.kind)
      }
      action = res.action
    } else action = chooseAction(st, now.options, rbRng)
    // PACE (Flow): Wait was pressed, or a note about the person opened, while the model was thinking: the call finished, the ACTION waits for Resume / the end of the note
    if (kind === 'agent' && (await paceHoldPoint({ seat, actor: 'agent', pendingKind: st.pending!.kind, turn: st.turn, phase: st.phase, stage: 'ready' })) === 'cancel') return
    if (stopped) return
    const cur = session.get()
    if (cur.state?.pending?.id !== pendingId) return // the world moved while the model thought (the person acted in a shared Crown window)
    if (!act(action)) throw new Error(`the engine refused the action of seat ${seat} (${action.type}) in ${st.pending!.kind}`)
  }
  async function loop(): Promise<void> {
    running = true
    try {
      for (;;) {
        dirty = false
        if (stopped) return
        const s = session.get()
        const st = s.state
        if (!st || isOver(st) || !st.pending || s.botsPaused || agentUi.get().stall) return
        if (cinemaBusy()) return // the cinema is playing the last move's beats for the person: nobody acts until it ends (it kicks the loop again)
        const seat = deciderOf(st)
        if (seat === null) return
        const kind = t.host.seatKind(seat)
        const pendingId = st.pending.id
        if (kind === 'human' || kind === 'crown') {
          paceHumanTurn() // "Skip to my turn" ends here; a person's own decision is never held
          // a person decides: the table talk runs next to them (never held); once per decision
          if (announced !== pendingId) {
            announced = pendingId
            await negotiationGate(st)
          }
          return
        }
        // pace: the speed setting (Slow / Normal / Fast / Instant) is the MINIMUM gap between two moves of the others; a slow model is its own delay
        const wait = paceStepping() ? 0 : s.botDelayMs - (Date.now() - lastMoveAt) // Step: the person's Confirm is the pace
        if (wait > 0) await sleep(wait)
        if (stopped) return
        const cur = session.get()
        if (cur.rev !== s.rev || cur.botsPaused) continue // the world moved while we waited (undo, pause, a deal): look again
        try {
          await negotiationGate(cur.state!) // windows before this seat decides: held until they close (Step: and until the person confirms, see agents/pace.ts)
          const stoppedHere = paceHolding()
          paceEnd()
          if (stopped) return
          if (stoppedHere && session.get().botsPaused) continue // paused while the table was open: nothing moves until Resume
          await playOne(seat, kind, pendingId)
          lastMoveAt = Date.now()
        } catch (e) {
          paceEnd()
          const name = (e as { name?: string }).name
          if (name === 'AbortError') continue // undo / load cancelled the call
          if (name === 'AgentStall') {
            const reason = (e as Error).message
            agentUi.set({ stall: { id: ++stallSeq, seat: (e as { seat?: PlayerId }).seat ?? seat, kind: classify(reason), message: reason } })
            return
          }
          agentUi.set({ stall: { id: ++stallSeq, seat, kind: 'internal', message: (e as Error).message ?? String(e) } })
          return
        } finally {
          refreshUsage()
        }
      }
    } finally {
      running = false
      if (dirty && !stopped) void loop()
    }
  }
  const unsub = session.subscribe(kick)
  return {
    stop() {
      stopped = true
      flight?.abort()
      unsub()
    },
    kick,
    busy: () => running,
  }
}

// ───────────────────────────── building and tearing down the table ─────────────────────────────
export interface StartOptions {
  /** the model client (tests: createFakeClient; default: the same-origin proxy, or its free fake when the setup says so) */
  client?: LlmClient
  /** extra TableOptions (budget, driver options such as retryBaseMs / fakeHints) */
  table?: Partial<Pick<TableOptions, 'budget' | 'driver' | 'seed'>>
}
let startOpts: StartOptions = {}

interface AgentSave {
  v: 1
  table: TableSnapshot
  /** the negotiation's dedupe set (which windows were already polled) */
  neg?: NegotiationSnapshot
  fallbackSeats?: PlayerId[]
}
function readSave(raw: unknown): AgentSave | null {
  const d = raw as Partial<AgentSave> | null
  return d && d.v === 1 && d.table && d.table.v === 1 ? (d as AgentSave) : null
}

function teardown(): void {
  unsubPrefs?.()
  unsubPrefs = null
  stopRelFeed?.()
  stopRelFeed = null
  runner?.stop()
  runner = null
  if (neg) { installNegotiation(null); neg.dispose() }
  neg = null
  table?.dispose()
  table = null
  setAgentsPresent(false)
  clearPaceGame()
  thinkCount.clear()
  fallbackSeatSet.clear()
  setAgentSaveProvider(null)
  setBotsDriven(false)
  agentUi.set({ ...idleUi(), api: agentUi.get().api, apiChecked: agentUi.get().apiChecked })
}

function build(restore: boolean): void {
  teardown()
  const s = session.get()
  const setup = s.setup
  if (!s.state || !setup || !s.seatKinds.includes('agent')) return
  const seats = agentSeatConfigs(setup, s.state.players.length)
  if (!seats.length) return
  const client = startOpts.client ?? createHttpClient({ fake: !!setup.agentFake })
  const t = createAgentTable({
    seats,
    client,
    host: liveHost(),
    mode: tableTalkMode(),
    budget: budgetFor(modelPrefs.get().softBudgetUsd),
    ...(startOpts.table ?? {}),
    // table-talk windows are answered by the "Windows model" setting (Haiku 5.5 by default, applies at once); decisions keep the seat's own model
    driver: { windowModelOf, ...(startOpts.table?.driver ?? {}), askBeforeFallback: (seat) => !fallbackSeatSet.has(seat) },
    events: {
      onThinking(seat, on) {
        const n = Math.max(0, (thinkCount.get(seat) ?? 0) + (on ? 1 : -1))
        if (n) thinkCount.set(seat, n); else thinkCount.delete(seat)
        agentUi.set({ thinking: [...thinkCount.keys()].sort((a, b) => a - b) })
      },
      onUsage: () => refreshUsage(),
      onError(err) {
        if (err.kind === 'fallback') agentUi.set({ fallbacks: [...agentUi.get().fallbacks, { id: ++noteSeq, seat: err.seat, reason: err.message, at: Date.now() }].slice(-20) })
      },
    },
    tableEvents: {
      onChat: (m) => { agentUi.set({ chat: t.chat.slice(-120) }); paceOnChat(m) }, // an offer or a whisper for the person opens a note (agents/pace.ts)
      onFallback: () => undefined,
    },
  })
  table = t
  stopRelFeed = startRelationsFeed(t.driver.relations) // grudges and favours: every applied move is read into the agents' relations ledgers
  // the negotiation windows (windows.ts) replace the table's own windows: the table keeps the chat, the memories and the save, the negotiation asks who wants to talk
  const host = t.host
  const n = (neg = createNegotiation({ driver: t.driver, host, chat: tableChat(t), mode: tableTalkMode, budget: t.budget, guard: () => t.guard() }))
  installNegotiation(n)
  // PACE (agents/pace.ts): Flow (default) moves on by itself, held only by Wait or a note about the person; Step stops before every bot / agent action until Confirm
  n.pace = (info) => paceGate({ ...info, chatBase: t.chat.length ? t.chat[t.chat.length - 1]!.id : 0 })
  n.timeboxOverride = paceTimeboxMs
  n.windowCapMs = flowWindowCapMs // Flow: table talk never holds the decider longer than a few seconds
  setPaceGame(true, s.seatKinds.includes('human'))
  t.said = async (from, to, text) => n.said(from, to, text) // human speech: the line is posted and the agents it names get an 'addressed' window
  t.openWindows = async () => []
  setAgentsPresent(true)
  if (restore) {
    const save = readSave(s.agents)
    if (save) {
      t.restore(save.table)
      if (save.neg) n.restore(save.neg)
      for (const seat of save.fallbackSeats ?? []) if (seats.some((c) => c.seat === seat)) fallbackSeatSet.add(seat)
    }
  }
  // the menu's soft budget applies to the running table at once
  unsubPrefs = modelPrefs.subscribe(() => {
    const b = budgetFor(modelPrefs.get().softBudgetUsd)
    if (table) Object.assign(table.budget, b)
    agentUi.set({ budget: b, ...(table ? { guard: table.guard() } : {}) })
  })
  setAgentSaveProvider((): AgentSave => ({ v: 1, table: t.snapshot(), neg: n.snapshot(), ...(fallbackSeatSet.size ? { fallbackSeats: [...fallbackSeatSet] } : {}) }))
  setBotsDriven(true)
  agentUi.set({ active: true, seats: seats.map((c) => c.seat), chat: t.chat.slice(-120), fallbackSeats: [...fallbackSeatSet], fake: !!setup.agentFake && !startOpts.client, usage: t.driver.usage(), guard: t.guard(), budget: { softUsd: t.budget.softUsd, hardUsd: t.budget.hardUsd } })
  runner = startRunner(t, () => neg)
  runner.kick()
  void refreshApiStatus()
}

function onReset(why: ResetReason): void {
  if (why === 'undo') {
    // the world was rewound: cancel in-flight calls (their answers belong to a decision that no longer exists), clear a stall, and look again
    resetPace() // the table that was open belongs to a decision that no longer exists
    table?.abort()
    try { const st = session.get().state; if (table && st) table.driver.relations.sync(st) } catch { /* the ledger forgets the undone moves; best effort */ }
    neg?.abort()
    agentUi.set({ stall: null })
    runner?.kick()
    return
  }
  if (why === 'leave') { teardown(); return }
  build(why === 'load')
}

/** Start listening to the session (main.tsx, once). Rebuilds the agent table whenever a game starts / loads, cancels it on undo / leave. Returns the stop function. */
export function startAgentSession(o: StartOptions = {}): () => void {
  startOpts = o
  unsubReset?.()
  unsubReset = onSessionReset(onReset)
  if (session.get().state) build(true) // a game was already loaded (the automatic resume after a reload)
  return () => {
    unsubReset?.()
    unsubReset = null
    teardown()
  }
}

// ───────────────────────────── actions of the UI ─────────────────────────────
/** Banner "Retry": ask the model again (also hands a seat back from the rule bot to the model). */
export function retryAgent(): void {
  const st = agentUi.get().stall
  if (st) fallbackSeatSet.delete(st.seat)
  agentUi.set({ stall: null, fallbackSeats: [...fallbackSeatSet] })
  runner?.kick()
}
/** Banner "Use fallback bot": the rule bot plays this seat from now on (shown on the seat; "Return to model" undoes it). */
export function useFallbackBot(seat?: PlayerId): void {
  const target = seat ?? agentUi.get().stall?.seat
  if (target === undefined) return
  fallbackSeatSet.add(target)
  agentUi.set({ stall: null, fallbackSeats: [...fallbackSeatSet] })
  runner?.kick()
}
/** Banner "Pause": stop all bots and agents; Resume continues with a fresh try. */
export function pauseAgents(): void {
  agentUi.set({ stall: null })
  session.set({ botsPaused: true })
}
export function returnToModel(seat: PlayerId): void {
  fallbackSeatSet.delete(seat)
  agentUi.set({ fallbackSeats: [...fallbackSeatSet] })
  runner?.kick()
}
export function dismissFallbackNote(id: number): void {
  agentUi.set({ fallbacks: agentUi.get().fallbacks.filter((f) => f.id !== id) })
}

/** A person at the table says something (`to` 'all' or a seat). Goes through the chat layer (react.ts: sanitised, logged, promises) when it is there, else straight to the negotiation. Whispers to an agent, and lines that name one, open a window for it; its answer arrives as chat. */
export function sayAtTable(text: string, to: 'all' | PlayerId = 'all', from?: PlayerId): boolean {
  const t = table
  const s = session.get()
  const clean = text.replace(/\s+/g, ' ').trim()
  if (!t || !clean || !s.state) return false
  const me = from ?? s.viewer ?? humanSeats(s)[0]
  if (me === undefined || me === null) return false
  extendNote() // typing to the table keeps a note open (agents/pace.ts)
  void import('./react.js').then((m) => m.say(me, to, clean)).catch(() => t.said(me, to, clean))
  return true
}

/** "Explain this" for an agent's move: what the move was plus what the agent SAID in public about it; its private reasoning is never included. */
export function explainAgentMove(m: { actor: PlayerId | null; text: string }): string {
  const t = table
  const s = session.get()
  if (!t || m.actor === null || s.seatKinds[m.actor] !== 'agent') return m.text
  const recent = s.actions.length - 2
  const said = [...t.chat].reverse().find((c) => c.from === m.actor && c.to === 'all' && c.atAction >= recent)
  const name = s.state?.players[m.actor]?.name ?? 'The agent'
  return said ? `${m.text} ${name} said at the table: “${said.text}”` : `${m.text} ${name} said nothing about it in public; the reasons for an agent's moves stay private.`
}

// ───────────────────────────── API status ─────────────────────────────
export async function refreshApiStatus(): Promise<LlmStatus | null> {
  const status = await fetchLlmStatus()
  agentUi.set({ api: status, apiChecked: true })
  return status
}

/** Human-readable cost line: "412k tokens in, 18k out, about $1.92" (approximate). */
export function costLine(u: UsageTotals): string {
  const k = (n: number): string => (n >= 10000 ? `${Math.round(n / 1000)}k` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n))
  return `${k(u.inTok + u.cacheRead + u.cacheWrite)} tokens in, ${k(u.outTok)} out, about $${u.usd < 10 ? u.usd.toFixed(2) : u.usd.toFixed(1)}`
}

// handle for scripted playtesting / devtools (like window.__spectate)
if (typeof window !== 'undefined') (window as unknown as Record<string, unknown>).__agents = { agentUi, getAgentTable, retryAgent, useFallbackBot, pauseAgents, sayAtTable }
