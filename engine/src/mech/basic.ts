// Shared mechanics: cash, VP, family pieces, shares, offices, dice checks, Company track movement.
import { DEBT, OFFICE_DEFS, PRIZES, STANDING } from '../data/index.js'
import { Game, assert } from '../game.js'
import type { GameState, OfficeId, PlayerId } from '../types.js'
import { LIMITS } from '../data/index.js'

// ───────────────────────────── cash & VP ─────────────────────────────
export function canPay(g: Game, p: PlayerId, amount: number): boolean {
  return g.player(p).cash >= amount
}
/** Pay `amount` from a family treasury to the bank. */
export function pay(g: Game, p: PlayerId, amount: number): void {
  assert(amount >= 0, 'negative payment')
  assert(g.player(p).cash >= amount, `player ${p} cannot pay £${amount}`)
  g.player(p).cash -= amount
}
export function gain(g: Game, p: PlayerId, amount: number): void {
  g.player(p).cash += amount
}
export function transferCash(g: Game, from: PlayerId, to: PlayerId, amount: number): void {
  assert(amount > 0, 'transfer must be positive')
  pay(g, from, amount)
  gain(g, to, amount)
}
export function addVp(g: Game, p: PlayerId, n: number): void {
  g.player(p).vp += n
}

// ───────────────────────────── family pieces ─────────────────────────────
/** Number of a player's family pieces (18; 36 for the Crown) currently on the board (everything except their supply). */
export function piecesOnBoard(s: GameState, p: PlayerId): number {
  let n = 0
  n += s.court.filter((x) => x === p).length
  if (s.chairmanShare && s.chairman === p) n += 1
  n += s.stock.filter((x) => x === p).length
  for (const [id, o] of Object.entries(s.offices)) {
    if (id === 'chairman') continue // the Chairman's piece is the share in the Chairman slot
    if (o.holder === p) n += 1
  }
  for (const w of Object.values(s.writers)) n += w.filter((x) => x === p).length
  for (const order of Object.values(s.orders)) if (order.writer?.player === p) n += 1
  n += s.officersInTraining.filter((x) => x === p).length
  for (const a of Object.values(s.armies)) {
    if (a.commander === p) n += 1
    for (const pc of a.pieces) if (pc.kind === 'officer' && pc.owner === p) n += 1
  }
  n += s.pensioners.filter((x) => x === p).length
  for (const prize of s.prizes) n += prize.filter((x) => x === p).length
  n += s.debtorsPrison.filter((x) => x === p).length
  for (const pl of s.players) if (pl.firm) n += pl.firm.shares.filter((x) => x === p).length
  return n
}
/** Family pieces a player owns in total: 18, or 36 for the Crown automaton (rules p43). */
export function pieceCap(s: GameState, p: PlayerId): number {
  return s.players[p]?.isCrown ? LIMITS.crownFamilyPieces : LIMITS.familyPieces
}
export function supply(s: GameState, p: PlayerId): number {
  return pieceCap(s, p) - piecesOnBoard(s, p)
}
/** Pieces a player can place right now: supply plus pieces they could take back off prizes. */
export function availablePieces(s: GameState, p: PlayerId): number {
  return Math.max(0, supply(s, p)) + s.prizes.reduce((n, pr) => n + pr.filter((x) => x === p).length, 0)
}
/**
 * Make sure `p` has a family piece to place. If the supply is empty the rules force taking one off a prize
 * (losing that prize's VP). The engine auto-selects the cheapest prize (TODO: let the player choose).
 * Returns false if the player truly has no piece available.
 */
export function ensurePiece(g: Game, p: PlayerId): boolean {
  if (supply(g.s, p) > 0) return true
  for (let i = 0; i < g.s.prizes.length; i++) {
    const prize = g.s.prizes[i]!
    const k = prize.indexOf(p)
    if (k >= 0) {
      prize.splice(k, 1)
      addVp(g, p, -PRIZES[i]!.vp)
      g.log(`Player ${p} had no family piece to place and took one from prize ${i + 1} (−${PRIZES[i]!.vp} VP)`)
      return true
    }
  }
  return false
}

// ───────────────────────────── Company shares ─────────────────────────────
export function sharesOf(s: GameState, p: PlayerId): number {
  return s.court.filter((x) => x === p).length + (s.chairmanShare && s.chairman === p ? 1 : 0)
}
export function totalShares(s: GameState): number {
  return s.court.length + (s.chairmanShare ? 1 : 0)
}
/** Shares of p that may be invested/traded: excludes the Chairman slot and immature (created this turn) shares. */
export function matureTradableShares(s: GameState, p: PlayerId): number {
  const immature = s.immatureShares.filter((x) => x === p).length
  return s.court.filter((x) => x === p).length - immature
}
/** "Weak" Company shares: Standing and/or Debt on a lined space. */
export function companyIsWeak(s: GameState): boolean {
  return STANDING.lined.includes(s.company.standing) || DEBT.lined.includes(s.company.debt)
}

// ───────────────────────────── offices ─────────────────────────────
export function holderOf(s: GameState, office: OfficeId): PlayerId | null {
  return s.offices[office].holder
}
export function officesHeldBy(s: GameState, p: PlayerId): OfficeId[] {
  return (Object.keys(s.offices) as OfficeId[]).filter((o) => s.offices[o].holder === p)
}
export function officeInPlay(s: GameState, office: OfficeId): boolean {
  return s.offices[office].inPlay
}
export function isVacant(s: GameState, office: OfficeId): boolean {
  const o = s.offices[office]
  return o.inPlay && o.holder === null
}
/** Offices in play and vacant, in hiring order (ascending number on the card back). */
export function vacantOffices(s: GameState): OfficeId[] {
  return (Object.keys(s.offices) as OfficeId[])
    .filter((o) => isVacant(s, o))
    .sort((a, b) => OFFICE_DEFS[a].order - OFFICE_DEFS[b].order || (a < b ? -1 : 1))
}
/**
 * Remove the holder of an office. `to`: where the piece goes — 'pensioner' (retirement) or 'supply' (catastrophe, fired).
 * Fatigue returns to the supply. The office card goes to the Vacant Offices box (stays in play).
 */
export function vacate(g: Game, office: OfficeId, to: 'pensioner' | 'supply'): PlayerId | null {
  const o = g.s.offices[office]
  const who = o.holder
  if (who === null) return null
  o.holder = null
  o.fatigue = 0
  if (office === 'chairman') {
    g.s.formerChairman = who
    g.s.chairman = null
    g.s.chairmanShare = false
  }
  if (to === 'pensioner') g.s.pensioners.push(who)
  g.log(`${officeName(office)} vacated by player ${who} (${to})`)
  return who
}
export function appoint(g: Game, office: OfficeId, p: PlayerId): void {
  const o = g.s.offices[office]
  assert(o.inPlay, `${office} not in play`)
  assert(o.holder === null, `${office} not vacant`)
  o.holder = p
  if (office === 'chairman') {
    g.s.chairman = p
    g.s.chairmanShare = true
  }
}
export function officeName(o: OfficeId): string {
  return OFFICE_DEFS[o].name
}

// ───────────────────────────── dice ─────────────────────────────
export type CheckResult = 'success' | 'failure' | 'catastrophe'
export interface CheckOutcome {
  rolls: number[]
  lowest: number | null
  result: CheckResult
  /** number of dice showing 1 or 2 */
  successes: number
}
/** Roll `dice` dice; the lowest die decides: 1-2 success, 3-4 failure, 5-6 catastrophic failure. 0 dice = failure. */
export function rollCheck(g: Game, dice: number): CheckOutcome {
  const n = Math.max(0, Math.floor(dice))
  if (n === 0) return { rolls: [], lowest: null, result: 'failure', successes: 0 }
  const rolls = g.rollDice(n)
  const lowest = Math.min(...rolls)
  const result: CheckResult = lowest <= 2 ? 'success' : lowest <= 4 ? 'failure' : 'catastrophe'
  const successes = rolls.filter((r) => r <= 2).length
  g.log(`Check with ${n} dice: [${rolls.join(',')}] → ${result}`, { rolls, result })
  return { rolls, lowest, result, successes }
}

// ───────────────────────────── Company tracks ─────────────────────────────
export function failCompany(g: Game, reason: string): void {
  if (!g.s.companyFailed) {
    g.s.companyFailed = true
    g.log(`THE COMPANY HAS FAILED: ${reason}`)
  }
}
/** Move the Standing marker (negative = left/worse). Reaching F fails the Company. */
export function adjustStanding(g: Game, delta: number, reason: string): void {
  const c = g.s.company
  const before = c.standing
  c.standing = Math.max(STANDING.failure, Math.min(STANDING.max, c.standing + delta))
  if (c.standing !== before) g.log(`Standing ${before}→${c.standing} (${reason})`)
  if (c.standing === STANDING.failure) failCompany(g, reason)
}
export function addBalance(g: Game, amount: number): void {
  g.s.company.balance += amount
  if (g.s.company.balance < 0) g.s.company.balance = 0
}
export function advanceDebt(g: Game, n = 1): number {
  const c = g.s.company
  const moved = Math.min(n, DEBT.max - c.debt)
  c.debt += moved
  c.balance += 5 * moved
  return moved
}
export function treasuryOf(s: GameState, office: OfficeId): number {
  return s.offices[office].treasury
}
export function addTreasury(g: Game, office: OfficeId, n: number): void {
  g.s.offices[office].treasury += n
}
