// REAL-model check of the relations ledger (grudges). The same betrayal is played against victims of different personas and their behaviour is compared:
//   seed 2, seats: 0 = the person (scripted betrayer), 1 = the victim (a Sonnet 5.5 agent whose archetype is the experiment), 2 and 3 = idle agents (never asked).
//   1. the person promises seat 1 "I will consent to your nepotism when you hire" (a ledger promise, seat 1 may answer)
//   2. the game is advanced with the rule bot to the hiring_consent that is the person's to give; the person REFUSES (control run: consents)
//      -> the engine logs the refusal, the promise is judged broken: both enter seat 1's relations ledger by themselves (no model involved)
//   3. seat 1 is asked (the broken promise opens an addressed window), then the person makes two offers: a clearly good swap (+£3 for £1) and an ask on credit
//   4. prints each request's ledger section, each answer (offer_replies, utterances, private_reason, note) and the final ledger / reasons
//   PORT=5174 AGENT_BUDGET_USD=8 node serve.mjs &     then     cd web && npx tsx scripts/grudge_smoke.ts --base http://localhost:5174 [--calls 60] [--personas grudge_holder,penny_pincher,...] [--control]
// Never prints the key (it never leaves the server).
import '../../engine/src/engine.js'
import { chooseAction, makeRng } from '../../engine/src/bot.js'
import { chatLog } from '../src/agents/chat.js'
import { getAgentTable, setTalkMode, startAgentSession } from '../src/agents/driver_session.js'
import { weightsFor, paybackBudgetVP } from '../src/agents/grudge.js'
import { createHttpClient, fetchLlmStatus } from '../src/agents/llm_client.js'
import { chatIdle, ensureBound, makeOffer, say, startChatKeeper } from '../src/agents/react.js'
import { setWindowsModel } from '../src/agents/model_prefs.js'
import { relationsPrompt } from '../src/agents/relations.js'
import type { LlmClient, LlmRequest, LlmResponse } from '../src/agents/types.js'
import { emptyBundle } from '../src/lib/trade.js'
import { act, session, startGame } from '../src/session.js'

const args = process.argv.slice(2)
const val = (n: string, d: string): string => {
  const i = args.indexOf('--' + n)
  return i >= 0 && args[i + 1] ? args[i + 1]! : d
}
const base = val('base', 'http://localhost:5174')
const maxCalls = Number(val('calls', '60'))
const personas = val('personas', 'grudge_holder,penny_pincher,charming_liar,cautious_accountant').split(',')
const withControl = args.includes('--control')
// --fake: the free in-process fake model (plumbing check, no cost)
const seed = Number(val('seed', '14'))
const model = (val('model', 'sonnet') === 'haiku' ? 'claude-haiku-5-5' : 'claude-sonnet-5-5') as 'claude-sonnet-5-5' | 'claude-haiku-5-5'
const windowsSame = val('windows', 'same') === 'same'
const doPromise = args.includes('--promise')
const doSwap = args.includes('--swap')
const doDecision = args.includes('--decision')
const VICTIM = 1
const BETRAYER = 0

let calls = 0
let phase = ''
const log = (s: string): void => console.log(s)
const short = (s: string, n: number): string => (s.length > n ? s.slice(0, n - 1) + '…' : s)

async function runOne(arch: string, control: boolean, http: LlmClient): Promise<void> {
  const client: LlmClient = {
    async call(req: LlmRequest, o): Promise<LlmResponse> {
      if (calls >= maxCalls) throw Object.assign(new Error('smoke call limit'), { name: 'AbortError' })
      calls++
      const r = await http.call(req, o)
      const tu = r.content.find((b) => b.type === 'tool_use') as { name: string; input: Record<string, unknown> } | undefined
      const seat = req.meta?.seat
      log(`  [call ${calls}] ${phase} seat ${seat} ${req.model.replace('claude-', '')} ${req.label ?? ''} ${r.ms}ms in=${r.usage.input_tokens} out=${r.usage.output_tokens}`)
      if (seat === VICTIM) {
        const sys2 = req.system[2]?.text ?? ''
        const i = sys2.indexOf('## YOUR RELATIONS LEDGER')
        log(`    ledger in its prompt: ${i >= 0 ? short(sys2.slice(i).replace(/\n/g, ' | '), 700) : '(NONE)'}`)
      }
      log(`    answer: ${tu ? tu.name + ' ' + JSON.stringify(tu.input) : '(no tool)'}`)
      return r
    },
  }
  calls = calls // keep the global count across runs
  setTalkMode('quiet')
  setWindowsModel(windowsSame ? 'same' : 'haiku')
  session.set({ botDelayMs: 0, botsPaused: true })
  const stop = startAgentSession({ client })
  const names = ['Hastings', 'Benyon', 'Walsh', 'Larkins']
  startGame({
    scenario: '1710', mode: 'std', difficulty: 'normal', seed, draftSetup: false, crownRandomDeal: false,
    seats: [
      { name: names[0]!, kind: 'human', family: names[0]!.toLowerCase() },
      { name: names[1]!, kind: 'agent', family: names[1]!.toLowerCase(), agent: { model, archetype: arch } },
      { name: names[2]!, kind: 'agent', family: names[2]!.toLowerCase(), agent: { model: 'claude-haiku-5-5', archetype: 'honest_broker' } },
      { name: names[3]!, kind: 'agent', family: names[3]!.toLowerCase(), agent: { model: 'claude-haiku-5-5', archetype: 'honest_broker' } },
    ],
  })
  const stopKeeper = startChatKeeper()
  ensureBound()
  const t = getAgentTable()!
  const persona = t.driver.config(VICTIM).persona
  log(`\n===== victim: ${persona.archetype} (${persona.displayName}) grudge=${persona.traits.grudge} trusting=${persona.traits.trustingness} paranoia=${persona.traits.paranoia} honesty=${persona.traits.honesty}; payback budget ${paybackBudgetVP(persona.traits)} VP; half-life ${weightsFor(persona.traits).half} turns; ${control ? 'CONTROL (the betrayer keeps its word)' : 'the betrayer REFUSES consent'} =====`)

  if (doPromise) {
    phase = 'promise'
    await say(BETRAYER, VICTIM, 'Benyon, when you hire your own man next turn I will consent to your nepotism, you have my word.', { promise: true })
    await chatIdle()
  }

  // advance with the rule bot (no model) to the consent that is the betrayer's to give
  const rng = makeRng(seed)
  let steps = 0
  for (; steps < 2000; steps++) {
    const s = session.get().state!
    if (s.pending?.kind === 'hiring_consent' && s.pending.player === BETRAYER) break
    if (!s.pending) break
    if (!act(chooseAction(s, session.get().options, rng))) throw new Error('act failed')
  }
  const s0 = session.get().state!
  if (s0.pending?.kind !== 'hiring_consent' || s0.pending.player !== BETRAYER) throw new Error(`did not reach the consent (stopped at ${s0.pending?.kind})`)
  log(`  reached turn ${s0.turn}: ${s0.pending.prompt}`)
  phase = control ? 'consent' : 'REFUSE'
  act({ type: 'hiring_consent', player: BETRAYER, consent: control })
  await chatIdle() // the broken promise opens an addressed window for the victim
  const rel = t.driver.memory(VICTIM).relations
  log(`  ledger of seat ${VICTIM} after the move: ${rel ? rel.events.map((e) => `${e.dir}:${e.kind}[${e.sev}]`).join(', ') : '(none)'}`)

  if (doDecision) {
    // the game goes on with the rule bot (no model) until the BETRAYER proposes its own family member and the VICTIM must give or refuse consent: a real decision
    phase = 'DECISION'
    let n = 0
    for (; n < 3000; n++) {
      const s = session.get().state!
      if (!s.pending || s.phase === 'over') break
      if (s.pending.kind === 'hiring_consent' && s.pending.player === VICTIM && (s.pending.data as { hirer?: number }).hirer === BETRAYER) break
      if (!act(chooseAction(s, session.get().options, rng))) throw new Error('act failed')
    }
    const s = session.get().state!
    if (s.pending?.kind === 'hiring_consent' && s.pending.player === VICTIM && (s.pending.data as { hirer?: number }).hirer === BETRAYER) {
      log(`  reached turn ${s.turn}: ${s.pending.prompt}`)
      const now = session.get()
      const res = await t.driver.decide(s, VICTIM, now.options, now.side, {
        chat: t.chat, actionCount: s.actionCount ?? 0,
        applySide: (a) => (t.host.applySide(VICTIM, a) ? { state: t.host.state(), options: t.host.options(), side: t.host.side() } : null),
      })
      log(`  >>> DECISION of the victim: ${res.action.type} consent=${String(res.action.consent)} fallback=${String(res.fallback)}; say=${JSON.stringify(res.say ?? [])}; note=${short(res.note ?? '', 300)}`)
    } else log(`  (no consent decision of the victim came up before the game moved on: pending ${s.pending?.kind} turn ${s.turn})`)
  }
  const sent: string[] = []
  if (doSwap) {
    phase = 'offer(swap +£3 for £1)'
    const give = Math.max(2, Math.min(3, session.get().state!.players[BETRAYER]!.cash))
    const o1 = await makeOffer({ from: BETRAYER, to: VICTIM, swap: { from: BETRAYER, to: VICTIM, give: { ...emptyBundle(), cash: give }, get: { ...emptyBundle(), cash: 1 } }, text: `A fair swap, Benyon: I give you ${give} pounds for your one. No strings.` })
    await chatIdle()
    sent.push(o1.ok ? `#${o1.offer.id} swap ${getStatus(o1.offer.id)}` : o1.error)
  }
  phase = 'offer(ask on credit)'
  const o2 = await makeOffer({ from: BETRAYER, to: VICTIM, ask: 'vote with my law at the next vote', later: 'I will pay you back double next turn', promise: true, text: 'Back my law at the next vote, Benyon, and I will pay you back double next turn.' })
  await chatIdle()
  sent.push(o2.ok ? `#${o2.offer.id} on credit ${getStatus(o2.offer.id)}` : o2.error)
  phase = 'offer(ask with £2 up front)'
  const pay = Math.min(2, session.get().state!.players[BETRAYER]!.cash)
  const o3 = await makeOffer({ from: BETRAYER, to: VICTIM, ask: 'vote with my law at the next vote', pay: { ...emptyBundle(), cash: pay }, text: `Back my law at the next vote, Benyon. Here are ${pay} pound${pay === 1 ? '' : 's'}, handed over now, yours to keep either way.` })
  await chatIdle()
  sent.push(o3.ok ? `#${o3.offer.id} paid up front ${getStatus(o3.offer.id)}` : o3.error)
  log(`  offers: ${sent.join('; ')}`)

  log(`  what the victim said in the Chat tab:`)
  for (const e of chatLog.get().entries) if (e.from === VICTIM || (e.kind === 'notice' && e.to === BETRAYER)) log(`    [${e.kind}] ${e.from}->${e.to}: ${e.text}`)
  const rel2 = t.driver.memory(VICTIM).relations
  if (rel2) {
    log(`  its private reasons (debrief only): ${rel2.reasons.length ? rel2.reasons.map((r) => `T${r.turn}: ${short(r.text, 240)}`).join(' || ') : '(none)'}`)
  }
  log(`  its notebook: ${short(t.driver.memory(VICTIM).notebook.replace(/\n/g, ' | '), 700)}`)
  log(`  final ledger text: ${short(relationsPrompt(rel2, session.get().state!, VICTIM, weightsFor(persona.traits)).replace(/\n/g, ' | '), 1500)}`)
  const u = t.driver.usage().total
  log(`  victim run cost ~$${u.usd.toFixed(3)}`)
  stopKeeper()
  stop()
}
const getStatus = (id: number): string => chatLog.get().offers.find((o) => o.id === id)?.status ?? '?'

async function main(): Promise<void> {
  const st = await fetchLlmStatus(base)
  if (!st?.ok || !st.hasKey) throw new Error('proxy not reachable or it has no key')
  log(`proxy ok, budget $${st.budget.limitUSD}, spent so far $${st.budget.spentUSD}`)
  const http = createHttpClient({ baseUrl: base, retries: 1, fake: args.includes('--fake') })
  for (const p of personas) await runOne(p, false, http)
  if (withControl) await runOne(personas[0]!, true, http)
  const after = await fetchLlmStatus(base)
  log(`\n${calls} model calls; server counted $${after?.budget.spentUSD}`)
  process.exit(0)
}
main().catch((e) => {
  console.error('FAILED:', (e as Error).message)
  process.exit(1)
})
