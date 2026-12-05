// table_offices_clarity: office holders read at a glance (a big family piece on the card + a family-colour ring) and every treasury has legible coins and a printed £N.
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { renderToString } from 'preact-render-to-string'
import { describe, expect, it } from 'vitest'
import type { GameConfig, GameState, OfficeId } from '../../engine/src/types.js'
import * as L from '../src/boardLayout.js'
import { OfficesLayer } from '../src/components/table/layers/OfficesLayer.js'
import { BANNER_H, BOX_OF, COIN_PITCH, COIN_SIZE, NUM_SIZE, boxCardRect, coinPile, holderSize, holderSpot, officePlan, treasuryNumeral, type Item } from '../src/components/table/layers/offices_geom.js'
import { assignFamilies } from '../src/lib/families.js'
import { familyColor } from '../src/lib/familyColors.js'
import { setManifest } from '../src/lib/assets.js'
import { loadState } from '../src/session.js'

const dir = join(import.meta.dirname, '../fixtures')
const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json') && f !== 'index.json') : []
const mp = join(import.meta.dirname, '../assets/manifest.json')
if (existsSync(mp)) setManifest(JSON.parse(readFileSync(mp, 'utf8')))
const load = (f: string): GameState => {
  const d = JSON.parse(readFileSync(join(dir, f), 'utf8')) as { state: GameState; config: GameConfig }
  loadState(d.state, d.config)
  return d.state
}
const of = <T extends Item['t']>(items: Item[], t: T) => items.filter((i): i is Extract<Item, { t: T }> => i.t === t)
const TREASURY_OFFICES: OfficeId[] = ['director_of_trade', 'governor_general', 'manager_of_shipping', 'president_bombay', 'president_madras', 'president_bengal']
const HOLD_OFFICES: OfficeId[] = ['chairman', 'director_of_trade', 'governor_general', 'manager_of_shipping', 'military_affairs', 'president_bombay', 'president_madras', 'president_bengal']

describe('holders: the family piece covers the card\'s medallion, ringed in the family colour', () => {
  it('the holder is taller than the header strip and the strip height is the printed one', () => {
    expect(BANNER_H).toBe(30)
    for (const box of Object.keys(L.offices) as L.OfficeBoxId[]) {
      if (box === 'chairman') continue
      const r = boxCardRect(box)
      expect(r.h).toBeLessThanOrEqual(BANNER_H)
      expect(L.rectInRect(r, L.offices[box].card, 0.5), box).toBe(true)
      // the holder covers the office's roundel on the red ribbon (owner, round 12)
      expect(holderSpot(box), box).toEqual(L.offices[box].ribbon)
    }
  })
  for (const f of files.filter((x) => /^(ops_|pres_|hiring_|family_|parl_vote)/.test(x))) {
    it(`holders and rings in ${f}`, () => {
      const s = load(f)
      const items = officePlan(s)
      const fam = assignFamilies(s)
      for (const o of HOLD_OFFICES) {
        const st = s.offices[o]
        if (!st.inPlay) continue
        const holder = of(items, 'family').find((i) => i.key.startsWith(`h-${o}-`))
        const face = o === 'chairman' ? of(items, 'tile').find((t) => t.office === 'chairman') : of(items, 'card').find((c) => c.office === o && !c.back)
        if (st.holder === null) {
          expect(holder, `${o} vacant: no piece`).toBeUndefined()
          expect(face?.ring, `${o} vacant: no ring`).toBeUndefined()
        } else {
          expect(holder, `${o} holder piece`).toBeTruthy()
          expect(holder!.size, `${o} holder size: just covers the medallion (owner, round 11)`).toBe(holderSize(BOX_OF[o]!))
          expect(holder!.size).toBeGreaterThanOrEqual(30)
          expect(holder!.family).toBe(fam[st.holder]!.id)
          expect(face?.ring, `${o} ring colour`).toBe(familyColor(fam[st.holder]!.id).bg)
        }
      }
      for (const r of ['punjab', 'delhi', 'bengal', 'maratha', 'bombay', 'hyderabad', 'mysore', 'madras'] as const) {
        const o = `governor_${r}` as OfficeId
        if (!s.offices[o]?.inPlay || s.offices[o].holder === null) continue
        const holder = of(items, 'family').find((i) => i.key.startsWith(`h-${o}-`))
        expect(holder!.size, `${o} holder size`).toBeGreaterThanOrEqual(30)
        expect(of(items, 'card').find((c) => c.office === o)?.ring).toBe(familyColor(fam[s.offices[o].holder!]!.id).bg)
      }
      const cn = s.offices.superintendent_china
      if (cn.inPlay && cn.holder !== null) {
        expect(of(items, 'family').find((i) => i.key.startsWith('h-superintendent_china-'))!.size).toBeGreaterThanOrEqual(20) // covers the small medallion on the overlay's red band (owner, round 11)
        expect(of(items, 'tile').find((t) => t.office === 'superintendent_china')!.ring).toBe(familyColor(fam[cn.holder]!.id).bg)
      }
    })
  }
})

describe('treasuries: separated stacks of real coins and a printed £N', () => {
  it('stacks are at least a coin apart, coins are big, the numeral is Ink of about 14 px at fit zoom', () => {
    expect(NUM_SIZE * 0.465).toBeGreaterThanOrEqual(13) // fit scale of the 1500 px window is 0.465 px per board point
    expect(NUM_SIZE * 0.465).toBeLessThanOrEqual(15)
    expect(COIN_PITCH).toBeGreaterThan(COIN_SIZE[10]!)
    expect(COIN_SIZE[1]! * 0.465).toBeGreaterThan(11)
    const spot = L.offices.president_madras.treasury!.spot
    for (const n of [1, 2, 3, 7, 8, 12, 13, 17, 18, 19, 29, 43]) {
      const pile = coinPile(spot, n, 't-', 'x')
      const cols = [...new Set(of(pile, 'coin').map((c) => c.p[0]))].sort((a, b) => a - b)
      for (let i = 1; i < cols.length; i++) expect(cols[i]! - cols[i - 1]!, `£${n}: stacks apart`).toBeGreaterThanOrEqual(COIN_PITCH - 5)
      const total = of(pile, 'coin').reduce((t, c) => t + c.value, 0)
      if (!of(pile, 'ink').length) expect(total).toBe(n)
    }
  })
  it('£0 shows an empty box and £0, £N shows the number only', () => {
    const spot: [number, number] = [100, 100]
    const z = treasuryNumeral(spot, 0, 'a-', 'Test office')
    expect(of(z, 'ink')[0]!.text).toBe('£0')
    expect(of(z, 'tbox').length).toBe(1)
    const five = treasuryNumeral(spot, 5, 'a-', 'Test office')
    expect(of(five, 'ink')[0]!.text).toBe('£5')
    expect(of(five, 'tbox').length).toBe(0)
    expect(of(five, 'ink')[0]!.size).toBe(NUM_SIZE)
  })
  for (const f of files.filter((x) => /^(ops_|pres_|econ_|firms_)/.test(x))) {
    it(`every treasury prints its £ in ${f}`, () => {
      const s = load(f)
      const items = officePlan(s)
      for (const o of TREASURY_OFFICES) {
        const st = s.offices[o]
        if (!st.inPlay) continue
        const num = of(items, 'ink').filter((i) => i.key === `t-${o}-num`)
        expect(num.length, o).toBe(1)
        expect(num[0]!.text).toBe(`£${st.treasury}`)
        expect(of(items, 'tbox').some((t) => t.key === `t-${o}-empty`)).toBe(st.treasury === 0)
        const spot = L.offices[BOX_OF[o]!].treasury!.spot
        // the numeral lies under the coins, on the box, never on the holder piece
        expect(num[0]!.p[0]).toBe(spot[0])
        const holder = of(items, 'family').find((i) => i.key.startsWith(`h-${o}-`))
        if (holder) expect(Math.hypot(holder.p[0] - num[0]!.p[0], holder.p[1] - num[0]!.p[1])).toBeGreaterThan(holder.size / 2 + 10)
      }
      const html = renderToString(<OfficesLayer />)
      for (const o of TREASURY_OFFICES) if (s.offices[o].inPlay) expect(html).toContain(`£${s.offices[o].treasury}</div>`)
      // the China office prints its ships
      const cn = s.offices.superintendent_china
      if (cn.inPlay) expect(html).toContain(`×${cn.ships}</div>`)
    })
  }
})
