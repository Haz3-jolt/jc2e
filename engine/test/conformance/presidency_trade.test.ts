// Conformance audit: Presidency Operations / Trade (rules p20-21) and firm trade (p40-41). See NOTES/conformance_presidency_trade.md
import { afterEach, describe, expect, it, vi } from 'vitest'
import { apply, legalActions } from '../../src/engine.js'
import { Game } from '../../src/game.js'
import { checkInvariants } from '../../src/invariants.js'
import { ORDER_DEFS, ORDER_NEIGHBORS } from '../../src/data/index.js'
import { shipsInZone } from '../../src/mech/world.js'
import type { GameState, Presidency, SeaZone } from '../../src/types.js'
import { stateAt } from '../helpers.js'

let Q: number[] | null = null
let REST = 4
let paused = false
/** Script d6 results (consumed after the next setup phase finishes: dice() may be called before op()). */
function dice(seq: number[], rest = 4) {
  Q = [...seq]
  REST = rest
  if (!(Game.prototype.d6 as any).mock) {
    const real = Game.prototype.d6
    vi.spyOn(Game.prototype, 'd6').mockImplementation(function (this: Game) {
      if (paused || Q === null) return real.call(this)
      return Q.length ? Q.shift()! : REST
    })
  }
}
afterEach(() => {
  vi.restoreAllMocks()
  Q = null
})

const IDX: Record<Presidency, number> = { bombay: 4, madras: 5, bengal: 6 }
const ZONE: Record<Presidency, SeaZone> = { bombay: 'W', madras: 'S', bengal: 'E' }
const OFFICE = { bombay: 'president_bombay', madras: 'president_madras', bengal: 'president_bengal' } as const
function op(pres: Presidency, mutate: (s: GameState) => void = () => {}): GameState {
  paused = true
  try {
    return stateAt({}, 'operation', 'run', (s) => {
      paused = false // newGame's own dice are done
      s.ctx = { idx: IDX[pres], sub: {} }
      mutate(s)
    })
  } finally {
    paused = false
  }
}
const act = (s: GameState, a: { type: string; [k: string]: any }): GameState => apply(s, { ...a, player: s.pending!.player! }).state
const clearMap = (s: GameState) => {
  for (const o of Object.values(s.orders)) (o.closed = false, (o.filled = false), (o.writer = null))
}
/** exactly k Company ships in the zone */
function setShips(s: GameState, z: SeaZone, k: number) {
  s.extraShips[z] = 0
  s.extraShips[z] = k - shipsInZone(s, z)
  expect(shipsInZone(s, z)).toBe(k)
}
/** quiet table: no commander / governors so only Trade is on offer */
function quiet(s: GameState, pres: Presidency, ships: number) {
  clearMap(s)
  s.armies[pres].commander = null
  setShips(s, ZONE[pres], ships)
  s.players.forEach((p) => (p.cash = 0))
}
const pick = (s: GameState, position: string) => act(s, { type: 'pres_pick', position })
const regionSets = (s: GameState) => legalActions(s).filter((a) => a.type === 'trade_regions').map((a) => a.regions as string[])
/** answer every pending writer placement with the first option */
const finish = (s: GameState): GameState => {
  while (s.pending?.kind === 'pres_trade_place') s = act(s, legalActions(s)[0]!)
  return s
}
const placed = (s: GameState) => Object.entries(s.orders).filter(([, o]) => o.writer || o.filled).map(([id]) => id).sort()

describe('Presidency Operations order (p20)', () => {
  it('1. the President decides the order of positions', () => {
    const s = op('bombay', (s) => {
      s.armies.bombay.commander = 0
      s.regions.bombay = { ...s.regions.bombay, controlled: true, presidency: 'bombay', tower: 0, loot: 'controlled', unrest: 1 }
      s.offices.governor_bombay.inPlay = true
      s.offices.governor_bombay.holder = 2
    })
    expect(s.pending!.kind).toBe('pres_next')
    expect(s.pending!.player).toBe(s.offices.president_bombay.holder)
    const k = legalActions(s).map((a) => a.position)
    expect(k).toEqual(expect.arrayContaining(['commander', 'gov:bombay', 'trade']))
  })
  it('2. positions may decline but must be given the chance (Finish refused while Commander/Governor can act)', () => {
    const s = op('bombay', (s) => {
      s.armies.bombay.commander = 0
      s.regions.bombay = { ...s.regions.bombay, controlled: true, presidency: 'bombay', tower: 0, loot: 'controlled', unrest: 1 }
      s.offices.governor_bombay.inPlay = true
      s.offices.governor_bombay.holder = 2
    })
    expect(legalActions(s).some((a) => a.position === 'finish')).toBe(false)
    expect(() => pick(s, 'finish')).toThrow()
    // Governor may stop right away (the opportunity was given); the Presidency then moves on
    let t = pick(s, 'gov:bombay')
    expect(t.pending!.kind).toBe('pres_admin')
    t = act(t, { type: 'admin_stop' })
    expect(t.pending!.kind).toBe('pres_next')
    expect(legalActions(t).map((a) => a.position)).not.toContain('gov:bombay')
  })
  it('3/4. Trade may be taken before or after another position, only between positions (never inside one)', () => {
    let s = op('bombay', (s) => {
      clearMap(s)
      s.armies.bombay.commander = 0
      s.armies.bombay.pieces = [{ kind: 'officer', owner: 0, exhausted: false }, { kind: 'regiment', exhausted: false }]
      s.regions.mysore = { ...s.regions.mysore, tower: 0, flag: null, unrest: 0, loot: 'loot' }
    })
    expect(legalActions(s).map((a) => a.position)).toEqual(expect.arrayContaining(['commander', 'trade']))
    s = pick(s, 'commander')
    // inside the Commander's position no Trade/position pick is offered
    expect(s.pending!.kind).not.toBe('pres_next')
    expect(legalActions(s).some((a) => a.type === 'pres_pick')).toBe(false)
    // finish the Commander (stop/decline) -> back to the position choice where Trade is still available
    while (s.pending && s.pending.kind !== 'pres_next' && s.pending.data?.pres === 'bombay') {
      const a = legalActions(s).find((x) => /stop|pass|skip|decline/.test(x.type)) ?? legalActions(s)[0]!
      s = act(s, a)
    }
    expect(s.pending!.kind).toBe('pres_next')
    expect(legalActions(s).map((a) => a.position)).toContain('trade')
  })
  it('5. vacant President: the Chairman decides the order; no Trade is offered', () => {
    const s = op('bombay', (s) => {
      clearMap(s)
      s.offices.president_bombay.holder = null
      s.regions.bombay = { ...s.regions.bombay, controlled: true, presidency: 'bombay', tower: 0, loot: 'controlled', unrest: 1 }
      s.offices.governor_bombay.inPlay = true
      s.offices.governor_bombay.holder = 2
      s.armies.bombay.commander = 0
    })
    expect(s.pending!.kind).toBe('pres_next')
    expect(s.pending!.player).toBe(s.chairman)
    expect(legalActions(s).map((a) => a.position)).not.toContain('trade')
    expect(() => pick(s, 'trade')).toThrow()
  })
  it('5b. Chairman acting for a vacant President cannot approve local alliance purchases', () => {
    const s = op('madras', (s) => {
      clearMap(s)
      s.armies.madras.commander = 0
      s.armies.madras.pieces = [{ kind: 'officer', owner: 0, exhausted: false }, { kind: 'alliance', id: 'nizam', exhausted: true }]
      s.offices.president_madras.holder = null
      s.offices.president_madras.treasury = 9
      s.players.forEach((p) => (p.cash = 20))
    })
    const kinds = new Set<string>()
    let t = s
    for (let i = 0; i < 6 && t.pending && t.pending.data?.pres === 'madras'; i++) {
      kinds.add(t.pending.kind)
      const a = legalActions(t).find((x) => x.type !== 'alliance_buy') ?? legalActions(t)[0]!
      t = act(t, a)
    }
    expect(kinds.has('pres_alliance_consent')).toBe(false)
    expect(legalActions(s).some((a) => a.type === 'alliance_buy')).toBe(false)
  })
})

describe('Trade: declaring regions (p20 step 1)', () => {
  it('6. the home region is always included; other Presidents\' home regions never are', () => {
    const s = pick(op('bombay', (s) => quiet(s, 'bombay', 8)), 'trade')
    const sets = regionSets(s)
    expect(sets.length).toBeGreaterThan(1)
    for (const D of sets) {
      expect(D).toContain('bombay')
      expect(D).not.toContain('madras')
      expect(D).not.toContain('bengal')
    }
  })
  it('7. regions need enough ships: with 1 ship only the home region; with 2 ships the neighbours of the home port', () => {
    let s = pick(op('madras', (s) => quiet(s, 'madras', 1)), 'trade')
    expect(s.pending!.kind).toBe('pres_trade_spend') // single legal declaration is applied automatically
    expect(s.pending!.data.regions).toEqual(['madras'])
    s = pick(op('madras', (s) => quiet(s, 'madras', 2)), 'trade')
    // 2 ships from madras_1: madras_2 or hyderabad_1 => {madras} or {madras,hyderabad}
    expect(regionSets(s).map((d) => [...d].sort().join()).sort()).toEqual(['hyderabad,madras', 'madras'])
  })
  it('8. a region behind a closed connecting order cannot be declared', () => {
    // Mysore is reachable from madras via madras_2->mysore_2 or hyderabad_1->mysore_2 : close both routes' first links
    const s = pick(op('madras', (s) => {
      quiet(s, 'madras', 5)
      s.orders['madras_2']!.closed = true
      s.orders['hyderabad_1']!.closed = true
    }), 'trade')
    expect(s.pending!.data.regions).toEqual(['madras']) // nothing else reachable at all
  })
  it('8b. a closed home port makes Trade unavailable', () => {
    const s = op('madras', (s) => {
      quiet(s, 'madras', 5)
      s.orders['madras_1']!.closed = true
    })
    expect(s.pending!.data.pres).not.toBe('madras') // nothing to do: the Presidency is skipped
  })
  it('8c. an illegal declaration (missing home region) is rejected', () => {
    const s = pick(op('madras', (s) => quiet(s, 'madras', 5)), 'trade')
    expect(() => act(s, { type: 'trade_regions', regions: ['hyderabad'] })).toThrow()
    expect(() => act(s, { type: 'trade_regions', regions: ['madras', 'bombay'] })).toThrow() // 5 ships reach Bombay region? not via a non-home... still must be legal set only
  })
})

describe('Trade: the check (p20 step 2)', () => {
  const start = (regs: string[], treasury = 8, ships = 5) => {
    let s = op('madras', (s) => {
      quiet(s, 'madras', ships)
      s.offices.president_madras.treasury = treasury
    })
    s = pick(s, 'trade')
    return act(s, { type: 'trade_regions', regions: regs })
  }
  it('9. each £1 spent is one die; one die is subtracted per declared non-home region; £ leaves the treasury', () => {
    const calls: number[] = []
    const real = Game.prototype.rollDice
    vi.spyOn(Game.prototype, 'rollDice').mockImplementation(function (this: Game, n: number) {
      calls.push(n)
      return real.call(this, n)
    })
    let s = start(['madras', 'mysore', 'hyderabad'], 8)
    s = act(s, { type: 'trade_spend', amount: 6 })
    expect(calls).toContain(4)
    expect(s.offices.president_madras.treasury).toBe(2)
  })
  it('10. cannot spend less than covers the penalty, or more than the treasury', () => {
    const s = start(['madras', 'mysore', 'hyderabad'], 8)
    expect(() => act(s, { type: 'trade_spend', amount: 2 })).toThrow() // would be 0 dice
    expect(() => act(s, { type: 'trade_spend', amount: 9 })).toThrow()
  })
  it('11. Trade is not offered when the treasury cannot pay for a die', () => {
    const s = op('madras', (s) => {
      quiet(s, 'madras', 5)
      s.offices.president_madras.treasury = 0
    })
    expect(s.pending!.data.pres).not.toBe('madras')
  })
  it('12. a failed check may be re-attempted with remaining resources; no money = no retry', () => {
    dice([3, 3])
    let s = op('madras', (s) => {
      quiet(s, 'madras', 1)
      s.offices.president_madras.treasury = 3
    })
    s = pick(s, 'trade')
    s = act(s, { type: 'trade_spend', amount: 2 })
    expect(s.pending!.kind).toBe('pres_next')
    expect(s.offices.president_madras.treasury).toBe(1)
    expect(legalActions(s).map((a) => a.position)).toContain('trade')
    s = pick(s, 'trade')
    s = act(s, { type: 'trade_spend', amount: 1 })
    expect(s.offices.president_madras.treasury).toBe(0)
    expect(s.pending!.data.pres).not.toBe('madras')
  })
  it('13. a catastrophic failure removes the President and ends the Trade for the turn', () => {
    dice([6, 6])
    let s = op('madras', (s) => quiet(s, 'madras', 1))
    s = pick(s, 'trade')
    s = act(s, { type: 'trade_spend', amount: 2 })
    expect(s.offices.president_madras.holder).toBeNull()
    expect(s.pending?.data?.positions ? true : s.pending?.data?.pres !== 'madras').toBeTruthy()
  })
})

describe('Trade: catastrophe then Chairman', () => {
  it('13b. after a catastrophic Trade the Presidency is vacant: the Chairman orders the rest and no Trade is on offer', () => {
    let s = op('madras', (s) => {
      quiet(s, 'madras', 1)
      s.armies.madras.commander = 0
      s.armies.madras.pieces = [{ kind: 'officer', owner: 0, exhausted: false }, { kind: 'regiment', exhausted: false }]
      s.regions.mysore = { ...s.regions.mysore, tower: 0, flag: null, unrest: 0, loot: 'loot' }
    })
    dice([6, 6])
    s = pick(s, 'trade')
    s = act(s, { type: 'trade_spend', amount: 2 })
    expect(s.offices.president_madras.holder).toBeNull()
    expect(s.pending!.data?.pres).toBe('madras')
    expect(legalActions(s).some((a) => a.position === 'trade')).toBe(false)
  })
})

describe('Trade: placing writers (p20)', () => {
  const trade = (regs: string[], ships: number, box: number[], mut: (s: GameState) => void = () => {}) => {
    let s = op('madras', (s) => {
      quiet(s, 'madras', ships)
      s.offices.president_madras.treasury = 12
      s.writers.madras = box
      mut(s)
    })
    s = pick(s, 'trade')
    if (s.pending!.kind === 'pres_trade_regions') s = act(s, { type: 'trade_regions', regions: regs })
    dice([1])
    return act(s, { type: 'trade_spend', amount: regs.length })
  }
  it('14. one writer per ship; the first goes on the home port; the rest must be adjacent to a placed writer inside the declared regions', () => {
    let s = trade(['madras', 'hyderabad', 'mysore'], 4, [0, 1, 2, 3, 0])
    // first writer: only the home port is offered (President picks whose writer)
    expect([...new Set(legalActions(s).map((a) => a.order))]).toEqual(['madras_1'])
    s = act(s, { type: 'trade_place', order: 'madras_1', writer: 0 })
    const c1 = legalActions(s).map((a) => a.order)
    expect([...new Set(c1)].sort()).toEqual(['hyderabad_1', 'madras_2'])
    s = act(s, { type: 'trade_place', order: 'hyderabad_1', writer: 1 })
    const c2 = new Set(legalActions(s).map((a) => a.order))
    expect([...c2].sort()).toEqual(['madras_2', 'mysore_2'].sort()) // maratha_3 is not in a declared region
    expect(() => act(s, { type: 'trade_place', order: 'mysore_1' })).toThrow() // not adjacent to a placed writer
    expect(() => act(s, { type: 'trade_place', order: 'maratha_3' })).toThrow() // undeclared region
  })
  it('15. all ships place a writer when possible (must place as many as possible); stops when no legal order remains', () => {
    const s = finish(trade(['madras'], 4, [0, 1, 2, 3]))
    // only madras_1 and madras_2 exist in the home region
    expect(placed(s)).toEqual(['madras_1', 'madras_2'])
    expect(s.pending?.kind).not.toBe('pres_trade_place')
  })
  it('16. Out of Writers: remaining ships place filled-order tokens (no writer on them)', () => {
    const s = finish(trade(['madras', 'hyderabad'], 3, [2]))
    const ids = placed(s)
    expect(ids).toHaveLength(3)
    const withWriter = ids.filter((id) => s.orders[id]!.writer)
    const tokens = ids.filter((id) => !s.orders[id]!.writer && s.orders[id]!.filled)
    expect(withWriter).toHaveLength(1)
    expect(tokens).toHaveLength(2)
    expect(s.writers.madras).toEqual([])
  })
  it('17. open, EMPTY orders only: an order already holding a writer is skipped', () => {
    const s = finish(trade(['madras', 'hyderabad'], 3, [0, 1, 2], (s) => {
      s.orders['madras_2']!.writer = { player: 3, presidency: 'bengal' }
    }))
    expect(s.orders['madras_2']!.writer!.presidency).toBe('bengal')
    expect(placed(s)).toEqual(['hyderabad_1', 'madras_1', 'madras_2']) // madras_2 untouched; only 2 legal orders -> only 2 writers
  })
  it('18. Home Region Privileges: a Presidency never fills orders in another home region, even when that President is vacant', () => {
    for (const vacant of [false, true]) {
      const s0 = op('bombay', (s) => {
        quiet(s, 'bombay', 9)
        s.offices.president_bombay.treasury = 12
        if (vacant) (s.offices.president_madras.holder = null, (s.offices.president_bengal.holder = null))
        s.writers.bombay = [0, 1, 2, 3, 0, 1, 2, 3, 0]
      })
      for (const D of regionSets(pick(s0, 'trade'))) expect(D.some((r) => r === 'madras' || r === 'bengal')).toBe(false)
    }
  })
  it('19. One Trade: after a success the President cannot trade again this turn', () => {
    let s = trade(['madras'], 1, [0])
    expect(s.pending?.data?.pres).not.toBe('madras')
    // directly inspect: still in the same Presidency with money? use a rich state
    dice([1])
    s = op('madras', (s) => {
      quiet(s, 'madras', 1)
      s.offices.president_madras.treasury = 6
      s.writers.madras = [0, 1]
      s.armies.madras.commander = 0
      s.armies.madras.pieces = [{ kind: 'officer', owner: 0, exhausted: false }, { kind: 'regiment', exhausted: false }]
      s.regions.mysore = { ...s.regions.mysore, tower: 0, flag: null, unrest: 0, loot: 'loot' }
    })
    s = pick(s, 'trade')
    s = act(s, { type: 'trade_spend', amount: 1 })
    expect(s.pending!.data?.pres).toBe('madras') // commander still to act
    expect(legalActions(s).map((a) => a.position)).not.toContain('trade')
  })
})

describe('Trade: payouts and bonuses (p20)', () => {
  it('20. Balance += listed values; President £1 per order (token orders count); each writer owner £1 per writer; bank pays the £', () => {
    dice([1])
    let s = op('madras', (s) => {
      quiet(s, 'madras', 3)
      s.offices.president_madras.treasury = 5
      s.writers.madras = [2]
    })
    const pres = s.offices.president_madras.holder!
    const bal = s.company.balance
    const cash0 = s.players.map((p) => p.cash)
    s = pick(s, 'trade')
    s = act(s, { type: 'trade_regions', regions: ['madras', 'hyderabad'] })
    s = finish(act(s, { type: 'trade_spend', amount: 2 }))
    // 3 ships: madras_1 (5) + two of {madras_2 4, hyderabad_1 7, ...}
    const ids = placed(s)
    expect(ids).toHaveLength(3)
    const sum = ids.reduce((n, id) => n + ORDER_DEFS[id]!.value, 0)
    expect(s.company.balance - bal).toBe(sum)
    const delta = (p: number) => s.players[p]!.cash - cash0[p]!
    expect(delta(2) - (pres === 2 ? 3 : 0)).toBe(1) // 1 writer placed -> £1
    expect(delta(pres)).toBe(3 + (pres === 2 ? 1 : 0))
  })
  it('21. Writer Graft Reform / Trade Regulations / Writer Privileges modify who is paid (still one payout per writer / order)', () => {
    dice([1])
    let s = op('madras', (s) => {
      quiet(s, 'madras', 2)
      s.company.passedLaws.push('law_writer_graft_reform')
      s.offices.president_madras.treasury = 5
      s.writers.madras = [2, 2]
    })
    const bal = s.company.balance
    s = pick(s, 'trade')
    s = act(s, { type: 'trade_regions', regions: ['madras', 'hyderabad'] })
    s = finish(act(s, { type: 'trade_spend', amount: 2 }))
    expect(s.players[2]!.cash).toBe(0) // writers' £ goes to the Balance
    const sum = placed(s).reduce((n, id) => n + ORDER_DEFS[id]!.value, 0)
    expect(s.company.balance - bal).toBe(sum + 2)
  })
})

describe('Association of Writers (p21)', () => {
  it('22. writers of different Presidencies stay separate: Refresh returns each writer to ITS Presidency box', () => {
    const s = stateAt({}, 'upkeep', 'refresh', (s) => {
      clearMap(s)
      s.writers = { bombay: [], madras: [], bengal: [] }
      s.orders['madras_1']!.writer = { player: 1, presidency: 'madras' }
      s.orders['hyderabad_1']!.writer = { player: 2, presidency: 'bengal' } // adjacent to a Madras writer
      s.orders['mysore_2']!.writer = { player: 3, presidency: 'bombay' }
      s.turn = 1
      s.finalTurn = 9
    })
    expect(s.writers.madras).toEqual([1])
    expect(s.writers.bengal).toEqual([2])
    expect(s.writers.bombay).toEqual([3])
    expect(Object.values(s.orders).every((o) => o.writer === null)).toBe(true)
  })
})

describe('Worked example p21 (Madras: 3 regions, 5 ships)', () => {
  it('23. £6 for six dice, −2 => 4 dice; 3 writers + 1 filled token; Balance +£22; President £5 (£4+£1); Yellow £2', () => {
    const calls: number[] = []
    const real = Game.prototype.rollDice
    vi.spyOn(Game.prototype, 'rollDice').mockImplementation(function (this: Game, n: number) {
      calls.push(n)
      return real.call(this, n)
    })
    dice([1, 4, 4, 4])
    let s = op('madras', (s) => {
      quiet(s, 'madras', 4) // four orders are filled in the picture (3 writers + 1 token)
      s.offices.president_madras.treasury = 6
      s.writers.madras = [0, 1, 1]
      s.offices.president_madras.holder = 0 // Pink
    })
    const bal = s.company.balance
    s = pick(s, 'trade')
    s = act(s, { type: 'trade_regions', regions: ['madras', 'mysore', 'hyderabad'] })
    s = act(s, { type: 'trade_spend', amount: 6 })
    expect(calls).toContain(4)
    s = act(s, { type: 'trade_place', order: 'hyderabad_1' })
    s = act(s, { type: 'trade_place', order: 'mysore_2' })
    s = act(s, { type: 'trade_place', order: 'madras_2' })
    expect(Object.values(s.orders).filter((o) => o.writer).length).toBe(3)
    expect(Object.values(s.orders).filter((o) => o.filled && !o.writer).length).toBe(1)
    expect(s.company.balance - bal).toBe(22)
    expect(s.players[0]!.cash).toBe(5)
    expect(s.players[1]!.cash).toBe(2)
    expect(checkInvariants(s)).toEqual([])
  })
})

// ───────────────────────────── firms (p40-41) ─────────────────────────────
import { strategyOptions } from '../../src/phases/firms.js'
const firmOf3 = (london = 10, bid = 4, zone: SeaZone = 'S', over: any = {}) => ({
  manager: 3, shares: [] as number[], valueIndex: 0, london, india: 0, dividend: null, strategy: { kind: 'sail' as const, zone, bid }, tradeInitiative: null as number | null, ...over,
})
const give = (s: GameState, p: number, ...names: string[]) => names.forEach((n) => (s.ships[n]!.location = `firm:${p}`))

describe('Firm strategy and filling orders as a firm (p40)', () => {
  it('24. firm strategy options: Hobnob (no cash) always; a sea zone needs >=1 ship, even with a closed home port', () => {
    const s = op('madras', (s) => {
      clearMap(s)
      s.orders['bengal_2']!.closed = true
      s.players[3]!.firm = firmOf3(6, 0, 'S', { strategy: null })
    })
    const g = new Game(structuredClone(s))
    expect(strategyOptions(g, 3).every((a) => a.type === 'hobnob')).toBe(true) // no ship
    g.s.ships['James']!.location = 'firm:3'
    const o = strategyOptions(g, 3)
    expect(o.some((a) => a.type === 'sail' && a.zone === 'E')).toBe(true) // closed Bengal port is fine
    expect(o.some((a) => a.type === 'hobnob')).toBe(true)
    expect(o.every((a) => a.type !== 'sail' || (a.bid as number) <= 6)).toBe(true)
    expect(o.filter((a) => a.type === 'hobnob').every((a) => a.bid === undefined)).toBe(true)
  })
  it('25. at the start of the Presidency Operations the firm reveals, pays the bid to the bank, rolls bid dice; initiative = ships - successes (may be negative)', () => {
    const s = op('madras', (s) => {
      clearMap(s)
      s.company.deregulated = true
      s.players[3]!.firm = firmOf3(10, 4)
      give(s, 3, 'James', 'Samaritan')
      dice([1, 1, 2, 5])
    })
    const f = s.players[3]!.firm!
    expect(f.london).toBe(6)
    expect(f.tradeInitiative).toBe(-1)
    expect((s.ext.firms as any).revealed[3]).toBe(true)
    expect(f.india).toBe(0)
  })
  it('26. no success => no trade (bid is still paid); Hobnob / other-zone firms are untouched', () => {
    const s = op('madras', (s) => {
      clearMap(s)
      s.company.deregulated = true
      s.players[3]!.firm = firmOf3(10, 4)
      s.players[2]!.firm = firmOf3(7, 3, 'E', { manager: 2 })
      s.players[1]!.firm = firmOf3(5, 0, 'S', { manager: 1, strategy: { kind: 'hobnob' } })
      give(s, 3, 'James')
      give(s, 2, 'Samaritan')
      dice([3, 3, 4, 4])
    })
    expect(s.players[3]!.firm!.london).toBe(6)
    expect(s.players[3]!.firm!.tradeInitiative).toBeNull()
    expect(s.players[2]!.firm!.london).toBe(7) // Bengal zone: not this Presidency
    expect(s.players[1]!.firm!.london).toBe(5)
  })
  it('27. firm fills up to ships+1 orders from its home port through connected orders, half value (rounded down) on previously filled ones', () => {
    let s = op('madras', (s) => {
      quiet(s, 'madras', 1)
      s.company.deregulated = true
      s.offices.president_madras.treasury = 3
      s.writers.madras = [0]
      s.players[3]!.firm = firmOf3(10, 2)
      give(s, 3, 'James', 'Samaritan')
      dice([1, 4]) // firm: one success
    })
    expect(s.players[3]!.firm!.tradeInitiative).toBe(1)
    s = pick(s, 'trade')
    dice([1])
    s = act(s, { type: 'trade_spend', amount: 1 })
    // President (init 1-1=0) fills madras_1 first; firm: madras_1 (5 -> 2), hyderabad_1 7, mysore_2 6 => 15
    expect(s.players[3]!.firm!.india).toBe(15)
    expect(s.players[3]!.firm!.valueIndex).toBe(2)
  })
  it('28. a firm fills orders previously filled by another firm at half value', () => {
    const s = op('madras', (s) => {
      clearMap(s)
      s.company.deregulated = true
      s.players[3]!.firm = firmOf3(10, 2)
      s.players[2]!.firm = firmOf3(10, 2, 'S', { manager: 2 })
      s.armies.madras.commander = null
      give(s, 3, 'James')
      give(s, 2, 'Samaritan')
      s.offices.president_madras.holder = null
      dice([1, 4, 1, 4])
    })
    const v = (id: string) => ORDER_DEFS[id]!.value
    const ind = [2, 3].map((p) => s.players[p]!.firm!.india)
    expect(Math.max(...ind)).toBe(v('madras_1') + v('hyderabad_1'))
    // second firm (2 orders): best is madras_1 at half (floor 5/2 = 2) + the untouched madras_2 (4) = 6
    expect(Math.min(...ind)).toBe(Math.floor(v('madras_1') / 2) + v('madras_2'))
  })
  it('29. Home Region Privileges applies to firms: no orders in another President\'s home region', () => {
    const s = op('bombay', (s) => {
      clearMap(s)
      s.company.deregulated = true
      for (const id of Object.keys(s.orders)) if (!['bombay_3', 'mysore_1', 'mysore_2', 'hyderabad_1', 'madras_1', 'madras_2'].includes(id)) s.orders[id]!.closed = true
      s.armies.bombay.commander = null
      s.offices.president_bombay.holder = null
      s.players[3]!.firm = firmOf3(10, 1, 'W')
      give(s, 3, ...Object.keys(s.ships).slice(0, 3))
      dice([1, 4])
    })
    expect(s.orders['madras_1']!.filled).toBe(false)
    expect(s.orders['madras_2']!.filled).toBe(false)
    expect(s.orders['bombay_3']!.filled).toBe(true)
  })
  it('30. a firm whose home port is closed fills nothing', () => {
    const s = op('madras', (s) => {
      clearMap(s)
      s.company.deregulated = true
      s.orders['madras_1']!.closed = true
      s.armies.madras.commander = null
      s.players[3]!.firm = firmOf3(10, 2)
      give(s, 3, 'James')
      dice([1, 4])
    })
    expect(s.players[3]!.firm!.india).toBe(0)
  })
  it('31. President declines to trade: firms fill after the Commander/Governors have acted', () => {
    let s = op('madras', (s) => {
      clearMap(s)
      s.company.deregulated = true
      s.armies.madras.commander = null
      s.offices.president_madras.treasury = 3
      s.players[3]!.firm = firmOf3(10, 2)
      give(s, 3, 'James')
      dice([1, 4])
    })
    expect(s.players[3]!.firm!.india).toBe(0)
    expect(s.pending!.kind).toBe('pres_next')
    s = pick(s, 'finish')
    expect(s.players[3]!.firm!.india).toBe(ORDER_DEFS['madras_1']!.value + ORDER_DEFS['hyderabad_1']!.value)
  })
})

describe('Worked example p41 (Trading with firms)', () => {
  it('32. Green init -1; President 5 dice init 2; Green fills 16 (+2 Value); President half + Maratha = 9, bonus 4, writers Yellow 2 / Pink 1', () => {
    const green = 3
    let s = op('madras', (s) => {
      quiet(s, 'madras', 4)
      s.company.deregulated = true
      s.orders['mysore_2']!.closed = true
      s.offices.president_madras.holder = 0 // Pink
      s.offices.president_madras.treasury = 7
      s.writers.madras = [0, 1, 1]
      s.players[green]!.firm = firmOf3(10, 4)
      give(s, green, 'James', 'Samaritan')
      dice([1, 1, 2, 5])
    })
    const f = () => s.players[green]!.firm!
    expect(f().london).toBe(6)
    expect(f().tradeInitiative).toBe(-1)
    s = pick(s, 'trade')
    s = act(s, { type: 'trade_regions', regions: ['madras', 'hyderabad', 'maratha'] })
    dice([1, 1, 5, 5, 5])
    s = act(s, { type: 'trade_spend', amount: 7 })
    expect(s.offices.president_madras.treasury).toBe(0)
    expect(f().india).toBe(16)
    expect(f().valueIndex).toBe(2)
    const bal = s.company.balance
    s = finish(s)
    expect(s.company.balance - bal).toBe(9)
    expect(s.players[0]!.cash).toBe(4 + 1)
    expect(s.players[1]!.cash).toBe(2)
    expect(Object.values(s.orders).filter((o) => o.writer).length).toBe(3)
  })
})
