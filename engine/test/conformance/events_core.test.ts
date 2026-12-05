// Conformance audit, slice events_core: rules p28-30 (Storm Die, storms, Events in India, Writer Loss, Cascade,
// Region Loss, Elephant's March). Checklist + results: NOTES/conformance_events_core.md (item ids EC-xx below).
import { describe, expect, it } from 'vitest'
import { apply, legalActions, newGame, run } from '../../src/engine.js'
import { Game } from '../../src/game.js'
import { ORDER_DEFS, ORDER_IDS, ORDER_NEIGHBORS, REGION_DEFS } from '../../src/data/index.js'
import { STORM_DIE } from '../../src/data/ext_storm.js'
import { supply } from '../../src/mech/basic.js'
import { placeElephant } from '../../src/phases/events_core.js'
import { checkInvariants } from '../../src/invariants.js'
import type { GameState, RegionId } from '../../src/types.js'
import { REGIONS } from '../../src/types.js'

type Opts = { scenario?: '1710' | '1758' | '1813'; face?: number; events?: number; stack: string[]; dice?: number[] | ((n: number) => number); players?: number }
/** A game positioned at the start of the Events phase. Dice may be rigged (a queue, or a function of the call index). */
function setup(o: Opts) {
  const s = newGame({ scenario: o.scenario ?? '1758', players: o.players ?? 4, seed: 11 })
  s.pending = null
  s.phase = 'events'
  s.step = 'start'
  s.ctx = {}
  const ev: Record<string, unknown> = {}
  if (o.face !== undefined) ev.forcedFace = o.face
  if (o.events !== undefined) ev.forcedEvents = o.events
  s.ext.events = ev
  s.events.stack = [...o.stack]
  s.events.discard = []
  // plain board: no empires, no unrest, every order open and empty
  for (const r of REGIONS) {
    s.regions[r].flag = null
    s.regions[r].unrest = 0
  }
  for (const id of ORDER_IDS) s.orders[id] = { closed: false, filled: false, writer: null }
  const g = new Game(s)
  g.goto = (phase) => {
    s.ext.next = phase
    s.phase = 'over'
  }
  const calls = { n: 0 }
  if (o.dice) {
    const q = Array.isArray(o.dice) ? [...o.dice] : null
    g.d6 = () => {
      calls.n++
      if (q) {
        const d = q.shift()
        if (d === undefined) throw new Error('out of rigged dice')
        return d
      }
      return (o.dice as (n: number) => number)(calls.n - 1)
    }
  }
  return { s, g, calls }
}
const inv = (s: GameState) => checkInvariants(s).filter((e) => !e.includes('game over'))
const logText = (g: Game) => g.s.log.map((l) => l.text).join('\n')
const logIdx = (g: Game, re: RegExp) => g.s.log.findIndex((l) => re.test(l.text))
/** Region pictured on the back of tile `id` (used as the marker tile on top of the stack). */
const MARK: Record<string, string> = {
  punjab: 'punjab_turmoil',
  delhi: 'delhi_turmoil',
  bombay: 'bombay_turmoil',
  maratha: 'maratha_turmoil',
  bengal: 'bengal_leader',
  hyderabad: 'hyderabad_windfall',
  mysore: 'mysore_peace',
  madras: 'madras_peace',
}
const closedIds = (s: GameState) => ORDER_IDS.filter((id) => s.orders[id]!.closed).sort()
const closeIds = (s: GameState, ids: string[]) => ids.forEach((id) => (s.orders[id]!.closed = true))
const allOf = (r: RegionId) => [...REGION_DEFS[r].orders]
/** Control a region for the Company (Governor in play, Presidency link). */
function controlRegion(s: GameState, r: RegionId, pres: 'bombay' | 'madras' | 'bengal') {
  const reg = s.regions[r]
  reg.controlled = true
  reg.presidency = pres
  reg.loot = 'controlled'
  reg.tower = 0
  reg.flag = null
  const gov = `governor_${r}` as keyof GameState['offices']
  if (s.offices[gov]) s.offices[gov].inPlay = true
}

// ═════════════════════════════ THE STORM DIE ═════════════════════════════
describe('Storm Die faces (EC-01..EC-03)', () => {
  it('EC-01 the die net is 2E, 1 with three storms, 3S, 2W, 4, 4 (Wood Manifest p4)', () => {
    expect(STORM_DIE).toHaveLength(6)
    const sig = STORM_DIE.map((f) => `${f.events}${f.zones.join('')}`).sort()
    expect(sig).toEqual(['1WSE', '2E', '2W', '3S', '4', '4'])
  })
  it('EC-02 each rolled value 1..6 yields one of those faces, observed through ships rolled and tiles flipped', () => {
    const seen: string[] = []
    for (let k = 1; k <= 6; k++) {
      const stack = Array(12).fill('punjab_turmoil')
      const { s, g } = setup({ stack, dice: (n) => (n === 0 ? k : 3) })
      s.ships = {
        a: { location: 'W', fatigued: false },
        b: { location: 'S', fatigued: false },
        c: { location: 'E', fatigued: false },
        d: { location: 'yard', fatigued: false },
      }
      run(g)
      const hit = ['a', 'b', 'c'].filter((n) => s.ships[n]!.fatigued).map((n) => ({ a: 'W', b: 'S', c: 'E' })[n as 'a'])
      seen.push(`${s.events.discard.length}${hit.join('')}`)
      expect(s.ships.d).toEqual({ location: 'yard', fatigued: false })
    }
    const norm = (a: string[]) => a.map((x) => x[0] + x.slice(1).split('').sort().join('')).sort()
    expect(norm(seen)).toEqual(norm(['1WSE', '2E', '2W', '3S', '4', '4']))
  })
  it('EC-03 the die is rolled once at the start of the phase, before any ship or tile (dice are consumed in that order)', () => {
    const order: string[] = []
    const { s, g } = setup({ stack: Array(8).fill('punjab_turmoil'), dice: (n) => (n === 0 ? 1 : 3) })
    s.ships = { a: { location: STORM_DIE[0]!.zones[0]!, fatigued: false } }
    run(g)
    void order
    // first die = storm die, second = the ship's storm roll
    expect(logIdx(g, /Storm die/)).toBeLessThan(logIdx(g, /Storm \(/))
    expect(logIdx(g, /Storm \(/)).toBeLessThan(logIdx(g, /Event: turmoil/))
  })
})

describe('Storms (EC-04..EC-11)', () => {
  const ships = () => ({
    a: { location: 'W' as const, fatigued: false },
    b: { location: 'W' as const, fatigued: true },
    c: { location: 'S' as const, fatigued: false },
    d: { location: 'E' as const, fatigued: false },
    e: { location: 'yard' as const, fatigued: false },
  })
  it('EC-04 single-zone face: a die per ship in that zone only; other zones and shipyards untouched', () => {
    const { s, g, calls } = setup({ face: 0 /* W */, events: 0, stack: ['punjab_turmoil'], dice: (n) => 3 })
    s.ships = ships()
    run(g)
    expect(calls.n).toBe(2) // ships a and b
    expect(s.ships.a).toEqual({ location: 'W', fatigued: true })
    expect(s.ships.b).toEqual({ location: 'yard', fatigued: false })
    expect(s.ships.c).toEqual({ location: 'S', fatigued: false })
    expect(s.ships.d).toEqual({ location: 'E', fatigued: false })
  })
  it('EC-05 every zone face (S, E) rolls only that zone', () => {
    for (const [face, zone] of [[1, 'S'], [2, 'E']] as const) {
      const { s, g, calls } = setup({ face, events: 0, stack: ['punjab_turmoil'], dice: () => 6 })
      s.ships = ships()
      run(g)
      const n = Object.values(ships()).filter((x) => x.location === zone).length
      expect(calls.n).toBe(n)
      const before: Record<string, string> = Object.fromEntries(Object.entries(ships()).map(([k, v]) => [k, v.location]))
      for (const [name, sh] of Object.entries(s.ships)) expect(sh.location === 'yard').toBe(before[name] === zone || before[name] === 'yard')
    }
  })
  it('EC-06 the three-storm face checks all three sea zones', () => {
    const { s, g, calls } = setup({ face: 3, events: 0, stack: ['punjab_turmoil'], dice: () => 5 })
    s.ships = ships()
    run(g)
    expect(calls.n).toBe(4)
    for (const n of ['a', 'b', 'c', 'd']) expect(s.ships[n]).toEqual({ location: 'yard', fatigued: false })
  })
  it('EC-07 results: 1-2 nothing; 3-4 fatigue, fatigued ship is sunk; 5-6 sunk; sunk ships go to the yard unfatigued', () => {
    const table: [number, boolean, { location: string; fatigued: boolean }][] = []
    for (const d of [1, 2]) {
      table.push([d, false, { location: 'W', fatigued: false }])
      table.push([d, true, { location: 'W', fatigued: true }])
    }
    for (const d of [3, 4]) {
      table.push([d, false, { location: 'W', fatigued: true }])
      table.push([d, true, { location: 'yard', fatigued: false }])
    }
    for (const d of [5, 6]) {
      table.push([d, false, { location: 'yard', fatigued: false }])
      table.push([d, true, { location: 'yard', fatigued: false }])
    }
    for (const [d, fat, exp] of table) {
      const { s, g } = setup({ face: 0, events: 0, stack: ['punjab_turmoil'], dice: () => d })
      s.ships = { x: { location: 'W', fatigued: fat } }
      run(g)
      expect(s.ships.x, `die ${d} fatigued=${fat}`).toEqual(exp)
    }
  })
  it('EC-08 Company ships and Extra ships are not rolled for', () => {
    const { s, g, calls } = setup({ face: 3, events: 0, stack: ['punjab_turmoil'], dice: () => 6 })
    s.ships = {}
    s.extraShips = { W: 2, S: 2, E: 2 }
    s.companyShips = { W: 2, S: 2, E: 2 }
    run(g)
    expect(calls.n).toBe(0)
    expect(s.extraShips).toEqual({ W: 2, S: 2, E: 2 })
    expect(s.companyShips).toEqual({ W: 2, S: 2, E: 2 })
  })
  it('EC-09 blank faces (4) cause no storms at all', () => {
    for (const face of [4, 5]) {
      const { s, g, calls } = setup({ face, events: 0, stack: ['punjab_turmoil'], dice: () => 6 })
      s.ships = ships()
      run(g)
      expect(calls.n).toBe(0)
      expect(s.ships).toEqual(ships())
    }
  })
  it('EC-10 storms are resolved before the events (ship dice precede tile effects)', () => {
    const { s, g } = setup({ face: 0, stack: ['punjab_turmoil', 'punjab_turmoil', 'punjab_turmoil'], dice: () => 6 })
    s.ships = { x: { location: 'W', fatigued: false } }
    run(g)
    expect(logIdx(g, /Storm \(W\)/)).toBeGreaterThan(-1)
    expect(logIdx(g, /Storm \(W\)/)).toBeLessThan(logIdx(g, /Event:/))
  })
  it('EC-11 a ship in a storm zone rolls once even with the three-storm face (one zone per ship)', () => {
    const { s, g, calls } = setup({ face: 3, events: 0, stack: ['punjab_turmoil'], dice: () => 1 })
    s.ships = { a: { location: 'W', fatigued: false }, b: { location: 'S', fatigued: false } }
    run(g)
    expect(calls.n).toBe(2)
  })
})

// ═════════════════════════════ EVENTS IN INDIA ═════════════════════════════
describe('Events in India (EC-12..EC-15)', () => {
  it('EC-12 as many tiles are flipped as the number on the storm die; discards pile up; phase then ends', () => {
    STORM_DIE.forEach((f, face) => {
      const { s, g } = setup({ face, stack: Array(8).fill('punjab_turmoil'), dice: () => 1 })
      run(g)
      expect(s.events.discard.length, `face ${face}`).toBe(f.events)
      expect(s.events.stack.length).toBe(8 - f.events)
      expect(s.ext.next).toBe('parliament')
    })
  })
  it('EC-13 each tile flipped is taken from the top of the stack in order', () => {
    const { s, g } = setup({ face: 0, stack: ['punjab_turmoil', 'delhi_turmoil', 'bombay_turmoil', 'maratha_turmoil'] })
    run(g)
    expect(s.events.discard).toEqual(['punjab_turmoil', 'delhi_turmoil'])
    expect(s.events.stack).toEqual(['bombay_turmoil', 'maratha_turmoil'])
  })
  it('EC-14 the event occurs in the region pictured on the back of the NEW top tile (rules p28 Turmoil/Maratha example)', () => {
    const { s, g } = setup({ events: 1, face: 4, stack: ['punjab_turmoil', 'maratha_turmoil', 'delhi_turmoil'] })
    run(g)
    expect(closedIds(s)).toEqual(['maratha_1']) // Maratha, northernmost order; not Punjab (the tile's own picture)
    expect(logText(g)).toMatch(/Turmoil in Maratha/)
  })
  it('EC-15 Turmoil closes ONLY the northernmost open order (north to south by board position)', () => {
    for (const r of REGIONS) {
      const orders = [...REGION_DEFS[r].orders].sort((a, b) => ORDER_DEFS[a]!.northRank - ORDER_DEFS[b]!.northRank)
      const { s, g } = setup({ events: 1, face: 4, stack: ['punjab_turmoil', MARK[r]!] })
      run(g)
      expect(closedIds(s), r).toEqual([orders[0]!])
    }
    // with the northernmost already closed, the next one down
    const { s, g } = setup({ events: 1, face: 4, stack: ['punjab_turmoil', 'bombay_turmoil'] })
    closeIds(s, ['bombay_1'])
    run(g)
    expect(closedIds(s)).toEqual(['bombay_1', 'bombay_2'])
  })
})

// ═════════════════════════════ WRITER LOSS ═════════════════════════════
describe('Writer Loss (EC-16..EC-18)', () => {
  it('EC-16 a writer on an order that closes returns to its owner supply', () => {
    const { s, g } = setup({ events: 1, face: 4, stack: ['punjab_turmoil', 'maratha_turmoil'] })
    s.orders.maratha_1!.writer = { player: 2, presidency: 'bengal' }
    const before = supply(s, 2)
    run(g)
    expect(s.orders.maratha_1).toEqual({ closed: true, filled: false, writer: null })
    expect(supply(s, 2)).toBe(before + 1)
  })
  it('EC-17 a filled-order token is flipped (becomes a closed token) instead', () => {
    const { s, g } = setup({ events: 1, face: 4, stack: ['punjab_turmoil', 'maratha_turmoil'] })
    s.orders.maratha_1!.filled = true
    run(g)
    expect(s.orders.maratha_1).toEqual({ closed: true, filled: false, writer: null })
  })
  it('EC-18 writers are also lost when an order closes through a Cascade', () => {
    const { s, g } = setup({ events: 1, face: 4, stack: ['punjab_turmoil', 'maratha_turmoil'] })
    closeIds(s, allOf('maratha'))
    s.orders.delhi_2!.writer = { player: 1, presidency: 'bengal' }
    s.orders.bengal_1!.filled = true
    const before = supply(s, 1)
    run(g)
    expect(s.orders.delhi_2).toEqual({ closed: true, filled: false, writer: null })
    expect(s.orders.bengal_1).toEqual({ closed: true, filled: false, writer: null })
    expect(supply(s, 1)).toBe(before + 1)
  })
})

// ═════════════════════════════ CASCADE ═════════════════════════════
/** Straightforward reference implementation of the rules text (p28), "snapshot" reading. */
function refCascadeTurmoil(closed: Set<string>, region: RegionId): Set<string> {
  const closedSet = new Set(closed)
  const done = new Set<RegionId>()
  const north = (r: RegionId) => [...REGION_DEFS[r].orders].sort((a, b) => ORDER_DEFS[a]!.northRank - ORDER_DEFS[b]!.northRank)
  function closeOne(r: RegionId) {
    const open = north(r).filter((id) => !closedSet.has(id))
    if (open.length) closedSet.add(open[0]!)
    else cascade(r)
  }
  function cascade(r: RegionId) {
    if (done.has(r)) return
    done.add(r)
    const conn = new Set<string>()
    for (const id of REGION_DEFS[r].orders) for (const n of ORDER_NEIGHBORS[id]!) if (ORDER_DEFS[n]!.region !== r) conn.add(n)
    const openSnap = [...conn].filter((c) => !closedSet.has(c))
    const closedSnap = [...conn].filter((c) => closedSet.has(c))
    for (const c of openSnap) closedSet.add(c)
    for (const c of closedSnap) closeOne(ORDER_DEFS[c]!.region)
  }
  closeOne(region)
  return closedSet
}
describe('Cascade (EC-19..EC-27)', () => {
  const turmoil = (r: RegionId, pre: (s: GameState) => void, extra: Partial<Opts> = {}) => {
    const t = setup({ events: 1, face: 4, stack: ['punjab_turmoil', MARK[r]!], ...extra })
    pre(t.s)
    run(t.g)
    return t
  }
  it('EC-19 no Cascade while ANY order of the region is still open', () => {
    const { s, g } = turmoil('maratha', (s) => closeIds(s, ['maratha_1', 'maratha_2']))
    expect(closedIds(s)).toEqual(['maratha_1', 'maratha_2', 'maratha_3'])
    expect(logText(g)).not.toMatch(/Cascade/)
  })
  it('EC-20 all orders of the region closed: close ALL open orders connected to the region (dotted links)', () => {
    const { s, g } = turmoil('maratha', (s) => closeIds(s, allOf('maratha')))
    // maratha_1-delhi_2, maratha_1-bengal_1, maratha_2-bombay_2, maratha_3-bengal_1, maratha_3-hyderabad_1
    expect(closedIds(s)).toEqual([...allOf('maratha'), 'delhi_2', 'bengal_1', 'bombay_2', 'hyderabad_1'].sort())
    expect(logText(g)).toMatch(/Cascade from maratha/)
  })
  it('EC-21 a connected order already closed: close the northernmost open order of ITS region instead', () => {
    const { s } = turmoil('maratha', (s) => closeIds(s, [...allOf('maratha'), 'delhi_2', 'bombay_2']))
    // delhi_2 closed -> delhi_1 (northernmost open); bombay_2 closed -> bombay_1; bengal_1 & hyderabad_1 simply close
    expect(closedIds(s)).toEqual(
      [...allOf('maratha'), 'delhi_2', 'delhi_1', 'bombay_2', 'bombay_1', 'bengal_1', 'hyderabad_1'].sort(),
    )
  })
  it('EC-22 if every order of that region is already closed, an additional Cascade triggers (from that region)', () => {
    const { s, g } = turmoil('maratha', (s) => closeIds(s, [...allOf('maratha'), ...allOf('delhi')]))
    // delhi_2 closed (connected) and Delhi fully closed -> Delhi cascades: punjab_1, bombay_1 (open) close; maratha_1 is closed -> Maratha already cascaded
    expect(closedIds(s)).toEqual(
      [...allOf('maratha'), ...allOf('delhi'), 'punjab_1', 'bombay_1', 'bombay_2', 'bengal_1', 'hyderabad_1'].sort(),
    )
    const casc = g.s.log.filter((l) => /Cascade from/.test(l.text)).map((l) => l.text)
    expect(casc).toEqual(['Cascade from maratha', 'Cascade from delhi'])
  })
  it('EC-23 each region Cascades at most once per tile: a fully closed board terminates, every region logs <= 1 Cascade', () => {
    const { s, g } = turmoil('maratha', (s) => closeIds(s, ORDER_IDS))
    const casc = s.log.filter((l) => /Cascade from/.test(l.text)).map((l) => l.text)
    expect(new Set(casc).size).toBe(casc.length)
    expect(casc.length).toBeGreaterThan(1)
    expect(closedIds(s)).toEqual([...ORDER_IDS].sort())
    void g
  })
  it('EC-24 a region may be flooded by several Cascades in one tile but overflows once (reference differential, all regions x random boards)', () => {
    let seed = 12345
    const rnd = () => {
      seed = (Math.imul(seed, 1103515245) + 12345) >>> 0
      return seed / 4294967296
    }
    let checked = 0
    for (let i = 0; i < 20000; i++) {
      const p = [0.5, 0.75, 0.9, 1][i % 4]!
      const pre = ORDER_IDS.filter(() => rnd() < p)
      const r = REGIONS[Math.floor(rnd() * REGIONS.length)]!
      const { s } = turmoil(r, (s) => closeIds(s, pre))
      const ref = refCascadeTurmoil(new Set(pre), r)
      expect(closedIds(s), `pre=${pre.join(',')} region=${r}`).toEqual([...ref].sort())
      checked++
    }
    expect(checked).toBe(20000)
  })
  it('EC-25 the once-per-tile limit resets for the next tile (same region can Cascade again)', () => {
    const { s, g } = setup({ events: 2, face: 4, stack: ['punjab_turmoil', 'maratha_turmoil', 'maratha_turmoil', 'maratha_turmoil'] })
    closeIds(s, allOf('maratha'))
    run(g)
    const casc = s.log.filter((l) => /Cascade from maratha/.test(l.text))
    expect(casc).toHaveLength(2)
    // second tile: delhi_2 / bengal_1 / bombay_2 / hyderabad_1 were closed by the first; substitutes close the northernmost open orders
    expect(s.orders.delhi_1!.closed).toBe(true)
    expect(s.orders.bombay_1!.closed).toBe(true)
    void g
  })
  it('EC-27 Cascade never reaches orders of unconnected regions', () => {
    const { s } = turmoil('punjab', (s) => closeIds(s, allOf('punjab')))
    // punjab_1 links delhi_1, bombay_1 only
    expect(closedIds(s)).toEqual(['bombay_1', 'delhi_1', 'punjab_1'])
  })
})

// ═════════════════════════════ REGION LOSS ═════════════════════════════
/** The rulebook's example: Crisis +3 from Maratha (tower 2) pointing at Company-controlled Bengal with 3 unrest. */
function example(extra: Partial<Opts> = {}) {
  const t = setup({ scenario: '1758', face: 4, events: 1, stack: ['maratha_crisis', 'punjab_crisis', 'delhi_crisis'], ...extra })
  const { s } = t
  s.regions.maratha.tower = 2
  controlRegion(s, 'bengal', 'bengal')
  s.regions.bengal.unrest = 3
  s.elephant = { region: 'maratha', facing: 'bengal' }
  s.armies.bengal = {
    commander: 1,
    pieces: [
      { kind: 'officer', owner: 1, exhausted: false }, // Pink
      { kind: 'officer', owner: 2, exhausted: false }, // Yellow
      { kind: 'regiment', exhausted: false },
      { kind: 'regiment', exhausted: false },
      { kind: 'alliance', id: 'jagat_seths', exhausted: false },
    ],
  }
  s.players[1]!.trophies = 3
  s.offices.governor_bengal.inPlay = true
  s.offices.governor_bengal.holder = 3
  s.offices.governor_bengal.fatigue = 2
  s.regions.bengal.buildingShip = true
  s.company.standing = 5
  return t
}
describe('Region Loss, rules p29 worked example (EC-28..EC-30)', () => {
  it('EC-28 the printed example: attack 8 (3+2+3) vs Army 6; Army exhausted; five steps in order', () => {
    const { s, g } = example({ dice: [1, 6] })
    // all orders of Bengal open: they must be closed by the loss (Invasion Crisis)
    run(g)
    expect(s.pending).toBeNull()
    expect(logText(g)).toMatch(/strength 8\) succeeds: Army of bengal could only exhaust 6/)
    // new empire is born with Maratha as capital
    expect(s.regions.maratha.flag).toMatchObject({ kind: 'capital' })
    expect(s.regions.bengal.flag).toMatchObject({ kind: 'dominated', capital: 'maratha' })
    // 1. tarnish: 3 trophies -> lose 2; Commander returned to supply
    expect(s.players[1]!.trophies).toBe(1)
    expect(s.armies.bengal.commander).toBeNull()
    // 2. rout: Pink rolled 1 (stays), Yellow rolled 6 (removed)
    expect(s.armies.bengal.pieces.filter((p) => p.kind === 'officer')).toEqual([{ kind: 'officer', owner: 1, exhausted: true }])
    // the entire Army was exhausted
    expect(s.armies.bengal.pieces.every((p) => p.exhausted)).toBe(true)
    // 3. Governor and its card returned
    expect(s.offices.governor_bengal).toMatchObject({ inPlay: false, holder: null, fatigue: 0 })
    // 4. unrest removed, token back (loot side down), dome with one level, every order closed
    expect(s.regions.bengal).toMatchObject({ controlled: false, unrest: 0, tower: 1, loot: 'spent', presidency: null, buildingShip: false })
    expect(s.orders.bengal_1!.closed && s.orders.bengal_2!.closed).toBe(true)
    // 5. first loss this turn: -1
    expect(s.company.standing).toBe(4)
    expect(s.company.regionsLostThisTurn).toBe(1)
    // Imperial Ambitions: Elephant to the successful capital's region
    expect(s.elephant.region).toBe('maratha')
    expect(inv(s)).toEqual([])
    const order = [/Commander of bengal/, /Officer rout/, /REGION LOSS/].map((re) => logIdx(g, re))
    expect(order[0]).toBeGreaterThan(-1)
    expect(logIdx(g, /Commander of bengal/)).toBeLessThan(logIdx(g, /Officer rout/))
    expect(logIdx(g, /Officer rout/)).toBeLessThan(logIdx(g, /Standing 5/))
  })
  it('EC-29 strength is exactly 8: an Army of 7 loses, an Army of exactly 8 holds (all pieces), a larger Army lets the Commander choose', () => {
    const b = example({ dice: [1, 1] })
    b.s.armies.bengal.pieces.push({ kind: 'regiment', exhausted: false }) // 7 < 8
    run(b.g)
    expect(b.s.regions.bengal.controlled).toBe(false)
    const a = example({ dice: [] })
    a.s.armies.bengal.pieces.push({ kind: 'regiment', exhausted: false }, { kind: 'regiment', exhausted: false }) // 8 >= 8
    run(a.g)
    expect(a.s.regions.bengal.controlled).toBe(true)
    expect(a.s.armies.bengal.pieces.every((p) => p.exhausted)).toBe(true)
    expect(a.s.players[1]!.trophies).toBe(4)
    const c = example({ dice: [] })
    c.s.armies.bengal.pieces.push({ kind: 'regiment', exhausted: false }, { kind: 'regiment', exhausted: false }, { kind: 'regiment', exhausted: false })
    run(c.g)
    expect(c.s.pending?.kind).toBe('events_defend')
    expect(c.s.pending!.player).toBe(1)
    for (const o of legalActions(c.s)) {
      const r = apply(c.s, o).state
      expect(r.regions.bengal.controlled).toBe(true)
      expect(r.regions.bengal.unrest).toBe(0)
    }
  })
  it('EC-30 Region Loss is followed by further attacks on other Company regions with unrest (example note)', () => {
    const { s, g } = example({ dice: [1, 2] })
    controlRegion(s, 'madras', 'madras')
    s.regions.madras.unrest = 1
    s.armies.madras = { commander: 2, pieces: [{ kind: 'regiment', exhausted: false }, { kind: 'regiment', exhausted: false }] }
    run(g)
    expect(logText(g)).toMatch(/Further Rebellions: Madras/)
    // Madras rebellion strength 1 vs ready regiments: one exhausted or chosen
    expect(s.regions.madras.unrest).toBe(0)
  })
})

describe('Region Loss steps (EC-31..EC-44)', () => {
  const lose = (mut: (s: GameState) => void, dice: number[] = [1, 1, 1, 1, 1, 1], extra: Partial<Opts> = {}) => {
    const t = example({ dice, ...extra })
    mut(t.s)
    run(t.g)
    return t
  }
  it('EC-31 Tarnish: Commander loses half (rounded up) of the trophies of their family: 0,1,2,3,4,5 -> 0,1,1,2,2,3', () => {
    const expectLost = [0, 1, 1, 2, 2, 3]
    expectLost.forEach((lost, n) => {
      const { s } = lose((s) => (s.players[1]!.trophies = n))
      expect(s.players[1]!.trophies, `${n} trophies`).toBe(n - lost)
    })
  })
  it('EC-32 only the Commander of THAT Army is tarnished; other families keep their trophies', () => {
    const { s } = lose((s) => {
      s.players[0]!.trophies = 4
      s.players[2]!.trophies = 4
    })
    expect(s.players[0]!.trophies).toBe(4)
    expect(s.players[2]!.trophies).toBe(4)
  })
  it('EC-33 the Commander piece is returned to its supply (commander slot empty, supply +1)', () => {
    const t = example({ dice: [1, 1] })
    const before = supply(t.s, 1)
    run(t.g)
    expect(t.s.armies.bengal.commander).toBeNull()
    expect(supply(t.s, 1)).toBe(before + 1)
  })
  it('EC-34 vacant Commander: no trophies lost, no crash', () => {
    const { s } = lose((s) => {
      s.armies.bengal.commander = null
      s.players[1]!.trophies = 3
    })
    expect(s.players[1]!.trophies).toBe(3)
    expect(s.regions.bengal.controlled).toBe(false)
  })
  it('EC-35 Officer Rout: a die per officer (ready or exhausted, any family), removed only on a 6; regiments/alliances do not roll', () => {
    const { s, calls } = (() => {
      const t = example({ dice: [6, 5, 6, 1] })
      t.s.armies.bengal.pieces.push({ kind: 'officer', owner: 0, exhausted: true }, { kind: 'officer', owner: 3, exhausted: false })
      run(t.g)
      return t
    })()
    expect(calls.n).toBe(4) // 4 officers, nothing else rolled
    const left = s.armies.bengal.pieces.filter((p) => p.kind === 'officer').map((p) => (p as { owner: number }).owner)
    expect(left).toEqual([2, 3]) // owners 1 (6) and 0 (6) removed; 2 (5) and 3 (1) stay
    expect(s.armies.bengal.pieces.filter((p) => p.kind !== 'officer')).toHaveLength(3)
  })
  it('EC-36 Governor Elimination: office goes back to the unused offices (not in play), holder returns to supply, fatigue cleared', () => {
    const t = example({ dice: [1, 1] })
    const before = supply(t.s, 3)
    run(t.g)
    expect(t.s.offices.governor_bengal).toMatchObject({ inPlay: false, holder: null, fatigue: 0 })
    expect(supply(t.s, 3)).toBe(before + 1)
  })
  it('EC-37 a region without a Governor (Governor General in play): nothing to eliminate, no crash', () => {
    const t = example({ dice: [1, 1] })
    t.s.offices.governor_bengal.inPlay = false
    t.s.offices.governor_bengal.holder = null
    t.s.offices.governor_general.inPlay = true
    run(t.g)
    expect(t.s.regions.bengal.controlled).toBe(false)
  })
  it('EC-38 Restore Local Authority: unrest, partly built Company ship and Governor overlay removed; dome with ONE tower level', () => {
    const { s } = lose(() => {})
    expect(s.regions.bengal).toMatchObject({ unrest: 0, buildingShip: false, controlled: false, tower: 1 })
  })
  it('EC-39 control token goes back to the region loot side DOWN and is no longer associated with the Presidency', () => {
    const { s } = lose(() => {})
    expect(s.regions.bengal.loot).toBe('spent')
    expect(s.regions.bengal.presidency).toBeNull()
  })
  it('EC-40 Invasion Crisis: the appropriate flag is placed (dominated by the invader; new empire born if needed)', () => {
    const { s } = lose(() => {})
    expect(s.regions.bengal.flag).toMatchObject({ kind: 'dominated', capital: 'maratha' })
    expect(s.regions.maratha.flag).toMatchObject({ kind: 'capital' })
    expect(s.regions.bengal.flag!.color).toBe((s.regions.maratha.flag as { color: number }).color)
  })
  it('EC-41 Invasion Crisis: every open order in the region is closed (writers lost, filled tokens flipped)', () => {
    const t = example({ dice: [1, 1] })
    t.s.orders.bengal_1!.writer = { player: 2, presidency: 'bengal' }
    t.s.orders.bengal_2!.filled = true
    const sup = supply(t.s, 2)
    run(t.g)
    expect(t.s.orders.bengal_1).toEqual({ closed: true, filled: false, writer: null })
    expect(t.s.orders.bengal_2).toEqual({ closed: true, filled: false, writer: null })
    expect(supply(t.s, 2)).toBe(sup + 1)
  })
  it('EC-42 Invasion Crisis: if all orders in the region are already closed a Cascade is resolved', () => {
    const { s, g } = lose((s) => closeIds(s, allOf('bengal')))
    expect(logText(g)).toMatch(/Cascade from bengal/)
    // connected: maratha_1, maratha_3 (bengal_1 links), bengal_2 has no external links
    expect(s.orders.maratha_1!.closed).toBe(true)
    expect(s.orders.maratha_3!.closed).toBe(true)
    expect(s.orders.maratha_2!.closed).toBe(false)
  })
  it('EC-43 Rebellion loss (Leader): orders in the region are closed by default; no flag, no Imperial Ambitions', () => {
    const t = setup({ scenario: '1758', face: 4, events: 1, stack: ['bombay_leader', 'bengal_leader', 'delhi_crisis'], dice: [1, 1, 1] })
    controlRegion(t.s, 'bengal', 'bengal')
    t.s.regions.bengal.unrest = 4
    t.s.armies.bengal = { commander: 1, pieces: [{ kind: 'regiment', exhausted: false }] }
    t.s.elephant = { region: 'delhi', facing: 'maratha' }
    run(t.g)
    // Leader +2, Bengal (top of stack picture) unrest 4: 6 > 1
    expect(t.s.regions.bengal.controlled).toBe(false)
    expect(t.s.regions.bengal.flag).toBeNull()
    expect(t.s.orders.bengal_1!.closed && t.s.orders.bengal_2!.closed).toBe(true)
  })
  it('EC-44 Company Humiliation: lower Standing by the number of regions lost this turn (1st: 1, 2nd: 2 more, 3rd: 3 more)', () => {
    const { s, g } = example({ dice: [1, 1] })
    run(g)
    expect(s.company.standing).toBe(4)
    for (const [r, drop] of [['madras', 2], ['bombay', 3]] as const) {
      controlRegion(s, r, r)
      s.armies[r] = { commander: null, pieces: [] }
      const before = s.company.standing
      loseRegionVia(g, r)
      expect(s.company.standing, r).toBe(Math.max(0, before - drop))
    }
  })
})
import { loseRegion } from '../../src/phases/contracts.js'
function loseRegionVia(g: Game, r: RegionId) {
  loseRegion(g, r, { invasionCrisis: false })
}

describe('Region Loss: Company failure (EC-45)', () => {
  it('EC-45 failure ends the game, but the rest of the Events phase is finished and then Final Scoring is resolved', () => {
    const t = example({ events: 2, dice: [1, 1], stack: ['maratha_crisis', 'punjab_turmoil', 'delhi_turmoil', 'bombay_turmoil'] })
    t.s.company.standing = 1
    run(t.g)
    expect(t.s.companyFailed).toBe(true)
    expect(t.s.events.discard).toHaveLength(2) // both events were resolved
    // flow.ts sends a failed Company to final scoring after the Events phase
    expect(t.s.ext.next).toBe('final')
  })
})

// ═════════════════════════════ ELEPHANT'S MARCH ═════════════════════════════
describe("Elephant's March placement (EC-46..EC-56)", () => {
  const E = (region: RegionId, shape: 'circle' | 'triangle' | 'square' | null, pre: (s: GameState) => void = () => {}) => {
    const t = setup({ scenario: '1710', stack: ['punjab_crisis'] })
    pre(t.s)
    placeElephant(t.g, region, shape)
    return t.s.elephant
  }
  it('EC-46 Company-controlled region: Elephant in the CENTER of the region', () => {
    expect(E('bengal', 'circle', (s) => controlRegion(s, 'bengal', 'bengal'))).toEqual({ region: 'bengal', facing: null })
  })
  it('EC-47 dominated region: border facing its current sovereign (looming Rebellion), regardless of tile shape', () => {
    for (const shape of ['circle', 'triangle', 'square'] as const) {
      const el = E('punjab', shape, (s) => {
        s.regions.delhi.flag = { kind: 'capital', color: 0 }
        s.regions.punjab.flag = { kind: 'dominated', capital: 'delhi', color: 0 }
      })
      expect(el).toEqual({ region: 'punjab', facing: 'delhi' })
    }
  })
  it('EC-48 sovereign: border of the tile shape, facing the region across it (rules p30 example: Mysore, circle -> Bombay)', () => {
    expect(E('mysore', 'circle')).toEqual({ region: 'mysore', facing: 'bombay' })
    expect(E('mysore', 'triangle')).toEqual({ region: 'mysore', facing: 'hyderabad' })
    expect(E('mysore', 'square')).toEqual({ region: 'mysore', facing: 'madras' })
  })
  it('EC-49 every region has exactly one border per shape and the Elephant faces a neighbour for each', () => {
    for (const r of REGIONS) {
      for (const shape of ['circle', 'triangle', 'square'] as const) {
        const el = E(r, shape)
        expect(el.region).toBe(r)
        expect(REGION_DEFS[r].neighborsClockwise).toContain(el.facing)
        expect(el.facing).toBe(REGION_DEFS[r].borderByShape[shape])
      }
    }
  })
  it('EC-50 a region that is the head of an empire (capital) is sovereign: uses the shape border', () => {
    const el = E('mysore', 'circle', (s) => {
      s.regions.mysore.flag = { kind: 'capital', color: 1 }
      s.regions.madras.flag = { kind: 'dominated', capital: 'mysore', color: 1 }
    })
    expect(el).toEqual({ region: 'mysore', facing: 'bombay' })
  })
  it('EC-51 facing a region already dominated by the acting region: first clockwise region from that border where this is not true', () => {
    const dom = (cap: RegionId, ...ds: RegionId[]) => (s: GameState) => {
      s.regions[cap].flag = { kind: 'capital', color: 0 }
      for (const d of ds) s.regions[d].flag = { kind: 'dominated', capital: cap, color: 0 }
    }
    // Mysore clockwise: hyderabad, madras, bombay. circle = bombay (dominated) -> wraps to hyderabad
    expect(E('mysore', 'circle', dom('mysore', 'bombay'))).toEqual({ region: 'mysore', facing: 'hyderabad' })
    // bombay + hyderabad dominated -> madras
    expect(E('mysore', 'circle', dom('mysore', 'bombay', 'hyderabad'))).toEqual({ region: 'mysore', facing: 'madras' })
    // triangle = hyderabad dominated -> madras (next clockwise)
    expect(E('mysore', 'triangle', dom('mysore', 'hyderabad'))).toEqual({ region: 'mysore', facing: 'madras' })
    // square = madras dominated -> bombay (next clockwise after madras)
    expect(E('mysore', 'square', dom('mysore', 'madras'))).toEqual({ region: 'mysore', facing: 'bombay' })
  })
  it('EC-52 only regions dominated by the ACTING region are skipped (another empire\'s regions and Company regions are valid targets)', () => {
    expect(
      E('mysore', 'circle', (s) => {
        s.regions.delhi.flag = { kind: 'capital', color: 0 }
        s.regions.bombay.flag = { kind: 'dominated', capital: 'delhi', color: 0 }
      }),
    ).toEqual({ region: 'mysore', facing: 'bombay' })
    expect(E('mysore', 'circle', (s) => controlRegion(s, 'bombay', 'bombay'))).toEqual({ region: 'mysore', facing: 'bombay' })
  })
  it('EC-53 Fully-formed empire: all neighbours dominated -> Elephant on the shape border, pointing at the empire capital', () => {
    const dom = (s: GameState) => {
      s.regions.madras.flag = { kind: 'capital', color: 0 }
      s.regions.hyderabad.flag = { kind: 'dominated', capital: 'madras', color: 0 }
      s.regions.mysore.flag = { kind: 'dominated', capital: 'madras', color: 0 }
    }
    expect(E('madras', 'circle', dom)).toEqual({ region: 'hyderabad', facing: 'madras' })
    expect(E('madras', 'triangle', dom)).toEqual({ region: 'mysore', facing: 'madras' })
    expect(E('madras', 'square', dom)).toEqual({ region: 'mysore', facing: 'madras' })
  })
})

describe("Elephant's March flow (EC-57..EC-62)", () => {
  /** A harmless Crisis: Punjab (tower 0) 'attacks' strong Delhi and fails, so no Imperial Ambitions. */
  const harmless = (s: GameState) => {
    s.regions.punjab.tower = 0
    s.regions.delhi.tower = 5
    s.elephant = { region: 'punjab', facing: 'delhi' }
  }
  it('EC-57 worked example p30: after a Crisis the Elephant goes to the top-of-stack region (Mysore); sovereign -> circle border into Bombay', () => {
    const { s, g } = setup({ scenario: '1710', face: 4, events: 1, stack: ['maratha_crisis', 'mysore_peace', 'delhi_turmoil'] })
    harmless(s)
    run(g)
    expect(s.elephant).toEqual({ region: 'mysore', facing: 'bombay' })
    expect(logText(g)).toMatch(/The Elephant marches to Mysore/)
  })
  it('EC-58 the shape used is that of the tile just resolved (square tile: Mysore faces Madras)', () => {
    const { s, g } = setup({ scenario: '1710', face: 4, events: 1, stack: ['mysore_crisis', 'mysore_peace', 'delhi_turmoil'] })
    harmless(s)
    s.regions.delhi.tower = 9
    run(g)
    expect(s.elephant).toEqual({ region: 'mysore', facing: 'madras' })
  })
  it('EC-59 the March goes to the region on top of the stack REGARDLESS of where the Crisis took place', () => {
    for (const top of ['punjab_turmoil', 'madras_peace', 'bombay_turmoil'] as const) {
      const { s, g } = setup({ scenario: '1710', face: 4, events: 1, stack: ['delhi_crisis', top, 'delhi_turmoil'] })
      harmless(s)
      run(g)
      expect(s.elephant.region).toBe(REGION_DEFS[top.split('_')[0] as RegionId].id)
    }
  })
  it('EC-60 Imperial Ambitions: after a successful Invasion Crisis the Elephant goes to the successful capital, not the top of the stack', () => {
    const { s, g } = setup({ scenario: '1710', face: 4, events: 1, stack: ['bombay_crisis', 'madras_peace', 'delhi_turmoil'] })
    s.regions.mysore.tower = 2
    s.regions.hyderabad.tower = 0 // defender weaker: 2+1 vs 0
    s.elephant = { region: 'mysore', facing: 'hyderabad' }
    run(g)
    expect(s.regions.mysore.flag).toMatchObject({ kind: 'capital' })
    expect(s.regions.hyderabad.flag).toMatchObject({ kind: 'dominated', capital: 'mysore' })
    // not Madras (top of stack): the capital Mysore; square -> madras
    expect(s.elephant).toEqual({ region: 'mysore', facing: 'madras' })
    expect(logText(g)).toMatch(/Imperial Ambitions/)
  })
  it('EC-61 Imperial Ambitions placement: neighbours already dominated by the new capital are skipped (circle -> Bombay dominated -> Hyderabad)', () => {
    const { s, g } = setup({ scenario: '1710', face: 4, events: 1, stack: ['punjab_crisis', 'madras_peace', 'delhi_turmoil'] })
    s.regions.mysore.tower = 3
    s.regions.bombay.tower = 0
    s.elephant = { region: 'mysore', facing: 'bombay' }
    run(g)
    // punjab_crisis: -1 modifier, circle shape: 3-1=2 > 0, success
    expect(s.regions.bombay.flag).toMatchObject({ kind: 'dominated', capital: 'mysore' })
    expect(s.elephant).toEqual({ region: 'mysore', facing: 'hyderabad' })
  })
  it('EC-62 a FAILED Invasion Crisis gives no Imperial Ambitions (Elephant follows the top of the stack)', () => {
    const { s, g } = setup({ scenario: '1710', face: 4, events: 1, stack: ['bombay_crisis', 'madras_peace', 'delhi_turmoil'] })
    s.regions.mysore.tower = 1
    s.regions.hyderabad.tower = 5
    s.elephant = { region: 'mysore', facing: 'hyderabad' }
    run(g)
    expect(s.regions.mysore.flag).toBeNull()
    expect(s.elephant.region).toBe('madras')
  })
})

describe('Region Loss counter (EC-63)', () => {
  it('EC-63 "regions lost this turn" restarts with the next game turn', async () => {
    const { finishPhase } = await import('../../src/phases/flow.js')
    const { s, g } = setup({ stack: [] })
    s.phase = 'upkeep'
    s.turn = 1
    s.company.regionsLostThisTurn = 2
    finishPhase(g)
    expect(s.company.regionsLostThisTurn).toBe(0)
  })
})
