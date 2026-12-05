// Company Operation views: every ops fixture renders its custom view, shows the key facts, and the allocation plan
// is played out through the engine's own options.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderToString } from 'preact-render-to-string'
import { describe, expect, it } from 'vitest'
import { legalActions } from '../../engine/src/engine.js'
import type { GameConfig, GameState } from '../../engine/src/types.js'
import { loadState, session } from '../src/session.js'
import { VIEWS } from '../src/views/registry.js'
import { evenSplit, runAllocation } from '../src/views/ops_chairman.js'
import '../src/views/ops.js'

const KINDS = ['ops_chairman_action', 'ops_chairman_consent', 'ops_director_action', 'ops_director_envoy', 'ops_director_transfer', 'ops_gg_action', 'ops_gg_choice', 'ops_shipping_action', 'ops_military_assign', 'ops_military_commander', 'ops_military_transfer', 'ops_china_action']
const load = (f: string) => JSON.parse(readFileSync(join(import.meta.dirname, '../fixtures', f), 'utf8')) as { state: GameState; config: GameConfig }

describe('ops views', () => {
  for (const k of KINDS) for (const n of [1, 2, 3]) {
    it(`${k}-${n} renders and handles at least one option`, () => {
      const d = load(`${k}-${n}.json`)
      loadState(d.state, d.config)
      const s = session.get()
      const r = VIEWS[k]!({ state: s.state!, pending: s.state!.pending!, options: s.options, act: () => true, viewer: null })
      const html = renderToString(<>{r.node}</>)
      expect([...r.handled].length).toBeGreaterThan(0)
      expect(html).toMatch(/<button/)
      expect(html).not.toMatch(/undefined|NaN|\[object/)
      expect(html).not.toMatch(/_(?:of|general|china)_?/) // no raw office ids
    })
  }
  it('evenSplit sums to the balance', () => {
    const o = evenSplit(['a', 'b', 'c'], 8, () => true)
    expect(Object.values(o).reduce((x, y) => x + y, 0)).toBe(8)
    expect(Math.max(...Object.values(o)) - Math.min(...Object.values(o))).toBeLessThanOrEqual(1)
  })
  it('runAllocation pays the whole plan with engine options and finishes', () => {
    const d = load('ops_chairman_action-1.json')
    loadState(d.state, d.config)
    const st = session.get().state!
    const offices = [...new Set(legalActions(st).filter((a) => a.type === 'allocate').map((a) => a.office as string))]
    const plan = evenSplit(offices, st.company.balance, () => true)
    const before = offices.map((o) => st.offices[o as 'chairman'].treasury)
    runAllocation(plan, true)
    const after = session.get().state!
    expect(after.company.balance).toBe(0)
    offices.forEach((o, i) => expect(after.offices[o as 'chairman'].treasury - before[i]!).toBe(plan[o] ?? 0))
    expect(after.pending?.kind).not.toBe('ops_chairman_action')
  })
})
