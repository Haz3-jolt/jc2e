// Presidency views: pure helpers + rendered content for each pres_* fixture.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderToString } from 'preact-render-to-string'
import { describe, expect, it } from 'vitest'
import type { GameConfig, GameState } from '../../engine/src/types.js'
import { TableShell } from '../src/components/table/TableShell.js'
import { loadState } from '../src/session.js'
import { bestRoute, divideLoot, findPiecesOption, sameSet } from '../src/views/pres_lib.js'
import '../src/views/index.js'

const load = (name: string) => {
  const d = JSON.parse(readFileSync(join(import.meta.dirname, '../fixtures', name + '.json'), 'utf8')) as { state: GameState; config: GameConfig }
  loadState(d.state, d.config)
  return d.state
}
const html = (name: string) => {
  load(name)
  const h = renderToString(<TableShell />)
  return h.slice(h.indexOf('class="panel decision'))
}

describe('pres_lib', () => {
  it('sameSet ignores order', () => {
    expect(sameSet([3, 1, 2], [1, 2, 3])).toBe(true)
    expect(sameSet([1, 2], [1, 2, 3])).toBe(false)
  })
  it('findPiecesOption matches the engine option', () => {
    const opts = [{ type: 'deploy_pieces', player: 0, pieces: [0, 3] }, { type: 'deploy_back', player: 0 }]
    expect(findPiecesOption(opts as never, [3, 0])).toBe(0)
    expect(findPiecesOption(opts as never, [0])).toBe(-1)
  })
  it('divideLoot follows the rulebook example (Hyderabad £15)', () => {
    // Pink commander (1) with 1 officer, Yellow 1, Blue 1; 2 regiments -> final Pink 4? check totals and bank
    const r = divideLoot(15, 0, [0, 1, 2], { 0: 1, 1: 1, 2: 1 }, 2)
    expect(r.bank).toBe(4)
    expect(Object.values(r.pay).reduce((a, b) => a + b, 0) + r.bank).toBe(15)
  })
  it('bestRoute starts at the home port and respects the writer limit', () => {
    const s = load('pres_trade_regions-1')
    const r = bestRoute(s, 'bengal', ['bengal', 'maratha'], 2)
    expect(r.ids.length).toBe(2)
    expect(r.ids[0]).toBe('bengal_2')
  })
})

describe('pres views render explanations', () => {
  it('trade spend shows odds and consequences', () => {
    const h = html('pres_trade_spend-1')
    expect(h).toContain('Success')
    expect(h).toContain('Catastrophe')
    expect(h).toMatch(/Roll \d+ di/)
  })
  it('regions lists candidate sets', () => expect(html('pres_trade_regions-1')).toContain('Most valuable'))
  it('deploy pieces shows officer risk or odds', () => expect(html('pres_deploy_pieces-1')).toContain('The roll'))
  it('admin shows the pool', () => expect(html('pres_admin-1')).toContain('Dice in pool'))
  it('admin choose lists rewards', () => expect(html('pres_admin_choose-1')).toContain('Commission a regiment'))
  it('alliance consent shows the cost', () => expect(html('pres_alliance_consent-1')).toContain('Treasury after'))
  it('no raw ids leak', () => {
    for (const f of ['pres_next-1', 'pres_trade_place-2', 'pres_deploy-2', 'pres_alliance-1', 'pres_trade_tie-1']) {
      const h = html(f)
      expect(h).not.toMatch(/bombay_\d|madras_\d|bengal_\d|firm:\d|tax_balance/)
    }
  })
})

describe('playthrough: every pres_* decision in random games renders and is actionable', () => {
  it('plays 6 games', async () => {
    const { newGame, apply, legalActions, isOver } = await import('../../engine/src/engine.js')
    const { VIEWS } = await import('../src/views/registry.js')
    const seen = new Set<string>()
    let r = 12345
    const rnd = () => ((r = (Math.imul(r, 1664525) + 1013904223) >>> 0) / 4294967296)
    for (let seed = 1; seed <= 6; seed++) {
      let s = newGame({ scenario: (['1710', '1758', '1813', 'long_1710'] as const)[seed % 4]!, players: 3 + (seed % 3), seed })
      for (let i = 0; i < 4000 && !isOver(s); i++) {
        const o = legalActions(s)
        const k = s.pending!.kind
        if (k.startsWith('pres_')) {
          seen.add(k)
          const v = VIEWS[k]!
          const res = v({ state: s, pending: s.pending!, options: o, act: () => true, viewer: s.pending!.player })
          const out = renderToString(<div>{res.node}</div>)
          expect(out).not.toContain('NaN')
          expect(out).not.toContain('undefined')
          expect([...res.handled].length).toBeGreaterThan(0)
        }
        s = apply(s, o[Math.floor(rnd() * o.length)]!).state
      }
    }
    console.log('pres kinds seen:', [...seen].sort().join(' '))
    expect(seen.size).toBeGreaterThan(5)
  })
})
