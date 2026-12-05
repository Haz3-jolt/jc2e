import { byId } from '../src/agents/eval/battery.js'
import { describeDecision } from '../src/agents/view_text.js'
for (const id of ['hire_own','alliance_buy','div_failing']) {
  const f = byId(id).build(); const dt = describeDecision(f.state, f.seat, f.options, f.side, {answerHelp:false})
  console.log(id, 'seat', f.seat, JSON.stringify(f.state.pending!.data).slice(0,300)); for (const c of dt.choices.filter(c=>!c.side)) console.log('  ', c.n, c.label.slice(0,100)); console.log(JSON.stringify(f.options.slice(0,2)))
}
