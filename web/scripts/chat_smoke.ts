// REAL-model smoke of the table-talk layer through the dev server's proxy (the key stays on the server). A few windows only (--calls, default 12):
// seat 0 = the person (scripted), seat 1 = Sonnet 5.5, seat 2 = Haiku 5.5, seat 3 = rule bot; botsPaused so ONLY the windows this script opens run.
//   PORT=5174 AGENT_BUDGET_USD=2 node serve.mjs &     then     cd web && npx tsx scripts/chat_smoke.ts --base http://localhost:5174 [--calls 12]
// Prints what each agent answered, the offer statuses, the ledger and the cost. Never prints the key (it never leaves the server).
import '../../engine/src/engine.js'
import { chatLog } from '../src/agents/chat.js'
import { getAgentTable, setTalkMode, startAgentSession } from '../src/agents/driver_session.js'
import { createHttpClient, fetchLlmStatus } from '../src/agents/llm_client.js'
import { chatIdle, ensureBound, makeOffer, say, startChatKeeper } from '../src/agents/react.js'
import type { LlmClient, LlmRequest, LlmResponse } from '../src/agents/types.js'
import { emptyBundle } from '../src/lib/trade.js'
import { session, startGame } from '../src/session.js'

const args = process.argv.slice(2)
const val = (n: string, d: string): string => {
  const i = args.indexOf('--' + n)
  return i >= 0 && args[i + 1] ? args[i + 1]! : d
}
const base = val('base', 'http://localhost:5174')
const maxCalls = Number(val('calls', '12'))
const swapGive = Number(val('swapGive', '2'))
const swapGet = Number(val('swapGet', '1'))
const dump = args.includes('--dump')
const swapTo = Number(val('swapTo', '2'))

async function main(): Promise<void> {
  const st = await fetchLlmStatus(base)
  if (!st?.ok || !st.hasKey) throw new Error('proxy not reachable or it has no key')
  console.log(`proxy ok, budget $${st.budget.limitUSD}, spent so far $${st.budget.spentUSD}`)
  const http = createHttpClient({ baseUrl: base, retries: 1 })
  let calls = 0
  const client: LlmClient = {
    async call(req: LlmRequest, o): Promise<LlmResponse> {
      if (calls >= maxCalls) throw Object.assign(new Error('smoke call limit'), { name: 'AbortError' })
      calls++
      if (dump) { const m = req.messages[req.messages.length - 1]; console.log('--- request to seat', req.meta?.seat, '---\n' + (typeof m?.content === 'string' ? m.content : '')) }
      const r = await http.call(req, o)
      const tu = r.content.find((b) => b.type === 'tool_use') as { name: string; input: Record<string, unknown> } | undefined
      console.log(`#${calls} ${req.model.replace('claude-', '')} ${req.label ?? ''} ${r.ms}ms in=${r.usage.input_tokens} out=${r.usage.output_tokens} cacheR=${r.usage.cache_read_input_tokens ?? 0} ${tu ? tu.name + ' ' + JSON.stringify(tu.input).slice(0, 300) : '(no tool)'}`)
      return r
    },
  }
  setTalkMode('quiet')
  session.set({ botDelayMs: 0, botsPaused: true })
  startAgentSession({ client })
  const names = ['Hastings', 'Benyon', 'Walsh', 'Larkins']
  const kinds = ['human', 'agent', 'agent', 'bot'] as const
  startGame({
    scenario: '1710', mode: 'std', difficulty: 'normal', seed: 42, draftSetup: false, crownRandomDeal: false,
    seats: kinds.map((kind, i) => ({ name: names[i]!, kind, family: names[i]!.toLowerCase(), ...(kind === 'agent' ? { agent: { model: i === 1 ? ('claude-sonnet-5-5' as const) : ('claude-haiku-5-5' as const) } } : {}) })),
  })
  startChatKeeper()
  ensureBound()
  const cash = (s: number): number => session.get().state!.players[s]!.cash
  console.log('cash before', [0, 1, 2, 3].map(cash))
  await say(0, 1, 'Benyon, a private word: I will back your Chairman bid if you keep the Company out of debt. Can I count on you?', { promise: true })
  await chatIdle()
  const r1 = await makeOffer({ from: 0, to: 1, ask: 'consent to my nepotism when I hire', pay: { ...emptyBundle(), cash: 1 }, later: 'I will vote for your law next turn', promise: true, at: { kind: 'hiring_consent', decider: 1 } })
  console.log('offer 1', r1.ok ? 'sent' : r1.error)
  await chatIdle()
  const r2 = await makeOffer({ from: 0, to: swapTo, swap: { from: 0, to: swapTo, give: { ...emptyBundle(), cash: swapGive }, get: { ...emptyBundle(), cash: swapGet } } })
  console.log('offer 2', r2.ok ? 'sent' : r2.error)
  await chatIdle()
  console.log('cash after', [0, 1, 2, 3].map(cash))
  console.log('\n--- chat (what the table can read) ---')
  for (const e of chatLog.get().entries) console.log(`[${e.kind}] ${e.from}->${e.to}: ${e.text}${e.offer ? `  (offer ${e.offer})` : ''}${e.promise ? `  (promise ${e.promise})` : ''}`)
  console.log('\n--- offers ---')
  for (const o of chatLog.get().offers) console.log(`#${o.id} ${o.from}->${o.to} ${o.status}${o.reply ? ` reply: ${o.reply}` : ''}`)
  console.log('\n--- ledger ---')
  for (const p of chatLog.get().promises) console.log(`#${p.id} ${p.from}->${p.to} [${p.terms.kind}] ${p.status}: ${p.text}`)
  const t = getAgentTable()
  const u = t?.driver.usage()
  console.log(`\n${calls} model calls, ~$${u?.total.usd.toFixed(4)} (approximate price table)`)
  const after = await fetchLlmStatus(base)
  console.log(`server counted $${after?.budget.spentUSD}`)
  process.exit(0)
}
main().catch((e) => {
  console.error('FAILED:', (e as Error).message)
  process.exit(1)
})
