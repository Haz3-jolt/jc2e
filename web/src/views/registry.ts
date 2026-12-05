// Decision views: how each pending decision kind is presented to a human.
//
// PRINCIPLE: a view NEVER builds actions. It only selects among the engine's own legal `options` (which it receives),
// so the UI cannot offer an illegal move. A view returns the node to render plus the indexes of the options it exposed;
// every option it does not expose is rendered by the generic fallback underneath, so nothing is ever unreachable.
import type { ComponentChildren } from 'preact'
import type { Action, GameState, Pending, PlayerId } from '../../../engine/src/types.js'

export interface DecisionProps {
  state: GameState
  pending: Pending
  options: Action[]
  act: (a: Action) => boolean
  /** the human authorised to see private info right now (null = none) */
  viewer: PlayerId | null
}
export interface ViewResult {
  node: ComponentChildren
  /** indexes into `options` that this view makes reachable */
  handled: Iterable<number>
}
export type DecisionView = (p: DecisionProps) => ViewResult

export const VIEWS: Record<string, DecisionView> = {}
export function registerView(kind: string | string[], v: DecisionView): void {
  for (const k of Array.isArray(kind) ? kind : [kind]) VIEWS[k] = v
}

/** Indexes of options matching a predicate. */
export const where = (options: Action[], f: (a: Action) => boolean): number[] => options.flatMap((a, i) => (f(a) ? [i] : []))
