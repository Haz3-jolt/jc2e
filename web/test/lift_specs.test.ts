// Every lifted-card choice points at a real engine option: for every fixture whose decision has a lift spec, each choice's idx is a valid index into
// legalActions (a -1 from a failed match would show a dead button), and a vote tally names a real template option.
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { legalActions } from '../../engine/src/index.js'
import type { GameState } from '../../engine/src/types.js'
import { liftSpec } from '../src/components/table/lift_specs.js'

const dir = join(import.meta.dirname, '../fixtures')
const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json') && f !== 'index.json') : []

describe('lift specs', () => {
  it('has fixtures', () => expect(files.length).toBeGreaterThan(50))
  for (const f of files) {
    const d = JSON.parse(readFileSync(join(dir, f), 'utf8')) as { state: GameState }
    const s = d.state
    if (!s.pending) continue
    const options = legalActions(s)
    const spec = liftSpec(s, s.pending, options)
    if (!spec) continue
    it(`${f}: every choice maps to an option`, () => {
      for (const ch of spec.choices) {
        expect(ch.idx, `${spec.title}: "${ch.label}"`).toBeGreaterThanOrEqual(0)
        expect(ch.idx, `${spec.title}: "${ch.label}"`).toBeLessThan(options.length)
      }
      if (spec.vote) for (const side of Object.values(spec.vote.template)) if (side !== undefined) expect(options[side]).toBeDefined()
    })
  }
})
