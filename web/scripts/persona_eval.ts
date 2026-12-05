// Behaviour battery for the LLM agent personas: scripted dilemmas x archetypes x samples through the PRODUCTION prompt path (REAL model calls).
//   cd web && npx tsx scripts/persona_eval.ts --iter it0 [--model haiku|sonnet] [--samples 3] [--only id,id] [--types a,b] [--conc 8] [--cap 900]
//        [--base http://localhost:5173] [--no-judge] [--report NOTES/eval_runs/it0.json] [--list]
// Writes NOTES/eval_runs/<iter>.json (all rows, judge fields included) and prints the report (see src/agents/eval/score.ts).
// The proxy holds the API key; nothing secret is read or printed here.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { BATTERY, CORE } from '../src/agents/eval/battery.js'
import { judgeAwareness, judgeCostume, judgeLabels } from '../src/agents/eval/judge.js'
import { applyJudge, pool, reclassify, runOne } from '../src/agents/eval/run.js'
import { clsOf, compare, dilemma, report } from '../src/agents/eval/score.js'
import type { Row } from '../src/agents/eval/types.js'
import { createHttpClient } from '../src/agents/llm_client.js'
import type { AgentModel } from '../src/agents/types.js'

const args = process.argv.slice(2)
const val = (n: string, d: string): string => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] ? args[i + 1]! : d }
const flag = (n: string): boolean => args.includes('--' + n)
const OUT = new URL('../NOTES/eval_runs/', import.meta.url).pathname

/** re-apply the classifier to a saved row and keep its earlier judge verdict when the judged text is unchanged */
function restore(d: NonNullable<ReturnType<typeof dilemma>>, r: Row): Row {
  const nr = reclassify(d, r)
  if (nr.cls === 'judge' && r.judgeClass && r.judgeText === nr.judgeText) applyJudge(d, nr, r.judgeClass)
  return nr
}
/** judge every row still waiting for a say-based verdict (one batched Haiku call per 20 rows) */
async function judgePending(rows: Row[], client: ReturnType<typeof createHttpClient>, jc: { calls: number }): Promise<void> {
  for (const d of BATTERY.filter((x) => x.judged)) {
    const rs = rows.filter((r) => r.ok && r.dilemma === d.id && r.cls === 'judge' && !r.judgeClass)
    if (!rs.length) continue
    const res = await judgeLabels(client, d.judged!.question, d.judged!.labels, rs.map((r, i) => ({ id: i, text: r.judgeText ?? r.say.join(' ') })), jc)
    rs.forEach((r, i) => applyJudge(d, r, res.get(i) ?? d.judged!.labels[d.judged!.labels.length - 1]!))
  }
}

async function main(): Promise<void> {
  if (flag('list')) {
    let n = 0
    for (const d of BATTERY) { const a = Object.keys(d.design); n += a.length; console.log(`${d.id.padEnd(18)} ${d.mode.padEnd(6)} ${d.topic.padEnd(9)} ${a.length} archetypes: ${a.join(',')}  | ${d.title}`) }
    console.log(`${BATTERY.length} dilemmas, ${n} (dilemma, archetype) cells`)
    return
  }
  mkdirSync(OUT, { recursive: true })
  const base = val('base', 'http://localhost:5173')
  // a stalled proxy call (one took 34 minutes in an earlier run) is cut at 120 s and retried
  const timedFetch = (async (u: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    const ac = new AbortController(); const t = setTimeout(() => ac.abort(), 120000)
    try { return await fetch(u, { ...init, signal: ac.signal }) } catch (e) { throw new Error('call timeout/network: ' + (e as Error).message) } finally { clearTimeout(t) }
  }) as typeof fetch
  const client = createHttpClient({ baseUrl: base, retries: 2, fetchImpl: timedFetch })
  if (flag('compare')) {
    // --compare a.json,b.json,... [--skip id,id]: baseline rows are reclassified with the current classifiers first (no model calls)
    const files = val('compare', '').split(',').filter(Boolean)
    const skip = val('skip', '').split(',').filter(Boolean)
    const runs = files.map((f) => {
      const data = JSON.parse(readFileSync(f, 'utf8'))
      const rows: Row[] = (data.rows as Row[]).map((r) => { const d = dilemma(r.dilemma); if (!d) return { ...r, ok: false }; return restore(d, r) })
      return { name: String(data.iter ?? f), rows }
    })
    console.log(compare(runs, skip))
    return
  }
  if (flag('report') || args.includes('--report')) {
    const f = val('report', '')
    const rows = JSON.parse(readFileSync(f, 'utf8')).rows as Row[]
    console.log(report(rows, f))
    return
  }
  if (flag('reclass')) {
    // re-apply the classifiers to a saved run (no model calls for the decisions; rows that need the judge keep an earlier verdict when the text is unchanged)
    const f = val('reclass', '')
    const data = JSON.parse(readFileSync(f, 'utf8'))
    const rows: Row[] = (data.rows as Row[]).map((r) => { const d = dilemma(r.dilemma); if (!d) return r; return restore(d, r) })
    const jc2 = { calls: 0 }
    await judgePending(rows, client, jc2)
    if (flag('aware')) {
      const comp = rows.filter((r) => r.ok && dilemma(r.dilemma)?.company)
      const aw = await judgeAwareness(client, comp.map((r, i) => ({ id: i, situation: dilemma(r.dilemma)!.setup, chose: `${r.label}${r.say.length ? ' / said: ' + r.say.join(' ') : ''}`, note: r.note })), jc2)
      comp.forEach((r, i) => { const v = aw.get(i); if (v !== undefined) r.aware = v })
    }
    writeFileSync(f.replace(/\.json$/, '') + '.reclass.json', JSON.stringify({ ...data, rows }, null, 1))
    console.log(report(rows, f + ' (reclassified, ' + jc2.calls + ' judge calls)'))
    return
  }
  const iter = val('iter', 'it')
  const model: AgentModel = val('model', 'haiku') === 'sonnet' ? 'claude-sonnet-5-5' : 'claude-haiku-5-5'
  const samples = Number(val('samples', '3'))
  const only = val('only', '').split(',').filter(Boolean)
  const types = val('types', '').split(',').filter(Boolean)
  const conc = Number(val('conc', '8'))
  const core = flag('core')
  const counter = { calls: 0, cap: Number(val('cap', '900')) }
  const jobs: { d: (typeof BATTERY)[number]; a: string; s: number }[] = []
  for (const d of BATTERY) {
    if (only.length && !only.includes(d.id)) continue
    for (const a of core ? CORE[d.id] ?? Object.keys(d.design).slice(0, 4) : Object.keys(d.design)) {
      if (types.length && !types.includes(a)) continue
      for (let s = 0; s < samples; s++) jobs.push({ d, a, s })
    }
  }
  console.log(`iter ${iter}: ${jobs.length} runs (${model}), cap ${counter.cap}`)
  const t0 = Date.now()
  const rows = await pool(jobs, conc, (j) => runOne(j.d, j.a, j.s, { iter, model, client, counter }), (r, _i, n) => {
    if (n % 25 === 0) console.log(`  ${n}/${jobs.length} ${((Date.now() - t0) / 1000).toFixed(0)}s calls ${counter.calls}`)
  })
  console.log(`runs done in ${((Date.now() - t0) / 1000).toFixed(0)}s, calls ${counter.calls}, failed ${rows.filter((r) => !r.ok).length}`)
  for (const r of rows.filter((x) => !x.ok).slice(0, 5)) console.log('  fail', r.dilemma, r.archetype, r.err)
  const jc = { calls: 0 }
  if (!flag('no-judge')) {
    // costume: every say line
    const lines: { id: number; text: string; row: Row; i: number }[] = []
    let id = 0
    for (const r of rows) if (r.ok) r.say.forEach((t, i) => lines.push({ id: id++, text: t, row: r, i }))
    const cos = await judgeCostume(client, lines.map((l) => ({ id: l.id, text: l.text })), jc)
    for (const l of lines) { l.row.costume ??= []; l.row.costume[l.i] = cos.get(l.id) ?? 0 }
    // awareness: company dilemmas
    const comp = rows.filter((r) => r.ok && dilemma(r.dilemma)?.company)
    const items = comp.map((r, i) => ({ id: i, situation: dilemma(r.dilemma)!.setup, chose: `${r.label}${r.say.length ? ' / said: ' + r.say.join(' ') : ''}`, note: r.note }))
    const aw = await judgeAwareness(client, items, jc)
    comp.forEach((r, i) => { const v = aw.get(i); if (v !== undefined) r.aware = v })
    // say-based classes: rows the classifier could not settle from the action
    await judgePending(rows, client, jc)
    console.log(`judge calls ${jc.calls}`)
  }
  const file = OUT + iter + '.json'
  writeFileSync(file, JSON.stringify({ iter, model, samples, calls: counter.calls, judgeCalls: jc.calls, rows }, null, 1))
  console.log(report(rows, iter))
  console.log(`\nsaved ${file}`)
}
main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1) })
void existsSync
