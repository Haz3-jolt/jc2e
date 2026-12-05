// Record cinema fixtures: a rule-bot game, the first apply whose beats include a kind, written as { before, beats } (play it with __cinema.fixture(url) in the browser).
//   cd web && npx tsx scripts/cinema_fixture.ts            writes fixtures/cinema/{events,revenue,london,operation}.json
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chooseAction, makeRng } from '../../engine/src/bot.js'
import { apply, isOver, legalActions, newGame } from '../../engine/src/engine.js'
import type { GameConfig } from '../../engine/src/types.js'

const out = join(import.meta.dirname, '../fixtures/cinema')
mkdirSync(out, { recursive: true })
const WANT: Record<string, { kinds: string[]; min: number; seed: number }> = {
  events: { kinds: ['order_close'], min: 18, seed: 21 },
  revenue: { kinds: ['expense'], min: 8, seed: 5 },
  london: { kinds: ['london_attrition_roll'], min: 4, seed: 5 },
  operation: { kinds: ['trade_roll'], min: 1, seed: 7 },
}
for (const [name, w] of Object.entries(WANT)) {
  const config: GameConfig = { scenario: '1710', players: 4, seed: w.seed, names: ['Hastings', 'Benyon', 'Walsh', 'Larkins'] }
  let st = newGame(config)
  const rng = makeRng(w.seed)
  let done = false
  for (let i = 0; i < 6000 && !isOver(st) && !done; i++) {
    const a = chooseAction(st, legalActions(st), rng)
    const r = apply(st, a, { beats: true })
    if (r.beats && r.beats.length >= w.min && r.beats.some((b) => w.kinds.includes(b.kind))) {
      writeFileSync(join(out, `${name}.json`), JSON.stringify({ before: st, beats: r.beats, config }))
      console.log(name, r.beats.length, 'beats', r.beats.map((b) => b.kind).join(','))
      done = true
    }
    st = r.state
  }
  if (!done) console.log(name, 'not found')
}
