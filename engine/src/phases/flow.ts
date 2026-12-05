// Phase sequencing (rules p10): London Season → Family → (Firms) → Hiring → Company Operation → Bonuses → Revenue
// → Events in India → Parliament Meets → Upkeep & Refresh. A special Deregulation session may precede the London Season.
import { SCENARIOS } from '../data/index.js'
import type { Game } from '../game.js'
import { cardsRevenueWindow } from './contracts.js'

/** Call when the current phase has finished all its work. Chooses and enters the next phase. */
export function finishPhase(g: Game): void {
  const s = g.s
  const sc = SCENARIOS[s.config.scenario]
  switch (s.phase) {
    case 'setup':
    case 'special_session':
      return g.goto(s.turn === sc.startTurn ? 'family' : 'london')
    case 'london':
      return g.goto('family')
    case 'family':
      return g.goto(s.company.deregulated ? 'firms' : 'hiring')
    case 'firms':
      return g.goto('hiring')
    case 'hiring':
      return g.goto('operation')
    case 'operation':
      return g.goto('bonuses')
    case 'bonuses':
      g.goto('revenue')
      return cardsRevenueWindow(g) // cards: Company Fraud may be played at the start of Revenue
    case 'revenue':
      return g.goto('events')
    case 'events':
      return g.goto(s.companyFailed ? 'final' : 'parliament')
    case 'parliament':
      return g.goto(s.companyFailed ? 'final' : 'upkeep')
    case 'upkeep':
      if (s.companyFailed || s.turn >= s.finalTurn) return g.goto('final')
      beginNextTurn(g)
      return g.goto('special_session')
    case 'final':
      s.phase = 'over'
      return
    case 'over':
      return
  }
}

function beginNextTurn(g: Game): void {
  const s = g.s
  s.turn += 1
  s.company.emergencyLoansThisTurn = 0
  s.company.regionsLostThisTurn = 0
  s.immatureShares = []
  g.log(`── Turn ${s.turn} ──`)
}
