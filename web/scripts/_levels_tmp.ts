import { BATTERY } from '../src/agents/eval/battery.js'
import { agentObservation } from '../src/agents/view.js'
for (const d of BATTERY) {
  const f = d.build(); const o: any = agentObservation(f.state, f.seat)
  const h = o.companyHealth
  console.log(d.id.padEnd(20), 'level', String(h?.level).padEnd(8), 'standing', f.state.company.standing, 'debt', f.state.company.debt, 'bal', f.state.company.balance, '|', String(h?.headline).slice(0, 110))
}
