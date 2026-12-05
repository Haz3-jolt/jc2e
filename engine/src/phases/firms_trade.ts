// Negotiation side action for firm shares (rules p38: "like Company shares, firm shares can be traded by players").
// The giver's piece returns to their supply and the recipient places one of their own on the firm's Shares box (same mechanics as a
// Company share transfer). Transfers are binding and accepted at any time (rules p8); the recipient's consent is part of the negotiation.
import { Game, assert } from '../game.js'
import { availablePieces, ensurePiece } from '../mech/basic.js'
import type { SideHandler } from '../protocol.js'
import type { Action, PlayerId } from '../types.js'
import { allFirms, firmOf, holdersOf } from './firms_core.js'

const xferFirmShare: SideHandler = {
  options(g: Game): Action[] {
    const out: Action[] = []
    for (const f of allFirms(g.s))
      for (const from of holdersOf(f))
        for (const q of g.players) if (q.id !== from && availablePieces(g.s, q.id) > 0) out.push({ type: 'xfer_firm_share', player: from, from, to: q.id, firm: f.manager })
    return out
  },
  apply(g: Game, a: Action): void {
    const from = Number(a.from ?? a.player) as PlayerId
    const to = Number(a.to) as PlayerId
    assert(a.player === from, 'only the giver may transfer')
    assert(Number.isInteger(to) && to >= 0 && to < g.n() && Number.isInteger(from) && from >= 0 && from < g.n(), 'bad player')
    assert(from !== to, 'cannot transfer to yourself')
    const f = firmOf(g.s, Number(a.firm))
    assert(f, 'no such firm')
    const i = f.shares.indexOf(from)
    assert(i >= 0, `player ${from} owns no share in that firm`)
    assert(availablePieces(g.s, to) > 0, `player ${to} has no family piece to place`)
    f.shares.splice(i, 1) // the giver's piece returns to their supply
    assert(ensurePiece(g, to), 'no family piece to place')
    f.shares.push(to)
    g.log(`Player ${from} transfers a share of the firm of player ${f.manager} to player ${to}`)
  },
}

export const FIRM_SIDE: Record<string, SideHandler> = { xfer_firm_share: xferFirmShare }
