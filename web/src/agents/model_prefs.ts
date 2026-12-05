// Session-level model options and the spend guard of the AI players (the menu and the Setup panel read them; driver_session.ts applies them).
//   windowsModel   'haiku' (default) = table-talk window polls use Haiku 5.5 for EVERY seat, decisions keep the seat's own model; 'same' = windows use the seat's model
//   softBudgetUsd  the user's spending guard: at this spend the agents stop looking up between turns (windows), at hardUsd decisions fall back to the rule bot (flagged)
//   estimateGame   rough dollars for a whole game from prices.json and measured per-call token profiles ("Sonnet vs Haiku" in Setup and menu)
// Preferences persist per browser (localStorage, guarded); they are NOT part of a save, so reloading a game keeps your guard.
import prices from './prices.json'
import { createStore } from '../lib/store.js'
import type { AgentModel, TableTalkMode } from './types.js'

export type WindowsModelPref = 'haiku' | 'same'
export const WINDOW_MODEL = 'claude-haiku-5-5' as const satisfies AgentModel
/** choices offered in the menu (USD) */
export const SOFT_BUDGETS: readonly number[] = [2, 5, 10, 14]
export const DEFAULT_SOFT_BUDGET = 10
/** the proxy refuses calls above AGENT_BUDGET_USD (default 20): the table's hard limit stays below it */
export const MAX_HARD_BUDGET = 18

const K_WIN = 'jc2e.windowsModel'
const K_BUDGET = 'jc2e.softBudget'
const store = (): Storage | null => {
  try { return typeof localStorage !== 'undefined' ? localStorage : null } catch { return null }
}
function loadWin(): WindowsModelPref {
  try { return store()?.getItem(K_WIN) === 'same' ? 'same' : 'haiku' } catch { return 'haiku' }
}
function loadBudget(): number {
  try {
    const n = Number(store()?.getItem(K_BUDGET))
    return Number.isFinite(n) && n >= 1 && n <= MAX_HARD_BUDGET ? n : DEFAULT_SOFT_BUDGET
  } catch { return DEFAULT_SOFT_BUDGET }
}

export const modelPrefs = createStore<{ windowsModel: WindowsModelPref; softBudgetUsd: number }>({ windowsModel: loadWin(), softBudgetUsd: loadBudget() })

export function setWindowsModel(m: WindowsModelPref): void {
  if (m !== 'haiku' && m !== 'same') return
  modelPrefs.set({ windowsModel: m })
  try { store()?.setItem(K_WIN, m) } catch { /* ignore */ }
}
export function setSoftBudget(usd: number): void {
  if (!Number.isFinite(usd) || usd < 1) return
  const v = Math.min(MAX_HARD_BUDGET - 1, Math.round(usd * 100) / 100)
  modelPrefs.set({ softBudgetUsd: v })
  try { store()?.setItem(K_BUDGET, String(v)) } catch { /* ignore */ }
}
/** the model a negotiation window is answered with for a seat (undefined = the seat's own model) */
export const windowModelOf = (): AgentModel | undefined => (modelPrefs.get().windowsModel === 'haiku' ? WINDOW_MODEL : undefined)
/** soft / hard limits for a chosen soft budget: the hard limit leaves room for the decisions that are in flight, and stays under the proxy's own cap */
export const budgetFor = (_softUsd: number): { softUsd: number; hardUsd: number } => ({ softUsd: Number.POSITIVE_INFINITY, hardUsd: Number.POSITIVE_INFINITY }) // no spending cap: the user never asked for one

// ───────────────────────────── cost estimate ─────────────────────────────
interface Price { in: number; out: number; cacheRead: number; cacheWrite: number }
const PRICE = prices as unknown as Record<string, Price | string>
const priceOf = (m: AgentModel): Price => PRICE[m] as Price

/** Measured tokens of one call in the real-model review games (static prefix ~38k cached, the rest fresh). */
export interface CallProfile { inTok: number; cacheRead: number; outTok: number }
export const PROFILES: Record<'decision' | 'window', Record<AgentModel, CallProfile>> = {
  decision: {
    'claude-sonnet-5-5': { inTok: 5500, cacheRead: 38000, outTok: 260 },
    'claude-haiku-5-5': { inTok: 6000, cacheRead: 38000, outTok: 380 },
  },
  window: {
    'claude-sonnet-5-5': { inTok: 1950, cacheRead: 38000, outTok: 80 },
    'claude-haiku-5-5': { inTok: 2050, cacheRead: 38000, outTok: 140 },
  },
}
/** Per seat and game, 1710 four-player baseline from the fake-model games (decisions ~60 per seat; polls per seat by table talk mode), and how other scenarios scale it. */
export const LOAD = {
  decisions: 60,
  windows: { quiet: 16, normal: 104, lively: 220 } as Record<TableTalkMode, number>,
  scenario: { '1710': { d: 1, w: 1 }, '1758': { d: 1.2, w: 1.2 }, '1813': { d: 1.15, w: 1.3 }, long_1710: { d: 1.7, w: 1.5 } } as Record<string, { d: number; w: number }>,
  /** the five-minute prompt cache expires while a person thinks: this many full prefix re-writes per seat and model */
  cacheRewrites: 6,
  prefixTokens: 38000,
}
export const callUsd = (m: AgentModel, p: CallProfile): number => {
  const pr = priceOf(m)
  return (p.inTok * pr.in + p.outTok * pr.out + p.cacheRead * pr.cacheRead) / 1e6
}
const rewriteUsd = (m: AgentModel): number => (LOAD.prefixTokens * (priceOf(m).cacheWrite - priceOf(m).cacheRead) * LOAD.cacheRewrites) / 1e6

export interface GameSpec {
  /** one entry per agent seat */
  models: AgentModel[]
  talk: TableTalkMode
  windowsModel: WindowsModelPref
  scenario?: string
}
export interface GameEstimate {
  /** expected dollars for the whole game (APPROXIMATE) */
  total: number
  lo: number
  hi: number
  perSeat: number[]
  allSonnet: number
  allHaiku: number
}
export function estimateSeat(model: AgentModel, talk: TableTalkMode, windowsModel: WindowsModelPref, scenario = '1710'): number {
  const sc = LOAD.scenario[scenario] ?? LOAD.scenario['1710']!
  const wModel: AgentModel = windowsModel === 'haiku' ? WINDOW_MODEL : model
  const dec = LOAD.decisions * sc.d * callUsd(model, PROFILES.decision[model])
  const win = LOAD.windows[talk] * sc.w * callUsd(wModel, PROFILES.window[wModel])
  return dec + win + rewriteUsd(model) + (wModel !== model ? rewriteUsd(wModel) : 0)
}
export function estimateGame(g: GameSpec): GameEstimate {
  const per = g.models.map((m) => estimateSeat(m, g.talk, g.windowsModel, g.scenario))
  const total = per.reduce((a, b) => a + b, 0)
  const n = g.models.length
  return {
    total, lo: total * 0.6, hi: total * 1.6, perSeat: per,
    allSonnet: n * estimateSeat('claude-sonnet-5-5', g.talk, g.windowsModel, g.scenario),
    allHaiku: n * estimateSeat('claude-haiku-5-5', g.talk, g.windowsModel, g.scenario),
  }
}
export const usd = (n: number): string => (n < 0.1 ? `$${n.toFixed(2)}` : n < 10 ? `$${n.toFixed(2)}` : `$${n.toFixed(1)}`)
