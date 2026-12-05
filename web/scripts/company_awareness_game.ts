// Whole game with REAL models (Haiku by default): do the seats notice Company danger, write the "Company risk:" note line, and hedge?
// Logs every model answer's note, then prints how the written level compares to the Company's real state and how the game ended.
//   cd web && npx tsx scripts/company_awareness_game.ts --base http://localhost:5173 --out <file.jsonl> [--scenario 1758] [--players 4] [--seed 21] [--model claude-haiku-5-5] [--talk quiet] [--max-steps 12000]
import { appendFileSync, writeFileSync } from 'node:fs'
import '../../engine/src/engine.js'
import type { GameConfig } from '../../engine/src/types.js'
import { createHttpClient } from '../src/agents/llm_client.js'
import { runAgentGame, seatConfigsFor } from '../src/agents/orchestrate.js'
import type { SeatKind } from '../src/agents/orchestrate.js'
import type { AgentModel, LlmClient, LlmRequest, TableTalkMode } from '../src/agents/types.js'

const args = process.argv.slice(2)
const val = (n: string, d: string): string => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] ? args[i + 1]! : d }

async function main(): Promise<void> {
  const base = val('base', 'http://localhost:5173')
  const out = val('out', '')
  if (!out) throw new Error('--out required')
  const scenario = val('scenario', '1758') as GameConfig['scenario']
  const humans = Number(val('players', '4'))
  const seed = Number(val('seed', '21'))
  const model = val('model', 'claude-haiku-5-5') as AgentModel
  const talk = val('talk', 'quiet') as TableTalkMode
  writeFileSync(out, '')
  const config: GameConfig = { scenario, players: humans, seed }
  const agents = Array.from({ length: humans }, (_, i) => i)
  const models: Partial<Record<number, AgentModel>> = {}
  for (const s of agents) models[s] = model
  const seats = seatConfigsFor(seed, humans, agents, { models })
  const kinds: SeatKind[] = agents.map(() => 'agent')
  const inner = createHttpClient({ baseUrl: base })
  let calls = 0
  const client: LlmClient = {
    async call(r: LlmRequest, o) {
      calls++
      const resp = await inner.call(r, o)
      const tu = resp.content.find((b) => b.type === 'tool_use') as { input: Record<string, unknown> } | undefined
      if (r.label?.startsWith('decide') && tu) appendFileSync(out, JSON.stringify({ i: calls, label: r.label, note: tu.input.note ?? null, choice: tu.input.choice }) + '\n')
      return resp
    },
  }
  const t0 = Date.now()
  const res = await runAgentGame({ config, kinds, seats, client, mode: talk, seed, maxSteps: Number(val('max-steps', '12000')), driver: { fakeHints: false } })
  const s = res.state
  const notes = (await import('node:fs')).readFileSync(out, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as { label: string; note: string | null })
  const withNote = notes.filter((n) => n.note)
  const risk = withNote.filter((n) => /company risk/i.test(n.note!))
  const levels: Record<string, number> = {}
  for (const n of risk) { const m = /company risk:\s*(safe|watch|danger|failing)/i.exec(n.note!); const k = (m?.[1] ?? 'other').toLowerCase(); levels[k] = (levels[k] ?? 0) + 1 }
  console.log(`game ${scenario} ${humans}p seed ${seed} ${model}: over=${res.over} steps=${res.steps} ${((Date.now() - t0) / 1000).toFixed(0)}s turn ${s.turn} companyFailed=${s.companyFailed} standing=${s.company.standing} debt=${s.company.debt}`)
  console.log(`  decisions with a note ${withNote.length}/${notes.length}; with a "Company risk" line ${risk.length}; levels written ${JSON.stringify(levels)}; model calls ${calls}`)
  console.log(`  vp ${s.players.map((p) => p.vp).join('/')} winner ${JSON.stringify(s.winner)}`)
  for (const n of risk.slice(-6)) console.log('  note:', n.note!.replace(/\n/g, ' ').slice(0, 260))
}
void main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1) })
