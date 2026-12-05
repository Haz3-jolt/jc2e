import { describe, expect, it } from 'vitest'
import { renderToString } from 'preact-render-to-string'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { GameConfig, GameState } from '../../engine/src/types.js'
import { classify, groupLog, parseDice, plainText, richParts, summarizeLog } from '../src/lib/logfmt.js'
import { HelpModal, PhaseTip } from '../src/components/Help.js'
import { LogPanel } from '../src/components/LogPanel.js'
import { Header } from '../src/components/Header.js'
import { loadState } from '../src/session.js'

const fx = (n: string) => JSON.parse(readFileSync(join(import.meta.dirname, '../fixtures', n), 'utf8')) as { state: GameState; config: GameConfig }

describe('logfmt', () => {
  it('parses dice lines', () => {
    expect(parseDice('Check with 4 dice: [6,3,1,3] → success')).toEqual({ n: 4, rolls: [6, 3, 1, 3], result: 'success' })
    expect(parseDice('Trade fails')).toBeNull()
  })
  it('classifies', () => {
    expect(classify({ text: 'Event: turmoil in Madras', phase: 'events' })).toBe('event')
    expect(classify({ text: 'Standing 4→3 (x)', phase: 'revenue' })).toBe('standing')
    expect(classify({ text: 'Player 1 retires to prize 2', phase: 'london' })).toBe('retire')
  })
  it('replaces ids and players', () => {
    const { state } = fx('family_action-1.json')
    const t = plainText(state, 'Chairman allocates £2 to president_bengal; Player 0 trades in madras, bombay [madras_1]')
    expect(t).toContain('President of Bengal')
    expect(t).not.toContain('president_bengal')
    expect(t).toContain('Madras')
    expect(richParts(state, '£5').some((p) => p.t === 'money')).toBe(true)
  })
  it('handles possessive of the viewer and bot fallback notices', () => {
    const { state } = fx('family_action-1.json')
    state.players[0]!.name = 'You'
    expect(plainText(state, "Player 0's officer joins")).toBe('Your officer joins')
    const log = [{ turn: 1, phase: 'operation' as const, text: 'The President refuses to fund Sikhs' }, { turn: 1, phase: 'family' as const, text: 'Player 1 buys shipyard Atlas' }]
    expect(summarizeLog(state, log, { botActor: 'x', max: 3 }).length).toBeGreaterThan(0)
  })
  it('groups by turn and phase and drops turn markers', () => {
    const g = groupLog([
      { turn: 1, phase: 'family', text: 'a' }, { turn: 1, phase: 'family', text: 'b' }, { turn: 1, phase: 'upkeep', text: '── Turn 2 ──' }, { turn: 2, phase: 'london', text: 'c' },
    ])
    expect(g.map((x) => x.entries.length)).toEqual([2, 1])
  })
  it('summarises one action into at most 3 notices and attaches dice', () => {
    const log = [
      { turn: 1, phase: 'operation' as const, text: 'Policy dial: x' },
      { turn: 1, phase: 'operation' as const, text: 'Check with 4 dice: [5,3,4,2] → success', data: { rolls: [5, 3, 4, 2], result: 'success' } },
      { turn: 1, phase: 'operation' as const, text: 'Trade succeeds: 1 ship(s)' },
      { turn: 1, phase: 'operation' as const, text: 'madras Trade fills 1 order(s) [madras_1]: Company Balance +£5' },
      { turn: 1, phase: 'events' as const, text: 'Event: turmoil in Delhi' },
      { turn: 1, phase: 'events' as const, text: 'Standing 4→3 (x)' },
    ]
    const out = summarizeLog(null, log)
    expect(out.length).toBeLessThanOrEqual(3)
    expect(out.some((o) => o.dice)).toBe(true)
    expect(summarizeLog(null, [{ turn: 1, phase: 'parliament', text: 'Policy dial: power' }])).toEqual([])
  })
})

describe('components render', () => {
  it('help, tips, header, log', () => {
    const { state, config } = fx('ops_chairman_action-1.json')
    loadState(state, config)
    expect(renderToString(<HelpModal />)).toContain('lowest die')
    expect(renderToString(<PhaseTip phase="operation" />)).toContain('What is this phase')
    const h = renderToString(<Header />)
    expect(h).toContain(`Turn <b>${state.turn}</b> of ${state.finalTurn}`)
    expect(renderToString(<LogPanel />)).toContain('Chronicle')
  })
})
