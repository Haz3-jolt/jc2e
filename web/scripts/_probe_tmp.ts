import '../../engine/src/engine.js'
import { reach } from '../src/agents/eval/positions.js'
import { describeDecision } from '../src/agents/view_text.js'
import { legalActions, legalSideActions } from '../../engine/src/engine.js'
const specs: any[] = [
 {kind:'hiring_consent', seed:3, nth:2},
 {kind:'hiring_consent', seed:5},
 {kind:'parl_vote', seed:3},
 {kind:'hiring_vote', seed:3},
 {kind:'hiring_pick', seed:3, pred:(st:any,seat:number)=>true},
 {kind:'family_action', seed:3, minTurn:2},
 {kind:'ops_chairman_action', seed:3},
 {kind:'econ_dividends', seed:3},
 {kind:'pres_trade_spend', seed:1},
 {kind:'ops_director_action', seed:3},
 {kind:'pres_deploy', seed:1, minTurn:3},
 {kind:'ops_shipping_action', seed:1},
]
for (const sp of specs) {
  try {
    const f = reach(sp); const st = f.state
    const mine = Object.values(st.enterprises).filter((e:any)=>e.owner===f.seat).map((e:any)=>e.kind)
    console.log(sp.kind, sp.seed, 'seat', f.seat, 'turn', st.turn, 'cash', st.players.map(p=>p.cash).join('/'), 'vp', st.players.map(p=>p.vp).join('/'), 'chair', st.chairman, 'standing', st.company.standing, 'debt', st.company.debt, 'bal', st.company.balance, 'mine', mine.join(','), 'court', st.court.join(''), st.chairmanShare)
    if (sp.kind==='hiring_pick') console.log(JSON.stringify(st.pending!.data).slice(0,400))
  } catch (e) { console.log(sp.kind, 'ERR', (e as Error).message) }
}
