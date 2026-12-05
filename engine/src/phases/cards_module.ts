// Registers the cards module's pending-decision handlers with the engine (a pseudo phase module: phase 'setup' is never
// current after newGame, so advance() is never used).
import type { PhaseModule } from '../protocol.js'
import { blackmailHandlers } from './cards_blackmail.js'
import { promiseHandlers } from './cards_promises.js'
import { prestigeHandlers } from './cards_prestige.js'

export const cardsModule: PhaseModule = {
  phase: 'setup',
  advance(g) {
    g.goto('special_session', 'start')
  },
  handlers: { ...blackmailHandlers, ...prestigeHandlers, ...promiseHandlers },
}
