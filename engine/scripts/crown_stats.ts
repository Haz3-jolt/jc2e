// usage: tsx scripts/crown_stats.ts [games=20] [seedStart=1] [solo|two|both=both] [easy|normal|hard|expert]
// Plays full Crown games with the heuristic bot and prints how often the Crown decided each pending kind and how often the generic fallback answered (no policy).
import { playBotGame, SCENARIOS } from './botlib.js'

const games = Number(process.argv[2] ?? 20)
const seed0 = Number(process.argv[3] ?? 1)
const mode = process.argv[4] ?? 'both'
const difficulty = (process.argv[5] ?? 'normal') as 'easy' | 'normal' | 'hard' | 'expert'
const decided: Record<string, number> = {}
const fallbacks: Record<string, number> = {}
let errors = 0
for (let gi = 0; gi < games; gi++) {
  const players = mode === 'solo' ? 2 : mode === 'two' ? 3 : 2 + (gi % 2)
  const r = playBotGame({ scenario: SCENARIOS[gi % SCENARIOS.length]!, players, seed: seed0 + gi, config: { crown: true, difficulty }, checkInv: true })
  if (r.error) {
    errors++
    console.log(`game ${seed0 + gi} (${players} seats): ${r.error}`)
  }
  for (const e of r.state.log) {
    const m = /^Crown decides (\S+)/.exec(e.text)
    if (m) decided[m[1]!] = (decided[m[1]!] ?? 0) + 1
  }
  for (const [k, n] of Object.entries(r.state.crown?.fallbacks ?? {})) fallbacks[k] = (fallbacks[k] ?? 0) + n
}
const kinds = Object.keys(decided).sort()
console.log('Crown decisions by kind:')
for (const k of kinds) console.log(`  ${k.padEnd(26)} ${String(decided[k]).padStart(6)}   fallback ${fallbacks[k] ?? 0}`)
console.log('fallback kinds:', JSON.stringify(fallbacks), 'errors:', errors)
