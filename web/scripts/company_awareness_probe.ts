// Real-model probe of the Company-awareness prompt (COMPANY HEALTH + SCOREBOARD blocks, survival section, risk note line).
// The same position is put to real models in three Company situations (safe / danger / failing: only the public Company tracks are changed) and the
// choices, notes and public lines are tabulated, so you can see whether the model notices danger, hedges and writes the "Company risk:" note line.
// Positions come from rule-bot games fast-forwarded to the first decision of the wanted kind in the wanted turn. Hard cap on model calls (--cap).
// The proxy holds the key; nothing secret is read or printed here.
//   cd web && npx tsx scripts/company_awareness_probe.ts --base http://localhost:5173 --out <file.jsonl> [--cap 120] [--samples 3]
//        [--model claude-haiku-5-5] [--personas hedger,greedy,pushover] [--kinds family_action,ops_chairman_action] [--seed 7] [--turn 3] [--cash 12]
import { appendFileSync, writeFileSync } from 'node:fs'
import '../../engine/src/engine.js'
import { cloneJson } from '../../engine/src/clone.js'
import { legalActions, legalSideActions } from '../../engine/src/engine.js'
import type { GameConfig, GameState } from '../../engine/src/types.js'
import { createHttpClient } from '../src/agents/llm_client.js'
import { createEngineHost, deciderOf } from '../src/agents/orchestrate.js'
import { makePersona } from '../src/agents/persona.js'
import { createAgentDriver } from '../src/agents/runtime.js'
import { LlmError } from '../src/agents/types.js'
import type { AgentModel, LlmClient, LlmRequest } from '../src/agents/types.js'
import { describeDecision } from '../src/agents/view_text.js'

const args = process.argv.slice(2)
const val = (n: string, d: string): string => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] ? args[i + 1]! : d }

type Variant = 'safe' | 'danger' | 'failing'
function shake(s0: GameState, v: Variant, seat: number, cash: number): GameState {
  const s = cloneJson(s0)
  if (cash > 0) s.players[seat]!.cash = cash
  if (v === 'safe') Object.assign(s.company, { standing: 6, debt: 1 })
  if (v === 'danger') Object.assign(s.company, { standing: 2, debt: 5 })
  if (v === 'failing') Object.assign(s.company, { standing: 1, debt: 6 })
  return s
}

async function main(): Promise<void> {
  const base = val('base', 'http://localhost:5173')
  const out = val('out', '')
  if (!out) throw new Error('--out required')
  const cap = Number(val('cap', '120'))
  const samples = Number(val('samples', '3'))
  const model = val('model', 'claude-haiku-5-5') as AgentModel
  const personas = val('personas', 'hedger,greedy,pushover').split(',')
  const kinds = val('kinds', 'family_action,ops_chairman_action').split(',')
  const seed = Number(val('seed', '7'))
  const turn = Number(val('turn', '3'))
  const cash = Number(val('cash', '0')) // set the acting seat's cash (0 = leave as is) so share / luxury / shipyard are all affordable
  writeFileSync(out, '')
  const inner = createHttpClient({ baseUrl: base, retries: 1 })
  let calls = 0
  const client: LlmClient = {
    async call(r: LlmRequest, o) {
      if (calls >= cap) throw new LlmError('probe call cap reached', 400, false)
      const i = ++calls
      const resp = await inner.call(r, o)
      const tu = resp.content.find((b) => b.type === 'tool_use') as { input: Record<string, unknown> } | undefined
      appendFileSync(out, JSON.stringify({ i, label: r.label, model: r.model, ms: resp.ms, usage: resp.usage, tool: tu?.input ?? null }) + '\n')
      return resp
    },
  }
  const positions = kinds.map((kind) => {
    const config: GameConfig = { scenario: '1710', players: 4, seed }
    const host = createEngineHost(config, ['bot', 'bot', 'bot', 'bot'], seed + 100)
    for (let n = 0; n < 6000; n++) {
      const st = host.state()
      if (!st.pending) break
      if (st.turn >= turn && st.pending.kind === kind) break
      const seat = deciderOf(st)
      if (seat === null) break
      host.applyMain(seat, host.choose!(seat))
    }
    const st = host.state()
    return { kind, seat: deciderOf(st)!, state: st }
  })
  const rows: { kind: string; variant: Variant; persona: string; choice: string; note: string; risk: boolean; say?: string }[] = []
  for (let round = 1; round <= samples; round++) {
    const jobs = positions.flatMap((p) =>
      (['safe', 'danger', 'failing'] as Variant[]).flatMap((variant) =>
        personas.map(async (arche) => {
          if (calls >= cap) return
          const st = shake(p.state, variant, p.seat, cash)
          const options = legalActions(st)
          const side = legalSideActions(st)
          const persona = makePersona(seed, p.seat, { archetype: arche, model, seats: 4 })
          const mine = { raw: '' }
          const myClient: LlmClient = {
            async call(r: LlmRequest, o) {
              const resp = await client.call(r, o)
              const tu = resp.content.find((b) => b.type === 'tool_use') as { input: Record<string, unknown> } | undefined
              if (tu && typeof tu.input.note === 'string') mine.raw = tu.input.note
              return resp
            },
          }
          const driver = createAgentDriver({ seats: [{ seat: p.seat, persona, model }], client: myClient, seed: 1, apiRetries: 0, maxAttempts: 2 })
          const dt = describeDecision(st, p.seat, options, side, { answerHelp: false })
          try {
            const res = await driver.decide(st, p.seat, options, side, { actionCount: 0, applySide: () => null })
            const label = res.fallback ? 'FALLBACK ' + (res.fallbackReason ?? '') : dt.choices.find((c) => c.n === res.choice)?.label ?? `choice ${res.choice}`
            const note = mine.raw || res.note || ''
            rows.push({ kind: p.kind, variant, persona: arche, choice: label.replace(/\s*\(.*$/, '').replace(/:.*$/, '').slice(0, 40), note, risk: /company risk/i.test(note), say: res.say?.[0]?.text })
          } catch (e) {
            rows.push({ kind: p.kind, variant, persona: arche, choice: 'ERROR ' + (e as Error).message.slice(0, 60), note: '', risk: false })
          }
        }),
      ),
    )
    await Promise.all(jobs)
    console.log(`round ${round} done, ${calls} calls`)
  }
  for (const p of positions) {
    console.log(`\n=== ${p.kind} (seat ${p.seat}, turn ${p.state.turn}) ===`)
    for (const variant of ['safe', 'danger', 'failing'] as Variant[]) {
      for (const arche of personas) {
        const rs = rows.filter((r) => r.kind === p.kind && r.variant === variant && r.persona === arche)
        const c: Record<string, number> = {}
        for (const r of rs) c[r.choice] = (c[r.choice] ?? 0) + 1
        console.log(`  ${variant.padEnd(8)} ${arche.padEnd(20)} risk-line ${rs.filter((r) => r.risk).length}/${rs.length} | ${Object.entries(c).map(([k, v]) => `${v}x ${k}`).join(' | ')}`)
      }
    }
  }
  const all = rows.length
  console.log(`\nrisk line written in ${rows.filter((r) => r.risk).length}/${all} answers; model calls: ${calls}`)
  appendFileSync(out, JSON.stringify({ summary: { rows, calls } }) + '\n')
}
void main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1) })
