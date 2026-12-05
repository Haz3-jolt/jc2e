// IX. Upkeep and Refresh (rules p36).
import { PRIZES } from '../data/index.js'
import { assert, illegal } from '../game.js'
import type { Game } from '../game.js'
import { addVp } from '../mech/basic.js'
import type { PhaseModule } from '../protocol.js'
import type { Action, GameState, PlayerId } from '../types.js'
import { PRESIDENCIES } from '../types.js'
import { openFavorWindow } from '../crown/favors.js'
import { flowFields, playerAnchor, playerName, plural, pound } from './beats_econ.js'
import { finishPhase } from './flow.js'

interface UpkeepCtx {
  order: PlayerId[]
  idx: number
}
const ctx = (g: Game) => g.s.ctx as unknown as UpkeepCtx

/** How many of player p's pieces sit on each prize. */
export function prizePieces(s: GameState, p: PlayerId): number[] {
  return s.prizes.map((pr) => pr.filter((x) => x === p).length)
}
export function upkeepOwed(s: GameState, p: PlayerId): number {
  return prizePieces(s, p).reduce((n, k, i) => n + k * PRIZES[i]!.upkeep, 0)
}
const costOf = (keep: number[]) => keep.reduce((n, k, i) => n + k * PRIZES[i]!.upkeep, 0)

/** Is `keep` (pieces retained per prize) a legal outcome for a player with `have` pieces and `cash`? Must be affordable and maximal. */
function legalKeep(have: number[], keep: number[], cash: number): string | null {
  if (!Array.isArray(keep) || keep.length !== have.length) return 'keep must list a count for every prize'
  for (let i = 0; i < have.length; i++) {
    if (!Number.isInteger(keep[i]) || keep[i]! < 0 || keep[i]! > have[i]!) return `bad count for prize ${i + 1}`
  }
  const cost = costOf(keep)
  if (cost > cash) return 'cannot afford that upkeep'
  for (let i = 0; i < have.length; i++) {
    if (keep[i]! < have[i]! && PRIZES[i]!.upkeep <= cash - cost) return 'you must pay upkeep for every member you can afford'
  }
  return null
}

/** Narrate what one player's upkeep did (no-op unless beats are on). `keep` = members kept per prize; `lost` = prize indexes, one per member who left. */
function upkeepBeat(g: Game, who: PlayerId, have: number[], keep: number[], paid: number, lost: number[], vpLost: number): void {
  if (!g.beatsOn) return
  const owed = costOf(have)
  const perPrize = have.map((members, i) => ({ prize: i, members, each: PRIZES[i]!.upkeep, kept: keep[i]! })).filter((x) => x.members > 0 && x.each > 0)
  const name = playerName(g.s, who)
  const breakdown = perPrize.map((x) => `${plural(x.members, 'member')} on prize ${x.prize + 1} at ${pound(x.each)}`).join(', ')
  const text =
    lost.length === 0
      ? `${name} pays ${pound(paid)} upkeep for ${breakdown}.`
      : `${name} owes ${pound(owed)} upkeep (${breakdown}) but can only pay ${pound(paid)}: ${plural(lost.length, 'family member')} leave${lost.length === 1 ? 's' : ''} the prizes, costing ${vpLost} VP.`
  g.beat('upkeep', { player: who, owed, paid, ...(lost.length ? { lost } : {}), vpLost, perPrize, ...flowFields(paid > 0 ? [{ from: playerAnchor(who), to: 'bank', amount: paid, reason: 'prize upkeep' }] : []) }, text)
}

function refresh(g: Game): void {
  const s = g.s
  // the four Refresh steps one after another, each one narrated (the final state is the same as doing them in one sweep)
  const tot = { writersReturned: 0, filledCleared: 0, extraShipsCleared: 0, armiesReady: false }
  let beats = 0
  const say = (step: 'writers' | 'orders' | 'ships' | 'armies', text: string, extra: Record<string, unknown>): void => {
    if (!g.beatsOn) return
    beats++
    g.beat('refresh', { step, ...tot, ...extra }, text)
  }
  const writerOrders: string[] = []
  for (const [id, o] of Object.entries(s.orders)) {
    if (o.writer) {
      s.writers[o.writer.presidency].push(o.writer.player)
      o.writer = null
      writerOrders.push(id)
    }
  }
  tot.writersReturned = writerOrders.length
  if (writerOrders.length > 0) say('writers', `Refresh: ${writerOrders.length === 1 ? '1 writer sitting on an order goes' : `${writerOrders.length} writers sitting on orders go`} back to the Presidency boxes.`, { orders: writerOrders })
  const filledOrders: string[] = []
  for (const [id, o] of Object.entries(s.orders)) {
    if (o.filled) filledOrders.push(id)
    o.filled = false
  }
  tot.filledCleared = filledOrders.length
  if (filledOrders.length > 0) say('orders', `Refresh: ${plural(filledOrders.length, 'filled-order marker')} ${filledOrders.length === 1 ? 'is' : 'are'} cleared, so those orders can be filled again.`, { orders: filledOrders })
  let extra = 0
  for (const z of ['W', 'S', 'E'] as const) extra += s.extraShips[z]
  const extraBy = { ...s.extraShips }
  s.extraShips = { W: 0, S: 0, E: 0 }
  tot.extraShipsCleared = extra
  if (extra > 0) say('ships', `Refresh: ${plural(extra, 'leased extra ship')} go back to the supply.`, { zones: extraBy })
  let armiesRefreshed = 0
  for (const a of PRESIDENCIES) {
    for (const pc of s.armies[a].pieces) {
      const next = pc.kind === 'alliance' ? true : false
      if (pc.exhausted !== next) armiesRefreshed++
      pc.exhausted = next
    }
  }
  tot.armiesReady = true
  if (armiesRefreshed > 0) say('armies', `Refresh: the Armies are made ready again (${plural(armiesRefreshed, 'piece')} flipped back).`, { pieces: armiesRefreshed })
  g.log('Refresh: writers return to their Presidencies, extra ships and filled orders are cleared, Armies are ready')
  if (g.beatsOn && beats === 0) g.beat('refresh', { step: 'armies', ...tot }, 'Refresh: there is nothing to put back this turn.')
}

const module: PhaseModule = {
  phase: 'upkeep',
  advance(g) {
    const s = g.s
    switch (s.step) {
      case 'start': {
        g.step('pay', { order: g.clockwise(s.parliament.pm), idx: 0 } satisfies UpkeepCtx)
        return
      }
      case 'pay': {
        const c = ctx(g)
        while (c.idx < c.order.length) {
          const p = c.order[c.idx]!
          const have = prizePieces(s, p)
          const owed = costOf(have)
          const cash = s.players[p]!.cash
          if (owed === 0) {
            c.idx++
            continue
          }
          if (owed <= cash) {
            s.players[p]!.cash -= owed
            g.log(`Player ${p} pays £${owed} upkeep`)
            upkeepBeat(g, p, have, have, owed, [], 0)
            c.idx++
            continue
          }
          g.pend('econ_upkeep', p, `Player ${p}: you owe £${owed} upkeep but have £${cash}. Choose which family members on prizes to keep.`, { owed, cash, have })
          return
        }
        g.step('refresh')
        return
      }
      case 'refresh': {
        if (s.turn < s.finalTurn && openFavorWindow(g, 'upkeep_refresh')) return // [SOLO] writer favor (Crown Handbook p15), before writers return
        if (s.turn >= s.finalTurn) g.log('Final turn: Refresh is skipped')
        else refresh(g)
        finishPhase(g)
        return
      }
      default:
        throw new Error('upkeep: bad step ' + s.step)
    }
  },
  handlers: {
    econ_upkeep: {
      options(g, p) {
        const who = p.player!
        const have = prizePieces(g.s, who)
        const cash = g.s.players[who]!.cash
        const seen = new Set<string>()
        const out: Action[] = []
        const idxs = PRIZES.map((z) => z.index)
        // greedy fill under every priority ordering of the prizes
        const perms = (a: number[]): number[][] => (a.length <= 1 ? [a] : a.flatMap((x, i) => perms([...a.slice(0, i), ...a.slice(i + 1)]).map((r) => [x, ...r])))
        for (const order of perms(idxs.filter((i) => PRIZES[i]!.upkeep > 0))) {
          const keep = have.map((h, i) => (PRIZES[i]!.upkeep === 0 ? h : 0))
          let left = cash
          for (const i of order) {
            while (keep[i]! < have[i]! && PRIZES[i]!.upkeep <= left) {
              keep[i]!++
              left -= PRIZES[i]!.upkeep
            }
          }
          if (legalKeep(have, keep, cash) !== null) continue
          const k = keep.join(',')
          if (seen.has(k)) continue
          seen.add(k)
          out.push({ type: 'pay_upkeep', player: who, keep })
        }
        return out
      },
      apply(g, p, a) {
        const s = g.s
        const who = p.player!
        assert(a.type === 'pay_upkeep', 'pay_upkeep expected')
        const have = prizePieces(s, who)
        const keep = a.keep as number[]
        const err = legalKeep(have, keep, s.players[who]!.cash)
        if (err) illegal(err)
        s.players[who]!.cash -= costOf(keep)
        const lostPrizes: number[] = []
        let vpLost = 0
        for (let i = 0; i < have.length; i++) {
          const lost = have[i]! - keep[i]!
          for (let k = 0; k < lost; k++) {
            s.prizes[i]!.splice(s.prizes[i]!.indexOf(who), 1)
            addVp(g, who, -PRIZES[i]!.vp)
            lostPrizes.push(i)
            vpLost += PRIZES[i]!.vp
          }
          if (lost > 0) g.log(`Player ${who} cannot pay upkeep: ${lost} member(s) leave prize ${i + 1} (−${PRIZES[i]!.vp * lost} VP)`)
        }
        g.log(`Player ${who} pays £${costOf(keep)} upkeep`)
        upkeepBeat(g, who, have, keep, costOf(keep), lostPrizes, vpLost)
        ctx(g).idx++
      },
    },
  },
}
export default module
