// Copies the verified extraction output into the engine so imports stay inside rootDir.
import { cpSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
const here = dirname(fileURLToPath(import.meta.url))
const from = join(here, '../../data/verified')
const to = join(here, '../src/data/json')
mkdirSync(to, { recursive: true })
for (const f of ['map','events','setup_cards','scenarios','tracks_and_dial','law_prestige_cards','offices_failure','crown_part1','crown_part2'])
  cpSync(join(from, f + '.json'), join(to, f + '.json'))
console.log('synced data')
