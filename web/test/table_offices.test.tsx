// table_offices: the Offices layer puts every office thing on its printed anchor (card, holder, fatigue, coins, writers, officers, China, vacant stack).
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { renderToString } from 'preact-render-to-string'
import { describe, expect, it } from 'vitest'
import type { GameConfig, GameState, OfficeId } from '../../engine/src/types.js'
import * as L from '../src/boardLayout.js'
import { OfficesLayer, treasuryAnchors } from '../src/components/table/layers/OfficesLayer.js'
import { BOX_OF, CHINA_OVERLAY, boxCardRect, boxFatigueSpots, coinPile, fatigueSpots, holderSpot, officePlan, officeRect, unusedOffices, vacantOffices, vacantSlot, type Item } from '../src/components/table/layers/offices_geom.js'
import { setManifest } from '../src/lib/assets.js'
import { loadState } from '../src/session.js'
import { ui } from '../src/ui.js'

const dir = join(import.meta.dirname, '../fixtures')
const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json') && f !== 'index.json') : []
const mp = join(import.meta.dirname, '../assets/manifest.json')
if (existsSync(mp)) setManifest(JSON.parse(readFileSync(mp, 'utf8')))

const load = (f: string): GameState => {
  const d = JSON.parse(readFileSync(join(dir, f), 'utf8')) as { state: GameState; config: GameConfig }
  loadState(d.state, d.config)
  return d.state
}
const near = (a: readonly [number, number], b: readonly [number, number], tol = 0.01) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= tol
const of = <T extends Item['t']>(items: Item[], t: T) => items.filter((i): i is Extract<Item, { t: T }> => i.t === t)
const inRect = (p: readonly [number, number], r: L.Rect, pad = 0) => L.ptInRect(p, r, pad)

describe('offices layer renders', () => {
  it('has fixtures', () => expect(files.length).toBeGreaterThan(40))
  for (const f of files) {
    it(f, () => {
      load(f)
      const html = renderToString(<OfficesLayer />)
      expect(html).not.toMatch(/NaN|undefined|\[object/)
      expect(html).toContain('class="t-at') // there is always something on the table (at least the Chairman's piece or coins)
    })
  }
})

describe('offices: pieces land on their printed anchors', () => {
  const fx = files.filter((f) => f.startsWith('ops_gg_action') || f.startsWith('ops_china_action') || f.startsWith('family_action') || f.startsWith('hiring_pick') || f.startsWith('ops_military'))
  for (const f of fx) {
    it(`plan for ${f}`, () => {
      const s = load(f)
      const items = officePlan(s)
      const keys = items.map((i) => i.key)
      expect(new Set(keys).size).toBe(keys.length) // stable unique key per physical piece
      for (const it of items) {
        const pts: [number, number][] = it.t === 'card' || it.t === 'tile' || it.t === 'tbox' ? [[it.r.x, it.r.y], [it.r.x + it.r.w, it.r.y + it.r.h]] : [[it.p[0], it.p[1]]]
        for (const p of pts) { expect(p[0]).toBeGreaterThan(0); expect(p[0]).toBeLessThan(L.BOARD_W); expect(p[1]).toBeGreaterThan(0); expect(p[1]).toBeLessThan(L.BOARD_H) }
      }
      // holders stand on their office's holder anchor
      for (const o of ['chairman', 'manager_of_shipping', 'military_affairs', 'president_bombay', 'president_madras', 'president_bengal'] as OfficeId[]) {
        const h = items.find((i) => i.key.startsWith(`h-${o}-`))
        if (s.offices[o].holder === null) expect(h).toBeUndefined()
        else {
          expect(h, o).toBeTruthy()
          expect(near((h as Extract<Item, { t: 'family' }>).p, holderSpot(BOX_OF[o]!))).toBe(true)
        }
      }
      // fatigue cubes: as many as the state says, on the card (Chairman: on the printed row)
      for (const o of ['chairman', 'manager_of_shipping', 'president_bombay'] as OfficeId[]) {
        const cubes = of(items, 'cube').filter((c) => c.key.startsWith(`f-${o}-`))
        expect(cubes.length).toBe(s.offices[o].fatigue)
        if (o === 'chairman') cubes.forEach((c, i) => expect(near(c.p, L.offices.chairman.fatigue[i]!)).toBe(true))
      }
      // treasury: the coins on the printed coin art add up to the office treasury
      for (const o of ['director_of_trade', 'governor_general', 'manager_of_shipping', 'president_bombay', 'president_madras', 'president_bengal'] as OfficeId[]) {
        const box = BOX_OF[o]!
        const tr = L.offices[box].treasury!
        const coins = of(items, 'coin').filter((c) => c.key.startsWith(`t-${o}-`))
        const inks = of(items, 'ink').filter((c) => c.key.startsWith(`t-${o}-`) && /-n\d+$/.test(c.key)) // the printed ×n of a collapsed stack (the £N numeral is `-num`)
        if (!s.offices[o].inPlay && s.offices[o].treasury === 0) { expect(coins.length).toBe(0); continue }
        let total = coins.reduce((n, c) => n + c.value, 0)
        for (const i of inks) { const v = Number(i.key.match(/n(\d+)$/)![1]); const shown = coins.filter((c) => c.value === v).length; total += (Number(i.text.slice(1)) - shown) * v }
        expect(total, `${o} treasury`).toBe(s.offices[o].treasury)
        for (const c of coins) expect(inRect(c.p, tr.rect, 26), `${o} coin inside the printed coin box`).toBe(true)
      }
      // writers and officers in their printed slots
      for (const pres of ['bombay', 'madras', 'bengal'] as const) {
        const w = items.filter((i) => i.key.startsWith(`w-${pres}-`)) as Extract<Item, { t: 'family' }>[]
        expect(w.length).toBe(s.writers[pres].length)
        const box = L.offices[`president_${pres}`].writers!
        w.forEach((p) => expect(inRect(p.p, box.rect, 4)).toBe(true))
      }
      const oit = items.filter((i) => i.key.startsWith('oit-')) as Extract<Item, { t: 'family' }>[]
      expect(oit.length).toBe(s.officersInTraining.length)
      oit.forEach((p) => expect(inRect(p.p, L.offices.military_affairs.officersInTraining!.rect, 4)).toBe(true))
      // China
      const cn = s.offices.superintendent_china
      expect(of(items, 'ship').length).toBe(cn.inPlay ? cn.ships : 0)
      expect(!!items.find((i) => i.key === 'tile-china')).toBe(cn.inPlay)
      // the Governor General replaces the Director of Trade
      if (s.offices.governor_general.inPlay) {
        expect(items.find((i) => i.key === 'card-director_of_trade')).toBeUndefined()
        expect(items.find((i) => i.key === 'banner-gg')).toBeTruthy()
      }
      // offices not created yet are face-down card backs in the Vacant Offices box; vacant ones (in play, nobody holds them) lie face-up on their own printed box
      const unused = unusedOffices(s)
      const backs = of(items, 'card').filter((c) => c.back)
      expect(backs.length).toBe(unused.length)
      backs.forEach((b) => { expect(L.rectInRect(b.r, L.vacantOffices.rect, 1)).toBe(true) })
      for (const o of vacantOffices(s)) {
        const face = of(items, 'card').find((c) => c.office === o && !c.back) ?? of(items, 'tile').find((t) => t.office === o)
        if (BOX_OF[o] || o.startsWith('governor_') || o === 'superintendent_china') expect(face, `${o} vacant card`).toBeTruthy()
        expect(items.some((i) => i.key.startsWith(`h-${o}-`)), `${o} vacant: no holder piece`).toBe(false)
      }
      // held cards lie inside their printed box
      for (const c of of(items, 'card').filter((c) => !c.back && BOX_OF[c.office])) expect(L.rectInRect(c.r, L.offices[BOX_OF[c.office]!].card, 0.5)).toBe(true)
    })
  }

  it('coins: greedy change-making, collapse of long piles', () => {
    const spot = L.offices.manager_of_shipping.treasury!.spot
    const pile = (n: number) => coinPile(spot, n, 't-', 'x')
    const val = (n: number) => pile(n).filter((i) => i.t === 'coin').map((i) => (i as Extract<Item, { t: 'coin' }>).value).sort((a, b) => b - a)
    expect(val(0)).toEqual([])
    expect(val(1)).toEqual([1])
    expect(val(19)).toEqual([10, 5, 2, 2])
    expect(val(4)).toEqual([2, 2])
    const big = pile(97)
    expect(big.filter((i) => i.t === 'ink').map((i) => (i as Extract<Item, { t: 'ink' }>).text)).toEqual(['×9'])
    expect(big.filter((i) => i.t === 'coin' && i.value === 10).length).toBe(4) // collapsed to four coins + a printed count
    expect(big.length).toBeLessThan(14)
  })

  it('treasuryAnchors name real anchors', () => {
    const names = new Set(L.allAnchors().map((a) => a.name))
    for (const o of ['director_of_trade', 'governor_general', 'manager_of_shipping', 'president_bombay', 'president_madras', 'president_bengal'] as OfficeId[]) {
      const t = treasuryAnchors(o)!
      expect(names.has(t.spot)).toBe(true)
      expect(names.has(t.rect)).toBe(true)
    }
    expect(treasuryAnchors('chairman')).toBeNull()
    expect(treasuryAnchors('military_affairs')).toBeNull()
  })

  it('vacant slots stay inside the box and do not collide as cards', () => {
    for (let n = 1; n <= 14; n++) for (let i = 0; i < n; i++) {
      const { r, visible } = vacantSlot(i, n)
      expect(L.rectInRect(r, L.vacantOffices.rect, 1), `${i}/${n}`).toBe(true)
      expect(visible.h).toBeGreaterThan(10)
    }
  })
  it('fatigue spots sit on the card', () => {
    const card = L.offices.director_of_trade.card
    for (const p of fatigueSpots(card, 6)) expect(inRect(p, card)).toBe(true)
  })
})

describe('office hotspots', () => {
  it('ui.boardTargets.offices become rings on the office box (or the vacant card)', () => {
    const f = files.find((x) => x.startsWith('ops_gg_action-1'))!
    const s = load(f)
    const vac = vacantOffices(s)
    const ids: OfficeId[] = ['manager_of_shipping', 'governor_general', 'superintendent_china', ...(vac[0] ? [vac[0]] : [])]
    ui.set({ boardTargets: { offices: Object.fromEntries(ids.map((o, i) => [o, i])) } })
    const html = renderToString(<OfficesLayer />)
    expect((html.match(/class="t-hot rect"/g) ?? []).length).toBe(ids.length)
    expect(html).toContain('aria-label="Manager of Shipping"')
    for (const o of ids) expect(officeRect(s, o)).not.toBeNull()
    expect(officeRect(s, 'manager_of_shipping')).toEqual(L.offices.manager_of_shipping.card)
    expect(officeRect(s, 'superintendent_china')).toEqual(CHINA_OVERLAY)
    ui.set({ boardTargets: {} })
  })
  it('the acting office gets the brass outline', () => {
    const f = files.find((x) => x.startsWith('ops_gg_action-1'))!
    load(f)
    expect(renderToString(<OfficesLayer />)).toContain('of-acting')
  })
})
