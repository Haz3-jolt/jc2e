// Plays real bot games and renders every late-phase decision that arises (not just the sampled fixtures).
import { renderToString } from 'preact-render-to-string'
import { describe, expect, it } from 'vitest'
import { chooseAction, makeRng } from '../../engine/src/bot.js'
import { apply, isOver, legalActions, newGame } from '../../engine/src/engine.js'
import type { GameConfig } from '../../engine/src/types.js'
import { TableShell } from '../src/components/table/TableShell.js'
import { loadState } from '../src/session.js'
import '../src/views/index.js'

const KINDS = new Set(['events_defend', 'econ_dividends', 'econ_upkeep', 'econ_royal_protection'])
describe('late decisions in real games', () => {
  it('render without errors and expose at least one control', () => {
    const seen: Record<string, number> = {}
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const config: GameConfig = { scenario: seed % 2 ? '1710' : '1813', players: 4, seed, names: ['A', 'B', 'C', 'D'] }
      let st = newGame(config)
      const rng = makeRng(seed)
      for (let i = 0; i < 4000 && !isOver(st); i++) {
        const p = st.pending
        if (p && KINDS.has(p.kind) && (seen[p.kind] ?? 0) < 6) {
          seen[p.kind] = (seen[p.kind] ?? 0) + 1
          loadState(st, config)
          const html = renderToString(<TableShell />)
          expect(html, `${p.kind} seed ${seed} step ${i}`).not.toContain('View error')
          expect(html).toContain('<button')
        }
        const o = legalActions(st)
        if (!o.length) break
        st = apply(st, chooseAction(st, o, rng)).state
      }
    }
    console.log('late decisions rendered:', JSON.stringify(seen))
    expect(Object.keys(seen).length).toBeGreaterThan(0)
  })
})
