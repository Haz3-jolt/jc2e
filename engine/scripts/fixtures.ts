// Samples real game states for every pending decision kind and writes them to web/fixtures/ so the UI can render any decision in isolation.
// usage: tsx scripts/fixtures.ts [games=400] [perKind=3]
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { apply, isOver, legalActions, newGame } from '../src/engine.js'
import type { GameConfig, GameState, ScenarioId } from '../src/types.js'

const games = Number(process.argv[2] ?? 400)
const perKind = Number(process.argv[3] ?? 3)
const out = join(import.meta.dirname, '../../web/fixtures')
rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })

let r = 20261023
const rnd = () => ((r = (Math.imul(r, 1664525) + 1013904223) >>> 0) / 4294967296)
const scenarios: ScenarioId[] = ['1710', '1758', '1813', 'long_1710']
const seen = new Map<string, { turn: number; file: string }[]>()
const index: Record<string, string[]> = {}

for (let gi = 0; gi < games; gi++) {
  const mode = gi % 5
  const config: GameConfig =
    mode === 3 ? { scenario: scenarios[gi % 4]!, players: 2, seed: 1000 + gi, crown: true, difficulty: (['easy', 'normal', 'hard', 'expert'] as const)[gi % 4]! }
    : mode === 4 ? { scenario: scenarios[gi % 4]!, players: 3, seed: 1000 + gi, crown: true, difficulty: 'normal' }
    : { scenario: scenarios[gi % 4]!, players: 3 + (gi % 4), seed: 1000 + gi, ...(gi % 17 === 0 ? { draftSetup: true } : {}) }
  let s: GameState = newGame(config)
  for (let step = 0; step < 6000 && !isOver(s); step++) {
    const k = s.pending!.kind
    const list = seen.get(k) ?? []
    if (list.length < perKind && !list.some((x) => x.turn === s.turn && list.length >= 1 && rnd() < 0.7) && rnd() < 0.5) {
      const file = `${k}-${list.length + 1}.json`
      writeFileSync(join(out, file), JSON.stringify({ kind: k, config, state: s }))
      list.push({ turn: s.turn, file })
      seen.set(k, list)
      ;(index[k] ??= []).push(file)
    }
    const o = legalActions(s)
    s = apply(s, o[Math.floor(rnd() * o.length)]!).state
  }
}
writeFileSync(join(out, 'index.json'), JSON.stringify(index, null, 1))
console.log(`wrote ${Object.values(index).flat().length} fixtures for ${Object.keys(index).length} decision kinds`)
console.log(Object.keys(index).sort().join(' '))
