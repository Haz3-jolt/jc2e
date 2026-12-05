// Side actions accepted at any time while a game is in progress (rules p8, p12): negotiation transfers, promise calls, card plays.
// They never touch s.pending, except that a card play may open a short "Man on the Inside" window (the displaced decision is
// stashed and restored; see cards_state.interrupt/resumeStash).
import { assert } from '../game.js'
import type { SideHandler } from '../protocol.js'
import type { Action } from '../types.js'
import { checkPlay, playBlackmail, playOptions } from './cards_blackmail.js'
import { callPromise, callPromises } from './cards_promises.js'
import { cs, faceDown, has } from './cards_state.js'
import { NEGOTIATION } from './negotiation.js'
import { FIRM_SIDE } from './firms_trade.js'

const playBlackmailSide: SideHandler = {
  options(g) {
    const out: Action[] = []
    for (const p of g.players)
      for (const id of new Set(faceDown(g.s, p.id))) for (const args of playOptions(g, p.id, id)) out.push({ type: 'play_blackmail', player: p.id, id, ...args })
    return out
  },
  apply(g, a) {
    const { type: _t, player, id, ...args } = a
    assert(typeof id === 'string', 'say which blackmail card')
    const why = checkPlay(g, player, id, args)
    if (why) assert(false, why)
    playBlackmail(g, player, id, args, { kind: 'side' })
  },
}

/** Stock Broker: the owner lets another player use the £1 price this turn. */
const grantStockBroker: SideHandler = {
  options(g) {
    const o = g.s.enterprises['ent_stock_broker']?.owner
    if (o === null || o === undefined) return []
    return g.players.filter((p) => p.id !== o).map((p) => ({ type: 'grant_stock_broker', player: o, to: p.id }))
  },
  apply(g, a) {
    assert(g.s.enterprises['ent_stock_broker']?.owner === a.player, 'you do not own the Stock Broker')
    const to = Number(a.to)
    assert(Number.isInteger(to) && to >= 0 && to < g.n() && to !== a.player, 'bad player')
    const st = cs(g)
    if (!st.broker || st.broker.turn !== g.s.turn || st.broker.owner !== a.player) st.broker = { turn: g.s.turn, players: [], owner: a.player }
    if (!st.broker.players.includes(to)) st.broker.players.push(to)
    g.log(`Player ${a.player} lets player ${to} use the Stock Broker this turn`)
  },
}
const revokeStockBroker: SideHandler = {
  apply(g, a) {
    assert(g.s.enterprises['ent_stock_broker']?.owner === a.player, 'you do not own the Stock Broker')
    cs(g).broker = null
    g.log(`Player ${a.player} withdraws Stock Broker permissions`)
  },
}

/** Rules p9: "Once the game is over, players may not negotiate, cash in promises, or play blackmail cards (unless a card's text explicitly
 *  allows it)" -- Final Scoring happens after the game is over, so every negotiation side action is refused there. */
const gameEnded = (g: { s: { phase: string } }) => g.s.phase === 'final' || g.s.phase === 'over'
const duringPlay = (h: SideHandler): SideHandler => ({
  options: h.options ? (g) => (gameEnded(g) ? [] : h.options!(g)) : undefined,
  apply(g, a) {
    assert(!gameEnded(g), 'the game is over: no negotiating, calling promises or playing blackmail during Final Scoring')
    h.apply(g, a)
  },
})

export const SIDE: Record<string, SideHandler> = Object.fromEntries(
  Object.entries({
    ...NEGOTIATION,
    ...FIRM_SIDE,
    call_promise: callPromise,
    call_promises: callPromises,
    grant_stock_broker: grantStockBroker,
    revoke_stock_broker: revokeStockBroker,
  }).map(([k, h]) => [k, duringPlay(h)]),
)
SIDE.play_blackmail = playBlackmailSide // gated inside checkPlay: only Letters of Introduction may be played in Final Scoring
void has
