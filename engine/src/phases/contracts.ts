// Cross-module contracts. Each function has ONE owner module that replaces the default body; everyone else just calls it.
// Defaults are safe no-ops so the game keeps running while modules are built.
import type { Game } from '../game.js'
import { boardOfControlWindowImpl, enactGovernorGeneralImpl, militaryOversightWindowImpl } from './parliament_contracts.js'
import { firmRevenueRun } from './firms_revenue.js'
import { runFirmFinalScoring as firmsFinal } from './firms_final.js'
import { beginHire as hiringBegin, hireActive as hiringActive } from './hiring.js'
import { loseRegionImpl } from './events_core.js'
import type { OfficeId, PlayerId, RegionId } from '../types.js'
import { nepotismWaived as cardsNepotismWaived } from './cards_promises.js'
import { cardsRevenueWindow as cardsRevenueWindowImpl, offerReroll as offerRerollImpl, takeRerollOutcome as takeRerollOutcomeImpl } from './cards_blackmail.js'
import { onRegimentAdded as onRegimentAddedImpl, onShipBought as onShipBoughtImpl, onWorkshopBought as onWorkshopBoughtImpl } from './cards_prestige.js'
import { dropOfficeBonus as dropOfficeBonusImpl, noteOfficeBonus as noteOfficeBonusImpl } from './cards_promises.js'

/** OWNER: firms. Called by Revenue at the very start of the phase: firms pay expenses & dividends (rules p41-42).
 *  Return true when finished (may set a pending decision and return false; it is called again after each answer). */
export function firmRevenueAdvance(g: Game): boolean {
  return firmRevenueRun(g)
}

/** OWNER: hiring. Start an immediate hire of `office` (used when the China office is created mid-turn).
 *  Resolves at once when possible, otherwise sets a pending decision. Check hireActive() afterwards. */
export function beginHire(g: Game, office: OfficeId): void {
  hiringBegin(g, office)
}
/** OWNER: hiring. True while a hire started by beginHire() still awaits decisions. */
export function hireActive(g: Game): boolean {
  return hiringActive(g)
}

/** OWNER: cards. Nepotism (rules p14): true when `consenter` has waived their consent for `hirer` hiring their own family
 *  member (e.g. a "Consent to Nepotism" promise card held by the hirer). Default: not waived, the consenter is asked. */
export function nepotismWaived(g: Game, hirer: PlayerId, candidateOwner: PlayerId, consenter: PlayerId): boolean {
  return cardsNepotismWaived(g, hirer, candidateOwner, consenter)
}

/** OWNER: parliament. Create the Governor General office from a passed law (rules p26). */
export function enactGovernorGeneral(g: Game): void {
  enactGovernorGeneralImpl(g)
}

/** OWNER: operation/china unit. Open trade with China: create the office (rules p18, p25); callers then beginHire(). */
export function createChinaOffice(g: Game): void {
  if (g.s.offices.superintendent_china.inPlay) return
  g.s.offices.superintendent_china.inPlay = true
  g.s.company.chinaOpen = true
  g.log('The office of Superintendent of Trade in China is created')
}

/** OWNER: events. Resolve a successful Company-region loss (rules p29 Region Loss steps). */
export function loseRegion(g: Game, region: RegionId, opts: { invasionCrisis: boolean; by?: RegionId; tower?: number }): void {
  loseRegionImpl(g, region, opts)
}

/** OWNER: firms. Called by Final Scoring right after firm shares/Debtor's Prison are scored (rules p37): shareholders may each perform one
 *  special retirement. Return true when finished (may pend and return false; called again after each answer). Default: nothing to do. */
export function runFirmFinalScoring(g: Game): boolean {
  return firmsFinal(g)
}

/** OWNER: econ (events calls it). Record that `player`'s Governor was removed by a Region Loss; used by the "British Despots of India" failure card
 *  when it happens on the final turn. */
export function noteGovernorLost(g: Game, player: PlayerId): void {
  const e = (g.s.ext.econ ??= {})
  ;(e.governorsLost ??= []).push({ turn: g.s.turn, player })
}

/** OWNER: parliament. Board of Control law: call right after any office except the Chairman has finished acting (rules: law card).
 *  Returns true when nothing (more) is to be done; false when a decision for the Prime Minister is pending (call again after it is answered). */
export function boardOfControlWindow(g: Game, afterOffice: OfficeId): boolean {
  return boardOfControlWindowImpl(g, afterOffice)
}
/** OWNER: parliament. Military Oversight law: call right after Military Affairs has acted. Same return protocol as boardOfControlWindow. */
export function militaryOversightWindow(g: Game): boolean {
  return militaryOversightWindowImpl(g)
}

// ───────────────────────────── cards module contracts (OWNER: cards) ─────────────────────────────
/** Foundry (prestige enterprise): call right after any player bought a workshop. */
export function onWorkshopBought(g: Game, buyer: PlayerId): void {
  onWorkshopBoughtImpl(g, buyer)
}
/** Foundry: call each time regiment(s) are added to an Army (n = how many). */
export function onRegimentAdded(g: Game, n = 1): void {
  onRegimentAddedImpl(g, n)
}
/** Shipbuilders: call when the Manager of Shipping buys extra ship(s) or Company ship(s) (n = how many). */
export function onCompanyShipBought(g: Game, n = 1): void {
  onShipBoughtImpl(g, n)
}
/** Mercantile / Diplomatic Connection: call right after a Trade (kind 'trade': President or firm) or Deploy (kind 'deploy': Commander) check
 *  that was rolled with `dice` dice. Returns true when a decision was made pending (return/wait; you are re-entered after it resolves, then call
 *  takeRerollOutcome). Returns false when nobody holds a usable card (nothing to do). */
export function offerReroll(g: Game, kind: 'trade' | 'deploy', actor: PlayerId, dice: number): boolean {
  return offerRerollImpl(g, kind, actor, dice)
}
/** After offerReroll() returned true and was answered: {forced:true, dice} means reroll with `dice` dice (half, rounded down; 0 = automatic failure). */
export function takeRerollOutcome(g: Game, kind: 'trade' | 'deploy', actor: PlayerId): { forced: boolean; dice: number } | null {
  return takeRerollOutcomeImpl(g, kind, actor)
}
/** Company Fraud window: call once when the Revenue phase begins (flow.ts does). May set a pending decision. */
export function cardsRevenueWindow(g: Game): void {
  cardsRevenueWindowImpl(g)
}
/** "Take my officeholder's bonus" promise: ops modules call this when an officeholder personally earns cash for acting
 *  (President's per-order bonus, Governor bonus...). dropOfficeBonus when a catastrophically failed office is removed. */
export function noteOfficeBonus(g: Game, player: PlayerId, office: string, amount: number): void {
  noteOfficeBonusImpl(g, player, office, amount)
}
export function dropOfficeBonus(g: Game, player: PlayerId, office: string): void {
  dropOfficeBonusImpl(g, player, office)
}
