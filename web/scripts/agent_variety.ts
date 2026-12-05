// Strategic-variety probe with a REAL model: the same family_action position is put to several personas, several times, and the choices are tabulated.
// Positions come from rule-bot games fast-forwarded to the first family_action of a turn; every call is a fresh driver (no memory), so only the persona differs.
// Hard cap on model calls (--cap, default 40). The proxy holds the key; nothing secret is read or printed here.
//   PORT=5176 AGENT_BUDGET_USD=8 node serve.mjs &    then
//   cd web && npx tsx scripts/agent_variety.ts --base http://localhost:5176 --out <file.jsonl> [--cap 40] [--samples 4] [--model claude-sonnet-5-5]
//        [--personas reckless_gambler,cautious_accountant,parliament_schemer,empire_builder,social_climber] [--states 7:1,11:3]   (seed:turn pairs)
import { appendFileSync, writeFileSync } from 'node:fs'
import '../../engine/src/engine.js'
import type { GameConfig } from '../../engine/src/types.js'
import { createHttpClient } from '../src/agents/llm_client.js'
import { createEngineHost, deciderOf } from '../src/agents/orchestrate.js'
import { makePersona } from '../src/agents/persona.js'
import { createAgentDriver } from '../src/agents/runtime.js'
import { LlmError } from '../src/agents/types.js'
import type { AgentModel, LlmClient, LlmRequest } from '../src/agents/types.js'
import { describeDecision } from '../src/agents/view_text.js'

const args = process.argv.slice(2)
const val = (n: string, d: string): string => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] ? args[i + 1]! : d }

async function main(): Promise<void> {
  const base = val('base', 'http://localhost:5176')
  const out = val('out', '')
  if (!out) throw new Error('--out required')
  const cap = Number(val('cap', '40'))
  const samples = Number(val('samples', '4'))
  const model = val('model', 'claude-sonnet-5-5') as AgentModel
  const personas = val('personas', 'reckless_gambler,cautious_accountant,parliament_schemer,empire_builder,social_climber').split(',')
  const states = val('states', '7:1,11:3').split(',').map((x) => { const [seed, turn] = x.split(':').map(Number); return { seed: seed!, turn: turn! } })
  writeFileSync(out, '')
  const inner = createHttpClient({ baseUrl: base, retries: 1 })
  let calls = 0
  const client: LlmClient = {
    async call(r: LlmRequest, o) {
      if (calls >= cap) throw new LlmError('variety call cap reached', 400, false)
      const i = ++calls
      const resp = await inner.call(r, o)
      const tu = resp.content.find((b) => b.type === 'tool_use') as { input: Record<string, unknown> } | undefined
      appendFileSync(out, JSON.stringify({ i, label: r.label, model: r.model, effort: r.effort, ms: resp.ms, usage: resp.usage, tool: tu?.input ?? null, text: resp.content.filter((b) => b.type === 'text').map((b: any) => b.text) }) + '\n')
      return resp
    },
  }
  // positions: rule-bot games up to the first family_action of the wanted turn
  const positions = states.map(({ seed, turn }) => {
    const config: GameConfig = { scenario: '1710', players: 4, seed }
    const host = createEngineHost(config, ['bot', 'bot', 'bot', 'bot'], seed + 100)
    for (let n = 0; n < 4000; n++) {
      const st = host.state()
      if (!st.pending) break
      if (st.turn === turn && st.pending.kind === 'family_action') break
      const seat = deciderOf(st)
      if (seat === null) break
      host.applyMain(seat, host.choose!(seat))
    }
    const st = host.state()
    const seat = deciderOf(st)!
    return { seed, turn: st.turn, seat, state: st, options: host.options(), side: host.side(), kind: st.pending?.kind }
  })
  for (const p of positions) console.log(`position seed ${p.seed}: turn ${p.turn} seat ${p.seat} pending ${p.kind}`)
  const rows: { persona: string; pos: string; choice: string; note?: string; say?: string }[] = []
  for (let round = 1; round <= samples; round++) {
    const jobs = positions.flatMap((p) => personas.map(async (arche) => {
      if (calls >= cap) return
      const persona = makePersona(p.seed, p.seat, { archetype: arche, model, seats: 4 })
      const driver = createAgentDriver({ seats: [{ seat: p.seat, persona, model }], client, seed: 1, apiRetries: 0, maxAttempts: 2 })
      const dt = describeDecision(p.state, p.seat, p.options, p.side, { answerHelp: false })
      try {
        const res = await driver.decide(p.state, p.seat, p.options, p.side, { actionCount: 0, applySide: () => null })
        const label = res.fallback ? 'FALLBACK ' + (res.fallbackReason ?? '') : dt.choices.find((c) => c.n === res.choice)?.label ?? `choice ${res.choice}`
        rows.push({ persona: arche, pos: `s${p.seed}t${p.turn}`, choice: label.replace(/\s*\(.*$/, '').replace(/:.*$/, ''), note: res.note, say: res.say?.[0]?.text })
      } catch (e) {
        rows.push({ persona: arche, pos: `s${p.seed}t${p.turn}`, choice: 'ERROR ' + (e as Error).message.slice(0, 60) })
      }
    }))
    await Promise.all(jobs)
    console.log(`round ${round} done, ${calls} calls`)
  }
  // table: persona x position -> counts of each choice
  for (const p of positions) {
    console.log(`\nposition s${p.seed}t${p.turn} (seat ${p.seat})`)
    for (const arche of personas) {
      const c: Record<string, number> = {}
      for (const r of rows.filter((x) => x.persona === arche && x.pos === `s${p.seed}t${p.turn}`)) c[r.choice] = (c[r.choice] ?? 0) + 1
      console.log(`  ${arche.padEnd(22)} ${Object.entries(c).map(([k, v]) => `${v}x ${k}`).join(' | ')}`)
    }
  }
  const total: Record<string, number> = {}
  for (const r of rows) total[r.choice] = (total[r.choice] ?? 0) + 1
  console.log('\nall choices:', JSON.stringify(total))
  console.log(`model calls: ${calls}`)
  appendFileSync(out, JSON.stringify({ summary: { rows, calls } }) + '\n')
}
void main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1) })
