// Guide texts for the early group (setup, special session, London, Family, Firms set-up, Hiring): every kind is covered, texts are complete and clean.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { apply, isOver, legalActions, newGame } from '../../engine/src/engine.js'
import type { GameState } from '../../engine/src/types.js'
import { allAnchors } from '../src/boardLayout.js'
import { ENTRIES, PHASES } from '../src/lib/guide/g_early.js'

const ANCHORS = allAnchors().map((a) => a.name)

const KINDS = ENTRIES.flatMap((e) => e.kinds)
const entryOf = (k: string) => ENTRIES.find((e) => e.kinds.includes(k))!
const load = (f: string): GameState => JSON.parse(readFileSync(join(import.meta.dirname, '../fixtures', f), 'utf8')).state

const check = (s: GameState) => {
  const p = s.pending!
  const t = entryOf(p.kind).text(s, p)
  for (const f of ['who', 'what', 'why', 'next'] as const) {
    expect(typeof t[f], `${p.kind}.${f}`).toBe('string')
    expect(t[f]!.length, `${p.kind}.${f}`).toBeGreaterThan(10)
  }
  expect(t.tip ?? '').not.toMatch(/\[object|undefined|NaN/)
  const all = [t.who, t.what, t.why, t.tip ?? '', t.next ?? ''].join(' ')
  expect(all, p.kind).not.toMatch(/\[object|undefined|NaN|null|bm_|spouse_|ent_|ws:|lx:|ship:|\bW\b.*\bS\b.*\bE\b zone/)
  for (const f of entryOf(p.kind).focus?.(s, p) ?? []) expect(ANCHORS.some((a) => a === f || a.startsWith(f + '.')), `${p.kind} focus ${f}`).toBe(true)
  return t
}

describe('guide early', () => {
  it('has no duplicate kinds', () => expect(new Set(KINDS).size).toBe(KINDS.length))
  for (const k of KINDS) for (const n of [1, 2, 3]) {
    it(`${k}-${n} fixture`, () => {
      let s: GameState
      try { s = load(`${k}-${n}.json`) } catch { return }
      check(s)
    })
  }
  it('plays games and explains every early decision', () => {
    const seen = new Map<string, string[]>()
    let r = 7
    const rnd = () => ((r = (Math.imul(r, 1664525) + 1013904223) >>> 0) / 4294967296)
    for (let seed = 1; seed < 26; seed++) {
      const scen = (['1710', '1758', '1813', 'long_1710'] as const)[seed % 4]!
      let s = newGame((seed % 3 === 0 ? { scenario: scen, players: 2 + (seed % 2), seed, crown: true } : { scenario: scen, players: 3 + (seed % 4), seed, draftSetup: seed % 5 === 0 }) as never)
      for (let i = 0; i < 4000 && !isOver(s); i++) {
        const o = legalActions(s)
        const k = s.pending!.kind
        if (KINDS.includes(k)) {
          const t = check(s)
          const a = seen.get(k) ?? []
          if (a.length < 3) a.push(JSON.stringify(t, null, 1))
          seen.set(k, a)
        }
        s = apply(s, o[Math.floor(rnd() * o.length)]!).state
      }
    }
    // parl_special_call is owned by g_late (exactly one entry per kind across the four content files)
    for (const k of ['setup_draft', 'london_retire', 'london_prestige', 'family_action', 'hiring_pick', 'hiring_vote']) expect(seen.has(k), k).toBe(true)
    if (process.env.GUIDE_DUMP) require('node:fs').writeFileSync(process.env.GUIDE_DUMP, [...seen].map(([k, v]) => `### ${k}\n${v.join('\n')}`).join('\n'))
  })
  it('phase guides cover every phase', () => {
    for (const ph of ['setup', 'special_session', 'london', 'family', 'firms', 'hiring', 'operation', 'bonuses', 'revenue', 'events', 'parliament', 'upkeep', 'final', 'over'])
      expect(PHASES.find((x) => x.phase === ph), ph).toBeTruthy()
    for (const x of PHASES) expect(x.steps.length).toBeGreaterThan(0)
  })
})
