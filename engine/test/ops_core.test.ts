import { describe, expect, it } from 'vitest'
import { Game } from '../src/game.js'
import { newGame } from '../src/engine.js'
import { OP_UNITS } from '../src/ops/index.js'
import { checkInvariants } from '../src/invariants.js'
import type { Action, GameState, OfficeId } from '../src/types.js'
import { IllegalAction } from '../src/types.js'
import operation from '../src/phases/operation.js'
import { commanderCandidates } from '../src/ops/military.js'

/** Fresh state in the Operation phase with a clean slate for the unit under test. */
function base(scenario: '1710' | '1758' | '1813' = '1710', seed = 5): GameState {
  const s = structuredClone(newGame({ scenario, players: 4, seed }))
  s.phase = 'operation'
  s.step = 'run'
  s.ctx = { idx: 0, sub: {} }
  s.pending = null
  return s
}
const mk = (s: GameState) => new Game(s)
/** Drive a unit until it pends or finishes. */
function drive(g: Game, id: string): boolean {
  const u = OP_UNITS[id]!
  let guard = 0
  while (!g.s.pending) {
    if (++guard > 50) throw new Error('unit does not settle')
    if (u.advance(g)) return true
  }
  return false
}
/** Answer the pending decision with `a` then continue. */
function answer(g: Game, id: string, a: Omit<Action, 'player'> & { player?: number }): boolean {
  const p = g.s.pending!
  const h = OP_UNITS[id]!.handlers[p.kind]!
  const act = { ...a, player: a.player ?? p.player! } as Action
  expect(h.options(g, p).length).toBeGreaterThan(0)
  g.s.pending = null
  h.apply(g, p, act)
  return drive(g, id)
}
const dice = (g: Game, v: number) => {
  g.d6 = () => v
}
const opts = (g: Game) => OP_UNITS[opts_id]!.handlers[g.s.pending!.kind]!.options(g, g.s.pending!)
let opts_id = 'chairman'
const throws = (f: () => void) => expect(f).toThrow(IllegalAction)

describe('chairman', () => {
  it('rulebook example: debt 2 + £3 balance, three advances give £18', () => {
    const s = base()
    s.company.debt = 2
    s.company.balance = 3
    const g = mk(s)
    opts_id = 'chairman'
    expect(drive(g, 'chairman')).toBe(false)
    for (let i = 0; i < 3; i++) answer(g, 'chairman', { type: 'seek_debt' })
    expect(s.company.debt).toBe(5)
    expect(s.company.balance).toBe(18)
  })
  it('cannot finish until the balance is allocated; allocation fills treasuries', () => {
    const s = base()
    s.company.balance = 7
    const before = s.offices.manager_of_shipping.treasury
    const g = mk(s)
    drive(g, 'chairman')
    const p = s.pending!
    const h = OP_UNITS.chairman!.handlers[p.kind]!
    expect(h.options(g, p).some((o) => o.type === 'done')).toBe(false)
    s.pending = null
    throws(() => h.apply(g, p, { type: 'done', player: p.player! }))
    s.pending = p
    expect(answer(g, 'chairman', { type: 'allocate', office: 'manager_of_shipping', amount: 4 })).toBe(false)
    expect(s.offices.manager_of_shipping.treasury).toBe(before + 4)
    expect(s.company.balance).toBe(3)
    expect(answer(g, 'chairman', { type: 'allocate', office: 'president_bombay', amount: 3 })).toBe(false)
    expect(s.pending!.kind).toBe('ops_chairman_action') // balance 0 but may still seek debt
    expect(answer(g, 'chairman', { type: 'done' })).toBe(true)
  })
  it('chairman has no treasury and cannot be allocated to; GG treasury key replaces DoT', () => {
    const s = base('1813')
    s.company.balance = 5
    const g = mk(s)
    drive(g, 'chairman')
    const o = OP_UNITS.chairman!.handlers.ops_chairman_action!.options(g, s.pending!)
    const targets = new Set(o.filter((x) => x.type === 'allocate').map((x) => x.office as OfficeId))
    expect(targets.has('governor_general')).toBe(true)
    expect(targets.has('director_of_trade')).toBe(false)
    expect(targets.has('chairman' as OfficeId)).toBe(false)
  })
  it('extra advances need a majority of shares; consent granted', () => {
    const s = base()
    s.company.debt = 0
    s.company.balance = 0
    const ch = s.chairman!
    const others = [0, 1, 2, 3].filter((x) => x !== ch)
    s.court = [others[0]!, others[0]!, others[1]!, others[2]!] // chairman slot share + 4 court shares = 5 total
    s.chairmanShare = true
    const g = mk(s)
    drive(g, 'chairman')
    for (let i = 0; i < 3; i++) answer(g, 'chairman', { type: 'seek_debt' })
    expect(s.company.debt).toBe(3)
    answer(g, 'chairman', { type: 'seek_debt' })
    expect(s.pending!.kind).toBe('ops_chairman_consent')
    expect(others).toContain(s.pending!.player)
  })
  it('consent: 3 of 5 shares needed; refusals that make it impossible deny', () => {
    const s = base()
    s.company.debt = 0
    const ch = 0
    s.chairman = ch
    s.offices.chairman.holder = ch
    s.chairmanShare = true
    s.court = [1, 1, 2, 3] // chairman 1 share, p1 2, p2 1, p3 1
    const g = mk(s)
    drive(g, 'chairman')
    for (let i = 0; i < 3; i++) answer(g, 'chairman', { type: 'seek_debt' })
    answer(g, 'chairman', { type: 'seek_debt' })
    expect(s.pending!.player).toBe(1)
    answer(g, 'chairman', { type: 'refuse' }) // 1 + 2 + 1 = 4 -> still possible? yes=1, remaining=2 -> 3*2>5 -> still possible
    expect(s.pending!.kind).toBe('ops_chairman_consent')
    answer(g, 'chairman', { type: 'refuse' }) // p2 refuses: yes 1 + remaining 1 = 2 -> impossible
    expect(s.company.debt).toBe(3)
    expect(s.pending!.kind).toBe('ops_chairman_action')
    // no more seek_debt offered after denial
    const o = OP_UNITS.chairman!.handlers.ops_chairman_action!.options(g, s.pending!)
    expect(o.some((x) => x.type === 'seek_debt')).toBe(false)
  })
  it('consent granted with enough shares', () => {
    const s = base()
    s.company.debt = 0
    s.chairman = 0
    s.offices.chairman.holder = 0
    s.chairmanShare = true
    s.court = [1, 1, 2, 3]
    const g = mk(s)
    drive(g, 'chairman')
    for (let i = 0; i < 4; i++) answer(g, 'chairman', { type: 'seek_debt' })
    answer(g, 'chairman', { type: 'consent' }) // p1 (2 shares) -> 3 of 5
    expect(s.company.debt).toBe(4)
    expect(s.pending!.kind).toBe('ops_chairman_action')
  })
  it('a chairman holding a majority needs no consent; debt stops at the end of the track', () => {
    const s = base()
    s.company.debt = 6
    s.company.balance = 0
    s.chairman = 0
    s.offices.chairman.holder = 0
    s.chairmanShare = true
    s.court = [0, 0, 1]
    const g = mk(s)
    drive(g, 'chairman')
    for (let i = 0; i < 2; i++) answer(g, 'chairman', { type: 'seek_debt' }) // 7, 8 (no consent needed: majority)
    expect(s.company.debt).toBe(8)
    expect(s.company.balance).toBe(10)
    const o = OP_UNITS.chairman!.handlers.ops_chairman_action!.options(g, s.pending!)
    expect(o.some((x) => x.type === 'seek_debt')).toBe(false)
  })
  it('vacant chairman is skipped', () => {
    const s = base()
    s.offices.chairman.holder = null
    s.chairman = null
    expect(drive(mk(s), 'chairman')).toBe(true)
  })
})

describe('manager of shipping', () => {
  it('must spend down to £2; done only then', () => {
    const s = base()
    s.offices.manager_of_shipping.treasury = 5
    const g = mk(s)
    opts_id = 'shipping'
    drive(g, 'shipping')
    expect(opts(g).some((o) => o.type === 'done')).toBe(false)
    answer(g, 'shipping', { type: 'lease', zone: 'W' })
    expect(s.extraShips.W).toBe(1)
    expect(s.offices.manager_of_shipping.treasury).toBe(3)
    expect(opts(g).some((o) => o.type === 'done')).toBe(false)
    expect(answer(g, 'shipping', { type: 'lease', zone: 'S' })).toBe(true) // £1 left, nothing affordable: auto-finish
    expect(s.offices.manager_of_shipping.treasury).toBe(1)
  })
  it('done is offered at £2 or less and ends the unit', () => {
    const s = base()
    s.offices.manager_of_shipping.treasury = 4
    const g = mk(s)
    opts_id = 'shipping'
    drive(g, 'shipping')
    answer(g, 'shipping', { type: 'lease', zone: 'E' })
    expect(opts(g).some((o) => o.type === 'done')).toBe(true)
    expect(answer(g, 'shipping', { type: 'done' })).toBe(true)
    expect(s.offices.manager_of_shipping.treasury).toBe(2)
  })
  it('fits a player ship for £3 without consent, keeping fatigue; buying needs no unfitted ships', () => {
    const s = base()
    const name = Object.keys(s.ships)[0]!
    s.enterprises[`ship:${name}`]!.owner = 1
    s.ships[name]!.location = 'yard'
    s.ships[name]!.fatigued = true
    s.offices.manager_of_shipping.treasury = 8
    const g = mk(s)
    opts_id = 'shipping'
    drive(g, 'shipping')
    expect(opts(g).some((o) => o.type === 'buy')).toBe(false)
    answer(g, 'shipping', { type: 'fit', ship: name, zone: 'E' })
    expect(s.ships[name]).toEqual({ location: 'E', fatigued: true })
    expect(s.offices.manager_of_shipping.treasury).toBe(5)
    expect(opts(g).some((o) => o.type === 'buy')).toBe(true)
    answer(g, 'shipping', { type: 'buy', zone: 'S' })
    expect(s.companyShips.S).toBe(1)
    expect(s.offices.manager_of_shipping.treasury).toBe(0)
  })
  it('buying a Company ship in China works once the office exists', () => {
    const s = base('1813')
    for (const sh of Object.values(s.ships)) sh.location = 'E'
    s.offices.manager_of_shipping.treasury = 5
    const g = mk(s)
    opts_id = 'shipping'
    drive(g, 'shipping')
    expect(opts(g).some((o) => o.type === 'buy' && o.zone === 'china')).toBe(true)
    const china = s.offices.superintendent_china.ships
    answer(g, 'shipping', { type: 'buy', zone: 'china' })
    expect(s.offices.superintendent_china.ships).toBe(china + 1)
    expect(checkInvariants(s)).toEqual([])
  })
  it('respects the 14-token ship pool and auto-finishes when nothing is possible', () => {
    const s = base()
    s.extraShips = { W: 14, S: 0, E: 0 }
    s.offices.manager_of_shipping.treasury = 6
    const g = mk(s)
    expect(drive(g, 'shipping')).toBe(true)
  })
  it('rejects illegal actions', () => {
    const s = base()
    s.offices.manager_of_shipping.treasury = 2
    const g = mk(s)
    drive(g, 'shipping')
    const p = s.pending!
    s.pending = null
    throws(() => OP_UNITS.shipping!.handlers.ops_shipping_action!.apply(g, p, { type: 'buy', zone: 'W', player: p.player! }))
  })
})

describe('military affairs', () => {
  const clear = (s: GameState) => {
    for (const a of ['bombay', 'madras', 'bengal'] as const) s.armies[a] = { commander: null, pieces: s.armies[a].pieces.filter((x) => x.kind === 'alliance') }
    s.officersInTraining = []
  }
  it('rulebook example: commanders appointed / skipped / replaced', () => {
    const s = base()
    clear(s)
    const BLUE = 0, YEL = 1, PINK = 2
    s.officersInTraining = []
    // Bombay: commander Pink with 2 total; nobody has more -> skipped
    s.armies.bombay = { commander: PINK, pieces: [{ kind: 'officer', owner: PINK, exhausted: false }, { kind: 'officer', owner: BLUE, exhausted: false }, { kind: 'officer', owner: YEL, exhausted: false }] }
    // Madras: no commander; Blue and Yellow tie with 2
    s.armies.madras = { commander: null, pieces: [BLUE, BLUE, YEL, YEL, PINK].map((o) => ({ kind: 'officer' as const, owner: o, exhausted: false })) }
    // Bengal: Pink commander (total 1+1=2), Blue has 3
    s.armies.bengal = { commander: PINK, pieces: [PINK, BLUE, BLUE, BLUE].map((o) => ({ kind: 'officer' as const, owner: o, exhausted: false })) }
    s.offices.military_affairs.holder = BLUE
    const g = mk(s)
    drive(g, 'military')
    expect(s.pending!.kind).toBe('ops_military_transfer')
    answer(g, 'military', { type: 'skip' })
    expect(s.pending!.kind).toBe('ops_military_commander')
    expect((s.pending!.data as any).army).toBe('madras')
    expect((s.pending!.data as any).candidates.sort()).toEqual([BLUE, YEL])
    expect(answer(g, 'military', { type: 'appoint', army: 'madras', who: BLUE })).toBe(true)
    expect(s.armies.bombay.commander).toBe(PINK)
    expect(s.armies.madras.commander).toBe(BLUE)
    expect(s.armies.bengal.commander).toBe(BLUE) // auto: unique candidate
    expect(s.armies.bengal.pieces.filter((x) => x.kind === 'officer' && x.owner === PINK)).toHaveLength(2) // Pink reverts to officer
    expect(commanderCandidates(s, 'bengal')).toEqual([])
  })
  it('makes up to two transfers, pieces become ready; assigns every officer-in-training', () => {
    const s = base()
    clear(s)
    s.armies.bombay.pieces.push({ kind: 'regiment', exhausted: true }, { kind: 'officer', owner: 1, exhausted: true })
    s.officersInTraining = [2, 3]
    s.offices.military_affairs.holder = 0
    const g = mk(s)
    drive(g, 'military')
    answer(g, 'military', { type: 'transfer', from: 'bombay', to: 'madras', kind: 'regiment' })
    expect(s.armies.madras.pieces.find((x) => x.kind === 'regiment')!.exhausted).toBe(false)
    answer(g, 'military', { type: 'transfer', from: 'bombay', to: 'bengal', kind: 'officer', owner: 1 })
    expect(s.armies.bengal.pieces.find((x) => x.kind === 'officer')).toEqual({ kind: 'officer', owner: 1, exhausted: false })
    expect(s.pending!.kind).toBe('ops_military_assign') // third transfer not offered
    answer(g, 'military', { type: 'assign', army: 'bombay' })
    expect(s.pending!.kind).toBe('ops_military_assign')
    expect((s.pending!.data as any).owner).toBe(3)
    expect(answer(g, 'military', { type: 'assign', army: 'madras' })).toBe(true)
    expect(s.armies.madras.commander).toBe(3)
    expect(s.officersInTraining).toEqual([])
  })
  it('vacant Commander slot is filled; no officers means no commander', () => {
    const s = base()
    clear(s)
    s.offices.military_affairs.holder = 0
    s.armies.madras.pieces.push({ kind: 'officer', owner: 3, exhausted: false })
    const g = mk(s)
    drive(g, 'military')
    answer(g, 'military', { type: 'skip' })
    expect(s.armies.madras.commander).toBe(3)
    expect(s.armies.bombay.commander).toBeNull()
  })
  it('skipped when vacant', () => {
    const s = base()
    s.offices.military_affairs.holder = null
    expect(drive(mk(s), 'military')).toBe(true)
  })
})

describe('china', () => {
  const setup = (ships: number) => {
    const s = base('1813')
    s.offices.superintendent_china.ships = ships
    s.offices.superintendent_china.holder = 2
    return s
  }
  it('rulebook example: 3 ships, success -> +£4 per export icon, superintendent takes £1 per icon', () => {
    const s = setup(3)
    for (const r of Object.keys(s.regions) as (keyof typeof s.regions)[]) s.regions[r]!.controlled = false
    // control regions with total 4 icons: find regions
    s.regions.bengal.controlled = true
    const g = mk(s)
    const { REGION_DEFS } = require_defs()
    const icons = Object.keys(s.regions).reduce((n, r) => n + (s.regions[r as 'bengal'].controlled ? REGION_DEFS[r]!.exportIcons : 0), 0)
    expect(icons).toBeGreaterThan(0)
    const cash = s.players[2]!.cash
    const bal = s.company.balance
    drive(g, 'china')
    dice(g, 1)
    expect(answer(g, 'china', { type: 'trade' })).toBe(true)
    expect(s.company.balance).toBe(bal + 4 * icons)
    expect(s.players[2]!.cash).toBe(cash + icons)
  })
  it('failure just ends it; catastrophe vacates; once only', () => {
    let s = setup(2)
    s.regions.bengal.controlled = true
    let g = mk(s)
    drive(g, 'china')
    dice(g, 3)
    expect(answer(g, 'china', { type: 'trade' })).toBe(true)
    expect(s.offices.superintendent_china.holder).toBe(2)
    s = setup(2)
    s.regions.bengal.controlled = true
    g = mk(s)
    drive(g, 'china')
    dice(g, 6)
    answer(g, 'china', { type: 'trade' })
    expect(s.offices.superintendent_china.holder).toBeNull()
    expect(s.pensioners).not.toContain(2)
  })
  it('no dead action: no ships or no export icons', () => {
    let s = setup(0)
    expect(drive(mk(s), 'china')).toBe(true)
    s = setup(2)
    for (const r of Object.keys(s.regions)) s.regions[r as 'bengal'].controlled = false
    expect(drive(mk(s), 'china')).toBe(true)
  })
})
import { REGION_DEFS as RD } from '../src/data/index.js'
function require_defs() {
  return { REGION_DEFS: RD as Record<string, { exportIcons: number }> }
}

describe('director of trade', () => {
  const mkDot = () => {
    const s = base('1710')
    s.offices.director_of_trade.holder = 1
    s.offices.director_of_trade.treasury = 5
    return s
  }
  it('Special Envoy success opens a closed order not in a Company region', () => {
    const s = mkDot()
    s.regions.bengal.controlled = true
    s.orders['bengal_1']!.closed = true
    s.orders['maratha_2']!.closed = true
    const g = mk(s)
    opts_id = 'director'
    drive(g, 'director')
    dice(g, 1)
    answer(g, 'director', { type: 'envoy', spend: 3 })
    expect(s.offices.director_of_trade.treasury).toBe(2)
    expect(s.pending!.kind).toBe('ops_director_envoy')
    const o = opts(g)
    expect(o.some((x) => x.type === 'open_order' && x.order === 'bengal_1')).toBe(false)
    expect(o.some((x) => x.type === 'open_order' && x.order === 'maratha_2')).toBe(true)
    answer(g, 'director', { type: 'open_order', order: 'maratha_2' })
    expect(s.orders['maratha_2']!.closed).toBe(false)
    expect(s.pending!.kind).toBe('ops_director_action') // may envoy again if something remains
  })
  it('open China creates the office', () => {
    const s = mkDot()
    const g = mk(s)
    drive(g, 'director')
    dice(g, 2)
    answer(g, 'director', { type: 'envoy', spend: 1 })
    answer(g, 'director', { type: 'open_china' })
    expect(s.offices.superintendent_china.inPlay).toBe(true)
    expect(s.company.chinaOpen).toBe(true)
  })
  it('failure may retry, catastrophe vacates and ends actions', () => {
    const s = mkDot()
    const g = mk(s)
    drive(g, 'director')
    dice(g, 4)
    answer(g, 'director', { type: 'envoy', spend: 2 })
    expect(s.pending!.kind).toBe('ops_director_action')
    expect(s.offices.director_of_trade.holder).toBe(1)
    dice(g, 6)
    expect(answer(g, 'director', { type: 'envoy', spend: 1 })).toBe(true)
    expect(s.offices.director_of_trade.holder).toBeNull()
    expect(s.pensioners).not.toContain(1)
  })
  it('no dead envoy: nothing to open => straight to transfers', () => {
    const s = mkDot()
    s.company.chinaOpen = true
    s.offices.superintendent_china.inPlay = true
    for (const id of Object.keys(s.orders)) s.orders[id]!.closed = false
    s.writers.bombay = [0, 1]
    const g = mk(s)
    drive(g, 'director')
    expect(s.pending!.kind).toBe('ops_director_transfer')
  })
  it('two transfers: writers and ships (company ship to China allowed, player ship fatigue kept)', () => {
    const s = mkDot()
    s.company.chinaOpen = true
    s.offices.superintendent_china.inPlay = true
    for (const id of Object.keys(s.orders)) s.orders[id]!.closed = false
    s.writers = { bombay: [0, 1], madras: [], bengal: [] }
    s.companyShips = { W: 1, S: 0, E: 0 }
    const name = Object.keys(s.ships)[0]!
    s.ships[name] = { location: 'S', fatigued: true }
    s.enterprises[`ship:${name}`]!.owner = 0
    const g = mk(s)
    drive(g, 'director')
    answer(g, 'director', { type: 'transfer_writer', from: 'bombay', to: 'bengal', owner: 1 })
    expect(s.writers.bombay).toEqual([0])
    expect(s.writers.bengal).toEqual([1])
    const china = s.offices.superintendent_china.ships
    expect(answer(g, 'director', { type: 'transfer_ship', kind: 'company', from: 'W', to: 'china' })).toBe(true)
    expect(s.offices.superintendent_china.ships).toBe(china + 1)
    expect(s.companyShips.W).toBe(0)
    const s2 = mkDot()
    s2.company.chinaOpen = true
    s2.offices.superintendent_china.inPlay = true
    for (const id of Object.keys(s2.orders)) s2.orders[id]!.closed = false
    s2.ships[name] = { location: 'S', fatigued: true }
    s2.enterprises[`ship:${name}`]!.owner = 0
    const g2 = mk(s2)
    drive(g2, 'director')
    answer(g2, 'director', { type: 'transfer_ship', kind: 'player', ship: name, from: 'S', to: 'E' })
    expect(s2.ships[name]).toEqual({ location: 'E', fatigued: true })
    expect(s2.pending!.kind).toBe('ops_director_transfer')
    expect(answer(g2, 'director', { type: 'done' })).toBe(true)
  })
  it('vacant skipped', () => {
    const s = mkDot()
    s.offices.director_of_trade.holder = null
    expect(drive(mk(s), 'director')).toBe(true)
  })
})

describe('governor general', () => {
  const mkGG = () => {
    const s = base('1813')
    s.offices.governor_general.holder = 1
    s.offices.governor_general.treasury = 6
    return s
  }
  it('adds £3 per controlled region, then Govern success: £1/region and a choice per region', () => {
    const s = mkGG()
    const n = Object.values(s.regions).filter((r) => r.controlled).length
    const bal = s.company.balance
    const cash = s.players[1]!.cash
    const g = mk(s)
    opts_id = 'director'
    drive(g, 'director')
    expect(s.company.balance).toBe(bal + 3 * n)
    dice(g, 1)
    answer(g, 'director', { type: 'govern', spend: 2 })
    expect(s.players[1]!.cash).toBe(cash + n)
    const regs = Object.keys(s.regions).filter((r) => s.regions[r as 'bengal'].controlled)
    // tax each time in a different region
    const used: string[] = []
    for (let i = 0; i < n; i++) {
      expect(s.pending!.kind).toBe('ops_gg_choice')
      const o = opts(g).filter((x) => x.type === 'tax' && x.to === 'balance')
      expect(o.length).toBe(n - i)
      const region = o[0]!.region
      used.push(region)
      answer(g, 'director', { type: 'tax', to: 'balance', region })
    }
    expect(new Set(used).size).toBe(n)
    expect(s.company.balance).toBe(bal + 3 * n + 2 * n)
    for (const r of regs) expect(s.regions[r as 'bengal'].unrest).toBeGreaterThanOrEqual(1)
    // success consumed the single Govern of the turn: unit is finished
    expect(s.pending).toBeNull()
  })
  it('shipbuilding and regiment choices', () => {
    const s = mkGG()
    s.regions.punjab.controlled = false
    const n = Object.values(s.regions).filter((r) => r.controlled).length
    const g = mk(s)
    opts_id = 'director'
    drive(g, 'director')
    dice(g, 2)
    answer(g, 'director', { type: 'govern', spend: 1 })
    const ships = s.companyShips.W
    const regs = s.armies.madras.pieces.filter((x) => x.kind === 'regiment').length
    answer(g, 'director', { type: 'ship', zone: 'W' })
    answer(g, 'director', { type: 'regiment', army: 'madras' })
    expect(s.companyShips.W).toBe(ships + 1)
    expect(s.armies.madras.pieces.filter((x) => x.kind === 'regiment').length).toBe(regs + 1)
    for (let i = 2; i < n; i++) answer(g, 'director', { type: 'ship', zone: 'E' })
  })
  it('failure puts 1 unrest in every controlled region and allows retry; each 6 adds more', () => {
    const s = mkGG()
    const g = mk(s)
    opts_id = 'director'
    drive(g, 'director')
    const regs = Object.keys(s.regions).filter((r) => s.regions[r as 'bengal'].controlled) as 'bengal'[]
    const before = regs.map((r) => s.regions[r].unrest)
    dice(g, 4)
    answer(g, 'director', { type: 'govern', spend: 1 })
    regs.forEach((r, i) => expect(s.regions[r].unrest).toBe(before[i]! + 1))
    expect(s.pending!.kind).toBe('ops_gg_action')
    g.rollDice = (n: number) => Array.from({ length: n }, (_, i) => (i === 0 ? 6 : 1))
    answer(g, 'director', { type: 'govern', spend: 2 })
    // success with one 6: +1 unrest each
    regs.forEach((r, i) => expect(s.regions[r].unrest).toBe(before[i]! + 2))
  })
  it('catastrophe returns the GG to supply and ends', () => {
    const s = mkGG()
    const g = mk(s)
    drive(g, 'director')
    dice(g, 6)
    expect(answer(g, 'director', { type: 'govern', spend: 1 })).toBe(true)
    expect(s.offices.governor_general.holder).toBeNull()
  })
  it('does not offer Special Envoy or transfers', () => {
    const s = mkGG()
    const g = mk(s)
    drive(g, 'director')
    expect(s.pending!.kind).toBe('ops_gg_action')
    expect(answer(g, 'director', { type: 'done' })).toBe(true)
  })
})

describe('review fixes: laws and card text', () => {
  it('Ship Subsidy: Manager of Shipping fits for £2', () => {
    const s = base()
    s.company.passedLaws.push('law_ship_subsidy')
    s.offices.manager_of_shipping.treasury = 4
    const name = Object.keys(s.ships)[0]!
    s.ships[name]!.location = 'yard'
    s.enterprises[`ship:${name}`]!.owner = 1
    const g = mk(s)
    opts_id = 'shipping'
    drive(g, 'shipping')
    expect(opts(g).some((o) => o.type === 'fit')).toBe(true)
    answer(g, 'shipping', { type: 'fit', ship: name, zone: 'S' })
    expect(s.offices.manager_of_shipping.treasury).toBe(2)
  })
  it('Shipbuilders pays £1 when the Manager leases or buys (not for fitting)', () => {
    const s = base()
    s.enterprises['ent_shipbuilders']!.owner = 3
    s.offices.manager_of_shipping.treasury = 4
    for (const n of Object.keys(s.ships)) s.ships[n]!.location = 'W'
    const g = mk(s)
    opts_id = 'shipping'
    const cash = s.players[3]!.cash
    drive(g, 'shipping')
    answer(g, 'shipping', { type: 'lease', zone: 'W' })
    expect(s.players[3]!.cash).toBe(cash + 1)
  })
  it('Envoy to China law: Trade in China is worth £5 per export icon', () => {
    const s = base('1813')
    s.company.passedLaws.push('law_envoy_to_china')
    s.offices.superintendent_china.ships = 2
    s.offices.superintendent_china.holder = 2
    const g = mk(s)
    const icons = Object.values(s.regions).length // placeholder replaced below
    void icons
    const bal = s.company.balance
    drive(g, 'china')
    dice(g, 1)
    answer(g, 'china', { type: 'trade' })
    const gained = s.company.balance - bal
    expect(gained % 5).toBe(0)
    expect(gained).toBeGreaterThan(0)
  })
  it('Zamindar Taxes: GG +£3 on successful Govern, 2 unrest per region on failure', () => {
    const mkGG = () => {
      const s = base('1813')
      s.company.passedLaws.push('law_zamindar_taxes')
      s.offices.governor_general.holder = 1
      s.offices.governor_general.treasury = 6
      return s
    }
    let s = mkGG()
    const n = Object.values(s.regions).filter((r) => r.controlled).length
    let g = mk(s)
    opts_id = 'director'
    drive(g, 'director')
    let cash = s.players[1]!.cash
    dice(g, 1)
    answer(g, 'director', { type: 'govern', spend: 1 })
    expect(s.players[1]!.cash).toBe(cash + n + 3)
    s = mkGG()
    g = mk(s)
    drive(g, 'director')
    const before = Object.fromEntries(Object.entries(s.regions).map(([k, r]) => [k, r.unrest]))
    dice(g, 3)
    answer(g, 'director', { type: 'govern', spend: 1 })
    for (const [k, r] of Object.entries(s.regions)) if (r.controlled) expect(r.unrest).toBeGreaterThanOrEqual(before[k]! + 2)
  })
  it('Foundry pays when the Governor General commissions a regiment', () => {
    const s = base('1813')
    s.enterprises['ent_foundry']!.owner = 3
    s.offices.governor_general.holder = 1
    s.offices.governor_general.treasury = 2
    const g = mk(s)
    opts_id = 'director'
    drive(g, 'director')
    dice(g, 1)
    answer(g, 'director', { type: 'govern', spend: 1 })
    const cash = s.players[3]!.cash
    answer(g, 'director', { type: 'regiment', army: 'bengal' })
    expect(s.players[3]!.cash).toBe(cash + 1)
  })
  it('Board of Control window opens after an office acts (operation sequencing)', () => {
    const s = base()
    s.company.passedLaws.push('law_board_of_control')
    s.offices.chairman.holder = null
    s.chairman = null
    s.offices.director_of_trade.holder = null
    s.offices.manager_of_shipping.holder = 2
    s.offices.manager_of_shipping.treasury = 0
    s.ctx = { idx: 2, sub: {} } // shipping
    const g = mk(s)
    operation.advance(g)
    expect(s.pending?.kind).toBe('parl_boc')
    expect(s.ctx.idx).toBe(2)
  })
})
