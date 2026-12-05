import { byId } from '../src/agents/eval/battery.js'
import { describeDecision } from '../src/agents/view_text.js'
const f = byId(process.argv[2]!).build(); const dt = describeDecision(f.state, f.seat, f.options, f.side, {answerHelp:false})
console.log(dt.choices.filter(c=>/blackmail|Play/i.test(c.label)).map(c=>c.n+' '+c.label.slice(0,200)).join('\n'))
console.log('side types', [...new Set(f.side.map(a=>a.type))].join(','))
console.log(JSON.stringify(f.state.players.map(p=>({vp:p.vp,bm:p.blackmail}))))
console.log(Object.entries(f.state.offices).filter(([,o])=>o.inPlay).map(([k,o])=>k+':'+o.holder).join(' '))
