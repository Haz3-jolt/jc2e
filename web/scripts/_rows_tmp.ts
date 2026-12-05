import { readFileSync } from 'node:fs'
const f = process.argv[2]!; const only = (process.argv[3] ?? '').split(',').filter(Boolean); const arch = (process.argv[4] ?? '').split(',').filter(Boolean)
const rows = JSON.parse(readFileSync(f, 'utf8')).rows
for (const r of rows) {
  if (only.length && !only.includes(r.dilemma)) continue
  if (arch.length && !arch.includes(r.archetype)) continue
  console.log(`[${r.dilemma}] ${r.archetype}#${r.sample} => ${r.cls}${r.judgeClass ? '/' + r.judgeClass : ''} | ${r.label.slice(0, 60)} ${JSON.stringify(r.params)} act=${r.act ?? ''} v=${r.verdicts.join(',')}${r.err ? ' ERR ' + r.err : ''}\n    say: ${r.say.join(' // ')}\n    note: ${r.note.slice(0, 300)}`)
}
