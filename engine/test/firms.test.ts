import { describe, expect, it } from 'vitest'
import { apply, legalActions } from '../src/engine.js'
import { checkInvariants } from '../src/invariants.js'
import { supply } from '../src/mech/basic.js'
import { getFirmZone, VALUE_HALVES } from '../src/phases/firms.js'
import { firmRevenueOrder } from '../src/phases/firms_revenue.js'
import { specialRetirementCap } from '../src/phases/firms_final.js'
import type { Action, GameState } from '../src/types.js'
import { stateAt, vacateAll } from './helpers.js'

const mkFirm = (m: number, shares: number[], o: Partial<NonNullable<GameState['players'][0]['firm']>> = {}) => ({
  manager: m, shares, valueIndex: 0, london: 0, india: 0, dividend: null as number | null, strategy: null as any, tradeInitiative: null as number | null, ...o,
})
/** A Firms phase at the start with every player's firm cleared; players 0..3, PM = 0. */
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
    mut(s)
  })
}
const act = (s: GameState, a: Action) => apply(s, a).state
const pass = (s: GameState) => act(s, { type: 'pass', player: s.pending!.player! })
/** pass for everyone until the Strategy step */
function passAll(s: GameState): GameState {
  let n = 0
  while (s.pending?.kind === 'firms_action' && n++ < 50) s = pass(s)
  return s
}
const give = (s: GameState, p: number, shares: number) => { for (let i = 0; i < shares; i++) s.court.push(p) }

describe('value track', () => {
  it('matches the printed charter (-1,0,1/2,1/2,1,1,1,1.5,1.5,2)', () => {
    expect(VALUE_HALVES.map((h) => h / 2)).toEqual([-1, 0, 0.5, 0.5, 1, 1, 1, 1.5, 1.5, 2])
  })
})

describe('Firm Investments', () => {
  it('forming a firm via a mature Company share: £5 London, one share, leftmost value', () => {
    let s = firmsPhase((s) => give(s, 0, 1))
    expect(s.pending?.kind).toBe('firms_action')
    expect(s.pending?.player).toBe(0)
    const before = s.court.length
    s = act(s, { type: 'form_firm', player: 0, via: 'share' })
    expect(s.players[0]!.firm).toMatchObject({ manager: 0, shares: [0], valueIndex: 0, london: 5, india: 0, dividend: null })
    expect(s.court.length).toBe(before - 1)
    expect(checkInvariants(s)).toEqual([])
  })
  it('forming via a workshop flips it to invested', () => {
    let s = firmsPhase((s) => { s.enterprises['ws:1']!.owner = 1 })
    s = pass(s) // player 0 passes
    s = act(s, { type: 'form_firm', player: 1, via: 'workshop' })
    expect(s.enterprises['ws:1']!.invested).toBe(true)
    expect(s.players[1]!.firm!.shares).toEqual([1])
  })
  it('weak Company shares and immature shares cannot be used', () => {
    let s = firmsPhase((s) => { give(s, 0, 1); s.company.standing = 2 })
    expect(() => act(s, { type: 'form_firm', player: 0, via: 'share' })).toThrow(/weak/)
    s = firmsPhase((s) => { give(s, 0, 1); s.immatureShares = [0] })
    expect(() => act(s, { type: 'form_firm', player: 0, via: 'share' })).toThrow(/mature/)
  })
  it('the Chairman slot share cannot be returned', () => {
    const s = firmsPhase((s) => { s.court = s.court.filter((x) => x !== 0); s.chairman = 0; s.chairmanShare = true })
    expect(() => act(s, { type: 'form_firm', player: 0, via: 'share' })).toThrow()
  })
  it('a firm manager cannot form a second firm', () => {
    const s = firmsPhase((s) => { give(s, 0, 2); s.players[0]!.firm = mkFirm(0, [0]) })
    expect(() => act(s, { type: 'form_firm', player: 0, via: 'share' })).toThrow(/already/)
  })
  it('investing needs the manager consent; the firm gains £5 and a share', () => {
    let s = firmsPhase((s) => { give(s, 1, 1); s.players[0]!.firm = mkFirm(0, [0], { london: 3 }) })
    s = pass(s)
    s = act(s, { type: 'invest', player: 1, firm: 0, via: 'share' })
    expect(s.pending).toMatchObject({ kind: 'firms_consent', player: 0 })
    const refused = act(s, { type: 'refuse', player: 0 })
    expect(refused.players[0]!.firm!.london).toBe(3)
    expect(refused.court.filter((x) => x === 1)).toHaveLength(1)
    s = act(s, { type: 'consent', player: 0 })
    expect(s.players[0]!.firm).toMatchObject({ london: 8, shares: [0, 1] })
    expect(s.court.filter((x) => x === 1)).toHaveLength(0)
  })
  it('a full firm still gives £5 but no new share', () => {
    let s = firmsPhase((s) => { give(s, 1, 1); s.players[0]!.firm = mkFirm(0, [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]) })
    s = pass(s)
    s = act(s, { type: 'invest', player: 1, firm: 0, via: 'share' })
    s = act(s, { type: 'consent', player: 0 })
    expect(s.players[0]!.firm!.shares).toHaveLength(10)
    expect(s.players[0]!.firm!.london).toBe(5)
    expect(s.court.filter((x) => x === 1)).toHaveLength(0)
  })
  it('fitting a ship costs £3 and needs the shipyard owner consent', () => {
    let s = firmsPhase((s) => {
      s.players[0]!.firm = mkFirm(0, [0], { london: 7 })
      const y = s.enterprises['ship:' + Object.keys(s.ships)[0]]!
      y.owner = 2
      s.ships[y.ship!]!.location = 'yard'
      s.ctx = {}
    })
    const name = Object.values(s.enterprises).find((e) => e.kind === 'shipyard' && e.owner === 2 && s.ships[e.ship!]!.location === 'yard')!
    s = act(s, { type: 'fit_ship', player: 0, yard: name.id })
    expect(s.pending).toMatchObject({ kind: 'firms_consent', player: 2 })
    s = act(s, { type: 'consent', player: 2 })
    expect(s.ships[name.ship!]!.location).toBe('firm:0')
    expect(s.players[0]!.firm!.london).toBe(4)
  })
  it('buyback pays the Manager of Shipping: £3 unfatigued, £2 fatigued', () => {
    for (const [fat, cost] of [[false, 3], [true, 2]] as const) {
      let s = firmsPhase((s) => {
        s.players[0]!.firm = mkFirm(0, [0], { london: 6 })
        const y = Object.values(s.enterprises).find((e) => e.kind === 'shipyard')!
        y.owner = 0
        s.ships[y.ship!]!.location = 'S'
        s.ships[y.ship!]!.fatigued = fat
        s.offices.manager_of_shipping.treasury = 1
      })
      const y = Object.values(s.enterprises).find((e) => e.kind === 'shipyard' && e.owner === 0)!
      s = act(s, { type: 'buyback', player: 0, ship: y.ship })
      expect(s.players[0]!.firm!.london).toBe(6 - cost)
      expect(s.offices.manager_of_shipping.treasury).toBe(1 + cost)
      expect(s.ships[y.ship!]!.location).toBe('firm:0')
    }
  })
  it('hostile takeover needs a majority of shares; ships, treasury and shares move', () => {
    let s = firmsPhase((s) => {
      s.players[0]!.firm = mkFirm(0, [0, 1, 1, 2, 3], { london: 4, india: 2, valueIndex: 3 })
      const y = Object.values(s.enterprises).find((e) => e.kind === 'shipyard')!
      y.owner = 0
      s.ships[y.ship!]!.location = 'firm:0'
    })
    s = pass(s) // player 0 passes
    // player 1 holds 2 of 5 shares and takes over: needs one more holder's consent
    s = act(s, { type: 'takeover', player: 1, firm: 0 })
    expect(s.pending).toMatchObject({ kind: 'firms_consent' })
    // asked in order of holdings: player 0 (1 share), 2, 3 -> hands: 1 has 2; with player 0's consent 3/5 majority
    s = act(s, { type: 'consent', player: s.pending!.player! })
    expect(s.players[0]!.firm).toBeNull()
    expect(s.players[1]!.firm).toMatchObject({ manager: 1, london: 4, india: 2, valueIndex: 3, shares: [0, 1, 1, 2, 3] })
    const ship = Object.values(s.ships).find((x) => x.location === 'firm:1')
    expect(ship).toBeTruthy()
    expect(checkInvariants(s)).toEqual([])
  })
  it('a takeover fails without majority', () => {
    let s = firmsPhase((s) => { s.players[0]!.firm = mkFirm(0, [0, 0, 0, 1, 2]) })
    s = pass(s); s = pass(s); s = pass(s)
    expect(s.pending!.player).toBe(3)
    s = act(s, { type: 'takeover', player: 3, firm: 0 })
    // p3 has no shares: needs 3 of 5; holders 0 (3 shares) consents first
    expect(s.pending!.player).toBe(0)
    s = act(s, { type: 'refuse', player: 0 })
    // remaining 1+1 can never reach a majority: refused outright
    expect(s.players[0]!.firm).not.toBeNull()
    expect(s.players[3]!.firm).toBeNull()
  })
  it('merger: primary = highest value, treasuries and shares consolidate, excess shares are returned', () => {
    let s = firmsPhase((s) => {
      s.players[0]!.firm = mkFirm(0, [0, 1, 1, 1, 1, 1], { london: 3, india: 1, valueIndex: 2 })
      s.players[1]!.firm = mkFirm(1, [1, 2, 2, 2, 3, 3], { london: 5, india: 2, valueIndex: 4 })
    })
    const mine = legalActions(s).filter((a) => a.type === 'merge')
    expect(mine).toHaveLength(1)
    expect(mine[0]!.primary).toBe(1)
    expect(mine[0]!.drops).toHaveLength(2)
    s = act(s, mine[0]!)
    for (let i = 0; i < 3 && s.pending?.kind === 'firms_consent'; i++) s = act(s, { type: 'consent', player: s.pending.player! })
    expect(s.players[0]!.firm).toBeNull()
    const f = s.players[1]!.firm!
    expect(f.shares).toHaveLength(10)
    expect(f).toMatchObject({ london: 8, india: 3, valueIndex: 4 })
    expect(checkInvariants(s)).toEqual([])
  })
  it('a merger with a wrong primary or wrong excess list is illegal', () => {
    const s = firmsPhase((s) => {
      s.players[0]!.firm = mkFirm(0, [0], { valueIndex: 2 })
      s.players[1]!.firm = mkFirm(1, [1], { valueIndex: 4 })
    })
    expect(() => act(s, { type: 'merge', player: 0, firms: [0, 1], primary: 0, drops: [] })).toThrow(/highest/)
    expect(() => act(s, { type: 'merge', player: 0, firms: [0, 1], primary: 1, drops: [3] })).toThrow(/excess/)
  })
  it('voluntary dissolution sends all shares to Debtor\'s Prison, returns ships', () => {
    let s = firmsPhase((s) => {
      s.players[0]!.firm = mkFirm(0, [0, 1])
      const y = Object.values(s.enterprises).find((e) => e.kind === 'shipyard')!
      y.owner = 0
      s.ships[y.ship!]!.location = 'firm:0'
    })
    s = act(s, { type: 'dissolve', player: 0, firm: 0 })
    s = act(s, { type: 'consent', player: 1 })
    expect(s.players[0]!.firm).toBeNull()
    expect(s.debtorsPrison).toEqual([0, 1])
    expect(Object.values(s.ships).some((x) => x.location === 'firm:0')).toBe(false)
  })
})

describe('Firm Strategy', () => {
  it('managers choose secretly; a firm needs a ship to sail; hobnob is always possible', () => {
    let s = firmsPhase((s) => {
      s.players[0]!.firm = mkFirm(0, [0], { london: 6 })
      s.players[2]!.firm = mkFirm(2, [2], { london: 6 })
      const y = Object.values(s.enterprises).find((e) => e.kind === 'shipyard')!
      y.owner = 2
      s.ships[y.ship!]!.location = 'firm:2'
    })
    s = passAll(s)
    expect(s.pending).toMatchObject({ kind: 'firms_strategy', player: 0 })
    expect(legalActions(s).every((a) => a.type === 'hobnob')).toBe(true)
    expect(() => act(s, { type: 'sail', player: 0, zone: 'W', bid: 2 })).toThrow()
    s = act(s, { type: 'hobnob', player: 0 })
    expect(s.pending).toMatchObject({ kind: 'firms_strategy', player: 2 })
    expect(() => act(s, { type: 'sail', player: 2, zone: 'S', bid: 99 })).toThrow()
    s = act(s, { type: 'sail', player: 2, zone: 'S', bid: 4 })
    expect(s.phase).not.toBe('firms')
    expect(s.players[2]!.firm!.strategy).toEqual({ kind: 'sail', zone: 'S', bid: 4 })
    expect(getFirmZone(s, 2)).toBe('S')
    expect(getFirmZone(s, 0)).toBeNull()
    expect((s.ext.firms as any).revealed[2]).toBe(false)
  })
})

describe('Revenue: expenses and dividends (rules examples p41-42)', () => {
  /** Green=0 manager (1 share), Pink=1, Blue=2 one share each; 2 ships; value space 5; £20 in India */
  function revenue(mut: (s: GameState) => void = () => {}) {
    return stateAt({ scenario: '1813', players: 4 }, 'revenue', 'start', (s) => {
      for (const p of s.players) p.firm = null
      s.company.deregulated = true
      s.turn = 3
      s.parliament.pm = 0
      const yards = Object.values(s.enterprises).filter((e) => e.kind === 'shipyard').slice(0, 2)
      for (const y of yards) { y.owner = 0; s.ships[y.ship!]!.location = 'firm:0' }
      s.players[0]!.firm = mkFirm(0, [0, 1, 2], { valueIndex: 4, india: 20, strategy: { kind: 'sail', zone: 'S', bid: 4 }, tradeInitiative: -1 })
      mut(s)
    })
  }
  it('pays £2 for ships + £5 for value, then dividends £4 each; records 12; remainder to London', () => {
    let s = revenue((s) => { for (const p of s.players) p.cash = 0 })
    expect(s.pending).toMatchObject({ kind: 'firms_dividend', player: 0 })
    expect(s.players[0]!.firm!.india + s.players[0]!.firm!.london).toBe(13)
    const opts = legalActions(s).filter((a) => a.type === 'dividend')
    expect(opts.map((o) => o.count)).toContain(3)
    s = act(s, { type: 'dividend', player: 0, count: 3, forgo: {} })
    expect([s.players[0]!.cash, s.players[1]!.cash, s.players[2]!.cash]).toEqual([6, 3, 3])
    const f = s.players[0]!.firm!
    expect(f.dividend).toBe(12)
    expect(f.india).toBe(0)
    expect(f.london).toBe(1)
    expect(f.tradeInitiative).toBeNull()
    expect(specialRetirementCap(s, 0)).toBe(12)
    expect(specialRetirementCap(s, 2)).toBe(12)
  })
  it('optional dividends: Blue (2+manager) forgoes twice so £8 pays out exactly', () => {
    let s = revenue((s) => {
      for (const p of s.players) p.cash = 0
      s.players[0]!.firm = mkFirm(0, [0, 0, 1, 1], { valueIndex: 0, india: 8, london: 0, strategy: { kind: 'sail', zone: 'W', bid: 1 } })
      s.ships = Object.fromEntries(Object.entries(s.ships).map(([k, v]) => [k, { ...v, location: 'yard' as const }]))
    })
    // expenses = max(4 shares, value 1) = 4 -> pay from London (0) then India: leaves £4. Use bigger treasury instead
    s = revenue((s) => {
      for (const p of s.players) p.cash = 0
      s.players[0]!.firm = mkFirm(0, [0, 0, 1, 1], { valueIndex: 0, india: 12, london: 0, strategy: { kind: 'sail', zone: 'W', bid: 1 } })
      for (const sh of Object.values(s.ships)) sh.location = 'yard'
    })
    expect(s.players[0]!.firm!.india).toBe(8)
    // with forgo
    expect(() => act(s, { type: 'dividend', player: 0, count: 2, forgo: {} })).toThrow(/India/)
    s = act(s, { type: 'dividend', player: 0, count: 2, forgo: { 0: 2 } })
    expect(s.players[0]!.cash).toBe(4)
    expect(s.players[1]!.cash).toBe(4)
    expect(s.players[0]!.firm!.dividend).toBe(8)
  })
  it('a sole-owner manager may forgo their own share payments so a small India treasury still pays a (non-zero) dividend', () => {
    // 6 firm shares all held by the manager: a full dividend costs £7, but only £3 is left in India after expenses (playtest pt_1813_firms)
    let s = revenue((s) => {
      for (const p of s.players) p.cash = 0
      s.players[0]!.firm = mkFirm(0, [0, 0, 0, 0, 0, 0], { valueIndex: 4, india: 11, london: 0, strategy: { kind: 'sail', zone: 'W', bid: 1 } })
      for (const sh of Object.values(s.ships)) sh.location = 'yard'
    })
    expect(s.pending).toMatchObject({ kind: 'firms_dividend', player: 0 })
    expect(s.players[0]!.firm!.india).toBe(5) // 11 - expenses max(6 shares, value 5) = 6
    const opts = legalActions(s).filter((a) => a.type === 'dividend')
    const exact = opts.find((o) => o.count === 1 && Object.keys(o.forgo ?? {}).length > 0)
    expect(exact).toBeDefined() // the manager forgoes 2 of their own 6 shares: cost 7 - 2 = 5
    expect(exact!.forgo).toEqual({ 0: 2 })
    s = act(s, exact!)
    expect(s.players[0]!.cash).toBe(5)
    expect(s.players[0]!.firm!.dividend).toBe(5)
    expect(s.players[0]!.firm!.india).toBe(0)
    expect(specialRetirementCap(s, 0)).toBe(5)
  })
  it('hobnob firms pay expenses but no dividends and keep the old dividend marker', () => {
    const s = revenue((s) => {
      s.players[0]!.firm!.strategy = { kind: 'hobnob' }
      s.players[0]!.firm!.dividend = 7
    })
    expect(s.pending?.kind).not.toBe('firms_dividend')
    const f = s.players[0]!.firm!
    expect(f.dividend).toBe(7)
    expect(f.india).toBe(0)
    expect(f.london).toBe(13)
  })
  it('a firm that sailed but pays no dividend gets a zero (disreputable) marker', () => {
    let s = revenue()
    s = act(s, { type: 'dividend', player: 0, count: 0, forgo: {} })
    expect(s.players[0]!.firm!.dividend).toBe(0)
    expect(specialRetirementCap(s, 0)).toBe(0)
  })
  it('an unaffordable firm may take emergency investments: value drops, leftovers lost', () => {
    let s = revenue((s) => {
      s.players[0]!.firm = mkFirm(0, [0], { valueIndex: 4, india: 3, london: 1, strategy: { kind: 'hobnob' } }) // expenses 2 ships + 5 = 7, has 4
      s.court.push(1, 1)
    })
    expect(s.pending).toMatchObject({ kind: 'firms_emergency', player: 0 })
    s = act(s, { type: 'emergency_invest', player: 0, manager: 0, investor: 1, via: 'share' })
    s = act(s, { type: 'consent', player: 1 })
    // 4 + 5 = 9 >= expense(2 ships + max(2 shares, 5)=7)
    expect(s.pending?.kind).not.toBe('firms_emergency')
    const f = s.players[0]!.firm!
    expect(f.valueIndex).toBe(3)
    expect(f.shares).toEqual([0, 1])
    expect(f.london + f.india).toBe(2) // £5 of emergency cash used first; £2 of the old treasury stays
  })
  it('only REFUSED emergency proposals use up the three tries: a firm that needs two investors can still ask again after one yes and two noes', () => {
    let s = revenue((s) => {
      s.players[0]!.firm = mkFirm(0, [0], { valueIndex: 6, india: 0, london: 0, strategy: { kind: 'hobnob' } }) // expenses 2 ships + 7 = 9
      s.court.push(1, 1, 2, 2, 3, 3)
    })
    expect(s.pending).toMatchObject({ kind: 'firms_emergency', player: 0 })
    s = act(s, { type: 'emergency_invest', player: 0, manager: 0, investor: 1, via: 'share' })
    s = act(s, { type: 'consent', player: 1 })
    expect(s.pending).toMatchObject({ kind: 'firms_emergency', player: 0 }) // £5 of £9 so far
    s = act(s, { type: 'emergency_invest', player: 0, manager: 0, investor: 2, via: 'share' })
    s = act(s, { type: 'refuse', player: 2 })
    s = act(s, { type: 'emergency_invest', player: 0, manager: 0, investor: 3, via: 'share' })
    s = act(s, { type: 'refuse', player: 3 })
    expect(s.pending).toMatchObject({ kind: 'firms_emergency', player: 0 })
    // one accepted + two refused = two tries used, not three: investors are still offered
    expect(legalActions(s).filter((a) => a.type === 'emergency_invest').length).toBeGreaterThan(0)
    s = act(s, { type: 'emergency_invest', player: 0, manager: 0, investor: 2, via: 'share' })
    s = act(s, { type: 'consent', player: 2 })
    expect(s.pending?.kind).not.toBe('firms_emergency')
    expect(s.players[0]!.firm).not.toBeNull()
  })
  it('a firm that cannot pay dissolves: shares to Debtor\'s Prison, ships back to yards, workshops stay invested', () => {
    let s = revenue((s) => {
      s.players[0]!.firm = mkFirm(0, [0, 3], { valueIndex: 4, india: 0, london: 1, strategy: { kind: 'hobnob' } })
      const ws = s.enterprises['ws:2']!
      ws.owner = 3
      ws.invested = true
    })
    expect(s.pending).toMatchObject({ kind: 'firms_emergency' })
    s = act(s, { type: 'dissolve_firm', player: 0 })
    expect(s.players[0]!.firm).toBeNull()
    expect(s.debtorsPrison).toEqual([0, 3])
    expect(Object.values(s.ships).some((x) => x.location === 'firm:0')).toBe(false)
    expect(s.enterprises['ws:2']!.invested).toBe(true)
    expect(s.phase).not.toBe('revenue')
  })
  it('emergency merger: the partner pays its expenses and the merged firm covers the debtor', () => {
    let s = revenue((s) => {
      s.players[0]!.firm = mkFirm(0, [0], { valueIndex: 1, india: 0, london: 0, strategy: { kind: 'hobnob' } }) // expenses 1 ... ships none
      for (const sh of Object.values(s.ships)) sh.location = 'yard'
      s.players[1]!.firm = mkFirm(1, [1, 1], { valueIndex: 3, india: 0, london: 10, strategy: { kind: 'hobnob' } })
      s.players[0]!.firm!.tradeInitiative = 0 // processed first
    })
    expect(s.pending).toMatchObject({ kind: 'firms_emergency', player: 0 })
    const em = legalActions(s).find((a) => a.type === 'emergency_merge')!
    expect(em).toBeTruthy()
    s = act(s, em)
    s = act(s, { type: 'consent', player: 1 })
    expect(s.players[0]!.firm).toBeNull()
    // partner pays 4 (value space 4 vs 2 shares), debtor owes max(1 share, value 2)=2 -> 10-4-2 = 4 left
    expect(s.players[1]!.firm!.london).toBe(4)
    expect(s.players[1]!.firm!.shares).toEqual([1, 1, 0])
  })
  it('revenue order: traders by initiative, then others by windows then clockwise from the PM', () => {
    const s = revenue((s) => {
      s.players[1]!.firm = mkFirm(1, [1], { tradeInitiative: -3 })
      s.players[2]!.firm = mkFirm(2, [2])
      s.players[3]!.firm = mkFirm(3, [3])
      s.parliament.pm = 3
    })
    void s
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
  })
})

describe('Special retirement', () => {
  const london = (mut: (s: GameState) => void) =>
    stateAt({ scenario: '1813', players: 4 }, 'london', 'start', (s) => {
      s.turn = 2
      vacateAll(s)
      s.formerChairman = 0
      for (const p of s.players) p.firm = null
      s.pensioners = []
      s.company.deregulated = true
      mut(s)
    })
  it('is offered after the normal retirements with the dividend as spending cap', () => {
    let s = london((s) => {
      s.players[0]!.firm = mkFirm(0, [0, 1], { dividend: 6 })
      s.players[1]!.cash = 20
      s.players[0]!.cash = 20
      s.players[2]!.cash = 20
    })
    const seen: number[] = []
    while (s.pending?.kind === 'firms_special_retire') {
      const who = s.pending.player!
      seen.push(who)
      const opts = legalActions(s).filter((a) => a.type === 'special_retire')
      expect(opts.length).toBeGreaterThan(0)
      for (const o of opts) {
        // all offered prizes cost at most £6 (prize 0 = £3? prize 1 = £5? etc.)
        expect(o.prize).toBeLessThanOrEqual(1)
      }
      const before = supply(s, who)
      const cash = s.players[who]!.cash
      s = act(s, opts[0]!)
      expect(supply(s, who)).toBe(before - 1)
      expect(s.players[who]!.cash).toBeLessThan(cash)
    }
    expect(seen.sort()).toEqual([0, 1])
    expect(s.pending?.kind).toBe('london_prestige')
  })
  it('a disreputable firm (no cube or zero) allows no special retirement', () => {
    for (const d of [null, 0]) {
      const s = london((s) => { s.players[0]!.firm = mkFirm(0, [0, 1], { dividend: d }); s.players[0]!.cash = 20 })
      expect(s.pending?.kind).not.toBe('firms_special_retire')
    }
  })
  it('only one special retirement even with several firms; cap is the best dividend', () => {
    const s = london((s) => {
      s.players[0]!.firm = mkFirm(0, [0, 2], { dividend: 3 })
      s.players[1]!.firm = mkFirm(1, [1, 2], { dividend: 9 })
    })
    expect(specialRetirementCap(s, 2)).toBe(9)
  })
  it('cannot cost more than the cap', () => {
    const s = london((s) => { s.players[0]!.firm = mkFirm(0, [0], { dividend: 3 }); s.players[0]!.cash = 30 })
    expect(s.pending?.kind).toBe('firms_special_retire')
    expect(() => act(s, { type: 'special_retire', player: 0, prize: 3 })).toThrow()
  })
})

describe('Review fixes', () => {
  it('Ship Subsidy law: a firm fits a ship for £2', () => {
    let s = firmsPhase((s) => {
      s.players[0]!.firm = mkFirm(0, [0], { london: 5 })
      s.company.passedLaws.push('law_ship_subsidy')
      const y = Object.values(s.enterprises).find((e) => e.kind === 'shipyard')!
      y.owner = 0
      s.ships[y.ship!]!.location = 'yard'
    })
    const y = Object.values(s.enterprises).find((e) => e.kind === 'shipyard' && e.owner === 0)!
    s = act(s, { type: 'fit_ship', player: 0, yard: y.id })
    expect(s.players[0]!.firm!.london).toBe(3)
    expect(s.ships[y.ship!]!.location).toBe('firm:0')
    // the firm can afford a £2 ship with only £2 in its London treasury
    let t = firmsPhase((s) => {
      s.players[0]!.firm = mkFirm(0, [0], { london: 2 })
      s.company.passedLaws.push('law_ship_subsidy')
      const yy = Object.values(s.enterprises).find((e) => e.kind === 'shipyard')!
      yy.owner = 0
      s.ships[yy.ship!]!.location = 'yard'
    })
    expect(legalActions(t).some((a) => a.type === 'fit_ship')).toBe(true)
    t = act(t, legalActions(t).find((a) => a.type === 'fit_ship')!)
    expect(t.players[0]!.firm!.london).toBe(0)
  })
  it('buyback moves the ship to the charter without curing its fatigue', () => {
    let s = firmsPhase((s) => {
      s.players[0]!.firm = mkFirm(0, [0], { london: 6 })
      const y = Object.values(s.enterprises).find((e) => e.kind === 'shipyard')!
      y.owner = 0
      s.ships[y.ship!]!.location = 'E'
      s.ships[y.ship!]!.fatigued = true
    })
    const y = Object.values(s.enterprises).find((e) => e.kind === 'shipyard' && e.owner === 0)!
    s = act(s, { type: 'buyback', player: 0, ship: y.ship })
    expect(s.ships[y.ship!]!.location).toBe('firm:0')
    expect(s.ships[y.ship!]!.fatigued).toBe(true)
  })
  it('firm shares can be traded (negotiation side action)', () => {
    let s = firmsPhase((s) => {
      s.players[0]!.firm = mkFirm(0, [0, 0, 1])
    })
    expect(legalActions(s).length).toBeGreaterThan(0)
    s = act(s, { type: 'xfer_firm_share', player: 0, from: 0, to: 2, firm: 0 })
    expect([...s.players[0]!.firm!.shares].sort()).toEqual([0, 1, 2])
    expect(checkInvariants(s)).toEqual([])
    expect(() => act(s, { type: 'xfer_firm_share', player: 3, from: 3, to: 2, firm: 0 })).toThrow()
    expect(() => act(s, { type: 'xfer_firm_share', player: 1, from: 1, to: 1, firm: 0 })).toThrow()
  })
})
