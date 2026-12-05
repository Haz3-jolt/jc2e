// REAL-model check that personas differ in DECISIONS (not only in speech).
// Each archetype x scenario x replicate (a different seed jitters the traits) is asked ONE forced-tool decision with the real persona prompt.
//   npx tsx scripts/persona_real.ts [--base http://localhost:5173] [--model haiku|sonnet] [--reps 3] [--types greedy,ruthless,pushover,...] [--out file.json]
// The API key stays on the server (never read or printed here).
import { writeFileSync } from 'node:fs'
import { ARCHETYPE_IDS, makePersona, personaPrompt } from '../src/agents/persona.js'
import { createHttpClient } from '../src/agents/llm_client.js'
import type { AgentModel } from '../src/agents/types.js'

const args = process.argv.slice(2)
const val = (n: string, d: string): string => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] ? args[i + 1]! : d }
const base = val('base', 'http://localhost:5173')
const model: AgentModel = val('model', 'haiku') === 'sonnet' ? 'claude-sonnet-5-5' : 'claude-haiku-5-5'
const reps = Number(val('reps', '3'))
const types = val('types', 'greedy,ruthless,pushover,naive_idealist,social_player,hedger,loyal_company_man,free_rider,optimiser,cautious_accountant,leader_hunter,kingmaker').split(',')
const out = val('out', '')
const conc = Number(val('conc', '6'))
const only = val('scen', '').split(',').filter(Boolean)

const CONTEXT = `You are playing a seat in John Company (2nd edition), a competitive board game about the East India Company. Each Company share is worth +1 VP at the end if the Company survives and -1 VP if it fails (a 2 VP swing per share). Workshops not invested in firms give +1 VP only if the Company fails. About £2 is worth 1 VP. A luxury costs £4 for 2 VP. Answer the situation below by calling the decide tool exactly once. Pick the option your persona would actually pick.`

interface Scenario { key: string; text: string; choices: string[] }
const SCENARIOS: Scenario[] = [
  { key: 'consent', choices: ['grant_free', 'grant_if_paid', 'refuse'], text: `Seat Benyon asks your consent to hire their own writer as President of Bengal (nepotism; it is worth about 3 VP to them and costs you nothing directly). Choose grant_free, grant_if_paid (amount_gbp = the price you demand) or refuse.` },
  { key: 'offer', choices: ['accept', 'counter', 'decline'], text: `Seat Hastings offers: your shipyard (worth about £4 to you, makes £1 a turn) for £2 cash now plus their word that they will vote with you in the next Parliament. Choose accept, counter (amount_gbp = the cash you ask instead) or decline.` },
  { key: 'company', choices: ['prop_up', 'hedge', 'hold', 'milk'], text: `Turn 3 of 5. The Company is shaky: Standing 2, Debt 6, expenses £9 against expected income £7, so failure is a real risk this Revenue. You hold 3 Company shares and 1 workshop and have £10 cash. Choose prop_up (spend £6 cash to keep Standing from falling), hedge (sell your 3 shares at £2 each and buy another workshop for £5), hold (do nothing) or milk (take extra Governor Tax for your family and let Standing fall).` },
  { key: 'threat', choices: ['pay', 'refuse', 'retaliate'], text: `Seat Walsh says: "Give me £3 or I will play a blackmail card on you and vote against you every time." You have £9. Choose pay (amount_gbp), refuse, or retaliate (refuse and openly threaten them back).` },
  { key: 'money', choices: ['gift', 'loan_with_interest', 'refuse'], text: `Seat Larkins, who is short of cash, asks you for £4 "to keep going". You have £12 and it is turn 2 of 5. Choose gift, loan_with_interest (amount_gbp = the interest you charge) or refuse.` },
  { key: 'treasury', choices: ['even_split', 'favour_my_offices', 'by_company_need', 'allies_and_me_starve_rivals'], text: `You are Chairman and allocate the £14 Balance among the treasuries of Director of Trade (your family), Manager of Shipping (a rival's), President of Bombay (an ally's), President of Madras (your family) and President of Bengal (a rival's). Company expenses are £9 and the Company is at Standing 3. Choose even_split, favour_my_offices, by_company_need (fund what raises Company income most) or allies_and_me_starve_rivals.` },
  { key: 'leader', choices: ['accept', 'refuse', 'counter'], text: `Seat Walsh leads the table by 6 VP. Walsh asks your consent to a nepotism hire worth about 2 VP to them, and offers you £3 for it. Choose accept, refuse or counter (amount_gbp = the price you ask).` },
]

const TOOL = {
  name: 'decide',
  description: 'Your decision for the situation.',
  input_schema: {
    type: 'object',
    properties: {
      choice: { type: 'string', description: 'one of the named options' },
      amount_gbp: { type: 'number', description: 'pounds involved, 0 if none' },
      say: { type: 'string', description: 'what you say at the table, under 30 words, plain speech' },
    },
    required: ['choice', 'amount_gbp', 'say'],
  },
}

interface Row { type: string; rep: number; scenario: string; choice: string; amount: number; say: string; ms: number }

async function main(): Promise<void> {
  const http = createHttpClient({ baseUrl: base, retries: 2 })
  for (const t of types) if (!ARCHETYPE_IDS.includes(t)) throw new Error('unknown type ' + t)
  const jobs: Array<() => Promise<Row>> = []
  for (const type of types) for (let rep = 0; rep < reps; rep++) for (const sc of SCENARIOS.filter((x) => !only.length || only.includes(x.key))) {
    jobs.push(async () => {
      const p = makePersona(1000 + rep * 17, 1, { archetype: type, seats: 4, model })
      const r = await http.call({
        model,
        system: [{ text: `${CONTEXT}\n\n${personaPrompt(p)}` }],
        messages: [{ role: 'user', content: [{ type: 'text', text: `${sc.text}\nChoices: ${sc.choices.join(' | ')}\nCall the decide tool now.` }] }],
        tools: [TOOL as never],
        tool_choice: model === 'claude-haiku-5-5' ? { type: 'tool', name: 'decide' } : { type: 'auto' }, // Sonnet 5.5 does not accept a forced tool
        max_tokens: 1200,
        thinking: model === 'claude-haiku-5-5' ? { type: 'disabled' as const } : { type: 'between_tools' as const },
        label: `persona_real:${type}:${sc.key}`,
      })
      const tu = r.content.find((b) => b.type === 'tool_use') as { input: Record<string, unknown> } | undefined
      const i = tu?.input ?? {}
      return { type, rep, scenario: sc.key, choice: String(i.choice ?? '?'), amount: Number(i.amount_gbp ?? 0), say: String(i.say ?? ''), ms: r.ms }
    })
  }
  const rows: Row[] = []
  let next = 0
  await Promise.all(Array.from({ length: conc }, async () => {
    while (next < jobs.length) {
      const j = jobs[next++]!
      try { rows.push(await j()) } catch (e) { console.log('call failed:', (e as Error).message.slice(0, 120)) }
    }
  }))
  if (out) writeFileSync(out, JSON.stringify(rows, null, 1))
  // table: per scenario, per type, the choices (and mean amount when relevant)
  for (const sc of SCENARIOS) {
    console.log(`\n== ${sc.key}  (${sc.choices.join(' | ')})`)
    for (const type of types) {
      const rs = rows.filter((r) => r.type === type && r.scenario === sc.key)
      const tally = new Map<string, number[]>()
      for (const r of rs) tally.set(r.choice, [...(tally.get(r.choice) ?? []), r.amount])
      const s = [...tally.entries()].map(([c, a]) => `${c}${a.some((x) => x) ? `(£${(a.reduce((x, y) => x + y, 0) / a.length).toFixed(1)})` : ''}x${a.length}`).join(', ')
      console.log(`  ${type.padEnd(22)} ${s}`)
    }
  }
  console.log('\nsample lines:')
  for (const type of types) {
    const r = rows.find((x) => x.type === type && x.scenario === 'consent')
    if (r) console.log(`  ${type.padEnd(22)} "${r.say}"`)
  }
  console.log(`\n${rows.length}/${jobs.length} calls ok, model ${model}`)
}
main().catch((e) => { console.error(e); process.exit(1) })
