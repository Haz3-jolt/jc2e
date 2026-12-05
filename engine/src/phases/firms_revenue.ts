// Firm expenses, emergency measures, dissolution and dividends at the start of Revenue (rules p41-42).
import { PRIZES } from '../data/index.js'
import { Game, assert, illegal } from '../game.js'
import { windowsWithPrizes } from '../mech/scoring.js'
import { crownFirmDividendReward } from '../crown/late_hooks.js'
import type { PendingHandler } from '../protocol.js'
import type { Action, FirmState, GameState, PlayerId } from '../types.js'
import {
  MAX_FIRM_SHARES,
  allFirms,
  consentAdvance,
  consentersFor,
  defaultDrops,
  dissolveFirm,
  executeMerge,
  firmExpenses,
  firmOf,
  fundingProblem,
  fx,
  holdersOf,
  investInFirm,
  mergePlan,
  sharesIn,
  submitProposal,
  workshopsOf,
} from './firms_core.js'
import type { Executor } from './firms_core.js'
import { firmAnchor, flowFields, playerAnchor, playerName, plural, pound, watchMoney } from './beats_econ.js'

interface Rev {
  order: PlayerId[]
  idx: number
  stage: 'expenses' | 'dividend' | 'sweep'
  /** cash raised by emergency investments this firm turn (leftover is lost) */
  emCash: number
  emInv: number
  tries: number
  paid: Record<number, boolean>
}
const MAX_CONSENT_TRIES = 3
const rev = (g: Game): Rev => fx(g.s).rev as Rev

const windowsOf = windowsWithPrizes
/** Revenue order: firms that traded by initiative (lowest first), then all others; ties by manager's windows (more first), then clockwise from the PM. */
export function firmRevenueOrder(s: GameState): PlayerId[] {
  const n = s.players.length
  const seat = (p: PlayerId) => (p - s.parliament.pm + n) % n
  const firms = allFirms(s)
  const cmp = (a: FirmState, b: FirmState) => windowsOf(s, b.manager) - windowsOf(s, a.manager) || seat(a.manager) - seat(b.manager)
  const traded = firms.filter((f) => f.tradeInitiative !== null).sort((a, b) => a.tradeInitiative! - b.tradeInitiative! || cmp(a, b))
  const others = firms.filter((f) => f.tradeInitiative === null).sort(cmp)
  return [...traded, ...others].map((f) => f.manager)
}

/** Pay `amount` from emergency cash first, then London, then India (keeping India cash for dividends). */
function payFrom(f: FirmState, amount: number, emCash: number): number {
  let left = amount
  const useEm = Math.min(emCash, left)
  left -= useEm
  const useL = Math.min(f.london, left)
  f.london -= useL
  left -= useL
  const useI = Math.min(f.india, left)
  f.india -= useI
  left -= useI
  assert(left === 0, 'firm cannot pay')
  return emCash - useEm
}

// ───────────────────────────── executors ─────────────────────────────
function applyEmergencyValueDrop(g: Game, f: FirmState, r: Rev): void {
  if (r.emInv > 0) {
    f.valueIndex = Math.max(0, f.valueIndex - r.emInv)
    g.log(`Firm of player ${f.manager}: Value lowered by ${r.emInv} for emergency investments`)
  }
  if (r.emCash > 0) g.log(`£${r.emCash} of emergency cash left over is lost`)
  r.emCash = 0
  r.emInv = 0
}
export function validateRevAction(g: Game, a: Action): string | null {
  const s = g.s
  const r = rev(g)
  const m = r.order[r.idx]
  if (m === undefined) return 'no firm is being processed'
  const f = firmOf(s, m)
  if (!f) return 'no such firm'
  switch (a.type) {
    case 'emergency_invest': {
      if (a.manager !== m) return 'wrong firm'
      const inv = Number(a.investor)
      if (!s.players[inv]) return 'no such investor'
      return fundingProblem(s, inv, a.via, a.workshop, f.shares.length < MAX_FIRM_SHARES)
    }
    case 'emergency_merge': {
      const q = Number(a.partner)
      if (q === m) return 'cannot merge with yourself'
      const p = firmOf(s, q)
      if (!p) return 'no such partner firm'
      const expP = firmExpenses(s, p).total
      const expD = firmExpenses(s, f).total
      const payP = r.paid[q] ? 0 : expP
      if (!r.paid[q] && p.london + p.india < expP) return 'the partner cannot pay its own expenses'
      if (p.london + p.india + f.london + f.india + r.emCash < payP + expD) return 'the merged firm still could not pay'
      const plan = mergePlan(s, { type: 'merge', player: m, firms: [m, q], primary: a.primary, drops: a.drops })
      return typeof plan === 'string' ? plan : null
    }
    case 'dissolve_firm':
      return null
    case 'dividend': {
      if (a.manager !== m) return 'wrong firm'
      if (r.stage !== 'dividend') return 'not the dividend step'
      const count = Number(a.count)
      if (!Number.isInteger(count) || count < 0) return 'bad dividend count'
      const forgo = (a.forgo ?? {}) as Record<string, number>
      let cost = count * (f.shares.length + 1)
      for (const [k, v] of Object.entries(forgo)) {
        if (!Number.isInteger(v) || v < 0) return 'bad forgo amount'
        if (v > count * sharesIn(f, Number(k))) return 'cannot forgo more payments than shares×dividends'
        cost -= v
      }
      if (cost > f.india) return 'not enough cash in the India treasury'
      return null
    }
  }
  return 'unknown action'
}
export const executeRevAction: Executor = (g, a) =>
  watchMoney(g, 'firm_emergency', a.type === 'emergency_invest' ? 'Emergency investment in a firm' : a.type === 'emergency_merge' ? 'Emergency merger of two firms' : a.type === 'dissolve_firm' ? 'A firm is dissolved' : 'Firm', () => executeRevActionInner(g, a), typeof a.player === 'number' ? a.player : null)
const executeRevActionInner: Executor = (g, a) => {
  const s = g.s
  const r = rev(g)
  const err = validateRevAction(g, a)
  assert(!err, err ?? '')
  const m = r.order[r.idx]!
  const f = firmOf(s, m)!
  switch (a.type) {
    case 'emergency_invest': {
      investInFirm(g, Number(a.investor), m, a.via, a.workshop, true)
      r.emCash += 5
      r.emInv += 1
      return
    }
    case 'dissolve_firm': {
      dissolveFirm(g, m, 'cannot pay expenses')
      r.emCash = 0
      r.emInv = 0
      nextFirm(r)
      return
    }
    case 'emergency_merge': {
      const q = Number(a.partner)
      const p = firmOf(s, q)!
      const expD = firmExpenses(s, f).total
      if (!r.paid[q]) {
        const expP = firmExpenses(s, p).total
        payFrom(p, expP, 0)
        r.paid[q] = true
        g.log(`Firm of player ${q} pays its expenses (£${expP}) ahead of an emergency merger`)
      }
      const plan = mergePlan(s, { type: 'merge', player: m, firms: [m, q], primary: a.primary, drops: a.drops }) as Exclude<ReturnType<typeof mergePlan>, string>
      executeMerge(g, plan)
      const surv = firmOf(s, plan.primary)!
      r.emCash = payFrom(surv, expD, r.emCash)
      applyEmergencyValueDrop(g, surv, r)
      g.log(`The merged firm pays the outstanding expenses (£${expD}) of the firm of player ${m}`)
      r.paid[plan.primary] = true
      const oldOrder = r.order
      const keepBefore = oldOrder.slice(0, r.idx).filter((x) => !plan.secondary.includes(x)).length
      r.order = oldOrder.filter((x) => !plan.secondary.includes(x))
      if (plan.primary === m) {
        r.idx = keepBefore
        r.stage = 'dividend'
      } else {
        // the processed firm merged away: the next firm now occupies this slot
        r.idx = keepBefore
        r.stage = 'expenses'
        r.tries = 0
      }
      return
    }
    case 'dividend': {
      const count = Number(a.count)
      const forgo = (a.forgo ?? {}) as Record<string, number>
      let cost = count * (f.shares.length + 1)
      const pay = new Map<number, number>()
      for (const o of f.shares) pay.set(o, (pay.get(o) ?? 0) + count)
      pay.set(f.manager, (pay.get(f.manager) ?? 0) + count)
      for (const [k, v] of Object.entries(forgo)) {
        pay.set(Number(k), (pay.get(Number(k)) ?? 0) - v)
        cost -= v
      }
      f.india -= cost
      for (const [pl, amt] of pay) if (amt > 0) s.players[pl]!.cash += amt
      f.dividend = cost
      g.log(`Firm of player ${m} pays ${count} dividend(s): £${cost} in total`)
      if (g.beatsOn) {
        const payouts = [...pay].filter(([, amt]) => amt > 0).map(([player, amount]) => ({ player, shares: f.shares.filter((x) => x === player).length + (player === m ? 1 : 0), amount }))
        g.beat(
          'dividend',
          {
            firm: m,
            count,
            perShare: 1,
            cost,
            total: cost,
            payouts,
            enthusiasm: false,
            ...flowFields(payouts.map((x) => ({ from: firmAnchor(m), to: playerAnchor(x.player), amount: x.amount, reason: 'firm dividend' }))),
          },
          `${playerName(s, m)}'s firm pays ${plural(count, 'dividend')} from its India treasury: ${pound(cost)} in total (${payouts.map((x) => `${playerName(s, x.player)} ${pound(x.amount)}`).join(', ')}).`,
          m,
        )
      }
      crownFirmDividendReward(g, f, count, forgo) // Crown favor +X (Crown Handbook p14)
      r.stage = 'sweep'
      return
    }
  }
}
function nextFirm(r: Rev): void {
  r.idx++
  r.stage = 'expenses'
  r.emCash = 0
  r.emInv = 0
  r.tries = 0
}

// ───────────────────────────── main driver ─────────────────────────────
/** Called by Revenue before anything else. Returns true when all firms have paid expenses/dividends. */
export function firmRevenueRun(g: Game): boolean {
  const s = g.s
  const x = fx(s)
  if (x.revDoneTurn === s.turn) return true
  const firmsExist = allFirms(s).length > 0
  if (!x.rev) {
    if (!firmsExist) {
      x.revDoneTurn = s.turn
      return true
    }
    for (const f of allFirms(s)) x.revealed[f.manager] = true // all strategies are face up by Revenue (Hobnob firms never bid)
    x.rev = { order: firmRevenueOrder(s), idx: 0, stage: 'expenses', emCash: 0, emInv: 0, tries: 0, paid: {} } satisfies Rev
  }
  for (let guard = 0; guard < 1000; guard++) {
    // only REFUSED proposals count towards the cap (MAX_CONSENT_TRIES): a proposal that went through gives its attempt back (a firm needing two investors must not run out of tries)
    if (consentAdvance(g, 'rev', (g2, a2) => { const r2 = rev(g2); if (r2.tries > 0) r2.tries--; executeRevAction(g2, a2) })) return false
    const r = rev(g)
    if (r.idx >= r.order.length) {
      for (const f of allFirms(s)) f.tradeInitiative = null
      delete x.rev
      x.revDoneTurn = s.turn
      return true
    }
    const m = r.order[r.idx]!
    const f = firmOf(s, m)
    if (!f) {
      nextFirm(r)
      continue
    }
    if (r.stage === 'expenses') {
      if (!r.paid[m]) {
        const e = firmExpenses(s, f)
        if (f.london + f.india + r.emCash >= e.total) {
          const treasuryBefore = f.london + f.india
          r.emCash = payFrom(f, e.total, r.emCash)
          g.log(`Firm of player ${m} pays expenses £${e.total} (${e.ships} ships + ${e.shares} shares/value)`)
          applyEmergencyValueDrop(g, f, r)
          if (g.beatsOn && e.total > 0) {
            const fromTreasury = treasuryBefore - (f.london + f.india)
            g.beat(
              'expense',
              {
                category: 'other',
                label: 'Firm expenses',
                firm: m,
                count: e.total,
                each: 1,
                amount: e.total,
                balanceBefore: treasuryBefore,
                balanceAfter: f.london + f.india,
                shortfall: 0,
                ships: e.ships,
                shares: e.shares,
                emergencyCash: e.total - fromTreasury,
                ...flowFields(fromTreasury > 0 ? [{ from: firmAnchor(m), to: 'bank', amount: fromTreasury, reason: 'firm expenses' }] : []),
              },
              `${playerName(s, m)}'s firm pays its expenses of ${pound(e.total)}: ${plural(e.ships, 'ship')} at £1 and ${pound(e.shares)} for its shares and value.`,
              m,
            )
          }
          r.paid[m] = true
        } else {
          g.pend('firms_emergency', m, `Player ${m}: your firm cannot pay £${e.total} in expenses (has £${f.london + f.india + r.emCash}) — take emergency investments, merge, or dissolve`, {
            expenses: e.total,
            available: f.london + f.india + r.emCash,
          })
          return false
        }
      }
      r.stage = 'dividend'
      continue
    }
    if (r.stage === 'dividend') {
      const sails = f.strategy?.kind === 'sail'
      if (sails && f.india > 0) {
        g.pend('firms_dividend', m, `Player ${m}: pay dividends from the India treasury (£${f.india})?`, { india: f.india, shares: f.shares.length })
        return false
      }
      if (sails) f.dividend = 0
      r.stage = 'sweep'
      continue
    }
    // sweep: remaining India treasury moves to London
    f.london += f.india
    f.india = 0
    nextFirm(r)
  }
  throw new Error('firm revenue loop did not settle')
}

// ───────────────────────────── options ─────────────────────────────
export function dividendOptions(g: Game, m: PlayerId, allowForgo: boolean): Action[] {
  const f = firmOf(g.s, m)!
  const per = f.shares.length + 1
  const out: Action[] = [{ type: 'dividend', player: m, manager: m, count: 0, forgo: {} }]
  const maxC = Math.floor(f.india / per)
  const counts = new Set<number>()
  for (let c = 1; c <= Math.min(maxC, 6); c++) counts.add(c)
  if (maxC > 0) counts.add(maxC)
  for (const c of [...counts].sort((a, b) => a - b)) out.push({ type: 'dividend', player: m, manager: m, count: c, forgo: {} })
  {
    // pay out the treasury exactly: one more dividend than affordable, with shareholders forgoing the excess
    const c = Math.ceil(f.india / per)
    let excess = c * per - f.india
    if (excess > 0 && c > 0) {
      const forgo: Record<number, number> = {}
      // other shareholders forgo first (they must consent); the manager may also forgo their own shares, which needs nobody's consent (p42: "any shareholder")
      for (const h of [...(allowForgo ? holdersOf(f).filter((x) => x !== m) : []), ...holdersOf(f).filter((x) => x === m)]) {
        if (excess <= 0) continue
        const take = Math.min(excess, c * sharesIn(f, h))
        if (take > 0) {
          forgo[h] = take
          excess -= take
        }
      }
      if (excess <= 0) out.push({ type: 'dividend', player: m, manager: m, count: c, forgo })
    }
  }
  return out
}
export function emergencyOptions(g: Game, m: PlayerId, allowConsent: boolean): Action[] {
  const s = g.s
  const r = rev(g)
  const f = firmOf(s, m)!
  const out: Action[] = [{ type: 'dissolve_firm', player: m }]
  const push = (a: Action) => {
    if (!validateRevAction(g, a)) out.push(a)
  }
  for (const p of s.players) {
    if (p.id !== m && !allowConsent) continue
    if (!fundingProblem(s, p.id, 'share', undefined, f.shares.length < MAX_FIRM_SHARES)) push({ type: 'emergency_invest', player: m, manager: m, investor: p.id, via: 'share' })
    if (!fundingProblem(s, p.id, 'workshop', undefined, f.shares.length < MAX_FIRM_SHARES))
      push({ type: 'emergency_invest', player: m, manager: m, investor: p.id, via: 'workshop', workshop: workshopsOf(s, p.id)[0]!.id })
  }
  if (allowConsent) {
    for (const o of allFirms(s)) {
      if (o.manager === m) continue
      const best = Math.max(f.valueIndex, o.valueIndex)
      const mgrs = [m, o.manager]
      for (const primary of mgrs.filter((x) => firmOf(s, x)!.valueIndex === best))
        push({ type: 'emergency_merge', player: m, manager: m, partner: o.manager, primary, drops: defaultDrops(s, mgrs, primary) })
    }
  }
  void r
  return out
}

export const firmsRevenueHandlers: Record<string, PendingHandler> = {
  firms_emergency: {
    options(g, p) {
      return emergencyOptions(g, p.player!, rev(g).tries < MAX_CONSENT_TRIES)
    },
    apply(g, p, a) {
      const r = rev(g)
      assert(r.order[r.idx] === p.player, 'not your firm')
      const err = validateRevAction(g, a)
      if (err) illegal(err)
      if (a.type === 'dissolve_firm') return void executeRevAction(g, a)
      if (consentersFor(g.s, a).queue.length > 0) {
        assert(r.tries < MAX_CONSENT_TRIES, 'too many refused proposals; invest yourself or dissolve')
        r.tries++
      }
      submitProposal(g, a, 'rev', executeRevAction)
    },
  },
  firms_dividend: {
    options(g, p) {
      return dividendOptions(g, p.player!, rev(g).tries < MAX_CONSENT_TRIES)
    },
    apply(g, p, a) {
      const r = rev(g)
      assert(a.type === 'dividend', 'choose a dividend')
      assert(r.order[r.idx] === p.player, 'not your firm')
      const err = validateRevAction(g, { ...a, manager: p.player })
      if (err) illegal(err)
      const act = { ...a, manager: p.player }
      if (consentersFor(g.s, act).queue.length > 0) {
        assert(r.tries < MAX_CONSENT_TRIES, 'too many refused proposals; pay without forgone payments')
        r.tries++
      }
      submitProposal(g, act, 'rev', executeRevAction)
    },
  },
}
