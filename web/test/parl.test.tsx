// Parliament views: every sampled decision renders with its controls, the vote composer only maps onto engine options.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { renderToString } from 'preact-render-to-string'
import { describe, expect, it } from 'vitest'
import { legalActions } from '../../engine/src/engine.js'
import type { GameConfig, GameState } from '../../engine/src/types.js'
import { SupportMeter } from '../src/components/ParliamentPanel.js'
import { loadState } from '../src/session.js'
import { TableShell } from '../src/components/table/TableShell.js'
import { VIEWS } from '../src/views/registry.js'
import { nearest } from '../src/views/parl_vote.js'
import { effectOn, powerAfter, spaceTitle } from '../src/views/parl_shared.js'
import '../src/views/index.js'

const dir = join(import.meta.dirname, '../fixtures')
const files = readdirSync(dir).filter((f) => /^parl_.*\.json$/.test(f))

describe('parliament views', () => {
  for (const f of files) {
    it(`${f}: custom view covers the options and has no raw ids`, () => {
      const d = JSON.parse(readFileSync(join(dir, f), 'utf8')) as { kind: string; state: GameState; config: GameConfig }
      expect(VIEWS[d.kind], 'a view is registered').toBeTruthy()
      loadState(d.state, d.config)
      const html = renderToString(<TableShell />)
      expect(html).not.toContain('View error')
      const panel = html.slice(html.indexOf('</header>', html.indexOf('class="panel decision')), html.indexOf('decision-foot'))
      expect(panel).not.toMatch(/law_[a-z_]+/) // no raw law ids in the body (the engine prompt in the header is excluded below)
      expect(panel).not.toContain('Other choices')
    })
  }
})

describe('vote composer mapping', () => {
  const opts = [
    { i: 0, side: 'none' as const, cash: 0, cards: [], onBehalf: null },
    { i: 1, side: 'for' as const, cash: 1, cards: [], onBehalf: null },
    { i: 2, side: 'for' as const, cash: 3, cards: [], onBehalf: null },
    { i: 3, side: 'for' as const, cash: 0, cards: ['a'], onBehalf: null },
    { i: 4, side: 'for' as const, cash: 3, cards: ['a'], onBehalf: null },
    { i: 5, side: 'against' as const, cash: 3, cards: ['a'], onBehalf: 2 },
  ]
  it('snaps to the nearest offered option', () => {
    expect(nearest(opts, { side: 'for' }, { cash: 2, cards: [], onBehalf: null })?.i).toBe(1)
    expect(nearest(opts, { side: 'for', cards: ['a'] }, { cash: 3, cards: [], onBehalf: null })?.i).toBe(4)
    expect(nearest(opts, { side: 'against', onBehalf: null }, { cash: 1, cards: [], onBehalf: null })).toBeNull()
  })
})

describe('helpers', () => {
  it('power swap moves up the tree', () => {
    expect(powerAfter(['social', 'company_share', 'shipping', 'manufacturing'], 'manufacturing').next).toEqual(['social', 'manufacturing', 'shipping', 'company_share'])
    expect(powerAfter(['social', 'company_share', 'shipping', 'manufacturing'], 'social').topAlready).toBe(true)
  })
  it('meter clamps and shows verdict', () => {
    expect(renderToString(<SupportMeter value={14} />)).toContain('passes')
    expect(renderToString(<SupportMeter value={-3} preview={1} />)).toContain('fails')
  })
  it('policy effect math', () => {
    const d = JSON.parse(readFileSync(join(dir, 'parl_policy-1.json'), 'utf8')) as { state: GameState }
    const s = d.state
    const cw = (s.pending!.data as { cw: number }).cw
    expect(spaceTitle(s, cw)).toMatch(/on /)
    const e = effectOn(s, s.pending!.player!, cw)
    expect(e.cash).toBeLessThanOrEqual(0)
    expect(legalActions(s).length).toBeGreaterThan(0)
  })
})
