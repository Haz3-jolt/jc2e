// Presidency Operations (rules p20-24): President (Trade), Commander (alliances, Deploy), Governors (Administer),
// plus firm trading at the start of a Presidency's operations (rules p40-41).
import type { Game } from '../game.js'
import { assert } from '../game.js'
import type { OpUnit, PendingHandler } from '../protocol.js'
import { boardOfControlWindow } from '../phases/contracts.js'
import type { Action, OfficeId, Presidency } from '../types.js'
import { administerHandlers, advanceGovernor } from './administer.js'
import { advanceCommander, commanderCanAct, deployHandlers } from './deploy.js'
import { getSub, governorRegions, orderer, pext, type Sub } from './pres_common.js'
import { advanceFirmBids, advanceTrade, settleFirms, startFirmBids, startTrade, tradeAvailable, tradeBlockReason, tradeHandlers } from './trade.js'

/** Positions (other than Trade) that can still do something this turn. */
export function availablePositions(g: Game, sub: Sub): string[] {
  const pres = sub.pres!
  const acted = sub.acted ?? []
  const out: string[] = []
  if (!acted.includes('commander') && commanderCanAct(g, pres)) out.push('commander')
  for (const r of governorRegions(g, pres)) if (!acted.includes(`gov:${r}`)) out.push(`gov:${r}`)
  return out
}

function begin(g: Game, sub: Sub, pres: Presidency): void {
  sub.pres = pres
  sub.started = true
  sub.acted = []
  sub.active = null
  sub.traded = false
  sub.dead = false
  sub.declined = false
  pext(g)
  sub.fb = startFirmBids(g, pres)
}

function startPosition(g: Game, sub: Sub, pos: string): void {
  sub.active = pos
  if (pos === 'trade') startTrade(g, sub)
  else if (pos === 'commander') sub.cmd = undefined
  else sub.gov = undefined
}

function advancePres(g: Game, pres: Presidency): boolean {
  const sub = getSub(g)
  if (!sub.started) begin(g, sub, pres)
  for (;;) {
    if (g.s.pending) return false
    if (sub.fb) {
      if (!advanceFirmBids(g, pres, sub.fb)) return false
      sub.fb = null
    }
    if (sub.active) {
      const pos = sub.active
      let done: boolean
      if (pos === 'trade') done = sub.trade ? advanceTrade(g, sub) : true
      else if (pos === 'commander') done = advanceCommander(g, sub)
      else done = advanceGovernor(g, sub)
      if (g.s.pending) return false
      if (!done) continue
      if (pos !== 'trade' && !sub.acted!.includes(pos)) sub.acted!.push(pos)
      // Board of Control law: a Governor is an office; once it has finished acting the PM may remove its holder (once per turn).
      if (pos.startsWith('gov:') && !boardOfControlWindow(g, `governor_${pos.slice(4)}` as OfficeId)) return false
      sub.active = null
      continue
    }
    const positions = availablePositions(g, sub)
    const trade = tradeAvailable(g, pres)
    if (positions.length === 0 && !trade) {
      const why = tradeBlockReason(g, pres)
      if (why) g.log(`The President of ${pres} cannot Trade: ${why}`)
      settleFirms(g, pres)
      return true
    }
    if (positions.length === 1 && !trade) {
      startPosition(g, sub, positions[0]!)
      continue
    }
    g.pend('pres_next', orderer(g.s, pres), `${pres} Presidency: which position acts next?`, { pres, positions, trade })
    return false
  }
}

const presHandlers: Record<string, PendingHandler> = {
  pres_next: {
    options(g, p) {
      const sub = getSub(g)
      const out: Action[] = availablePositions(g, sub).map((position) => ({ type: 'pres_pick', player: p.player!, position }))
      if (tradeAvailable(g, sub.pres!)) out.push({ type: 'pres_pick', player: p.player!, position: 'trade' })
      if (out.length === 0 || availablePositions(g, sub).length === 0) out.push({ type: 'pres_pick', player: p.player!, position: 'finish' })
      return out
    },
    apply(g, _p, a) {
      const sub = getSub(g)
      assert(a.type === 'pres_pick', 'choose the next position')
      const positions = availablePositions(g, sub)
      if (a.position === 'finish') {
        assert(positions.length === 0, 'Commander and Governors must be given the chance to act first')
        // decline Trade: remaining firms fill after everyone has acted
        sub.declined = true
        return
      }
      if (a.position === 'trade') {
        assert(tradeAvailable(g, sub.pres!), 'the President cannot Trade now')
        return startPosition(g, sub, 'trade')
      }
      assert(positions.includes(a.position), 'that position cannot act now')
      startPosition(g, sub, a.position)
    },
  },
  ...tradeHandlers,
  ...deployHandlers,
  ...administerHandlers,
}

export function presidencyUnit(pres: Presidency): OpUnit {
  return {
    id: `presidency:${pres}`,
    advance(g) {
      return advancePres(g, pres)
    },
    handlers: presHandlers,
  }
}
