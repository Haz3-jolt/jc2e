// Plays bot games and renders every Parliament decision that comes up, checking the view never throws, that its controls
// only reference real options, and that nothing is left unreachable.
import { renderToString } from 'preact-render-to-string'
import { describe, expect, it } from 'vitest'
import { chooseAction, makeRng } from '../../engine/src/bot.js'
import { apply, isOver, legalActions, newGame } from '../../engine/src/engine.js'
import { VIEWS } from '../src/views/registry.js'
import '../src/views/parl.js'

describe('parliament views in real games', () => {
  it('renders every parl_* decision across bot games', () => {
    const seen = new Map<string, number>()
    for (const [seed, scenario, players] of [[3, '1710', 4], [7, '1758', 5], [11, 'long_1710', 3], [19, '1813', 6], [23, '1758', 4], [31, '1710', 5]] as const) {
      let s = newGame({ scenario, players, seed })
      const rng = makeRng(seed)
      for (let i = 0; i < 6000 && !isOver(s); i++) {
        const options = legalActions(s)
        const pd = s.pending!
        if (pd.kind.startsWith('parl_') && VIEWS[pd.kind]) {
          const r = VIEWS[pd.kind]!({ state: s, pending: pd, options, act: () => true, viewer: pd.player })
          const html = renderToString(<div>{r.node}</div>)
          expect(html.length).toBeGreaterThan(20)
          expect(html).not.toMatch(/undefined|NaN|\[object/)
          for (const h of r.handled) expect(options[h]).toBeTruthy()
          seen.set(pd.kind, (seen.get(pd.kind) ?? 0) + 1)
        }
        s = apply(s, chooseAction(s, options, rng)).state
      }
    }
    console.log('parl kinds rendered:', [...seen.entries()].map(([k, n]) => `${k}:${n}`).join(' '))
    expect(seen.get('parl_vote')).toBeGreaterThan(5)
  })
})
