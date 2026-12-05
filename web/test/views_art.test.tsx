// Real-art pass over the decision views: with the real manifest loaded, every fixture must reference only assets that exist on disk,
// the headline screens must really show their art (action icons, setup cards, charter strip, tokens, region paintings), and the
// small helpers (coin breakdown, art id mapping) must be right. Missing art must never break a view (render without a manifest).
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { renderToString } from 'preact-render-to-string'
import { beforeAll, describe, expect, it } from 'vitest'
import { SETUP_CARDS } from '../../engine/src/data/index.js'
import { legalActions } from '../../engine/src/engine.js'
import type { GameState } from '../../engine/src/types.js'
import { coinsFor } from '../src/components/ArtKit.js'
import { setManifest } from '../src/lib/assets.js'
import { officeIcon, pieceIcon, shipCard, shipToken, slug, zoneIcon } from '../src/views/art_ids.js'
import { VIEWS } from '../src/views/registry.js'
import '../src/views/index.js'

const root = join(import.meta.dirname, '..')
const manifest = JSON.parse(readFileSync(join(root, 'assets/manifest.json'), 'utf8')) as Record<string, { file: string }>
const dir = join(root, 'fixtures')
const fixtures = readdirSync(dir).filter((f) => f.endsWith('.json') && f !== 'index.json' && /-\d\.json$/.test(f))
const load = (f: string): GameState => JSON.parse(readFileSync(join(dir, f), 'utf8')).state
function render(s: GameState): string {
  const options = legalActions(s)
  const r = VIEWS[s.pending!.kind]!({ state: s, pending: s.pending!, options, act: () => true, viewer: null })
  return renderToString(<div>{r.node}</div>)
}
const srcs = (html: string): string[] => [...html.matchAll(/(?:src|srcset)="(\/assets\/[^"]+)"/g)].map((m) => m[1]!)

describe('art helpers', () => {
  it('breaks money into the printed denominations, largest first', () => {
    expect(coinsFor(0)).toEqual([])
    expect(coinsFor(7)).toEqual([5, 2])
    expect(coinsFor(3)).toEqual([2, 1])
    expect(coinsFor(16)).toEqual([10, 5, 1])
    expect(coinsFor(40, 5)).toEqual([10, 10, 10, 10])
    expect(coinsFor(99, 3)).toHaveLength(3)
  })
  it('maps engine ids to art names', () => {
    expect(shipToken('Queen Charlotte')).toBe('tokens/ship_queen_charlotte_fresh')
    expect(shipToken('Atlas', true)).toBe('tokens/ship_atlas_fatigued')
    expect(shipCard('Obra Dinn')).toBe('ship:Obra Dinn')
    expect(slug('Lady Flora')).toBe('lady_flora')
    expect(zoneIcon('W')).toBe('storm_w')
    expect(officeIcon('chairman')).toBe('chairman')
    expect(officeIcon('president_bombay')).toBe('crown_bombay')
    expect(pieceIcon('oit')).toBe('officer_in_training')
  })
  it('every office, ship and setup card id has real art in the manifest', () => {
    for (const id of ['chairman', 'director_of_trade', 'manager_of_shipping', 'military_affairs', 'president_bombay', 'governor_general', 'superintendent_china']) {
      expect(manifest[`cards/office_${id}`], id).toBeTruthy()
      expect(manifest[`icons/icon_${officeIcon(id)}`], `icon for ${id}`).toBeTruthy()
    }
    for (const c of SETUP_CARDS) expect(manifest[`cards/setup_${c.id}`], c.id).toBeTruthy()
    for (const z of ['W', 'S', 'E']) expect(manifest[`icons/${zoneIcon(z)}`]).toBeTruthy()
  })
})

describe('real art in the views', () => {
  beforeAll(() => setManifest(manifest as never))

  it('every asset a rendered decision points at exists on disk', () => {
    const missing = new Set<string>()
    let n = 0
    for (const f of fixtures) {
      const s = load(f)
      if (!s.pending || !VIEWS[s.pending.kind]) continue
      for (const u of srcs(render(s))) {
        n++
        if (!existsSync(join(root, u.replace(/^\//, '')))) missing.add(`${f}: ${u}`)
      }
    }
    expect(n).toBeGreaterThan(100)
    expect([...missing]).toEqual([])
  })

  it('family actions use the printed action roundels and coins', () => {
    const html = render(load('family_action-1.json'))
    for (const a of ['enlist_writer', 'enlist_officer', 'seek_share', 'purchase_shipyard', 'purchase_workshop', 'purchase_luxury']) expect(html).toContain(`families/act_${a}.webp`)
    expect(html).toContain('coins/coin_')
    expect(html).not.toMatch(/[\u{1F300}-\u{1FAFF}]/u)
  })
  it('setup cards are the real printed cards, selectable', () => {
    const html = render(load('setup_draft-1.json'))
    expect(html).toMatch(/assets\/cards\/setup_\d{4}_(base|extra)_\d+\.webp/)
    expect(html).toContain('View card')
  })
  it('firms show the family charter value track and printed ship tokens', () => {
    const html = render(load('firms_action-1.json'))
    expect(html).toMatch(/mats\/family_[a-z]+_charter\.webp/)
    expect(html).toContain('fcc-charter-mk')
  })
  it('shipping shows ship tokens and storm-zone icons', () => {
    const html = render(load('ops_shipping_action-1.json'))
    expect(html).toContain('tokens/ship_')
    expect(html).toContain('icons/storm_')
  })
  it('the chairman sees the printed Debt strip and his office card', () => {
    const html = render(load('ops_chairman_action-1.json'))
    expect(html).toContain('board/track_debt.webp')
    expect(html).toMatch(/cards\/(t\/)?office_chairman\.webp/)
  })
  it('envoy orders show region paintings', () => {
    const html = render(load('ops_director_envoy-1.json'))
    expect(html).toMatch(/tiles\/(t\/)?region_[a-z]+_paint\.webp/)
    expect(html).toContain('tokens/order_closed.webp')
  })
  it('trade routes use printed order ovals and region paintings', () => {
    const html = render(load('pres_trade_regions-1.json'))
    expect(html).toContain('ak-order')
    expect(html).toMatch(/tiles\/(t\/)?region_[a-z]+_paint\.webp/)
  })
  it('crown favors show the printed cube', () => {
    const html = render(load('crown_favor-1.json'))
    expect(html).toContain('families/crown_cube.webp')
  })
})

describe('without art', () => {
  it('every fixture still renders (fallbacks) when the manifest is empty', () => {
    setManifest({})
    let ok = 0
    for (const f of fixtures) {
      const s = load(f)
      if (!s.pending || !VIEWS[s.pending.kind]) continue
      const html = render(s)
      expect(html.length, f).toBeGreaterThan(50)
      expect(html, f).not.toMatch(/\[object|undefined|NaN/)
      ok++
    }
    expect(ok).toBeGreaterThan(100)
    setManifest(manifest as never)
  })
})
