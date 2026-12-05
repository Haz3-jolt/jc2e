// V. Bonuses (rules p27): £1 per shipyard with a fitted ship and per (non-invested) workshop; Inclosure Acts: £1 per family member on a prize.
import { fittedShipsOf, enterprisesOf } from '../mech/scoring.js'
import { gain } from '../mech/basic.js'
import type { PhaseModule } from '../protocol.js'
import { flowFields, playerAnchor, playerName, plural, pound } from './beats_econ.js'
import { finishPhase } from './flow.js'

const module: PhaseModule = {
  phase: 'bonuses',
  advance(g) {
    const s = g.s
    const inclosure = s.company.passedLaws.includes('law_inclosure_acts')
    let paidAny = false
    for (const p of g.players) {
      const ships = fittedShipsOf(s, p.id)
      const workshops = enterprisesOf(s, p.id).filter((e) => e.kind === 'workshop' && !e.invested).length
      const prize = inclosure ? s.prizes.reduce((n, pr) => n + pr.filter((x) => x === p.id).length, 0) : 0
      const total = ships + workshops + prize
      if (total > 0) {
        gain(g, p.id, total)
        g.log(`Player ${p.id} takes £${total} in bonuses (${ships} fitted ships, ${workshops} workshops${inclosure ? `, ${prize} prize members` : ''})`)
        paidAny = true
        if (g.beatsOn) {
          const items = [
            { type: 'fitted ship', count: ships, amount: ships },
            { type: 'workshop', count: workshops, amount: workshops },
            ...(inclosure ? [{ type: 'prize member', count: prize, amount: prize }] : []),
          ].filter((i) => i.count > 0)
          g.beat(
            'bonus',
            { player: p.id, ships, workshops, prize, total, items, ...flowFields([{ from: 'bank', to: playerAnchor(p.id), amount: total, reason: 'bonuses' }]) },
            `${playerName(s, p.id)} takes ${pound(total)} in bonuses: ${items.map((i) => `${pound(i.amount)} for ${i.count === 1 ? `a ${i.type}` : plural(i.count, i.type)}${i.type === 'prize member' ? ' (Inclosure Acts)' : ''}`).join(', ')}.`,
          )
        }
      }
    }
    if (g.beatsOn && !paidAny) g.beat('note', { topic: 'no_bonuses' }, 'Nobody has a fitted ship or a workshop to earn a bonus this turn.')
    finishPhase(g)
  },
  handlers: {},
}
export default module
