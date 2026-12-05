// Random-play fuzz harness: plays full games choosing uniformly among legal actions, checking invariants after each.
// usage: tsx scripts/fuzz.ts [games=20] [scenario|all=all] [seedStart=1] [-v] [--side[=prob]] [--no-side] [--from=gameIndex] [--stack] [--crown=solo|two|both] [--difficulty=easy|normal|hard|expert]
//   --crown plays solo (1 human + Crown), two-player (2 humans + Crown) or alternating games; the Crown's own decisions are resolved by the engine, so only favor windows / free choices reach the fuzzer.
//   By default ~4% of the steps are a random legal SIDE action (transfers, promise calls, blackmail plays) instead of the pending
//   decision; --side raises that to 30% (or =prob), --no-side switches it off.
//   Every game uses its own RNG seeded from its game seed, so `fuzz.ts <games> <scenario> <seed0> --from=<gi>` replays one failure.
import { apply, isOver, legalActions, legalSideActions, newGame } from '../src/engine.js'
import { MODULES } from '../src/phases/index.js'
import { checkInvariants } from '../src/invariants.js'
import { BLACKMAIL, PRESTIGE } from '../src/data/index.js'
import type { GameState, ScenarioId } from '../src/types.js'

const argv = process.argv.slice(2)
const flags = argv.filter((a) => a.startsWith('-'))
const pos = argv.filter((a) => !a.startsWith('-'))
const games = Number(pos[0] ?? 20)
const which = pos[1] ?? 'all'
const seed0 = Number(pos[2] ?? 1)
const verbose = flags.includes('-v')
const flagVal = (name: string): string | undefined => flags.find((f) => f === name || f.startsWith(name + '='))?.split('=')[1] ?? (flags.includes(name) ? '' : undefined)
const sideFlag = flagVal('--side')
const sideProb = flags.includes('--no-side') ? 0 : sideFlag === undefined ? 0.04 : sideFlag === '' ? 0.3 : Number(sideFlag)
// --deal (implied by --side): hand every player two face-down blackmail cards and a few prestige enterprises up front, so that card plays,
// scandals, Man on the Inside windows and enterprise trades are exercised far more often than a normal game would.
const deal = flags.includes('--deal') || sideFlag !== undefined
function dealCards(s: GameState, rnd: () => number): void {
  const free = [...s.prestigeDeck, ...s.londonDisplay].filter((id) => !!BLACKMAIL[id])
  for (const p of s.players)
    for (let i = 0; i < 2 && free.length; i++) {
      const id = free.splice(Math.floor(rnd() * free.length), 1)[0]!
      s.prestigeDeck = s.prestigeDeck.filter((x) => x !== id)
      s.londonDisplay = s.londonDisplay.filter((x) => x !== id)
      p.blackmail.push({ id, faceUp: false })
    }
  const ents = Object.values(PRESTIGE).filter((x) => x.kind === 'enterprise')
  for (let i = 0; i < 3; i++) {
    const id = ents[Math.floor(rnd() * ents.length)]!.id
    if (s.enterprises[id]!.owner !== null) continue
    s.prestigeDeck = s.prestigeDeck.filter((x) => x !== id)
    s.londonDisplay = s.londonDisplay.filter((x) => x !== id)
    s.enterprises[id]!.owner = Math.floor(rnd() * s.players.length)
  }
  while (s.londonDisplay.length < 3 && s.prestigeDeck.length) s.londonDisplay.push(s.prestigeDeck.shift()!)
}
const from = Number(flagVal('--from') ?? 0)
const crownMode = flagVal('--crown') // 'solo' | 'two' | 'both' (or '' = both)
const difficultyFlag = flagVal('--difficulty')
const DIFFICULTIES = ['easy', 'normal', 'hard', 'expert'] as const
const scenarios: ScenarioId[] = which === 'all' ? ['1710', '1758', '1813', 'long_1710'] : [which as ScenarioId]

interface Fail { scenario: string; players: number; seed: number; gi: number; step: number; phase: string; kind: string; msg: string }
const fails: Fail[] = []
const stats = { games: 0, completed: 0, steps: 0, sideActions: 0 }
const kinds: Record<string, number> = {}
const sideTypes: Record<string, number> = {}
/** Crown decisions that fell back to the generic default (no registered policy / policy returned nothing legal), by pending kind. */
const crownFallbacks: Record<string, number> = {}
const t0 = Date.now()

for (let gi = from; gi < games; gi++) {
  const scenario = scenarios[gi % scenarios.length]!
  const crown = crownMode !== undefined
  const players = crown ? (crownMode === 'solo' ? 2 : crownMode === 'two' ? 3 : 2 + (gi % 2)) : 3 + (gi % 4)
  const difficulty = (difficultyFlag as (typeof DIFFICULTIES)[number] | undefined) ?? DIFFICULTIES[Math.floor(gi / 4) % 4]!
  const seed = seed0 + gi
  let rngState = (seed * 2654435761) >>> 0
  const rnd = () => ((rngState = (Math.imul(rngState, 1664525) + 1013904223) >>> 0) / 4294967296)
  let s: GameState
  try {
    s = newGame(crown ? { scenario, players, seed, crown: true, difficulty, crownRandomDeal: gi % 5 === 4 } : { scenario, players, seed })
  } catch (e) {
    fails.push({ scenario, players, seed, gi, step: -1, phase: 'setup', kind: '-', msg: String((e as Error).stack ?? e) })
    continue
  }
  stats.games++
  // Crown games are still choosing setup cards here: the extra cards are dealt as soon as the setup is complete
  let dealt = false
  if (deal && s.phase !== 'setup') { dealCards(s, rnd); dealt = true }
  let step = 0
  for (; step < 20000 && !isOver(s); step++) {
    const pend = s.pending
    let a
    let side = false
    if (sideProb > 0 && rnd() < sideProb) {
      const so = legalSideActions(s)
      if (so.length) {
        // pick the action TYPE uniformly first (promise transfers would otherwise swamp everything else)
        const types = [...new Set(so.map((x) => x.type))].sort()
        const ty = types[Math.floor(rnd() * types.length)]!
        const of = so.filter((x) => x.type === ty)
        a = of[Math.floor(rnd() * of.length)]!
        side = true
      }
    }
    if (!a) {
      const opts = legalActions(s)
      if (opts.length === 0) {
        fails.push({ scenario, players, seed, gi, step, phase: s.phase, kind: pend?.kind ?? 'none', msg: 'no legal actions' })
        break
      }
      a = opts[Math.floor(rnd() * opts.length)]!
      kinds[pend!.kind] = (kinds[pend!.kind] ?? 0) + 1
    } else {
      stats.sideActions++
      sideTypes[a.type] = (sideTypes[a.type] ?? 0) + 1
    }
    try {
      s = apply(s, a).state
    } catch (e) {
      fails.push({ scenario, players, seed, gi, step, phase: s.phase, kind: pend?.kind ?? 'none', msg: `${side ? 'SIDE ' : ''}apply threw: ${flags.includes('--stack') ? (e as Error).stack : (e as Error).message} :: ${JSON.stringify(a)}` })
      break
    }
    if (deal && !dealt && s.phase !== 'setup') { dealCards(s, rnd); dealt = true }
    const inv = checkInvariants(s, true)
    if (inv.length) {
      fails.push({ scenario, players, seed, gi, step, phase: s.phase, kind: pend?.kind ?? 'none', msg: `invariant after ${JSON.stringify(a)}: ` + inv.join('; ') })
      break
    }
  }
  stats.steps += step
  if (s.crown) for (const [k, n] of Object.entries(s.crown.fallbacks)) crownFallbacks[k] = (crownFallbacks[k] ?? 0) + n
  if (isOver(s)) {
    stats.completed++
    if (verbose) console.log(`game ${seed} ${scenario}/${players}p finished turn ${s.turn} in ${step} actions; winner=${JSON.stringify(s.winner)}`)
  } else if (!fails.some((f) => f.seed === seed)) {
    fails.push({ scenario, players, seed, gi, step, phase: s.phase, kind: s.pending?.kind ?? 'none', msg: 'did not finish within step budget' })
  }
}
console.log(JSON.stringify({ ...stats, sideProb, wallSeconds: Math.round((Date.now() - t0) / 100) / 10 }))

// Coverage table: every pending kind any module can register vs how often the fuzz decided it.
const allKinds = [...new Set(MODULES.flatMap((m) => Object.keys(m.handlers)))].sort()
const missing = allKinds.filter((k) => !kinds[k])
console.log(`decision kinds covered: ${allKinds.length - missing.length}/${allKinds.length}`)
if (flags.includes('--coverage') || verbose) for (const k of allKinds) console.log(`  ${k.padEnd(28)} ${kinds[k] ?? 0}`)
if (missing.length) console.log('NOT REACHED by this run:', missing.join(', '))
if (crownMode !== undefined) console.log('Crown fallbacks (generic default used):', JSON.stringify(crownFallbacks))
if (sideProb > 0) console.log('side actions:', JSON.stringify(sideTypes))

const byMsg = new Map<string, Fail[]>()
for (const f of fails) {
  const k = `${f.phase}/${f.kind}: ${f.msg.replace(/\d+/g, '#').slice(0, 160)}`
  byMsg.set(k, [...(byMsg.get(k) ?? []), f])
}
for (const [k, v] of byMsg) console.log(`${v.length}× ${k}   e.g. ${v[0]!.scenario} ${v[0]!.players}p seed=${v[0]!.seed} gi=${v[0]!.gi} step=${v[0]!.step} :: ${v[0]!.msg.slice(0, 300)}`)
process.exit(fails.length ? 1 : 0)
