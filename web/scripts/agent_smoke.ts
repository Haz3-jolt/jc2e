// REAL-model smoke test through the dev server's proxy (the API key stays on the server). At most --calls model calls (default 22) in a 1710 4-player game:
// seat 0 = Sonnet 5.5, seat 1 = Haiku 5.5, seats 2-3 = rule bots. Prints per-call latency / tokens / cache hits and the decisions made.
//   PORT=5174 AGENT_BUDGET_USD=3 node serve.mjs &     then     cd web && npx tsx scripts/agent_smoke.ts --base http://localhost:5174 [--calls 22] [--talk quiet|normal|lively]
import '../../engine/src/engine.js'
import { createHttpClient, fetchLlmStatus } from '../src/agents/llm_client.js'
import { createEngineHost, AgentTable, seatConfigsFor } from '../src/agents/orchestrate.js'
import type { LlmClient, LlmRequest, LlmResponse, TableTalkMode } from '../src/agents/types.js'

const args = process.argv.slice(2)
const val = (n: string, d: string): string => {
  const i = args.indexOf('--' + n)
  return i >= 0 && args[i + 1] ? args[i + 1]! : d
}
const base = val('base', 'http://localhost:5174')
const maxCalls = Number(val('calls', '22'))
const talk = val('talk', 'quiet') as TableTalkMode

async function main(): Promise<void> {
  const st = await fetchLlmStatus(base)
  if (!st?.ok || !st.hasKey) throw new Error('proxy not reachable or it has no key')
  console.log(`proxy ok, budget $${st.budget.limitUSD}, spent so far $${st.budget.spentUSD}`)
  const http = createHttpClient({ baseUrl: base, retries: 1 })
  let calls = 0
  const rows: string[] = []
  const client: LlmClient = {
    async call(req: LlmRequest, o): Promise<LlmResponse> {
      if (calls >= maxCalls) throw Object.assign(new Error('smoke call limit'), { name: 'AbortError' })
      calls++
      const r = await http.call(req, o)
      const u = r.usage
      const tu = r.content.find((b) => b.type === 'tool_use') as { name: string; input: Record<string, unknown> } | undefined
      rows.push(`#${String(calls).padStart(2)} ${req.model.replace('claude-', '').padEnd(11)} ${(req.label ?? '').slice(0, 26).padEnd(26)} ${String(r.ms).padStart(5)}ms in=${String(u.input_tokens).padStart(5)} out=${String(u.output_tokens).padStart(4)} cacheR=${String(u.cache_read_input_tokens ?? 0).padStart(6)} cacheW=${String(u.cache_creation_input_tokens ?? 0).padStart(6)} stop=${r.stop_reason} ${tu ? tu.name + ' ' + JSON.stringify(tu.input).slice(0, 150) : '(no tool)'}`)
      console.log(rows[rows.length - 1])
      return r
    },
  }
  const config = { scenario: '1710', players: 4, seed: 42 } as const
  const host = createEngineHost(config, ['agent', 'agent', 'bot', 'bot'])
  const seats = seatConfigsFor(42, 4, [0, 1], { models: { 0: 'claude-sonnet-5-5', 1: 'claude-haiku-5-5' } })
  for (const s of seats) console.log(`seat ${s.seat}: ${s.model} persona ${s.persona.archetype} (${s.persona.displayName})`)
  const table = new AgentTable({
    seats, client, host, mode: talk, seed: 42, budget: { softUsd: 2, hardUsd: 2.5 },
    events: { onError: (e) => console.log(`  ! ${e.kind} seat ${e.seat}: ${e.message}`), onNote: (s, n) => console.log(`  note seat ${s}: ${n.slice(0, 200).replace(/\n/g, ' | ')}`) },
    tableEvents: { onChat: (m) => console.log(`  chat ${m.from}->${m.to}: ${m.text}`) },
    driver: { retryBaseMs: 500 },
  })
  const t0 = Date.now()
  let steps = 0
  try {
    while (calls < maxCalls && (await table.step())) steps++
  } catch (e) {
    console.log('stopped:', (e as Error).message)
  }
  await table.idle()
  const ds = table.driver.stats
  const u = table.driver.usage()
  console.log(`\n${steps} engine steps, ${calls} model calls in ${((Date.now() - t0) / 1000).toFixed(1)}s; decisions ${ds.decisions} (forced ${ds.forced}), windows ${table.stats.polls}, retries ${ds.retries}, invalid ${ds.invalidAnswers}, fallbacks ${ds.fallbacks}`)
  for (const [seat, v] of Object.entries(u.bySeat)) console.log(`seat ${seat} (${seats.find((s) => s.seat === Number(seat))!.model}): in ${v.inTok} out ${v.outTok} cacheRead ${v.cacheRead} cacheWrite ${v.cacheWrite}  ~$${v.usd.toFixed(4)}`)
  console.log(`total ~$${u.total.usd.toFixed(4)} (approximate price table)`)
  const after = await fetchLlmStatus(base)
  console.log(`server says spent $${after?.budget.spentUSD}, calls ${(after?.totals as { calls?: number } | undefined)?.calls}`)
}
void main()
