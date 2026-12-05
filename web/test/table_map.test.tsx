// table_map: the map layer puts every piece on its printed anchor of the real board; decision targets become hotspots. (renderToString + geometry; no browser)
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { renderToString } from 'preact-render-to-string'
import { beforeEach, describe, expect, it } from 'vitest'
import type { GameConfig, GameState, RegionId, SeaZone } from '../../engine/src/types.js'
import { REGIONS } from '../../engine/src/types.js'
import '../../engine/src/index.js'
import * as L from '../src/boardLayout.js'
import { MapLayer } from '../src/components/table/layers/MapLayer.js'
import { buildingSlot, elephantPlacement, lootKey, regionOfOrder, seaPlan, targetBox } from '../src/components/table/layers/map_logic.js'
import { setManifest, asset } from '../src/lib/assets.js'
import { regionInfo, zoneShips } from '../src/lib/mapState.js'
import { loadState } from '../src/session.js'
import { ui } from '../src/ui.js'

const root = join(import.meta.dirname, '..')
const haveAssets = existsSync(join(root, 'assets/manifest.json'))
if (haveAssets) setManifest(JSON.parse(readFileSync(join(root, 'assets/manifest.json'), 'utf8')))
const dir = join(root, 'fixtures')
const files = readdirSync(dir).filter((f) => f.endsWith('.json') && f !== 'index.json')
const load = (f: string) => JSON.parse(readFileSync(join(dir, f), 'utf8')) as { kind: string; state: GameState; config: GameConfig }
const show = (f: string): string => { const d = load(f); loadState(d.state, d.config); return renderToString(<MapLayer />) }

/** every `.t-at` of the html: class list, title and left/top */
function pieces(html: string): { cls: string; title: string; x: number; y: number }[] {
  const out: { cls: string; title: string; x: number; y: number }[] = []
  for (const m of html.matchAll(/<div class="t-at ([^"]*)"([^>]*)>/g)) {
    const st = /left:([\d.]+)px;top:([\d.]+)px/.exec(m[2]!)
    if (!st) continue
    out.push({ cls: m[1]!, title: /title="([^"]*)"/.exec(m[2]!)?.[1] ?? '', x: +st[1]!, y: +st[2]! })
  }
  return out
}
const count = (html: string, re: RegExp) => (html.match(re) ?? []).length
const near = (a: readonly [number, number], x: number, y: number) => Math.hypot(a[0] - x, a[1] - y) < 0.6

beforeEach(() => { ui.set({ boardTargets: {}, modal: null }) })

describe('map geometry', () => {
  it('the elephant stands inside its region, or on its border facing the next one', () => {
    for (const r of REGIONS) {
      const mid = elephantPlacement({ region: r, facing: null })
      expect(L.pointInRegion(r, mid.p), r).toBe(true)
      for (const f of REGIONS) {
        if (f === r) continue
        const e = elephantPlacement({ region: r, facing: f })
        expect(L.distanceToRegion(r, e.p), `${r}->${f}`).toBeLessThan(60)
        expect(e.facing).toBe(L.ELEPHANT_SPOT[f][0] >= L.ELEPHANT_SPOT[r][0] ? 'right' : 'left')
      }
    }
  })
  it('the half-built ship slot is off the loot slot and inside the board', () => {
    for (const r of REGIONS) {
      const b = buildingSlot(r)
      expect(Math.hypot(b[0] - L.LOOT_POS[r][0], b[1] - L.LOOT_POS[r][1]), r).toBeGreaterThan(50)
      expect(b[0]).toBeGreaterThan(1338); expect(b[1]).toBeGreaterThan(0)
    }
  })
  it('loot / control / spent tokens have the right art keys', () => {
    expect(lootKey('bengal', 'loot')).toBe('tokens/loot_bengal')
    expect(lootKey('bengal', 'controlled')).toBe('tokens/control_bengal')
    expect(lootKey('bengal', 'spent')).toBe('tokens/loot_bengal_emblem')
    if (haveAssets) for (const r of REGIONS) for (const st of ['loot', 'controlled', 'spent'] as const) expect(asset(lootKey(r, st)), `${r} ${st}`).toBeTruthy()
  })
  it('order ids map to their region and the camera box covers targets', () => {
    expect(regionOfOrder('maratha_2')).toBe('maratha')
    expect(targetBox({})).toBeNull()
    const b = targetBox({ orders: { delhi_1: 0 }, zones: { W: 1 } })!
    expect(b.x).toBeLessThanOrEqual(L.ORDER_POS.delhi_1![0]); expect(b.y + b.h).toBeGreaterThanOrEqual(L.seaZones.W.tray.y + L.seaZones.W.tray.h)
  })
})

describe('the map layer renders every fixture', () => {
  it('does not throw and mounts the region hit areas, in all fixtures', () => {
    for (const f of files) {
      const html = show(f)
      expect(count(html, /class="tm-hit"/g), f).toBe(8)
    }
  })
})

describe('pieces land on their anchors', () => {
  const pick = (pred: (s: GameState) => boolean): string => { const f = files.find((x) => pred(load(x).state)); if (!f) throw new Error('no fixture'); return f }

  it('unrest cubes, towers, flags and loot tokens', () => {
    for (const f of [pick((s) => REGIONS.some((r) => s.regions[r].controlled) && REGIONS.some((r) => s.regions[r].unrest > 0)), pick((s) => REGIONS.some((r) => s.regions[r].flag?.kind === 'dominated') )]) regions(f)
  })
  const regions = (f: string) => {
    const s = load(f).state
    const html = show(f)
    const ps = pieces(html)
    for (const r of REGIONS) {
      const info = regionInfo(s, r)
      const cubes = ps.filter((p) => p.cls.includes('tm-piece') && p.title === `${info.name}: ${info.unrest} unrest cube${info.unrest === 1 ? '' : 's'}`)
      expect(cubes.length, `${r} cubes`).toBe(Math.min(info.unrest, 8))
      cubes.forEach((c, i) => expect(near(L.UNREST_SPOTS[r][i]!, c.x, c.y), `${r} cube ${i}`).toBe(true))
      const stack = ps.find((p) => p.cls.includes('tm-stack') && p.title.startsWith(info.name))
      expect(!!stack, `${r} stack`).toBe(!info.controlled)
      if (stack) expect(stack.x).toBeCloseTo(L.DOME_POS[r][0], 0)
      const loot = ps.find((p) => p.cls.includes('tm-loot') && p.title.startsWith(info.name) && !p.title.includes('is governed by')) // (a governed region's token is on its Presidency box)
      if (loot) expect(near(L.LOOT_POS[r], loot.x, loot.y), `${r} loot`).toBe(true)
      const flag = ps.find((p) => p.title.startsWith(`${info.name} is dominated`))
      expect(!!flag, `${r} flag`).toBe(s.regions[r].flag?.kind === 'dominated' && !info.controlled)
    }
    // the dome carries a flag for capitals (a star flag piece sits inside the stack)
    const caps = REGIONS.filter((r) => s.regions[r].flag?.kind === 'capital' && !s.regions[r].controlled).length
    expect(count(html, /with star \(capital\)/g)).toBe(caps)
  }

  it('closed and filled order tokens and writers', () => {
    const f = pick((s) => Object.values(s.orders).some((o) => o.closed) && Object.values(s.orders).some((o) => o.writer))
    const s = load(f).state
    const ps = pieces(show(f))
    for (const id of Object.keys(L.ORDER_POS)) {
      const o = s.orders[id]!
      const at = L.ORDER_POS[id]! // the Closed and Filled tokens both cover the whole oval (round 13)
      const tok = ps.find((p) => p.cls.includes('tm-order-token') && near(at, p.x, p.y))
      expect(!!tok, `${id} token`).toBe(o.closed || o.filled)
      const wr = ps.filter((p) => p.title.includes('writer') && Math.abs(p.x - L.ORDER_POS[id]![0]) < 26 && Math.abs(p.y - L.ORDER_POS[id]![1]) < 30 && p.cls.trim() === 'tm-piece')
      expect(wr.length, `${id} writer`).toBe(o.writer ? 1 : 0)
    }
    if (haveAssets) {
      const html = show(f)
      expect(count(html, /order_closed\.webp/g)).toBe(Object.values(s.orders).filter((o) => o.closed).length)
    }
  })

  it('ships sit on the zone trays, the elephant stands, the half-built ship and the storm die appear', () => {
    const f = pick((s) => (['W', 'S', 'E'] as SeaZone[]).every((z) => zoneShips(s, z).length > 0))
    const s = load(f).state
    const ps = pieces(show(f))
    for (const z of ['W', 'S', 'E'] as SeaZone[]) {
      const plan = seaPlan(s, z)
      const onZone = ps.filter((p) => p.cls.includes('tm-ship') && L.seaZones[z].ships.some((q) => near(q, p.x, p.y)))
      expect(onZone.length, z).toBe(plan.slots.length)
    }
    const el = ps.find((p) => p.title.startsWith('The Elephant'))!
    const pl = elephantPlacement(s.elephant)
    expect(near(pl.p, el.x, el.y)).toBe(true)
    // half-built ship (fixture with a building ship)
    const fb = pick((x) => REGIONS.some((r) => x.regions[r].buildingShip))
    const sb = load(fb).state
    const pb = pieces(show(fb))
    for (const r of REGIONS) {
      const b = pb.find((p) => p.title.includes('half built') && p.title.startsWith(regionInfo(sb, r).name))
      expect(!!b, r).toBe(sb.regions[r].buildingShip)
      if (b) expect(near(buildingSlot(r), b.x, b.y)).toBe(true)
    }
  })

  it('the storm die shows on every zone the log says was hit', () => {
    const f = files[0]!
    const d = load(f)
    const s: GameState = { ...d.state, turn: 3, log: [...d.state.log, { turn: 3, text: 'Storm die: storms in W, E; 1 ship lost' } as never] }
    loadState(s, d.config)
    const ps = pieces(renderToString(<MapLayer />)).filter((p) => p.cls.includes('tm-storm'))
    expect(ps.length).toBe(2)
    expect(ps.some((p) => near(L.seaZones.W.storm, p.x, p.y)) && ps.some((p) => near(L.seaZones.E.storm, p.x, p.y))).toBe(true)
  })
})

describe('decision targets become hotspots', () => {
  it('orders, regions and zones get rings on their spots', () => {
    const f = files[0]!
    const d = load(f)
    loadState(d.state, d.config)
    ui.set({ boardTargets: { orders: { delhi_1: 0, madras_2: 0 }, regions: { bengal: 0, mysore: 0 }, zones: { W: 0, S: 0, china: 0 } } })
    const html = renderToString(<MapLayer />)
    expect(count(html, /tm-hot-order/g)).toBe(2)
    expect(count(html, /tm-hot-poly/g)).toBe(2)
    expect(count(html, /tm-hot-zone/g)).toBe(3)
    const hot = pieces(html).filter((p) => p.cls.includes('t-hot-at'))
    expect(hot.some((p) => near(L.ORDER_POS.delhi_1!, p.x, p.y))).toBe(true)
    // every polygon outline is the printed region outline
    expect(html).toContain(L.REGION_POLY.bengal.map((q) => `${q[0]},${q[1]}`).join(' '))
  })
  it('nothing is highlighted without targets', () => {
    const f = files[0]!
    const d = load(f)
    loadState(d.state, d.config)
    const html = renderToString(<MapLayer />)
    expect(html).not.toContain('tm-hot-poly')
    expect(html).not.toContain('t-hot ')
  })
})
void ({} as RegionId)
