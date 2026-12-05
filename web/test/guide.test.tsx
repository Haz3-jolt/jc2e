// The Guide: every pending kind of the engine resolves to text (exactly one entry across the four content files), every sampled fixture yields
// complete jargon-free text, the roadmap follows the phase, preferences degrade without localStorage, and the card renders.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderToString } from 'preact-render-to-string'
import { describe, expect, it } from 'vitest'
import '../../engine/src/engine.js'
import { MODULES } from '../../engine/src/phases/index.js'
import { OP_UNITS } from '../../engine/src/ops/index.js'
import type { GameConfig, GameState } from '../../engine/src/types.js'
import { allAnchors } from '../src/boardLayout.js'
import { Guide, firstSentence } from '../src/components/Guide.js'
import { setManifest } from '../src/lib/assets.js'
import { ENTRIES as EARLY, PHASES } from '../src/lib/guide/g_early.js'
import { ENTRIES as LATE } from '../src/lib/guide/g_late.js'
import { ENTRIES as OPERATION } from '../src/lib/guide/g_operation.js'
import { ENTRIES as OTHER } from '../src/lib/guide/g_other.js'
import { ALL_ENTRIES, entryFor, fallbackText, guideFor, guidePrefs, operationRoad, phaseGuide, roadmap, setGuidePrefs } from '../src/lib/guide/index.js'
import { loadState, session } from '../src/session.js'

const root = join(import.meta.dirname, '..')
const dir = join(root, 'fixtures')
const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json') && f !== 'index.json') : []
const mp = join(root, 'assets/manifest.json')
if (existsSync(mp)) setManifest(JSON.parse(readFileSync(mp, 'utf8')))
const load = (f: string) => JSON.parse(readFileSync(join(dir, f), 'utf8')) as { kind: string; state: GameState; config: GameConfig }

/** Every pending kind the engine can raise: the handler tables of the phase modules, the operation units and the Crown framework. */
function engineKinds(): string[] {
  const k = new Set<string>()
  for (const m of MODULES) for (const x of Object.keys(m.handlers)) k.add(x)
  for (const u of Object.values(OP_UNITS)) for (const x of Object.keys(u.handlers)) k.add(x)
  return [...k].sort()
}
const names = new Set(allAnchors().map((a) => a.name))
const anchorOk = (n: string) => names.has(n) || [...names].some((a) => a.startsWith(`${n}.`))
const RAW = /\b(undefined|NaN|null)\b|\[object|\b[a-z]+_[a-z0-9_]+\b/

describe('guide coverage', () => {
  const kinds = engineKinds()
  it('finds the engine kinds', () => expect(kinds.length).toBeGreaterThan(55))
  it('every engine pending kind has a guide entry', () => {
    const missing = kinds.filter((k) => !entryFor(k))
    expect(missing).toEqual([])
  })
  it('every kind is covered by exactly one entry across the four content files', () => {
    const lists = { early: EARLY, operation: OPERATION, late: LATE, other: OTHER }
    const owners = new Map<string, string[]>()
    for (const [name, list] of Object.entries(lists)) for (const e of list) for (const k of e.kinds) owners.set(k, [...(owners.get(k) ?? []), name])
    const dup = [...owners].filter(([, o]) => o.length > 1).map(([k, o]) => `${k}: ${o.join('+')}`)
    expect(dup, 'kinds claimed by more than one content file').toEqual([])
    expect(kinds.filter((k) => !owners.has(k))).toEqual([])
  })
  it('no entry names a kind the engine does not have', () => {
    const known = new Set(kinds)
    const stray = ALL_ENTRIES.flatMap((e) => e.kinds).filter((k) => !known.has(k))
    expect(stray).toEqual([])
  })
})

describe('guide for every sampled fixture', () => {
  it('has fixtures', () => expect(files.length).toBeGreaterThan(40))
  for (const f of files) {
    it(f, () => {
      const d = load(f)
      const s = d.state
      const kinds = s.players.map((p) => (p.isCrown ? 'crown' : 'human'))
      const g = guideFor(s, kinds)
      expect(g.kind).toBe(s.pending!.kind)
      expect(g.text, 'text').toBeTruthy()
      expect(g.generic, `${g.kind} fell back to the engine prompt`).toBe(false)
      for (const k of ['who', 'what', 'why'] as const) {
        expect(g.text![k], k).toBeTruthy()
        expect(g.text![k], `${k}: ${g.text![k]}`).not.toMatch(RAW)
        expect(g.text![k], k).not.toMatch(/\p{Extended_Pictographic}/u)
      }
      if (g.text!.tip) expect(g.text!.tip).not.toMatch(RAW)
      if (g.text!.next) expect(g.text!.next).not.toMatch(RAW)
      for (const a of g.focus) expect(anchorOk(a), `focus ${a}`).toBe(true)
      expect(g.phase.title).toBeTruthy()
    })
  }
})

describe('guide fallback and phases', () => {
  it('an unknown kind falls back to the engine prompt in plain words', () => {
    const s = load(files.find((x) => x.startsWith('ops_chairman_action'))!).state
    const p = { ...s.pending!, kind: 'made_up_kind', prompt: 'Player 0: choose among enlist_writer or seek_share.' }
    const t = fallbackText(s, p)
    expect(t.what).not.toMatch(/enlist_writer|seek_share/)
    expect(t.who).toBeTruthy()
    const g = guideFor({ ...s, pending: p }, ['human', 'human', 'human'])
    expect(g.generic).toBe(true)
  })
  it('every engine phase has a guide', () => {
    for (const ph of ['setup', 'special_session', 'london', 'family', 'firms', 'hiring', 'operation', 'bonuses', 'revenue', 'events', 'parliament', 'upkeep', 'final', 'over']) {
      expect(PHASES.some((p) => p.phase === ph), ph).toBe(true)
      expect(phaseGuide(ph).steps.length).toBeGreaterThan(0)
    }
    expect(phaseGuide('nonsense').title).toBeTruthy()
  })
  it('the roadmap lights the current phase, with Operation sub-steps', () => {
    const s = load('ops_chairman_action-3.json').state // turn 2: the London Season really happened
    const road = roadmap(s)
    expect(road.filter((r) => r.state === 'now').map((r) => r.id)).toEqual(['operation'])
    expect(road[0]!.state).toBe('done')
    expect(road.at(-1)!.state).toBe('next')
    expect(road.every((r) => r.badge.startsWith('board/phase_'))).toBe(true)
    const ops = operationRoad(s)
    expect(ops.filter((o) => o.state === 'now').length).toBe(1)
    expect(ops[0]!.label).toBe('Chairman')
    expect(operationRoad({ ...s, phase: 'family' })).toEqual([])
  })
  it('firms only appear once the Company is deregulated', () => {
    const s = load(files.find((x) => x.startsWith('ops_chairman_action'))!).state
    expect(roadmap({ ...s, company: { ...s.company, deregulated: false } }).some((r) => r.id === 'firms')).toBe(false)
    expect(roadmap({ ...s, company: { ...s.company, deregulated: true } }).some((r) => r.id === 'firms')).toBe(true)
  })
  it('firstSentence trims to one sentence', () => {
    expect(firstSentence('One thing. Another thing.')).toBe('One thing.')
    expect(firstSentence('No full stop')).toBe('No full stop')
  })
})

describe('guide card', () => {
  const ops = files.find((x) => x.startsWith('ops_chairman_action'))!
  const show = (f: string) => {
    const d = load(f)
    loadState(d.state, d.config)
    return renderToString(<Guide />)
  }
  it('renders who / what / why / next with the printed badges', () => {
    setGuidePrefs({ on: true, collapsed: false, level: 'full' })
    const html = show(ops)
    expect(html).toContain('class="guide')
    expect(html).toContain('gd-who')
    expect(html).toMatch(/aria-live="polite"/)
    expect(html).toContain('phase_chairman')
    expect(html).toMatch(/aria-current="step"/)
    expect(html).toContain('gd-what')
    expect(html).toContain('gd-tabs') // Why / Tip / Next are folded behind a button in Full
    expect(html).not.toContain('gd-why')
  })
  it('Brief is one line with a More button; collapsed keeps only the headline; off shows a switch', () => {
    setGuidePrefs({ on: true, collapsed: false, level: 'brief' })
    let html = show(ops)
    expect(html).toContain('gd-brief')
    expect(html).toContain('More')
    expect(html).not.toContain('gd-what')
    expect(html).not.toContain('gd-why')
    setGuidePrefs({ collapsed: true })
    html = show(ops)
    expect(html).toContain('gd-line')
    expect(html).not.toContain('gd-road')
    setGuidePrefs({ on: false })
    html = show(ops)
    expect(html).toContain('Turn on')
    setGuidePrefs({ on: true, collapsed: false, level: 'full' })
  })
  it('says a bot seat is deciding', () => {
    setGuidePrefs({ on: true, collapsed: false, level: 'full' })
    const d = load(ops)
    loadState(d.state, d.config)
    const who = d.state.pending!.player!
    const kinds = session.get().seatKinds.map((k, i) => (i === who ? 'bot' : k)) as ('human' | 'bot' | 'crown')[]
    session.set({ seatKinds: kinds })
    const html = renderToString(<Guide />)
    expect(html).toContain('(bot)')
    expect(html).toContain('is deciding')
    expect(html).toContain('is-bot')
  })
  it('renders every fixture without throwing', () => {
    for (const f of files) expect(() => show(f), f).not.toThrow()
  })
  it('preferences survive a missing localStorage', () => {
    expect(() => setGuidePrefs({ level: 'brief' })).not.toThrow()
    expect(guidePrefs.get().level).toBe('brief')
    setGuidePrefs({ level: 'full' })
  })
})
