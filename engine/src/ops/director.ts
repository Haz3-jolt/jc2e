// Director of Trade (Special Envoy, transfers; rules p18) or, when the Governor General is in play, the Governor General (Govern; rules p26).
//
// DIRECTOR OF TRADE  (office director_of_trade, treasury offices.director_of_trade.treasury)
//   ops_director_action    {type:'envoy', spend:N} | {type:'done'}      Special Envoy: N dice for £N, no penalty (repeatable).
//                                                                      Only offered if China can be opened or a closed order exists in a region the Company does not control.
//   ops_director_envoy     {type:'open_china'} | {type:'open_order', order}   choice after a successful check
//   ops_director_transfer  {type:'transfer_writer', from, to, owner} |
//                          {type:'transfer_ship', kind:'player'|'extra'|'company', ship?, from, to} | {type:'done'}   (at most two transfers)
//   Writers move between Presidency writer boxes (s.writers). Ships move between sea zones W/S/E; `kind` says which kind of ship:
//   'player' = a fitted player ship (named; its fatigue flag is kept), 'extra' = a leased extra ship, 'company' = a Company ship.
//   The China office ("as if it were a sea zone") is a legal source/destination for Company ships only (its ship count is a plain number).
//   Catastrophic failure: the officeholder returns to supply and the office takes no further actions.
//
// GOVERNOR GENERAL  (office governor_general, uses the Director of Trade treasury, which the parliament module moves into offices.governor_general.treasury)
//   Takes the Director's place in the ribbon. First +£3 Balance per Company-controlled region. Then Govern any number of times, but at most one
//   success per turn. The GG does NOT take Special Envoy or transfers (the rulebook gives the GG card only the Govern action; assumption, see NOTES).
//   ops_gg_action  {type:'govern', spend:N} | {type:'done'}
//   ops_gg_choice  one per controlled region after a success:
//                  {type:'ship', zone} | {type:'regiment', army} | {type:'tax', to:'balance'|OfficeId, region}
import { OFFICE_DEFS, REGION_DEFS } from '../data/index.js'
import { assert } from '../game.js'
import { addBalance, gain, rollCheck, vacate } from '../mech/basic.js'
import { addUnrest, regimentSupply } from '../mech/world.js'
import type { Game } from '../game.js'
import type { OpUnit } from '../protocol.js'
import type { Action, OfficeId, PlayerId, Presidency, RegionId, SeaZone } from '../types.js'
import { PRESIDENCIES } from '../types.js'
import { onRegimentAdded } from '../phases/contracts.js'
import { beginHire, createChinaOffice, dropOfficeBonus, noteOfficeBonus } from '../phases/contracts.js'
import { amounts, controlled, placeCompanyShip, placeableZones, shipTokenSupply, sub, treasuryOffices, type ShipPlace } from './ops_helpers.js'
import { REGIONS } from '../types.js'
import { openOrderById } from '../mech/world.js'
import { watchCash, diceWord, effect, officeAnchor, officeLabel, orderLabel, orderRegion, payout, playerName, presName, regionName, zoneName } from './ops_beats.js'

const dieWord = diceWord
/** unrest +n in each of `regions` (capped by the cube supply like addUnrest), reported as one beat. */
function unrestAll(g: Game, regions: RegionId[], n: number, cause: string, text: string, actor: PlayerId | null): void {
  const before = regions.map((r) => g.s.regions[r].unrest)
  for (const r of regions) addUnrest(g, r, n)
  if (!g.beatsOn) return
  const changes = regions.map((r, i) => ({ region: r, before: before[i]!, after: g.s.regions[r].unrest })).filter((c) => c.after !== c.before)
  if (changes.length) effect(g, 'unrest', text, { changes, cause }, actor)
}

interface Sub {
  stage?: 'envoy' | 'transfers' | 'govern'
  transfers?: number
  choose?: 'envoy'
  // governor general
  governed?: boolean
  choices?: number
  taxed?: RegionId[]
  finished?: boolean
}

const isGG = (g: Game) => g.s.offices.governor_general.inPlay
const officeId = (g: Game): OfficeId => (isGG(g) ? 'governor_general' : 'director_of_trade')

// ───────────────────────── Director of Trade ─────────────────────────
/** Closed orders in regions the Company does not control. */
export function openableOrders(g: Game): string[] {
  const out: string[] = []
  for (const r of REGIONS) {
    if (g.s.regions[r].controlled) continue
    for (const id of REGION_DEFS[r].orders) if (g.s.orders[id]!.closed) out.push(id)
  }
  return out
}
export function chinaCanOpen(g: Game): boolean {
  return !g.s.company.chinaOpen && !g.s.offices.superintendent_china.inPlay
}
function envoyUseful(g: Game): boolean {
  return chinaCanOpen(g) || openableOrders(g).length > 0
}

function transferOptions(g: Game, who: PlayerId): Action[] {
  const s = g.s
  const out: Action[] = []
  for (const from of PRESIDENCIES) {
    for (const owner of [...new Set(s.writers[from])]) {
      for (const to of PRESIDENCIES) if (to !== from) out.push({ type: 'transfer_writer', player: who, from, to, owner })
    }
  }
  const china = s.offices.superintendent_china
  const places: ShipPlace[] = placeableZones(s)
  for (const from of places) {
    const dests = places.filter((d) => d !== from)
    if (from === 'china') {
      if (china.ships > 0) for (const to of dests) out.push({ type: 'transfer_ship', player: who, kind: 'company', from, to })
      continue
    }
    for (const [name, sh] of Object.entries(s.ships)) {
      if (sh.location !== from) continue
      for (const to of dests) if (to !== 'china') out.push({ type: 'transfer_ship', player: who, kind: 'player', ship: name, from, to })
    }
    if (s.extraShips[from] > 0) for (const to of dests) if (to !== 'china') out.push({ type: 'transfer_ship', player: who, kind: 'extra', from, to })
    if (s.companyShips[from] > 0) for (const to of dests) out.push({ type: 'transfer_ship', player: who, kind: 'company', from, to })
  }
  return out
}

function directorAdvance(g: Game, who: PlayerId): boolean {
  const s = g.s
  const c = sub<Sub>(g)
  const off = s.offices.director_of_trade
  if (c.finished) return true
  if (!c.stage) {
    c.stage = 'envoy'
    c.transfers = 0
  }
  if (c.choose === 'envoy') {
    g.pend('ops_director_envoy', who, 'Special Envoy succeeded: open trade with China or open a closed order', {
      china: chinaCanOpen(g),
      orders: openableOrders(g),
    })
    return false
  }
  if (c.stage === 'envoy') {
    if (off.treasury >= 1 && envoyUseful(g)) {
      g.pend('ops_director_action', who, `Director of Trade: Special Envoy (treasury £${off.treasury})?`, { treasury: off.treasury })
      return false
    }
    c.stage = 'transfers'
  }
  if ((c.transfers ?? 0) < 2 && transferOptions(g, who).length > 0) {
    g.pend('ops_director_transfer', who, `Director of Trade: transfer a writer or ship (${c.transfers}/2 used), or stop`, { used: c.transfers })
    return false
  }
  return true
}

// ───────────────────────── Governor General ─────────────────────────
function ggAdvance(g: Game, who: PlayerId): boolean {
  const s = g.s
  const c = sub<Sub>(g)
  const off = s.offices.governor_general
  if (!c.stage) {
    c.stage = 'govern'
    c.governed = false
    c.choices = 0
    c.taxed = []
    const n = controlled(s).length
    addBalance(g, 3 * n)
    g.log(`Governor General: Company Balance +£${3 * n} (${n} Company-controlled regions)`)
    payout(g, 'bank', 'balance', 3 * n, 'governor_general_base', `The Governor General brings in £3 for each of the ${n} Company-controlled region${n === 1 ? '' : 's'}: £${3 * n} into the Company Balance`, { regions: controlled(s) }, who)
  }
  if (c.finished) return true
  if ((c.choices ?? 0) > 0) {
    g.pend('ops_gg_choice', who, `Governor General: choose a benefit for a Company-controlled region (${c.choices} left)`, { left: c.choices })
    return false
  }
  if (c.governed || off.treasury < 1 || controlled(s).length === 0) return true
  g.pend('ops_gg_action', who, `Governor General: Govern (treasury £${off.treasury})?`, { treasury: off.treasury })
  return false
}

function ggChoiceOptions(g: Game, who: PlayerId): Action[] {
  const s = g.s
  const c = sub<Sub>(g)
  const out: Action[] = []
  if (shipTokenSupply(s) > 0) for (const zone of placeableZones(s)) out.push({ type: 'ship', player: who, zone })
  if (regimentSupply(s) > 0) for (const army of PRESIDENCIES) out.push({ type: 'regiment', player: who, army })
  const regions = controlled(s).filter((r) => !(c.taxed ?? []).includes(r))
  const targets: ('balance' | OfficeId)[] = ['balance', ...treasuryOffices(s, 'governor_general')]
  for (const to of targets) for (const region of regions) out.push({ type: 'tax', player: who, to, region })
  return out
}

const unit: OpUnit = {
  id: 'director',
  advance(g) {
    const id = officeId(g)
    const who = g.s.offices[id].holder
    if (who === null) return true
    return id === 'governor_general' ? ggAdvance(g, who) : directorAdvance(g, who)
  },
  handlers: {
    // ─── Director of Trade ───
    ops_director_action: {
      options(g, p) {
        const who = p.player!
        const out: Action[] = amounts(g.s.offices.director_of_trade.treasury).map((spend) => ({ type: 'envoy', player: who, spend }))
        out.push({ type: 'done', player: who })
        return out
      },
      apply(g, p, a) {
        const s = g.s
        const c = sub<Sub>(g)
        const off = s.offices.director_of_trade
        if (a.type === 'done') {
          c.stage = 'transfers'
          return
        }
        assert(a.type === 'envoy', 'envoy or done')
        assert(Number.isInteger(a.spend) && a.spend >= 1 && a.spend <= off.treasury, 'bad spend')
        assert(envoyUseful(g), 'Special Envoy would have no effect')
        off.treasury -= a.spend
        const r = rollCheck(g, a.spend)
        if (g.beatsOn) {
          const who = playerName(s, p.player!)
          g.beat(
            'trade_roll',
            {
              player: p.player,
              office: 'director_of_trade',
              action: 'special_envoy',
              dice: r.rolls,
              pool: a.spend,
              spent: a.spend,
              successes: r.successes,
              success: r.result === 'success',
              result: r.result,
              flows: [{ from: officeAnchor('director_of_trade'), to: 'bank', amount: a.spend, reason: 'special_envoy' }],
            },
            `${who}, Director of Trade, sends a Special Envoy: spends £${a.spend} and rolls ${dieWord(a.spend)}: ${r.result === 'success' ? 'success, a closed order or China can be opened' : r.result === 'failure' ? 'the envoy fails' : 'a catastrophic failure, the Director is dismissed'}`,
            p.player,
          )
        }
        if (r.result === 'success') {
          g.log(`Special Envoy (£${a.spend}) succeeds`)
          c.choose = 'envoy'
        } else if (r.result === 'failure') {
          g.log(`Special Envoy (£${a.spend}) fails`)
        } else {
          g.log(`Special Envoy (£${a.spend}) fails catastrophically`)
          vacate(g, 'director_of_trade', 'supply')
          effect(g, 'office_lost', `${playerName(s, p.player!)} is dismissed as Director of Trade`, { player: p.player, office: 'director_of_trade', cause: 'catastrophe' }, p.player)
          c.finished = true
        }
        void p
      },
    },
    ops_director_envoy: {
      options(g, p) {
        const who = p.player!
        const out: Action[] = []
        if (chinaCanOpen(g)) out.push({ type: 'open_china', player: who })
        for (const order of openableOrders(g)) out.push({ type: 'open_order', player: who, order })
        return out
      },
      apply(g, _p, a) {
        const c = sub<Sub>(g)
        if (a.type === 'open_china') {
          assert(chinaCanOpen(g), 'China is already open')
          delete c.choose
          createChinaOffice(g)
          g.log('The Director of Trade opens trade with China')
          effect(g, 'china_opened', 'The Director of Trade opens trade with China: the Superintendent of Trade in China is now an office', { player: _p.player }, _p.player)
          beginHire(g, 'superintendent_china')
        } else {
          assert(a.type === 'open_order' && openableOrders(g).includes(a.order), 'cannot open that order')
          delete c.choose
          openOrderById(g, a.order)
          g.log(`The Director of Trade opens order ${a.order}`)
          effect(g, 'order_opened', `The Director of Trade reopens ${orderLabel(a.order)}`, { player: _p.player, order: a.order, region: orderRegion(a.order) }, _p.player)
        }
      },
    },
    ops_director_transfer: {
      options(g, p) {
        return [...transferOptions(g, p.player!), { type: 'done', player: p.player! }]
      },
      apply(g, p, a) {
        const s = g.s
        const c = sub<Sub>(g)
        if (a.type === 'done') {
          c.transfers = 2
          return
        }
        const legal = transferOptions(g, p.player!)
        const key = (x: Action) => JSON.stringify([x.type, x.kind, x.ship, x.from, x.to, x.owner])
        assert(legal.some((x) => key(x) === key(a)), `illegal transfer ${JSON.stringify(a)}`)
        if (a.type === 'transfer_writer') {
          const box = s.writers[a.from as Presidency]
          box.splice(box.indexOf(a.owner), 1)
          s.writers[a.to as Presidency].push(a.owner)
          g.log(`Writer of player ${a.owner} moves from ${a.from} to ${a.to}`)
          effect(g, 'writer_moved', `${playerName(s, a.owner)}'s writer moves from the ${presName(a.from)} box to the ${presName(a.to)} box`, { player: a.owner, from: a.from, to: a.to }, p.player)
        } else {
          const china = s.offices.superintendent_china
          if (a.kind === 'player') s.ships[a.ship]!.location = a.to as SeaZone
          else if (a.kind === 'extra') {
            s.extraShips[a.from as SeaZone]--
            s.extraShips[a.to as SeaZone]++
          } else {
            if (a.from === 'china') china.ships--
            else s.companyShips[a.from as SeaZone]--
            if (a.to === 'china') china.ships++
            else s.companyShips[a.to as SeaZone]++
          }
          g.log(`A ${a.kind} ship moves from ${a.from} to ${a.to}`)
          effect(
            g,
            'ship_moved',
            `${a.kind === 'player' ? `The ship ${a.ship}` : a.kind === 'extra' ? 'An extra ship' : 'A Company ship'} moves from ${a.from === 'china' ? 'China' : `the ${zoneName(a.from)} sea`} to ${a.to === 'china' ? 'China' : `the ${zoneName(a.to)} sea`}`,
            { kind: a.kind, ship: a.ship ?? null, from: a.from, to: a.to },
            p.player,
          )
        }
        c.transfers = (c.transfers ?? 0) + 1
      },
    },
    // ─── Governor General ───
    ops_gg_action: {
      options(g, p) {
        const out: Action[] = amounts(g.s.offices.governor_general.treasury).map((spend) => ({ type: 'govern', player: p.player!, spend }))
        out.push({ type: 'done', player: p.player! })
        return out
      },
      apply(g, p, a) {
        const s = g.s
        const c = sub<Sub>(g)
        const off = s.offices.governor_general
        if (a.type === 'done') {
          c.finished = true
          return
        }
        assert(a.type === 'govern', 'govern or done')
        assert(!c.governed, 'already governed successfully this turn')
        assert(Number.isInteger(a.spend) && a.spend >= 1 && a.spend <= off.treasury, 'bad spend')
        const regions = controlled(s)
        assert(regions.length > 0, 'no Company-controlled regions')
        off.treasury -= a.spend
        const r = rollCheck(g, a.spend)
        const sixes = r.rolls.filter((x) => x === 6).length
        if (g.beatsOn) {
          g.beat(
            'administer_roll',
            {
              player: p.player,
              office: 'governor_general',
              action: 'govern',
              dice: r.rolls,
              pool: a.spend,
              sixes,
              success: r.result === 'success',
              result: r.result,
              flows: [{ from: officeAnchor('governor_general'), to: 'bank', amount: a.spend, reason: 'govern' }],
            },
            `${playerName(s, p.player!)}, Governor General, governs: spends £${a.spend} and rolls ${dieWord(a.spend)}${sixes ? ` (${sixes} six${sixes === 1 ? '' : 'es'} stir up unrest everywhere)` : ''}: ${r.result === 'success' ? 'success' : r.result === 'failure' ? 'failure, unrest spreads' : 'a catastrophic failure, the Governor General is dismissed'}`,
            p.player,
          )
        }
        for (let i = 0; i < sixes; i++) unrestAll(g, regions, 1, 'govern_six', 'A six was rolled: unrest +1 in every Company-controlled region', p.player!)
        if (sixes) g.log(`Govern: ${sixes} six(es) rolled, unrest +${sixes} in each Company-controlled region`)
        if (r.result === 'success') {
          const zam = s.company.passedLaws.includes('law_zamindar_taxes') ? 3 : 0 // Zamindar Taxes: +£3 on a successful Govern
          gain(g, p.player!, regions.length + zam)
          noteOfficeBonus(g, p.player!, 'governor_general', regions.length + zam)
          c.governed = true
          c.choices = regions.length
          g.log(`Govern succeeds: Governor General takes £${regions.length + zam}`)
          payout(g, 'bank', `player:${p.player}`, regions.length + zam, 'govern_pay', `The Governor General takes £${regions.length + zam} (£1 per Company-controlled region${zam ? ' plus £3 from Zamindar Taxes' : ''})`, { player: p.player }, p.player!)
        } else {
          const u = s.company.passedLaws.includes('law_zamindar_taxes') ? 2 : 1 // Zamindar Taxes: failed Govern places 2 unrest
          unrestAll(g, regions, u, 'govern_failed', `The Governor General's failed Govern adds ${u} unrest to every Company-controlled region`, p.player!)
          g.log(`Govern ${r.result === 'failure' ? 'fails' : 'fails catastrophically'}: unrest +${u} in each Company-controlled region`)
          if (r.result === 'catastrophe') {
            dropOfficeBonus(g, p.player!, 'governor_general')
            vacate(g, 'governor_general', 'supply')
            effect(g, 'office_lost', `${playerName(s, p.player!)} is dismissed as Governor General`, { player: p.player, office: 'governor_general', cause: 'catastrophe' }, p.player)
            c.finished = true
          }
        }
      },
    },
    ops_gg_choice: {
      options(g, p) {
        return ggChoiceOptions(g, p.player!)
      },
      apply(g, p, a) {
        const s = g.s
        const c = sub<Sub>(g)
        assert(a.type === 'ship' || a.type === 'regiment' || a.type === 'tax', 'ship, regiment or tax')
        const legal = ggChoiceOptions(g, p.player!)
        const key = (x: Action) => JSON.stringify([x.type, x.zone, x.army, x.to, x.region])
        assert(legal.some((x) => key(x) === key(a)), `illegal choice ${JSON.stringify(a)}`)
        if (a.type === 'ship') {
          placeCompanyShip(g, a.zone as ShipPlace)
          g.log(`Governor General's Shipbuilding: Company ship placed in ${a.zone}`)
          effect(g, 'ship_placed', `The Governor General's shipbuilding puts a Company ship in ${a.zone === 'china' ? 'China' : `the ${zoneName(a.zone)} sea`}`, { player: p.player, zone: a.zone }, p.player)
        } else if (a.type === 'regiment') {
          s.armies[a.army as Presidency].pieces.push({ kind: 'regiment', exhausted: false })
          g.log(`Governor General commissions a regiment in the Army of ${a.army}`)
          effect(g, 'regiment_commissioned', `The Governor General commissions a regiment into the Army of ${presName(a.army)}`, { player: p.player, presidency: a.army }, p.player)
          watchCash(g, 'foundry', 'The Foundry', () => onRegimentAdded(g, 1))
        } else {
          if (a.to === 'balance') addBalance(g, 2)
          else s.offices[a.to as OfficeId].treasury += 2
          payout(
            g,
            `region:${a.region}`,
            a.to === 'balance' ? 'balance' : officeAnchor(a.to as OfficeId),
            2,
            'governor_general_tax',
            `The Governor General taxes ${regionName(a.region)}: £2 to ${a.to === 'balance' ? 'the Company Balance' : `the ${officeLabel(a.to as OfficeId)}'s treasury`}`,
            { region: a.region, player: p.player },
            p.player,
          )
          unrestAll(g, [a.region as RegionId], 1, 'tax', `The tax stirs up unrest in ${regionName(a.region)}`, p.player!)
          ;(c.taxed ??= []).push(a.region as RegionId)
          g.log(`Governor General's Tax: £2 to ${a.to === 'balance' ? 'the Company Balance' : OFFICE_DEFS[a.to as OfficeId].name}, unrest +1 in ${a.region}`)
        }
        c.choices = (c.choices ?? 1) - 1
      },
    },
  },
}
export default unit
