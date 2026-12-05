// The table's HUD layout (task chrome_layout, NOTES/ux_layout.md): five zones with data-hud marks, ONE z-index scale, the playback group in the top bar, one family strip,
// the chat out of the dock, nothing floating over the board that does not need the player. Server-rendered structure + the stylesheets read as text + the pure audit geometry;
// the real-pixel audit (`__hudAudit()` in the browser) is how the notes' viewport table was checked.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderToString } from 'preact-render-to-string'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { GameConfig, GameState } from '../../engine/src/types.js'
import { paceUi, type PaceHold } from '../src/agents/pace.js'
import { Header } from '../src/components/Header.js'
import { PaceBar, PlaybackBar } from '../src/components/PaceBar.js'
import { Toasts } from '../src/components/Toasts.js'
import { MatChips } from '../src/components/table/MatDock.js'
import { MiniBar } from '../src/components/table/MiniBar.js'
import { SpectateDock } from '../src/components/table/SpectateDock.js'
import { TableShell } from '../src/components/table/TableShell.js'
import { NARROW_MAX, HANDLE_W, MINI_H, dock, panelWidth } from '../src/components/table/dock_state.js'
import { FRAME_ZONES, auditBoxes, type Box } from '../src/components/table/hud_audit.js'
import { hud, setChatOpen, shortcutApplies, toggleChat } from '../src/components/table/hud_state.js'
import { setManifest } from '../src/lib/assets.js'
import { loadState, session, startGame } from '../src/session.js'
import { ui } from '../src/ui.js'
import '../src/views/index.js'

const here = import.meta.dirname
const dir = join(here, '../fixtures')
const mp = join(here, '../assets/manifest.json')
if (existsSync(mp)) setManifest(JSON.parse(readFileSync(mp, 'utf8')))
const css = (f: string): string => readFileSync(join(here, '../src/styles', f), 'utf8')
const load = (f: string) => {
  const d = JSON.parse(readFileSync(join(dir, f), 'utf8')) as { kind: string; state: GameState; config: GameConfig }
  loadState(d.state, d.config)
  return d
}
const reset = () => {
  dock.set({ active: false, mode: 'open', sheet: 'half', narrow: false, dragH: null, winH: 900, autoFold: true, autoFolded: false })
  paceUi.set({ agents: false, hold: null, skip: false })
  ui.set({ tab: 'log' })
  setChatOpen(false)
}
beforeEach(reset)
afterEach(reset)

const hold = (over: Partial<PaceHold> = {}): PaceHold => ({ id: 1, seat: 1, actor: 'bot', pendingId: 1, pendingKind: 'family_action', turn: 1, phase: 'family', phaseStart: false, polling: false, asked: [], chatBase: 0, since: 0, stage: 'open', ...over })

describe('the five zones', () => {
  it('the table screen marks its clusters: topbar, playback, strip, dock, ticker', () => {
    load('family_action-1.json')
    const html = renderToString(<TableShell />)
    for (const z of ['topbar', 'playback', 'strip', 'dock']) expect(html, z).toContain(`data-hud="${z}"`)
  })
  it('Z1: one slim bar - brand, turn, the playback group, Undo and Menu; no theme / help / pause buttons floating up there', () => {
    load('family_action-1.json')
    const html = renderToString(<Header compact />)
    expect(html).toContain('tb-mid')
    expect(html).toContain('Playback')
    expect(html).toContain('aria-label="Menu"')
    expect(html).toMatch(/aria-label="(Undo|[^"]*Undo[^"]*)"/)
    expect(html).not.toContain('aria-label="How to play"')
    expect(html).not.toMatch(/aria-label="Theme/)
    expect(html).not.toMatch(/Pause the bots|Resume the bots/)
  })
  it('Z2: ONE family strip - a chip per family, the Chat button, Parliament; the old top chips and the Talk button are gone', () => {
    load('family_action-1.json')
    const s = session.get().state!
    const html = renderToString(<MiniBar onBoard />)
    expect((html.match(/class="matchip /g) ?? []).length).toBe(s.players.length)
    expect(html).toContain('aria-controls="chat-popover"')
    expect(html).toContain('Chat')
    expect(html).toContain('Parliament')
    const spec = renderToString(<SpectateDock />)
    expect(spec).not.toContain('spec-chip')
    expect(spec).not.toContain('Talk')
    expect(spec).not.toContain('ag-cost')
    expect(spec).toContain('data-hud="ticker"') // ONE transient line (the Table portals it into the board)
  })
  it('Z2 on a narrow screen: the same strip, chips only, along the top; the sheet carries the jump to Parliament', () => {
    load('family_action-1.json')
    const html = renderToString(<MiniBar onBoard narrow />)
    expect(html).toContain('mini desk compact')
    expect(html).not.toContain('Parliament')
    dock.set({ narrow: true, active: true, sheet: 'peek' })
    const shell = renderToString(<TableShell />)
    expect(shell).toContain('mini desk compact')
    expect(shell).toContain('dock desk sheet size-peek')
    expect((shell.match(/data-hud="strip"/g) ?? []).length).toBe(1)
  })
  it('a chip can carry extras (the thinking dot) and a "find its pieces" action', () => {
    load('family_action-1.json')
    const html = renderToString(<MatChips extra={() => <i class="x-extra" />} onLocate={() => {}} />)
    expect((html.match(/x-extra/g) ?? []).length).toBe(session.get().state!.players.length)
    expect(html).toContain('double-click')
  })
  it('Z3: the dock has Log and Trade, no Chat tab; the chat lives in its own popover', () => {
    load('family_action-1.json')
    const html = renderToString(<TableShell />)
    expect(html).not.toMatch(/role="tab"[^>]*>Chat/)
    expect(html).toMatch(/role="tab"[^>]*>Log/)
    expect(html).toMatch(/role="tab"[^>]*>Trade/)
  })
  it('the engine-log toasts are not shown on the table screen (the Log tab keeps the history); the classic screen keeps them', () => {
    load('family_action-1.json')
    expect(renderToString(<Toasts quiet />)).toBe('')
    expect(renderToString(<Toasts />)).toContain('class="toasts"')
    const shell = renderToString(<TableShell />)
    expect(shell).not.toContain('class="toasts"')
    expect(shell).not.toContain('Recent')
  })
})

describe('the playback group (top bar)', () => {
  it('Flow (the default): a Wait button + the Playback button; no Confirm, no Step | Auto switch and no stop while nothing is held', () => {
    load('family_action-1.json')
    paceUi.set({ agents: true, hold: null, choice: null, waiting: false, note: null })
    const html = renderToString(<PlaybackBar />)
    expect(html).toContain('data-hud="playback"')
    expect(html).toMatch(/aria-pressed="false"[^>]*>[\s\S]*?>Wait</)
    expect(html).not.toContain('>Auto<')
    expect(html.indexOf('pb-wait')).toBeLessThan(html.indexOf('pbm-btn'))
    expect(html).toContain('pbm-btn')
    expect(html).not.toContain('pb-confirm')
    expect(html).not.toContain('data-pace="stop"')
  })
  it('while the table is open in Step: who is about to act in one line and the big Confirm at the END of the bar (Space / Enter)', () => {
    load('family_action-1.json')
    paceUi.set({ agents: true, human: true, choice: 'step', hold: hold() })
    const html = renderToString(<PlaybackBar />)
    expect(html).toContain('data-pace="stop"')
    expect(html).toContain('is about to ')
    expect(html).toContain('pb-confirm')
    expect(html).toContain('aria-keyshortcuts="Space Enter"')
    expect(html.indexOf('pbm-btn')).toBeLessThan(html.indexOf('pb-confirm')) // serial position: the primary action ends the bar
    expect(html).not.toMatch(/\p{Extended_Pictographic}/u)
    // closing: Confirm is there but disabled; asking the table shows a spinner (feedback within 400 ms)
    const busy = renderToString(<PlaybackBar />)
    expect(busy).not.toMatch(/pb-confirm[^>]*disabled/)
    paceUi.set({ hold: hold({ polling: true }) })
    expect(renderToString(<PlaybackBar />)).toContain('pb-spin')
    paceUi.set({ hold: hold({ stage: 'closing' }) })
    expect(renderToString(<PlaybackBar />)).toMatch(/pb-confirm"[^>]*disabled|disabled[^>]*pb-confirm/)
  })
  it('the old pace bar still renders for anything that mounts it (its tests live in pace.test.tsx)', () => {
    paceUi.set({ agents: false })
    expect(renderToString(<PaceBar />)).toBe('')
  })
})

describe('keys', () => {
  const ev = (key: string, target: unknown = null, extra: Record<string, unknown> = {}) => ({ key, target, ...extra })
  it('"c" toggles the chat unless a line is being typed or a modifier is held', () => {
    expect(shortcutApplies(ev('c'), 'c')).toBe(true)
    expect(shortcutApplies(ev('C'), 'c')).toBe(true)
    expect(shortcutApplies(ev('c', null, { ctrlKey: true }), 'c')).toBe(false)
    expect(shortcutApplies(ev('c', null, { metaKey: true }), 'c')).toBe(false)
    expect(shortcutApplies(ev('c', null, { repeat: true }), 'c')).toBe(false)
    expect(shortcutApplies(ev('x'), 'c')).toBe(false)
    expect(shortcutApplies(ev('c', { closest: (q: string) => (q.includes('textarea') ? {} : null) }), 'c')).toBe(false)
    expect(shortcutApplies(ev('c', { isContentEditable: true }), 'c')).toBe(false)
  })
  it('the chat state is remembered and toggles', () => {
    expect(hud.get().chatOpen).toBe(false)
    toggleChat()
    expect(hud.get().chatOpen).toBe(true)
    toggleChat()
    expect(hud.get().chatOpen).toBe(false)
  })
})

describe('geometry: the zones never overlap, at any window size', () => {
  const sizes: [number, number][] = [[360, 640], [390, 844], [768, 1024], [900, 700], [901, 700], [1000, 760], [1100, 800], [1280, 720], [1500, 900], [1920, 1080], [2560, 1440]]
  /** the rectangles the stylesheets give each zone (table_hud.css / table_shell.css / table_dock.css), in window px */
  const padsOf = (w: number, h: number, mode: 'open' | 'min'): { r: number; b: number } => {
    if (w <= NARROW_MAX) return { r: 0, b: Math.max(96 + 80, Math.round(h * 0.46)) + 8 } // the half sheet
    return { r: (mode === 'open' ? panelWidth(w) + 12 : HANDLE_W + 4) + 4, b: MINI_H }
  }
  const zones = (w: number, h: number, mode: 'open' | 'min' = 'open'): Box[] => {
    const narrow = w <= NARROW_MAX
    const pads = padsOf(w, h, mode)
    const btn = w <= 760 ? 44 : 40
    const corner = 3 * btn + 8 // + / - / Fit: two buttons, a 4 px gap, Fit
    const out: Box[] = [{ zone: 'topbar', x: 0, y: 0, w, h: 44 }]
    const zoom: Box = { zone: 'zoom', x: w - pads.r - 12 - btn, y: h - pads.b - 12 - corner, w: btn, h: corner }
    if (narrow) {
      out.push({ zone: 'strip', x: 0, y: 44, w, h: 46 })
      out.push({ zone: 'dock', x: 0, y: h - (pads.b - 8), w, h: pads.b - 8 })
      out.push({ zone: 'ticker', x: 8, y: 44 + 56, w: Math.min(460, w - 16), h: 44 })
    } else {
      out.push({ zone: 'strip', x: 0, y: h - MINI_H, w, h: MINI_H })
      const pw = panelWidth(w)
      if (mode === 'open') out.push({ zone: 'dock', x: w - 10 - pw, y: 54, w: pw, h: h - MINI_H - 10 - 54 })
      else out.push({ zone: 'dock-handle', x: w - HANDLE_W, y: h / 2 - MINI_H / 2 - 100, w: HANDLE_W, h: 200 })
      out.push({ zone: 'ticker', x: 14, y: 44 + 10, w: Math.min(460, w - pads.r - 28), h: 44 })
    }
    out.push(zoom)
    return out
  }
  for (const [w, h] of sizes) {
    for (const mode of ['open', 'min'] as const) {
      if (w <= NARROW_MAX && mode === 'min') continue
      it(`${w}x${h}${w > NARROW_MAX ? `, dock ${mode}` : ''}: no cluster overlaps another, all inside the window, the free board keeps room`, () => {
        const boxes = zones(w, h, mode)
        const pads = padsOf(w, h, mode)
        const top = w <= NARROW_MAX ? 90 : 44 // narrow: the strip covers the top of the board
        const { problems } = auditBoxes(boxes, w, h, { x: 0, y: top, w: w - pads.r, h: h - top - pads.b })
        expect(problems, problems.join('; ')).toEqual([])
        expect(w - pads.r, 'the free board is not squeezed away').toBeGreaterThanOrEqual(w <= NARROW_MAX ? w : 560)
      })
    }
  }
})

describe('the audit', () => {
  const free = { x: 0, y: 44, w: 1000, h: 700 }
  it('flags two clusters on top of each other, a cluster outside the window and one in the middle of the board', () => {
    const r = auditBoxes([{ zone: 'ticker', x: 10, y: 50, w: 300, h: 40 }, { zone: 'zoom', x: 200, y: 60, w: 40, h: 40 }], 1280, 720, free)
    expect(r.problems.join()).toMatch(/ticker.*overlaps zoom/)
    expect(auditBoxes([{ zone: 'zoom', x: 1270, y: 10, w: 40, h: 40 }], 1280, 720, free).problems.join()).toMatch(/outside/)
    expect(auditBoxes([{ zone: 'ticker', x: 400, y: 300, w: 200, h: 40 }], 1280, 720, free).problems.join()).toMatch(/centre/)
  })
  it('lets groups sit inside their bar, keeps popovers apart, and lets the frame zones touch the board edge', () => {
    const boxes: Box[] = [{ zone: 'topbar', x: 0, y: 0, w: 1280, h: 44 }, { zone: 'playback', x: 448, y: 5, w: 218, h: 34, parent: 'topbar' }]
    expect(auditBoxes(boxes, 1280, 720, free).problems).toEqual([])
    const pop = auditBoxes([{ zone: 'strip', x: 0, y: 672, w: 1280, h: 48 }, { zone: 'chat', x: 500, y: 400, w: 360, h: 300 }], 1280, 720, free)
    expect(pop.problems).toEqual([])
    expect(pop.popovers.length).toBe(1)
    expect(FRAME_ZONES).toContain('zoom')
  })
})

describe('one z-index scale', () => {
  const hudCss = css('table_hud.css')
  it('defines the seven layers', () => {
    for (const [k, v] of Object.entries({ board: 1, pieces: 10, hotspot: 20, hud: 40, dock: 50, popover: 60, modal: 80 })) expect(hudCss).toContain(`--z-${k}: ${v};`)
  })
  it('the table chrome stylesheets never hard-code a layer (marks inside the board and the mat canvas keep their own local numbers)', () => {
    const own = ['table_shell.css', 'table_dock.css', 'pace.css', 'table_hud.css']
    for (const f of own) {
      const bad = [...css(f).matchAll(/z-index:\s*(-?\d+)/g)].map((m) => m[0])
      expect(bad, `${f}: ${bad.join(', ')}`).toEqual([])
    }
    const local = (f: string): string[] => [...css(f).matchAll(/([^{}]+)\{[^}]*z-index:\s*(\d+)/g)].map((m) => m[1]!.trim().split('\n').pop()!)
    expect(local('table_spectate.css')).toEqual(['.spec-root']) // the rings drawn ON the board
    expect(local('table_mats.css').every((x) => /^\.mat-/.test(x))).toBe(true) // inside the mat canvas only
  })
  it('hides what must leave the board: speech bubbles, the Talk button and the cost chip (the words are in the strip preview and the chat)', () => {
    expect(hudCss).toMatch(/\.tshell \.ag-bubbles, \.tshell \.ag-br \{ display: none/)
    expect(css('table_spectate.css')).not.toContain('.spec-chip')
  })
  it('gives every control a visible focus ring', () => {
    expect(hudCss).toContain('button:focus-visible')
    expect(css('pace.css')).toContain('.pb button:focus-visible')
    expect(css('table_spectate.css')).toContain('.pbm-pop button:focus-visible')
  })
})
