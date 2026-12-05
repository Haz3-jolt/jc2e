// mats_families: the six printed families, seat -> family mapping, setup/shield/game-over art, and the VP breakdown.
import { readFileSync as rf, existsSync as ex } from 'node:fs'
import { join } from 'node:path'
import { renderToString } from 'preact-render-to-string'
import { describe, expect, it } from 'vitest'
import { chooseAction, makeRng } from '../../engine/src/bot.js'
import { apply, isOver, legalActions, newGame } from '../../engine/src/engine.js'
import type { GameConfig, GameState } from '../../engine/src/types.js'
import { GameOver } from '../src/components/GameOver.js'
import { Shield } from '../src/components/Shield.js'
import { CROWN_FAMILY, FAMILIES, coinsFor, familyFromName, familyOfPlayer } from '../src/lib/families.js'
import { VP_SOURCE_ORDER, breakdownVp } from '../src/lib/finalScore.js'
import { playerColor } from '../src/lib/format.js'
import { setManifest } from '../src/lib/assets.js'
import { defaultSetup, loadState, session, startGame } from '../src/session.js'

const mp = join(import.meta.dirname, '../assets/manifest.json')
if (ex(mp)) setManifest(JSON.parse(rf(mp, 'utf8')))

const play = (cfg: GameConfig): GameState => {
  const rng = makeRng(cfg.seed)
  let s = newGame(cfg)
  for (let i = 0; i < 5000 && !isOver(s); i++) s = apply(s, chooseAction(s, legalActions(s), rng)).state
  return s
}

describe('families', () => {
  it('defines six distinct families with real art keys', () => {
    expect(FAMILIES.map((f) => f.id)).toEqual(['hastings', 'benyon', 'paxton', 'larkins', 'walsh', 'sykes'])
    expect(new Set(FAMILIES.map((f) => f.colour)).size).toBe(6)
    expect(CROWN_FAMILY.boardKey).toBe('mats/crown_board')
    for (const f of FAMILIES) expect(f.boardKey).toBe(`mats/family_${f.id}_board`)
    const m = JSON.parse(rf(mp, 'utf8'))
    for (const f of FAMILIES) {
      expect(m[f.boardKey], f.boardKey).toBeTruthy()
      expect(ex(join(import.meta.dirname, '../assets', f.head)), f.head).toBe(true)
      expect(ex(join(import.meta.dirname, '../assets', f.thumb)), f.thumb).toBe(true)
    }
  })
  it('recognises family names and breaks real money into coins', () => {
    expect(familyFromName('The Benyons')?.id).toBe('benyon')
    expect(familyFromName('Sykes family')?.id).toBe('sykes')
    expect(familyFromName('Player 3')).toBeUndefined()
    expect(coinsFor(18)).toEqual([{ value: 10, n: 1 }, { value: 5, n: 1 }, { value: 2, n: 1 }, { value: 1, n: 1 }])
    expect(coinsFor(0)).toEqual([])
  })
  it('maps seats to unique families: by recorded seat family, by name, then by id; the Crown is the Crown', () => {
    const cfg: GameConfig = { scenario: '1710', players: 3, seed: 5, crown: true, difficulty: 'normal', names: ['Haris', 'Benyon'] }
    const st = newGame(cfg)
    // fixtures/loadState use the default setup whose seat names do not match: falls back to names, then ids
    loadState(st, cfg)
    const fam = st.players.map((p) => familyOfPlayer(st, p.id))
    expect(fam[st.players.length - 1]).toBe(CROWN_FAMILY)
    expect(fam[1]!.id).toBe('benyon')
    expect(new Set(fam.map((f) => f.id)).size).toBe(fam.length)
    expect(fam[0]!.id).not.toBe('benyon')
    // a recorded seat family wins over the name
    const setup = defaultSetup()
    setup.seats = [{ name: 'Haris', kind: 'human', family: 'sykes' }, { name: 'Benyon', kind: 'bot', family: 'benyon' }]
    session.set({ setup, state: st })
    expect(familyOfPlayer(st, 0).id).toBe('sykes')
    expect(playerColor(st, 0)).toBe(FAMILIES.find((f) => f.id === 'sykes')!.colour)
    expect(playerColor(null, 3)).toBe(FAMILIES[3]!.colour)
  })
  it('starting a game from the setup records each seat family and uses the family name as the seat name', () => {
    const setup = defaultSetup()
    expect(setup.seats.every((s) => s.family && s.name.toLowerCase() === s.family)).toBe(true)
    startGame(setup)
    const st = session.get().state!
    expect(st.players.map((p) => familyOfPlayer(st, p.id).id)).toEqual(setup.seats.map((s) => s.family))
  })
})

describe('screens', () => {
  it('shield greets the next player with their own family board', () => {
    const cfg: GameConfig = { scenario: '1710', players: 3, seed: 9, names: ['Paxton', 'Walsh', 'Sykes'] }
    const st = newGame(cfg)
    loadState(st, cfg)
    session.set({ seatKinds: ['human', 'human', 'human'], viewer: null, revealAll: false })
    const p = st.pending!.player!
    const html = renderToString(<Shield />)
    expect(html).toContain(`${familyOfPlayer(st, p).id}_thumb.webp`)
    expect(html).toContain(st.players[p]!.name)
  })
})

describe('final scoring breakdown', () => {
  const cfgs: GameConfig[] = [
    { scenario: '1710', players: 4, seed: 21 },
    { scenario: '1813', players: 5, seed: 22 },
    { scenario: '1758', players: 3, seed: 23, crown: true, difficulty: 'normal' },
  ]
  for (const cfg of cfgs) {
    it(`parts sum to each total (${cfg.scenario}, seed ${cfg.seed}) and the game-over screen renders`, () => {
      const s = play(cfg)
      expect(isOver(s)).toBe(true)
      const bd = breakdownVp(s)
      for (const b of bd) {
        expect(VP_SOURCE_ORDER.reduce((n, k) => n + b.parts[k], 0)).toBe(b.total)
        expect(b.total).toBe(s.players[b.id]!.vp)
      }
      // the Power Award is always scored, so somebody has it
      expect(bd.some((b) => b.parts.power > 0)).toBe(true)
      loadState(s, cfg)
      const html = renderToString(<GameOver />)
      expect(html).toContain('Game over')
      expect(html).toContain('Power Award')
      expect(html).toContain('Total')
      expect(html).not.toMatch(/undefined|NaN/)
    })
  }
})
