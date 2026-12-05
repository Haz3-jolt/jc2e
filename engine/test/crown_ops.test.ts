// crown_ops: the Crown's Company-Operation policies and favors (Crown Handbook p4-9) driven through the real handlers and the engine's Crown hook
// (resolveCrownPending) on hand-built states. Oracles: the handbook tables (page images crown_p4..p9) and rules p45-46.
import { describe, expect, it } from 'vitest'
import { apply, legalActions, newGame } from '../src/engine.js'
import { Game } from '../src/game.js'
import { OP_UNITS } from '../src/ops/index.js'
import { crownHandlers } from '../src/crown/handlers.js'
import { crownTable, CLIMATES } from '../src/data/crown.js'
import { resolveCrownPending, totalCubes } from '../src/crown/index.js'
import { TRANSFER_LISTS, allocPlan, solveTransferItem, assignTarget, debtAdvancements, peekNext, placementZone, selectPresidencies, tradeRouteLength } from '../src/crown/ops.js'
import type { Action, Climate, GameState, OfficeId, PlayerId, Presidency } from '../src/types.js'
import { vacateAll } from './helpers.js'

const BULL = 0, STAG = 1, LION = 2, BEAR = 3, PEACOCK = 4
const PRES: Presidency[] = ['bombay', 'madras', 'bengal']
const CROWN = 1 // solo: seat 0 = the soloist, seat 1 = the Crown

// ───────────────────────────── harness ─────────────────────────────
const handlerMap = (): Record<string, { options: (g: Game, p: never) => Action[]; apply: (g: Game, p: never, a: Action) => void }> => {
  const m: Record<string, never> = {}
  for (const u of Object.values(OP_UNITS)) Object.assign(m, u.handlers)
  Object.assign(m, crownHandlers)
  return m as never
}
const HANDLERS = handlerMap()
const handlerFor = (kind: string) => {
  const h = HANDLERS[kind]
  if (!h) throw new Error(`no handler for ${kind}`)
  return h as never
}

/** Crown game after setup, rewritten into a clean Operation phase: every office vacant, empty world, AI card 1 over a deck whose back reads Bengal, Madras, Bombay. */
function ops(cfg: { players?: number; climate?: Climate; seed?: number; difficulty?: 'easy' | 'normal' | 'hard' | 'expert' } = {}): GameState {
  let s = newGame({ scenario: '1710', players: cfg.players ?? 2, seed: cfg.seed ?? 3, crown: true, difficulty: cfg.difficulty ?? 'normal' })
  while (s.phase === 'setup') s = apply(s, legalActions(s)[0]!).state
  s = structuredClone(s)
  s.phase = 'operation'
  s.step = 'run'
  s.ctx = { idx: 0, sub: {} }
  s.pending = null
  vacateAll(s)
  for (const o of Object.values(s.offices)) o.treasury = 0
  for (const sh of Object.values(s.ships)) (sh.location = 'yard'), (sh.fatigued = false)
  s.extraShips = { W: 0, S: 0, E: 0 }
  s.companyShips = { W: 0, S: 0, E: 0 }
  s.offices.superintendent_china.ships = 0
  for (const e of Object.values(s.enterprises)) if (e.kind === 'shipyard') e.owner = null
  for (const p of PRES) {
    s.armies[p] = { commander: null, pieces: [] }
    s.writers[p] = []
  }
  for (const o of Object.values(s.orders)) (o.closed = false), (o.writer = null), (o.filled = false)
  s.officersInTraining = []
  s.court = []
  s.company.balance = 0
  s.company.debt = 0
  const c = s.crown!
  c.climate = (cfg.climate ?? BULL) as Climate
  c.aiCurrent = 1
  c.aiDeck = [8, 2, 3, 4, 5, 6, 7, 9, 10]
  c.aiDiscard = []
  c.memo.climateTurn = s.turn // no Set Climate flip unless a test wants it
  return s
}
const setPres = (s: GameState, who: Record<Presidency, PlayerId | null>): void => {
  for (const p of PRES) s.offices[`president_${p}` as OfficeId].holder = who[p]
}
const crownOffice = (s: GameState, o: OfficeId): void => void (s.offices[o].holder = CROWN)
const treasuries = (s: GameState): Record<string, number> => Object.fromEntries(Object.entries(s.offices).filter(([, o]) => o.treasury > 0).map(([k, o]) => [k, o.treasury]))

interface DriveOpts {
  /** favors the humans buy when a window offers them: [favor id, params?] (each used at most once, in the first window that offers it) */
  buy?: [string, Record<string, unknown>?][]
  /** answer to crown_choose (index) */
  choose?: number
}
/** Run one OpUnit like operation.ts does: the Crown's decisions are resolved by the engine hook, favor windows by `buy` (else everybody passes). Returns 'done' or 'human' (a human decision is pending). */
function drive(g: Game, unit: string, o: DriveOpts = {}): 'done' | 'human' {
  const s = g.s
  const buy = [...(o.buy ?? [])]
  for (let i = 0; i < 400; i++) {
    const p = s.pending
    if (p) {
      if (p.player === s.crown!.seat) {
        resolveCrownPending(g, handlerFor)
        continue
      }
      if (p.kind === 'crown_favor') {
        const opts = crownHandlers.crown_favor!.options(g, p)
        const idx = buy.findIndex(([f, prm]) => opts.some((a) => a.type === 'crown_favor' && a.favor === f && (!prm || JSON.stringify(a.params) === JSON.stringify(prm))))
        s.pending = null
        if (idx >= 0) {
          const [f, prm] = buy.splice(idx, 1)[0]!
          const a = opts.find((x) => x.type === 'crown_favor' && x.favor === f && (!prm || JSON.stringify(x.params) === JSON.stringify(prm)))!
          crownHandlers.crown_favor!.apply(g, p, a)
        } else crownHandlers.crown_favor!.apply(g, p, opts.find((a) => a.type === 'crown_favor_pass' && !(p.data.passed as number[]).includes(a.player))!)
        continue
      }
      if (p.kind === 'crown_choose') {
        const opts = crownHandlers.crown_choose!.options(g, p)
        s.pending = null
        crownHandlers.crown_choose!.apply(g, p, opts[o.choose ?? 0]!)
        continue
      }
      return 'human'
    }
    if (OP_UNITS[unit]!.advance(g)) return 'done'
  }
  throw new Error('unit does not settle')
}
/** Answer a pending human decision of an ops unit, then keep driving. */
function answer(g: Game, unit: string, a: Omit<Action, 'player'>, o: DriveOpts = {}): 'done' | 'human' {
  const p = g.s.pending!
  g.s.pending = null
  ;(handlerFor(p.kind) as { apply: (g: Game, p: unknown, a: Action) => void }).apply(g, p, { ...a, player: p.player! } as Action)
  return drive(g, unit, o)
}
/** Run a unit to its end (the Crown being the only decision maker) and return the state. */
function run1(s: GameState, unit: string, o: DriveOpts = {}): GameState {
  const g = new Game(s)
  expect(drive(g, unit, o)).toBe('done')
  expect(totalCubes(s)).toBe(12)
  return s
}
const decisions = (s: GameState): string[] => s.log.filter((l) => l.text.startsWith('Crown decides')).map((l) => l.text.replace('Crown decides ', ''))
const fallbacks = (s: GameState): Record<string, number> => s.crown!.fallbacks

// ───────────────────────────── tables ─────────────────────────────
describe('handbook tables used by the ops policies', () => {
  it('the transfer priority lists match the printed text line by line', () => {
    const rows = crownTable('transfer_priority_list').rows
    CLIMATES.forEach((cl, i) => {
      expect(rows[i].climate).toBe(cl)
      expect(TRANSFER_LISTS[i]!.map((it) => it.text)).toEqual(rows[i].priority_list)
    })
  })
  it('allocation lists have the printed number of lines per climate', () => {
    const rows = crownTable('crown_chairman_allocate_balance').rows
    expect(rows.map((r: { priority_list: string[] }) => r.priority_list.length)).toEqual([2, 3, 4, 4, 3])
  })
})

// ───────────────────────────── Chairman: the Crown is Chairman (p5) ─────────────────────────────
describe('Chairman (the Crown): Seek Debt and Allocate Company Balance', () => {
  const chair = (climate: Climate, f: (s: GameState) => void, o: DriveOpts = {}): GameState => {
    const s = ops({ climate })
    crownOffice(s, 'chairman')
    s.chairman = CROWN
    f(s)
    return run1(s, 'chairman', o)
  }
  it('bull: one advance per Presidency with an open home port; then £4 to each of them (AI Presidency order), £5 to the Director of Trade, remainder to the Manager of Shipping', () => {
    const s = chair(BULL, (s) => {
      s.orders['madras_1']!.closed = true // Madras has no open home port: 2 advances
      s.company.balance = 4
    })
    expect(s.company.debt).toBe(2)
    expect(s.company.balance).toBe(0)
    expect(treasuries(s)).toEqual({ president_bengal: 4, president_bombay: 4, director_of_trade: 5, manager_of_shipping: 1 }) // 4 + 10 = 14 = 4 + 4 + 5 + 1
    expect(fallbacks(s)).toEqual({})
  })
  it('bull: a step that cannot be performed in full gets what is left (and later steps nothing)', () => {
    const s = chair(BULL, (s) => {
      s.orders['madras_1']!.closed = true
      s.orders['bombay_3']!.closed = true // one advance: £5
      s.company.balance = 0
    })
    expect(s.company.debt).toBe(1)
    expect(treasuries(s)).toEqual({ president_bengal: 4, director_of_trade: 1 }) // £5: £4 to Bengal (open port) then the last £1 to the DoT
  })
  it('stag: one advance per open home port; £4 to each CROWN Presidency with an open home port, £1 to each Presidency with a Crown writer, £3 to the DoT', () => {
    const s = chair(STAG, (s) => {
      setPres(s, { bombay: CROWN, madras: 0, bengal: CROWN })
      s.orders['bengal_2']!.closed = true // Bengal's port is closed: 2 advances, and Bengal gets nothing in step 1
      s.writers.madras = [CROWN]
      s.writers.bombay = [CROWN, 0]
    })
    expect(s.company.debt).toBe(2)
    expect(treasuries(s)).toEqual({ president_bombay: 5, president_madras: 1, director_of_trade: 3, manager_of_shipping: 1 }) // 10 = 4 + (1 + 1) + 3 + 1
  })
  it('lion: one advance per sea zone with fewer than 2 ships; £5 to the Manager of Shipping per such Presidency, £4 to the Crown Presidency with the most ships, £3 DoT, £1 per Crown writer, then the remainder', () => {
    const s = chair(LION, (s) => {
      setPres(s, { bombay: CROWN, madras: 0, bengal: CROWN })
      s.extraShips = { W: 2, S: 1, E: 0 } // S and E have fewer than 2 ships
      s.writers.madras = [CROWN]
      s.writers.bengal = [CROWN, CROWN]
      s.company.balance = 20
    })
    expect(s.company.debt).toBe(2)
    // 30 = MoS 10 + Bombay 4 (Crown Presidency with the most ships: W has 2) + DoT 3 + Madras 1 + Bengal 1 (£1 per Presidency, not per writer) + remainder 11 to the MoS
    expect(treasuries(s)).toEqual({ manager_of_shipping: 21, president_bombay: 4, director_of_trade: 3, president_madras: 1, president_bengal: 1 })
  })
  it('lion: China ships count in the East when counting ships per sea zone', () => {
    const s = chair(LION, (s) => {
      s.extraShips = { W: 2, S: 2, E: 1 }
      s.offices.superintendent_china.ships = 1 // E has 1 + 1 = 2 ships: no advance
    })
    expect(s.company.debt).toBe(0)
  })
  it('bear: one advance per Presidency where the Crown is Commander or has a majority of Army box pieces; £4 per majority, £2 per Crown Governor, £4 Crown GG, £2 per Crown writer', () => {
    const s = chair(BEAR, (s) => {
      s.armies.bombay.commander = CROWN
      s.armies.madras.pieces = [{ kind: 'officer', owner: CROWN, exhausted: false }, { kind: 'officer', owner: 0, exhausted: false }, { kind: 'officer', owner: CROWN, exhausted: false }]
      s.armies.bengal.pieces = [{ kind: 'officer', owner: 0, exhausted: false }, { kind: 'officer', owner: CROWN, exhausted: false }] // equality: no majority
      s.regions.bombay.controlled = true
      s.regions.bombay.presidency = 'bombay'
      s.offices.governor_bombay.inPlay = true
      s.offices.governor_bombay.holder = CROWN
      s.writers.bengal = [CROWN]
    })
    expect(s.company.debt).toBe(2) // Bombay (Commander), Madras (majority)
    expect(treasuries(s)).toEqual({ president_madras: 4, president_bombay: 2, president_bengal: 2, manager_of_shipping: 2 }) // 10
  })
  it('peacock: the Debt marker does not advance; £5 per Commander/majority Presidency, £2 per Crown Governor, £5 to the Crown Governor General; the rest to the MoS', () => {
    const s = chair(PEACOCK, (s) => {
      s.armies.bombay.commander = CROWN
      s.armies.madras.pieces = [{ kind: 'officer', owner: CROWN, exhausted: false }]
      s.regions.bombay.controlled = true
      s.regions.bombay.presidency = 'bombay'
      s.offices.governor_bombay.inPlay = true
      s.offices.governor_bombay.holder = CROWN
      s.offices.governor_general.inPlay = true
      s.offices.governor_general.holder = CROWN
      s.offices.director_of_trade.inPlay = false
      s.company.balance = 20
    })
    expect(s.company.debt).toBe(0)
    expect(treasuries(s)).toEqual({ president_madras: 5, president_bombay: 7, governor_general: 5, manager_of_shipping: 3 }) // 20 = 5 + 5 + 2 + 5 + 3
  })
  it('the plan lists exactly the printed steps', () => {
    const s = ops({ climate: STAG })
    setPres(s, { bombay: CROWN, madras: 0, bengal: CROWN })
    expect(allocPlan(s).map((e) => [e.step, e.office, e.amount])).toEqual([
      [1, 'president_bengal', 4], [1, 'president_bombay', 4], [2, 'manager_of_shipping', Infinity], // no Crown writers: step 2 empty
      [3, 'director_of_trade', 3],
    ].filter((x) => x[0] !== 2).concat([[4, 'manager_of_shipping', Infinity]]) as never)
    expect(debtAdvancements(s)).toBe(3)
  })
  it('favors: one more / one less Debt advancement before the first decision, cost by climate (bull/stag -1/-2, lion -2/-2, bear -2/-1, peacock -3/none)', () => {
    const cost = (climate: Climate, favor: string): number | null => {
      const s = ops({ climate })
      crownOffice(s, 'chairman')
      s.chairman = CROWN
      s.orders['madras_1']!.closed = true // bull/stag: 2 advances
      s.extraShips = { W: 0, S: 2, E: 2 }
      s.armies.bombay.commander = CROWN
      const g = new Game(s)
      const before = s.crown!.cubes.humans[0]!
      drive(g, 'chairman', { buy: [[favor]] })
      const paid = before - s.crown!.cubes.humans[0]!
      return paid || null
    }
    expect([BULL, STAG, LION, BEAR, PEACOCK].map((c) => cost(c as Climate, 'ch_debt_more'))).toEqual([1, 1, 2, 2, 3])
    expect([BULL, STAG, LION, BEAR, PEACOCK].map((c) => cost(c as Climate, 'ch_debt_less'))).toEqual([2, 2, 2, 1, null])
  })
  it('favor: one more advancement changes the count (3 free advances, then the 4th needs the Court: the soloist is asked)', () => {
    const s = ops({ climate: BULL })
    crownOffice(s, 'chairman')
    s.chairman = CROWN
    s.chairmanShare = true
    s.court = [0, 0, 0, 1] // soloist 3 shares, Crown 2 (of 5)
    const g = new Game(s)
    expect(drive(g, 'chairman', { buy: [['ch_debt_more']] })).toBe('human')
    expect(s.pending!.kind).toBe('ops_chairman_consent')
    expect(s.pending!.player).toBe(0)
    expect(s.company.debt).toBe(3)
    expect(answer(g, 'chairman', { type: 'consent' })).toBe('done')
    expect(s.company.debt).toBe(4)
    expect(s.company.balance).toBe(0) // £20 allocated: 3 ports * £4 + £5 DoT + remainder
    expect(treasuries(s).manager_of_shipping).toBe(3)
  })
  it('favor: one less advancement', () => {
    const s = run1(
      (() => {
        const s = ops({ climate: BULL })
        crownOffice(s, 'chairman')
        s.chairman = CROWN
        return s
      })(),
      'chairman',
      { buy: [['ch_debt_less']] },
    )
    expect(s.company.debt).toBe(2)
  })
  it('favor: request £3 (or less) for a specific office before a step of the allocation list (-1 cube each)', () => {
    const s = ops({ climate: BULL })
    crownOffice(s, 'chairman')
    s.chairman = CROWN
    s.orders['madras_1']!.closed = true
    s.orders['bombay_3']!.closed = true
    s.company.balance = 0 // one advance: £5
    const g = new Game(s)
    const before = s.crown!.cubes.humans[0]!
    drive(g, 'chairman', { buy: [['ch_alloc_request', { office: 'president_madras', amount: 3 }]] })
    expect(before - s.crown!.cubes.humans[0]!).toBe(1)
    expect(treasuries(s)).toEqual({ president_madras: 3, president_bengal: 2 }) // £3 requested, then step 1 gets the remaining £2
  })
  it('Set Climate: the Crown Chairman flips a new AI card before it acts, the climate comes from the new card\'s chart', () => {
    const s = ops({ climate: BULL })
    crownOffice(s, 'chairman')
    s.chairman = CROWN
    delete s.crown!.memo.climateTurn
    const old = s.crown!.aiCurrent
    const first = s.crown!.aiDeck[0]
    run1(s, 'chairman')
    expect(s.crown!.aiCurrent).toBe(first)
    expect(s.crown!.aiDiscard).toContain(old)
    expect(s.log.some((l) => l.text.startsWith('New AI card'))).toBe(true)
    expect(s.crown!.memo.climateTurn).toBe(s.turn)
  })
})

// ───────────────────────────── Chairman: a player is Chairman (p4) ─────────────────────────────
describe('Chairman (a player): consent favors, allocation rewards, Set Climate after acting', () => {
  const human = (climate: Climate): GameState => {
    const s = ops({ climate })
    s.offices.chairman.holder = 0
    s.chairman = 0
    s.chairmanShare = true
    return s
  }
  it('the Crown refuses to consent to an extra advance unless a favor buys it (first extra: -1/-2/-3/-4/-6 by climate; later extras -1)', () => {
    const paid = (climate: Climate, buy: boolean): { debt: number; cost: number } => {
      const s = human(climate)
      s.court = [1, 1, 1] // soloist 1 share, Crown 3: the soloist needs the Crown's consent
      const g = new Game(s)
      expect(drive(g, 'chairman')).toBe('human')
      for (let i = 0; i < 3; i++) expect(answer(g, 'chairman', { type: 'seek_debt' }, { buy: buy ? [['ch_consent_first']] : [] })).toBe('human')
      const before = s.crown!.cubes.humans[0]!
      s.company.balance = 0
      answer(g, 'chairman', { type: 'seek_debt' }, { buy: buy ? [['ch_consent_first']] : [] }) // asks the Crown (resolved by the engine hook)
      return { debt: s.company.debt, cost: before - s.crown!.cubes.humans[0]! }
    }
    expect([BULL, STAG, LION, BEAR, PEACOCK].map((c) => paid(c as Climate, true).cost)).toEqual([1, 2, 3, 4, 6].map((x) => Math.min(x, 6)))
    expect(paid(BULL, true).debt).toBe(4)
    expect(paid(BULL, false)).toEqual({ debt: 3, cost: 0 }) // refused
  })
  it('a further extra advance costs -1 whatever the climate', () => {
    const s = human(LION)
    s.court = [1, 1, 1, 1, 1, 1] // Crown 6 shares: every extra advance needs it
    const g = new Game(s)
    drive(g, 'chairman')
    for (let i = 0; i < 3; i++) answer(g, 'chairman', { type: 'seek_debt' })
    const before = s.crown!.cubes.humans[0]!
    answer(g, 'chairman', { type: 'seek_debt' }, { buy: [['ch_consent_first']] })
    expect(before - s.crown!.cubes.humans[0]!).toBe(3)
    const mid = s.crown!.cubes.humans[0]!
    answer(g, 'chairman', { type: 'seek_debt' }, { buy: [['ch_consent_more']] })
    expect(mid - s.crown!.cubes.humans[0]!).toBe(1)
    expect(s.company.debt).toBe(5)
  })
  it('+1 cube for allocating £3 (bull), £4 (stag, lion, bear) or £5 (peacock) to a Crown office, none for less', () => {
    const gain = (climate: Climate, amount: number, office: OfficeId = 'manager_of_shipping'): number => {
      const s = human(climate)
      s.company.balance = 10
      crownOffice(s, office)
      s.crown!.cubes = { crown: 6, humans: { 0: 6 } }
      const g = new Game(s)
      drive(g, 'chairman')
      answer(g, 'chairman', { type: 'allocate', office, amount })
      return s.crown!.cubes.humans[0]! - 6
    }
    expect([[BULL, 3], [BULL, 2], [STAG, 3], [STAG, 4], [LION, 4], [BEAR, 4], [PEACOCK, 4], [PEACOCK, 5]].map(([c, a]) => gain(c as Climate, a!))).toEqual([1, 0, 0, 1, 1, 1, 0, 1])
    // an office the Crown does not hold gives nothing; a Presidency whose President is the Crown does
    const s = human(BULL)
    s.company.balance = 10
    const g = new Game(s)
    drive(g, 'chairman')
    answer(g, 'chairman', { type: 'allocate', office: 'president_bombay', amount: 3 })
    expect(s.crown!.cubes.humans[0]).toBe(6)
    expect(gain(BULL, 3, 'president_bombay')).toBe(1)
  })
  it('the gain is limited to the cubes the Crown holds', () => {
    const s = human(BULL)
    s.company.balance = 10
    crownOffice(s, 'manager_of_shipping')
    s.crown!.cubes = { crown: 0, humans: { 0: 12 } }
    const g = new Game(s)
    drive(g, 'chairman')
    answer(g, 'chairman', { type: 'allocate', office: 'manager_of_shipping', amount: 3 })
    expect(s.crown!.cubes.humans[0]).toBe(12)
  })
  it('Set Climate: a new AI card is flipped once the player Chairman has finished acting', () => {
    const s = human(BULL)
    delete s.crown!.memo.climateTurn
    const g = new Game(s)
    expect(drive(g, 'chairman')).toBe('human')
    const first = s.crown!.aiDeck[0]
    expect(s.crown!.aiCurrent).toBe(1) // not yet
    expect(answer(g, 'chairman', { type: 'done' })).toBe('done')
    expect(s.crown!.aiCurrent).toBe(first)
  })
})

// ───────────────────────────── Director of Trade (the Crown): Special Envoy and Transfers (p6-7) ─────────────────────────────
/** Close every order, then open exactly the listed ones: "trade route length" of a Presidency = size of the open set connected to its home port. */
function setRoutes(s: GameState, open: string[]): void {
  for (const [id, o] of Object.entries(s.orders)) o.closed = !open.includes(id)
}
const SHORT_LONG = ['bombay_3', 'bombay_1', 'bombay_2', 'madras_1', 'madras_2', 'bengal_2'] // routes: bombay 3, madras 2, bengal 1
function giveShip(s: GameState, name: string, loc: 'W' | 'S' | 'E', owner: PlayerId | null, fatigued = false): void {
  s.ships[name]!.location = loc
  s.ships[name]!.fatigued = fatigued
  s.enterprises[`ship:${name}`]!.owner = owner
}
const shipsAt = (s: GameState): Record<'W' | 'S' | 'E', string[]> => {
  const out: Record<'W' | 'S' | 'E', string[]> = { W: [], S: [], E: [] }
  for (const [n, sh] of Object.entries(s.ships)) if (sh.location === 'W' || sh.location === 'S' || sh.location === 'E') out[sh.location].push(n)
  return out
}
const dot = (climate: Climate, f: (s: GameState) => void, o: DriveOpts = {}): GameState => {
  const s = ops({ climate })
  crownOffice(s, 'director_of_trade')
  setRoutes(s, SHORT_LONG)
  f(s)
  return run1(s, 'director', o)
}
describe('Director of Trade (the Crown): trade routes (rules p46)', () => {
  it('route length = open orders connected to the home port (closed / occupied orders and other home regions do not count)', () => {
    const s = ops()
    setRoutes(s, SHORT_LONG)
    expect(PRES.map((p) => tradeRouteLength(s, p))).toEqual([3, 2, 1])
    s.orders['bombay_1']!.writer = { player: 0, presidency: 'bombay' }
    expect(tradeRouteLength(s, 'bombay')).toBe(2)
    s.orders['bombay_3']!.closed = true // the home port itself is closed: no route
    expect(tradeRouteLength(s, 'bombay')).toBe(0)
    setRoutes(s, ['bombay_3', 'mysore_1', 'mysore_2', 'madras_2', 'madras_1'])
    expect(tradeRouteLength(s, 'bombay')).toBe(3) // Madras's home region is not available to Bombay
    expect(tradeRouteLength(s, 'madras')).toBe(4) // madras_1 - madras_2 - mysore_2 - mysore_1 (bombay_3 is Bombay's home port: its region is not available to Madras)
  })
})

describe('Director of Trade (the Crown): Special Envoy', () => {
  const envoy = (climate: Climate, treasury: number, closed: string[], f: (s: GameState) => void = () => {}, o: DriveOpts = {}) => {
    const s = ops({ climate })
    crownOffice(s, 'director_of_trade')
    s.offices.director_of_trade.treasury = treasury
    for (const id of closed) s.orders[id]!.closed = true
    s.offices.superintendent_china.inPlay = true // no China to open: Special Envoy only opens orders
    f(s)
    const g = new Game(s)
    g.d6 = () => 1 // every Envoy check succeeds
    expect(drive(g, 'director', o)).toBe('done')
    return s
  }
  const closedOrders = (s: GameState): string[] => Object.entries(s.orders).filter(([, o]) => o.closed).map(([k]) => k).sort()
  it('uses exactly £3 per action, repeats while £3+ remains, opens the northernmost closed order of the first AI-card region not controlled by the Company', () => {
    // priority: madras, mysore, bombay, punjab, delhi, maratha, hyderabad, bengal
    const s = envoy(BULL, 7, ['bombay_2', 'punjab_1', 'delhi_2', 'maratha_2'])
    expect(s.offices.director_of_trade.treasury).toBe(1) // 7 -> 4 -> 1
    expect(closedOrders(s)).toEqual(['delhi_2', 'maratha_2']) // Bombay's (first) then Punjab's order were opened
    const t = envoy(BULL, 5, ['bombay_2', 'punjab_1'], (s) => {
      s.regions.bombay.controlled = true // Company-controlled regions are skipped
      s.regions.bombay.presidency = 'bombay'
    })
    expect(t.offices.director_of_trade.treasury).toBe(2)
    expect(closedOrders(t)).toEqual(['bombay_2'])
    expect(fallbacks(s)).toEqual({})
  })
  it('within the region the northernmost closed order is opened', () => {
    const s = envoy(STAG, 3, ['delhi_1', 'delhi_2', 'delhi_3', 'maratha_2'])
    expect(closedOrders(s)).toEqual(['delhi_2', 'delhi_3', 'maratha_2']) // delhi_1 has north rank 1
  })
  it('skips when £3 is not available', () => {
    const s = envoy(BEAR, 2, ['bombay_2'])
    expect(s.offices.director_of_trade.treasury).toBe(2)
    expect(closedOrders(s)).toEqual(['bombay_2'])
  })
  it('favor: force the Crown to spend more or less (any amount, zero skips the remaining Envoy actions): -2 bull/stag, -1 lion/bear/peacock', () => {
    const cost = (c: Climate, spend: number): number => {
      let paid = 0
      const s = ops({ climate: c })
      crownOffice(s, 'director_of_trade')
      s.offices.director_of_trade.treasury = 9
      s.orders['bombay_2']!.closed = true
      s.offices.superintendent_china.inPlay = true
      const g = new Game(s)
      g.d6 = () => 1
      const before = s.crown!.cubes.humans[0]!
      drive(g, 'director', { buy: [['dot_envoy_spend', { spend }]] })
      paid = before - s.crown!.cubes.humans[0]!
      return paid
    }
    expect([BULL, STAG, LION, BEAR, PEACOCK].map((c) => cost(c as Climate, 0))).toEqual([2, 2, 1, 1, 1])
    const skip = envoy(BULL, 9, ['bombay_2'], () => {}, { buy: [['dot_envoy_spend', { spend: 0 }]] })
    expect(skip.offices.director_of_trade.treasury).toBe(9)
    expect(closedOrders(skip)).toEqual(['bombay_2'])
    const more = envoy(BULL, 9, ['bombay_2', 'punjab_1'], () => {}, { buy: [['dot_envoy_spend', { spend: 5 }]] })
    expect(more.offices.director_of_trade.treasury).toBe(1) // 5 dice for the first action, then £3 for the second: 9 - 5 - 3
    expect(closedOrders(more)).toEqual([])
  })
  it('favors: target a specific order (-1); open trade with China (-3)', () => {
    const s = envoy(BULL, 3, ['bombay_2', 'delhi_2'], () => {}, { buy: [['dot_target_order', { order: 'delhi_2' }]] })
    expect(closedOrders(s)).toEqual(['bombay_2'])
    expect(s.crown!.cubes.humans[0]).toBe(5)
    const china = ops({ climate: BULL })
    crownOffice(china, 'director_of_trade')
    china.offices.director_of_trade.treasury = 3
    china.orders['bombay_2']!.closed = true
    china.offices.chairman.holder = 0
    const g = new Game(china)
    g.d6 = () => 1
    drive(g, 'director', { buy: [['dot_open_china']] })
    expect(china.offices.superintendent_china.inPlay).toBe(true)
    expect(china.orders['bombay_2']!.closed).toBe(true) // China was opened instead
    expect(china.crown!.cubes.humans[0]).toBe(3)
  })
})

describe('Director of Trade (the Crown): Transfer Priority List', () => {
  const C = CROWN
  const china = (s: GameState) => void (s.offices.superintendent_china.inPlay = true)
  it('bull 1+2: a Crown writer from the shortest route to the longest, then a ship likewise; two transfers only (line 3 is not reached)', () => {
    const s = dot(BULL, (s) => {
      s.writers.bengal = [C]
      s.writers.madras = [C]
      s.writers.bombay = [0]
      s.companyShips.E = 1
    })
    expect(s.writers).toEqual({ bombay: [0, C], madras: [C], bengal: [] }) // routes: Bombay 3, Madras 2, Bengal 1
    expect(s.companyShips).toEqual({ W: 1, S: 0, E: 0 })
  })
  it('bull 3: a player writer from the longest route to the shortest', () => {
    const s = dot(BULL, (s) => (s.writers.bombay = [0, C]))
    expect(s.writers).toEqual({ bombay: [C], madras: [], bengal: [0] }) // the player writer (not the Crown\'s) goes Bombay -> Bengal
  })
  it('ship choice: Company ships, then non-fatigued ships, then Crown ships, then player ships (the printed example)', () => {
    const moved = (setup: (s: GameState) => void): string[] => shipsAt(dot(STAG, setup)).W
    // a player ship and a fatigued Crown ship: the player ship is transferred
    expect(moved((s) => (giveShip(s, 'Samaritan', 'E', 0), giveShip(s, 'Union', 'E', C, true)))).toEqual(['Samaritan'])
    // non-fatigued Crown ship before a non-fatigued player ship
    expect(moved((s) => (giveShip(s, 'Samaritan', 'E', 0), giveShip(s, 'Union', 'E', C)))).toEqual(['Union'])
    // all fatigued: Crown first
    expect(moved((s) => (giveShip(s, 'Samaritan', 'E', 0, true), giveShip(s, 'Union', 'E', C, true)))).toEqual(['Union'])
    // a Company ship goes before any player or Crown ship
    const s = dot(STAG, (s) => (giveShip(s, 'Union', 'E', C), (s.companyShips.E = 1)))
    expect(s.companyShips.W).toBe(1)
    expect(shipsAt(s).W).toEqual([])
    // ...and an extra (leased) ship counts as a Company ship, before the Crown's
    expect(shipsAt(dot(STAG, (s) => (giveShip(s, 'Union', 'E', C), (s.extraShips.E = 1)))).W).toEqual([])
  })
  it('stag 1: a ship from the shortest route to the longest; 2: a Crown writer from the fewest ships to the most', () => {
    const s = dot(STAG, (s) => {
      s.companyShips.E = 1
      s.extraShips.S = 3 // (after line 1) ships: W 1, S 3, E 0
      s.writers.bengal = [C]
    })
    expect(s.companyShips).toEqual({ W: 1, S: 0, E: 0 })
    expect(s.writers).toEqual({ bombay: [], madras: [C], bengal: [] }) // fewest ships: Bengal (0); most: Madras (3)
  })
  it('ties between viable Presidencies: the AI card arrows (Bengal, Madras, Bombay), determining where the transfer comes from first', () => {
    const s = ops({ climate: STAG })
    s.extraShips = { W: 2, S: 2, E: 2 } // every Presidency has 2 ships: all are "fewest" and all are "most"
    const legal: Action[] = []
    for (const from of PRES) for (const to of PRES) if (from !== to) legal.push({ type: 'transfer_writer', player: CROWN, from, to, owner: CROWN })
    const r = solveTransferItem(s, TRANSFER_LISTS[STAG]![1]!, legal) as Action
    expect([r.from, r.to]).toEqual(['bengal', 'madras']) // from: black arrow (Bengal); to: the next candidate by the arrows (Madras)
    const only = legal.filter((a) => a.from !== 'bengal')
    const r2 = solveTransferItem(s, TRANSFER_LISTS[STAG]![1]!, only) as Action
    expect([r2.from, r2.to]).toEqual(['madras', 'bengal'])
  })
  it('stag 3: a player writer from the longest route to the shortest', () => {
    const s = dot(STAG, (s) => (s.writers.bombay = [0, 0]))
    expect(s.writers).toEqual({ bombay: [0], madras: [], bengal: [0] })
  })
  it('lion 1+2: a ship from the fewest Crown writers to the most; a Crown writer from the fewest ships to the most', () => {
    const s = dot(LION, (s) => {
      s.writers.bombay = [C, C]
      s.writers.madras = [C]
      s.companyShips.E = 1
    })
    expect(s.companyShips).toEqual({ W: 1, S: 0, E: 0 }) // fewest Crown writers: Bengal (0); most: Bombay (2)
    expect(s.writers).toEqual({ bombay: [C, C, C], madras: [], bengal: [] }) // ships now W 1: fewest S/E (0); Madras has the writer; most: Bombay
  })
  it('lion 2: a Crown writer from the Presidency with the fewest ships to the one with the most', () => {
    const s = dot(LION, (s) => {
      s.writers.bengal = [C]
      s.writers.madras = [C]
      s.companyShips.S = 2 // line 1 cannot move a ship: the fewest-Crown-writers Presidency (Bombay) has none
    })
    expect(s.writers).toEqual({ bombay: [], madras: [C, C], bengal: [] }) // fewest ships: Bombay/Bengal (0), the Crown writer is in Bengal; most ships: Madras
    expect(s.companyShips).toEqual({ W: 0, S: 2, E: 0 })
  })
  it('lion 3: a ship from the Presidency with the fewest Crown writers to China (only Company ships can go there)', () => {
    const a = dot(LION, (s) => {
      china(s)
      s.companyShips = { W: 1, S: 1, E: 0 } // nobody has a Crown writer: all three are "fewest"; Madras comes first of the two with ships
    })
    expect(a.offices.superintendent_china.ships).toBe(1)
    expect(a.companyShips).toEqual({ W: 1, S: 0, E: 0 })
    const b = dot(LION, (s) => {
      china(s)
      giveShip(s, 'Samaritan', 'S', 0) // a player ship cannot go to China: the Company ship of Bombay does
      s.companyShips.W = 1
    })
    expect(b.offices.superintendent_china.ships).toBe(1)
    expect(b.companyShips.W).toBe(0)
    expect(shipsAt(b).S).toEqual(['Samaritan'])
    const c = dot(LION, (s) => (s.companyShips.W = 1)) // China not open: nothing to do
    expect(c.companyShips.W).toBe(1)
  })
  it('lion 4: a ship from the Presidency with the most player writers to the one with the fewest', () => {
    const s = dot(LION, (s) => {
      s.writers.bombay = [0, 0]
      s.writers.madras = [0]
      s.companyShips.W = 1
    })
    expect(s.companyShips).toEqual({ W: 0, S: 0, E: 1 }) // fewest player writers: Bengal (0)
  })
  it('bear 1: a ship from a player Presidency to a Crown Presidency (AI arrows between the Crown Presidencies)', () => {
    const s = dot(BEAR, (s) => {
      setPres(s, { bombay: 0, madras: C, bengal: C })
      s.companyShips.W = 1
    })
    expect(s.companyShips).toEqual({ W: 0, S: 0, E: 1 })
  })
  it('bear 2: a Crown writer from the fewest ships to the most', () => {
    const s = dot(BEAR, (s) => {
      setPres(s, { bombay: 0, madras: C, bengal: C })
      s.extraShips.S = 2
      s.writers.bengal = [C]
    })
    expect(s.writers).toEqual({ bombay: [], madras: [C], bengal: [] })
  })
  it('bear 3: a Crown writer from a player Presidency to a Crown Presidency', () => {
    const s = dot(BEAR, (s) => {
      setPres(s, { bombay: 0, madras: C, bengal: C })
      s.writers.bombay = [C, 0]
    })
    expect(s.writers).toEqual({ bombay: [0], madras: [], bengal: [C] })
  })
  it('peacock 1+2: a Crown writer from a player Presidency to a Crown Presidency, then a ship from the fewest Crown writers to the most', () => {
    const s = dot(PEACOCK, (s) => {
      setPres(s, { bombay: 0, madras: C, bengal: C })
      s.writers.bombay = [C]
      s.companyShips.S = 1
    })
    expect(s.writers).toEqual({ bombay: [], madras: [], bengal: [C] })
    expect(s.companyShips).toEqual({ W: 0, S: 0, E: 1 }) // most Crown writers: Bengal; fewest: Bombay, Madras (Madras has the ship)
  })
  it('peacock 2 and 3 are printed identically: both are performed in turn (two ships move)', () => {
    const s = dot(PEACOCK, (s) => {
      setPres(s, { bombay: C, madras: C, bengal: C })
      s.writers.bengal = [C]
      s.companyShips.S = 2
    })
    expect(s.companyShips).toEqual({ W: 0, S: 0, E: 2 })
  })
  it('peacock 4: a player writer from a player Presidency to a Crown Presidency', () => {
    const s = dot(PEACOCK, (s) => {
      setPres(s, { bombay: 0, madras: C, bengal: C })
      s.writers.bombay = [0, 0]
    })
    expect(s.writers).toEqual({ bombay: [0], madras: [], bengal: [0] })
  })
  it('"longest" needs at least 1 (nobody can be the longest when every home port is closed); "shortest" includes zero', () => {
    const s = ops()
    setRoutes(s, [])
    expect(selectPresidencies(s, { m: 'route', ext: 'max' })).toEqual([])
    expect(selectPresidencies(s, { m: 'route', ext: 'min' }).sort()).toEqual(['bengal', 'bombay', 'madras'])
  })
  it('favors: prevent a transfer (-1, counts as one of the two); transfer something of your choice (-2, counts as one, cannot undo a previous one)', () => {
    const setup = (s: GameState) => {
      s.writers.bengal = [C]
      s.writers.madras = [C]
      s.writers.bombay = [0]
      s.companyShips.E = 1
    }
    const one = dot(BULL, setup, { buy: [['dot_prevent_transfer']] })
    expect(one.writers).toEqual({ bombay: [0, C], madras: [C], bengal: [] }) // only the first line was performed
    expect(one.companyShips.E).toBe(1)
    expect(one.crown!.cubes.humans[0]).toBe(5)
    const none = dot(BULL, setup, { buy: [['dot_prevent_transfer'], ['dot_prevent_transfer']] })
    expect(none.writers).toEqual({ bombay: [0], madras: [C], bengal: [C] })
    expect(none.crown!.cubes.humans[0]).toBe(4)
    const choice = dot(BULL, setup, { buy: [['dot_choose_transfer', { type: 'transfer_writer', from: 'madras', to: 'bengal', owner: C }]] })
    expect(choice.crown!.cubes.humans[0]).toBe(4)
    // the favor used one of the two: the Crown made one more (line 1: Crown writer shortest -> longest; Bengal now has 2 writers, route lengths unchanged)
    expect(decisions(choice).filter((d) => d.startsWith('ops_director_transfer')).length).toBe(1)
  })
  it('rewards for a player Director of Trade: +1 for opening an order in the home region of a Crown Presidency with a Crown writer (bull/stag/lion), +1 for balance afterwards', () => {
    const base = (climate: Climate): GameState => {
      const s = ops({ climate })
      s.offices.director_of_trade.holder = 0
      s.offices.director_of_trade.treasury = 3
      s.offices.superintendent_china.inPlay = true
      setPres(s, { bombay: CROWN, madras: 0, bengal: 0 })
      s.writers.bombay = [CROWN]
      s.orders['bombay_2']!.closed = true
      s.orders['delhi_2']!.closed = true
      return s
    }
    const open = (climate: Climate, order: string): number => {
      const s = base(climate)
      s.writers = { bombay: [CROWN], madras: [], bengal: [] }
      const g = new Game(s)
      g.d6 = () => 1
      expect(drive(g, 'director')).toBe('human')
      expect(answer(g, 'director', { type: 'envoy', spend: 3 })).toBe('human')
      expect(answer(g, 'director', { type: 'open_order', order })).toBe('human') // the transfers
      expect(answer(g, 'director', { type: 'done' })).toBe('done')
      return s.crown!.cubes.humans[0]! - 6
    }
    // (balance reward also applies at the end of the office; compare against the balance-only baseline)
    const gain = (climate: Climate, order: string) => open(climate, order)
    expect([BULL, STAG, LION].map((c) => gain(c as Climate, 'bombay_2'))).toEqual([2, 2, 2]) // opening reward + balanced (no Presidency has 2 more ships/writers than another)
    expect([BULL, STAG, LION].map((c) => gain(c as Climate, 'delhi_2'))).toEqual([1, 1, 1]) // not a Crown Presidency's home region: only the balance reward
    expect([BEAR, PEACOCK].map((c) => gain(c as Climate, 'bombay_2'))).toEqual([0, 0])
  })
})

// ───────────────────────────── Governor General (the Crown): Govern (p7) ─────────────────────────────
describe('Governor General (the Crown): Govern', () => {
  const gg = (climate: Climate, treasury: number, d6: number, f: (s: GameState) => void = () => {}, o: DriveOpts = {}, regions: Presidency[] = PRES): GameState => {
    const s = ops({ climate })
    crownOffice(s, 'governor_general')
    s.offices.governor_general.inPlay = true
    s.offices.director_of_trade.inPlay = false
    s.offices.governor_general.treasury = treasury
    for (const p of regions) {
      s.regions[p].controlled = true
      s.regions[p].presidency = p
    }
    f(s)
    const g = new Game(s)
    g.d6 = () => d6
    expect(drive(g, 'director', o)).toBe('done')
    return s
  }
  it('rolls exactly the required number of dice (bull 5, stag/lion/bear 3, peacock 2) while the treasury allows it', () => {
    const left = (c: Climate, t: number) => gg(c, t, 3).offices.governor_general.treasury // every roll fails (3-4)
    expect([BULL, STAG, LION, BEAR, PEACOCK].map((c) => left(c as Climate, 12))).toEqual([2, 0, 0, 0, 0]) // 12 = 5+5+2 | 3*4 | 3*4 | 3*4 | 2*6
    expect([BULL, STAG, LION, BEAR, PEACOCK].map((c) => left(c as Climate, 4))).toEqual([4, 1, 1, 1, 0])
    expect(left(BULL, 5)).toBe(0)
  })
  it('favor: increase or decrease the required dice by 1 (-1 cube), for the next Govern only', () => {
    expect(gg(BULL, 5, 3, () => {}, { buy: [['gg_dice', { delta: 1 }]] }).offices.governor_general.treasury).toBe(5) // needs 6: the Crown does not Govern
    expect(gg(STAG, 4, 3, () => {}, { buy: [['gg_dice', { delta: -1 }]] }).offices.governor_general.treasury).toBe(2) // 2 dice, then 3 > 2 left
    const s = gg(STAG, 4, 3, () => {}, { buy: [['gg_dice', { delta: -1 }]] })
    expect(s.crown!.cubes.humans[0]).toBe(5)
    // peacock needs 2: it can go down to 1
    expect(gg(PEACOCK, 1, 3, () => {}, { buy: [['gg_dice', { delta: -1 }]] }).offices.governor_general.treasury).toBe(0)
  })
  it('a failed Govern (every roll 3-4) gives each Company region 1 unrest per attempt', () => {
    const s = gg(STAG, 3, 3)
    expect(PRES.map((p) => s.regions[p].unrest)).toEqual([1, 1, 1])
  })
  it('success: Tax adds £2 per region evenly among Crown Presidencies (AI order), the remainder goes to the Company Balance; unrest in distinct regions by the AI region priority', () => {
    const s = gg(BULL, 5, 1, (s) => setPres(s, { bombay: CROWN, madras: 0, bengal: CROWN }))
    // 3 regions -> 3 taxes of £2: 2 Crown Presidencies get one each (Bengal first by the arrows), the third goes to the Balance
    expect(treasuries(s)).toEqual({ president_bengal: 2, president_bombay: 2 })
    expect(s.company.balance).toBe(2 + 9) // (+£3 per Company region when the GG acts) = 9, plus the remainder tax 2
    expect(PRES.map((p) => s.regions[p].unrest)).toEqual([1, 1, 1])
    expect(s.crown!.cubes.humans[0]).toBe(6)
    // one Crown Presidency takes all of them; none: everything to the Balance
    const one = gg(BULL, 5, 1, (s) => setPres(s, { bombay: 0, madras: CROWN, bengal: 0 }))
    expect(treasuries(one)).toEqual({ president_madras: 6 })
    const none = gg(BULL, 5, 1, (s) => setPres(s, { bombay: 0, madras: 0, bengal: 0 }))
    expect(treasuries(none)).toEqual({})
    expect(none.company.balance).toBe(9 + 6)
  })
  it('success: lion builds Company ships (one per region, in the sea zone of the first Presidency by the AI arrows); bear/peacock commission regiments', () => {
    const ship = gg(LION, 3, 1)
    expect(ship.companyShips).toEqual({ W: 0, S: 0, E: 3 })
    const reg = gg(BEAR, 3, 1)
    expect(PRES.map((p) => reg.armies[p].pieces.filter((x) => x.kind === 'regiment').length)).toEqual([0, 0, 3])
    const reg2 = gg(PEACOCK, 2, 1)
    expect(reg2.armies.bengal.pieces.length).toBe(3)
  })
  it('only one successful Govern per turn', () => {
    const s = gg(PEACOCK, 8, 1)
    expect(s.offices.governor_general.treasury).toBe(6) // 2 dice spent once
  })
  it('favor: choose a different result for a successful Govern (-2): tax <-> ship <-> regiment', () => {
    const s = gg(BULL, 5, 1, () => {}, { buy: [['gg_result', { result: 'ship' }]] })
    expect(s.companyShips.E).toBe(3)
    expect(s.crown!.cubes.humans[0]).toBe(4)
    expect(treasuries(s)).toEqual({})
    const t = gg(LION, 3, 1, () => {}, { buy: [['gg_result', { result: 'tax' }]] })
    expect(t.companyShips).toEqual({ W: 0, S: 0, E: 0 })
    const u = gg(BEAR, 3, 1, () => {}, { buy: [['gg_result', { result: 'ship' }]] })
    expect(u.companyShips.E).toBe(3)
    expect(u.armies.bengal.pieces.length).toBe(0)
  })
  it('rewards for a player Governor General: +1 each for money to a Crown office, a regiment in a Crown Presidency\'s Army, a Company ship in a Crown Presidency\'s sea zone', () => {
    const s = ops({ climate: BULL })
    s.offices.governor_general.holder = 0
    s.offices.governor_general.inPlay = true
    s.offices.director_of_trade.inPlay = false
    s.offices.governor_general.treasury = 0
    for (const p of PRES) (s.regions[p].controlled = true), (s.regions[p].presidency = p)
    setPres(s, { bombay: CROWN, madras: 0, bengal: 0 })
    crownOffice(s, 'manager_of_shipping')
    const g = new Game(s)
    expect(drive(g, 'director')).toBe('done') // treasury 0: no Govern (the +£3 per region was added)
    // run the choices directly: three choices pending after a (forced) success
    s.offices.governor_general.treasury = 3
    ;(s.ctx.sub as { stage?: string }).stage = undefined
    s.ctx = { idx: 0, sub: {} }
    g.d6 = () => 1
    expect(drive(g, 'director')).toBe('human') // asks to Govern
    expect(answer(g, 'director', { type: 'govern', spend: 3 })).toBe('human')
    const before = s.crown!.cubes.humans[0]!
    answer(g, 'director', { type: 'tax', to: 'president_bombay', region: 'bombay' }) // Crown Presidency treasury: +1
    answer(g, 'director', { type: 'tax', to: 'president_madras', region: 'madras' }) // a player's: 0
    expect(s.crown!.cubes.humans[0]! - before).toBe(1)
    answer(g, 'director', { type: 'regiment', army: 'bombay' }) // not both: choices are exhausted after three
    expect(s.crown!.cubes.humans[0]! - before).toBe(2)
  })
})

// ───────────────────────────── Manager of Shipping (the Crown) (p8) ─────────────────────────────
describe('Manager of Shipping (the Crown)', () => {
  const ms = (climate: Climate, treasury: number, f: (s: GameState) => void = () => {}, o: DriveOpts = {}): GameState => {
    const s = ops({ climate })
    crownOffice(s, 'manager_of_shipping')
    s.offices.manager_of_shipping.treasury = treasury
    setRoutes(s, SHORT_LONG) // routes: Bombay 3, Madras 2, Bengal 1
    f(s)
    const g = new Game(s)
    expect(drive(g, 'shipping', o)).toBe('done')
    return s
  }
  const owners = (s: GameState, crownShips: string[], playerShips: string[]): void => {
    for (const n of crownShips) s.enterprises[`ship:${n}`]!.owner = CROWN
    for (const n of playerShips) s.enterprises[`ship:${n}`]!.owner = 0
  }
  const extra = (s: GameState): number => s.extraShips.W + s.extraShips.S + s.extraShips.E
  const company = (s: GameState): number => s.companyShips.W + s.companyShips.S + s.companyShips.E

  it('fitting: as many of its own ships as possible (£3 each), then player ships; it fits into the zone of the climate\'s Placing Ships rule', () => {
    const s = ms(BULL, 10, (s) => owners(s, ['Union', 'York'], ['Samaritan']))
    // 10 = 3 + 3 + 3 (two Crown ships, then the player's) + 1 left
    expect(shipsAt(s)).toEqual({ W: ['Samaritan', 'Union', 'York'].sort(), S: [], E: [] }) // bull: longest open route = Bombay (W)
    expect(s.offices.manager_of_shipping.treasury).toBe(1)
    expect(fallbacks(s)).toEqual({})
    const t = ms(BULL, 7, (s) => owners(s, ['Union', 'York'], ['Samaritan']))
    expect(shipsAt(t).W).toEqual(['Union', 'York']) // not enough for the player's ship
    expect(t.offices.manager_of_shipping.treasury).toBe(1)
  })
  it('fitting cost is £2 under the Ship Subsidy law', () => {
    const s = ms(BULL, 6, (s) => (owners(s, ['Union'], ['Samaritan', 'Britannia']), s.company.passedLaws.push('law_ship_subsidy')), { choose: 0 })
    expect(shipsAt(s).W.length).toBe(3)
    expect(s.offices.manager_of_shipping.treasury).toBe(0)
  })
  it('a Crown ship is fitted before a player ship; the owner of a player ship the Crown fits must pay -1 cube (mandatory, before the sea zone is picked)', () => {
    const s = ms(BULL, 3, (s) => owners(s, [], ['Samaritan']))
    expect(shipsAt(s).W).toEqual(['Samaritan'])
    expect(s.crown!.cubes.humans[0]).toBe(5) // paid 1
    expect(s.crown!.cubes.crown).toBe(7)
    const t = ms(BULL, 3, (s) => owners(s, ['Union'], ['Samaritan']))
    expect(shipsAt(t).W).toEqual(['Union'])
    expect(t.crown!.cubes.humans[0]).toBe(6) // a Crown ship costs nothing
    const none = ms(BULL, 3, (s) => ((s.crown!.cubes = { crown: 12, humans: { 0: 0 } }), owners(s, [], ['Samaritan']))) // "if able": nothing to pay with
    expect(shipsAt(none).W).toEqual(['Samaritan'])
    expect(none.crown!.cubes.humans[0]).toBe(0)
  })
  it('two-player: with ships of both players waiting, the Player Button holder decides whose ship is fitted first, then passes the Button', () => {
    const run = (button: number) => {
      const s = ops({ climate: BULL, players: 3 }) // seats 0 and 1 are the players, 2 the Crown
      s.offices.manager_of_shipping.holder = 2
      s.offices.manager_of_shipping.treasury = 3
      s.crown!.button = button
      for (const e of Object.values(s.enterprises)) if (e.kind === 'shipyard') e.owner = null
      s.enterprises['ship:Samaritan']!.owner = 0
      s.enterprises['ship:Britannia']!.owner = 1
      setRoutes(s, SHORT_LONG)
      const g = new Game(s)
      expect(drive(g, 'shipping')).toBe('done')
      return s
    }
    const a = run(1)
    expect(shipsAt(a).W).toEqual(['Britannia']) // the Button holder (player 1) chooses his own ship
    expect(a.crown!.button).toBe(0) // and passes the Button
    expect(a.crown!.cubes.humans[1]).toBe(3) // 4 - 1
    const b = run(0)
    expect(shipsAt(b).W).toEqual(['Samaritan'])
  })
  it('buying Company ships per climate: none / 1 / as many as able / 1 / none (£5 each, only when no ship waits on a shipyard); then it leases extra ships with the rest (£2)', () => {
    const r = (c: Climate) => {
      const s = ms(c, 12)
      return [company(s), extra(s), s.offices.manager_of_shipping.treasury]
    }
    expect(r(BULL)).toEqual([0, 6, 0])
    expect(r(STAG)).toEqual([1, 3, 1]) // 12 = 5 + 3 * 2 + 1
    expect(r(LION)).toEqual([2, 1, 0]) // 12 = 5 + 5 + 2
    expect(r(BEAR)).toEqual([1, 3, 1])
    expect(r(PEACOCK)).toEqual([0, 6, 0])
    // "if able": 4 is not enough for a ship
    expect(company(ms(LION, 4))).toBe(0)
  })
  it('it cannot buy while a ship still waits on a shipyard: fitting comes first and eats the money', () => {
    const s = ms(LION, 8, (s) => owners(s, ['Union'], []))
    expect(shipsAt(s).E).toEqual(['Union']) // lion, no Crown Presidency, no writers: the AI arrows (Bengal); 8 - 3 = 5 -> bought 1
    expect(company(s)).toBe(1)
    const t = ms(LION, 7, (s) => owners(s, ['Union', 'York'], []))
    expect(shipsAt(t).E).toEqual(['Union', 'York']) // 7 - 6 = 1: nothing else
  })
  it('favors on buying: -1/-2/-3/-1/-2 for the opposite of the default; "another" -1 (bull, stag), none (lion), -2 (bear, peacock)', () => {
    const first = (c: Climate, favor: string, params?: Record<string, unknown>, treasury = 12): { company: number; cost: number } => {
      const s = ms(c, treasury, () => {}, { buy: [[favor, params]] })
      return { company: company(s), cost: 6 - s.crown!.cubes.humans[0]! }
    }
    expect([BULL, STAG, LION, BEAR, PEACOCK].map((c) => first(c as Climate, 'ship_buy_opposite', c === LION ? { n: 1 } : undefined).cost)).toEqual([1, 2, 3, 1, 2])
    expect(first(BULL, 'ship_buy_opposite').company).toBe(1)
    expect(first(PEACOCK, 'ship_buy_opposite').company).toBe(1)
    expect(first(STAG, 'ship_buy_opposite').company).toBe(0)
    expect(first(BEAR, 'ship_buy_opposite').company).toBe(0)
    expect(first(LION, 'ship_buy_opposite', { n: 1 }).company).toBe(1) // "as many Company ships as you wish"
    expect(first(LION, 'ship_buy_opposite', { n: 0 }).company).toBe(0)
    expect([BULL, STAG, BEAR, PEACOCK].map((c) => first(c as Climate, 'ship_buy_another').cost)).toEqual([1, 1, 2, 2])
    expect(first(STAG, 'ship_buy_another').company).toBe(2)
    expect(first(BULL, 'ship_buy_another').company).toBe(1)
    // not offered in lion
    const s = ops({ climate: LION })
    crownOffice(s, 'manager_of_shipping')
    s.offices.manager_of_shipping.treasury = 12
    const g = new Game(s)
    drive(g, 'shipping', { buy: [['ship_buy_another']] })
    expect(s.crown!.cubes.humans[0]).toBe(6)
  })
  it('leasing: as many extra ships as possible; favor: the Crown must leave £2 unspent (-1)', () => {
    expect(extra(ms(BULL, 10))).toBe(5)
    const s = ms(BULL, 10, () => {}, { buy: [['ship_leave_two']] })
    expect(extra(s)).toBe(4)
    expect(s.offices.manager_of_shipping.treasury).toBe(2)
    expect(s.crown!.cubes.humans[0]).toBe(5)
  })
  it('placing ships: bull = sea zone of the longest open trade route, priority to a Crown Presidency', () => {
    const where = (f: (s: GameState) => void) => {
      const s = ops({ climate: BULL })
      setRoutes(s, SHORT_LONG)
      f(s)
      return placementZone(s, true)
    }
    expect(where(() => {})).toBe('W') // Bombay: 3
    // Bombay and Madras tie at 3: the Crown Presidency wins
    const tie = ['bombay_3', 'bombay_1', 'bombay_2', 'madras_1', 'madras_2', 'mysore_2', 'bengal_2']
    const s = ops({ climate: BULL })
    setRoutes(s, tie)
    setPres(s, { bombay: 0, madras: CROWN, bengal: 0 })
    expect(PRES.map((p) => tradeRouteLength(s, p))).toEqual([3, 3, 1])
    expect(placementZone(s, true)).toBe('S')
    setPres(s, { bombay: 0, madras: 0, bengal: 0 }) // no Crown Presidency: AI arrows: Madras before Bombay
    expect(placementZone(s, true)).toBe('S')
    setRoutes(s, [])
    expect(placementZone(s, true)).toBe('E') // "the highest number may be zero": all tie at 0 -> Bengal (black arrow)
  })
  it('placing ships: stag = longest route, then more Crown writers', () => {
    const s = ops({ climate: STAG })
    setRoutes(s, ['bombay_3', 'bombay_1', 'bombay_2', 'madras_1', 'madras_2', 'mysore_2', 'bengal_2'])
    s.writers.bombay = [CROWN]
    s.writers.madras = [CROWN, CROWN]
    expect(placementZone(s, true)).toBe('S')
    s.writers.bombay = [CROWN, CROWN, CROWN]
    expect(placementZone(s, true)).toBe('W')
    s.writers.bombay = []
    s.writers.madras = []
    expect(placementZone(s, true)).toBe('S') // equal (zero) Crown writers: arrows Madras before Bombay
  })
  it('placing ships: lion = a Crown Presidency\'s zone (else the Presidency with the most writers); bear = most Crown writers; peacock = China if possible, else bear', () => {
    const s = ops({ climate: LION })
    setPres(s, { bombay: 0, madras: 0, bengal: CROWN })
    expect(placementZone(s, true)).toBe('E')
    setPres(s, { bombay: 0, madras: 0, bengal: 0 })
    s.writers.bombay = [0, 1]
    s.writers.madras = [0]
    expect(placementZone(s, true)).toBe('W') // no Crown Presidency: the most writers (all players') = Bombay
    s.writers.bombay = []
    s.writers.madras = []
    expect(placementZone(s, true)).toBe('E') // zero writers everywhere: the arrows
    setPres(s, { bombay: CROWN, madras: CROWN, bengal: 0 })
    expect(placementZone(s, true)).toBe('S') // two Crown Presidencies: arrows (Madras before Bombay)
    s.crown!.climate = BEAR
    s.writers.bombay = [CROWN, 0]
    s.writers.bengal = [CROWN]
    s.writers.madras = [0, 0, 0]
    expect(placementZone(s, true)).toBe('E') // Crown writers: bombay 1, bengal 1 -> tie -> arrows: Bengal
    s.writers.bombay = [CROWN, CROWN]
    expect(placementZone(s, true)).toBe('W')
    s.crown!.climate = PEACOCK
    expect(placementZone(s, true)).toBe('W') // China is not open: like bear
    s.offices.superintendent_china.inPlay = true
    expect(placementZone(s, true)).toBe('china')
    expect(placementZone(s, false)).toBe('W') // ships fitted or leased cannot go to China
  })
  it('peacock buys into China when the office exists, but fits and leases in a sea zone', () => {
    const s = ms(PEACOCK, 10, (s) => {
      s.offices.superintendent_china.inPlay = true
      owners(s, ['Union'], [])
      s.writers.bengal = [CROWN]
    }, { buy: [['ship_buy_opposite']] })
    expect(shipsAt(s).E).toEqual(['Union']) // fitted: bear rule (most Crown writers: Bengal)
    expect(s.offices.superintendent_china.ships).toBe(1) // bought Company ship in China
    expect(s.extraShips.E).toBe(1) // leased with the last £2 (10 - 3 - 5 = 2)
  })
  it('favors: the Crown fits one ship into the sea zone (or China) of your choice (-1); fit a specific ship (-1)', () => {
    const s = ms(BULL, 4, (s) => owners(s, ['Union'], []), { buy: [['ship_zone', { zone: 'S' }]] })
    expect(shipsAt(s).S).toEqual(['Union'])
    expect(s.extraShips).toEqual({ W: 0, S: 0, E: 0 }) // £1 left
    expect(s.crown!.cubes.humans[0]).toBe(5)
    const china = ms(LION, 5, (s) => (s.offices.superintendent_china.inPlay = true), { buy: [['ship_zone', { zone: 'china' }]] })
    expect(china.offices.superintendent_china.ships).toBe(1)
    const named = ms(BULL, 3, (s) => owners(s, ['Union'], ['Samaritan']), { buy: [['ship_fit_specific', { ship: 'Samaritan' }]] })
    expect(shipsAt(named).W).toEqual(['Samaritan'])
    expect(named.crown!.cubes.humans[0]).toBe(5) // -1 for naming the ship (the Crown would otherwise have fitted its own, so nothing is owed on top)
  })
  it('rewards for a player Manager of Shipping: +1 for fitting a Crown ship; +1 for placing a ship in a Crown Presidency\'s zone (or China with a Crown Superintendent)', () => {
    const run = (setup: (s: GameState) => void, action: Omit<Action, 'player'>): number => {
      const s = ops({ climate: BULL })
      s.offices.manager_of_shipping.holder = 0
      s.offices.manager_of_shipping.treasury = 5
      setup(s)
      const g = new Game(s)
      expect(drive(g, 'shipping')).toBe('human')
      answer(g, 'shipping', action)
      return s.crown!.cubes.humans[0]! - 6
    }
    const crownShip = (s: GameState) => owners(s, ['Union'], [])
    const crownPres = (s: GameState) => setPres(s, { bombay: CROWN, madras: 0, bengal: 0 })
    expect(run((s) => (crownShip(s), crownPres(s)), { type: 'fit', ship: 'Union', zone: 'W' })).toBe(2) // Crown ship + Crown Presidency zone
    expect(run((s) => crownShip(s), { type: 'fit', ship: 'Union', zone: 'W' })).toBe(1)
    expect(run((s) => (owners(s, [], ['Samaritan']), crownPres(s)), { type: 'fit', ship: 'Samaritan', zone: 'W' })).toBe(1)
    expect(run((s) => (owners(s, [], ['Samaritan']), crownPres(s)), { type: 'fit', ship: 'Samaritan', zone: 'S' })).toBe(0)
    expect(run((s) => crownPres(s), { type: 'lease', zone: 'W' })).toBe(1)
    expect(run((s) => crownPres(s), { type: 'buy', zone: 'W' })).toBe(1)
    expect(run((s) => ((s.offices.superintendent_china.inPlay = true), (s.offices.superintendent_china.holder = CROWN)), { type: 'buy', zone: 'china' })).toBe(1)
    expect(run((s) => (s.offices.superintendent_china.inPlay = true), { type: 'buy', zone: 'china' })).toBe(0)
  })
  it('peekNext is pure and says what the Crown does next', () => {
    const s = ops({ climate: STAG })
    crownOffice(s, 'manager_of_shipping')
    s.offices.manager_of_shipping.treasury = 3
    owners(s, [], ['Samaritan'])
    expect(peekNext(s, { turn: s.turn, bought: 0, override: null, extra: 0, leasing: false, reserve: false })).toMatchObject({ kind: 'fit', owner: 0 })
  })
})

// ───────────────────────────── Military Affairs (the Crown) (p9) ─────────────────────────────
describe('Military Affairs (the Crown)', () => {
  const C = CROWN
  const off = (owner: PlayerId) => ({ kind: 'officer' as const, owner, exhausted: false })
  const reg = () => ({ kind: 'regiment' as const, exhausted: false })
  const mil = (climate: Climate, f: (s: GameState) => void, o: DriveOpts = {}, players = 2): GameState => {
    const s = ops({ climate, players })
    s.offices.military_affairs.holder = s.crown!.seat
    f(s)
    const g = new Game(s)
    expect(drive(g, 'military', o)).toBe('done')
    return s
  }
  const counts = (s: GameState, p: Presidency) => ({
    reg: s.armies[p].pieces.filter((x) => x.kind === 'regiment').length,
    crown: s.armies[p].pieces.filter((x) => x.kind === 'officer' && x.owner === C).length,
    human: s.armies[p].pieces.filter((x) => x.kind === 'officer' && x.owner === 0).length,
  })
  /** officers of an Army including its Commander (the Commander appointment at the end of the unit moves a box officer into the Commander slot) */
  const tot = (s: GameState, p: Presidency) => {
    const c = counts(s, p)
    return { crown: c.crown + (s.armies[p].commander === C ? 1 : 0), human: c.human + (s.armies[p].commander === 0 ? 1 : 0) }
  }
  it('bull/stag: from a player Presidency\'s Army to a Crown Presidency\'s Army: regiments first, then Crown officers, then player officers; two transfers', () => {
    for (const cl of [BULL, STAG]) {
      const s = mil(cl as Climate, (s) => {
        setPres(s, { bombay: 0, madras: C, bengal: C })
        s.armies.bombay.pieces = [off(0), off(C), reg(), reg()]
      })
      // two regiments move (to Bengal first by the arrows); officers stay
      expect(counts(s, 'bombay').reg).toBe(0)
      expect(tot(s, 'bombay')).toEqual({ crown: 1, human: 1 })
      expect(counts(s, 'bengal')).toEqual({ reg: 2, crown: 0, human: 0 })
    }
    const s = mil(BULL, (s) => {
      setPres(s, { bombay: 0, madras: C, bengal: C })
      s.armies.bombay.pieces = [off(0), off(C), reg()]
    })
    expect(counts(s, 'bengal').reg).toBe(1)
    expect(tot(s, 'bengal')).toEqual({ crown: 1, human: 0 }) // then the Crown officer (it became Commander there)
    expect(tot(s, 'bombay')).toEqual({ crown: 0, human: 1 })
    const p = mil(STAG, (s) => {
      setPres(s, { bombay: 0, madras: C, bengal: C })
      s.armies.bombay.pieces = [off(0), off(0)]
    })
    expect(tot(p, 'bengal').human).toBe(2) // player officers last
  })
  it('lion: from the Army of the Presidency with the fewest ships to the one with the most; the arrows break ties', () => {
    const s = mil(LION, (s) => {
      s.extraShips = { W: 0, S: 1, E: 3 }
      s.armies.bombay.pieces = [reg()]
      s.armies.madras.pieces = [reg()]
    })
    expect(counts(s, 'bengal').reg).toBe(1) // from Bombay (fewest: 0) to Bengal (most: 3)
    expect(counts(s, 'bombay').reg).toBe(0)
    expect(counts(s, 'madras').reg).toBe(1)
  })
  it('bear/peacock: from an Army where a player is Commander to one where the Crown is Commander', () => {
    for (const cl of [BEAR, PEACOCK]) {
      const s = mil(cl as Climate, (s) => {
        s.armies.bombay.commander = 0
        s.armies.madras.commander = C
        s.armies.bengal.commander = C
        s.armies.bombay.pieces = [off(C), off(0)]
      })
      expect(counts(s, 'bombay')).toEqual({ reg: 0, crown: 0, human: 0 }) // Crown officer first, then the player officer, both to Bengal (arrows)
      expect(counts(s, 'bengal')).toEqual({ reg: 0, crown: 1, human: 1 })
    }
  })
  it('it skips a transfer that undoes a previous transfer of this turn', () => {
    const s = mil(LION, (s) => {
      s.extraShips = { W: 2, S: 2, E: 2 } // all tied: fewest = most = all three Presidencies
      s.armies.bengal.pieces = [reg()]
    })
    // 1st: Bengal -> Madras (arrows); 2nd: from Madras (the only Army with a regiment) it may not go back to Bengal: Bombay instead
    expect([counts(s, 'bengal').reg, counts(s, 'madras').reg, counts(s, 'bombay').reg]).toEqual([0, 0, 1])
  })
  it('it stops when no transfer can be completed', () => {
    const s = mil(BULL, (s) => {
      setPres(s, { bombay: 0, madras: C, bengal: C })
      s.armies.madras.pieces = [reg()]
    })
    expect(counts(s, 'madras').reg).toBe(1)
    expect(decisions(s).filter((d) => d === 'ops_military_transfer').length).toBe(1) // one decision: skip
  })
  it('favors: transfer 1 piece of your choice (-1, counts as one of the two); prevent a transfer (-1, counts as one)', () => {
    const setup = (s: GameState) => {
      setPres(s, { bombay: 0, madras: C, bengal: C })
      s.armies.bombay.pieces = [reg(), reg()]
    }
    const one = mil(BULL, setup, { buy: [['mil_prevent_transfer']] })
    expect(counts(one, 'bengal').reg).toBe(1)
    expect(one.crown!.cubes.humans[0]).toBe(5)
    const none = mil(BULL, setup, { buy: [['mil_prevent_transfer'], ['mil_prevent_transfer']] })
    expect(counts(none, 'bengal').reg).toBe(0)
    const choice = mil(BULL, setup, { buy: [['mil_transfer_choice', { type: 'transfer', from: 'bombay', to: 'madras', kind: 'regiment' }]] })
    expect(counts(choice, 'madras').reg).toBe(1)
    expect(counts(choice, 'bengal').reg).toBe(1) // the Crown made the second transfer itself
    expect(choice.crown!.cubes.humans[0]).toBe(5)
  })
  it('assign officers (bull/stag/lion list): a Crown Presidency, the Presidency with the most ships, a Crown Governor, a new Crown majority, a Crown equality, a kept majority, a Crown Commander; each step that can be applied narrows the candidates', () => {
    const base = (climate: Climate, f: (s: GameState) => void): GameState => {
      const s = ops({ climate })
      f(s)
      return s
    }
    // 1. a Crown Presidency
    expect(assignTarget(base(BULL, (s) => setPres(s, { bombay: C, madras: 0, bengal: 0 })), C)).toBe('bombay')
    // 2. then the Presidency with the most ships among them
    expect(assignTarget(base(BULL, (s) => (setPres(s, { bombay: C, madras: C, bengal: 0 }), (s.extraShips = { W: 1, S: 2, E: 9 }))), C)).toBe('madras')
    // 3. no Crown Presidency, no ships: a Presidency where the Crown is Governor
    expect(
      assignTarget(base(STAG, (s) => {
        s.regions.madras.controlled = true
        s.regions.madras.presidency = 'madras'
        s.offices.governor_madras.inPlay = true
        s.offices.governor_madras.holder = C
      }), C),
    ).toBe('madras')
    // 4. creates a new Crown majority: Bengal has a player officer (Crown would only equalise), Madras/Bombay are empty
    const maj = base(LION, (s) => (s.armies.bengal.pieces = [off(0)]))
    expect(assignTarget(maj, C)).toBe('madras') // arrows among {madras, bombay}: Madras first
    // 5. equality: every Army already has a player officer, the Crown equalises (candidates all three -> arrows Bengal)
    const eq = base(LION, (s) => PRES.forEach((p) => (s.armies[p].pieces = [off(0)])))
    expect(assignTarget(eq, C)).toBe('bengal')
    // a player officer never creates a Crown majority or equality: step 6 (keep a majority) applies where the Crown already leads
    const keep = base(LION, (s) => {
      s.armies.madras.pieces = [off(C), off(C)]
      s.armies.bombay.pieces = [off(0)]
    })
    expect(assignTarget(keep, 0)).toBe('madras') // adding a player officer there leaves the Crown ahead (2 v 1)
    expect(assignTarget(keep, C)).toBe('bengal') // an empty Army gives the Crown a new majority (Bombay too: arrows -> Bengal)
    // 7. a Crown Commander
    const cmd = base(BULL, (s) => (s.armies.bombay.commander = C))
    expect(assignTarget(cmd, 0)).toBe('bombay')
  })
  it('assign officers (bear/peacock list): new majority, equality, kept majority, Crown Governor, Crown Commander, Crown Presidency, most ships', () => {
    const base = (f: (s: GameState) => void): GameState => {
      const s = ops({ climate: BEAR })
      f(s)
      return s
    }
    // every Army is empty: all three create a new Crown majority; no step 2-5 applies; step 6 (a Crown Presidency) narrows to Madras
    expect(assignTarget(base((s) => setPres(s, { bombay: 0, madras: C, bengal: 0 })), C)).toBe('madras')
    // nothing narrows them: the black arrow (Bengal)
    expect(assignTarget(base(() => {}), C)).toBe('bengal')
    // a player officer in Bengal and Bombay: only Madras creates a new majority
    expect(assignTarget(base((s) => ((s.armies.bengal.pieces = [off(0)]), (s.armies.bombay.pieces = [off(0)]))), C)).toBe('madras')
    // for a player officer no new majority / equality is possible; the Crown Commander step (5) applies after Governor (4)
    const x = base((s) => {
      s.armies.bombay.commander = C
      s.regions.madras.controlled = true
      s.regions.madras.presidency = 'madras'
      s.offices.governor_madras.inPlay = true
      s.offices.governor_madras.holder = C
    })
    expect(assignTarget(x, 0)).toBe('madras') // Crown Governor (4) before Crown Commander (5)
    const y = base((s) => (s.armies.bombay.commander = C))
    expect(assignTarget(y, 0)).toBe('bombay')
    const z = base((s) => (setPres(s, { bombay: C, madras: 0, bengal: 0 }), (s.extraShips = { W: 0, S: 3, E: 1 })))
    expect(assignTarget(z, 0)).toBe('bombay') // a Crown Presidency (6)
  })
  it('the Crown assigns player officers first and then its own, one at a time', () => {
    const s = mil(BULL, (s) => {
      setPres(s, { bombay: 0, madras: C, bengal: 0 })
      s.officersInTraining = [C, 0, C, 0]
    })
    // Madras is the only Crown Presidency: all four go there; the log shows the player officers first
    const order = s.log.filter((l) => /officer joins the Army/.test(l.text)).map((l) => /Player (\d)/.exec(l.text)![1])
    expect(order).toEqual(['0', '0', '1', '1'])
    expect(tot(s, 'madras')).toEqual({ crown: 2, human: 2 })
    expect(s.officersInTraining).toEqual([])
  })
  it('favor: assign 1 officer to a Presidency of your choice (-1)', () => {
    const s = mil(BULL, (s) => {
      setPres(s, { bombay: 0, madras: C, bengal: 0 })
      s.officersInTraining = [0, 0]
    }, { buy: [['mil_assign_choice', { army: 'bombay' }]] })
    expect(tot(s, 'bombay').human).toBe(1)
    expect(tot(s, 'madras').human).toBe(1)
    expect(s.crown!.cubes.humans[0]).toBe(5)
  })
  it('commanders: when several officers are eligible the Crown chooses its own', () => {
    const s = mil(BULL, (s) => {
      s.armies.bombay.pieces = [off(0), off(0), off(C), off(C)]
    })
    expect(s.armies.bombay.commander).toBe(C)
    expect(counts(s, 'bombay')).toEqual({ reg: 0, crown: 1, human: 2 }) // (the human officers stay in the box)
  })
  it('commanders: when the Crown is not among the tied officers (two-player) the players choose (free choice by the Player Button holder)', () => {
    const s = ops({ climate: BULL, players: 3 })
    s.offices.military_affairs.holder = 2
    s.crown!.button = 1
    s.armies.bombay.pieces = [off(0), off(1)]
    const g = new Game(s)
    expect(drive(g, 'military', { choose: 1 })).toBe('done')
    expect(s.armies.bombay.commander).toBe(1)
    expect(s.crown!.button).toBe(0) // the chooser passed the Button
  })
  it('reward: a player Military Affairs gains +1 for assigning the Crown as Commander, even when there is no choice', () => {
    const run = (f: (s: GameState) => void): number => {
      const s = ops({ climate: BULL })
      s.offices.military_affairs.holder = 0
      f(s)
      const g = new Game(s)
      let st = drive(g, 'military')
      while (st === 'human') st = answer(g, 'military', s.pending!.kind === 'ops_military_transfer' ? { type: 'skip' } : { type: 'appoint', army: (s.pending!.data as { army: Presidency }).army, who: C })
      return s.crown!.cubes.humans[0]! - 6
    }
    expect(run((s) => (s.armies.bombay.pieces = [off(C)]))).toBe(1) // the only candidate: appointed automatically
    expect(run((s) => ((s.armies.bombay.pieces = [off(C)]), (s.armies.madras.pieces = [off(C)])))).toBe(2)
    expect(run((s) => (s.armies.bombay.pieces = [off(0)]))).toBe(0)
    expect(run((s) => (s.armies.bombay.pieces = [off(0), off(C), off(C)]))).toBe(1) // the Commander appointed from several
  })
})

// ───────────────────────────── two-player free choices, refusals, whole games ─────────────────────────────
describe('rules p46: free choices, consent refusals, whole games', () => {
  it('two-player: equivalent options of different players (two human owners of the writer to move) are chosen by the Player Button holder', () => {
    const s = ops({ climate: BULL, players: 3 })
    s.offices.director_of_trade.holder = 2
    s.crown!.button = 1
    setRoutes(s, SHORT_LONG)
    s.writers.bombay = [0, 1] // line 3 (player writer, longest route -> shortest): two owners to choose from
    const g = new Game(s)
    expect(drive(g, 'director', { choose: 1 })).toBe('done')
    expect(s.writers).toEqual({ bombay: [0], madras: [], bengal: [1] })
    expect(s.crown!.button).toBe(0)
    const t = ops({ climate: BULL, players: 3 })
    t.offices.director_of_trade.holder = 2
    t.crown!.button = 0
    setRoutes(t, SHORT_LONG)
    t.writers.bombay = [0, 1]
    const g2 = new Game(t)
    drive(g2, 'director', { choose: 0 })
    expect(t.writers.bengal).toEqual([0])
  })
  it('a refused extra Debt advance (the soloist is asked as a shareholder) ends Seek Debt; the Crown then allocates', () => {
    const s = ops({ climate: BULL })
    crownOffice(s, 'chairman')
    s.chairman = CROWN
    s.chairmanShare = true
    s.court = [0, 0, 0, 1]
    const g = new Game(s)
    expect(drive(g, 'chairman', { buy: [['ch_debt_more']] })).toBe('human')
    expect(answer(g, 'chairman', { type: 'refuse' })).toBe('done')
    expect(s.company.debt).toBe(3)
    expect(s.company.balance).toBe(0)
  })
  it('Set Climate happens once per turn, whoever the Chairman is', () => {
    const s = ops({ climate: BULL })
    crownOffice(s, 'chairman')
    s.chairman = CROWN
    delete s.crown!.memo.climateTurn
    const g = new Game(s)
    drive(g, 'chairman')
    const card = s.crown!.aiCurrent
    OP_UNITS.chairman!.advance(g)
    expect(s.crown!.aiCurrent).toBe(card)
  })
  it('the Crown never gives consent to a Debt advance by itself, never improvises: no generic fallback is used in whole games (solo / two-player, all difficulties)', () => {
    const fb: Record<string, number> = {}
    const tally: Record<string, number> = {}
    for (let gi = 0; gi < 24; gi++) {
      let st = newGame({ scenario: (['1710', '1758', '1813', 'long_1710'] as const)[gi % 4]!, players: 2 + (gi % 2), seed: 500 + gi, crown: true, difficulty: (['easy', 'normal', 'hard', 'expert'] as const)[Math.floor(gi / 2) % 4] })
      let rng = (500 + gi) * 2654435761 >>> 0
      const rnd = () => ((rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0) / 4294967296)
      for (let i = 0; i < 20000 && st.phase !== 'over'; i++) {
        const o = legalActions(st)
        const r = apply(st, o[Math.floor(rnd() * o.length)]!)
        for (const l of r.log) {
          const m = /^Crown decides (ops_\w+)/.exec(l.text)
          if (m) tally[m[1]!] = (tally[m[1]!] ?? 0) + 1
        }
        st = r.state
      }
      for (const [k, v] of Object.entries(st.crown!.fallbacks)) fb[k] = (fb[k] ?? 0) + v
      expect(JSON.parse(JSON.stringify(st))).toStrictEqual(st) // plain JSON (memo included)
    }
    expect(Object.fromEntries(Object.entries(fb).filter(([k]) => k.startsWith('ops_')))).toEqual({})
    // every ops kind of the Crown was actually exercised
    for (const k of ['ops_chairman_action', 'ops_director_action', 'ops_director_envoy', 'ops_director_transfer', 'ops_gg_action', 'ops_gg_choice', 'ops_shipping_action', 'ops_military_transfer', 'ops_military_assign'])
      expect(tally[k] ?? 0, k).toBeGreaterThan(0)
  })
})

// ───────────────────────────── Superintendent of Trade in China (the Crown) (p13; policy in pres_admin.ts, checked here for completeness) ─────────────────────────────
describe('Superintendent of Trade in China (the Crown)', () => {
  it('rolls all its ships when it can roll the required number of dice: bull 1, stag/lion 2, bear/peacock 3', () => {
    const traded = (climate: Climate, ships: number): boolean => {
      const s = ops({ climate })
      crownOffice(s, 'superintendent_china')
      s.offices.superintendent_china.inPlay = true
      s.offices.superintendent_china.ships = ships
      for (const r of ['bengal', 'bombay', 'madras'] as const) {
        s.regions[r].controlled = true
        s.regions[r].presidency = r
      }
      const g = new Game(s)
      g.d6 = () => 1
      expect(drive(g, 'china')).toBe('done')
      return s.log.some((l) => l.text.startsWith('Trade in China succeeds'))
    }
    const table: Record<number, number[]> = { [BULL]: [1], [STAG]: [2], [LION]: [2], [BEAR]: [3], [PEACOCK]: [3] }
    for (const [c, [need]] of Object.entries(table)) {
      expect(traded(Number(c) as Climate, need! - 1)).toBe(false)
      expect(traded(Number(c) as Climate, need!)).toBe(true)
      expect(traded(Number(c) as Climate, need! + 2)).toBe(true)
    }
  })
})
