import { reach, giveBlackmail, frame, makeLeader } from '../src/agents/eval/positions.js'
const f = reach({kind:'parl_vote', seed:3})
giveBlackmail(f.state, f.seat, 'bm_scandal_leadenhall_street')
const fr = frame(f)
console.log('seat', f.seat, 'phase', f.state.phase, fr.side.filter(a=>a.type==='play_blackmail').map(a=>JSON.stringify(a)).join('\n'))
console.log(Object.entries(f.state.offices).filter(([,o])=>o.inPlay).map(([k,o])=>k+':'+o.holder).join(' '))
