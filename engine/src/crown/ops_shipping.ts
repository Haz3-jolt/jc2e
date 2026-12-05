// Manager of Shipping (Crown Handbook p8): fitting ships, buying Company ships per climate, leasing extra ships, placing ships, and the favors.
// The Crown as Manager of Shipping decides one action at a time (pending kind ops_shipping_action) in this order:
//   1. fit as many of its own ships as possible, then player ships (the Player Button breaks ties between players);
//   2. buy Company ships (climate: none / 1 / as many as able / 1 / none), changed by favors;
//   3. lease as many extra ships as possible with the remaining funds (a favor makes it leave £2 unspent);
// every ship (fitted, bought or leased) is placed by the climate's Placing Ships rule.
import { climateRow } from '../data/crown.js'
import { PRESIDENCY_ZONE } from '../data/index.js'
import type { Game } from '../game.js'
import { assert } from '../game.js'
import { unfittedPlayerShips } from '../mech/world.js'
import { shipTokenSupply } from '../ops/ops_helpers.js'
import type { Action, GameState, PlayerId, Presidency, SeaZone } from '../types.js'
import { PRESIDENCIES } from '../types.js'
import { maxBy, tiePresidency } from './choose.js'
import { registerFavor, setMod } from './favors.js'
import { freeChoice, registerCrownPolicy } from './registry.js'
import { choosePlayerByButton } from './state.js'
import { BEAR, BULL, LION, PEACOCK, STAG, allWritersOf, climateOf, crownPresidencies, crownWritersOf, tradeRouteLength } from './ops_common.js'

const LEASE = 2
const BUY = 5
const fitCost = (s: GameState): number => (s.company.passedLaws.includes('law_ship_subsidy') ? 2 : 3)
const treasury = (s: GameState): number => s.offices.manager_of_shipping.treasury
const chinaIsOpen = (s: GameState): boolean => s.offices.superintendent_china.inPlay

// ───────────────────────────── per-turn memo ─────────────────────────────
interface ShipMemo {
  turn: number
  bought: number
  /** Company ships the climate calls for, changed by the "opposite of the default" favor (null = the climate default) */
  override: number | null
  /** extra purchases bought with the "buys another Company ship" favor */
  extra: number
  /** the Crown has begun leasing (buying favors are over) */
  leasing: boolean
  /** "The Crown must leave £2 unspent" */
  reserve: boolean
}
const freshShip = (turn: number): ShipMemo => ({ turn, bought: 0, override: null, extra: 0, leasing: false, reserve: false })
export function readShip(s: GameState): ShipMemo {
  const m = s.crown?.memo.shipping as ShipMemo | undefined
  return m && m.turn === s.turn ? m : freshShip(s.turn)
}
function writeShip(g: Game): ShipMemo {
  const c = g.s.crown!
  let m = c.memo.shipping as ShipMemo | undefined
  if (!m || m.turn !== g.s.turn) m = c.memo.shipping = freshShip(g.s.turn)
  return m
}

// ───────────────────────────── Placing Ships ─────────────────────────────
/**
 * The sea zone (or China) where the Crown places every ship it fits, buys or leases this turn (p8). "In this chart, the highest number may be zero."
 * Ties between Presidencies: the AI card's Presidency priority (p45). China is only possible for purchases ("if possible").
 */
export function placementZone(s: GameState, allowChina: boolean): SeaZone | 'china' {
  const climate = climateOf(s)
  if (climate === PEACOCK && allowChina && chinaIsOpen(s)) return 'china'
  const all = [...PRESIDENCIES]
  let cands: Presidency[]
  switch (climate) {
    case BULL: {
      cands = maxBy(all, (p) => tradeRouteLength(s, p)) // longest open trade route...
      const crown = cands.filter((p) => crownPresidencies(s).includes(p))
      if (crown.length) cands = crown // ...with priority going to a Crown Presidency
      break
    }
    case STAG:
      cands = maxBy(maxBy(all, (p) => tradeRouteLength(s, p)), (p) => crownWritersOf(s, p)) // ...priority going to the Presidency with more Crown writers
      break
    case LION: {
      const crown = crownPresidencies(s)
      cands = crown.length ? crown : maxBy(all, (p) => allWritersOf(s, p)) // a Crown Presidency's sea zone; if none, the Presidency with the most writers
      break
    }
    default: // bear, and peacock when China is not possible
      cands = maxBy(all, (p) => crownWritersOf(s, p))
  }
  return PRESIDENCY_ZONE[tiePresidency(s, cands)!]
}

// ───────────────────────────── what the Crown wants to do next ─────────────────────────────
const ownerOfShip = (s: GameState, name: string): PlayerId | null => s.enterprises[`ship:${name}`]?.owner ?? null
const baseBuys = (s: GameState): number => [0, 1, Infinity, 1, 0][climateOf(s)]!
export const buyTarget = (s: GameState, m: ShipMemo): number => (m.override ?? baseBuys(s)) + m.extra
/** Number of Company ships that could be bought right now (the engine allows a purchase only when no player ship waits on its shipyard). */
export function buyCapacity(s: GameState): number {
  if (unfittedPlayerShips(s).length > 0) return 0
  return Math.min(Math.floor(treasury(s) / BUY), shipTokenSupply(s))
}
const canFit = (s: GameState): string[] => (treasury(s) >= fitCost(s) ? unfittedPlayerShips(s).sort() : [])
type Next = { kind: 'fit'; ships: string[]; owner: PlayerId | null } | { kind: 'buy' } | { kind: 'lease' } | { kind: 'done' }
/**
 * Pure: the next step of the Crown's plan. `fitShip` = a ship named by a favor. For the fit step `owner` is the human whose ship comes next
 * (null = a Crown ship); with two humans owning ships the Player Button holder is peeked (not passed).
 */
export function peekNext(s: GameState, m: ShipMemo, fitShip?: string): Next {
  const seat = s.crown!.seat
  const ships = canFit(s)
  if (ships.length) {
    if (fitShip && ships.includes(fitShip)) return { kind: 'fit', ships: [fitShip], owner: ownerOfShip(s, fitShip) === seat ? null : ownerOfShip(s, fitShip) }
    const mine = ships.filter((n) => ownerOfShip(s, n) === seat)
    if (mine.length) return { kind: 'fit', ships: mine, owner: null }
    const owners = [...new Set(ships.map((n) => ownerOfShip(s, n)).filter((o): o is PlayerId => o !== null && o !== seat))]
    if (owners.length) {
      const btn = s.crown!.button
      const owner = owners.length > 1 && btn !== null && owners.includes(btn) ? btn : owners[0]!
      return { kind: 'fit', ships: ships.filter((n) => ownerOfShip(s, n) === owner), owner }
    }
  }
  if (m.bought < buyTarget(s, m) && buyCapacity(s) >= 1) return { kind: 'buy' }
  const reserve = m.reserve ? 2 : 0
  if (treasury(s) - reserve >= LEASE && shipTokenSupply(s) >= 1) return { kind: 'lease' }
  return { kind: 'done' }
}
/** Buying favors are possible between fitting and leasing. */
const inBuyWindow = (s: GameState, m: ShipMemo): boolean => !m.leasing && canFit(s).length === 0 && buyCapacity(s) >= 1

registerCrownPolicy('ops_shipping_action', (c) => {
  const { g, s, options } = c
  const who = c.seat
  const m = writeShip(g)
  const zoneFor = (allowChina: boolean): SeaZone | 'china' => {
    const z = c.mods.zone as SeaZone | 'china' | undefined
    return z && (allowChina || z !== 'china') ? z : placementZone(s, allowChina)
  }
  const named = c.mods.fit as string | undefined
  const nx = peekNext(s, m, named)
  if (nx.kind === 'fit') {
    const zone = zoneFor(false) as SeaZone
    let ships = nx.ships
    if (nx.owner !== null && !(named && ships[0] === named)) {
      // player ships: with ships of both players waiting, the Player Button holder decides (and passes the Button)
      const owners = [...new Set(canFit(s).map((n) => ownerOfShip(s, n)).filter((o): o is PlayerId => o !== null && o !== c.seat))]
      if (owners.length > 1) {
        const o = choosePlayerByButton(g, owners)
        ships = canFit(s).filter((n) => ownerOfShip(s, n) === o)
      }
    }
    const acts: Action[] = ships.map((ship) => ({ type: 'fit', player: who, ship, zone }))
    return freeChoice(acts.length > 1 && nx.owner === null ? [acts[0]!] : acts) // a Crown's ships are interchangeable; a player's are the owner's free choice
  }
  if (nx.kind === 'buy') {
    m.bought++
    return { type: 'buy', player: who, zone: zoneFor(true) }
  }
  if (nx.kind === 'lease') {
    m.leasing = true
    return { type: 'lease', player: who, zone: zoneFor(false) as SeaZone }
  }
  const done = options.find((o) => o.type === 'done')
  if (done) return done
  // the engine insists on spending down to £2: keep leasing (cheapest legal action) even though a favor asked to leave £2 unspent
  const lease = options.find((o) => o.type === 'lease')
  if (lease) {
    m.leasing = true
    return { ...lease, zone: zoneFor(false) }
  }
  return undefined
})

// ───────────────────────────── favors ─────────────────────────────
registerFavor({
  // "Fit a specific ship. If the Crown fits one of your ships, you must always perform this favor if able, and prior to picking the sea zone." (mandatory part)
  id: 'ship_fit_owner_pays',
  text: 'The Crown fits one of your ships: pay the favor (mandatory)',
  cost: -1,
  windows: ['ops_shipping_action'],
  mandatory: true,
  available: (c, player) => {
    const nx = peekNext(c.g.s, readShip(c.g.s))
    return nx.kind === 'fit' && nx.owner === player
  },
  apply(c, player) {
    setMod(c, 'fitPaid', player)
  },
})
registerFavor({
  id: 'ship_fit_specific',
  text: 'Make the Crown fit a specific ship',
  cost: -1,
  windows: ['ops_shipping_action'],
  available: (c) => canFit(c.g.s).length > 0,
  params: (c) => canFit(c.g.s).map((ship) => ({ ship })),
  cubes(c, player, params) {
    // the owner already paid for "the Crown fits one of your ships" in this window: naming the ship is then part of that payment
    return c.mods.fitPaid === player && ownerOfShip(c.g.s, String(params.ship)) === player ? 0 : -1
  },
  apply(c, _p, params) {
    assert(canFit(c.g.s).includes(String(params.ship)), 'that ship cannot be fitted')
    setMod(c, 'fit', String(params.ship))
  },
})
const buyRow = (s: GameState) => climateRow<{ favor_cubes: number; buys_another_company_ship_favor_cubes: number | null }>('buying_company_ships', climateOf(s))
registerFavor({
  // opposite of the climate's default: bull/peacock "Buys a Company ship", stag/bear "Does not buy a Company ship", lion "Buys as many Company ships as you wish"
  id: 'ship_buy_opposite',
  text: 'Force the opposite of the climate\'s default for buying Company ships',
  cost: -1,
  windows: ['ops_shipping_action'],
  available(c) {
    const s = c.g.s
    const m = readShip(s)
    if (m.override !== null || !inBuyWindow(s, m)) return false
    return baseBuys(s) === 1 ? m.bought < 1 : true // "does not buy" only matters while it still would
  },
  params(c) {
    const s = c.g.s
    if (climateOf(s) !== LION) return [{}]
    return Array.from({ length: buyCapacity(s) + 1 }, (_, n) => ({ n }))
  },
  cubes: (c) => buyRow(c.g.s).favor_cubes,
  apply(c, _p, params) {
    const s = c.g.s
    const m = writeShip(c.g)
    const climate = climateOf(s)
    m.override = climate === LION ? Number(params.n) : climate === STAG || climate === BEAR ? 0 : 1
  },
})
registerFavor({
  id: 'ship_buy_another',
  text: 'The Crown buys another Company ship',
  cost: -1,
  windows: ['ops_shipping_action'],
  available: (c) => buyRow(c.g.s).buys_another_company_ship_favor_cubes !== null && inBuyWindow(c.g.s, readShip(c.g.s)),
  cubes: (c) => buyRow(c.g.s).buys_another_company_ship_favor_cubes ?? -1,
  apply(c) {
    writeShip(c.g).extra++
  },
})
registerFavor({
  id: 'ship_leave_two',
  text: 'The Crown must leave £2 unspent',
  cost: -1,
  windows: ['ops_shipping_action'],
  repeatable: false,
  available: (c) => !readShip(c.g.s).reserve && treasury(c.g.s) > LEASE,
  apply(c) {
    writeShip(c.g).reserve = true
  },
})
registerFavor({
  id: 'ship_zone',
  text: 'The Crown fits one ship into the sea zone (or China) of your choice',
  cost: -1,
  windows: ['ops_shipping_action'],
  available: (c) => peekNext(c.g.s, readShip(c.g.s)).kind !== 'done',
  params(c) {
    const s = c.g.s
    const nx = peekNext(s, readShip(s), c.mods.fit as string | undefined)
    const zones: (SeaZone | 'china')[] = ['W', 'S', 'E']
    if (nx.kind === 'buy' && chinaIsOpen(s)) zones.push('china')
    return zones.map((zone) => ({ zone }))
  },
  apply(c, _p, params) {
    assert(['W', 'S', 'E', 'china'].includes(String(params.zone)), 'a sea zone or China')
    setMod(c, 'zone', String(params.zone))
  },
})
