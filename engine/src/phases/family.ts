// II. Family (rules p13-14): each player takes a family action, then new Company shares are created from the Stock Exchange.
import { LAWS, STOCK_PRICES } from '../data/index.js'
import { Game, assert, illegal } from '../game.js'
import { addVp, availablePieces, canPay, ensurePiece, supply, vacantOffices } from '../mech/basic.js'
import type { PhaseModule } from '../protocol.js'
import type { Action, FamilyAction, GameState, PlayerId, Presidency } from '../types.js'
import { PRESIDENCIES } from '../types.js'
import { PRIZES } from '../data/index.js'
import { finishPhase } from './flow.js'
import { onWorkshopBought } from './contracts.js'
import { familyActionBlocked, seekSharePrice } from './hooks.js'
import { crownFamilyAdvance, crownFamilyApply, crownFamilyOptions } from '../crown/early_family.js'

interface FamilyCtx {
  order: PlayerId[]
  idx: number
  /** 'main' → choose; 'repeat' → same action again (marker was already there); 'extra' → law's extra action */
  stage: 'main' | 'repeat' | 'extra'
  chosen: FamilyAction | null
  /** writers bonus (≥4 vacancies) already used this turn, per player */
  bonusUsed: Record<number, boolean>
}
const ctx = (g: Game) => g.s.ctx as unknown as FamilyCtx

/** Extra family action granted by the most recently passed law that has one. */
export function currentExtraAction(s: GameState): { law: string; action: FamilyAction } | null {
  for (let i = s.company.passedLaws.length - 1; i >= 0; i--) {
    const law = LAWS[s.company.passedLaws[i]!]
    if (law?.extraAction) return { law: law.id, action: law.extraAction }
  }
  return null
}

export function workshopPrice(g: Game, p: PlayerId, markerBefore: FamilyAction | null, viaExtra: boolean): number {
  // Industry Subsidy: discarded when deregulation occurs (applyDeregulation); "if deregulation has already occurred, this law may still be passed" and then applies.
  const subsidy = g.s.company.passedLaws.includes('law_industry_subsidy')
  return subsidy && !viaExtra && markerBefore !== 'purchase_workshop' ? 3 : 5
}

/** Why `action` is not available to p right now (null = viable). Parameters are validated separately. */
export function viability(g: Game, p: PlayerId, action: FamilyAction, viaExtra = false): string | null {
  const s = g.s
  const pl = s.players[p]!
  const blocked = familyActionBlocked(g, p, action, viaExtra)
  if (blocked) return blocked
  switch (action) {
    case 'enlist_writer':
    case 'enlist_officer':
      return availablePieces(s, p) > 0 ? null : 'no family piece to place'
    case 'seek_share': {
      if (availablePieces(s, p) < 1) return 'no family piece to place'
      const free = s.stock.some((x, i) => x === null && canPay(g, p, seekSharePrice(g, p, i, STOCK_PRICES[i]!)))
      return free ? null : 'no affordable empty Stock Exchange space'
    }
    case 'purchase_shipyard':
      return pl.cash >= 2 && nextShipyard(s) ? null : 'cannot buy a shipyard'
    case 'purchase_workshop':
      return pl.cash >= workshopPrice(g, p, pl.opportunity, viaExtra) && s.workshopSupply.length > 0 ? null : 'cannot buy a workshop'
    case 'purchase_luxury':
      return pl.cash >= 4 && s.luxurySupply.length > 0 ? null : 'cannot buy a luxury'
  }
}
/** First shipyard in supply whose ship is not still sailing (orphaned shipyards cannot be re-bought while their ship is in play). */
function nextShipyard(s: GameState): string | undefined {
  return s.shipyardSupply.find((id) => s.ships[s.enterprises[id]!.ship!]!.location === 'yard')
}

function writerBonusAvailable(g: Game, p: PlayerId): boolean {
  return vacantOffices(g.s).length >= 4 && !ctx(g).bonusUsed[p]
}

/** Out of family pieces (rules p13): the player CHOOSES which prize gives up a piece (`fromPrize`: index or indexes); VP drops by that prize's printed value. Unspecified shortfall is covered by ensurePiece's default. */
function takePiecesFromPrizes(g: Game, p: PlayerId, need: number, a: Action): void {
  const s = g.s
  const short = need - Math.max(0, supply(s, p))
  if (short <= 0 || a.fromPrize === undefined) return
  const picks = (Array.isArray(a.fromPrize) ? a.fromPrize : [a.fromPrize]) as number[]
  assert(picks.length <= short, 'you only need to take as many pieces from prizes as you are short')
  for (const i of picks) {
    assert(Number.isInteger(i) && i >= 0 && i < s.prizes.length, 'no such prize')
    const k = s.prizes[i]!.indexOf(p)
    assert(k >= 0, 'you have no family member on that prize')
    s.prizes[i]!.splice(k, 1)
    addVp(g, p, -PRIZES[i]!.vp)
    g.log(`Player ${p} took a family piece from prize ${i + 1} (−${PRIZES[i]!.vp} VP)`)
  }
}

export function execute(g: Game, p: PlayerId, a: Action, viaExtra: boolean): void {
  const s = g.s
  const pl = s.players[p]!
  const action = a.action as FamilyAction
  const why = viability(g, p, action, viaExtra)
  if (why) illegal(why)
  if (action === 'enlist_writer') takePiecesFromPrizes(g, p, Array.isArray(a.presidencies) ? a.presidencies.length : 1, a)
  else if (action === 'enlist_officer' || action === 'seek_share') takePiecesFromPrizes(g, p, 1, a)
  switch (action) {
    case 'enlist_writer': {
      const list = a.presidencies as Presidency[]
      assert(Array.isArray(list) && list.length >= 1, 'say which Presidency to enlist the writer in')
      const max = Math.min(availablePieces(s, p), 1 + (writerBonusAvailable(g, p) && !viaExtraSingle(g) ? 1 : 0))
      assert(list.length <= max, `at most ${max} writer(s)`)
      for (const pr of list) assert(PRESIDENCIES.includes(pr), 'bad Presidency')
      for (const pr of list) {
        assert(ensurePiece(g, p), 'no family piece to place')
        s.writers[pr].push(p)
      }
      if (list.length === 2) ctx(g).bonusUsed[p] = true
      g.log(`Player ${p} enlists ${list.length} writer(s): ${list.join(', ')}`)
      break
    }
    case 'enlist_officer':
      assert(ensurePiece(g, p), 'no family piece to place')
      s.officersInTraining.push(p)
      g.log(`Player ${p} enlists an officer-in-training`)
      break
    case 'seek_share': {
      const slot = Number(a.slot)
      assert(Number.isInteger(slot) && slot >= 0 && slot < s.stock.length && s.stock[slot] === null, 'that Stock Exchange space is not free')
      const price = seekSharePrice(g, p, slot, STOCK_PRICES[slot]!)
      assert(canPay(g, p, price), 'cannot afford that space')
      assert(ensurePiece(g, p), 'no family piece to place')
      pl.cash -= price
      s.stock[slot] = p
      g.log(`Player ${p} seeks a share (space £${price})`)
      break
    }
    case 'purchase_shipyard': {
      const id = nextShipyard(s)!
      pl.cash -= 2
      s.shipyardSupply.splice(s.shipyardSupply.indexOf(id), 1)
      s.enterprises[id]!.owner = p
      g.log(`Player ${p} buys shipyard ${s.enterprises[id]!.ship}`)
      break
    }
    case 'purchase_workshop': {
      const price = workshopPrice(g, p, pl.opportunity, viaExtra)
      pl.cash -= price
      const id = s.workshopSupply.shift()!
      s.enterprises[id]!.owner = p
      g.log(`Player ${p} buys a workshop (£${price})`)
      onWorkshopBought(g, p) // Foundry
      break
    }
    case 'purchase_luxury': {
      pl.cash -= 4
      const id = s.luxurySupply.shift()!
      s.enterprises[id]!.owner = p
      addVp(g, p, 2)
      g.log(`Player ${p} buys a luxury (+2 VP)`)
      break
    }
  }
}
/** The Tenure Limits extra writer is a single writer with no vacancy bonus. */
function viaExtraSingle(g: Game): boolean {
  return ctx(g).stage === 'extra'
}

export function enumerate(g: Game, p: PlayerId, only: FamilyAction | null, viaExtra: boolean): Action[] {
  const s = g.s
  const out: Action[] = []
  const actions: FamilyAction[] = only
    ? [only]
    : ['enlist_writer', 'enlist_officer', 'seek_share', 'purchase_shipyard', 'purchase_workshop', 'purchase_luxury']
  for (const action of actions) {
    if (viability(g, p, action, viaExtra)) continue
    if (action === 'enlist_writer') {
      for (const a of PRESIDENCIES) {
        out.push({ type: 'family_action', player: p, action, presidencies: [a] })
        if (writerBonusAvailable(g, p) && !viaExtraSingle(g) && availablePieces(s, p) >= 2) for (const b of PRESIDENCIES) out.push({ type: 'family_action', player: p, action, presidencies: [a, b] })
      }
    } else if (action === 'seek_share') {
      s.stock.forEach((x, slot) => {
        if (x === null && canPay(g, p, seekSharePrice(g, p, slot, STOCK_PRICES[slot]!))) out.push({ type: 'family_action', player: p, action, slot })
      })
    } else out.push({ type: 'family_action', player: p, action })
  }
  return withPrizeChoices(s, p, out)
}
/** With an empty supply and pieces on several prizes, the player chooses which prize gives up a piece (single-piece actions). */
function withPrizeChoices(s: GameState, p: PlayerId, acts: Action[]): Action[] {
  if (supply(s, p) > 0) return acts
  const where = s.prizes.map((pr, i) => (pr.includes(p) ? i : -1)).filter((i) => i >= 0)
  if (where.length <= 1) return acts
  const out: Action[] = []
  for (const a of acts) {
    const single = a.action === 'enlist_officer' || a.action === 'seek_share' || (a.action === 'enlist_writer' && (a.presidencies as unknown[]).length === 1)
    if (single) for (const i of where) out.push({ ...a, fromPrize: i })
    else out.push(a)
  }
  return out
}

const module: PhaseModule = {
  phase: 'family',
  advance(g) {
    const s = g.s
    if (s.step === 'start') {
      const first = s.chairman ?? s.formerChairman ?? s.parliament.pm
      g.step('turn', { order: g.clockwise(first), idx: 0, stage: 'main', chosen: null, bonusUsed: {} } satisfies FamilyCtx)
      return
    }
    if (s.step === 'turn') {
      const c = ctx(g)
      if (c.idx >= c.order.length) {
        g.step('shares')
        return
      }
      const p = c.order[c.idx]!
      if (s.players[p]!.isCrown) return crownFamilyAdvance(g, p) // Crown Handbook p2: the Crown's family turn follows the climate chart
      if (c.stage === 'main') {
        if (enumerate(g, p, null, false).length === 0) {
          s.players[p]!.opportunity = null
          g.log(`Player ${p} cannot take a family action`)
          c.idx++
          return
        }
        g.pend('family_action', p, `Player ${p}: choose your family action`, { stage: 'main' })
        return
      }
      if (c.stage === 'repeat') {
        if (c.chosen && enumerate(g, p, c.chosen, false).length > 0) {
          g.pend('family_action', p, `Player ${p}: your marker was already there — take ${c.chosen} again`, { stage: 'repeat', action: c.chosen })
          return
        }
        c.stage = 'extra'
        return
      }
      // extra
      const extra = currentExtraAction(s)
      const tenure = extra?.law === 'law_tenure_limits' && c.chosen === 'enlist_writer'
      if (extra && !tenure && enumerate(g, p, extra.action, true).length > 0) {
        g.pend('family_action', p, `Player ${p}: optional extra action (${extra.action}) from ${extra.law}`, { stage: 'extra', action: extra.action, optional: true })
        return
      }
      c.idx++
      c.stage = 'main'
      c.chosen = null
      return
    }
    if (s.step === 'shares') {
      // New Company shares: one per point of Company Debt, rightmost Stock Exchange piece first.
      const co = s.company
      while (co.debt > 0) {
        let i = s.stock.length - 1
        while (i >= 0 && s.stock[i] === null) i--
        if (i < 0) break
        const owner = s.stock[i]!
        s.stock[i] = null
        s.court.push(owner)
        s.immatureShares.push(owner)
        co.debt -= 1
        g.log(`Player ${owner} gains a Company share (Debt → ${co.debt})`)
      }
      if (co.debt === 0) {
        const pieces = s.stock.filter((x) => x !== null)
        s.stock = [...Array(s.stock.length - pieces.length).fill(null), ...pieces]
      }
      finishPhase(g)
      return
    }
    throw new Error('family: bad step ' + s.step)
  },
  handlers: {
    family_action: {
      options(g, p) {
        const c = ctx(g)
        const who = p.player!
        const stage = (p.data as { stage: string }).stage
        if (stage === 'crown') return crownFamilyOptions(g, who, p.data)
        const only = stage === 'main' ? null : ((p.data as { action: FamilyAction }).action ?? null)
        const out = enumerate(g, who, only, stage === 'extra')
        if (stage === 'extra') out.push({ type: 'pass', player: who })
        void c
        return out
      },
      apply(g, p, a) {
        const c = ctx(g)
        const who = p.player!
        const stage = (p.data as { stage: string }).stage
        if (stage === 'crown') return crownFamilyApply(g, who, a, p.data)
        if (a.type === 'pass') {
          assert(stage === 'extra', 'you must take your action')
          c.idx++
          c.stage = 'main'
          c.chosen = null
          return
        }
        assert(a.type === 'family_action', 'expected family_action')
        const forced = (p.data as { action?: FamilyAction }).action
        if (forced) assert(a.action === forced, `this step requires ${forced}`)
        const before = s0(g, who).opportunity
        execute(g, who, a, stage === 'extra')
        if (stage === 'main') {
          const pl = s0(g, who)
          if (!pl.opportunityRemoved) pl.opportunity = a.action as FamilyAction
          c.chosen = a.action as FamilyAction
          c.stage = before === a.action && !pl.opportunityRemoved ? 'repeat' : 'extra'
        } else if (stage === 'repeat') {
          c.stage = 'extra'
        } else {
          c.idx++
          c.stage = 'main'
          c.chosen = null
        }
      },
    },
  },
}
const s0 = (g: Game, p: PlayerId) => g.s.players[p]!

export default module
