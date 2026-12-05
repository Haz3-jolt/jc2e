// Parliament's cross-module contract implementations (see phases/contracts.ts):
//  - enactGovernorGeneral (rules p26)
//  - boardOfControlWindow / militaryOversightWindow: decision windows the Company Operation units call right after an office has acted.
// contracts.ts holds thin wrappers around these (the import cycle is harmless: everything is called at run time only).
import { OFFICE_DEFS } from '../data/index.js'
import { Game, assert } from '../game.js'
import { officeName, vacate } from '../mech/basic.js'
import type { PendingHandler } from '../protocol.js'
import type { OfficeId, PlayerId, Presidency } from '../types.js'
import { PRESIDENCIES } from '../types.js'
import { nepotismWaived } from './contracts.js'
import { act, inEffect } from './parliament_util.js'

const GOVERNORS = (Object.keys(OFFICE_DEFS) as OfficeId[]).filter((o) => OFFICE_DEFS[o].kind === 'governor')

function ext(g: Game): Record<string, any> {
  return (g.s.ext.parliament ??= {})
}

// ───────────────────────────── Governor General ─────────────────────────────
/** All Governors retire to pensioner, overlays and partly built Company ships are removed, the Director of Trade becomes Governor General. */
export function enactGovernorGeneralImpl(g: Game): void {
  const s = g.s
  for (const o of GOVERNORS) {
    const off = s.offices[o]
    if (off.holder !== null) {
      s.pensioners.push(off.holder)
      g.log(`${officeName(o)} (player ${off.holder}) becomes a pensioner`)
    }
    off.holder = null
    off.fatigue = 0
    off.treasury = 0
    off.inPlay = false
  }
  for (const r of Object.values(s.regions)) r.buildingShip = false
  const dot = s.offices.director_of_trade
  const gg = s.offices.governor_general
  gg.inPlay = true
  gg.holder = dot.holder
  gg.fatigue = dot.fatigue
  gg.treasury += dot.treasury
  gg.ships = dot.ships
  dot.inPlay = false
  dot.holder = null
  dot.fatigue = 0
  dot.treasury = 0
  dot.ships = 0
  g.log(`The Governor General is created${gg.holder !== null ? ` (player ${gg.holder})` : ' (vacant; the Chairman will hire)'}`)
}

// ───────────────────────────── Board of Control ─────────────────────────────
/**
 * Call right after `afterOffice` (anything except the Chairman) finished acting. Returns true when there is nothing (more) to do;
 * otherwise a decision for the Prime Minister is pending and false is returned; call again after it has been answered.
 */
export function boardOfControlWindowImpl(g: Game, afterOffice: OfficeId): boolean {
  const s = g.s
  if (!inEffect(s, 'law_board_of_control') || afterOffice === 'chairman') return true
  const e = ext(g)
  if (e.bocUsedTurn === s.turn) return true
  const key = `${s.turn}:${afterOffice}`
  if (e.bocKey === key) return true
  const off = s.offices[afterOffice]
  if (!off.inPlay || off.holder === null) return true
  e.bocKey = key
  g.pend('parl_boc', s.parliament.pm, `Player ${s.parliament.pm} (Prime Minister): Board of Control: remove ${officeName(afterOffice)} (player ${off.holder})?`, {
    office: afterOffice,
    holder: off.holder,
  })
  return false
}

// ───────────────────────────── Military Oversight ─────────────────────────────
interface MoState {
  turn: number
  stage: 'demote' | 'appoint' | 'consent' | 'done'
  army?: Presidency
  oldCommander?: PlayerId
  cand?: PlayerId
  consenters?: PlayerId[]
  ci?: number
  refused?: PlayerId[]
}
const mo = (g: Game) => ext(g).mo as MoState
function officerOwners(g: Game, army: Presidency): PlayerId[] {
  const out: PlayerId[] = []
  for (const pc of g.s.armies[army].pieces) if (pc.kind === 'officer' && !out.includes(pc.owner)) out.push(pc.owner)
  return out.sort((a, b) => a - b)
}
function demotable(g: Game): Presidency[] {
  return PRESIDENCIES.filter((a) => g.s.armies[a].commander !== null)
}
/**
 * Call right after Military Affairs acted. Returns true when finished; false when a decision for the Prime Minister (or players asked
 * for consent to nepotism) is pending: call again after the answers.
 */
export function militaryOversightWindowImpl(g: Game): boolean {
  const s = g.s
  if (!inEffect(s, 'law_military_oversight')) return true
  const e = ext(g)
  if (e.mo && (e.mo as MoState).turn === s.turn) return true
  e.mo = { turn: s.turn, stage: 'demote' } satisfies MoState
  if (demotable(g).length === 0) {
    mo(g).stage = 'done'
    return true
  }
  g.pend('parl_mo_demote', s.parliament.pm, `Player ${s.parliament.pm} (Prime Minister): Military Oversight: demote a Commander?`, { armies: demotable(g) })
  return false
}

function pendAppoint(g: Game): void {
  const m = mo(g)
  const pm = g.s.parliament.pm
  const who = officerOwners(g, m.army!).filter((x) => !(m.refused ?? []).includes(x))
  if (who.length === 0) {
    finishAppoint(g, null)
    return
  }
  g.pend('parl_mo_appoint', pm, `Player ${pm}: appoint a new Commander of the Army of ${m.army} from its officers`, { army: m.army, candidates: who })
}
function finishAppoint(g: Game, who: PlayerId | null): void {
  const m = mo(g)
  const army = g.s.armies[m.army!]
  if (who !== null) {
    const i = army.pieces.findIndex((p) => p.kind === 'officer' && p.owner === who)
    assert(i >= 0, 'no officer to promote')
    army.pieces.splice(i, 1)
    g.log(`Military Oversight: player ${who} becomes Commander of the Army of ${m.army}`)
  } else g.log(`Military Oversight: the Army of ${m.army} is left without a Commander`)
  army.commander = who
  m.stage = 'done'
}

export const contractHandlers: Record<string, PendingHandler> = {
  parl_boc: {
    options: (_g, pd) => [act('parl_boc', pd.player!, { remove: true }), act('parl_boc', pd.player!, { remove: false })],
    apply(g, pd, a) {
      assert(a.type === 'parl_boc', 'expected parl_boc')
      if (!a.remove) return
      const office = pd.data.office as OfficeId
      assert(g.s.offices[office].holder !== null, 'office is vacant')
      ext(g).bocUsedTurn = g.s.turn
      g.log(`Board of Control removes the holder of ${officeName(office)}`)
      vacate(g, office, 'supply')
    },
  },
  parl_mo_demote: {
    options: (g, pd) => [act('parl_mo_demote', pd.player!, { army: null }), ...demotable(g).map((a) => act('parl_mo_demote', pd.player!, { army: a }))],
    apply(g, pd, a) {
      assert(a.type === 'parl_mo_demote', 'expected parl_mo_demote')
      const m = mo(g)
      if (a.army === null || a.army === undefined) {
        m.stage = 'done'
        return
      }
      assert(demotable(g).includes(a.army), 'that Commander cannot be demoted')
      m.army = a.army as Presidency
      m.oldCommander = g.s.armies[m.army].commander!
      // "demote one Commander to an officer and then appoint a Commander from officers in that army": the demoted player is an officer too.
      g.s.armies[m.army].commander = null
      g.s.armies[m.army].pieces.push({ kind: 'officer', owner: m.oldCommander, exhausted: false })
      m.stage = 'appoint'
      m.refused = []
      g.log(`Military Oversight: the Commander of the Army of ${m.army} (player ${m.oldCommander}) is demoted`)
      pendAppoint(g)
    },
  },
  parl_mo_appoint: {
    options: (g, pd) => officerOwners(g, mo(g).army!).filter((x) => !(mo(g).refused ?? []).includes(x)).map((who) => act('parl_mo_appoint', pd.player!, { who })),
    apply(g, pd, a) {
      assert(a.type === 'parl_mo_appoint', 'expected parl_mo_appoint')
      const m = mo(g)
      const who = Number(a.who)
      const pool = officerOwners(g, m.army!)
      assert(pool.includes(who) && !(m.refused ?? []).includes(who), 'that player has no officer to promote')
      const pm = g.s.parliament.pm
      // Nepotism (hiring rules p14): your own family member needs the consent of every other player in the candidate pool.
      const others = who === pm ? pool.filter((x) => x !== pm && !nepotismWaived(g, pm, pm, x)) : []
      if (others.length === 0) {
        finishAppoint(g, who)
        return
      }
      m.cand = who
      m.consenters = others
      m.ci = 0
      m.stage = 'consent'
      g.pend('parl_mo_consent', others[0]!, `Player ${others[0]}: consent to the Prime Minister appointing their own officer as Commander?`, { candidate: who })
    },
  },
  parl_mo_consent: {
    options: (_g, pd) => [act('parl_mo_consent', pd.player!, { consent: true }), act('parl_mo_consent', pd.player!, { consent: false })],
    apply(g, pd, a) {
      assert(a.type === 'parl_mo_consent', 'expected parl_mo_consent')
      const m = mo(g)
      if (!a.consent) {
        m.refused = [...(m.refused ?? []), m.cand!]
        m.stage = 'appoint'
        g.log(`Player ${pd.player} withholds consent for nepotism`)
        pendAppoint(g)
        return
      }
      m.ci = (m.ci ?? 0) + 1
      if (m.ci >= m.consenters!.length) {
        finishAppoint(g, m.cand!)
        return
      }
      const next = m.consenters![m.ci]!
      g.pend('parl_mo_consent', next, `Player ${next}: consent to the Prime Minister appointing their own officer as Commander?`, { candidate: m.cand })
    },
  },
}
