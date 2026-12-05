// REAL-model run of PACE (Step) through the real session code path (session.ts + agents/driver_session.ts + windows.ts), against a proxy instance:
//   PORT=5174 AGENT_BUDGET_USD=40 node serve.mjs &     then     cd web && npx tsx scripts/pace_real.ts --base http://localhost:5174 [--calls 36]
// A person (scripted: the engine bot clicks for them) sits with two LLM seats (Sonnet 5.5, Haiku 5.5) and a rule bot. At every stop the table is open: the
// person talks to the seat that is about to act (a whisper at the first stop of an agent, a public line naming the other one at the second), the windows answer,
// nothing moves, and Confirm releases the seat. Prints every stop, what was said, what the seat then did, and proves the held seat read the person's words.
// Stops after --calls model calls (default 36).
import '../../engine/src/engine.js'
import { chooseAction, makeRng } from '../../engine/src/bot.js'
import { isOver } from '../../engine/src/engine.js'
import { agentUi, startAgentSession, setTalkMode } from '../src/agents/driver_session.js'
import { createHttpClient, fetchLlmStatus } from '../src/agents/llm_client.js'
import { confirmPace, holdWords, paceUi, setPaceMode } from '../src/agents/pace.js'
import type { LlmClient, LlmRequest, LlmResponse } from '../src/agents/types.js'
import { currentNegotiation } from '../src/agents/windows.js'
import { act, actorsNow, session, startGame } from '../src/session.js'
import type { NewGameSetup } from '../src/session.js'
import { humanize } from '../src/lib/format.js'

const args = process.argv.slice(2)
const val = (n: string, d: string): string => {
  const i = args.indexOf('--' + n)
  return i >= 0 && args[i + 1] ? args[i + 1]! : d
}
const base = val('base', 'http://localhost:5174')
const maxCalls = Number(val('calls', '36'))
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

const NAMES = ['Hastings', 'Benyon', 'Walsh', 'Larkins']
async function main(): Promise<void> {
  const st = await fetchLlmStatus(base)
  if (!st?.ok || !st.hasKey) throw new Error('proxy not reachable or it has no key')
  console.log(`proxy ok, server budget $${st.budget.limitUSD}, spent so far $${st.budget.spentUSD}`)
  const http = createHttpClient({ baseUrl: base, retries: 1 })
  let calls = 0
  const log: { seat: number; window: boolean; text: string }[] = []
  const client: LlmClient = {
    async call(req: LlmRequest, o): Promise<LlmResponse> {
      calls++
      const r = await http.call(req, o)
      const seat = (req.meta as { seat?: number } | undefined)?.seat ?? -1
      const isWin = (req.label ?? '').startsWith('window:')
      log.push({ seat, window: isWin, text: JSON.stringify(req.messages) })
      const u = r.usage
      console.log(`  [call ${String(calls).padStart(2)}] seat ${seat} ${req.model.replace('claude-', '')} ${isWin ? 'window' : 'decide'} ${r.ms}ms in=${u.input_tokens} out=${u.output_tokens} cacheR=${u.cache_read_input_tokens ?? 0}`)
      return r
    },
  }
  const kinds = ['human', 'agent', 'agent', 'bot'] as const
  const setup: NewGameSetup = {
    scenario: '1710', mode: 'std', difficulty: 'normal', seed: 31, draftSetup: false, crownRandomDeal: false,
    seats: kinds.map((kind, i) => ({ name: NAMES[i]!, kind, family: NAMES[i]!.toLowerCase(), ...(kind === 'agent' ? { agent: { model: i === 2 ? ('claude-haiku-5-5' as const) : ('claude-sonnet-5-5' as const) } } : {}) })),
  }
  setTalkMode('normal')
  session.set({ botDelayMs: 0, botsPaused: false })
  setPaceMode('step')
  const stop = startAgentSession({ client })
  startGame(setup)

  const rng = makeRng(5)
  const seen = new Set<number>()
  let agentStops = 0
  let proofs = 0
  const t0 = Date.now()
  while (!isOver(session.get().state!) && calls < maxCalls && Date.now() - t0 < 900000) {
    const h = paceUi.get().hold
    if (h && h.stage === 'open' && !seen.has(h.id)) {
      seen.add(h.id)
      const s = session.get()
      const w = holdWords(s.state!, h)
      const neg = currentNegotiation()!
      const t1 = Date.now()
      while (paceUi.get().hold?.id === h.id && paceUi.get().hold!.polling && Date.now() - t1 < 60000) await sleep(50)
      const asked = paceUi.get().hold?.asked ?? []
      console.log(`\nSTOP #${seen.size} [${w.kicker}] ${w.headline}   (turn ${h.turn}, ${w.phaseTitle})`)
      console.log(`  windows asked: ${asked.map((a) => NAMES[a]).join(', ') || 'nobody'}; actions so far ${s.actions.length}`)
      const isAgent = s.seatKinds[h.seat] === 'agent'
      let marker = ''
      const winFrom = log.length
      const chatBase = agentUi.get().chat.length ? agentUi.get().chat[agentUi.get().chat.length - 1]!.id : 0
      if (isAgent && calls < maxCalls - 8) {
        agentStops++
        const chat0 = agentUi.get().chat.length
        if (agentStops === 1) {
          marker = 'deal: leave me alone this turn'
          const text = `Psst ${NAMES[h.seat]}: ${marker} and I will back your plan in Parliament. Do you want anything from me before you decide?`
          console.log(`  PERSON whispers to ${NAMES[h.seat]}: ${text}`)
          neg.said(0, h.seat, text)
        } else if (agentStops === 2) {
          marker = 'a fair share of the Balance'
          const text = `${NAMES[h.seat]}, everyone here would like ${marker} this round. I am watching what you do.`
          console.log(`  PERSON says to the table: ${text}`)
          neg.said(0, 'all', text)
        }
        if (marker) {
          const t2 = Date.now()
          await sleep(300)
          await neg.idle()
          const lines = agentUi.get().chat.slice(chat0)
          for (const m of lines) if (m.from !== 0) console.log(`  ${m.from === 'system' ? 'TABLE' : NAMES[m.from as number]}${m.to === 'all' ? '' : ` (whisper to ${m.to === 0 ? 'you' : NAMES[m.to as number]})`}: ${m.text}`)
          if (!lines.some((m) => m.from !== 0)) console.log('  (nobody answered; passing is free)')
          console.log(`  the table stayed open ${Date.now() - t2} ms; hold still ${paceUi.get().hold?.id === h.id ? 'open' : 'GONE'}`)
        }
      }
      const n0 = session.get().actions.length
      await sleep(150)
      if (session.get().actions.length !== n0) throw new Error('SOMETHING MOVED while the table was open')
      const decides0 = log.length
      confirmPace()
      const t3 = Date.now()
      while (session.get().actions.length === n0 && Date.now() - t3 < 120000) await sleep(20)
      const sNow = session.get()
      const lastLog = sNow.lastLog.map((l) => humanize(String((l as { text?: string }).text ?? l))).slice(0, 2).join(' / ')
      console.log(`  CONFIRMED -> ${NAMES[sNow.actors[n0] ?? 0]} acted after ${Date.now() - t3} ms: ${sNow.actions[n0]?.type} | ${lastLog}`)
      const pub = agentUi.get().chat.filter((m) => m.from === h.seat && m.to === 'all').slice(-1)[0]
      if (isAgent && pub && pub.atAction >= n0 - 1) console.log(`  ${NAMES[h.seat]} said in public: ${pub.text}`)
      if (marker) {
        // the held seat read the person's words at the stop (its window poll quotes them) and its decision carries what it remembers of the exchange
        const winRead = log.slice(winFrom, decides0).some((l) => l.seat === h.seat && l.window && l.text.includes(marker))
        const myReply = agentUi.get().chat.find((m) => m.from === h.seat && m.id > chatBase)
        const snippet = (myReply?.text ?? '').slice(0, 24).replace(/"/g, '\\"')
        const dec = log.slice(decides0).filter((l) => l.seat === h.seat && !l.window)
        const remembers = dec.some((l) => l.text.includes(marker) || (snippet.length > 10 && l.text.includes(snippet)))
        console.log(`  ${NAMES[h.seat]} read the person's words in its window poll: ${winRead}; its decision request carries the exchange (words or its own reply from memory): ${remembers}`)
        if (winRead) proofs++
      }
    } else if (!(await humanStep(rng))) await sleep(10)
  }
  const u = agentUi.get().usage.total
  console.log(`\nDONE: ${seen.size} stops, ${calls} real model calls, ${session.get().actions.length} actions, turn ${session.get().state?.turn}, agents' words read at a decision: ${proofs}/2`)
  console.log(`app-counted cost about $${u.usd.toFixed(3)}; stall=${JSON.stringify(agentUi.get().stall)} fallbacks=${agentUi.get().fallbacks.length}`)
  const after = await fetchLlmStatus(base)
  console.log(`server counted $${after?.budget.spentUSD.toFixed(3)} of $${after?.budget.limitUSD}`)
  stop()
  process.exit(0)
}
async function humanStep(rng: ReturnType<typeof makeRng>): Promise<boolean> {
  const s = session.get()
  const stt = s.state
  if (!stt || isOver(stt)) return false
  const mine = actorsNow(stt).find((a) => s.seatKinds[a] === 'human')
  if (mine === undefined || !s.options.length) return false
  return act(chooseAction(stt, s.options, rng))
}
main().catch((e) => {
  console.error('FAILED', e)
  process.exit(1)
})
