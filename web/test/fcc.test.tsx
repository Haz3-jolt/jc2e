// Firms, blackmail-card and Crown views: render every sampled decision directly (independent of the rest of the shell) and test the logic.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderToString } from 'preact-render-to-string'
import { describe, expect, it } from 'vitest'
import { legalActions } from '../../engine/src/engine.js'
import type { GameConfig, GameState } from '../../engine/src/types.js'
import { CrownPanel } from '../src/components/CrownPanel.js'
import { loadState } from '../src/session.js'
import { VIEWS } from '../src/views/registry.js'
import '../src/views/index.js'
import { maxDieDistribution } from '../src/views/cards_offers.js'
import { groupFavors } from '../src/views/crown_favor.js'
import { favorOffers, humanize } from '../src/views/crown_util.js'
import { indexFirmsOptions } from '../src/views/firms_action.js'
import { halvesLabel, halvesLabel as hl, describeProposal, mergePreview } from '../src/views/firms_util.js'

const dir = join(import.meta.dirname, '../fixtures')
const MINE = /^(firms_(action|consent|strategy|dividend|emergency)|cards_(cancel_offer|force_trade|fraud_offer|reroll_offer|scandal_take|promise_choose)|crown_(favor|choose))-\d+\.json$/
const files = readdirSync(dir).filter((f) => MINE.test(f))
const load = (f: string) => JSON.parse(readFileSync(join(dir, f), 'utf8')) as { kind: string; state: GameState; config: GameConfig }

function renderKind(state: GameState): { html: string; handled: number[]; n: number } {
  const options = legalActions(state)
  const pending = state.pending!
  const r = VIEWS[pending.kind]!({ state, pending, options, act: () => true, viewer: pending.player })
  return { html: renderToString(<div>{r.node}</div>), handled: [...r.handled], n: options.length }
}

describe('fcc views render every fixture', () => {
  it('has fixtures', () => expect(files.length).toBeGreaterThan(20))
  for (const f of files) {
    it(f, () => {
      const d = load(f)
      loadState(d.state, d.config)
      expect(VIEWS[d.kind]).toBeTruthy()
      const { html, handled, n } = renderKind(d.state)
      expect(html).not.toMatch(/undefined|NaN|\[object/)
      expect(html).toContain('fcc-q')
      expect(html).toMatch(/<button/)
      // every option the view claims to handle exists, and nothing is double counted
      expect(new Set(handled).size).toBe(handled.length)
      for (const i of handled) expect(i).toBeLessThan(n)
    })
  }
})

describe('cards_promise_choose (no sampled fixture)', () => {
  it('renders and lists every call', () => {
    const d = load('cards_fraud_offer-1.json')
    const s = structuredClone(d.state)
    s.promises = [
      { id: 'pr1', guarantor: 0, kind: 'take_2_or_less', holder: 1 },
      { id: 'pr2', guarantor: 0, kind: 'take_2_or_less', holder: 2 },
    ]
    s.pending = { id: 99, kind: 'cards_promise_choose', player: 0, prompt: 'x', data: { calls: [{ id: 'pr1', player: 1, amount: 2 }, { id: 'pr2', player: 2, amount: 2 }], rest: [] } }
    const { html, handled } = renderKind(s)
    expect(handled.length).toBe(2)
    expect(html).toContain('Take £2 or less')
  })
})

describe('logic', () => {
  it('halves are shown as fractions', () => {
    expect([-2, 0, 1, 2, 3, 4].map(halvesLabel)).toEqual(['−1', '0', '½', '1', '1½', '2'])
    expect(hl(1)).toBe('½')
  })
  it('max-of-n-dice distribution sums to 1 and favours high rolls', () => {
    for (const n of [1, 2, 5]) expect(maxDieDistribution(n).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 9)
    expect(maxDieDistribution(1)[5]).toBeCloseTo(1 / 6, 9)
    expect(maxDieDistribution(4)[5]!).toBeGreaterThan(maxDieDistribution(1)[5]!)
  })
  it('indexes firms options without losing any', () => {
    const d = load('firms_action-1.json')
    const options = legalActions(d.state)
    const me = d.state.pending!.player!
    const ix = indexFirmsOptions(options, me)
    const count = (ix.pass >= 0 ? 1 : 0) + Object.keys(ix.form).length + [...ix.invest.values()].reduce((n, m) => n + Object.keys(m).length, 0) + ix.takeover.size +
      [...ix.merge.values()].reduce((n, l) => n + l.length, 0) + ix.fit.length + ix.buyback.length + (ix.dissolve !== undefined ? 1 : 0)
    expect(count).toBe(options.length)
  })
  it('explains a merge proposal from the engine plan', () => {
    const d = load('firms_consent-1.json')
    const p = d.state.pending!
    const a = (p.data as { proposal: never }).proposal
    const t = describeProposal(d.state, a, p.player!)
    expect(t.title).toMatch(/merging/)
    expect(mergePreview(d.state, { ...(a as object), type: 'merge' } as never)).not.toBeNull()
  })
  it('replaces player numbers with names', () => {
    const d = load('crown_favor-1.json')
    expect(humanize(d.state, 'Player 0 pays')).toBe(`${d.state.players[0]!.name} pays`)
  })
  it('favor offers carry the engine cube amounts, and every favor option is matched', () => {
    for (const k of ['crown_favor-1.json', 'crown_favor-2.json', 'crown_favor-3.json']) {
      const d = load(k)
      const w = d.state.pending!.data as { window: string; actors: number[]; done: string[]; data: Record<string, unknown> }
      const options = legalActions(d.state)
      const offers = favorOffers(d.state, w.window, w.data, w.actors, w.done)
      const { groups, pass } = groupFavors(options, offers)
      expect(groups.reduce((n, g) => n + g.items.length, 0) + pass.size).toBe(options.length)
      for (const g of groups) expect(g.items.every((it) => Number.isInteger(it.n))).toBe(true)
      expect(groups.some((g) => g.n !== 0)).toBe(true)
    }
  })
})

describe('CrownPanel', () => {
  it('renders in a Crown game and not otherwise', () => {
    const d = load('crown_favor-1.json')
    loadState(d.state, d.config)
    const html = renderToString(<CrownPanel />)
    expect(html).toContain('The Crown')
    expect(html).toContain('promise cube')
    expect(html).toContain('How the Crown decides')
    expect(html).not.toMatch(/undefined|NaN/)
    const f = load('firms_action-1.json')
    loadState(f.state, f.config)
    expect(renderToString(<CrownPanel />)).toBe('')
  })
})
