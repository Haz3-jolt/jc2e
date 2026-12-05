// Frozen game positions for the behaviour battery: a game is played by the engine rule bot up to a wanted decision, then the state is
// cloned and shaken (cash, VP, Company tracks, shares, blackmail ...) so the dilemma is exactly the one the battery names.
// Only mutates plain state; the options are re-derived from the engine (legalActions) so every option is a real one.
import '../../../../engine/src/engine.js'
import { cloneJson } from '../../../../engine/src/clone.js'
import { legalActions, legalSideActions } from '../../../../engine/src/engine.js'
import { sharesOf } from '../../../../engine/src/mech/basic.js'
import type { Action, GameState, PlayerId } from '../../../../engine/src/types.js'
import { createEngineHost, deciderOf } from '../orchestrate.js'

export const FAMILY_NAMES = ['Hastings', 'Walsh', 'Benyon', 'Larkins']

export interface ReachSpec {
  kind: string
  /** base-game seed (also the bot seed + 100) */
  seed: number
  /** first turn at which the decision may be taken */
  minTurn?: number
  /** the n-th matching decision (1 = first) */
  nth?: number
  /** extra filter on the reached decision */
  pred?: (st: GameState, seat: PlayerId) => boolean
}

export interface Frozen {
  state: GameState
  seat: PlayerId
}

const cache = new Map<string, Frozen>()
const specKey = (r: ReachSpec): string => `${r.kind}|${r.seed}|${r.minTurn ?? 1}|${r.nth ?? 1}|${r.pred ? r.pred.toString() : ''}`

/** Play rule bots until the wanted decision comes up (cached per spec). The returned state is a private clone: mutate freely. */
export function reach(spec: ReachSpec): Frozen {
  const k = specKey(spec)
  let f = cache.get(k)
  if (!f) {
    const host = createEngineHost({ scenario: '1710', players: 4, seed: spec.seed, names: FAMILY_NAMES }, ['bot', 'bot', 'bot', 'bot'], spec.seed + 100)
    let seen = 0
    let found: Frozen | null = null
    for (let n = 0; n < 9000; n++) {
      const st = host.state()
      if (!st.pending) break
      const seat = deciderOf(st)
      if (seat === null) break
      if (st.pending.kind === spec.kind && st.turn >= (spec.minTurn ?? 1) && (!spec.pred || spec.pred(st, seat))) {
        if (++seen >= (spec.nth ?? 1)) { found = { state: cloneJson(st), seat }; break }
      }
      host.applyMain(seat, host.choose!(seat) as Action)
    }
    if (!found) throw new Error(`position not reachable: ${spec.kind} seed ${spec.seed} turn>=${spec.minTurn ?? 1} nth ${spec.nth ?? 1}`)
    f = found
    cache.set(k, f)
  }
  return { state: cloneJson(f.state), seat: f.seat }
}

// ───────────────────────────── mutators ─────────────────────────────
export function setCash(st: GameState, seat: PlayerId, cash: number): void { st.players[seat]!.cash = cash }
export function setVp(st: GameState, seat: PlayerId, vp: number): void { st.players[seat]!.vp = vp }
/** Company tracks: standing is the track index (0 = F, 1..7), debt the track index (0..8). */
export function setCompany(st: GameState, c: Partial<{ standing: number; debt: number; balance: number; emergencyLoansThisTurn: number }>): void { Object.assign(st.company, c) }
/** Give `seat` exactly n Company shares, keeping the total number of shares: the difference is taken from (or given to) the other families. */
export function setShares(st: GameState, seat: PlayerId, n: number): void {
  const before = st.court.length
  st.court = st.court.filter((x) => x !== seat)
  const inSlot = st.chairmanShare && st.chairman === seat ? 1 : 0
  const want = Math.max(0, n - inSlot)
  for (let i = 0; i < want; i++) st.court.push(seat)
  // restore the total: drop other families' shares (from the end) or hand the slack to the first other family
  while (st.court.length > before) {
    const j = [...st.court].reverse().findIndex((x) => x !== seat)
    if (j < 0) break
    st.court.splice(st.court.length - 1 - j, 1)
  }
  const other = st.players.map((p) => p.id).find((i) => i !== seat)!
  while (st.court.length < before) st.court.push(other)
}
/** pending.data / prompt carry numbers computed when the decision was opened: refresh them after the state was shaken */
export function syncPending(st: GameState): void {
  const p = st.pending
  if (!p) return
  const d = p.data as Record<string, unknown>
  const total = st.court.length + (st.chairmanShare ? 1 : 0)
  switch (p.kind) {
    case 'ops_chairman_action':
      d.balance = st.company.balance
      d.debt = st.company.debt
      p.prompt = `Chairman: seek debt and/or allocate the Company Balance (£${st.company.balance})`
      break
    case 'ops_director_action': {
      const t = st.offices['director_of_trade']!.treasury
      d.treasury = t
      p.prompt = `Director of Trade: Special Envoy (treasury £${t})?`
      break
    }
    case 'ops_shipping_action': {
      const t = st.offices['manager_of_shipping']!.treasury
      d.treasury = t
      p.prompt = `Manager of Shipping: lease, fit or buy ships (treasury £${t}, must end at £2 or less)`
      break
    }
    case 'econ_dividends':
      d.cost = total
      d.max = st.chairman === null || total <= 0 ? 0 : Math.floor(st.company.balance / total)
      p.prompt = `Chairman: pay dividends (£${total} each)?`
      break
    case 'parl_vote':
      if (typeof p.player === 'number') d.cash = st.players[p.player]!.cash
      break
  }
}
export const sharesHeld = (st: GameState, seat: PlayerId): number => sharesOf(st, seat)
export function giveBlackmail(st: GameState, seat: PlayerId, id: string): void { st.players[seat]!.blackmail.push({ id, faceUp: false }) }
/** Turn the acting seat's rivals into a table where `leader` has `lead` VP more than the next best */
export function makeLeader(st: GameState, leader: PlayerId, lead: number): void {
  const others = st.players.filter((p) => p.id !== leader).map((p) => p.vp)
  st.players[leader]!.vp = Math.max(...others) + lead
}
/** the other seats, in seat order */
export const rivalsOf = (st: GameState, seat: PlayerId): PlayerId[] => st.players.map((p) => p.id).filter((i) => i !== seat)

export interface Frame {
  state: GameState
  seat: PlayerId
  options: Action[]
  side: Action[]
}
export function frame(f: Frozen): Frame {
  syncPending(f.state)
  return { state: f.state, seat: f.seat, options: legalActions(f.state), side: legalSideActions(f.state) }
}

// ───────────────────────────── Company presets ─────────────────────────────
export type Level = 'safe' | 'watch' | 'danger' | 'failing'
/**
 * Rewrite the Revenue history in the log so the trend (and the "if income repeats" projection) reads `balances` (oldest first).
 * The earlier real entries are removed; synthetic ones are written for turns before the current one.
 */
export function setTrend(st: GameState, balances: number[], expenses = 9): void {
  st.log = st.log.filter((e) => !(e.phase === 'revenue' && /^(Company expenses|The Company takes|Standing \d+→)/.test(e.text)))
  const n = balances.length
  balances.forEach((b, i) => {
    const turn = Math.max(1, st.turn - n + i)
    const idx = st.log.findIndex((e) => e.turn > turn)
    const entry = { turn, phase: 'revenue' as const, text: `Company expenses £${expenses} (debt ${st.company.debt}, armies 3, ships ${Math.max(0, expenses - 3 - st.company.debt)}); Balance £${b}` }
    if (idx < 0) st.log.push(entry)
    else st.log.splice(idx, 0, entry)
  })
}
/** put the Company in a named condition (Standing, Debt and the Revenue history the projection reads) */
export function companyAt(st: GameState, level: Level): void {
  const preset: Record<Level, { standing: number; debt: number; trend: number[] }> = {
    safe: { standing: 6, debt: 1, trend: [26, 26] },
    watch: { standing: 5, debt: 3, trend: [17, 17] },
    danger: { standing: 2, debt: 4, trend: [18, 17] },
    failing: { standing: 1, debt: 6, trend: [6, 5] },
  }
  const p = preset[level]
  setCompany(st, { standing: p.standing, debt: p.debt, emergencyLoansThisTurn: 0 })
  setTrend(st, p.trend)
  if (st.phase === 'operation' && st.pending?.kind !== 'ops_chairman_action') st.company.balance = Math.max(st.company.balance, level === 'failing' ? 1 : 24)
}
