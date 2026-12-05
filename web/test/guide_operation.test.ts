// Guide texts for the Company Operation phase (src/lib/guide/g_operation.ts): every fixture of the group yields complete, jargon-free text and valid board anchors.
import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { allAnchors } from '../src/boardLayout.js'
import { ENTRIES } from '../src/lib/guide/g_operation.js'

const KINDS = [
  'ops_chairman_action', 'ops_chairman_consent', 'ops_china_action', 'ops_director_action', 'ops_director_envoy', 'ops_director_transfer',
  'ops_gg_action', 'ops_gg_choice', 'ops_military_assign', 'ops_military_commander', 'ops_military_transfer', 'ops_shipping_action',
  'pres_admin', 'pres_admin_choose', 'pres_alliance', 'pres_alliance_consent', 'pres_deploy', 'pres_deploy_pieces', 'pres_next',
  'pres_trade_place', 'pres_trade_regions', 'pres_trade_spend', 'pres_trade_tie',
]
const names = allAnchors().map((a) => a.name)
const anchorOk = (n: string) => names.some((a) => a === n || a.startsWith(n + '.'))

describe('operation guide', () => {
  it('covers every operation decision kind exactly once', () => {
    for (const k of KINDS) expect(ENTRIES.filter((e) => e.kinds.includes(k)).length, k).toBe(1)
    const all = ENTRIES.flatMap((e) => e.kinds)
    expect(new Set(all).size).toBe(all.length)
  })

  const files = readdirSync('fixtures').filter((f) => /^(ops_|pres_)/.test(f))
  it('has fixtures to test against', () => expect(files.length).toBeGreaterThan(20))
  for (const f of files) {
    it(`writes complete text for ${f}`, () => {
      const fx = JSON.parse(readFileSync(`fixtures/${f}`, 'utf8'))
      const s = fx.state
      const p = s.pending
      const e = ENTRIES.find((x) => x.kinds.includes(p.kind))!
      expect(e, p.kind).toBeTruthy()
      const t = e.text(s, p)
      for (const k of ['who', 'what', 'why', 'tip', 'next'] as const) {
        const v = t[k]!
        expect(v, k).toBeTruthy()
        expect(v, k).not.toMatch(/undefined|NaN|\[object|null\b/)
        expect(v, k).not.toMatch(/\b[a-z]+_[a-z0-9_]+\b/) // raw engine ids
        expect(v, k).not.toMatch(/\p{Extended_Pictographic}/u)
        expect(v, k).not.toMatch(/ {2,}| \.|\.\./)
      }
      for (const a of e.focus?.(s, p) ?? []) expect(anchorOk(a), a).toBe(true)
    })
  }
})
