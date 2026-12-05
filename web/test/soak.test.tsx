// Soak test: play full bot games and render the entire TableShell at EVERY step (all seats treated as human so every decision's view runs).
// Catches view crashes on states the fixtures never sampled.
import { renderToString } from 'preact-render-to-string'
import { describe, expect, it } from 'vitest'
import { chooseAction, makeRng } from '../../engine/src/bot.js'
import { apply, isOver, legalActions, newGame } from '../../engine/src/engine.js'
import type { GameConfig } from '../../engine/src/types.js'
import { TableShell } from '../src/components/table/TableShell.js'
import { setManifest } from '../src/lib/assets.js'
import { readFileSync as rf, existsSync as ex } from 'node:fs'
import { join as pj } from 'node:path'
import { loadState } from '../src/session.js'

const configs: GameConfig[] = [
  { scenario: '1710', players: 4, seed: 11 },
  { scenario: '1758', players: 5, seed: 12 },
  { scenario: '1813', players: 5, seed: 13 },
  { scenario: 'long_1710', players: 6, seed: 14 },
  { scenario: '1710', players: 2, seed: 15, crown: true, difficulty: 'normal' },
  { scenario: '1813', players: 3, seed: 16, crown: true, difficulty: 'expert' },
  { scenario: '1758', players: 4, seed: 17, draftSetup: true },
]

// render with the real asset manifest when present so missing/mis-keyed art would surface
const mp = pj(import.meta.dirname, '../assets/manifest.json')
if (ex(mp)) setManifest(JSON.parse(rf(mp, 'utf8')))

describe('soak: render every step of full games', () => {
  for (const cfg of configs) {
    it(`${cfg.scenario} ${cfg.players}p${cfg.crown ? ' crown' : ''} seed ${cfg.seed}`, () => {
      const rng = makeRng(cfg.seed)
      let s = newGame(cfg)
      const kinds = new Set<string>()
      let steps = 0
      while (!isOver(s) && steps < 4000) {
        loadState(s, cfg)
        const html = renderToString(<TableShell />)
        if (html.includes('View error')) throw new Error(`View error at step ${steps} (${s.pending?.kind}): ${html.slice(html.indexOf('View error'), html.indexOf('View error') + 200)}`)
        if (s.pending) kinds.add(s.pending.kind)
        s = apply(s, chooseAction(s, legalActions(s), rng)).state
        steps++
      }
      loadState(s, cfg)
      expect(renderToString(<TableShell />)).toContain('Game over')
      console.log(`${cfg.scenario}/${cfg.players}p: ${steps} steps rendered, ${kinds.size} decision kinds`)
    }, 120000)
  }
})
