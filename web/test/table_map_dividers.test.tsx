// table_map_dividers: the Presidency divider (rules p21, "The Association of Writers"): a divider lies on the connection between two orders whose writers belong to different Presidencies.
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { renderToString } from 'preact-render-to-string'
import { describe, expect, it } from 'vitest'
import { ORDER_LINKS } from '../../engine/src/data/index.js'
import type { GameConfig, GameState } from '../../engine/src/types.js'
import * as L from '../src/boardLayout.js'
import { DIVIDER_H, DIVIDER_W, dividerPlan } from '../src/components/table/layers/map_dividers.js'
import { MapLayer } from '../src/components/table/layers/MapLayer.js'
import { setManifest } from '../src/lib/assets.js'
import { loadState } from '../src/session.js'

const dir = join(import.meta.dirname, '../fixtures')
const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json') && f !== 'index.json') : []
const mp = join(import.meta.dirname, '../assets/manifest.json')
if (existsSync(mp)) setManifest(JSON.parse(readFileSync(mp, 'utf8')))
const load = (f: string): { s: GameState; cfg: GameConfig } => {
  const d = JSON.parse(readFileSync(join(dir, f), 'utf8')) as { state: GameState; config: GameConfig }
  return { s: d.state, cfg: d.config }
}
const clear = (s: GameState): void => { for (const o of Object.values(s.orders)) o.writer = null }
const link = ORDER_LINKS[0]! // punjab_1 - delhi_1
const [a, b] = link

describe('Presidency dividers', () => {
  it('no writers, no dividers; one writer alone, none', () => {
    const { s } = load('pres_admin-1.json')
    clear(s)
    expect(dividerPlan(s)).toEqual([])
    s.orders[a]!.writer = { player: 0, presidency: 'bombay' }
    expect(dividerPlan(s)).toEqual([])
  })
  it('two writers of the SAME Presidency on neighbouring orders: no divider; of different ones: one divider at the midpoint, turned across the link', () => {
    const { s } = load('pres_admin-1.json')
    clear(s)
    s.orders[a]!.writer = { player: 0, presidency: 'bombay' }
    s.orders[b]!.writer = { player: 1, presidency: 'bombay' }
    expect(dividerPlan(s)).toEqual([])
    s.orders[b]!.writer = { player: 1, presidency: 'madras' }
    const plan = dividerPlan(s)
    expect(plan.length).toBe(1)
    const pa = L.ORDER_POS[a]!; const pb = L.ORDER_POS[b]!
    expect(plan[0]!.p).toEqual([(pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2])
    expect(plan[0]!.angle).toBeCloseTo((Math.atan2(pb[1] - pa[1], pb[0] - pa[0]) * 180) / Math.PI, 6)
    expect(plan[0]!.title).toMatch(/divider/i)
    expect(plan[0]!.title).toMatch(/Bombay/)
    expect(plan[0]!.title).toMatch(/Madras/)
  })
  it('writers on orders that are not neighbours do not get a divider (only a connection counts)', () => {
    const { s } = load('pres_admin-1.json')
    clear(s)
    s.orders.punjab_1!.writer = { player: 0, presidency: 'bombay' }
    s.orders.madras_2!.writer = { player: 1, presidency: 'bengal' }
    expect(dividerPlan(s)).toEqual([])
  })
  it('all fixtures: one divider per differing connection, every one on the map, never on an order oval', () => {
    for (const f of files) {
      const { s } = load(f)
      const want = ORDER_LINKS.filter(([x, y]) => { const wx = s.orders[x]!.writer; const wy = s.orders[y]!.writer; return !!wx && !!wy && wx.presidency !== wy.presidency })
      const plan = dividerPlan(s)
      expect(plan.length, f).toBe(want.length)
      expect(new Set(plan.map((d) => d.key)).size).toBe(plan.length)
      for (const d of plan) {
        expect(L.ptInRect(d.p, { x: 0, y: 0, w: L.BOARD_W, h: L.BOARD_H })).toBe(true)
        for (const id of Object.keys(L.ORDER_POS)) {
          const o = L.ORDER_POS[id]!
          // the token (22 x 36) crosses the link midway: clear of the ovals' centres
          expect(Math.hypot(d.p[0] - o[0], d.p[1] - o[1]), `${f} ${d.key} vs ${id}`).toBeGreaterThan(DIVIDER_H / 2 + 10)
        }
      }
    }
  })
  it('renders the real divider token with a hover title', () => {
    const { s, cfg } = load('pres_admin-1.json')
    clear(s)
    s.orders[a]!.writer = { player: 0, presidency: 'bombay' }
    s.orders[b]!.writer = { player: 1, presidency: 'bengal' }
    loadState(s, cfg)
    const html = renderToString(<MapLayer />)
    expect(html).toContain('/assets/tokens/divider.webp')
    expect(html).toContain('Presidency divider between')
    expect(html).toContain(`rotate(`)
    expect(DIVIDER_W).toBeGreaterThanOrEqual(18)
    clear(s)
    loadState(s, cfg)
    expect(renderToString(<MapLayer />)).not.toContain('tokens/divider')
  })
})
