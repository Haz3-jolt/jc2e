// Final Scoring (rules p9, p37): firms, Power Award, Court & Workshops, Final Retirement / Company Failure card, ranking.
import { FAILURE_CARDS, OFFICE_DEFS, PRIZES, POWER_AWARD } from '../data/index.js'
import { assert, illegal } from '../game.js'
import type { Game } from '../game.js'
import { addVp, canPay, officeName, sharesOf, vacate } from '../mech/basic.js'
import { windowsWithPrizes, enterprisesOf, powerOf } from '../mech/scoring.js'
import type { PhaseModule } from '../protocol.js'
import type { Action, GameState, OfficeId, PlayerId } from '../types.js'
import { PRESIDENCIES } from '../types.js'
import { soloFailureAdjust, soloPowerAward } from '../crown/late_hooks.js'
import { runFirmFinalScoring } from './contracts.js'
import { firmVpPerShare } from './econ_firm.js'
import { finishPhase } from './flow.js'
import { allowedPrizes } from './hooks.js'
import { discountedCost, pensionersOf } from './london.js'
import { flowFields, playerAnchor, playerName, pound } from './beats_econ.js'

interface FinalCtx {
  /** id of the Company failure card drawn (null if the Company survived) */
  card: string | null
  order: PlayerId[]
  idx: number
}
const ctx = (g: Game) => g.s.ctx as unknown as FinalCtx

export const windowsOf = windowsWithPrizes

/** Power Award (rules p9 step 1). Returns the VP awarded per player. */
export function powerAward(s: GameState, finalTurn: number): Map<PlayerId, number> {
  const award = POWER_AWARD(finalTurn)
  const out = new Map<PlayerId, number>()
  const power = s.players.map((p) => ({ id: p.id, v: powerOf(s, p.id) }))
  const levels = [...new Set(power.map((x) => x.v))].sort((a, b) => b - a)
  const top = power.filter((x) => x.v === levels[0])
  if (top.length > 1) {
    for (const x of top) out.set(x.id, award.second)
    return soloPowerAward(s, out, top.map((x) => x.id))
  }
  out.set(top[0]!.id, award.first)
  if (levels.length > 1) {
    const second = power.filter((x) => x.v === levels[1])
    if (second.length === 1) out.set(second[0]!.id, award.second)
  }
  return soloPowerAward(s, out, top.map((x) => x.id)) // [SOLO] only first place scores (Crown Handbook p15)
}

function firmScoring(g: Game): void {
  const s = g.s
  const pts: Record<number, number> = {}
  for (const pl of s.players) {
    if (!pl.firm) continue
    const per = firmVpPerShare(pl.firm)
    for (const owner of pl.firm.shares) pts[owner] = (pts[owner] ?? 0) + per
  }
  for (const owner of s.debtorsPrison) pts[owner] = (pts[owner] ?? 0) - 1
  for (const p of s.players) {
    const v = Math.floor(pts[p.id] ?? 0)
    if (pts[p.id] !== undefined) {
      addVp(g, p.id, v)
      g.log(`Firms: player ${p.id} ${v >= 0 ? 'scores' : 'loses'} ${Math.abs(v)} VP from firm shares and Debtor's Prison`)
    }
  }
}

function attrition(g: Game): void {
  const s = g.s
  for (const p of g.players) {
    const offices = (Object.keys(s.offices) as OfficeId[]).filter((o) => s.offices[o].holder === p.id)
    for (const o of offices) {
      const roll = g.d6()
      const total = roll + s.offices[o].fatigue + OFFICE_DEFS[o].attrition
      if (total >= 5) {
        g.log(`Final attrition: ${officeName(o)} rolled ${roll}, total ${total}: retires`)
        vacate(g, o, 'pensioner')
      } else g.log(`Final attrition: ${officeName(o)} rolled ${roll}, total ${total}: stays`)
    }
  }
}

export function applyFailureCard(g: Game, id: string): void {
  const s = g.s
  const card = FAILURE_CARDS.find((c) => c.id === id)!
  g.log(`Company failure card: ${card.name} ${card.text}`)
  const lose = (p: PlayerId, n: number, why: string) => {
    if (n === 0) return
    addVp(g, p, -n)
    g.log(`Player ${p} loses ${n} VP (${why})`)
  }
  switch (id) {
    case 'careless_shipbuilders_indicted':
      for (const p of s.players) lose(p.id, enterprisesOf(s, p.id).filter((e) => e.kind === 'shipyard').length, 'shipyards')
      break
    case 'industrys_greed_condemned':
      break // handled in steps 0 and 2
    case 'parliament_exposed':
      for (const p of s.players) lose(p.id, p.lawTokens, 'passed law tokens')
      lose(s.parliament.pm, 2, 'Prime Minister')
      break
    case 'military_rebuked':
      for (const p of s.players) {
        let n = p.trophies
        for (const a of PRESIDENCIES) {
          if (s.armies[a].commander === p.id) n++
          n += s.armies[a].pieces.filter((pc) => pc.kind === 'officer' && pc.owner === p.id).length
        }
        lose(p.id, Math.floor(n / 2), 'officers, Commanders and trophies')
      }
      break
    case 'british_despots_of_india':
      for (const p of s.players) {
        let n = 0
        for (const [o, off] of Object.entries(s.offices)) {
          if (off.holder !== p.id) continue
          if (o === 'governor_general') n += 4
          else if (o.startsWith('governor_')) n += 2
        }
        const mine = (l: unknown) => ((l ?? []) as { turn: number; player: number }[]).filter((x) => x.player === p.id && x.turn === s.turn).length
        // events records removals in ext.events.lostGovernors; noteGovernorLost() records in ext.econ (never both for one loss)
        const lost = Math.max(mine(s.ext.econ?.governorsLost), mine((s.ext.events as { lostGovernors?: unknown } | undefined)?.lostGovernors))
        lose(p.id, n + 2 * lost, 'Governors')
      }
      break
  }
}

function rank(g: Game): void {
  const s = g.s
  const n = g.n()
  const seat = (p: PlayerId) => (p - s.parliament.pm + n) % n
  const order = [...s.players].sort((a, b) => b.vp - a.vp || windowsOf(s, b.id) - windowsOf(s, a.id) || seat(a.id) - seat(b.id))
  s.winner = [order[0]!.id]
  g.log(`Final scores: ${order.map((p) => `P${p.id} ${p.vp} VP`).join(', ')}. Winner: player ${order[0]!.id}`)
}

const module: PhaseModule = {
  phase: 'final',
  advance(g) {
    const s = g.s
    const c = s.company
    switch (s.step) {
      case 'start': {
        for (const p of g.players) p.discountUsed = {}
        let card: string | null = null
        if (s.companyFailed) {
          const deck = FAILURE_CARDS.map((f) => f.id)
          card = g.takeRandom(deck) ?? null
        }
        const first = s.chairman ?? s.formerChairman ?? s.parliament.pm
        g.log(s.companyFailed ? 'FINAL SCORING: the Company has failed' : 'FINAL SCORING: the Company survived')
        g.step('firms', { card, order: g.clockwise(first), idx: 0 } satisfies FinalCtx)
        return
      }
      case 'firms': {
        if (c.deregulated && ctx(g).card !== 'industrys_greed_condemned') firmScoring(g)
        g.step('firm_retire')
        return
      }
      case 'firm_retire': {
        if (!runFirmFinalScoring(g)) return
        g.step('power')
        return
      }
      case 'power': {
        const awards = powerAward(s, s.turn)
        for (const [p, vp] of awards) {
          addVp(g, p, vp)
          g.log(`Power Award: player ${p} (power ${powerOf(s, p)}) gains ${vp} VP`)
        }
        g.step('court')
        return
      }
      case 'court': {
        const card = ctx(g).card
        const val = s.companyFailed && card !== 'court_of_directors_blameless' ? -c.shareValue : c.shareValue
        for (const p of s.players) {
          const k = sharesOf(s, p.id)
          if (k > 0) addVp(g, p.id, k * val)
          if (s.companyFailed && card !== 'industrys_greed_condemned') {
            const w = enterprisesOf(s, p.id).filter((e) => e.kind === 'workshop' && !e.invested).length
            if (w > 0) addVp(g, p.id, w)
          }
        }
        g.log(`Company shares count ${val} VP each${s.companyFailed ? '; workshops score 1 VP each' : ''}`)
        g.step(s.companyFailed ? 'failure' : 'attrition')
        return
      }
      case 'attrition': {
        attrition(g)
        g.step('retire')
        return
      }
      case 'retire': {
        const f = ctx(g)
        while (f.idx < f.order.length) {
          const p = f.order[f.idx]!
          if (pensionersOf(s, p) > 0) {
            g.pend('econ_retire', p, `Player ${p}: final retirement of pensioners to prizes`, { pensioners: pensionersOf(s, p) })
            return
          }
          f.idx++
        }
        s.pensioners = []
        g.step('rank')
        return
      }
      case 'failure': {
        const card = ctx(g).card!
        if (card === 'court_of_directors_blameless') {
          g.log('Court of Directors Blameless!: shares were valued as if the Company had succeeded')
        } else applyFailureCard(g, card)
        g.step('rank')
        return
      }
      case 'rank': {
        soloFailureAdjust(g) // [SOLO] Company failure: the soloist adjusts their own VP (Crown Handbook p15)
        rank(g)
        finishPhase(g)
        return
      }
      default:
        throw new Error('final: bad step ' + s.step)
    }
  },
  handlers: {
    econ_retire: {
      options(g, p) {
        const s = g.s
        const who = p.player!
        const out: Action[] = [{ type: 'skip_retirement', player: who }]
        const allowed = allowedPrizes(g, who)
        for (const prize of PRIZES) {
          if (!allowed.includes(prize.index)) continue
          for (const useDiscounts of [true, false]) {
            const { cost } = discountedCost(s, who, prize.cost, useDiscounts)
            if (canPay(g, who, cost)) out.push({ type: 'retire', player: who, prize: prize.index, useDiscounts })
          }
        }
        return out
      },
      apply(g, p, a) {
        const s = g.s
        const who = p.player!
        if (a.type === 'skip_retirement') {
          ctx(g).idx++
          return
        }
        assert(a.type === 'retire', 'expected retire or skip_retirement')
        const prizeIdx = Number(a.prize)
        const prize = PRIZES[prizeIdx]
        if (!prize) illegal('no such prize')
        assert(allowedPrizes(g, who).includes(prizeIdx), 'a spouse forbids that prize')
        const { cost, used } = discountedCost(s, who, prize.cost, a.useDiscounts !== false)
        assert(canPay(g, who, cost), 'cannot afford that prize')
        const k = s.pensioners.indexOf(who)
        assert(k >= 0, 'no pensioner to retire')
        s.players[who]!.cash -= cost
        for (const id of used) s.players[who]!.discountUsed[id] = true
        s.pensioners.splice(k, 1)
        s.prizes[prizeIdx]!.push(who)
        addVp(g, who, prize.vp)
        g.log(`Final retirement: player ${who} retires to prize ${prizeIdx + 1} (£${cost}, +${prize.vp} VP)`)
        if (g.beatsOn)
          g.beat(
            'retire',
            { player: who, prize: prizeIdx, cost, paid: cost, vp: prize.vp, discountsUsed: used, final: true, ...flowFields(cost > 0 ? [{ from: playerAnchor(who), to: 'bank', amount: cost, reason: `final retirement to prize ${prizeIdx + 1}` }] : []) },
            `${playerName(s, who)} retires a pensioner to prize ${prizeIdx + 1} for ${pound(cost)}${used.length ? ' (after a discount)' : ''}, earning ${prize.vp} VP.`,
          )
      },
    },
  },
}
export default module
