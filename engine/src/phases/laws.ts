// Law effects (law cards: docs/text/asset_John_Company_Cards_(Bridge,_Fronts).txt).
// Persistent laws are simply "in effect" while their id is in s.company.passedLaws (other modules read it):
//   law_calico_acts (Revenue penalty), law_board_of_control + law_military_oversight (windows in contracts.ts), law_inclosure_acts (Bonuses),
//   law_tenure_limits (London), law_sepoy_recruitment, law_ship_subsidy, law_trade_regulations, law_zamindar_taxes, law_treasure_reform,
//   law_industry_subsidy, law_writer_privileges / law_writer_graft_reform, law_window_tax_repeal, law_royal_protection,
//   law_company_aids_government, law_masses_demand_franchise (Parliament), law_governor_general (office changes below), law_deregulation.
// Immediate effects ("when passed" / "if passed" / "if failed") are implemented here: lawPassedAdvance / lawFailedAdvance.
// Pending kinds: parl_war_ship, parl_war_army.
import { DEBT, HOME_REGION, LAWS, STANDING } from '../data/index.js'
import { Game, assert } from '../game.js'
import { addRegiment, addUnrest, controlledRegions } from '../mech/world.js'
import { adjustStanding, gain, vacate } from '../mech/basic.js'
import type { PendingHandler } from '../protocol.js'
import type { OfficeId, SeaZone } from '../types.js'
import { PRESIDENCIES } from '../types.js'
import { beginHire, createChinaOffice, enactGovernorGeneral, onRegimentAdded } from './contracts.js'
import { foreignInvasionByStormAuto, resolveTurmoil } from './events.js'
import { consAdvance, consStart } from './parliament_policy.js'
import { act, discardPassedLaw, inEffect, pctx, targetItems } from './parliament_util.js'

export { discardPassedLaw, inEffect as lawInEffect }

/** Place a passed law among the passed laws (order matters: the most recent extra action wins). */
export function placeLaw(g: Game, id: string): void {
  g.s.company.passedLaws.push(id)
  g.log(`${LAWS[id]!.name} is passed`)
}

// ───────────────────────────── Deregulation (special session) ─────────────────────────────
export function applyDeregulation(g: Game): void {
  const c = g.s.company
  const half = Math.floor(c.debt / 2)
  c.debt -= half
  c.standing = STANDING.special
  c.deregulated = true
  discardPassedLaw(g, 'law_industry_subsidy')
  placeLaw(g, 'law_deregulation')
  g.log(`Deregulation: Debt lowered by ${half} (now ${c.debt}), Standing moves to S; the Company loses its trade monopoly`)
}

// ───────────────────────────── war ─────────────────────────────
const ZONES: SeaZone[] = ['W', 'S', 'E']
function shipCandidates(g: Game): string[] {
  const s = g.s
  const out: string[] = []
  for (const [name, sh] of Object.entries(s.ships)) if (sh.location === 'W' || sh.location === 'S' || sh.location === 'E' || sh.location === 'china' || (typeof sh.location === 'string' && sh.location.startsWith('firm:'))) out.push(`ship:${name}`)
  for (const z of ZONES) if (s.companyShips[z] > 0) out.push(`company:${z}`)
  if (s.offices.superintendent_china.ships > 0) out.push('company:china')
  return out
}
function armyCandidates(g: Game): string[] {
  const out: string[] = []
  for (const a of PRESIDENCIES) {
    const ps = g.s.armies[a].pieces
    if (ps.some((p) => p.kind === 'regiment')) out.push(`regiment:${a}`)
    const owners = [...new Set(ps.filter((p) => p.kind === 'officer').map((p) => (p as { owner: number }).owner))].sort((x, y) => x - y)
    for (const o of owners) out.push(`officer:${a}:${o}`)
  }
  return out
}
function removeShip(g: Game, item: string): void {
  const s = g.s
  if (item.startsWith('ship:')) {
    const sh = s.ships[item.slice(5)]
    assert(sh && (['W', 'S', 'E', 'china'].includes(sh.location as string) || (sh.location as string).startsWith('firm:')), 'no such ship at sea')
    sh.location = 'yard'
    sh.fatigued = false
    g.log(`War: ship ${item.slice(5)} is returned to its shipyard`)
  } else if (item === 'company:china') {
    assert(s.offices.superintendent_china.ships > 0, 'no Company ship in China')
    s.offices.superintendent_china.ships--
    g.log('War: a Company ship in China is returned to the supply')
  } else {
    const z = item.slice(8) as SeaZone
    assert(ZONES.includes(z) && s.companyShips[z] > 0, 'no such Company ship')
    s.companyShips[z]--
    g.log(`War: a Company ship in zone ${z} is returned to the supply`)
  }
}
function removeArmyPiece(g: Game, item: string): void {
  const [kind, army, owner] = item.split(':') as [string, (typeof PRESIDENCIES)[number], string | undefined]
  const ps = g.s.armies[army].pieces
  const idxs = ps.map((p, i) => ({ p, i })).filter(({ p }) => (kind === 'regiment' ? p.kind === 'regiment' : p.kind === 'officer' && p.owner === Number(owner)))
  assert(idxs.length > 0, 'no such army piece')
  const pick = idxs.find(({ p }) => p.exhausted) ?? idxs[0]! // exhausted pieces go first (they are of least use)
  ps.splice(pick.i, 1)
  g.log(`War: ${kind}${owner !== undefined ? ` of player ${owner}` : ''} in the Army of ${army} is returned to the supply`)
}

// ───────────────────────────── immediate effects ─────────────────────────────
interface Fx {
  stage?: string
  left?: number
}
const fxOf = (g: Game): Fx | undefined => pctx(g).fx as Fx | undefined
const endFx = (g: Game) => delete pctx(g).fx

/** Immediate effects of a passed law. Returns true when finished; may pend (false). */
export function lawPassedAdvance(g: Game, id: string): boolean {
  const s = g.s
  const c = pctx(g)
  switch (id) {
    case 'law_calico_acts':
      for (const p of s.players) {
        const n = targetItems(s, p.id, 'manufacturing').length
        if (n > 0) {
          gain(g, p.id, 2 * n)
          g.log(`Calico Acts: player ${p.id} gains £${2 * n}`)
        }
      }
      return true
    case 'law_envoy_to_china':
      if (!fxOf(g)) {
        c.fx = {}
        if (!s.offices.superintendent_china.inPlay) {
          createChinaOffice(g)
          beginHire(g, 'superintendent_china')
          if (s.pending) return false
        }
      }
      endFx(g)
      return true
    case 'law_army_spending':
      for (const a of PRESIDENCIES) for (let i = 0; i < 2; i++) if (addRegiment(g, a)) onRegimentAdded(g, 1) // Foundry
      g.log('Army Spending: two regiments are placed in each Army')
      return true
    case 'law_debt_restructure':
      s.company.debt = 0
      g.log('Debt Restructure: Company Debt is lowered to the leftmost space')
      return true
    case 'law_governor_general':
      enactGovernorGeneral(g)
      return true
    case 'law_writer_privileges':
      discardPassedLaw(g, 'law_writer_graft_reform')
      return true
    case 'law_writer_graft_reform':
      discardPassedLaw(g, 'law_writer_privileges')
      return true
    case 'law_company_aids_government':
      if (s.company.shareValue < 3) {
        s.company.shareValue++
        g.log(`Company Aids Government: Company shares are now worth ±${s.company.shareValue} VP`)
      }
      return true
    case 'law_public_demands_impeachment': {
      const t = c.impeach as OfficeId | null | undefined
      if (t && s.offices[t].holder !== null) vacate(g, t, 'supply')
      return true
    }
    case 'law_relief_demanded_for_indian_famine': {
      if (!c.cons) {
        g.log('Relief Demanded: the policy consequence is enacted a second time')
        consStart(g, s.parliament.current!.policyIndex, !!c.extraWindow)
      }
      if (!consAdvance(g)) return false
      delete c.cons
      return true
    }
    case 'law_war_against_france': {
      let fx = fxOf(g)
      if (!fx) c.fx = fx = { stage: 'ships', left: Math.min(3, shipCandidates(g).length) }
      if (fx.stage === 'ships') {
        if ((fx.left ?? 0) > 0 && shipCandidates(g).length > 0) {
          g.pend('parl_war_ship', s.parliament.pm, `Player ${s.parliament.pm}: War Against France: choose a ship to return (${fx.left} left)`, { candidates: shipCandidates(g), left: fx.left })
          return false
        }
        fx.stage = 'army'
        fx.left = Math.min(3, countArmy(g))
      }
      if ((fx.left ?? 0) > 0 && armyCandidates(g).length > 0) {
        g.pend('parl_war_army', s.parliament.pm, `Player ${s.parliament.pm}: War Against France: choose an officer or regiment to return (${fx.left} left)`, { candidates: armyCandidates(g), left: fx.left })
        return false
      }
      endFx(g)
      return true
    }
    default:
      return true // persistent effect only, nothing happens now
  }
}
function countArmy(g: Game): number {
  let n = 0
  for (const a of PRESIDENCIES) n += g.s.armies[a].pieces.filter((p) => p.kind === 'regiment' || p.kind === 'officer').length
  return n
}

/** "If failed" effects (dilemmas). */
export function lawFailedAdvance(g: Game, id: string): boolean {
  const s = g.s
  switch (id) {
    case 'law_public_demands_impeachment':
      adjustStanding(g, -1, 'Public Demands Impeachment! failed')
      return true
    case 'law_relief_demanded_for_indian_famine': {
      for (const a of PRESIDENCIES) resolveTurmoil(g, HOME_REGION[a]) // Turmoil event in each home region
      for (const r of controlledRegions(s)) addUnrest(g, r, 1)
      g.log('One unrest is added to every Company-controlled region')
      return true
    }
    case 'law_war_against_france': {
      const regions = foreignInvasionByStormAuto(g)
      if (regions.length === 0) g.log('War Against France failed: no storm shown, no invasion occurs')
      return true
    }
    default:
      return true // masses_demand_franchise: "nothing happens"
  }
}

export const lawHandlers: Record<string, PendingHandler> = {
  parl_war_ship: {
    options: (_g, pd) => (pd.data.candidates as string[]).map((c) => act('parl_war_ship', pd.player!, { item: c })),
    apply(g, pd, a) {
      assert(a.type === 'parl_war_ship', 'expected parl_war_ship')
      assert(shipCandidates(g).includes(a.item), 'not a ship that can be returned')
      removeShip(g, a.item)
      fxOf(g)!.left!--
    },
  },
  parl_war_army: {
    options: (_g, pd) => (pd.data.candidates as string[]).map((c) => act('parl_war_army', pd.player!, { item: c })),
    apply(g, pd, a) {
      assert(a.type === 'parl_war_army', 'expected parl_war_army')
      assert(armyCandidates(g).includes(a.item), 'not an army piece that can be returned')
      removeArmyPiece(g, a.item)
      fxOf(g)!.left!--
    },
  },
}
void DEBT
