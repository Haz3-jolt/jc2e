// Headless driver: plays whole John Company games with LLM agents (fake model by default: zero cost, no key) and prints call / token / cost statistics.
//   cd web && npx tsx scripts/agent_game.ts [--scenario 1710] [--players 4] [--mode std|solo|two] [--seed 1] [--talk quiet|normal|lively]
//        [--agents 0,1,2,3] [--sonnet 0,1] [--haiku 2,3] [--faults] [--games 1] [--real http://localhost:5173 --max-steps N]
// --real talks to the dev server's /api/llm proxy (REAL model calls, costs money, key stays on the server): only for small smoke runs (use --max-steps).
import { createFakeClient, NO_FAULTS } from '../src/agents/fake_model.js'
import { createHttpClient } from '../src/agents/llm_client.js'
import { runAgentGame, seatConfigsFor } from '../src/agents/orchestrate.js'
import type { AgentModel, LlmClient, LlmRequest, TableTalkMode } from '../src/agents/types.js'
import '../../engine/src/engine.js'
import type { GameConfig } from '../../engine/src/types.js'
import type { SeatKind } from '../src/agents/orchestrate.js'

const args = process.argv.slice(2)
const flag = (n: string): boolean => args.includes('--' + n)
const val = (n: string, d: string): string => {
  const i = args.indexOf('--' + n)
  return i >= 0 && args[i + 1] ? args[i + 1]! : d
}
const list = (s: string): number[] => (s ? s.split(',').filter(Boolean).map(Number) : [])

async function main(): Promise<void> {
  const scenario = val('scenario', '1710') as GameConfig['scenario']
  const mode = val('mode', 'std')
  const humans = mode === 'solo' ? 1 : mode === 'two' ? 2 : Number(val('players', '4'))
  const games = Number(val('games', '1'))
  const talk = val('talk', 'normal') as TableTalkMode
  const real = val('real', '')
  for (let g = 0; g < games; g++) {
    const seed = Number(val('seed', '1')) + g
    const config: GameConfig = mode === 'std' ? { scenario, players: humans, seed } : { scenario, players: humans + 1, seed, crown: true, difficulty: 'normal' }
    const agents = val('agents', '') ? list(val('agents', '')) : Array.from({ length: humans }, (_, i) => i)
    const models: Partial<Record<number, AgentModel>> = {}
    for (const s of list(val('sonnet', ''))) models[s] = 'claude-sonnet-5-5'
    for (const s of list(val('haiku', ''))) models[s] = 'claude-haiku-5-5'
    const seats = seatConfigsFor(seed, humans, agents, { models })
    const kinds: SeatKind[] = Array.from({ length: humans }, (_, i) => (agents.includes(i) ? 'agent' : i === 0 && mode !== 'std' ? 'human' : 'bot'))
    const fake = real ? null : createFakeClient({ seed, ...(flag('faults') ? {} : NO_FAULTS) })
    const reqs: LlmRequest[] = []
    const inner: LlmClient = real ? createHttpClient({ baseUrl: real }) : fake!
    const client: LlmClient = { call: (r, o) => { reqs.push(r); return inner.call(r, o) } }
    const t0 = Date.now()
    const res = await runAgentGame({ config, kinds, seats, client, mode: talk, seed, maxSteps: Number(val('max-steps', '12000')), driver: { fakeHints: !real }, events: flag('verbose') ? { onError: (e) => console.log('  !', e.kind, `seat ${e.seat}`, e.message) } : undefined })
    const st = res.table.stats
    const ds = res.table.driver.stats
    const u = res.usage.total
    const calls = ds.calls
    console.log(`game ${g} ${scenario} ${mode} ${humans}p seed ${seed} talk=${talk} ${real ? 'REAL' : 'fake'}: over=${res.over} steps=${res.steps} ${((Date.now() - t0) / 1000).toFixed(1)}s turn ${res.state.turn}/${res.state.finalTurn}`)
    console.log(`  decisions ${ds.decisions} (forced ${ds.forced}, model ${ds.modelDecisions}) windows ${st.windows} polls ${st.polls} (acts ${st.acts}, passes ${st.passes}, timeouts ${st.timeouts}, skipped(budget) ${st.skippedBudget}) chats ${st.chats} deals ${st.deals}/${st.deals + st.dealsRefused}`)
    console.log(`  calls ${calls} retries ${ds.retries} invalid ${ds.invalidAnswers} apiErrors ${ds.apiErrors} fallbacks ${ds.fallbacks} summaries ${ds.summaries}`)
    console.log(`  tokens in ${u.inTok} out ${u.outTok} cacheRead ${u.cacheRead} cacheWrite ${u.cacheWrite}  = ${(u.inTok + u.cacheRead + u.cacheWrite) / Math.max(1, calls) | 0} input tok/call, est $${u.usd.toFixed(3)}${real ? '' : ' (fake token model)'}`)
    console.log(`  winner ${JSON.stringify(res.state.winner)} vp ${res.state.players.map((p) => p.vp).join('/')}`)
    if (flag('verbose')) for (const t of res.table.thoughts.slice(-10)) console.log('  thought', t)
  }
}
void main()
