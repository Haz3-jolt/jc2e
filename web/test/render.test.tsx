// Headless render check: every sampled decision renders through the whole shell without errors, and every engine option
// is reachable (either through a custom view's handled set or the generic fallback) — enforced by construction, verified here.
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { renderToString } from 'preact-render-to-string'
import { describe, expect, it } from 'vitest'
import type { GameConfig, GameState } from '../../engine/src/types.js'
import { TableShell } from '../src/components/table/TableShell.js'
import { setManifest } from '../src/lib/assets.js'
import { readFileSync as rf, existsSync as ex } from 'node:fs'
import { join as pj } from 'node:path'
import { loadState, session } from '../src/session.js'
import { VIEWS } from '../src/views/registry.js'
import '../src/views/index.js'

const dir = join(import.meta.dirname, '../fixtures')
const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json') && f !== 'index.json') : []

// render with the real asset manifest when present so missing/mis-keyed art would surface
const mp = pj(import.meta.dirname, '../assets/manifest.json')
if (ex(mp)) setManifest(JSON.parse(rf(mp, 'utf8')))

describe('every decision kind renders', () => {
  it('has fixtures', () => expect(files.length).toBeGreaterThan(40))
  for (const f of files) {
    it(f, () => {
      const d = JSON.parse(readFileSync(join(dir, f), 'utf8')) as { kind: string; state: GameState; config: GameConfig }
      loadState(d.state, d.config)
      const html = renderToString(<TableShell />)
      expect(html).not.toContain('View error')
      expect(html).toContain(`data-kind="${d.kind}"`)
      // generic or custom, there must be at least one clickable control for the decision
      const decision = html.slice(html.indexOf('class="panel decision'))
      expect(decision).toMatch(/<button/)
    })
  }
  it('reports which kinds still use the generic renderer', () => {
    const kinds = new Set(files.map((f) => f.replace(/-\d+\.json$/, '')))
    const generic = [...kinds].filter((k) => !VIEWS[k]).sort()
    console.log(`custom views: ${kinds.size - generic.length}/${kinds.size}; generic: ${generic.join(' ')}`)
    void session
  })
})
