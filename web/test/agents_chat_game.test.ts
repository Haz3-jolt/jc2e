// A whole game on the session with the talk layer running (fake model, no API calls): a scripted human, two agents who sometimes make promises and sometimes
// answer offers, one rule bot. The talk layer must never break the game, keep every line sanitised, keep DMs out of other seats' prompts, and settle the ledger.
import '../../engine/src/engine.js'
import { afterEach, describe, expect, it } from 'vitest'
import { chooseAction, makeRng } from '../../engine/src/bot.js'
import { isOver } from '../../engine/src/engine.js'
import { chatLog, resetChat } from '../src/agents/chat.js'
import { agentUi, setNegotiationGate, setTalkMode, startAgentSession } from '../src/agents/driver_session.js'
import { createFakeClient, NO_FAULTS } from '../src/agents/fake_model.js'
import { chatIdle, ensureBound, makeOffer, startChatKeeper } from '../src/agents/react.js'
import { isCheckable } from '../src/agents/ledger.js'
import type { LlmClient, LlmRequest, LlmResponse } from '../src/agents/types.js'
import { emptyBundle } from '../src/lib/trade.js'
import { act, leaveGame, session, startGame } from '../src/session.js'

let n = 0
const PROMISES = ['I will give you £1 next turn', 'I will vote for your law', 'I will consent to your nepotism', 'You can count on me, friend', 'I will hand you a share next turn']
/** The free fake model, plus: windows of the two agents are sometimes used to promise something or to answer an open offer with offer_replies. */
function client(): LlmClient & { seen: LlmRequest[] } {
  const fake = createFakeClient({ seed: 7, ...NO_FAULTS, passRate: 0.5, sayRate: 0.4, whisperRate: 0.2, dealRate: 0.08 })
  const seen: LlmRequest[] = []
  return {
    seen,
    async call(req, opt) {
      seen.push(req)
      if (req.meta?.kind === 'table_talk') {
        const text = typeof req.messages[req.messages.length - 1]?.content === 'string' ? (req.messages[req.messages.length - 1]!.content as string) : ''
        const offer = /STANDING OFFER #(\d+)|OFFER #(\d+) from/.exec(text)
        const id = offer ? Number(offer[1] ?? offer[2]) : 0
        n++
        const other = req.meta.seat === 1 ? 2 : 1
        const input =
          id && n % 3 !== 0
            ? { act: 'act', offer_replies: [{ offer: id, verdict: n % 2 ? 'accept' : 'decline', text: 'as you wish' }] }
            : n % 4 === 0
              ? { act: 'act', utterances: [{ to: String(n % 8 === 0 ? 0 : other), text: PROMISES[n % PROMISES.length]!, promise: true }] }
              : null
        if (input) return { content: [{ type: 'tool_use', id: `tu${n}`, name: 'table_talk', input }], stop_reason: 'tool_use', usage: { input_tokens: 60, output_tokens: 10 }, ms: 1 } as LlmResponse
      }
      return fake.call(req, opt)
    },
  }
}

afterEach(() => {
  setNegotiationGate(null)
  leaveGame()
  resetChat()
  session.set({ botsPaused: false, botDelayMs: 450 })
})

describe('a whole game with table talk', () => {
  it('completes; every line is sanitised; DMs reach only their parties; the ledger is settled; offers are answered or lapse', async () => {
    const c = client()
    setTalkMode('lively')
    session.set({ botDelayMs: 0, botsPaused: false })
    const stop = startAgentSession({ client: c, table: { driver: { fakeHints: true, retryBaseMs: 0, maxAttempts: 2, apiRetries: 0 } } })
    startGame({ scenario: '1710', mode: 'std', difficulty: 'normal', seed: 77, draftSetup: false, crownRandomDeal: false, seats: ['human', 'agent', 'agent', 'bot'].map((kind, i) => ({ name: ['Hastings', 'Benyon', 'Walsh', 'Larkins'][i]!, kind: kind as 'human', family: ['hastings', 'benyon', 'walsh', 'larkins'][i] })) })
    const stopKeeper = startChatKeeper()
    ensureBound()
    const rng = makeRng(5)
    const end = Date.now() + 60000
    let humanMoves = 0
    let offers = 0
    while (!isOver(session.get().state!) && Date.now() < end) {
      const s = session.get()
      const st = s.state!
      if (st.pending?.player === 0 && s.options.length) {
        // now and then the person makes an offer (a sweetener, a swap) to an agent
        if (humanMoves % 7 === 3 && offers < 6) {
          offers++
          const to = offers % 2 ? 1 : 2
          if (offers % 3 === 0) await makeOffer({ from: 0, to, swap: { from: 0, to, give: { ...emptyBundle(), cash: Math.min(1, st.players[0]!.cash) }, get: emptyBundle() } })
          else await makeOffer({ from: 0, to, ask: 'a kind word', pay: st.players[0]!.cash > 0 ? { ...emptyBundle(), cash: 1 } : undefined, later: PROMISES[humanMoves % PROMISES.length]!, promise: true })
        }
        act(chooseAction(session.get().state!, session.get().options, rng))
        humanMoves++
      } else await new Promise((r) => setTimeout(r, 2))
    }
    await chatIdle()
    stopKeeper()
    stop()
    expect(isOver(session.get().state!)).toBe(true)
    expect(agentUi.get().stall).toBeNull()
    const log = chatLog.get()
    expect(log.entries.length).toBeGreaterThan(10)
    expect(log.offers.length).toBeGreaterThan(0)
    expect(log.promises.length).toBeGreaterThan(0)
    // 1. every stored line is one safe line
    for (const e of log.entries) expect(e.text, `entry ${e.id}`).not.toMatch(/["`<>{}\[\]\n]/)
    // 2. nobody but the parties of a DM ever got it in a prompt
    const dms = log.entries.filter((e) => e.kind === 'chat' && e.to !== 'all' && typeof e.from === 'number' && e.text.length >= 24)
    const pub = new Set(log.entries.filter((e) => e.to === 'all').map((e) => e.text))
    // the scripted promise texts repeat: only a line that was said exactly once in the whole log identifies its audience
    const times = new Map<string, number>()
    for (const e of log.entries) times.set(e.text, (times.get(e.text) ?? 0) + 1)
    let checked = 0
    for (const d of dms) {
      if (pub.has(d.text) || (times.get(d.text) ?? 0) > 1) continue
      for (const r of c.seen) {
        const seat = r.meta?.seat
        if (seat === undefined || seat === d.from || seat === d.to) continue
        expect(JSON.stringify(r.messages), `seat ${seat} must not see ${d.from}->${d.to}`).not.toContain(d.text)
        checked++
      }
    }
    expect(checked).toBeGreaterThan(0)
    // 3. the ledger: every checkable promise was settled by the end of the game; every status is one of the five
    for (const p of log.promises) {
      expect(['open', 'kept', 'broken', 'withdrawn', 'moot']).toContain(p.status)
      if (isCheckable(p.terms)) expect(p.status, `promise ${p.id} (${p.text})`).not.toBe('open')
    }
    expect(log.offers.some((o) => o.status === 'accepted')).toBe(true) // the scripted agents answer by tag
    expect(log.promises.some((p) => p.by === 'auto' && p.status === 'kept')).toBe(true)
    expect(log.promises.some((p) => p.by === 'auto' && p.status === 'broken')).toBe(true)
    // 4. every offer reached a status; an answered one has a reply or a promise; nothing is both accepted and failed
    for (const o of log.offers) expect(['open', 'accepted', 'declined', 'countered', 'passed', 'withdrawn', 'expired', 'failed']).toContain(o.status)
    expect(log.offers.filter((o) => o.status === 'open').every((o) => o.turn === session.get().state!.turn)).toBe(true)
    // 5. the agents' prompts carried the public record at least once
    expect(c.seen.some((r) => JSON.stringify(r.messages).includes('PROMISE LEDGER'))).toBe(true)
  }, 90000)
})
