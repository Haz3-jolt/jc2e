// Player-only stand-in for engine/src/bot.ts (the rule bot): the player-only build has no bot seats, so the rule bot is not shipped.
// session.ts's bot runner only calls chooseAction for a 'bot' seat, which the player-only Setup never creates (and a loaded save has its bot / agent seats turned into people).
import type { Action, GameState } from '../../../../engine/src/types.js'
export type Rng = () => number
export function makeRng(seed: number): Rng {
  let a = seed >>> 0 || 1
  return () => ((a = (Math.imul(a, 1664525) + 1013904223) >>> 0) / 4294967296)
}
export function chooseAction(_s: GameState, options: Action[], _rng?: Rng): Action {
  return options[0]!
}
