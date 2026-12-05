// Plays whole games (random and bot choices, Deregulation and Crown modes) and renders every firms / card / crown decision that comes up.
import { renderToString } from 'preact-render-to-string'
import { describe, expect, it } from 'vitest'
import { chooseAction, makeRng } from '../../engine/src/bot.js'
import { apply, isOver, legalActions, newGame } from '../../engine/src/engine.js'
import type { GameConfig } from '../../engine/src/types.js'
import { loadState } from '../src/session.js'
import { VIEWS } from '../src/views/registry.js'
import '../src/views/index.js'
import { CrownPanel } from '../src/components/CrownPanel.js'

const MINE = /^(firms_(action|consent|strategy|dividend|emergency)|cards_(cancel_offer|force_trade|fraud_offer|reroll_offer|scandal_take|promise_choose)|crown_(favor|choose))$/

describe('fcc views in real games', () => {
  it('renders every decision of our kinds without errors', () => {
    const seen = new Map<string, number>()
    const games: GameConfig[] = [
      { scenario: '1813', players: 4, seed: 5 }, { scenario: '1813', players: 5, seed: 8 }, { scenario: '1813', players: 3, seed: 13 },
      { scenario: '1813', players: 2, seed: 21, crown: true, difficulty: 'normal' }, { scenario: '1813', players: 3, seed: 34, crown: true, difficulty: 'hard' },
      { scenario: '1758', players: 3, seed: 55, crown: true, difficulty: 'easy' }, { scenario: '1710', players: 2, seed: 89, crown: true },
      { scenario: '1813', players: 6, seed: 144 },
    ]
    for (const config of games) {
      let s = newGame(config)
      const rng = makeRng(config.seed)
      for (let i = 0; i < 9000 && !isOver(s); i++) {
        const options = legalActions(s)
        const pd = s.pending!
        if (MINE.test(pd.kind)) {
          loadState(s, config) // the viewer becomes the player to decide (as the shell's hand-over does)
          const r = VIEWS[pd.kind]!({ state: s, pending: pd, options, act: () => true, viewer: pd.player })
          const html = renderToString(<div>{r.node}</div>)
          expect(html, pd.kind).not.toMatch(/undefined|NaN|\[object/)
          expect(html).toContain('<button')
          for (const h of r.handled) expect(options[h]).toBeTruthy()
          seen.set(pd.kind, (seen.get(pd.kind) ?? 0) + 1)
        }
        if (s.crown && i % 400 === 0) {
          loadState(s, config)
          expect(renderToString(<CrownPanel />)).not.toMatch(/undefined|NaN/)
        }
        // mix random and bot choices so that rarely chosen options (forming firms, mergers, favors) get exercised
        const a = rng() < 0.5 ? options[Math.floor(rng() * options.length)]! : chooseAction(s, options, rng)
        s = apply(s, a).state
      }
    }
    console.log('fcc kinds rendered:', [...seen.entries()].map(([k, n]) => `${k}:${n}`).join(' '))
    expect(seen.get('firms_action')).toBeGreaterThan(5)
  })
})
