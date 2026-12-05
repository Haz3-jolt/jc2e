// Registry of Crown decision policies (kept free of engine imports so that policy builders can import it without cycles).
//
// When the engine finds a pending decision whose `player` is the Crown seat it (1) opens the favor window of that decision kind (if favors are
// registered for it, see favors.ts), then (2) calls CROWN_POLICY[kind]. A policy is a pure function of the state: it never mutates it.
import type { Game } from '../game.js'
import type { Action, GameState, Pending, PlayerId } from '../types.js'

export interface CrownCtx {
  g: Game
  s: GameState
  /** the Crown's pending decision (kind, data, ...) */
  pending: Pending
  /** every legal action offered by the handler's own options() (the Crown may also construct an action that apply() accepts). */
  options: Action[]
  seat: PlayerId
  /** modifications written by favors performed in this decision's favor window (mods[pending.kind]). */
  mods: Record<string, unknown>
}
/** The soloist (or Button holder) takes a free choice among these candidate Crown actions ("when the rules do not otherwise make a distinction"). */
export interface CrownAsk {
  ask: Action[]
  prompt?: string
}
export type CrownPolicyFn = (c: CrownCtx) => Action | CrownAsk | undefined

/** kind -> policy. Builders add entries (see src/crown/policies/index.ts); a missing kind uses the generic fallback (first legal option, passing preferred). */
export const CROWN_POLICY: Record<string, CrownPolicyFn> = {}
export function registerCrownPolicy(kind: string, fn: CrownPolicyFn): void {
  CROWN_POLICY[kind] = fn
}
/**
 * Pre-policies of a kind are consulted (in registration order) BEFORE CROWN_POLICY[kind]; one that returns undefined defers to the next / to the main
 * policy. Use it when a kind is shared by several handbook pages (e.g. parl_vote: the special Deregulation vote vs regular Parliament votes) so that
 * builders never overwrite each other's registration.
 */
export const CROWN_PRE_POLICY: Record<string, CrownPolicyFn[]> = {}
export function registerCrownPrePolicy(kind: string, fn: CrownPolicyFn): void {
  ;(CROWN_PRE_POLICY[kind] ??= []).push(fn)
}
/** Register one policy for several kinds. */
export function registerCrownPolicies(map: Record<string, CrownPolicyFn>): void {
  for (const [k, f] of Object.entries(map)) CROWN_POLICY[k] = f
}

// ───────────────────────────── small helpers for policies ─────────────────────────────
/** Candidates with exactly one entry decide themselves; several = the soloist chooses; none = undefined (-> fallback). */
export function freeChoice(candidates: Action[], prompt?: string): Action | CrownAsk | undefined {
  if (candidates.length === 0) return undefined
  if (candidates.length === 1) return candidates[0]
  return { ask: candidates, prompt }
}
export const isAsk = (r: unknown): r is CrownAsk => !!r && typeof r === 'object' && 'ask' in (r as object)
/** First option satisfying the predicate. */
export const findOption = (c: CrownCtx, pred: (a: Action) => boolean): Action | undefined => c.options.find(pred)
/** First option of the given action type(s). */
export const optionOfType = (c: CrownCtx, ...types: string[]): Action | undefined => c.options.find((a) => types.includes(a.type))
/** The 'decline' answer of a decision: a pass / skip / no / decline / done style option (never a consent). Used for "the Crown will not consent". */
export const PASSIVE_RE = /(^|_)(pass|skip|decline|refuse|deny|none|no|done|stop)(_|$)/i
export const passiveOption = (c: { options: Action[] }): Action | undefined => c.options.find((a) => PASSIVE_RE.test(a.type))
/** Generic fallback: a passive option when there is one, else the first legal option. */
export const fallbackChoice = (options: Action[]): Action | undefined => options.find((a) => PASSIVE_RE.test(a.type)) ?? options[0]
