import { describe, expect, it } from 'vitest'
import { Game } from '../src/game.js'
import { apply, legalActions, newGame, run } from '../src/engine.js'
import { checkInvariants } from '../src/invariants.js'
import { companyExpenses } from '../src/phases/revenue.js'
import { applyFailureCard, powerAward, windowsOf } from '../src/phases/final.js'
import { firmVpPerShare } from '../src/phases/econ_firm.js'
import { sharesOf } from '../src/mech/basic.js'
import type { FirmState, GameState, Phase } from '../src/types.js'

function at(phase: Phase, mut?: (s: GameState) => void, scenario: '1710' | '1758' | '1813' = '1710', players = 4): GameState {
  const s = newGame({ scenario, players, seed: 11 })
  s.pending = null
  s.phase = phase
  s.step = 'start'
  s.ctx = {}
  s.log.length = 0
  mut?.(s)
  return s
}
function go(s: GameState): GameState {
  run(new Game(s))
  return s
}
/** zero out expense sources so tests can set them precisely */
function clean(s: GameState): void {
  for (const a of ['bombay', 'madras', 'bengal'] as const) s.armies[a].pieces = []
  for (const sh of Object.values(s.ships)) sh.location = 'yard'
  s.extraShips = { W: 0, S: 0, E: 0 }
  s.companyShips = { W: 0, S: 0, E: 0 }
  s.offices.superintendent_china.ships = 0
  s.company.debt = 0
}

describe('bonuses', () => {
  it('pays £1 per fitted shipyard and non-invested workshop', () => {
    const s = at('bonuses', (s) => {
      for (const e of Object.values(s.enterprises)) e.owner = null
      for (const sh of Object.values(s.ships)) sh.location = 'yard'
      const ys = Object.values(s.enterprises).filter((e) => e.kind === 'shipyard').slice(0, 2)
      ys[0]!.owner = 0
      ys[1]!.owner = 0
      s.ships[ys[0]!.ship!]!.location = 'W'
      const ws = Object.values(s.enterprises).filter((e) => e.kind === 'workshop').slice(0, 2)
      ws[0]!.owner = 0
      ws[1]!.owner = 0
      ws[1]!.invested = true
      s.players.forEach((p) => (p.cash = 0))
    })
    go(s)
    expect(s.players[0]!.cash).toBe(2)
    expect(s.phase).not.toBe('bonuses')
  })
  it('Inclosure Acts pays prize members', () => {
    const s = at('bonuses', (s) => {
      s.players.forEach((p) => (p.cash = 0))
      s.prizes = [[], [1, 1], [], [2], []]
      s.company.passedLaws.push('law_inclosure_acts')
    })
    go(s)
    expect(s.players[1]!.cash).toBeGreaterThanOrEqual(2)
    expect(s.players[2]!.cash).toBeGreaterThanOrEqual(1)
  })
})

describe('revenue', () => {
  it('expenses count debt, officers, regiments, ships (not commanders/alliances)', () => {
    const s = at('revenue', (s) => {
      clean(s)
      s.company.debt = 2
      s.armies.bengal = { commander: 0, pieces: [{ kind: 'officer', owner: 1, exhausted: false }, { kind: 'regiment', exhausted: true }, { kind: 'alliance', id: 'awadh', exhausted: false }] }
      s.extraShips.W = 1
      s.companyShips.E = 1
      s.offices.superintendent_china.ships = 2
    })
    expect(companyExpenses(s).total).toBe(2 + 2 + 4)
    s.company.passedLaws.push('law_sepoy_recruitment', 'law_company_aids_government')
    expect(companyExpenses(s).total).toBe(4 + 1 + 4)
  })
  it('pays expenses from the balance without loans; expectations met', () => {
    const s = go(at('revenue', (s) => {
      clean(s)
      s.company.debt = 1
      s.company.balance = 20
      s.company.standing = 4 // expectations 10
      s.chairman = null
      s.offices.chairman.holder = null
      s.chairmanShare = false
    }))
    expect(s.company.balance).toBe(19)
    expect(s.company.standing).toBe(4)
    expect(s.phase).not.toBe('revenue')
  })
  it('emergency loans: 2 loans, balance zero, standing -1 (embarrassment) -1 (expectations)', () => {
    const s = go(at('revenue', (s) => {
      clean(s)
      s.company.passedLaws = []
      s.armies.bengal.pieces = Array.from({ length: 12 }, () => ({ kind: 'regiment', exhausted: false }) as const)
      s.company.balance = 3 // need 9 more -> 2 loans
      s.company.debt = 0
      s.company.standing = 5
    }))
    expect(s.company.debt).toBe(2)
    expect(s.company.balance).toBe(0)
    expect(s.company.standing).toBe(3)
  })
  it('three loans lower Standing by two; debt capped at the track end', () => {
    const s = go(at('revenue', (s) => {
      clean(s)
      s.company.passedLaws = []
      s.company.debt = 0
      s.armies.bengal.pieces = Array.from({ length: 16 }, () => ({ kind: 'regiment', exhausted: false }) as const)
      s.company.balance = 0
      s.company.standing = 6
    }))
    expect(s.company.debt).toBe(4)
    expect(s.company.standing).toBe(3) // 6 -2 loans(4) -1 expectations
  })
  it('Royal Protection: the Chairman may discard it to avoid loans', () => {
    let s = at('revenue', (s) => {
      clean(s)
      s.company.passedLaws = ['law_royal_protection']
      s.armies.bengal.pieces = Array.from({ length: 12 }, () => ({ kind: 'regiment', exhausted: false }) as const)
      s.company.balance = 3
      s.company.standing = 5
    })
    go(s)
    expect(s.pending?.kind).toBe('econ_royal_protection')
    expect(s.pending!.player).toBe(s.chairman)
    const opts = legalActions(s)
    s = apply(s, opts.find((o) => o.type === 'discard_royal_protection')!).state
    expect(s.company.passedLaws).not.toContain('law_royal_protection')
    expect(s.company.debt).toBe(0)
    expect(s.company.standing).toBe(4) // only the expectations penalty
  })
  it('Royal Protection declined: loans taken', () => {
    let s = at('revenue', (s) => {
      clean(s)
      s.company.passedLaws = ['law_royal_protection']
      s.armies.bengal.pieces = Array.from({ length: 7 }, () => ({ kind: 'regiment', exhausted: false }) as const)
      s.company.balance = 0
      s.company.standing = 5
    })
    go(s)
    s = apply(s, legalActions(s).find((o) => o.type === 'take_loans')!).state
    expect(s.company.debt).toBe(2)
    expect(s.company.passedLaws).toContain('law_royal_protection')
  })
  it('Calico Acts lowers the balance by £1 per £7 unless deregulated', () => {
    const s = go(at('revenue', (s) => {
      clean(s)
      s.company.passedLaws = ['law_calico_acts']
      s.company.balance = 23
      s.company.standing = 4
      s.chairman = null
      s.offices.chairman.holder = null
      s.chairmanShare = false
    }))
    expect(s.company.balance).toBe(20)
  })
  it('dividends: chairman pays, players take per share, Public Enthusiasm', () => {
    let s = at('revenue', (s) => {
      clean(s)
      s.company.passedLaws = []
      s.company.balance = 30
      s.company.standing = 3 // expectations 8
      s.players.forEach((p) => (p.cash = 0))
    })
    go(s)
    expect(s.pending?.kind).toBe('econ_dividends')
    const cost = s.pending!.data.cost as number
    const before = s.players.map((p) => sharesOf(s, p.id))
    s = apply(s, { type: 'pay_dividends', player: s.chairman!, count: 3 }).state
    expect(s.company.balance).toBe(30 - 3 * cost)
    s.players.forEach((p, i) => expect(p.cash).toBe(before[i]! * 3))
    expect(s.company.standing).toBe(cost * 3 > 8 ? 4 : 3)
    expect(s.phase).not.toBe('revenue')
  })
  it('dividend count is bounded by the balance', () => {
    const s = at('revenue', (s) => {
      clean(s)
      s.company.passedLaws = []
      s.company.balance = 12
      s.company.standing = 4
    })
    go(s)
    const max = s.pending!.data.max as number
    expect(() => apply(s, { type: 'pay_dividends', player: s.chairman!, count: max + 1 })).toThrow()
  })
  it('reaching F fails the company and goes to Final Scoring', () => {
    const s = go(at('revenue', (s) => {
      clean(s)
      s.company.passedLaws = []
      s.company.standing = 1
      s.company.balance = 0
      s.armies.bengal.pieces = [{ kind: 'regiment', exhausted: false }]
    }))
    expect(s.companyFailed).toBe(true)
    expect(['final', 'over']).toContain(s.phase)
  })
})

describe('upkeep & refresh', () => {
  it('pays automatically when affordable, refreshes the board', () => {
    const s = go(at('upkeep', (s) => {
      s.prizes = [[], [0], [0, 1], [], []]
      s.players[0]!.cash = 10
      s.players[1]!.cash = 10
      const o = Object.values(s.orders)[0]!
      o.writer = { player: 2, presidency: 'bengal' }
      o.filled = true
      s.extraShips = { W: 2, S: 0, E: 1 }
      s.armies.bengal.pieces = [{ kind: 'regiment', exhausted: true }, { kind: 'alliance', id: 'awadh', exhausted: false }, { kind: 'officer', owner: 1, exhausted: true }]
      s.turn = 1
      s.finalTurn = 5
    }))
    expect(s.players[0]!.cash).toBe(10 - 1 - 2)
    expect(s.players[1]!.cash).toBe(10 - 2)
    expect(Object.values(s.orders).every((o) => !o.writer && !o.filled)).toBe(true)
    expect(s.extraShips).toEqual({ W: 0, S: 0, E: 0 })
    expect(s.armies.bengal.pieces.map((p) => p.exhausted)).toEqual([false, true, false])
    expect(s.turn).toBe(2)
  })
  it('unpaid upkeep returns the member and loses the VP', () => {
    let s = at('upkeep', (s) => {
      s.prizes = [[], [], [], [0, 1], [0]] // upkeep 3 (+3 for p0... ) + 4
      s.players[0]!.cash = 4
      s.players[0]!.vp = 20
      s.players[1]!.cash = 9
    })
    go(s)
    expect(s.pending?.kind).toBe('econ_upkeep')
    const opts = legalActions(s)
    expect(opts.length).toBeGreaterThan(0)
    // keep only the £4 member? legal keeps: [..,1,0] (cost3) or [..,0,1] (cost4)
    const keepPrize5 = opts.find((o) => o.keep[4] === 1)!
    s = apply(s, keepPrize5).state
    expect(s.prizes[3]).not.toContain(0)
    expect(s.prizes[4]).toContain(0)
    expect(s.players[0]!.vp).toBe(20 - 8)
    expect(s.players[0]!.cash).toBe(0)
    expect(s.phase).not.toBe('upkeep')
  })
  it('rejects a non-maximal keep when cash remains', () => {
    const s = at('upkeep', (s) => {
      s.prizes = [[], [], [], [], [0, 0]]
      s.players[0]!.cash = 5
    })
    go(s)
    expect(() => apply(s, { type: 'pay_upkeep', player: 0, keep: [0, 0, 0, 0, 0] })).toThrow()
    expect(() => apply(s, { type: 'pay_upkeep', player: 0, keep: [0, 0, 0, 0, 1] })).not.toThrow()
  })
  it('final turn skips Refresh and goes to Final Scoring', () => {
    const s = go(at('upkeep', (s) => {
      s.turn = s.finalTurn
      s.extraShips = { W: 2, S: 0, E: 0 }
    }))
    expect(s.extraShips.W).toBe(2)
    expect(['final', 'over', 'econ_retire'].includes(s.phase) || s.pending?.kind === 'econ_retire').toBe(true)
  })
})

describe('final scoring', () => {
  const quiet = (s: GameState) => {
    for (const e of Object.values(s.enterprises)) e.owner = null
    s.players.forEach((p) => {
      p.vp = 0
      p.trophies = 0
      p.lawTokens = 0
      p.blackmail = []
    })
    s.court = []
    s.chairmanShare = false
    s.pensioners = []
    for (const o of Object.values(s.offices)) o.holder = null
    s.chairman = null
  }
  it('power award tie rules', () => {
    const s = at('final', (s) => {
      quiet(s)
      s.parliament.pm = 0
      s.players[1]!.trophies = 5
    })
    // pm has 2, p1 has 5 -> p1 first (turn<=3: 3 vp), p0 second 1 vp
    expect(Object.fromEntries(powerAward(s, 3))).toEqual({ 1: 3, 0: 1 })
    s.players[2]!.trophies = 5
    expect(Object.fromEntries(powerAward(s, 3))).toEqual({ 1: 1, 2: 1 })
    s.players[2]!.trophies = 2
    s.players[3]!.trophies = 2
    s.players[1]!.trophies = 5
    expect(Object.fromEntries(powerAward(s, 5))).toEqual({ 1: 5 })
    expect(Object.fromEntries(powerAward(s, 8))).toEqual({ 1: 8 })
  })
  it('success: shares score, ranking with winner set', () => {
    const s = go(at('final', (s) => {
      quiet(s)
      s.turn = s.finalTurn = 5
      s.parliament.pm = 2
      s.court = [0, 0, 1]
      s.company.shareValue = 2
      s.players[3]!.trophies = 4
    }))
    expect(s.phase).toBe('over')
    // p0 +4 shares; p1 +2; p3 power award 5 (4 trophies); p2 (pm, power 2) ties p0 for second: nothing
    expect(s.players.map((p) => p.vp)).toEqual([4, 2, 0, 5])
    expect(s.winner).toEqual([3])
  })
  it('failure: shares negative, workshops +1, failure card applies', () => {
    const s = go(at('final', (s) => {
      quiet(s)
      s.companyFailed = true
      s.turn = 3
      s.court = [0, 1]
      s.company.shareValue = 1
      const w = Object.values(s.enterprises).find((e) => e.kind === 'workshop')!
      w.owner = 1
    }))
    expect(s.phase).toBe('over')
    expect(s.log.some((l) => l.text.startsWith('Company failure card'))).toBe(true)
    expect(s.winner).toHaveLength(1)
  })
  it('final retirement offers a decision when pensioners exist and can be skipped', () => {
    let s = at('final', (s) => {
      quiet(s)
      s.turn = s.finalTurn
      s.pensioners = [1]
      s.players[1]!.cash = 5
    })
    go(s)
    expect(s.pending?.kind).toBe('econ_retire')
    const opts = legalActions(s)
    expect(opts.some((o) => o.type === 'retire' && o.prize === 1)).toBe(true)
    s = apply(s, opts.find((o) => o.type === 'retire' && o.prize === 1 && o.useDiscounts === false)!).state
    expect(s.phase).toBe('over')
    expect(s.prizes[1]).toContain(1)
    expect(s.players[1]!.cash).toBe(1) // cost 4 prize
  })
  it('invariants hold after the whole sequence', () => {
    const s = go(at('revenue'))
    expect(checkInvariants(s)).toEqual([])
  })
})

describe('econ review fixes', () => {
  it('failure during Revenue goes straight to Final Scoring (engine interrupts; no dividends)', () => {
    const s = go(at('revenue', (s) => {
      clean(s)
      s.company.passedLaws = []
      s.company.standing = 1
      s.company.balance = 0
      s.armies.bengal.pieces = [{ kind: 'regiment', exhausted: false }]
    }))
    expect(s.log.some((l) => l.text.includes('Company failure: proceeding to Final Scoring'))).toBe(true)
    expect(s.phase).toBe('over')
  })
  it('firm value track VP: -1, 0, 1/2, 1/2, 1, 1, 1, 1 1/2, 1 1/2, 2', () => {
    const vp = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => firmVpPerShare({ valueIndex: i } as FirmState))
    expect(vp).toEqual([-1, 0, 0.5, 0.5, 1, 1, 1, 1.5, 1.5, 2])
  })
  it('Scottish Castle counts 2 window icons for tie-breaks', () => {
    const s = at('final', (s) => {
      for (const e of Object.values(s.enterprises)) e.owner = null
      s.enterprises['ent_scottish_castle'] = { id: 'ent_scottish_castle', kind: 'prestige', type: 'social', owner: 0 }
    })
    expect(windowsOf(s, 0)).toBe(2)
  })
  it('British Despots counts Governors removed by Region Loss recorded by the events module', () => {
    const s = at('final', (s) => {
      s.players.forEach((p) => (p.vp = 10))
      for (const o of Object.values(s.offices)) o.holder = null
      s.offices.governor_bengal.inPlay = true
      s.offices.governor_bengal.holder = 1
      s.ext.events = { lostGovernors: [{ turn: s.turn, player: 2, region: 'bengal' }, { turn: s.turn - 1, player: 2, region: 'madras' }] }
    })
    applyFailureCard(new Game(s), 'british_despots_of_india')
    expect(s.players.map((p) => p.vp)).toEqual([10, 8, 8, 10])
  })
})
