// Heuristic bot: a deterministic, seeded policy that answers EVERY pending decision kind of the engine.
//
//   chooseAction(state, options, rng) -> Action
//
// `options` is the list returned by legalActions(state); the bot nearly always returns one of them, but for numeric
// decisions (allocating the Company Balance, Special Envoy spending, ...) it may construct an equivalent action with a
// better number (apply() accepts every legal amount). It never mutates `state`. All randomness comes from `rng`.
// The bot plays like a reasonable, cooperative human: it keeps the Company solvent (trade first, modest debt, no dead
// ships), looks after its own family (shares, shipyards, workshops, luxuries, retirements) and votes in its interest.
import {
  ALLIANCE_BY_ID, BLACKMAIL, DEBT, DIAL, HOME_PORT, HOME_REGION, LAWS, ORDER_DEFS, ORDER_NEIGHBORS, OFFICE_DEFS, PRESIDENCY_ZONE, PRESTIGE, PRIZES,
  REGION_DEFS, SETUP_CARDS, STANDING,
} from './data/index.js'
import { sharesOf, totalShares } from './mech/basic.js'
import { enterprisesOf, enterpriseVotes, powerOf } from './mech/scoring.js'
import { allShipsCount, empireStrength, neighbors, shipsInZone, unfittedPlayerShips } from './mech/world.js'
import type { Action, EnterpriseType, GameState, OfficeId, PlayerId, PolicyTarget, Presidency, RegionId } from './types.js'
import { PRESIDENCIES, REGIONS } from './types.js'

export type Rng = () => number
/** Small deterministic PRNG for bots (mulberry32). */
export function makeRng(seed: number): Rng {
  let t = seed >>> 0
  return () => {
    t = (t + 0x6d2b79f5) >>> 0
    let r = Math.imul(t ^ (t >>> 15), t | 1)
    r ^= r + Math.imul(r ^ (r >>> 7), r | 61)
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296
  }
}

/** Tunable knobs (all have sensible defaults). */
export interface BotParams {
  /** do not borrow beyond this Debt level voluntarily */
  maxDebt: number
  /** target dice per Trade attempt */
  tradeDice: number
  /** extra dice when a lot is at stake: +1 from this order value, +2 from twice this value (0 = never) */
  bigStake: number
  /** minimum net dice for a Deploy (after strength penalty) */
  deployMargin: number
  /** probability to consent to another player's nepotism / hiring choice */
  consentRate: number
  /** allow Commanders to deploy at all */
  deploy: boolean
  /** pay Public-Enthusiasm dividends before the final turn (0 = only on the final turn) */
  enthusiasm: number
  /** how much the family action 'seek share' is boosted per point of Company Debt */
  shareDebtBoost: number
  /** Governors keep administering while the pool is at least this big */
  adminMinPool: number
  /** the Governor General attempts Govern while the regions are calm */
  govern: boolean
  /** Army strength to keep ready for the defence of a region the Commander is about to conquer */
  conquestReserve: number
}
export const DEFAULT_PARAMS: BotParams = { maxDebt: 8, tradeDice: 3, bigStake: 8, deployMargin: 3, consentRate: 0.8, deploy: true, enthusiasm: 8, shareDebtBoost: 1.5, adminMinPool: 3, govern: false, conquestReserve: 0 }

interface Ctx {
  s: GameState
  me: PlayerId
  kind: string
  data: Record<string, any>
  opts: Action[]
  rng: Rng
  P: BotParams
}

// ───────────────────────────── generic helpers ─────────────────────────────
const byType = (c: Ctx, t: string) => c.opts.filter((a) => a.type === t)
const firstOf = (c: Ctx, t: string) => c.opts.find((a) => a.type === t)
function argmax<T>(c: Ctx, xs: T[], score: (x: T) => number): T | undefined {
  let best: T | undefined
  let bs = -Infinity
  for (const x of xs) {
    const v = score(x) + c.rng() * 1e-6
    if (v > bs) {
      bs = v
      best = x
    }
  }
  return best
}
const yes = (c: Ctx, p: number) => c.rng() < p
/** Dice to aim for in a Trade worth `v` (more dice when more is at stake: a failed or catastrophic check costs the whole fleet's income). */
const diceFor = (P: BotParams, v: number): number => P.tradeDice + (P.bigStake > 0 ? (v >= 2 * P.bigStake ? 2 : v >= P.bigStake ? 1 : 0) : 0)
const turnsLeft = (s: GameState) => Math.max(0, s.finalTurn - s.turn)
/** Probability that a check with n dice succeeds / fails catastrophically. */
const pSucc = (n: number) => (n <= 0 ? 0 : 1 - Math.pow(2 / 3, n))
const pCat = (n: number) => (n <= 0 ? 0 : Math.pow(1 / 3, n))

const presidentOffice = (p: Presidency): OfficeId => `president_${p}` as OfficeId
const holderOfOffice = (s: GameState, o: OfficeId): PlayerId | null => s.offices[o].holder
function myOffices(s: GameState, me: PlayerId): OfficeId[] {
  return (Object.keys(s.offices) as OfficeId[]).filter((o) => s.offices[o].holder === me)
}

// ───────────────────────────── trade geometry ─────────────────────────────
const OTHER_HOMES: Record<Presidency, RegionId[]> = {
  bombay: [HOME_REGION.madras, HOME_REGION.bengal],
  madras: [HOME_REGION.bombay, HOME_REGION.bengal],
  bengal: [HOME_REGION.bombay, HOME_REGION.madras],
}
function fillable(s: GameState, pres: Presidency, id: string, regions: RegionId[] | null): boolean {
  const o = s.orders[id]!
  if (o.closed || o.writer !== null || o.filled) return false
  const r = ORDER_DEFS[id]!.region
  if (OTHER_HOMES[pres].includes(r)) return false
  return regions === null || regions.includes(r)
}
/** Best total value of a connected set of at most n orders starting at the home port (regions null = anywhere). */
export function bestFill(s: GameState, pres: Presidency, regions: RegionId[] | null, n: number): number {
  const start = HOME_PORT[pres]
  if (n < 1 || !fillable(s, pres, start, regions)) return 0
  let best = 0
  let budget = 20000
  const seen = new Set<string>()
  const rec = (set: string[], sum: number) => {
    if (budget-- <= 0) return
    const key = [...set].sort().join(',')
    if (seen.has(key)) return
    seen.add(key)
    if (sum > best) best = sum
    if (set.length >= n) return
    const cands = new Set<string>()
    for (const id of set) for (const nb of ORDER_NEIGHBORS[id]!) if (!set.includes(nb) && fillable(s, pres, nb, regions)) cands.add(nb)
    for (const c of cands) rec([...set, c], sum + ORDER_DEFS[c]!.value)
  }
  rec([start], ORDER_DEFS[start]!.value)
  return best
}
/** Number of orders the Presidency could fill if it had unlimited ships. */
function capacity(s: GameState, pres: Presidency): number {
  const start = HOME_PORT[pres]
  if (!fillable(s, pres, start, null)) return 0
  const seen = new Set([start])
  const q = [start]
  while (q.length) {
    const id = q.pop()!
    for (const nb of ORDER_NEIGHBORS[id]!) if (!seen.has(nb) && fillable(s, pres, nb, null)) (seen.add(nb), q.push(nb))
  }
  return seen.size
}
function zoneOf(pres: Presidency) {
  return PRESIDENCY_ZONE[pres]
}
function shipsOf(s: GameState, pres: Presidency): number {
  return shipsInZone(s, zoneOf(pres))
}
/** Marginal value of one more ship for a Presidency (value of the next order). */
function marginalShip(s: GameState, pres: Presidency, extra = 0): number {
  const n = shipsOf(s, pres) + extra
  return bestFill(s, pres, null, n + 1) - bestFill(s, pres, null, n)
}

// ───────────────────────────── Company health ─────────────────────────────
/** Expenses the Company will owe at Revenue (same rules as phases/revenue.ts companyExpenses, copied to avoid an import cycle). */
function companyExpenses(s: GameState): { total: number } {
  const has = (l: string) => s.company.passedLaws.includes(l)
  let total = s.company.debt * (has('law_company_aids_government') ? 2 : 1)
  for (const a of PRESIDENCIES) for (const pc of s.armies[a].pieces) if (pc.kind === 'officer' || (pc.kind === 'regiment' && !has('law_sepoy_recruitment'))) total++
  return { total: total + allShipsCount(s) }
}
function expectation(s: GameState): number {
  return STANDING.expectations[s.company.standing] ?? 0
}
function controlledRegions(s: GameState): RegionId[] {
  return REGIONS.filter((r) => s.regions[r].controlled)
}
/** How much Army strength to keep ready for the Events phase. */
function defenseReserve(s: GameState, pres: Presidency): number {
  let need = 0
  for (const r of controlledRegions(s)) if (s.regions[r].presidency === pres) need += s.regions[r].unrest + 1
  if (need === 0) return 0
  const e = s.elephant
  if (e.facing === null && s.regions[e.region].controlled && s.regions[e.region].presidency === pres) need += 2
  return Math.min(need, 6)
}
function armyDice(s: GameState, pres: Presidency, ready = true): number {
  let n = 0
  for (const pc of s.armies[pres].pieces) {
    if (ready && pc.exhausted) continue
    n += pc.kind === 'alliance' ? ALLIANCE_BY_ID[pc.id]!.strength : 1
  }
  return n
}

// ───────────────────────────── dispatcher ─────────────────────────────
type Handler = (c: Ctx) => Action | undefined
const H: Record<string, Handler> = {}

/** Every pending kind the bot has a dedicated policy for (the test checks this against the engine's registered handlers). */
export const BOT_KINDS = (): string[] => Object.keys(H)

export function chooseAction(s: GameState, options: Action[], rng: Rng, params: Partial<BotParams> = {}): Action {
  if (!s.pending) throw new Error('chooseAction: nothing is pending')
  if (options.length === 0) throw new Error('chooseAction: no options')
  const c: Ctx = { s, me: s.pending.player ?? 0, kind: s.pending.kind, data: s.pending.data, opts: options, rng, P: { ...DEFAULT_PARAMS, ...params } }
  let a: Action | undefined
  try {
    a = H[c.kind]?.(c)
  } catch (e) {
    a = undefined
    if (process.env.BOT_DEBUG) console.error('bot handler error', c.kind, e)
  }
  return a ?? options[Math.floor(rng() * options.length)]!
}

// ───────────────────────────── Family ─────────────────────────────
function myEnterprises(s: GameState, me: PlayerId, t?: string) {
  return enterprisesOf(s, me).filter((e) => (t ? e.kind === t : true))
}
H.family_action = (c) => {
  const { s, me } = c
  const pl = s.players[me]!
  const left = turnsLeft(s)
  const stage = c.data.stage as string
  const nShip = myEnterprises(s, me, 'shipyard').length
  const nWork = myEnterprises(s, me, 'workshop').length
  const nLux = myEnterprises(s, me, 'luxury').length
  const myShares = sharesOf(s, me) + s.stock.filter((x) => x === me).length
  const nWriters = PRESIDENCIES.reduce((n, p) => n + s.writers[p].filter((x) => x === me).length, 0)
  const nOfficers = s.officersInTraining.filter((x) => x === me).length + PRESIDENCIES.reduce((n, p) => n + s.armies[p].pieces.filter((x) => x.kind === 'officer' && x.owner === me).length, 0)
  // keep cash for the upkeep of prizes already held (an unpaid prize loses its VP) plus a little slack
  const owed = s.prizes.reduce((n, m, i) => n + m.filter((x) => x === me).length * PRIZES[i]!.upkeep, 0)
  const reserve = (left <= 0 ? 0 : left === 1 ? 2 : 3) + owed
  const score = (a: Action): number => {
    if (a.type === 'pass') return stage === 'extra' ? 0.5 : -9
    let v = 0
    switch (a.action) {
      case 'purchase_luxury':
        v = pl.cash - 4 >= reserve ? 3.2 + (left <= 1 ? 1.5 : 0) : -5
        break
      case 'purchase_shipyard':
        v = pl.cash - 2 >= reserve - 1 ? (nShip < 2 ? 3.6 : 2.2 - nShip * 0.4) : -5
        break
      case 'purchase_workshop': {
        const price = stage === 'extra' || pl.opportunity === 'purchase_workshop' ? 5 : s.company.passedLaws.includes('law_industry_subsidy') ? 3 : 5
        v = pl.cash - price >= reserve && left >= 1 ? 2.6 + (price === 3 ? 1 : 0) - nWork * 0.3 : -5
        break
      }
      case 'seek_share': {
        const price = pl.cash // cheapest slot chosen below; here treat as affordable
        void price
        const slot = Number(a.slot)
        const cost = [2, 3, 3, 4, 5][slot] ?? 3
        v = pl.cash - cost >= reserve ? 2.4 - cost * 0.15 - myShares * 0.35 + (s.company.debt > 0 ? 0.6 + s.company.debt * c.P.shareDebtBoost : -0.5) : -5
        if (left === 0) v -= 2
        break
      }
      case 'enlist_writer': {
        const n = (a.presidencies as string[]).length
        v = (3.0 - nWriters * 0.35 + (left >= 3 ? 0.6 : -0.5)) * (n === 2 ? 1.5 : 1)
        break
      }
      case 'enlist_officer':
        v = 2.2 - nOfficers * 0.6 + (left >= 2 ? 0.3 : -1)
        break
    }
    if (pl.opportunity === a.action && stage === 'main') v *= 1.35
    return v
  }
  if (stage === 'repeat') return argmax(c, c.opts, (a) => 1 + (a.type === 'family_action' ? score(a) * 0.1 : 0))
  const best = argmax(c, c.opts, (a) => {
    if (a.type === 'family_action' && a.action === 'enlist_writer') {
      // prefer the Presidency where my writers are fewest but a President post may be open
      const pres = (a.presidencies as Presidency[])[0]!
      const here = s.writers[pres].filter((x) => x === me).length
      const vacant = holderOfOffice(s, presidentOffice(pres)) === null ? 0.3 : 0
      return score(a) - here * 0.15 + vacant + (a.presidencies.length > 1 && a.presidencies[0] !== a.presidencies[1] ? 0.2 : 0)
    }
    if (a.type === 'family_action' && a.action === 'seek_share') {
      // seek the cheapest affordable slot
      return score(a) + (5 - ([2, 3, 3, 4, 5][Number(a.slot)] ?? 5)) * 0.01
    }
    return score(a)
  })
  return best
}

// ───────────────────────────── London Season ─────────────────────────────
function retireChoice(c: Ctx, final: boolean): Action | undefined {
  const { s, me } = c
  const pl = s.players[me]!
  const left = turnsLeft(s)
  // upkeep of everything already on prizes + new prize this turn
  let upkeep = 0
  s.prizes.forEach((m, i) => (upkeep += m.filter((x) => x === me).length * PRIZES[i]!.upkeep))
  const retires = byType(c, 'retire')
  const cost = (a: Action) => {
    let cst = PRIZES[a.prize]!.cost
    if (a.useDiscounts !== false) {
      for (const sp of pl.spouses) if (!pl.discountUsed[sp]) cst -= PRESTIGE[sp]?.discount ?? 0
    }
    return Math.max(0, cst)
  }
  const score = (a: Action) => {
    const pr = PRIZES[a.prize]!
    const cst = Math.max(0, pl.cash - 0) // placeholder to keep types simple
    void cst
    const price = cost(a)
    const after = pl.cash - price
    if (final) return pr.vp * 10 - price * 0.01
    const futureUpkeep = upkeep + pr.upkeep
    // need to pay upkeep this turn and keep a little cash; a prize that cannot be kept is worthless
    if (after < futureUpkeep) return -1
    return pr.vp * 10 - price * 0.4 - pr.upkeep * Math.max(1, left) * 0.5 + (after - futureUpkeep >= 2 ? 1 : 0)
  }
  const best = argmax(c, retires, score)
  if (best && score(best) > 0) return best
  return firstOf(c, 'skip_retirement') ?? firstOf(c, 'skip_special_retirement') ?? best
}
H.london_retire = (c) => retireChoice(c, false)
H.econ_retire = (c) => retireChoice(c, true)
H.firms_special_retire = (c) => {
  const final = c.data.mode === 'final'
  const a = retireChoiceSpecial(c, final)
  return a
}
function retireChoiceSpecial(c: Ctx, final: boolean): Action | undefined {
  const { s, me } = c
  const pl = s.players[me]!
  const rs = byType(c, 'special_retire')
  const best = argmax(c, rs, (a) => {
    const pr = PRIZES[a.prize]!
    const afford = pl.cash >= Math.max(0, pr.cost - (a.useDiscounts ? pl.spouses.reduce((n, sp) => n + (PRESTIGE[sp]?.discount ?? 0), 0) : 0)) ? 1 : 0
    return afford * (pr.vp * 10 - (final ? 0 : pr.upkeep * 3))
  })
  if (best && PRIZES[best.prize]!.vp > 0 && (final || PRIZES[best.prize]!.upkeep <= Math.max(0, pl.cash / 3))) return best
  return firstOf(c, 'skip_special_retirement')
}

function cardValue(c: Ctx, id: string): number {
  const { s, me } = c
  const p = PRESTIGE[id]
  if (p) {
    if (p.kind === 'spouse') {
      let pen = 0
      const ents = enterprisesOf(s, me)
      switch (id) {
        case 'spouse_john_thorpe':
          pen = ents.filter((e) => e.kind === 'workshop').length * 2 + 1
          break
        case 'spouse_violet_effingham':
          pen = ents.filter((e) => e.kind === 'shipyard').length * 2 + 1
          break
        case 'spouse_joseph_sedley':
          pen = sharesOf(s, me) * 2 + s.stock.filter((x) => x === me).length + 1
          break
        case 'spouse_esther_summerson':
          pen = s.players[me]!.blackmail.length * 1.5
          break
        case 'spouse_lord_highgate':
          pen = s.players[me]!.cash < 8 ? 2.5 : 0.5
          break
        case 'spouse_lady_glencora':
          pen = 1.5
          break
        case 'spouse_mr_rochester':
        case 'spouse_william_collins':
          pen = 0.8
          break
        case 'spouse_lady_newcome':
          pen = enterpriseVotes(s, me) * 0.4
          break
      }
      return p.vp + p.discount * 0.4 - pen
    }
    switch (id) {
      case 'ent_scottish_castle':
        return 2.2
      case 'ent_rotten_borough_1':
      case 'ent_rotten_borough_2':
      case 'ent_rotten_borough_3':
        return 1.6
      case 'ent_shipbuilders':
      case 'ent_foundry':
        return 1.0
      case 'ent_labour_newspaper':
      case 'ent_social_magazine':
        return 1.3
      case 'ent_stock_broker':
        return 0.9
      default:
        return 0.6
    }
  }
  if (BLACKMAIL[id]) {
    if (s.players[me]!.spouses.includes('spouse_esther_summerson')) return -1
    return 0.8 + (BLACKMAIL[id]!.power ?? 0) * 0.3
  }
  return 0
}
H.london_prestige = (c) => {
  const { s } = c
  const takes = byType(c, 'take_prestige')
  const best = argmax(c, takes, (a) => cardValue(c, s.londonDisplay[a.index]!))
  if (best && cardValue(c, s.londonDisplay[best.index]!) > 0) return best
  const disc = byType(c, 'discard_prestige')
  // discard the card that is best for rivals (highest value for an average player)
  return argmax(c, disc, (a) => cardValue(c, s.londonDisplay[a.index]!)) ?? best
}

// ───────────────────────────── Hiring ─────────────────────────────
function candOwner(cand: any): PlayerId | null {
  return cand.owner ?? null
}
H.hiring_pick = (c) => {
  const { s, me } = c
  const office = c.data.office as OfficeId
  const picks = byType(c, 'hiring_pick')
  const score = (a: Action): number => {
    const cand = a.candidate
    const owner = candOwner(cand)
    let v = 0
    if (owner === me) v += 3
    else if (owner !== null) {
      // reward players that are not far ahead; mild random preference
      v += 1 - (s.players[owner]!.vp - s.players[me]!.vp) * 0.05
    }
    if (cand.kind === 'office' || cand.kind === 'officeholder') v += 0.2
    return v
  }
  void office
  return argmax(c, picks, score)
}
H.hiring_consent = (c) => {
  const { s, me } = c
  const hirer = c.data.hirer as PlayerId
  const lead = s.players[hirer]!.vp - s.players[me]!.vp
  const p = lead > 8 ? 0.35 : c.P.consentRate
  const consent = yes(c, p)
  return c.opts.find((a) => a.consent === consent)
}
H.hiring_vote = (c) => {
  const { s, me } = c
  const cands = c.data.candidates as PlayerId[]
  const tally = (c.data.tally ?? {}) as Record<string, number>
  const votes = byType(c, 'hiring_vote')
  if (cands.includes(me) && sharesOf(s, me) > 0 && yes(c, 0.55)) return votes.find((a) => a.candidate === me)
  // back the leading candidate so the election ends
  const lead = argmax(c, votes, (a) => (a.candidate === null ? -1 : (tally[String(a.candidate)] ?? 0) + (sharesOf(s, a.candidate) ?? 0) * 0.1 + (a.candidate === me ? 0.5 : 0)))
  return lead
}
H.hiring_fallback = (c) => {
  const { me } = c
  const cands = byType(c, 'hiring_fallback')
  return cands.find((a) => a.candidate === me) ?? argmax(c, cands, (a) => sharesOf(c.s, a.candidate))
}

// ───────────────────────────── Chairman ─────────────────────────────
interface ShipStep {
  type: 'fit' | 'lease' | 'buy'
  pres: Presidency
  cost: number
  gain: number
}
const fitCostOf = (s: GameState) => (s.company.passedLaws.includes('law_ship_subsidy') ? 2 : 3)
/** Greedy plan of ship purchases for a treasury of `budget` (what the Manager of Shipping will do; the Chairman uses it to size the allocation). */
function planShips(s: GameState, budget: number, canBuy = true): ShipStep[] {
  const steps: ShipStep[] = []
  const extra: Record<Presidency, number> = { bombay: 0, madras: 0, bengal: 0 }
  const active = PRESIDENCIES.filter((p) => holderOfOffice(s, presidentOffice(p)) !== null)
  let unfitted = unfittedPlayerShips(s).length
  let left = budget
  const left_turns = turnsLeft(s)
  for (let k = 0; k < 10; k++) {
    const cands: ShipStep[] = []
    for (const p of active) {
      const g = marginalShip(s, p, extra[p])
      if (unfitted > 0 && left >= fitCostOf(s)) cands.push({ type: 'fit', pres: p, cost: fitCostOf(s), gain: g * 0.75 + Math.min(left_turns, 2) * 0.6 })
      if (left >= 2) cands.push({ type: 'lease', pres: p, cost: 2, gain: g * 0.75 - 1 })
      if (canBuy && unfitted === 0 && left >= 5 && left_turns >= 1) cands.push({ type: 'buy', pres: p, cost: 5, gain: g * 0.75 * (1 + Math.min(left_turns, 2) * 0.6) - 1 - Math.min(left_turns, 2) })
    }
    const best = argBest(cands, (x) => x.gain - x.cost * 0.35)
    if (!best || best.gain < 3.0) break
    steps.push(best)
    extra[best.pres]++
    left -= best.cost
    if (best.type === 'fit') unfitted--
  }
  return steps
}
function argBest<T>(xs: T[], f: (x: T) => number): T | undefined {
  let b: T | undefined
  let bv = -Infinity
  for (const x of xs) {
    const v = f(x)
    if (v > bv) {
      bv = v
      b = x
    }
  }
  return b
}
/** Dice money a President needs this turn given the ships it will have. */
function presNeedFor(s: GameState, pres: Presidency, extraShips: number, P: BotParams): number {
  if (holderOfOffice(s, presidentOffice(pres)) === null) return 0
  const n = shipsOf(s, pres) + extraShips
  if (n === 0) return 0
  const v = bestFill(s, pres, null, n)
  if (v < 5) return 0
  return diceFor(P, v) + 1
}
H.ops_chairman_action = (c) => {
  const { s, me } = c
  const co = s.company
  const bal = co.balance
  const last = s.turn >= s.finalTurn
  const offices = s.offices
  const mgrTreasury = offices.manager_of_shipping.treasury
  const mgrOk = offices.manager_of_shipping.holder !== null
  // 1. What could the offices usefully spend this turn?
  const need: Record<string, number> = {}
  let shipBudget = 0
  const steps = mgrOk ? planShips(s, 12 + Math.max(0, mgrTreasury - 2)) : []
  const extra: Record<Presidency, number> = { bombay: 0, madras: 0, bengal: 0 }
  for (const st of steps) {
    shipBudget += st.cost
    extra[st.pres]++
  }
  need.manager_of_shipping = mgrOk ? Math.max(0, shipBudget - Math.max(0, mgrTreasury - 2)) : 0
  let total = need.manager_of_shipping
  for (const p of PRESIDENCIES) {
    const o = presidentOffice(p)
    need[o] = Math.max(0, presNeedFor(s, p, extra[p], c.P) - offices[o].treasury)
    total += need[o]
  }
  // Director of Trade / Governor General: envoy only when it opens something valuable
  const dirOffice: OfficeId = offices.governor_general.inPlay ? 'governor_general' : 'director_of_trade'
  let dirNeed = 0
  if (offices[dirOffice].holder !== null) {
    if (dirOffice === 'governor_general') dirNeed = Math.max(0, 3 - offices.governor_general.treasury)
    else if (bestOpenValue(s) >= 3) dirNeed = Math.max(0, 6 - offices.director_of_trade.treasury)
  }
  need[dirOffice] = dirNeed
  total += dirNeed

  // 2. Borrow when the plan exceeds the Balance.
  const canSeek = byType(c, 'seek_debt').length > 0
  const free = (c.data.freeAdvancesLeft as number) > 0
  if (canSeek && free && total > bal && co.debt < c.P.maxDebt) return firstOf(c, 'seek_debt')
  if (bal === 0) return firstOf(c, 'done') ?? firstOf(c, 'seek_debt')

  // 3. Allocate: Presidents with ships first, then shipping, then the Director, then surplus.
  const give = (office: OfficeId, amount: number): Action | undefined => {
    const amt = Math.min(amount, bal)
    if (amt <= 0) return undefined
    if (!c.opts.some((a) => a.type === 'allocate' && a.office === office)) return undefined
    return { type: 'allocate', player: me, office, amount: amt }
  }
  const order: OfficeId[] = [...PRESIDENCIES].sort((a, b) => bestFill(s, b, null, shipsOf(s, b) + extra[b]) - bestFill(s, a, null, shipsOf(s, a) + extra[a])).map(presidentOffice)
  for (const o of order) {
    const a = give(o, need[o] ?? 0)
    if (a) return a
  }
  const ship = give('manager_of_shipping', need.manager_of_shipping ?? 0)
  if (ship) return ship
  const dir = give(dirOffice, dirNeed)
  if (dir) return dir
  // surplus: dice for the Presidencies with the most to fill (it stays in the treasury for later turns)
  const live = PRESIDENCIES.filter((p) => holderOfOffice(s, presidentOffice(p)) !== null && offices[presidentOffice(p)].treasury < 9)
  const tgt = argBest(live, (p) => bestFill(s, p, null, shipsOf(s, p) + extra[p]) - offices[presidentOffice(p)].treasury * 1.5)
  if (tgt) {
    const a = give(presidentOffice(tgt), Math.min(bal, 9 - offices[presidentOffice(tgt)].treasury))
    if (a) return a
  }
  // Nobody can use it productively: park it in whichever office accepts it (prefer a President).
  const any = c.opts.find((a) => a.type === 'allocate' && String(a.office).startsWith('president_')) ?? c.opts.find((a) => a.type === 'allocate')
  if (any) return { type: 'allocate', player: me, office: any.office, amount: bal }
  return firstOf(c, 'done')
}
H.ops_chairman_consent = (c) => {
  const { s, me } = c
  const chair = c.data.chairman as PlayerId
  const debt = c.data.debt as number
  const ok = debt < 4 && (chair === me || yes(c, 0.35)) && s.turn < s.finalTurn
  return c.opts.find((a) => (a.type === 'consent') === ok)
}

// ───────────────────────────── Director of Trade / Governor General ─────────────────────────────
function envoyUseful(s: GameState): boolean {
  if (!s.company.chinaOpen && !s.offices.superintendent_china.inPlay) return true
  return openableOrders(s).length > 0
}
function openableOrders(s: GameState): string[] {
  const out: string[] = []
  for (const r of REGIONS) {
    if (s.regions[r].controlled) continue
    for (const id of REGION_DEFS[r].orders) if (s.orders[id]!.closed) out.push(id)
  }
  return out
}
/** Value of opening a closed order for the three Presidencies (extra writers it lets them place). */
function openValue(s: GameState, id: string): number {
  let best = 0
  for (const p of PRESIDENCIES) {
    if (holderOfOffice(s, presidentOffice(p)) === null) continue
    const n = shipsOf(s, p)
    if (n === 0) continue
    const before = bestFill(s, p, null, n)
    s.orders[id]!.closed = false
    const after = bestFill(s, p, null, n)
    s.orders[id]!.closed = true
    best = Math.max(best, after - before)
  }
  return best
}
function bestOpenValue(s: GameState): number {
  const cl = openableOrders(s)
  if (cl.length === 0) return 0
  const clone = structuredClone(s)
  let best = 0
  for (const id of cl) best = Math.max(best, openValue(clone, id))
  return best
}
H.ops_director_action = (c) => {
  const { s } = c
  const tr = c.data.treasury as number
  // Only worthwhile if some closed order would add value to a Presidency that has ships to use it.
  if (tr < 2 || bestOpenValue(s) < 3) return firstOf(c, 'done')
  return { type: 'envoy', player: c.me, spend: Math.min(tr, 3) }
}
H.ops_director_envoy = (c) => {
  const { s } = c
  const clone = structuredClone(s)
  const orders = byType(c, 'open_order')
  let best = argmax(c, orders, (a) => openValue(clone, a.order))
  const china = firstOf(c, 'open_china')
  if (china && controlledRegions(s).length > 0) return china
  if (best && openValue(clone, best.order) <= 0 && china) return china
  return best ?? china
}
H.ops_director_transfer = (c) => firstOf(c, 'done')
H.ops_gg_action = (c) => {
  const { s } = c
  const tr = c.data.treasury as number
  // every 6 rolled (and every failure) adds unrest to ALL Company regions: only govern while they are calm
  const calm = controlledRegions(s).every((r) => s.regions[r].unrest === 0)
  const dice = Math.min(tr, 2)
  if (dice < 2 || !calm || !c.P.govern) return firstOf(c, 'done')
  return { type: 'govern', player: c.me, spend: dice }
}
H.ops_gg_choice = (c) => {
  const { s } = c
  const taxes = byType(c, 'tax')
  const ships = byType(c, 'ship').filter((a) => a.zone !== 'china')
  const zonePres = (z: string) => (Object.keys(PRESIDENCY_ZONE) as Presidency[]).find((p) => PRESIDENCY_ZONE[p] === z)!
  const bestShip = argmax(c, ships, (a) => marginalShip(s, zonePres(a.zone)))
  if (bestShip && marginalShip(s, zonePres(bestShip.zone)) >= 3) return bestShip
  // tax adds unrest to a region: only to the Balance, in a region with no unrest yet
  const tax = argmax(c, taxes.filter((a) => a.to === 'balance'), (a) => -s.regions[a.region as RegionId].unrest)
  if (tax) return tax
  return bestShip ?? c.opts[0]
}

// ───────────────────────────── Manager of Shipping ─────────────────────────────
H.ops_shipping_action = (c) => {
  const { s } = c
  const tr = c.data.treasury as number
  const done = firstOf(c, 'done')
  const zoneOf2 = (z: string) => (Object.keys(PRESIDENCY_ZONE) as Presidency[]).find((p) => PRESIDENCY_ZONE[p] === z)!
  const steps = planShips(s, tr)
  const first = steps[0]
  if (first) {
    const zone = PRESIDENCY_ZONE[first.pres]
    if (first.type === 'fit') {
      const fits = byType(c, 'fit').filter((a) => a.zone === zone)
      if (fits.length) return fits[0]
    } else if (first.type === 'lease') {
      const l = byType(c, 'lease').find((a) => a.zone === zone)
      if (l) return l
    } else {
      const b = byType(c, 'buy').find((a) => a.zone === zone)
      if (b) return b
    }
  }
  if (done) return done
  // forced to spend (treasury above £2 and nothing worthwhile): fit if possible, else the least bad lease
  const value = (z: string): number => {
    const p = zoneOf2(z)
    if (holderOfOffice(s, presidentOffice(p)) === null) return -5
    return marginalShip(s, p)
  }
  return argmax(c, c.opts, (a) => (a.type === 'fit' ? 2 : a.type === 'lease' ? 0 : -1) + value(a.zone))
}
function chinaValue(_s: GameState): number {
  return 0
}

// ───────────────────────────── Military Affairs ─────────────────────────────
H.ops_military_transfer = (c) => firstOf(c, 'skip')
H.ops_military_assign = (c) => {
  const { s, me } = c
  const owner = c.data.owner as PlayerId
  const assigns = byType(c, 'assign')
  const total = (pres: Presidency, p: PlayerId) => s.armies[pres].pieces.filter((x) => x.kind === 'officer' && x.owner === p).length + (s.armies[pres].commander === p ? 1 : 0)
  return argmax(c, assigns, (a) => {
    const pres = a.army as Presidency
    const cmd = s.armies[pres].commander
    const cmdTotal = cmd === null ? 0 : total(pres, cmd)
    const mine = total(pres, owner)
    let v = 0
    // a player wants to overtake the Commander (or fill a vacancy) with the new officer
    if (cmd === null || (cmd !== owner && mine + 1 > cmdTotal)) v += 3
    if (cmd === owner) v += 1
    // officers join the Army where defense/deploy happens: bigger Presidency treasury & more controlled regions
    v += controlledRegions(s).filter((r) => s.regions[r].presidency === pres).length * 0.5
    v -= s.armies[pres].pieces.length * 0.05
    if (owner === me) v += 0.2
    return v
  })
}
H.ops_military_commander = (c) => {
  const { me, s } = c
  const cands = byType(c, 'appoint')
  return cands.find((a) => a.who === me) ?? argmax(c, cands, (a) => -s.players[a.who]!.vp)
}

// ───────────────────────────── China ─────────────────────────────
H.ops_china_action = (c) => {
  const ships = c.data.ships as number
  const icons = c.data.icons as number
  if (ships >= 2 && icons >= 2) return firstOf(c, 'trade')
  if (ships >= 1 && icons >= 4 && yes(c, 0.5)) return firstOf(c, 'trade')
  return firstOf(c, 'pass')
}

// ───────────────────────────── Presidency ─────────────────────────────
H.pres_next = (c) => {
  const { s } = c
  const pres = c.data.pres as Presidency
  const picks = byType(c, 'pres_pick')
  const trade = picks.find((a) => a.position === 'trade')
  const off = s.offices[presidentOffice(pres)]
  if (trade) {
    // trade only when it pays: expected orders must beat the dice money (and at least 2 dice must be affordable)
    const n = shipsOf(s, pres)
    const v = bestFill(s, pres, null, n)
    const dice = Math.min(off.treasury, diceFor(c.P, v))
    if (off.treasury >= 2 && v * pSucc(dice) >= dice * 1.15 && v >= 4) return trade
  }
  const cmd = picks.find((a) => a.position === 'commander')
  if (cmd) return cmd
  const gov = picks.find((a) => String(a.position).startsWith('gov:'))
  if (gov) return gov
  return picks.find((a) => a.position === 'finish') ?? picks[0]
}
H.pres_trade_regions = (c) => {
  const { s } = c
  const pres = c.data.pres as Presidency
  const off = s.offices[presidentOffice(pres)]
  const n = shipsOf(s, pres)
  const sets = byType(c, 'trade_regions')
  const score = (a: Action): number => {
    const D = a.regions as RegionId[]
    const pen = D.length - 1
    const v = bestFill(s, pres, D, n)
    const spend = Math.min(off.treasury, pen + diceFor(c.P, v))
    const dice = spend - pen
    return v * pSucc(dice) - pCat(dice) * 8 - (spend - 0) * 0.0 + (D.length === 1 ? 0.05 : 0)
  }
  return argmax(c, sets, score) ?? firstOf(c, 'trade_cancel')
}
H.pres_trade_spend = (c) => {
  const { s } = c
  const pres = c.data.pres as Presidency
  const regions = c.data.regions as RegionId[]
  const pen = regions.length - 1
  const off = s.offices[presidentOffice(pres)]
  const tr = off.treasury
  const vStake = bestFill(s, pres, regions, shipsOf(s, pres))
  const want = Math.min(tr, pen + diceFor(c.P, vStake))
  // do not leave a single useless pound behind when it can buy another die
  const amount = tr - want <= 1 ? tr : want
  const spends = byType(c, 'trade_spend')
  const dice = amount - pen
  if (dice < 1) return firstOf(c, 'trade_cancel') ?? spends[0]
  return { type: 'trade_spend', player: c.me, amount }
}
H.pres_trade_tie = (c) => {
  // fill after the firms: pick the firm entries first (they gain value from being earlier), the Company last
  const ties = byType(c, 'trade_tie')
  return ties.find((a) => a.entry !== 'pres') ?? ties[0]
}
H.pres_trade_place = (c) => {
  const { s, me } = c
  const pres = c.data.pres as Presidency
  const placed = new Set<string>()
  for (const o of Object.keys(s.orders)) if (s.orders[o]!.filled) placed.add(o)
  const places = byType(c, 'trade_place')
  // remaining writers to place: ships in zone minus those already placed this trade
  const ships = shipsOf(s, pres)
  const already = (s.ctx.sub as any)?.trade?.placed?.length ?? 0
  const remaining = Math.max(0, ships - already)
  const cands = [...new Set(places.map((a) => a.order as string))]
  const val = (id: string) => ORDER_DEFS[id]!.value + lookahead(s, pres, id, (s.ctx.sub as any)?.trade, remaining - 1)
  const bestOrder = argmax(c, cands, val)
  const forOrder = places.filter((a) => a.order === bestOrder)
  // prefer to place my own writer (earns £1)
  return forOrder.find((a) => a.writer === me) ?? forOrder.find((a) => a.writer === undefined) ?? argmax(c, forOrder, (a) => (a.writer === undefined ? 0 : sharesOf(s, a.writer) * 0.01))
}
function lookahead(s: GameState, pres: Presidency, id: string, trade: any, remaining: number): number {
  if (remaining <= 0) return 0
  const regions: RegionId[] = trade?.regions ?? REGIONS
  const placed: string[] = [...(trade?.placed ?? []), id]
  let best = 0
  const rec = (set: string[], rem: number, sum: number, budget: { n: number }) => {
    if (sum > best) best = sum
    if (rem <= 0 || budget.n-- <= 0) return
    const cands = new Set<string>()
    for (const o of set) for (const nb of ORDER_NEIGHBORS[o]!) if (!set.includes(nb) && fillable(s, pres, nb, regions)) cands.add(nb)
    for (const cnd of cands) rec([...set, cnd], rem - 1, sum + ORDER_DEFS[cnd]!.value, budget)
  }
  rec(placed, remaining, 0, { n: 4000 })
  return best
}

// Commander ────────────────────────────────────────────────────────────────
function deployStrength(s: GameState, r: RegionId): number {
  return s.regions[r].controlled ? 0 : empireStrength(s, r)
}
function deployValue(c: Ctx, pres: Presidency, r: RegionId, netDice: number): number {
  const { s } = c
  const rg = s.regions[r]
  if (rg.controlled) {
    // impose order: clears unrest (defense) and opens orders
    const closed = REGION_DEFS[r].orders.filter((o) => s.orders[o]!.closed).length
    return (rg.unrest * 2 + closed * 1.5) * pSucc(netDice) - pCat(netDice) * 6
  }
  const loot = rg.tower * 4 + (rg.loot === 'loot' ? REGION_DEFS[r].lootValue : 0)
  return pSucc(netDice) * (loot * 0.35 + rg.tower * 2 + 4) - pCat(netDice) * 7
}
H.pres_alliance = (c) => {
  const { s } = c
  const pres = c.data.pres as Presidency
  const buys = byType(c, 'alliance_buy')
  if (!c.P.deploy || buys.length === 0) return firstOf(c, 'alliance_done')
  // Only buy an alliance if it makes a good Deploy possible that is not possible without it.
  const ready = armyDice(s, pres)
  const reserve = defenseReserve(s, pres)
  const targets = REGIONS.filter((r) => deployTargetsFor(s, pres).includes(r))
  let bestGain = 0
  let bestBuy: Action | undefined
  for (const b of buys) {
    const def = ALLIANCE_BY_ID[b.id]!
    for (const r of targets) {
      const str = deployStrength(s, r)
      const without = ready - str
      const withA = ready + def.strength - str
      if (without >= c.P.deployMargin) continue
      if (withA < c.P.deployMargin || ready + def.strength - reserve < c.P.deployMargin) continue
      const g = deployValue(c, pres, r, withA) - def.cost * 0.4
      if (g > bestGain) {
        bestGain = g
        bestBuy = b
      }
    }
  }
  return bestBuy ?? firstOf(c, 'alliance_done')
}
function deployTargetsFor(s: GameState, pres: Presidency): RegionId[] {
  const assoc = REGIONS.filter((r) => s.regions[r].controlled && s.regions[r].presidency === pres)
  const set = new Set<RegionId>([HOME_REGION[pres], ...assoc])
  for (const a of assoc) for (const n of neighbors(a)) set.add(n)
  return [...set]
}
H.pres_alliance_consent = (c) => {
  const { s } = c
  const pres = c.data.pres as Presidency
  const def = ALLIANCE_BY_ID[c.data.id as string]!
  const tr = s.offices[presidentOffice(pres)].treasury
  const ok = tr - def.cost >= 0 && (tr - def.cost >= 3 || s.offices[presidentOffice(pres)].holder === null || (s.ctx.sub as any)?.traded)
  return c.opts.find((a) => a.approve === ok)
}
/** Deploy targets the bot already backed out of this turn (prevents choose-target / go-back loops).
 *  The memo is keyed by game and reset when the game restarts (actionCount goes back) or the turn changes, so replaying a
 *  game from the start in the same process gives the same decisions. */
const blockedDeploys = new Map<string, { count: number; turn: number; set: Set<string> }>()
const gameId = (s: GameState) => `${s.config.scenario}|${s.config.players}|${s.config.seed}`
function blocked(s: GameState): Set<string> {
  const id = gameId(s)
  let rec = blockedDeploys.get(id)
  if (!rec || s.actionCount < rec.count || rec.turn !== s.turn) {
    if (blockedDeploys.size > 64) blockedDeploys.clear()
    rec = { count: s.actionCount, turn: s.turn, set: new Set() }
    blockedDeploys.set(id, rec)
  }
  rec.count = s.actionCount
  return rec.set
}
const blockDeploy = (s: GameState, pres: Presidency, target: string): void => void blocked(s).add(`${pres}:${target}`)
const isBlocked = (s: GameState, pres: Presidency, target: string): boolean => blocked(s).has(`${pres}:${target}`)
H.pres_deploy = (c) => {
  const { s } = c
  const pres = c.data.pres as Presidency
  const stop = firstOf(c, 'deploy_stop')
  if (!c.P.deploy) return stop
  const ready = armyDice(s, pres)
  const reserve = defenseReserve(s, pres)
  const targets = byType(c, 'deploy_target').filter((a) => !isBlocked(s, pres, a.region))
  const scored = targets.map((a) => {
    // a freshly conquered region needs defenders too: keep part of the Army back for it
    const extra = s.regions[a.region as RegionId].controlled ? 0 : c.P.conquestReserve
    const net = ready - reserve - extra - deployStrength(s, a.region)
    return { a, net, v: net >= c.P.deployMargin ? deployValue(c, pres, a.region, net) : -1 }
  })
  const best = argmax(c, scored, (x) => x.v)
  if (best && best.v > 1.5) return best.a
  return stop
}
H.pres_deploy_pieces = (c) => {
  const { s } = c
  const pres = c.data.pres as Presidency
  const target = c.data.target as RegionId
  const str = deployStrength(s, target)
  const reserve = defenseReserve(s, pres)
  const army = s.armies[pres]
  const sets = byType(c, 'deploy_pieces')
  const dice = (a: Action) => (a.pieces as number[]).reduce((n, i) => n + (army.pieces[i]!.kind === 'alliance' ? ALLIANCE_BY_ID[(army.pieces[i] as any).id]!.strength : 1), 0)
  const officers = (a: Action) => (a.pieces as number[]).filter((i) => army.pieces[i]!.kind === 'officer').length
  const ready = armyDice(s, pres)
  const extraRes = s.regions[target].controlled ? 0 : c.P.conquestReserve
  const ok = sets.filter((a) => dice(a) - str >= c.P.deployMargin && ready - dice(a) >= reserve + extraRes)
  const best = argmax(c, ok, (a) => -officers(a) * 3 - (dice(a) - str) * 0.2 - (a.pieces as number[]).length * 0.01)
  if (!best) blockDeploy(s, pres, target)
  return best ?? firstOf(c, 'deploy_back')
}

// Governors ────────────────────────────────────────────────────────────────
H.pres_admin = (c) => {
  const { s } = c
  const region = c.data.region as RegionId
  const pool = c.data.pool as number
  const unrest = s.regions[region].unrest
  const go = firstOf(c, 'administer')
  if (pool >= c.P.adminMinPool && unrest < 2) return go
  if (pool >= 2 && unrest < 1 && (s.ctx.sub as any)?.gov?.prev !== false) return go
  return firstOf(c, 'admin_stop')
}
H.pres_admin_choose = (c) => {
  const { s } = c
  const region = c.data.region as RegionId
  const gov = (s.ctx.sub as any)?.gov
  const choices = c.data.choices as string[]
  const has = (x: string) => choices.includes(x)
  let ch: string
  if (s.regions[region].buildingShip && has('ship')) ch = 'ship'
  else if ((gov?.taxes ?? 0) === 0 && has('tax_balance')) ch = 'tax_balance'
  else if (has('ship') && (gov?.pool ?? 0) >= 1 && (gov?.taxes ?? 0) >= 1) ch = 'ship'
  else ch = 'tax_balance'
  return c.opts.find((a) => a.choice === ch) ?? c.opts[0]
}

// ───────────────────────────── Events: defense ─────────────────────────────
H.events_defend = (c) => {
  const { s } = c
  const pres = c.data.presidency as Presidency
  const army = s.armies[pres]
  const sets = byType(c, 'events_defend')
  const str = (a: Action) => (a.pieces as number[]).reduce((n, i) => n + (army.pieces[i]!.kind === 'alliance' ? ALLIANCE_BY_ID[(army.pieces[i] as any).id]!.strength : 1), 0)
  const offs = (a: Action) => (a.pieces as number[]).filter((i) => army.pieces[i]!.kind === 'officer').length
  const attacks = c.data.attacks as { region: string; strength: number }[]
  // choose the region with the biggest attack first (usually the only choice), then the cheapest set
  const reg = attacks.slice().sort((a, b) => b.strength - a.strength)[0]?.region
  const cands = sets.filter((a) => a.region === reg)
  return argmax(c, cands.length ? cands : sets, (a) => -(a.pieces.length * 1.0) - (str(a) - 0) * 0.3 - offs(a) * 0.2)
}

// ───────────────────────────── Revenue / upkeep ─────────────────────────────
H.econ_royal_protection = (c) => firstOf(c, 'discard_royal_protection')
H.econ_dividends = (c) => {
  const { s, me } = c
  const cost = c.data.cost as number
  const max = c.data.max as number
  const bal = s.company.balance
  const exp = expectation(s)
  const counts = byType(c, 'pay_dividends')
  const myShare = sharesOf(s, me) / Math.max(1, totalShares(s))
  const last = s.turn >= s.finalTurn
  let n = 0
  if (last) {
    // the Balance is worthless after the final Revenue phase: pay everything out
    n = max
  } else if (c.P.enthusiasm > 0 && s.company.standing < STANDING.max) {
    const enthusiasm = Math.floor(exp / cost) + 1
    // a better Standing is a spare life, but it drains next turn's budget
    if (enthusiasm <= max && bal - enthusiasm * cost >= c.P.enthusiasm) n = enthusiasm
  }
  void myShare
  return counts.find((a) => a.count === n) ?? ({ type: 'pay_dividends', player: me, count: n } as Action)
}
H.econ_upkeep = (c) => {
  const { s } = c
  const keeps = byType(c, 'pay_upkeep')
  return argmax(c, keeps, (a) => (a.keep as number[]).reduce((n, k, i) => n + k * PRIZES[i]!.vp, 0))
}

// ───────────────────────────── Parliament ─────────────────────────────
type PolicyEffect = { cash: number; vp: number }
/** Personal effect (in £ equivalent) of the proposed policy and law on player p, if the law passes. */
function policyEffect(s: GameState, p: PlayerId, dialIndex: number, window: boolean): number {
  const sp = DIAL[dialIndex]
  if (!sp) return 0
  const pl = s.players[p]!
  const count = (t: PolicyTarget): number => {
    if (t === 'company_share') return sharesOf(s, p)
    return enterprisesOf(s, p).filter((e) => e.type === (t as EnterpriseType)).length
  }
  const n = count(sp.target)
  if (sp.consequence === 'tax') {
    let cost = n
    if (sp.windowTax || window) {
      cost += enterprisesOf(s, p).reduce((m, e) => m + (e.kind === 'luxury' ? 1 : e.id === 'ent_scottish_castle' ? 2 : 0), 0)
      s.prizes.forEach((m, i) => (cost += m.filter((x) => x === p).length * PRIZES[i]!.windows))
    }
    const shortfall = Math.max(0, cost - pl.cash)
    return -(cost + shortfall * 3)
  }
  if (sp.consequence === 'bonus') return n
  // power: moving the target's marker up
  const idx = s.power.tokens.indexOf(sp.target)
  const next = idx <= 0 ? -1 : idx === 1 ? 0 : 1
  const vals: number[] = [2, 1, 0, 0]
  if (next >= 0) return (vals[next]! - vals[idx]!) * n * 0.8 - (vals[idx]! - vals[next]!) * count((s.power.tokens as PolicyTarget[])[next]!) * 0.8
  return 0
}
/** Utility (roughly £) of the law passing vs failing for player p. Positive: wants it to pass. */
function lawUtility(s: GameState, p: PlayerId, lawId: string): number {
  const law = LAWS[lawId]
  if (!law) return 0
  const pl = s.players[p]!
  const cur = s.parliament.current
  let u = 0
  if (cur) u += policyEffect(s, p, cur.policyIndex, false)
  const co = s.company
  const holds = (o: OfficeId) => s.offices[o].holder === p
  const iAmPres = PRESIDENCIES.some((x) => holds(presidentOffice(x)))
  const nShip = enterprisesOf(s, p).filter((e) => e.kind === 'shipyard').length
  const nWork = enterprisesOf(s, p).filter((e) => e.kind === 'workshop').length
  const onPrize = s.prizes.reduce((n, m) => n + m.filter((x) => x === p).length, 0)
  const weakCompany = co.standing <= 2
  const debt = co.debt
  switch (lawId) {
    case 'law_calico_acts':
      u += nWork * 2 - Math.floor(co.balance / 7) * 0.5 - 1
      break
    case 'law_envoy_to_china':
      u += 0.5
      break
    case 'law_army_spending':
      u += -4 - (weakCompany ? 3 : 0)
      break
    case 'law_board_of_control':
      u += 0.2
      break
    case 'law_debt_restructure':
      u += debt * 1.5 + 1
      break
    case 'law_inclosure_acts':
      u += onPrize * (turnsLeft(s) + 1) * 0.7
      break
    case 'law_tenure_limits':
      u += s.chairman === p ? -2 : 0.5
      break
    case 'law_sepoy_recruitment':
      u += 3
      break
    case 'law_ship_subsidy':
      u += 1.5 + nShip * 0.3
      break
    case 'law_trade_regulations':
      u += iAmPres ? -2 : 1.5
      break
    case 'law_zamindar_taxes':
      u += 0.2
      break
    case 'law_treasure_reform':
      u += PRESIDENCIES.some((x) => s.armies[x].commander === p) ? -2.5 : 1
      break
    case 'law_governor_general':
      u += 1
      break
    case 'law_industry_subsidy':
      u += nWork * 0.2 + 0.7
      break
    case 'law_writer_privileges':
      u += 1
      break
    case 'law_window_tax_repeal':
      u += 1 + onPrize * 0.5
      break
    case 'law_military_oversight':
      u += 0.3
      break
    case 'law_writer_graft_reform':
      u += iAmPres ? -1 : -1.5
      break
    case 'law_company_aids_government':
      u += -debt * 1.5 + 1.5
      break
    case 'law_royal_protection':
      u += 2
      break
    case 'law_public_demands_impeachment': {
      // passing removes the picked officeholder; failing costs the Company a Standing space (fatal at Standing 1)
      const office = (s.ctx as { impeach?: OfficeId | null }).impeach
      const victim = office ? s.offices[office].holder : null
      const critical = office ? office === 'chairman' || String(office).startsWith('president_') || office === 'manager_of_shipping' : false
      if (victim === p) u += -6
      else u += (co.standing <= 1 ? 6 : co.standing <= 2 ? 3 : 0.5) - (critical ? 2.5 : 0)
      break
    }
    case 'law_relief_demanded_for_indian_famine':
      u += 0 - 3
      break
    case 'law_masses_demand_franchise':
      u += -1
      break
    case 'law_war_against_france':
      u += -3 - 4
      break
    case 'law_old_ideas_made_new':
      u += 0
      break
    case 'law_deregulation':
      u += weakCompany || debt >= 5 ? 6 : -1
      break
    default:
      break
  }
  void pl
  return u
}
H.parl_special_call = (c) => {
  const { s } = c
  const weak = s.company.standing <= 2 || s.company.debt >= 5
  return c.opts.find((a) => a.call === weak)
}
H.parl_law = (c) => {
  const { s, me } = c
  const revealed = c.data.revealed as string[]
  const canDraw = c.data.canDraw as boolean
  // Compare the revealed laws; draw again if everything looks bad for the PM (me).
  const cur = s.parliament
  const util = (id: string) => lawUtility({ ...s, parliament: { ...cur, current: cur.current } } as GameState, me, id)
  const best = argmax(c, revealed, util)
  if (!best) return firstOf(c, 'parl_draw') ?? c.opts[0]
  const dil = LAWS[best]?.dilemma
  if (canDraw && !dil && util(best) < -1 && yes(c, 0.7)) return firstOf(c, 'parl_draw')
  return c.opts.find((a) => a.type === 'parl_select' && a.law === best) ?? firstOf(c, 'parl_draw')
}
H.parl_old_ideas = (c) => {
  const cands = byType(c, 'parl_old_ideas')
  return argmax(c, cands, (a) => lawUtility(c.s, c.me, a.law))
}
H.parl_policy = (c) => {
  const { s, me } = c
  const cw = c.data.cw as number
  const ccw = c.data.ccw as number
  const e1 = policyEffect(s, me, cw, false)
  const e2 = policyEffect(s, me, ccw, false)
  return c.opts.find((a) => a.dir === (e1 >= e2 ? 'cw' : 'ccw'))
}
H.parl_fail_policy = (c) => {
  const { s, me } = c
  const cw = c.data.cw as number
  const ccw = c.data.ccw as number
  const e1 = policyEffect(s, me, cw, false)
  const e2 = policyEffect(s, me, ccw, false)
  return c.opts.find((a) => a.dir === (e1 >= e2 ? 'cw' : 'ccw') && a.window === (c.opts.some((x) => x.window === true) && false))
    ?? c.opts.find((a) => a.dir === (e1 >= e2 ? 'cw' : 'ccw'))
}
H.parl_power_swap = (c) => {
  const { s, me } = c
  const swaps = byType(c, 'parl_power_swap')
  const vals = [2, 1, 0, 0]
  const owns = (t: PolicyTarget) => (t === 'company_share' ? sharesOf(s, me) : enterprisesOf(s, me).filter((e) => e.type === t).length)
  return argmax(c, swaps, (a) => {
    const ta = s.power.tokens[a.a]!
    const tb = s.power.tokens[a.b]!
    return (vals[a.b]! - vals[a.a]!) * owns(ta) + (vals[a.a]! - vals[a.b]!) * owns(tb)
  })
}
H.parl_impeach_pick = (c) => {
  const { s, me } = c
  const offices = byType(c, 'parl_impeach_pick')
  const val: Record<string, number> = { chairman: 1, director_of_trade: 3, governor_general: 3, military_affairs: 3, manager_of_shipping: 1.5 }
  return argmax(c, offices, (a) => {
    const holder = s.offices[a.office as OfficeId].holder
    let v = val[a.office] ?? 0.2 // presidents produce the Company's income: avoid
    if (holder === me) v -= 10
    else if (holder !== null) v += (s.players[holder]!.vp - s.players[me]!.vp) * 0.1
    return v
  })
}
H.parl_boc = (c) => {
  const { s, me } = c
  const holder = c.data.holder as PlayerId
  const office = c.data.office as OfficeId
  const rival = holder !== me && s.players[holder]!.vp - s.players[me]!.vp >= 6
  const harmless = !String(office).startsWith('president_') && office !== 'manager_of_shipping'
  return c.opts.find((a) => a.remove === (rival && harmless && yes(c, 0.5)))
}
H.parl_mo_demote = (c) => {
  const { s, me } = c
  // demote a Commander that is not mine only when I hold more pieces in that army
  const armies = byType(c, 'parl_mo_demote').filter((a) => a.army !== null)
  for (const a of armies) {
    const army = s.armies[a.army as Presidency]
    if (army.commander === me || army.commander === null) continue
    const mine = army.pieces.filter((p) => p.kind === 'officer' && p.owner === me).length
    if (mine >= 2 && yes(c, 0.4)) return a
  }
  return c.opts.find((a) => a.army === null)
}
H.parl_mo_appoint = (c) => {
  const cands = byType(c, 'parl_mo_appoint')
  return cands.find((a) => a.who === c.me) ?? cands[0]
}
H.parl_mo_consent = (c) => c.opts.find((a) => a.consent === yes(c, c.P.consentRate))
H.parl_continue = (c) => {
  // another round only if I am PM and my law is in danger and I can still spend
  const { s, me } = c
  const support = c.data.support as number
  const pl = s.players[me]!
  const lawId = s.parliament.current?.lawId ?? ''
  const wants = lawUtility(s, me, lawId) > 0
  const again = wants && support < 0 && pl.cash >= -support && -support <= 4
  return c.opts.find((a) => a.again === again)
}
H.parl_coalition = (c) => {
  const { s, me } = c
  const lawId = s.parliament.current?.lawId ?? ''
  const against = lawUtility(s, me, lawId) < 0
  return c.opts.find((a) => a.consent === against)
}
H.parl_taxcoll = (c) => c.opts.find((a) => a.add === false) ?? c.opts[c.opts.length - 1]
H.parl_taxcoll_consent = (c) => c.opts.find((a) => a.consent === false) ?? c.opts[0]
H.parl_vote = (c) => {
  const { s, me } = c
  const lawId = c.data.law as string
  const support = c.data.support as number
  const cash = c.data.cash as number
  const cost = c.data.cost as number
  const u = lawUtility(s, me, lawId)
  const votes = byType(c, 'parl_vote')
  const none = votes.find((a) => a.side === 'none')
  const sides = c.data.sides as string[]
  const side = u > 0.3 ? 'for' : u < -0.3 && sides.includes('against') ? 'against' : null
  if (!side) return none ?? votes[0]
  const cards = (c.data.cards as { id: string; votes: number }[]) ?? []
  // votes are worth casting only if they can matter: passes at support >= 0
  const needFor = Math.max(0, -support)
  const needAgainst = Math.max(0, support + 1)
  const need = side === 'for' ? needFor : needAgainst
  if (need === 0 && side === 'for') return none ?? votes[0] // already passing; opposition may still come, but do not waste money
  const cardVotes = cards.reduce((n, x) => n + x.votes, 0)
  const wantCards = need > 0 || (side === 'against' && u < -3)
  const useCards = wantCards ? cards.map((x) => x.id) : []
  const cashFor = (votesLeft: number) => Math.min(cash, Math.ceil(Math.max(0, votesLeft) / 1) * cost)
  let spend = 0
  const stake = Math.abs(u)
  const needAfterCards = Math.max(0, need - (wantCards ? cardVotes : 0))
  if (needAfterCards > 0) {
    const price = cashFor(needAfterCards)
    // pay cash only when it matters and the price is justified by the stake
    if (price <= cash * 0.5 && price <= stake * 1.2 && price >= 1) spend = price
  }
  if (spend === 0 && useCards.length === 0) return none ?? votes[0]
  const match = votes.find((a) => a.side === side && a.cash === spend && !a.onBehalf && sameSet(a.cards, useCards))
  if (match) return match
  const sidesVotes = votes.filter((a) => a.side === side && !a.onBehalf)
  // nearest: construct directly (apply accepts any cash that is a multiple of the vote price, <= cash)
  const cand = sidesVotes.find((a) => a.cash === 0 && sameSet(a.cards, useCards)) ?? sidesVotes[0]
  if (spend % cost === 0 && spend <= cash) return { type: 'parl_vote', player: me, side, cash: spend, cards: useCards }
  return cand ?? none
}
function sameSet(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((x) => b.includes(x))
}
H.parl_tax_return = (c) => c.opts[0]
H.parl_window_return = (c) => c.opts[0]
H.parl_war_ship = (c) => {
  const { s, me } = c
  const items = byType(c, 'parl_war_ship')
  // give up the cheapest-to-lose: other people's ships first, extras/company, then my own
  return argmax(c, items, (a) => {
    const it = String(a.item)
    if (it.startsWith('ship:')) {
      const e = s.enterprises[it]
      return e && e.owner === me ? -3 : -1
    }
    return 0
  })
}
H.parl_war_army = (c) => {
  const { s, me } = c
  const items = byType(c, 'parl_war_army')
  return argmax(c, items, (a) => {
    const it = String(a.item)
    if (it.startsWith('officer:')) {
      const [, pres, idx] = it.split(':')
      const pc = s.armies[pres as Presidency].pieces[Number(idx)] as any
      return pc?.owner === me ? -3 : -1
    }
    return 0
  })
}

// ───────────────────────────── Firms / Deregulation ─────────────────────────────
H.firms_action = (c) => {
  const { s, me } = c
  const pl = s.players[me]!
  const pass = firstOf(c, 'pass')
  const left = turnsLeft(s)
  if (left < 1) return pass
  const form = byType(c, 'form_firm')
  const fits = byType(c, 'fit_ship')
  if (pl.firm) {
    const f = pl.firm
    const ships = Object.values(s.ships).filter((x) => x.location === `firm:${me}`).length
    if (fits.length && f.london >= 3 + 3 && ships < 2) return fits[0]
    return pass
  }
  if (form.length) {
    const viaWorkshop = form.find((a) => a.via === 'workshop')
    const viaShare = form.find((a) => a.via === 'share')
    // a firm needs spare ships to be useful: only form when I own a shipyard (ship to fit)
    const ownYard = myEnterprises(s, me, 'shipyard').length > 0
    if (ownYard && left >= 3 && !s.players.some((x) => x.firm && x.id !== me) && (viaWorkshop || viaShare) && yes(c, 0.35)) return viaWorkshop ?? viaShare
  }
  return pass
}
H.firms_consent = (c) => {
  const prop = c.data.proposal as Action
  const ok = prop.type === 'invest' ? yes(c, 0.9) : prop.type === 'fit_ship' || prop.type === 'buyback' ? yes(c, 0.9) : yes(c, 0.25)
  return c.opts.find((a) => (a.type === 'consent') === ok)
}
H.firms_strategy = (c) => {
  const { s, me } = c
  const firm = s.players[me]!.firm!
  const ships = Object.values(s.ships).filter((x) => x.location === `firm:${me}`).length
  const sails = byType(c, 'sail')
  if (ships === 0 || sails.length === 0) return firstOf(c, 'hobnob')
  const expenses = ships + Math.max(firm.shares.length, firm.valueIndex + 1)
  const spare = Math.max(0, firm.london - Math.max(0, expenses - firm.india))
  const bid = Math.min(spare, 4)
  if (bid < 2) return firstOf(c, 'hobnob')
  // zone: where the open orders are most valuable relative to the Company's ships there
  const zones = ['W', 'S', 'E'] as const
  const zp: Record<string, Presidency> = { W: 'bombay', S: 'madras', E: 'bengal' }
  const z = argBest([...zones], (x) => bestFill(s, zp[x]!, null, ships + 1) - shipsOf(s, zp[x]!) * 1.5)!
  const a = sails.find((x) => x.zone === z && x.bid === bid) ?? sails.filter((x) => x.zone === z).sort((x, y) => Math.abs(x.bid - bid) - Math.abs(y.bid - bid))[0]
  return a ?? firstOf(c, 'hobnob')
}
H.firms_dividend = (c) => {
  const divs = byType(c, 'dividend')
  const maxCount = Math.max(...divs.map((a) => a.count))
  return divs.find((a) => a.count === maxCount && Object.keys(a.forgo ?? {}).length === 0) ?? divs[divs.length - 1]
}
H.firms_emergency = (c) => {
  const { s, me } = c
  const inv = byType(c, 'emergency_invest')
  const own = inv.find((a) => a.investor === me)
  if (own && yes(c, 0.5)) return own
  const other = inv[0]
  if (other && yes(c, 0.3)) return other
  return firstOf(c, 'dissolve_firm') ?? firstOf(c, 'emergency_merge') ?? c.opts[0]
}
H.firms_special_retire = (c) => retireChoiceSpecial(c, c.data.mode === 'final')

// ───────────────────────────── Cards ─────────────────────────────
H.cards_fraud_offer = (c) => {
  const { s } = c
  const e = companyExpenses(s)
  const margin = s.company.balance - e.total - expectation(s)
  // only when it cannot hurt the Company
  return c.opts.find((a) => (a.type === 'play_fraud') === (margin >= 14 && s.company.standing >= 3))
}
H.cards_promise_choose = (c) => c.opts[0] // simultaneous promise calls: honour the first listed (any order is legal)
/** Draft Variant: take the richest card (offices and shares weigh most, then cash and enterprises). */
H.setup_draft = (c) => {
  const value = (id: string): number => {
    const card = SETUP_CARDS.find((x) => x.id === id)
    let v = 0
    for (const it of card?.items ?? []) v += it.kind === 'cash' ? it.amount : it.kind === 'office' || it.kind === 'company_share' ? 4 : it.kind === 'prime_minister' ? 3 : 1
    return v
  }
  return [...c.opts].sort((a, b) => value(String(b.card)) - value(String(a.card)))[0]
}
/** Crown games (src/crown): the bot asks for no favors and takes the free choice it is offered first; for the setup deal it keeps the richest cards. */
// two-player windows: either human may answer, the window closes when ALL actors passed, so pass for whoever has not passed yet
H.crown_favor = (c) => c.opts.find((a) => a.type === 'crown_favor_pass' && !((c.data.passed ?? []) as number[]).includes(a.player)) ?? firstOf(c, 'crown_favor_pass')
H.crown_choose = (c) => c.opts[0]
H.crown_setup_keep = (c) => {
  const value = (id: string): number => {
    const card = SETUP_CARDS.find((x) => x.id === id)
    let v = 0
    for (const it of card?.items ?? []) v += it.kind === 'cash' ? it.amount : it.kind === 'office' || it.kind === 'company_share' ? 4 : it.kind === 'prime_minister' ? 3 : 1
    return v
  }
  return [...c.opts].sort((a, b) => (b.keep as string[]).reduce((n, id) => n + value(id), 0) - (a.keep as string[]).reduce((n, id) => n + value(id), 0))[0]
}
H.cards_reroll_offer = (c) => firstOf(c, 'pass_reroll')
H.cards_scandal_take = (c) => firstOf(c, 'keep_card')
H.cards_cancel_offer = (c) => c.opts.find((a) => a.cancel === (c.data.player !== c.me))
H.cards_force_trade = (c) => {
  const { s, me } = c
  const ds = byType(c, 'force_discard')
  return argmax(c, ds, (a) => {
    if (a.item === 'shipyard') return -(s.enterprises[a.id]?.owner === me ? 1 : 0)
    return 0
  }) ?? c.opts[0]
}

void [DEBT, OFFICE_DEFS, powerOf, ORDER_DEFS]
