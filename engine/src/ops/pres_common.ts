// Shared types and helpers for the Presidency Operations modules (presidency / trade / deploy / administer).
import { HOME_REGION, OFFICE_DEFS, presidentOf } from '../data/index.js'
import type { Game } from '../game.js'
import type { GameState, OfficeId, PlayerId, Presidency, RegionId } from '../types.js'
import { PRESIDENCIES, REGIONS } from '../types.js'

export interface DeployRoll {
  region: RegionId
  /** indices (into the Army) of the exhausted pieces */
  pieces: number[]
  /** dice rolled for the check (after the strength penalty) */
  dice: number
  result: 'success' | 'failure' | 'catastrophe'
  offered: boolean
}
export interface CmdState {
  /** a Deploy check awaiting a possible Diplomatic Connection reroll before its consequences are applied */
  dep?: DeployRoll | null
  stage: 'alliance' | 'deploy' | 'done'
  /** alliances the President refused to fund this turn */
  denied: string[]
  /** alliance awaiting the President's consent */
  proposed: string | null
  target: RegionId | null
  /** Crown Commander (src/crown/pres_deploy.ts): alliance purchases requested / Deploy actions started this turn */
  asked?: number
  deploys?: number
}
export interface GovState {
  region: RegionId
  started: boolean
  pool: number
  /** result of the previous roll: null = none yet */
  prev: boolean | null
  taxes: number
  stage: 'roll' | 'choose'
}
export interface TradeRoll {
  dice: number
  result: 'success' | 'failure' | 'catastrophe'
  successes: number
  offered: boolean
}
export interface TradeState {
  stage: 'regions' | 'spend' | 'resolve' | 'queue' | 'place'
  /** the President's Trade check awaiting a possible Mercantile Connection reroll */
  roll?: TradeRoll | null
  regions: RegionId[]
  initiative: number
  /** unresolved entries: 'pres' | 'firm:<player>' */
  queue: string[]
  placed: string[]
  ships: number
  placing: boolean
  /** writer owners used (parallel to `placed`; null = filled token) */
  owners: (PlayerId | null)[]
  /** order values credited (parallel to `placed`) */
  values: number[]
}
/** Scratch state of one Presidency's operations (lives in g.s.ctx.sub). */
export interface Sub {
  pres?: Presidency
  started?: boolean
  acted?: string[]
  traded?: boolean
  /** the President suffered a catastrophic Trade failure */
  dead?: boolean
  /** the President chose not to Trade (any more) this turn */
  declined?: boolean
  active?: null | string
  cmd?: CmdState
  gov?: GovState
  trade?: TradeState | null
  /** firms still to reveal and roll their bids (resumable: a Mercantile Connection window may interrupt) */
  fb?: FirmBidState | null
}
export interface FirmBidState {
  queue: PlayerId[]
  cur: { p: PlayerId; paid: number; ships: number; successes: number; offered: boolean } | null
}
export const getSub = (g: Game): Sub => g.s.ctx.sub as unknown as Sub

export interface FirmRoll {
  pres: Presidency
  /** null = the firm's roll failed (or it had no dice): it does not trade */
  init: number | null
  resolved: boolean
}
export interface OrderFills {
  company: boolean
  firms: PlayerId[]
}
/** Per-turn persistent state of the presidency module (ext.presidency). */
export interface PresExt {
  turn: number
  fills: Record<string, OrderFills>
  firms: Record<number, FirmRoll>
  /** Company-controlled regions in order of formation */
  govOrder: RegionId[]
}
export function pext(g: Game): PresExt {
  let e = g.s.ext.presidency as PresExt | undefined
  if (!e) e = g.s.ext.presidency = { turn: g.s.turn, fills: {}, firms: {}, govOrder: [] }
  if (!e.govOrder) e.govOrder = []
  if (e.turn !== g.s.turn) {
    e.turn = g.s.turn
    e.fills = {}
    e.firms = {}
  }
  return e
}
export function fillsOf(g: Game, orderId: string): OrderFills {
  const e = pext(g)
  return (e.fills[orderId] ??= { company: false, firms: [] })
}
export const isPrevFilled = (g: Game, orderId: string): boolean => {
  const f = pext(g).fills[orderId]
  return !!f && (f.company || f.firms.length > 0)
}

export const presidentHolder = (s: GameState, pres: Presidency): PlayerId | null => s.offices[presidentOf(pres)].holder
export const presidentOffice = (pres: Presidency): OfficeId => presidentOf(pres)
/** Player who decides the order of positions and ties: the President, else the Chairman (else the Prime Minister as a safeguard). */
export function orderer(s: GameState, pres: Presidency): PlayerId {
  return presidentHolder(s, pres) ?? s.chairman ?? s.formerChairman ?? s.parliament.pm
}
/** Seat distance clockwise from the Chairman marker (tie-breaker). */
export function chairmanSeat(g: Game, p: PlayerId): number {
  const s = g.s
  const first = s.chairman ?? s.formerChairman ?? s.parliament.pm
  return (p - first + g.n()) % g.n()
}
export const otherHomeRegions = (pres: Presidency): RegionId[] => PRESIDENCIES.filter((p) => p !== pres).map((p) => HOME_REGION[p])

/** Governor offices of Company-controlled regions of this Presidency, in order of formation. */
export function governorRegions(g: Game, pres: Presidency): RegionId[] {
  const s = g.s
  const e = pext(g)
  const live = REGIONS.filter((r) => s.regions[r].controlled && s.regions[r].presidency === pres)
  const known = e.govOrder.filter((r) => live.includes(r))
  for (const r of live) if (!known.includes(r)) known.push(r)
  e.govOrder = known
  return known.filter((r) => {
    const o = s.offices[`governor_${r}` as OfficeId]
    return !!o && o.inPlay && o.holder !== null && OFFICE_DEFS[`governor_${r}` as OfficeId].kind === 'governor'
  })
}
