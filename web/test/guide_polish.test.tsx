// Guide polish: the first-use glossary (markup, automatic marking, once per card), the London Season shown as skipped on a scenario's first turn,
// Brief / Full defaults for returning players and first games, the turn preview, and the "Explain this" panel.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderToString } from 'preact-render-to-string'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import '../../engine/src/engine.js'
import { SCENARIOS } from '../../engine/src/data/index.js'
import type { GameConfig, GameState } from '../../engine/src/types.js'
import { Guide } from '../src/components/Guide.js'
import { GlossText } from '../src/components/GuideTerm.js'
import { setManifest } from '../src/lib/assets.js'
import { GLOSSARY, glossify, stripMarkup, termById } from '../src/lib/guide/glossary.js'
import { ALL_ENTRIES, effectiveLevel, guideFor, guidePrefs, noteGuideGame, roadmap, setGuidePrefs } from '../src/lib/guide/index.js'
import { turnPreview } from '../src/lib/guide/preview.js'
import { loadState, session } from '../src/session.js'

const root = join(import.meta.dirname, '..')
const mp = join(root, 'assets/manifest.json')
if (existsSync(mp)) setManifest(JSON.parse(readFileSync(mp, 'utf8')))
const load = (f: string) => JSON.parse(readFileSync(join(root, 'fixtures', f), 'utf8')) as { kind: string; state: GameState; config: GameConfig }

/** A localStorage that can be dropped in for the node test environment. */
function fakeStorage(): Storage {
  const m = new Map<string, string>()
  return {
    getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k),
    clear: () => m.clear(), key: (i: number) => [...m.keys()][i] ?? null, get length() { return m.size },
  }
}

describe('glossary', () => {
  it('every definition is one or two plain sentences, with no emoji and no raw ids', () => {
    expect(GLOSSARY.length).toBeGreaterThanOrEqual(17)
    for (const t of GLOSSARY) {
      expect(t.title, t.id).toBeTruthy()
      const sentences = t.def.split(/(?<=[.!?])\s+/)
      expect(sentences.length, `${t.id}: ${t.def}`).toBeLessThanOrEqual(2)
      expect(t.def, t.id).not.toMatch(/\p{Extended_Pictographic}|_/u)
      expect(t.def.length, t.id).toBeGreaterThan(40)
    }
  })
  it('covers the terms the card needs', () => {
    for (const w of ['Presidency', 'Standing', 'Balance', 'Debt', 'writers', 'Power', 'Opposition Leader', 'Chairman', 'Prime Minister', 'Company share', 'dividends', 'fatigue', 'unrest', 'order', 'Closed/Filled', 'tower', 'flag'])
      expect(termById(w), w).toBeTruthy()
  })
  it('art keys used by the glossary exist in the manifest', () => {
    const m = JSON.parse(readFileSync(mp, 'utf8')) as Record<string, unknown>
    for (const t of GLOSSARY) if (t.icon && 'art' in t.icon) expect(m[t.icon.art], `${t.id}: ${t.icon.art}`).toBeTruthy()
  })
  it('explicit markup wins and takes an optional display text', () => {
    const segs = glossify('Watch the {{term:Standing}} and the {{term:Balance|Company pot}} now.')
    expect(segs.filter((x) => x.t === 'term').map((x) => (x.t === 'term' ? `${x.id}:${x.label}` : ''))).toEqual(['standing:Standing', 'balance:Company pot'])
    expect(stripMarkup('Watch the {{term:Standing}} and the {{term:Balance|Company pot}} now.')).toBe('Watch the Standing and the Company pot now.')
  })
  it('plain spellings are found, only the first of each term, and the text round-trips', () => {
    const text = 'The Chairman lowers the Standing. A Chairman who lets Standing fall loses Company shares, and the Prime Minister pays dividends from the Balance.'
    const segs = glossify(text)
    expect(segs.map((x) => (x.t === 'text' ? x.text : x.label)).join('')).toBe(text)
    const ids = segs.filter((x) => x.t === 'term').map((x) => (x as { id: string }).id)
    expect(ids).toEqual(['chairman', 'standing', 'share', 'pm', 'dividend', 'balance'])
    expect(new Set(ids).size).toBe(ids.length)
  })
  it('a shared "seen" set glosses each term once per card', () => {
    const seen = new Set<string>()
    const a = glossify('The Chairman acts.', seen)
    const b = glossify('The Chairman acts again.', seen)
    expect(a.some((x) => x.t === 'term')).toBe(true)
    expect(b.every((x) => x.t === 'text')).toBe(true)
  })
  it('ordinary words are left alone', () => {
    const segs = glossify('In order to win, keep your balance, and stay in clockwise order with a flag-bearer out of power.')
    expect(segs.filter((x) => x.t === 'term').map((x) => (x as { id: string }).id)).toEqual(['flag'])
  })
  it('order, closed and filled orders are glossed from their phrases', () => {
    const ids = (t: string) => glossify(t).filter((x) => x.t === 'term').map((x) => (x as { id: string }).id)
    expect(ids('reopen one closed order')).toEqual(['closed'])
    expect(ids('place a writer on an open order')).toEqual(['writer', 'order'])
    expect(ids('The {{term:Order|orders}} of Madras')).toEqual(['order'])
  })
  it('unknown markup degrades to its text', () => {
    const segs = glossify('A {{term:Nonsense}} here.')
    expect(segs.every((x) => x.t === 'text')).toBe(true)
    expect(stripMarkup('A {{term:Nonsense}} here.')).toBe('A Nonsense here.')
  })
  it('real guide texts: glossing never loses a character and never fails', () => {
    for (const e of ALL_ENTRIES) {
      expect(e.kinds.length).toBeGreaterThan(0)
    }
    const s = load('ops_chairman_action-3.json').state
    const g = guideFor(s, s.players.map(() => 'human'))
    for (const k of ['what', 'why', 'tip', 'next'] as const) {
      const text = g.text![k]
      if (!text) continue
      expect(glossify(text).map((x) => (x.t === 'text' ? x.text : x.label)).join('')).toBe(stripMarkup(text))
    }
  })
  it('<GlossText> renders dotted terms with a tooltip definition', () => {
    const html = renderToString(<GlossText text="The Chairman fills a closed order." seen={new Set()} />)
    expect(html).toContain('gd-term')
    expect(html).toContain('role="tooltip"')
    expect(html).toContain('The head of the Company')
    expect(html).toContain('aria-describedby')
  })
})

describe('roadmap: skipped London Season', () => {
  it('shows London as skipped, not done, on a scenario\'s first turn', () => {
    const s = load('ops_chairman_action-1.json').state
    expect(s.turn).toBe(SCENARIOS[s.config.scenario].startTurn)
    const road = roadmap(s)
    expect(road[0]!.id).toBe('london')
    expect(road[0]!.state).toBe('skipped')
    expect(road.filter((r) => r.state === 'done').map((r) => r.id)).toEqual(['family', 'hiring'])
  })
  it('later turns keep it done', () => {
    const s = load('ops_chairman_action-3.json').state
    expect(s.turn).toBeGreaterThan(SCENARIOS[s.config.scenario].startTurn)
    expect(roadmap(s)[0]!.state).toBe('done')
  })
  it('during London itself it is "now"', () => {
    const s = load('london_retire-1.json').state
    expect(roadmap(s)[0]!.state).toBe('now')
  })
  it('a special session on the first turn is not marked skipped', () => {
    const s = load('parl_special_call-1.json').state
    expect(s.phase).toBe('special_session')
    expect(roadmap(s)[0]!.state).toBe('now')
  })
  it('the card marks it for screen readers and styling', () => {
    const d = load('ops_chairman_action-1.json')
    loadState(d.state, d.config)
    setGuidePrefs({ on: true, collapsed: false, level: 'full' })
    const html = renderToString(<Guide />)
    expect(html).toContain('gd-ph skipped')
    expect(html).toContain('skipped this turn')
  })
})

describe('Brief / Full defaults', () => {
  beforeEach(() => vi.stubGlobal('localStorage', fakeStorage()))
  afterEach(() => vi.unstubAllGlobals())
  it('nothing chosen: Brief for everybody, a first game included (flow_friction.md); an explicit choice wins', () => {
    expect(effectiveLevel({ on: true, collapsed: false, level: 'auto' }, false)).toBe('brief')
    expect(effectiveLevel({ on: true, collapsed: false, level: 'auto' }, true)).toBe('brief')
    expect(effectiveLevel({ on: true, collapsed: false, level: 'full' }, true)).toBe('full')
    expect(effectiveLevel({ on: true, collapsed: false, level: 'brief' }, false)).toBe('brief')
  })
  it('a game counts as "earlier" only once another game was seen', () => {
    expect(noteGuideGame('seed-1')).toBe(false)
    expect(noteGuideGame('seed-1')).toBe(false) // reloading the same game is still a first game
    expect(noteGuideGame('seed-2')).toBe(true)
    expect(noteGuideGame('seed-1')).toBe(true)
  })
  it('works without storage', () => {
    vi.stubGlobal('localStorage', { getItem() { throw new Error('blocked') }, setItem() { throw new Error('blocked') } })
    expect(noteGuideGame('x')).toBe(false)
  })
  it('the default card for a first game is Brief too: one line and a More button; More opens the full step with Why / Tip / Next folded away', () => {
    guidePrefs.set({ on: true, collapsed: false, level: 'auto' })
    const d = load('ops_chairman_action-3.json')
    loadState(d.state, d.config)
    session.set({ setup: { ...(session.get().setup ?? ({} as never)), seed: 424242 } as never })
    const html = renderToString(<Guide />)
    expect(html).toContain('data-guide-level="brief"')
    expect(html).toContain('gd-brief')
    expect(html).toContain('>More<')
    expect(html).not.toContain('gd-tabs')
    // the full level (More / the Level switch) keeps the glossed first step and the folded Why / Tip / Next
    guidePrefs.set({ on: true, collapsed: false, level: 'full' })
    const full = renderToString(<Guide />)
    expect(full).toContain('data-guide-level="full"')
    expect(full).toContain('gd-what')
    expect(full).toContain('gd-tabs')
    expect(full).toContain('Why, tip, next')
    expect(full).not.toContain('gd-why')
    expect(full).toContain('gd-term')
  })
  it('the card for a returning player is Brief: one line and a More button', () => {
    noteGuideGame('earlier-game')
    session.set({ setup: { ...(session.get().setup ?? ({} as never)), seed: 515151 } as never })
    guidePrefs.set({ on: true, collapsed: false, level: 'auto' })
    const html = renderToString(<Guide />)
    expect(html).toContain('data-guide-level="brief"')
    expect(html).toContain('gd-brief')
    expect(html).toContain('>More<')
    expect(html).not.toContain('gd-tabs')
  })
  it('an explicit choice is saved and survives a reload; the old default of Full does not count as a choice', async () => {
    setGuidePrefs({ level: 'brief' })
    expect(JSON.parse(localStorage.getItem('jc2e.guide.v1')!).levelChosen).toBe(true)
    localStorage.setItem('jc2e.guide.v1', JSON.stringify({ on: true, collapsed: false, level: 'full' }))
    // loadPrefs runs at import time; a fresh module instance shows the stored shape is read as "nothing chosen"
    vi.resetModules()
    const fresh = await import('../src/lib/guide/index.js')
    expect(fresh.guidePrefs.get().level).toBe('auto')
  })
})

describe('turn preview and Explain this', () => {
  it('lists the phases in order with who acts, using the Chairman and Prime Minister names', () => {
    const s = load('ops_chairman_action-3.json').state
    const items = turnPreview(s)
    expect(items.map((i) => i.id)).toEqual(roadmap(s).map((r) => r.id))
    const chair = s.players[s.offices.chairman.holder ?? s.chairman!]!.name
    const pm = s.players[s.parliament.pm]!.name
    expect(items.find((i) => i.id === 'family')!.who).toContain(chair)
    expect(items.find((i) => i.id === 'hiring')!.who).toContain(chair)
    expect(items.find((i) => i.id === 'operation')!.who).toContain(chair)
    expect(items.find((i) => i.id === 'revenue')!.who).toContain(chair)
    expect(items.find((i) => i.id === 'parliament')!.who).toContain(pm)
    for (const i of items) {
      expect(i.who, i.id).toBeTruthy()
      expect(i.who, i.id).not.toMatch(/\p{Extended_Pictographic}|undefined|null|_/u)
    }
    expect(items.find((i) => i.state === 'now')!.id).toBe('operation')
  })
  it('first turn: London is skipped in the preview too', () => {
    const items = turnPreview(load('ops_chairman_action-1.json').state)
    expect(items[0]!.state).toBe('skipped')
    expect(items[0]!.who).toMatch(/Skipped/)
  })
  it('the card has a This turn button; Explain this appears only when a last move is given', () => {
    const d = load('ops_chairman_action-3.json')
    loadState(d.state, d.config)
    setGuidePrefs({ on: true, collapsed: false, level: 'full' })
    let html = renderToString(<Guide />)
    expect(html).toContain('This turn')
    expect(html).toContain('This phase')
    expect(html).not.toContain('Explain this')
    html = renderToString(<Guide lastMove="Hastings (bot) opened a closed order in Madras." />)
    expect(html).toContain('Explain this')
  })
})
