// pt_solo_crown playtest regressions: setup-card naming, the Crown's announced intent, "earn cubes" hints, the solo failure line in the final ledger.
import { readFileSync as rf, existsSync as ex } from 'node:fs'
import { join } from 'node:path'
import { renderToString } from 'preact-render-to-string'
import { describe, expect, it } from 'vitest'
import { apply, newGame } from '../../engine/src/engine.js'
import type { Action, GameConfig, GameState } from '../../engine/src/types.js'
import { CrownEarn, earnableRewards } from '../src/components/CrownEarn.js'
import { Decision } from '../src/components/Decision.js'
import { setManifest } from '../src/lib/assets.js'
import { cardKind, cardText, cardTitle } from '../src/lib/cardfaces.js'
import { breakdownVp } from '../src/lib/finalScore.js'
import { plainText } from '../src/lib/logfmt.js'
import { loadState } from '../src/session.js'
import { crownIntent } from '../src/views/crown_util.js'

const mp = join(import.meta.dirname, '../assets/manifest.json')
if (ex(mp)) setManifest(JSON.parse(rf(mp, 'utf8')))

const CONFIG = {"scenario": "1710", "players": 2, "seed": 136923, "names": ["Hastings"], "crown": true, "difficulty": "normal"} as GameConfig
const ACTIONS = [{"type": "crown_setup_keep", "player": 0, "keep": ["1710_base_02"]}, {"type": "crown_setup_keep", "player": 0, "keep": ["1710_base_06"]}, {"type": "crown_setup_keep", "player": 0, "keep": ["1710_base_07"]}, {"type": "crown_setup_keep", "player": 0, "keep": ["1710_base_01"]}, {"type": "family_action", "player": 0, "action": "enlist_writer", "presidencies": ["bengal"]}, {"type": "crown_favor", "player": 0, "favor": "crown_give_1"}, {"type": "crown_favor_pass", "player": 0}, {"type": "allocate", "player": 0, "office": "manager_of_shipping", "amount": 2}, {"type": "allocate", "player": 0, "office": "president_bombay", "amount": 3}, {"type": "done", "player": 0}, {"type": "crown_favor_pass", "player": 0}, {"type": "crown_favor", "player": 0, "favor": "dot_target_order", "params": {"order": "madras_2"}}, {"type": "crown_favor_pass", "player": 0}, {"type": "crown_favor_pass", "player": 0}, {"type": "crown_favor_pass", "player": 0}, {"type": "fit", "player": 0, "ship": "Fortitude", "zone": "W"}] as Action[]
const replay = (n: number): GameState => ACTIONS.slice(0, n).reduce((s, a) => apply(s, a).state, newGame(CONFIG))

describe('setup cards in words', () => {
  it('names a starting position instead of its raw id and lists what it gives', () => {
    expect(cardKind('1710_base_09')).toBe('setup')
    expect(cardTitle('1710_base_09')).toBe('Starting position 9')
    expect(cardText('1710_base_09')).toMatch(/^Gives the family: .*Commander of the Madras army/)
  })
  it('prints log lines without the raw id', () => {
    expect(plainText(null, 'Player 0 keeps setup card(s) 1710_base_02 and gives the rest to the Crown')).toContain('starting position 2')
  })
  it('the decision heading names the player, not "Player 0"', () => {
    const s = replay(0)
    loadState(s, CONFIG)
    const html = renderToString(<Decision />)
    expect(html).toContain('Keep 1 of these 3 setup cards') // the chip beside the heading names Hastings (round 13: no "Hastings: " prefix twice)
    expect(html).toContain('Hastings')
    expect(html).not.toContain('Player 0')
  })
})

describe('the Crown tells the soloist what it is about to do', () => {
  it('previews the parked decision of a favor window', () => {
    let s = replay(0)
    let found = ''
    for (const a of ACTIONS) {
      s = apply(s, a).state
      if (s.pending?.kind === 'crown_favor' && s.crown?.held?.kind === 'ops_director_action') {
        found = crownIntent(s)?.text ?? ''
        break
      }
    }
    expect(found).toMatch(/^send a Special Envoy with £\d+ of dice$/)
  })
})

describe('serve the Crown, earn promise cubes', () => {
  it('lists the Chairman allocation reward with the climate amount, and nothing without a Crown', () => {
    const s = replay(9) // Chairman is about to allocate in turn 1 (bull: £3 or more)
    expect(s.pending?.kind).toBe('ops_chairman_action')
    const r = earnableRewards(s, 'ops_chairman_action', 0)
    expect(r).toHaveLength(1)
    expect(r[0]!.text).toMatch(/Allocate £3 or more/)
    expect(r[0]!.n).toBe(1)
    expect(earnableRewards(s, 'ops_chairman_action', s.crown!.seat)).toEqual([])
    expect(earnableRewards(s, 'family_action', 0)).toEqual([])
    loadState(s, CONFIG)
    expect(renderToString(<CrownEarn state={s} kind="ops_chairman_action" player={0} />)).toContain('promise cubes')
  })
})

describe('final ledger of a failed solo game', () => {
  it('shows the solo failure table as its own line instead of burying it in "earned during play"', () => {
    let s = replay(ACTIONS.length)
    s = structuredClone(s)
    const solo = s.crown!.humans[0]!
    s.players[solo]!.vp -= 3
    s.log.push({ turn: 3, phase: 'final', text: 'Company failure (turn 3, 1710): the soloist adjusts their victory points by -3' })
    const bd = breakdownVp(s).find((b) => b.id === solo)!
    expect(bd.parts.solo).toBe(-3)
    expect(Object.values(bd.parts).reduce((a, b) => a + b, 0)).toBe(bd.total)
  })
})
