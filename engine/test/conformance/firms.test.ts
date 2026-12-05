// Sentence-level conformance audit of the Deregulation / Firms slice (rules p37-42). Checklist ids (D1, T1, ...) refer to
// engine/NOTES/conformance_firms.md.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { apply, legalActions, legalSideActions, newGame } from '../../src/engine.js'
import { Game } from '../../src/game.js'
import { checkInvariants } from '../../src/invariants.js'
import { supply } from '../../src/mech/basic.js'
import { enterpriseVotes, powerOf } from '../../src/mech/scoring.js'
import { SCENARIOS } from '../../src/data/index.js'
import { firmRevenueOrder } from '../../src/phases/firms_revenue.js'
import { specialRetirementCap } from '../../src/phases/firms_final.js'
import { VALUE_HALVES, firmExpenses } from '../../src/phases/firms_core.js'
import { applyDeregulation } from '../../src/phases/laws.js'
import { resolveStorms, stormZoneOf } from '../../src/phases/events_core.js'
import { pext } from '../../src/ops/pres_common.js'
import { ORDER_LINKS } from '../../src/data/index.js'
import { fillFirm } from '../../src/ops/trade.js'
import type { Action, FirmState, GameState, SeaZone } from '../../src/types.js'
import { stateAt, vacateAll } from '../helpers.js'

type A = { type: string; player?: number; [k: string]: any }
const mkFirm = (m: number, shares: number[], o: Partial<FirmState> = {}): FirmState => ({
  manager: m, shares, valueIndex: 0, london: 0, india: 0, dividend: null, strategy: null, tradeInitiative: null, ...o,
})
const act = (s: GameState, a: A): GameState => apply(s, a as Action).state
const pass = (s: GameState): GameState => act(s, { type: 'pass', player: s.pending!.player! })
const give = (s: GameState, p: number, n: number) => { for (let i = 0; i < n; i++) s.court.push(p) }
const yards = (s: GameState) => Object.values(s.enterprises).filter((e) => e.kind === 'shipyard')
const putShip = (s: GameState, i: number, owner: number | null, loc: string, fatigued = false) => {
  const y = yards(s)[i]!
  y.owner = owner
  s.ships[y.ship!]!.location = loc as any
  s.ships[y.ship!]!.fatigued = fatigued
  return y
}
function dice(seq: number[], rest = 4) {
  const q = [...seq]
  vi.spyOn(Game.prototype, 'd6').mockImplementation(() => (q.length ? q.shift()! : rest))
}
afterEach(() => vi.restoreAllMocks())

/** Firms phase start, 4 players, every firm cleared, PM = 0, healthy Company. */
function firmsPhase(mut: (s: GameState) => void = () => {}): GameState {
  return stateAt({ scenario: '1813', players: 4 }, 'firms', 'start', (s) => {
    for (const p of s.players) p.firm = null
    s.court = []
    s.chairmanShare = false
    s.company.deregulated = true
    s.company.standing = 6
    s.company.debt = 0
    s.parliament.pm = 0
    s.immatureShares = []
    for (const e of Object.values(s.enterprises)) if (e.kind === 'workshop') { e.owner = null; e.invested = false }
    mut(s)
  })
}
/** Revenue start (turn 3) with firms set by `mut`; all players' cash 0. */
function revenue(mut: (s: GameState) => void = () => {}): GameState {
  return stateAt({ scenario: '1813', players: 4 }, 'revenue', 'start', (s) => {
    for (const p of s.players) { p.firm = null; p.cash = 0 }
    s.company.deregulated = true
    s.turn = 3
    s.parliament.pm = 0
    for (const sh of Object.values(s.ships)) sh.location = 'yard'
    mut(s)
  })
}
/** London Season start with firms preset. */
function london(mut: (s: GameState) => void): GameState {
  return stateAt({ scenario: '1813', players: 4 }, 'london', 'start', (s) => {
    s.turn = 2
    vacateAll(s)
    s.formerChairman = 0
    for (const p of s.players) p.firm = null
    s.pensioners = []
    s.company.deregulated = true
    mut(s)
  })
}
const IDX = { bombay: 4, madras: 5, bengal: 6 } as const
function op(pres: keyof typeof IDX, mut: (s: GameState) => void = () => {}): GameState {
  return stateAt({}, 'operation', 'run', (s) => {
    s.ctx = { idx: IDX[pres], sub: {} }
    for (const o of Object.values(s.orders)) { o.closed = false; o.filled = false; o.writer = null }
    s.company.deregulated = true
    mut(s)
  })
}
const opAct = (s: GameState, a: A): GameState => apply(s, { ...a, player: s.pending!.player! } as Action).state

// ────────────────────────────────────────────── Deregulation ──────────────────────────────────────────────
describe('Deregulation (p37)', () => {
  it('D1: the 1813 scenario starts deregulated; 1710/1758 do not', () => {
    expect(SCENARIOS['1813'].deregulated).toBe(true)
    expect(SCENARIOS['1710'].deregulated).toBe(false)
    expect(SCENARIOS['1758'].deregulated).toBe(false)
  })
  it('D2: a deregulation vote (special session) switches firms on', () => {
    const s = stateAt({ scenario: '1710' }, 'london', 'start', () => {})
    const g = new Game(structuredClone(s))
    expect(g.s.company.deregulated).toBe(false)
    applyDeregulation(g)
    expect(g.s.company.deregulated).toBe(true)
  })
  it('D3: Family is followed by Firms (when deregulated) and then Hiring; without deregulation Firms is skipped', () => {
    const on = stateAt({ scenario: '1813' }, 'firms', 'start', (s) => { s.company.deregulated = true; give(s, 0, 1); s.company.standing = 6; s.company.debt = 0 })
    expect(on.phase).toBe('firms')
    const off = stateAt({ scenario: '1710' }, 'firms', 'start', (s) => { s.company.deregulated = false })
    expect(off.phase).not.toBe('firms')
    expect(off.pending?.kind ?? '').not.toMatch(/^firms_/)
  })
})

// ────────────────────────────────────────────── Treasuries ──────────────────────────────────────────────
describe('The Two Firm Treasuries (p37)', () => {
  it('T1: forming adds £5 to the LONDON treasury (India empty)', () => {
    let s = firmsPhase((s) => give(s, 0, 1))
    s = act(s, { type: 'form_firm', player: 0, via: 'share' })
    expect(s.players[0]!.firm).toMatchObject({ london: 5, india: 0 })
  })
  it('T2: investment cash goes to the London treasury', () => {
    let s = firmsPhase((s) => { give(s, 1, 1); s.players[0]!.firm = mkFirm(0, [0], { london: 2, india: 7 }) })
    s = pass(s)
    s = act(s, { type: 'invest', player: 1, firm: 0, via: 'share' })
    s = act(s, { type: 'consent', player: 0 })
    expect(s.players[0]!.firm).toMatchObject({ london: 7, india: 7 })
  })
  it('T3: no action moves cash between a family treasury and a firm treasury', () => {
    const s = firmsPhase((s) => { s.players[0]!.firm = mkFirm(0, [0], { london: 5 }); s.players[0]!.cash = 9 })
    for (const a of legalSideActions(s)) {
      if (a.type === 'xfer_cash') expect(Object.keys(a).sort()).toEqual(['amount', 'from', 'player', 'to', 'type'].sort())
    }
    expect(() => act(s, { type: 'xfer_cash', player: 0, from: 0, to: 'firm:0', amount: 3 })).toThrow()
    expect(s.players[0]!.firm!.london).toBe(5)
  })
  it('T4: India treasury pays expenses and dividends; the remainder is moved to London', () => {
    let s = revenue((s) => {
      putShip(s, 0, 0, 'firm:0'); putShip(s, 1, 0, 'firm:0')
      s.players[0]!.firm = mkFirm(0, [0, 1, 2], { valueIndex: 4, london: 4, india: 16, strategy: { kind: 'sail', zone: 'S', bid: 4 }, tradeInitiative: -1 })
    })
    // printed example p42: expenses £7 leave £13 in the India treasury (London £4 is paid first), £12 of dividends leave £1 -> London
    expect(s.pending).toMatchObject({ kind: 'firms_dividend', player: 0 })
    expect(s.players[0]!.firm).toMatchObject({ london: 0, india: 13 })
    s = act(s, { type: 'dividend', player: 0, count: 3, forgo: {} })
    expect(s.players[0]!.firm).toMatchObject({ london: 1, india: 0, dividend: 12 })
  })
})

// ────────────────────────────────────────────── Dissolution & expenses ──────────────────────────────────────────────
describe('Dissolution (p37 / p41)', () => {
  it('X1: voluntary dissolution needs the consent of ALL shareholders', () => {
    let s = firmsPhase((s) => { s.players[0]!.firm = mkFirm(0, [0, 1, 2]) })
    s = act(s, { type: 'dissolve', player: 0, firm: 0 })
    expect(s.pending).toMatchObject({ kind: 'firms_consent' })
    s = act(s, { type: 'consent', player: s.pending!.player! })
    expect(s.players[0]!.firm).not.toBeNull()
    s = act(s, { type: 'refuse', player: s.pending!.player! })
    expect(s.players[0]!.firm).not.toBeNull()
    expect(s.debtorsPrison).toEqual([])
  })
  it('X2: only a shareholder can propose dissolution', () => {
    const s = firmsPhase((s) => { s.players[1]!.firm = mkFirm(1, [1]) })
    expect(() => act(s, { type: 'dissolve', player: 0, firm: 1 })).toThrow()
  })
  it('X3: dissolution: every share to Debtor\'s Prison, ships to their yards, charter flipped back, cash gone, workshops stay invested', () => {
    let s = firmsPhase((s) => {
      s.players[0]!.firm = mkFirm(0, [0, 1, 1], { london: 9, india: 4 })
      putShip(s, 0, 0, 'firm:0', true)
      s.enterprises['ws:1']!.owner = 1
      s.enterprises['ws:1']!.invested = true
    })
    s = act(s, { type: 'dissolve', player: 0, firm: 0 })
    s = act(s, { type: 'consent', player: s.pending!.player! }) // player 1 holds both other shares: one consent covers him
    expect(s.players[0]!.firm).toBeNull()
    expect([...s.debtorsPrison].sort()).toEqual([0, 1, 1])
    expect(yards(s)[0]!.ship && s.ships[yards(s)[0]!.ship!]!.location).toBe('yard')
    expect(s.enterprises['ws:1']!.invested).toBe(true)
    expect(checkInvariants(s)).toEqual([])
  })
})

// ────────────────────────────────────────────── Special retirement ──────────────────────────────────────────────
describe('Special Retirement (p37)', () => {
  const rich = (s: GameState) => { for (const p of s.players) p.cash = 30 }
  const pendingRetire = (s: GameState) => s.pending?.kind === 'firms_special_retire'
  it('S1: every player with >= 1 firm share (not only managers) may take one; players without a share may not', () => {
    const s = london((s) => { rich(s); s.players[0]!.firm = mkFirm(0, [0, 1], { dividend: 6 }) })
    const seen: number[] = []
    let t = s
    while (pendingRetire(t)) { seen.push(t.pending!.player!); t = act(t, { type: 'skip_special_retirement', player: t.pending!.player! }) }
    expect(seen.sort()).toEqual([0, 1])
  })
  it('S2/S10: uses a piece from the SUPPLY (not a pensioner); pays cash, puts the piece on the prize and scores its VP', () => {
    let s = london((s) => { rich(s); s.pensioners = []; s.players[0]!.firm = mkFirm(0, [0], { dividend: 6 }) })
    expect(s.pending).toMatchObject({ kind: 'firms_special_retire', player: 0 })
    const sup = supply(s, 0), cash = s.players[0]!.cash, vp = s.players[0]!.vp
    s = act(s, { type: 'special_retire', player: 0, prize: 1, useDiscounts: false }) // prize index 1: £4, 2 VP
    expect(supply(s, 0)).toBe(sup - 1)
    expect(s.players[0]!.cash).toBe(cash - 4)
    expect(s.players[0]!.vp).toBe(vp + 2)
    expect(s.prizes[1]).toContain(0)
    expect(checkInvariants(s)).toEqual([])
  })
  it('S3: total spent may not exceed the highest dividend paid by a firm in which the player holds a share', () => {
    const s = london((s) => { rich(s); s.players[0]!.firm = mkFirm(0, [0], { dividend: 7 }) })
    expect(() => act(s, { type: 'special_retire', player: 0, prize: 2, useDiscounts: false })).toThrow() // £8 > 7
    const ok = act(s, { type: 'special_retire', player: 0, prize: 1, useDiscounts: false })
    expect(ok.prizes[1]).toContain(0)
    const eight = london((s) => { rich(s); s.players[0]!.firm = mkFirm(0, [0], { dividend: 8 }) })
    expect(act(eight, { type: 'special_retire', player: 0, prize: 2, useDiscounts: false }).prizes[2]).toContain(0)
    for (const a of legalActions(s).filter((x) => x.type === 'special_retire')) expect(a.prize).toBeLessThanOrEqual(1)
  })
  it('S4: only ONE special retirement per player even with several firms; the cap is the best dividend', () => {
    let s = london((s) => {
      rich(s)
      s.players[1]!.firm = mkFirm(1, [1, 2], { dividend: 3 })
      s.players[3]!.firm = mkFirm(3, [3, 2], { dividend: 9 })
    })
    expect(specialRetirementCap(s, 2)).toBe(9)
    while (s.pending?.player !== 2 || !pendingRetire(s)) { expect(pendingRetire(s)).toBe(true); s = act(s, { type: 'skip_special_retirement', player: s.pending!.player! }) }
    s = act(s, { type: 'special_retire', player: 2, prize: 2, useDiscounts: false })
    // no second chance for player 2
    let again = 0
    while (pendingRetire(s)) { if (s.pending!.player === 2) again++; s = act(s, { type: 'skip_special_retirement', player: s.pending!.player! }) }
    expect(again).toBe(0)
    expect(s.prizes[2]!.filter((x) => x === 2)).toHaveLength(1)
  })
  it('S5: spouse discounts let the player retire on a prize costing more than the dividend (p42 example: £12 cap, £14 prize)', () => {
    let s = london((s) => {
      rich(s)
      s.players[0]!.firm = mkFirm(0, [0], { dividend: 12 })
      s.players[0]!.spouses = ['spouse_mr_rochester'] // discount 2
    })
    expect(() => act(s, { type: 'special_retire', player: 0, prize: 3, useDiscounts: false })).toThrow() // £14 > 12
    const cash = s.players[0]!.cash
    s = act(s, { type: 'special_retire', player: 0, prize: 3, useDiscounts: true })
    expect(s.players[0]!.cash).toBe(cash - 12)
    expect(s.prizes[3]).toContain(0)
  })
  it('S6: a disreputable firm (dividend cube unplaced or on 0) permits no special retirement', () => {
    for (const d of [null, 0]) {
      const s = london((s) => { rich(s); s.players[0]!.firm = mkFirm(0, [0, 1], { dividend: d }) })
      expect(pendingRetire(s)).toBe(false)
      expect(specialRetirementCap(s, 0)).toBe(0)
    }
  })
  it('S7: takes place after the normal retirements and before the prestige cards; counts for prestige order (spent)', () => {
    let s = london((s) => {
      rich(s)
      s.pensioners = [1]
      s.players[0]!.firm = mkFirm(0, [0], { dividend: 6 })
    })
    // normal retirement first (player 1's pensioner)
    expect(s.pending).toMatchObject({ kind: 'london_retire', player: 1 })
    s = act(s, { type: 'skip_retirement', player: 1 })
    expect(s.pending).toMatchObject({ kind: 'firms_special_retire', player: 0 })
    s = act(s, { type: 'special_retire', player: 0, prize: 1, useDiscounts: false })
    expect(s.pending).toMatchObject({ kind: 'london_prestige', player: 0 }) // spent £4: first to pick a card
  })
  it('S8: not possible without a piece in the supply', () => {
    const s = london((s) => {
      rich(s)
      s.players[0]!.firm = mkFirm(0, [0], { dividend: 6 })
      // put all remaining supply of player 0 into the Court
      while (supply(s, 0) > 0) s.court.push(0)
    })
    expect(supply(s, 0)).toBe(0)
    expect(pendingRetire(s)).toBe(false)
  })
})

// ────────────────────────────────────────────── Final scoring ──────────────────────────────────────────────
describe('Firms in Final Scoring (p37)', () => {
  /** Final Scoring at the firm step. */
  function final(mut: (s: GameState) => void, failed = false): GameState {
    return stateAt({ scenario: '1813', players: 4 }, 'final', 'firms', (s) => {
      for (const p of s.players) { p.firm = null; p.vp = 0; p.cash = 30 }
      s.company.deregulated = true
      s.companyFailed = failed
      s.debtorsPrison = []
      s.ctx = { card: failed ? 'court_of_directors_blameless' : null, order: [0, 1, 2, 3], idx: 0 }
      mut(s)
      // a zero-VP firm of player 3 with a dividend: keeps Final Scoring parked at the special retirement so that VP are only the firm part
      if (!s.players[3]!.firm) s.players[3]!.firm = mkFirm(3, [3], { valueIndex: 1, dividend: 5 })
    })
  }
  it('F1: each firm share is worth the printed Value-track VP (-1,0,1/2,1/2,1,1,1,1.5,1.5,2); fractions rounded down AFTER totalling', () => {
    expect(VALUE_HALVES.map((h) => h / 2)).toEqual([-1, 0, 0.5, 0.5, 1, 1, 1, 1.5, 1.5, 2])
    for (let v = 0; v < 10; v++) {
      const s = final((s) => { s.players[0]!.firm = mkFirm(0, [0, 0, 1], { valueIndex: v, dividend: 5 }) })
      expect(s.players[0]!.vp).toBe(Math.floor((VALUE_HALVES[v]! / 2) * 2))
      expect(s.players[1]!.vp).toBe(Math.floor(VALUE_HALVES[v]! / 2))
    }
  })
  it('F1b: halves from different firms are totalled before rounding down (1/2 + 1/2 = 1)', () => {
    const s = final((s) => {
      s.players[0]!.firm = mkFirm(0, [0, 2], { valueIndex: 2 })
      s.players[1]!.firm = mkFirm(1, [1, 2], { valueIndex: 3 })
    })
    expect(s.players[2]!.vp).toBe(1)
    expect(s.players[0]!.vp).toBe(0) // 1/2 rounds down
  })
  it('F2: each family piece in Debtor\'s Prison costs 1 VP', () => {
    const s = final((s) => { s.debtorsPrison = [2, 2, 1] })
    expect(s.players[2]!.vp).toBe(-2)
    expect(s.players[1]!.vp).toBe(-1)
  })
  it('F3: a Value-1 firm costs 1 VP per share, totalled with Debtor\'s Prison', () => {
    const s = final((s) => { s.players[0]!.firm = mkFirm(0, [0, 0, 1], { valueIndex: 0 }); s.debtorsPrison = [1] })
    expect(s.players[0]!.vp).toBe(-2)
    expect(s.players[1]!.vp).toBe(-2)
  })
  it('F4: firms are scored whether or not the Company failed', () => {
    for (const failed of [false, true]) {
      const s = final((s) => { s.players[0]!.firm = mkFirm(0, [0, 0], { valueIndex: 9 }) }, failed)
      expect(s.players[0]!.vp).toBe(4)
    }
  })
  it('F5: shareholders may then take a special retirement (also when the Company failed), taking no London Season cards', () => {
    for (const failed of [false, true]) {
      let s = final((s) => { s.players[0]!.firm = mkFirm(0, [0], { valueIndex: 4, dividend: 12 }); s.players[0]!.spouses = [] }, failed)
      if (s.pending?.player === 3) s = act(s, { type: 'skip_special_retirement', player: 3 })
      expect(s.pending).toMatchObject({ kind: 'firms_special_retire', player: 0 })
      const display = [...s.londonDisplay]
      const vp = s.players[0]!.vp
      s = act(s, { type: 'special_retire', player: 0, prize: 2, useDiscounts: false })
      expect(s.players[0]!.vp).toBeGreaterThanOrEqual(vp + 4) // prize VP +4 (later steps may add or lose more)
      expect(s.londonDisplay).toEqual(display)
      expect(s.prizes[2]).toContain(0)
    }
  })
  it('F6: firm VP is scored BEFORE the special retirement (the retirement is offered with VP already counted)', () => {
    const s = final((s) => { s.players[0]!.firm = mkFirm(0, [0, 0, 0, 0], { valueIndex: 9, dividend: 4 }) })
    expect(s.pending).toMatchObject({ kind: 'firms_special_retire' })
    expect(s.players[0]!.vp).toBe(8)
  })
})

// ────────────────────────────────────────────── Firm investments ──────────────────────────────────────────────
describe('Firm Investments (p38)', () => {
  it('P1: the phase has no set order: every player may act in turn and it ends when all pass', () => {
    let s = firmsPhase((s) => { give(s, 0, 1); give(s, 1, 1); s.enterprises['ws:1']!.owner = 2 })
    const seen: number[] = []
    let n = 0
    while (s.phase === 'firms' && s.pending?.kind === 'firms_action' && n++ < 30) { seen.push(s.pending.player!); s = pass(s) }
    expect(s.phase).not.toBe('firms')
    expect(seen).toEqual([0, 1, 2])
  })
  it('P2: after someone acts, the passes start over (the phase ends only when nobody wishes to act)', () => {
    let s = firmsPhase((s) => { give(s, 0, 1); give(s, 1, 1) })
    s = act(s, { type: 'form_firm', player: 0, via: 'share' })
    s = pass(s) // player 1
    // player 0 now may act again (invest / ships...), the round restarts
    let n = 0
    while (s.pending?.kind === 'firms_action' && n++ < 20) s = pass(s)
    expect(s.pending?.kind).toBe('firms_strategy')
  })
  it('P3: weak Company shares (Standing or Debt on a lined space) cannot form or invest', () => {
    for (const mut of [(s: GameState) => { s.company.standing = 2 }, (s: GameState) => { s.company.debt = 5 }]) {
      const s = firmsPhase((s) => { give(s, 0, 1); give(s, 1, 1); s.players[0]!.firm = null; s.players[2]!.firm = mkFirm(2, [2]); mut(s) })
      expect(() => act(s, { type: 'form_firm', player: 0, via: 'share' })).toThrow()
      expect(() => act(s, { type: 'invest', player: 0, firm: 2, via: 'share' })).toThrow()
    }
  })
  it('P3b: a workshop can still be used while the Company is weak', () => {
    const s = firmsPhase((s) => { s.enterprises['ws:1']!.owner = 0; s.company.standing = 2 })
    expect(act(s, { type: 'form_firm', player: 0, via: 'workshop' }).players[0]!.firm).not.toBeNull()
  })
  it('P4: a Company share created this turn (immature) cannot be invested, and trading it does not cure it', () => {
    let s = firmsPhase((s) => { s.parliament.pm = 2; give(s, 0, 1); s.immatureShares = [0]; s.enterprises['ws:1']!.owner = 2 })
    expect(s.pending!.player).toBe(2) // player 0 (immature share only) has nothing to do and is skipped
    s = act(s, { type: 'xfer_share', player: 0, from: 0, to: 2 })
    expect(s.court.filter((x) => x === 2)).toHaveLength(1)
    expect(() => act(s, { type: 'form_firm', player: 2, via: 'share' })).toThrow()
    expect(() => act(s, { type: 'invest', player: 2, firm: 2, via: 'share' })).toThrow()
  })
  it('P5: forming: return a Company share OR flip a workshop; first firm share placed, Value cube on the leftmost space, £5 in London; family board flips', () => {
    let s = firmsPhase((s) => { give(s, 0, 2); s.enterprises['ws:1']!.owner = 1 })
    const courtBefore = s.court.length, sup = supply(s, 0)
    s = act(s, { type: 'form_firm', player: 0, via: 'share' })
    expect(s.players[0]!.firm).toEqual({ manager: 0, shares: [0], valueIndex: 0, london: 5, india: 0, dividend: null, strategy: null, tradeInitiative: null })
    expect(s.court.length).toBe(courtBefore - 1)
    expect(supply(s, 0)).toBe(sup) // returned one, placed one
    s = act(s, { type: 'form_firm', player: 1, via: 'workshop' })
    expect(s.enterprises['ws:1']!.invested).toBe(true)
    expect(s.players[1]!.firm).toMatchObject({ shares: [1], valueIndex: 0, london: 5 })
  })
  it('P5b: a player who already manages a firm cannot form another; the Chairman slot share cannot be used', () => {
    const s = firmsPhase((s) => { give(s, 0, 2); s.players[0]!.firm = mkFirm(0, [0]) })
    expect(() => act(s, { type: 'form_firm', player: 0, via: 'share' })).toThrow()
    const c = firmsPhase((s) => { s.chairman = 1; s.chairmanShare = true })
    expect(() => act(c, { type: 'form_firm', player: 1, via: 'share' })).toThrow()
  })
  it('P5c: forming with a workshop needs a free family piece for the share', () => {
    const s = firmsPhase((s) => {
      s.enterprises['ws:1']!.owner = 0
      while (supply(s, 0) > 0) s.court.push(0)
      s.court.splice(s.court.indexOf(0), 1) // free exactly one piece... then use it up on the Court again below
      s.court.push(0)
    })
    expect(supply(s, 0)).toBe(0)
    expect(() => act(s, { type: 'form_firm', player: 0, via: 'workshop' })).toThrow()
  })
  it('P6: investing needs the manager\'s consent: +£5 London and a firm share for the investor, who returns a Company share', () => {
    let s = firmsPhase((s) => { give(s, 1, 1); s.players[0]!.firm = mkFirm(0, [0], { london: 3 }) })
    s = pass(s)
    s = act(s, { type: 'invest', player: 1, firm: 0, via: 'share' })
    expect(s.pending).toMatchObject({ kind: 'firms_consent', player: 0 })
    const refused = act(s, { type: 'refuse', player: 0 })
    expect(refused.players[0]!.firm).toMatchObject({ london: 3, shares: [0] })
    expect(refused.court).toContain(1)
    s = act(s, { type: 'consent', player: 0 })
    expect(s.players[0]!.firm).toMatchObject({ london: 8, shares: [0, 1] })
    expect(s.court).not.toContain(1)
  })
  it('P6b: investing by flipping a workshop; a manager may invest in their own firm without anybody\'s consent', () => {
    let s = firmsPhase((s) => { s.enterprises['ws:1']!.owner = 0; give(s, 0, 1); s.players[0]!.firm = mkFirm(0, [0], { london: 1 }) })
    s = act(s, { type: 'invest', player: 0, firm: 0, via: 'workshop' })
    expect(s.pending?.kind).not.toBe('firms_consent')
    expect(s.enterprises['ws:1']!.invested).toBe(true)
    expect(s.players[0]!.firm).toMatchObject({ london: 6, shares: [0, 0] })
  })
  it('P7: Invested workshops are not scored if the Company fails and no longer generate a bonus', () => {
    const b = stateAt({ scenario: '1813', players: 4 }, 'bonuses', 'start', (s) => {
      for (const e of Object.values(s.enterprises)) { if (e.kind === 'workshop') e.invested = false; e.owner = null }
      for (const p of s.players) p.cash = 0
      s.enterprises['ws:1']!.owner = 0; s.enterprises['ws:2']!.owner = 0; s.enterprises['ws:2']!.invested = true
      s.company.passedLaws = s.company.passedLaws.filter((l) => l !== 'law_inclosure_acts')
    })
    expect(b.players[0]!.cash).toBe(1)
    const f = stateAt({ scenario: '1813', players: 4 }, 'final', 'court', (s) => {
      for (const e of Object.values(s.enterprises)) if (e.kind === 'workshop') { e.owner = null; e.invested = false }
      for (const p of s.players) { p.vp = 0; p.firm = null }
      s.court = []; s.chairmanShare = false
      s.enterprises['ws:1']!.owner = 0; s.enterprises['ws:2']!.owner = 0; s.enterprises['ws:2']!.invested = true
      s.companyFailed = true
      s.ctx = { card: 'court_of_directors_blameless', order: [0, 1, 2, 3], idx: 0 }
    })
    // vp: failure workshop score 1 each for un-invested only (later steps may be pending; the court step already ran)
    expect(f.players[0]!.vp).toBe(1)
  })
  it('P7b: an invested workshop keeps its printed vote cubes and manufacturing icon (card back image): still 2 votes and Power', () => {
    const s = newGame({ scenario: '1813', players: 4, seed: 11 })
    for (const e of Object.values(s.enterprises)) { if (e.kind === 'workshop') e.invested = false; e.owner = null }
    s.enterprises['ws:1']!.owner = 0
    s.enterprises['ws:2']!.owner = 0
    s.enterprises['ws:2']!.invested = true
    expect(enterpriseVotes(s, 0)).toBe(4)
    const base = powerOf(s, 0)
    const s2 = structuredClone(s)
    s2.enterprises['ws:2']!.invested = false
    expect(powerOf(s2, 0)).toBe(base)
  })
  it('P8: a firm already holding 10 shares can still be invested in (£5) but creates no new share', () => {
    let s = firmsPhase((s) => { give(s, 1, 1); s.players[0]!.firm = mkFirm(0, [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]) })
    s = pass(s)
    const sup = supply(s, 1)
    s = act(s, { type: 'invest', player: 1, firm: 0, via: 'share' })
    s = act(s, { type: 'consent', player: 0 })
    expect(s.players[0]!.firm!.shares).toHaveLength(10)
    expect(s.players[0]!.firm!.london).toBe(5)
    expect(s.court).not.toContain(1) // the Company share still had to be returned
    expect(supply(s, 1)).toBe(sup + 1)
  })
})

describe('Acquiring Ships as a Firm (p39)', () => {
  it('H1: fitting costs £3 from London to the bank, needs the shipyard owner\'s consent, ship goes to the firm charter', () => {
    let s = firmsPhase((s) => { s.players[0]!.firm = mkFirm(0, [0], { london: 7 }); putShip(s, 0, 2, 'yard') })
    const y = yards(s)[0]!
    s = act(s, { type: 'fit_ship', player: 0, yard: y.id })
    expect(s.pending).toMatchObject({ kind: 'firms_consent', player: 2 })
    const refused = act(s, { type: 'refuse', player: 2 })
    expect(refused.ships[y.ship!]!.location).toBe('yard')
    expect(refused.players[0]!.firm!.london).toBe(7)
    s = act(s, { type: 'consent', player: 2 })
    expect(s.ships[y.ship!]!.location).toBe('firm:0')
    expect(s.players[0]!.firm!.london).toBe(4)
  })
  it('H1b: the manager may fit a ship at their own shipyard without consent; a firm that cannot pay £3 cannot fit', () => {
    let s = firmsPhase((s) => { s.players[0]!.firm = mkFirm(0, [0], { london: 3 }); putShip(s, 0, 0, 'yard') })
    s = act(s, { type: 'fit_ship', player: 0, yard: yards(s)[0]!.id })
    expect(s.pending?.kind).not.toBe('firms_consent')
    expect(s.players[0]!.firm!.london).toBe(0)
    const poor = firmsPhase((s) => { s.players[0]!.firm = mkFirm(0, [0], { london: 2 }); putShip(s, 0, 0, 'yard') })
    expect(() => act(poor, { type: 'fit_ship', player: 0, yard: yards(poor)[0]!.id })).toThrow()
  })
  it('H1c: only a manager can fit; an already-fitted ship cannot be fitted again', () => {
    const s = firmsPhase((s) => { s.players[0]!.firm = mkFirm(0, [0], { london: 9 }); putShip(s, 0, 0, 'S') })
    expect(() => act(s, { type: 'fit_ship', player: 0, yard: yards(s)[0]!.id })).toThrow()
    const t = firmsPhase((s) => { putShip(s, 0, 1, 'yard') })
    expect(() => act(t, { type: 'fit_ship', player: 1, yard: yards(t)[0]!.id })).toThrow()
  })
  it('H2: buyback of a player-owned Company ship (owner consent): £3 unfatigued / £2 fatigued paid into the Shipping office treasury', () => {
    for (const [fat, cost] of [[false, 3], [true, 2]] as const) {
      let s = firmsPhase((s) => {
        s.players[0]!.firm = mkFirm(0, [0], { london: 6 })
        putShip(s, 0, 2, 'S', fat)
        s.offices.manager_of_shipping.treasury = 1
      })
      const y = yards(s)[0]!
      s = act(s, { type: 'buyback', player: 0, ship: y.ship })
      expect(s.pending).toMatchObject({ kind: 'firms_consent', player: 2 })
      s = act(s, { type: 'consent', player: 2 })
      expect(s.players[0]!.firm!.london).toBe(6 - cost)
      expect(s.offices.manager_of_shipping.treasury).toBe(1 + cost)
      expect(s.ships[y.ship!]!.location).toBe('firm:0')
    }
  })
  it('H2b: a player-owned ship in the China office is a Company ship and may be bought back too', () => {
    let s = firmsPhase((s) => { s.players[0]!.firm = mkFirm(0, [0], { london: 6 }); putShip(s, 0, 0, 'china') })
    s = act(s, { type: 'buyback', player: 0, ship: yards(s)[0]!.ship })
    expect(s.ships[yards(s)[0]!.ship!]!.location).toBe('firm:0')
    expect(checkInvariants(s)).toEqual([])
  })
  it('H3: firms may NOT acquire un-owned Company ships or extra ships (only player-owned ones)', () => {
    const s = firmsPhase((s) => { s.players[0]!.firm = mkFirm(0, [0], { london: 6 }); putShip(s, 0, null, 'S'); s.extraShips.S = 2 })
    expect(() => act(s, { type: 'buyback', player: 0, ship: yards(s)[0]!.ship })).toThrow()
    expect(legalActions(s).filter((a) => a.type === 'buyback' && a.ship === yards(s)[0]!.ship)).toEqual([])
    expect(() => act(s, { type: 'buyback', player: 0, ship: 'extra' })).toThrow()
    // a ship in its shipyard (not in the Company) cannot be bought back either
    const t = firmsPhase((s) => { s.players[0]!.firm = mkFirm(0, [0], { london: 6 }); putShip(s, 0, 1, 'yard') })
    expect(() => act(t, { type: 'buyback', player: 0, ship: yards(t)[0]!.ship })).toThrow()
  })
})

describe('Hostile Takeovers (p39)', () => {
  const takeoverState = () => firmsPhase((s) => {
    s.players[0]!.firm = mkFirm(0, [0, 1, 1, 2, 3], { london: 4, india: 2, valueIndex: 3, dividend: 7 })
    putShip(s, 0, 0, 'firm:0')
  })
  it('K1: needs the consent of players holding a majority of the shares; ships, treasuries, shares and both cubes (Value, dividend) move to the taker', () => {
    let s = takeoverState()
    s = pass(s) // 0
    s = act(s, { type: 'takeover', player: 1, firm: 0 })
    let n = 0
    while (s.pending?.kind === 'firms_consent' && n++ < 5) s = act(s, { type: 'consent', player: s.pending.player! })
    expect(s.players[0]!.firm).toBeNull()
    expect(s.players[1]!.firm).toMatchObject({ manager: 1, shares: [0, 1, 1, 2, 3], london: 4, india: 2, valueIndex: 3, dividend: 7 })
    expect(Object.values(s.ships).filter((x) => x.location === 'firm:1')).toHaveLength(1)
    expect(Object.values(s.ships).filter((x) => x.location === 'firm:0')).toHaveLength(0)
    expect(checkInvariants(s)).toEqual([])
  })
  it('K2: a takeover without majority consent does not happen', () => {
    let s = firmsPhase((s) => { s.players[0]!.firm = mkFirm(0, [0, 0, 0, 1, 2]) })
    s = pass(s); s = pass(s); s = pass(s)
    s = act(s, { type: 'takeover', player: 3, firm: 0 })
    s = act(s, { type: 'refuse', player: s.pending!.player! })
    expect(s.players[0]!.firm).not.toBeNull()
    expect(s.players[3]!.firm).toBeNull()
  })
  it('K3: only a player who does not already manage a firm may initiate', () => {
    const s = firmsPhase((s) => { s.players[0]!.firm = mkFirm(0, [0, 1]); s.players[1]!.firm = mkFirm(1, [1]) })
    expect(() => act(s, { type: 'takeover', player: 1, firm: 0 })).toThrow()
  })
})

describe('Mergers (p39)', () => {
  const merger = () => firmsPhase((s) => {
    s.players[0]!.firm = mkFirm(0, [0, 1, 1], { london: 3, india: 1, valueIndex: 2 })
    s.players[1]!.firm = mkFirm(1, [1, 2], { london: 5, india: 2, valueIndex: 4 })
    putShip(s, 0, 0, 'firm:0'); putShip(s, 1, 1, 'firm:1')
  })
  it('M1: the highest-value firm is primary; treasuries, shares and ships consolidate; secondary flips back', () => {
    let s = merger()
    expect(() => act(s, { type: 'merge', player: 0, firms: [0, 1], primary: 0, drops: [] })).toThrow()
    s = act(s, { type: 'merge', player: 0, firms: [0, 1], primary: 1, drops: [] })
    let n = 0
    while (s.pending?.kind === 'firms_consent' && n++ < 6) s = act(s, { type: 'consent', player: s.pending.player! })
    expect(s.players[0]!.firm).toBeNull()
    expect(s.players[1]!.firm).toMatchObject({ london: 8, india: 3, valueIndex: 4 })
    expect([...s.players[1]!.firm!.shares].sort()).toEqual([0, 1, 1, 1, 2])
    expect(Object.values(s.ships).filter((x) => x.location === 'firm:1')).toHaveLength(2)
    expect(checkInvariants(s)).toEqual([])
  })
  it('M2: ties in value: the participants pick the primary among those tied', () => {
    const s = firmsPhase((s) => {
      s.players[0]!.firm = mkFirm(0, [0], { valueIndex: 3 })
      s.players[1]!.firm = mkFirm(1, [1], { valueIndex: 3 })
    })
    const a = act(s, { type: 'merge', player: 0, firms: [0, 1], primary: 0, drops: [] })
    const b = act(s, { type: 'merge', player: 0, firms: [0, 1], primary: 1, drops: [] })
    expect(a.pending?.kind).toBe('firms_consent')
    expect(b.pending?.kind).toBe('firms_consent')
    expect(() => act(s, { type: 'merge', player: 0, firms: [0, 1], primary: 2, drops: [] })).toThrow()
  })
  it('M3: every shareholder of every involved firm must consent (one refusal blocks the merger)', () => {
    let s = merger()
    s = act(s, { type: 'merge', player: 0, firms: [0, 1], primary: 1, drops: [] })
    const asked: number[] = []
    while (s.pending?.kind === 'firms_consent') {
      asked.push(s.pending.player!)
      s = act(s, { type: asked.length === asked.length && asked.length < 2 ? 'consent' : 'refuse', player: s.pending.player! })
    }
    expect(asked.length).toBeGreaterThanOrEqual(2)
    expect(s.players[0]!.firm).not.toBeNull()
    expect(s.players[1]!.firm).not.toBeNull()
  })
  it('M4: more than 10 shares after the merger: exactly the excess is returned to the owners\' supplies', () => {
    let s = firmsPhase((s) => {
      s.players[0]!.firm = mkFirm(0, [0, 1, 1, 1, 1, 1], { valueIndex: 2 })
      s.players[1]!.firm = mkFirm(1, [1, 2, 2, 2, 3, 3], { valueIndex: 4 })
    })
    expect(() => act(s, { type: 'merge', player: 0, firms: [0, 1], primary: 1, drops: [] })).toThrow()
    expect(() => act(s, { type: 'merge', player: 0, firms: [0, 1], primary: 1, drops: [2, 2, 2] })).toThrow()
    const sup1 = supply(s, 1)
    s = act(s, { type: 'merge', player: 0, firms: [0, 1], primary: 1, drops: [1, 1] })
    let n = 0
    while (s.pending?.kind === 'firms_consent' && n++ < 6) s = act(s, { type: 'consent', player: s.pending.player! })
    expect(s.players[1]!.firm!.shares).toHaveLength(10)
    expect(supply(s, 1)).toBe(sup1 + 2)
  })
  it('M5: any number of firms may merge in one negotiation', () => {
    let s = firmsPhase((s) => {
      s.players[0]!.firm = mkFirm(0, [0], { valueIndex: 1, london: 1 })
      s.players[1]!.firm = mkFirm(1, [1], { valueIndex: 5, london: 2 })
      s.players[2]!.firm = mkFirm(2, [2], { valueIndex: 2, london: 4 })
    })
    s = act(s, { type: 'merge', player: 0, firms: [0, 1, 2], primary: 1, drops: [] })
    let n = 0
    while (s.pending?.kind === 'firms_consent' && n++ < 6) s = act(s, { type: 'consent', player: s.pending.player! })
    expect(s.players[0]!.firm).toBeNull()
    expect(s.players[2]!.firm).toBeNull()
    expect(s.players[1]!.firm).toMatchObject({ london: 7, shares: [1, 0, 2].sort().length === 3 ? expect.any(Array) : [] })
    expect(s.players[1]!.firm!.shares).toHaveLength(3)
  })
})

// ────────────────────────────────────────────── Strategy ──────────────────────────────────────────────
describe('Firm Strategy (p40)', () => {
  const strat = () => {
    let s = firmsPhase((s) => {
      s.players[0]!.firm = mkFirm(0, [0], { london: 6 })
      s.players[2]!.firm = mkFirm(2, [2], { london: 6 })
      s.players[3]!.firm = mkFirm(3, [3], { london: 6 })
      putShip(s, 0, 2, 'firm:2')
      putShip(s, 1, 3, 'firm:3')
    })
    let n = 0
    while (s.pending?.kind === 'firms_action' && n++ < 40) s = pass(s)
    return s
  }
  it('G1: every firm manager (not only those with ships) chooses a strategy, after all Firm Investments', () => {
    let s = strat()
    const who: number[] = []
    while (s.pending?.kind === 'firms_strategy') {
      who.push(s.pending.player!)
      s = act(s, { type: 'hobnob', player: s.pending.player! })
    }
    expect(who).toEqual([0, 2, 3])
    expect(s.phase).not.toBe('firms')
  })
  it('G2: a sea zone needs at least one ship; Hobnob is always available', () => {
    const s = strat()
    expect(s.pending).toMatchObject({ kind: 'firms_strategy', player: 0 })
    expect(legalActions(s).every((a) => a.type === 'hobnob')).toBe(true)
    expect(() => act(s, { type: 'sail', player: 0, zone: 'S', bid: 1 })).toThrow()
  })
  it('G3: cash is spent from the firm\'s London treasury: the bid cannot exceed it', () => {
    let s = strat()
    s = act(s, { type: 'hobnob', player: 0 })
    expect(() => act(s, { type: 'sail', player: 2, zone: 'S', bid: 7 })).toThrow()
    expect(() => act(s, { type: 'sail', player: 2, zone: 'S', bid: 1.5 })).toThrow()
    s = act(s, { type: 'sail', player: 2, zone: 'S', bid: 6 })
    expect(s.players[2]!.firm!.strategy).toEqual({ kind: 'sail', zone: 'S', bid: 6 })
  })
  it('G4: Hobnob places no cash; the strategy is hidden (not revealed) until the Presidency reveals it', () => {
    let s = strat()
    s = act(s, { type: 'hobnob', player: 0 })
    expect(s.players[0]!.firm!.strategy).toEqual({ kind: 'hobnob' })
    expect((s.ext.firms as any).revealed[0]).toBe(false)
    s = act(s, { type: 'sail', player: 2, zone: 'W', bid: 2 })
    expect((s.ext.firms as any).revealed[2]).toBe(false)
  })
  it('G5: a zone may be chosen even if its Presidency\'s home port is closed (selection needs only a ship)', () => {
    let s = firmsPhase((s) => { s.players[0]!.firm = mkFirm(0, [0], { london: 6 }); putShip(s, 0, 0, 'firm:0'); s.orders['madras_1']!.closed = true; s.orders['bombay_3']!.closed = true })
    let n = 0
    while (s.pending?.kind === 'firms_action' && n++ < 40) s = pass(s)
    const sails = legalActions(s).filter((a) => a.type === 'sail')
    for (const z of ['W', 'S', 'E'] as SeaZone[]) expect(sails.some((a) => a.zone === z)).toBe(true)
  })
})

// ────────────────────────────────────────────── Trading ──────────────────────────────────────────────
describe('Filling Orders as a Firm (p40-41)', () => {
  const firmAt = (s: GameState, m: number, zone: SeaZone, bid: number, ships: number, london = 10, extra: Partial<FirmState> = {}) => {
    s.players[m]!.firm = mkFirm(m, [m], { london, strategy: { kind: 'sail', zone, bid }, ...extra })
    for (let i = 0; i < ships; i++) putShip(s, m * 3 + i, m, `firm:${m}`)
  }
  it('R1: at the START of the Presidency\'s Operations the firm reveals, pays the bid to the bank and rolls dice equal to the bid; initiative = ships - successes (can be negative)', () => {
    dice([1, 1, 2, 5])
    const s = op('madras', (s) => { firmAt(s, 3, 'S', 4, 2) })
    expect(s.pending!.kind).toBe('pres_next') // before any Presidency action
    expect(s.players[3]!.firm!.london).toBe(6)
    expect(s.players[3]!.firm!.tradeInitiative).toBe(-1)
    expect((s.ext.firms as any).revealed[3]).toBe(true)
  })
  it('R2: firms of other zones do not roll at this Presidency; no success = no trade (bid still paid)', () => {
    dice([5, 5, 5, 5])
    const s = op('madras', (s) => { firmAt(s, 3, 'W', 4, 2); firmAt(s, 2, 'S', 4, 1) })
    expect(s.players[3]!.firm!.london).toBe(10) // W firm untouched
    expect(s.players[2]!.firm!.london).toBe(6)
    expect(s.players[2]!.firm!.tradeInitiative).toBeNull()
  })
  it('R3: orders are filled by initiative (lowest first); a firm fills ships+1 orders from the home port and earns India cash + Value (p41 example)', () => {
    dice([1, 1, 2, 5])
    let s = op('madras', (s) => {
      s.orders['mysore_2']!.closed = true
      s.extraShips.S = 3
      firmAt(s, 3, 'S', 4, 2)
      for (const p of s.players) p.cash = 0
      s.offices.president_madras.treasury = 7
    })
    vi.restoreAllMocks()
    s = opAct(s, { type: 'pres_pick', position: 'trade' })
    s = opAct(s, { type: 'trade_regions', regions: ['madras', 'hyderabad', 'maratha'] })
    dice([1, 1, 5, 5, 5])
    s = opAct(s, { type: 'trade_spend', amount: 7 })
    expect(s.players[3]!.firm).toMatchObject({ india: 16, valueIndex: 2 }) // 2 Value steps
    expect(s.orders['madras_1']!.filled && s.orders['madras_2']!.filled && s.orders['hyderabad_1']!.filled).toBe(true)
    const bal = s.company.balance
    s = opAct(s, { type: 'trade_place', order: 'hyderabad_1' })
    s = opAct(s, { type: 'trade_place', order: 'madras_2' })
    expect(s.company.balance - bal).toBe(9) // half of the firm-filled orders + one new order: p41's £9
  })
  it('R4: a firm fills at most ships+1 orders, starting at the home port, always connected to it through its own filled orders', () => {
    const s = op('madras', (s) => { firmAt(s, 2, 'S', 0, 0) })
    const g = new Game(structuredClone(s))
    pext(g).firms[2] = { pres: 'madras', init: 0, resolved: false }
    fillFirm(g, 'madras', 2) // 0 ships => 1 order: the home port only
    expect(g.s.orders['madras_1']!.filled).toBe(true)
    expect(Object.entries(g.s.orders).filter(([, o]) => o.filled).map(([k]) => k)).toEqual(['madras_1'])
    expect(g.s.players[2]!.firm!.india).toBe(5)
  })
  it('R5: if the home port is closed the firm cannot fill anything', () => {
    const s = op('madras', (s) => { firmAt(s, 2, 'S', 0, 1); s.orders['madras_1']!.closed = true })
    const g = new Game(structuredClone(s))
    pext(g).firms[2] = { pres: 'madras', init: 0, resolved: false }
    fillFirm(g, 'madras', 2)
    expect(g.s.players[2]!.firm!.india).toBe(0)
  })
  it('R6: a firm may fill each order only once', () => {
    const s = op('madras', (s) => { firmAt(s, 2, 'S', 0, 1) })
    const g = new Game(structuredClone(s))
    pext(g).firms[2] = { pres: 'madras', init: 0, resolved: false }
    fillFirm(g, 'madras', 2)
    const first = g.s.players[2]!.firm!.india
    pext(g).firms[2]!.resolved = false
    fillFirm(g, 'madras', 2)
    // the second call may only add orders not yet filled by this same firm
    const filled = pext(g).fills
    for (const f of Object.values(filled)) expect(new Set(f.firms).size).toBe(f.firms.length)
    expect(g.s.players[2]!.firm!.india).toBeGreaterThanOrEqual(first)
  })
  it('R7: previously-filled orders may be filled by another firm for HALF their value, rounded down', () => {
    const s = op('madras', (s) => { firmAt(s, 2, 'S', 0, 0); firmAt(s, 3, 'S', 0, 0) })
    const g = new Game(structuredClone(s))
    for (const m of [2, 3]) {
      pext(g).firms[m] = { pres: 'madras', init: 0, resolved: false }
      fillFirm(g, 'madras', m)
    }
    expect(g.s.players[2]!.firm!.india).toBe(5)
    expect(g.s.players[3]!.firm!.india).toBe(2) // floor(5/2)
  })
  it('R8: Value advances one space per full £6 added to the India treasury', () => {
    const s = op('madras', (s) => { firmAt(s, 2, 'S', 0, 2) })
    const g = new Game(structuredClone(s))
    pext(g).firms[2] = { pres: 'madras', init: 0, resolved: false }
    fillFirm(g, 'madras', 2)
    const f = g.s.players[2]!.firm!
    expect(Math.floor(f.india / 6)).toBe(f.valueIndex)
    expect(f.india).toBeGreaterThanOrEqual(12)
  })
  it('R9: Vacant Presidency: firms fill after the (absent) Commander/Governors; ties in initiative are decided by the Chairman marker (clockwise from the Chairman)', () => {
    dice([1, 5, 1, 5])
    const s = op('madras', (s) => {
      vacateAll(s)
      s.formerChairman = 2
      firmAt(s, 0, 'S', 2, 1)
      firmAt(s, 3, 'S', 2, 1)
    })
    // both: 1 ship - 1 success = 0. Seat order from player 2: 3 then 0 -> 3 fills first (full value), 0 second (half on shared orders)
    expect(s.players[0]!.firm!.tradeInitiative).toBe(0)
    expect(s.players[3]!.firm!.tradeInitiative).toBe(0)
    expect(s.players[3]!.firm!.india).toBe(12)
    expect(s.players[0]!.firm!.india).toBeLessThan(12)
    expect(s.players[0]!.firm!.india).toBeGreaterThan(0)
  })
  const cleanSea = (s: GameState, extraS: number) => {
    for (const sh of Object.values(s.ships)) { sh.location = 'yard'; sh.fatigued = false }
    s.extraShips = { W: 0, S: extraS, E: 0 }
    s.companyShips = { W: 0, S: 0, E: 0 }
    s.offices.superintendent_china.ships = 0
  }
  it('R10: the President\'s Trade roll gives an initiative like a firm (ships in the zone - successes); the operating President breaks ties among equal initiatives', () => {
    dice([1, 5, 1, 5]) // firms 0 and 1: 1 ship, 1 success each -> initiative 0
    let s = op('madras', (s) => {
      cleanSea(s, 2)
      firmAt(s, 0, 'S', 2, 1)
      firmAt(s, 1, 'S', 2, 1)
      s.offices.president_madras.treasury = 3
      for (const p of s.players) p.cash = 0
    })
    vi.restoreAllMocks()
    expect([s.players[0]!.firm!.tradeInitiative, s.players[1]!.firm!.tradeInitiative]).toEqual([0, 0])
    s = opAct(s, { type: 'pres_pick', position: 'trade' })
    if (s.pending!.kind === 'pres_trade_regions') s = opAct(s, { type: 'trade_regions', regions: ['madras'] })
    dice([1, 5, 5]) // 3 dice: 1 success; President: 2 ships (extra ships only count in the zone) - 1 = 1
    s = opAct(s, { type: 'trade_spend', amount: 3 })
    expect(s.pending!.kind).toBe('pres_trade_tie') // firms 0 and 1 tie at 0 and both are ahead of the President (1)
    expect((s.pending!.data as any).tied).toEqual(['firm:0', 'firm:1'])
    s = opAct(s, { type: 'trade_tie', entry: 'firm:1' })
    // firm 1 filled first at full value, firm 0 then at half where orders overlap
    expect(s.players[1]!.firm!.india).toBe(12)
    expect(s.players[0]!.firm!.india).toBeLessThan(12)
    expect(s.players[0]!.firm!.india).toBeGreaterThan(0)
  })
  it('R10b: the President ties with a firm: the President also decides that tie (the President is one of the tied entries)', () => {
    dice([1, 5]) // firm: 1 ship, 1 success -> 0
    let s = op('madras', (s) => {
      cleanSea(s, 1)
      firmAt(s, 1, 'S', 2, 1)
      s.offices.president_madras.treasury = 3
    })
    vi.restoreAllMocks()
    s = opAct(s, { type: 'pres_pick', position: 'trade' })
    if (s.pending!.kind === 'pres_trade_regions') s = opAct(s, { type: 'trade_regions', regions: ['madras'] })
    dice([1, 5, 5]) // President: 1 ship in S (extra), 1 success -> 0: tie with the firm
    s = opAct(s, { type: 'trade_spend', amount: 3 })
    expect(s.pending!.kind).toBe('pres_trade_tie')
    expect([...(s.pending!.data as any).tied].sort()).toEqual(['firm:1', 'pres'])
  })
  it('R12: a President with LOWER initiative fills first (full value); the firm then fills previously-filled orders at half, rounded down', () => {
    dice([1, 5]) // firm: 1 ship, 1 success -> init 0
    let s = op('madras', (s) => {
      cleanSea(s, 2)
      firmAt(s, 1, 'S', 2, 1)
      s.offices.president_madras.treasury = 4
      s.company.balance = 0
    })
    vi.restoreAllMocks()
    s = opAct(s, { type: 'pres_pick', position: 'trade' })
    if (s.pending!.kind === 'pres_trade_regions') s = opAct(s, { type: 'trade_regions', regions: ['madras'] })
    dice([1, 1, 1, 5]) // 4 dice, 3 successes; 2 ships in S -> initiative -1 (ahead of the firm's 0)
    const bal = s.company.balance
    s = opAct(s, { type: 'trade_spend', amount: 4 }) // both writers are placed automatically (home port, then the only neighbour madras_2)
    expect(s.company.balance - bal).toBe(5 + 4)
    expect(s.players[1]!.firm!.india).toBe(2 + 7) // madras_1 at half (floor 5/2), then hyderabad_1 at full value
  })
  it('R9b: Vacant President but a Commander/Governor present: the firm fills only AFTER they have had the chance to act', () => {
    dice([1, 5])
    let s = op('madras', (s) => {
      cleanSea(s, 0)
      s.offices.president_madras.holder = null
      s.armies.madras.commander = 0
      s.armies.madras.pieces = [{ kind: 'regiment', exhausted: false }, { kind: 'officer', owner: 1, exhausted: false }] as any
      firmAt(s, 3, 'S', 2, 1)
    })
    vi.restoreAllMocks()
    let sawPending = false
    let n = 0
    while (s.phase === 'operation' && s.pending && n++ < 40 && IDX && (s.ctx as any).idx === 5) {
      sawPending = true
      expect(s.players[3]!.firm!.india).toBe(0)
      const opts = legalActions(s)
      s = act(s, (opts.find((a) => /pick|decline|skip|pass|finish|none/.test(a.type + (a.position ?? ''))) ?? opts[0]!) as A)
    }
    expect(s.players[3]!.firm!.india).toBeGreaterThan(0)
    expect(sawPending).toBe(true)
  })
  it('R13: the home port is fixed by the strategy zone: W = Bombay (bombay_3), S = Madras (madras_1), E = Bengal (bengal_2)', () => {
    for (const [pres, zone, port] of [['bombay', 'W', 'bombay_3'], ['madras', 'S', 'madras_1'], ['bengal', 'E', 'bengal_2']] as const) {
      const s = op(pres, (s) => { firmAt(s, 2, zone, 0, 0) })
      const g = new Game(structuredClone(s))
      pext(g).firms[2] = { pres, init: 0, resolved: false }
      fillFirm(g, pres, 2) // 0 ships: exactly one order, the home port
      expect(Object.entries(g.s.orders).filter(([, o]) => o.filled).map(([k]) => k)).toEqual([port])
    }
  })
  it('R14: orders fill along the connection lines only (each new order must connect to an already filled one)', () => {
    const s = op('madras', (s) => { firmAt(s, 2, 'S', 0, 3) })
    const g = new Game(structuredClone(s))
    pext(g).firms[2] = { pres: 'madras', init: 0, resolved: false }
    fillFirm(g, 'madras', 2)
    const filled = Object.entries(g.s.orders).filter(([, o]) => o.filled).map(([k]) => k)
    expect(filled.length).toBeLessThanOrEqual(4)
    expect(filled).toContain('madras_1')
    // connectivity: BFS from the home port through filled orders reaches every filled order
    const links = ORDER_LINKS
    const seen = new Set(['madras_1'])
    let grew = true
    while (grew) { grew = false; for (const [a, b] of links) { if (filled.includes(a) && filled.includes(b) && (seen.has(a) !== seen.has(b))) { seen.add(a); seen.add(b); grew = true } } }
    expect(filled.every((o) => seen.has(o))).toBe(true)
  })
  it('R11: a failed President Trade leaves the firms to fill after all Presidency positions have acted', () => {
    dice([1, 5])
    let s = op('madras', (s) => { firmAt(s, 3, 'S', 2, 1); s.offices.president_madras.treasury = 1 })
    expect(s.players[3]!.firm!.india).toBe(0) // not yet: the President / Commander / Governors still act
    vi.restoreAllMocks()
    dice([3, 3, 3, 3])
    s = opAct(s, { type: 'pres_pick', position: 'trade' })
    if (s.pending!.kind === 'pres_trade_regions') s = opAct(s, { type: 'trade_regions', regions: ['madras'] })
    s = opAct(s, { type: 'trade_spend', amount: 1 })
    let n = 0
    while (s.phase === 'operation' && s.pending && s.ctx && (s.pending.kind === 'pres_next' || s.pending.kind.startsWith('pres_trade')) && n++ < 10) {
      const opts = legalActions(s)
      const fin = opts.find((a) => a.position === 'finish') ?? opts[0]!
      s = act(s, fin as A)
    }
    expect(s.players[3]!.firm!.india).toBeGreaterThan(0)
  })
})

// ────────────────────────────────────────────── Expenses, emergency, dividends ──────────────────────────────────────────────
describe('Firm Expenses (p41)', () => {
  const base = (shares: number[], vi_: number, ships: number, london: number, india: number, strat: FirmState['strategy'] = { kind: 'hobnob' }, mut: (s: GameState) => void = () => {}) =>
    revenue((s) => {
      for (let i = 0; i < ships; i++) putShip(s, i, 0, 'firm:0')
      s.players[0]!.firm = mkFirm(0, shares, { valueIndex: vi_, london, india, strategy: strat })
      mut(s)
    })
  it('E1: expenses = £1 per ship + max(shares, Value-space number)', () => {
    const f = (shares: number, vidx: number, ships: number) => {
      const s = stateAt({ scenario: '1813', players: 4 }, 'upkeep', 'start', (s) => {
        for (const sh of Object.values(s.ships)) sh.location = 'yard'
        for (let i = 0; i < ships; i++) putShip(s, i, 0, 'firm:0')
        s.players[0]!.firm = mkFirm(0, Array(shares).fill(0), { valueIndex: vidx })
      })
      return firmExpenses(s, s.players[0]!.firm!).total
    }
    expect(f(1, 4, 2)).toBe(7) // p42 example: 2 ships + value 5
    expect(f(6, 4, 2)).toBe(8) // "if the firm had 6+ shares that number would be paid instead"
    expect(f(3, 0, 0)).toBe(3)
    expect(f(1, 9, 1)).toBe(11)
  })
  it('E2: expenses are paid from London and/or India treasury before dividends are considered', () => {
    const s = base([0], 4, 2, 3, 6)
    expect(s.players[0]!.firm!.london + s.players[0]!.firm!.india).toBe(2)
  })
  it('E3: a firm that cannot pay must be dissolved (unless saved): shares to Debtor\'s Prison, ships to yards, charter flips', () => {
    let s = base([0, 1], 4, 1, 1, 1)
    expect(s.pending).toMatchObject({ kind: 'firms_emergency', player: 0 })
    s = act(s, { type: 'dissolve_firm', player: 0 })
    expect(s.players[0]!.firm).toBeNull()
    expect([...s.debtorsPrison].sort()).toEqual([0, 1])
    expect(Object.values(s.ships).some((x) => x.location === 'firm:0')).toBe(false)
  })
  it('E4: emergency investment from ANY player (Court share or workshop) following p38 rules: +£5, a share, Value -1 per investment, leftover lost', () => {
    let s = base([0], 4, 0, 1, 0, { kind: 'hobnob' }, (s) => { give(s, 1, 1); s.enterprises['ws:1']!.owner = 2 })
    // expenses 5 (value space 5), has 1
    expect(s.pending).toMatchObject({ kind: 'firms_emergency' })
    s = act(s, { type: 'emergency_invest', player: 0, manager: 0, investor: 1, via: 'share' })
    s = act(s, { type: 'consent', player: 1 })
    const f = s.players[0]!.firm!
    expect(f.valueIndex).toBe(3)
    expect(f.shares).toEqual([0, 1])
    // 1 + 5 = 6 available; expenses 5 (value 5 > 2 shares): leftover £1 is lost from the emergency money
    expect(f.london + f.india).toBeLessThanOrEqual(1)
    s = base([0], 4, 0, 0, 0, { kind: 'hobnob' }, (s) => { s.enterprises['ws:1']!.owner = 2 })
    s = act(s, { type: 'emergency_invest', player: 0, manager: 0, investor: 2, via: 'workshop', workshop: 'ws:1' })
    s = act(s, { type: 'consent', player: 2 })
    expect(s.enterprises['ws:1']!.invested).toBe(true)
    expect(s.players[0]!.firm!.valueIndex).toBe(3)
  })
  it('E4b: the manager may make an emergency investment in their own firm without anyone else\'s consent', () => {
    let s = base([0], 4, 0, 0, 0, { kind: 'hobnob' }, (s) => { give(s, 0, 1) })
    s = act(s, { type: 'emergency_invest', player: 0, manager: 0, investor: 0, via: 'share' })
    expect(s.pending?.kind).not.toBe('firms_consent')
    expect(s.players[0]!.firm!.shares).toEqual([0, 0])
  })
  it('E5: two emergency investments lower Value by 2', () => {
    let s = base([0], 5, 0, 0, 0, { kind: 'hobnob' }, (s) => { give(s, 1, 2) }) // expenses 6, has 0 -> needs 2 investments (£10)
    s = act(s, { type: 'emergency_invest', player: 0, manager: 0, investor: 1, via: 'share' })
    s = act(s, { type: 'consent', player: 1 })
    expect(s.pending?.kind).toBe('firms_emergency') // £5 < expenses £7 (6 value +... shares)
    s = act(s, { type: 'emergency_invest', player: 0, manager: 0, investor: 1, via: 'share' })
    s = act(s, { type: 'consent', player: 1 })
    expect(s.players[0]!.firm!.valueIndex).toBe(3)
  })
  it('E6: emergency investment into a firm with 10 shares creates no new share but still pays', () => {
    let s = base(Array(10).fill(0), 0, 0, 0, 0, { kind: 'hobnob' }, (s) => { give(s, 1, 2) })
    // expenses = max(10, 1) = 10; two investments = £10
    s = act(s, { type: 'emergency_invest', player: 0, manager: 0, investor: 1, via: 'share' })
    s = act(s, { type: 'consent', player: 1 })
    s = act(s, { type: 'emergency_invest', player: 0, manager: 0, investor: 1, via: 'share' })
    s = act(s, { type: 'consent', player: 1 })
    expect(s.players[0]!.firm!.shares).toHaveLength(10)
  })
  it('E7: emergency merger: the other firm first pays its own expenses, then covers the debtor\'s; primary = highest value', () => {
    let s = revenue((s) => {
      s.players[0]!.firm = mkFirm(0, [0], { valueIndex: 1, london: 0, strategy: { kind: 'hobnob' }, tradeInitiative: 0 })
      s.players[1]!.firm = mkFirm(1, [1, 1], { valueIndex: 3, london: 10, strategy: { kind: 'hobnob' } })
    })
    expect(s.pending).toMatchObject({ kind: 'firms_emergency', player: 0 })
    const em = legalActions(s).find((a) => a.type === 'emergency_merge')!
    expect(em.primary).toBe(1)
    s = act(s, em as A)
    while (s.pending?.kind === 'firms_consent') s = act(s, { type: 'consent', player: s.pending.player! })
    expect(s.players[0]!.firm).toBeNull()
    // partner pays max(2 shares, value 4) = 4 first; the debtor owed max(1, 2) = 2: 10 - 4 - 2 = 4 remain
    expect(s.players[1]!.firm!.london).toBe(4)
    expect([...s.players[1]!.firm!.shares].sort()).toEqual([0, 1, 1])
  })
  it('E8: an emergency merger is impossible if the partner cannot pay for itself', () => {
    const s = revenue((s) => {
      s.players[0]!.firm = mkFirm(0, [0], { valueIndex: 1, london: 0, strategy: { kind: 'hobnob' }, tradeInitiative: 0 })
      s.players[1]!.firm = mkFirm(1, [1, 1], { valueIndex: 3, london: 3, strategy: { kind: 'hobnob' } })
    })
    expect(legalActions(s).some((a) => a.type === 'emergency_merge')).toBe(false)
  })
})

describe('Firm Dividends (p42)', () => {
  const rev = (mut: (s: GameState) => void) => revenue((s) => { mut(s) })
  it('V1: p42 example #1 — £4 per dividend (3 shares + manager), 3 dividends: Green £6, Pink £3, Blue £3; marker 12; remainder to London', () => {
    let s = rev((s) => {
      putShip(s, 0, 0, 'firm:0'); putShip(s, 1, 0, 'firm:0')
      s.players[0]!.firm = mkFirm(0, [0, 1, 2], { valueIndex: 4, london: 0, india: 20, strategy: { kind: 'sail', zone: 'S', bid: 4 } })
    })
    expect(s.players[0]!.firm!.india).toBe(13)
    s = act(s, { type: 'dividend', player: 0, count: 3, forgo: {} })
    expect(s.players.slice(0, 3).map((p) => p.cash)).toEqual([6, 3, 3])
    expect(s.players[0]!.firm).toMatchObject({ dividend: 12, india: 0, london: 1 })
  })
  it('V2: the manager is paid as if holding one extra share; all dividend cash comes from India only', () => {
    let s = rev((s) => { s.players[0]!.firm = mkFirm(0, [1, 2], { valueIndex: 0, london: 50, india: 12, strategy: { kind: 'sail', zone: 'W', bid: 1 } }) })
    // expenses: 2 shares vs value 1 => 2, paid from London first
    expect(s.players[0]!.firm).toMatchObject({ london: 48, india: 12 })
    expect(() => act(s, { type: 'dividend', player: 0, count: 5, forgo: {} })).toThrow() // 5*(2+1)=15 > India 12
    s = act(s, { type: 'dividend', player: 0, count: 4, forgo: {} })
    expect(s.players.map((p) => p.cash)).toEqual([4, 4, 4, 0])
    expect(s.players[0]!.firm!.london).toBe(48) // London untouched, India emptied and swept
  })
  it('V3: p42 optional dividends — Blue (2 + Manager) and Yellow (2), £8: Blue forgoes a share twice, Blue and Yellow £4 each', () => {
    let s = rev((s) => {
      s.players[0]!.firm = mkFirm(0, [0, 0, 1, 1], { valueIndex: 0, london: 4, india: 8, strategy: { kind: 'sail', zone: 'W', bid: 1 } })
    })
    // expenses = max(4 shares, value 1) = 4 from London first; India still 8
    expect(s.players[0]!.firm).toMatchObject({ london: 0, india: 8 })
    expect(() => act(s, { type: 'dividend', player: 0, count: 2, forgo: {} })).toThrow() // normal dividend £5 each: 10 > 8
    s = act(s, { type: 'dividend', player: 0, count: 2, forgo: { 0: 2 } })
    expect(s.pending?.kind).not.toBe('firms_dividend')
    expect(s.players[0]!.cash).toBe(4) // Blue: 2 shares*2 dividends + manager 2 - forgone 2 = 4
    expect(s.players[1]!.cash).toBe(4) // Yellow
    expect(s.players[0]!.firm!.dividend).toBe(8)
  })
  it('V3b: a non-manager shareholder who forgoes needs to consent; refusal prevents that payment plan', () => {
    let s = rev((s) => {
      s.players[0]!.firm = mkFirm(0, [0, 1, 1], { valueIndex: 0, london: 3, india: 8, strategy: { kind: 'sail', zone: 'W', bid: 1 } })
    })
    s = act(s, { type: 'dividend', player: 0, count: 2, forgo: { 1: 2 } }) // cost 2*4 - 2 = 6
    expect(s.pending).toMatchObject({ kind: 'firms_consent', player: 1 })
    const r = act(s, { type: 'refuse', player: 1 })
    expect(r.pending?.kind).toBe('firms_dividend') // asked again
    s = act(s, { type: 'consent', player: 1 })
    expect(s.players[1]!.cash).toBe(2)
    expect(s.players[0]!.firm!.dividend).toBe(6)
  })
  it('V4: cannot forgo more payments than shares x dividends; manager\'s own bonus is not forgoable', () => {
    const s = rev((s) => { s.players[0]!.firm = mkFirm(0, [0, 1], { valueIndex: 0, london: 3, india: 20, strategy: { kind: 'sail', zone: 'W', bid: 1 } }) })
    expect(() => act(s, { type: 'dividend', player: 0, count: 2, forgo: { 1: 3 } })).toThrow()
  })
  it('V5: the recorded total is the cash actually paid (dividend cube on the Company Balance track); remainder of India moves to London', () => {
    let s = rev((s) => { s.players[0]!.firm = mkFirm(0, [0, 1], { valueIndex: 0, london: 3, india: 10, strategy: { kind: 'sail', zone: 'E', bid: 1 } }) })
    s = act(s, { type: 'dividend', player: 0, count: 2, forgo: {} }) // 2 * 3 = 6
    expect(s.players[0]!.firm).toMatchObject({ dividend: 6, india: 0 })
    expect(s.players[0]!.firm!.london).toBe(1 + 4)
  })
  it('V6: Hobnob firm pays expenses but no dividends and keeps its previous dividend marker', () => {
    const s = rev((s) => { s.players[0]!.firm = mkFirm(0, [0, 1], { valueIndex: 0, london: 5, india: 3, dividend: 7, strategy: { kind: 'hobnob' } }) })
    expect(s.pending?.kind).not.toBe('firms_dividend')
    expect(s.players[0]!.firm!.dividend).toBe(7)
    expect(s.players[1]!.cash).toBe(0)
    expect(s.players[0]!.firm).toMatchObject({ london: 6, india: 0 }) // expenses 2, remaining India moved to London
  })
  it('V7: a firm that sailed and paid nothing (or had nothing) gets the marker on zero (disreputable)', () => {
    const s = rev((s) => { s.players[0]!.firm = mkFirm(0, [0], { valueIndex: 0, london: 5, india: 0, dividend: 9, strategy: { kind: 'sail', zone: 'W', bid: 1 } }) })
    expect(s.players[0]!.firm!.dividend).toBe(0)
    let t = rev((s) => { s.players[0]!.firm = mkFirm(0, [0], { valueIndex: 0, london: 5, india: 4, dividend: 9, strategy: { kind: 'sail', zone: 'W', bid: 1 } }) })
    t = act(t, { type: 'dividend', player: 0, count: 0, forgo: {} })
    expect(t.players[0]!.firm!.dividend).toBe(0)
  })
  it('V8: ordering — firms in initiative order, then all other firms by Manager\'s windows, then clockwise from the Prime Minister', () => {
    const t = stateAt({ scenario: '1813', players: 4 }, 'upkeep', 'start', (s) => {
      for (const p of s.players) p.firm = null
      s.parliament.pm = 3
      for (const e of Object.values(s.enterprises)) if (e.kind === 'luxury' || e.kind === 'prestige') e.owner = null
      s.prizes = s.prizes.map(() => [])
      s.players[0]!.firm = mkFirm(0, [0], { tradeInitiative: 2 })
      s.players[1]!.firm = mkFirm(1, [1], { tradeInitiative: -3 })
      s.players[2]!.firm = mkFirm(2, [2])
      s.players[3]!.firm = mkFirm(3, [3])
    })
    expect(firmRevenueOrder(t)).toEqual([1, 0, 3, 2])
    // windows tie-break: give player 2 a prize slot with windows
    t.prizes[2] = [2]
    expect(firmRevenueOrder(t)).toEqual([1, 0, 2, 3])
  })
  it('V9: firm expenses and dividends happen at the start of Revenue, before the Company pays its expenses', () => {
    const s = revenue((s) => {
      s.players[0]!.firm = mkFirm(0, [0], { valueIndex: 0, london: 5, india: 4, strategy: { kind: 'sail', zone: 'W', bid: 1 } })
      s.company.balance = 40
    })
    expect(s.phase).toBe('revenue')
    expect(s.pending?.kind).toBe('firms_dividend')
    expect(s.company.balance).toBe(40) // Company has not paid anything yet
  })
})

describe('Firms and Storms (p42)', () => {
  it('W1: firm ships count as being in the strategy\'s sea zone; Hobnob or no strategy: unaffected', () => {
    const s = stateAt({ scenario: '1813', players: 4 }, 'events', 'start', (s) => {
      for (const sh of Object.values(s.ships)) sh.location = 'yard'
      putShip(s, 0, 0, 'firm:0'); putShip(s, 1, 1, 'firm:1'); putShip(s, 2, 2, 'firm:2')
      s.players[0]!.firm = mkFirm(0, [0], { strategy: { kind: 'sail', zone: 'E', bid: 1 } })
      s.players[1]!.firm = mkFirm(1, [1], { strategy: { kind: 'hobnob' } })
      s.players[2]!.firm = mkFirm(2, [2], { strategy: null })
    })
    const [a, b, c] = [0, 1, 2].map((i) => yards(s)[i]!.ship!)
    expect(stormZoneOf(s, s.ships[a!]!.location)).toBe('E')
    expect(stormZoneOf(s, s.ships[b!]!.location)).toBeNull()
    expect(stormZoneOf(s, s.ships[c!]!.location)).toBeNull()
  })
  it('W2: a storm in the strategy zone rolls for the firm ship (fatigue / sinking back to its yard); another zone and Hobnob do nothing', () => {
    const mk = (zone: SeaZone, strat: FirmState['strategy']) => {
      const s = stateAt({ scenario: '1813', players: 4 }, 'events', 'start', (s) => {
        for (const sh of Object.values(s.ships)) { sh.location = 'yard'; sh.fatigued = false }
        putShip(s, 0, 0, 'firm:0')
        s.players[0]!.firm = mkFirm(0, [0], { strategy: strat })
      })
      void zone
      return s
    }
    const s1 = mk('E', { kind: 'sail', zone: 'E', bid: 1 })
    const g1 = new Game(structuredClone(s1))
    dice([5])
    resolveStorms(g1, ['E'])
    vi.restoreAllMocks()
    expect(g1.s.ships[yards(g1.s)[0]!.ship!]!.location).toBe('yard') // 5-6 sinks
    const g2 = new Game(structuredClone(s1))
    dice([5])
    resolveStorms(g2, ['W'])
    vi.restoreAllMocks()
    expect(g2.s.ships[yards(g2.s)[0]!.ship!]!.location).toBe('firm:0')
    const s3 = mk('E', { kind: 'hobnob' })
    const g3 = new Game(structuredClone(s3))
    dice([5])
    resolveStorms(g3, ['E', 'S', 'W'])
    vi.restoreAllMocks()
    expect(g3.s.ships[yards(g3.s)[0]!.ship!]!.location).toBe('firm:0')
  })
})

describe('Value track (charter image)', () => {
  it('C1: -1, 0, 1/2, 1/2, 1, 1, 1, 1 1/2, 1 1/2, 2 over spaces 1..10 (punchboard back, sheet 1)', () => {
    expect(VALUE_HALVES.map((h) => h / 2)).toEqual([-1, 0, 0.5, 0.5, 1, 1, 1, 1.5, 1.5, 2])
  })
})
