// Playtest harness: ONE whole game with four LLM agent seats through the PRODUCTION path (session store + driver_session + negotiation windows + relations feed).
// Every model request/response is appended to <out>/calls.jsonl, every engine action to <out>/moves.jsonl (state before/after summaries), a per-turn
// trajectory to <out>/turns.jsonl, and the end state (chat, offers, promises, memories, ledgers, usage) to <out>/summary.json. The key never leaves the server.
//   PORT=5182 AGENT_BUDGET_USD=40 node serve.mjs &
//   cd web && npx tsx scripts/agent_long.ts --base http://localhost:5182 --out <dir> [--scenario 1758] [--seed 1] [--cap 25] [--talk normal]
//        [--archetypes charming_liar,cautious_accountant,honest_broker,reckless_gambler] [--models sonnet,sonnet,haiku,haiku] [--fake] [--stall-min 8]
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import '../../engine/src/engine.js'
import { createFakeClient, NO_FAULTS } from '../src/agents/fake_model.js'
import { agentUi, getAgentTable, retryAgent, setTalkMode, startAgentSession } from '../src/agents/driver_session.js'
import { chatLog } from '../src/agents/chat.js'
import { createHttpClient, fetchLlmStatus } from '../src/agents/llm_client.js'
import { setWindowsModel } from '../src/agents/model_prefs.js'
import { relationsPrompt } from '../src/agents/relations.js'
import { weightsFor } from '../src/agents/grudge.js'
import { startChatKeeper, ensureBound } from '../src/agents/react.js'
import type { LlmClient, LlmRequest, LlmResponse } from '../src/agents/types.js'
import { session, startGame } from '../src/session.js'

const args = process.argv.slice(2)
const val = (n: string, d: string): string => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] ? args[i + 1]! : d }
const flag = (n: string): boolean => args.includes('--' + n)
const base = val('base', 'http://localhost:5182')
const out = val('out', '')
if (!out) throw new Error('--out <dir> required')
mkdirSync(out, { recursive: true })
const seed = Number(val('seed', '1'))
const cap = Number(val('cap', '25'))
const stallMin = Number(val('stall-min', '8'))
const scenario = val('scenario', '1758') as '1758'
const archetypes = val('archetypes', 'charming_liar,cautious_accountant,honest_broker,reckless_gambler').split(',')
const models = val('models', 'sonnet,sonnet,haiku,haiku').split(',').map((m) => (m === 'haiku' ? 'claude-haiku-5-5' : 'claude-sonnet-5-5') as 'claude-haiku-5-5' | 'claude-sonnet-5-5')
const NAMES = ['Hastings', 'Benyon', 'Walsh', 'Larkins']
const F = (n: string): string => `${out}/${n}`
for (const f of ['calls.jsonl', 'moves.jsonl', 'turns.jsonl']) writeFileSync(F(f), '')
const t0 = Date.now()
const el = (): string => `${((Date.now() - t0) / 60000).toFixed(1)}m`
const say = (s: string): void => console.log(`[${el()}] ${s}`)

let nCalls = 0
let capped = false
const seenPersona = new Set<number>()
function makeClient(): LlmClient {
  const inner: LlmClient = flag('fake') ? createFakeClient({ seed, ...NO_FAULTS }) : createHttpClient({ baseUrl: base, retries: 2 })
  return {
    async call(r: LlmRequest, o): Promise<LlmResponse> {
      const spent = getAgentTable()?.driver.usage().total.usd ?? 0
      if (spent >= cap) { capped = true; throw Object.assign(new Error(`hard cap $${cap} reached`), { name: 'AbortError' }) }
      const i = ++nCalls
      const seat = r.meta?.seat as number | undefined
      const sys = r.system.map((b: { text: string; cache?: boolean }, k: number) => (k === 0 ? { text: `<static ${b.text.length} chars>` } : k === 1 && seat !== undefined && seenPersona.has(seat) ? { text: `<persona ${b.text.length} chars>` } : b))
      if (seat !== undefined) seenPersona.add(seat)
      const t = Date.now()
      try {
        const resp = await inner.call(r, o)
        appendFileSync(F('calls.jsonl'), JSON.stringify({ i, at: Date.now() - t0, seat, label: r.label, model: r.model, thinking: r.thinking, effort: r.effort, max_tokens: r.max_tokens, system: sys, messages: r.messages, ms: Date.now() - t, usage: resp.usage, stop: resp.stop_reason, content: resp.content }) + '\n')
        return resp
      } catch (e) {
        appendFileSync(F('calls.jsonl'), JSON.stringify({ i, at: Date.now() - t0, seat, label: r.label, model: r.model, ms: Date.now() - t, error: (e as Error).message }) + '\n')
        throw e
      }
    },
  }
}

// ── trajectory ──
let lastActions = 0
let lastTurn = -1
let lastLog = 0
const brief = (a: Record<string, unknown>): string => JSON.stringify(a).slice(0, 220)
function snapshotTurn(): void {
  const s = session.get().state
  if (!s) return
  const c = s.company
  appendFileSync(F('turns.jsonl'), JSON.stringify({ min: +((Date.now() - t0) / 60000).toFixed(1), turn: s.turn, phase: s.phase, actions: s.actionCount, vp: s.players.map((p) => p.vp), cash: s.players.map((p) => p.cash), company: { balance: c.balance, debt: c.debt, standing: c.standing, shareValue: c.shareValue, laws: c.passedLaws.length }, chairman: s.chairman, pm: s.parliament.pm, court: s.court, failed: s.companyFailed, spent: +(getAgentTable()?.driver.usage().total.usd ?? 0).toFixed(3) }) + '\n')
}
function onSession(): void {
  const se = session.get()
  const s = se.state
  if (!s) return
  while (lastActions < se.actions.length) {
    const a = se.actions[lastActions]!
    const logs = s.log.slice(lastLog).map((l) => (typeof l === 'string' ? l : (l as { text?: string }).text ?? JSON.stringify(l)))
    lastLog = s.log.length
    appendFileSync(F('moves.jsonl'), JSON.stringify({ n: lastActions, turn: s.turn, phase: s.phase, actor: se.actors[lastActions], action: brief(a), log: logs.slice(-6) }) + '\n')
    lastActions++
  }
  if (s.turn !== lastTurn) { lastTurn = s.turn; snapshotTurn() }
}

async function main(): Promise<void> {
  if (!flag('fake')) {
    const st = await fetchLlmStatus(base)
    if (!st?.ok || !st.hasKey) throw new Error('proxy not reachable or it has no key')
    say(`proxy ok; server budget ${st.budget.limitUSD}, spent ${st.budget.spentUSD}`)
  }
  setTalkMode(val('talk', 'normal') as 'normal')
  setWindowsModel('haiku')
  session.set({ botDelayMs: 0, botsPaused: false })
  const stop = startAgentSession({ client: makeClient(), table: flag('fake') ? { driver: { fakeHints: true } } : {} })
  startGame({
    scenario, mode: 'std', difficulty: 'normal', seed, draftSetup: false, crownRandomDeal: false,
    seats: NAMES.map((name, i) => ({ name, kind: 'agent' as const, family: name.toLowerCase(), agent: { model: models[i]!, archetype: archetypes[i]! } })),
  })
  const stopKeeper = startChatKeeper()
  ensureBound()
  session.subscribe(onSession)
  onSession()
  const t = getAgentTable()!
  for (const c of [0, 1, 2, 3].map((i) => t.driver.config(i))) say(`seat ${c.seat} ${NAMES[c.seat]} ${c.model} ${c.persona.archetype} (${c.persona.displayName}) honesty=${c.persona.traits.honesty} deceit=${c.persona.traits.deceitSkill} risk=${c.persona.traits.risk} grudge=${c.persona.traits.grudge}`)
  let lastProgress = Date.now()
  let lastCount = -1
  let lastReport = 0
  let retries = 0
  for (;;) {
    await new Promise((r) => setTimeout(r, 3000))
    const s = session.get().state!
    if (s.phase === 'over') break
    if (capped) { say(`HARD CAP reached at turn ${s.turn}`); break }
    const n = session.get().actions.length
    if (n !== lastCount) { lastCount = n; lastProgress = Date.now() }
    const stall = agentUi.get().stall
    if (stall) {
      say(`STALL ${JSON.stringify(stall).slice(0, 300)}`)
      if (retries++ < 6) { retryAgent(); lastProgress = Date.now() } else { say('too many stalls'); break }
    }
    if (Date.now() - lastProgress > stallMin * 60000) { say(`NO PROGRESS for ${stallMin} min at turn ${s.turn} ${s.phase} pending=${s.pending?.kind}`); break }
    if (Date.now() - lastReport > 60000) {
      lastReport = Date.now()
      const u = t.driver.usage().total
      say(`turn ${s.turn}/${s.finalTurn} ${s.phase} pending=${s.pending?.kind} actions=${n} calls=${nCalls} $${u.usd.toFixed(2)} vp=${s.players.map((p) => p.vp).join('/')} standing=${s.company.standing} debt=${s.company.debt} chat=${t.chat.length}`)
    }
  }
  await t.idle().catch(() => undefined)
  const s = session.get().state!
  snapshotTurn()
  const u = t.driver.usage()
  const sum = {
    over: s.phase === 'over', turn: s.turn, finalTurn: s.finalTurn, companyFailed: s.companyFailed, winner: s.winner, vp: s.players.map((p) => p.vp), cash: s.players.map((p) => p.cash),
    company: s.company, actions: session.get().actions.length, minutes: +((Date.now() - t0) / 60000).toFixed(1), capped, calls: nCalls,
    stats: t.driver.stats, neg: undefined as unknown, tableStats: t.stats, usage: u,
    seats: [0, 1, 2, 3].map((i) => { const c = t.driver.config(i); const m = t.driver.memory(i); return { seat: i, name: NAMES[i], model: c.model, archetype: c.persona.archetype, traits: c.persona.traits, secretGoal: c.persona.secretGoal, notebook: m.notebook, ledger: m.ledger, relations: relationsPrompt(m.relations, s, i, weightsFor(c.persona.traits)), reasons: m.relations?.reasons ?? [] } }),
    chat: chatLog.get().entries, offers: chatLog.get().offers, promises: chatLog.get().promises, fallbacks: agentUi.get().fallbacks,
    log: s.log.map((l) => (typeof l === 'string' ? l : (l as { text?: string }).text ?? JSON.stringify(l))),
    thoughts: t.thoughts,
  }
  writeFileSync(F('summary.json'), JSON.stringify(sum))
  const tot = u.total
  say(`DONE over=${sum.over} turn=${s.turn}/${s.finalTurn} companyFailed=${s.companyFailed} winner=${JSON.stringify(s.winner)} vp=${sum.vp.join('/')} calls=${nCalls} $${tot.usd.toFixed(2)} tokens in=${tot.inTok} out=${tot.outTok} cr=${tot.cacheRead} cw=${tot.cacheWrite}`)
  for (const [k, v] of Object.entries(u.bySeat)) say(` seat ${k}: in=${v.inTok} out=${v.outTok} cr=${v.cacheRead} cw=${v.cacheWrite} $${v.usd.toFixed(3)}`)
  say(`driver ${JSON.stringify(t.driver.stats)}`)
  say(`table ${JSON.stringify(t.stats)}`)
  stopKeeper(); stop()
}
main().then(() => process.exit(0)).catch((e) => { console.error('FAILED:', (e as Error).stack); process.exit(1) })
