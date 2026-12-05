import { describe, expect, it } from 'vitest'
import { newGame } from '../src/engine.js'
import { checkInvariants } from '../src/invariants.js'
import { supply, sharesOf, holderOf } from '../src/mech/basic.js'
import type { ScenarioId } from '../src/types.js'

const scenarios: ScenarioId[] = ['1710', '1758', '1813', 'long_1710']
describe('setup', () => {
  for (const sc of scenarios) {
    for (const n of [3, 4, 5, 6]) {
      it(`${sc} with ${n} players builds a valid state`, () => {
        const s = newGame({ scenario: sc, players: n, seed: 7 })
        expect(checkInvariants(s)).toEqual([])
        for (const p of s.players) expect(supply(s, p.id)).toBeGreaterThanOrEqual(0)
        expect(s.chairman).not.toBeNull()
        expect(holderOf(s, 'chairman')).toBe(s.chairman)
        expect(s.londonDisplay).toHaveLength(3)
        expect(s.events.stack).toHaveLength(20)
      })
    }
  }
  it('1710 base cards give each of the 12 base offices/roles once', () => {
    const s = newGame({ scenario: '1710', players: 4, seed: 1 })
    for (const o of ['chairman', 'manager_of_shipping', 'military_affairs', 'director_of_trade', 'president_bombay', 'president_madras', 'president_bengal'] as const)
      expect(s.offices[o].holder).not.toBeNull()
    // 4 players x 3 cards = 12 base cards: 3 company shares from presidents+chairman+manager = chairman slot + 3 court shares... count
    const total = s.players.reduce((n, p) => n + sharesOf(s, p.id), 0)
    expect(total).toBe(5) // chairman, manager of shipping, 3 presidents
  })
  it('1813 has the Governor General and China office in play and no Director of Trade', () => {
    const s = newGame({ scenario: '1813', players: 5, seed: 3 })
    expect(s.offices.governor_general.inPlay).toBe(true)
    expect(s.offices.director_of_trade.inPlay).toBe(false)
    expect(s.offices.superintendent_china.inPlay).toBe(true)
    expect(s.company.deregulated).toBe(true)
    expect(s.regions.bengal.controlled && s.regions.bombay.controlled && s.regions.madras.controlled).toBe(true)
  })
  it('is deterministic for a seed', () => {
    const a = newGame({ scenario: '1758', players: 4, seed: 42 })
    const b = newGame({ scenario: '1758', players: 4, seed: 42 })
    expect(JSON.stringify(a)).toBe(JSON.stringify(b))
  })
})
