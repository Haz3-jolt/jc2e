// Chairman (Crown Handbook p4-5): Seek Debt consent favors when a player is Chairman; Seek Debt / Allocate Company Balance / favors when the Crown is Chairman.
// Pending kinds: ops_chairman_action (the Crown is Chairman), ops_chairman_consent (the Crown is asked to consent to an extra Debt advance).
import { DEBT } from '../data/index.js'
import type { Game } from '../game.js'
import { assert } from '../game.js'
import { treasuryOffices } from '../ops/ops_helpers.js'
import type { Action, GameState, OfficeId, Presidency } from '../types.js'
import { PRESIDENCIES, SEA_ZONES } from '../types.js'
import { tiePresidency } from './choose.js'
import { presidencyPriority } from './cards.js'
import { registerFavor, setMod } from './favors.js'
import { registerCrownPolicy } from './registry.js'
import { BEAR, BULL, LION, STAG, climateOf, crownHasMajority, crownIsCommander, crownIsGG, crownPresidencies, crownWritersOf, dotOffice, favorCubes, hasCrownGovernor, isCrownPresidency, mostP, openHomePort, shipsOf } from './ops_common.js'
import { climateRow } from '../data/crown.js'
import { shipsInZoneWithChina } from '../mech/world.js'
import { presidentOf, PRESIDENCY_ZONE } from '../data/index.js'

const FREE_ADVANCES = 3 // ops/chairman.ts: three Debt advances need no consent

interface ChairSub {
  advances?: number
  denied?: boolean
  consent?: unknown
}
const sub = (s: GameState): ChairSub => (s.ctx.sub ?? {}) as ChairSub

// ───────────────────────────── per-turn memo of the Crown Chairman ─────────────────────────────
interface ChairMemo {
  turn: number
  started: boolean
  /** Debt advancements the Crown will make this turn (fixed at its first decision) */
  target: number
  /** lines of the allocation plan already performed (see allocPlan) */
  idx: number
}
const fresh = (turn: number): ChairMemo => ({ turn, started: false, target: 0, idx: 0 })
export function readChair(s: GameState): ChairMemo {
  const m = s.crown?.memo.chairman as ChairMemo | undefined
  return m && m.turn === s.turn ? m : fresh(s.turn)
}
function writeChair(g: Game): ChairMemo {
  const c = g.s.crown!
  let m = c.memo.chairman as ChairMemo | undefined
  if (!m || m.turn !== g.s.turn) m = c.memo.chairman = fresh(g.s.turn)
  return m
}

// ───────────────────────────── Seek Debt (the Crown is Chairman, p5) ─────────────────────────────
/** Number of Debt advancements the climate calls for (before favors). */
export function debtAdvancements(s: GameState): number {
  switch (climateOf(s)) {
    case BULL:
    case STAG:
      return PRESIDENCIES.filter((p) => openHomePort(s, p)).length // ...Presidency with an open home port
    case LION:
      return SEA_ZONES.filter((z) => shipsInZoneWithChina(s, z) < 2).length // ...sea zone with less than 2 ships
    case BEAR:
      return PRESIDENCIES.filter((p) => crownIsCommander(s, p) || crownHasMajority(s, p)).length // ...Presidency where the Crown is Commander or has a majority of Army box pieces
    default:
      return 0 // peacock: do not advance the Debt marker
  }
}
const clampDebt = (s: GameState, n: number): number => Math.max(0, Math.min(DEBT.max - s.company.debt, n))
/** Has the Crown finished its Seek Debt step (so the next decision is an allocation)? */
function debtDone(s: GameState, m: ChairMemo): boolean {
  if (!m.started) return false
  return (sub(s).advances ?? 0) >= m.target || s.company.debt >= DEBT.max || (!!sub(s).denied && (sub(s).advances ?? 0) >= FREE_ADVANCES)
}

// ───────────────────────────── Allocate Company Balance (the Crown is Chairman, p5) ─────────────────────────────
export interface AllocStep {
  step: number
  office: OfficeId
  amount: number
}
/** The amounts printed at the start of each line of the climate's priority list ("£4 to each ..."). */
function listAmounts(s: GameState): number[] {
  const row = climateRow<{ priority_list: string[] }>('crown_chairman_allocate_balance', climateOf(s))
  return row.priority_list.map((t) => Number(/^£(\d+)/.exec(t)![1]))
}
/**
 * The full allocation plan of the climate (rules p5): "Allocate funds in priority order. Give as much as possible to any step that cannot be performed
 * in full" (the caller gives min(amount, Balance)); "if there is a remainder, allocate remaining funds to the Manager of Shipping" (last entry, infinite amount).
 * Presidencies are served in the AI card's Presidency order. Entries for offices that cannot receive money are dropped.
 */
export function allocPlan(s: GameState): AllocStep[] {
  const amt = listAmounts(s)
  const order = presidencyPriority(s)
  const each = (pred: (p: Presidency) => boolean): Presidency[] => order.filter(pred)
  const dot = dotOffice(s)
  const out: AllocStep[] = []
  const pres = (step: number, ps: Presidency[], amount: number) => ps.forEach((p) => out.push({ step, office: presidentOf(p), amount }))
  switch (climateOf(s)) {
    case BULL:
      pres(1, each((p) => openHomePort(s, p)), amt[0]!)
      out.push({ step: 2, office: dot, amount: amt[1]! })
      break
    case STAG:
      pres(1, each((p) => isCrownPresidency(s, p) && openHomePort(s, p)), amt[0]!)
      pres(2, each((p) => crownWritersOf(s, p) >= 1), amt[1]!)
      out.push({ step: 3, office: dot, amount: amt[2]! })
      break
    case LION: {
      const n = PRESIDENCIES.filter((p) => shipsInZoneWithChina(s, PRESIDENCY_ZONE[p]) < 2).length
      if (n > 0) out.push({ step: 1, office: 'manager_of_shipping', amount: amt[0]! * n })
      const top = tiePresidency(s, mostP(s, (p) => shipsOf(s, p), crownPresidencies(s)))
      if (top) pres(2, [top], amt[1]!)
      out.push({ step: 3, office: dot, amount: amt[2]! })
      pres(4, each((p) => crownWritersOf(s, p) >= 1), amt[3]!)
      break
    }
    case BEAR:
      pres(1, each((p) => crownHasMajority(s, p)), amt[0]!)
      pres(2, each((p) => hasCrownGovernor(s, p)), amt[1]!)
      if (crownIsGG(s)) out.push({ step: 3, office: 'governor_general', amount: amt[2]! })
      pres(4, each((p) => crownWritersOf(s, p) >= 1), amt[3]!)
      break
    default: // peacock
      pres(1, each((p) => crownIsCommander(s, p) || crownHasMajority(s, p)), amt[0]!)
      pres(2, each((p) => hasCrownGovernor(s, p)), amt[1]!)
      if (crownIsGG(s)) out.push({ step: 3, office: 'governor_general', amount: amt[2]! })
  }
  const ok = treasuryOffices(s)
  const plan = out.filter((e) => ok.includes(e.office))
  const last = plan.reduce((n, e) => Math.max(n, e.step), 0)
  if (ok.includes('manager_of_shipping')) plan.push({ step: last + 1, office: 'manager_of_shipping', amount: Infinity }) // the remainder
  return plan
}
/** Are we right before a step of the allocation list (the moment of the "request £3 to a specific office" favor)? */
function atAllocStep(s: GameState): boolean {
  const m = readChair(s)
  if (!debtDone(s, m) || s.company.balance <= 0) return false
  const plan = allocPlan(s)
  if (m.idx >= plan.length) return false
  return m.idx === 0 || plan[m.idx]!.step !== plan[m.idx - 1]!.step
}

registerCrownPolicy('ops_chairman_action', (c) => {
  const { g, s } = c
  const who = c.seat
  const m = writeChair(g)
  if (!m.started) {
    // "Set Climate" has already been done (ops_rewards flips the AI card before the Crown Chairman acts). Favors of this window changed the advancements.
    m.started = true
    m.target = clampDebt(s, debtAdvancements(s) + (Number(c.mods.debtDelta) || 0))
  }
  if (!debtDone(s, m) && c.options.some((o) => o.type === 'seek_debt')) return { type: 'seek_debt', player: who }
  if (s.company.balance > 0) {
    const plan = allocPlan(s)
    while (m.idx < plan.length) {
      const e = plan[m.idx++]!
      const amount = Math.min(e.amount, s.company.balance)
      if (amount >= 1) return { type: 'allocate', player: who, office: e.office, amount }
    }
  }
  return c.options.find((o) => o.type === 'done')
})

// Favors: request one more / one less advancement (before the Crown's first decision) and "£3 (or less) to a specific office" (before each allocation step).
const debtMore = () => ({ id: 'ch_debt_more', text: 'Request an additional Company Debt advancement', cost: -1 })
registerFavor({
  ...debtMore(),
  windows: ['ops_chairman_action'],
  available: (c) => !readChair(c.g.s).started && c.g.s.company.debt < DEBT.max,
  cubes: (c) => favorCubes('crown_chairman_debt_favors', 'request_additional_advancement_cubes', c.g.s) ?? -1,
  apply(c) {
    setMod(c, 'debtDelta', (Number(c.mods.debtDelta) || 0) + 1)
  },
})
registerFavor({
  id: 'ch_debt_less',
  text: 'Request one less Company Debt advancement',
  cost: -2,
  windows: ['ops_chairman_action'],
  available: (c) => {
    const s = c.g.s
    return !readChair(s).started && favorCubes('crown_chairman_debt_favors', 'request_one_less_advancement_cubes', s) !== null && clampDebt(s, debtAdvancements(s) + (Number(c.mods.debtDelta) || 0)) > 0
  },
  cubes: (c) => favorCubes('crown_chairman_debt_favors', 'request_one_less_advancement_cubes', c.g.s) ?? -2,
  apply(c) {
    setMod(c, 'debtDelta', (Number(c.mods.debtDelta) || 0) - 1)
  },
})
registerFavor({
  id: 'ch_alloc_request',
  text: 'Request that £3 (or less) be allocated to a specific office',
  cost: -1,
  windows: ['ops_chairman_action'],
  available: (c) => atAllocStep(c.g.s),
  params(c) {
    const s = c.g.s
    const out: Record<string, unknown>[] = []
    for (const office of treasuryOffices(s)) for (let amount = 1; amount <= Math.min(3, s.company.balance); amount++) out.push({ office, amount })
    return out
  },
  apply(c, _p, params) {
    const s = c.g.s
    const office = params.office as OfficeId
    const amount = Number(params.amount)
    assert(treasuryOffices(s).includes(office), `${office} cannot receive funds`)
    assert(Number.isInteger(amount) && amount >= 1 && amount <= Math.min(3, s.company.balance), 'request £3 or less (at most the Balance)')
    s.company.balance -= amount
    s.offices[office].treasury += amount
    c.g.log(`The Crown Chairman allocates £${amount} to ${office} (requested)`)
  },
})

// ───────────────────────────── Seek Debt consent (a player is Chairman, p4) ─────────────────────────────
// "If a card requires the Crown's consent they will not give it" (p2): the Crown refuses unless a favor bought its consent.
registerCrownPolicy('ops_chairman_consent', (c) => {
  const pick = (t: string): Action | undefined => c.options.find((o) => o.type === t)
  return c.mods.consent ? pick('consent') : pick('refuse')
})
const consentCost = (s: GameState): number => climateRow<{ cubes: number }>('chairman_seek_debt_player_chairman', climateOf(s)).cubes
registerFavor({
  id: 'ch_consent_first',
  text: 'Consent from Crown shares for the first additional Debt advancement above 3',
  cost: -1,
  windows: ['ops_chairman_consent'],
  available: (c) => (sub(c.g.s).advances ?? 0) === FREE_ADVANCES && !c.mods.consent,
  cubes: (c) => consentCost(c.g.s),
  apply(c) {
    setMod(c, 'consent', true)
  },
})
registerFavor({
  id: 'ch_consent_more',
  text: 'Consent from a Crown share for any additional Debt Marker advances',
  cost: -1,
  windows: ['ops_chairman_consent'],
  available: (c) => (sub(c.g.s).advances ?? 0) > FREE_ADVANCES && !c.mods.consent,
  apply(c) {
    setMod(c, 'consent', true)
  },
})
