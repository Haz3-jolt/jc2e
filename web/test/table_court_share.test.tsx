// table_court_share: the Company share victory point token in the Court (rules p35: "placing (or flipping) the Company share victory point token in the Court", at most +/-3).
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderToString } from 'preact-render-to-string'
import { describe, expect, it } from 'vitest'
import type { GameConfig, GameState } from '../../engine/src/types.js'
import * as L from '../src/boardLayout.js'
import { CourtLayer } from '../src/components/table/layers/CourtLayer.js'
import { SHARE_VP, shareVp } from '../src/components/table/layers/court_plan.js'
import { setManifest } from '../src/lib/assets.js'
import { loadState } from '../src/session.js'

const mp = join(import.meta.dirname, '../assets/manifest.json')
if (existsSync(mp)) setManifest(JSON.parse(readFileSync(mp, 'utf8')))
const fx = JSON.parse(readFileSync(join(import.meta.dirname, '../fixtures/pres_admin-1.json'), 'utf8')) as { state: GameState; config: GameConfig }
const make = (value: number, failed = false): GameState => { const s = structuredClone(fx.state); s.company.shareValue = value; s.companyFailed = failed; return s }

describe('Company share worth token', () => {
  it('1 = the printed -1 / 1 ovals only; 2 = the +2/-2 front; 3 = flipped to the +3/-3 back', () => {
    expect(shareVp(make(1)).art).toBeNull()
    expect(shareVp(make(2)).art).toBe('tokens/company_share_vp_front')
    expect(shareVp(make(3)).art).toBe('tokens/company_share_vp_back')
    expect(shareVp(make(7)).value).toBe(3) // never more than +/-3
  })
  it('prints +N VP, or -N VP once the Company has failed, and the hover says the rule', () => {
    expect(shareVp(make(1)).text).toBe('+1 VP')
    expect(shareVp(make(3)).text).toBe('+3 VP')
    expect(shareVp(make(2, true)).text).toBe('-2 VP')
    expect(shareVp(make(2)).title).toMatch(/survives/)
    expect(shareVp(make(2)).title).toMatch(/fails/)
  })
  it('lies on the Court of Directors box, over the printed ovals, clear of the share slots and the Chairman tile', () => {
    expect(L.ptInRect(SHARE_VP.at, L.court.lower)).toBe(true)
    expect(L.ptInRect(SHARE_VP.ink, L.court.lower)).toBe(true)
    // the token (long side 56, short 46, turned) and the number lie above the first row of Court slots
    const slotTop = L.court.slots[0]![1] - 19
    expect(SHARE_VP.at[1] + SHARE_VP.w / 2 + 6).toBeLessThanOrEqual(slotTop + 12)
    expect(SHARE_VP.ink[1] + SHARE_VP.size / 2).toBeLessThanOrEqual(slotTop)
  })
  for (const [v, failed] of [[1, false], [2, false], [3, false], [2, true], [3, true]] as const) {
    it(`renders worth ${v}${failed ? ' (failed)' : ''}`, () => {
      const s = make(v, failed)
      loadState(s, fx.config)
      const html = renderToString(<CourtLayer />)
      const front = html.includes('company_share_vp_front.webp')
      const back = html.includes('company_share_vp_back.webp')
      expect(front).toBe(v === 2)
      expect(back).toBe(v === 3)
      expect(html).toContain(`${failed ? '-' : '+'}${v} VP`)
    })
  }
})
