// Engine entry points: newGame / apply / legalActions.
//
// Protocol
//  - GameState.pending is the decision the game is waiting on (who, kind, data).
//  - Each pending `kind` has a PendingHandler registered by a phase module: options() enumerates legal actions
//    (used by UIs and the fuzz harness), apply() validates + executes one.
//  - "Side actions" (trades, promise calls, card plays) are accepted whenever the game is not over;
//    they are registered by modules in SIDE_HANDLERS and do not consume the pending decision.
//  - Phase modules expose advance(g): do automatic work for the current step, then either pend() a decision
//    or move on with finishPhase()/g.step(). The engine loops advance() until a decision is pending or the game ends.
import type { ApplyOptions } from './beats.js'
import { cloneJson } from './clone.js'
import { Game } from './game.js'
import { MODULES, SIDE_HANDLERS } from './phases/index.js'
import { createInitialState } from './setup.js'
import { crownSideGuard, crownWindowActor, isCrownPending, previewCrownDecision as previewCrown, resolveCrownPending } from './crown/index.js'
import type { PendingHandler, PhaseModule, SideHandler } from './protocol.js'
import type { Action, ApplyResult, GameConfig, GameState, Phase } from './types.js'
export type { PendingHandler, PhaseModule, SideHandler }
export type { ApplyOptions, Beat, BeatKind } from './beats.js'
import { IllegalAction } from './types.js'

const INTERRUPTIBLE: Phase[] = ['special_session', 'london', 'family', 'firms', 'hiring', 'operation', 'bonuses', 'revenue', 'upkeep']
const MAX_STEPS = 100000

function handlerFor(kind: string): PendingHandler {
  for (const m of MODULES) {
    const h = m.handlers[kind]
    if (h) return h
  }
  throw new IllegalAction(`no handler for pending kind ${kind}`)
}

/**
 * A UI (or a hostile client) can send any JSON as an action. Handlers validate with assert()/illegal(); anything they forgot to validate
 * shows up as a TypeError/RangeError while reading the payload. That is the caller's mistake, not an engine fault: report it as IllegalAction
 * (the state is untouched because apply() works on a clone). Errors thrown by run() (the automatic engine loop) are never converted.
 */
function guarded(fn: () => void): void {
  try {
    fn()
  } catch (e) {
    if (e instanceof TypeError || e instanceof RangeError) throw new IllegalAction(`malformed action: ${e.message}`)
    throw e
  }
}

/** Run automatic steps until a decision is pending or the game is over. */
export function run(g: Game): void {
  let guard = 0
  for (;;) {
    // Crown decisions (and their favor windows) are resolved by the engine itself; only favor windows / free choices ever reach a human
    while (g.s.pending && g.s.crown && isCrownPending(g.s)) {
      if (++guard > MAX_STEPS) throw new Error(`Crown decisions did not settle (pending=${g.s.pending.kind})`)
      resolveCrownPending(g, handlerFor)
    }
    if (g.s.pending || g.s.phase === 'over') break
    if (++guard > MAX_STEPS) throw new Error(`engine loop did not settle (phase=${g.s.phase} step=${g.s.step})`)
    if (g.s.companyFailed && INTERRUPTIBLE.includes(g.s.phase)) {
      g.log('Company failure: proceeding to Final Scoring')
      g.goto('final', 'start')
      continue
    }
    const mod = MODULES.find((m) => m.phase === g.s.phase)
    if (!mod) throw new Error(`no module for phase ${g.s.phase}`)
    mod.advance(g)
  }
}

/**
 * A side action (trade, card play) can make the pending decision impossible (e.g. the player gave away the cash for their only family action).
 * pending.data is only a hint, so when the pending decision no longer offers any legal answer it is dropped and the phase module's advance()
 * re-derives what is needed from the CURRENT state (it re-pends, skips the player, or moves on).
 */
function replanStale(g: Game): void {
  const p = g.s.pending
  if (!p || g.s.phase === 'over') return
  let h: PendingHandler
  try {
    h = handlerFor(p.kind)
  } catch {
    return // unknown kind (e.g. a test placeholder): nothing to re-plan
  }
  let stale = false
  try {
    stale = h.replan ? h.replan(g, p) : false
    if (!stale) stale = h.options(g, p).length === 0
  } catch (e) {
    if (!(e instanceof IllegalAction)) throw e
    stale = true
  }
  if (stale) {
    g.log('The pending decision is no longer possible after the trade; the game re-plans it')
    g.s.pending = null
  }
}

export function newGame(config: GameConfig): GameState {
  const s = createInitialState(config)
  const g = new Game(s)
  if (config.draftSetup) g.goto('setup', 'draft') // Draft Variant (phases/setup_draft.ts)
  else if (config.crown) g.goto('setup', 'crown_setup') // Crown setup (crown/setup.ts)
  else g.goto('special_session', 'start')
  run(g)
  return s
}

/** Apply one action. With { beats: true } the result also carries `beats` (opt-in narration, see beats.ts); the game outcome is identical either way. */
export function apply(state: GameState, action: Action, opts?: ApplyOptions): ApplyResult {
  const s = cloneJson(state)
  const g = new Game(s, opts)
  const done = (): ApplyResult => (g.beatsOn ? { state: s, log: g.out, beats: g.beats } : { state: s, log: g.out })
  if (s.phase === 'over') throw new IllegalAction('game is over')
  if (!action || typeof action !== 'object' || typeof action.type !== 'string') throw new IllegalAction('malformed action')
  const side = Object.prototype.hasOwnProperty.call(SIDE_HANDLERS, action.type) ? SIDE_HANDLERS[action.type] : undefined
  if (side) {
    if (!Number.isInteger(action.player) || action.player < 0 || action.player >= s.players.length) throw new IllegalAction(`no such player ${action.player}`)
    const why = crownSideGuard(s, action)
    if (why) throw new IllegalAction(why)
    guarded(() => side.apply(g, action))
    s.actionCount++
    replanStale(g)
    run(g)
    return done()
  }
  const pending = s.pending
  if (!pending) throw new IllegalAction('no decision is pending')
  if (pending.player !== null && action.player !== pending.player && !crownWindowActor(pending, action.player)) {
    throw new IllegalAction(`waiting on player ${pending.player}, not ${action.player}`)
  }
  const h = handlerFor(pending.kind)
  s.pending = null
  guarded(() => h.apply(g, pending, action))
  s.actionCount++
  run(g)
  return done()
}

/** Legal actions for the current pending decision plus available side actions. */
export function legalActions(state: GameState): Action[] {
  if (state.phase === 'over' || !state.pending) return []
  const g = new Game(cloneJson(state))
  const h = handlerFor(state.pending.kind)
  return h.options(g, state.pending)
}
export function legalSideActions(state: GameState): Action[] {
  if (state.phase === 'over') return []
  const g = new Game(cloneJson(state))
  const out: Action[] = []
  for (const h of Object.values(SIDE_HANDLERS)) if (h.options) out.push(...h.options(g))
  return state.crown ? out.filter((a) => !crownSideGuard(state, a)) : out
}
/** UI helper: what the Crown would answer to the decision parked behind the current favor window (null when none is parked). Pure. */
export function previewCrownDecision(state: GameState): ReturnType<typeof previewCrown> {
  return previewCrown(state, handlerFor)
}

export function isOver(state: GameState): boolean {
  return state.phase === 'over'
}
