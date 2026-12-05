// Shared types of the LLM agent runtime (runtime.ts, llm_client.ts, fake_model.ts, memory.ts, orchestrate.ts).
// Types only (plus a few tiny constants): importable from the browser bundle and from Node alike. STABLE: other modules (session integration, UI) build on it.
import type { Action, GameState, PlayerId } from '../../../engine/src/types.js'
import type { Persona } from './persona.js'
import type { ChoiceInfo } from './view_text.js'
import type { Relations } from './relations.js'

// ───────────────────────────── seats and models ─────────────────────────────
export type AgentModel = 'claude-sonnet-5-5' | 'claude-haiku-5-5'
export const AGENT_MODELS: readonly AgentModel[] = ['claude-sonnet-5-5', 'claude-haiku-5-5']
export const isAgentModel = (m: unknown): m is AgentModel => m === 'claude-sonnet-5-5' || m === 'claude-haiku-5-5'

/** How much the model may think before answering. 'off' = no extended thinking (Sonnet: thinking "between_tools"; Haiku: thinking disabled + forced tool call). */
export type ThinkingKnob = 'off' | 'low' | 'medium' | 'high'
/** base = ordinary decisions, highStakes = parl_vote, ops_chairman_action, family_action, hiring_* ... (see runtime.ts HIGH_STAKES) */
export interface ThinkingPolicy {
  base: ThinkingKnob
  highStakes: ThinkingKnob
}

export interface AgentSeatConfig {
  seat: PlayerId
  persona: Persona
  /** the model that plays this seat (defaults to persona.model) */
  model: AgentModel
  /** optional per-seat override of the thinking budget knob */
  thinking?: Partial<ThinkingPolicy>
}

// ───────────────────────────── table talk ─────────────────────────────
export interface Utterance {
  /** 'all' = said at the table; a seat number = whispered to that seat only */
  to: 'all' | number
  text: string
  /** 'offer-note': the words that accompany a deal executed in the same step */
  kind: 'chat' | 'offer-note'
  /** the speaker is promising something for later (non-binding): the runtime records it in the speaker's ledger so the model remembers what it said */
  promise?: boolean
}

export interface ChatMessage {
  /** monotonically increasing per table (assigned by the orchestrator) */
  id: number
  turn: number
  /** the speaking seat, or 'system' (table notices) */
  from: PlayerId | 'system'
  to: 'all' | PlayerId
  text: string
  /** how many engine actions had been applied when it was said (orders chat against the log) */
  atAction: number
  kind?: 'chat' | 'offer-note'
}
/** Who may read a message: everybody for 'all', otherwise only the sender and the addressee. */
export const visibleTo = (m: ChatMessage, seat: PlayerId): boolean => m.to === 'all' || m.to === seat || m.from === seat

// ───────────────────────────── usage / memory ─────────────────────────────
export interface UsageTotals {
  inTok: number
  outTok: number
  cacheRead: number
  cacheWrite: number
  /** APPROXIMATE dollars from the price table in prices.json */
  usd: number
}
export const zeroUsage = (): UsageTotals => ({ inTok: 0, outTok: 0, cacheRead: 0, cacheWrite: 0, usd: 0 })
export function addUsage(a: UsageTotals, b: UsageTotals): UsageTotals {
  return { inTok: a.inTok + b.inTok, outTok: a.outTok + b.outTok, cacheRead: a.cacheRead + b.cacheRead, cacheWrite: a.cacheWrite + b.cacheWrite, usd: a.usd + b.usd }
}

export interface LedgerEntry {
  turn: number
  kind: 'deal' | 'promise' | 'betrayal' | 'note'
  text: string
}

/** Everything one agent seat remembers between calls. Plain JSON (saved with the game). Private to the seat: never put it into another seat's prompt. */
export interface AgentMemory {
  /** standing plan + dated notes written by the model through the `note` field (bounded; the runtime trims it) */
  notebook: string
  /** one line per past turn, oldest first (runtime-written; the oldest half is summarised when it grows) */
  recap: string[]
  /** the last few decisions in words, newest last (cleared into a recap line when a new turn starts) */
  lastDecisions: string[]
  /** deals made / promised, newest last */
  ledger?: LedgerEntry[]
  /** index into state.log up to which this seat has been told what happened */
  lastSeenLogIndex: number
  /** highest chat message id this seat has been shown */
  lastSeenChatId: number
  /** the turn that `lastDecisions` belong to */
  lastTurn: number
  /** chat lines this seat said in `lastTurn` (limits chatter to the persona's budget) */
  chatBudgetUsed: number
  calls: number
  usage: UsageTotals
  /** the system-kept relations ledger (grievances and favours; relations.ts, grudge.ts): saved with the memory, private to the seat */
  relations?: Relations
}
export const newMemory = (): AgentMemory => ({
  notebook: '', recap: [], lastDecisions: [], ledger: [], lastSeenLogIndex: 0, lastSeenChatId: 0, lastTurn: 0, chatBudgetUsed: 0, calls: 0, usage: zeroUsage(),
})

// ───────────────────────────── the LLM wire (matches POST /api/llm) ─────────────────────────────
export interface LlmSystemBlock {
  text: string
  /** put a prompt-cache breakpoint after this block */
  cache?: boolean
}
export type LlmContentBlock =
  | { type: 'text'; text: string }
  | { type: 'tool_use'; id: string; name: string; input: Record<string, unknown> }
  | { type: 'tool_result'; tool_use_id: string; content: string; is_error?: boolean }
  | { type: 'thinking'; thinking: string; signature?: string }
  | { type: 'redacted_thinking'; data: string }
export interface LlmMessage {
  role: 'user' | 'assistant'
  content: string | LlmContentBlock[]
}
export interface LlmTool {
  name: string
  description: string
  input_schema: Record<string, unknown>
}
/** Extra facts for the FAKE model only (the HTTP client strips `meta` unless it talks to the in-process fake). Never sent to Anthropic. */
export interface FakeMeta {
  kind: string
  seat: PlayerId
  mainCount: number
  choices: ChoiceInfo[]
  /** table size (for whispers) */
  players?: number
  /** a negotiation window poll (tool `table_talk`), not a decision */
  reply?: boolean
  /** what the engine rule bot would answer (an answer object for the decide tool); only attached when the driver runs with fakeHints, so fake games play sensibly and last as long as real ones */
  hint?: Record<string, unknown>
}
export interface LlmRequest {
  model: AgentModel
  system: LlmSystemBlock[]
  messages: LlmMessage[]
  tools: LlmTool[]
  tool_choice?: { type: 'auto' } | { type: 'any' } | { type: 'tool'; name: string }
  max_tokens: number
  /** adaptive thinking (Sonnet and Haiku), 'between_tools' (Sonnet only: the lowest setting), 'disabled' (Haiku only) */
  thinking?: { type: 'adaptive'; display?: 'summarized' | 'omitted' } | { type: 'between_tools' } | { type: 'disabled' }
  /** output_config.effort */
  effort?: 'low' | 'medium' | 'high'
  /** short label for logs/stats ("decide:family_action") */
  label?: string
  meta?: FakeMeta
}
export interface LlmUsage {
  input_tokens: number
  output_tokens: number
  cache_read_input_tokens?: number
  cache_creation_input_tokens?: number
}
export interface LlmResponse {
  content: LlmContentBlock[]
  stop_reason: string
  usage: LlmUsage
  /** wall-clock milliseconds of the proxy call (including upstream retries) */
  ms: number
  model?: string
}
export interface LlmCallOptions {
  signal?: AbortSignal
}
/** The one interface the runtime talks to: the HTTP proxy client (llm_client.ts) or the fake (fake_model.ts). */
export interface LlmClient {
  call(req: LlmRequest, opt?: LlmCallOptions): Promise<LlmResponse>
}
/** Thrown by clients for failures after their own retries (status = HTTP status when there was one). */
export class LlmError extends Error {
  status: number | null
  retryable: boolean
  constructor(msg: string, status: number | null = null, retryable = false) {
    super(msg)
    this.name = 'LlmError'
    this.status = status
    this.retryable = retryable
  }
}

// ───────────────────────────── decisions ─────────────────────────────
/** After a deal / card play (side action) the game state has changed: the driver gets the new state and options back from `applySide`. */
export interface SideStep {
  state: GameState
  options: Action[]
  side: Action[]
}
export interface DecideHelpers {
  signal?: AbortSignal
  /** Apply a deal / card play for the seat (the real game: session `act`). Returns the new situation, or null when the engine refused it. */
  applySide(a: Action): SideStep | null
  /** the table's chat log so far (the driver shows each seat the unseen messages visible to it) */
  chat?: ChatMessage[]
  /** engine actions applied so far (for ChatMessage.atAction) */
  actionCount?: number
}
export interface DecideResult {
  /** the main (turn-ending) engine action to apply */
  action: Action
  /** the answers the model gave to standing offers (chat_deals: agents/react.ts executes them) */
  offerReplies?: OfferReply[]
  /** deals / card plays already applied through helpers.applySide while deciding, in order */
  sideApplied: Action[]
  say?: Utterance[]
  /** the private note the model wrote (already stored in its memory) */
  note?: string
  /** private reasoning summary (empty unless the model returned one); never show it to other seats */
  thinking?: string
  /** 'bot': the model failed repeatedly and the engine rule bot chose this action (logged, shown) */
  fallback: 'bot' | null
  fallbackReason?: string
  /** true when the decision had exactly one option and the model was not called */
  forced?: boolean
  /** the 1-based option number the model chose (when it did) */
  choice?: number
  /** model calls made, and failed attempts among them */
  calls: number
  retries: number
  usage: UsageTotals
  ms: number
}
export interface ReactResult {
  say?: Utterance[]
  offerReplies?: OfferReply[]
  /** deals executed in reaction (already applied through helpers.applySide) */
  sideApplied: Action[]
  note?: string
  /** why nothing was asked of the model (budget, nothing addressed to it) */
  skipped?: string
  calls: number
  usage: UsageTotals
  fallback: null
}

export type AgentErrorKind = 'api' | 'invalid' | 'aborted' | 'fallback' | 'internal'
export interface AgentError {
  seat: PlayerId
  kind: AgentErrorKind
  message: string
  /** true when the decision was taken by the rule bot */
  fallback?: boolean
}
export interface AgentEvents {
  onThinking?(seat: PlayerId, thinking: boolean): void
  onSay?(seat: PlayerId, say: Utterance[]): void
  onUsage?(seat: PlayerId, delta: UsageTotals, total: UsageTotals): void
  onError?(err: AgentError): void
  /** the private note was updated (for a debug panel; never show to other seats) */
  onNote?(seat: PlayerId, note: string): void
  /** the model's private reasoning summary (debug panel / spectate only) */
  onThought?(seat: PlayerId, text: string): void
}

/** What the session integration talks to. One driver serves all agent seats of a game. */
export interface AgentDriver {
  readonly seats: PlayerId[]
  isAgent(seat: PlayerId): boolean
  /** decide the pending decision of `seat` (the engine waits on it); may apply deals through helpers.applySide first */
  decide(state: GameState, seat: PlayerId, options: Action[], side: Action[], helpers: DecideHelpers): Promise<DecideResult>
  /** one negotiation window for a seat that is not deciding: the model chooses whether it is worth interfering (pass is the cheap default). Deals come back unapplied. */
  window(state: GameState, seat: PlayerId, win: TalkWindow, helpers: DecideHelpers & { side: Action[] }): Promise<TalkResult>
  /** an agent that is NOT on turn was addressed (chat, offers, deals in its favour): it may reply and/or make deals (applied at once through helpers.applySide) */
  react(state: GameState, seat: PlayerId, incoming: ChatMessage[], helpers: DecideHelpers & { side: Action[] }): Promise<ReactResult>
  memory(seat: PlayerId): AgentMemory
  exportMemory(): Record<number, AgentMemory>
  importMemory(m: Record<number, AgentMemory>): void
  usage(): { total: UsageTotals; bySeat: Record<number, UsageTotals> }
  /** cancel every in-flight call (undo, new game, leave) */
  abort(): void
}

// ───────────────────────────── negotiation windows (appended: table talk by choice, not by script) ─────────────────────────────
/** Menu setting "Table talk": which windows are polled (cost control). quiet = addressed to me + phase starts; normal = + negotiable decisions / moves where the agent has a stake; lively = every window. */
export type TableTalkMode = 'quiet' | 'normal' | 'lively'
export const TABLE_TALK_MODES: readonly TableTalkMode[] = ['quiet', 'normal', 'lively']
/** phase_start: a phase began; negotiable: ANOTHER seat is about to decide something negotiable; stake: a public move touched the agent; addressed: a message or deal was aimed at the agent */
export type WindowKind = 'phase_start' | 'negotiable' | 'stake' | 'addressed'
export interface TalkWindow {
  kind: WindowKind
  /** dedupe key: the same (seat, id) is never polled twice */
  id: string
  /** one public-facts sentence for the prompt: why this window opened ("Parliament begins", "Hastings lost the Chairman's office to Walsh") */
  reason: string
  /** the pending decision of ANOTHER seat that is about to be decided (negotiable windows) */
  decider?: PlayerId
  /** the sender of the message that opened an 'addressed' window */
  from?: PlayerId
}
/** What one seat answered in a window. `deals` are resolved engine side actions NOT yet applied (the orchestrator applies them in seat order). */
export interface TalkResult {
  seat: PlayerId
  act: 'pass' | 'act'
  /** the answers the model gave to standing offers (chat_deals: agents/react.ts executes them; never an `act` by itself) */
  offerReplies?: OfferReply[]
  /** private reason (debug panel only) */
  reason?: string
  say: Utterance[]
  deals: Action[]
  note?: string
  calls: number
  usage: UsageTotals
  ms: number
  /** why nothing was asked of the model, or why the call failed (the seat then simply passes) */
  skipped?: string
}
export interface TableBudget {
  /** windows are no longer polled once the table has spent this much (default 14; the proxy's own AGENT_BUDGET_USD is 20) */
  softUsd: number
  /** model calls stop (decisions fall back to the rule bot, flagged) once the table has spent this much (default 18) */
  hardUsd: number
  /** wall-clock timebox of one window, ms (default 25000): replies that arrive later are dropped */
  windowTimeboxMs: number
  /** loop guard for reply chains (a reply that addresses another seat opens a window for it), default 4 */
  maxChainDepth: number
}
export const DEFAULT_BUDGET: TableBudget = { softUsd: Number.POSITIVE_INFINITY, hardUsd: Number.POSITIVE_INFINITY, windowTimeboxMs: 25000, maxChainDepth: 4 }

// ───────────────────────────── answers to offers (appended: chat_deals) ─────────────────────────────
/** A structured answer to an offer shown in the table talk (OFFER #n). accept: a SWAP is carried out by the engine, an ask is only a word; decline / counter move nothing. */
export interface OfferReply {
  offer: number
  verdict: 'accept' | 'decline' | 'counter'
  /** optional words to the sender (posted as a normal line, linked to the offer) */
  text?: string
}
