// REAL-model smoke of the negotiation WINDOWS only, through a proxy instance (the API key stays on the server). The game is played by the engine rule bot; the four
// seats are LLM agents that are only ASKED, at windows (Sonnet 5.5 on seats 0 and 2, Haiku 5.5 on seats 1 and 3). At most --polls polls (default 20) plus one
// human-style whisper at the end. Prints every poll (latency, tokens, cache), what each agent chose (pass or act, its words) and the cost.
//   PORT=5174 AGENT_BUDGET_USD=3 node serve.mjs &     then     cd web && npx tsx scripts/windows_smoke.ts --base http://localhost:5174 [--polls 20] [--talk normal]
import '../../engine/src/engine.js'
import { memoryChat } from '../src/agents/chat_api.js'
import { createHttpClient, fetchLlmStatus } from '../src/agents/llm_client.js'
import { createEngineHost, seatConfigsFor } from '../src/agents/orchestrate.js'
import { createAgentDriver } from '../src/agents/runtime.js'
import type { LlmClient, LlmRequest, LlmResponse, TableTalkMode } from '../src/agents/types.js'
import { createNegotiation, stepWithNegotiation } from '../src/agents/windows.js'

const args = process.argv.slice(2)
const val = (n: string, d: string): string => {
  const i = args.indexOf('--' + n)
  return i >= 0 && args[i + 1] ? args[i + 1]! : d
}
const base = val('base', 'http://localhost:5174')
let maxPolls = Number(val('polls', '20'))
const talk = val('talk', 'normal') as TableTalkMode

async function main(): Promise<void> {
  const st = await fetchLlmStatus(base)
  if (!st?.ok || !st.hasKey) throw new Error('proxy not reachable or it has no key')
  console.log(`proxy ok, budget $${st.budget.limitUSD}, spent so far $${st.budget.spentUSD}`)
  const http = createHttpClient({ baseUrl: base, retries: 1 })
  let calls = 0
  const client: LlmClient = {
    async call(req: LlmRequest, o): Promise<LlmResponse> {
      calls++
      const r = await http.call(req, o)
      const u = r.usage
      console.log(`#${String(calls).padStart(2)} seat ${req.meta?.seat} ${req.model.replace('claude-', '').padEnd(11)} ${(req.label ?? '').padEnd(24)} ${String(r.ms).padStart(5)}ms in=${u.input_tokens} out=${u.output_tokens} cacheR=${u.cache_read_input_tokens ?? 0} cacheW=${u.cache_creation_input_tokens ?? 0}`)
      return r
    },
  }
  const config = { scenario: '1710', players: 4, seed: 42 } as const
  const host = createEngineHost(config, ['bot', 'bot', 'bot', 'bot'])
  const seats = seatConfigsFor(42, 4, [0, 1, 2, 3], { models: { 0: 'claude-sonnet-5-5', 1: 'claude-haiku-5-5', 2: 'claude-sonnet-5-5', 3: 'claude-haiku-5-5' } })
  for (const s of seats) console.log(`seat ${s.seat}: ${s.model} ${s.persona.archetype} (${s.persona.displayName})`)
  const driver = createAgentDriver({ seats, client, seed: 42, retryBaseMs: 500 })
  const chat = memoryChat(host)
  let polls = 0
  const neg = createNegotiation({
    driver, host, chat, mode: talk, budget: { softUsd: 2, hardUsd: 2.5 },
    guard: () => (polls >= maxPolls ? 'soft' : 'ok'),
    events: {
      onWindow: (r) => {
        polls += r.seats.length
        const kinds = r.windows.map((w) => w.kind).join('+')
        console.log(`--- window ${kinds}: asked ${r.seats.join(',')}, timed out ${r.timedOut.join(',') || '-'}`)
        for (const x of r.results) console.log(`    seat ${x.seat}: ${x.act}${x.reason ? ' | why: ' + x.reason.slice(0, 160) : ''}${x.say.map((u) => `\n      says to ${u.to}: ${u.text}${u.promise ? ' [promise]' : ''}`).join('')}${x.deals.length ? `\n      deals: ${x.deals.map((d) => d.type).join(',')}` : ''}${x.skipped ? ' | skipped: ' + x.skipped : ''}`)
      },
    },
  })
  const t0 = Date.now()
  let steps = 0
  while (polls < maxPolls && (await stepWithNegotiation(neg, driver, host))) steps++
  console.log(`\n${steps} engine steps, ${polls} polls so far; now a whisper from seat 1 to seat 0`)
  maxPolls += 3 // room for the reply
  neg.said(1, 0, 'Back my next nomination and I will back yours in Parliament. Deal?')
  await neg.idle()
  const u = driver.usage()
  console.log(`\n${calls} model calls in ${((Date.now() - t0) / 1000).toFixed(1)}s; passes ${neg.stats.passes}, skipped as repeats ${neg.stats.skippedRepeat}, acts ${neg.stats.acts}, timeouts ${neg.stats.timeouts}, failed ${neg.stats.failedPolls}, chats ${neg.stats.chats}, deals ${neg.stats.deals}`)
  for (const [seat, v] of Object.entries(u.bySeat)) console.log(`seat ${seat} (${seats.find((s) => s.seat === Number(seat))!.model}): in ${v.inTok} out ${v.outTok} cacheRead ${v.cacheRead} cacheWrite ${v.cacheWrite}  ~$${v.usd.toFixed(4)}`)
  console.log(`total ~$${u.total.usd.toFixed(4)} (approximate price table)`)
  console.log('chat log:')
  for (const m of chat.log) console.log(`  ${m.from} -> ${m.to}: ${m.text}`)
  const after = await fetchLlmStatus(base)
  if (after) console.log(`server counted $${after.budget.spentUSD}`)
}
main().catch((e) => {
  console.error('smoke failed:', (e as Error).message)
  process.exit(1)
})
