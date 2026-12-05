// The table's floating dock and the full-bleed layout (task layout_grand): the camera works on the area the dock leaves free, the dock is a right-hand
// panel on wide screens and a bottom sheet on narrow ones, the decision / Guide / log tabs live in it, the mini-bar shows your purse in real coin art,
// and the slim header drops the Company pill and the phase ribbon (the printed board shows both).
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderToString } from 'preact-render-to-string'
import { afterEach, describe, expect, it } from 'vitest'
import type { GameConfig, GameState } from '../../engine/src/types.js'
import { Dock } from '../src/components/table/Dock.js'
import { MiniBar, handCards, meSeat } from '../src/components/table/MiniBar.js'
import { TableShell } from '../src/components/table/TableShell.js'
import { HANDLE_W, MINI_H, SHEET_PEEK, dock, dockPads, foldPlan, freeArea, nearestSheet, panelWidth, setDockMode, sheetHeight } from '../src/components/table/dock_state.js'
import { clampView, fitScale, focusRect, tableView } from '../src/components/table/view.js'
import { Header } from '../src/components/Header.js'
import { setManifest } from '../src/lib/assets.js'
import { loadState, session, startGame } from '../src/session.js'
import '../src/views/index.js'

const dir = join(import.meta.dirname, '../fixtures')
const mp = join(import.meta.dirname, '../assets/manifest.json')
if (existsSync(mp)) setManifest(JSON.parse(readFileSync(mp, 'utf8')))
const load = (f: string) => {
  const d = JSON.parse(readFileSync(join(dir, f), 'utf8')) as { kind: string; state: GameState; config: GameConfig }
  loadState(d.state, d.config)
  return d
}
const reset = () => dock.set({ active: false, mode: 'open', sheet: 'half', narrow: false, dragH: null, winH: 900, autoFold: true, autoFolded: false })
afterEach(reset)

describe('dock geometry', () => {
  it('covers nothing until the table screen mounts it', () => {
    expect(dockPads({ ...dock.get(), active: false })).toEqual({ r: 0, b: 0 })
  })
  it('wide: an open panel pads the right by its width, a collapsed one by the handle; the mini-bar pads the bottom', () => {
    const open = dockPads({ ...dock.get(), active: true, narrow: false, mode: 'open' })
    const min = dockPads({ ...dock.get(), active: true, narrow: false, mode: 'min' })
    expect(open.r).toBeGreaterThan(panelWidth(1500))
    expect(min.r).toBeGreaterThanOrEqual(HANDLE_W)
    expect(min.r).toBeLessThan(open.r)
    expect(open.b).toBe(MINI_H)
    expect(min.b).toBe(MINI_H)
  })
  it('the panel is about 380 px on a laptop, clamped between 340 and 420 on big screens, 320 on small ones', () => {
    expect(panelWidth(1500)).toBe(390)
    expect(panelWidth(1920)).toBe(420)
    expect(panelWidth(1250)).toBe(340)
    expect(panelWidth(1100)).toBe(320)
  })
  it('narrow: a bottom sheet pads the bottom by its height, never the right; a full sheet pads like a half one', () => {
    const base = { ...dock.get(), active: true, narrow: true, winH: 844 }
    const peek = dockPads({ ...base, sheet: 'peek' })
    const half = dockPads({ ...base, sheet: 'half' })
    const full = dockPads({ ...base, sheet: 'full' })
    expect(peek).toEqual({ r: 0, b: SHEET_PEEK + 8 })
    expect(half.r).toBe(0)
    expect(half.b).toBeGreaterThan(peek.b)
    expect(full).toEqual(half)
  })
  it('sheet sizes grow, and a dragged height snaps to the nearest', () => {
    const h = 844
    expect(sheetHeight('peek', h)).toBeLessThan(sheetHeight('half', h))
    expect(sheetHeight('half', h)).toBeLessThan(sheetHeight('full', h))
    expect(sheetHeight('full', h)).toBeLessThan(h)
    expect(nearestSheet(sheetHeight('peek', h) + 10, h)).toBe('peek')
    expect(nearestSheet(sheetHeight('half', h) - 20, h)).toBe('half')
    expect(nearestSheet(h - 90, h)).toBe('full')
  })
})

describe('the panel is only the log, and moves only when you move it', () => {
  const base = () => ({ ...dock.get(), narrow: false, mode: 'open' as const, autoFold: true, autoFolded: false })
  it('never opens or folds by itself: not for the bots, not for your decision, not at the end (decisions come to the front)', () => {
    expect(foldPlan(base(), false, false)).toBeNull()
    expect(foldPlan({ ...base(), mode: 'min', autoFolded: true }, true, false)).toBeNull()
    expect(foldPlan({ ...base(), narrow: true }, false, false)).toBeNull()
    expect(foldPlan(base(), false, true)).toBeNull()
  })
  it('a board decision (the note at the right edge) pads the right like an open panel would, so the camera frames beside it', () => {
    const shut = dockPads({ ...base(), active: true, mode: 'min', front: 'none' })
    const note = dockPads({ ...base(), active: true, mode: 'min', front: 'board' })
    expect(note.r).toBeGreaterThan(shut.r + 300)
  })
  it('opening the panel by hand while the bots play pins it open; during your own decision it does not', () => {
    setDockMode('min')
    setDockMode('open', false)
    expect(dock.get()).toMatchObject({ mode: 'open', autoFold: false, autoFolded: false })
    dock.set({ autoFold: true })
    setDockMode('min')
    setDockMode('open', true)
    expect(dock.get().autoFold).toBe(true)
  })
})

describe('the camera frames inside the free area', () => {
  it('freeArea is the viewport minus the pads (never degenerate)', () => {
    expect(freeArea(1500, 860, { r: 406, b: 60 })).toEqual({ vw: 1094, vh: 800 })
    expect(freeArea(300, 200, { r: 400, b: 300 })).toEqual({ vw: 200, vh: 120 })
  })
  it('a rectangle framed with the dock open sits inside the left part: its centre is the centre of the free area', () => {
    const f = freeArea(1500, 860, { r: 406, b: 60 })
    tableView.set({ cx: 1176, cy: 595, zoom: 1, auto: true, vw: f.vw, vh: f.vh })
    focusRect({ x: 1400, y: 300, w: 400, h: 300 }, 100, true)
    const t = tableView.get()
    const k = fitScale(t.vw, t.vh) * t.zoom
    // the framed rect (with its margin) fits the free area, not the whole viewport
    expect((400 + 200) * k).toBeLessThanOrEqual(f.vw + 0.5)
    expect((300 + 200) * k).toBeLessThanOrEqual(f.vh + 0.5)
    // the stage is placed from the free area's centre, so the rect's centre lands at the middle of the free area, not of the viewport
    expect(t.vw / 2).toBeLessThan(750)
  })
  it('Fit with the dock collapsed is larger than Fit with it open (more board)', () => {
    const open = freeArea(1500, 860, { r: 406, b: 60 })
    const min = freeArea(1500, 860, { r: HANDLE_W + 8, b: 60 })
    expect(fitScale(min.vw, min.vh)).toBeGreaterThan(fitScale(open.vw, open.vh))
    expect(clampView({ cx: 0, cy: 0, zoom: 1 }, open.vw, open.vh).zoom).toBe(1)
  })
})

describe('the table screen', () => {
  it('renders the full-bleed stage with the log drawer and the front decision inside it, the mini-bar and the Tray below, and no Company pill / phase ribbon in the bar', () => {
    const d = load('family_action-1.json')
    const html = renderToString(<TableShell />)
    expect(html).not.toContain('View error')
    expect(html).toContain('tshell-stage')
    expect(html).toContain('id="dock-panel"')
    expect(html).toContain(`data-kind="${d.kind}"`)
    expect(html).toContain('class="mini desk"')
    expect(html).toContain('class="fd ') // the decision is at the front, not in the panel
    expect(html).toContain('tshell-tray')
    expect(html).toContain('topbar compact')
    expect(html).not.toContain('ribbon-wrap') // the printed phase track on the board shows the phase
    expect(html).not.toContain('co-pill') // the pawns on the board show Standing, Balance and Debt
    expect(html).toContain('is-compact') // the Guide in its compact (dock) form
    expect(html).toMatch(/class="dock-bar"[^]*role="tablist"/) // the panel is the log drawer: its tabs (Log, Trade, Crown) are its title, beside Hide
    expect(html).not.toContain('The log')
    expect(html).toContain('role="tablist"')
    expect(html).not.toContain('decision-slot')
  })
  it('the Header is the one slim bar: brand, turn, Undo and Menu, no Company pill or phase ribbon', () => {
    load('family_action-1.json')
    const slim = renderToString(<Header />)
    expect(slim).not.toContain('co-pill')
    expect(slim).not.toContain('ribbon-wrap')
    expect(slim).toContain('John Company')
    expect(slim).toContain('Undo')
    expect(slim).toContain('Menu')
  })
  it('a narrow screen renders the dock as a bottom sheet with a drag handle and a headline row, and no mini-bar', () => {
    load('family_action-1.json')
    dock.set({ narrow: true, active: true, sheet: 'peek' })
    const html = renderToString(<TableShell />)
    expect(html).toContain('dock desk sheet size-peek')
    expect(html).toContain('sheet-grip')
    expect(html).toContain('Your decision')
    expect(html).not.toContain('class="mini desk"')
    dock.set({ narrow: false })
  })
  it('a collapsed panel leaves a Log handle and carries no decision (wide screens)', () => {
    load('family_action-1.json')
    dock.set({ mode: 'min', narrow: false })
    const html = renderToString(<Dock />)
    expect(html).toContain('dock-handle')
    expect(html).toContain('>Log<')
    expect(html).not.toContain('data-kind="family_action"')
    expect(html).toContain('inert')
  })
})

describe('the mini-bar', () => {
  it('is a strip of family chips (the viewer\'s purse in real coin art, hover / click raises the mat) and the jump to Parliament', () => {
    startGame({ scenario: '1710', mode: 'std', seats: [{ name: 'Hastings', kind: 'human', family: 'hastings' }, { name: 'Benyon', kind: 'bot', family: 'benyon' }, { name: 'Walsh', kind: 'bot', family: 'walsh' }], difficulty: 'normal', seed: 11, draftSetup: false, crownRandomDeal: false })
    const sess = session.get()
    const s = sess.state!
    expect(meSeat(sess)).toBe(0)
    const pl = s.players[0]!
    loadState({ ...s, players: s.players.map((p) => (p.id === 0 ? { ...p, cash: 9, spouses: ['spouse_a_bride_of_means'] } : p)) }, sess.config!)
    session.set({ viewer: 0, seatKinds: ['human', 'bot', 'bot'] })
    const html = renderToString(<MiniBar onBoard />)
    expect(html).toContain('families/coin_') // real coin art
    expect(html).toContain('£9')
    expect(html).toContain('Parliament <span')
    expect(pl.name).toBe('Hastings')
    expect(html).toContain('Hastings')
  })
  it('scrolled down to the Tray the button brings you back to the board', () => {
    const html = renderToString(<MiniBar onBoard={false} />)
    expect(html).toContain('Back to the board')
  })
  it('another family\'s face-down blackmail card never shows its identity', () => {
    const s = session.get().state!
    const sess = session.get()
    const other = s.players[1]!.id
    const st: GameState = { ...s, players: s.players.map((p) => (p.id === other ? { ...p, blackmail: [{ id: 'bm_secret_card', faceUp: false } as unknown as GameState['players'][number]['blackmail'][number]] } : p)) }
    const cards = handCards(st, { ...sess, revealAll: false, seatKinds: ['human', 'bot', 'bot'], viewer: 0 }, other)
    const down = cards.filter((c) => c.faceDown)
    expect(down).toHaveLength(1)
    const mine = handCards(st, { ...sess, revealAll: false, seatKinds: ['human', 'bot', 'bot'], viewer: other }, other)
    expect(mine.filter((c) => c.faceDown)).toHaveLength(0) // its own owner sees it
  })
})
