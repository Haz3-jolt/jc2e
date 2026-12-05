// REAL-model probe of the runtime polish (routing, effort chains, prose, note hygiene) in a short game segment through the production path (Negotiation + stepWithNegotiation).
// Rule bots play the first --ff steps, then the four seats become agents (seats --sonnet, --haiku). Every request/response goes to a JSONL file (never the key: the proxy holds it).
//   PORT=5176 AGENT_BUDGET_USD=8 node serve.mjs &   then
//   cd web && npx tsx scripts/agent_polish_probe.ts --real http://localhost:5176 --out <file.jsonl> [--max-calls 60] [--ff 46] [--seed 1] [--sonnet 0,1] [--haiku 2,3]
//        [--talk normal] [--windows haiku|same] [--stop-kind ops_chairman_action --stop-after 1]   (stop once N decisions of that kind were made by an agent)
import { appendFileSync, writeFileSync } from 'node:fs'
import { memoryChat } from '../src/agents/chat_api.js'
import { createHttpClient } from '../src/agents/llm_client.js'
import { createEngineHost, deciderOf, seatConfigsFor } from '../src/agents/orchestrate.js'
import type { SeatKind } from '../src/agents/orchestrate.js'
import { pollSeat } from '../src/agents/poll.js'
import { createAgentDriver } from '../src/agents/runtime.js'
import { createNegotiation, stepWithNegotiation } from '../src/agents/windows.js'
import { LlmError } from '../src/agents/types.js'
import type { AgentModel, LlmClient, LlmRequest, TableTalkMode } from '../src/agents/types.js'
import '../../engine/src/engine.js'
import { isOver } from '../../engine/src/engine.js'
import type { GameConfig } from '../../engine/src/types.js'

const args = process.argv.slice(2)
const val = (n: string, d: string): string => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] ? args[i + 1]! : d }
const list = (s: string): number[] => (s ? s.split(',').filter(Boolean).map(Number) : [])

async function main(): Promise<void> {
  const seed = Number(val('seed', '1'))
  const out = val('out', '')
  const real = val('real', '')
  if (!real || !out) throw new Error('--real and --out required')
  const maxCalls = Number(val('max-calls', '60'))
  const ff = Number(val('ff', '46'))
  const config: GameConfig = { scenario: val('scenario', '1710') as GameConfig['scenario'], players: 4, seed }
  const models: Partial<Record<number, AgentModel>> = {}
  for (const s of list(val('sonnet', '0,1'))) models[s] = 'claude-sonnet-5-5'
  for (const s of list(val('haiku', '2,3'))) models[s] = 'claude-haiku-5-5'
  const seats = seatConfigsFor(seed, 4, [0, 1, 2, 3], { models })
  const kinds: SeatKind[] = ['bot', 'bot', 'bot', 'bot']
  const host = createEngineHost(config, kinds, seed + 100)
  writeFileSync(out, '')
  const inner = createHttpClient({ baseUrl: real })
  let n = 0
  const rawNotes: { i: number; seat: number; label: string; note: string }[] = []
  let seatOfCall = -1
  const client: LlmClient = {
    async call(r: LlmRequest, o) {
      if (n >= maxCalls) throw new LlmError('probe call cap', 400, false)
      const i = ++n
      const t0 = Date.now()
      const resp = await inner.call(r, o)
      const tu = resp.content.find((b) => b.type === 'tool_use') as { input: Record<string, unknown> } | undefined
      const note = (tu?.input?.note ?? tu?.input?.notebook_note) as string | undefined
      if (typeof note === 'string') rawNotes.push({ i, seat: seatOfCall, label: r.label ?? '', note })
      appendFileSync(out, JSON.stringify({ i, label: r.label, model: r.model, thinking: r.thinking, effort: r.effort, max_tokens: r.max_tokens, ms: Date.now() - t0, usage: resp.usage, stop: resp.stop_reason, text: resp.content.filter((b) => b.type === 'text').map((b: any) => b.text), tool: tu?.input ?? null, msg: i <= 400 ? (r.messages[0] as any)?.content?.toString().slice(-1800) : undefined }) + '\n')
      const w = r.label?.startsWith('window') ? 'W' : 'D'
      console.log(`#${i} ${w} ${r.model.slice(7, 13)} ${(r.label ?? '').padEnd(34)} effort=${r.effort} ${Date.now() - t0}ms out=${resp.usage.output_tokens} cr=${resp.usage.cache_read_input_tokens ?? 0} text=${resp.content.some((b) => b.type === 'text' && (b as any).text.trim()) ? 'YES' : 'no'} ${tu ? JSON.stringify(tu.input).slice(0, 110) : '(no tool)'}`)
      return resp
    },
  }
  let neg!: ReturnType<typeof createNegotiation>
  const windows = val('windows', 'haiku')
  const driver = createAgentDriver({
    seats, client, seed, guard: () => neg.guard(),
    ...(windows === 'haiku' ? { windowModelOf: () => 'claude-haiku-5-5' as const } : {}),
    events: { onThinking: (s, on) => { if (on) seatOfCall = s } },
  })
  neg = createNegotiation({ driver, host, chat: memoryChat(host), mode: val('talk', 'normal') as TableTalkMode, poll: pollSeat })
  const stopKind = val('stop-kind', '')
  const stopAfter = Number(val('stop-after', '1'))
  let steps = 0
  let kindSeen = 0
  while (!isOver(host.state()) && host.state().pending) {
    const st = host.state()
    if (steps < ff) { host.applyMain(0, host.choose!(0)); steps++; if (steps === ff) { for (let i = 0; i < 4; i++) kinds[i] = 'agent'; console.log(`-- agents take over at step ${ff}: turn ${host.state().turn} ${host.state().phase} ${host.state().pending?.kind} (decider ${deciderOf(host.state())})`) } continue }
    if (n >= maxCalls) break
    if (stopKind && st.pending!.kind === stopKind) { kindSeen++; if (kindSeen > stopAfter) break }
    if (!(await stepWithNegotiation(neg, driver, host))) break
    steps++
  }
  const ds = driver.stats
  const u = driver.usage()
  console.log(`\ndone: turn ${host.state().turn} ${host.state().phase} pending=${host.state().pending?.kind} calls=${n} decisions=${ds.decisions} forced=${ds.forced} windows=${ds.windows} retries=${ds.retries} invalid=${ds.invalidAnswers} fallbacks=${ds.fallbacks}`)
  console.log(`prose=${ds.prose} chainSteps=${ds.chainSteps} notesCleaned=${ds.notesCleaned} notesDropped=${ds.notesDropped}`)
  console.log(`tokens in=${u.total.inTok} out=${u.total.outTok} cacheRead=${u.total.cacheRead} cacheWrite=${u.total.cacheWrite} est$=${u.total.usd.toFixed(3)}`)
  const mem = driver.exportMemory?.() ?? {}
  for (const [s, m] of Object.entries(mem)) console.log(`\n--- seat ${s} (${models[Number(s)]}) notebook:\n${(m as any).notebook}`)
  appendFileSync(out, JSON.stringify({ summary: { stats: ds, usage: u, rawNotes, memory: mem } }) + '\n')
}
void main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1) })
