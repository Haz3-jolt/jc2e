import '../../engine/src/engine.js'
import { legalActions, legalSideActions } from '../../engine/src/engine.js'
import { createEngineHost, deciderOf } from '../src/agents/orchestrate.js'
import { describeDecision } from '../src/agents/view_text.js'
const seed = Number(process.argv[2] ?? 3); const wants = process.argv[3]!.split(','); const nth = Number(process.argv[4] ?? 1); const full = process.argv[5] === 'full'
const host = createEngineHost({ scenario: '1710', players: 4, seed }, ['bot','bot','bot','bot'], seed + 100)
const cnt: Record<string, number> = {}
for (let n = 0; n < 8000; n++) {
  const st = host.state(); if (!st.pending) break
  const seat = deciderOf(st); if (seat === null) break
  const k = st.pending.kind
  if (wants.includes(k) && (cnt[k] = (cnt[k] ?? 0) + 1) === nth) {
    const d = describeDecision(st, seat, legalActions(st), legalSideActions(st), { answerHelp: false })
    console.log('#####', k, 'SEAT', seat, 'turn', st.turn, st.phase, JSON.stringify(st.pending).slice(0,500))
    const t = d.text; const i = t.indexOf('YOUR DECISION'); console.log(full ? t : t.slice(i, i + 3500))
  }
  host.applyMain(seat, host.choose!(seat))
}
