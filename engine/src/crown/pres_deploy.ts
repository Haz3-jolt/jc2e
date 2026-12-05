// Crown as Commander (Crown Handbook p11-12): Local Alliance purchases, Deploy target regions, required dice per climate, exact piece exhaustion,
// "Deploy again?" and their favors (+ the Commander-side favors a player earns / pays when the Crown is President).
import { ALLIANCE_BY_ID, HOME_REGION, REGION_DEFS } from '../data/index.js'
import { crownTable, climateName } from '../data/crown.js'
import { assert, type Game } from '../game.js'
import { neighbors } from '../mech/world.js'
import { buyAlliance, deployStrength, deployTargets, pieceDice, readyDice, unpurchasedAlliances } from '../ops/deploy.js'
import { getSub, presidentHolder, presidentOffice } from '../ops/pres_common.js'
import type { Action, ArmyPiece, GameState, Presidency, RegionId } from '../types.js'
import { tieRegion } from './choose.js'
import { registerFavors, setMod, type FavorCtx } from './favors.js'
import { freeChoice, registerCrownPolicy } from './registry.js'
import { addAdj, adjOf, climateOf, clampDice, consentCost, crownIsPresident, deployRequiredDice, isBearPeacock, isBullStag, writeMemo } from './pres_util.js'

// ───────────────────────────── Deploy ─────────────────────────────
const closedOrders = (s: GameState, r: RegionId): boolean => REGION_DEFS[r].orders.some((o) => s.orders[o]!.closed)
const depKey = (pres: Presidency, n: number): string => `dep:${pres}:${n}`
const deploysOf = (g: Game): number => getSub(g).cmd?.deploys ?? 0

/** Handbook p12 "Deploy Target Regions": the priority list of the current climate, as lists of candidate regions (every one a valid Deploy target). */
export function targetCategories(g: Game, pres: Presidency): RegionId[][] {
  const s = g.s
  const valid = deployTargets(g, pres)
  const home = HOME_REGION[pres]
  const ctl = (r: RegionId): boolean => s.regions[r].controlled
  const assocControlled = (r: RegionId): boolean => ctl(r) && (s.regions[r].presidency === pres || r === home)
  const all = (f: (r: RegionId) => boolean): RegionId[] => valid.filter(f)
  if (isBullStag(climateOf(s)))
    return [
      all((r) => r === home && ctl(r) && closedOrders(s, r)),
      all((r) => assocControlled(r) && closedOrders(s, r)),
      all((r) => r === home && !ctl(r)),
      all((r) => !ctl(r) && neighbors(r).some(ctl)),
    ]
  return [
    all((r) => r === home && !ctl(r)),
    all((r) => !ctl(r) && neighbors(r).some(assocControlled)),
    all((r) => assocControlled(r) && closedOrders(s, r)),
  ]
}

const pieceClass = (s: GameState, pc: ArmyPiece): number =>
  pc.kind === 'alliance' ? 0 : pc.kind === 'officer' ? (pc.owner === s.crown!.seat ? 1 : 2) : 3
/**
 * "Exhaust all available Local Alliances first, then Crown officers, then player officers, and then regiments, in order to match the exact number of dice":
 * the lexicographically first (in that priority) set of ready pieces whose dice add up to exactly `need`; null when no such set exists.
 */
export function exactSet(g: Game, pres: Presidency, need: number): number[] | null {
  const pieces = g.s.armies[pres].pieces
  const idx = pieces
    .map((_, i) => i)
    .filter((i) => !pieces[i]!.exhausted)
    .sort((a, b) => {
      const ca = pieceClass(g.s, pieces[a]!)
      const cb = pieceClass(g.s, pieces[b]!)
      return ca - cb || (ca === 0 ? pieceDice(pieces[b]!) - pieceDice(pieces[a]!) : 0) || a - b
    })
  const d = idx.map((i) => pieceDice(pieces[i]!))
  const reach: boolean[][] = Array.from({ length: idx.length + 1 }, () => Array<boolean>(need + 1).fill(false))
  reach[idx.length]![0] = true
  for (let i = idx.length - 1; i >= 0; i--) for (let t = 0; t <= need; t++) reach[i]![t] = reach[i + 1]![t]! || (t >= d[i]! && reach[i + 1]![t - d[i]!]!)
  if (need < 1 || !reach[0]![need]) return null
  const out: number[] = []
  let rem = need
  for (let i = 0; i < idx.length && rem > 0; i++) {
    if (d[i]! <= rem && reach[i + 1]![rem - d[i]!]) {
      out.push(idx[i]!)
      rem -= d[i]!
    }
  }
  return out.sort((a, b) => a - b)
}
/** Dice to roll (after the region strength) for a Deploy in `region`: the table's number for Company-controlled / other regions, favors included. */
export function deployNet(g: Game, pres: Presidency, region: RegionId, n: number): number {
  return clampDice(deployRequiredDice(g.s, g.s.regions[region].controlled) + adjOf(g.s, depKey(pres, n)))
}
export function deploySetFor(g: Game, pres: Presidency, region: RegionId, n: number): number[] | null {
  return exactSet(g, pres, deployNet(g, pres, region, n) + deployStrength(g, region))
}
/** Valid targets for which the exact number of dice can be matched ("they will only Deploy if they can roll the required number of dice"). */
export function viableTargets(g: Game, pres: Presidency, n: number): RegionId[] {
  return deployTargets(g, pres).filter((r) => deploySetFor(g, pres, r, n) !== null)
}
/** The Crown's default target: the first priority category with a viable region; ties by the AI card's region priority. */
export function defaultTarget(g: Game, pres: Presidency, n: number): RegionId | undefined {
  const viable = viableTargets(g, pres, n)
  for (const cat of targetCategories(g, pres)) {
    const hit = cat.filter((r) => viable.includes(r))
    if (hit.length) return tieRegion(g.s, hit)
  }
  return undefined
}
/** Will the Crown Deploy at all at this decision (first Deploy: yes; "again": per climate, unless a favor changed it)? */
function wantsDeploy(g: Game, n: number, mods: Record<string, unknown>): boolean {
  if (n < 1) return true
  return isBearPeacock(climateOf(g.s)) ? mods.again !== false : mods.again === true
}

registerCrownPolicy('pres_deploy', (c) => {
  const g = c.g
  const sub = getSub(g)
  const pres = sub.pres!
  const n = deploysOf(g)
  const stop = c.options.find((a) => a.type === 'deploy_stop')
  if (!wantsDeploy(g, n, c.mods)) return stop
  const viable = viableTargets(g, pres, n)
  const forced = c.mods.target as RegionId | undefined
  const target = forced && viable.includes(forced) ? forced : defaultTarget(g, pres, n)
  if (!target) return stop
  return c.options.find((a) => a.type === 'deploy_target' && a.region === target) ?? { type: 'deploy_target', player: c.seat, region: target }
})

interface Exchange {
  out: number[]
  in: number[]
}
registerCrownPolicy('pres_deploy_pieces', (c) => {
  const g = c.g
  const sub = getSub(g)
  const pres = sub.pres!
  const region = c.pending.data.target as RegionId
  const set = deploySetFor(g, pres, region, deploysOf(g))
  const back = c.options.find((a) => a.type === 'deploy_back')
  if (!set) return back
  let pieces = set
  const ex = c.mods.exchange as Exchange | undefined
  if (ex && ex.out.every((i) => set.includes(i)) && ex.in.every((i) => !set.includes(i) && !g.s.armies[pres].pieces[i]?.exhausted && g.s.armies[pres].pieces[i])) {
    pieces = [...set.filter((i) => !ex.out.includes(i)), ...ex.in].sort((a, b) => a - b)
  }
  return { type: 'deploy_pieces', player: c.seat, pieces }
})

// ───────────────────────────── Local Alliances ─────────────────────────────
/** Alliances the President could fund now (unpurchased, affordable, not refused this turn). */
function fundable(g: Game, pres: Presidency): string[] {
  const sub = getSub(g)
  const holder = presidentHolder(g.s, pres)
  if (holder === null) return []
  const tr = g.s.offices[presidentOffice(pres)].treasury
  return unpurchasedAlliances(g, pres).filter((id) => ALLIANCE_BY_ID[id]!.cost <= tr && !(sub.cmd?.denied ?? []).includes(id))
}
/** Handbook p11: the Crown Commander's purchase rule by climate; null = it will not purchase. */
function allianceRule(g: Game, pres: Presidency): 'cheapest' | 'dearest' | null {
  const cl = climateOf(g.s)
  const strength = readyDice(g, pres)
  if (cl === 2) return strength >= 3 ? 'cheapest' : null
  if (cl >= 3) return strength >= 2 ? 'dearest' : null
  return null
}
const costLevels = (ids: string[]): number[] => [...new Set(ids.map((id) => ALLIANCE_BY_ID[id]!.cost))].sort((a, b) => a - b)

registerCrownPolicy('pres_alliance', (c) => {
  const g = c.g
  const sub = getSub(g)
  const pres = sub.pres!
  const done = c.options.find((a) => a.type === 'alliance_done')
  if ((sub.cmd!.asked ?? 0) > 0 || c.mods.noPurchase) return done
  const rule = allianceRule(g, pres)
  const ids = fundable(g, pres)
  if (!rule || ids.length === 0) return done
  const levels = costLevels(ids)
  const step = (c.mods.step as number | undefined) ?? 0
  const level = rule === 'cheapest' ? levels[Math.min(step, levels.length - 1)]! : levels[Math.max(levels.length - 1 - step, 0)]!
  const acts: Action[] = ids.filter((id) => ALLIANCE_BY_ID[id]!.cost === level).map((id) => ({ type: 'alliance_buy', player: c.seat, id }))
  return freeChoice(acts, 'The Crown buys a Local Alliance: several cost the same')
})

/** Crown President: "Crown Presidents will always give consent to Crown Commanders" (own purchases never reach this decision); a player Commander must pay. */
registerCrownPolicy('pres_alliance_consent', (c) => {
  const yes = c.options.find((a) => a.type === 'alliance_consent' && a.approve === true)
  const no = c.options.find((a) => a.type === 'alliance_consent' && a.approve === false)
  return consentCost(c.s) === 0 || c.mods.consent ? yes : no
})

// ───────────────────────────── favors ─────────────────────────────
const cmdWindow = (c: FavorCtx): { pres: Presidency; n: number } => ({ pres: getSub(c.g).pres!, n: getSub(c.g).cmd?.deploys ?? 0 })
const rowCost = (rowId: string, cl: number): number | null => {
  const row = crownTable('crown_commander_local_alliance_purchase').rows.find((r) => r.id === rowId)
  const v = row?.cube_cost_by_climate?.[climateName(cl as 0)] ?? row?.by_climate?.[climateName(cl as 0)]?.cube_cost
  return typeof v === 'number' ? v : null
}
const againCost = (cl: number): number => crownTable('deploy_again').rows.find((r) => r.id === 'deploy_again_favor').by_climate[climateName(cl as 0)].cube_cost as number
const allianceRuleApplies = (c: FavorCtx): boolean => {
  const { pres } = cmdWindow(c)
  return (getSub(c.g).cmd?.asked ?? 0) === 0 && !c.mods.noPurchase && allianceRule(c.g, pres) !== null && fundable(c.g, pres).length > 0
}
const noteAlliancePaid = (c: FavorCtx, player: number): void => {
  const { pres } = cmdWindow(c)
  const m = writeMemo(c.g)
  const a = (m.paidAlliance[pres] ??= [])
  if (!a.includes(player)) a.push(player)
}
const signature = (pc: ArmyPiece): string => `${pc.kind}:${'owner' in pc ? pc.owner : ''}:${'id' in pc ? pc.id : ''}`
/** Up to pairs of pieces from `list`, one per distinct multiset of piece kinds (lowest indices). */
function subsets(g: Game, pres: Presidency, list: number[]): number[][] {
  const pieces = g.s.armies[pres].pieces
  const seen = new Set<string>()
  const out: number[][] = []
  const add = (idx: number[]): void => {
    const key = idx.map((i) => signature(pieces[i]!)).sort().join('|')
    if (seen.has(key)) return
    seen.add(key)
    out.push(idx)
  }
  for (const a of list) add([a])
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) add([list[i]!, list[j]!])
  return out
}

registerFavors([
  {
    id: 'dep_choose_region', text: 'Choose the valid region in which the Crown Commander will attempt to Deploy', cost: -2, windows: ['pres_deploy'],
    available: (c) => wantsDeploy(c.g, cmdWindow(c).n, c.mods) && viableTargets(c.g, cmdWindow(c).pres, cmdWindow(c).n).length > 1,
    params(c) {
      const { pres, n } = cmdWindow(c)
      const def = c.mods.target ?? defaultTarget(c.g, pres, n)
      return viableTargets(c.g, pres, n).filter((r) => r !== def).map((region) => ({ region }))
    },
    apply: (c, _p, params) => setMod(c, 'target', params.region),
  },
  {
    id: 'dep_dice_adjust', text: 'Increase or decrease the number of dice the Crown Commander requires to Deploy by 1', cost: -1, windows: ['pres_deploy'],
    available: (c) => wantsDeploy(c.g, cmdWindow(c).n, c.mods),
    params(c) {
      const { pres, n } = cmdWindow(c)
      const cur = clampDice(Math.min(deployRequiredDice(c.g.s, false), deployRequiredDice(c.g.s, true)) + adjOf(c.g.s, depKey(pres, n)))
      return [{ delta: 1 }, ...(cur > 1 ? [{ delta: -1 }] : [])]
    },
    apply(c, _p, params) {
      const { pres, n } = cmdWindow(c)
      addAdj(c.g, depKey(pres, n), params.delta as number)
    },
  },
  {
    id: 'dep_exchange_pieces', text: 'Exchange X value of the pieces the Crown exhausted for pieces that were not', cost: 0, windows: ['pres_deploy_pieces'],
    cubes: (_c, _p, params) => -(params.x as number),
    params(c) {
      const g = c.g
      const { pres, n } = cmdWindow(c)
      const region = c.pending?.data.target as RegionId | undefined
      if (!region) return []
      const set = deploySetFor(g, pres, region, n)
      if (!set) return []
      const pieces = g.s.armies[pres].pieces
      const rest = pieces.map((_, i) => i).filter((i) => !pieces[i]!.exhausted && !set.includes(i))
      const dice = (xs: number[]): number => xs.reduce((a, i) => a + pieceDice(pieces[i]!), 0)
      const out: { out: number[]; in: number[]; x: number }[] = []
      for (const o of subsets(g, pres, set))
        for (const i of subsets(g, pres, rest)) {
          if (dice(o) !== dice(i)) continue
          if (o.map((k) => signature(pieces[k]!)).sort().join('|') === i.map((k) => signature(pieces[k]!)).sort().join('|')) continue
          out.push({ out: o, in: i, x: dice(o) })
        }
      return out.slice(0, 40)
    },
    apply(c, _p, params) {
      setMod(c, 'exchange', { out: params.out, in: params.in })
    },
  },
  {
    id: 'dep_again', text: 'The Crown Commander takes (or does not take) the Deploy action again', cost: -1, windows: ['pres_deploy'], repeatable: false,
    cubes: (c) => againCost(climateOf(c.g.s)),
    available(c) {
      const { pres, n } = cmdWindow(c)
      if (n < 1 || defaultTarget(c.g, pres, n) === undefined) return false
      return isBearPeacock(climateOf(c.g.s)) ? c.mods.again !== false : c.mods.again !== true
    },
    apply: (c) => setMod(c, 'again', !isBearPeacock(climateOf(c.g.s))),
  },
  {
    id: 'cmd_additional_local_alliance', text: 'The Crown Commander purchases an additional Local Alliance of your choice', cost: -2, windows: ['pres_alliance'],
    cubes: (c) => rowCost('favor_additional_local_alliance', climateOf(c.g.s)) ?? -2,
    params(c, player) {
      const pres = getSub(c.g).pres!
      const holder = presidentHolder(c.g.s, pres)
      if (holder !== c.g.s.crown!.seat && holder !== player) return [] // "you must give consent": only a Crown President or the paying player's own Presidency
      return fundable(c.g, pres).map((id) => ({ id }))
    },
    apply(c, player, params) {
      const pres = getSub(c.g).pres!
      assert(fundable(c.g, pres).includes(params.id as string), 'that alliance cannot be purchased now')
      buyAlliance(c.g, pres, params.id as string)
      noteAlliancePaid(c, player)
    },
  },
  {
    id: 'cmd_more_or_less_expensive', text: 'The Crown Commander must purchase a more (lion) / less (bear, peacock) expensive Local Alliance', cost: -1, windows: ['pres_alliance'],
    available: (c) => climateOf(c.g.s) >= 2 && allianceRuleApplies(c) && costLevels(fundable(c.g, getSub(c.g).pres!)).length - 1 > ((c.mods.step as number | undefined) ?? 0),
    apply(c, player) {
      setMod(c, 'step', ((c.mods.step as number | undefined) ?? 0) + 1)
      noteAlliancePaid(c, player)
    },
  },
  {
    id: 'cmd_crown_presidency_no_purchase', text: 'If the Crown has the Presidency, the Crown will not purchase a Local Alliance', cost: -1, windows: ['pres_alliance'], repeatable: false,
    cubes: (c) => rowCost('favor_crown_has_presidency_no_purchase', climateOf(c.g.s)) ?? -1,
    available: (c) => climateOf(c.g.s) >= 2 && crownIsPresident(c.g.s, getSub(c.g).pres!) && allianceRuleApplies(c),
    apply: (c) => setMod(c, 'noPurchase', true),
  },
  {
    id: 'cmd_consent_local_alliance', text: 'The Crown President consents to purchasing the Local Alliance', cost: -2, windows: ['pres_alliance_consent'], repeatable: false,
    cubes: (c) => -consentCost(c.g.s),
    available: (c, player) => consentCost(c.g.s) > 0 && c.pending?.data.commander === player,
    apply: (c) => setMod(c, 'consent', true),
  },
])
