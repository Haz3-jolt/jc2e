// Prints one example of every pending decision kind with its options (for designing bots / UIs).
import { apply, isOver, legalActions, newGame } from '../src/engine.js'
const seen = new Map<string, string>()
let seed = 1
let r = 99
const rnd = () => ((r = (Math.imul(r, 1664525) + 1013904223) >>> 0) / 4294967296)
while (seed < 40) {
  let s = newGame({ scenario: (['1710', '1758', '1813', 'long_1710'] as const)[seed % 4]!, players: 3 + (seed % 4), seed })
  for (let i = 0; i < 5000 && !isOver(s); i++) {
    const o = legalActions(s)
    const k = s.pending!.kind
    if (!seen.has(k)) seen.set(k, `[${k}] ${s.pending!.prompt}\n  data=${JSON.stringify(s.pending!.data).slice(0, 220)}\n` + o.slice(0, 5).map((a) => '    ' + JSON.stringify(a).slice(0, 170)).join('\n') + `\n    (${o.length} options)`)
    s = apply(s, o[Math.floor(rnd() * o.length)]!).state
  }
  seed++
}
for (const v of [...seen.values()].sort()) console.log(v + '\n')
