// The table of agents: chat log, negotiation WINDOWS (when the models are asked "is it worth interfering?"), deal application in seat order,
// the global safety budget, and one engine step at a time (`step`) for headless play. The decisions themselves live in runtime.ts.
//
// Agency, not script: nothing here makes an agent talk. A window only asks; the model answers `pass` (cheap, the default) or acts. Which windows are
// opened is a COST control (the "Table talk" setting), never a per-turn cap on what an agent may say:
//   (a) phase_start  at the start of every phase                                 quiet / normal / lively
//   (b) negotiable   ANOTHER seat is about to decide a negotiable kind             normal: seats with a stake; lively: every agent seat
//   (c) stake        a public move materially touched the agent (see `touches`)    normal / lively
//   (d) addressed    a message / offer was aimed at the agent                      quiet / normal / lively
// All polled seats are asked CONCURRENTLY, replies are applied in seat order, and a bot / agent decider is HELD until the window closes (all answered, or the
// timebox). A human decider is never blocked: the window runs next to their thinking and replies simply arrive as chat.
import { chooseAction, makeRng } from '../../../engine/src/bot.js'
import { OFFICE_DEFS } from '../../../engine/src/data/index.js'
import { apply, isOver, legalActions, legalSideActions, newGame } from '../../../engine/src/engine.js'
import { sharesOf } from '../../../engine/src/mech/basic.js'
import { enterpriseVotes } from '../../../engine/src/mech/scoring.js'
import type { Action, GameConfig, GameState, OfficeId, Pending, PlayerId } from '../../../engine/src/types.js'
import { PHASE_INFO } from '../lib/phaseInfo.js'
import { makeTable, type Difficulty } from './persona.js'
import { createAgentDriver, type DriverOptions, type RuntimeDriver } from './runtime.js'
import { observeHost } from './grudge.js'
import { DEFAULT_BUDGET, zeroUsage } from './types.js'
import type { AgentEvents, AgentModel, AgentSeatConfig, ChatMessage, LlmClient, TableBudget, TableTalkMode, TalkResult, TalkWindow, UsageTotals, Utterance } from './types.js'
import { safeName } from './view_text.js'

// ───────────────────────────── which decisions are negotiable ─────────────────────────────
/** Pending kinds other seats may try to influence before they are decided. */
export const NEGOTIABLE_KINDS = /^(hiring_|ops_chairman_(action|consent)|ops_director_|ops_gg_|ops_shipping_action|pres_|parl_(vote|coalition|law|policy|old_ideas|special_call)|cards_|family_action|london_|econ_(dividends|royal_protection)|events_defend|firms_|crown_favor)/
export const isNegotiableKind = (kind: string): boolean => NEGOTIABLE_KINDS.test(kind)

const nameOf = (s: GameState, seat: number): string => {
  const p = s.players[seat]
  return p ? safeName(p.name, `Player ${seat}`) : `seat ${seat}`
}
const officeLabel = (id: string): string => OFFICE_DEFS[id as OfficeId]?.name ?? id
const phaseTitle = (s: GameState): string => PHASE_INFO[s.phase]?.title ?? s.phase

/** Does the pending decision's own data name this seat (as a candidate, target, counterparty ...)? Generic scan, bounded depth. */
function mentionsSeat(data: unknown, seat: number, depth = 0): boolean {
  if (depth > 4 || data === null || typeof data !== 'object') return false
  for (const [k, v] of Object.entries(data as Record<string, unknown>)) {
    if (typeof v === 'number' && v === seat && /(player|seat|from|to|holder|candidate|target|guarantor|owner|president|chairman|seeker|nominee|manager|family)s?$/i.test(k)) return true
    if (Array.isArray(v) && v.length < 12 && v.some((x) => (typeof x === 'number' && x === seat && /(player|seat|holder|candidate|actor|owner|family)s?$/i.test(k)) || (x && typeof x === 'object' && mentionsSeat(x, seat, depth + 1)))) return true
    if (v && typeof v === 'object' && !Array.isArray(v) && mentionsSeat(v, seat, depth + 1)) return true
  }
  return false
}
const holdsOffice = (s: GameState, seat: number): boolean => (Object.keys(s.offices) as OfficeId[]).some((o) => s.offices[o].inPlay !== false && s.offices[o].holder === seat)

/**
 * Does `seat` have a stake in the pending decision of ANOTHER seat? (heuristic, used by the "normal" Table talk setting; "lively" ignores it.)
 * Returns a short reason, or null.
 */
export function stakeReason(state: GameState, seat: PlayerId, pd: Pending): string | null {
  const k = pd.kind
  if (pd.player === seat) return null
  if (mentionsSeat(pd.data, seat)) return 'the decision names you'
  const me = state.players[seat]
  if (!me) return null
  const shares = sharesOf(state, seat)
  if (k === 'crown_favor') return 'the Crown favor window is shared'
  if (k.startsWith('hiring_')) return seat === state.chairman || holdsOffice(state, seat) ? 'offices are being filled' : null
  if (k.startsWith('ops_')) return holdsOffice(state, seat) || shares > 0 ? 'the Company operation spends money and orders you depend on' : null
  if (k.startsWith('pres_')) return holdsOffice(state, seat) || shares > 0 ? 'a Presidency acts for the Company' : null
  if (k.startsWith('parl_')) return enterpriseVotes(state, seat) > 0 || seat === state.parliament.pm || seat === state.parliament.oppositionLeader || shares > 0 ? 'Parliament votes' : null
  if (k.startsWith('econ_')) return shares > 0 ? 'you hold Company shares' : null
  if (k === 'events_defend') return shares > 0 || holdsOffice(state, seat) ? 'the Company is under attack' : null
  if (k.startsWith('firms_')) return me.firm || shares > 0 ? 'firms and the Company interact' : null
  if (k === 'family_action') {
    const lead = Math.max(...state.players.filter((p) => !p.isCrown && p.id !== pd.player).map((p) => p.vp))
    const decider = pd.player === null ? undefined : state.players[pd.player]
    return decider && decider.vp >= lead && decider.vp > me.vp ? 'the VP leader is choosing an action' : null
  }
  if (k.startsWith('london_') || k.startsWith('cards_')) return null
  return null
}

// ───────────────────────────── what a public move changed for whom ─────────────────────────────
export interface Touch {
  seat: PlayerId
  reason: string
}
/**
 * The spectate-style diff, reduced to "who is materially affected": office changes, share changes, Chairman / PM changes, a Company in trouble (Standing /
 * Debt), a region lost, an office treasury moving, cash taken, a rival's VP surge. The actor is never touched by their own move.
 */
export function touches(prev: GameState, next: GameState, actor: PlayerId | null): Touch[] {
  const out = new Map<number, string[]>()
  const add = (seat: number | null | undefined, why: string): void => {
    if (seat === null || seat === undefined || seat === actor || !next.players[seat] || next.players[seat]!.isCrown) return
    const l = out.get(seat) ?? []
    if (!l.includes(why)) l.push(why)
    out.set(seat, l)
  }
  const who = actor === null ? 'The game' : nameOf(next, actor)
  for (const id of Object.keys(next.offices) as OfficeId[]) {
    const a = prev.offices[id]?.holder ?? null
    const b = next.offices[id]!.holder ?? null
    if (a !== b) {
      if (a !== null) add(a, `you lost the office of ${officeLabel(id)}${b !== null ? ` to ${nameOf(next, b)}` : ''}`)
      if (b !== null) add(b, `you now hold the office of ${officeLabel(id)}`)
    }
    const ta = prev.offices[id]?.treasury ?? 0
    const tb = next.offices[id]!.treasury ?? 0
    const h = next.offices[id]!.holder
    if (h !== null && h !== undefined && Math.abs(tb - ta) >= 3) add(h, `the treasury of your office ${officeLabel(id)} went £${ta} -> £${tb}`)
  }
  if (prev.chairman !== next.chairman) {
    add(prev.chairman, `you are no longer Chairman (${next.chairman === null ? 'vacant' : nameOf(next, next.chairman) + ' is'})`)
    add(next.chairman, 'you are now Chairman')
  }
  if (prev.parliament.pm !== next.parliament.pm) {
    add(prev.parliament.pm, 'you are no longer Prime Minister')
    add(next.parliament.pm, 'you are now Prime Minister')
  }
  for (const p of next.players) {
    if (p.isCrown || p.id === actor) continue
    const sa = sharesOf(prev, p.id)
    const sb = sharesOf(next, p.id)
    if (sa !== sb) add(p.id, `your Company shares went ${sa} -> ${sb}`)
    const q = prev.players[p.id]
    if (q && q.cash - p.cash >= 3) add(p.id, `you lost £${q.cash - p.cash} (cash £${q.cash} -> £${p.cash})`)
    if (q && p.vp - q.vp >= 3) for (const o of next.players) if (!o.isCrown && o.id !== p.id) add(o.id, `${nameOf(next, p.id)} gained ${p.vp - q.vp} VP (now ${p.vp})`)
  }
  const dStand = next.company.standing - prev.company.standing
  const dDebt = next.company.debt - prev.company.debt
  if (dStand <= -2 || dDebt >= 2 || (next.companyFailed && !prev.companyFailed)) {
    for (const p of next.players) if (!p.isCrown && (sharesOf(next, p.id) > 0 || holdsOffice(next, p.id))) add(p.id, `the Company is in trouble (Standing ${prev.company.standing} -> ${next.company.standing}, Debt ${prev.company.debt} -> ${next.company.debt})`)
  }
  for (const r of Object.keys(next.regions) as (keyof GameState['regions'])[]) {
    if (prev.regions[r]?.controlled !== next.regions[r]?.controlled) {
      const lost = !next.regions[r]!.controlled
      for (const p of next.players) if (!p.isCrown && (sharesOf(next, p.id) > 0 || holdsOffice(next, p.id))) add(p.id, `${String(r)} ${lost ? 'left Company control' : 'came under Company control'}`)
    }
  }
  return [...out.entries()].map(([seat, why]) => ({ seat, reason: `${who}'s move: ${why.join('; ')}.` }))
}

/** The seat that must act on the pending decision: its player, except in a shared Crown favor window, where the first seat that has not passed acts. */
export function deciderOf(state: GameState): PlayerId | null {
  const pd = state.pending
  if (!pd) return null
  if (pd.kind === 'crown_favor') {
    const d = pd.data as { actors?: PlayerId[]; passed?: PlayerId[] }
    const live = (d.actors ?? []).filter((a) => !(d.passed ?? []).includes(a))
    if (live.length) return live[0]!
  }
  return pd.player
}

// ───────────────────────────── host (the game) ─────────────────────────────
export type SeatKind = 'agent' | 'bot' | 'human' | 'crown'
/** What the table needs from the game it sits at. The session implements it for the UI; createEngineHost for headless play. */
export interface TableHost {
  state(): GameState
  options(): Action[]
  side(): Action[]
  seatKind(seat: PlayerId): SeatKind
  /** apply a deal / card play made by `seat`; false when the engine refuses it */
  applySide(seat: PlayerId, a: Action): boolean
  /** apply the turn-ending action of the pending decision */
  applyMain(seat: PlayerId, a: Action): boolean
  /** the action of a non-agent decider (rule bot, scripted human) */
  choose?(seat: PlayerId): Action | Promise<Action>
}

export interface TableEvents {
  onChat?(m: ChatMessage): void
  onWindow?(info: { win: TalkWindow; seats: PlayerId[]; results: TalkResult[]; timedOut: PlayerId[] }): void
  onDeal?(seat: PlayerId, action: Action, ok: boolean): void
  /** the rule bot played for an agent after repeated model / API failure (or the hard budget): show it */
  onFallback?(seat: PlayerId, reason: string): void
}
/** Everything the table itself remembers (the seats' memories are in `memory`): plain JSON, saved with the game. */
export interface TableSnapshot {
  v: 1
  memory: Record<number, import('./types.js').AgentMemory>
  chat: ChatMessage[]
  nextId: number
  phaseKey: string
  polled: string[]
}
export interface TableStats {
  windows: number
  polls: number
  passes: number
  acts: number
  timeouts: number
  skippedBudget: number
  chats: number
  deals: number
  dealsRefused: number
  steps: number
  agentDecisions: number
  fallbacks: number
  chainsCut: number
}
export interface TableOptions {
  seats: AgentSeatConfig[]
  client: LlmClient
  host: TableHost
  mode?: TableTalkMode
  budget?: Partial<TableBudget>
  events?: AgentEvents
  tableEvents?: TableEvents
  seed?: number
  driver?: Partial<DriverOptions>
}

export class AgentTable {
  readonly driver: RuntimeDriver
  readonly host: TableHost
  readonly chat: ChatMessage[] = []
  readonly stats: TableStats = { windows: 0, polls: 0, passes: 0, acts: 0, timeouts: 0, skippedBudget: 0, chats: 0, deals: 0, dealsRefused: 0, steps: 0, agentDecisions: 0, fallbacks: 0, chainsCut: 0 }
  mode: TableTalkMode
  budget: TableBudget
  private tableEvents: TableEvents
  private polled = new Set<string>()
  private phaseKey = ''
  private nextId = 1
  private disposed = false
  private background = new Set<Promise<unknown>>()
  private windowAbort = new Set<AbortController>()
  /** private reasons the models gave for acting / passing (debug panel); newest last */
  readonly thoughts: { seat: PlayerId; turn: number; kind: string; reason: string }[] = []

  constructor(o: TableOptions) {
    this.host = o.host
    this.mode = o.mode ?? 'normal'
    this.budget = { ...DEFAULT_BUDGET, ...(o.budget ?? {}) }
    this.tableEvents = o.tableEvents ?? {}
    this.driver = createAgentDriver({ seats: o.seats, client: o.client, events: o.events, seed: o.seed, ...(o.driver ?? {}), guard: () => this.guard() })
    observeHost(this.host, () => this.driver.relations) // every applied move is also read into the seats' relations ledgers (grudge.ts)
  }

  // ── budget ──
  spent(): number {
    return this.driver.usage().total.usd
  }
  guard(): 'ok' | 'soft' | 'hard' {
    const u = this.spent()
    return u >= this.budget.hardUsd ? 'hard' : u >= this.budget.softUsd ? 'soft' : 'ok'
  }
  get agentSeats(): PlayerId[] {
    return this.driver.seats
  }

  // ── chat ──
  post(from: PlayerId | 'system', to: 'all' | PlayerId, text: string, kind: 'chat' | 'offer-note' = 'chat'): ChatMessage {
    const st = this.host.state()
    const m: ChatMessage = { id: this.nextId++, turn: st.turn, from, to, text: text.replace(/\s+/g, ' ').trim().slice(0, 400), atAction: st.actionCount ?? 0, kind }
    this.chat.push(m)
    this.stats.chats++
    this.tableEvents.onChat?.(m)
    return m
  }
  private postUtterances(seat: PlayerId, say: Utterance[] | undefined): void {
    for (const u of say ?? []) this.post(seat, u.to, u.text, u.kind)
  }

  // ── windows ──
  private helpersFor(signal: AbortSignal): { signal: AbortSignal; applySide: () => null; chat: ChatMessage[]; actionCount: number; side: Action[] } {
    return { signal, applySide: () => null, chat: this.chat, actionCount: this.host.state().actionCount ?? 0, side: this.host.side() }
  }

  /**
   * Ask every seat in `wins` concurrently (each with its own window), apply the replies in seat order, then follow up on whoever was addressed.
   * Seats already polled for the same window id, or when the budget says no, are skipped. Never throws on model trouble.
   */
  async openWindows(wins: Map<PlayerId, TalkWindow>, depth = 0): Promise<TalkResult[]> {
    if (this.disposed) return []
    const todo: [PlayerId, TalkWindow][] = []
    for (const [seat, win] of [...wins.entries()].sort((a, b) => a[0] - b[0])) {
      if (!this.driver.isAgent(seat)) continue
      const key = `${seat}|${win.id}`
      if (this.polled.has(key)) continue
      if (this.guard() !== 'ok') { this.stats.skippedBudget++; continue }
      this.polled.add(key)
      todo.push([seat, win])
    }
    if (!todo.length) return []
    this.stats.windows++
    const ac = new AbortController()
    this.windowAbort.add(ac)
    const timer = setTimeout(() => ac.abort(), this.budget.windowTimeboxMs)
    const state = this.host.state()
    const timedOut: PlayerId[] = []
    const settled = await Promise.all(
      todo.map(async ([seat, win]): Promise<TalkResult | null> => {
        this.stats.polls++
        try {
          return await this.driver.window(state, seat, win, this.helpersFor(ac.signal))
        } catch (e) {
          if ((e as { name?: string }).name === 'AbortError') {
            if (!this.disposed) { timedOut.push(seat); this.stats.timeouts++ }
            return null
          }
          return null
        }
      }),
    )
    clearTimeout(timer)
    this.windowAbort.delete(ac)
    if (this.disposed) return []
    const results = settled.filter((r): r is TalkResult => r !== null).sort((a, b) => a.seat - b.seat)
    const addressed = new Map<PlayerId, TalkWindow>()
    for (const r of results) {
      const win = wins.get(r.seat)!
      if (r.reason) this.thoughts.push({ seat: r.seat, turn: state.turn, kind: win.kind, reason: r.reason })
      if (r.act === 'pass') { this.stats.passes++; continue }
      this.stats.acts++
      this.postUtterances(r.seat, r.say)
      for (const u of r.say) {
        if (typeof u.to === 'number' && this.driver.isAgent(u.to) && u.to !== r.seat) {
          addressed.set(u.to, { kind: 'addressed', id: `say:${this.nextId}:${r.seat}`, from: r.seat, reason: `${nameOf(this.host.state(), r.seat)} whispered to you: "${u.text}"` })
        }
      }
      for (const a of r.deals) this.applyDeal(r.seat, a, addressed)
    }
    this.tableEvents.onWindow?.({ win: todo[0]![1], seats: todo.map((t) => t[0]), results, timedOut })
    if (addressed.size) {
      if (depth + 1 > this.budget.maxChainDepth) this.stats.chainsCut++
      else await this.openWindows(addressed, depth + 1)
    }
    return results
  }

  /** Apply one deal a seat chose in a window and tell the seat's memory how it went. */
  private applyDeal(seat: PlayerId, a: Action, addressed?: Map<PlayerId, TalkWindow>): boolean {
    const before = this.host.state()
    let ok = false
    try {
      ok = this.host.applySide(seat, a)
    } catch {
      ok = false
    }
    this.tableEvents.onDeal?.(seat, a, ok)
    const label = a.type
    if (ok) {
      this.stats.deals++
      this.driver.record(seat, `DEAL made in a table window: ${label}`, 'deal')
      const to = (a as unknown as { to?: unknown }).to
      if (typeof to === 'number' && to !== seat && this.driver.isAgent(to) && addressed) {
        addressed.set(to, { kind: 'addressed', id: `deal:${before.actionCount}:${seat}`, from: seat, reason: `${nameOf(before, seat)} just dealt with you (${label}); check what you received.` })
      }
    } else {
      this.stats.dealsRefused++
      this.driver.record(seat, `a deal you tried in a window was refused by the engine (${label})`)
    }
    return ok
  }

  private mention(state: GameState, text: string, seat: PlayerId): boolean {
    const display = this.driver.config(seat).persona.displayName ?? ''
    const names = [nameOf(state, seat), display, display.split(/\s+/).pop() ?? ''].filter((x) => x.length > 3)
    const t = text.toLowerCase()
    return names.some((n) => t.includes(n.toLowerCase()))
  }

  /**
   * A (human) player said something. Returns the window promise: callers that must not wait (the UI) simply do not await it.
   * Whispers to an agent, and public lines that name an agent, open an 'addressed' window for it.
   */
  async said(from: PlayerId, to: 'all' | PlayerId, text: string): Promise<ChatMessage> {
    const m = this.post(from, to, text)
    const state = this.host.state()
    const wins = new Map<PlayerId, TalkWindow>()
    for (const seat of this.agentSeats) {
      if (seat === from) continue
      if (to === seat || (to === 'all' && this.mention(state, text, seat))) {
        wins.set(seat, { kind: 'addressed', id: `chat:${m.id}`, from, reason: `${nameOf(state, from)} said to ${to === 'all' ? 'the table' : 'you'}: "${m.text}"` })
      }
    }
    if (wins.size) this.track(this.openWindows(wins))
    return m
  }

  /** The seats that should be asked before `decider` decides (phase start + negotiable decision), one merged window per seat. */
  windowsBefore(decider: PlayerId): Map<PlayerId, TalkWindow> {
    const st = this.host.state()
    const pd = st.pending
    const wins = new Map<PlayerId, TalkWindow>()
    const key = `${st.turn}|${st.phase}`
    const newPhase = key !== this.phaseKey && st.phase !== 'over'
    if (newPhase) this.phaseKey = key
    const negotiable = !!pd && this.mode !== 'quiet' && isNegotiableKind(pd.kind)
    for (const seat of this.agentSeats) {
      if (seat === decider) continue
      const parts: string[] = []
      let kind: TalkWindow['kind'] = 'phase_start'
      let id = ''
      if (newPhase) { parts.push(`A new phase begins: turn ${st.turn}, ${phaseTitle(st)}.`); id = `phase:${key}` }
      if (negotiable && pd) {
        const why = this.mode === 'lively' ? 'lively table' : stakeReason(st, seat, pd)
        if (why) {
          kind = 'negotiable'
          parts.push(`${nameOf(st, decider)} (seat ${decider}) is about to decide "${pd.kind}" and has not decided yet (${why}). You may try to influence it, or stay out of it.`)
          id = id ? `${id}+neg:${pd.id}` : `neg:${pd.id}`
        }
      }
      if (parts.length) wins.set(seat, { kind, id, reason: parts.join(' '), decider })
    }
    return wins
  }

  /** Windows after a move: the seats it touched (normal / lively). */
  windowsAfter(prev: GameState, next: GameState, actor: PlayerId | null): Map<PlayerId, TalkWindow> {
    const wins = new Map<PlayerId, TalkWindow>()
    if (this.mode === 'quiet') return wins
    for (const t of touches(prev, next, actor)) {
      if (this.driver.isAgent(t.seat)) wins.set(t.seat, { kind: 'stake', id: `mv:${next.actionCount}`, reason: t.reason, from: actor ?? undefined })
    }
    return wins
  }

  private track<T>(p: Promise<T>): void {
    this.background.add(p)
    void p.finally(() => this.background.delete(p)).catch(() => undefined)
  }
  /** A human's decision just became pending: open the windows around it WITHOUT holding them (replies arrive as chat while the person thinks). */
  humanTurn(seat: PlayerId): void {
    this.track(this.openWindows(this.windowsBefore(seat)))
  }
  /** A move was applied by someone else than the table (a human): open the stake windows it caused, not held. */
  moved(prev: GameState, next: GameState, actor: PlayerId | null): void {
    this.track(this.openWindows(this.windowsAfter(prev, next, actor)))
  }
  /** wait for windows that were started without being held (a human decider's) */
  async idle(): Promise<void> {
    while (this.background.size) await Promise.allSettled([...this.background])
  }

  // ── one engine step ──
  /**
   * Advance the game by one pending decision: open the windows, let the decider (agent / bot / scripted human) decide, apply, open the stake windows.
   * Returns false when the game is over or nothing is pending.
   */
  async step(signal?: AbortSignal): Promise<boolean> {
    const host = this.host
    const st = host.state()
    if (isOver(st) || !st.pending) return false
    const pd = st.pending
    const seat = deciderOf(st) ?? 0
    const kind = host.seatKind(seat)
    this.stats.steps++
    const w = this.openWindows(this.windowsBefore(seat))
    if (kind === 'human') this.track(w)
    else await w
    if (this.disposed) return false
    const cur = host.state()
    const options = host.options()
    let action: Action
    if (kind === 'agent') {
      const res = await this.driver.decide(cur, seat, options, host.side(), {
        signal,
        chat: this.chat,
        actionCount: cur.actionCount ?? 0,
        applySide: (a) => (host.applySide(seat, a) ? { state: host.state(), options: host.options(), side: host.side() } : null),
      })
      this.stats.agentDecisions++
      if (res.fallback) {
        this.stats.fallbacks++
        this.tableEvents.onFallback?.(seat, res.fallbackReason ?? 'the model failed')
      }
      this.postUtterances(seat, res.say)
      action = res.action
    } else if (host.choose) action = await host.choose(seat)
    else action = chooseAction(cur, options, makeRng(cur.actionCount + 1))
    const prev = host.state()
    if (!host.applyMain(seat, action)) throw new Error(`the engine refused the action of seat ${seat} (${action.type}) in ${pd.kind}`)
    const next = host.state()
    await this.openWindows(this.windowsAfter(prev, next, seat))
    return true
  }

  snapshot(): TableSnapshot {
    return { v: 1, memory: this.driver.exportMemory(), chat: this.chat.slice(-400), nextId: this.nextId, phaseKey: this.phaseKey, polled: [...this.polled].slice(-2000) }
  }
  restore(snap: TableSnapshot | null | undefined): void {
    if (!snap || snap.v !== 1) return
    this.driver.importMemory(snap.memory ?? {})
    this.chat.length = 0
    this.chat.push(...(Array.isArray(snap.chat) ? snap.chat : []))
    this.nextId = Math.max(1, Number(snap.nextId) || this.chat.reduce((n, m) => Math.max(n, m.id), 0) + 1)
    this.phaseKey = String(snap.phaseKey ?? '')
    this.polled = new Set(Array.isArray(snap.polled) ? snap.polled : [])
  }

  /** Cancel everything in flight (undo, new game, leave). The table must not be reused afterwards. */
  dispose(): void {
    this.disposed = true
    for (const ac of this.windowAbort) ac.abort()
    this.driver.abort()
  }
  /** Cancel in-flight calls but keep the table usable (undo). */
  abort(): void {
    for (const ac of this.windowAbort) ac.abort()
    this.driver.abort()
  }
}

export function createAgentTable(o: TableOptions): AgentTable {
  return new AgentTable(o)
}

// ───────────────────────────── headless engine host ─────────────────────────────
export interface EngineHost extends TableHost {
  readonly actions: Action[]
  readonly sideActions: Action[]
  readonly refusedSide: number
}
/** A host that owns a plain engine game (no UI): agents / rule bots / scripted humans on any seat. */
export function createEngineHost(config: GameConfig, kinds: (SeatKind | undefined)[], botSeed = 7): EngineHost {
  let state = newGame(config)
  const rng = makeRng(botSeed)
  const actions: Action[] = []
  const sideActions: Action[] = []
  let refusedSide = 0
  let options = isOver(state) ? [] : legalActions(state)
  let side = isOver(state) ? [] : legalSideActions(state)
  const refresh = (): void => {
    options = isOver(state) ? [] : legalActions(state)
    side = isOver(state) ? [] : legalSideActions(state)
  }
  return {
    actions,
    sideActions,
    get refusedSide() { return refusedSide },
    state: () => state,
    options: () => options,
    side: () => side,
    seatKind: (seat) => (state.players[seat]?.isCrown ? 'crown' : kinds[seat] ?? 'bot'),
    applySide(seat, a) {
      if (a.player !== seat) { refusedSide++; return false }
      try {
        state = apply(state, a).state
      } catch {
        refusedSide++
        return false
      }
      sideActions.push(a)
      refresh()
      return true
    },
    applyMain(_seat, a) {
      try {
        state = apply(state, a).state
      } catch {
        return false
      }
      actions.push(a)
      refresh()
      return true
    },
    choose: (_seat) => chooseAction(state, options, rng),
  }
}

// ───────────────────────────── headless whole games ─────────────────────────────
export interface AgentGameOptions {
  config: GameConfig
  /** seat kinds for the non-Crown seats (default: all agents) */
  kinds?: (SeatKind | undefined)[]
  seats: AgentSeatConfig[]
  client: LlmClient
  mode?: TableTalkMode
  budget?: Partial<TableBudget>
  events?: AgentEvents
  tableEvents?: TableEvents
  maxSteps?: number
  seed?: number
  driver?: Partial<DriverOptions>
}
export interface AgentGameResult {
  table: AgentTable
  host: EngineHost
  state: GameState
  steps: number
  over: boolean
  usage: { total: UsageTotals; bySeat: Record<number, UsageTotals> }
  ms: number
}
/** Play one whole game to the end with the agents (and rule bots / scripted humans on the other seats). */
export async function runAgentGame(o: AgentGameOptions): Promise<AgentGameResult> {
  const t0 = Date.now()
  const kinds = o.kinds ?? Array.from({ length: o.config.players }, (_, i) => (o.seats.some((c) => c.seat === i) ? 'agent' : 'bot'))
  const host = createEngineHost(o.config, kinds, (o.seed ?? 1) + 100)
  const table = createAgentTable({ seats: o.seats, client: o.client, host, mode: o.mode, budget: o.budget, events: o.events, tableEvents: o.tableEvents, seed: o.seed, driver: o.driver })
  let steps = 0
  const max = o.maxSteps ?? 12000
  while (steps < max && (await table.step())) steps++
  await table.idle()
  const state = host.state()
  return { table, host, state, steps, over: isOver(state), usage: table.driver.usage(), ms: Date.now() - t0 }
}
export { zeroUsage }

/**
 * Seat configs for a table: personas are seeded from (gameSeed, table size) so every seat gets a different archetype; `models` overrides the model of single seats
 * (Sonnet by default, Haiku for novice difficulty, optional per seat).
 */
export function seatConfigsFor(gameSeed: number, tableSize: number, agentSeats: PlayerId[], opts: { models?: Partial<Record<number, AgentModel>>; model?: AgentModel; difficulty?: Difficulty } = {}): AgentSeatConfig[] {
  const personas = makeTable(gameSeed, tableSize, opts.difficulty ? { difficulty: opts.difficulty } : {})
  return agentSeats.map((seat) => {
    const persona = personas[seat]!
    return { seat, persona, model: opts.models?.[seat] ?? opts.model ?? persona.model }
  })
}
