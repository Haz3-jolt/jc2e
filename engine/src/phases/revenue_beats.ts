// Revenue narration: the Company's expenses category by category (debt, armies per Presidency, ships per sea zone). See engine/NOTES/beats_revenue.md.
// The engine deducts the whole bill in one go; the beats show the Balance going down after each line (patched snapshots, the real state is untouched).
import type { Game } from '../game.js'
import { PRESIDENCIES, SEA_ZONES } from '../types.js'
import type { GameState, SeaZone } from '../types.js'
import { beatAt, plural, pound, presName } from './beats_econ.js'

const has = (s: GameState, law: string) => s.company.passedLaws.includes(law)
const ZONE_NAME: Record<SeaZone, string> = { W: 'western', S: 'southern', E: 'eastern' }

export interface ExpenseLine {
  category: 'debt' | 'armies' | 'ships'
  label: string
  count: number
  each: number
  amount: number
  /** explanatory text for the line (without the Balance sentence). */
  what: string
  /** category-specific structured detail. */
  detail: Record<string, unknown>
  /** anchor the money flies to. */
  to: 'debt' | 'armies' | 'ships'
}

/** The bill in the engine's order (debt, armies by Presidency, ships by sea zone); amounts add up to companyExpenses(s).total. */
export function expenseLines(s: GameState): ExpenseLine[] {
  const c = s.company
  const lines: ExpenseLine[] = []
  const double = has(s, 'law_company_aids_government')
  if (c.debt > 0) {
    const each = double ? 2 : 1
    lines.push({
      category: 'debt',
      label: 'Debt interest',
      count: c.debt,
      each,
      amount: c.debt * each,
      what: `Debt interest: the Debt marker is on ${c.debt}, and each space costs £${each}${double ? ' (Company Aids Government doubles the interest)' : ''}, so ${pound(c.debt * each)}`,
      detail: { debt: c.debt, doubled: double },
      to: 'debt',
    })
  }
  const sepoy = has(s, 'law_sepoy_recruitment')
  for (const a of PRESIDENCIES) {
    const pieces = s.armies[a].pieces
    const regiments = pieces.filter((p) => p.kind === 'regiment').length
    const officers = pieces.filter((p) => p.kind === 'officer').length
    const alliances = pieces.filter((p) => p.kind === 'alliance').length
    const paidRegiments = sepoy ? 0 : regiments
    const amount = paidRegiments + officers
    if (amount === 0) continue
    const parts: string[] = []
    if (paidRegiments > 0) parts.push(plural(paidRegiments, 'regiment'))
    if (officers > 0) parts.push(plural(officers, 'officer'))
    const free: string[] = []
    if (alliances > 0) free.push(`the ${plural(alliances, 'alliance')} cost${alliances === 1 ? 's' : ''} nothing`)
    if (sepoy && regiments > 0) free.push(`Sepoy Recruitment makes the ${plural(regiments, 'regiment')} free`)
    lines.push({
      category: 'armies',
      label: `${presName(a)} Army`,
      count: amount,
      each: 1,
      amount,
      what: `${presName(a)} Army upkeep: ${parts.join(' and ')} at £1 each, so ${pound(amount)}${free.length ? ` (${free.join('; ')})` : ''}`,
      detail: { presidency: a, regiments, regimentsPaid: paidRegiments, officers, alliances },
      to: 'armies',
    })
  }
  for (const z of SEA_ZONES) {
    const company = s.companyShips[z]
    const leased = s.extraShips[z]
    const family = Object.entries(s.ships)
      .filter(([, sh]) => sh.location === z)
      .map(([name]) => name)
    const china = z === 'E' ? s.offices.superintendent_china.ships : 0
    const amount = company + leased + family.length + china
    if (amount === 0) continue
    const parts: string[] = []
    if (company > 0) parts.push(plural(company, 'Company ship'))
    if (leased > 0) parts.push(plural(leased, 'leased ship'))
    if (family.length > 0) parts.push(`${plural(family.length, 'family ship')} (${family.join(', ')})`)
    if (china > 0) parts.push(`${plural(china, 'ship')} in China`)
    lines.push({
      category: 'ships',
      label: `${ZONE_NAME[z][0]!.toUpperCase()}${ZONE_NAME[z].slice(1)} seas`,
      count: amount,
      each: 1,
      amount,
      what: `Ships in the ${ZONE_NAME[z]} sea: ${parts.join(', ')} at £1 each, so ${pound(amount)}`,
      detail: { zone: z, company, leased, family: family.length, familyShips: family, china },
      to: 'ships',
    })
  }
  return lines
}

/**
 * One `expense` beat per non-empty line, each showing the Balance after paying it (patched snapshot, floors at £0; the part the Balance cannot
 * cover is `shortfall` and becomes emergency loans). Call BEFORE the engine deducts the bill (the state still holds the full Balance).
 * Returns the total shortfall (0 when the Balance covers everything).
 */
export function expenseBeats(g: Game): number {
  if (!g.beatsOn) return 0
  const s = g.s
  const lines = expenseLines(s)
  const totalDue = lines.reduce((n, l) => n + l.amount, 0)
  if (totalDue === 0) {
    beatAt(g, null, 'note', { topic: 'no_expenses' }, `The Company owes no expenses this turn. The Balance stays at ${pound(s.company.balance)}.`)
    return 0
  }
  let bal = s.company.balance
  let paidSoFar = 0
  let shortTotal = 0
  for (const l of lines) {
    const before = bal
    const pay = Math.min(l.amount, bal)
    const shortfall = l.amount - pay
    bal -= pay
    paidSoFar += l.amount
    shortTotal += shortfall
    const after = bal
    const tail =
      shortfall > 0
        ? `The Balance only had ${pound(before)}, so ${pound(shortfall)} of this is not covered and will need emergency loans.`
        : `The Balance goes from ${pound(before)} to ${pound(after)}.`
    beatAt(
      g,
      (st) => {
        st.company.balance = after
      },
      'expense',
      {
        category: l.category,
        label: l.label,
        count: l.count,
        each: l.each,
        amount: l.amount,
        balanceBefore: before,
        balanceAfter: after,
        shortfall,
        totalDue,
        paidSoFar,
        ...l.detail,
        from: 'balance',
        to: l.to,
        flows: pay > 0 ? [{ from: 'balance', to: l.to, amount: pay, reason: l.label }] : [],
      },
      `${l.what}. ${tail}`,
    )
  }
  return shortTotal
}
