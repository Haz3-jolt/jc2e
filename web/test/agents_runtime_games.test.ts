// Whole games with every agent seat on the FAKE model (no network, no cost): completion, legality, privacy, prompt-cache stability, forced skips,
// retries / fallback accounting, table-talk modes, the safety budget, timeboxes, reply-chain guard. Plus the stake detector and human chat.
import '../../engine/src/engine.js'
import { describe, expect, it } from 'vitest'
import { isOver } from '../../engine/src/engine.js'
import type { GameConfig, GameState } from '../../engine/src/types.js'
import { createFakeClient, DEFAULT_FAKE, NO_FAULTS } from '../src/agents/fake_model.js'
import type { FakeOptions } from '../src/agents/fake_model.js'
import { AgentTable, createEngineHost, isNegotiableKind, runAgentGame, seatConfigsFor, touches } from '../src/agents/orchestrate.js'
import type { SeatKind } from '../src/agents/orchestrate.js'
import { personaPrompt } from '../src/agents/persona.js'
import type { AgentModel, LlmClient, LlmRequest, LlmResponse, TableTalkMode, TalkWindow } from '../src/agents/types.js'

type Req = LlmRequest & { seatOf?: number }
function recorder(inner: LlmClient): LlmClient & { reqs: LlmRequest[] } {
  const reqs: LlmRequest[] = []
  return { reqs, call: (r, o) => (reqs.push(r), inner.call(r, o)) }
}
const std = (scenario: GameConfig['scenario'], players: number, seed: number): GameConfig => ({ scenario, players, seed })

interface Run {
  res: Awaited<ReturnType<typeof runAgentGame>>
  reqs: LlmRequest[]
  fake: ReturnType<typeof createFakeClient>
  windows: { kind: string; seats: number[] }[]
  errors: { kind: string; fallback?: boolean }[]
}
async function play(config: GameConfig, agents: number[], o: { kinds?: SeatKind[]; mode?: TableTalkMode; fake?: FakeOptions; models?: Partial<Record<number, AgentModel>>; budget?: Parameters<typeof runAgentGame>[0]['budget']; maxSteps?: number; wrap?: (c: LlmClient) => LlmClient } = {}): Promise<Run> {
  const n = config.crown ? config.players - 1 : config.players
  const fake = createFakeClient({ seed: config.seed, ...(o.fake ?? NO_FAULTS) })
  const rec = recorder(o.wrap ? o.wrap(fake) : fake)
  const windows: Run['windows'] = []
  const errors: Run['errors'] = []
  const kinds = o.kinds ?? Array.from({ length: n }, (_, i): SeatKind => (agents.includes(i) ? 'agent' : 'bot'))
  const res = await runAgentGame({
    config, kinds, seats: seatConfigsFor(config.seed, n, agents, { models: o.models }), client: rec, mode: o.mode ?? 'normal', budget: o.budget, seed: config.seed, maxSteps: o.maxSteps,
    driver: { fakeHints: true, retryBaseMs: 0 },
    events: { onError: (e) => errors.push({ kind: e.kind, fallback: e.fallback }) },
    tableEvents: { onWindow: (w) => windows.push({ kind: w.win.kind, seats: w.seats }) },
  })
  return { res, reqs: rec.reqs, fake, windows, errors }
}
const hash = (s: string): number => {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) }
  return h >>> 0
}
const reqText = (r: LlmRequest): string => r.messages.map((m) => (typeof m.content === 'string' ? m.content : JSON.stringify(m.content))).join('\n') + '\n' + r.system.map((s) => s.text).join('\n')
const decisionReqs = (reqs: LlmRequest[]): LlmRequest[] => reqs.filter((r) => r.meta)

describe('whole games, every seat an agent (fake model)', () => {
  const matrix: { name: string; config: GameConfig; agents: number[]; mode: TableTalkMode; kinds?: SeatKind[]; models?: Partial<Record<number, AgentModel>> }[] = [
    { name: '1710 4 agents lively', config: std('1710', 4, 1), agents: [0, 1, 2, 3], mode: 'lively' },
    { name: '1758 3 agents normal, Haiku on seat 2', config: std('1758', 3, 2), agents: [0, 1, 2], mode: 'normal', models: { 2: 'claude-haiku-5-5' } },
    { name: '1813 5p, 2 agents + 3 rule bots, quiet', config: std('1813', 5, 3), agents: [1, 3], mode: 'quiet' },
    { name: 'Crown solo, one agent', config: { scenario: '1710', players: 2, seed: 4, crown: true, difficulty: 'normal' }, agents: [0], mode: 'lively' },
    { name: 'Crown two-player hot seat: agent + stubbed human', config: { scenario: '1758', players: 3, seed: 5, crown: true, difficulty: 'normal' }, agents: [0], kinds: ['agent', 'human'], mode: 'normal' },
  ]
  for (const m of matrix) {
    it(`${m.name}: completes, never plays an illegal action, no leaks, stable cache prefix`, async () => {
      const r = await play(m.config, m.agents, { mode: m.mode, kinds: m.kinds, models: m.models })
      expect(r.res.over).toBe(true)
      expect(isOver(r.res.state)).toBe(true)
      expect(r.res.host.actions.length).toBeGreaterThan(50)
      const dec = decisionReqs(r.reqs)
      expect(dec.length).toBeGreaterThan(30)
      // privacy: a seat's request holds its own persona / notebook and no other seat's
      const cfgs = r.res.table.driver.seats.map((s) => r.res.table.driver.config(s))
      const personaLine = (seat: number): string => `You are ${cfgs.find((c) => c.seat === seat)!.persona.displayName}, head of a family`
      for (const q of dec) {
        const seat = q.meta!.seat
        const text = reqText(q)
        expect(text).toContain(personaLine(seat))
        for (const c of cfgs) {
          if (c.seat === seat) continue
          expect(text.includes(personaLine(c.seat)), `seat ${seat} sees persona of ${c.seat}`).toBe(false)
          expect(text.includes(personaPrompt(c.persona).slice(60, 260)), `seat ${seat} sees persona text of ${c.seat}`).toBe(false)
          expect(text.includes(`NB-s${c.seat}-`), `seat ${seat} sees notebook of ${c.seat}`).toBe(false)
          expect(text.includes(`FAKE-REASON-s${c.seat}-`), `seat ${seat} sees private reason of ${c.seat}`).toBe(false)
          expect(text.includes(`FAKE-THINK-s${c.seat}-`), `seat ${seat} sees thinking of ${c.seat}`).toBe(false)
        }
      }
      // whispers are only ever shown to their sender and addressee
      for (const msg of r.res.table.chat) {
        if (msg.to === 'all' || msg.from === 'system') continue
        for (const q of dec) {
          const seat = q.meta!.seat
          if (seat === msg.from || seat === msg.to) continue
          expect(reqText(q).includes(msg.text), `whisper ${msg.id} leaked to seat ${seat}`).toBe(false)
        }
      }
      // cache stability: same tools and static block for everyone; the persona block is constant per seat; the model never changes
      const tools0 = JSON.stringify(dec[0]!.tools)
      const sys0 = dec[0]!.system[0]!.text
      const perSeat = new Map<number, { persona: string; model: string }>()
      for (const q of dec) {
        expect(JSON.stringify(q.tools)).toBe(tools0)
        expect(q.system[0]!.text).toBe(sys0)
        expect(q.system[0]!.cache).toBe(true)
        expect(q.system[1]!.cache).toBe(true)
        expect(q.system[2]!.cache).toBeFalsy()
        const prev = perSeat.get(q.meta!.seat)
        if (prev) { expect(q.system[1]!.text).toBe(prev.persona); expect(q.model).toBe(prev.model) } else perSeat.set(q.meta!.seat, { persona: q.system[1]!.text, model: q.model })
      }
      expect(r.fake.model.stats.cacheReads).toBeGreaterThan(dec.length / 2)
      // the prefix really is cached across calls: most input tokens are cache reads
      const u = r.res.usage.total
      expect(u.cacheRead).toBeGreaterThan(u.inTok * 3)
      // Haiku seat uses the Haiku model
      if (m.models) for (const [seat, model] of Object.entries(m.models)) expect(perSeat.get(Number(seat))!.model).toBe(model)
      // stats are coherent
      const ds = r.res.table.driver.stats
      expect(ds.decisions).toBe(ds.forced + ds.modelDecisions)
      expect(ds.fallbacks).toBe(0) // fault-free fake
      expect(r.res.table.stats.agentDecisions).toBe(ds.decisions)
      if (m.mode === 'quiet') expect(r.windows.every((w) => w.kind === 'phase_start' || w.kind === 'addressed')).toBe(true)
    }, 60000)
  }

  it('forced decisions skip the model (no request for a decision with one option)', async () => {
    const r = await play(std('1710', 4, 1), [0, 1, 2, 3], { mode: 'quiet' })
    const ds = r.res.table.driver.stats
    expect(ds.forced).toBeGreaterThan(0)
    // every model request is a decision with at least two main options, a window, or a summary
    for (const q of decisionReqs(r.reqs)) if (!q.label?.startsWith('window')) expect(q.meta!.mainCount).toBeGreaterThan(1)
    // one request per model decision, plus the re-asks after deals and repairs
    expect(decisionReqs(r.reqs).filter((q) => !q.label?.startsWith('window')).length).toBeGreaterThanOrEqual(ds.modelDecisions)
  }, 60000)

  it('is deterministic: the same seed produces byte-identical requests', async () => {
    const a = await play(std('1710', 4, 7), [0, 1, 2, 3], { mode: 'lively' })
    const b = await play(std('1710', 4, 7), [0, 1, 2, 3], { mode: 'lively' })
    expect(a.reqs.length).toBe(b.reqs.length)
    expect(a.reqs.map((q) => hash(JSON.stringify(q)))).toEqual(b.reqs.map((q) => hash(JSON.stringify(q))))
    expect(a.res.state.winner).toEqual(b.res.state.winner)
  }, 60000)

  it('with faults (invalid answers, text-only answers, 529s, doomed decisions) every game still completes and the failures are counted and surfaced', async () => {
    let retries = 0
    let fallbacks = 0
    let invalid = 0
    let api = 0
    for (const seed of [11, 12, 13]) {
      const r = await play(std('1710', 4, seed), [0, 1, 2, 3], { mode: 'normal', fake: { ...DEFAULT_FAKE, seed, invalidRate: 0.12, throwRate: 0.06, textOnlyRate: 0.05, doomedRate: 0.03 } })
      expect(r.res.over).toBe(true)
      const ds = r.res.table.driver.stats
      retries += ds.retries
      fallbacks += ds.fallbacks
      invalid += ds.invalidAnswers
      api += ds.apiErrors
      expect(r.errors.filter((e) => e.kind === 'fallback').length).toBe(ds.fallbacks)
      expect(r.res.table.stats.fallbacks).toBe(ds.fallbacks)
    }
    expect(retries).toBeGreaterThan(5)
    expect(invalid).toBeGreaterThan(3)
    expect(api).toBeGreaterThan(1)
    expect(fallbacks).toBeGreaterThan(0)
  }, 120000)
})

describe('table talk modes, budget, timebox, chains', () => {
  it('quiet < normal < lively in how many seats are polled; kinds follow the setting', async () => {
    const polls: number[] = []
    for (const mode of ['quiet', 'normal', 'lively'] as const) {
      const r = await play(std('1710', 4, 21), [0, 1, 2, 3], { mode })
      polls.push(r.res.table.stats.polls)
      const kinds = new Set(r.windows.map((w) => w.kind))
      expect(kinds.has('phase_start') || kinds.has('negotiable')).toBe(true)
      if (mode === 'quiet') expect([...kinds].every((k) => k === 'phase_start' || k === 'addressed')).toBe(true)
      if (mode === 'lively') expect(kinds.has('negotiable')).toBe(true)
      // silence is the norm: most polls are passes with the fake's pass rate
      expect(r.res.table.stats.passes).toBeGreaterThan(r.res.table.stats.acts)
    }
    expect(polls[0]).toBeLessThan(polls[1]!)
    expect(polls[1]!).toBeLessThanOrEqual(polls[2]!)
    expect(polls[0]).toBeGreaterThan(0)
  }, 120000)

  it('the soft budget stops windows, the hard budget sends decisions to the rule bot; the game still finishes', async () => {
    const soft = await play(std('1710', 4, 22), [0, 1, 2, 3], { mode: 'lively', budget: { softUsd: 0.05, hardUsd: 1000 } })
    expect(soft.res.over).toBe(true)
    expect(soft.res.table.stats.skippedBudget).toBeGreaterThan(0)
    expect(soft.res.table.driver.stats.fallbacks).toBe(0)
    const hard = await play(std('1710', 4, 22), [0, 1, 2, 3], { mode: 'lively', budget: { softUsd: 0, hardUsd: 0 } })
    expect(hard.res.over).toBe(true)
    const hs = hard.res.table.driver.stats
    expect(hs.calls).toBe(0)
    expect(hs.fallbacks).toBe(hs.decisions - hs.forced)
    expect(hs.fallbacks).toBeGreaterThan(20)
    expect(hard.errors.filter((e) => e.kind === 'fallback').length).toBe(hs.fallbacks)
  }, 120000)

  it('a window that takes longer than the timebox is dropped, the game goes on', async () => {
    const slowWindows = (inner: LlmClient): LlmClient => ({
      call: async (req, o): Promise<LlmResponse> => {
        if (req.label?.startsWith('window')) await new Promise((r) => setTimeout(r, 120))
        if (o?.signal?.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' })
        return inner.call(req, o)
      },
    })
    const r = await play(std('1710', 3, 23), [0, 1, 2], { mode: 'normal', budget: { windowTimeboxMs: 15 }, wrap: slowWindows, maxSteps: 60 })
    expect(r.res.table.stats.timeouts).toBeGreaterThan(0)
    expect(r.res.table.stats.acts).toBe(0) // nothing arrived in time
    expect(r.res.steps).toBe(60)
  }, 60000)

  it('reply chains are cut at maxChainDepth (a safety guard, not a talk cap)', async () => {
    const whisperer = (inner: LlmClient): LlmClient => ({
      call: async (req, o): Promise<LlmResponse> => {
        if (req.label?.startsWith('window')) {
          const seat = req.meta!.seat
          const to = String((seat + 1) % 3)
          return { content: [{ type: 'tool_use', id: 't', name: 'table_talk', input: { act: 'act', utterances: [{ to, text: `psst ${seat}` }] } }], stop_reason: 'tool_use', usage: { input_tokens: 10, output_tokens: 5 }, ms: 0 }
        }
        return inner.call(req, o)
      },
    })
    const r = await play(std('1710', 3, 24), [0, 1, 2], { mode: 'lively', wrap: whisperer, maxSteps: 20, budget: { maxChainDepth: 2 } })
    expect(r.res.table.stats.chainsCut).toBeGreaterThan(0)
    expect(r.res.table.stats.chats).toBeGreaterThan(10)
  }, 60000)

  it('a human decider is not blocked by windows, and a message to an agent opens an addressed window for it', async () => {
    const config = std('1710', 3, 25)
    const host = createEngineHost(config, ['human', 'agent', 'agent'])
    const fake = createFakeClient({ seed: 3, ...NO_FAULTS, passRate: 0 })
    const slow: LlmClient = {
      call: async (req, o) => {
        if (req.label?.startsWith('window')) await new Promise((r) => setTimeout(r, 80))
        return fake.call(req, o)
      },
    }
    const table = new AgentTable({ seats: seatConfigsFor(25, 3, [1, 2]), client: slow, host, mode: 'lively', driver: { fakeHints: true, retryBaseMs: 0 } })
    while (host.state().pending!.player !== 0) await table.step()
    await table.idle()
    const t1 = Date.now()
    await table.step() // the human's decision: the windows run next to it
    expect(Date.now() - t1).toBeLessThan(70)
    await table.idle()
    expect(table.stats.polls).toBeGreaterThan(0)
    const before = table.chat.length
    const m = await table.said(0, 1, 'Good morrow, Mr. Benyon. A word about the Chairman?')
    expect(m.to).toBe(1)
    await table.idle()
    const reqs = fake.requests.filter((q) => q.label === 'window:addressed' && JSON.stringify(q.messages).includes('A word about the Chairman?'))
    expect(reqs.length).toBe(1) // later addressed windows (replies whispered on) do not repeat the human's line
    expect(reqs[0]!.meta!.seat).toBe(1)
    expect(JSON.stringify(reqs[0]!.messages)).toContain('A word about the Chairman?')
    expect(table.chat.length).toBeGreaterThan(before + 1) // the human's line and at least one reply
    // a public line that names nobody opens no window
    const n = fake.requests.length
    await table.said(0, 'all', 'Anyone fancy a game of whist?')
    await table.idle()
    expect(fake.requests.length).toBe(n)
  }, 30000)
})

describe('stake detection and negotiable kinds', () => {
  const base = (): GameState => {
    const h = createEngineHost(std('1710', 4, 31), ['agent', 'agent', 'agent', 'agent'])
    return h.state()
  }
  it('touches() names who was materially affected and never the actor', () => {
    const a = base()
    const b = structuredClone(a)
    const office = (Object.keys(b.offices) as (keyof GameState['offices'])[]).find((o) => b.offices[o].holder !== null)!
    const holder = b.offices[office].holder!
    b.offices[office].holder = (holder + 1) % 4
    b.players[2]!.cash = Math.max(0, a.players[2]!.cash - 4)
    b.players[3]!.vp = a.players[3]!.vp + 5
    const ts = touches(a, b, 0)
    const bySeat = new Map(ts.map((t) => [t.seat, t.reason]))
    expect(bySeat.get(holder)).toMatch(/lost the office/)
    expect(bySeat.get((holder + 1) % 4)).toMatch(/now hold the office/)
    expect(bySeat.get(2)).toMatch(/lost £4|VP/)
    expect([...bySeat.keys()]).not.toContain(0)
    expect(bySeat.get(1) ?? bySeat.get(2) ?? '').toMatch(/gained 5 VP|lost/)
    expect(touches(a, a, 0)).toEqual([])
    const c = structuredClone(a)
    c.company.standing = Math.max(0, a.company.standing - 3)
    const sh = touches(a, c, null)
    expect(sh.length).toBeGreaterThan(0)
    expect(sh[0]!.reason).toMatch(/Company is in trouble/)
  })
  it('negotiable kinds follow the task list', () => {
    for (const k of ['hiring_vote', 'ops_chairman_action', 'ops_director_trade', 'ops_gg_govern', 'ops_shipping_action', 'pres_deploy', 'parl_vote', 'parl_coalition', 'cards_fraud', 'family_action', 'london_pick', 'econ_dividends', 'events_defend', 'firms_strategy', 'crown_favor']) expect(isNegotiableKind(k), k).toBe(true)
    for (const k of ['setup_pick', 'ops_gg_nothing_x'.replace('ops_gg_nothing_x', 'upkeep_pay'), 'final_retire']) expect(isNegotiableKind(k), k).toBe(false)
  })
  it('window ids dedupe: the same window is never polled twice for a seat', async () => {
    const host = createEngineHost(std('1710', 3, 32), ['agent', 'agent', 'agent'])
    const fake = createFakeClient({ seed: 1, ...NO_FAULTS })
    const table = new AgentTable({ seats: seatConfigsFor(32, 3, [0, 1, 2]), client: fake, host })
    const w: TalkWindow = { kind: 'stake', id: 'same', reason: 'x' }
    await table.openWindows(new Map([[1, w]]))
    await table.openWindows(new Map([[1, w]]))
    await table.openWindows(new Map([[1, { ...w, id: 'other' }]]))
    expect(fake.requests.length).toBe(2)
  })
})

describe('table snapshot and fallback surfacing', () => {
  it('snapshot -> JSON -> restore brings back memory, chat and window bookkeeping', async () => {
    const r = await play(std('1710', 3, 41), [0, 1, 2], { mode: 'normal', maxSteps: 80 })
    const snap = JSON.parse(JSON.stringify(r.res.table.snapshot()))
    expect(snap.chat.length).toBeGreaterThan(0)
    const host = createEngineHost(std('1710', 3, 41), ['agent', 'agent', 'agent'])
    const t2 = new AgentTable({ seats: seatConfigsFor(41, 3, [0, 1, 2]), client: createFakeClient({ seed: 1, ...NO_FAULTS }), host })
    t2.restore(snap)
    expect(t2.chat).toEqual(r.res.table.chat)
    expect(t2.driver.exportMemory()).toEqual(r.res.table.driver.exportMemory())
    expect(t2.driver.memory(0).notebook.length + t2.driver.memory(1).notebook.length + t2.driver.memory(2).notebook.length).toBeGreaterThan(0)
    expect(t2.snapshot().nextId).toBe(snap.nextId)
    t2.restore(null)
    t2.restore({ v: 2 } as never)
    expect(t2.chat.length).toBe(snap.chat.length)
  }, 30000)
  it('onFallback is called for every rule-bot decision', async () => {
    const host = createEngineHost(std('1710', 3, 42), ['agent', 'agent', 'agent'])
    const seen: string[] = []
    const t = new AgentTable({ seats: seatConfigsFor(42, 3, [0, 1, 2]), client: createFakeClient({ seed: 1, ...NO_FAULTS }), host, budget: { softUsd: 0, hardUsd: 0 }, tableEvents: { onFallback: (_s, why) => seen.push(why) } })
    for (let i = 0; i < 25; i++) await t.step()
    expect(seen.length).toBe(t.stats.fallbacks)
    expect(seen.length).toBeGreaterThan(5)
    expect(seen[0]).toMatch(/budget/)
  })
})
