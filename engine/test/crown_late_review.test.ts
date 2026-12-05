// crown_late independent review (task id: crown_late_review): oracles transcribed by the reviewer from the handbook page images
// (crown_p14.png, crown_p15.png, crown_p16.png), driven through the engine (run / apply), independent of crown_late.test.ts.
import { describe, expect, it } from 'vitest'
import { apply, legalActions, newGame, run } from '../src/engine.js'
import { Game } from '../src/game.js'
import { LAWS, DIAL } from '../src/data/index.js'
import { crownSeat, cubesOf } from '../src/crown/index.js'
import { PLAN_LAW_ID, crownVotePlan, policyCrownTotal, treasuryVotes } from '../src/crown/late.js'
import { climateShift } from '../src/crown/cards.js'
import type { Action, Climate, GameConfig, GameState, Phase } from '../src/types.js'

function crownGame(cfg: Partial<GameConfig> = {}): GameState {
  let s = newGame({ scenario: '1710', players: 2, seed: 7, crown: true, ...cfg })
  while (s.phase === 'setup') s = apply(s, legalActions(s)[0]!).state
  return s
}
function at(s: GameState, phase: Phase, step: string, ctx: Record<string, unknown> = {}, g?: Game): GameState {
  s.pending = null
  s.phase = phase
  s.step = step
  s.ctx = ctx
  run(g ?? new Game(s))
  return s
}
const humanOf = (s: GameState): number => s.crown!.humans[0]!
const rig = (g: Game, dice: number[] = []): void => {
  const q = [...dice]
  g.d6 = () => q.shift() ?? 3
}
const stopAfter = (s: GameState, g: Game): void => {
  g.goto = (phase) => {
    s.ext.next = phase
    s.phase = 'over'
  }
}
const lawId = (name: string): string => PLAN_LAW_ID[name.toLowerCase().replace(/[^a-z0-9]/g, '')]!
const lastDecision = (s: GameState, kind: string): Action | undefined => {
  const e = [...s.log].reverse().find((l) => l.text === `Crown decides ${kind}`)
  return e?.data?.action as Action | undefined
}
function clearEnterprises(s: GameState, p: number): void {
  for (const e of Object.values(s.enterprises)) if (e.owner === p) e.owner = null
}

// ───────────── oracle: Climate Shift (p15) ─────────────
describe('review: Climate Shift grid (p15)', () => {
  const oracle = (climate: number, standing: number, succ: number): number => {
    const fail = 6 - succ
    let c = climate
    const right = () => (c = Math.min(4, c + 1))
    const left = () => (c = Math.max(0, c - 1))
    if (succ >= standing) right()
    if (succ > standing) right()
    if (fail <= standing) left()
    if (fail < standing) left()
    return c
  }
  it('every Standing 1..7 x successes 0..6 x start climate', () => {
    for (let standing = 1; standing <= 7; standing++) {
      for (let succ = 0; succ <= 6; succ++) {
        for (let climate = 0; climate <= 4; climate++) {
          const s = crownGame()
          s.company.standing = standing
          s.crown!.climate = climate as Climate
          const g = new Game(s)
          // successes = dice showing 1-2; failures 3-4; catastrophic 5-6 (both count as failures)
          rig(g, [...Array(succ).fill(1), ...Array(6 - succ).fill(succ % 2 ? 5 : 4)])
          climateShift(g)
          expect(s.crown!.climate, `standing ${standing} succ ${succ} from ${climate}`).toBe(oracle(climate, standing, succ))
        }
      }
    }
  })
})

// ───────────── oracle: treasury votes (p14) ─────────────
describe('review: treasury votes chart (p14)', () => {
  it('0..60', () => {
    for (let c = 0; c <= 60; c++) {
      const exp = c <= 3 ? 0 : c <= 6 ? 1 : c <= 10 ? 2 : c <= 14 ? 3 : 4
      expect(treasuryVotes(c), `£${c}`).toBe(exp)
    }
  })
})

// ───────────── oracle: Chairman dividends (p14) ─────────────
describe('review: Chairman dividends end to end (p14)', () => {
  const LEAVE = [0, 2, 4, 6, 8]
  it('climate x balance x share count', () => {
    for (let climate = 0; climate <= 4; climate++) {
      for (const crownShares of [1, 3]) {
        for (let balance = 0; balance <= 45; balance += 1) {
          const s = crownGame()
          const c = crownSeat(s)
          s.offices.chairman.holder = c
          s.chairman = c
          s.chairmanShare = true
          s.court = [...Array(crownShares).fill(c), humanOf(s)]
          const cost = s.court.length + 1
          s.company.balance = balance
          s.company.standing = 4
          s.crown!.climate = climate as Climate
          s.crown!.cubes = { crown: 12, humans: { [humanOf(s)]: 0 } }
          const g = new Game(s)
          stopAfter(s, g)
          at(s, 'revenue', 'dividends', {}, g)
          const max = Math.floor(balance / cost)
          const want = max < 1 ? 0 : Math.min(max, Math.max(1, Math.floor((balance - LEAVE[climate]!) / cost)))
          expect(balance - s.company.balance, `climate ${climate} balance ${balance} cost ${cost}`).toBe(want * cost)
        }
      }
    }
  })
})

// ───────────── oracle: Voting Plan (p16), end to end ─────────────
describe('review: Voting Plan, the Crown actually votes (p16)', () => {
  // climates bull stag lion bear peacock = 0..4; FOR icons per row (transcribed from crown_p16.png)
  const ICONS: Record<string, number[]> = {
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
  // conditional rows with NO condition true (empty board): the printed "Otherwise" side
  const OTHERWISE: Record<string, 'for' | 'against'> = {
    'Board of Control': 'against',
    'Calico Acts': 'against',
    'Governor General': 'against',
    'Inclosure Acts': 'against',
    'Masses Demand Franchise!': 'for',
    'Military Oversight': 'against',
    'Public Demands Impeachment!': 'against',
    'Relief Demanded for Indian Famine!': 'for',
    'Royal Protection': 'against',
    'Tenure Limits': 'for',
    'War Against France!': 'against',
    'Writer Privileges': 'against',
    'Zamindar Taxes': 'against',
  }
  const emptyBoard = (climate: Climate, law: string, pm: 'crown' | 'human' = 'human'): { s: GameState; g: Game } => {
    const s = crownGame()
    for (const p of s.players) clearEnterprises(s, p.id)
    s.company.standing = 4
    s.crown!.climate = climate
    s.crown!.cubes = { crown: 12, humans: { [humanOf(s)]: 0 } }
    for (const o of Object.keys(s.offices)) (s.offices as Record<string, { holder: number | null }>)[o]!.holder = null
    s.chairman = humanOf(s)
    s.court = []
    s.prizes = s.prizes.map(() => [])
    for (const o of Object.values(s.orders)) o.writer = null
    s.parliament.pm = pm === 'crown' ? crownSeat(s) : humanOf(s)
    s.parliament.current = { lawId: law, policyIndex: -1, support: LAWS[law]!.support ?? 0, votes: {} }
    s.parliament.oppositionLeader = null
    s.players[crownSeat(s)]!.cash = 4 // +1 treasury vote: the Crown can cast something
    const g = new Game(s)
    rig(g, []) // Standing 4 with six failures: failures 6 > 4 -> no shift... (3 = failure)
    return { s, g }
  }
  const vote = (s: GameState, g: Game): Action | undefined => {
    at(s, 'parliament', 'vote_init', { law: s.parliament.current!.lawId, rejected: [], drawn: [] }, g)
    return lastDecision(s, 'parl_vote')
  }
  it('unconditional rows x climates', () => {
    for (const [name, fors] of Object.entries(ICONS)) {
      for (let climate = 0; climate <= 4; climate++) {
        const { s, g } = emptyBoard(climate as Climate, lawId(name))
        const a = vote(s, g)
        expect(a, `${name} ${climate}`).toBeTruthy()
        expect(a!.side, `${name} climate ${climate}`).toBe(fors.includes(climate) ? 'for' : 'against')
      }
    }
  })
  it('conditional rows, no condition true: "Otherwise", in every climate', () => {
    for (const [name, side] of Object.entries(OTHERWISE)) {
      for (let climate = 0; climate <= 4; climate++) {
        const { s, g } = emptyBoard(climate as Climate, lawId(name))
        expect(crownVotePlan(s, lawId(name)), `${name} ${climate}`).toBe(side)
        const a = vote(s, g)
        expect(a!.side, `${name} ${climate}`).toBe(side)
      }
    }
  })
})

// ───────────── oracle: policy marker (p15) ─────────────
describe('review: policy marker Crown total', () => {
  it('tax is multiplied by -1; bonus keeps the sign; power like bonus', () => {
    const s = crownGame()
    const c = crownSeat(s)
    const h = humanOf(s)
    for (const p of s.players) clearEnterprises(s, p.id)
    const free = (kind: string) => Object.values(s.enterprises).filter((e) => e.kind === kind && e.owner === null).map((e) => e.id)
    const w = free('workshop')
    s.enterprises[w[0]!]!.owner = c
    s.enterprises[w[1]!]!.owner = h
    s.enterprises[w[2]!]!.owner = h
    s.enterprises[w[3]!]!.owner = h
    // players 3 workshops vs Crown 1
    const manu = DIAL.filter((d) => d.target === 'manufacturing')
    for (const d of manu) {
      const t = policyCrownTotal(s, d.index)
      if (d.consequence === 'tax') expect(t).toBe(2)
      else expect(t).toBe(-2)
    }
  })
})

// ───────────── conditional rows with the condition TRUE (p16), end to end ─────────────
describe('review: Voting Plan conditions true', () => {
  const base = (law: string, pm: 'crown' | 'human' = 'human'): { s: GameState; g: Game } => {
    const s = crownGame()
    for (const p of s.players) clearEnterprises(s, p.id)
    s.company.standing = 4
    s.crown!.climate = 2 as Climate
    s.crown!.cubes = { crown: 12, humans: { [humanOf(s)]: 0 } }
    for (const o of Object.keys(s.offices)) (s.offices as Record<string, { holder: number | null }>)[o]!.holder = null
    s.chairman = humanOf(s)
    s.court = []
    s.prizes = s.prizes.map(() => [])
    for (const o of Object.values(s.orders)) o.writer = null
    s.parliament.pm = pm === 'crown' ? crownSeat(s) : humanOf(s)
    s.parliament.current = { lawId: law, policyIndex: -1, support: LAWS[law]!.support ?? 0, votes: {} }
    s.players[crownSeat(s)]!.cash = 4
    const g = new Game(s)
    rig(g, [])
    return { s, g }
  }
  const give = (s: GameState, kind: string, owner: number, n: number): string[] => {
    const ids = Object.values(s.enterprises).filter((e) => e.kind === kind && e.owner === null).map((e) => e.id).slice(0, n)
    for (const id of ids) s.enterprises[id]!.owner = owner
    return ids
  }
  const sideOf = (s: GameState, g: Game): unknown => {
    at(s, 'parliament', 'vote_init', { law: s.parliament.current!.lawId, rejected: [], drawn: [] }, g)
    return lastDecision(s, 'parl_vote')?.side
  }
  it('Crown PM: Board of Control, Military Oversight, Impeachment, War Against France are FOR', () => {
    for (const n of ['Board of Control', 'Military Oversight', 'Public Demands Impeachment!', 'War Against France!']) {
      const { s, g } = base(lawId(n), 'crown')
      expect(sideOf(s, g), n).toBe('for')
    }
  })
  it('Calico Acts: most workshops (ties count, at least one)', () => {
    const a = base(lawId('Calico Acts'))
    give(a.s, 'workshop', crownSeat(a.s), 1)
    give(a.s, 'workshop', humanOf(a.s), 1)
    expect(sideOf(a.s, a.g)).toBe('for')
    const b = base(lawId('Calico Acts'))
    give(b.s, 'workshop', crownSeat(b.s), 1)
    give(b.s, 'workshop', humanOf(b.s), 2)
    expect(sideOf(b.s, b.g)).toBe('against')
  })
  it('Royal Protection: most luxuries; Masses Demand Franchise: AGAINST with most Rotten Boroughs', () => {
    const a = base(lawId('Royal Protection'))
    give(a.s, 'luxury', crownSeat(a.s), 1)
    expect(sideOf(a.s, a.g)).toBe('for')
    const b = base(lawId('Masses Demand Franchise!'))
    b.s.enterprises['ent_rotten_borough_1']!.owner = crownSeat(b.s)
    expect(sideOf(b.s, b.g)).toBe('against')
  })
  it('Governor General: FOR when the Crown is Director of Trade; Tenure Limits: AGAINST when the Crown is Chairman', () => {
    const a = base(lawId('Governor General'))
    a.s.offices.director_of_trade.holder = crownSeat(a.s)
    expect(sideOf(a.s, a.g)).toBe('for')
    const b = base(lawId('Tenure Limits'))
    b.s.offices.chairman.holder = crownSeat(b.s)
    b.s.chairman = crownSeat(b.s)
    expect(sideOf(b.s, b.g)).toBe('against')
  })
  it('Zamindar Taxes: most Governors; Writer Privileges: most writers on Orders; Inclosure Acts: most prizes', () => {
    const a = base(lawId('Zamindar Taxes'))
    a.s.offices.governor_bengal!.holder = crownSeat(a.s)
    expect(sideOf(a.s, a.g)).toBe('for')
    const b = base(lawId('Writer Privileges'))
    const [o1] = Object.values(b.s.orders)
    o1!.writer = { player: crownSeat(b.s), presidency: 'bengal' }
    expect(sideOf(b.s, b.g)).toBe('for')
    const c = base(lawId('Inclosure Acts'))
    c.s.prizes[0]!.push(crownSeat(c.s))
    expect(sideOf(c.s, c.g)).toBe('for')
  })
})

// ───────────── Game End (p15) table end to end ─────────────
describe('review: solo failure table through Final Scoring', () => {
  const TABLE: Record<string, (number | null)[]> = {
    '1710': [-5, -4, -3, -2, -1, 0, 0, 0],
    '1758': [null, null, -5, -4, -3, -2, -1, null],
    '1813': [null, null, null, null, -4, -3, -2, -1],
  }
  it('every printed cell', () => {
    for (const [sc, row] of Object.entries(TABLE)) {
      for (let turn = 1; turn <= 8; turn++) {
        const s = crownGame({ scenario: sc as GameConfig['scenario'] })
        s.pending = null
        s.turn = turn
        s.companyFailed = true
        s.players.forEach((p) => (p.vp = 20))
        s.phase = 'final'
        s.step = 'rank'
        s.ctx = {}
        run(new Game(s))
        expect(s.players[humanOf(s)]!.vp, `${sc} turn ${turn}`).toBe(20 + (row[turn - 1] ?? 0))
        expect(s.players[crownSeat(s)]!.vp).toBe(20)
      }
    }
  })
})
