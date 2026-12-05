// Negotiation WINDOWS: the moments at which an LLM seat is asked "is it worth interfering?" (pass / speak / whisper / offer / call in a promise / play a card).
//
// Agency, not script. Nothing in this file makes an agent talk and nothing caps what it may say per turn. A window only ASKS (a short table_talk call, see
// poll.ts); the model answers `pass` (the cheap default) or acts, judging direct benefit now against its longer-term narrative (windows_prompt.ts). What the
// app enforces is a global safety budget (tokens / dollars per game) and a wall-clock timebox per window. The user's "Table talk" setting (Quiet / Normal /
// Lively) selects WHICH kinds of window are polled (a cost control); `stakeOf` is information written into the prompt and is used to filter only in Normal.
//
//   windowFor(prev, next, action, chatLog)  pure: the windows a transition opens                     phase_start | before_decision | after_move | addressed
//   stakeOf(state, seat, window)            cheap static note: what this seat stands to gain / lose
//   openWindow(ctx)                         poll the agent seats concurrently, timebox, apply replies in seat order, chain whispers
//   negotiationGate(state, info?)           the session runner awaits this before every pending decision (installNegotiation() once per game)
//
// A window is opened (a) at the start of every phase, (b) when ANOTHER seat's pending decision is negotiable, BEFORE that seat decides, (c) right after a public
// move that materially touches an agent, (d) when a message / offer is addressed to an agent. All polled seats are asked CONCURRENTLY; replies are applied in
// seat order through the chat / offer API (chat_api.ts); the deciding seat (rule bot or agent) is HELD until the window closes, a human decider never is.
import { OFFICE_DEFS } from '../../../engine/src/data/index.js'
import { chooseAction, makeRng } from '../../../engine/src/bot.js'
import { isOver } from '../../../engine/src/engine.js'
import { sharesOf } from '../../../engine/src/mech/basic.js'
import { enterpriseVotes } from '../../../engine/src/mech/scoring.js'
import type { Action, GameState, OfficeId, Pending, PlayerId } from '../../../engine/src/types.js'
import { PHASE_INFO } from '../lib/phaseInfo.js'
import type { ChatApi } from './chat_api.js'
import { isRepeatLine } from './line_dedupe.js'
import { deciderOf, isNegotiableKind, stakeReason, touches } from './orchestrate.js'
import type { SeatKind, TableHost } from './orchestrate.js'
import type { RuntimeDriver } from './runtime.js'
import { pollSeat } from './poll.js'
import type { PollFn, WindowDriver } from './poll.js'
import { DEFAULT_BUDGET } from './types.js'
import type { ChatMessage, TableBudget, TableTalkMode, TalkResult, TalkWindow, UsageTotals, Utterance } from './types.js'
import { safeName } from './view_text.js'
import { quotedMessage, quoteSafe, windowBrief } from './windows_prompt.js'
import type { BriefKind } from './windows_prompt.js'

// ───────────────────────────── window model ─────────────────────────────
interface WindowBase {
  /** dedupe key part: the same (seat, id) is never polled twice */
  id: string
}
export interface PhaseStartWindow extends WindowBase {
  kind: 'phase_start'
  turn: number
  phase: string
  /** the seat that decides first in the new phase: it speaks inside its own decision, so it is not polled */
  decider: PlayerId | null
}
export interface BeforeDecisionWindow extends WindowBase {
  kind: 'before_decision'
  /** the seat that is about to decide (never polled for its own window) */
  decider: PlayerId
  pendingKind: string
  pendingId: number
}
export interface AfterMoveWindow extends WindowBase {
  kind: 'after_move'
  actor: PlayerId | null
  actionType: string | null
  actionCount: number
  /** the seats the move materially touched, each with a public-facts sentence */
  affected: { seat: PlayerId; why: string }[]
  /** the seat that decides next (excluded from polling: it can talk inside its decision) */
  decider: PlayerId | null
}
export interface AddressedWindow extends WindowBase {
  kind: 'addressed'
  seat: PlayerId
  from: PlayerId | 'system'
  text: string
  /** was it a private line (a whisper) or a deal rather than a public line */
  private: boolean
  deal?: boolean
  msgId?: number
}
export type NegWindow = PhaseStartWindow | BeforeDecisionWindow | AfterMoveWindow | AddressedWindow
export type { NegWindow as Window }
export type NegWindowKind = NegWindow['kind']

const nameOf = (s: GameState, seat: number): string => {
  const p = s.players[seat]
  return p ? safeName(p.name, `Player ${seat}`) : `seat ${seat}`
}
const officeLabel = (id: string): string => OFFICE_DEFS[id as OfficeId]?.name ?? id
const kindLabel = (k: string): string => k.replace(/_/g, ' ')
const clip = (s: string, n: number): string => (s.length <= n ? s : s.slice(0, Math.max(0, n - 1)).trimEnd() + '…')
const realPlayers = (s: GameState): GameState['players'] => s.players.filter((p) => !p.isCrown)
const isSeat = (s: GameState, n: unknown): n is PlayerId => typeof n === 'number' && Number.isInteger(n) && !!s.players[n] && !s.players[n]!.isCrown

/** Seats an action names as counterparty / target (generic scan of the action's own fields; the actor is never included). */
export function seatsNamedBy(state: GameState, action: Action | null | undefined): PlayerId[] {
  if (!action) return []
  const out = new Set<PlayerId>()
  const scan = (v: unknown, key: string, depth: number): void => {
    if (depth > 2 || v === null || v === undefined) return
    if (typeof v === 'number') {
      if (/^(to|target|victim|from|with|counterparty|seat|onBehalf|primary|holder|guarantor|recipient|other|opponent|rival)$/i.test(key) && isSeat(state, v) && v !== action.player) out.add(v)
    } else if (Array.isArray(v)) {
      if (v.length <= 8) for (const x of v) scan(x, key, depth + 1)
    } else if (typeof v === 'object') {
      for (const [k, x] of Object.entries(v as Record<string, unknown>)) scan(x, k, depth + 1)
    }
  }
  for (const [k, v] of Object.entries(action)) if (k !== 'type' && k !== 'player') scan(v, k, 0)
  return [...out].sort((a, b) => a - b)
}

/**
 * Holdings that changed hands and that orchestrate.touches does not look at: an enterprise (ship, workshop, prestige card) whose owner changed, and promise
 * cards issued to / called on a seat (the only cards that bind). Returns seat -> sentences. The actor is never touched by their own move.
 */
export function holdingsTouches(prev: GameState, next: GameState, actor: PlayerId | null): Map<PlayerId, string[]> {
  const out = new Map<PlayerId, string[]>()
  const add = (seat: unknown, why: string): void => {
    if (!isSeat(next, seat) || seat === actor) return
    out.set(seat, [...(out.get(seat) ?? []), why])
  }
  for (const [id, e] of Object.entries(next.enterprises ?? {})) {
    const o = prev.enterprises?.[id]?.owner ?? null
    if (o === (e.owner ?? null)) continue
    const label = `${e.kind} ${id.replace(/^[a-z]+:/, '')}`
    if (o !== null) add(o, `${label} is no longer yours${e.owner !== null && e.owner !== undefined ? ` (now ${nameOf(next, e.owner)}'s)` : ''}`)
    if (e.owner !== null && e.owner !== undefined) add(e.owner, `${label} is now yours${o !== null ? ` (from ${nameOf(next, o)})` : ''}`)
  }
  const key = (c: { id: string; guarantor: number; holder: number }): string => `${c.id}|${c.guarantor}|${c.holder}`
  const before = new Map((prev.promises ?? []).map((c) => [key(c), c]))
  const after = new Map((next.promises ?? []).map((c) => [key(c), c]))
  for (const [k, c] of after) if (!before.has(k)) { add(c.holder, `a promise card (${kindLabel(c.kind)}) from ${nameOf(next, c.guarantor)} reached you`); add(c.guarantor, `you now stand behind a promise card (${kindLabel(c.kind)}) held by ${nameOf(next, c.holder)}`) }
  for (const [k, c] of before) if (!after.has(k)) { add(c.guarantor, `a promise card you guaranteed (${kindLabel(c.kind)}) was called or cancelled by ${nameOf(next, c.holder)}`); add(c.holder, `your promise card (${kindLabel(c.kind)}) from ${nameOf(next, c.guarantor)} was used up`) }
  return out
}

export interface WindowForOpts {
  /** restrict after_move / addressed windows to these seats (default: every non-Crown seat) */
  agentSeats?: readonly PlayerId[]
  /** who made the move that led from prev to next (default: the action's player, else the decider of prev) */
  actor?: PlayerId | null
  /** extra names a public line may use for a seat (the persona's display name) */
  aliases?: (seat: PlayerId) => readonly string[]
}

/** Does a public line name this seat? (state name, and optional aliases of 4+ letters.) */
export function mentionsSeat(state: GameState, text: string, seat: PlayerId, aliases?: (seat: PlayerId) => readonly string[]): boolean {
  const names = [nameOf(state, seat), ...(aliases?.(seat) ?? [])].filter((x) => x.length > 3)
  const t = text.toLowerCase()
  return names.some((n) => t.includes(n.toLowerCase()))
}

/**
 * The windows the transition prev -> next opens (pure, deterministic). `prev` null = the game was just started / loaded. `action` is the move that led here
 * (optional: the decider of prev is then taken as the actor). `chatLog` is the table talk that is NEW since the last look (windows 'addressed' come from it).
 *  - after_move      the move materially touched somebody (see orchestrate.touches) or named a seat in the action itself
 *  - phase_start     the phase or the turn changed
 *  - before_decision `next.pending` is a negotiable kind and its decider is a real seat
 *  - addressed       a line was whispered to a seat, or a public line names it
 * A transition that does not advance the game (same action count: a re-ask, an undo) opens no after_move window.
 */
export function windowFor(prev: GameState | null, next: GameState, action?: Action | null, chatLog: readonly ChatMessage[] = [], opts: WindowForOpts = {}): NegWindow[] {
  const out: NegWindow[] = []
  const agents = opts.agentSeats ? new Set(opts.agentSeats) : null
  const decider = next.pending && !isOver(next) ? deciderOf(next) : null
  const isLive = (seat: number): boolean => isSeat(next, seat) && (!agents || agents.has(seat))

  // (c) after a public move that touches someone
  if (prev && (next.actionCount ?? 0) > (prev.actionCount ?? 0)) {
    const actor = opts.actor !== undefined ? opts.actor : action?.player ?? (prev.pending ? deciderOf(prev) : null)
    const why = new Map<number, string[]>()
    for (const t of touches(prev, next, actor)) if (isLive(t.seat)) why.set(t.seat, [...(why.get(t.seat) ?? []), t.reason])
    for (const [seat, w] of holdingsTouches(prev, next, actor)) if (isLive(seat)) why.set(seat, [...(why.get(seat) ?? []), `${actor === null ? 'The game' : nameOf(next, actor)}'s move: ${w.join('; ')}.`])
    if (action && actor !== null) {
      for (const seat of seatsNamedBy(next, action)) {
        if (seat === actor || !isLive(seat)) continue
        if (!why.has(seat)) why.set(seat, [`${nameOf(next, actor)} played "${kindLabel(action.type)}" and named you.`])
      }
    }
    const affected = [...why.entries()].sort((a, b) => a[0] - b[0]).map(([seat, w]) => ({ seat, why: w.join(' ') }))
    if (affected.length) out.push({ kind: 'after_move', id: `mv:${next.actionCount}`, actor, actionType: action?.type ?? null, actionCount: next.actionCount ?? 0, affected, decider })
  }
  // (a) the start of every phase
  if (!isOver(next) && next.phase !== 'over' && (!prev || prev.turn !== next.turn || prev.phase !== next.phase)) {
    out.push({ kind: 'phase_start', id: `phase:${next.turn}|${next.phase}`, turn: next.turn, phase: next.phase, decider })
  }
  // (b) before another seat decides something negotiable
  if (next.pending && decider !== null && !next.players[decider]?.isCrown && isNegotiableKind(next.pending.kind)) {
    out.push({ kind: 'before_decision', id: `dec:${next.pending.id}:${decider}`, decider, pendingKind: next.pending.kind, pendingId: next.pending.id })
  }
  // (d) addressed
  for (const m of chatLog) {
    if (m.from === 'system') continue
    if (typeof m.to === 'number') {
      if (m.to !== m.from && isLive(m.to)) out.push({ kind: 'addressed', id: `msg:${m.id}`, seat: m.to, from: m.from, text: m.text, private: true, msgId: m.id })
    } else {
      for (let seat = 0; seat < next.players.length; seat++) {
        if (seat === m.from || !isLive(seat)) continue
        if (mentionsSeat(next, m.text, seat, opts.aliases)) out.push({ kind: 'addressed', id: `msg:${m.id}`, seat, from: m.from, text: m.text, private: false, msgId: m.id })
      }
    }
  }
  return out
}

// ───────────────────────────── stakes (information, not a gate) ─────────────────────────────
export interface Stake {
  /** the seat has a stake in what the window is about (used ONLY by the Normal setting's filter; Quiet and Lively ignore it) */
  involved: boolean
  /** why it is involved, or null */
  why: string | null
  gain: string[]
  lose: string[]
  /** compact text for the prompt (empty only when there is nothing to say) */
  note: string
}

interface Facts {
  seat: PlayerId
  cash: number
  vp: number
  rank: number
  players: number
  leader: { seat: PlayerId; vp: number } | null
  shares: number
  votes: number
  offices: string[]
  chairman: boolean
  pm: boolean
  opposition: boolean
  heldPromises: string[]
  owedPromises: string[]
}
function factsOf(state: GameState, seat: PlayerId): Facts | null {
  const me = state.players[seat]
  if (!me || me.isCrown) return null
  const real = realPlayers(state)
  const top = real.reduce((m, p) => Math.max(m, p.vp), -Infinity)
  const tops = real.filter((p) => p.vp === top)
  // the leader others see: the best other seat when this seat is not alone on top
  const lead = tops.length === 1 ? { seat: tops[0]!.id, vp: top } : { seat: (tops.find((p) => p.id !== seat) ?? tops[0]!).id, vp: top }
  const offices = (Object.keys(state.offices) as OfficeId[]).filter((o) => state.offices[o].inPlay !== false && state.offices[o].holder === seat).map(officeLabel)
  const promises = state.promises ?? []
  return {
    seat, cash: me.cash, vp: me.vp, rank: 1 + real.filter((p) => p.vp > me.vp).length, players: real.length, leader: lead,
    shares: sharesOf(state, seat), votes: enterpriseVotes(state, seat), offices,
    chairman: state.chairman === seat, pm: state.parliament.pm === seat, opposition: state.parliament.oppositionLeader === seat,
    heldPromises: promises.filter((c) => c.holder === seat && c.guarantor !== seat).map((c) => `${kindLabel(c.kind)} from ${nameOf(state, c.guarantor)}`),
    owedPromises: promises.filter((c) => c.guarantor === seat && c.holder !== seat).map((c) => `${kindLabel(c.kind)} to ${nameOf(state, c.holder)}`),
  }
}

type KS = { gain?: string; lose?: string }
const KIND_STAKES: [RegExp, (f: Facts) => KS][] = [
  [/^hiring_/, (f) => ({ gain: f.chairman ? 'your nominees and allies fill the offices' : 'an office (income, votes, power) for you or an ally', lose: 'a rival or enemy takes the office you wanted' })],
  [/^ops_chairman_/, (f) => ({ gain: f.shares || f.offices.length ? `Company money and orders flow where your ${f.shares} share(s) and offices profit` : 'a favour from the Chairman', lose: 'funds or orders go to a rival\'s region or office' })],
  [/^ops_(director|gg)_/, (f) => ({ gain: f.offices.length ? 'your office gets the money and orders it needs' : 'a director\'s favour', lose: 'a rival director starves or outflanks you' })],
  [/^ops_shipping/, () => ({ gain: 'ships and trade for your regions', lose: 'a rival wins the shipping slots' })],
  [/^pres_/, (f) => ({ gain: f.shares || f.offices.length ? 'a Presidency decision that grows the Company income, regions and Standing you depend on' : 'an alliance or trade you can ride', lose: 'a deal, deploy or alliance that helps a rival or hurts the Company' })],
  [/^parl_vote/, (f) => ({ gain: `your ${f.votes} enterprise vote(s)${f.pm ? ' and the Prime Ministership' : ''} shape the law or policy`, lose: 'a law or policy that hurts your trade or hands a rival power' })],
  [/^parl_/, (f) => ({ gain: f.pm || f.opposition ? 'the Parliament line favours your office' : 'a law or coalition that pays you', lose: 'a law, policy or coalition that costs you or crowns a rival' })],
  [/^cards_/, () => ({ gain: 'a card, promise or blackmail changes hands your way', lose: 'a card is played against you or goes to a rival' })],
  [/^family_action/, () => ({ gain: 'a decider who may help you or leave you the better action', lose: 'the decider takes the action you needed or runs away with the VP race' })],
  [/^london_/, () => ({ gain: 'a prestige or blackmail card you want', lose: 'a rival takes the card, or blackmail lands on you' })],
  [/^econ_dividends/, (f) => ({ gain: `dividends on your ${f.shares} share(s)`, lose: 'the dividend is withheld or paid to others' })],
  [/^econ_royal/, (f) => ({ gain: `protection of the Company your ${f.shares} share(s) rely on`, lose: 'the Company pays dearly or is left exposed' })],
  [/^events_defend/, () => ({ gain: 'the Company holds against the event', lose: 'a region, ship or Standing is lost' })],
  [/^firms_/, () => ({ gain: 'firm dividends and strategy that suit your holdings', lose: 'a firm turns against your interests' })],
  [/^crown_favor/, () => ({ gain: 'the Crown\'s favour', lose: 'a rival gets it first' })],
]
const PHASE_STAKE = (state: GameState): string => `${PHASE_INFO[state.phase]?.title ?? state.phase}: ${PHASE_INFO[state.phase]?.blurb ?? ''}`

const rel = (state: GameState, f: Facts, other: PlayerId): string => {
  const o = state.players[other]
  if (!o || o.isCrown) return ''
  const d = o.vp - f.vp
  return `${nameOf(state, other)} has ${o.vp} VP (${d === 0 ? 'level with you' : d > 0 ? `${d} ahead of you` : `${-d} behind you`}${f.leader && f.leader.seat === other ? ', the VP leader' : ''})`
}

/**
 * What `seat` stands to gain or lose in this window: a cheap static note computed from the state alone (no model, no randomness). It is written into the poll
 * prompt as INFORMATION. The Normal "Table talk" setting uses `involved` to decide whether a before-decision window is polled; nothing else ever does.
 */
export function stakeOf(state: GameState, seat: PlayerId, win: NegWindow): Stake {
  const f = factsOf(state, seat)
  if (!f) return { involved: false, why: null, gain: [], lose: [], note: '' }
  const gain: string[] = []
  const lose: string[] = []
  let involved = false
  let why: string | null = null
  const lone = f.leader?.seat === seat && realPlayers(state).filter((p) => p.vp === f.vp).length === 1
  const tied = f.rank === 1 && !lone
  const pos: string[] = [`you are #${f.rank} of ${f.players} on VP (${f.vp} VP, £${f.cash})${lone ? ', you lead alone' : tied ? `, level with ${nameOf(state, f.leader!.seat)} at the top` : f.leader ? `, the leader is ${nameOf(state, f.leader.seat)} with ${f.leader.vp} VP` : ''}`]
  const holds: string[] = []
  if (f.chairman) holds.push('Chairman')
  if (f.pm) holds.push('Prime Minister')
  if (f.opposition) holds.push('Opposition Leader')
  holds.push(...f.offices)
  if (f.shares) holds.push(`${f.shares} Company share${f.shares === 1 ? '' : 's'}`)
  if (f.votes) holds.push(`${f.votes} enterprise vote${f.votes === 1 ? '' : 's'}`)
  if (holds.length) pos.push('you hold ' + holds.join(', '))
  if (f.heldPromises.length) pos.push('promise cards you hold (they bind their guarantor): ' + f.heldPromises.join('; '))
  if (f.owedPromises.length) pos.push('promise cards you guaranteed (these bind YOU): ' + f.owedPromises.join('; '))

  switch (win.kind) {
    case 'phase_start': {
      involved = holds.length > 0 || f.cash >= 3
      why = involved ? 'a new phase begins' : null
      pos.push(PHASE_STAKE(state))
      break
    }
    case 'before_decision': {
      const pd: Pending | null = state.pending
      if (pd) {
        const sr = stakeReason(state, seat, pd)
        involved = sr !== null
        why = sr
        const ks = KIND_STAKES.find(([re]) => re.test(win.pendingKind))
        const k = ks ? ks[1](f) : {}
        if (k.gain) gain.push(k.gain)
        if (k.lose) lose.push(k.lose)
        if (sr) pos.push(`why it concerns you: ${sr}`)
      }
      pos.push(rel(state, f, win.decider))
      break
    }
    case 'after_move': {
      const mine = win.affected.find((a) => a.seat === seat)
      involved = !!mine
      why = mine?.why ?? null
      if (mine) lose.push(clip(mine.why, 200))
      if (win.actor !== null) pos.push(rel(state, f, win.actor))
      break
    }
    case 'addressed': {
      involved = true
      why = 'a message was aimed at you'
      if (win.from !== 'system') pos.push(rel(state, f, win.from))
      break
    }
  }
  const parts = [pos.filter(Boolean).join('; ') + '.']
  if (gain.length) parts.push('Could gain: ' + gain.join('; ') + '.')
  if (lose.length) parts.push('Could lose: ' + lose.join('; ') + '.')
  return { involved, why, gain, lose, note: clip(parts.join(' '), 900) }
}

// ───────────────────────────── the Table talk setting ─────────────────────────────
/** Which windows a setting polls. Quiet: phase starts and what is addressed to the seat. Normal: + decisions / moves where the seat has a stake. Lively: every window. */
export function modeAllows(mode: TableTalkMode, kind: NegWindowKind, involved: boolean): boolean {
  if (kind === 'phase_start' || kind === 'addressed') return true
  if (mode === 'quiet') return false
  if (mode === 'lively') return true
  return involved
}

// ───────────────────────────── opening a window ─────────────────────────────
export interface NegStats {
  /** rounds of polling (one per moment, plus chained rounds) */
  windows: number
  polls: number
  passes: number
  acts: number
  timeouts: number
  /** polls whose model call failed or was skipped by the runtime (the seat passes) */
  failedPolls: number
  skippedBudget: number
  /** (seat, window) pairs not polled because the setting excludes them */
  skippedMode: number
  /** pairs not polled because that seat already saw that window */
  deduped: number
  /** Normal setting only: the same decider is deciding the same kind again in the same phase, the seat passed last time and nothing has touched it since */
  skippedRepeat: number
  /** polls that served more than one window at once (phase start + before decision + move) */
  merged: number
  chats: number
  deals: number
  dealsRefused: number
  chainsCut: number
  /** gate calls that held the decider / that did not (human decider) */
  held: number
  unheld: number
  byKind: Record<string, number>
}
export const newNegStats = (): NegStats => ({
  windows: 0, polls: 0, passes: 0, acts: 0, timeouts: 0, failedPolls: 0, skippedBudget: 0, skippedMode: 0, deduped: 0, skippedRepeat: 0, merged: 0, chats: 0, deals: 0, dealsRefused: 0, chainsCut: 0, held: 0, unheld: 0, byKind: {},
})

export interface AppliedDeal {
  seat: PlayerId
  action: Action
  ok: boolean
  error?: string
}
export interface WindowResult {
  windows: NegWindow[]
  /** the seats that were asked (in seat order) */
  seats: PlayerId[]
  results: TalkResult[]
  timedOut: PlayerId[]
  /** seats excluded by the Table talk setting / budget / dedupe */
  filtered: PlayerId[]
  budgetSkipped: PlayerId[]
  deduped: PlayerId[]
  /** messages posted and deals applied while applying the replies, in order */
  messages: ChatMessage[]
  deals: AppliedDeal[]
  /** follow-up windows opened by whispers / deals aimed at other agents */
  chained: WindowResult[]
  /** the window was cancelled (undo / leave): nothing was applied */
  aborted: boolean
  ms: number
}

export interface OpenCtx {
  windows: NegWindow | readonly NegWindow[]
  state: GameState
  driver: WindowDriver
  host: { side(): Action[]; state(): GameState }
  chat: ChatApi
  mode: TableTalkMode
  /** wall-clock timebox, ms (replies that arrive later are dropped) */
  timeboxMs: number
  maxChainDepth: number
  /** (seat|window id) pairs already polled; shared across calls of one game */
  polled: Set<string>
  /** Normal setting: before-decision situations a seat already passed on (see NegStats.skippedRepeat); shared across calls of one game */
  passedOn?: Set<string>
  stats: NegStats
  guard?: () => 'ok' | 'soft' | 'hard'
  signal?: AbortSignal
  /** replace the model call (tests) */
  poll?: PollFn
  depth?: number
  /** absolute ms (Date.now) by which this whole window, chained rounds included, must be over */
  deadline?: number
  aliases?: (seat: PlayerId) => readonly string[]
  onWindow?(r: WindowResult): void
  onDeal?(d: AppliedDeal): void
}

const KIND_RANK: Record<NegWindowKind, number> = { addressed: 0, before_decision: 1, after_move: 2, phase_start: 3 }
const TALK_KIND: Record<NegWindowKind, TalkWindow['kind']> = { addressed: 'addressed', before_decision: 'negotiable', after_move: 'stake', phase_start: 'phase_start' }

interface SeatPlan {
  seat: PlayerId
  wins: NegWindow[]
  stakes: Stake[]
  facts: string[]
}

function factFor(state: GameState, w: NegWindow, seat: PlayerId): string {
  switch (w.kind) {
    case 'phase_start': return `A new phase begins: turn ${w.turn} of ${state.finalTurn}, ${PHASE_INFO[state.phase]?.title ?? w.phase}.`
    case 'before_decision': return `${nameOf(state, w.decider)} (seat ${w.decider}) is about to decide "${kindLabel(w.pendingKind)}" and has NOT decided yet. It will read the table talk before it chooses; you may try to influence it, or stay out of it.`
    case 'after_move': return w.affected.find((a) => a.seat === seat)?.why ?? 'A move was made.'
    case 'addressed':
      if (w.deal) return `${w.from === 'system' ? 'The table' : nameOf(state, w.from)} just dealt with you (${quoteSafe(w.text, 40)}); look at what you received before you answer.`
      return `${w.from === 'system' ? 'The table' : nameOf(state, w.from)} ${w.private ? 'whispered to you' : 'mentioned you at the table'}.`
  }
}

/** The seats (before the setting is applied) each window concerns. */
function concerned(w: NegWindow, agents: readonly PlayerId[]): PlayerId[] {
  switch (w.kind) {
    case 'phase_start': return agents.filter((a) => a !== w.decider)
    case 'before_decision': return agents.filter((a) => a !== w.decider)
    case 'after_move': return w.affected.map((a) => a.seat).filter((s) => agents.includes(s) && s !== w.decider)
    case 'addressed': return agents.includes(w.seat) ? [w.seat] : []
  }
}

const abortError = (): Error => Object.assign(new Error('aborted'), { name: 'AbortError' })
const isAbortErr = (e: unknown): boolean => !!e && typeof e === 'object' && ((e as { name?: string }).name === 'AbortError' || (e as { code?: string }).code === 'ABORT_ERR')

/**
 * Open the window(s) of one moment: decide which agent seats are asked (Table talk setting, budget, dedupe), merge the windows that concern the same seat
 * into ONE poll, ask all of them concurrently under the timebox, apply the replies in SEAT ORDER (chat lines through chat.addMessage, deals through
 * chat.proposeOffer), then open follow-up 'addressed' windows for agents that were whispered to or dealt with (bounded by maxChainDepth and the shared deadline).
 * Never throws on model trouble: a failed or late poll is a pass.
 */
export async function openWindow(ctx: OpenCtx): Promise<WindowResult> {
  const t0 = Date.now()
  const wins = (Array.isArray(ctx.windows) ? [...ctx.windows] : [ctx.windows]) as NegWindow[]
  const depth = ctx.depth ?? 0
  const state = ctx.state
  const out: WindowResult = { windows: wins, seats: [], results: [], timedOut: [], filtered: [], budgetSkipped: [], deduped: [], messages: [], deals: [], chained: [], aborted: false, ms: 0 }
  const finish = (): WindowResult => {
    out.ms = Date.now() - t0
    return out
  }
  if (!wins.length || ctx.signal?.aborted) return finish()
  const agents = ctx.driver.seats

  // 1. who is asked, and about what
  const plans = new Map<PlayerId, SeatPlan>()
  const filtered = new Set<PlayerId>()
  const dup = new Set<PlayerId>()
  const passedOn = ctx.passedOn
  if (passedOn?.size) {
    // something touched the seat (a move, a message): whatever it passed on before is a new situation now
    for (const w of wins) {
      const touched = w.kind === 'after_move' ? w.affected.map((a) => a.seat) : w.kind === 'addressed' ? [w.seat] : []
      for (const seat of touched) for (const k of [...passedOn]) if (k.startsWith(`${seat}|`)) passedOn.delete(k)
    }
  }
  const repeatKey = (seat: PlayerId, w: BeforeDecisionWindow): string => `${seat}|${w.decider}|${w.pendingKind}|${state.turn}|${state.phase}`
  for (const w of wins) {
    for (const seat of concerned(w, agents)) {
      const stake = stakeOf(state, seat, w)
      if (!modeAllows(ctx.mode, w.kind, stake.involved)) {
        ctx.stats.skippedMode++
        filtered.add(seat)
        continue
      }
      if (ctx.polled.has(`${seat}|${w.id}`)) {
        ctx.stats.deduped++
        dup.add(seat)
        continue
      }
      if (ctx.mode === 'normal' && w.kind === 'before_decision' && passedOn?.has(repeatKey(seat, w))) {
        ctx.stats.skippedRepeat++
        filtered.add(seat)
        ctx.polled.add(`${seat}|${w.id}`)
        continue
      }
      const p = plans.get(seat) ?? { seat, wins: [], stakes: [], facts: [] }
      p.wins.push(w)
      p.stakes.push(stake)
      p.facts.push(factFor(state, w, seat))
      plans.set(seat, p)
    }
  }
  out.filtered = [...filtered].filter((s) => !plans.has(s)).sort((a, b) => a - b)
  out.deduped = [...dup].filter((s) => !plans.has(s)).sort((a, b) => a - b)
  const order = [...plans.keys()].sort((a, b) => a - b)
  if (!order.length) return finish()

  // 2. the safety budget (windows stop at the soft limit)
  if (ctx.guard && ctx.guard() !== 'ok') {
    ctx.stats.skippedBudget += order.length
    out.budgetSkipped = order
    return finish()
  }
  for (const seat of order) for (const w of plans.get(seat)!.wins) ctx.polled.add(`${seat}|${w.id}`)

  // 3. one TalkWindow per seat, then ask everyone concurrently under the timebox
  const talk = new Map<PlayerId, TalkWindow>()
  for (const seat of order) {
    const p = plans.get(seat)!
    const sorted = p.wins.map((w, i) => ({ w, s: p.stakes[i]!, f: p.facts[i]! })).sort((a, b) => KIND_RANK[a.w.kind] - KIND_RANK[b.w.kind])
    const lead = sorted[0]!.w
    const kinds = sorted.map((x) => x.w.kind as BriefKind)
    const quoted: string[] = []
    for (const x of sorted) if (x.w.kind === 'addressed' && !x.w.deal && x.w.text) quoted.push(quotedMessage(x.w.from === 'system' ? 'Table' : nameOf(state, x.w.from), x.w.text, { private: x.w.private }))
    const decider = sorted.find((x) => x.w.kind === 'before_decision')?.w as BeforeDecisionWindow | undefined
    const brief = windowBrief({
      kind: lead.kind, kinds, facts: [...new Set(sorted.map((x) => x.f))], quoted,
      stake: sorted.find((x) => x.w.kind === lead.kind)?.s ?? sorted[0]!.s, decider: decider ? nameOf(state, decider.decider) : undefined,
    })
    const from = sorted.find((x) => x.w.kind === 'addressed')?.w as AddressedWindow | undefined
    const tw: TalkWindow = {
      kind: TALK_KIND[lead.kind],
      id: [...p.wins.map((w) => w.id)].sort().join('+'),
      reason: brief,
      decider: decider?.decider ?? (lead.kind === 'before_decision' ? lead.decider : undefined),
      from: from && from.from !== 'system' ? from.from : undefined,
    }
    talk.set(seat, tw)
    if (p.wins.length > 1) ctx.stats.merged++
    for (const w of p.wins) ctx.stats.byKind[w.kind] = (ctx.stats.byKind[w.kind] ?? 0) + 1
  }
  ctx.stats.windows++
  out.seats = order

  const ac = new AbortController()
  const remaining = ctx.deadline !== undefined ? Math.max(0, ctx.deadline - Date.now()) : ctx.timeboxMs
  const timer = setTimeout(() => ac.abort(), Math.min(ctx.timeboxMs, remaining))
  const onOuter = (): void => ac.abort()
  ctx.signal?.addEventListener('abort', onOuter, { once: true })
  const lateGuard = new Set<PlayerId>()
  const aborted = new Promise<'abort'>((res) => ac.signal.addEventListener('abort', () => res('abort'), { once: true }))
  const poll = ctx.poll ?? pollSeat
  const chatSnapshot = [...ctx.chat.messages()]
  const side = ctx.host.side()
  const settled = await Promise.all(
    order.map(async (seat): Promise<TalkResult | null> => {
      ctx.stats.polls++
      const run = poll(ctx.driver, state, seat, talk.get(seat)!, { signal: ac.signal, applySide: () => null, chat: chatSnapshot as ChatMessage[], actionCount: state.actionCount ?? 0, side })
      // the timebox holds even when the client ignores the abort signal: a late answer is dropped
      run.catch(() => undefined)
      try {
        const r = await Promise.race([run, aborted])
        if (r === 'abort') throw abortError()
        return r
      } catch (e) {
        if (isAbortErr(e)) {
          lateGuard.add(seat)
          return null
        }
        ctx.stats.failedPolls++
        return null
      }
    }),
  )
  clearTimeout(timer)
  ctx.signal?.removeEventListener('abort', onOuter)
  if (ctx.signal?.aborted) {
    out.aborted = true
    return finish()
  }
  out.timedOut = [...lateGuard].sort((a, b) => a - b)
  ctx.stats.timeouts += out.timedOut.length
  const results = settled.filter((r): r is TalkResult => r !== null).sort((a, b) => a.seat - b.seat)
  out.results = results

  // 4. apply the replies in seat order
  const addressed = new Map<PlayerId, AddressedWindow>()
  const note = (seat: PlayerId, win: AddressedWindow): void => {
    if (!agents.includes(seat) || addressed.has(seat)) return
    addressed.set(seat, win)
  }
  for (const r of results) {
    if (r.skipped && r.act === 'pass') ctx.stats.failedPolls++
    if (r.act === 'pass') {
      ctx.stats.passes++
      if (passedOn && !r.skipped) for (const w of plans.get(r.seat)?.wins ?? []) if (w.kind === 'before_decision') passedOn.add(repeatKey(r.seat, w))
      continue
    }
    ctx.stats.acts++
    const said: string[] = []
    for (const u of r.say as Utterance[]) {
      // a public line that repeats this seat's own recent line (same turn) is dropped (playtest-1710: the same advice posted 2-3 times in a row)
      if (u.to === 'all' && isRepeatLine(ctx.chat.messages(), r.seat, u.text, ctx.host.state().turn)) continue
      const m = ctx.chat.addMessage({ from: r.seat, to: u.to, text: u.text, kind: u.kind })
      out.messages.push(m)
      ctx.stats.chats++
      said.push(`${u.to === 'all' ? 'the table' : nameOf(ctx.host.state(), u.to) + ' privately'}: "${clip(u.text, 60)}"`)
      if (typeof u.to === 'number') note(u.to, { kind: 'addressed', id: `msg:${m.id}`, seat: u.to, from: r.seat, text: m.text, private: true, msgId: m.id })
      else for (const a of agents) if (a !== r.seat && mentionsSeat(ctx.host.state(), m.text, a, ctx.aliases)) note(a, { kind: 'addressed', id: `msg:${m.id}`, seat: a, from: r.seat, text: m.text, private: false, msgId: m.id })
    }
    if (said.length) ctx.driver.record(r.seat, `table talk: told ${said.join('; ')}`)
    for (const a of r.deals) {
      const to = typeof a.to === 'number' && a.to !== r.seat ? (a.to as PlayerId) : 'all'
      let ok = false
      let error: string | undefined
      try {
        const o = await ctx.chat.proposeOffer({ from: r.seat, to, action: a })
        ok = o.ok
        error = o.error
      } catch (e) {
        ok = false
        error = (e as Error).message
      }
      const d: AppliedDeal = { seat: r.seat, action: a, ok, error }
      out.deals.push(d)
      ctx.onDeal?.(d)
      if (ok) {
        ctx.stats.deals++
        ctx.driver.record(r.seat, `DEAL made in a table window: ${a.type}`, 'deal')
        if (to !== 'all') note(to, { kind: 'addressed', id: `deal:${state.actionCount}:${r.seat}:${a.type}`, seat: to, from: r.seat, text: `${a.type}`, private: true, deal: true })
      } else {
        ctx.stats.dealsRefused++
        ctx.driver.record(r.seat, `a deal you tried in a window was refused (${a.type})`)
      }
    }
  }
  ctx.onWindow?.(out)

  // 5. follow-ups: an agent that was whispered to / dealt with gets its own (addressed) window
  if (addressed.size) {
    const left = ctx.deadline !== undefined ? ctx.deadline - Date.now() : ctx.timeboxMs
    if (depth + 1 > ctx.maxChainDepth || left < 1000) ctx.stats.chainsCut++
    else {
      for (const [, w] of [...addressed.entries()].sort((a, b) => a[0] - b[0])) {
        out.chained.push(await openWindow({ ...ctx, windows: w, state: ctx.host.state(), depth: depth + 1, deadline: ctx.deadline ?? Date.now() + ctx.timeboxMs }))
      }
    }
  }
  return finish()
}

// ───────────────────────────── the negotiation of one game ─────────────────────────────
/** What the negotiation needs from the game it sits at (a TableHost satisfies it). */
export interface NegotiationHost {
  state(): GameState
  side(): Action[]
  seatKind(seat: PlayerId): SeatKind
}
export interface NegotiationEvents {
  onWindow?(r: WindowResult): void
  onDeal?(d: AppliedDeal): void
  /** a gate call held / released the decider */
  onGate?(info: { decider: PlayerId | null; held: boolean; windows: NegWindow[] }): void
}
export interface NegotiationOptions {
  driver: WindowDriver
  host: NegotiationHost
  chat: ChatApi
  /** the Table talk setting; a function is read at every moment (so the menu takes effect at once) */
  mode?: TableTalkMode | (() => TableTalkMode)
  budget?: Partial<TableBudget>
  /** safety budget: default derives 'soft' / 'hard' from the driver's approximate dollars and `budget` */
  guard?: () => 'ok' | 'soft' | 'hard'
  events?: NegotiationEvents
  /** replace the model call (tests) */
  poll?: PollFn
  aliases?: (seat: PlayerId) => readonly string[]
}
export interface GateInfo {
  /** the state before the move that led to `state` (default: the state the previous gate call saw) */
  prev?: GameState | null
  /** the move that led to `state` */
  action?: Action | null
  actor?: PlayerId | null
}
export interface GateResult {
  /** the decider is a rule bot / agent and was held until the windows closed */
  held: boolean
  decider: PlayerId | null
  windows: NegWindow[]
  result: WindowResult | null
  /** the state AFTER the windows (deals may have changed it): decide on this one */
  state: GameState
  ms: number
}
export interface NegotiationSnapshot {
  v: 1
  polled: string[]
}
/** What the PACE stop is told (agents/pace.ts `paceGate` takes it as is). */
export interface PaceGateInfo {
  decider: PlayerId
  seatKind: 'agent' | 'bot' | 'crown'
  state: GameState
  windows: readonly NegWindow[]
  /** the first stop of a phase: the windows include a phase_start */
  phaseStart: boolean
  /** resolves when the windows opened at this moment have answered or timed out (with their result: `seats` = who was asked); null when they failed */
  settled: Promise<{ seats: PlayerId[] } | null>
  chatBase?: number
  /** the state the previous gate call saw and who made the move since (Flow: did that move take something from a person?) */
  prev?: GameState | null
  actor?: PlayerId | null
}
export type PaceHook = (info: PaceGateInfo) => Promise<'go' | 'cancel'>

export class Negotiation {
  readonly driver: WindowDriver
  readonly host: NegotiationHost
  readonly chat: ChatApi
  readonly stats: NegStats = newNegStats()
  readonly results: WindowResult[] = []
  budget: TableBudget
  events: NegotiationEvents
  private modeSrc: TableTalkMode | (() => TableTalkMode)
  private customGuard?: () => 'ok' | 'soft' | 'hard'
  private polled = new Set<string>()
  private passedOn = new Set<string>()
  private last: GameState | null = null
  private background = new Set<Promise<unknown>>()
  private master = new AbortController()
  private disposed = false
  private posting = 0
  private unsub: (() => void) | null = null
  private pollFn?: PollFn
  private aliases: (seat: PlayerId) => readonly string[]
  /** PACE hook (agents/pace.ts): called by `gate` for a held (bot / agent) decider after its windows were opened and before it is released; resolves 'go' on Confirm, 'cancel' when the world was rewound (the gate then throws AbortError). null = no stop. */
  pace: PaceHook | null = null
  /** PACE: replaces the window timebox while it returns a number (Step: the table stays open) */
  timeboxOverride: (() => number | null) | null = null
  /** PACE (Flow): the most a bot / agent decider is held for the windows, in ms (null = hold for all of them, as before). Late answers still land in the chat. */
  windowCapMs: (() => number | null) | null = null

  constructor(o: NegotiationOptions) {
    this.driver = o.driver
    this.host = o.host
    this.modeSrc = o.mode ?? 'normal'
    this.budget = { ...DEFAULT_BUDGET, ...(o.budget ?? {}) }
    this.customGuard = o.guard
    this.events = o.events ?? {}
    this.pollFn = o.poll
    this.aliases = o.aliases ?? ((seat) => {
      try {
        const n = (this.driver as { config?: (s: PlayerId) => { persona: { displayName?: string } } }).config?.(seat).persona.displayName ?? ''
        return [n, n.split(/\s+/).pop() ?? ''].filter(Boolean)
      } catch {
        return []
      }
    })
    // the agents' own posts go through `ownChat` and do not trigger windows; a human's line does
    this.chat = {
      addMessage: (p) => {
        this.posting++
        try {
          return o.chat.addMessage(p)
        } finally {
          this.posting--
        }
      },
      proposeOffer: (x) => {
        this.posting++
        try {
          return o.chat.proposeOffer(x)
        } finally {
          this.posting--
        }
      },
      messages: () => o.chat.messages(),
      subscribe: o.chat.subscribe?.bind(o.chat),
    }
    this.unsub = o.chat.subscribe ? o.chat.subscribe((m) => this.onMessage(m)) : null
  }

  get mode(): TableTalkMode {
    return typeof this.modeSrc === 'function' ? this.modeSrc() : this.modeSrc
  }
  set mode(m: TableTalkMode) {
    this.modeSrc = m
  }
  guard(): 'ok' | 'soft' | 'hard' {
    if (this.customGuard) return this.customGuard()
    const u = this.driver.usage().total.usd
    return u >= this.budget.hardUsd ? 'hard' : u >= this.budget.softUsd ? 'soft' : 'ok'
  }
  get agentSeats(): PlayerId[] {
    return this.driver.seats
  }
  /** approximate dollars spent so far by the agents (decisions and windows) */
  spentUsd(): number {
    return this.driver.usage().total.usd
  }
  usage(): UsageTotals {
    return this.driver.usage().total
  }

  private ctx(windows: NegWindow | NegWindow[], state: GameState, signal?: AbortSignal): OpenCtx {
    const timeboxMs = this.timeboxOverride?.() ?? this.budget.windowTimeboxMs // PACE: in Step the table stays open, slow answers are not dropped after the usual timebox
    return {
      windows, state, driver: this.driver, host: this.host, chat: this.chat, mode: this.mode, timeboxMs, maxChainDepth: this.budget.maxChainDepth, polled: this.polled, passedOn: this.passedOn,
      stats: this.stats, guard: () => this.guard(), signal: signal ?? this.master.signal, poll: this.pollFn, aliases: this.aliases,
      onWindow: (r) => this.events.onWindow?.(r), onDeal: (d) => this.events.onDeal?.(d), deadline: Date.now() + timeboxMs,
    }
  }
  private async run(windows: NegWindow[], state: GameState): Promise<WindowResult> {
    const r = await openWindow(this.ctx(windows, state))
    this.results.push(r)
    if (this.results.length > 400) this.results.shift()
    return r
  }
  private track<T>(p: Promise<T>): void {
    this.background.add(p)
    void p.finally(() => this.background.delete(p)).catch(() => undefined)
  }
  /** wait until every window that was started without being held has closed (never longer than the timebox of each) */
  async idle(): Promise<void> {
    while (this.background.size) await Promise.allSettled([...this.background])
  }

  /** a line arrived in the chat that this negotiation did not post itself: a human spoke */
  private onMessage(m: ChatMessage): void {
    if (this.disposed || this.posting > 0 || m.from === 'system') return
    if (this.driver.isAgent(m.from)) return
    if (this.host.seatKind(m.from) !== 'human') return
    this.heard(m)
  }
  private heard(m: ChatMessage): void {
    const st = this.host.state()
    const wins = windowFor(null, st, null, [m], { agentSeats: this.agentSeats, aliases: this.aliases }).filter((w) => w.kind === 'addressed')
    if (wins.length) this.track(this.run(wins, st))
  }
  /**
   * A (human) player says something: it is put into the chat and the agents it is whispered to or names get an 'addressed' window. The returned promise
   * resolves with the message at once; the window runs in the background (a human is never blocked).
   */
  said(from: PlayerId, to: 'all' | PlayerId, text: string): ChatMessage {
    this.posting++ // the subscription must not fire a second window for this line
    let m: ChatMessage
    try {
      m = this.chat.addMessage({ from, to, text })
    } finally {
      this.posting--
    }
    this.heard(m)
    return m
  }

  /**
   * The runner calls this before EVERY pending decision (human ones too: it returns at once for those). It opens what the transition since the last call
   * opens (a move that touched agents, a phase start, a negotiable decision of someone else) as ONE merged poll per seat, and
   *  - a rule-bot or agent decider is HELD: the promise resolves when all answered or the timebox passed, replies already applied in seat order;
   *  - a human decider is NOT held: the windows run next to their thinking and the replies simply arrive as chat.
   * Re-calling it for the same state is free (dedupe). Decide on `result.state`, which includes any deals made in the windows.
   */
  async gate(state: GameState, info: GateInfo = {}): Promise<GateResult> {
    const t0 = Date.now()
    const empty = (decider: PlayerId | null, held: boolean, windows: NegWindow[] = [], result: WindowResult | null = null): GateResult => ({ held, decider, windows, result, state: this.host.state(), ms: Date.now() - t0 })
    if (this.disposed) return empty(null, false)
    const prev = info.prev !== undefined ? info.prev : this.last
    this.last = state
    if (!state.pending || isOver(state)) return empty(null, false)
    const decider = deciderOf(state)
    const kind: SeatKind | null = decider === null ? null : this.host.seatKind(decider)
    let wins = windowFor(prev, state, info.action ?? null, [], { agentSeats: this.agentSeats, actor: info.actor, aliases: this.aliases })
    if (kind === 'crown') wins = wins.filter((w) => w.kind !== 'before_decision')
    const held = kind === 'agent' || kind === 'bot'
    this.events.onGate?.({ decider, held, windows: wins })
    if (held) this.stats.held++
    else this.stats.unheld++
    const paced = held && !!this.pace
    if (!wins.length && !(held && this.background.size) && !paced) return empty(decider, held)
    const p = wins.length ? this.run(wins, state) : Promise.resolve(null)
    let result: WindowResult | null = null
    let heldMs = 0
    if (paced) {
      // PACE: Step: the table stays open until the person confirms. Flow: it is held only while Wait is on or a note about the person is open (and not at all otherwise).
      // The windows above are already being answered; anything the person adds meanwhile opens addressed windows (`heard`). Only then is the decider released.
      const actor = info.actor !== undefined ? info.actor : info.action?.player ?? (prev?.pending ? deciderOf(prev) : null)
      const t1 = Date.now()
      const verdict = await this.pace!({
        decider: decider!, seatKind: kind as 'agent' | 'bot', state, windows: wins, phaseStart: wins.some((w) => w.kind === 'phase_start') && (prev !== null || (state.actionCount ?? 0) === 0), // after a reload (no previous state) a phase that is already under way is not "beginning"
        settled: p.then((r) => r, () => null), prev, actor,
      })
      heldMs = Date.now() - t1
      if (verdict === 'cancel' || this.disposed) throw abortError()
    }
    if (held) {
      // the windows are awaited so the replies are in the chat before the decider decides, but in Flow only up to `windowCapMs` (counted from the start of the gate, and not at all
      // when the person held the table meanwhile: then everything has long been answered or timed out). The rest keeps running in the background and arrives as chat.
      const settle = (async () => {
        result = await p
        await this.idle()
      })()
      const cap = this.windowCapMs?.() ?? null
      if (cap !== null && heldMs < 250) {
        await Promise.race([settle, new Promise<void>((r) => setTimeout(r, Math.max(0, cap - (Date.now() - t0))))])
        void settle.then(() => { try { this.last = this.host.state() } catch { /* the game is gone */ } }, () => undefined)
      } else await settle
      // the deals made in the windows are part of the world now: the next gate call must not re-read them as the decider's move
      this.last = this.host.state()
    } else {
      this.track(p.then((r) => { this.last = this.host.state(); return r }))
    }
    return empty(decider, held, wins, result)
  }

  snapshot(): NegotiationSnapshot {
    return { v: 1, polled: [...this.polled].slice(-3000) }
  }
  restore(s: NegotiationSnapshot | null | undefined): void {
    if (!s || s.v !== 1) return
    this.polled = new Set(Array.isArray(s.polled) ? s.polled : [])
  }
  /** cancel everything in flight but stay usable (undo): the next gate call starts from the current state */
  abort(): void {
    this.master.abort()
    this.master = new AbortController()
    this.last = null
  }
  dispose(): void {
    this.disposed = true
    this.master.abort()
    this.unsub?.()
  }
}

export function createNegotiation(o: NegotiationOptions): Negotiation {
  return new Negotiation(o)
}

// ───────────────────────────── the gate the session runner awaits ─────────────────────────────
let current: Negotiation | null = null
/** Install the negotiation of the running game (null on leave / new game). One game at a time. */
export function installNegotiation(n: Negotiation | null): void {
  current = n
}
export const currentNegotiation = (): Negotiation | null => current
const NO_GATE = (state: GameState): GateResult => ({ held: false, decider: null, windows: [], result: null, state, ms: 0 })
/**
 * `await negotiationGate(state)` before every pending decision. Without an installed negotiation (no agents in the game) it resolves at once.
 * Holds a rule-bot / agent decider until the windows before it have closed; never holds a human.
 */
export async function negotiationGate(state: GameState, info?: GateInfo): Promise<GateResult> {
  return current ? current.gate(state, info) : NO_GATE(state)
}
/** A human line from the UI (same as negotiation.said); a no-op message object when nothing is installed. */
export function tableSaid(from: PlayerId, to: 'all' | PlayerId, text: string): ChatMessage | null {
  return current ? current.said(from, to, text) : null
}

// ───────────────────────────── reference runner step (what the session runner does) ─────────────────────────────
/** What `stepWithNegotiation` needs from the game (a TableHost satisfies it). */
export type StepHost = NegotiationHost & Pick<TableHost, 'options' | 'applySide' | 'applyMain' | 'choose'>
/**
 * One engine step the way a session runner must take it: gate (windows before the decision, replies applied in seat order, decider held unless human), then
 * the decision (agent: the model via driver.decide, which sees the chat the windows produced; rule bot / scripted human: host.choose), apply, done.
 * Returns false when the game is over. Headless games and the tests use this; session_ui does the same with `negotiationGate`.
 */
export async function stepWithNegotiation(neg: Negotiation, driver: RuntimeDriver, host: StepHost, signal?: AbortSignal): Promise<boolean> {
  const st0 = host.state()
  if (isOver(st0) || !st0.pending) return false
  const seat = deciderOf(st0) ?? 0
  const kind = host.seatKind(seat)
  const g = await neg.gate(st0)
  if ((kind === 'human' || kind === 'crown') && !host.choose) return false // a person decides in the UI: the windows run next to them, nothing to do here
  const cur = g.state
  let action: Action
  if (kind === 'agent') {
    const res = await driver.decide(cur, seat, host.options(), host.side(), {
      signal, chat: neg.chat.messages() as ChatMessage[], actionCount: cur.actionCount ?? 0,
      applySide: (a) => (host.applySide(seat, a) ? { state: host.state(), options: host.options(), side: host.side() } : null),
    })
    for (const u of res.say ?? []) neg.chat.addMessage({ from: seat, to: u.to, text: u.text, kind: u.kind })
    action = res.action
  } else if (host.choose) action = await host.choose(seat)
  else action = chooseAction(cur, host.options(), makeRng((cur.actionCount ?? 0) + 1))
  if (!host.applyMain(seat, action)) {
    // a deal made while deciding can invalidate the options (a rule-bot fallback is state-based and may pick a stale one): fall back to what is legal now
    const legal = host.options().find((o) => o.player === seat)
    if (!legal || !host.applyMain(seat, legal)) throw new Error(`the engine refused the action of seat ${seat} (${action.type}) in ${st0.pending.kind}`)
  }
  return true
}

export { quoteSafe }
