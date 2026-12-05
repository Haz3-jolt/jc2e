import { apply, isOver, legalActions, newGame } from '../src/engine.js'
import { checkInvariants } from '../src/invariants.js'
const players = Number(process.argv[2] ?? 2)
let s = newGame({ scenario: '1710', players, seed: 5, crown: true })
let i = 0
let r = 7
const rnd = () => ((r = (Math.imul(r, 1664525) + 1013904223) >>> 0) / 4294967296)
for (; i < 20000 && !isOver(s); i++) {
  const o = legalActions(s)
  if (!o.length) { console.log('no options', s.phase, s.pending?.kind); break }
  try { s = apply(s, o[Math.floor(rnd() * o.length)]!).state } catch (e) { console.log('ERR', (e as Error).stack, s.pending?.kind); break }
  const inv = checkInvariants(s, true)
  if (inv.length) { console.log('INV', inv); break }
}
console.log(i, s.phase, s.turn, s.winner, s.crown?.fallbacks)
