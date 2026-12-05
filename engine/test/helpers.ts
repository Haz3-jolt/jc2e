import { Game } from '../src/game.js'
import { run } from '../src/engine.js'
import { newGame } from '../src/engine.js'
import type { GameConfig, GameState, OfficeId, Phase } from '../src/types.js'

/** Build a game, then let the test rewrite plain-JSON state and re-enter the engine loop at (phase, step). */
export function stateAt(cfg: Partial<GameConfig>, phase: Phase, step: string, mutate: (s: GameState) => void = () => {}): GameState {
  const s = newGame({ scenario: '1710', players: 4, seed: 11, ...cfg })
  s.pending = null
  s.phase = phase
  s.step = step
  s.ctx = {}
  mutate(s)
  const g = new Game(s)
  run(g)
  return s
}
export function vacateAll(s: GameState): void {
  for (const o of Object.keys(s.offices) as OfficeId[]) s.offices[o].holder = null
  s.chairman = null
  s.chairmanShare = false
}
