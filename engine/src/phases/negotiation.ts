// Negotiation (rules p8): transfers of cash, enterprises, face-down blackmail cards, Company shares and promise cards,
// plus consensual peeking at face-down blackmail. Transfers are binding and accepted at any time.
// All actions are performed by the giver (action.player === from); the recipient's consent is part of the (non-engine) negotiation.
import { addVp, matureTradableShares, availablePieces, ensurePiece } from '../mech/basic.js'
import { Game, assert, illegal } from '../game.js'
import type { SideHandler } from '../protocol.js'
import type { Action, PlayerId } from '../types.js'
import { enterpriseVp, receiveBlocked, settleForcedTrades } from './cards_prestige.js'
import { cs, has } from './cards_state.js'

function players(g: Game, a: Action): { from: PlayerId; to: PlayerId } {
  const from = Number(a.from ?? a.player)
  const to = Number(a.to)
  assert(Number.isInteger(from) && from >= 0 && from < g.n(), 'bad giver')
  assert(Number.isInteger(to) && to >= 0 && to < g.n(), 'bad recipient')
  assert(from !== to, 'cannot transfer to yourself')
  assert(a.player === from, 'only the giver may transfer')
  return { from, to }
}

const xferCash: SideHandler = {
  options(g) {
    const out: Action[] = []
    for (const p of g.players) {
      if (p.cash <= 0) continue
      for (const q of g.players) {
        if (q.id === p.id) continue
        out.push({ type: 'xfer_cash', player: p.id, from: p.id, to: q.id, amount: 1 })
        if (p.cash > 1) out.push({ type: 'xfer_cash', player: p.id, from: p.id, to: q.id, amount: p.cash })
      }
    }
    return out
  },
  apply(g, a) {
    const { from, to } = players(g, a)
    const amount = Number(a.amount)
    assert(Number.isInteger(amount) && amount > 0, 'amount must be a positive integer')
    assert(g.s.players[from]!.cash >= amount, `player ${from} has only £${g.s.players[from]!.cash}`)
    g.s.players[from]!.cash -= amount
    g.s.players[to]!.cash += amount
    g.log(`Player ${from} gives £${amount} to player ${to}`)
  },
}

const xferEnterprise: SideHandler = {
  options(g) {
    const out: Action[] = []
    for (const e of Object.values(g.s.enterprises)) {
      if (e.owner === null) continue
      for (const q of g.players) {
        if (q.id === e.owner) continue
        if ((e.kind === 'workshop' || e.kind === 'shipyard') && receiveBlocked(g.s, q.id, e.kind)) continue
        out.push({ type: 'xfer_enterprise', player: e.owner, from: e.owner, to: q.id, id: e.id })
      }
    }
    return out
  },
  apply(g, a) {
    const { from, to } = players(g, a)
    const e = g.s.enterprises[String(a.id)]
    assert(e, 'no such enterprise')
    assert(e.owner === from, 'you do not own that enterprise')
    if (e.kind === 'workshop' || e.kind === 'shipyard') {
      const why = receiveBlocked(g.s, to, e.kind)
      if (why) illegal(why)
    }
    e.owner = to
    const vp = enterpriseVp(e)
    if (vp) {
      addVp(g, from, -vp)
      addVp(g, to, vp)
    }
    // Lady Newcome: enterprises she transfers cannot be used to vote with this turn.
    if (has(g.s, from, 'spouse_lady_newcome')) cs(g).noVote[e.id] = g.s.turn
    g.log(`Player ${from} transfers ${e.kind === 'prestige' ? e.id : e.kind + ' ' + (e.ship ?? e.id)} to player ${to}${vp ? ` (${vp} VP move with it)` : ''}`)
    settleForcedTrades(g)
  },
}

const xferBlackmail: SideHandler = {
  options(g) {
    const out: Action[] = []
    for (const p of g.players)
      for (const b of p.blackmail) {
        if (b.faceUp) continue
        for (const q of g.players) if (q.id !== p.id && !has(g.s, q.id, 'spouse_esther_summerson')) out.push({ type: 'xfer_blackmail', player: p.id, from: p.id, to: q.id, id: b.id })
      }
    return out
  },
  apply(g, a) {
    const { from, to } = players(g, a)
    const why = receiveBlocked(g.s, to, 'blackmail')
    if (why) illegal(why)
    const pl = g.s.players[from]!
    const i = pl.blackmail.findIndex((b) => b.id === a.id && !b.faceUp)
    assert(i >= 0, 'you do not hold that card face down (played cards cannot be transferred)')
    const [b] = pl.blackmail.splice(i, 1)
    g.s.players[to]!.blackmail.push(b!)
    const seen = (cs(g).peek[b!.id] ??= [])
    if (!seen.includes(from)) seen.push(from)
    g.log(`Player ${from} transfers a facedown blackmail card to player ${to}`)
    settleForcedTrades(g)
  },
}

const xferShare: SideHandler = {
  options(g) {
    const out: Action[] = []
    for (const p of g.players) {
      if (g.s.court.filter((x) => x === p.id).length === 0) continue
      for (const q of g.players) {
        if (q.id === p.id || receiveBlocked(g.s, q.id, 'share') || availablePieces(g.s, q.id) < 1) continue
        if (matureTradableShares(g.s, p.id) > 0) out.push({ type: 'xfer_share', player: p.id, from: p.id, to: q.id, immature: false })
        else out.push({ type: 'xfer_share', player: p.id, from: p.id, to: q.id, immature: true })
      }
    }
    return out
  },
  apply(g, a) {
    const { from, to } = players(g, a)
    const s = g.s
    const why = receiveBlocked(s, to, 'share')
    if (why) illegal(why)
    const total = s.court.filter((x) => x === from).length
    const imm = s.immatureShares.filter((x) => x === from).length
    const immature = a.immature === undefined ? total - imm === 0 : !!a.immature
    if (immature) assert(imm > 0, 'you have no immature share')
    else assert(total - imm > 0, 'you have no mature Company share to trade (the Chairman slot cannot be traded)')
    assert(availablePieces(s, to) > 0, `player ${to} has no family piece to place`)
    // the giver's piece returns to their supply, the recipient places one of their own
    s.court.splice(s.court.indexOf(from), 1)
    if (immature) {
      s.immatureShares.splice(s.immatureShares.indexOf(from), 1)
      s.immatureShares.push(to)
    }
    assert(ensurePiece(g, to), 'no family piece to place')
    s.court.push(to)
    g.log(`Player ${from} transfers a ${immature ? 'new ' : ''}Company share to player ${to}`)
    settleForcedTrades(g)
  },
}

const xferPromise: SideHandler = {
  options(g) {
    const out: Action[] = []
    for (const c of g.s.promises) for (const q of g.players) if (q.id !== c.holder) out.push({ type: 'xfer_promise', player: c.holder, from: c.holder, to: q.id, id: c.id })
    return out
  },
  apply(g, a) {
    const { from, to } = players(g, a)
    const c = g.s.promises.find((x) => x.id === a.id)
    assert(c, 'no such promise card')
    assert(c.holder === from, 'you do not hold that promise card')
    c.holder = to
    g.log(`Player ${from} gives player ${to} a promise card guaranteed by player ${c.guarantor} (${c.kind})`)
  },
}

/** Owner consents to others looking at one of their face-down blackmail cards. */
const peekBlackmail: SideHandler = {
  options(g) {
    const out: Action[] = []
    for (const p of g.players)
      for (const b of p.blackmail)
        if (!b.faceUp) for (const q of g.players) if (q.id !== p.id && !(cs(g).peek[b.id] ?? []).includes(q.id)) out.push({ type: 'peek_blackmail', player: p.id, to: q.id, id: b.id })
    return out
  },
  apply(g, a) {
    const to = Number(a.to)
    assert(Number.isInteger(to) && to >= 0 && to < g.n() && to !== a.player, 'bad viewer')
    assert(g.s.players[a.player]!.blackmail.some((b) => b.id === a.id && !b.faceUp), 'you do not hold that card face down')
    const seen = (cs(g).peek[String(a.id)] ??= [])
    if (!seen.includes(to)) seen.push(to)
    g.log(`Player ${a.player} lets player ${to} peek at a facedown blackmail card`)
  },
}

export const NEGOTIATION: Record<string, SideHandler> = {
  xfer_cash: xferCash,
  xfer_enterprise: xferEnterprise,
  xfer_blackmail: xferBlackmail,
  xfer_share: xferShare,
  xfer_promise: xferPromise,
  peek_blackmail: peekBlackmail,
}
