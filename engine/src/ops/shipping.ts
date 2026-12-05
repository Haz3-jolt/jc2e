// Manager of Shipping: lease / fit / buy ships (rules p19).
//
// Decision ops_shipping_action (Manager of Shipping):
//   {type:'lease', zone}        pay £2, place an Extra ship in a sea zone (returned at Refresh)
//   {type:'fit', ship, zone}    pay £3, move a player ship from its shipyard to a sea zone (no owner consent; fatigue flag kept)
//   {type:'buy', zone}          pay £5, place a Company ship (zone may be 'china' once that office exists); only if no player ship waits on a shipyard
//   {type:'done'}               only when the treasury is at most £2
// Spending below £2 is allowed; the unit auto-finishes when the treasury is above £2 but nothing is affordable/possible.
import { assert } from '../game.js'
import { unfittedPlayerShips } from '../mech/world.js'
import type { Game } from '../game.js'
import type { OpUnit } from '../protocol.js'
import type { Action, SeaZone } from '../types.js'
import { SEA_ZONES } from '../types.js'
import { onCompanyShipBought } from '../phases/contracts.js'
import { officeAnchor, payout, playerName, watchCash, zoneName } from './ops_beats.js'
import { placeCompanyShip, placeExtraShip, placeableZones, shipTokenSupply, type ShipPlace } from './ops_helpers.js'

const LEASE = 2
const FIT = 3
const SUBSIDY_FIT = 2 // Ship Subsidy law (p. law card 39): fitting player ships costs £2
const fitCost = (g: Game) => (g.s.company.passedLaws.includes('law_ship_subsidy') ? SUBSIDY_FIT : FIT)
const BUY = 5
const MAX_LEFT = 2

const treasury = (g: Game) => g.s.offices.manager_of_shipping.treasury

function enumerate(g: Game, who: number): Action[] {
  const s = g.s
  const t = treasury(g)
  const out: Action[] = []
  const tokens = shipTokenSupply(s)
  if (t >= LEASE && tokens > 0) for (const zone of SEA_ZONES) out.push({ type: 'lease', player: who, zone })
  const unfitted = unfittedPlayerShips(s)
  if (t >= fitCost(g)) for (const ship of unfitted) for (const zone of SEA_ZONES) out.push({ type: 'fit', player: who, ship, zone })
  if (t >= BUY && unfitted.length === 0 && tokens > 0) for (const zone of placeableZones(s)) out.push({ type: 'buy', player: who, zone })
  return out
}

const unit: OpUnit = {
  id: 'shipping',
  advance(g) {
    const who = g.s.offices.manager_of_shipping.holder
    if (who === null || (g.s.ctx.sub as { done?: boolean }).done) return true
    const acts = enumerate(g, who)
    if (acts.length === 0) {
      if (treasury(g) > MAX_LEFT) g.log(`Manager of Shipping cannot spend the treasury (£${treasury(g)} remains)`)
      return true
    }
    g.pend('ops_shipping_action', who, `Manager of Shipping: lease, fit or buy ships (treasury £${treasury(g)}, must end at £${MAX_LEFT} or less)`, {
      treasury: treasury(g),
    })
    return false
  },
  handlers: {
    ops_shipping_action: {
      options(g, p) {
        const who = p.player!
        const out = enumerate(g, who)
        if (treasury(g) <= MAX_LEFT) out.push({ type: 'done', player: who })
        return out
      },
      apply(g, p, a) {
        const s = g.s
        const off = s.offices.manager_of_shipping
        if (a.type === 'done') {
          assert(off.treasury <= MAX_LEFT, `treasury must be at most £${MAX_LEFT}`)
          // mark finished: leave the treasury as is and stop offering further actions
          ;(s.ctx.sub as { done?: boolean }).done = true
          return
        }
        const legal = enumerate(g, p.player!)
        const ok = legal.some((x) => x.type === a.type && x.zone === a.zone && (a.type !== 'fit' || x.ship === a.ship))
        assert(ok, `illegal shipping action ${JSON.stringify(a)}`)
        const zone = a.zone as ShipPlace
        if (a.type === 'lease') {
          off.treasury -= LEASE
          placeExtraShip(g, zone as SeaZone)
          g.log(`Manager of Shipping leases an extra ship in the ${zone} zone (£${LEASE})`)
          payout(g, officeAnchor('manager_of_shipping'), 'bank', LEASE, 'lease_ship', `${playerName(s, p.player!)}, Manager of Shipping, leases an extra ship in the ${zoneName(zone)} sea for £${LEASE} (it goes home at Refresh)`, { purchase: { what: 'lease', zone } }, p.player!)
          watchCash(g, 'shipbuilders', 'Shipbuilders', () => onCompanyShipBought(g, 1))
        } else if (a.type === 'fit') {
          off.treasury -= fitCost(g)
          s.ships[a.ship]!.location = zone as SeaZone
          g.log(`Manager of Shipping fits ${a.ship} into the ${zone} zone (£${fitCost(g)})`)
          payout(g, officeAnchor('manager_of_shipping'), 'bank', fitCost(g), 'fit_ship', `${playerName(s, p.player!)}, Manager of Shipping, fits out the ship ${a.ship} and sends it to the ${zoneName(zone)} sea for £${fitCost(g)}`, { purchase: { what: 'fit', zone, ship: a.ship } }, p.player!)
        } else {
          off.treasury -= BUY
          placeCompanyShip(g, zone)
          g.log(`Manager of Shipping buys a Company ship in ${zone} (£${BUY})`)
          payout(g, officeAnchor('manager_of_shipping'), 'bank', BUY, 'buy_ship', `${playerName(s, p.player!)}, Manager of Shipping, buys a Company ship for £${BUY} and sends it to ${zone === 'china' ? 'China' : `the ${zoneName(zone)} sea`}`, { purchase: { what: 'buy', zone } }, p.player!)
          watchCash(g, 'shipbuilders', 'Shipbuilders', () => onCompanyShipBought(g, 1))
        }
      },
    },
  },
}
export default unit
