// table_court: the Court layer puts every Stock Exchange / Court / Pensioners / Debtors' Prison piece and the London Season cards on their printed anchors.
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { renderToString } from 'preact-render-to-string'
import { describe, expect, it } from 'vitest'
import type { GameConfig, GameState } from '../../engine/src/types.js'
import * as L from '../src/boardLayout.js'
import { CourtLayer } from '../src/components/table/layers/CourtLayer.js'
import { DISPLAY_CARD, PILES, PRISON, anchorsOf, courtSlotAnchor, immatureFlags, isBlackmail, londonCardAnchor, pensionerAnchor, placeOnSlots, planFamily, stockAnchor } from '../src/components/table/layers/court_plan.js'
import { setManifest } from '../src/lib/assets.js'
import { loadState } from '../src/session.js'

const dir = join(import.meta.dirname, '../fixtures')
const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json') && f !== 'index.json') : []
const mp = join(import.meta.dirname, '../assets/manifest.json')
if (existsSync(mp)) setManifest(JSON.parse(readFileSync(mp, 'utf8')))

const read = (f: string): { state: GameState; config: GameConfig } => JSON.parse(readFileSync(join(dir, f), 'utf8'))
const load = (f: string): GameState => { const d = read(f); loadState(d.state, d.config); return d.state }
const near = (a: readonly [number, number], b: readonly [number, number], tol = 0.01) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= tol
const names = new Set(L.allAnchors().map((a) => a.name))

describe('court layer renders every fixture', () => {
  it('has fixtures', () => expect(files.length).toBeGreaterThan(40))
  for (const f of files) {
    it(f, () => {
      load(f)
      const html = renderToString(<CourtLayer />)
      expect(html).not.toMatch(/NaN|undefined|\[object/)
      expect(html).toContain('Debtors')
    })
  }
})

describe('court plan: pieces land on printed anchors', () => {
  it('every fixture: stock ovals, court slots, pensioners, prison', () => {
    for (const f of files) {
      const { state: s } = read(f)
      const { pieces } = planFamily(s)
      const stock = pieces.filter((p) => p.zone === 'stock')
      expect(stock.length, f).toBe(s.stock.filter((o) => o !== null && o !== undefined).length)
      for (const p of stock) {
        const i = Number(/stock\.(\d)/.exec(p.anchor!)![1])
        expect(s.stock[i], f).toBe(p.owner)
        expect(near(p.p, L.court.stock[i]!.center), f).toBe(true)
        expect(p.price).toBe(L.court.stock[i]!.price)
      }
      const court = pieces.filter((p) => p.zone === 'court')
      expect(court.length, f).toBe(Math.min(s.court.length, L.court.slots.length - (s.court.length > L.court.slots.length ? 1 : 0)))
      court.forEach((p, k) => { expect(near(p.p, L.court.slots[k]!), f).toBe(true); expect(p.owner).toBe(s.court[k]) })
      expect(pieces.filter((p) => p.zone === 'pensioners').length, f).toBe(Math.min(s.pensioners.length, L.pensioners.slots.length))
      expect(pieces.filter((p) => p.zone === 'prison').length, f).toBe(Math.min(s.debtorsPrison.length, PRISON.slots.length))
      for (const p of pieces) if (p.anchor) expect(names.has(p.anchor), `${f} ${p.anchor}`).toBe(true)
      expect(new Set(pieces.map((p) => p.key)).size, `${f} unique keys`).toBe(pieces.length)
      // the Chairman's piece is drawn by OfficesLayer (same physical piece): never here
      expect(pieces.some((p) => p.p[0] === L.court.chairman[0] && p.p[1] === L.court.chairman[1]), f).toBe(false)
    }
  })

  it('immature shares are the most recently added court shares of their owner', () => {
    expect(immatureFlags([0, 1, 0, 2, 0], [0, 0])).toEqual([false, false, true, false, true])
    expect(immatureFlags([1, 2], [])).toEqual([false, false])
    const f = files.find((x) => read(x).state.immatureShares.length > 0 && read(x).state.court.length > 0)!
    const s = read(f).state
    expect(planFamily(s).pieces.filter((p) => p.zone === 'court' && p.dim).length).toBe(s.immatureShares.length)
  })

  it('overflow: more pieces than slots collapse into a +n count on the last slot', () => {
    const r = placeOnSlots(Array.from({ length: 25 }, (_, i) => i % 3), L.court.slots)
    expect(r.placed.length).toBe(19)
    expect(r.extra).toBe(6)
    const s = { ...read(files[0]!).state, court: Array.from({ length: 25 }, (_, i) => i % 3), immatureShares: [], debtorsPrison: Array.from({ length: 20 }, () => 1) } as GameState
    const { ink } = planFamily(s)
    expect(ink.map((i) => i.text)).toContain('+6')
    expect(ink.map((i) => i.text)).toContain('+7')
    loadState(s, read(files[0]!).config)
    expect(renderToString(<CourtLayer />)).toContain('+6')
  })

  it('the Debtors\' Prison sits inside the Vacant Offices box, clear of the stack of vacant cards', () => {
    expect(PRISON.slots.length).toBeGreaterThanOrEqual(12)
    for (const p of PRISON.slots) {
      expect(L.ptInRect(p, PRISON.rect, 0)).toBe(true)
      expect(L.ptInRect(p, L.vacantOffices.rect, 0)).toBe(true)
      expect(p[0] - PRISON.size / 2 >= L.vacantOffices.stack.x + L.vacantOffices.stack.w).toBe(true)
    }
  })

  it('anchor helpers name existing anchors', () => {
    for (let i = 0; i < 5; i++) expect(names.has(stockAnchor(i))).toBe(true)
    for (let i = 0; i < 20; i++) expect(names.has(courtSlotAnchor(i))).toBe(true)
    for (let i = 0; i < 18; i++) expect(names.has(pensionerAnchor(i))).toBe(true)
    for (let i = 0; i < 3; i++) expect(names.has(londonCardAnchor(i))).toBe(true)
    const f = files.find((x) => read(x).state.court.length > 0 && read(x).state.stock.some((o) => o !== null))!
    const s = read(f).state
    const a = anchorsOf(s, s.court[0]!)
    expect(a.court.length).toBeGreaterThan(0)
    expect(a.court.every((n) => names.has(n))).toBe(true)
  })
})

describe('london season display + piles', () => {
  it('three display slots hold the cards; blackmail is face-down (identity never printed)', () => {
    const f = files.find((x) => read(x).state.londonDisplay.some(isBlackmail))
    expect(f).toBeTruthy()
    const s = load(f!)
    const html = renderToString(<CourtLayer />)
    expect(html).toContain('Face-down blackmail card')
    for (const id of s.londonDisplay.filter(isBlackmail)) expect(html.includes(id)).toBe(false)
    expect((html.match(/class="cc-card/g) ?? []).length).toBe(Math.min(3, s.londonDisplay.length))
  })
  it('display cards are centred on the printed slots and fit them', () => {
    for (const r of L.londonSeason.cards) { expect(DISPLAY_CARD.h).toBeLessThanOrEqual(r.h); expect(DISPLAY_CARD.w).toBeLessThanOrEqual(r.w) }
  })
  it('piles sit in the gaps between display cards, inside the printed London box', () => {
    for (const p of Object.values(PILES)) { expect(L.ptInRect(p.p, L.londonSeason.rect, 0)).toBe(true); expect(L.ptInRect(p.ink, L.londonSeason.rect, 0)).toBe(true) }
  })
  it('piles show a count only when they have cards', () => {
    const s = read(files[0]!).state
    loadState({ ...s, prestigeDiscard: [] } as GameState, read(files[0]!).config)
    expect(renderToString(<CourtLayer />)).toContain('cc-pile-empty')
  })
})
