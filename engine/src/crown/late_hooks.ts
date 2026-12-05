// crown_late: small pure helpers that the phase modules call (kept free of policy registration / favor side effects so that the phases can
// import this file without import cycles). Handbook pages 14-16 (Revenue, Parliament Meets, Upkeep, Game End).
import { DEBT } from '../data/index.js'
import { crownTable, soloFailurePenalty } from '../data/crown.js'
import type { Game } from '../game.js'
import { addVp, adjustStanding } from '../mech/basic.js'
import { watchMoney } from '../phases/beats_econ.js'
import { discardPassedLaw } from '../phases/parliament_util.js'
import type { FirmState, GameState, PlayerId } from '../types.js'
import { climateShift } from './cards.js'
import { crownOf, gainCubes, isCrownSeat, isSolo } from './state.js'

// ───────────────────────────── Parliament: treasury votes (p14) ─────────────────────────────
/** Extra votes the Crown receives for the size of its family treasury (handbook p14 chart: £0-3 +0, £4-6 +1, £7-10 +2, £11-14 +3, £15+ +4). */
export function treasuryVotes(cash: number): number {
  for (const row of crownTable('parliament_treasury_votes').rows as { treasury: string; extra_votes: number }[]) {
    const m = /^(\d+)(?:-(\d+)|\+)$/.exec(row.treasury)
    if (!m) continue
    const lo = Number(m[1])
    const hi = m[2] === undefined ? Infinity : Number(m[2])
    if (cash >= lo && cash <= hi) return row.extra_votes
  }
  return 0
}

// ───────────────────────────── Parliament: Climate Shift when a law was chosen (p15) ─────────────────────────────
/** Call after the law (and its policy) were chosen and before voting begins; both when a player and when the Crown is Prime Minister. */
export function crownClimateShiftOnLaw(g: Game): void {
  if (!g.s.crown) return
  climateShift(g)
}

// ───────────────────────────── Royal Privilege (p15) ─────────────────────────────
/** Number of Public Embarrassment steps for `n` emergency loans in one turn (rules p27): 1-2 loans -> 1, 3+ -> 2. */
const embarrassment = (n: number): number => (n <= 0 ? 0 : n <= 2 ? 1 : 2)
/**
 * Royal Privilege: when the Crown cannot afford a tax (or family expenses) of `need` it first takes the missing cash from the Company
 * treasury (Company Balance), then takes emergency loans (+£5 each, Debt one step right) for the rest. The loans cost Standing like
 * Public Embarrassment (one step for 1-2 loans this turn, two for 3+), which may make the Company fail. If the Crown is Chairman and Royal
 * Protection is in effect it discards the card instead of taking loans (the rest of the expense is cancelled). Returns the cash taken in total.
 */
export function royalPrivilege(g: Game, p: PlayerId, need: number): number {
  let taken = 0
  watchMoney(g, 'royal_privilege', 'Royal Privilege', () => { taken = royalPrivilegeInner(g, p, need) }, p)
  return taken
}
function royalPrivilegeInner(g: Game, p: PlayerId, need: number): number {
  const s = g.s
  const pl = s.players[p]!
  const c = s.company
  let short = need - pl.cash
  if (short <= 0) return 0
  let taken = 0
  const fromBalance = Math.min(short, c.balance)
  if (fromBalance > 0) {
    c.balance -= fromBalance
    pl.cash += fromBalance
    short -= fromBalance
    taken += fromBalance
    g.log(`Royal Privilege: the Crown takes £${fromBalance} from the Company treasury`)
  }
  if (short > 0 && s.chairman === pl.id && c.passedLaws.includes('law_royal_protection')) {
    // "If the Crown is Chairman, Royal Protection will always be discarded if it is available": no loans, the remaining expense is cancelled
    discardPassedLaw(g, 'law_royal_protection')
    pl.cash += short
    g.log(`Royal Protection: the Crown (Chairman) avoids emergency loans; the remaining £${short} is cancelled`)
    return taken
  }
  if (short > 0) {
    const loans = Math.ceil(short / 5)
    const before = c.emergencyLoansThisTurn
    c.debt = Math.min(DEBT.max, c.debt + loans)
    c.balance += 5 * loans
    c.emergencyLoansThisTurn += loans
    c.balance -= short
    pl.cash += short
    taken += short
    g.log(`Royal Privilege: the Company takes ${loans} emergency loan(s) so that the Crown can pay (Debt ${c.debt})`)
    const pen = embarrassment(before + loans) - embarrassment(before)
    if (pen > 0) adjustStanding(g, -pen, `Public Embarrassment (Royal Privilege, ${loans} emergency loan(s))`)
  }
  return taken
}

// ───────────────────────────── Revenue: firm dividends (p14) ─────────────────────────────
/**
 * Favor "+X: you pay the Crown firm share dividends equal to or more than any other player in the firm" (do not count the manager dividend).
 * X = the number of Crown firm shares (max 3). Awarded automatically to the paying manager. `count` dividends were paid, `forgo[player]` is the
 * number of payments that player forwent. Returns the cubes gained.
 */
export function crownFirmDividendReward(g: Game, f: FirmState, count: number, forgo: Record<string, number> = {}): number {
  const s = g.s
  if (!s.crown || count < 1 || isCrownSeat(s, f.manager)) return 0
  const crown = s.crown.seat
  const held = (p: PlayerId): number => f.shares.filter((x) => x === p).length
  const paid = (p: PlayerId): number => held(p) * count - (forgo[String(p)] ?? 0)
  const x = held(crown)
  if (x < 1) return 0
  const mine = paid(crown)
  if (mine < 1) return 0
  for (const q of new Set(f.shares)) if (q !== crown && paid(q) > mine) return 0
  const n = gainCubes(g, f.manager, Math.min(3, x))
  if (n > 0) g.log(`Favor: player ${f.manager} paid the Crown firm share dividends at least equal to anybody else's (+${n} cube(s))`)
  return n
}

// ───────────────────────────── Game End (p15) ─────────────────────────────
/** [SOLO] Only first place scores the Power Award: second place VP are dropped (a tie for first still shares the second-place award). */
export function soloPowerAward(s: GameState, awards: Map<PlayerId, number>, top: PlayerId[]): Map<PlayerId, number> {
  if (!isSolo(s)) return awards
  if (top.length === 1) {
    const only = new Map<PlayerId, number>()
    only.set(top[0]!, awards.get(top[0]!) ?? 0)
    return only
  }
  return awards
}
/** [SOLO] If the Company failed the soloist adjusts their own VP by the table (scenario x game turn of the failure). Returns the adjustment. */
export function soloFailureAdjust(g: Game): number {
  const s = g.s
  if (!isSolo(s) || !s.companyFailed) return 0
  const sc = s.config.scenario === 'long_1710' ? '1710' : s.config.scenario
  const adj = soloFailurePenalty(sc as '1710' | '1758' | '1813', s.turn) ?? 0
  const solo = crownOf(s).humans[0]!
  if (adj !== 0) {
    addVp(g, solo, adj)
    g.log(`Company failure (turn ${s.turn}, ${sc}): the soloist adjusts their victory points by ${adj}`)
  } else g.log(`Company failure (turn ${s.turn}, ${sc}): no victory point adjustment for the soloist`)
  return adj
}
