// Interfaces shared by the engine and phase modules (kept separate to avoid import cycles).
import type { Game } from './game.js'
import type { Action, Pending, Phase } from './types.js'

export interface PendingHandler {
  /** Enumerate legal actions for the pending decision (may be a representative sample for huge spaces). */
  options(g: Game, p: Pending): Action[]
  /** Validate and apply `a`; throw IllegalAction when invalid. The engine has already cleared `pending`. */
  apply(g: Game, p: Pending, a: Action): void
  /**
   * Optional. Called after a side action (trade, card play) while this decision is pending, on the live working copy. pending.data is only a hint:
   * if the facts the decision was built from changed (e.g. a consent chain whose shareholders traded), re-derive any cached ctx and return true to
   * DROP the pending decision, so that the phase module's advance() asks again from the CURRENT state (or moves on). Return false to keep it.
   * (Independently, a pending decision whose options() became empty is always dropped.)
   */
  replan?(g: Game, p: Pending): boolean
}
export interface PhaseModule {
  phase: Phase
  /** Perform automatic work for the current step; must either set a pending decision, change phase, or change step. */
  advance(g: Game): void
  handlers: Record<string, PendingHandler>
}
export interface SideHandler {
  /** Return legal actions of this side-action type for the current state (for UIs/fuzzing). */
  options?(g: Game): Action[]
  apply(g: Game, a: Action): void
}


/** One unit of the Company Operation phase (an office, or a whole Presidency). State lives in g.s.ctx.sub. */
export interface OpUnit {
  id: string
  /** Continue this unit. Return true when it has nothing more to do this turn. May set a pending decision (return false). */
  advance(g: Game): boolean
  handlers: Record<string, PendingHandler>
}
