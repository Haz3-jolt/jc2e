import '../../engine/src/engine.js'
import { legalActions, legalSideActions } from '../../engine/src/engine.js'
import { createEngineHost, deciderOf } from '../src/agents/orchestrate.js'
import { describeDecision } from '../src/agents/view_text.js'
const seed = Number(process.argv[2] ?? 3)
const host = createEngineHost({ scenario: '1710', players: 4, seed }, ['bot','bot','bot','bot'], seed + 100)
const seen = new Map<string, {n:number, first:number, maxOpts:number}>()
for (let n = 0; n < 8000; n++) {
  const st = host.state(); if (!st.pending) break
  const seat = deciderOf(st); if (seat === null) break
  const k = st.pending.kind
  const o = legalActions(st).length
  const e = seen.get(k) ?? { n: 0, first: n, maxOpts: 0 }
  e.n++; e.maxOpts = Math.max(e.maxOpts, o); seen.set(k, e)
  host.applyMain(seat, host.choose!(seat))
}
for (const [k, v] of seen) console.log(k.padEnd(28), v.n, 'first@', v.first, 'maxopts', v.maxOpts)
