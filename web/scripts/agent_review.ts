// Review harness (production path: Negotiation + stepWithNegotiation like the session runner): a short REAL-model game segment, every request/response logged
// to a JSONL file (never the key: the proxy holds it). Rule bots can play the first --ff steps so the segment starts mid-game (zero model calls).
//   cd web && npx tsx scripts/agent_review.ts --real http://localhost:5191 --out <file.jsonl> [--max-calls 40] [--ff 46] [--talk quiet] [--seed 1]
//        [--sonnet 0,1,3] [--haiku 2] [--skip-phase-start] [--whisper step:from:to:text]... [--stop-kind parl_vote] [--max-steps N] [--whispers-only]
//        [--archetypes charming_liar,honest_broker,gaslighter,naive_idealist]  (override personas; '-' keeps the seeded one)
import { appendFileSync, writeFileSync } from 'node:fs'
import { memoryChat } from '../src/agents/chat_api.js'
import { createHttpClient } from '../src/agents/llm_client.js'
import { createEngineHost, deciderOf, seatConfigsFor } from '../src/agents/orchestrate.js'
import { makePersona } from '../src/agents/persona.js'
import type { SeatKind } from '../src/agents/orchestrate.js'
import { pollSeat } from '../src/agents/poll.js'
import { createAgentDriver } from '../src/agents/runtime.js'
import { createNegotiation, stepWithNegotiation } from '../src/agents/windows.js'
import { LlmError, zeroUsage } from '../src/agents/types.js'
import type { AgentModel, LlmClient, LlmRequest, TableTalkMode } from '../src/agents/types.js'
import '../../engine/src/engine.js'
import { isOver } from '../../engine/src/engine.js'
import type { GameConfig } from '../../engine/src/types.js'

const args = process.argv.slice(2)
const flag = (n: string): boolean => args.includes('--' + n)
const val = (n: string, d: string): string => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] ? args[i + 1]! : d }
const all = (n: string): string[] => args.flatMap((a, i) => (a === '--' + n && args[i + 1] ? [args[i + 1]!] : []))
const list = (s: string): number[] => (s ? s.split(',').filter(Boolean).map(Number) : [])

async function main(): Promise<void> {
  const seed = Number(val('seed', '1'))
  const out = val('out', '')
  const maxCalls = Number(val('max-calls', '40'))
  const real = val('real', '')
  if (!real || !out) throw new Error('--real and --out required')
  const config: GameConfig = { scenario: val('scenario', '1710') as GameConfig['scenario'], players: 4, seed }
  const models: Partial<Record<number, AgentModel>> = {}
  for (const s of list(val('sonnet', '0,1,3'))) models[s] = 'claude-sonnet-5-5'
  for (const s of list(val('haiku', '2'))) models[s] = 'claude-haiku-5-5'
  const seats = seatConfigsFor(seed, 4, [0, 1, 2, 3], { models })
  const arche = val('archetypes', '').split(',').filter(Boolean)
  arche.forEach((id, i) => { if (id !== '-') seats[i]!.persona = makePersona(seed, i, { archetype: id, model: seats[i]!.model, seats: 4 }) })
  const ff = Number(val('ff', '0'))
  const kinds: SeatKind[] = ff > 0 ? ['bot', 'bot', 'bot', 'bot'] : ['agent', 'agent', 'agent', 'agent']
  const host = createEngineHost(config, kinds, seed + 100)
  writeFileSync(out, '')
  const inner = createHttpClient({ baseUrl: real })
  let n = 0
  let first = true
  const client: LlmClient = {
    async call(r: LlmRequest, o) {
      if (n >= Number(val('hard-cap', '100000'))) throw new LlmError('review hard cap', 400, false)
      const i = ++n
      const t0 = Date.now()
      const sys = r.system.map((b: any, k: number) => (k === 0 ? { ...b, text: `<static ${b.text.length} chars>` } : b))
      try {
        const resp = await inner.call(r, o)
        appendFileSync(out, JSON.stringify({ i, label: r.label, model: r.model, thinking: r.thinking, effort: r.effort, tool_choice: r.tool_choice, max_tokens: r.max_tokens, system: first ? r.system : sys, messages: r.messages, ms: Date.now() - t0, usage: resp.usage, stop: resp.stop_reason, content: resp.content }) + '\n')
        first = false
        console.log(`#${i} ${r.model.slice(7)} ${r.label} ${Date.now() - t0}ms in=${resp.usage.input_tokens} out=${resp.usage.output_tokens} cr=${resp.usage.cache_read_input_tokens ?? 0}`)
        return resp
      } catch (e) {
        appendFileSync(out, JSON.stringify({ i, label: r.label, model: r.model, error: (e as Error).message }) + '\n')
        console.log(`#${i} ERROR ${(e as Error).message}`)
        throw e
      }
    },
  }
  let neg!: ReturnType<typeof createNegotiation>
  const driver = createAgentDriver({ seats, client, seed, guard: () => neg.guard() })
  const chat = memoryChat(host)
  const skipPhase = flag('skip-phase-start')
  neg = createNegotiation({
    driver, host, chat, mode: val('talk', 'quiet') as TableTalkMode,
    poll: async (d, st, seat, win, h) => (skipPhase && win.kind === 'phase_start' ? { seat, act: 'pass', say: [], deals: [], calls: 0, usage: zeroUsage(), ms: 0, skipped: 'review: skipped' } : pollSeat(d, st, seat, win, h)),
  })
  const whispers = all('whisper').map((w) => { const [s, f, t, ...x] = w.split(':'); return { step: Number(s), from: Number(f), to: Number(t), text: x.join(':') } })
  const stopKind = val('stop-kind', '')
  let steps = 0
  while (!isOver(host.state()) && host.state().pending) {
    const st = host.state()
    if (steps < ff) { host.applyMain(0, host.choose!(0)); steps++; if (steps === ff) { for (let i = 0; i < 4; i++) kinds[i] = 'agent'; console.log(`-- agents take over at step ${ff}: turn ${host.state().turn} ${host.state().phase} ${host.state().pending?.kind} (decider ${deciderOf(host.state())})`) } continue }
    if (n >= maxCalls || (stopKind && st.pending!.kind === stopKind) || steps - ff >= Number(val('max-steps', '100000'))) break
    for (const w of whispers) if (w.step === steps - ff) { neg.said(w.from, w.to, w.text); console.log(`-- whisper ${w.from}->${w.to}: ${w.text}`) }
    if (flag('whispers-only') && whispers.length) { await neg.idle(); break }
    if (!(await stepWithNegotiation(neg, driver, host))) break
    steps++
  }
  const ds = driver.stats
  const u = driver.usage()
  console.log(`done steps=${steps - ff} turn=${host.state().turn} ${host.state().phase} pending=${host.state().pending?.kind} calls=${n} decisions=${ds.decisions} forced=${ds.forced} model=${ds.modelDecisions} retries=${ds.retries} invalid=${ds.invalidAnswers} apiErr=${ds.apiErrors} fallbacks=${ds.fallbacks}`)
  console.log(`tokens in=${u.total.inTok} out=${u.total.outTok} cacheRead=${u.total.cacheRead} cacheWrite=${u.total.cacheWrite} est$=${u.total.usd.toFixed(3)}`)
  for (const [s, t] of Object.entries(u.bySeat)) console.log(` seat ${s}: in=${t.inTok} out=${t.outTok} cr=${t.cacheRead} cw=${t.cacheWrite} $${t.usd.toFixed(3)}`)
  console.log('neg stats', JSON.stringify(neg.stats))
  appendFileSync(out, JSON.stringify({ summary: { steps: steps - ff, turn: host.state().turn, stats: ds, neg: neg.stats, usage: u, chat: chat.messages(), memory: driver.exportMemory?.(), personas: seats.map((s) => ({ seat: s.seat, model: s.model, persona: s.persona })) } }) + '\n')
}
void main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1) })
