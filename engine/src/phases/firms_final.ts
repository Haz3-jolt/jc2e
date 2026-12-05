// Special Retirement (London Season & Final Scoring, rules p37) and Firms in Final Scoring.
import { PRIZES } from '../data/index.js'
import { Game, assert, illegal } from '../game.js'
import { addVp, canPay, supply } from '../mech/basic.js'
import type { PendingHandler } from '../protocol.js'
import type { Action, GameState, PlayerId } from '../types.js'
import { allFirms, fx, sharesIn } from './firms_core.js'
import { allowedPrizes } from './hooks.js'
import { discountedCost } from './london.js'
import { flowFields, playerAnchor, playerName, pound } from './beats_econ.js'

interface Sr {
  mode: 'london' | 'final'
  order: PlayerId[]
  idx: number
}

/** Highest dividend total recorded by a firm in which `p` owns a share (disreputable firms — null or 0 — do not count). */
export function specialRetirementCap(s: GameState, p: PlayerId): number {
  let cap = 0
  for (const f of allFirms(s)) if (sharesIn(f, p) > 0 && f.dividend !== null && f.dividend > cap) cap = f.dividend
  return cap
}
export function specialRetirementOptions(g: Game, p: PlayerId): Action[] {
  const s = g.s
  const cap = specialRetirementCap(s, p)
  const out: Action[] = []
  if (cap <= 0 || supply(s, p) < 1) return out
  const allowed = allowedPrizes(g, p)
  for (const prize of PRIZES) {
    if (!allowed.includes(prize.index)) continue
    for (const useDiscounts of [true, false]) {
      const { cost } = discountedCost(s, p, prize.cost, useDiscounts)
      if (cost <= cap && canPay(g, p, cost)) out.push({ type: 'special_retire', player: p, prize: prize.index, useDiscounts })
    }
  }
  return out
}
/** Run the special retirement step for `order`. Returns true when finished; may pend 'firms_special_retire' (called again after answers). */
export function specialRetirementAdvance(g: Game, mode: 'london' | 'final', order: PlayerId[]): boolean {
  const x = fx(g.s)
  if (!x.sr) x.sr = { mode, order, idx: 0 } satisfies Sr
  const sr = x.sr as Sr
  while (sr.idx < sr.order.length) {
    const p = sr.order[sr.idx]!
    const opts = specialRetirementOptions(g, p)
    if (opts.length === 0) {
      sr.idx++
      continue
    }
    g.pend('firms_special_retire', p, `Player ${p}: take your special retirement (up to £${specialRetirementCap(g.s, p)}) or decline`, { cap: specialRetirementCap(g.s, p), mode: sr.mode })
    return false
  }
  delete x.sr
  return true
}

// ───────────────────────────── Final Scoring ─────────────────────────────
/**
 * Final Scoring, special retirement part (rules p37): after firm shares / Debtor's Prison were scored (done by the econ module in final.ts,
 * which also honours "Industry's Greed Condemned!"), each eligible shareholder may take one special retirement (no cards are taken).
 * Returns true when finished; may pend and return false (called again after each answer).
 */
export function runFirmFinalScoring(g: Game): boolean {
  const s = g.s
  const x = fx(s)
  if (x.final?.done) return true
  if (!x.final) {
    x.final = { done: false }
    for (const p of g.players) p.discountUsed = {}
  }
  if (!specialRetirementAdvance(g, 'final', g.clockwise(s.parliament.pm))) return false
  x.final.done = true
  return true
}

export const firmsFinalHandlers: Record<string, PendingHandler> = {
  firms_special_retire: {
    options(g, p) {
      return [{ type: 'skip_special_retirement', player: p.player! }, ...specialRetirementOptions(g, p.player!)]
    },
    apply(g, p, a) {
      const s = g.s
      const who = p.player!
      const sr = fx(s).sr as Sr
      assert(sr && sr.order[sr.idx] === who, 'not your special retirement')
      if (a.type === 'skip_special_retirement') {
        sr.idx++
        return
      }
      assert(a.type === 'special_retire', 'expected special_retire')
      const prizeIdx = Number(a.prize)
      const prize = PRIZES[prizeIdx]
      if (!prize) illegal('no such prize')
      assert(supply(s, who) >= 1, 'the special retirement needs a piece from your supply')
      assert(allowedPrizes(g, who).includes(prizeIdx), 'a spouse forbids that prize')
      const cap = specialRetirementCap(s, who)
      const { cost, used } = discountedCost(s, who, prize.cost, a.useDiscounts !== false)
      assert(cost <= cap, `the special retirement may cost at most £${cap}`)
      assert(canPay(g, who, cost), 'cannot afford that prize')
      s.players[who]!.cash -= cost
      for (const id of used) s.players[who]!.discountUsed[id] = true
      s.prizes[prizeIdx]!.push(who)
      addVp(g, who, prize.vp)
      if (sr.mode === 'london') {
        const c = s.ctx as { spent?: Record<number, number>; retired?: Record<number, number> }
        if (c.spent && c.retired) {
          c.spent[who] = (c.spent[who] ?? 0) + cost
          c.retired[who] = (c.retired[who] ?? 0) + 1
        }
      }
      g.log(`Player ${who} takes a special retirement to prize ${prizeIdx + 1} (£${cost}, +${prize.vp} VP)`, { who, prize: prizeIdx, cost })
      if (g.beatsOn)
        g.beat(
          'retire',
          { player: who, prize: prizeIdx, cost, paid: cost, vp: prize.vp, discountsUsed: used, special: true, ...flowFields(cost > 0 ? [{ from: playerAnchor(who), to: 'bank', amount: cost, reason: `special retirement to prize ${prizeIdx + 1}` }] : []) },
          `${playerName(s, who)} takes a special retirement to prize ${prizeIdx + 1} for ${pound(cost)}${used.length ? ' (after a discount)' : ''}, earning ${prize.vp} VP.`,
        )
      sr.idx++
    },
  },
}
