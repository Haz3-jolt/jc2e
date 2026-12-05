// Draft Variant (rules p5): "Instead of drawing random setup cards, players may wish to draft starting positions. After setup cards are
// dealt, each player selects one and then passes the remainder to the player to their left. Continue until no cards remain."
// Enabled with GameConfig.draftSetup. State: s.ext.draft = { hands, taken, round, idx }  (hands[p] = cards currently in front of p).
// Each round every player picks one card from the hand in front of them (sequentially in seat order; the picks are independent because every
// player holds a different hand), then all remaining hands move one seat to the left (next player clockwise, id + 1).
import { SETUP_CARDS } from '../data/index.js'
import { assert } from '../game.js'
import type { PendingHandler, PhaseModule } from '../protocol.js'
import { completeSetupFromDraft } from '../setup.js'
import type { Action } from '../types.js'

interface Draft {
  hands: string[][]
  taken: string[][]
  round: number
  idx: number
}
const draftOf = (s: { ext: Record<string, any> }): Draft => s.ext.draft as Draft

const handler: PendingHandler = {
  options(g, p) {
    const d = draftOf(g.s)
    return d.hands[p.player!]!.map((card) => ({ type: 'setup_pick', player: p.player!, card }) as Action)
  },
  apply(g, p, a) {
    const d = draftOf(g.s)
    const who = p.player!
    assert(a.type === 'setup_pick', 'expected setup_pick')
    const hand = d.hands[who]!
    const i = hand.indexOf(String(a.card))
    assert(i >= 0, 'that card is not in the hand in front of you')
    hand.splice(i, 1)
    d.taken[who]!.push(String(a.card))
    g.log(`Player ${who} drafts setup card ${SETUP_CARDS.find((c) => c.id === a.card)!.id}`)
    d.idx++
  },
}

export const setupDraft: PhaseModule = {
  phase: 'setup',
  advance(g) {
    const s = g.s
    if (s.step !== 'draft' || !s.ext.draft) {
      g.goto('special_session', 'start')
      return
    }
    const d = draftOf(s)
    const n = s.players.length
    for (;;) {
      if (d.hands.every((h) => h.length === 0)) {
        const picked = d.taken
        delete s.ext.draft
        s.ext.draftResult = picked // record of who drafted which setup card (for UIs and tests)
        completeSetupFromDraft(g, picked)
        g.goto('special_session', 'start')
        return
      }
      if (d.idx >= n) {
        // everybody has picked: pass the remainder to the player on the left
        d.hands = d.hands.map((_, i) => d.hands[(i - 1 + n) % n]!)
        d.round++
        d.idx = 0
        continue
      }
      const hand = d.hands[d.idx]!
      // even when exactly one card is left the player is still asked: they must SEE the card they end up with (a UI shows it as 'your last card')
      g.pend('setup_draft', d.idx, `Player ${d.idx}: draft a setup card, then pass the rest to your left`, { round: d.round, hand: [...hand], taken: [...d.taken[d.idx]!], last: hand.length === 1 })
      return
    }
  },
  handlers: { setup_draft: handler },
}
