// Merges web/assets/manifest.<task>.json into web/assets/manifest.json (served as /assets/manifest.json).
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
const here = dirname(fileURLToPath(import.meta.url))
const dir = join(here, '../assets')
const out = {}
const problems = []
const aliases = []
const part_name = (f) => f.replace(/^manifest\./, '').replace(/\.json$/, '')
for (const f of readdirSync(dir).filter((x) => /^manifest\.[a-z_]+\.json$/.test(x))) {
  const part = JSON.parse(readFileSync(join(dir, f), 'utf8'))
  for (const [k, v] of Object.entries(part)) {
    if (v && typeof v === 'object' && typeof v.file === 'string') {
      if (!existsSync(join(dir, v.file))) problems.push(`${f}: ${k} -> missing file ${v.file}`)
      if (out[k] && out[k].file !== v.file) problems.push(`duplicate key ${k} (${out[k].file} vs ${v.file})`)
    }
    if (k === 'cards' && v && typeof v === 'object' && !v.file) {
      // cards manifest nests its entries: flatten to cards/<id>
      for (const [id, e] of Object.entries(v)) {
        if (!existsSync(join(dir, e.file))) problems.push(`cards: ${id} -> missing file ${e.file}`)
        out[`cards/${id}`] = e
      }
      continue
    }
    if (k === '_aliases' || k === 'by_engine_id' || k === 'groups' || k === '_groups' || k === '_notes' || k === '_stats' || k === 'total_bytes') {
      out[`_${part_name(f)}${k.startsWith('_') ? k : '_' + k}`] = v
      if (k === '_aliases') aliases.push(...Object.entries(v))
      continue
    }
    out[k] = v
  }
}
for (const [a, target] of aliases) if (!out[a] && out[target]) out[a] = out[target]
writeFileSync(join(dir, 'manifest.json'), JSON.stringify(out))
let bytes = 0
const walk = (d) => readdirSync(d, { withFileTypes: true }).forEach((e) => (e.isDirectory() ? walk(join(d, e.name)) : (bytes += statSync(join(d, e.name)).size)))
walk(dir)
console.log(`manifest.json: ${Object.keys(out).length} keys; assets ${(bytes / 1e6).toFixed(1)} MB; ${problems.length} problems`)
for (const p of problems.slice(0, 40)) console.log('  ', p)
process.exit(problems.length ? 1 : 0)
