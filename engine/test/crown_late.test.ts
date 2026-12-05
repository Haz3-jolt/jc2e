// crown_late: Crown Handbook pages 14-16 (Revenue, Events in India, Parliament Meets, Royal Privilege, Upkeep and Refresh, Game End, Voting Plan).
// The handbook page images (crown_p14..p16.png) are the oracles; every table row / climate / favor is driven through the engine (apply / run).
import { describe, expect, it } from 'vitest'
import { apply, legalActions, newGame, run } from '../src/engine.js'
import { Game } from '../src/game.js'
import { checkInvariants } from '../src/invariants.js'
import { CLIMATES, VOTING_PLAN, crownTable, soloFailurePenalty } from '../src/data/crown.js'
import { DIAL, LAWS, OFFICE_DEFS } from '../src/data/index.js'
import { CROWN_POLICY, CROWN_PRE_POLICY, crownSeat, cubesOf, presidencyPriority, totalCubes } from '../src/crown/index.js'
import { cardsRevenueWindow } from '../src/phases/cards_blackmail.js'
import {
  CONDITIONAL_LAWS, PLAN_LAW_ID, crownDividendCount, crownEmergencyVia, crownFirmDividendReward, crownHasMost, crownVotePlan, dividendLeave, policyCrownTotal, preferredDirection,
  royalPrivilege, soloFailureAdjust, treasuryVotes,
} from '../src/crown/late.js'
import { MODULES } from '../src/phases/index.js'
import { powerAward } from '../src/phases/final.js'
import { boardOfControlWindowImpl, militaryOversightWindowImpl } from '../src/phases/parliament_contracts.js'
import type { Action, Climate, GameConfig, GameState, OfficeId, Phase, Presidency } from '../src/types.js'
import { PRESIDENCIES } from '../src/types.js'

/** New Crown game, setup cards chosen by taking the first option every time. */
function crownGame(cfg: Partial<GameConfig> = {}): GameState {
  let s = newGame({ scenario: '1710', players: 2, seed: 1, crown: true, ...cfg })
  while (s.phase === 'setup') s = apply(s, legalActions(s)[0]!).state
  return s
}
/** Re-enter the engine loop at (phase, step) on a clone-free state (the Crown's own decisions resolve inside run()). */
function at(s: GameState, phase: Phase, step: string, ctx: Record<string, unknown> = {}, g?: Game): GameState {
  s.pending = null
  s.phase = phase
  s.step = step
  s.ctx = ctx
  run(g ?? new Game(s))
  return s
}
const logOf = (s: GameState): string => s.log.map((l) => l.text).join('\n')
/** dividends the Company paid according to the log (0 when none) */
const dividendsPaid = (s: GameState): number => {
  const m = [...logOf(s).matchAll(/The Company pays (\d+) dividend/g)]
  return m.length ? Number(m[m.length - 1]![1]) : 0
}
const crownOf = (s: GameState) => s.crown!
const humanOf = (s: GameState): number => s.crown!.humans[0]!
const inv = (s: GameState): string[] => checkInvariants(s).filter((e) => !e.includes('game over'))
const lawId = (name: string): string => PLAN_LAW_ID[name.toLowerCase().replace(/[^a-z0-9]/g, '')]!
/** stop at the end of a phase: no further phases run */
function stopAfter(s: GameState, g: Game): void {
  g.goto = (phase) => {
    s.ext.next = phase
    s.phase = 'over'
  }
}
/** Give the Crown (solo: seat 1) exactly these Company shares and chairman. */
function crownChairman(s: GameState, shares: { crown?: number; other?: number } = {}): void {
  const c = crownSeat(s)
  const h = humanOf(s)
  s.offices.chairman.holder = c
  s.chairman = c
  s.chairmanShare = true
  s.court = [...Array(shares.crown ?? 0).fill(c), ...Array(shares.other ?? 0).fill(h)]
}

describe('Revenue: the Crown as Chairman pays dividends (p14)', () => {
  // totalShares = 1 (Chairman) + 4 = 5: each dividend costs £5. Balance 42 -> at most 8 dividends.
  const setupDiv = (climate: Climate, balance = 42, humanCubes = 0) => {
    const s = crownGame()
    crownChairman(s, { crown: 2, other: 2 })
    s.company.balance = balance
    s.company.standing = 4
    s.crown!.climate = climate
    s.crown!.cubes = { crown: 12 - humanCubes, humans: { [humanOf(s)]: humanCubes } }
    return s
  }
  const paidDividends = (s: GameState, before: number): number => (before - s.company.balance) / 5
  it('leaves the climate amount in the Company Balance (bull £0, stag £2, lion £4, bear £6, peacock £8), paying at least one dividend', () => {
    const expected = [8, 8, 7, 7, 6] // floor((42 - X) / 5) capped by the affordable 8: X = 0, 2, 4, 6, 8
    for (const climate of [0, 1, 2, 3, 4] as Climate[]) {
      expect(dividendLeave(setupDiv(climate))).toBe([0, 2, 4, 6, 8][climate])
      const s = setupDiv(climate)
      const g = new Game(s)
      stopAfter(s, g)
      at(s, 'revenue', 'dividends', {}, g)
      expect(s.pending, `climate ${CLIMATES[climate]}`).toBeNull() // the soloist holds no cubes: no favor window
      expect(paidDividends(s, 42)).toBe(expected[climate])
    }
  })
  it('pays one dividend minimum even when that leaves less than £X; none when it cannot afford one', () => {
    for (const [balance, paid] of [[7, 1], [9, 1], [17, 1], [18, 2], [4, 0]] as const) {
      const s = setupDiv(4, balance) // peacock: leave £8
      const g = new Game(s)
      stopAfter(s, g)
      at(s, 'revenue', 'dividends', {}, g)
      expect(paidDividends(s, balance), `balance ${balance}`).toBe(paid)
    }
    expect(crownDividendCount(setupDiv(4, 7))).toEqual({ n: 1, max: 1 })
    expect(crownDividendCount(setupDiv(4, 4))).toEqual({ n: 0, max: 0 })
  })
  it('favors: pay 1 less (-2 bull/stag, -1 lion/bear/peacock) / pay 1 more (-1 bull/stag, -2 lion/bear/peacock), repeatable, never unaffordable', () => {
    const less = [2, 2, 1, 1, 1]
    const more = [1, 1, 2, 2, 2]
    const table = crownTable('chairman_dividend_favors')
    for (const climate of [0, 1, 2, 3, 4] as Climate[]) {
      expect(table.rows.find((r) => r.id === 'pay_one_less_dividend').cube_cost_by_climate[CLIMATES[climate]]).toBe(-less[climate]!)
      expect(table.rows.find((r) => r.id === 'pay_one_more_dividend').cube_cost_by_climate[CLIMATES[climate]]).toBe(-more[climate]!)
      const s0 = setupDiv(climate, 42, 6)
      const g = new Game(s0)
      stopAfter(s0, g)
      at(s0, 'revenue', 'dividends', {}, g)
      expect(s0.pending!.kind).toBe('crown_favor') // the window opens right before the Crown decides
      const h = humanOf(s0)
      const offers = legalActions(s0).filter((a) => a.type === 'crown_favor')
      const { n, max } = crownDividendCount(s0)
      expect(offers.map((a) => a.favor).sort()).toEqual(n < max ? ['rev_pay_one_less', 'rev_pay_one_more'] : ['rev_pay_one_less']) // "one more" is pointless at the maximum
      const base = crownDividendCount(s0).n
      const s1 = apply(s0, { type: 'crown_favor', player: h, favor: 'rev_pay_one_less' }).state
      expect(cubesOf(s1, h)).toBe(6 - less[climate]!)
      expect(totalCubes(s1)).toBe(12)
      const s2 = apply(s1, { type: 'crown_favor_pass', player: h }).state
      expect(dividendsPaid(s2)).toBe(base - 1)
      if (n < max) {
        const t1 = apply(s0, { type: 'crown_favor', player: h, favor: 'rev_pay_one_more' }).state
        expect(cubesOf(t1, h)).toBe(6 - more[climate]!)
        const t2 = apply(t1, { type: 'crown_favor_pass', player: h }).state
        expect(dividendsPaid(t2)).toBe(base + 1)
      }
    }
  })
  it('favors stack and cancel; "one more" is not offered when every dividend is paid already; "one less" not below zero', () => {
    const s0 = setupDiv(0, 42, 6) // bull: leave £0 -> floor(42/5) = 8 = max
    const g = new Game(s0)
    stopAfter(s0, g)
    at(s0, 'revenue', 'dividends', {}, g)
    const h = humanOf(s0)
    expect(legalActions(s0).filter((a) => a.type === 'crown_favor').map((a) => a.favor)).toEqual(['rev_pay_one_less']) // already at the maximum
    let s = apply(s0, { type: 'crown_favor', player: h, favor: 'rev_pay_one_less' }).state
    s = apply(s, { type: 'crown_favor', player: h, favor: 'rev_pay_one_less' }).state // -2 bull each: 6 -> 2 cubes
    expect(cubesOf(s, h)).toBe(2)
    s = apply(s, { type: 'crown_favor', player: h, favor: 'rev_pay_one_more' }).state // -1: back to one less
    s = apply(s, { type: 'crown_favor_pass', player: h }).state
    expect(dividendsPaid(s)).toBe(7)
    // balance for one dividend only: "one less" would make it 0 -> still offered (the Crown pays nothing)
    const t0 = setupDiv(0, 5, 6)
    const g2 = new Game(t0)
    stopAfter(t0, g2)
    at(t0, 'revenue', 'dividends', {}, g2)
    let t = apply(t0, { type: 'crown_favor', player: humanOf(t0), favor: 'rev_pay_one_less' }).state
    t = apply(t, { type: 'crown_favor_pass', player: humanOf(t) }).state
    expect(dividendsPaid(t)).toBe(0)
  })
  it('two-player: either human may pay for the favor', () => {
    const s0 = crownGame({ players: 3 })
    crownChairman(s0, { crown: 1, other: 1 })
    s0.company.balance = 30
    s0.crown!.climate = 3
    s0.crown!.cubes = { crown: 4, humans: { 0: 4, 1: 4 } }
    const g = new Game(s0)
    stopAfter(s0, g)
    at(s0, 'revenue', 'dividends', {}, g)
    expect(s0.pending!.kind).toBe('crown_favor')
    const other = s0.crown!.humans[1]!
    const s1 = apply(s0, { type: 'crown_favor', player: other, favor: 'rev_pay_one_more' }).state
    expect(cubesOf(s1, other)).toBe(4 - 2)
  })
})

describe('Revenue: Royal Protection (p14, p15)', () => {
  it('the Crown as Chairman always discards Royal Protection when emergency loans loom', () => {
    const s = crownGame()
    crownChairman(s, { crown: 1, other: 1 })
    s.company.balance = 0
    s.company.debt = 4
    s.company.passedLaws = ['law_royal_protection']
    s.company.standing = 4
    const g = new Game(s)
    stopAfter(s, g)
    at(s, 'revenue', 'expenses', {}, g)
    expect(s.company.passedLaws).not.toContain('law_royal_protection')
    expect(s.company.debt).toBe(4) // no loans taken
    expect(logOf(s)).toContain('discards Royal Protection')
    expect(s.crown!.fallbacks.econ_royal_protection).toBeUndefined()
  })
})

// ───────────────────────────── shared builders for the Parliament / Royal Privilege tests ─────────────────────────────
const wsIds = (s: GameState): string[] => Object.values(s.enterprises).filter((e) => e.kind === 'workshop').map((e) => e.id)
const lxIds = (s: GameState): string[] => Object.values(s.enterprises).filter((e) => e.kind === 'luxury').map((e) => e.id)
/** hand `n` free enterprises of the kind to a player (direct state edit) */
function give(s: GameState, kind: 'workshop' | 'luxury' | 'shipyard', owner: number, n: number): string[] {
  const free = Object.values(s.enterprises).filter((e) => e.kind === kind && e.owner === null).map((e) => e.id)
  const ids = free.slice(0, n)
  for (const id of ids) s.enterprises[id]!.owner = owner
  return ids
}
/** take every enterprise away from a player (they are not returned to a supply: tests only) */
function clearEnterprises(s: GameState, p: number): void {
  for (const e of Object.values(s.enterprises)) if (e.owner === p) e.owner = null
}
/** the decision the Crown just took (from the log entry the engine writes) */
const lastDecision = (s: GameState, kind: string): Action | undefined => {
  const e = [...s.log].reverse().find((l) => l.text === `Crown decides ${kind}`)
  return e?.data?.action as Action | undefined
}
/** rigged dice: the queue, then 3s (failures) */
function rig(g: Game, dice: number[] = []): void {
  const q = [...dice]
  g.d6 = () => q.shift() ?? 3
}
/** A Parliament vote about to start: Standing 4 and failing dice (3,3,3,3,3,3) keep the climate unchanged by the Climate Shift. */
function voteState(o: { climate: Climate; law: string; pm: 'crown' | 'human'; players?: number; policyIndex?: number; support?: number }): { s: GameState; g: Game } {
  const s = crownGame({ players: o.players ?? 2 })
  s.crown!.climate = o.climate
  s.company.standing = 4
  s.crown!.cubes = { crown: 12, humans: Object.fromEntries(s.crown!.humans.map((h) => [h, 0])) }
  s.parliament.pm = o.pm === 'crown' ? crownSeat(s) : humanOf(s)
  s.parliament.current = { lawId: o.law, policyIndex: o.policyIndex ?? -1, support: o.support ?? LAWS[o.law]!.support ?? 0, votes: {} }
  s.parliament.oppositionLeader = null
  const g = new Game(s)
  rig(g)
  return { s, g }
}
const startVote = (s: GameState, g: Game): GameState => at(s, 'parliament', 'vote_init', { law: s.parliament.current!.lawId, rejected: [], drawn: [] }, g)

describe('Royal Privilege (p15): taxes', () => {
  const taxState = (crownCash: number, balance: number, workshops: number, windowTax = false) => {
    const s = crownGame()
    const c = crownSeat(s)
    clearEnterprises(s, c)
    give(s, 'workshop', c, workshops)
    s.players[c]!.cash = crownCash
    s.company.balance = balance
    s.company.debt = 2
    s.company.standing = 4
    s.company.passedLaws = [] // (1710 starts with Royal Protection in force: a Crown Chairman would discard it)
    s.parliament.pm = humanOf(s)
    s.parliament.current = { lawId: 'law_tenure_limits', policyIndex: windowTax ? 5 : 7, support: 0, votes: {} } // 7: tax on manufacturing (1813 space), 5: tax + window on shipping
    return s
  }
  it('a tax the Crown cannot pay is taken from the Company treasury first', () => {
    const s = taxState(1, 10, 3)
    const g = new Game(s)
    stopAfter(s, g)
    at(s, 'parliament', 'cons', { outcome: 'fail', law: 'law_tenure_limits' }, g)
    expect(s.players[crownSeat(s)]!.cash).toBe(0) // 1 + £2 from the treasury, minus the £3 tax
    expect(s.company.balance).toBe(8)
    expect(s.company.debt).toBe(2) // no loans
    expect(s.company.standing).toBe(4)
    expect(Object.values(s.enterprises).filter((e) => e.kind === 'workshop' && e.owner === crownSeat(s))).toHaveLength(3) // nothing returned to the supply
    expect(logOf(s)).toContain('Royal Privilege: the Crown takes £2 from the Company treasury')
    expect(s.crown!.fallbacks.parl_tax_return).toBeUndefined()
  })
  it('then with emergency loans (+£5 each, Debt right, Public Embarrassment: 1-2 loans -1 Standing, 3+ -2)', () => {
    // need £9 with £0 in the Company: 2 loans (£10) -> Standing -1
    let s = taxState(0, 0, 9)
    s.company.standing = 5
    let g = new Game(s)
    stopAfter(s, g)
    at(s, 'parliament', 'cons', { outcome: 'fail', law: 'law_tenure_limits' }, g)
    expect(s.company.debt).toBe(4)
    expect(s.company.balance).toBe(1) // £10 raised, £9 taken
    expect(s.company.emergencyLoansThisTurn).toBe(2)
    expect(s.company.standing).toBe(4)
    expect(s.players[crownSeat(s)]!.cash).toBe(0)
    // need £11 -> 3 loans -> Standing -2
    s = taxState(0, 0, 11)
    s.company.standing = 5
    g = new Game(s)
    stopAfter(s, g)
    at(s, 'parliament', 'cons', { outcome: 'fail', law: 'law_tenure_limits' }, g)
    expect(s.company.debt).toBe(5)
    expect(s.company.standing).toBe(3)
  })
  it('loans taken in one turn count together for Public Embarrassment (no double penalty); the Debt marker stops at the end of its track', () => {
    const s = crownGame()
    const g = new Game(s)
    s.company.passedLaws = []
    s.company.standing = 6
    s.company.debt = 7
    s.company.balance = 0
    s.players[crownSeat(s)]!.cash = 0
    const need5 = () => {
      s.players[crownSeat(s)]!.cash = 0
      s.company.balance = 0
      royalPrivilege(g, crownSeat(s), 5)
    }
    need5() // 1 loan
    expect(s.company.standing).toBe(5)
    need5() // 2nd loan: still "one or two"
    expect(s.company.standing).toBe(5)
    need5() // 3rd: two spaces in total -> one more
    expect(s.company.standing).toBe(4)
    expect(s.company.debt).toBe(8) // rightmost space
    expect(s.company.emergencyLoansThisTurn).toBe(3)
  })
  it('a Crown that is Chairman discards Royal Protection instead of taking loans (the rest of the expense is cancelled)', () => {
    const s = taxState(0, 1, 3)
    crownChairman(s, { crown: 1, other: 1 })
    s.company.passedLaws = ['law_royal_protection']
    s.company.standing = 4
    const g = new Game(s)
    stopAfter(s, g)
    at(s, 'parliament', 'cons', { outcome: 'fail', law: 'law_tenure_limits' }, g)
    expect(s.company.passedLaws).not.toContain('law_royal_protection')
    expect(s.company.debt).toBe(2)
    expect(s.company.standing).toBe(4)
    expect(s.company.balance).toBe(0) // the £1 in the treasury was used
    expect(s.players[crownSeat(s)]!.cash).toBe(0)
    // a human Chairman: the Crown takes loans as usual
    const t = taxState(0, 1, 3)
    t.chairman = humanOf(t)
    t.offices.chairman.holder = humanOf(t)
    t.company.passedLaws = ['law_royal_protection']
    const g2 = new Game(t)
    stopAfter(t, g2)
    at(t, 'parliament', 'cons', { outcome: 'fail', law: 'law_tenure_limits' }, g2)
    expect(t.company.passedLaws).toContain('law_royal_protection')
    expect(t.company.debt).toBe(3)
  })
  it('may cause Company failure', () => {
    const s = taxState(0, 0, 4)
    s.company.standing = 1
    const g = new Game(s)
    stopAfter(s, g)
    at(s, 'parliament', 'cons', { outcome: 'fail', law: 'law_tenure_limits' }, g)
    expect(s.company.standing).toBe(0)
    expect(s.companyFailed).toBe(true)
  })
  it('window tax: the Crown pays through Royal Privilege as well', () => {
    const s = taxState(0, 6, 0, true)
    give(s, 'luxury', crownSeat(s), 3) // 3 windows
    const sy = Object.values(s.enterprises).find((e) => e.kind === 'shipyard' && e.owner === null)!
    sy.owner = crownSeat(s) // one shipping enterprise: tax £1 plus window tax £3
    s.players[crownSeat(s)]!.cash = 1
    const g = new Game(s)
    stopAfter(s, g)
    at(s, 'parliament', 'cons', { outcome: 'fail', law: 'law_tenure_limits' }, g)
    expect(s.players[crownSeat(s)]!.cash).toBe(0)
    expect(s.company.balance).toBe(3) // £1 tax paid from cash, then £3 window tax: 0 + £3 from the treasury
    expect(s.enterprises[sy.id]!.owner).toBe(crownSeat(s))
    expect(lxIds(s).filter((id) => s.enterprises[id]!.owner === crownSeat(s))).toHaveLength(3)
  })
})

describe('Upkeep and Refresh (p15)', () => {
  it('the Crown pays its family expenses; when it cannot it uses Royal Privilege (family members are never lost)', () => {
    const s = crownGame()
    const c = crownSeat(s)
    s.prizes = s.prizes.map(() => [])
    s.prizes[2] = [c, c, c] // prize 3: £2 upkeep each
    s.prizes[1] = [c] // prize 2: £1
    s.players[c]!.cash = 2
    s.company.balance = 3
    s.company.standing = 4
    s.company.passedLaws = []
    s.crown!.cubes = { crown: 12, humans: { [humanOf(s)]: 0 } }
    const vp = s.players[c]!.vp
    const g = new Game(s)
    stopAfter(s, g)
    at(s, 'upkeep', 'pay', { order: [c], idx: 0 }, g)
    expect(s.prizes[2]).toHaveLength(3)
    expect(s.prizes[1]).toHaveLength(1)
    expect(s.players[c]!.vp).toBe(vp)
    expect(s.players[c]!.cash).toBe(0)
    // upkeep £7: cash 2 + £3 treasury + 1 loan (£5: £2 used)
    expect(s.company.debt).toBe(1)
    expect(s.company.balance).toBe(3)
    expect(s.company.standing).toBe(3)
    expect(logOf(s)).toContain('Player 1 pays £7 upkeep')
    expect(s.crown!.fallbacks.econ_upkeep).toBeUndefined()
  })
  it('a Crown that can pay just pays (no Royal Privilege)', () => {
    const s = crownGame()
    const c = crownSeat(s)
    s.prizes = s.prizes.map(() => [])
    s.prizes[2] = [c]
    s.players[c]!.cash = 9
    s.company.balance = 5
    const g = new Game(s)
    stopAfter(s, g)
    at(s, 'upkeep', 'pay', { order: [c], idx: 0 }, g)
    expect(s.players[c]!.cash).toBe(7)
    expect(s.company.balance).toBe(5)
  })
  it('[SOLO] favor +1: writers in a Crown Presidency but none returns from an order there (per Presidency, once, only solo, only while the Crown holds cubes)', () => {
    const s = crownGame()
    const h = humanOf(s)
    const c = crownSeat(s)
    s.offices.president_bengal.holder = c
    s.offices.president_madras.holder = c
    s.offices.president_bombay.holder = h // not a Crown Presidency
    s.writers = { bengal: [h, c], madras: [h], bombay: [h] }
    for (const o of Object.values(s.orders)) o.writer = null
    s.orders.madras_1!.writer = { player: h, presidency: 'madras' } // a writer of mine fills an order in Madras: it returns there
    s.crown!.cubes = { crown: 11, humans: { [h]: 1 } }
    const g = new Game(s)
    stopAfter(s, g)
    s.turn = 2
    at(s, 'upkeep', 'refresh', {}, g)
    expect(s.pending!.kind).toBe('crown_favor')
    const offers = legalActions(s).filter((a) => a.type === 'crown_favor')
    expect(offers).toEqual([{ type: 'crown_favor', player: h, favor: 'refresh_writer_unreturned', params: { presidency: 'bengal' } }])
    const s1 = apply(s, offers[0]!).state
    expect(cubesOf(s1, h)).toBe(2)
    expect(totalCubes(s1)).toBe(12)
    expect(s1.crown!.cubes.crown).toBe(10)
    expect(legalActions(s1).filter((a) => a.favor === 'refresh_writer_unreturned')).toEqual([]) // once per Presidency (the window closed: the next turn's windows follow)
    expect(inv(s1)).toEqual([])
  })
  it('the refresh favor is not offered in two-player games, on the final turn or when the Crown holds no cubes', () => {
    const mk = (cfg: Partial<GameConfig>, turn: number, crownCubes: number): GameState => {
      const s = crownGame(cfg)
      const h = humanOf(s)
      s.offices.president_bengal.holder = crownSeat(s)
      s.writers = { bengal: [h], madras: [], bombay: [] }
      for (const o of Object.values(s.orders)) o.writer = null
      s.crown!.cubes = { crown: crownCubes, humans: { ...Object.fromEntries(s.crown!.humans.map((x) => [x, 0])), [h]: 12 - crownCubes } }
      s.turn = turn
      const g = new Game(s)
      stopAfter(s, g)
      return at(s, 'upkeep', 'refresh', {}, g)
    }
    expect(mk({}, 2, 3).pending?.kind).toBe('crown_favor') // control
    expect(mk({ players: 3 }, 2, 3).pending?.kind).not.toBe('crown_favor')
    expect(mk({}, 5, 3).pending?.kind).not.toBe('crown_favor') // final turn of 1710: Refresh is skipped
    expect(mk({}, 2, 0).pending?.kind).not.toBe('crown_favor')
  })
})

describe("The Crown's Voting Plan (p16)", () => {
  // oracle: crown_p16.png -- climates (bull stag lion bear peacock = 0..4) in the FOR column of each icon row; the AGAINST column is the rest
  const FOR_ROWS: Record<string, number[]> = {
    'Army Spending': [3, 4],
    'Company Aids Government': [3, 4],
    'Debt Restructure': [0, 1],
    'Envoy to China': [2, 3, 4],
    'Industry Subsidy': [2, 3, 4],
    'Sepoy Recruitment': [2, 3, 4],
    'Ship Subsidy': [0, 1, 2],
    'Trade Regulations': [3, 4],
    'Treasure Reform': [0, 1],
    'Window Tax Repeal': [4],
    'Writer Graft Reform': [0],
  }
  const nothing = (): GameState => {
    const s = crownGame()
    for (const p of s.players) clearEnterprises(s, p.id)
    for (const o of Object.keys(s.offices) as OfficeId[]) s.offices[o].holder = null
    s.chairman = humanOf(s)
    s.chairmanShare = true
    s.court = []
    s.prizes = s.prizes.map(() => [])
    for (const o of Object.values(s.orders)) o.writer = null
    s.parliament.pm = humanOf(s)
    s.parliament.current = null
    return s
  }
  it('has 25 rows, all mapped to law ids; the unconditional rows match the printed icons for every climate', () => {
    expect(VOTING_PLAN).toHaveLength(25)
    for (const row of VOTING_PLAN) expect(lawId(row.law), row.law).toBeTruthy()
    const s = nothing()
    for (const [name, fors] of Object.entries(FOR_ROWS)) {
      for (const climate of [0, 1, 2, 3, 4] as Climate[]) {
        s.crown!.climate = climate
        expect(crownVotePlan(s, lawId(name)), `${name} / ${CLIMATES[climate]}`).toBe(fors.includes(climate) ? 'for' : 'against')
      }
    }
    // 11 unconditional + 14 conditional rows
    expect(Object.keys(FOR_ROWS)).toHaveLength(11)
    expect(CONDITIONAL_LAWS.sort()).toEqual(VOTING_PLAN.filter((r) => r.by_climate.bull === 'conditional').map((r) => lawId(r.law)).sort())
    expect(CONDITIONAL_LAWS).toHaveLength(14)
  })
  it('conditional rows: with none of the conditions true the Crown votes the "Otherwise" column (identical in every climate)', () => {
    const s = nothing()
    for (const row of VOTING_PLAN.filter((r) => r.by_climate.bull === 'conditional')) {
      const id = lawId(row.law)
      for (const climate of [0, 1, 2, 3, 4] as Climate[]) {
        s.crown!.climate = climate
        if (id === 'law_old_ideas_made_new') expect(crownVotePlan(s, id)).toBeNull()
        else expect(crownVotePlan(s, id), row.law).toBe(row.conditions!.for === 'Otherwise.' ? 'for' : 'against')
      }
    }
  })
  it('conditions: Crown PM (Board of Control, Military Oversight, Impeachment, War Against France)', () => {
    for (const name of ['Board of Control', 'Military Oversight', 'Public Demands Impeachment!', 'War Against France!']) {
      const s = nothing()
      expect(crownVotePlan(s, lawId(name)), name).toBe('against')
      s.parliament.pm = crownSeat(s)
      expect(crownVotePlan(s, lawId(name)), name).toBe('for')
    }
  })
  it('conditions: "most" includes ties as long as the Crown has at least one (Calico workshops, Inclosure prizes, Royal Protection luxuries, Zamindar Governors, Writer Privileges writers on orders)', () => {
    const c = (s: GameState) => crownSeat(s)
    const h = (s: GameState) => humanOf(s)
    const cases: [string, (s: GameState, p: number) => void][] = [
      ['Calico Acts', (s, p) => void give(s, 'workshop', p, 1)],
      ['Inclosure Acts', (s, p) => void s.prizes[1]!.push(p)],
      ['Royal Protection', (s, p) => void give(s, 'luxury', p, 1)],
      ['Zamindar Taxes', (s, p) => void (s.offices[(['governor_bengal', 'governor_madras', 'governor_bombay'] as OfficeId[])[s.offices.governor_bengal.holder === null ? 0 : s.offices.governor_madras.holder === null ? 1 : 2]!].holder = p)],
      ['Writer Privileges', (s, p) => {
        const o = Object.values(s.orders).find((x) => x.writer === null)!
        o.writer = { player: p, presidency: 'bengal' }
      }],
    ]
    for (const [name, addOne] of cases) {
      const id = lawId(name)
      let s = nothing()
      expect(crownVotePlan(s, id), `${name}: nobody has any`).toBe('against') // the minimum of 1
      addOne(s, c(s))
      expect(crownVotePlan(s, id), `${name}: Crown has 1, soloist 0`).toBe('for')
      addOne(s, h(s))
      expect(crownVotePlan(s, id), `${name}: tie 1-1`).toBe('for')
      addOne(s, h(s))
      expect(crownVotePlan(s, id), `${name}: soloist has more`).toBe('against')
      s = nothing()
      addOne(s, h(s))
      expect(crownVotePlan(s, id), `${name}: only the soloist has some`).toBe('against')
    }
  })
  it('conditions: Governor General (Crown is Director of Trade), Tenure Limits (against if Crown is Chairman), Masses Demand Franchise (against with most Rotten Boroughs)', () => {
    let s = nothing()
    s.offices.director_of_trade.holder = crownSeat(s)
    expect(crownVotePlan(s, lawId('Governor General'))).toBe('for')
    s.offices.director_of_trade.holder = humanOf(s)
    expect(crownVotePlan(s, lawId('Governor General'))).toBe('against')
    s = nothing()
    expect(crownVotePlan(s, lawId('Tenure Limits'))).toBe('for')
    s.chairman = crownSeat(s)
    expect(crownVotePlan(s, lawId('Tenure Limits'))).toBe('against')
    s = nothing()
    expect(crownVotePlan(s, lawId('Masses Demand Franchise!'))).toBe('for')
    s.enterprises.ent_rotten_borough_1!.owner = crownSeat(s)
    expect(crownVotePlan(s, lawId('Masses Demand Franchise!'))).toBe('against')
    s.enterprises.ent_rotten_borough_2!.owner = humanOf(s)
    expect(crownVotePlan(s, lawId('Masses Demand Franchise!'))).toBe('against') // tie
    s.enterprises.ent_rotten_borough_3!.owner = humanOf(s)
    expect(crownVotePlan(s, lawId('Masses Demand Franchise!'))).toBe('for')
  })
  it('conditions: Relief Demanded for Indian Famine! -- against when the Crown has most of the proposed policy (the dial space target)', () => {
    const id = lawId('Relief Demanded for Indian Famine!')
    const s = nothing()
    s.parliament.current = { lawId: id, policyIndex: 2 /* bonus on manufacturing */, support: 1, votes: {} }
    expect(crownVotePlan(s, id)).toBe('for') // nobody owns any manufacturing enterprise: not "most" (minimum of 1)
    give(s, 'workshop', crownSeat(s), 1)
    expect(crownVotePlan(s, id)).toBe('against')
    give(s, 'workshop', humanOf(s), 2)
    expect(crownVotePlan(s, id)).toBe('for')
    s.parliament.current.policyIndex = 6 // bonus on Company shares: the Crown has none
    expect(crownVotePlan(s, id)).toBe('for')
    s.court.push(crownSeat(s))
    expect(crownVotePlan(s, id)).toBe('against')
    s.parliament.current.policyIndex = -1
    expect(crownVotePlan(s, id)).toBe('for')
  })
})

describe('Parliament Meets: the Crown votes first, with all enterprise votes plus the treasury chart (p14)', () => {
  it('treasury chart: £0-3 +0, £4-6 +1, £7-10 +2, £11-14 +3, £15+ +4', () => {
    const exp: [number, number][] = [[0, 0], [3, 0], [4, 1], [6, 1], [7, 2], [10, 2], [11, 3], [14, 3], [15, 4], [60, 4]]
    for (const [cash, votes] of exp) expect(treasuryVotes(cash), `£${cash}`).toBe(votes)
  })
  const ownVotes = (s: GameState, p: number) => Object.values(s.enterprises).filter((e) => e.owner === p).reduce((n, e) => n + (e.kind === 'workshop' ? 2 : e.kind === 'shipyard' ? 1 : 0), 0)
  it.each([[0, 'Army Spending', 'against'], [3, 'Army Spending', 'for'], [0, 'Treasure Reform', 'for']] as [Climate, string, 'for' | 'against'][])(
    'the Crown casts all its votes (enterprises 2/1 each + treasury bonus) on its plan side, spends no cash, then the soloist is asked (%s %s %s)',
    (climate, law, side) => {
      const { s, g } = voteState({ climate, law: lawId(law), pm: 'human' })
      const c = crownSeat(s)
      clearEnterprises(s, c)
      give(s, 'workshop', c, 2) // 4 votes
      give(s, 'shipyard', c, 1) // 1 vote
      s.players[c]!.cash = 9 // +2 votes
      const cash0 = 9
      const support0 = s.parliament.current!.support
      startVote(s, g)
      expect(s.pending!.kind).toBe('parl_vote')
      expect(s.pending!.player).toBe(humanOf(s)) // the Crown voted already
      expect(ownVotes(s, c)).toBe(5)
      expect(s.parliament.current!.support).toBe(support0 + (side === 'for' ? 7 : -7))
      expect(s.players[c]!.cash).toBe(cash0)
      const a = lastDecision(s, 'parl_vote')!
      expect(a).toMatchObject({ side, cash: 0, bonus: true })
      expect((a.cards as string[]).length).toBe(3)
      if (side === 'against') expect(s.parliament.oppositionLeader).toBe(c)
      expect(s.crown!.fallbacks.parl_vote).toBeUndefined()
      expect(logOf(s)).toContain('Climate Shift') // after the law was chosen and before voting begins
    },
  )
  it('the order of voting: Crown first, then the humans clockwise from the Prime Minister (two-player too)', () => {
    const { s, g } = voteState({ climate: 3, law: lawId('Army Spending'), pm: 'human', players: 3 })
    s.parliament.pm = 1
    const c = crownSeat(s)
    give(s, 'workshop', c, 1)
    startVote(s, g)
    expect((s.ctx.vote as { order: number[] }).order).toEqual([c, 1, 0])
    expect(s.pending!.kind).toBe('parl_vote')
    expect(s.pending!.player).toBe(1) // the Prime Minister votes right after the Crown
  })
  it('the bonus votes are cast once per vote: a second round of voting finds the Crown without votes', () => {
    const { s, g } = voteState({ climate: 3, law: lawId('Army Spending'), pm: 'human' })
    const c = crownSeat(s)
    clearEnterprises(s, c)
    s.players[c]!.cash = 20 // +4
    startVote(s, g)
    expect(s.parliament.current!.support).toBe(LAWS.law_army_spending!.support! + 4)
    expect(s.pending!.player).toBe(humanOf(s))
    let s1 = apply(s, { type: 'parl_vote', player: humanOf(s), side: 'none', cash: 0, cards: [] }).state
    // nobody else voted but the Crown did: the PM (soloist) chooses whether to start another round
    expect(s1.pending!.kind).toBe('parl_continue')
    s1 = apply(s1, { type: 'parl_continue', player: humanOf(s), again: true }).state
    expect(s1.pending!.kind).toBe('parl_vote') // the Crown has nothing left: skipped; only the soloist is asked
    expect(s1.pending!.player).toBe(humanOf(s))
    expect(s1.parliament.current!.support).toBe(LAWS.law_army_spending!.support! + 4)
  })
  it('a Crown without enterprise votes and with a treasury under £4 casts nothing and is skipped', () => {
    const { s, g } = voteState({ climate: 3, law: lawId('Army Spending'), pm: 'human' })
    const c = crownSeat(s)
    clearEnterprises(s, c)
    s.players[c]!.cash = 3
    const support0 = s.parliament.current!.support
    startVote(s, g)
    expect(s.pending!.player).toBe(humanOf(s))
    expect(s.parliament.current!.support).toBe(support0)
    expect(lastDecision(s, 'parl_vote')).toBeUndefined()
  })
  it('the Crown may vote against the law although it is the Prime Minister; it can be PM and Opposition Leader; it then resolves the vote (no further round)', () => {
    const { s, g } = voteState({ climate: 0, law: lawId('Army Spending'), pm: 'crown' }) // bull: against Army Spending
    const c = crownSeat(s)
    clearEnterprises(s, c)
    give(s, 'workshop', c, 1) // 2 votes
    s.players[c]!.cash = 5 // +1
    startVote(s, g)
    expect(lastDecision(s, 'parl_vote')).toMatchObject({ side: 'against', bonus: true })
    expect(s.parliament.current!.support).toBe(LAWS.law_army_spending!.support! - 3)
    expect(s.parliament.oppositionLeader).toBe(c)
    expect(s.parliament.pm).toBe(c)
    expect(s.pending!.player).toBe(humanOf(s)) // the soloist votes next
    // the soloist adds nothing: the Crown PM resolves the vote itself (parl_continue -> stop)
    const s1 = apply(s, { type: 'parl_vote', player: humanOf(s), side: 'none', cash: 0, cards: [] }).state
    expect(lastDecision(s1, 'parl_continue')).toMatchObject({ again: false })
    expect(s1.log.map((l) => l.text).join('\n')).toContain('FAILS') // support -4 - 3 < 0
    expect(s1.crown!.fallbacks.parl_continue).toBeUndefined()
  })
  it('the soloist cannot cast votes on behalf of the Crown (the Crown never consents to coalitions)', () => {
    const { s, g } = voteState({ climate: 3, law: lawId('Army Spending'), pm: 'crown', players: 3 })
    startVote(s, g)
    expect(s.pending!.player).toBe(0)
    const opts = legalActions(s)
    expect(opts.some((a) => a.onBehalf === crownSeat(s))).toBe(false)
    expect(opts.some((a) => a.onBehalf === 1)).toBe(true) // the other human is a valid coalition partner
  })
  it('the special Deregulation session is not touched: no treasury votes, the Crown votes last and against, spending up to the climate amount (crown_early)', () => {
    const s = crownGame({ scenario: '1758' })
    const c = crownSeat(s)
    clearEnterprises(s, c)
    s.crown!.climate = 3 // bear: may spend up to £3
    s.players[c]!.cash = 20 // the treasury chart would give +4 votes in a regular vote
    s.company.standing = 1 // star: the session must be called
    s.company.debt = 0
    s.parliament.pm = humanOf(s)
    const g = new Game(s)
    rig(g)
    at(s, 'special_session', 'start', {}, g)
    expect((s.ctx.vote as { order: number[] }).order).toEqual([humanOf(s), c])
    expect(s.pending!.player).toBe(humanOf(s))
    const s1 = apply(s, { type: 'parl_vote', player: humanOf(s), side: 'none', cash: 0, cards: [] }).state
    expect(lastDecision(s1, 'parl_vote')).toMatchObject({ side: 'against', cash: 3 })
    expect(s1.players[c]!.cash).toBe(17)
    expect(s1.parliament.current!.support).toBe(-1) // initial support 2, minus the 3 votes: a failing position
  })
})

// ───────────────────────────── Crown is Prime Minister (p15) ─────────────────────────────
/** make the faceup AI card `card` and put `top` on top of the facedown AI deck */
function ai(s: GameState, card: number, top = 8): void {
  const c = s.crown!
  c.aiCurrent = card
  c.aiDeck = [top, ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].filter((x) => x !== top && x !== card)]
  c.aiDiscard = []
}
describe('Crown is Prime Minister: drawing laws by the shaded card (p15)', () => {
  const DECK = ['law_army_spending', 'law_calico_acts', 'law_envoy_to_china', 'law_debt_restructure']
  const drawState = (shadedCard: number, cubes = 0, deck = DECK): { s: GameState; g: Game } => {
    const s = crownGame()
    ai(s, shadedCard)
    s.crown!.climate = 3
    s.company.standing = 4
    s.crown!.cubes = { crown: 12 - cubes, humans: { [humanOf(s)]: cubes } }
    s.parliament.pm = crownSeat(s)
    s.parliament.current = null
    s.parliament.lawDeck = [...deck]
    s.parliament.lawDiscard = []
    const g = new Game(s)
    rig(g)
    return { s, g }
  }
  const draw = (s: GameState, g: Game): GameState => at(s, 'parliament', 'draw', { drawn: [], rejected: [], oldIdeas: false }, g)
  const chosen = (s: GameState): string => s.parliament.current!.lawId
  it('left / middle / right shaded card: the Crown draws 1 / 2 / 3 laws and selects the last drawn', () => {
    for (const [card, expected] of [[1, 0], [2, 1], [3, 2]] as const) {
      const { s, g } = drawState(card)
      expect(s.crown!.aiCurrent).toBe(card)
      draw(s, g)
      expect(chosen(s), `shaded slot ${expected}`).toBe(DECK[expected])
      expect(s.parliament.lawDeck).toEqual(DECK.slice(expected + 1)) // exactly that many laws were drawn
      expect(s.ctx.rejected).toEqual(DECK.slice(0, expected)) // the other drawn laws are set aside (discarded when the vote is over)
      expect(s.crown!.fallbacks.parl_law).toBeUndefined()
    }
  })
  it('a Dilemma stops the drawing: the Crown must vote on it', () => {
    const { s, g } = drawState(3, 0, ['law_calico_acts', 'law_war_against_france', 'law_army_spending'])
    draw(s, g)
    expect(chosen(s)).toBe('law_war_against_france')
    expect(s.parliament.lawDeck).toEqual(['law_army_spending'])
  })
  it('the selected card is not available (fewer laws to draw than the shaded position): the next card to the right, wrapping to the left', () => {
    const { s, g } = drawState(3, 0, ['law_calico_acts', 'law_army_spending']) // rightmost shaded, only 2 laws exist
    draw(s, g)
    expect(chosen(s)).toBe('law_calico_acts') // slot 3 missing -> wraps around to the leftmost card
  })
  it('favor -2 "stop drawing and select the law just drawn" (offered only while the Crown would draw on)', () => {
    const { s, g } = drawState(3, 6) // right: would draw 3 laws
    draw(s, g)
    expect(s.pending!.kind).toBe('crown_favor')
    const names = legalActions(s).filter((a) => a.type === 'crown_favor').map((a) => a.favor).sort()
    expect(names).toEqual(['pm_skip_law'].slice(0, 0).concat(['pm_stop_drawing'])) // slot right: skipping would change nothing
    const s1 = apply(s, { type: 'crown_favor', player: humanOf(s), favor: 'pm_stop_drawing' }).state
    expect(cubesOf(s1, humanOf(s))).toBe(4)
    expect(s1.crown!.cubes.crown).toBe(8)
    expect(s1.parliament.current!.lawId).toBe('law_army_spending') // the first law, just drawn
  })
  it('favor -2 "skip the law drawn and draw again (must select the 3rd law drawn)"', () => {
    const { s, g } = drawState(1, 6) // left: would select the first law
    draw(s, g)
    expect(s.pending!.kind).toBe('crown_favor')
    const names = legalActions(s).filter((a) => a.type === 'crown_favor').map((a) => a.favor).sort()
    expect(names).toEqual(['pm_skip_law']) // it would not draw on: no "stop" favor
    const s1 = apply(s, { type: 'crown_favor', player: humanOf(s), favor: 'pm_skip_law' }).state
    expect(cubesOf(s1, humanOf(s))).toBe(4)
    expect(s1.parliament.current!.lawId).toBe('law_envoy_to_china') // the 3rd law drawn
    expect(s1.ctx.rejected).toEqual(['law_army_spending', 'law_calico_acts'])
    expect(totalCubes(s1)).toBe(12)
  })
  it('skip, middle shaded card: 2 laws drawn, then the 3rd; a Dilemma drawn in between still stops everything', () => {
    const { s, g } = drawState(2, 6, ['law_calico_acts', 'law_relief_demanded_for_indian_famine', 'law_army_spending'])
    draw(s, g)
    const s1 = apply(s, { type: 'crown_favor', player: humanOf(s), favor: 'pm_skip_law' }).state
    expect(s1.parliament.current!.lawId).toBe('law_relief_demanded_for_indian_famine')
  })
  it('the favors are only offered when affordable (2 cubes) and to Crown PM decisions', () => {
    const { s, g } = drawState(2, 1)
    draw(s, g)
    expect(s.pending!.kind).not.toBe('crown_favor') // one cube is not enough
  })
})

describe('Parliament: Climate Shift when the law was chosen (p15)', () => {
  it('rolls six dice after the law is chosen and before voting: successes vs Standing shift right, failures left; the Crown then votes with the NEW climate', () => {
    const { s, g } = voteState({ climate: 3, law: lawId('Army Spending'), pm: 'human' })
    s.company.standing = 6
    rig(g, [1, 1, 1, 3, 3, 3]) // 3 successes < 6; failures 3 <= 6 -> left; 3 < 6 -> left again
    const c = crownSeat(s)
    clearEnterprises(s, c)
    give(s, 'workshop', c, 1)
    startVote(s, g)
    expect(s.crown!.climate).toBe(1) // bear -> lion -> stag
    expect(lastDecision(s, 'parl_vote')).toMatchObject({ side: 'against' }) // bear would have voted for Army Spending; stag votes against
  })
  it('also when the player is Prime Minister, and never in the special session', () => {
    const { s, g } = voteState({ climate: 1, law: lawId('Army Spending'), pm: 'crown' })
    s.company.standing = 1
    rig(g, [1, 1, 1, 1, 1, 1]) // 6 successes vs Standing 1: right twice; 0 failures: left twice -> back where it was
    startVote(s, g)
    expect(logOf(s)).toContain('Climate Shift: [1,1,1,1,1,1]')
    expect(s.crown!.climate).toBe(1)
  })
})

describe('Policy marker movement priority (p15)', () => {
  /** law with the manufacturing icon, the dial on space 5: clockwise -> 7 (tax on manufacturing), counter-clockwise -> 2 (bonus on manufacturing) */
  const policyState = (crownWs: number, humanWs: number, card = 1, top = 8) => {
    const s = crownGame()
    const c = crownSeat(s)
    ai(s, card, top)
    s.crown!.climate = 3
    s.company.standing = 4
    s.crown!.cubes = { crown: 12, humans: { [humanOf(s)]: 0 } }
    for (const p of s.players) clearEnterprises(s, p.id)
    give(s, 'workshop', c, crownWs)
    give(s, 'workshop', humanOf(s), humanWs)
    s.parliament.pm = c
    s.parliament.dial = 5
    s.parliament.current = { lawId: 'law_calico_acts', policyIndex: -1, support: 1, votes: {} }
    const g = new Game(s)
    rig(g)
    return { s, g }
  }
  const choosePolicy = (s: GameState, g: Game): GameState => at(s, 'parliament', 'policy', { law: 'law_calico_acts', rejected: [] }, g)
  it("counts affected Player entities against the Crown's: tax x -1; the highest Crown total wins (-1 is preferable to -2)", () => {
    // tax on manufacturing: Crown total = players - Crown; bonus on manufacturing: Crown - players
    expect(policyCrownTotal(policyState(0, 2).s, 7)).toBe(2)
    expect(policyCrownTotal(policyState(0, 2).s, 2)).toBe(-2)
    expect(policyCrownTotal(policyState(3, 1).s, 7)).toBe(-2)
    expect(policyCrownTotal(policyState(3, 1).s, 2)).toBe(2)
    expect(policyCrownTotal(policyState(1, 2).s, 2)).toBe(-1) // bonus: -1 ...
    expect(policyCrownTotal(policyState(2, 4).s, 2)).toBe(-2) // ... beats -2
    expect(policyCrownTotal(policyState(2, 4).s, 11)).toBe(-2) // a power consequence counts like a bonus
  })
  it('players with more workshops than the Crown: the Crown prefers the tax (even though it would hit its own workshops)', () => {
    const { s, g } = policyState(1, 3)
    choosePolicy(s, g)
    expect(s.parliament.dial).toBe(7)
    expect(s.crown!.fallbacks.parl_policy).toBeUndefined()
  })
  it('the Crown with most workshops prefers the bonus', () => {
    const { s, g } = policyState(3, 1)
    choosePolicy(s, g)
    expect(s.parliament.dial).toBe(2)
  })
  it('ties are broken by the clockwise / counter-clockwise arrow of the AI card', () => {
    // equal entities: tax total 0 and bonus total 0
    const cw = policyState(1, 1, 1, 8) // card 8's upper circle is black = clockwise; card 1's finger is upper
    expect(crownSeat(cw.s)).toBeGreaterThan(0)
    choosePolicy(cw.s, cw.g)
    expect(cw.s.parliament.dial).toBe(7) // clockwise = increasing space numbers
    const ccw = policyState(1, 1, 2, 8) // card 2: upper finger on card 8's... use a deck top whose upper circle is counter-clockwise
    ai(ccw.s, 1, 2) // card 2's back: upper = ccw
    choosePolicy(ccw.s, ccw.g)
    expect(ccw.s.parliament.dial).toBe(2)
  })
  it('windows count for a window tax: the Crown prefers the tax that taxes the players\' windows', () => {
    const s = crownGame()
    for (const p of s.players) clearEnterprises(s, p.id)
    give(s, 'shipyard', humanOf(s), 1)
    give(s, 'luxury', humanOf(s), 2) // 2 windows (social)
    // space 5: tax + window tax on shipping: players hold 1 shipyard and 2 windows -> total 3 for the Crown
    expect(policyCrownTotal(s, 5)).toBe(3)
    expect(policyCrownTotal(s, 10)).toBe(1) // tax on shipping without window tax
    expect(policyCrownTotal(s, 5, false)).toBe(3)
    expect(policyCrownTotal(s, 10, true)).toBe(3) // Tax Collectors added a window tax
    expect(preferredDirection(s, { cw: 5, ccw: 10 })).toBe('cw')
  })
  it('favor -4: the Crown moves the policy marker to the alternative policy', () => {
    const { s, g } = policyState(1, 3) // the Crown would choose the tax (7)
    s.crown!.cubes = { crown: 8, humans: { [humanOf(s)]: 4 } }
    choosePolicy(s, g)
    expect(s.pending!.kind).toBe('crown_favor')
    const offers = legalActions(s).filter((a) => a.type === 'crown_favor')
    expect(offers).toEqual([{ type: 'crown_favor', player: humanOf(s), favor: 'pm_policy_alternative' }])
    const s1 = apply(s, offers[0]!).state
    expect(cubesOf(s1, humanOf(s))).toBe(0)
    expect(s1.parliament.dial).toBe(2)
    expect(totalCubes(s1)).toBe(12)
  })
  it('a Crown that is the new Prime Minister after a failed law also applies the priority to the two adjacent spaces (never adding a window tax)', () => {
    const s = crownGame()
    const c = crownSeat(s)
    for (const p of s.players) clearEnterprises(s, p.id)
    s.court = [c, c, humanOf(s)]
    s.chairmanShare = false
    s.chairman = null
    ai(s, 1, 8)
    s.crown!.cubes = { crown: 12, humans: { [humanOf(s)]: 0 } }
    s.parliament.dial = 0
    s.parliament.pm = humanOf(s)
    s.parliament.oppositionLeader = c
    s.parliament.current = { lawId: 'law_tenure_limits', policyIndex: 5, support: -2, votes: {} } // dial 5: neighbors 6 (bonus on shares) and 4 (power on social)
    const g = new Game(s)
    rig(g)
    stopAfter(s, g)
    at(s, 'parliament', 'f_pm', { law: 'law_tenure_limits', rejected: [], outcome: 'fail' }, g)
    expect(s.parliament.pm).toBe(c)
    expect(s.parliament.dial).toBe(6) // bonus on Company shares: Crown 2 - player 1 = +1; power on social: 0
    expect(lastDecision(s, 'parl_fail_policy')).toMatchObject({ dir: 'cw', window: false })
  })
  it('a Power policy whose marker is already highest: the Crown swaps the two bottom Power markers', () => {
    const s = crownGame()
    s.parliament.pm = crownSeat(s)
    s.power.tokens = ['social', 'company_share', 'shipping', 'manufacturing']
    s.parliament.current = { lawId: 'law_tenure_limits', policyIndex: 4, support: 0, votes: {} } // 4: power on social
    const g = new Game(s)
    stopAfter(s, g)
    at(s, 'parliament', 'cons', { outcome: 'pass', law: 'law_tenure_limits' }, g)
    expect(s.power.tokens).toEqual(['social', 'company_share', 'manufacturing', 'shipping'])
    expect(lastDecision(s, 'parl_power_swap')).toMatchObject({ a: 2, b: 3 })
    // not at the top: the ordinary swap
    const t = crownGame()
    t.parliament.pm = crownSeat(t)
    t.power.tokens = ['social', 'company_share', 'shipping', 'manufacturing']
    t.parliament.current = { lawId: 'law_tenure_limits', policyIndex: 13, support: 0, votes: {} } // power on shipping
    const g2 = new Game(t)
    stopAfter(t, g2)
    at(t, 'parliament', 'cons', { outcome: 'pass', law: 'law_tenure_limits' }, g2)
    expect(t.power.tokens).toEqual(['social', 'shipping', 'company_share', 'manufacturing'])
    expect(lastDecision(t, 'parl_power_swap')).toBeUndefined()
  })
})

const boardOfControl = (g: Game): boolean => boardOfControlWindowImpl(g, 'director_of_trade')
const militaryOversight = (g: Game): boolean => militaryOversightWindowImpl(g)
describe('Crown Prime Minister: law-specific choices (voting plan notes, p16)', () => {
  const pmState = (): GameState => {
    const s = crownGame()
    s.pending = null
    ai(s, 1, 8)
    s.parliament.pm = crownSeat(s)
    s.crown!.cubes = { crown: 12, humans: { [humanOf(s)]: 0 } }
    for (const o of Object.keys(s.offices) as OfficeId[]) s.offices[o].holder = null
    s.chairman = null
    s.chairmanShare = false
    return s
  }
  it('Old Ideas Made New!: the Crown PM chooses the law randomly (deterministically per seed, always from the discard pile)', () => {
    const picks = new Set<string>()
    for (let seed = 1; seed <= 30; seed++) {
      const s = pmState()
      s.rng = { s: seed * 7919 }
      s.parliament.lawDiscard = ['law_army_spending', 'law_calico_acts', 'law_envoy_to_china', 'law_debt_restructure']
      s.parliament.lawDeck = ['law_old_ideas_made_new']
      const g = new Game(s)
      rig(g)
      at(s, 'parliament', 'draw', { drawn: [], rejected: [], oldIdeas: false }, g)
      expect(logOf(s)).toContain('Old Ideas Made New!')
      picks.add(s.parliament.current!.lawId)
      expect(s.crown!.fallbacks.parl_old_ideas).toBeUndefined()
    }
    expect(picks.size).toBeGreaterThan(1)
    for (const p of picks) expect(['law_army_spending', 'law_calico_acts', 'law_envoy_to_china', 'law_debt_restructure']).toContain(p)
  })
  it('Public Demands Impeachment!: the Crown PM targets the first player office from left to right on the ribbon', () => {
    const s = pmState()
    const c = crownSeat(s)
    const h = humanOf(s)
    s.offices.chairman.holder = c
    s.offices.military_affairs.holder = c
    s.offices.president_bombay.holder = h
    s.offices.manager_of_shipping.holder = h
    s.offices.governor_mysore.holder = h
    s.offices.president_madras.holder = c
    s.parliament.lawDeck = ['law_public_demands_impeachment']
    const g = new Game(s)
    rig(g)
    at(s, 'parliament', 'draw', { drawn: [], rejected: [], oldIdeas: false }, g)
    expect(lastDecision(s, 'parl_impeach_pick')).toMatchObject({ office: 'manager_of_shipping' }) // ribbon: chairman, DoT, MoS ...
    expect(s.ctx.impeach).toBe('manager_of_shipping')
    expect(OFFICE_DEFS.manager_of_shipping.order).toBeLessThan(OFFICE_DEFS.president_bombay.order)
  })
  it('Impeachment when every office is a Crown office: chosen randomly among them', () => {
    const seen = new Set<string>()
    for (let seed = 1; seed <= 30; seed++) {
      const s = pmState()
      s.rng = { s: seed * 104729 }
      for (const o of ['chairman', 'military_affairs', 'president_madras'] as OfficeId[]) s.offices[o].holder = crownSeat(s)
      s.parliament.lawDeck = ['law_public_demands_impeachment']
      const g = new Game(s)
      rig(g)
      at(s, 'parliament', 'draw', { drawn: [], rejected: [], oldIdeas: false }, g)
      seen.add(String(s.ctx.impeach))
    }
    expect(seen.size).toBeGreaterThan(1)
    for (const o of seen) expect(['chairman', 'military_affairs', 'president_madras']).toContain(o)
  })
  it('War Against France!: player ships and officers first, then Company ships and regiments, then Crown ships and officers', () => {
    const s = pmState()
    const c = crownSeat(s)
    const h = humanOf(s)
    // ships: the soloist's yard owns Atlas (W), Britannia (E); the Crown's yards own Cumberland (S), Dolphin (E)
    const names = Object.keys(s.ships).slice(0, 4)
    s.ships = Object.fromEntries(Object.keys(s.ships).map((n) => [n, { location: 'yard' as const, fatigued: false }]))
    const [a, b, cc, d] = names as [string, string, string, string]
    s.ships[a] = { location: 'W', fatigued: false }
    s.ships[b] = { location: 'E', fatigued: false }
    s.ships[cc] = { location: 'S', fatigued: false }
    s.ships[d] = { location: 'E', fatigued: false }
    for (const [n, owner] of [[a, h], [b, h], [cc, c], [d, c]] as const) s.enterprises[`ship:${n}`]!.owner = owner
    s.companyShips = { W: 1, S: 1, E: 0 }
    s.parliament.current = { lawId: 'law_war_against_france', policyIndex: -1, support: 3, votes: {} }
    const g = new Game(s)
    stopAfter(s, g)
    at(s, 'parliament', 'fx', { law: 'law_war_against_france', outcome: 'pass' }, g)
    // 3 ships: the two player ships, then a Company ship -- the Crown's own ships stay
    expect(s.ships[a]!.location).toBe('yard')
    expect(s.ships[b]!.location).toBe('yard')
    expect(s.ships[cc]!.location).toBe('S')
    expect(s.ships[d]!.location).toBe('E')
    expect(s.companyShips.W + s.companyShips.S).toBe(1)
    expect(s.crown!.fallbacks.parl_war_ship).toBeUndefined()
  })
  it('War Against France!: equally good candidates (same category and Presidency) are a free choice for the soloist', () => {
    const s = pmState()
    const h = humanOf(s)
    const names = Object.keys(s.ships).slice(0, 2)
    s.ships = Object.fromEntries(Object.keys(s.ships).map((n) => [n, { location: 'yard' as const, fatigued: false }]))
    for (const n of names) {
      s.ships[n] = { location: 'W', fatigued: false }
      s.enterprises[`ship:${n}`]!.owner = h
    }
    s.companyShips = { W: 0, S: 0, E: 0 }
    s.armies = { bombay: { commander: null, pieces: [] }, madras: { commander: null, pieces: [] }, bengal: { commander: null, pieces: [] } }
    s.parliament.current = { lawId: 'law_war_against_france', policyIndex: -1, support: 3, votes: {} }
    const g = new Game(s)
    stopAfter(s, g)
    at(s, 'parliament', 'fx', { law: 'law_war_against_france', outcome: 'pass' }, g)
    expect(s.pending!.kind).toBe('crown_choose')
    expect(s.pending!.player).toBe(h)
    expect((s.pending!.data as { candidates: Action[] }).candidates.map((a) => a.item).sort()).toEqual(names.map((n) => `ship:${n}`).sort())
    const r = apply(s, legalActions(s)[1]!).state
    expect(Object.values(r.ships).filter((x) => x.location === 'yard').length).toBeGreaterThanOrEqual(Object.keys(r.ships).length - 1)
  })
  it('War Against France!: officers/regiments in the same order (player officers, Company regiments, Crown officers); AI card Presidency order breaks ties', () => {
    const s = pmState()
    const c = crownSeat(s)
    const h = humanOf(s)
    s.ships = Object.fromEntries(Object.keys(s.ships).map((n) => [n, { location: 'yard' as const, fatigued: false }]))
    s.companyShips = { W: 0, S: 0, E: 0 }
    s.armies.bombay = { commander: null, pieces: [{ kind: 'officer', owner: c, exhausted: false }, { kind: 'regiment', exhausted: false }] }
    s.armies.madras = { commander: null, pieces: [{ kind: 'officer', owner: h, exhausted: false }, { kind: 'regiment', exhausted: false }] }
    s.armies.bengal = { commander: null, pieces: [{ kind: 'officer', owner: h, exhausted: false }, { kind: 'officer', owner: c, exhausted: false }] }
    s.parliament.current = { lawId: 'law_war_against_france', policyIndex: -1, support: 3, votes: {} }
    const order = presidencyPriority(s) // card 1 over deck top 8: bengal, madras, bombay
    expect(order).toEqual(['bengal', 'madras', 'bombay'])
    const g = new Game(s)
    stopAfter(s, g)
    at(s, 'parliament', 'fx', { law: 'law_war_against_france', outcome: 'pass' }, g)
    // 3 pieces: the soloist's officer in Bengal (priority), the soloist's officer in Madras, then a Company regiment (Madras first)
    expect(s.armies.bengal.pieces).toEqual([{ kind: 'officer', owner: c, exhausted: false }])
    expect(s.armies.madras.pieces).toEqual([])
    expect(s.armies.bombay.pieces).toEqual([{ kind: 'officer', owner: c, exhausted: false }, { kind: 'regiment', exhausted: false }])
  })
  it('Board of Control: a Crown PM removes a player from office at the first opportunity (never its own officeholder)', () => {
    for (const [holder, removed] of [['human', true], ['crown', false]] as const) {
      const s = pmState()
      s.company.passedLaws = ['law_board_of_control']
      s.offices.director_of_trade.holder = holder === 'human' ? humanOf(s) : crownSeat(s)
      const g = new Game(s)
      boardOfControl(g)
      s.phase = 'over'
      run(g)
      expect(s.offices.director_of_trade.holder === null, holder).toBe(removed)
      expect(s.crown!.fallbacks.parl_boc).toBeUndefined()
    }
  })
  it('Military Oversight: a Crown PM demotes a non-Crown Commander when a Crown officer is available in that Army and appoints it', () => {
    const s = pmState()
    const c = crownSeat(s)
    const h = humanOf(s)
    s.company.passedLaws = ['law_military_oversight']
    // Bombay: soloist Commander, Crown officer; Madras: soloist Commander, no Crown officer; Bengal: Crown Commander
    s.armies.bombay = { commander: h, pieces: [{ kind: 'officer', owner: c, exhausted: false }] }
    s.armies.madras = { commander: h, pieces: [{ kind: 'officer', owner: h, exhausted: false }] }
    s.armies.bengal = { commander: c, pieces: [{ kind: 'officer', owner: c, exhausted: false }] }
    const g = new Game(s)
    militaryOversight(g)
    run(g)
    // appointing its own officer is nepotism: the other candidate (the demoted soloist) must consent
    expect(s.pending!.kind).toBe('parl_mo_consent')
    expect(s.pending!.player).toBe(h)
    expect(lastDecision(s, 'parl_mo_demote')).toMatchObject({ army: 'bombay' })
    expect(lastDecision(s, 'parl_mo_appoint')).toMatchObject({ who: c })
    Object.assign(s, apply(s, { type: 'parl_mo_consent', player: h, consent: true }).state)
    expect(s.armies.bombay.commander).toBe(c)
    expect(s.armies.madras.commander).toBe(h)
    expect(s.armies.bengal.commander).toBe(c)
    expect(s.armies.bombay.pieces).toEqual([{ kind: 'officer', owner: h, exhausted: false }]) // the demoted Commander is an officer now
    // no such Army: it demotes nobody
    const t = pmState()
    t.company.passedLaws = ['law_military_oversight']
    t.armies.bombay = { commander: humanOf(t), pieces: [{ kind: 'officer', owner: humanOf(t), exhausted: false }] }
    t.armies.madras = { commander: null, pieces: [] }
    t.armies.bengal = { commander: null, pieces: [] }
    const g2 = new Game(t)
    militaryOversight(g2)
    t.phase = 'over'
    run(g2)
    expect(t.armies.bombay.commander).toBe(humanOf(t))
    expect(lastDecision(t, 'parl_mo_demote')).toMatchObject({ army: null })
  })
  it('nepotism: the Crown never consents (Military Oversight appointment by a human PM of their own officer)', () => {
    const s = pmState()
    const c = crownSeat(s)
    const h = humanOf(s)
    s.parliament.pm = h
    s.company.passedLaws = ['law_military_oversight']
    s.armies.bombay = { commander: c, pieces: [{ kind: 'officer', owner: h, exhausted: false }, { kind: 'officer', owner: c, exhausted: false }] }
    s.armies.madras = { commander: null, pieces: [] }
    s.armies.bengal = { commander: null, pieces: [] }
    const g = new Game(s)
    militaryOversight(g)
    expect(s.pending!.kind).toBe('parl_mo_demote')
    expect(s.pending!.player).toBe(h)
    let s1 = apply(s, { type: 'parl_mo_demote', player: h, army: 'bombay' }).state
    // appoint candidates: the demoted Crown officer + the soloist's... the PM chooses own officer: nepotism needs the Crown's consent
    expect(s1.pending!.kind).toBe('parl_mo_appoint')
    s1 = apply(s1, { type: 'parl_mo_appoint', player: h, who: h }).state
    expect(lastDecision(s1, 'parl_mo_consent')).toMatchObject({ consent: false })
    expect(s1.armies.bombay.commander).not.toBe(h)
  })
  it('Tax Collectors: the Crown never adds a window tax ("may"), never consents to the Prime Minister\'s tax collector request', () => {
    const s = pmState()
    s.enterprises.ent_tax_collectors!.owner = crownSeat(s)
    s.parliament.current = { lawId: 'law_tenure_limits', policyIndex: 12, support: 0, votes: {} }
    const g = new Game(s)
    s.phase = 'over'
    g.pend('parl_taxcoll', crownSeat(s), 'x', { policyIndex: 12 })
    run(g)
    expect(lastDecision(s, 'parl_taxcoll')).toMatchObject({ add: false })
    const t = pmState()
    t.enterprises.ent_tax_collectors!.owner = humanOf(t)
    const g2 = new Game(t)
    t.phase = 'over'
    g2.pend('parl_taxcoll_consent', crownSeat(t), 'x', {})
    run(g2)
    expect(lastDecision(t, 'parl_taxcoll_consent')).toMatchObject({ consent: false })
  })
})

describe('Events in India: the Crown as Commander defends (p14)', () => {
  /** 1758: Bengal is Company-controlled, Maratha sovereign; the Crown is the Commander of the Army of Bengal */
  const defendState = (players = 2) => {
    const s = crownGame({ scenario: '1758', players })
    const c = crownSeat(s)
    const h = humanOf(s)
    s.pending = null
    s.phase = 'events'
    s.step = 'start'
    s.ctx = {}
    s.ext.events = { forcedFace: 4, forcedEvents: 1 }
    s.events.stack = ['maratha_crisis', 'punjab_crisis', 'delhi_crisis']
    s.events.discard = []
    s.regions.bengal.unrest = 0 // strength 2 + 3 = 5 < 6 ready strength: several ways to defend
    s.elephant = { region: 'maratha', facing: 'bengal' }
    s.armies.bengal = {
      commander: c,
      pieces: [
        { kind: 'officer', owner: c, exhausted: false },
        { kind: 'officer', owner: h, exhausted: false },
        { kind: 'regiment', exhausted: false },
        { kind: 'regiment', exhausted: false },
        { kind: 'alliance', id: 'jagat_seths', exhausted: false },
      ],
    }
    s.players[c]!.trophies = 3
    const g = new Game(s)
    g.goto = (phase) => {
      s.ext.next = phase
      s.phase = 'over'
    }
    run(g)
    return s
  }
  it('solo: the soloist chooses which pieces the Crown exhausts (a free choice among every legal selection)', () => {
    const s = defendState()
    expect(s.pending!.kind).toBe('crown_choose')
    expect(s.pending!.player).toBe(humanOf(s))
    const cands = (s.pending!.data as { candidates: Action[] }).candidates
    expect(cands.length).toBeGreaterThan(1)
    expect(cands.every((a) => a.type === 'events_defend' && a.player === crownSeat(s))).toBe(true)
    const opts = legalActions(s)
    expect(opts).toHaveLength(cands.length)
    for (const o of opts.slice(0, 4)) {
      const r = apply(s, o).state
      expect(r.regions.bengal.controlled).toBe(true)
      expect(r.players[crownSeat(s)]!.trophies).toBe(4)
      expect(r.crown!.fallbacks.events_defend).toBeUndefined()
    }
  })
  it('two-player: the Player Button holder chooses and then passes the Button', () => {
    const s = defendState(3)
    expect(s.pending!.kind).toBe('crown_choose')
    const holder = s.crown!.button!
    expect(s.pending!.player).toBe(holder)
    const r = apply(s, legalActions(s)[0]!).state
    expect(r.crown!.button).toBe(s.crown!.humans.find((x) => x !== holder))
  })
})

describe('Cards (p2, p16): the Crown never plays optional cards and never consents', () => {
  it('Man on the Inside: the Crown holding it never cancels a card the soloist plays', () => {
    const s = crownGame()
    const c = crownSeat(s)
    const h = humanOf(s)
    for (const id of ['bm_prime_ministers_ear', 'bm_man_on_the_inside']) {
      s.prestigeDeck = s.prestigeDeck.filter((x) => x !== id)
      s.londonDisplay = s.londonDisplay.filter((x) => x !== id)
    }
    s.players[h]!.blackmail.push({ id: 'bm_prime_ministers_ear', faceUp: false })
    s.players[c]!.blackmail.push({ id: 'bm_man_on_the_inside', faceUp: false })
    s.phase = 'london'
    s.step = 'start'
    s.pending = null
    const power = [...s.power.tokens]
    const r = apply(s, { type: 'play_blackmail', player: h, id: 'bm_prime_ministers_ear', index: 0 }).state
    expect(lastDecision(r, 'cards_cancel_offer')).toMatchObject({ type: 'cancel_blackmail', cancel: false })
    expect(r.power.tokens).not.toEqual(power) // the card took effect
    expect(r.players[c]!.blackmail).toEqual([{ id: 'bm_man_on_the_inside', faceUp: false }]) // still facedown
    expect(r.crown!.fallbacks.cards_cancel_offer).toBeUndefined()
  })
  it('Company Fraud at the start of Revenue: the Crown passes', () => {
    const s = crownGame()
    const c = crownSeat(s)
    s.pending = null
    s.players[c]!.blackmail.push({ id: 'bm_company_fraud', faceUp: false })
    s.offices.chairman.holder = c
    s.chairman = c
    s.phase = 'over'
    const g = new Game(s)
    cardsRevenueWindow(g)
    expect(s.pending!.kind).toBe('cards_fraud_offer')
    run(g)
    expect(lastDecision(s, 'cards_fraud_offer')).toMatchObject({ type: 'pass_fraud' })
    expect(s.players[c]!.blackmail).toEqual([{ id: 'bm_company_fraud', faceUp: false }])
  })
  it('the remaining card decisions have registered policies: reroll offers pass, scandals are kept, forced trades finish, promise choices pick', () => {
    const s = crownGame()
    const c = crownSeat(s)
    const ctx = (kind: string, options: Action[]) => ({ g: new Game(s), s, pending: { id: 1, kind, player: c, prompt: '', data: {} }, options, seat: c, mods: {} })
    const call = (kind: string, options: Action[]) => CROWN_POLICY[kind]!(ctx(kind, options)) as Action
    expect(call('cards_reroll_offer', [{ type: 'play_reroll', player: c }, { type: 'pass_reroll', player: c }]).type).toBe('pass_reroll')
    expect(call('cards_scandal_take', [{ type: 'play_scandal', player: c, office: 'chairman' }, { type: 'keep_card', player: c }]).type).toBe('keep_card')
    expect(call('cards_force_trade', [{ type: 'force_discard', player: c, item: 'share', immature: false }]).type).toBe('force_discard')
    expect(call('cards_force_trade', [{ type: 'force_trade_done', player: c }]).type).toBe('force_trade_done')
    expect(call('cards_promise_choose', [{ type: 'x', player: c, i: 1 }, { type: 'x', player: c, i: 2 }])).toMatchObject({ i: 1 })
    for (const k of ['cards_cancel_offer', 'cards_reroll_offer', 'cards_fraud_offer', 'cards_scandal_take', 'cards_force_trade', 'cards_promise_choose']) expect(CROWN_POLICY[k], k).toBeTypeOf('function')
  })
})

describe('Game End (p15)', () => {
  const finalState = (scenario: GameConfig['scenario'], turn: number, players = 2): { s: GameState; g: Game } => {
    const s = crownGame({ scenario, players })
    s.turn = turn
    s.companyFailed = true
    return { s, g: new Game(s) }
  }
  it('[SOLO] Company failure: the soloist adjusts their own VP by the table (1710 / 1758 / 1813 / long 1710 by game turn)', () => {
    // oracle: crown_p15.png (blacked-out cells = turns that do not exist in that scenario: no adjustment)
    const table: Record<string, (number | null)[]> = {
      '1710': [-5, -4, -3, -2, -1, 0, 0, 0],
      '1758': [null, null, -5, -4, -3, -2, -1, null],
      '1813': [null, null, null, null, -4, -3, -2, -1],
    }
    for (const [scenario, row] of Object.entries(table)) {
      for (let turn = 1; turn <= 8; turn++) {
        const { s, g } = finalState(scenario as GameConfig['scenario'], turn)
        const h = humanOf(s)
        const crown = crownSeat(s)
        const [vh, vc] = [s.players[h]!.vp, s.players[crown]!.vp]
        const adj = soloFailureAdjust(g)
        expect(adj, `${scenario} turn ${turn}`).toBe(row[turn - 1] ?? 0)
        expect(s.players[h]!.vp).toBe(vh + (row[turn - 1] ?? 0))
        expect(s.players[crown]!.vp).toBe(vc) // the Crown's VP never change
        expect(soloFailurePenalty(scenario as '1710' | '1758' | '1813', turn)).toBe(row[turn - 1] ?? null)
      }
    }
    for (let turn = 1; turn <= 8; turn++) expect(soloFailureAdjust(finalState('long_1710', turn).g)).toBe(table['1710']![turn - 1])
  })
  it('no adjustment when the Company did not fail, and none in a two-player game', () => {
    const a = finalState('1710', 1)
    a.s.companyFailed = false
    expect(soloFailureAdjust(a.g)).toBe(0)
    const b = finalState('1710', 1, 3)
    expect(soloFailureAdjust(b.g)).toBe(0)
  })
  it('Final Scoring of a failed solo game applies the adjustment before ranking', () => {
    const run2 = (turn: number): GameState => {
      const s = crownGame()
      s.pending = null
      s.turn = turn
      s.companyFailed = true
      s.players.forEach((p) => (p.vp = 10))
      s.phase = 'final'
      s.step = 'rank'
      s.ctx = {}
      run(new Game(s))
      return s
    }
    const s = run2(1)
    expect(s.players[humanOf(s)]!.vp).toBe(5)
    expect(s.players[crownSeat(s)]!.vp).toBe(10)
    expect(s.winner).toEqual([crownSeat(s)])
    expect(logOf(s)).toContain('adjusts their victory points by -5')
    expect(run2(6).players[0]!.vp).toBe(10) // 1710 turn 6: no adjustment
  })
  it('[SOLO] only first place scores the Power Award; two-player keeps first and second place', () => {
    const mk = (players: number): GameState => {
      const s = crownGame({ players })
      for (const p of s.players) {
        clearEnterprises(s, p.id)
        p.lawTokens = 0
        p.trophies = 0
        p.blackmail = []
        p.spouses = []
      }
      s.court = []
      s.chairmanShare = false
      s.chairman = null
      s.parliament.pm = -1 as number
      return s
    }
    const solo = mk(2)
    solo.players[0]!.lawTokens = 3
    solo.players[1]!.lawTokens = 1
    expect([...powerAward(solo, 5)]).toEqual([[0, 5]]) // first place only (£5 VP award for a 5-turn game); the Crown's second place is dropped
    const two = mk(3)
    two.players[0]!.lawTokens = 3
    two.players[1]!.lawTokens = 1
    expect([...powerAward(two, 5)].sort()).toEqual([[0, 5], [1, 2]])
    // the Crown can win the award too
    const crownFirst = mk(2)
    crownFirst.players[1]!.lawTokens = 4
    crownFirst.players[0]!.lawTokens = 2
    expect([...powerAward(crownFirst, 5)]).toEqual([[1, 5]])
    // a tie for first place is still shared (second-place VP each): nobody is ranked second behind it
    const tie = mk(2)
    tie.players[0]!.lawTokens = 2
    tie.players[1]!.lawTokens = 2
    expect([...powerAward(tie, 5)].sort()).toEqual([[0, 2], [1, 2]])
  })
})

describe('Revenue: firm dividends and emergency investments (p14)', () => {
  const firmState = (shares: number[], india = 12, london = 10, cubes = { crown: 6, human: 6 }): GameState => {
    const s = crownGame()
    const h = humanOf(s)
    const c = crownSeat(s)
    s.pending = null
    s.crown!.cubes = { crown: cubes.crown, humans: { [h]: cubes.human } }
    s.players[h]!.firm = { manager: h, shares: shares.map((x) => (x === 1 ? c : h)), valueIndex: 0, london, india, dividend: null, strategy: { kind: 'sail', zone: 'E', bid: 0 }, tradeInitiative: null }
    s.company.standing = 4
    s.company.debt = 0
    s.company.balance = 20
    return s
  }
  const toRevenue = (s: GameState): GameState => {
    s.phase = 'revenue'
    s.step = 'start'
    s.ctx = {}
    const g = new Game(s)
    stopAfter(s, g)
    run(g)
    return s
  }
  it('+X cubes (X = Crown firm shares, max 3) when the manager pays the Crown share dividends equal to or more than any other player in the firm', () => {
    // manager 1 share, Crown 1 share: equal -> +1
    let s = toRevenue(firmState([0, 1]))
    expect(s.pending!.kind).toBe('firms_dividend')
    let r = apply(s, { type: 'dividend', player: 0, manager: 0, count: 1, forgo: {} }).state
    expect(cubesOf(r, 0)).toBe(7)
    expect(r.crown!.cubes.crown).toBe(5)
    expect(totalCubes(r)).toBe(12)
    expect(logOf(r)).toContain('paid the Crown firm share dividends')
    // no dividend paid: nothing
    r = apply(s, { type: 'dividend', player: 0, manager: 0, count: 0, forgo: {} }).state
    expect(cubesOf(r, 0)).toBe(6)
    // the manager has two shares, the Crown one: the Crown gets less than the manager: nothing
    s = toRevenue(firmState([0, 0, 1]))
    r = apply(s, { type: 'dividend', player: 0, manager: 0, count: 1, forgo: {} }).state
    expect(cubesOf(r, 0)).toBe(6)
    // the Crown holds 2 shares, the manager 1: +2
    s = toRevenue(firmState([0, 1, 1]))
    r = apply(s, { type: 'dividend', player: 0, manager: 0, count: 2, forgo: {} }).state
    expect(cubesOf(r, 0)).toBe(8)
  })
  it('X is capped at 3 Crown shares; a +N favor gains only what the Crown holds; the manager dividend is not counted', () => {
    const s = firmState([0, 1, 1, 1, 1])
    const g = new Game(s)
    expect(crownFirmDividendReward(g, s.players[0]!.firm!, 1)).toBe(3)
    expect(cubesOf(s, 0)).toBe(9)
    const t = firmState([0, 1, 1], 12, 10, { crown: 1, human: 11 }) // the Crown holds a single cube: gains 1 of the 2
    expect(crownFirmDividendReward(new Game(t), t.players[0]!.firm!, 1)).toBe(1)
    expect(cubesOf(t, 0)).toBe(12)
    // the manager's own manager dividend is not a share dividend: a lone manager share vs 2 Crown shares still counts shares only
    const u = firmState([0, 1, 1])
    expect(crownFirmDividendReward(new Game(u), u.players[0]!.firm!, 3)).toBe(2)
  })
  it('forgone payments are taken into account', () => {
    const s = firmState([0, 0, 1])
    const f = s.players[0]!.firm!
    // 2 dividends: manager shares pay 4, the Crown 2; the manager forgoes 2 -> equal
    expect(crownFirmDividendReward(new Game(s), f, 2, { '0': 2 })).toBe(1)
    const t = firmState([0, 0, 1])
    expect(crownFirmDividendReward(new Game(t), t.players[0]!.firm!, 2, { '0': 1 })).toBe(0)
    const u = firmState([0, 0, 1])
    expect(crownFirmDividendReward(new Game(u), u.players[0]!.firm!, 2, { '0': 2, '1': 2 })).toBe(0) // the Crown forwent everything
  })
  it('no reward in a game without Crown shares, for a Crown-managed firm, or when the Crown holds no cube', () => {
    const s = firmState([0, 0])
    expect(crownFirmDividendReward(new Game(s), s.players[0]!.firm!, 1)).toBe(0)
    const t = firmState([0, 1], 12, 10, { crown: 0, human: 12 })
    expect(crownFirmDividendReward(new Game(t), t.players[0]!.firm!, 1)).toBe(0)
  })

  // emergency investment: the firm cannot pay its expenses (London 0, India 0)
  const emergency = (cubes = 6, shares = [0]): GameState => {
    const s = firmState(shares, 0, 0, { crown: 12 - cubes, human: cubes })
    s.court = [crownSeat(s), crownSeat(s)] // two mature Company shares for the Crown (funding by shares)
    s.immatureShares = []
    s.company.standing = 4
    return toRevenue(s)
  }
  const propose = (s: GameState, via: 'share' | 'workshop' = 'share'): GameState =>
    apply(s, { type: 'emergency_invest', player: 0, manager: 0, investor: crownSeat(s), via, ...(via === 'workshop' ? { workshop: wsIds(s).find((id) => s.enterprises[id]!.owner === crownSeat(s)) } : {}) }).state
  it('the Crown will not invest in a firm seeking emergency investment', () => {
    const s = emergency(0) // no cubes: no favor window
    expect(s.pending!.kind).toBe('firms_emergency')
    const r = propose(s)
    expect(lastDecision(r, 'firms_consent')).toMatchObject({ type: 'refuse' })
    expect(r.players[0]!.firm!.shares).toEqual([0]) // no new share
    expect(r.pending!.kind).toBe('firms_emergency') // the manager must find another way
  })
  it('favor -4: the Crown invests in your firm with a Company share (unless weak), regardless of anything else', () => {
    const s = emergency(6)
    const r0 = propose(s)
    expect(r0.pending!.kind).toBe('crown_favor') // the window opens right before the Crown decides
    const offers = legalActions(r0).filter((a) => a.type === 'crown_favor')
    expect(offers).toEqual([{ type: 'crown_favor', player: 0, favor: 'rev_emergency_invest' }])
    const r1 = apply(r0, offers[0]!).state
    expect(cubesOf(r1, 0)).toBe(2)
    expect(totalCubes(r1)).toBe(12)
    expect(lastDecision(r1, 'firms_consent')).toMatchObject({ type: 'consent' })
    expect(r1.players[0]!.firm!.shares.sort()).toEqual([0, crownSeat(r1)])
    expect(r1.court.filter((x) => x === crownSeat(r1))).toHaveLength(1) // the Crown returned a share to its supply
  })
  it('favor -4 is not offered when the Crown would hold more firm shares than the manager, when the proposal uses the wrong funding, or without 4 cubes', () => {
    // the manager has one share, the Crown already one: the Crown would have 2 > 1
    expect(legalActions(propose(emergency(6, [0, 1]))).filter((a) => a.favor === 'rev_emergency_invest')).toEqual([])
    // the Company is weak (Standing on a lined space): shares cannot fund an investment -> workshops; a share-funded proposal gets no favor
    const w = emergency(6)
    expect(crownEmergencyVia(w)).toBe('share')
    w.company.standing = 3 // lined = weak
    expect(crownEmergencyVia(w)).toBe('workshop')
    // only 3 cubes: not affordable
    expect(emergency(3).pending!.kind).toBe('firms_emergency')
    const r3 = propose(emergency(3))
    expect(legalActions(r3).filter((a) => a.favor === 'rev_emergency_invest')).toEqual([])
    expect(lastDecision(r3, 'firms_consent')).toMatchObject({ type: 'refuse' })
  })
  it('weak Company: the Crown invests with a workshop instead (the proposal must say so)', () => {
    const s = firmState([0], 0, 0, { crown: 6, human: 6 })
    const c = crownSeat(s)
    s.court = [c, c]
    clearEnterprises(s, c)
    give(s, 'workshop', c, 1)
    s.company.standing = 3 // lined = weak
    const t = toRevenue(s)
    expect(() => propose(t, 'share')).toThrow() // weak Company shares cannot be used
    const r0 = propose(t, 'workshop')
    const offers = legalActions(r0).filter((a) => a.type === 'crown_favor')
    expect(offers.map((a) => a.favor)).toEqual(['rev_emergency_invest'])
    const r1 = apply(r0, offers[0]!).state
    expect(r1.players[0]!.firm!.shares.sort()).toEqual([0, c])
    expect(Object.values(r1.enterprises).filter((e) => e.kind === 'workshop' && e.owner === c && e.invested)).toHaveLength(1)
    expect(r1.court.filter((x) => x === c)).toHaveLength(2) // no Company share was used
  })
})

describe('coverage: every Crown decision of pages 14-16 has a policy and never falls back', () => {
  const MINE = (k: string): boolean => /^(parl_|cards_)/.test(k) || ['econ_dividends', 'econ_royal_protection', 'econ_upkeep', 'events_defend'].includes(k)
  it('all parl_* / cards_* / econ_* / events_defend kinds registered by any phase module have a Crown policy', () => {
    const kinds = [...new Set(MODULES.flatMap((m) => Object.keys(m.handlers)))].filter(MINE)
    expect(kinds.length).toBeGreaterThan(25)
    const pre = (k: string): boolean => (CROWN_PRE_POLICY[k]?.length ?? 0) > 0
    for (const k of kinds) expect(CROWN_POLICY[k] !== undefined || pre(k), `policy for ${k}`).toBe(true)
  })
  it('random-play solo and two-player games finish; no decision of this area used the generic fallback', () => {
    let seen = 0
    for (let gi = 0; gi < 14; gi++) {
      const players = 2 + (gi % 2)
      const scenario = (['1710', '1758', '1813', 'long_1710'] as const)[gi % 4]!
      let rs = (gi + 1) * 2654435761
      const rnd = () => ((rs = (Math.imul(rs, 1664525) + 1013904223) >>> 0) / 4294967296)
      let s = newGame({ scenario, players, seed: 100 + gi, crown: true, difficulty: (['easy', 'normal', 'hard', 'expert'] as const)[gi % 4] })
      let steps = 0
      while (s.phase !== 'over' && steps++ < 20000) {
        const opts = legalActions(s)
        expect(opts.length).toBeGreaterThan(0)
        s = apply(s, opts[Math.floor(rnd() * opts.length)]!).state
        if (steps % 400 === 0) expect(inv(s)).toEqual([])
      }
      expect(s.phase).toBe('over')
      for (const [k, n] of Object.entries(s.crown!.fallbacks)) if (MINE(k)) expect.soft(n, `fallback for ${k}`).toBe(0)
      seen += Object.keys(s.crown!.fallbacks).length
    }
    expect(seen).toBeGreaterThanOrEqual(0)
  })
})
