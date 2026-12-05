// Pending-decision handlers owned by the Crown framework: favor windows and the soloist's free choice for the Crown.
import { assert } from '../game.js'
import type { PendingHandler } from '../protocol.js'
import type { Action } from '../types.js'
import { favorHandlers } from './favors.js'
import { crownOf, passButton } from './state.js'

/** Free choice: the soloist / Button holder picks one of the candidate Crown actions the policy could not distinguish (rules p46). */
const chooseHandler: PendingHandler = {
  options(g, p) {
    const d = p.data as { candidates: Action[] }
    return d.candidates.map((_, i) => ({ type: 'crown_choose', player: p.player!, index: i }))
  },
  apply(g, p, a) {
    const d = p.data as { candidates: Action[]; pendingId: number }
    const c = crownOf(g.s)
    assert(a.type === 'crown_choose' && Number.isInteger(a.index) && a.index >= 0 && a.index < d.candidates.length, 'pick one of the offered choices')
    assert(c.held && c.held.id === d.pendingId, 'the parked Crown decision is gone')
    c.decided = { pendingId: d.pendingId, action: d.candidates[a.index]! }
    g.s.pending = c.held
    c.held = null
    passButton(g) // two-player: the Button holder that took the free choice passes the Button (rules p44)
  },
}
export const crownHandlers: Record<string, PendingHandler> = { ...favorHandlers, crown_choose: chooseHandler }
