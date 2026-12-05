import '../../engine/src/engine.js'
import { legalActions, legalSideActions } from '../../engine/src/engine.js'
import { createEngineHost, deciderOf } from '../src/agents/orchestrate.js'
import { describeDecision } from '../src/agents/view_text.js'
const seed = Number(process.argv[2] ?? 3); const want = process.argv[3]!; const nth = Number(process.argv[4] ?? 1)
const host = createEngineHost({ scenario: '1710', players: 4, seed }, ['bot','bot','bot','bot'], seed + 100)
let c = 0
for (let n = 0; n < 8000; n++) {
  const st = host.state(); if (!st.pending) break
  const seat = deciderOf(st); if (seat === null) break
  if (st.pending.kind === want && ++c === nth) {
    const d = describeDecision(st, seat, legalActions(st), legalSideActions(st), { answerHelp: false })
    console.log('SEAT', seat, 'turn', st.turn, st.phase); console.log(JSON.stringify(st.pending).slice(0,600)); console.log(d.text.slice(0, 9000)); console.log(d.choices.map(c=>c.n+'. '+c.label).join('\n')); break
  }
  host.applyMain(seat, host.choose!(seat))
}
