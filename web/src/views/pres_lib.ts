// Pure helpers for the Presidency decision views (pres*.tsx): no UI, no engine mutation; fully unit-testable.
// Everything here only READS a GameState and computes previews (routes, odds, loot) to explain the engine's own options.
import { ALLIANCE_BY_ID, HOME_PORT, HOME_REGION, OFFICE_DEFS, ORDER_DEFS, ORDER_NEIGHBORS, PRESIDENCY_ZONE, REGION_DEFS, presidentOf } from '../../../engine/src/data/index.js'
import { empireMembers, empireStrength, neighbors, shipsInZone } from '../../../engine/src/mech/world.js'
import type { Action, ArmyPiece, GameState, OfficeId, PlayerId, Presidency, RegionId } from '../../../engine/src/types.js'
import { PRESIDENCIES, REGIONS } from '../../../engine/src/types.js'
import { cap } from '../lib/format.js'
import { checkOdds } from '../lib/odds.js'

export const presName = (p: string): string => cap(p)
export const presOffice = (p: Presidency): OfficeId => presidentOf(p)
export const governorOffice = (r: string): OfficeId => `governor_${r}` as OfficeId
export const presidentOfPres = (s: GameState, p: Presidency): PlayerId | null => s.offices[presOffice(p)].holder
export const presTreasury = (s: GameState, p: Presidency): number => s.offices[presOffice(p)].treasury
export const zoneShips = (s: GameState, p: Presidency): number => shipsInZone(s, PRESIDENCY_ZONE[p])
export const otherHomeRegions = (p: Presidency): RegionId[] => PRESIDENCIES.filter((x) => x !== p).map((x) => HOME_REGION[x])
export const hasLaw = (s: GameState, id: string): boolean => s.company.passedLaws.includes(id)

/** The scratch state of the Presidency being run (engine `ctx.sub`), or {} when absent. */
interface TradeCtx { stage?: string; regions?: RegionId[]; placed?: string[]; ships?: number; values?: number[]; owners?: (PlayerId | null)[]; initiative?: number; queue?: string[] }
interface SubCtx { pres?: Presidency; acted?: string[]; traded?: boolean; trade?: TradeCtx | null; gov?: { pool?: number; prev?: boolean | null; taxes?: number; region?: RegionId }; cmd?: { target?: RegionId | null; denied?: string[] } }
export const subOf = (s: GameState): SubCtx => ((s.ctx as { sub?: SubCtx }).sub ?? {}) as SubCtx
interface FillsExt { turn?: number; fills?: Record<string, { company: boolean; firms: number[] }>; firms?: Record<string, { pres: Presidency; init: number | null; resolved: boolean }> }
const ext = (s: GameState): FillsExt => {
  const e = (s.ext as { presidency?: FillsExt }).presidency
  return e && e.turn === s.turn ? e : {}
}
export const fillsOf = (s: GameState, id: string): { company: boolean; firms: number[] } => ext(s).fills?.[id] ?? { company: false, firms: [] }
/** Firms (player id -> initiative) bidding in this Presidency that have not yet filled orders. */
export function pendingFirms(s: GameState, pres: Presidency): { player: PlayerId; init: number }[] {
  return Object.entries(ext(s).firms ?? {})
    .filter(([, f]) => f.pres === pres && !f.resolved && f.init !== null)
    .map(([p, f]) => ({ player: Number(p), init: f.init as number }))
}

// ───────────────────────────── trade routes ─────────────────────────────
/** Value credited when the order is filled (halved, rounded down, if a firm already filled it this turn). */
export const orderValue = (s: GameState, id: string): number => {
  const v = ORDER_DEFS[id]!.value
  const f = fillsOf(s, id)
  return f.company || f.firms.length > 0 ? Math.floor(v / 2) : v
}
export const halved = (s: GameState, id: string): boolean => {
  const f = fillsOf(s, id)
  return f.company || f.firms.length > 0
}
/** Can the Company (this President) still put a writer / filled token on this order? */
export function companyFillable(s: GameState, pres: Presidency, id: string): boolean {
  const o = s.orders[id]
  if (!o || o.closed || o.writer !== null) return false
  if (otherHomeRegions(pres).includes(ORDER_DEFS[id]!.region)) return false
  return !fillsOf(s, id).company
}
export interface Route { ids: string[]; total: number; /** orders connected to the home port inside the regions */ reach: number }
/** The most valuable connected set (from the home port, growing through adjacent orders) of at most `maxN` orders. */
export function bestRoute(s: GameState, pres: Presidency, regions: RegionId[], maxN: number, opts?: { ok?: (id: string) => boolean; value?: (id: string) => number; start?: string }): Route {
  const start = opts?.start ?? HOME_PORT[pres]
  const base = opts?.ok ?? ((id: string) => companyFillable(s, pres, id))
  const value = opts?.value ?? ((id: string) => orderValue(s, id))
  const ok = (id: string) => regions.includes(ORDER_DEFS[id]!.region) && base(id)
  if (maxN < 1 || !ok(start)) return { ids: [], total: 0, reach: 0 }
  // size of the connected component (how many orders could ever be filled)
  const comp = new Set([start])
  for (const id of comp) for (const nb of ORDER_NEIGHBORS[id]!) if (ok(nb)) comp.add(nb)
  const k = Math.min(maxN, comp.size)
  let best: { sum: number; set: string[] } | null = null
  const seen = new Set<string>()
  let budget = 60000
  const rec = (set: string[]) => {
    if (budget-- <= 0) return
    const key = [...set].sort().join(',')
    if (seen.has(key)) return
    seen.add(key)
    if (set.length === k) {
      const sum = set.reduce((n, id) => n + value(id), 0)
      if (!best || sum > best.sum) best = { sum, set }
      return
    }
    const cands = new Set<string>()
    for (const id of set) for (const nb of ORDER_NEIGHBORS[id]!) if (!set.includes(nb) && ok(nb)) cands.add(nb)
    for (const c of [...cands].sort()) rec([...set, c])
  }
  rec([start])
  const b = best as { sum: number; set: string[] } | null
  if (!b) return { ids: [start], total: value(start), reach: comp.size }
  return { ids: b.set, total: b.sum, reach: comp.size }
}

export interface TradePayout {
  /** added to the Company Balance by the orders themselves */
  balance: number
  /** £ the President personally takes (or that goes to the Balance under Trade Regulations) */
  president: number
  presidentToBalance: boolean
  /** £ each placed writer pays its owner */
  perWriter: number
  writersToBalance: boolean
}
export function tradePayout(s: GameState, ids: string[], total: number): TradePayout {
  return {
    balance: total,
    president: ids.length,
    presidentToBalance: hasLaw(s, 'law_trade_regulations'),
    perWriter: 1 + (hasLaw(s, 'law_writer_privileges') ? 1 : 0),
    writersToBalance: hasLaw(s, 'law_writer_graft_reform'),
  }
}

/** Orders newly opened up by placing a writer on `id` (fillable neighbours not already placed). */
export function opensUp(s: GameState, pres: Presidency, regions: RegionId[], id: string, placed: string[]): string[] {
  return ORDER_NEIGHBORS[id]!.filter((nb) => !placed.includes(nb) && regions.includes(ORDER_DEFS[nb]!.region) && companyFillable(s, pres, nb))
}

// ───────────────────────────── army / deploy ─────────────────────────────
export const pieceDice = (pc: ArmyPiece): number => (pc.kind === 'alliance' ? ALLIANCE_BY_ID[pc.id]?.strength ?? 0 : 1)
export const readyDice = (s: GameState, pres: Presidency): number => s.armies[pres].pieces.reduce((n, pc) => n + (pc.exhausted ? 0 : pieceDice(pc)), 0)
/** Strength a Deploy must overcome: tower levels of the whole empire; Company-controlled regions have none. */
export function deployStrength(s: GameState, r: RegionId): number {
  return s.regions[r].controlled ? 0 : empireStrength(s, r)
}
/** The other regions of the empire a region belongs to (including its capital), excluding itself. */
export function empireOthers(s: GameState, r: RegionId): RegionId[] {
  const f = s.regions[r].flag
  if (!f) return []
  const capital = f.kind === 'capital' ? r : f.capital
  return empireMembers(s, capital).filter((m) => m !== r)
}
/** Regions this Presidency's Commander may Deploy against (mirror of the engine's deployTargets, rules p22), whatever pieces are ready. */
export function deployTargetsOf(s: GameState, pres: Presidency): RegionId[] {
  const assoc = REGIONS.filter((r) => s.regions[r].controlled && s.regions[r].presidency === pres)
  const set = new Set<RegionId>([HOME_REGION[pres], ...assoc])
  for (const a of assoc) for (const n of neighbors(a)) set.add(n)
  const others = PRESIDENCIES.filter((p) => p !== pres).map((p) => HOME_REGION[p])
  return REGIONS.filter((r) => {
    if (!set.has(r) || others.includes(r)) return false
    const rg = s.regions[r]
    if (rg.controlled) return rg.presidency === pres && (rg.unrest > 0 || REGION_DEFS[r].orders.some((o) => s.orders[o]!.closed))
    return true
  })
}
/** The Deploys that `dice` ready dice could attempt: region, strength and the dice left after subtracting it (at least one). */
export function deployReach(s: GameState, pres: Presidency, dice: number): { region: RegionId; strength: number; net: number }[] {
  return deployTargetsOf(s, pres).map((region) => ({ region, strength: deployStrength(s, region), net: dice - deployStrength(s, region) })).filter((x) => x.net >= 1)
}
export const lootBase = (s: GameState, r: RegionId): number => s.regions[r].tower * 4 + (s.regions[r].loot === 'loot' ? REGION_DEFS[r].lootValue : 0)
export const closedOrders = (s: GameState, r: RegionId): number => REGION_DEFS[r].orders.filter((o) => s.orders[o]!.closed).length

/** Mirror of the engine's loot division (rules p23); kept local because importing ops/deploy.js from the UI creates an import cycle. */
export function divideLoot(cash: number, commander: PlayerId, seating: PlayerId[], officers: Record<number, number>, others: number): { pay: Record<number, number>; bank: number } {
  const pay: Record<number, number> = {}
  let bank = 0
  let left = cash
  const give = (p: PlayerId, n: number) => {
    const k = Math.min(n, left)
    if (k > 0) pay[p] = (pay[p] ?? 0) + k
    left -= k
  }
  let guard = 1000
  while (left > 0 && guard-- > 0) {
    for (const p of seating) {
      if (left <= 0) break
      give(p, (p === commander ? 1 : 0) + (officers[p] ?? 0))
    }
    if (left > 0 && others > 0) {
      const k = Math.min(others, left)
      bank += k
      left -= k
    }
  }
  return { pay, bank }
}

/** Preview of how a successful Deploy's loot would be paid, assuming every officer survives. */
export function lootPreview(s: GameState, commander: PlayerId, region: RegionId, pieces: ArmyPiece[]): { cash: number; pay: Record<number, number>; bank: number; toBalance: boolean } {
  const base = lootBase(s, region)
  if (hasLaw(s, 'law_treasure_reform')) return { cash: base, pay: {}, bank: 0, toBalance: true }
  const officers: Record<number, number> = {}
  for (const pc of pieces) if (pc.kind === 'officer') officers[pc.owner] = (officers[pc.owner] ?? 0) + 1
  const nOff = Object.values(officers).reduce((a, b) => a + b, 0)
  const others = pieces.filter((pc) => pc.kind !== 'officer').length
  const cash = Math.max(base, nOff + 1)
  const seating = Array.from({ length: s.players.length }, (_, i) => (commander + i) % s.players.length)
  const r = divideLoot(cash, commander, seating, officers, others)
  return { cash, pay: r.pay, bank: r.bank, toBalance: false }
}

/** Index set equality between a chosen selection and an option's `pieces`. */
export const sameSet = (a: number[], b: number[]): boolean => a.length === b.length && [...a].sort().join() === [...b].sort().join()
/** The engine option whose `pieces` equal the selection (or -1). */
export function findPiecesOption(options: Action[], sel: number[]): number {
  return options.findIndex((o) => o.type === 'deploy_pieces' && sameSet(o.pieces as number[], sel))
}

export const successOdds = (dice: number): number => checkOdds(dice).success

/** Dice count & unrest-aware helper for governors. */
export function govInfo(s: GameState, region: RegionId): { office: OfficeId; holder: PlayerId | null; initial: number; zamindar: boolean; unrest: number } {
  const office = governorOffice(region)
  return { office, holder: s.offices[office]?.holder ?? null, initial: OFFICE_DEFS[office]?.initialDice ?? 0, zamindar: hasLaw(s, 'law_zamindar_taxes'), unrest: s.regions[region].unrest }
}
export const isRegionId = (x: string): x is RegionId => (REGIONS as readonly string[]).includes(x)
