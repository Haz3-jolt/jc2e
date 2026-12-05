// Favors and promise cubes (rules p46) and the favor windows.
//
//  * A Favor is {id, text, cost, windows, ...}. `cost` follows the handbook's printed numbers: +N = the player DOES something for the Crown and
//    gains up to N cubes from the Crown (blue box); -N = the player PAYS N cubes to the Crown to make it do something (red box).
//  * `windows` lists the window ids the favor is offered in. A window id is either a Crown pending kind (the favor is offered right BEFORE the
//    Crown answers that decision; the favor may write modifications for the Crown's policy with setMod) or a named window that a phase module
//    opens with openFavorWindow(g, id) (e.g. the start of the London Season). 'family_board' favors are SIDE actions, see familyFavors below.
//  * A player can never perform a favor they cannot fully pay; a +N favor gains less when the Crown holds fewer cubes.
//  * Mandatory favors (dark boxes) are applied automatically when a window opens and their conditions hold (paying as many cubes as the player has).
//  * The window is the 'crown_favor' pending decision: every offer is an action {type:'crown_favor', player, favor, params?} or {type:'crown_favor_pass'};
//    solo: addressed to the soloist, two-player: addressed to the Player Button holder but either human may answer. The window loops until all
//    actors have passed consecutively.
import { Game, assert, illegal } from '../game.js'
import type { PendingHandler, SideHandler } from '../protocol.js'
import type { Action, CrownDifficulty, GameState, Pending, PlayerId } from '../types.js'
import { NEGOTIATION } from '../phases/negotiation.js'
import { watchMoney } from '../phases/beats_econ.js'
import { receiveBlocked } from '../phases/cards_prestige.js'
import { crownCubes, crownOf, cubesOf, gainCubes, humanSeats, isSolo, leadHuman, payCubes, transferCubes } from './state.js'

/* eslint-disable @typescript-eslint/no-explicit-any */
export type Params = Record<string, unknown>

export interface FavorCtx {
  g: Game
  /** window id (a Crown pending kind or a named window) */
  window: string
  /** the Crown decision waiting behind this window (parked in s.crown.held), or null for phase-opened / side windows */
  pending: Pending | null
  /** data given to openFavorWindow(g, id, {data}) */
  data: Record<string, unknown>
  /** this window's modification store (s.crown.mods[window]) */
  mods: Record<string, unknown>
}

export interface Favor {
  id: string
  text: string
  /** printed cube number: +N gain (player does something for the Crown), -N pay (player asks something of the Crown) */
  cost: number
  windows: string[]
  /** restrict to solo / two-player games */
  only?: 'solo' | 'two'
  /** restrict to difficulty levels */
  difficulties?: CrownDifficulty[]
  /** dark box: applied automatically (as many cubes as the player has) when the window opens and available() holds */
  mandatory?: boolean
  /** false = at most once per window (default: as many times as you wish) */
  repeatable?: boolean
  /** extra conditions (default true). Must be pure. */
  available?(c: FavorCtx, player: PlayerId): boolean
  /** parameter choices (which share / ship / order ...). Default: one parameterless offer. Must be pure; `[]` = not offered. */
  params?(c: FavorCtx, player: PlayerId): Params[]
  /** amount for X-dependent favors (positive = gain, negative = pay); overrides `cost` */
  cubes?(c: FavorCtx, player: PlayerId, params: Params): number
  /** perform the game effect (cube payment is done by the engine around it). Throw IllegalAction when impossible. */
  apply(c: FavorCtx, player: PlayerId, params: Params): void
}

export const FAVORS: Record<string, Favor> = {}
export function registerFavor(f: Favor): Favor {
  assert(!FAVORS[f.id], `favor ${f.id} already registered`)
  FAVORS[f.id] = f
  return f
}
export function registerFavors(fs: Favor[]): void {
  for (const f of fs) registerFavor(f)
}

/** Write a modification for the Crown's policy of this window (read back as `c.mods[key]` in the policy / via takeMods). */
export function setMod(c: FavorCtx, key: string, value: unknown): void {
  const m = (crownOf(c.g.s).mods[c.window] ??= {})
  m[key] = value
  c.mods = m
}
/** Read and clear the modifications of a (phase-opened) window. */
export function takeMods(g: Game, window: string): Record<string, unknown> {
  const c = crownOf(g.s)
  const m = c.mods[window] ?? {}
  delete c.mods[window]
  return m
}

const modeOk = (s: GameState, f: Favor): boolean => (!f.only || (f.only === 'solo') === isSolo(s)) && (!f.difficulties || f.difficulties.includes(crownOf(s).difficulty))
export const favorsIn = (s: GameState, window: string): Favor[] => Object.values(FAVORS).filter((f) => f.windows.includes(window) && modeOk(s, f))

function ctxFor(g: Game, window: string, data: Record<string, unknown>, pending: Pending | null): FavorCtx {
  const c = crownOf(g.s)
  return { g, window, pending, data, mods: (c.mods[window] ??= {}) }
}
function amount(f: Favor, c: FavorCtx, player: PlayerId, params: Params): number {
  return f.cubes ? f.cubes(c, player, params) : f.cost
}

export interface Offer {
  favor: Favor
  player: PlayerId
  params: Params
  n: number
}
/** Every (favor, parameters) the human can perform right now in this window (affordable, conditions met). */
export function offersFor(c: FavorCtx, players: PlayerId[], done: string[] = []): Offer[] {
  const s = c.g.s
  const out: Offer[] = []
  for (const player of players)
    for (const f of favorsIn(s, c.window)) {
      if (f.mandatory) continue
      if (f.repeatable === false && done.includes(f.id)) continue
      if (f.available && !f.available(c, player)) continue
      for (const params of f.params ? f.params(c, player) : [{}]) {
        const n = amount(f, c, player, params)
        if (n < 0 && cubesOf(s, player) < -n) continue // never a favor you cannot fully pay
        if (n > 0 && crownCubes(s) < 1) continue // nothing to gain
        out.push({ favor: f, player, params, n })
      }
    }
  return out
}
const sameParams = (a: Params, b: Params): boolean => JSON.stringify(a ?? {}) === JSON.stringify(b ?? {})

/** Perform a favor for `player`: effect first (may throw), then the cubes. `clip`: pay as many cubes as the player has (mandatory favors). */
export function performFavor(c: FavorCtx, player: PlayerId, f: Favor, params: Params, clip = false): void {
  const g = c.g
  const n = amount(f, c, player, params)
  let pay = n < 0 ? -n : 0
  if (clip) pay = Math.min(pay, cubesOf(g.s, player))
  assert(cubesOf(g.s, player) >= pay, `player ${player} cannot pay ${pay} promise cube(s)`)
  watchMoney(g, 'crown_favor', 'A favor with the Crown', () => f.apply(c, player, params), player)
  if (pay) payCubes(g, player, pay)
  else if (n > 0) gainCubes(g, player, n)
  g.log(`Favor: ${f.text} (${n >= 0 ? '+' : ''}${n} cube${Math.abs(n) === 1 ? '' : 's'}) by player ${player}`)
}

function applyMandatory(c: FavorCtx): void {
  const s = c.g.s
  for (const f of favorsIn(s, c.window)) {
    if (!f.mandatory) continue
    for (const player of humanSeats(s)) {
      if (f.available && !f.available(c, player)) continue
      for (const params of f.params ? f.params(c, player) : [{}]) performFavor(c, player, f, params, true)
    }
  }
}

// ───────────────────────────── windows ─────────────────────────────
interface WindowData {
  window: string
  key: string | null
  actors: PlayerId[]
  done: string[]
  passed: PlayerId[]
  data: Record<string, unknown>
}
const windowKey = (s: GameState, key: string): string => `${s.turn}|${key}`
const dataOf = (p: Pending): WindowData => p.data as unknown as WindowData

function pendWindow(g: Game, d: WindowData): void {
  const s = g.s
  g.pend('crown_favor', leadHuman(s), `Favors with the Crown (${d.window})${s.crown!.mode === 'two' ? ': either player may act' : ''}`, d as unknown as Record<string, unknown>)
}
function closeWindow(g: Game, d: WindowData): void {
  const s = g.s
  const c = crownOf(s)
  if (d.key) {
    c.windowsDone = c.windowsDone.filter((k) => k.startsWith(`${s.turn}|`))
    c.windowsDone.push(windowKey(s, d.key))
  }
  if (c.held) {
    s.pending = c.held
    c.favorDoneFor = c.held.id
    c.held = null
  }
}
function newWindow(g: Game, window: string, key: string | null, data: Record<string, unknown>): WindowData {
  return { window, key, actors: [...humanSeats(g.s)], done: [], passed: [], data }
}

/**
 * Open a named favor window from a phase module (e.g. `if (openFavorWindow(g, 'london_start')) return`). Applies mandatory favors, then, if any
 * favor can be offered, pends 'crown_favor' and returns true (the module's advance() must return and will be called again when the window is
 * closed; the window then does not reopen this turn: `key` (default = window id) identifies it). Returns false when there is nothing to offer.
 * Use distinct `key`s to open the same window several times in a turn.
 */
export function openFavorWindow(g: Game, window: string, opts: { key?: string; data?: Record<string, unknown> } = {}): boolean {
  const s = g.s
  const c = s.crown
  if (!c) return false
  const key = opts.key ?? window
  if (c.windowsDone.includes(windowKey(s, key))) return false
  const d = newWindow(g, window, key, opts.data ?? {})
  const ctx = ctxFor(g, window, d.data, null)
  applyMandatory(ctx)
  if (offersFor(ctx, d.actors).length === 0) {
    closeWindow(g, d)
    return false
  }
  pendWindow(g, d)
  return true
}
/** Engine hook: before the Crown answers pending decision `s.pending`, offer the favors registered for its kind. Returns true if a window was opened. */
export function openDecisionWindow(g: Game): boolean {
  const s = g.s
  const c = crownOf(s)
  const p = s.pending!
  if (favorsIn(s, p.kind).length === 0) return false
  const d = newWindow(g, p.kind, null, { pendingKind: p.kind, ...(p.data as Record<string, unknown>) })
  const ctx = ctxFor(g, p.kind, d.data, p)
  applyMandatory(ctx)
  if (offersFor(ctx, d.actors).length === 0) return false
  c.held = p
  s.pending = null
  pendWindow(g, d)
  return true
}

export const favorHandlers: Record<string, PendingHandler> = {
  crown_favor: {
    options(g, p) {
      const d = dataOf(p)
      const c = ctxFor(g, d.window, d.data, g.s.crown!.held)
      const out: Action[] = offersFor(c, d.actors, d.done).map((o) => ({
        type: 'crown_favor', player: o.player, favor: o.favor.id, ...(Object.keys(o.params).length ? { params: o.params } : {}),
      }))
      for (const a of d.actors) out.push({ type: 'crown_favor_pass', player: a })
      return out
    },
    apply(g, p, a) {
      const d = dataOf(p)
      assert(d.actors.includes(a.player), `player ${a.player} cannot act in this favor window`)
      if (a.type === 'crown_favor_pass') {
        if (!d.passed.includes(a.player)) d.passed.push(a.player)
        if (d.actors.every((x) => d.passed.includes(x))) return closeWindow(g, d)
        return pendWindow(g, d)
      }
      assert(a.type === 'crown_favor', 'expected crown_favor or crown_favor_pass')
      const c = ctxFor(g, d.window, d.data, g.s.crown!.held)
      const offer = offersFor(c, [a.player], d.done).find((o) => o.favor.id === a.favor && sameParams(o.params, a.params ?? {}))
      assert(offer, `favor ${a.favor} is not available to player ${a.player} now`)
      performFavor(c, a.player, offer.favor, offer.params)
      d.passed = []
      if (offer.favor.repeatable === false) d.done.push(offer.favor.id)
      const c2 = ctxFor(g, d.window, d.data, g.s.crown!.held)
      if (offersFor(c2, d.actors, d.done).length === 0) return closeWindow(g, d)
      return pendWindow(g, d)
    },
  },
}

// ───────────────────────────── Crown family board favors (side actions) ─────────────────────────────
// "Anytime between the start of the Firms phase and the end of the Revenue phase, you may: give (or take) ..." (board image punch_front_7).
export const FAMILY_BOARD = 'family_board'
const FAVOR_PHASES = ['firms', 'hiring', 'operation', 'bonuses', 'revenue']
export const inFamilyFavorWindow = (s: GameState): boolean => FAVOR_PHASES.includes(s.phase)

const shipyardFitted = (s: GameState, e: { ship?: string }): boolean => !!e.ship && s.ships[e.ship]?.location !== 'yard'
type EntPred = (s: GameState, e: GameState['enterprises'][string]) => boolean
const entParams = (who: 'giver' | 'taker', pred: EntPred, kind?: 'workshop' | 'shipyard') => (c: FavorCtx, player: PlayerId): Params[] => {
  const s = c.g.s
  const from = who === 'giver' ? player : s.crown!.seat
  const to = who === 'giver' ? s.crown!.seat : player
  return Object.values(s.enterprises)
    .filter((e) => e.owner === from && pred(s, e) && (who === 'giver' || !kind || !receiveBlocked(s, to, kind)))
    .map((e) => ({ id: e.id }))
}
const transfer = (who: 'giver' | 'taker') => (c: FavorCtx, player: PlayerId, params: Params): void => {
  const s = c.g.s
  const crown = s.crown!.seat
  const from = who === 'giver' ? player : crown
  const to = who === 'giver' ? crown : player
  NEGOTIATION.xfer_enterprise!.apply(c.g, { type: 'xfer_enterprise', player: from, from, to, id: String(params.id) })
}
const pairs: [string, string, number, number, EntPred][] = [
  ['unfitted_shipyard', 'an unfitted shipyard', 2, -4, (s, e) => e.kind === 'shipyard' && !shipyardFitted(s, e)],
  ['fitted_shipyard', 'a fitted shipyard', 3, -5, (s, e) => e.kind === 'shipyard' && shipyardFitted(s, e)],
  ['uninvested_workshop', 'an uninvested workshop', 4, -6, (_s, e) => e.kind === 'workshop' && !e.invested],
  ['invested_workshop', 'an invested workshop', 1, -3, (_s, e) => e.kind === 'workshop' && !!e.invested],
  ['luxury', 'a luxury', 5, -7, (_s, e) => e.kind === 'luxury'],
]
const boardFavors: Favor[] = []
for (const [id, label, give, take, pred] of pairs) {
  const kind = id.includes('shipyard') ? 'shipyard' : id.includes('workshop') ? 'workshop' : undefined
  boardFavors.push(
    { id: `fb_give_${id}`, text: `Give ${label} to the Crown`, cost: give, windows: [FAMILY_BOARD], params: entParams('giver', pred), apply: transfer('giver') },
    { id: `fb_take_${id}`, text: `Take ${label} from the Crown`, cost: take, windows: [FAMILY_BOARD], params: entParams('taker', pred, kind), apply: transfer('taker') },
  )
}
boardFavors.push(
  {
    id: 'fb_give_prestige_enterprise', text: 'Give an enterprise from a prestige card to the Crown', cost: 4, windows: [FAMILY_BOARD],
    params: entParams('giver', (_s, e) => e.kind === 'prestige'), apply: transfer('giver'),
  },
  {
    id: 'fb_give_3', text: 'Give £3 to the Crown', cost: 2, windows: [FAMILY_BOARD],
    available: (c, p) => c.g.s.players[p]!.cash >= 3,
    apply(c, p) {
      const s = c.g.s
      assert(s.players[p]!.cash >= 3, 'you need £3')
      s.players[p]!.cash -= 3
      s.players[s.crown!.seat]!.cash += 3
    },
  },
  {
    // [EASY MODE ONLY] Remove a promise card from the game: +X cubes, X = Turn / 2 rounded up.
    id: 'fb_remove_promise', text: 'Remove a promise card from the game (easy mode)', cost: 1, windows: [FAMILY_BOARD], difficulties: ['easy'],
    params: (c, p) => c.g.s.promises.filter((x) => x.holder === p).map((x) => ({ id: x.id })),
    cubes: (c) => Math.ceil(c.g.s.turn / 2),
    apply(c, _p, params) {
      const s = c.g.s
      const i = s.promises.findIndex((x) => x.id === params.id)
      assert(i >= 0, 'no such promise card')
      s.promises.splice(i, 1)
      s.crown!.removedPromises++
    },
  },
)
registerFavors(boardFavors)

function boardCtx(g: Game): FavorCtx {
  return ctxFor(g, FAMILY_BOARD, {}, null)
}
export const crownFamilyFavor: SideHandler = {
  options(g) {
    if (!g.s.crown || !inFamilyFavorWindow(g.s) || g.s.phase === 'over') return []
    return offersFor(boardCtx(g), humanSeats(g.s)).map((o) => ({
      type: 'crown_family_favor', player: o.player, favor: o.favor.id, ...(Object.keys(o.params).length ? { params: o.params } : {}),
    }))
  },
  apply(g, a) {
    assert(g.s.crown, 'there is no Crown in this game')
    assert(inFamilyFavorWindow(g.s), 'Crown family board favors are available from the start of the Firms phase to the end of the Revenue phase only')
    assert(humanSeats(g.s).includes(a.player), 'only a human player can ask the Crown for favors')
    const c = boardCtx(g)
    const offer = offersFor(c, [a.player]).find((o) => o.favor.id === a.favor && sameParams(o.params, a.params ?? {}))
    if (!offer) illegal(`favor ${a.favor} is not available to player ${a.player} now`)
    performFavor(c, a.player, offer.favor, offer.params)
  },
}
export const crownCubeXfer: SideHandler = {
  options(g) {
    const s = g.s
    if (!s.crown || s.crown.mode !== 'two') return []
    return s.crown.humans.filter((h) => cubesOf(s, h) > 0).map((h) => ({ type: 'crown_cubes_xfer', player: h, to: s.crown!.humans.find((x) => x !== h)!, n: 1 }))
  },
  apply(g, a) {
    assert(g.s.crown?.mode === 'two', 'cubes can only be traded in a two-player game')
    transferCubes(g, a.player, Number(a.to), Number(a.n))
  },
}
export const crownPassButton: SideHandler = {
  options(g) {
    const s = g.s
    return s.crown?.mode === 'two' && s.crown.button !== null ? [{ type: 'crown_pass_button', player: s.crown.button }] : []
  },
  apply(g, a) {
    const c = crownOf(g.s)
    assert(c.mode === 'two' && c.button === a.player, 'you do not hold the Player Button')
    c.button = c.humans.find((h) => h !== a.player)!
    g.log(`Player ${a.player} passes the Player Button to player ${c.button}`)
  },
}
export const CROWN_SIDE: Record<string, SideHandler> = {
  crown_family_favor: crownFamilyFavor,
  crown_cubes_xfer: crownCubeXfer,
  crown_pass_button: crownPassButton,
}
