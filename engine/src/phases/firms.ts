// Firms phase under Deregulation (rules p37-40): Step 1 Firm Investments (no set order), Step 2 Firm Strategy.
import { Game, assert, illegal } from '../game.js'
import { availablePieces } from '../mech/basic.js'
import type { PendingHandler, PhaseModule } from '../protocol.js'
import type { Action, GameState, PlayerId, SeaZone } from '../types.js'
import { SEA_ZONES } from '../types.js'
import { finishPhase } from './flow.js'
import {
  MAX_FIRM_SHARES,
  shipCost,
  consentAdvance,
  consentHandler,
  consentersFor,
  defaultDrops,
  dissolveFirm,
  executeMerge,
  firmOf,
  firmShipNames,
  formFirm,
  fundingProblem,
  fx,
  holdersOf,
  investInFirm,
  mergePlan,
  sharesIn,
  submitProposal,
  takeOverFirm,
  workshopsOf,
  allFirms,
} from './firms_core.js'
import type { Executor } from './firms_core.js'
import { firmsRevenueHandlers } from './firms_revenue.js'
import { firmsFinalHandlers } from './firms_final.js'
import { crownFirmFormed, crownFirmsApplied, crownFirmsTurn } from '../crown/early_firms.js'

export {
  getFirmZone,
  firmsInZone,
  revealFirmStrategy,
  addFirmTradeRevenue,
  firmExpenses,
  firmShipNames,
  VALUE_HALVES,
  MAX_FIRM_SHARES,
} from './firms_core.js'
export { firmRevenueRun } from './firms_revenue.js'
export { runFirmFinalScoring, specialRetirementAdvance } from './firms_final.js'

interface FirmsCtx {
  order: PlayerId[]
  idx: number
  passes: number
  actions: number
  cap: number
  /** strategy step */
  managers?: PlayerId[]
}
const ctx = (g: Game) => g.s.ctx as unknown as FirmsCtx

// ───────────────────────────── validation & execution of phase proposals ─────────────────────────────
/** Reason `a` (a proposal of the Firm Investments step) is illegal in the present state, or null. */
export function validatePhaseAction(s: GameState, a: Action): string | null {
  const who = a.player
  const me = s.players[who]
  if (!me) return 'no such player'
  switch (a.type) {
    case 'form_firm':
      if (me.firm) return 'you already manage a firm'
      return fundingProblem(s, who, a.via, a.workshop, true)
    case 'invest': {
      const f = firmOf(s, Number(a.firm))
      if (!f) return 'no such firm'
      return fundingProblem(s, who, a.via, a.workshop, f.shares.length < MAX_FIRM_SHARES)
    }
    case 'fit_ship': {
      const f = me.firm
      if (!f) return 'you manage no firm'
      if (f.london < shipCost(s)) return `a ship costs £${shipCost(s)}`
      const y = s.enterprises[String(a.yard)]
      if (!y || y.kind !== 'shipyard' || !y.ship) return 'no such shipyard'
      if (y.owner === null) return 'that shipyard is unowned'
      if (s.ships[y.ship]!.location !== 'yard') return 'that ship is already fitted'
      return null
    }
    case 'buyback': {
      const f = me.firm
      if (!f) return 'you manage no firm'
      const ship = s.ships[String(a.ship)]
      const y = s.enterprises[`ship:${a.ship}`]
      if (!ship || !y) return 'no such ship'
      if (y.owner === null) return 'that ship has no owner'
      if (ship.location !== 'W' && ship.location !== 'S' && ship.location !== 'E' && ship.location !== 'china') return 'that ship is not a Company ship'
      if (f.london < (ship.fatigued ? 2 : 3)) return 'the firm cannot afford that ship'
      return null
    }
    case 'takeover': {
      if (me.firm) return 'you already manage a firm'
      const f = firmOf(s, Number(a.firm))
      if (!f) return 'no such firm'
      return null
    }
    case 'merge': {
      const r = mergePlan(s, a)
      return typeof r === 'string' ? r : null
    }
    case 'dissolve': {
      const f = firmOf(s, Number(a.firm))
      if (!f) return 'no such firm'
      if (sharesIn(f, who) === 0) return 'only a shareholder may propose dissolution'
      return null
    }
  }
  return 'unknown firm action'
}
export const executePhaseAction: Executor = (g, a) => {
  const err = validatePhaseAction(g.s, a)
  assert(!err, err ?? '')
  const s = g.s
  const who = a.player
  switch (a.type) {
    case 'form_firm':
      formFirm(g, who, a.via, a.workshop)
      return crownFirmFormed(g, who) // Crown favor: a private firm costs 3 promise cubes
    case 'invest':
      return investInFirm(g, who, Number(a.firm), a.via, a.workshop, false)
    case 'fit_ship': {
      const f = s.players[who]!.firm!
      const y = s.enterprises[String(a.yard)]!
      const cost = shipCost(s)
      f.london -= cost
      s.ships[y.ship!]!.location = `firm:${who}`
      g.log(`Player ${who}'s firm fits ${y.ship} for £${cost}`)
      return
    }
    case 'buyback': {
      const f = s.players[who]!.firm!
      const ship = s.ships[String(a.ship)]!
      const cost = ship.fatigued ? 2 : 3
      f.london -= cost
      s.offices.manager_of_shipping.treasury += cost
      ship.location = `firm:${who}` // keeps its fatigue: the token is only moved to the charter
      g.log(`Player ${who}'s firm buys back ${a.ship} for £${cost} (to the Manager of Shipping)`)
      return
    }
    case 'takeover':
      return takeOverFirm(g, who, Number(a.firm))
    case 'merge':
      return executeMerge(g, mergePlan(s, a) as Exclude<ReturnType<typeof mergePlan>, string>)
    case 'dissolve':
      return dissolveFirm(g, Number(a.firm), 'voluntary dissolution by all shareholders')
  }
}

// ───────────────────────────── options ─────────────────────────────
function viaVariants(s: GameState, who: PlayerId, needsPiece: boolean): { via: 'share' | 'workshop'; workshop?: string }[] {
  const out: { via: 'share' | 'workshop'; workshop?: string }[] = []
  if (!fundingProblem(s, who, 'share', undefined, needsPiece)) out.push({ via: 'share' })
  if (!fundingProblem(s, who, 'workshop', undefined, needsPiece)) out.push({ via: 'workshop', workshop: workshopsOf(s, who)[0]!.id })
  return out
}
/** All reasonable proposals for player `who` in the Firm Investments step (representative where choices are interchangeable). */
export function phaseProposals(g: Game, who: PlayerId): Action[] {
  const s = g.s
  const out: Action[] = []
  const me = s.players[who]!
  const push = (a: Action) => {
    if (!validatePhaseAction(s, a)) out.push(a)
  }
  if (!me.firm) for (const v of viaVariants(s, who, true)) push({ type: 'form_firm', player: who, ...v })
  for (const f of allFirms(s)) {
    for (const v of viaVariants(s, who, f.shares.length < MAX_FIRM_SHARES)) push({ type: 'invest', player: who, firm: f.manager, ...v })
    if (!me.firm) push({ type: 'takeover', player: who, firm: f.manager })
  }
  if (me.firm) {
    const f = me.firm
    if (f.london >= shipCost(s)) {
      for (const e of Object.values(s.enterprises))
        if (e.kind === 'shipyard' && e.owner !== null && e.ship && s.ships[e.ship]!.location === 'yard') push({ type: 'fit_ship', player: who, yard: e.id })
    }
    for (const n of Object.keys(s.ships).sort()) push({ type: 'buyback', player: who, ship: n })
    for (const o of allFirms(s)) {
      if (o.manager === who) continue
      const mgrs = [who, o.manager]
      const best = Math.max(...mgrs.map((m) => firmOf(s, m)!.valueIndex))
      for (const primary of mgrs.filter((m) => firmOf(s, m)!.valueIndex === best)) push({ type: 'merge', player: who, firms: mgrs, primary, drops: defaultDrops(s, mgrs, primary) })
    }
    push({ type: 'dissolve', player: who, firm: who })
  }
  return out
}
function phaseOptions(g: Game, who: PlayerId, canAct: boolean): Action[] {
  const out: Action[] = [{ type: 'pass', player: who }]
  if (canAct) out.push(...phaseProposals(g, who))
  return out
}

// ───────────────────────────── strategy options ─────────────────────────────
export function strategyOptions(g: Game, who: PlayerId): Action[] {
  const s = g.s
  const f = firmOf(s, who)!
  const out: Action[] = [{ type: 'hobnob', player: who }]
  if (firmShipNames(s, who).length === 0) return out
  const bids: number[] = []
  const max = f.london
  if (max <= 12) for (let b = 1; b <= max; b++) bids.push(b)
  else {
    for (let b = 1; b <= 6; b++) bids.push(b)
    for (let b = 7; b < max; b += Math.ceil(max / 6)) bids.push(b)
    bids.push(max)
  }
  for (const zone of SEA_ZONES) for (const bid of [...new Set(bids)]) out.push({ type: 'sail', player: who, zone, bid })
  return out
}

// ───────────────────────────── module ─────────────────────────────
const handlers: Record<string, PendingHandler> = {
  firms_action: {
    options(g, p) {
      const c = ctx(g)
      return phaseOptions(g, p.player!, c.actions < c.cap)
    },
    apply(g, p, a) {
      const c = ctx(g)
      const who = p.player!
      if (g.s.players[who]!.isCrown) crownFirmsApplied(g, a)
      if (a.type === 'pass') {
        c.passes++
        c.idx++
        return
      }
      assert(c.actions < c.cap, 'the Firms phase has reached its action limit; pass')
      const err = validatePhaseAction(g.s, a)
      if (err) illegal(err)
      if (a.type === 'merge') {
        // a missing/odd drop list is repaired only if it is empty and not needed; otherwise validated above
      }
      c.actions++
      c.passes = 0
      c.idx++
      submitProposal(g, a, 'phase', executePhaseAction)
      void who
    },
  },
  firms_strategy: {
    options(g, p) {
      return strategyOptions(g, p.player!)
    },
    apply(g, p, a) {
      const who = p.player!
      const f = firmOf(g.s, who)
      assert(f, 'you manage no firm')
      if (a.type === 'hobnob') {
        f.strategy = { kind: 'hobnob' }
      } else {
        assert(a.type === 'sail', 'choose hobnob or sail')
        assert(SEA_ZONES.includes(a.zone as SeaZone), 'unknown sea zone')
        assert(firmShipNames(g.s, who).length > 0, 'a firm needs at least one ship to trade')
        const bid = Number(a.bid)
        assert(Number.isInteger(bid) && bid >= 0 && bid <= f.london, 'bid must be a whole amount within the London treasury')
        f.strategy = { kind: 'sail', zone: a.zone, bid }
      }
      fx(g.s).revealed[who] = false
      ctx(g).idx++
      g.log(`Player ${who}'s firm has secretly chosen its strategy`)
    },
  },
  firms_consent: consentHandler,
  ...firmsRevenueHandlers,
  ...firmsFinalHandlers,
}

const module: PhaseModule = {
  phase: 'firms',
  advance(g) {
    const s = g.s
    if (!s.company.deregulated) return finishPhase(g)
    if (consentAdvance(g, 'phase', executePhaseAction)) return
    switch (s.step) {
      case 'start': {
        for (const f of allFirms(s)) {
          f.strategy = null
          f.tradeInitiative = null
        }
        fx(s).revealed = {}
        const order = g.clockwise(s.parliament.pm)
        g.step('invest', { order, idx: 0, passes: 0, actions: 0, cap: 12 + 4 * g.n() } satisfies FirmsCtx)
        return
      }
      case 'invest': {
        const c = ctx(g)
        if (c.passes >= c.order.length) {
          if (crownFirmsTurn(g)) return // Crown Handbook p3: the Crown invests only once all players have finished investing
          const managers = g.clockwise(s.parliament.pm).filter((p) => firmOf(s, p))
          g.step('strategy', { order: c.order, idx: 0, passes: 0, actions: 0, cap: 0, managers } satisfies FirmsCtx)
          return
        }
        const who = c.order[c.idx % c.order.length]!
        if (s.players[who]!.isCrown) {
          c.passes++
          c.idx++
          return
        }
        if (c.actions >= c.cap || phaseProposals(g, who).length === 0) {
          c.passes++
          c.idx++
          return
        }
        g.pend('firms_action', who, `Player ${who}: Firm Investments — act or pass`, { actions: c.actions })
        return
      }
      case 'strategy': {
        const c = ctx(g)
        const managers = c.managers ?? []
        if (c.idx >= managers.length) {
          g.log('Firm strategies are set (hidden until revealed in the Presidencies)')
          finishPhase(g)
          return
        }
        const who = managers[c.idx]!
        g.pend('firms_strategy', who, `Player ${who}: secretly choose your firm's strategy (sea zone & cash bid, or Hobnob)`, { hidden: true })
        return
      }
      default:
        throw new Error('firms: bad step ' + s.step)
    }
  },
  handlers,
}
export default module

void availablePieces
void holdersOf
void consentersFor
