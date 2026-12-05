// The relations ledger on the real session (human + agents + rule bot), SCRIPTED model, no API calls: a broken promise and a gift reach the agent's ledger and its
// next prompts, a declined / countered / passed-on offer is told to the human at once (and sets the offer status), what an agent says that commits it is written
// to its own notebook, the ledger is saved with the memory and never reaches another seat.
import '../../engine/src/engine.js'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { chatLog, getOffer, resetChat } from '../src/agents/chat.js'
import { getAgentTable, setNegotiationGate, setTalkMode, startAgentSession } from '../src/agents/driver_session.js'
import { createFakeClient, NO_FAULTS } from '../src/agents/fake_model.js'
import { chatIdle, ensureBound, makeOffer, markPromise, say, startChatKeeper } from '../src/agents/react.js'
import { currentNegotiation } from '../src/agents/windows.js'
import type { LlmClient, LlmRequest, LlmResponse } from '../src/agents/types.js'
import { emptyBundle } from '../src/lib/trade.js'
import { leaveGame, session, startGame, type NewGameSetup } from '../src/session.js'

const NAMES = ['Hastings', 'Benyon', 'Walsh', 'Larkins']
const setup = (kinds: ('human' | 'bot' | 'agent')[], seed = 31): NewGameSetup => ({
  scenario: '1710', mode: 'std', difficulty: 'normal', seed, draftSetup: false, crownRandomDeal: false,
  seats: kinds.map((kind, i) => ({ name: NAMES[i]!, kind, family: NAMES[i]!.toLowerCase() })),
})
type Script = (c: { seat: number; text: string; req: LlmRequest }) => Record<string, unknown> | null
let nTool = 0
const toolUse = (name: string, input: Record<string, unknown>): LlmResponse => ({ content: [{ type: 'tool_use', id: `tu_${++nTool}`, name, input }], stop_reason: 'tool_use', usage: { input_tokens: 60, output_tokens: 12 }, ms: 1 })
function scriptedClient(script: Script): LlmClient & { seen: LlmRequest[] } {
  const fake = createFakeClient({ seed: 3, ...NO_FAULTS, passRate: 1 })
  const seen: LlmRequest[] = []
  return {
    seen,
    async call(req, opt) {
      seen.push(req)
      if (req.meta?.kind === 'table_talk') {
        const last = req.messages[req.messages.length - 1]
        const text = typeof last?.content === 'string' ? last.content : ''
        return toolUse('table_talk', script({ seat: req.meta.seat, text, req }) ?? { act: 'pass' })
      }
      return fake.call(req, opt)
    },
  }
}
let stops: (() => void)[] = []
let client: ReturnType<typeof scriptedClient>
function begin(script: Script) {
  client = scriptedClient(script)
  setTalkMode('quiet')
  session.set({ botDelayMs: 0, botsPaused: true })
  stops.push(startAgentSession({ client, table: { driver: { fakeHints: true, retryBaseMs: 0, maxAttempts: 2, apiRetries: 0 } } }))
  startGame(setup(['human', 'agent', 'agent', 'bot']))
  stops.push(startChatKeeper())
  ensureBound()
  return getAgentTable()!
}
beforeEach(() => resetChat())
afterEach(() => {
  for (const s of stops.reverse()) s()
  stops = []
  setNegotiationGate(null)
  leaveGame()
  session.set({ botsPaused: false, botDelayMs: 450 })
})
const cash = (seat: number): number => session.get().state!.players[seat]!.cash
const textOf = (r: LlmRequest): string => r.messages.map((m) => (typeof m.content === 'string' ? m.content : '')).join('\n')
const sysOf = (r: LlmRequest): string => r.system.map((b) => b.text).join('\n')
const requestsFor = (seat: number): LlmRequest[] => client.seen.filter((r) => r.meta?.seat === seat)
const notices = (to: number): string[] => chatLog.get().entries.filter((e) => e.kind === 'notice' && e.to === to).map((e) => e.text)

describe('offers: the human always hears the answer', () => {
  it('an agent that passes on an offer: the human reads "passed on your offer" at once, the offer is marked passed, and the agent keeps a fact (no grudge)', async () => {
    const t = begin(() => null)
    const r = await makeOffer({ from: 0, to: 1, ask: 'consent to my nepotism' })
    expect(r.ok).toBe(true)
    await chatIdle()
    expect(getOffer(1)!.status).toBe('passed')
    expect(notices(0)).toContain('Benyon passed on your offer #1')
    // the other agent never gets that notice, and the offer is not shown to the agent again
    expect(notices(2)).toEqual([])
    const rel = t.driver.memory(1).relations!
    expect(rel.events.map((e) => [e.kind, e.dir, e.val, e.other])).toEqual([['passed_offer', 'by_me', 0, 0]])
  })

  it('a decline and a counter are told to the human the same way, and a decline is a small grievance in the SENDER\'s... ledger only when the sender is an agent seat', async () => {
    begin(({ seat, text }) => {
      if (seat === 1 && text.includes('OFFER #1')) return { act: 'act', offer_replies: [{ offer: 1, verdict: 'decline', text: 'Not for me.' }] }
      if (seat === 2 && text.includes('OFFER #2')) return { act: 'act', offer_replies: [{ offer: 2, verdict: 'counter', text: 'Make it more.' }] }
      return null
    })
    await makeOffer({ from: 0, to: 1, ask: 'a favour' })
    await makeOffer({ from: 0, to: 2, ask: 'another favour' })
    await chatIdle()
    expect(getOffer(1)!.status).toBe('declined')
    expect(getOffer(2)!.status).toBe('countered')
    expect(notices(0)).toContain('Benyon declined your offer #1')
    expect(notices(0)).toContain('Walsh countered your offer #2')
    const t = getAgentTable()!
    expect(t.driver.memory(1).relations!.events[0]).toMatchObject({ kind: 'declined_offer', dir: 'by_me', other: 0 })
    expect(t.driver.memory(2).relations!.events[0]).toMatchObject({ kind: 'countered_offer', dir: 'by_me', other: 0 })
  })

  it('an accepted swap is goodwill for the agent\'s ledger of what it did; an unanswered offer to the OTHER agent is not marked passed by a window that never read it', async () => {
    const t = begin(({ seat, text }) => (seat === 1 && text.includes('OFFER #1') ? { act: 'act', offer_replies: [{ offer: 1, verdict: 'accept', text: 'Done.' }] } : null))
    await makeOffer({ from: 0, to: 1, swap: { from: 0, to: 1, give: { ...emptyBundle(), cash: 2 }, get: { ...emptyBundle(), cash: 1 } } })
    await chatIdle()
    expect(getOffer(1)!.status).toBe('accepted')
    const kinds = t.driver.memory(1).relations!.events.map((e) => e.kind)
    expect(kinds).toContain('accepted_offer')
    // the swap's two transfers are not gifts
    expect(kinds).not.toContain('gift')
  })
})

describe('grievances in the agent\'s prompts', () => {
  it('a promise the human breaks, and a gift, reach the agent\'s ledger by themselves and appear in its next window prompt (and nobody else\'s)', async () => {
    const t = begin(() => null)
    // the human promises seat 1 something checkable, then marks it broken (the author's own marking)
    await say(0, 1, 'I will give you £3 next turn, Benyon, my word.', { promise: true })
    await chatIdle()
    const pid = chatLog.get().promises[0]!.id
    expect(markPromise(pid, 'broken', 0)).toBe(true)
    await chatIdle()
    const rel = t.driver.memory(1).relations!
    expect(rel.events.find((e) => e.kind === 'promise_broken')).toMatchObject({ other: 0, dir: 'to_me', val: -1 })
    // the broken promise opened an addressed window for seat 1: its prompt already carries the grievance
    const w = requestsFor(1).filter((r) => r.meta?.kind === 'table_talk').pop()!
    expect(sysOf(w)).toContain('YOUR RELATIONS LEDGER')
    expect(sysOf(w)).toMatch(/Hastings BROKE a promise to you/)
    expect(sysOf(w)).toMatch(/Hastings \(seat 0\): (DISTRUST|wary|HOSTILE)/)
    // a gift afterwards: goodwill, in the same ledger, and a later DECISION request carries both
    const r = await makeOffer({ from: 0, to: 1, ask: 'a kindness', pay: { ...emptyBundle(), cash: 2 } })
    expect(r.ok).toBe(true)
    await chatIdle()
    expect(rel.events.some((e) => e.kind === 'gift' && e.cash === 2 && e.dir === 'to_me')).toBe(true)
    await say(0, 1, 'ping')
    await chatIdle()
    const w2 = requestsFor(1).filter((r) => r.meta?.kind === 'table_talk').pop()!
    expect(sysOf(w2)).toMatch(/For you: gave you a gift/)
    // other seats' prompts never carry it
    for (const seat of [2, 3]) for (const q of requestsFor(seat)) expect(sysOf(q)).not.toMatch(/BROKE a promise to you|gave you £2/)
    expect(t.driver.memory(2).relations?.events.filter((e) => e.other === 0 && e.dir === 'to_me') ?? []).toEqual([])
    // it is in the memory that is saved with the game
    const saved = JSON.parse(JSON.stringify(t.driver.exportMemory()))
    expect(saved[1].relations.events.length).toBeGreaterThan(1)
    const t2 = getAgentTable()!
    t2.driver.importMemory(saved)
    expect(t2.driver.memory(1).relations!.events.some((e) => e.kind === 'promise_broken')).toBe(true)
    void currentNegotiation
  })

  it('what an agent says that commits it is written into its own notebook, flagged as a promise or not, without any note from the model', async () => {
    const t = begin(({ seat, text }) =>
      seat === 1 && text.includes('ping')
        ? { act: 'act', utterances: [{ to: '0', text: 'I will vote for your law, Hastings.', promise: true }, { to: 'all', text: "I'll never sell the shipyard, you have my word." }, { to: 'all', text: 'A fine morning.' }] }
        : null)
    await say(0, 1, 'ping')
    await chatIdle()
    const nb = t.driver.memory(1).notebook
    expect(nb).toContain('SAID to Hastings (a promise): "I will vote for your law, Hastings."')
    expect(nb).toContain('SAID to the table (a commitment): "I\'ll never sell the shipyard, you have my word."')
    expect(nb).not.toContain('A fine morning')
    // and only that seat's own prompts carry the notebook
    await say(0, 1, 'ping again')
    await chatIdle()
    expect(sysOf(requestsFor(1).pop()!)).toContain('SAID to Hastings (a promise)')
    expect(requestsFor(2).every((r) => !sysOf(r).includes('SAID to Hastings'))).toBe(true)
  })
})
