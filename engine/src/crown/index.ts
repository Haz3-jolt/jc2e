// The Crown automaton: engine hook + public API. See NOTES/crown.md ('API').
import { cloneJson } from '../clone.js'
import { Game } from '../game.js'
import type { PendingHandler } from '../protocol.js'
import type { Action, GameState, Pending, PlayerId } from '../types.js'
import { IllegalAction } from '../types.js'
import { openDecisionWindow } from './favors.js'
import { CROWN_POLICY, CROWN_PRE_POLICY, fallbackChoice, isAsk, type CrownCtx } from './registry.js'
import { crownOf, leadHuman } from './state.js'
import './policies/index.js'

export * from './state.js'
export * from './cards.js'
export * from './choose.js'
export * from './registry.js'
export * from './favors.js'
export { crownSetupModule } from './setup.js'
export { crownHandlers } from './handlers.js'

/** True while the pending decision belongs to the Crown (the engine resolves it itself). */
export function isCrownPending(s: GameState): boolean {
  return !!s.crown && !!s.pending && s.pending.player === s.crown.seat
}

/** In a two-player favor window either human may answer although the decision is addressed to the Button holder. */
export function crownWindowActor(p: Pending, player: PlayerId): boolean {
  return p.kind === 'crown_favor' && Array.isArray((p.data as { actors?: PlayerId[] }).actors) && (p.data as { actors: PlayerId[] }).actors.includes(player)
}
/**
 * The Crown never trades, consents or plays cards through side actions: negotiation with it happens only through favors. Returns the reason
 * a side action is refused, or null. (Own side actions of the Crown framework are exempt.)
 */
export function crownSideGuard(s: GameState, a: Action): string | null {
  if (!s.crown || a.type.startsWith('crown_')) return null
  const seat = s.crown.seat
  for (const k of ['player', 'from', 'to']) if (a[k] === seat) return 'the Crown cannot take part in trades or card plays (use favors)'
  return null
}

const sameAction = (a: Action, b: Action): boolean => JSON.stringify(a) === JSON.stringify(b)

/**
 * Resolve the Crown's pending decision (called by engine.run() while the pending player is the Crown seat):
 * favor window first (loops until the humans pass), then the registered policy, else the generic fallback (a passive option, else the first
 * legal one). The policy may return an action constructed by itself; one that the handler rejects is replaced by the fallback.
 */
export function resolveCrownPending(g: Game, handlerFor: (kind: string) => PendingHandler): void {
  const s = g.s
  const c = crownOf(s)
  const p = s.pending!
  if (c.favorDoneFor !== p.id) {
    if (openDecisionWindow(g)) return
    c.favorDoneFor = p.id
  }
  const h = handlerFor(p.kind)
  let options: Action[] = []
  try {
    options = h.options(g, p)
  } catch (e) {
    if (!(e instanceof IllegalAction)) throw e
  }
  let action: Action | undefined
  let fellBack = false
  if (c.decided && c.decided.pendingId === p.id) {
    action = c.decided.action
    c.decided = null
  } else {
    const policy = CROWN_POLICY[p.kind]
    const ctx: CrownCtx = { g, s, pending: p, options, seat: c.seat, mods: c.mods[p.kind] ?? {} }
    let r
    try {
      for (const pre of CROWN_PRE_POLICY[p.kind] ?? []) {
        r = pre(ctx)
        if (r !== undefined) break
      }
      if (r === undefined) r = policy ? policy(ctx) : undefined
    } catch (e) {
      if (!(e instanceof IllegalAction)) throw e
      r = undefined
    }
    if (isAsk(r)) {
      if (r.ask.length === 1) action = r.ask[0]
      else {
        c.held = p
        s.pending = null
        g.pend('crown_choose', leadHuman(s), r.prompt ?? `The Crown is indifferent (${p.kind}): choose for it`, { pendingId: p.id, kind: p.kind, candidates: r.ask })
        return
      }
    } else action = r
  }
  // a constructed action must be accepted by the handler: try it on a copy first (actions taken from options() are legal by contract)
  if (action && !options.some((o) => sameAction(o, action!))) {
    try {
      const t = new Game(cloneJson(s))
      const tp = t.s.pending!
      t.s.pending = null
      h.apply(t, tp, action)
    } catch (e) {
      if (!(e instanceof IllegalAction || e instanceof TypeError || e instanceof RangeError)) throw e
      action = undefined
    }
  }
  if (!action) {
    action = fallbackChoice(options)
    fellBack = true
    if (!action) throw new Error(`Crown decision ${p.kind} has no legal option`)
  }
  if (fellBack) c.fallbacks[p.kind] = (c.fallbacks[p.kind] ?? 0) + 1
  action = { ...action, player: c.seat }
  g.log(`Crown decides ${p.kind}`, { action })
  s.pending = null
  delete c.mods[p.kind]
  h.apply(g, p, action)
}

/**
 * UI helper (pure; works on a copy): what the Crown's rules answer to the decision parked behind the current favor window, with the
 * modifications paid for so far but WITHOUT opening favors again. `action` is its answer, `ask` the equally good candidates when the soloist
 * must choose for it, null when nothing is parked or the policy fell back to the generic default.
 */
export function previewCrownDecision(state: GameState, handlerFor: (kind: string) => PendingHandler): { action: Action | null; ask: Action[] | null; kind: string } | null {
  const held = state.crown?.held
  if (!state.crown || !held) return null
  try {
    const t = new Game(cloneJson(state))
    const c = crownOf(t.s)
    const p = t.s.crown!.held!
    t.s.pending = p
    const h = handlerFor(p.kind)
    let options: Action[] = []
    try {
      options = h.options(t, p)
    } catch (e) {
      if (!(e instanceof IllegalAction)) throw e
    }
    const ctx: CrownCtx = { g: t, s: t.s, pending: p, options, seat: c.seat, mods: c.mods[p.kind] ?? {} }
    let r
    for (const pre of CROWN_PRE_POLICY[p.kind] ?? []) {
      r = pre(ctx)
      if (r !== undefined) break
    }
    if (r === undefined) r = CROWN_POLICY[p.kind] ? CROWN_POLICY[p.kind]!(ctx) : undefined
    if (isAsk(r)) return { action: null, ask: r.ask, kind: p.kind }
    if (!r) {
      const f = fallbackChoice(options)
      return { action: f ?? null, ask: null, kind: p.kind }
    }
    return { action: r, ask: null, kind: p.kind }
  } catch {
    return null
  }
}
