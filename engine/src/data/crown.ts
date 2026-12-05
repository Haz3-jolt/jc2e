// Typed accessors for the Crown Handbook tables (machine-extracted and hand-verified JSON: json/crown_part1.json = handbook pages 2-8 + family
// favors + AI cards, json/crown_part2.json = pages 9-16 + voting plan + solo failure table).
//
// The tables are deliberately kept generic: `crownTable(id)` returns the raw table, `byClimate(id, climate, rowId?)` the per-climate cell of a
// table that has `by_climate` rows. Policy builders should read their numbers from here instead of copying them into code.
import crown1 from './json/crown_part1.json'
import crown2 from './json/crown_part2.json'
import type { Climate } from '../types.js'

export const CLIMATES = ['bull', 'stag', 'lion', 'bear', 'peacock'] as const
export type ClimateName = (typeof CLIMATES)[number]
export const BULL = 0, STAG = 1, LION = 2, BEAR = 3, PEACOCK = 4
export const climateName = (c: Climate): ClimateName => CLIMATES[c]!

/* eslint-disable @typescript-eslint/no-explicit-any */
export interface CrownTable {
  id: string
  page: number | null
  title: string
  columns: string[]
  rows: any[]
  notes?: string
}
export const CROWN_TABLES: Record<string, CrownTable> = {}
for (const t of [...(crown1.tables as any[]), ...(crown2.tables as any[])]) CROWN_TABLES[t.id] = t as CrownTable

export function crownTable(id: string): CrownTable {
  const t = CROWN_TABLES[id]
  if (!t) throw new Error(`no Crown Handbook table ${id}`)
  return t
}
/** The cell of a `by_climate` row. `rowId` selects the row when the table has several (default: the first). */
export function byClimate<T = unknown>(tableId: string, climate: Climate, rowId?: string): T {
  const t = crownTable(tableId)
  const row = rowId ? t.rows.find((r) => r.id === rowId) : t.rows.find((r) => r.by_climate)
  if (!row?.by_climate) throw new Error(`table ${tableId}${rowId ? '/' + rowId : ''} has no by_climate row`)
  return row.by_climate[climateName(climate)] as T
}
/** Row of a table whose rows are keyed by a `climate` column (e.g. family_action_chart, hiring_share_trade). */
export function climateRow<T = any>(tableId: string, climate: Climate): T {
  const row = crownTable(tableId).rows.find((r) => r.climate === climateName(climate))
  if (!row) throw new Error(`table ${tableId} has no row for climate ${climateName(climate)}`)
  return row as T
}

/** Family action icons of the handbook family-action chart, left to right, per climate (p2). */
export type CrownFamilyAction = 'seek_shares' | 'purchase_shipyard' | 'enlist_writer' | 'enlist_officer' | 'purchase_luxury' | 'purchase_workshop'
export const familyActionChart = (c: Climate): CrownFamilyAction[] => climateRow<{ actions: CrownFamilyAction[] }>('family_action_chart', c).actions

/** Vote to Deregulate: how much the Crown may spend once (p2). */
export const deregulateSpend = (c: Climate): number => climateRow<{ max_spend_gbp: number }>('vote_to_deregulate_spend', c).max_spend_gbp

/** Solo failure penalty (p15): VP adjustment for the soloist when the Company failed in game turn `turn` of `scenario` (null = n/a). */
export function soloFailurePenalty(scenario: '1710' | '1758' | '1813', turn: number): number | null {
  const row = crownTable('solo_failure_penalty').rows.find((r) => r.scenario === scenario)
  return row ? (row.by_turn[String(turn)] ?? null) : null
}

/** Voting plan (p14-15): for each law, the Crown's vote per climate ('for' | 'against' | 'conditional'). */
export interface VotingPlanRow { law: string; by_climate: Record<ClimateName, string>; conditions: Record<string, string> | null }
export const VOTING_PLAN: VotingPlanRow[] = (crown2 as any).voting_plan
export const votingPlanFor = (law: string): VotingPlanRow | undefined => VOTING_PLAN.find((r) => r.law === law)

/** Raw printed favors (free text + cube numbers) of handbook pages 2-8 and the family board; part 2 favors are listed by `CROWN_FAVORS_P2`. */
export const CROWN_FAVORS_P1: any[] = (crown1 as any).favors
export const CROWN_FAVORS_P2: any[] = (crown2 as any).favors
