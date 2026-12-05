// LLM agent runtime (memory, tools, request building, retries / fallback, deals, windows, budget). Fake / scripted models only: no network, no cost.
import '../../engine/src/engine.js'
import { describe, expect, it } from 'vitest'
import { chooseAction, makeRng } from '../../engine/src/bot.js'
import { apply, isOver, legalActions, legalSideActions, newGame } from '../../engine/src/engine.js'
import type { Action, GameState } from '../../engine/src/types.js'
import { createFakeClient, NO_FAULTS } from '../src/agents/fake_model.js'
import { grudgePersonaText } from '../src/agents/grudge.js'
import { MEMORY_LIMITS, addLedger, applyNote, memoryPrompt, needsSummary, recordDecision, rollTurn, sanitizeMemory, summarizeRecap } from '../src/agents/memory.js'
import { makeTable, personaPrompt } from '../src/agents/persona.js'
import { DECIDE_TOOL, HIGH_STAKES, TALK_TOOL, TOOLS, callShape, createAgentDriver, staticSystemText, thinkingFor } from '../src/agents/runtime.js'
import { LlmError, newMemory } from '../src/agents/types.js'
import type { AgentSeatConfig, ChatMessage, DecideHelpers, LlmClient, LlmContentBlock, LlmRequest, LlmResponse } from '../src/agents/types.js'
import { describeDecision } from '../src/agents/view_text.js'

// ───────────────────────────── helpers ─────────────────────────────
const cfg = (seed = 3, n = 4) => ({ scenario: '1710', players: n, seed }) as const
function seatsFor(n: number, model: 'claude-sonnet-5-5' | 'claude-haiku-5-5' = 'claude-sonnet-5-5'): AgentSeatConfig[] {
  return makeTable(11, n).map((persona, seat) => ({ seat, persona, model }))
}
/** Play bot moves until `pred` holds for the pending decision; returns that state. */
function reach(pred: (s: GameState) => boolean, seed = 3, n = 4, max = 3000): GameState {
  let s = newGame(cfg(seed, n))
  const rng = makeRng(seed + 1)
  for (let i = 0; i < max && !isOver(s); i++) {
    if (s.pending && pred(s)) return s
    s = apply(s, chooseAction(s, legalActions(s), rng)).state
  }
  throw new Error('predicate never held')
}
const multi = (s: GameState): boolean => !!s.pending && s.pending.player !== null && legalActions(s).filter((a) => a.player === s.pending!.player).length > 2
/** A deal the seat can make right now, as the answer object that selects it and the engine action it stands for (null when none is offered). */
function dealOf(s: GameState, seat: number): { answer: Record<string, unknown>; action: Action; n: number } | null {
  const dt = describeDecision(s, seat, legalActions(s).filter((a) => a.player === seat), legalSideActions(s))
  for (const a of legalSideActions(s)) {
    if (a.player !== seat) continue
    const enc = dt.encode(a)
    if (enc && typeof enc === 'object' && typeof enc.choice === 'number' && enc.choice > dt.mainCount) return { answer: enc as Record<string, unknown>, action: a, n: enc.choice }
  }
  return null
}
const resp = (content: LlmContentBlock[], extra: Partial<LlmResponse> = {}): LlmResponse => ({
  content, stop_reason: content.some((b) => b.type === 'tool_use') ? 'tool_use' : 'end_turn', usage: { input_tokens: 1000, output_tokens: 50, cache_read_input_tokens: 20000, cache_creation_input_tokens: 0 }, ms: 1, ...extra,
})
const toolUse = (name: string, input: Record<string, unknown>, id = 'tu1'): LlmContentBlock => ({ type: 'tool_use', id, name, input })
/** A client that answers from a script of functions (the last one repeats). */
function scripted(steps: ((req: LlmRequest, n: number) => LlmResponse | Error)[]): LlmClient & { reqs: LlmRequest[] } {
  const reqs: LlmRequest[] = []
  return {
    reqs,
    async call(req) {
      reqs.push(req)
      const f = steps[Math.min(reqs.length - 1, steps.length - 1)]!
      const r = f(req, reqs.length)
      if (r instanceof Error) throw r
      return r
    },
  }
}
const helpers = (over: Partial<DecideHelpers> = {}): DecideHelpers => ({ applySide: () => null, chat: [], actionCount: 0, ...over })
const opts = (extra: Record<string, unknown> = {}) => ({ retryBaseMs: 0, ...extra })
const textOf = (r: LlmRequest): string => r.messages.map((m) => (typeof m.content === 'string' ? m.content : JSON.stringify(m.content))).join('\n')

// ───────────────────────────── memory ─────────────────────────────
describe('memory', () => {
  it('PLAN notes replace the plan, other notes append dated lines, all bounded', () => {
    const m = newMemory()
    applyNote(m, 'PLAN: win through Parliament', 1)
    applyNote(m, 'Walsh promised me 3 votes', 1)
    applyNote(m, 'PLAN: switch to shipping', 2)
    expect(m.notebook.split('\n')[0]).toBe('PLAN: switch to shipping')
    expect(m.notebook).toContain('T1: Walsh promised me 3 votes')
    expect(m.notebook).not.toContain('Parliament')
    for (let i = 0; i < 80; i++) applyNote(m, `line ${i} ` + 'x'.repeat(200), 3)
    expect(m.notebook.length).toBeLessThanOrEqual(MEMORY_LIMITS.notebookChars)
    expect(m.notebook).toContain('PLAN: switch to shipping')
    expect(m.notebook).toContain('line 79')
    expect(m.notebook).not.toContain('line 0 ')
    expect(applyNote(m, 'y'.repeat(5000), 4).length).toBe(MEMORY_LIMITS.noteChars)
    expect(applyNote(m, '   ', 4)).toBe('')
    expect(applyNote(m, 42, 4)).toBe('')
  })
  it('rolls decisions into one recap line per turn and summarises the oldest half past the limit', async () => {
    const m = newMemory()
    recordDecision(m, 1, 'family_action: Buy a shipyard (£3)')
    recordDecision(m, 1, 'hiring_vote: yes')
    expect(rollTurn(m, 1)).toBe(false)
    expect(rollTurn(m, 2)).toBe(true)
    expect(m.recap).toEqual(['T1: family_action: Buy a shipyard; hiring_vote: yes'])
    expect(m.lastDecisions).toEqual([])
    for (let t = 2; t < 30; t++) {
      recordDecision(m, t, `family_action: do thing ${t}`)
      rollTurn(m, t + 1)
    }
    expect(needsSummary(m)).toBe(true)
    const n = m.recap.length
    const fake = createFakeClient({ seed: 1, ...NO_FAULTS })
    const u = await summarizeRecap(m, fake)
    expect(u.inTok).toBeGreaterThan(0)
    expect(m.recap.length).toBeLessThan(n)
    expect(m.recap[0]).toMatch(/^EARLIER \(T1-\d+\)/)
    expect(fake.requests[0]!.model).toBe('claude-haiku-5-5')
    // a failing summary call degrades to a deterministic join
    const m2 = { ...m, recap: Array.from({ length: 30 }, (_, i) => `T${i + 1}: x`) }
    await summarizeRecap(m2, { call: async () => { throw new LlmError('down', 503, true) } })
    expect(m2.recap[0]).toMatch(/^EARLIER/)
  })
  it('memoryPrompt is deterministic text and sanitizeMemory repairs junk', () => {
    const m = newMemory()
    applyNote(m, 'PLAN: p', 1)
    addLedger(m, { turn: 1, kind: 'promise', text: 'told Walsh: I will vote with you' })
    expect(memoryPrompt(m)).toBe(memoryPrompt(JSON.parse(JSON.stringify(m))))
    expect(memoryPrompt(m)).toContain('Standing plan: p')
    expect(memoryPrompt(m)).toContain('promise: told Walsh')
    const bad = sanitizeMemory({ notebook: 5, recap: ['a', 3], ledger: [{ text: 1 }, { text: 'ok', kind: 'zzz', turn: 2 }], calls: 'x', usage: { inTok: 4 } })
    expect(bad.notebook).toBe('')
    expect(bad.recap).toEqual(['a'])
    expect(bad.ledger).toEqual([{ turn: 2, kind: 'note', text: 'ok' }])
    expect(bad.usage.inTok).toBe(4)
    expect(sanitizeMemory(null).calls).toBe(0)
  })
})

// ───────────────────────────── tools and call shapes ─────────────────────────────
describe('tools and API parameters', () => {
  it('the tool list is one fixed constant of two tools', () => {
    expect(TOOLS.map((t) => t.name)).toEqual(['decide', 'table_talk'])
    expect(JSON.stringify(TOOLS)).toBe(JSON.stringify([DECIDE_TOOL, TALK_TOOL]))
  })
  it('the fixed decide schema names every parameter any real decision can take', () => {
    const props = new Set(Object.keys((DECIDE_TOOL.input_schema as { properties: object }).properties))
    const talkProps = new Set(Object.keys(((TALK_TOOL.input_schema as any).properties.deals.items as { properties: object }).properties))
    const seen = new Set<string>()
    let s = newGame(cfg(5, 4))
    const rng = makeRng(9)
    for (let i = 0; i < 700 && !isOver(s); i++) {
      const o = legalActions(s)
      const sd = legalSideActions(s)
      for (const seat of [0, 1, 2, 3]) for (const c of describeDecision(s, seat, o, sd).choices) for (const p of c.params ?? []) seen.add(p.name)
      s = apply(s, chooseAction(s, o, rng)).state
    }
    expect(seen.size).toBeGreaterThan(3)
    for (const p of seen) {
      expect(props.has(p), `decide schema lacks ${p}`).toBe(true)
      expect(talkProps.has(p), `table_talk deals lack ${p}`).toBe(true)
    }
  })
  it('Sonnet 5.5 never gets disabled thinking or a forced tool; Haiku 5.5 may', () => {
    for (const k of ['off', 'low', 'medium', 'high'] as const) {
      const c = callShape('claude-sonnet-5-5', k)
      expect(c.thinking).not.toEqual({ type: 'disabled' })
      expect(c.canForce).toBe(false)
      expect(c.max_tokens).toBeLessThanOrEqual(16000)
    }
    expect(callShape('claude-sonnet-5-5', 'off').thinking).toEqual({ type: 'between_tools' })
    expect(callShape('claude-haiku-5-5', 'off')).toMatchObject({ thinking: { type: 'disabled' }, canForce: true })
    expect(callShape('claude-haiku-5-5', 'low').canForce).toBe(false)
    const [sonnet, haiku] = [seatsFor(2)[0]!, { ...seatsFor(2)[1]!, model: 'claude-haiku-5-5' as const }]
    expect(thinkingFor(sonnet, 'parl_vote')).toBe('medium')
    expect(thinkingFor(sonnet, 'hiring_vote')).toBe('medium')
    expect(thinkingFor(sonnet, 'pres_trade_spend')).toBe('low')
    expect(thinkingFor(haiku, 'family_action')).toBe('low')
    expect(thinkingFor(haiku, 'london_pick')).toBe('off')
    expect(thinkingFor({ ...sonnet, thinking: { base: 'high' } }, 'london_pick')).toBe('high')
  })
})

// ───────────────────────────── decide ─────────────────────────────
describe('decide', () => {
  it('builds the three-block system prompt and a deterministic request', async () => {
    const s = reach(multi)
    const seat = s.pending!.player!
    const client = createFakeClient({ seed: 1, ...NO_FAULTS })
    const seats = seatsFor(4)
    const d = createAgentDriver({ seats, client, ...opts() })
    const r = await d.decide(s, seat, legalActions(s), legalSideActions(s), helpers())
    expect(r.fallback).toBeNull()
    const req = client.requests[0]!
    expect(req.system).toHaveLength(3)
    expect(req.system[0]).toMatchObject({ cache: true })
    expect(req.system[0]!.text).toBe(staticSystemText())
    expect(req.system[1]).toEqual({ text: personaPrompt(seats[seat]!.persona) + '\n\n' + grudgePersonaText(seats[seat]!.persona), cache: true }) // the persona block, plus how this persona carries a grudge (grudge.ts)
    expect(req.system[2]!.text).toContain('## YOUR RELATIONS LEDGER') // every decision prompt carries the seat's relations ledger
    expect(req.system[2]!.cache).toBeFalsy()
    expect(req.tools).toBe(TOOLS)
    expect(req.tool_choice).toEqual({ type: 'auto' }) // Sonnet 5.5 rejects forced tool use
    expect(req.thinking).toBeTruthy()
    expect(req.messages).toHaveLength(1)
    const text = textOf(req)
    expect(text).toContain('## THE DECISION')
    expect(text).toContain('OPTIONS (these end your decision)')
    expect(text).not.toMatch(/\d{4}-\d{2}-\d{2}T/) // no timestamps
    // same input, same bytes
    const client2 = createFakeClient({ seed: 1, ...NO_FAULTS })
    const d2 = createAgentDriver({ seats, client: client2, ...opts() })
    await d2.decide(s, seat, legalActions(s), legalSideActions(s), helpers())
    expect(JSON.stringify(client2.requests[0])).toBe(JSON.stringify(req))
    expect(d.usage().total.inTok + d.usage().total.cacheWrite).toBeGreaterThan(0)
    expect(d.memory(seat).calls).toBe(1)
  })

  it('Haiku with thinking off forces the decide tool', async () => {
    const s = reach((st) => multi(st) && !HIGH_STAKES.test(st.pending!.kind))
    const seat = s.pending!.player!
    const client = createFakeClient({ seed: 1, ...NO_FAULTS })
    const d = createAgentDriver({ seats: seatsFor(4, 'claude-haiku-5-5'), client, ...opts() })
    await d.decide(s, seat, legalActions(s), legalSideActions(s), helpers())
    expect(client.requests[0]!.tool_choice).toEqual({ type: 'tool', name: 'decide' })
    expect(client.requests[0]!.thinking).toEqual({ type: 'disabled' })
  })

  it('a decision with one option never calls the model', async () => {
    let s: GameState | null = null
    let seat = 0
    let t = newGame(cfg(4, 4))
    const rng = makeRng(2)
    for (let i = 0; i < 2000 && !isOver(t) && !s; i++) {
      if (t.pending && t.pending.player !== null) {
        const dt = describeDecision(t, t.pending.player, legalActions(t), legalSideActions(t))
        if (dt.forced) { s = t; seat = t.pending.player; break }
      }
      t = apply(t, chooseAction(t, legalActions(t), rng)).state
    }
    if (!s) return // no forced decision in this game: covered by the full-game test
    const client = scripted([() => new Error('must not be called')])
    const d = createAgentDriver({ seats: seatsFor(4), client, ...opts() })
    const r = await d.decide(s, seat, legalActions(s), legalSideActions(s), helpers())
    expect(r.forced).toBe(true)
    expect(client.reqs).toHaveLength(0)
    expect(r.calls).toBe(0)
    expect(d.stats.forced).toBe(1)
  })

  it('repairs an invalid answer with the error text, then accepts', async () => {
    const s = reach(multi)
    const seat = s.pending!.player!
    const dt = describeDecision(s, seat, legalActions(s), legalSideActions(s))
    const client = scripted([
      () => resp([{ type: 'thinking', thinking: '', signature: 'sig' }, toolUse('decide', { choice: 9999 })]),
      () => resp([toolUse('decide', { choice: 1, note: 'PLAN: keep calm', say: 'Hello table' }, 'tu2')]),
    ])
    const d = createAgentDriver({ seats: seatsFor(4), client, ...opts() })
    const r = await d.decide(s, seat, legalActions(s), legalSideActions(s), helpers())
    expect(r.fallback).toBeNull()
    expect(r.retries).toBe(1)
    expect(r.calls).toBe(2)
    expect(r.choice).toBe(1)
    expect(r.note).toBe('PLAN: keep calm')
    expect(r.say).toEqual([{ to: 'all', text: 'Hello table', kind: 'chat', promise: undefined }])
    expect(d.memory(seat).notebook).toBe('PLAN: keep calm')
    // the second request replays the first assistant turn untouched (thinking block included) and answers its tool_use with the error
    const second = client.reqs[1]!
    expect(second.messages).toHaveLength(3)
    expect(second.messages[1]!.role).toBe('assistant')
    expect((second.messages[1]!.content as LlmContentBlock[])[0]).toEqual({ type: 'thinking', thinking: '', signature: 'sig' })
    const tr = (second.messages[2]!.content as LlmContentBlock[])[0] as { type: string; is_error?: boolean; content: string; tool_use_id: string }
    expect(tr).toMatchObject({ type: 'tool_result', is_error: true, tool_use_id: 'tu1' })
    expect(tr.content).toContain('there is no option 9999')
    expect(dt.mainCount).toBeGreaterThan(1)
  })

  it('a text-only answer is repaired; three failures fall back to the rule bot (flagged, surfaced)', async () => {
    const s = reach(multi)
    const seat = s.pending!.player!
    const errors: string[] = []
    const client = scripted([() => resp([{ type: 'text', text: 'I think option 2.' }])])
    const d = createAgentDriver({ seats: seatsFor(4), client, ...opts({ events: { onError: (e: { kind: string }) => errors.push(e.kind) } }) })
    const r = await d.decide(s, seat, legalActions(s), legalSideActions(s), helpers())
    expect(r.fallback).toBe('bot')
    expect(r.fallbackReason).toMatch(/no decide tool call/)
    expect(client.reqs).toHaveLength(3)
    expect(errors).toContain('fallback')
    expect(legalActions(s).some((a) => JSON.stringify(a) === JSON.stringify(r.action))).toBe(true)
    expect(d.stats.fallbacks).toBe(1)
    expect(d.memory(seat).lastDecisions.join(' ')).toContain('rule bot fallback')
  })

  it('API errors: retried (retryable), then the bot plays; non-retryable falls back at once', async () => {
    const s = reach(multi)
    const seat = s.pending!.player!
    const flaky = scripted([() => new LlmError('overloaded', 529, true), () => new LlmError('overloaded', 529, true), () => resp([toolUse('decide', { choice: 1 })])])
    const d = createAgentDriver({ seats: seatsFor(4), client: flaky, ...opts() })
    const ok = await d.decide(s, seat, legalActions(s), legalSideActions(s), helpers())
    expect(ok.fallback).toBeNull()
    expect(ok.calls).toBe(3)
    expect(ok.retries).toBe(2)
    const down = scripted([() => new LlmError('overloaded', 529, true)])
    const d2 = createAgentDriver({ seats: seatsFor(4), client: down, ...opts() })
    const bad = await d2.decide(s, seat, legalActions(s), legalSideActions(s), helpers())
    expect(bad.fallback).toBe('bot')
    expect(bad.fallbackReason).toMatch(/API failure/)
    expect(down.reqs).toHaveLength(3) // 1 + apiRetries
    const budget = scripted([() => new LlmError('agent budget exhausted', 402, false)])
    const d3 = createAgentDriver({ seats: seatsFor(4), client: budget, ...opts() })
    const nb = await d3.decide(s, seat, legalActions(s), legalSideActions(s), helpers())
    expect(nb.fallback).toBe('bot')
    expect(budget.reqs).toHaveLength(1)
  })

  it('applies a deal through the helper, rebuilds the decision and asks again', async () => {
    const s = reach((st) => multi(st) && !!dealOf(st, st.pending!.player!))
    const seat = s.pending!.player!
    const deal = dealOf(s, seat)!
    const dealAction = deal.action
    let applied: Action | null = null
    const client = scripted([
      () => resp([toolUse('decide', { ...deal.answer, say: 'a gift', promise: true })]),
      () => resp([toolUse('decide', { choice: 1 }, 'tu2')]),
    ])
    const d = createAgentDriver({ seats: seatsFor(4), client, ...opts() })
    const r = await d.decide(s, seat, legalActions(s), legalSideActions(s), helpers({
      applySide(a) {
        applied = a
        const ns = apply(s, a).state
        return { state: ns, options: legalActions(ns), side: legalSideActions(ns) }
      },
    }))
    expect(applied).toEqual(dealAction)
    expect(r.sideApplied).toEqual([dealAction])
    expect(r.fallback).toBeNull()
    expect(client.reqs).toHaveLength(2)
    expect(textOf(client.reqs[1]!)).toContain('Deals you already made in this decision (final)')
    expect(r.say?.[0]).toMatchObject({ text: 'a gift', kind: 'offer-note', promise: true })
    expect(d.memory(seat).ledger!.map((e) => e.kind)).toEqual(['deal', 'promise'])
    expect(d.stats.deals).toBe(1)
  })

  it('an engine-refused deal is reported to the model, not applied', async () => {
    const s = reach((st) => multi(st) && !!dealOf(st, st.pending!.player!))
    const seat = s.pending!.player!
    const deal = dealOf(s, seat)!
    const client = scripted([() => resp([toolUse('decide', deal.answer)]), () => resp([toolUse('decide', { choice: 1 }, 'tu2')])])
    const d = createAgentDriver({ seats: seatsFor(4), client, ...opts() })
    const r = await d.decide(s, seat, legalActions(s), legalSideActions(s), helpers({ applySide: () => null }))
    expect(r.sideApplied).toEqual([])
    expect(textOf(client.reqs[1]!)).toContain('the engine refused option')
    expect(r.fallback).toBeNull()
  })

  it('a model that only ever chooses deals is cut off and the rule bot plays', async () => {
    const s = reach((st) => multi(st) && !!dealOf(st, st.pending!.player!))
    const seat = s.pending!.player!
    const deal = dealOf(s, seat)!
    const client = scripted([() => resp([toolUse('decide', deal.answer)])])
    const d = createAgentDriver({ seats: seatsFor(4), client, ...opts({ maxDeals: 2 }) })
    const r = await d.decide(s, seat, legalActions(s), legalSideActions(s), helpers({ applySide: () => null }))
    expect(r.fallback).toBe('bot')
    expect(client.reqs.length).toBeLessThan(12)
  })

  it('abort rejects with AbortError and never falls back', async () => {
    const s = reach(multi)
    const seat = s.pending!.player!
    const client: LlmClient = { call: (_r, o) => new Promise((_res, rej) => o?.signal?.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' })))) }
    const d = createAgentDriver({ seats: seatsFor(4), client, ...opts() })
    const p = d.decide(s, seat, legalActions(s), legalSideActions(s), helpers())
    setTimeout(() => d.abort(), 5)
    await expect(p).rejects.toMatchObject({ name: 'AbortError' })
    expect(d.stats.fallbacks).toBe(0)
    // the driver stays usable after an abort
    const ok = await createAgentDriver({ seats: seatsFor(4), client: createFakeClient({ seed: 1, ...NO_FAULTS }), ...opts() }).decide(s, seat, legalActions(s), legalSideActions(s), helpers())
    expect(ok.fallback).toBeNull()
    const ac = new AbortController()
    ac.abort()
    await expect(d.decide(s, seat, legalActions(s), legalSideActions(s), helpers({ signal: ac.signal }))).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('the hard budget guard sends decisions to the rule bot (flagged) without any model call', async () => {
    const s = reach(multi)
    const seat = s.pending!.player!
    const client = scripted([() => new Error('must not be called')])
    const d = createAgentDriver({ seats: seatsFor(4), client, ...opts({ guard: () => 'hard' }) })
    const r = await d.decide(s, seat, legalActions(s), legalSideActions(s), helpers())
    expect(r.fallback).toBe('bot')
    expect(r.fallbackReason).toMatch(/budget/)
    expect(client.reqs).toHaveLength(0)
  })

  it('shows a seat only the chat visible to it and only once', async () => {
    const s = reach(multi)
    const seat = s.pending!.player!
    const other = (seat + 1) % 4
    const third = (seat + 2) % 4
    const chat: ChatMessage[] = [
      { id: 1, turn: 1, from: other, to: 'all', text: 'PUBLIC-LINE', atAction: 0 },
      { id: 2, turn: 1, from: other, to: seat, text: 'WHISPER-TO-ME', atAction: 0 },
      { id: 3, turn: 1, from: other, to: third, text: 'WHISPER-ELSEWHERE', atAction: 0 },
      { id: 4, turn: 1, from: seat, to: other, text: 'MY-OWN-WHISPER', atAction: 0 },
    ]
    const client = scripted([() => resp([toolUse('decide', { choice: 1 })])])
    const d = createAgentDriver({ seats: seatsFor(4), client, ...opts() })
    await d.decide(s, seat, legalActions(s), legalSideActions(s), helpers({ chat }))
    const t = textOf(client.reqs[0]!)
    expect(t).toContain('PUBLIC-LINE')
    expect(t).toContain('WHISPER-TO-ME')
    expect(t).toContain('MY-OWN-WHISPER')
    expect(t).not.toContain('WHISPER-ELSEWHERE')
    await d.decide(s, seat, legalActions(s), legalSideActions(s), helpers({ chat }))
    expect(textOf(client.reqs[1]!)).not.toContain('PUBLIC-LINE')
    expect(d.memory(seat).lastSeenChatId).toBe(4)
  })
})

// ───────────────────────────── windows ─────────────────────────────
describe('table windows', () => {
  const win = { kind: 'negotiable', id: 'w1', reason: 'Somebody is about to decide.' } as const
  it('pass is the default and costs one short call', async () => {
    const s = reach(multi)
    const seat = (s.pending!.player! + 1) % 4
    const client = scripted([() => resp([toolUse('table_talk', { act: 'pass', private_reason: 'nothing in it for me' })])])
    const d = createAgentDriver({ seats: seatsFor(4), client, ...opts() })
    const r = await d.window(s, seat, win, { ...helpers(), side: legalSideActions(s) })
    expect(r).toMatchObject({ act: 'pass', say: [], deals: [], reason: 'nothing in it for me', calls: 1 })
    const req = client.reqs[0]!
    expect(req.tools).toBe(TOOLS)
    expect(req.system[0]!.text).toBe(staticSystemText())
    expect(textOf(req)).toContain('TABLE WINDOW (negotiable)')
    expect(textOf(req)).toContain('costs real money')
    expect(d.stats.windows).toBe(1)
    expect(d.stats.windowActs).toBe(0)
  })
  it('act: speech, a whisper, a promise and a deal (resolved, not applied); bad parts are dropped', async () => {
    const s = reach((st) => multi(st) && !!dealOf(st, (st.pending!.player! + 1) % 4))
    const seat = (s.pending!.player! + 1) % 4
    const deal = dealOf(s, seat)!
    const dt = describeDecision(s, seat, [], legalSideActions(s))
    const client = scripted([() => resp([toolUse('table_talk', {
      act: 'act',
      utterances: [{ to: 'all', text: 'Gentlemen, a proposal.' }, { to: String((seat + 2) % 4), text: 'Vote with me and I will remember it.', promise: true }, { to: '77', text: 'to nobody' }],
      deals: [deal.answer, { choice: 9999 }],
      notebook_note: 'PLAN: build an alliance',
    })])])
    const d = createAgentDriver({ seats: seatsFor(4), client, ...opts() })
    const r = await d.window(s, seat, win, { ...helpers(), side: legalSideActions(s) })
    expect(r.act).toBe('act')
    expect(r.say.map((u) => [u.to, u.promise])).toEqual([['all', undefined], [(seat + 2) % 4, true]])
    expect(r.deals).toEqual([deal.action])
    expect(dt.mainCount).toBe(0)
    expect(d.memory(seat).notebook.split('\n')[0]).toMatch(/^PLAN: build an alliance\.?$/)
    expect(d.memory(seat).notebook).toContain('SAID to') // the promise it made is written into its own notebook by the system, whether or not it wrote a note about it
    expect(d.memory(seat).ledger!.some((e) => e.kind === 'promise')).toBe(true)
    expect(d.memory(seat).chatBudgetUsed).toBe(2)
    expect(d.memory(seat).lastDecisions.join(' ')).toContain('deals were refused')
  })
  it('no table_talk call is retried once, then treated as a pass; API failure is a pass', async () => {
    const s = reach(multi)
    const seat = (s.pending!.player! + 1) % 4
    const c1 = scripted([() => resp([{ type: 'text', text: 'I pass.' }])])
    const d = createAgentDriver({ seats: seatsFor(4), client: c1, ...opts() })
    const r = await d.window(s, seat, win, { ...helpers(), side: [] })
    expect(r.act).toBe('pass')
    expect(r.skipped).toMatch(/no table_talk/)
    expect(c1.reqs).toHaveLength(2)
    const c2 = scripted([() => new LlmError('down', 503, true)])
    const d2 = createAgentDriver({ seats: seatsFor(4), client: c2, ...opts() })
    const r2 = await d2.window(s, seat, win, { ...helpers(), side: [] })
    expect(r2).toMatchObject({ act: 'pass' })
    expect(r2.skipped).toMatch(/API failure/)
  })
  it('windows are skipped once the soft budget is spent', async () => {
    const s = reach(multi)
    const client = scripted([() => new Error('must not be called')])
    const d = createAgentDriver({ seats: seatsFor(4), client, ...opts({ guard: () => 'soft' }) })
    const r = await d.window(s, (s.pending!.player! + 1) % 4, win, { ...helpers(), side: [] })
    expect(r.skipped).toBe('budget')
    expect(client.reqs).toHaveLength(0)
  })
  it('react() applies the deals the model chose through the helper', async () => {
    const s = reach((st) => multi(st) && !!dealOf(st, (st.pending!.player! + 1) % 4))
    const seat = (s.pending!.player! + 1) % 4
    const deal = dealOf(s, seat)!
    const client = scripted([() => resp([toolUse('table_talk', { act: 'act', utterances: [{ to: 'all', text: 'Thanks.' }], deals: [deal.answer] })])])
    const d = createAgentDriver({ seats: seatsFor(4), client, ...opts() })
    const applied: Action[] = []
    const out = await d.react(s, seat, [{ id: 1, turn: 1, from: s.pending!.player!, to: seat, text: 'A word, sir?', atAction: 0 }], { ...helpers({ applySide: (a) => { applied.push(a); return { state: s, options: [], side: [] } } }), side: legalSideActions(s) })
    expect(applied).toEqual([deal.action])
    expect(out.sideApplied).toEqual(applied)
    expect(out.say?.[0]?.text).toBe('Thanks.')
    expect(textOf(client.reqs[0]!)).toContain('A word, sir?')
  })
  it('concurrent calls for one seat are serialised (memory is never interleaved)', async () => {
    const s = reach(multi)
    const seat = s.pending!.player!
    let inFlight = 0
    let maxInFlight = 0
    const client: LlmClient = {
      async call(req) {
        inFlight++
        maxInFlight = Math.max(maxInFlight, inFlight)
        await new Promise((r) => setTimeout(r, 5))
        inFlight--
        return req.label?.startsWith('window') ? resp([toolUse('table_talk', { act: 'pass' })]) : resp([toolUse('decide', { choice: 1 })])
      },
    }
    const d = createAgentDriver({ seats: seatsFor(4), client, ...opts() })
    await Promise.all([
      d.decide(s, seat, legalActions(s), legalSideActions(s), helpers()),
      d.window(s, seat, win, { ...helpers(), side: [] }),
      d.window(s, seat, { ...win, id: 'w2' }, { ...helpers(), side: [] }),
    ])
    expect(maxInFlight).toBe(1)
  })
})

describe('export / import memory', () => {
  it('round-trips through JSON and survives garbage', async () => {
    const s = reach(multi)
    const seat = s.pending!.player!
    const d = createAgentDriver({ seats: seatsFor(4), client: scripted([() => resp([toolUse('decide', { choice: 1, note: 'PLAN: x' })])]), ...opts() })
    await d.decide(s, seat, legalActions(s), legalSideActions(s), helpers())
    const dump = JSON.parse(JSON.stringify(d.exportMemory()))
    const d2 = createAgentDriver({ seats: seatsFor(4), client: scripted([() => new Error('x')]), ...opts() })
    d2.importMemory(dump)
    expect(d2.memory(seat).notebook).toBe('PLAN: x')
    expect(d2.usage().total.inTok).toBeGreaterThan(0)
    d2.importMemory({ 0: 'junk' as never, 99: {} as never })
    expect(d2.memory(0).notebook).toBe('')
  })
})
