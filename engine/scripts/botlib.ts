// Shared helpers for the bot scripts (sim / audit / narrate): play one full game with the heuristic bot.
import { chooseAction, makeRng, type BotParams } from '../src/bot.js'
import { apply, isOver, legalActions, legalSideActions, newGame } from '../src/engine.js'
import { checkInvariants } from '../src/invariants.js'
import type { Action, GameConfig, GameState, ScenarioId } from '../src/types.js'

export const SCENARIOS: ScenarioId[] = ['1710', '1758', '1813', 'long_1710']

export interface PlayOpts {
  scenario: ScenarioId
  players: number
  seed: number
  params?: Partial<BotParams>
  /** called before each action with the state and the chosen action */
  onStep?: (s: GameState, a: Action, kind: string) => void
  /** called after each action with the new state */
  afterStep?: (before: GameState, a: Action, after: GameState, kind: string) => void
  maxSteps?: number
  /** probability that a decision is answered uniformly at random instead of by the bot (stress testing) */
  randomRate?: number
  /** probability that a random legal side action (transfer, promise call, blackmail play) is injected before a decision (stress testing) */
  sideRate?: number
  checkInv?: boolean
  /** extra GameConfig fields (e.g. { crown: true, difficulty: 'hard' } for solo / two-player games; `players` then counts the Crown seat) */
  config?: Partial<GameConfig>
}
export interface PlayResult {
  state: GameState
  steps: number
  fallbacks: number
  error?: string
  invariantErrors: string[]
  ms: number
}

/** Play a game to the end (or error). Illegal bot actions fall back to a random option (counted). */
export function playBotGame(o: PlayOpts): PlayResult {
  const t0 = performance.now()
  const rng = makeRng(o.seed * 7919 + 13)
  const fallRng = makeRng(o.seed * 31 + 7)
  let s = newGame({ scenario: o.scenario, players: o.players, seed: o.seed, ...o.config })
  let steps = 0
  let fallbacks = 0
  const invariantErrors: string[] = []
  const max = o.maxSteps ?? 20000
  let error: string | undefined
  while (!isOver(s) && steps < max) {
    const opts = legalActions(s)
    if (opts.length === 0) {
      error = `no legal actions at ${s.phase}/${s.pending?.kind}`
      break
    }
    if ((o.sideRate ?? 0) > 0 && rng() < o.sideRate!) {
      const so = legalSideActions(s)
      if (so.length) {
        const sa = so[Math.floor(rng() * so.length)]!
        try {
          s = apply(s, sa).state
          steps++
          continue
        } catch {
          // an illegal injected side action is simply ignored
        }
      }
    }
    const kind = s.pending!.kind
    let a = (o.randomRate ?? 0) > 0 && rng() < o.randomRate! ? opts[Math.floor(rng() * opts.length)]! : chooseAction(s, opts, rng, o.params)
    o.onStep?.(s, a, kind)
    let next: GameState
    try {
      next = apply(s, a).state
    } catch (e) {
      fallbacks++
      if (process.env.BOT_DEBUG) console.error(`bot illegal [${kind}] ${JSON.stringify(a)}: ${(e as Error).message}`)
      a = opts[Math.floor(fallRng() * opts.length)]!
      try {
        next = apply(s, a).state
      } catch (e2) {
        error = `apply threw on fallback ${kind}: ${(e2 as Error).message}`
        break
      }
    }
    if (o.checkInv) {
      const inv = checkInvariants(next)
      if (inv.length) {
        invariantErrors.push(`${kind}: ${inv.join('; ')}`)
        error = 'invariant ' + inv[0]
        s = next
        break
      }
    }
    o.afterStep?.(s, a, next, kind)
    s = next
    steps++
  }
  if (!isOver(s) && !error) error = 'step budget exhausted'
  return { state: s, steps, fallbacks, error, invariantErrors, ms: performance.now() - t0 }
}

export function failureReason(s: GameState): string | null {
  for (const l of s.log) if (l.text.startsWith('THE COMPANY HAS FAILED')) return l.text.replace('THE COMPANY HAS FAILED: ', '')
  return null
}
export function failureTurn(s: GameState): number | null {
  for (const l of s.log) if (l.text.startsWith('THE COMPANY HAS FAILED')) return l.turn
  return null
}
