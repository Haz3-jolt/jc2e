// table visual_fixes: office strips off the coin art, hotspot label placement / size, order chips, elephant clearance, port + next-event pieces,
// track piece sizes, per-tab autosave. (pure geometry + renderToString; no browser)
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { renderToString } from 'preact-render-to-string'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { GameConfig, GameState } from '../../engine/src/types.js'
import '../../engine/src/index.js'
import * as L from '../src/boardLayout.js'
import { LABEL_PX, labelSize, placeLabels, type HotItem } from '../src/components/table/layers/hot_labels.js'
import { MapLayer } from '../src/components/table/layers/MapLayer.js'
import { CHIP_W, ELEPHANT_W, NEXT_EVENT_SPOT, PORT, chipSpot, clearElephant, elephantPlacement, flagSlot, keepOuts, nextEventPlan, portPlan, portShips, seaPlan } from '../src/components/table/layers/map_logic.js'
import { BANNER_H, BOX_OF, boxCardRect, boxFatigueSpots, holderSize, holderSpot, officePlan } from '../src/components/table/layers/offices_geom.js'
import { PAWN, PAWN_S, VP_DISC } from '../src/components/table/layers/TracksLayer.js'
import { setManifest } from '../src/lib/assets.js'
import { zoneShips } from '../src/lib/mapState.js'
import { loadState } from '../src/session.js'
import { ui } from '../src/ui.js'

const root = join(import.meta.dirname, '..')
if (existsSync(join(root, 'assets/manifest.json'))) setManifest(JSON.parse(readFileSync(join(root, 'assets/manifest.json'), 'utf8')))
const dir = join(root, 'fixtures')
const files = readdirSync(dir).filter((f) => f.endsWith('.json') && f !== 'index.json')
const load = (f: string) => JSON.parse(readFileSync(join(dir, f), 'utf8')) as { kind: string; state: GameState; config: GameConfig }
const rectsHit = (a: L.Rect, b: L.Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

beforeEach(() => { ui.set({ boardTargets: {}, modal: null }) })

describe('offices: the card strip never covers the printed coin art, holder and cubes stay off the title', () => {
  const boxes = Object.keys(L.offices).filter((b) => b !== 'chairman') as L.OfficeBoxId[]
  it('the banner strip is inside its box and clear of the coin art, the writers and the officers areas (below the first row)', () => {
    for (const b of boxes) {
      const box = L.offices[b]
      const r = boxCardRect(b)
      expect(r.x, b).toBeGreaterThanOrEqual(box.card.x)
      expect(r.x + r.w, b).toBeLessThanOrEqual(box.card.x + box.card.w)
      expect(r.h, b).toBeLessThanOrEqual(BANNER_H)
      if (box.treasury) expect(r.y + r.h, `${b} coins`).toBeLessThanOrEqual(box.treasury.spot[1] - 20) // a pile is at most ~4 coins (18 pt) tall above the spot's base
      if (box.writers) expect(r.x + r.w, `${b} writers`).toBeLessThan(box.writers.rect.x)
    }
  })
  it('the holder covers its office\'s roundel in the red ribbon (owner, round 12: "cover the circle in the red ribbon lines"), and fatigue cubes along the bottom edge', () => {
    for (const b of boxes) {
      const box = L.offices[b]
      const r = boxCardRect(b)
      const h = holderSpot(b)
      const n = holderSize(b)
      // on the roundel's centre, and its oval (0.854 x 0.95 of the size) at least as large as the printed roundel's white field (~ 52 x 58 pt)
      expect(h, `${b} holder on the ribbon roundel`).toEqual(box.ribbon)
      expect(n * 0.854, `${b} holder covers the roundel`).toBeGreaterThanOrEqual(52)
      expect(n * 0.95).toBeGreaterThanOrEqual(58)
      for (const p of boxFatigueSpots(b, 6)) {
        expect(p[1] - 8, `${b} cube below banner`).toBeGreaterThan(r.y + r.h)
        expect(p[1] + 8, `${b} cube in box`).toBeLessThanOrEqual(box.card.y + box.card.h)
        expect(p[0], `${b} cube in box`).toBeLessThan(box.card.x + box.card.w)
      }
    }
  })
  it('a held office shows the strip, the holder at holderSpot and the treasury on the printed coin spot', () => {
    for (const f of files.filter((x) => x.startsWith('ops_gg_action') || x.startsWith('hiring_pick'))) {
      const s = load(f).state
      const items = officePlan(s)
      for (const o of ['manager_of_shipping', 'president_bombay'] as const) {
        if (s.offices[o].holder === null) continue
        const card = items.find((i) => i.key === `card-${o}`)
        expect(card, `${f} ${o} card`).toBeTruthy()
        expect((card as { r: L.Rect }).r).toEqual(boxCardRect(BOX_OF[o]!))
        const hp = items.find((i) => i.key.startsWith(`h-${o}-`)) as { p: [number, number] } | undefined
        expect(hp!.p).toEqual(holderSpot(BOX_OF[o]!))
        const coins = items.filter((i) => i.t === 'coin' && i.key.startsWith(`t-${o}-`)) as unknown as { p: [number, number] }[]
        const spot = L.offices[BOX_OF[o]!].treasury!.spot
        for (const c of coins) expect(Math.abs(c.p[0] - spot[0])).toBeLessThan(40)
      }
    }
  })
})

describe('hotspot labels: ~13.5 CSS px at any zoom, never overlapping', () => {
  const item = (id: string, cx: number, cy: number, w = 0, h = 0, text = 'Make Chairman Player 5'): HotItem => ({ id, cx, cy, w, h, r: 29, text })
  it('font size in board points is LABEL_PX / k', () => {
    for (const k of [0.3, 0.64, 1.5, 4]) expect((LABEL_PX / k) * k).toBeCloseTo(13.5, 6)
    expect(LABEL_PX).toBe(13.5)
  })
  it('a big ring holds its label inside; a dot puts it above / below / beside', () => {
    const m = placeLabels([item('r', 1000, 500, 400, 200), item('d', 200, 300)], 1, { w: 2353, h: 1191 })
    expect(m.get('r')).toBe('in')
    expect(['above', 'below', 'left', 'right']).toContain(m.get('d'))
  })
  it('two neighbouring dots never get overlapping labels (the second takes another side or hides)', () => {
    for (const k of [0.4, 1, 3]) {
      const items = [item('a', 1000, 500), item('b', 1034, 500), item('c', 1068, 500), item('d', 1102, 500)]
      const m = placeLabels(items, k, { w: 2353, h: 1191 })
      const boxes = items.flatMap((it) => {
        const side = m.get(it.id)!
        if (side === 'hidden') return []
        const { w, h } = labelSize(it.text)
        const cx = it.cx * k
        const cy = it.cy * k
        const r = it.r * k
        const o = side === 'above' ? [cx - w / 2, cy - r - 6 - h] : side === 'below' ? [cx - w / 2, cy + r + 6] : side === 'left' ? [cx - r - 6 - w, cy - h / 2] : [cx + r + 6, cy - h / 2]
        return [{ x0: o[0]!, y0: o[1]!, x1: o[0]! + w, y1: o[1]! + h }]
      })
      for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i]!; const b = boxes[j]!
        expect(a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1, `k=${k} ${i}/${j}`).toBe(false)
      }
    }
  })
  it('labels near the right edge go to the left and stay on the board', () => {
    const m = placeLabels([item('v', 2300, 400)], 1, { w: 2353, h: 1191 }, 2200)
    expect(m.get('v')).toBe('left')
    const edge = placeLabels([item('t', 1000, 4)], 1, { w: 2353, h: 1191 })
    expect(edge.get('t')).not.toBe('above')
  })
})

describe('map: order chips, elephant, flags, next event, ports, China ships', () => {
  it('the closed / filled chip sits on the oval rim and leaves the printed value and the export value uncovered', () => {
    for (const id of Object.keys(L.ORDER_POS)) {
      const o = L.ORDER_POS[id]!
      const c = chipSpot(o)
      const chip = { x: c[0] - CHIP_W / 2, y: c[1] - (CHIP_W * 256) / 227 / 2, w: CHIP_W, h: (CHIP_W * 256) / 227 }
      // the big value is the central ~26 x 22 pt of the oval; the small export value is to the right at x + 38..52, y - 8..8
      expect(rectsHit(chip, { x: o[0] - 12, y: o[1] - 9, w: 24, h: 18 }), id).toBe(false)
      expect(rectsHit(chip, { x: o[0] + 34, y: o[1] - 9, w: 20, h: 18 }), id).toBe(false)
      expect(chip.w).toBeLessThan(L.ORDER_TOKEN_SIZE[0] * 0.6)
    }
  })
  it('the elephant is smaller than before and keeps clear of domes, crates, loot slots and order ovals (best effort: overlap under 14 pt)', () => {
    expect(ELEPHANT_W).toBeLessThan(86)
    const outs = keepOuts()
    const h = (ELEPHANT_W * 264) / 420
    const overlap = (p: readonly [number, number]) => Math.max(0, ...outs.map((k) => {
      const dx = Math.max(Math.abs(p[0] - k.p[0]) - ELEPHANT_W / 2, 0)
      const dy = Math.max(Math.abs(p[1] - k.p[1]) - h / 2, 0)
      return k.r - Math.hypot(dx, dy)
    }))
    const regions = L.REGION_IDS
    let worst = 0
    for (const r of regions) for (const f of [null, ...regions.filter((x) => x !== r)]) {
      const e = elephantPlacement({ region: r, facing: f as never })
      worst = Math.max(worst, overlap(e.p))
    }
    expect(worst).toBeLessThan(14)
    // a spot that is already clear does not move
    expect(clearElephant([2300, 1000])).toEqual([2300, 1000])
  })
  it('a dominated Punjab flag is kept off the Army boxes', () => {
    for (const r of L.REGION_IDS) expect(flagSlot(r)[0]).toBeGreaterThanOrEqual(1356)
  })
  it('the next-event tile lies on its region, clear of the dome and the order ovals', () => {
    for (const r of L.REGION_IDS) {
      const p = NEXT_EVENT_SPOT[r]
      expect(L.pointInRegion(r, p), r).toBe(true)
      expect(Math.hypot(p[0] - L.DOME_POS[r][0], p[1] - L.DOME_POS[r][1]), `${r} dome`).toBeGreaterThan(50)
      for (const o of Object.values(L.ORDER_POS)) expect(Math.hypot(p[0] - o[0], p[1] - o[1]), `${r} order`).toBeGreaterThan(40)
    }
    const f = files.find((x) => x.startsWith('events_defend'))!
    const s = load(f).state
    const n = nextEventPlan(s)
    if (s.events.stack[0]) expect(n?.tile).toBe(s.events.stack[0])
  })
  it('ships waiting at a yard or in a firm lie in the In port box, once each, and are the complement of the sea', () => {
    for (const f of files.filter((x) => x.startsWith('ops_shipping') || x.startsWith('firms_'))) {
      const s = load(f).state
      const ports = portShips(s)
      const names = Object.entries(s.ships).filter(([, sh]) => sh.location === 'yard' || String(sh.location).startsWith('firm:')).map(([n]) => n)
      expect(ports.map((p) => p.tok.name).sort(), f).toEqual(names.sort())
      const plan = portPlan(s)
      expect(plan.slots.length + plan.more).toBeGreaterThanOrEqual(Math.min(plan.total, plan.slots.length))
      for (const sl of plan.slots) {
        expect(sl.p[0]).toBeGreaterThan(PORT.rect.x); expect(sl.p[0]).toBeLessThan(PORT.rect.x + PORT.rect.w)
        expect(sl.p[1]).toBeGreaterThan(PORT.rect.y + 14); expect(sl.p[1] + 17).toBeLessThanOrEqual(PORT.rect.y + PORT.rect.h)
      }
      // a ship is drawn on exactly one place: at sea (zone tray) XOR in port
      const atSea = (['W', 'S', 'E'] as const).flatMap((z) => seaPlan(s, z).slots.filter((x) => x.tok.kind === 'player').map((x) => x.tok.name))
      for (const n of names) expect(atSea).not.toContain(n)
    }
  })
  it('China-office ships are drawn once: never on the sea zone E tray (OfficesLayer draws them on the China lane)', () => {
    const s = structuredClone(load(files.find((x) => x.startsWith('ops_china_action'))!).state)
    s.offices.superintendent_china.ships = 3
    const e = zoneShips(s, 'E')
    expect(e.filter((t) => t.kind === 'china').length).toBe(3) // the shared helper counts them (the old Board draws them in E)
    const plan = seaPlan(s, 'E')
    expect(plan.slots.some((x) => x.tok.kind === 'china')).toBe(false)
    expect(plan.total).toBe(e.length - 3)
    expect(officePlan(s).filter((i) => i.t === 'ship').length).toBe(3)
  })
  it('the map renders without a next-event marker, with the port box for every fixture without errors', () => {
    for (const f of files.slice(0, 80)) {
      const d = load(f)
      loadState(d.state, d.config)
      const html = renderToString(<MapLayer />)
      expect(html).not.toMatch(/NaN|undefined|\[object/)
      expect(html).not.toContain('tm-next-tile')
      if (portShips(d.state).length) expect(html).toContain('In port')
    }
  })
})

describe('tracks: pieces are about one track space', () => {
  it('pawns match the track pitch (61 pt Standing, 54 pt rows); VP discs fit a 50 pt space', () => {
    expect(PAWN).toBeGreaterThanOrEqual(58)
    expect(PAWN).toBeLessThanOrEqual(64)
    expect(PAWN_S).toBeGreaterThanOrEqual(52)
    expect(VP_DISC).toBeGreaterThanOrEqual(40)
    expect(VP_DISC).toBeLessThanOrEqual(50)
  })
})

describe('autosave is scoped per browser tab', () => {
  class Mem implements Storage {
    m = new Map<string, string>()
    get length() { return this.m.size }
    clear() { this.m.clear() }
    getItem(k: string) { return this.m.get(k) ?? null }
    key(i: number) { return [...this.m.keys()][i] ?? null }
    removeItem(k: string) { this.m.delete(k) }
    setItem(k: string, v: string) { this.m.set(k, v) }
  }
  const local = new Mem()
  const setup = { scenario: '1758', mode: 'std', difficulty: 'normal', seed: 5, draftSetup: false, crownRandomDeal: false, seats: ['A', 'B', 'C', 'D'].map((n) => ({ name: n, kind: 'human', family: n.toLowerCase() })) } as never
  afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); local.clear() })

  /** a fresh page of one browser tab: its own sessionStorage, the shared localStorage; `after` runs once the boot microtask has passed */
  async function tab(sess: Mem) {
    vi.resetModules()
    vi.stubGlobal('localStorage', local)
    vi.stubGlobal('sessionStorage', sess)
    return import('../src/session.js')
  }
  it('a reload resumes the tab\'s own game, and never the game another tab saved last', async () => {
    const sessA = new Mem()
    const sessB = new Mem()
    const a = await tab(sessA)
    a.startGame(setup)
    const aActions = a.session.get().actions.length
    // tab B saves its own (different) game last
    const b = await tab(sessB)
    b.startGame({ ...(setup as object), seed: 99 } as never)
    expect(b.loadSavedGame(true)).toBe(true) // (the automatic resume: B's own save)
    // tab A reloads: new module instance, same sessionStorage
    const a2 = await tab(sessA)
    expect(a2.loadSavedGame(true)).toBe(true)
    expect(a2.session.get().setup?.seed).toBe(5)
    expect(a2.session.get().actions.length).toBe(aActions)
    // a brand-new tab (empty sessionStorage) finds nothing to auto-resume ...
    const c = await tab(new Mem())
    expect(c.loadSavedGame(true)).toBe(false)
    expect(c.session.get().state).toBeNull()
  })
  it('the Setup screen\'s "Continue saved game" still offers the last game saved by any tab', async () => {
    const a = await tab(new Mem())
    a.startGame(setup)
    const c = await tab(new Mem())
    expect(c.hasSavedGame()).toBe(true)
    expect(c.savedGameInfo()?.moves).toBe(a.session.get().actions.length)
    expect(c.loadSavedGame(false)).toBe(true) // the Setup button
    expect(c.loadSavedGame()).toBe(true) // (the boot microtask has passed: default is the button too)
    expect(c.session.get().setup?.seed).toBe(5)
    c.discardSavedGame()
    expect(c.hasSavedGame()).toBe(false)
  })
  it('exportSave / importSave keep working', async () => {
    const a = await tab(new Mem())
    a.startGame(setup)
    const json = a.exportSave()
    const b = await tab(new Mem())
    expect(b.importSave(json)).toBe(true)
    expect(b.session.get().actions.length).toBe(a.session.get().actions.length)
  })
})
