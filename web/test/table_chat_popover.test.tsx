// The chat popover (messenger on the table screen): placement, threads, unread, the "last said" preview, the quiet AgentDock, offers as cards. Server-rendered + the stores.
import '../../engine/src/engine.js'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderToString } from 'preact-render-to-string'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { addEntry, addOffer, resetChat } from '../src/agents/chat.js'
import { agentUi } from '../src/agents/driver_session.js'
import { AgentDock } from '../src/components/AgentBits.js'
import { ChatButton, ChatPopover, SayPreview } from '../src/components/table/ChatPopover.js'
import {
  POP_H, POP_W, SAY_MS, chatPop, closeChat, dmKey, markRead, openChat, placePopover, setThread, syncChat, threadKey, threadSeat, totalUnread, unreadByThread, visibleEntries,
} from '../src/components/table/chat_state.js'
import { setManifest } from '../src/lib/assets.js'
import { leaveGame, session, startGame, type NewGameSetup } from '../src/session.js'
import '../src/views/index.js'

const mp = join(import.meta.dirname, '../assets/manifest.json')
if (existsSync(mp)) setManifest(JSON.parse(readFileSync(mp, 'utf8')))

const NAMES = ['Hastings', 'Benyon', 'Walsh', 'Larkins']
const setup = (kinds: ('human' | 'bot' | 'agent')[], seed = 31): NewGameSetup => ({
  scenario: '1710', mode: 'std', difficulty: 'normal', seed, draftSetup: false, crownRandomDeal: false,
  seats: kinds.map((kind, i) => ({ name: NAMES[i]!, kind, family: NAMES[i]!.toLowerCase() })),
})
const fresh = () => chatPop.set({ open: false, min: false, tab: 'talk', thread: 'public', promise: false, read: {}, seenNext: 0, seenId: 0, said: {}, focusTick: 0 })
const say = (from: number, to: 'all' | number, text: string, kind: 'chat' | 'offer' = 'chat', extra: { offer?: number } = {}) =>
  addEntry({ turn: 1, atAction: 0, from, to, text, kind, ...extra })

beforeEach(() => {
  resetChat()
  fresh()
  startGame(setup(['human', 'agent', 'agent', 'bot']))
  session.set({ botsPaused: true })
  syncChat() // the first look at an empty game
})
afterEach(() => {
  leaveGame()
  resetChat()
  fresh()
  agentUi.set({ thinking: [] })
})

describe('placement', () => {
  const strip = { left: 0, top: 856, right: 1500, bottom: 900 }
  const dock = { left: 1140, top: 50, right: 1500, bottom: 856 }
  it('sits above the strip and left of the dock, 360 x 440', () => {
    const p = placePopover({ vw: 1500, vh: 900, topLimit: 50, strip, dock })
    expect(p.sheet).toBe(false)
    expect(p.width).toBe(POP_W)
    expect(p.height).toBe(POP_H)
    expect(p.top + p.height).toBeLessThanOrEqual(strip.top - 8)
    expect(p.left + p.width).toBeLessThanOrEqual(dock.left - 8)
  })
  it('goes to the right edge when the dock is folded to a handle', () => {
    const handle = { left: 1456, top: 400, right: 1496, bottom: 480 }
    const p = placePopover({ vw: 1500, vh: 900, topLimit: 50, strip, dock: handle })
    expect(p.left + p.width).toBeLessThanOrEqual(handle.left - 8)
    expect(p.left + p.width).toBeGreaterThan(1300)
  })
  it('opens above the Chat button when there is room, and keeps off the zoom buttons', () => {
    const anchor = { left: 900, top: 860, right: 980, bottom: 894 }
    const a = placePopover({ vw: 1500, vh: 900, topLimit: 50, strip, dock, anchor })
    expect(a.left + a.width).toBeLessThanOrEqual(980)
    const zoom = { left: 1060, top: 640, right: 1128, bottom: 840 }
    const z = placePopover({ vw: 1500, vh: 900, topLimit: 50, strip, dock, zoom })
    expect(z.left + z.width).toBeLessThanOrEqual(zoom.left - 8)
  })
  it('shrinks on a short window instead of covering the top bar', () => {
    const p = placePopover({ vw: 1280, vh: 720, topLimit: 50, strip: { left: 0, top: 676, right: 1280, bottom: 720 }, dock: { left: 920, top: 50, right: 1280, bottom: 676 } })
    expect(p.top).toBeGreaterThanOrEqual(50)
    expect(p.top + p.height).toBeLessThanOrEqual(668)
    expect(p.height).toBeGreaterThanOrEqual(220)
  })
  it('a bottom-sheet dock (tablet) pushes it up; a phone gets a full-width sheet', () => {
    const sheetDock = { left: 0, top: 560, right: 820, bottom: 1024 }
    const t = placePopover({ vw: 820, vh: 1024, topLimit: 50, strip: { left: 0, top: 980, right: 820, bottom: 1024 }, dock: sheetDock })
    expect(t.top + t.height).toBeLessThanOrEqual(552)
    const ph = placePopover({ vw: 390, vh: 844, topLimit: 48 })
    expect(ph.sheet).toBe(true)
    expect(ph.left).toBe(0)
    expect(ph.width).toBe(390)
    expect(ph.top + ph.height).toBe(844)
    expect(placePopover({ vw: 390, vh: 844, min: true }).height).toBeLessThan(60)
  })
  it('minimised: only the title bar', () => {
    expect(placePopover({ vw: 1500, vh: 900, strip, dock, min: true }).height).toBeLessThan(60)
  })
})

describe('threads and unread', () => {
  it('threadKey puts a whisper into the thread of the other party; notices into the table', () => {
    expect(threadKey({ from: 1, to: 'all' }, 0)).toBe('public')
    expect(threadKey({ from: 1, to: 0 }, 0)).toBe('dm:1')
    expect(threadKey({ from: 0, to: 2 }, 0)).toBe('dm:2')
    expect(threadKey({ from: 'system', to: 0 }, 0)).toBe('public')
    expect(threadKey({ from: 2, to: 1 }, null)).toBe('dm:1-2')
    expect(threadSeat('dm:3')).toBe(3)
    expect(threadSeat('public')).toBeNull()
  })
  it('counts other people lines per thread, never your own and never notices', () => {
    say(1, 'all', 'A fine morning.')
    say(2, 0, 'A word, Hastings.')
    say(2, 0, 'Another.')
    say(0, 2, 'My own line.')
    addEntry({ turn: 1, atAction: 0, from: 'system', to: 'all', text: 'Benyon gave £1', kind: 'notice' })
    const by = unreadByThread(visibleEntries(session.get()), 0, {})
    expect(by).toEqual({ public: 1, 'dm:2': 2 })
    expect(totalUnread(by)).toBe(3)
  })
  it('a line for another pair of seats is not counted', () => {
    say(1, 2, 'Secret between Benyon and Walsh.')
    expect(totalUnread(unreadByThread(visibleEntries(session.get()), 0, {}))).toBe(0)
  })
  it('history in a loaded game is read; new lines are unread; opening the thread reads it; a new game starts clean', () => {
    say(1, 'all', 'Old news.')
    fresh() // as after a reload of a saved game
    syncChat()
    expect(totalUnread(unreadByThread(visibleEntries(session.get()), 0, chatPop.get().read))).toBe(0)
    expect(chatPop.get().said[1]).toBeUndefined() // the past is not a preview
    say(2, 0, 'Psst.')
    say(1, 'all', 'Fresh news.')
    syncChat()
    let by = unreadByThread(visibleEntries(session.get()), 0, chatPop.get().read)
    expect(by).toEqual({ public: 1, 'dm:2': 1 })
    openChat()
    expect(chatPop.get().open).toBe(true)
    markRead()
    by = unreadByThread(visibleEntries(session.get()), 0, chatPop.get().read)
    expect(by).toEqual({ 'dm:2': 1 }) // only the open thread (Everyone) is read
    setThread(dmKey(2))
    by = unreadByThread(visibleEntries(session.get()), 0, chatPop.get().read)
    expect(by).toEqual({})
    // new game
    resetChat()
    leaveGame()
    startGame(setup(['human', 'agent', 'agent', 'bot'], 32))
    syncChat()
    expect(chatPop.get().read).toEqual({})
    expect(chatPop.get().thread).toBe('public')
  })
  it('open / close are remembered through the hud store and are readable both ways', async () => {
    const { hud } = await import('../src/components/table/hud_state.js')
    openChat()
    expect(hud.get().chatOpen).toBe(true)
    closeChat()
    expect(hud.get().chatOpen).toBe(false)
    hud.set({ chatOpen: true }) // the strip's own button writes the hud store
    expect(chatPop.get().open).toBe(true)
    hud.set({ chatOpen: false })
    expect(chatPop.get().open).toBe(false)
  })
})

describe('the button', () => {
  it('has the shortcut, the icon and no badge when nothing is unread', () => {
    const html = renderToString(<ChatButton />)
    expect(html).toContain('aria-keyshortcuts="C"')
    expect(html).toContain('aria-haspopup="dialog"')
    expect(html).toContain('<svg')
    expect(html).not.toContain('chb-n')
  })
  it('shows the unread count (9+ above nine) and announces it politely', () => {
    say(1, 'all', 'One.')
    say(1, 'all', 'Two.')
    syncChat()
    let html = renderToString(<ChatButton />)
    expect(html).toContain('chb-n')
    expect(html).toContain('2 unread messages')
    expect(html).toContain('aria-live="polite"')
    for (let i = 0; i < 9; i++) say(2, 'all', `More ${i}`)
    syncChat()
    html = renderToString(<ChatButton />)
    expect(html).toContain('9+')
  })
  it('an open offer for me shows when nothing else is unread', () => {
    addOffer({ turn: 1, atAction: 0, from: 1, to: 0, ask: 'consent', text: 'consent please', paid: [], later: '', status: 'open' })
    expect(renderToString(<ChatButton />)).toContain('1 offers waiting')
  })
})

describe('the popover', () => {
  it('renders nothing while closed', () => {
    expect(renderToString(<ChatPopover />)).toBe('')
  })
  it('opens as a labelled, non-modal dialog with tabs, one thread per family, and the composer', () => {
    openChat()
    const html = renderToString(<ChatPopover />)
    expect(html).toContain('role="dialog"')
    expect(html).toContain('aria-modal="false"')
    expect(html).toContain('data-hud="chat"')
    expect(html).toContain('id="chat-popover"')
    for (const t of ['Talk', 'Offers', 'Promises']) expect(html).toContain(t)
    expect(html).toContain('Everyone')
    for (const n of ['Benyon', 'Walsh', 'Larkins']) expect(html).toContain(n)
    expect(html).toContain('as Hastings')
    expect(html).toContain('Close the chat')
    expect(html).toContain('Minimise the chat')
    expect(html).toContain('Your words')
    expect(html).toContain('A promise')
    expect(html).toContain('@ to name a family')
    expect(html).toContain('binds nobody')
  })
  it('shows the lines of the open thread only, and unread dots on the others', () => {
    say(1, 'all', 'Public from Benyon.')
    say(2, 0, 'A private word from Walsh.')
    syncChat()
    openChat()
    let html = renderToString(<ChatPopover />)
    expect(html).toContain('Public from Benyon.')
    expect(html).not.toContain('A private word from Walsh.')
    expect(html).toContain('1 unread') // the Walsh thread
    setThread(dmKey(2))
    html = renderToString(<ChatPopover />)
    expect(html).toContain('A private word from Walsh.')
    expect(html).not.toContain('Public from Benyon.')
  })
  it('shows who is thinking (all, or only the one you whisper with)', () => {
    agentUi.set({ thinking: [1, 2] })
    openChat()
    let html = renderToString(<ChatPopover />)
    expect(html).toContain('Benyon, Walsh are thinking')
    setThread(dmKey(2))
    html = renderToString(<ChatPopover />)
    expect(html).toContain('Walsh is thinking')
    expect(html).not.toContain('Benyon, ')
  })
  it('an offer to me is a card with Accept, Decline and Counter; one I made can be withdrawn', () => {
    const o = addOffer({ turn: 1, atAction: 0, from: 1, to: 0, ask: 'consent to my nepotism', text: 'consent please', paid: ['£1'], later: '', status: 'open' })
    say(1, 0, 'Consent please, and here is £1.', 'offer', { offer: o.id })
    syncChat()
    openChat(dmKey(1))
    const html = renderToString(<ChatPopover />)
    expect(html).toContain('ch-offer')
    expect(html).toContain('>Accept<')
    expect(html).toContain('>Decline<')
    expect(html).toContain('>Counter<')
    expect(html).toContain('waiting for an answer')
    const mine = addOffer({ turn: 1, atAction: 0, from: 0, to: 2, ask: 'a vote', text: 'vote', paid: [], later: '', status: 'open' })
    say(0, 2, 'A vote, please.', 'offer', { offer: mine.id })
    setThread(dmKey(2))
    expect(renderToString(<ChatPopover />)).toContain('>Withdraw<')
  })
  it('the Offers and Promises tabs list the cards and the ledger', () => {
    addOffer({ turn: 1, atAction: 0, from: 1, to: 0, ask: 'consent', text: 'x', paid: [], later: '', status: 'open' })
    openChat(undefined, 'offers')
    expect(renderToString(<ChatPopover />)).toContain('ch-offer')
    openChat(undefined, 'promises')
    expect(renderToString(<ChatPopover />)).toContain('Nothing has been promised yet')
  })
  it('a spectator (no human seat) gets the pair threads and no composer', () => {
    leaveGame()
    resetChat()
    fresh()
    startGame(setup(['agent', 'agent', 'agent', 'agent']))
    session.set({ botsPaused: true })
    syncChat()
    say(1, 2, 'Between us two.')
    syncChat()
    openChat()
    const html = renderToString(<ChatPopover />)
    expect(html).toContain('Benyon and Walsh')
    expect(html).toContain('Nobody at this device is a player')
    expect(html).not.toContain('Your words')
  })
})

describe('the last-said preview', () => {
  it('a public line from a family appears beside its chip, a whisper to me is marked, my own lines never', () => {
    expect(renderToString(<SayPreview seat={1} />)).toBe('')
    say(1, 'all', 'Gentlemen, I propose we all keep our heads.')
    say(2, 0, 'Between us, trust nobody.')
    say(0, 1, 'My own line.')
    syncChat()
    const a = renderToString(<SayPreview seat={1} />)
    expect(a).toContain('keep our heads')
    expect(a).toContain('class="sayp')
    expect(a).not.toContain('whisper')
    const b = renderToString(<SayPreview seat={2} />)
    expect(b).toContain('Between us, trust nobody.')
    expect(b).toContain('whisper')
    expect(renderToString(<SayPreview seat={0} />)).toBe('')
  })
  it('a line for another pair never shows; it fades after the preview time', () => {
    say(1, 2, 'Secret.')
    syncChat()
    expect(renderToString(<SayPreview seat={1} />)).toBe('')
    say(3, 'all', 'Old by now.')
    syncChat(Date.now() - SAY_MS - 50)
    expect(renderToString(<SayPreview seat={3} />)).toBe('')
  })
  it('is hidden while that very thread is open (the chat already shows it)', () => {
    say(1, 'all', 'Visible in the chat.')
    syncChat()
    openChat('public')
    expect(renderToString(<SayPreview seat={1} />)).toBe('')
    setThread(dmKey(2))
    expect(renderToString(<SayPreview seat={1} />)).toContain('Visible in the chat.')
  })
})

describe('the quiet AgentDock', () => {
  it('no bubbles over the map, no Talk button, no cost chip on the table screen; the classic dock keeps them', () => {
    agentUi.set({ active: true, seats: [1, 2] })
    addEntry({ turn: 1, atAction: 0, from: 1, to: 'all', text: 'Never over the map.', kind: 'chat' })
    const quiet = renderToString(<AgentDock />)
    expect(quiet).not.toContain('ag-bubble')
    expect(quiet).not.toContain('ag-talk')
    expect(quiet).not.toContain('ag-cost')
    expect(quiet).not.toContain('Never over the map.')
    expect(quiet).toContain('quiet') // the thinking status stays, for screen readers
    const old = renderToString(<AgentDock legacy />)
    expect(old).toContain('ag-bubbles')
    expect(old).toContain('ag-cost')
    agentUi.set({ active: false, seats: [] })
  })
})
