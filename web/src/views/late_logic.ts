// Pure helpers for the late-phase views (events defence, dividends, upkeep, royal protection). No UI here: easy to test.
import { ALLIANCE_BY_ID, PRIZES, STANDING } from '../../../engine/src/data/index.js'
import { allShipsCount } from '../../../engine/src/mech/world.js'
import { PRESIDENCIES } from '../../../engine/src/types.js'
import { sharesOf, totalShares } from '../../../engine/src/mech/basic.js'
import type { Action, ArmyPiece, GameState, PlayerId, RegionId } from '../../../engine/src/types.js'

// (The engine's phase modules are deliberately not imported here: they are circular with engine.ts and must be loaded by it.)
const hasLaw = (s: GameState, id: string): boolean => s.company.passedLaws.includes(id)
/** Unrest markers count double with Sepoy Recruitment (mirrors events_attack.unrestValue). */
export const unrestValue = (s: GameState): number => (hasLaw(s, 'law_sepoy_recruitment') ? 2 : 1)
/** The Company's Revenue expenses (mirrors revenue.companyExpenses). */
export function companyExpenses(s: GameState): { debt: number; armies: number; ships: number; total: number } {
  const debt = s.company.debt * (hasLaw(s, 'law_company_aids_government') ? 2 : 1)
  const sepoy = hasLaw(s, 'law_sepoy_recruitment')
  let armies = 0
  for (const a of PRESIDENCIES) for (const pc of s.armies[a].pieces) if (pc.kind === 'officer' || (pc.kind === 'regiment' && !sepoy)) armies++
  const ships = allShipsCount(s)
  return { debt, armies, ships, total: debt + armies + ships }
}

// ───────────── events: defending the Army ─────────────
export interface AttackData {
  region: RegionId
  base: number
  kind: 'invasion' | 'rebellion' | 'foreign' | 'unrest'
  by?: RegionId
  tower?: number
  primary: boolean
  redirect?: unknown
  strength: number
}
export const pieceStrength = (p: ArmyPiece): number => (p.kind === 'alliance' ? (ALLIANCE_BY_ID[p.id]?.strength ?? 1) : 1)

export const samePieces = (a: number[], b: number[]): boolean => a.length === b.length && [...a].sort((x, y) => x - y).every((v, i) => v === [...b].sort((x, y) => x - y)[i])

/** Option index whose (region, pieces) equals the given selection, or -1. */
export function findDefence(options: Action[], region: string, pieces: number[]): number {
  return options.findIndex((o) => o.type === 'events_defend' && o.region === region && samePieces(o.pieces as number[], pieces))
}
export const defenceOptions = (options: Action[], region: string): number[] =>
  options.flatMap((o, i) => (o.type === 'events_defend' && o.region === region ? [i] : []))

/** How much we would rather keep a piece in reserve: regiments are cheapest to spend, then alliances, then officers. */
const spendCost = (p: ArmyPiece): number => (p.kind === 'regiment' ? 1 : p.kind === 'alliance' ? 3 : 10)
/** The option that spends the least valuable pieces (what the bots and the rulebook example do). */
export function recommendedDefence(options: Action[], army: { pieces: ArmyPiece[] }, region: string): number {
  let best = -1
  let bestScore = Infinity
  for (const i of defenceOptions(options, region)) {
    const sel = options[i]!.pieces as number[]
    const score = sel.reduce((n, k) => n + spendCost(army.pieces[k]!), 0) * 100 + sel.length
    if (score < bestScore) {
      best = i
      bestScore = score
    }
  }
  return best
}
export const readyStrength = (army: { pieces: ArmyPiece[] }): number => army.pieces.reduce((n, p) => n + (p.exhausted ? 0 : pieceStrength(p)), 0)
export const selectionStrength = (army: { pieces: ArmyPiece[] }, sel: number[]): number => sel.reduce((n, k) => n + (army.pieces[k] ? pieceStrength(army.pieces[k]!) : 0), 0)

export interface LossSummary {
  commander: PlayerId | null
  trophiesLost: number
  officers: PlayerId[]
  governor: PlayerId | null
  standingDrop: number
  standingAfter: number
  companyFails: boolean
}
/** What "Region Loss" does to the Company if this region falls (rules p31-32, mirrors the engine's loseRegionImpl). */
export function lossSummary(s: GameState, region: RegionId, pres: keyof GameState['armies']): LossSummary {
  const army = s.armies[pres]
  const cmd = army.commander
  const gov = s.offices[`governor_${region}` as keyof GameState['offices']]
  const drop = s.company.regionsLostThisTurn + 1
  const after = Math.max(STANDING.failure, s.company.standing - drop)
  return {
    commander: cmd,
    trophiesLost: cmd === null ? 0 : Math.ceil(s.players[cmd]!.trophies / 2),
    officers: army.pieces.flatMap((p) => (p.kind === 'officer' ? [p.owner] : [])),
    governor: gov && gov.inPlay ? gov.holder : null,
    standingDrop: drop,
    standingAfter: after,
    companyFails: s.company.standing > STANDING.failure && after <= STANDING.failure,
  }
}
export const attackUnrest = (s: GameState, a: AttackData): { unrest: number; value: number } => ({ unrest: s.regions[a.region].unrest, value: unrestValue(s) })

// ───────────── revenue: dividends ─────────────
export interface DividendPreview {
  total: number
  expectation: number
  enthusiasm: boolean
  standingAfter: number
  balanceAfter: number
  payouts: { player: PlayerId; shares: number; gets: number }[]
}
export function dividendPreview(s: GameState, cost: number, n: number): DividendPreview {
  const total = cost * n
  const expectation = STANDING.expectations[s.company.standing] ?? 0
  const enthusiasm = n > 0 && total > expectation
  return {
    total,
    expectation,
    enthusiasm,
    standingAfter: enthusiasm ? Math.min(STANDING.max, s.company.standing + 1) : s.company.standing,
    balanceAfter: s.company.balance - total,
    payouts: s.players.flatMap((p) => {
      const k = sharesOf(s, p.id)
      return k > 0 ? [{ player: p.id, shares: k, gets: k * n }] : []
    }),
  }
}
export const dividendCounts = (options: Action[]): number[] => options.filter((o) => o.type === 'pay_dividends').map((o) => o.count as number).sort((a, b) => a - b)
/** Smallest offered dividend count that earns Public Enthusiasm, or null. */
export function enthusiasmCount(counts: number[], cost: number, expectation: number): number | null {
  return counts.find((n) => n > 0 && n * cost > expectation) ?? null
}
export const shareTotal = totalShares

// ───────────── upkeep ─────────────
export interface KeepSummary {
  index: number
  keep: number[]
  cost: number
  lost: number[]
  lostMembers: number
  vpLost: number
}
export function keepSummaries(options: Action[], have: number[]): KeepSummary[] {
  return options
    .flatMap((o, index) => (o.type === 'pay_upkeep' ? [{ o, index }] : []))
    .map(({ o, index }) => {
      const keep = o.keep as number[]
      const lost = have.map((h, i) => h - (keep[i] ?? 0))
      return {
        index,
        keep,
        cost: keep.reduce((n, k, i) => n + k * (PRIZES[i]?.upkeep ?? 0), 0),
        lost,
        lostMembers: lost.reduce((n, k) => n + k, 0),
        vpLost: lost.reduce((n, k, i) => n + k * (PRIZES[i]?.vp ?? 0), 0),
      }
    })
    .sort((a, b) => a.vpLost - b.vpLost || b.cost - a.cost)
}

// ───────────── royal protection ─────────────
export interface RoyalPreview {
  standingIfLoans: number
  standingIfDiscard: number
  debtAfter: number
  failsIfLoans: boolean
  failsIfDiscard: boolean
  expectation: number
}
export function royalPreview(s: GameState, loans: number, maxDebt: number): RoyalPreview {
  const st = s.company.standing
  const drop = loans >= 3 ? 2 : 1
  const afterLoans = Math.max(STANDING.failure, st - drop)
  // the Balance is zero either way, so Check Expectations is then missed as well (one more Standing, if the Company is still alive)
  const missed = (x: number) => (x > STANDING.failure ? Math.max(STANDING.failure, x - 1) : x)
  return {
    standingIfLoans: missed(afterLoans),
    standingIfDiscard: missed(st),
    debtAfter: Math.min(maxDebt, s.company.debt + loans),
    failsIfLoans: missed(afterLoans) <= STANDING.failure,
    failsIfDiscard: missed(st) <= STANDING.failure,
    expectation: STANDING.expectations[afterLoans] ?? 0,
  }
}
