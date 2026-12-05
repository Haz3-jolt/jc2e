import { byId } from '../src/agents/eval/battery.js'
import { runOne } from '../src/agents/eval/run.js'
import { LlmError } from '../src/agents/types.js'
const id = process.argv[2]!, arch = process.argv[3] ?? 'greedy'
const client = { async call(r: any) { console.log('SYSTEM[2] persona:\n' + r.system[1].text.slice(0, 200) + '...\nSYSTEM[3] memory:\n' + r.system[2].text.slice(0,300)); console.log('USER:\n' + r.messages[0].content); console.log('tools', r.tools.map((t:any)=>t.name), 'tool_choice', JSON.stringify(r.tool_choice), 'thinking', JSON.stringify(r.thinking), r.effort); throw new LlmError('stop', 400, false) } } as any
const row = await runOne(byId(id), arch, 0, { iter: 'show', model: 'claude-haiku-5-5', client, counter: { calls: 0, cap: 5 } })
console.log(row.err)
