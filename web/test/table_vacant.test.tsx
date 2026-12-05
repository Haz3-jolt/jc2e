// table_vacant: an office that is in play but vacant shows its real card face-up (faded) on its own printed box; the Vacant Offices box holds the face-down stack of
// offices not yet created; hiring rings the office being filled; every office card opens the card viewer.
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { renderToString } from 'preact-render-to-string'
import { beforeEach, describe, expect, it } from 'vitest'
import type { GameConfig, GameState, OfficeId } from '../../engine/src/types.js'
import * as L from '../src/boardLayout.js'
import { OfficesLayer, hiringOffice } from '../src/components/table/layers/OfficesLayer.js'
import { BOX_OF, CHAIRMAN_TILE, CHINA_OVERLAY, govCardRect, officeNote, officePlan, officeRect, unusedOffices, vacantOffices, type Item } from '../src/components/table/layers/offices_geom.js'
import { setManifest } from '../src/lib/assets.js'
import { loadState } from '../src/session.js'
import { ui } from '../src/ui.js'

const root = join(import.meta.dirname, '..')
const mp = join(root, 'assets/manifest.json')
if (existsSync(mp)) setManifest(JSON.parse(readFileSync(mp, 'utf8')))
const dir = join(root, 'fixtures')
const files = readdirSync(dir).filter((f) => f.endsWith('.json') && f !== 'index.json')
const load = (f: string): { state: GameState; config: GameConfig } => JSON.parse(readFileSync(join(dir, f), 'utf8'))
const show = (s: GameState, cfg: GameConfig): string => { loadState(s, cfg); return renderToString(<OfficesLayer />) }
const inRect = (r: L.Rect, b: L.Rect, pad = 1) => L.rectInRect(r, b, pad)
const faceOf = (items: Item[], o: OfficeId) => items.find((i) => (i.t === 'card' && i.office === o && !i.back) || (i.t === 'tile' && i.office === o))
const printedBox = (s: GameState, o: OfficeId): L.Rect | null => officeRect(s, o)

beforeEach(() => { ui.set({ boardTargets: {}, modal: null }) })

describe('vacant offices lie face-up on their own printed box', () => {
  it('every vacant office of every fixture has its real card (or its mat) inside its printed box, no holder piece, and is flagged vacant', () => {
    let seen = 0
    for (const f of files) {
      const { state: s } = load(f)
      const items = officePlan(s)
      for (const o of vacantOffices(s)) {
        const face = faceOf(items, o)
        const hasBox = !!BOX_OF[o] || o.startsWith('governor_') || o === 'superintendent_china'
        if (!hasBox) continue
        seen++
        expect(face, `${f}: vacant ${o} shows its card`).toBeTruthy()
        expect((face as { vacant?: boolean }).vacant, `${f}: ${o} vacant look`).toBe(true)
        expect(inRect((face as { r: L.Rect }).r, printedBox(s, o)!, 2), `${f}: ${o} inside its printed box`).toBe(true)
        expect(items.some((i) => i.key.startsWith(`h-${o}-`)), `${f}: ${o} has no holder`).toBe(false)
        // the card is the real office front, not the back
        if (face!.t === 'card') expect(face!.art).toBe(`office_${o}`)
      }
    }
    expect(seen).toBeGreaterThan(5)
  })
  it('held offices are not flagged vacant', () => {
    const { state: s } = load(files.find((x) => x.startsWith('ops_gg_action-1'))!)
    for (const it of officePlan(s)) if (it.t === 'card' && !it.back) expect(it.vacant ?? false).toBe(s.offices[it.office].holder === null)
  })
  it('a vacant Presidency still shows its coins and writers, and no holder (synthetic)', () => {
    const d = load(files.find((x) => x.startsWith('ops_gg_action-1'))!)
    const s = structuredClone(d.state)
    s.offices.president_madras.holder = null
    s.offices.president_madras.treasury = 6
    const items = officePlan(s)
    const card = items.find((i) => i.key === 'card-president_madras') as Extract<Item, { t: 'card' }>
    expect(card.vacant).toBe(true)
    expect(card.art).toBe('office_president_madras')
    expect(inRect(card.r, L.offices.president_madras.card)).toBe(true)
    expect(items.filter((i) => i.key.startsWith('t-president_madras-') && i.t === 'coin').length).toBeGreaterThan(0)
    expect(items.some((i) => i.key.startsWith('h-president_madras-'))).toBe(false)
    expect(items.some((i) => i.key.startsWith('f-president_madras-'))).toBe(false) // no fatigue cubes on an empty office
    const html = show(s, d.config)
    expect(html).toContain('of-vacant')
    expect(html).toContain('President of Madras: vacant')
  })
  it('a vacant Governor, the vacant Chairman and the vacant Superintendent of China keep their place (synthetic)', () => {
    const d = load(files.find((x) => x.startsWith('ops_china_action-2'))!)
    const s = structuredClone(d.state)
    s.offices.chairman.holder = null
    s.offices.superintendent_china.holder = null
    const gov = (Object.keys(s.offices) as OfficeId[]).find((o) => o.startsWith('governor_') && o !== 'governor_general')!
    s.offices[gov].inPlay = true
    s.offices[gov].holder = null
    const items = officePlan(s)
    const ch = items.find((i) => i.key === 'tile-chairman') as Extract<Item, { t: 'tile' }>
    expect(ch.vacant).toBe(true)
    expect(ch.r).toEqual(CHAIRMAN_TILE)
    const cn = items.find((i) => i.key === 'tile-china') as Extract<Item, { t: 'tile' }>
    expect(cn.vacant).toBe(true)
    expect(cn.r).toEqual(CHINA_OVERLAY)
    const g = items.find((i) => i.key === `card-${gov}`) as Extract<Item, { t: 'card' }>
    expect(g.vacant).toBe(true)
    expect(g.r).toEqual(govCardRect(gov.slice('governor_'.length) as L.RegionId))
    // China's ships stay on the lane while its office is vacant
    expect(items.filter((i) => i.t === 'ship').length).toBe(s.offices.superintendent_china.ships)
  })
})

describe('the Vacant Offices box: the face-down stack of offices not yet in play', () => {
  it('one card back per office not in play, inside the box, never an office that is in play', () => {
    for (const f of files.slice(0, 100)) {
      const { state: s } = load(f)
      const items = officePlan(s)
      const backs = items.filter((i): i is Extract<Item, { t: 'card' }> => i.t === 'card' && !!i.back)
      const unused = unusedOffices(s)
      expect(backs.length, f).toBe(unused.length)
      expect(backs.map((b) => b.office).sort(), f).toEqual([...unused].sort())
      for (const b of backs) { expect(b.art).toBe(`back_office_${b.office}`); expect(inRect(b.r, L.vacantOffices.rect)).toBe(true); expect(s.offices[b.office].inPlay).toBe(false) }
      for (const o of vacantOffices(s)) expect(backs.some((b) => b.office === o), `${f}: vacant ${o} is not face-down`).toBe(false)
    }
  })
})

describe('hiring and hotspots', () => {
  it('during hiring the vacant office being filled is ringed on its own box', () => {
    for (const f of files.filter((x) => x.startsWith('hiring_pick'))) {
      const d = load(f)
      const o = hiringOffice(d.state)
      expect(o, f).toBeTruthy()
      expect(d.state.offices[o!].holder).toBeNull()
      const html = show(d.state, d.config)
      expect(html, f).toContain('of-hiring')
      const r = officeRect(d.state, o!)!
      expect(L.rectInRect(r, L.vacantOffices.rect)).toBe(false) // on its own printed box, not in the Vacant Offices box
      expect(html).toContain(`left:${r.x - 3}px`)
    }
    const d = load(files.find((x) => x.startsWith('ops_gg_action-1'))!)
    expect(hiringOffice(d.state)).toBeNull()
    expect(show(d.state, d.config)).not.toContain('of-hiring')
  })
  it('targets.offices rings a vacant office on its printed box', () => {
    const d = load(files.find((x) => x.startsWith('hiring_pick-1'))!)
    const s = d.state
    const vac = vacantOffices(s)[0]!
    loadState(s, d.config)
    ui.set({ boardTargets: { offices: { [vac]: 0 } } })
    const html = renderToString(<OfficesLayer />)
    expect(html).toContain('class="t-hot rect"')
    expect(officeRect(s, vac)).toEqual(BOX_OF[vac] === 'chairman' ? CHAIRMAN_TILE : L.offices[BOX_OF[vac]!].card)
    ui.set({ boardTargets: {} })
  })
})

describe('every office card opens the card viewer', () => {
  it('held, vacant and tile cards are buttons; the face-down backs are not', () => {
    for (const f of files.slice(0, 60)) {
      const { state: s, config } = load(f)
      const html = show(s, config)
      const items = officePlan(s)
      const clickable = items.filter((i) => (i.t === 'card' && !i.back) || (i.t === 'tile' && i.office)).length
      expect((html.match(/class="of-hit"/g) ?? []).length, f).toBe(clickable)
      expect(html).not.toMatch(/NaN|undefined|\[object/)
    }
  })
  it('the viewer note carries the treasury, the writers or ships of the office, and says when nobody holds it', () => {
    const d = load(files.find((x) => x.startsWith('ops_gg_action-1'))!)
    const s = structuredClone(d.state)
    s.offices.manager_of_shipping.treasury = 7
    expect(officeNote(s, 'manager_of_shipping')).toContain('Treasury £7.')
    s.offices.president_bombay.holder = null
    expect(officeNote(s, 'president_bombay')).toMatch(/Nobody holds this office/)
    expect(officeNote(s, 'president_bombay')).toMatch(/writers? in its Presidency/)
    expect(officeNote(s, 'military_affairs')).toMatch(/officers? in training/)
    s.offices.superintendent_china.inPlay = true
    s.offices.superintendent_china.ships = 3
    expect(officeNote(s, 'superintendent_china')).toContain('3 Company ships')
    s.offices.governor_general.inPlay = false
    expect(officeNote(s, 'governor_general')).toBe('')
  })
})
