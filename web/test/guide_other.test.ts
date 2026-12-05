// g_other guide entries: every kind of the group has exactly one entry, texts are non-empty, free of raw ids / engine jargon,
// and focus anchors exist on the board layout. Runs over every sampled fixture and over real games (incl. firms and Crown).
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { apply, isOver, legalActions, newGame } from '../../engine/src/engine.js'
import type { GameState } from '../../engine/src/types.js'
import { allAnchors } from '../src/boardLayout.js'
import { ALT_ENTRIES, ENTRIES as OWN } from '../src/lib/guide/g_other.js'

const ENTRIES = [...OWN, ...ALT_ENTRIES]

const byKind = new Map<string, (typeof ENTRIES)[number]>()
for (const e of ENTRIES) for (const k of e.kinds) {
  if (byKind.has(k)) throw new Error(`kind ${k} covered twice in g_other`)
  byKind.set(k, e)
}
const names = new Set(allAnchors().map((a) => a.name))
const anchorOk = (n: string): boolean => names.has(n) || [...names].some((a) => a.startsWith(`${n}.`))

const RAW = /\b(undefined|NaN|\[object|null)\b|\b[a-z]+_[a-z_0-9]+\b/
function check(s: GameState, kind: string, seen: Set<string>): void {
  const e = byKind.get(kind)
  if (!e) return
  const p = s.pending!
  const t = e.text(s, p)
  for (const f of ['who', 'what', 'why'] as const) {
    expect(t[f].length, `${kind}.${f}`).toBeGreaterThan(10)
    expect(t[f], `${kind}.${f}: ${t[f]}`).not.toMatch(RAW)
  }
  if (t.tip) expect(t.tip, `${kind}.tip`).not.toMatch(RAW)
  expect(t.next, `${kind}.next`).toBeTruthy()
  for (const a of e.focus?.(s, p) ?? []) expect(anchorOk(a), `${kind} focus ${a}`).toBe(true)
  seen.add(kind)
}

describe('g_other guide', () => {
  it('fixtures', () => {
    const dir = join(import.meta.dirname, '../fixtures')
    const seen = new Set<string>()
    for (const f of existsSync(dir) ? readdirSync(dir).filter((x) => x.endsWith('.json') && x !== 'index.json') : []) {
      const d = JSON.parse(readFileSync(join(dir, f), 'utf8')) as { kind: string; state: GameState }
      if (!d.state.pending || !byKind.has(d.state.pending.kind)) continue
      check(d.state, d.state.pending.kind, seen)
    }
    console.log('fixture kinds checked:', [...seen].sort().join(' '))
  })
  it('real games', () => {
    const seen = new Set<string>()
    let r = 7
    const rnd = () => ((r = (Math.imul(r, 1664525) + 1013904223) >>> 0) / 4294967296)
    for (let seed = 1; seed < 26; seed++) {
      const crown = seed % 5 === 0
      let s = newGame({ scenario: (['1813', '1758', '1710', 'long_1710'] as const)[seed % 4], players: crown ? 2 + (seed % 2) : 3 + (seed % 4), seed, ...(crown ? { crown: true } : {}) } as never)
      for (let i = 0; i < 4000 && !isOver(s); i++) {
        const o = legalActions(s)
        if (s.pending && byKind.has(s.pending.kind) && !(seen.has(s.pending.kind) && rnd() < 0.9)) check(s, s.pending.kind, seen)
        s = apply(s, o[Math.floor(rnd() * o.length)]!).state
      }
    }
    console.log('game kinds checked:', [...seen].sort().join(' '))
    expect(seen.size).toBeGreaterThan(6)
  })
})
