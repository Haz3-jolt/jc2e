import '../../engine/src/engine.js'
import { reach } from '../src/agents/eval/positions.js'
import { describeDecision } from '../src/agents/view_text.js'
import { legalActions, legalSideActions } from '../../engine/src/engine.js'
const f = reach({kind: process.argv[2]!, seed: Number(process.argv[3]), minTurn: Number(process.argv[4] ?? 1)})
const opts = legalActions(f.state), side = legalSideActions(f.state)
const dt = describeDecision(f.state, f.seat, opts, side, {answerHelp:false})
for (const c of dt.choices) { const a = (dt as any).resolve ? null : null; console.log(c.n, c.side?'S':'M', c.label.slice(0,110), c.params?.map((p:any)=>p.name+':'+p.min+'-'+p.max).join(',') ?? '') }
console.log(JSON.stringify(opts.slice(0,3)))
console.log(JSON.stringify(side.filter(a=>a.type!=='xfer_cash').slice(0,4)))
console.log(JSON.stringify(opts.filter(a=>a.type!=='lease').slice(0,2)))
console.log(Object.values(f.state.enterprises).filter((e:any)=>e.ship).map((e:any)=>e.ship+':'+e.owner).join(' '))
