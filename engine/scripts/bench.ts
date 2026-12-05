import { apply, isOver, legalActions, newGame } from '../src/engine.js'
let r = 7
const rnd = () => ((r = (Math.imul(r, 1664525) + 1013904223) >>> 0) / 4294967296)
let nApply = 0, tApply = 0, nOpt = 0, tOpt = 0, nGames = 0
const t0 = performance.now()
for (let seed = 1; seed <= 60; seed++) {
  let s = newGame({ scenario: (['1710', '1758', '1813', 'long_1710'] as const)[seed % 4]!, players: 3 + (seed % 4), seed })
  nGames++
  while (!isOver(s)) {
    const a0 = performance.now(); const o = legalActions(s); tOpt += performance.now() - a0; nOpt++
    const a = o[Math.floor(rnd() * o.length)]!
    const b0 = performance.now(); s = apply(s, a).state; tApply += performance.now() - b0; nApply++
  }
}
console.log(`games ${nGames}; apply ${nApply} calls avg ${(tApply / nApply * 1000).toFixed(0)}µs; legalActions avg ${(tOpt / nOpt * 1000).toFixed(0)}µs; wall ${(performance.now() - t0).toFixed(0)}ms`)
const s0 = newGame({ scenario: '1813', players: 5, seed: 1 })
const t1 = performance.now(); for (let i = 0; i < 2000; i++) structuredClone(s0); console.log(`structuredClone(state) avg ${((performance.now() - t1) / 2000 * 1000).toFixed(0)}µs; JSON size ${JSON.stringify(s0).length} bytes`)
