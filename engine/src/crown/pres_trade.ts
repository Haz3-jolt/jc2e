// Crown as President: Trade (Crown Handbook p13): required dice per climate, region choice, additional funds, order filling and writer placement.
import { HOME_PORT, HOME_REGION, ORDER_DEFS, ORDER_NEIGHBORS } from '../data/index.js'
import type { Game } from '../game.js'
import { fillsOf, getSub, isPrevFilled, presidentOffice } from '../ops/pres_common.js'
import { companyFillable, validRegionSets } from '../ops/trade.js'
import { shipsInZone } from '../mech/world.js'
import { PRESIDENCY_ZONE } from '../data/index.js'
import type { Action, GameState, PlayerId, Presidency, RegionId } from '../types.js'
import { REGIONS } from '../types.js'
import { regionPriority } from './cards.js'
import { freeChoice, registerCrownPolicy, type CrownCtx } from './registry.js'
import { adjOf, clampDice, tradeRequiredDice } from './pres_util.js'
import { choosePlayerByButton } from './state.js'

/** Required dice of the Crown's Trade this turn (table + favors). */
export const tradeDice = (s: GameState, pres: Presidency): number => clampDice(tradeRequiredDice(s) + adjOf(s, `trade:${pres}`))

// ───────────────────────────── routes ─────────────────────────────
/** Value of an order for the Company's writer now (half when a firm already filled it this turn). */
export function orderValue(g: Game, id: string): number {
  const v = ORDER_DEFS[id]!.value
  return isPrevFilled(g, id) ? Math.floor(v / 2) : v
}
/** Graph distance (in order links) from each order to the nearest order of the Presidency's home region. */
function homeDistances(pres: Presidency): Record<string, number> {
  const dist: Record<string, number> = {}
  let frontier = Object.keys(ORDER_DEFS).filter((id) => ORDER_DEFS[id]!.region === HOME_REGION[pres])
  for (const id of frontier) dist[id] = 0
  while (frontier.length) {
    const next: string[] = []
    for (const id of frontier) for (const nb of ORDER_NEIGHBORS[id]!) if (dist[nb] === undefined) ((dist[nb] = dist[id]! + 1), next.push(nb))
    frontier = next
  }
  return dist
}
/** Larger = further south (regions are listed north to south; north_rank orders the orders inside a region). */
export const southerliness = (id: string): number => REGIONS.indexOf(ORDER_DEFS[id]!.region) * 10 + ORDER_DEFS[id]!.northRank

export interface Route {
  /** orders still to be filled (not counting `placed`) */
  set: string[]
  value: number
}
const better = (a: number[], b: number[]): boolean => {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! > b[i]!
  return false
}
/**
 * The most valuable trade route (rules p21 / Handbook p13 "Filling Orders"): the best connected set of at most `remaining` further orders in the declared
 * regions `D` that extends the already placed ones (starting at the home port). Ties: more orders in the home region, then orders closest to the home
 * region (smallest summed distance), then the most southerly orders; a last tie falls to the order ids.
 */
export function bestRoute(g: Game, pres: Presidency, D: RegionId[], placed: string[], remaining: number): Route | null {
  const dist = homeDistances(pres)
  const eligible = (id: string): boolean => D.includes(ORDER_DEFS[id]!.region) && companyFillable(g, pres, id) && !placed.includes(id)
  const homePort = HOME_PORT[pres]
  let best: { vec: number[]; key: string; set: string[] } | null = null
  const seen = new Set<string>()
  let budget = 300000
  const rec = (set: string[]): void => {
    if (budget-- <= 0) return
    const key = [...set].sort().join(',')
    if (seen.has(key)) return
    seen.add(key)
    if (set.length > 0) {
      const vec = [
        set.reduce((n, id) => n + orderValue(g, id), 0),
        set.filter((id) => ORDER_DEFS[id]!.region === HOME_REGION[pres]).length,
        -set.reduce((n, id) => n + (dist[id] ?? 99), 0),
        set.reduce((n, id) => n + southerliness(id), 0),
      ]
      if (!best || better(vec, best.vec) || (!better(best.vec, vec) && key < best.key)) best = { vec, key, set: [...set].sort() }
    }
    if (set.length >= remaining) return
    const cands = new Set<string>()
    const have = [...placed, ...set]
    if (have.length === 0) {
      if (eligible(homePort)) cands.add(homePort)
    } else for (const id of have) for (const nb of ORDER_NEIGHBORS[id]!) if (!have.includes(nb) && eligible(nb)) cands.add(nb)
    for (const c of [...cands].sort()) rec([...set, c])
  }
  rec([])
  const b = best as { vec: number[]; set: string[] } | null
  return b ? { set: b.set, value: b.vec[0]! } : null
}
const routeVec = (g: Game, pres: Presidency, r: Route): number[] => {
  const dist = homeDistances(pres)
  return [r.value, r.set.filter((id) => ORDER_DEFS[id]!.region === HOME_REGION[pres]).length, -r.set.reduce((n, id) => n + (dist[id] ?? 99), 0), r.set.reduce((n, id) => n + southerliness(id), 0)]
}

// ───────────────────────────── the plan ─────────────────────────────
export interface TradePlan {
  regions: RegionId[]
  /** £ spent in total: region penalty + required dice + the additional funds */
  spend: number
  dice: number
  value: number
}
const regionRank = (s: GameState, r: RegionId): number => regionPriority(s).indexOf(r)
/**
 * The Crown's Trade: among the declared-region sets that leave at least the required dice after the (regions-1) penalty, the one whose best route is
 * the most valuable (ties: that route's tie-break vector, then fewer regions, then the AI card's region priority). Spends penalty + required dice + up to
 * £3 more of the remaining treasury. Null when no set reaches the required dice ("they only trade if they can roll the required number").
 */
export function tradePlan(g: Game, pres: Presidency, onlyRegions?: RegionId[]): TradePlan | null {
  const s = g.s
  const T = s.offices[presidentOffice(pres)].treasury
  const req = tradeDice(s, pres)
  const n = shipsInZone(s, PRESIDENCY_ZONE[pres])
  let sets = validRegionSets(g, pres)
  if (onlyRegions) {
    const key = [...onlyRegions].sort().join(',')
    sets = sets.filter((D) => [...D].sort().join(',') === key)
  }
  let best: { D: RegionId[]; vec: number[]; ranks: number[] } | null = null
  for (const D of sets) {
    const pen = D.length - 1
    if (T - pen < req) continue
    const r = bestRoute(g, pres, D, [], n)
    if (!r) continue
    const vec = routeVec(g, pres, r)
    const ranks = D.map((x) => regionRank(s, x)).sort((a, b) => a - b)
    let take = false
    if (!best) take = true
    else if (better(vec, best.vec)) take = true
    else if (!better(best.vec, vec)) {
      if (D.length !== best.D.length) take = D.length < best.D.length
      else {
        for (let i = 0; i < ranks.length; i++) if (ranks[i] !== best.ranks[i]) { take = ranks[i]! < best.ranks[i]!; break }
      }
    }
    if (take) best = { D, vec, ranks }
  }
  if (!best) return null
  const pen = best.D.length - 1
  const extra = Math.min(3, T - pen - req)
  return { regions: best.D, spend: pen + req + extra, dice: req + extra, value: best.vec[0]! }
}

// ───────────────────────────── policies ─────────────────────────────
const pick = (c: CrownCtx, type: string, pred: (a: Action) => boolean = () => true): Action | undefined => c.options.find((a) => a.type === type && pred(a))

registerCrownPolicy('pres_trade_regions', (c) => {
  const pres = getSub(c.g).pres!
  const plan = tradePlan(c.g, pres)
  if (!plan) return pick(c, 'trade_cancel')
  const key = [...plan.regions].sort().join(',')
  return pick(c, 'trade_regions', (a) => [...(a.regions as RegionId[])].sort().join(',') === key) ?? { type: 'trade_regions', player: c.seat, regions: plan.regions }
})

registerCrownPolicy('pres_trade_spend', (c) => {
  const sub = getSub(c.g)
  const plan = tradePlan(c.g, sub.pres!, sub.trade?.regions)
  if (!plan) return pick(c, 'trade_cancel')
  return { type: 'trade_spend', player: c.seat, amount: plan.spend }
})

/**
 * Initiative ties ("ties in initiative are decided by the operating President", rules p40): the Handbook gives the Crown no preference, so it is a free choice
 * of the soloist / Button holder; between the two players' firms alone it is the player holding the Button (who then passes it).
 */
registerCrownPolicy('pres_trade_tie', (c) => {
  const tied = c.pending.data.tied as string[]
  const act = (entry: string): Action => ({ type: 'trade_tie', player: c.seat, entry })
  const humans = tied.filter((e) => e.startsWith('firm:') && c.s.crown!.humans.includes(Number(e.slice(5))))
  if (humans.length > 1 && humans.length === tied.length) {
    const who = choosePlayerByButton(c.g, humans.map((e) => Number(e.slice(5))))
    return act(`firm:${who}`)
  }
  return freeChoice(tied.map(act), 'The Crown must decide which firm fills orders first (initiative tie)')
})

/** Which writer owner the Crown places next: the favor-chosen player's, else its own first, else a player (two-player: the Button holder's, then the Button passes). */
function writerOwner(c: CrownCtx, owners: PlayerId[]): PlayerId | undefined {
  if (owners.length <= 1) return undefined
  const forced = c.mods.writer as PlayerId | undefined
  if (forced !== undefined && owners.includes(forced)) return forced
  if (owners.includes(c.seat)) return c.seat
  const humans = owners.filter((o) => c.s.crown!.humans.includes(o))
  return humans.length > 1 ? choosePlayerByButton(c.g, humans) : undefined
}
registerCrownPolicy('pres_trade_place', (c) => {
  const g = c.g
  const sub = getSub(g)
  const pres = sub.pres!
  const t = sub.trade!
  const cands = c.pending.data.candidates as string[]
  const dist = homeDistances(pres)
  const route = bestRoute(g, pres, t.regions, t.placed, t.ships - t.placed.length)
  const inRoute = cands.filter((id) => route?.set.includes(id))
  const pool = inRoute.length ? inRoute : cands
  // highest value first (the Crown's own writers go to the best orders), then home region, then closest, then most southerly
  const order = [...pool].sort(
    (a, b) =>
      orderValue(g, b) - orderValue(g, a) ||
      Number(ORDER_DEFS[b]!.region === HOME_REGION[pres]) - Number(ORDER_DEFS[a]!.region === HOME_REGION[pres]) ||
      (dist[a] ?? 99) - (dist[b] ?? 99) ||
      southerliness(b) - southerliness(a) ||
      (a < b ? -1 : 1),
  )[0]!
  const box = g.s.writers[pres]
  const who = writerOwner(c, [...new Set(box)])
  const act = (writer?: PlayerId): Action => ({ type: 'trade_place', player: c.seat, order, ...(writer === undefined ? {} : { writer }) })
  if (who === undefined) return act()
  return act(who)
})
