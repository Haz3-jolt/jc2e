// Bot simulation statistics.
// usage: tsx scripts/sim.ts [games=200] [scenario|all=all] [players|all=all] [seedStart=1] [key=value ...]
//   key=value overrides BotParams, e.g. maxDebt=2 tradeDice=3 deploy=false
import { DEFAULT_PARAMS, type BotParams } from '../src/bot.js'
import type { ScenarioId } from '../src/types.js'
import { SCENARIOS, failureReason, failureTurn, playBotGame } from './botlib.js'

const argv = process.argv.slice(2)
const pos = argv.filter((a) => !a.includes('='))
const kv = argv.filter((a) => a.includes('='))
const games = Number(pos[0] ?? 200)
const scenArg = pos[1] ?? 'all'
const playersArg = pos[2] ?? 'all'
const seed0 = Number(pos[3] ?? 1)
const params: Record<string, unknown> = { ...DEFAULT_PARAMS }
for (const a of kv) {
  const [k, v] = a.split('=')
  params[k!] = v === 'true' ? true : v === 'false' ? false : Number(v)
}
const scenarios: ScenarioId[] = scenArg === 'all' ? SCENARIOS : [scenArg as ScenarioId]
const playerCounts = playersArg === 'all' ? [3, 4, 5, 6] : [Number(playersArg)]

interface Row { scenario: ScenarioId; players: number; seed: number }
const rows: Row[] = []
for (let i = 0; i < games; i++) rows.push({ scenario: scenarios[i % scenarios.length]!, players: playerCounts[Math.floor(i / scenarios.length) % playerCounts.length]!, seed: seed0 + i })

const kinds: Record<string, number> = {}
const failReasons: Record<string, number> = {}
const failTurns: Record<string, number> = {}
const reached: Record<string, Record<number, number>> = {}
const perScen: Record<string, { n: number; fail: number; finalReached: number; survived: number; winVp: number; avgVp: number; players: number }> = {}
let totalSteps = 0
let totalMs = 0
let fallbacks = 0
let errors = 0
let tradeIncome = 0
let turnsPlayed = 0
let loans = 0
let loanGames = 0
const errMsgs: string[] = []
const t0 = performance.now()
for (const r of rows) {
  const res = playBotGame({ ...r, params: params as Partial<BotParams>, onStep: (_s, _a, kind) => (kinds[kind] = (kinds[kind] ?? 0) + 1) })
  const s = res.state
  totalSteps += res.steps
  totalMs += res.ms
  fallbacks += res.fallbacks
  if (res.error) {
    errors++
    errMsgs.push(`${r.scenario} ${r.players}p seed=${r.seed}: ${res.error}`)
  }
  const failed = failureReason(s)
  const ps = (perScen[r.scenario] ??= { n: 0, fail: 0, finalReached: 0, survived: 0, winVp: 0, avgVp: 0, players: 0 })
  ps.n++
  if (failed) {
    ps.fail++
    failReasons[failed.replace(/\d+ emergency loans/, 'N emergency loans')] = (failReasons[failed.replace(/\d+ emergency loans/, 'N emergency loans')] ?? 0) + 1
    const ft = failureTurn(s)!
    failTurns[`${r.scenario}:T${ft}`] = (failTurns[`${r.scenario}:T${ft}`] ?? 0) + 1
  }
  const lastTurn = s.turn
  ;(reached[r.scenario] ??= {})[lastTurn] = (reached[r.scenario]![lastTurn] ?? 0) + 1
  // "reached the final turn" = the game was still going at the final turn's Revenue/Final scoring, i.e. the Company did not fail earlier
  if (!failed || failureTurn(s)! >= s.finalTurn) ps.finalReached++
  if (!failed) ps.survived++
  const vps = s.players.map((p) => p.vp)
  ps.winVp += s.winner && s.winner.length ? Math.max(...s.winner.map((w) => s.players[w]!.vp)) : Math.max(...vps)
  ps.avgVp += vps.reduce((a, b) => a + b, 0)
  ps.players += vps.length
  let gameLoans = 0
  for (const l of s.log) {
    const m = /Trade fills .*Company Balance \+£(\d+)/.exec(l.text)
    if (m) tradeIncome += Number(m[1])
    const m2 = /takes (\d+) emergency loan/.exec(l.text)
    if (m2) gameLoans += Number(m2[1])
  }
  loans += gameLoans
  if (gameLoans > 0) loanGames++
  turnsPlayed += s.turn - (s.config.scenario === '1710' || s.config.scenario === 'long_1710' ? 0 : 0) // turns started
}
const wall = performance.now() - t0
const n = rows.length
const survived = Object.values(perScen).reduce((a, x) => a + x.survived, 0)
const reachedFinal = Object.values(perScen).reduce((a, x) => a + x.finalReached, 0)
console.log(`bot sim: ${n} games, params ${JSON.stringify(params)}`)
console.log(`wall ${wall.toFixed(0)}ms (${(wall / n).toFixed(0)}ms/game), ${(totalSteps / n).toFixed(0)} actions/game, bot illegal fallbacks ${fallbacks}, errored games ${errors}`)
console.log(`Company survived to the end (never failed): ${survived}/${n} = ${((100 * survived) / n).toFixed(1)}%; game reached its final turn (failure, if any, only on the final turn): ${((100 * reachedFinal) / n).toFixed(1)}%`)
for (const [sc, x] of Object.entries(perScen)) {
  console.log(
    `  ${sc.padEnd(9)} games ${String(x.n).padStart(4)}  Company failed ${((100 * x.fail) / x.n).toFixed(1).padStart(5)}%  survived ${((100 * x.survived) / x.n).toFixed(1).padStart(5)}%  reached-final ${((100 * x.finalReached) / x.n).toFixed(1).padStart(5)}%  avg winner VP ${(x.winVp / x.n).toFixed(1)}  avg player VP ${(x.avgVp / x.players).toFixed(1)}`,
  )
}
console.log('last turn played (turn when game ended) per scenario:')
for (const [sc, d] of Object.entries(reached)) console.log(`  ${sc.padEnd(9)} ${Object.entries(d).sort((a, b) => Number(a[0]) - Number(b[0])).map(([t, k]) => `T${t}:${k}`).join(' ')}`)
console.log('failure turns:', JSON.stringify(failTurns))
console.log('failure reasons:', JSON.stringify(failReasons))
console.log(`avg Company trade income per game-turn: £${(tradeIncome / Math.max(1, turnsPlayed)).toFixed(1)}; emergency loans/game ${(loans / n).toFixed(2)} (${((100 * loanGames) / n).toFixed(0)}% of games had a loan)`)
console.log('decision kinds (count; per game):')
for (const [k, v] of Object.entries(kinds).sort((a, b) => b[1] - a[1])) console.log(`  ${k.padEnd(24)} ${String(v).padStart(8)}  ${(v / n).toFixed(1)}`)
if (errMsgs.length) console.log('ERRORS:\n  ' + errMsgs.slice(0, 10).join('\n  '))
process.exit(errors ? 1 : 0)
