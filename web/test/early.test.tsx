// Early-phase views (family, London, hiring, setup): render each fixture's own view and check it exposes every option.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderToString } from 'preact-render-to-string'
import { describe, expect, it } from 'vitest'
import { apply, isOver, legalActions, newGame } from '../../engine/src/engine.js'
import type { GameState } from '../../engine/src/types.js'
import { VIEWS } from '../src/views/registry.js'
import '../src/views/early.js'

const load = (f: string): GameState => JSON.parse(readFileSync(join(import.meta.dirname, '../fixtures', f), 'utf8')).state
const render = (s: GameState) => {
  const options = legalActions(s)
  const r = VIEWS[s.pending!.kind]!({ state: s, pending: s.pending!, options, act: () => true, viewer: null })
  return { html: renderToString(<div>{r.node}</div>), handled: [...r.handled], options }
}
const kinds = ['family_action', 'london_retire', 'firms_special_retire', 'london_prestige', 'hiring_pick', 'hiring_consent', 'hiring_vote', 'hiring_fallback', 'setup_draft', 'crown_setup_keep']

describe('early views', () => {
  for (const k of kinds) for (const n of [1, 2, 3]) {
    it(`${k}-${n} renders and exposes all options`, () => {
      const { html, handled, options } = render(load(`${k}-${n}.json`))
      expect(html.length).toBeGreaterThan(200)
      expect(html).not.toMatch(/\[object|undefined|NaN/)
      expect(handled.length).toBe(options.length)
    })
  }
  it('retirement ladder shows affordable prizes and spouse discount', () => {
    const s = load('london_retire-1.json')
    s.players[0]!.cash = 20
    s.players[0]!.spouses = ['spouse_lady_glencora']
    const { html, options } = render(s)
    expect(options.length).toBeGreaterThan(1)
    expect(html).toContain('Spouse discounts')
    expect(html).toContain('Retire here')
    expect(html).not.toContain('disabled=""><')
  })
  it('family marker rule is explained', () => {
    const s = load('family_action-1.json')
    s.players[s.pending!.player!]!.opportunity = 'purchase_luxury'
    expect(render(s).html).toContain('take it <b>twice</b>')
  })
  it('blackmail stays face-down until peeked', () => {
    const { html } = render(load('london_prestige-1.json'))
    expect(html).toContain('Secret blackmail card')
    expect(html).not.toContain('Man on the Inside')
  })
})

describe('early views survive whole random games', () => {
  const games = [
    { scenario: '1710', players: 4, seed: 11, draftSetup: true },
    { scenario: '1758', players: 5, seed: 12, draftSetup: true },
    { scenario: '1813', players: 3, seed: 13 },
    { scenario: '1710', players: 2, seed: 14, crown: true },
    { scenario: '1710', players: 3, seed: 15, crown: true },
  ] as const
  it('renders every pending decision of its kinds without error and exposes every option', () => {
    const seen = new Set<string>()
    let r = 7
    const rnd = () => ((r = (Math.imul(r, 1664525) + 1013904223) >>> 0) / 4294967296)
    for (const cfg of games) {
      let s = newGame({ ...cfg })
      for (let i = 0; i < 2500 && !isOver(s); i++) {
        const o = legalActions(s)
        const k = s.pending!.kind
        if (kinds.includes(k) || k === 'econ_retire') {
          const view = VIEWS[k]!
          const res = view({ state: s, pending: s.pending!, options: o, act: () => true, viewer: null })
          const html = renderToString(<div>{res.node}</div>)
          expect(html, k).not.toMatch(/\[object|undefined|NaN/)
          if (s.pending!.data && (s.pending!.data as { stage?: string }).stage !== 'crown') expect([...res.handled].length, k).toBe(o.length)
          seen.add(k)
        }
        s = apply(s, o[Math.floor(rnd() * o.length)]!).state
      }
    }
    console.log('early kinds seen in random play:', [...seen].sort().join(' '))
    expect(seen.size).toBeGreaterThan(5)
  })
})
