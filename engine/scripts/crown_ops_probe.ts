// Probe: plays Crown games with random human decisions and tallies the Crown's ops_* decisions (and generic-fallback use).
import { apply, isOver, legalActions, newGame } from '../src/engine.js'
import type { GameState, ScenarioId } from '../src/types.js'
const games = Number(process.argv[2] ?? 20)
const tally: Record<string, number> = {}
const fb: Record<string, number> = {}
const favors: Record<string, number> = {}
const rewards: Record<string, number> = {}
let seedBase = Number(process.argv[3] ?? 1)
for (let gi = 0; gi < games; gi++) {
  const scenario = (['1710', '1758', '1813', 'long_1710'] as ScenarioId[])[gi % 4]!
  const players = 2 + (gi % 2)
  let rng = (seedBase + gi) * 2654435761 >>> 0
  const rnd = () => ((rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0) / 4294967296)
  let s: GameState = newGame({ scenario, players, seed: seedBase + gi, crown: true, difficulty: (['easy', 'normal', 'hard', 'expert'] as const)[Math.floor(gi / 4) % 4] })
  let seen = 0
  for (let i = 0; i < 20000 && !isOver(s); i++) {
    const o = legalActions(s)
    const a = o[Math.floor(rnd() * o.length)]!
    if (a.type === 'crown_favor') favors[a.favor] = (favors[a.favor] ?? 0) + 1
    const r = apply(s, a)
    for (const l of r.log) {
      const m = /^Crown decides (\S+)/.exec(l.text)
      if (m) tally[m[1]!] = (tally[m[1]!] ?? 0) + 1
      const f = /^Favor: (.*?) \(\+/.exec(l.text)
      if (f) rewards[f[1]!] = (rewards[f[1]!] ?? 0) + 1
      if (l.text.startsWith('New AI card')) tally['(set climate)'] = (tally['(set climate)'] ?? 0) + 1
    }
    s = r.state
    seen++
  }
  for (const [k, v] of Object.entries(s.crown!.fallbacks)) fb[k] = (fb[k] ?? 0) + v
}
const ops = Object.fromEntries(Object.entries(tally).filter(([k]) => k.startsWith('ops_')).sort())
console.log('crown ops decisions', JSON.stringify(ops))
console.log('fallbacks', JSON.stringify(fb))
console.log('rewards', JSON.stringify(rewards))
console.log('set climate', tally['(set climate)'])
console.log('favors used', JSON.stringify(Object.fromEntries(Object.entries(favors).sort())))
