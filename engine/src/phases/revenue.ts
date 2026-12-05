// VI. Revenue (rules p27; firm expenses & dividends p41-42): Expenses, Emergency Loans, Public Embarrassment,
// Check Expectations, Dividends, Public Enthusiasm.
import { DEBT, STANDING } from '../data/index.js'
import { assert } from '../game.js'
import type { Game } from '../game.js'
import { totalShares, sharesOf, gain } from '../mech/basic.js'
import { allShipsCount } from '../mech/world.js'
import type { PhaseModule } from '../protocol.js'
import { PRESIDENCIES } from '../types.js'
import type { Action, GameState } from '../types.js'
import { firmRevenueAdvance } from './contracts.js'
import { discardPassedLaw } from './parliament_util.js'
import { finishPhase } from './flow.js'
import { beatAt, flowFields, moveStanding, playerAnchor, playerName, plural, pound } from './beats_econ.js'
import { expenseBeats } from './revenue_beats.js'

const has = (s: GameState, law: string) => s.company.passedLaws.includes(law)

export interface ExpenseBreakdown {
  debt: number
  armies: number
  ships: number
  total: number
}
/** Expenses the Company owes this Revenue phase (before emergency loans; loans never add expenses this turn). */
export function companyExpenses(s: GameState): ExpenseBreakdown {
  const debt = s.company.debt * (has(s, 'law_company_aids_government') ? 2 : 1)
  const sepoy = has(s, 'law_sepoy_recruitment')
  let armies = 0
  for (const a of PRESIDENCIES) {
    for (const pc of s.armies[a].pieces) {
      if (pc.kind === 'officer') armies++
      else if (pc.kind === 'regiment' && !sepoy) armies++
    }
  }
  const ships = allShipsCount(s)
  return { debt, armies, ships, total: debt + armies + ships }
}

function takeLoans(g: Game, loans: number): void {
  const c = g.s.company
  c.debt = Math.min(DEBT.max, c.debt + loans)
  c.balance += 5 * loans
  c.emergencyLoansThisTurn += loans
  g.log(`The Company takes ${loans} emergency loan(s) (+£${5 * loans}); Debt is now ${c.debt}`)
}

/** `shortfall`: the part of the bill the Balance could not cover (narration only). `declined`: the Chairman refused to discard Royal Protection. */
function settleLoans(g: Game, loans: number, shortfall = 0, declined = false): void {
  const c = g.s.company
  const debtBefore = c.debt
  takeLoans(g, loans)
  const cash = 5 * loans
  if (g.beatsOn) {
    // the bill was paid out of the Balance in the expense beats (down to £0); now the loan money arrives
    beatAt(
      g,
      (st) => {
        st.company.balance = cash
      },
      'loan',
      {
        loans,
        cash,
        debtBefore,
        debtAfter: c.debt,
        balanceAfter: cash,
        royalProtection: declined ? 'declined' : null,
        ...flowFields([{ from: 'debt', to: 'balance', amount: cash, reason: `${plural(loans, 'emergency loan')}` }]),
      },
      `The Company cannot pay everything, so it takes ${plural(loans, 'emergency loan')}: +${pound(cash)} into the Balance, and the Debt marker moves from ${debtBefore} to ${c.debt}.${declined ? ' The Chairman kept Royal Protection.' : ''}`,
    )
  }
  // expenses were already deducted down to the shortfall; whatever is left over is wiped ("set the Company Balance to zero")
  c.balance = 0
  if (g.beatsOn) {
    const used = Math.min(shortfall, cash)
    const wasted = cash - used
    const flows = [{ from: 'balance', to: 'bank', amount: used, reason: 'the rest of the expenses' }]
    if (wasted > 0) flows.push({ from: 'balance', to: 'bank', amount: wasted, reason: 'unused loan money is lost' })
    beatAt(
      g,
      null,
      'money',
      { from: 'balance', to: 'bank', amount: cash, reason: 'rest of the expenses; the unused loan money is lost', balanceBefore: cash, balanceAfter: 0, used, wasted, flows: flows.filter((f) => f.amount > 0) },
      `The loan money pays the last ${pound(used)} of the bill${wasted > 0 ? `, and the unused ${pound(wasted)} is lost` : ''}: the Balance is set to £0.`,
    )
  }
  const drop = loans >= 3 ? 2 : 1
  const sBefore = c.standing
  moveStanding(
    g,
    -drop,
    `Public Embarrassment (${loans} emergency loans)`,
    `Public Embarrassment: ${plural(loans, 'emergency loan')} in one turn ${loans === 1 ? 'costs' : 'cost'} the Company ${drop === 2 ? 'two spaces' : 'one space'} of Standing, from ${sBefore} to ${Math.max(STANDING.failure, sBefore - drop)}.`,
  )
}

function dividendCost(s: GameState): number {
  return totalShares(s)
}
function maxDividends(s: GameState): number {
  const cost = dividendCost(s)
  if (s.chairman === null || cost <= 0) return 0
  return Math.floor(s.company.balance / cost)
}

const module: PhaseModule = {
  phase: 'revenue',
  advance(g) {
    const s = g.s
    const c = s.company
    switch (s.step) {
      case 'start': {
        if (!firmRevenueAdvance(g)) return
        g.step('laws')
        return
      }
      case 'laws': {
        if (has(s, 'law_calico_acts') && !c.deregulated) {
          const pen = Math.floor(c.balance / 7)
          if (pen > 0) {
            const balanceBefore = c.balance
            c.balance -= pen
            g.log(`Calico Acts: the Company Balance falls by £${pen}`)
            g.beat(
              'calico',
              { balanceBefore, penalty: pen, balanceAfter: c.balance, ...flowFields([{ from: 'balance', to: 'bank', amount: pen, reason: 'Calico Acts' }]) },
              `Calico Acts: cheap Indian cloth hurts the Company, so £1 per £7 of the Balance is lost: -${pound(pen)}, the Balance goes from ${pound(balanceBefore)} to ${pound(c.balance)}.`,
            )
          }
        }
        g.step('expenses')
        return
      }
      case 'expenses': {
        const e = companyExpenses(s)
        g.log(`Company expenses £${e.total} (debt ${e.debt}, armies ${e.armies}, ships ${e.ships}); Balance £${c.balance}`)
        if (c.balance >= e.total) {
          expenseBeats(g) // narration: the bill line by line (the Balance ends exactly where the deduction below puts it)
          c.balance -= e.total
          g.step('expectations')
          return
        }
        const loans = Math.ceil((e.total - c.balance) / 5)
        if (has(s, 'law_royal_protection') && s.chairman !== null) {
          if (g.beatsOn)
            g.beat(
              'note',
              { topic: 'royal_protection_offer', total: e.total, balance: c.balance, shortfall: e.total - c.balance, loans },
              `The expenses (${pound(e.total)}) are more than the Balance (${pound(c.balance)}). The Company would need ${plural(loans, 'emergency loan')}. ${playerName(s, s.chairman)}, the Chairman, may discard Royal Protection to avoid them.`,
              s.chairman,
            )
          g.pend('econ_royal_protection', s.chairman, `The Company would take ${loans} emergency loan(s). Discard Royal Protection to avoid them?`, { loans, shortfall: e.total - c.balance })
          g.step('expenses_resolved', { loans })
          return
        }
        const short = expenseBeats(g)
        settleLoans(g, loans, short)
        g.step('expectations')
        return
      }
      case 'expenses_resolved': {
        // answered pending: handler either discarded the law (balance already zeroed) or declined (loans taken)
        g.step('expectations')
        return
      }
      case 'expectations': {
        const exp = STANDING.expectations[c.standing] ?? 0
        if (c.standing > STANDING.failure && c.balance < exp) {
          g.log(`Check Expectations: Balance £${c.balance} is below £${exp}`)
          if (g.beatsOn)
            g.beat(
              'expectations',
              { balance: c.balance, expected: exp, standingBefore: c.standing, standingAfter: Math.max(STANDING.failure, c.standing - 1), met: false },
              `Check Expectations: at Standing ${c.standing} the investors expect a Balance of at least ${pound(exp)}, but it is only ${pound(c.balance)}.`,
            )
          moveStanding(g, -1, 'Company did not meet expectations', `The Company missed expectations, so its Standing falls from ${c.standing} to ${Math.max(STANDING.failure, c.standing - 1)}.`)
        } else {
          g.log(`Expectations of £${exp} met with Balance £${c.balance}`)
          if (g.beatsOn && c.standing > STANDING.failure)
            g.beat(
              'expectations',
              { balance: c.balance, expected: exp, standingBefore: c.standing, standingAfter: c.standing, met: true },
              `Check Expectations: at Standing ${c.standing} the investors expect at least ${pound(exp)}, and the Balance is ${pound(c.balance)}. Expectations are met.`,
            )
        }
        g.step('dividends')
        return
      }
      case 'dividends': {
        if (maxDividends(s) < 1) {
          g.step('done')
          return
        }
        g.pend('econ_dividends', s.chairman, `Chairman: pay dividends (£${dividendCost(s)} each)?`, { cost: dividendCost(s), max: maxDividends(s) })
        g.step('done')
        return
      }
      case 'done':
        finishPhase(g)
        return
      default:
        throw new Error('revenue: bad step ' + s.step)
    }
  },
  handlers: {
    econ_royal_protection: {
      options(_g, p) {
        return [
          { type: 'discard_royal_protection', player: p.player! },
          { type: 'take_loans', player: p.player! },
        ]
      },
      apply(g, p, a) {
        const s = g.s
        assert(a.type === 'discard_royal_protection' || a.type === 'take_loans', 'discard Royal Protection or take the loans')
        // the bill is still unpaid in the state: narrate it line by line now that the Chairman has decided
        const short = g.beatsOn ? expenseBeats(g) : 0
        if (a.type === 'discard_royal_protection') {
          const debt = s.company.debt
          assert(discardPassedLaw(g, 'law_royal_protection'), 'Royal Protection is not in effect')
          s.company.balance = 0
          g.log('The Chairman discards Royal Protection: no loans are taken and the remaining expenses are cancelled')
          g.beat(
            'loan',
            { loans: 0, cash: 0, debtBefore: debt, debtAfter: debt, balanceAfter: 0, royalProtection: 'discarded', flows: [] },
            `${playerName(s, p.player)} discards the Royal Protection law: no emergency loans are taken and the unpaid ${pound(short)} of the bill is cancelled.`,
            p.player,
          )
        } else {
          settleLoans(g, Number((s.ctx as { loans: number }).loans), short, true)
        }
      },
    },
    econ_dividends: {
      options(g, p) {
        const max = maxDividends(g.s)
        const out: Action[] = []
        const counts = new Set<number>()
        if (max <= 30) for (let i = 0; i <= max; i++) counts.add(i)
        else {
          for (const i of [0, 1, 2, 3, Math.floor(max / 2), max - 1, max]) counts.add(i)
        }
        for (const n of [...counts].sort((x, y) => x - y)) out.push({ type: 'pay_dividends', player: p.player!, count: n })
        return out
      },
      apply(g, _p, a) {
        const s = g.s
        assert(a.type === 'pay_dividends', 'pay_dividends expected')
        const n = Number(a.count)
        assert(Number.isInteger(n) && n >= 0 && n <= maxDividends(s), 'bad dividend count')
        if (n === 0) {
          g.log('The Chairman pays no dividends')
          if (g.beatsOn) g.beat('dividend', { count: 0, perShare: 0, cost: dividendCost(s), total: 0, payouts: [], enthusiasm: false, flows: [] }, 'The Chairman pays no dividends this turn.')
          return
        }
        const cost = dividendCost(s)
        const total = cost * n
        const balanceBefore = s.company.balance
        s.company.balance -= total
        const payouts: { player: number; shares: number; amount: number }[] = []
        for (const pl of s.players) {
          const k = sharesOf(s, pl.id)
          if (k > 0) {
            gain(g, pl.id, k * n)
            payouts.push({ player: pl.id, shares: k, amount: k * n })
          }
        }
        g.log(`The Company pays ${n} dividend(s) of £${cost}: £${total} in total`)
        const exp = STANDING.expectations[s.company.standing] ?? 0
        if (g.beatsOn)
          g.beat(
            'dividend',
            {
              count: n,
              perShare: 1,
              cost,
              total,
              payouts,
              enthusiasm: total > exp,
              expected: exp,
              balanceBefore,
              balanceAfter: s.company.balance,
              ...flowFields(payouts.map((x) => ({ from: 'balance', to: playerAnchor(x.player), amount: x.amount, reason: 'dividend' }))),
            },
            `The Chairman pays ${plural(n, 'dividend')}: each share earns £${n}, ${pound(total)} leaves the Balance (${payouts.map((x) => `${playerName(s, x.player)} ${pound(x.amount)}`).join(', ')}). The Balance goes from ${pound(balanceBefore)} to ${pound(s.company.balance)}.`,
          )
        if (total > exp) moveStanding(g, +1, `Public Enthusiasm (dividends £${total} > £${exp})`, `Public Enthusiasm: ${pound(total)} of dividends beats the ${pound(exp)} expectation, so Standing rises.`)
      },
    },
  },
}
export default module
