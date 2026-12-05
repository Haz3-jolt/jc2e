// Rules audit: plays bot games and re-checks every engine transition against the rulebook (see scripts/audit_lib.ts).
// usage: tsx scripts/audit.ts [games=30] [scenario|all=all] [players|all=all] [seedStart=1] [--only=a,b] [--examples] [--logs]
//   --examples  also run the rulebook's worked examples (p23 loot division, p21 trade, p41-42 firms) against the engine
//   --random=p  answer each decision at random with probability p instead of using the bot (stress test odd states)
//   --side=p    inject a random legal side action (transfer, promise call, blackmail play) with probability p before each decision
//   --logs      print the full log of every game that produced a violation
// Every transition = one action handler call or one advance() step of a phase module. The checkers receive deep copies of
// the state before and after plus the log lines of the step, and re-derive the expected result independently.
import { apply, isOver, legalActions, newGame } from '../src/engine.js'
import { MODULES, SIDE_HANDLERS } from '../src/phases/index.js'
import type { Action, GameState, ScenarioId } from '../src/types.js'
import { ALL_CHECKERS, lootRef, type Ev, type GameMem } from './audit_lib.js'
import { SCENARIOS, playBotGame } from './botlib.js'
import { divideLoot } from '../src/ops/deploy.js'

const argv = process.argv.slice(2)
const pos = argv.filter((a) => !a.startsWith('--'))
const flag = (n: string) => argv.find((a) => a.startsWith(`--${n}`))
const games = Number(pos[0] ?? 30)
const scenArg = pos[1] ?? 'all'
const playersArg = pos[2] ?? 'all'
const seed0 = Number(pos[3] ?? 1)
const only = flag('only')?.split('=')[1]?.split(',')
const wantLogs = !!flag('logs')
const wantExamples = !!flag('examples')
const randomRate = Number(flag('random')?.split('=')[1] ?? 0)
const sideRate = Number(flag('side')?.split('=')[1] ?? 0)
const checkers = Object.entries(ALL_CHECKERS).filter(([k]) => !only || only.includes(k))

// ───────────── instrumentation: wrap every phase module's advance() and every handler's apply() ─────────────
interface Violation { game: string; turn: number; phase: string; step: string; checker: string; msg: string }
let mem: GameMem | null = null
let gameName = ''
const violations: Violation[] = []
let transitions = 0
const crashes: string[] = []
function emit(ev: Ev): void {
  if (!mem) return
  transitions++
  const cov = `${ev.kind}:${ev.phase}/${ev.step}${ev.pend ? '/' + ev.pend : ''}`
  mem.coverage[cov] = (mem.coverage[cov] ?? 0) + 1
  for (const [name, fn] of checkers) {
    try {
      for (const msg of fn(ev, mem)) violations.push({ game: gameName, turn: ev.before.turn, phase: ev.phase, step: ev.step + (ev.pend ? ':' + ev.pend : ''), checker: name, msg })
    } catch (e) {
      crashes.push(`${name} crashed at ${gameName} ${cov}: ${(e as Error).message}`)
    }
  }
}
for (const m of MODULES) {
  const adv = m.advance.bind(m)
  m.advance = (g) => {
    const before = structuredClone(g.s)
    const l0 = g.s.log.length
    adv(g)
    emit({ kind: 'advance', phase: before.phase, step: before.step, before, after: g.s, raw: g.s.log.slice(l0) })
  }
  for (const [kind, h] of Object.entries(m.handlers)) {
    const ap = h.apply.bind(h)
    h.apply = (g, p, a) => {
      const before = structuredClone(g.s)
      const l0 = g.s.log.length
      ap(g, p, a)
      emit({ kind: 'handler', phase: before.phase, step: before.step, pend: kind, action: a, before, after: g.s, raw: g.s.log.slice(l0) })
    }
  }
}

for (const [type, h] of Object.entries(SIDE_HANDLERS)) {
  const ap = h.apply.bind(h)
  h.apply = (g, a) => {
    const before = structuredClone(g.s)
    const l0 = g.s.log.length
    ap(g, a)
    emit({ kind: 'handler', phase: before.phase, step: before.step, pend: `side:${type}`, action: a, before, after: g.s, raw: g.s.log.slice(l0) })
  }
}

// ───────────── worked examples from the rulebook ─────────────
const exampleFailures: string[] = []
function examples(): void {
  const eq = (name: string, got: unknown, want: unknown) => {
    if (JSON.stringify(got) !== JSON.stringify(want)) exampleFailures.push(`${name}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`)
  }
  // p23 "Dividing Loot": Hyderabad £15, Madras Army under Pink (seat 0) with 3 officers (Pink 1, Yellow 1, Blue 1) and 2 regiments.
  const ref = lootRef(15, 0, 3, { 0: 1, 1: 1, 2: 1 }, 2)
  eq('p23 reference loot (pay)', ref.pay, { 0: 6, 1: 3, 2: 2 })
  eq('p23 reference loot (bank)', ref.bank, 4)
  const eng = divideLoot(15, 0, [0, 1, 2], { 0: 1, 1: 1, 2: 1 }, 2)
  eq('p23 engine divideLoot (pay)', eng.pay, { 0: 6, 1: 3, 2: 2 })
  eq('p23 engine divideLoot (bank)', eng.bank, 4)
  // loot minimum / commander without officers
  eq('loot: commander only', divideLoot(3, 1, [0, 1, 2], {}, 0).pay, { 1: 3 })
  // clockwise from the commander (seat 2 of 3)
  eq('loot clockwise from commander', divideLoot(4, 2, [2, 0, 1], { 0: 1, 1: 2 }, 0).pay, { 2: 1, 0: 1, 1: 2 })
  eq('loot ref clockwise', lootRef(4, 2, 3, { 0: 1, 1: 2 }, 0).pay, { 2: 1, 0: 1, 1: 2 })
}

// ───────────── main ─────────────
const scenarios: ScenarioId[] = scenArg === 'all' ? SCENARIOS : [scenArg as ScenarioId]
const counts = playersArg === 'all' ? [3, 4, 5, 6] : [Number(playersArg)]
const coverage: Record<string, number> = {}
const verified: Record<string, number> = {}
let finished = 0
const logsToPrint: GameState[] = []
for (let i = 0; i < games; i++) {
  const scenario = scenarios[i % scenarios.length]!
  const players = counts[Math.floor(i / scenarios.length) % counts.length]!
  const seed = seed0 + i
  gameName = `${scenario}/${players}p/seed${seed}`
  mem = { firmFilled: new Set(), companyFilled: new Set(), deploy: null, turn: 0, trades: {}, debtAdvances: 0, consentYes: 0, lastCheck: [], support: null, verified, coverage }
  const nBefore = violations.length
  const res = playBotGame({
    scenario,
    players,
    seed,
    randomRate,
    sideRate,
    onStep: (s) => {
      if (s.turn !== mem!.turn) {
        mem!.turn = s.turn
        mem!.firmFilled = new Set()
        mem!.companyFilled = new Set()
        mem!.debtAdvances = 0
        mem!.trades = {}
      }
    },
  })
  if (res.error) violations.push({ game: gameName, turn: res.state.turn, phase: res.state.phase, step: '-', checker: 'harness', msg: res.error })
  if (isOver(res.state)) finished++
  if (wantLogs && violations.length > nBefore) logsToPrint.push(res.state)
}
mem = null
if (wantExamples) examples()

// ───────────── determinism and purity (a few games) ─────────────
const detFailures: string[] = []
{
  const n = Math.min(games, 6)
  for (let i = 0; i < n; i++) {
    const scenario = scenarios[i % scenarios.length]!
    const players = counts[Math.floor(i / scenarios.length) % counts.length]!
    const seed = seed0 + i
    let pre = ''
    let impure = 0
    const first = playBotGame({
      scenario, players, seed, randomRate,
      onStep: (s) => { pre = JSON.stringify(s) },
      afterStep: (b) => { if (JSON.stringify(b) !== pre) impure++ },
    })
    const second = playBotGame({ scenario, players, seed, randomRate })
    if (JSON.stringify(first.state) !== JSON.stringify(second.state)) detFailures.push(`${scenario}/${players}p/seed${seed}: two runs with the same seed and policy ended in different states`)
    if (impure) detFailures.push(`${scenario}/${players}p/seed${seed}: apply() mutated its input state ${impure} times`)
  }
}

// ───────────── report ─────────────
const norm = (s: string) => s.replace(/\d+/g, 'N')
const groups = new Map<string, { n: number; first: Violation }>()
for (const v of violations) {
  const k = `${v.checker}: ${norm(v.msg)}`
  const g = groups.get(k)
  if (g) g.n++
  else groups.set(k, { n: 1, first: v })
}
console.log(`audit: ${games} games (${finished} finished), ${transitions} transitions checked, ${violations.length} violations in ${groups.size} distinct kinds, ${crashes.length} checker crashes`)
console.log('verified facts (count of individually re-derived results):')
for (const [k, v] of Object.entries(verified).sort()) console.log(`  ${k.padEnd(40)} ${v}`)
console.log(detFailures.length ? 'DETERMINISM/PURITY FAILURES:\n  ' + detFailures.join('\n  ') : 'determinism + purity: same seed and policy give identical games; apply() never mutates its input state')
if (wantExamples) console.log(exampleFailures.length ? 'EXAMPLE FAILURES:\n  ' + exampleFailures.join('\n  ') : 'rulebook worked examples: all ok')
for (const [k, g] of [...groups].sort((a, b) => b[1].n - a[1].n)) {
  console.log(`\n[${g.n}x] ${k}\n    e.g. ${g.first.game} T${g.first.turn} ${g.first.phase}/${g.first.step}: ${g.first.msg}`)
}
if (crashes.length) console.log('\nCHECKER CRASHES:\n  ' + [...new Set(crashes)].slice(0, 10).join('\n  '))
if (process.argv.includes('--coverage')) {
  console.log('\ntransition coverage:')
  for (const [k, v] of Object.entries(coverage).sort()) console.log(`  ${k.padEnd(60)} ${v}`)
}
for (const s of logsToPrint.slice(0, 3)) {
  console.log(`\n==== LOG ${s.config.scenario}/${s.config.players}p/seed${s.config.seed} ====`)
  for (const l of s.log) console.log(`T${l.turn} ${l.phase}: ${l.text}`)
}
void apply
void legalActions
void newGame
void (null as unknown as Action)
process.exit(violations.length + crashes.length + exampleFailures.length + detFailures.length ? 1 : 0)
