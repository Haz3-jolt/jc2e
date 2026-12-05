// The rules audit (scripts/audit.ts + audit_lib.ts): it must stay clean on bot games and its checkers must be able to fail.
import { execFileSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import { newGame } from '../src/engine.js'
import { divideLoot } from '../src/ops/deploy.js'
import type { GameLogEntry, GameState } from '../src/types.js'
import { checkBonuses, checkFinal, checkRevenue, checkSanity, checkTrade, expensesRef, lootRef, powerRef, type Ev, type GameMem } from '../scripts/audit_lib.js'

const mem = (): GameMem => ({ firmFilled: new Set(), companyFilled: new Set(), deploy: null, trades: {}, debtAdvances: 0, consentYes: 0, lastCheck: [], support: null, turn: 0, verified: {}, coverage: {} })
const log = (...texts: string[]): GameLogEntry[] => texts.map((text) => ({ turn: 1, phase: 'revenue', text }))
const ev = (over: Partial<Ev> & { before: GameState; after: GameState }): Ev => ({ kind: 'advance', phase: 'revenue', step: 'expenses', raw: [], ...over })
const fresh = () => newGame({ scenario: '1710', players: 4, seed: 5 })

describe('audit: the checkers detect rule violations', () => {
  it('p23 loot example: reference division equals the engine and the printed result (£6/£3/£2, £4 to the bank)', () => {
    const ref = lootRef(15, 0, 3, { 0: 1, 1: 1, 2: 1 }, 2)
    expect(ref).toEqual({ pay: { 0: 6, 1: 3, 2: 2 }, bank: 4 })
    expect(divideLoot(15, 0, [0, 1, 2], { 0: 1, 1: 1, 2: 1 }, 2)).toEqual(ref)
  })
  it('wrong expenses in the log are reported; the right ones pass', () => {
    const s = fresh()
    s.company.balance = 30
    const exp = expensesRef(s)
    const good = checkRevenue(ev({ before: s, after: { ...s, company: { ...s.company, balance: 30 - exp.total } }, raw: log(`Company expenses £${exp.total} (debt ${exp.debt}, armies ${exp.armies}, ships ${exp.ships}); Balance £30`) }), mem())
    expect(good).toEqual([])
    const bad = checkRevenue(ev({ before: s, after: s, raw: log(`Company expenses £${exp.total + 3} (debt ${exp.debt}, armies ${exp.armies + 3}, ships ${exp.ships}); Balance £30`) }), mem())
    expect(bad.join('|')).toMatch(/expenses: log/)
  })
  it('emergency loans: wrong Debt / Standing after a shortfall are reported', () => {
    const s = fresh()
    s.company.balance = 0
    s.company.passedLaws = [] // no Royal Protection
    const exp = expensesRef(s)
    const loans = Math.ceil(exp.total / 5)
    const after = structuredClone(s)
    after.company.debt = s.company.debt + loans
    after.company.balance = 0
    after.company.standing = s.company.standing - 1
    const raw = log(`Company expenses £${exp.total} (debt ${exp.debt}, armies ${exp.armies}, ships ${exp.ships}); Balance £0`)
    expect(checkRevenue(ev({ before: s, after, raw }), mem())).toEqual([])
    after.company.standing = s.company.standing // forgot Public Embarrassment
    expect(checkRevenue(ev({ before: s, after, raw }), mem()).join('|')).toMatch(/Public Embarrassment/)
  })
  it('trade: order values, President bonus and connectivity are re-derived', () => {
    const s = fresh()
    const after = structuredClone(s)
    const raw = log('bengal Trade fills 2 order(s) [bengal_2, bengal_1]: Company Balance +£99; President takes £2')
    expect(checkTrade(ev({ before: s, after, raw, phase: 'operation', step: 'run' }), mem()).join('|')).toMatch(/order values .* sum to £11/)
    const raw2 = log('bengal Trade fills 2 order(s) [bengal_1, bengal_2]: Company Balance +£11; President takes £2')
    expect(checkTrade(ev({ before: s, after, raw: raw2, phase: 'operation', step: 'run' }), mem()).join('|')).toMatch(/not the home port/)
  })
  it('bonuses: £1 per fitted ship and workshop', () => {
    const s = fresh()
    const after = structuredClone(s)
    after.players[0]!.cash += 7
    expect(checkBonuses(ev({ before: s, after, phase: 'bonuses', step: 'start' }), mem()).join('|')).toMatch(/bonuses: player 0/)
  })
  it('power award and winner are re-derived', () => {
    const s = fresh()
    s.turn = 5
    s.phase = 'final'
    s.step = 'power'
    const after = structuredClone(s)
    const power = s.players.map((p) => powerRef(s, p.id))
    const best = power.indexOf(Math.max(...power))
    // award nobody anything: wrong unless there is a tie for everything
    const errs = checkFinal(ev({ before: s, after, phase: 'final', step: 'power' }), mem())
    expect(best >= 0).toBe(true)
    expect(errs.length).toBeGreaterThan(0)
  })
  it('sanity: negative cash, a piece conjured from nothing and a closed order holding a writer are reported', () => {
    const s = fresh()
    const after = structuredClone(s)
    after.players[0]!.cash = -1
    for (let i = 0; i < 19; i++) after.writers.bombay.push(1)
    after.orders['bengal_1']!.closed = true
    after.orders['bengal_1']!.writer = { player: 0, presidency: 'bengal' }
    const e = checkSanity(ev({ before: s, after }), mem()).join('|')
    expect(e).toMatch(/negative cash/)
    expect(e).toMatch(/family pieces/)
    expect(e).toMatch(/closed but holds/)
  })
})

describe('audit: bot games are rule-clean', () => {
  it('scripts/audit.ts on 16 games (all scenarios, 3-6 players), plus the worked examples, finds no violation', () => {
    const out = execFileSync('node_modules/.bin/tsx', ['scripts/audit.ts', '16', 'all', 'all', '1', '--examples'], { cwd: process.cwd(), encoding: 'utf8', timeout: 110000 })
    expect(out).toMatch(/0 violations/)
    expect(out).toMatch(/rulebook worked examples: all ok/)
    expect(out).toMatch(/determinism \+ purity/)
  }, 120000)
  it('a stress audit with random decisions and side actions is clean too', () => {
    const out = execFileSync('node_modules/.bin/tsx', ['scripts/audit.ts', '8', 'all', 'all', '500', '--random=0.5', '--side=0.3'], { cwd: process.cwd(), encoding: 'utf8', timeout: 110000 })
    expect(out).toMatch(/0 violations/)
  }, 120000)
})
