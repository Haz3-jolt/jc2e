// The Chat tab (table talk, offers, promise ledger), the Trade tab's "Make an offer", and the Dock's Chat tab. Server-rendered: structure, privacy, wording.
import '../../engine/src/engine.js'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderToString } from 'preact-render-to-string'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { addEntry, addOffer, resetChat, setPromises, nextPromiseId } from '../src/agents/chat.js'
import { newPromise } from '../src/agents/ledger.js'
import { AskOffer, ChatBadge, ChatPanel, chatUi, unreadCount } from '../src/components/table/ChatPanel.js'
import { Dock } from '../src/components/table/Dock.js'
import { dock } from '../src/components/table/dock_state.js'
import { Negotiation } from '../src/components/Negotiation.js'
import { setManifest } from '../src/lib/assets.js'
import { freshDraft } from '../src/lib/tradeUi.js'
import { leaveGame, session, startGame, type NewGameSetup } from '../src/session.js'
import { ui } from '../src/ui.js'
import '../src/views/index.js'

const mp = join(import.meta.dirname, '../assets/manifest.json')
if (existsSync(mp)) setManifest(JSON.parse(readFileSync(mp, 'utf8')))

const NAMES = ['Hastings', 'Benyon', 'Walsh', 'Larkins']
const setup = (kinds: ('human' | 'bot' | 'agent')[]): NewGameSetup => ({
  scenario: '1710', mode: 'std', difficulty: 'normal', seed: 31, draftSetup: false, crownRandomDeal: false,
  seats: kinds.map((kind, i) => ({ name: NAMES[i]!, kind, family: NAMES[i]!.toLowerCase() })),
})
beforeEach(() => {
  resetChat()
  chatUi.set({ sub: 'talk', to: 'all', lastRead: 0, promise: false })
  startGame(setup(['human', 'agent', 'agent', 'bot']))
  session.set({ botsPaused: true })
})
afterEach(() => {
  leaveGame()
  resetChat()
  dock.set({ active: false, mode: 'open', sheet: 'half', narrow: false, dragH: null, winH: 900, autoFold: true, autoFolded: false })
  ui.set({ tab: 'log' })
})

describe('the talk', () => {
  it('shows public lines, my DMs, notices and chips, with the real family piece as the avatar', () => {
    addEntry({ turn: 1, atAction: 0, from: 1, to: 'all', text: 'A fine morning for trade.', kind: 'chat' })
    addEntry({ turn: 1, atAction: 0, from: 1, to: 0, text: 'Between us, Walsh is a thief.', kind: 'chat' })
    addEntry({ turn: 1, atAction: 0, from: 'system', to: 'all', text: 'Benyon gave £2 to Hastings', kind: 'notice', xfer: { from: 1, to: 0, cash: 2 } })
    const o = addOffer({ turn: 1, atAction: 0, from: 0, to: 1, ask: 'consent', text: 'consent please', paid: ['£1'], later: '', status: 'open' })
    addEntry({ turn: 1, atAction: 0, from: 0, to: 1, text: 'Consent please, and here is £1.', kind: 'offer', offer: o.id })
    const p = newPromise(nextPromiseId(), 1, 0, 0, 1, 'I will vote for your law')
    setPromises([p])
    addEntry({ turn: 1, atAction: 0, from: 0, to: 1, text: 'I will vote for your law', kind: 'chat', promise: p.id })
    const html = renderToString(<ChatPanel />)
    expect(html).toContain('Table talk')
    expect(html).toContain('A fine morning for trade.')
    expect(html).toContain('whispers to you')
    expect(html).toContain('ch-notice')
    expect(html).toContain('Benyon gave £2 to Hastings')
    expect(html).toContain('offer #1')
    expect(html).toContain('waiting for an answer')
    expect(html).toContain('promise, open')
    expect(html).toContain('pc-fam') // the wooden family piece
    expect(html).toContain('This is a promise')
    expect(html).toContain('Words bind nobody')
  })

  it('a DM between two other families is not shown, an agent-only line never is', () => {
    addEntry({ turn: 1, atAction: 0, from: 1, to: 2, text: 'Secret between Benyon and Walsh.', kind: 'chat' })
    addEntry({ turn: 1, atAction: 0, from: 'system', to: 1, text: 'AGENT ONLY LINE', kind: 'notice', agentOnly: true })
    addEntry({ turn: 1, atAction: 0, from: 2, to: 'all', text: 'Public from Walsh.', kind: 'chat' })
    const html = renderToString(<ChatPanel />)
    expect(html).toContain('Public from Walsh.')
    expect(html).not.toContain('Secret between')
    expect(html).not.toContain('AGENT ONLY LINE')
  })

  it('text is escaped: markup in a line is shown as text, never as elements', () => {
    addEntry({ turn: 1, atAction: 0, from: 1, to: 'all', text: '<img src=x onerror=alert(1)> hello', kind: 'chat' })
    const html = renderToString(<ChatPanel />)
    expect(html).not.toContain('<img src=x')
  })

  it('counts unread lines from others (not mine, not notices) and the badge shows them', () => {
    addEntry({ turn: 1, atAction: 0, from: 1, to: 'all', text: 'one', kind: 'chat' })
    addEntry({ turn: 1, atAction: 0, from: 0, to: 'all', text: 'mine', kind: 'chat' })
    addEntry({ turn: 1, atAction: 0, from: 'system', to: 'all', text: 'note', kind: 'notice' })
    expect(unreadCount(session.get(), 0)).toBe(1)
    expect(renderToString(<ChatBadge />)).toContain('1')
    expect(unreadCount(session.get(), 99)).toBe(0)
  })
})

describe('offers and the ledger', () => {
  it('the Offers section lists a swap as happening only if accepted, what was handed over for real, and what is only words', () => {
    addOffer({ turn: 1, atAction: 0, from: 0, to: 1, ask: 'consent to my nepotism', text: 't', paid: ['£2'], later: 'a vote next turn', at: { kind: 'hiring_consent', decider: 1 }, status: 'open' })
    addOffer({ turn: 1, atAction: 0, from: 0, to: 2, ask: '', text: 't', paid: [], later: '', swap: { from: 0, to: 2, give: { cash: 2, enterprises: [], shares: 0, promises: [], blackmail: [], firmShares: [] }, get: { cash: 1, enterprises: [], shares: 0, promises: [], blackmail: [], firmShares: [] } }, swapText: 'Hastings gives £2; Walsh gives £1', status: 'accepted' })
    chatUi.set({ sub: 'offers' })
    const html = renderToString(<ChatPanel />)
    expect(html).toContain('Handed over now')
    expect(html).toContain('(binding)')
    expect(html).toContain('(words only)')
    expect(html).toContain('hiring consent')
    expect(html).toContain('happens only if accepted')
    expect(html).toContain('Withdraw') // my own open offer
  })

  it('the Promises section shows each promise with its status and who checks it, a record per family, and mark buttons for my own open ones only', () => {
    const a = newPromise(nextPromiseId(), 1, 0, 0, 'all', 'We are friends forever')
    const b = { ...newPromise(nextPromiseId(), 1, 0, 1, 'all', 'I will vote for the law'), status: 'broken' as const, by: 'auto' as const, note: 'voted against' }
    const dm = newPromise(nextPromiseId(), 1, 0, 2, 3, 'I will give you £4 next turn')
    setPromises([a, b, dm])
    chatUi.set({ sub: 'promises' })
    const html = renderToString(<ChatPanel />)
    expect(html).toContain('Public record')
    expect(html).toContain('We are friends forever')
    expect(html).toContain('A word: not checkable')
    expect(html).toContain('broken (checked)')
    expect(html).toContain('voted against')
    expect(html).toContain('kept 0, broken 1')
    expect(html).toContain('Mark kept') // mine
    expect(html.match(/Mark kept/g)!.length).toBe(1)
    expect(html).not.toContain('give you £4') // a private promise between Walsh and Larkins
  })
})

describe('make an offer (Trade tab)', () => {
  it('is a first-class form in the Trade tab: who, what is asked, the decision, the real sweetener, the later leg and its promise', () => {
    const html = renderToString(<Negotiation />)
    expect(html).toContain('Make an offer')
    expect(html).toContain('In exchange for')
    expect(html).toContain('Consent to my nepotism')
    expect(html).toContain('hand over')
    expect(html).toContain('talk only')
    expect(html).toContain('Make the offer to')
  })
  it('names an AI player and warns that a rule bot does not read talk', () => {
    const html = renderToString(<AskOffer me={0} draft={freshDraft(0)} />)
    expect(html).toContain('Benyon (AI)')
    const bot = renderToString(<AskOffer me={0} draft={{ ...freshDraft(0), other: 3 }} />)
    expect(bot).toContain('rule bot')
  })
})

describe('the dock', () => {
  it('has no Chat tab any more (the chat is the messenger popover): Log and Trade only; the old tab id falls back to the Log', () => {
    dock.set({ active: true })
    const html = renderToString(<Dock />)
    expect(html).not.toMatch(/role="tab"[^>]*>Chat/)
    expect(html).toMatch(/role="tab"[^>]*>Log/)
    ui.set({ tab: 'chat' })
    const chat = renderToString(<Dock />)
    expect(chat).not.toContain('ch-compose')
    expect(chat).toMatch(/aria-selected="true"[^>]*>Log/)
    ui.set({ tab: 'log' })
  })
})
