// Regressions found while playtesting a full 1710 game (pt_1710_std_desktop_dark).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderToString } from 'preact-render-to-string'
import { describe, expect, it } from 'vitest'
import type { GameConfig, GameState } from '../../engine/src/types.js'
import { TableShell } from '../src/components/table/TableShell.js'
import { OddsBar } from '../src/components/ui.js'
import { humanize } from '../src/lib/format.js'
import { plainText } from '../src/lib/logfmt.js'
import { loadState } from '../src/session.js'
import { deployReach, deployTargetsOf } from '../src/views/pres_lib.js'
import '../src/views/index.js'

const load = (name: string) => {
  const d = JSON.parse(readFileSync(join(import.meta.dirname, '../fixtures', name + '.json'), 'utf8')) as { state: GameState; config: GameConfig }
  loadState(d.state, d.config)
  return d.state
}
const html = (name: string) => {
  load(name)
  const h = renderToString(<TableShell />)
  return h.slice(h.indexOf('class="panel decision'))
}

describe('wording of engine texts', () => {
  it('promise-card kinds in log lines become the printed card names', () => {
    expect(humanize('Player 1 gives player 0 a promise card guaranteed by player 1 (take_2_or_less)')).toContain('(Take £2 or less)')
    expect(plainText(null, 'Player 0 gives player 1 a promise card guaranteed by player 0 (consent_nepotism)')).toContain('My consent for nepotism')
    expect(plainText(null, 'x (vote_with_enterprises) y')).not.toContain('vote_with_enterprises')
  })
  it('dial space numbers are dropped from prompts', () => {
    expect(humanize('Player 0: rotate the policy dial clockwise (space 6) or counter-clockwise (space 8)')).toBe('Player 0: rotate the policy dial clockwise or counter-clockwise')
  })
  it('odds say "1 die", not "1 dice"', () => {
    const h = renderToString(<OddsBar dice={1} />)
    expect(h).toContain('1 die')
    expect(h).not.toContain('1 dice')
    expect(renderToString(<OddsBar dice={3} />)).toContain('3 dice')
  })
})

describe('Deploy planning', () => {
  it('deployReach lists only regions with at least one die left', () => {
    const s = load('pres_alliance-1')
    const targets = deployTargetsOf(s, 'bombay')
    expect(targets.length).toBeGreaterThan(0)
    const few = deployReach(s, 'bombay', 1)
    const many = deployReach(s, 'bombay', 6)
    expect(many.length).toBeGreaterThanOrEqual(few.length)
    for (const x of many) expect(x.net).toBe(6 - x.strength)
    for (const x of few) expect(x.net).toBeGreaterThanOrEqual(1)
  })
  it('the alliance offer says what the extra dice reach', () => {
    const h = html('pres_alliance-1')
    expect(h).toMatch(/Dice left after the region|Still too few dice/)
  })
  it('a deploy target card shows the catastrophe risk, not just the success chance', () => {
    expect(html('pres_deploy-1')).toMatch(/\d+% catastrophe/)
  })
})

describe('forced law', () => {
  it('the policy step shows the law being voted on (a dilemma drawn from the deck is never shown otherwise)', () => {
    const s = load('parl_policy-1')
    const name = s.parliament.current ? s.parliament.current.lawId : null
    const h = html('parl_policy-1')
    expect(name).toBeTruthy()
    expect(h).toContain('pv-lawtext')
  })
})
