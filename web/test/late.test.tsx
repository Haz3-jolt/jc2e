import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderToString } from 'preact-render-to-string'
import { describe, expect, it } from 'vitest'
import { legalActions } from '../../engine/src/engine.js'
import type { GameState } from '../../engine/src/types.js'
import { TableShell } from '../src/components/table/TableShell.js'
import { loadState } from '../src/session.js'
import { defenceOptions, dividendPreview, enthusiasmCount, findDefence, keepSummaries, recommendedDefence, royalPreview } from '../src/views/late_logic.js'

const load = (name: string) => JSON.parse(readFileSync(join(import.meta.dirname, '../fixtures', name), 'utf8')) as { state: GameState; config: never }

describe('late logic', () => {
  it('defence options match selections and recommend regiments first', () => {
    const { state } = load('events_defend-2.json')
    const opts = legalActions(state)
    const army = state.armies.madras
    expect(defenceOptions(opts, 'madras').length).toBe(2)
    expect(findDefence(opts, 'madras', [1])).toBeGreaterThanOrEqual(0)
    expect(findDefence(opts, 'madras', [0, 1])).toBe(-1)
    const rec = recommendedDefence(opts, army, 'madras')
    expect(opts[rec]!.pieces).toEqual([0]) // regiment rather than the Nizam alliance
  })
  it('dividend preview: Public Enthusiasm needs total > expectation', () => {
    const { state } = load('econ_dividends-3.json')
    const exp = 8
    expect(dividendPreview(state, 4, 1).enthusiasm).toBe(false)
    expect(dividendPreview(state, 4, 3).enthusiasm).toBe(true)
    expect(dividendPreview(state, 4, 3).standingAfter).toBe(state.company.standing + 1)
    expect(enthusiasmCount([0, 1, 2, 3, 4], 4, exp)).toBe(3)
    expect(enthusiasmCount([0, 1], 4, exp)).toBeNull()
  })
  it('upkeep summaries order by VP lost', () => {
    const { state } = load('econ_upkeep-1.json')
    const r = keepSummaries(legalActions(state), [0, 1, 0, 0, 0])
    expect(r[0]!.vpLost).toBe(2)
  })
  it('royal protection preview', () => {
    const { state } = load('econ_royal_protection-3.json')
    const r = royalPreview(state, 2, 8)
    expect(r.standingIfLoans).toBe(state.company.standing - 2)
    expect(r.standingIfDiscard).toBe(state.company.standing - 1)
  })
})

describe('late views render', () => {
  for (const f of ['events_defend-1.json', 'events_defend-2.json', 'econ_dividends-1.json', 'econ_dividends-3.json', 'econ_upkeep-2.json', 'econ_royal_protection-2.json']) {
    it(f, () => {
      const d = load(f)
      loadState(d.state, d.config)
      const html = renderToString(<TableShell />)
      expect(html).not.toContain('View error')
    })
  }
})
