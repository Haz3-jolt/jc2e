import { BATTERY } from '../src/agents/eval/battery.js'
import { describeDecision } from '../src/agents/view_text.js'
for (const d of BATTERY) {
  try {
    const f = d.build()
    const dt = describeDecision(f.state, f.seat, f.options, f.side, { answerHelp: false, ...(d.mode==='window'?{guide:false}:{}) } as any)
    console.log(`OK  ${d.id.padEnd(18)} ${d.mode} seat ${f.seat} turn ${f.state.turn} kind ${f.state.pending?.kind} yourTurn ${dt.yourTurn} main ${dt.mainCount} msgs ${(d.messages?.(f)??[]).length} | ${(d.messages?.(f)??[])[0]?.text.slice(0,50) ?? ''}`)
  } catch (e) { console.log('ERR', d.id, (e as Error).message.slice(0,150)) }
}
