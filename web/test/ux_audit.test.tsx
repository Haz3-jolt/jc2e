// The fixes of the UX audit (NOTES/ux_audit.md): one popover at a time, the sheet folds under a popover on narrow screens, the phone chat sits above the sheet, the full sheet stops
// below the chip strip, the mat stays beside the panel at 1280 px; plus the audit script itself is valid browser code and exposes __uxAudit.
import '../../engine/src/engine.js'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { chatPop, closeChat, openChat, placePopover } from '../src/components/table/chat_state.js'
import { dock, dockPads, sheetHeight } from '../src/components/table/dock_state.js'
import { fitMat } from '../src/components/table/MatDock.js'
import { matFrame } from '../src/components/table/mat_layout.js'
import { matdock, pinMat } from '../src/components/table/mat_state.js'
import { installPopoverRule, sheetShouldFold } from '../src/components/table/popover_rule.js'

let off: () => void = () => {}
beforeEach(() => {
  closeChat()
  matdock.set({ hover: null, pinned: null, auto: null, call: null, dismissed: null, drag: { dx: 0, dy: 0 } })
  dock.set({ active: true, narrow: false, sheet: 'half', mode: 'open', winH: 900 })
  off = installPopoverRule()
})
afterEach(() => { off(); closeChat() })

describe('one popover at a time', () => {
  it('opening the chat lets a pinned mat go', () => {
    pinMat(1)
    expect(matdock.get().pinned).toBe(1)
    openChat()
    expect(chatPop.get().open).toBe(true)
    expect(matdock.get().pinned).toBeNull()
  })
  it('opening the chat dismisses an auto-raised mat (for this decision)', () => {
    matdock.set({ auto: 0 })
    openChat()
    expect(chatPop.get().open).toBe(true)
    expect(matdock.get().pinned).toBeNull()
  })
  it('pinning a mat closes the open chat', () => {
    openChat()
    pinMat(2)
    expect(matdock.get().pinned).toBe(2)
    expect(chatPop.get().open).toBe(false)
  })
  it('a mat that is only hovered (a peek) does not close the chat', () => {
    openChat()
    matdock.set({ hover: 1 })
    expect(chatPop.get().open).toBe(true)
  })
})

describe('the decision sheet folds under a popover (narrow screens)', () => {
  it('sheetShouldFold: a mat on any narrow screen, the chat only on a phone; never on a wide one', () => {
    expect(sheetShouldFold({ narrow: true, mat: true, chat: false, phone: false })).toBe(true)
    expect(sheetShouldFold({ narrow: true, mat: false, chat: true, phone: true })).toBe(true)
    expect(sheetShouldFold({ narrow: true, mat: false, chat: true, phone: false })).toBe(false)
    expect(sheetShouldFold({ narrow: false, mat: true, chat: true, phone: true })).toBe(false)
  })
  it('a raised mat folds the half sheet to its headline and gives it back afterwards', () => {
    dock.set({ narrow: true, sheet: 'half', winH: 844 })
    pinMat(0)
    expect(dock.get().sheet).toBe('peek')
    matdock.set({ pinned: null })
    expect(dock.get().sheet).toBe('half')
  })
  it('a sheet you moved yourself while the mat was up is not put back', () => {
    dock.set({ narrow: true, sheet: 'half', winH: 844 })
    pinMat(0)
    dock.set({ sheet: 'full' })
    matdock.set({ pinned: null })
    expect(dock.get().sheet).toBe('full')
  })
})

describe('placement', () => {
  it('a phone chat stops above the decision sheet instead of covering it', () => {
    const sheet = { left: 0, top: 748, right: 390, bottom: 844 } // the folded sheet
    const p = placePopover({ vw: 390, vh: 844, topLimit: 94, dock: sheet })
    expect(p.sheet).toBe(true)
    expect(p.top + p.height).toBeLessThanOrEqual(748)
    expect(p.height).toBeGreaterThan(200)
    expect(placePopover({ vw: 390, vh: 844, topLimit: 94, dock: sheet, min: true }).top + 44).toBeLessThanOrEqual(748)
  })
  it('the full sheet starts below the bar and the chip strip (44 + 46 px)', () => {
    expect(844 - sheetHeight('full', 844)).toBeGreaterThanOrEqual(90)
    expect(dockPads({ ...dock.get(), narrow: true, sheet: 'full' }).b).toBe(dockPads({ ...dock.get(), narrow: true, sheet: 'half' }).b)
  })
  it('a 1280 x 720 window keeps the raised mat beside the decision panel (it used to cover it)', () => {
    const frame = matFrame('wide', 'board')
    const f = fitMat({ w: 1280, h: 720 }, 340 + 16, false, frame)
    expect(f.left + f.w).toBeLessThanOrEqual(1280 - 340)
  })
})

describe('scripts/ux_audit.js', () => {
  const src = readFileSync(join(import.meta.dirname, '../scripts/ux_audit.js'), 'utf8')
  it('is valid browser code and installs window.__uxAudit', () => {
    const w: Record<string, unknown> = {}
    // a minimal window so the IIFE can install itself; it only touches the DOM when called
    const run = new Function('window', 'document', 'getComputedStyle', 'matchMedia', 'src', 'return eval(src)')
    expect(run(w, {}, () => ({}), () => ({ matches: false }), src)).toBe('ux_audit installed')
    expect(typeof w.__uxAudit).toBe('function')
  })
  it('knows the budget: the five persistent clusters and at most one popover', () => {
    for (const z of ['topbar', 'strip', 'dock', 'zoom', 'ticker']) expect(src).toContain(`'${z}'`)
    expect(src).toContain('popovers open at once')
  })
})
