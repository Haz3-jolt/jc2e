// table_ships: ships are 1.6x larger on re-laid trays, clickable (ship card / sea list), ringed when a decision is about them, and explained by pure rules text.
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { renderToString } from 'preact-render-to-string'
import { beforeEach, describe, expect, it } from 'vitest'
import type { GameConfig, GameState, SeaZone } from '../../engine/src/types.js'
import * as L from '../src/boardLayout.js'
import { MapLayer } from '../src/components/table/layers/MapLayer.js'
import { OfficesLayer } from '../src/components/table/layers/OfficesLayer.js'
import { portPlan, seaPlan } from '../src/components/table/layers/map_logic.js'
import { tokenId } from '../src/components/table/layers/map_sea.js'
import { CHINA_LANE, PORT_BOX, PORT_SHIP_W, SHIP_H, SHIP_W, TRAY_DEFS, traySlots } from '../src/components/table/layers/sea_layout.js'
import { ShipCardHost, closeShipCard, openShip, openZone, shipUi } from '../src/components/table/ShipCard.js'
import { shipCandidates, shipFacts, specOf, stormRoll, zoneFacts, shipsHere } from '../src/components/table/ship_details.js'
import { setManifest } from '../src/lib/assets.js'
import { zoneShips } from '../src/lib/mapState.js'
import { loadState, session } from '../src/session.js'
import { ui } from '../src/ui.js'

const root = join(import.meta.dirname, '..')
const mp = join(root, 'assets/manifest.json')
if (existsSync(mp)) setManifest(JSON.parse(readFileSync(mp, 'utf8')))
const dir = join(root, 'fixtures')
const files = readdirSync(dir).filter((f) => f.endsWith('.json') && f !== 'index.json')
const load = (f: string) => JSON.parse(readFileSync(join(dir, f), 'utf8')) as { kind: string; state: GameState; config: GameConfig }
const show = (f: string): { s: GameState; html: string; offices: string } => { const d = load(f); loadState(d.state, d.config); return { s: d.state, html: renderToString(<MapLayer />), offices: renderToString(<OfficesLayer />) } }
const ZONES: SeaZone[] = ['W', 'S', 'E']
const overlap = (a: L.Rect, b: L.Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
const pick = (f: (s: GameState) => boolean): string => files.find((x) => f(load(x).state))!
const ids = (html: string): string[] => [...html.matchAll(/data-ship="([^"]+)"/g)].map((m) => m[1]!)

beforeEach(() => { ui.set({ boardTargets: {}, modal: null }); closeShipCard() })

describe('sea layout: bigger ships on clear sea', () => {
  it('ships are at least 1.6x the old 34 pt token', () => {
    expect(SHIP_W).toBeGreaterThanOrEqual(34 * 1.6 - 0.5)
    expect(SHIP_H).toBeGreaterThan(48)
    expect(PORT_SHIP_W).toBeGreaterThanOrEqual(34 * 1.1)
    expect(PORT_BOX.cols * PORT_BOX.rows).toBeGreaterThanOrEqual(22) // every family ship can wait in port at once
  })
  it('boardLayout carries the same trays, slots and China lane (anchors land on what is drawn)', () => {
    for (const z of ZONES) {
      expect(L.seaZones[z].tray).toEqual(TRAY_DEFS[z].rect)
      expect(L.seaZones[z].ships).toEqual(traySlots(z))
    }
    expect(L.china.rect).toEqual(CHINA_LANE.rect)
    expect(L.china.ships).toEqual(CHINA_LANE.ships)
    const names = new Set(L.allAnchors().map((a) => a.name))
    for (const z of ZONES) expect(names.has(`seaZones.${z}.ships.${TRAY_DEFS[z].cols * TRAY_DEFS[z].rows - 1}`)).toBe(true)
  })
  it('every slot token lies wholly inside its tray, trays and lanes overlap nothing printed or each other', () => {
    for (const z of ZONES) {
      const t = L.seaZones[z]
      for (const p of t.ships) {
        expect(p[0] - SHIP_W / 2).toBeGreaterThanOrEqual(t.tray.x - 1)
        expect(p[0] + SHIP_W / 2).toBeLessThanOrEqual(t.tray.x + t.tray.w + 1)
        expect(p[1] - SHIP_H / 2).toBeGreaterThanOrEqual(t.tray.y - 1)
        expect(p[1] + SHIP_H / 2).toBeLessThanOrEqual(t.tray.y + t.tray.h + 1)
      }
      // the printed zone letter and the storm cloud stay uncovered
      for (const mark of [t.label, t.storm]) {
        const m: L.Rect = { x: mark[0] - 30, y: mark[1] - 26, w: 60, h: 52 }
        expect(overlap(t.tray, m), `${z} tray vs printed mark`).toBe(false)
      }
    }
    const rects: [string, L.Rect][] = [['W', L.seaZones.W.tray], ['S', L.seaZones.S.tray], ['E', L.seaZones.E.tray], ['china', L.china.rect], ['port', PORT_BOX.rect]]
    for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) expect(overlap(rects[i]![1], rects[j]![1]), `${rects[i]![0]} / ${rects[j]![0]}`).toBe(false)
    // clear of the Army boxes (x < 1339), the red ribbon boxes (y >= 940) and the phase discs (x > 2168)
    for (const [n, r] of rects) { expect(r.x, n).toBeGreaterThanOrEqual(1339); expect(r.y + r.h, n).toBeLessThanOrEqual(938); expect(r.x + r.w, n).toBeLessThanOrEqual(2168) }
    // China ships stand right of the office overlay and inside the lane
    for (const p of L.china.ships) { expect(p[0] - SHIP_W / 2).toBeGreaterThan(L.china.office.x + 54); expect(p[0] + SHIP_W / 2).toBeLessThanOrEqual(L.china.rect.x + L.china.rect.w + 1); expect(p[1] + SHIP_H / 2).toBeLessThanOrEqual(L.china.rect.y + L.china.rect.h + 1) }
  })
  it('port slots are inside the In port box', () => {
    for (let i = 0; i < PORT_BOX.cols * PORT_BOX.rows; i++) {
      const p = portPlan({ ...({} as GameState), ships: Object.fromEntries(Array.from({ length: i + 1 }, (_, k) => [`S${k}`, { location: 'yard', fatigued: false }])), enterprises: {} } as unknown as GameState).slots[i]!.p
      expect(p[0] - PORT_SHIP_W / 2).toBeGreaterThanOrEqual(PORT_BOX.rect.x)
      expect(p[0] + PORT_SHIP_W / 2).toBeLessThanOrEqual(PORT_BOX.rect.x + PORT_BOX.rect.w)
      expect(p[1] + 17).toBeLessThanOrEqual(PORT_BOX.rect.y + PORT_BOX.rect.h)
    }
  })
})

describe('In port: every ship keeps its own berth', () => {
  it('a ship that sails leaves a gap; nobody else moves', () => {
    const d = load(files.find((x) => x.startsWith('ops_shipping_action-3'))!)
    const s = structuredClone(d.state)
    const before = portPlan(s)
    expect(before.slots.length).toBeGreaterThan(3)
    const gone = before.slots[1]!.ship.tok.name!
    s.ships[gone]!.location = 'W'
    const after = portPlan(s)
    expect(after.slots.length).toBe(before.slots.length - 1)
    for (const sl of after.slots) { const was = before.slots.find((b) => b.ship.tok.name === sl.ship.tok.name)!; expect(sl.p).toEqual(was.p) }
    // two ships never share a berth
    expect(new Set(before.slots.map((q) => q.p.join(','))).size).toBe(before.slots.length)
  })
})

describe('ships on the table are pieces you can click', () => {
  it('every ship token of every fixture is a button with a stable unique id, the new width and a hover title', () => {
    for (const f of files.slice(0, 120)) {
      const { s, html, offices } = show(f)
      const all = [...ids(html), ...ids(offices)]
      expect(new Set(all).size, f).toBe(all.length)
      let want = 0
      for (const z of ZONES) { const pl = seaPlan(s, z); want += pl.slots.length; for (const sl of pl.slots) expect(all).toContain(tokenId(z, sl.tok)) }
      want += portPlan(s).slots.length
      want += s.offices.superintendent_china.inPlay ? s.offices.superintendent_china.ships : 0
      expect(all.length, f).toBe(want)
      expect(html).not.toMatch(/NaN|undefined|\[object/)
    }
  })
  it('ship art is drawn at the new size', () => {
    const f = pick((s) => ZONES.every((z) => zoneShips(s, z).length > 0))
    const { html } = show(f)
    expect(html).toContain(`width="${SHIP_W}"`)
    expect(html).toContain('Click for the ship card')
  })
  it('the sea tray is a button that lists its ships', () => {
    const f = pick((s) => ZONES.every((z) => zoneShips(s, z).length > 0))
    const { html } = show(f)
    for (const z of ZONES) expect(html).toContain(`data-zone-tray="${z}"`)
  })
  it('China-office ships are clickable too and use the same ship id scheme', () => {
    const f = pick((s) => s.offices.superintendent_china.inPlay && s.offices.superintendent_china.ships >= 2)
    const { s, offices } = show(f)
    const got = ids(offices).filter((i) => i.startsWith('cn:'))
    expect(got.length).toBe(s.offices.superintendent_china.ships)
    expect(offices).toContain('Company ship in the China office')
  })
  it('decision candidates are ringed: ships named by fit / fit_ship / buyback / war options', () => {
    const f = files.find((x) => x.startsWith('parl_war_ship-1'))!
    const d = load(f)
    loadState(d.state, d.config)
    const cand = shipCandidates(session.get().options)
    expect(cand.names.size + cand.companyZones.size).toBeGreaterThan(0)
    const html = renderToString(<MapLayer />)
    const rung = (html.match(/tm-ship [^"]*cand/g) ?? []).length
    expect(rung).toBeGreaterThan(0)
    const pure = shipCandidates([{ type: 'fit', ship: 'Atlas', zone: 'W' }, { type: 'fit_ship', yard: 'ship:James' }, { type: 'buyback', ship: 'York' }, { type: 'transfer_ship', kind: 'company', from: 'S', to: 'W' }, { type: 'parl_war_ship', item: 'company:E' }])
    expect([...pure.names].sort()).toEqual(['Atlas', 'James', 'York'])
    expect([...pure.companyZones].sort()).toEqual(['E', 'S'])
  })
})

describe('ship facts say what the rules say', () => {
  const f = files.find((x) => x.startsWith('firms_action-1')) ?? files[0]!
  it('every family ship of every fixture has facts that name its owner, shipyard, place and storm rule', () => {
    for (const x of files.slice(0, 80)) {
      const s = load(x).state
      for (const [name, sh] of Object.entries(s.ships)) {
        const facts = shipFacts(s, { kind: 'player', name })
        expect(facts, `${x} ${name}`).not.toBeNull()
        const txt = facts!.facts.map((q) => `${q.head} ${q.text}`).join('\n')
        expect(facts!.yard).toBe(`ship:${name}`)
        expect(facts!.fatigued).toBe(sh.fatigued)
        if (sh.fatigued) expect(txt).toMatch(/Fatigued/); else expect(txt).not.toMatch(/Fatigued/)
        if (sh.location === 'yard') expect(txt).toMatch(/Waiting at its shipyard/)
        else if ((sh.location as string).startsWith('firm:')) expect(txt).toMatch(/Fitted to .* firm/)
        else { expect(txt).toMatch(/Each ship in the .* lets the .* President/); expect(txt).toMatch(/Storms/); expect(facts!.zone).toBe(sh.location) }
        expect(facts!.art).toBe(`tokens/ship_${name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')}_${sh.fatigued ? 'fatigued' : 'fresh'}`)
      }
    }
  })
  it('Company, leased and China ships: never harmed by storms; leased ones go home at Refresh; China ships are dice', () => {
    const s = load(f).state
    const c = structuredClone(s)
    c.companyShips = { W: 1, S: 0, E: 0 }
    c.extraShips = { W: 0, S: 2, E: 0 }
    c.offices.superintendent_china.ships = 2
    const co = shipFacts(c, { kind: 'company', zone: 'W', i: 0 })!
    expect(co.facts.map((q) => q.text).join(' ')).toMatch(/never harm Company or leased/)
    expect(co.title).toBe('Company ship')
    const le = shipFacts(c, { kind: 'leased', zone: 'S', i: 1 })!
    expect(le.facts.map((q) => q.text).join(' ')).toMatch(/next Refresh/)
    expect(shipFacts(c, { kind: 'leased', zone: 'S', i: 2 })).toBeNull() // only two leased ships there
    const cn = shipFacts(c, { kind: 'china', i: 1 })!
    expect(cn.facts.map((q) => q.text).join(' ')).toMatch(/one die per ship here \(2 dice now\)/)
    expect(shipFacts(c, { kind: 'china', i: 2 })).toBeNull()
    expect(shipsHere(c, 'E')).toBe(Object.values(c.ships).filter((x) => x.location === 'E').length + 2)
  })
  it('a storm this turn is reported for the sea it hit (read from the log)', () => {
    const s = structuredClone(load(f).state)
    expect(stormRoll({ ...s, log: [] }).rolled).toBe(false)
    s.log.push({ turn: s.turn, text: 'Storm die: storms in S; 1 ship lost' } as never)
    expect(stormRoll(s)).toEqual({ rolled: true, zones: ['S'] })
    s.companyShips.S = 1
    expect(shipFacts(s, { kind: 'company', zone: 'S', i: 0 })!.facts.map((q) => q.text).join(' ')).toMatch(/A storm struck the South Indian Sea this turn/)
    s.companyShips.W = 1
    expect(shipFacts(s, { kind: 'company', zone: 'W', i: 0 })!.facts.map((q) => q.text).join(' ')).toMatch(/No storm in the West Indian Sea this turn|never harm/)
    s.log.push({ turn: s.turn, text: 'Storm die: no storms; 3 events' } as never)
    expect(stormRoll(s).zones).toEqual([])
  })
  it('zone facts count the ships (China ships count in the East) and name the Presidency', () => {
    const s = structuredClone(load(f).state)
    s.offices.superintendent_china.ships = 2
    const z = zoneFacts(s, 'E', seaPlan(s, 'E').slots.map((x) => x.tok))
    expect(z.presidency).toBe('bengal')
    expect(z.text.join(' ')).toContain(`${shipsHere(s, 'E')} ship`)
    expect(z.ships.length).toBe(seaPlan(s, 'E').slots.length)
  })
  it('ids round-trip', () => {
    for (const id of ['p:Queen Charlotte', 'c:W:2', 'x:S:0', 'cn:1']) {
      const sp = specOf(id)!
      expect(sp).toBeTruthy()
    }
    expect(specOf('p:Atlas')).toEqual({ kind: 'player', name: 'Atlas' })
    expect(specOf('c:W:2')).toEqual({ kind: 'company', zone: 'W', i: 2 })
    expect(specOf('nonsense')).toBeNull()
  })
})

describe('the ship card and the sea list', () => {
  it('opening a ship shows its card (art, name, state, owner, sea) and rings the ship; opening it again closes it', () => {
    const f = pick((s) => Object.values(s.ships).some((x) => x.location === 'W' || x.location === 'S' || x.location === 'E'))
    const d = load(f)
    loadState(d.state, d.config)
    const name = Object.keys(d.state.ships).find((n) => ['W', 'S', 'E'].includes(d.state.ships[n]!.location))!
    openShip(`p:${name}`)
    expect(shipUi.get().open).toEqual({ kind: 'ship', id: `p:${name}` })
    const card = renderToString(<ShipCardHost />)
    expect(card).toContain(name)
    expect(card).toContain('role="dialog"')
    expect(card).toContain('Shipyard card')
    expect(card).toMatch(/Indian Sea/)
    expect(renderToString(<MapLayer />)).toMatch(/tm-ship [^"]*hl/)
    openShip(`p:${name}`)
    expect(shipUi.get().open).toBeNull()
    expect(renderToString(<ShipCardHost />)).toBe('')
  })
  it('opening a sea lists its ships and rings every one of them; the tray shows as open', () => {
    const f = pick((s) => ZONES.some((z) => zoneShips(s, z).filter((t) => t.kind !== 'china').length >= 2))
    const d = load(f)
    loadState(d.state, d.config)
    const z = ZONES.find((q) => zoneShips(d.state, q).filter((t) => t.kind !== 'china').length >= 2)!
    openZone(z)
    const card = renderToString(<ShipCardHost />)
    const n = seaPlan(d.state, z).slots.length
    expect((card.match(/<li>/g) ?? []).length).toBe(n)
    const html = renderToString(<MapLayer />)
    expect((html.match(/tm-ship [^"]*hl/g) ?? []).length).toBe(n)
    expect(html).toMatch(/tm-zone-box open/)
  })
  it('a ship that is no longer in play closes its card instead of crashing', () => {
    const d = load(files[0]!)
    loadState(d.state, d.config)
    openShip('p:Nonexistent')
    expect(renderToString(<ShipCardHost />)).toBe('')
  })
})
