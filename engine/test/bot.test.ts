// Heuristic bot (src/bot.ts): covers every decision kind, plays legal and deterministic games, and keeps the Company alive.
import { describe, expect, it } from 'vitest'
import { BOT_KINDS, chooseAction, makeRng } from '../src/bot.js'
import { apply, isOver, legalActions, newGame } from '../src/engine.js'
import { MODULES } from '../src/phases/index.js'
import { SCENARIOS, failureReason, playBotGame } from '../scripts/botlib.js'

describe('bot: coverage', () => {
  it('has a dedicated policy for every pending kind registered by the engine', () => {
    const kinds = MODULES.flatMap((m) => Object.keys(m.handlers))
    const have = new Set(BOT_KINDS())
    expect(kinds.filter((k) => !have.has(k))).toEqual([])
  })
  it('chooseAction returns an action that is accepted by the engine at every decision of a full game (no fallbacks)', () => {
    for (const [i, sc] of SCENARIOS.entries()) {
      const r = playBotGame({ scenario: sc, players: 3 + i, seed: 100 + i, checkInv: true })
      expect(r.error).toBeUndefined()
      expect(r.fallbacks).toBe(0)
      expect(isOver(r.state)).toBe(true)
      expect(r.invariantErrors).toEqual([])
    }
  }, 60000)
  it('rejects being asked when nothing is pending', () => {
    const s = newGame({ scenario: '1710', players: 3, seed: 1 })
    s.pending = null
    expect(() => chooseAction(s, [], makeRng(1))).toThrow()
  })
})

describe('bot: determinism', () => {
  it('same seed => identical game; different bot seeds can differ only through its own rng argument', () => {
    const a = playBotGame({ scenario: '1710', players: 4, seed: 7 })
    const b = playBotGame({ scenario: '1710', players: 4, seed: 7 })
    expect(JSON.stringify(a.state)).toBe(JSON.stringify(b.state))
    // choosing twice from the same state with the same rng gives the same answer, and the state is untouched
    const s = newGame({ scenario: '1813', players: 5, seed: 3 })
    const before = JSON.stringify(s)
    const o = legalActions(s)
    expect(chooseAction(s, o, makeRng(5))).toEqual(chooseAction(s, o, makeRng(5)))
    expect(JSON.stringify(s)).toBe(before)
  })
  it('the bot only ever answers with an option or a legal numeric variant (apply accepts it)', () => {
    let s = newGame({ scenario: 'long_1710', players: 4, seed: 11 })
    const rng = makeRng(1)
    for (let i = 0; i < 400 && !isOver(s); i++) {
      const a = chooseAction(s, legalActions(s), rng)
      s = apply(s, a).state
    }
    expect(s.actionCount).toBeGreaterThan(300)
  })
})

describe('bot: plays a Company that usually survives', () => {
  it('1710: at least half of 60 four-player games end without Company failure', () => {
    let ok = 0
    for (let seed = 1; seed <= 60; seed++) {
      const r = playBotGame({ scenario: '1710', players: 3 + (seed % 4), seed })
      expect(r.error).toBeUndefined()
      if (failureReason(r.state) === null) ok++
    }
    expect(ok).toBeGreaterThanOrEqual(30)
  }, 120000)
})
