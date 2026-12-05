// Governors and the Administer action (rules p24).
import { LIMITS, OFFICE_DEFS, PRESIDENCY_ZONE } from '../data/index.js'
import { Game, assert } from '../game.js'
import { addBalance, gain, rollCheck, vacate } from '../mech/basic.js'
import { addRegiment, addUnrest, regimentSupply } from '../mech/world.js'
import { dropOfficeBonus, noteOfficeBonus, onRegimentAdded } from '../phases/contracts.js'
import type { PendingHandler } from '../protocol.js'
import type { Action, OfficeId, Presidency, RegionId } from '../types.js'
import { REGIONS, SEA_ZONES } from '../types.js'
import { getSub, presidentOffice, type GovState, type Sub } from './pres_common.js'
import { crownPresHook } from '../crown/pres_hooks.js'
import { diceWord, effect, officeAnchor, officeLabel, payout, playerName, presName, regionName, watchCash, zoneName } from './ops_beats.js'

const officeOf = (r: RegionId): OfficeId => `governor_${r}` as OfficeId
const govRegion = (sub: Sub): RegionId => (sub.active as string).slice(4) as RegionId

/** Ships in the shared pool of extra/Company ships, counting partly built ones. */
function shipPoolUsed(g: Game): number {
  let n = g.s.offices.superintendent_china.ships
  for (const z of SEA_ZONES) n += g.s.extraShips[z] + g.s.companyShips[z]
  for (const r of REGIONS) if (g.s.regions[r].buildingShip) n++
  return n
}
export function adminChoices(g: Game, pres: Presidency, region: RegionId): string[] {
  const rg = g.s.regions[region]
  const out: string[] = []
  if (rg.buildingShip || shipPoolUsed(g) < LIMITS.extraShips) out.push('ship')
  if (regimentSupply(g.s) > 0) out.push('regiment')
  out.push('tax_balance', 'tax_treasury')
  return out
}
const zamindar = (g: Game) => g.s.company.passedLaws.includes('law_zamindar_taxes')

/** Advance a Governor's Administer sequence; returns true when finished. */
export function advanceGovernor(g: Game, sub: Sub): boolean {
  const region = govRegion(sub)
  const off = officeOf(region)
  const gov = (sub.gov ??= { region, started: false, pool: 0, prev: null, taxes: 0, stage: 'roll' } as GovState)
  if (!gov.started) {
    gov.started = true
    gov.pool = (OFFICE_DEFS[off].initialDice ?? 0) + (zamindar(g) ? 1 : 0)
  }
  const holder = g.s.offices[off].holder
  if (holder === null) return true
  if (gov.stage === 'choose') {
    g.pend('pres_admin_choose', holder, `Governor of ${region}: choose a reward for the successful Administer`, { pres: sub.pres, region, choices: adminChoices(g, sub.pres!, region) })
    return false
  }
  if (gov.pool <= 0) return true
  g.pend('pres_admin', holder, `Governor of ${region}: Administer with ${gov.pool} dice remaining?`, { pres: sub.pres, region, pool: gov.pool })
  return false
}

export const administerHandlers: Record<string, PendingHandler> = {
  pres_admin: {
    options(_g, p) {
      return [
        { type: 'administer', player: p.player! },
        { type: 'admin_stop', player: p.player! },
      ]
    },
    apply(g, p, a) {
      const sub = getSub(g)
      const gov = sub.gov!
      const region = gov.region
      if (a.type === 'admin_stop') {
        gov.pool = 0
        return
      }
      assert(a.type === 'administer', 'administer or stop')
      const poolBefore = gov.pool
      const r = rollCheck(g, gov.pool)
      gov.pool -= 1
      const who = playerName(g.s, p.player!)
      const bonus = gov.prev === false ? 2 : 1
      if (g.beatsOn) {
        g.beat(
          'administer_roll',
          {
            player: p.player,
            office: officeOf(region),
            presidency: sub.pres,
            region,
            dice: r.rolls,
            pool: poolBefore,
            poolLeft: gov.pool,
            success: r.result === 'success',
            result: r.result,
          },
          `${who}, Governor of ${regionName(region)}, administers with ${diceWord(poolBefore)}: ${r.result === 'success' ? 'success' : r.result === 'failure' ? 'failure, unrest spreads' : 'a catastrophic failure, the Governor is dismissed'}${gov.pool > 0 && r.result !== 'catastrophe' ? ` (${gov.pool} left for the next try)` : ''}`,
          p.player,
        )
      }
      if (r.result === 'success') {
        gain(g, p.player!, bonus)
        noteOfficeBonus(g, p.player!, officeOf(region), bonus)
        g.log(`Governor of ${region} succeeds: takes £${bonus}`)
        payout(g, 'bank', `player:${p.player}`, bonus, 'governor_pay', `${who}, Governor of ${regionName(region)}, takes £${bonus}${bonus === 2 ? ' (doubled after a failed try)' : ''}`, { player: p.player, region }, p.player!)
        gov.prev = true
        gov.stage = 'choose'
        return
      }
      const n = zamindar(g) ? 2 : 1
      const uBefore = g.s.regions[region].unrest
      addUnrest(g, region, n)
      if (g.s.regions[region].unrest !== uBefore)
        effect(g, 'unrest', `Unrest spreads in ${regionName(region)} (+${g.s.regions[region].unrest - uBefore})`, { region, changes: [{ region, before: uBefore, after: g.s.regions[region].unrest }], cause: 'administer_failed' }, p.player!)
      g.log(`Governor of ${region} ${r.result === 'failure' ? 'fails' : 'suffers a catastrophic failure'}: ${n} unrest in ${region}`)
      gov.prev = false
      if (r.result === 'catastrophe') {
        dropOfficeBonus(g, p.player!, officeOf(region))
        vacate(g, officeOf(region), 'supply')
        effect(g, 'office_lost', `${who} is dismissed as Governor of ${regionName(region)}`, { player: p.player, office: officeOf(region), region, cause: 'catastrophe' }, p.player)
        gov.pool = 0
      }
    },
  },
  pres_admin_choose: {
    options(g, p) {
      const sub = getSub(g)
      return adminChoices(g, sub.pres!, sub.gov!.region).map((choice) => ({ type: 'admin_choice', player: p.player!, choice }) as Action)
    },
    apply(g, p_, a) {
      const sub = getSub(g)
      const gov = sub.gov!
      const pres = sub.pres!
      const region = gov.region
      assert(a.type === 'admin_choice' && adminChoices(g, pres, region).includes(a.choice), 'choose ship, regiment or a tax')
      const rg = g.s.regions[region]
      switch (a.choice) {
        case 'ship':
          if (rg.buildingShip) {
            rg.buildingShip = false
            g.s.companyShips[PRESIDENCY_ZONE[pres]] += 1
            g.log(`Company ship from ${region} sails to the ${PRESIDENCY_ZONE[pres]} zone`)
            effect(g, 'ship_progress', `The Company ship being built in ${regionName(region)} is finished and sails to the ${zoneName(PRESIDENCY_ZONE[pres])} sea`, { player: p_.player, region, presidency: pres, stage: 'launched', zone: PRESIDENCY_ZONE[pres] }, p_.player)
            crownPresHook(g, 'gov_ship', { player: g.s.offices[officeOf(region)].holder, pres })
          } else {
            rg.buildingShip = true
            g.log(`A Company ship is laid down in ${region}`)
            effect(g, 'ship_progress', `A Company ship is laid down in ${regionName(region)}; the next success will finish it`, { player: p_.player, region, presidency: pres, stage: 'laid_down' }, p_.player)
          }
          break
        case 'regiment':
          {
            const added = addRegiment(g, pres)
            effect(g, 'regiment_commissioned', `A regiment is commissioned into the Army of ${presName(pres)}`, { player: p_.player, region, presidency: pres }, p_.player)
            if (added) watchCash(g, 'foundry', 'The Foundry', () => onRegimentAdded(g, 1))
          }
          g.log(`A regiment is commissioned into the Army of ${pres}`)
          crownPresHook(g, 'gov_regiment', { player: g.s.offices[officeOf(region)].holder, pres })
          break
        default: {
          if (a.choice === 'tax_balance') addBalance(g, 2)
          else g.s.offices[presidentOffice(pres)].treasury += 2
          payout(
            g,
            `region:${region}`,
            a.choice === 'tax_balance' ? 'balance' : officeAnchor(presidentOffice(pres)),
            2,
            'governor_tax',
            `${playerName(g.s, p_.player!)}, Governor of ${regionName(region)}, taxes the region: £2 to ${a.choice === 'tax_balance' ? 'the Company Balance' : `the ${officeLabel(presidentOffice(pres))}'s treasury`}`,
            { player: p_.player, region, presidency: pres },
            p_.player,
          )
          gov.taxes += 1
          if (a.choice === 'tax_treasury') crownPresHook(g, 'gov_tax', { player: g.s.offices[officeOf(region)].holder, pres })
          g.log(`Governor of ${region} taxes: £2 to the ${a.choice === 'tax_balance' ? 'Company Balance' : "President's treasury"}`)
          if (gov.taxes > 1) {
            const uBefore = g.s.regions[region].unrest
            addUnrest(g, region, 1)
            if (g.s.regions[region].unrest !== uBefore)
              effect(g, 'unrest', `Taxing ${regionName(region)} again stirs up unrest there`, { region, changes: [{ region, before: uBefore, after: g.s.regions[region].unrest }], cause: 'repeated_tax' }, p_.player)
            g.log(`Repeated tax: unrest in ${region}`)
          }
        }
      }
      gov.stage = 'roll'
    },
  },
}
