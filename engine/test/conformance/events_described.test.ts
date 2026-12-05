// Sentence-level conformance audit: "Events Described" (rules p31-33, Player Aid p2). Checklist ids (D1, TU1, ...) refer to
// engine/NOTES/conformance_events_described.md. Every test constructs a state at the start of the Events phase and drives the real engine.
import { describe, expect, it } from 'vitest'
import { apply, legalActions, newGame, run } from '../../src/engine.js'
import { Game } from '../../src/game.js'
import { rollDie } from '../../src/rng.js'
import { EVENT_TILES, ORDER_IDS } from '../../src/data/index.js'
import type { Action, GameState, Presidency, RegionId } from '../../src/types.js'
import { REGIONS } from '../../src/types.js'

// ───────────────────────────── helpers ─────────────────────────────
/** Find an rng state whose first d6 rolls are exactly `dice`. */
function rigRng(s: GameState, dice: number[]): void {
  for (let seed = 1; seed < 20_000_000; seed++) {
    const r = { s: seed }
    if (dice.every((d) => rollDie(r) === d)) {
      s.rng = { s: seed }
      return
    }
  }
  throw new Error('no seed found for ' + dice.join(','))
}

interface Opts {
  stack: string[]
  discard?: string[]
  dice?: number[]
  /** number of events this phase (forced); default 1 */
  events?: number
}
/** A game positioned at the start of the Events phase on a neutral board: every region sovereign (tower 1, no flags, no unrest), all orders open, empty Armies. */
function mk(o: Opts): GameState {
  const s = newGame({ scenario: '1758', players: 4, seed: 11 })
  s.pending = null
  s.phase = 'events'
  s.step = 'start'
  s.ctx = {}
  s.ext.events = { forcedFace: 4, forcedEvents: o.events ?? 1 } // face 4 = blank: no storms
  s.events.stack = [...o.stack]
  s.events.discard = [...(o.discard ?? [])]
  for (const r of REGIONS) s.regions[r] = { tower: 1, flag: null, unrest: 0, controlled: false, presidency: null, loot: s.regions[r].loot, buildingShip: false }
  for (const id of ORDER_IDS) s.orders[id] = { closed: false, filled: false, writer: null }
  for (const a of ['bombay', 'madras', 'bengal'] as Presidency[]) s.armies[a] = { commander: null, pieces: [] }
  s.ships = {}
  s.company.regionsLostThisTurn = 0
  s.company.standing = 5
  s.elephant = { region: 'punjab', facing: 'delhi' }
  if (o.dice) rigRng(s, o.dice)
  return s
}
const go = (s: GameState): GameState => {
  run(new Game(s))
  return s
}
const company = (s: GameState, r: RegionId, pres: Presidency, unrest = 0) => {
  const reg = s.regions[r]
  reg.controlled = true
  reg.presidency = pres
  reg.tower = 0
  reg.unrest = unrest
  reg.flag = null
}
const regs = (n: number) => Array.from({ length: n }, () => ({ kind: 'regiment' as const, exhausted: false }))
const exhaustedCount = (s: GameState, a: Presidency) => s.armies[a].pieces.filter((p) => p.exhausted).length
const cap = (c = 0) => ({ kind: 'capital' as const, color: c })
const dom = (capital: RegionId, c = 0) => ({ kind: 'dominated' as const, capital, color: c })
const FILL = ['punjab_turmoil', 'delhi_turmoil', 'bombay_turmoil', 'maratha_turmoil']
const closedOrders = (s: GameState) => ORDER_IDS.filter((id) => s.orders[id]!.closed)

// ───────────────────────────── D: event tile data (20 tiles vs the ganjifa tile images) ─────────────────────────────
describe('D: the 20 event tiles match the printed ganjifa tiles', () => {
  // [id, type, modifier, windfall, region on the face (painted side), shape on the back]
  const PRINTED: [string, string, number | null, number | null, string, string | null][] = [
    ['delhi_crisis', 'crisis', 0, null, 'delhi', 'triangle'],
    ['punjab_crisis', 'crisis', -1, null, 'punjab', 'circle'],
    ['maratha_crisis', 'crisis', 3, null, 'maratha', 'circle'],
    ['bombay_crisis', 'crisis', 1, null, 'bombay', 'square'],
    ['bengal_crisis', 'crisis', 1, null, 'bengal', 'triangle'],
    ['mysore_crisis', 'crisis', 2, null, 'mysore', 'square'],
    ['hyderabad_windfall', 'windfall', null, 1, 'hyderabad', null],
    ['madras_windfall', 'windfall', null, 1, 'madras', null],
    ['delhi_turmoil', 'turmoil', null, null, 'delhi', null],
    ['punjab_turmoil', 'turmoil', null, null, 'punjab', null],
    ['maratha_turmoil', 'turmoil', null, null, 'maratha', null],
    ['bombay_turmoil', 'turmoil', null, null, 'bombay', null],
    ['hyderabad_leader', 'leader', 4, null, 'hyderabad', 'triangle'],
    ['bengal_leader', 'leader', 2, null, 'bengal', 'triangle'],
    ['punjab_leader', 'leader', 3, null, 'punjab', 'circle'],
    ['bombay_leader', 'leader', 2, null, 'bombay', 'square'],
    ['mysore_peace', 'peace', null, null, 'mysore', 'square'],
    ['madras_peace', 'peace', null, null, 'madras', 'triangle'],
    ['madras_shuffle', 'shuffle', null, null, 'madras', 'circle'],
    ['maratha_foreign_invasion', 'foreign_invasion', null, null, 'maratha', null],
  ]
  it('D1: exactly 20 tiles with the printed type / modifier / windfall value / region / shape', () => {
    expect(Object.keys(EVENT_TILES).sort()).toEqual(PRINTED.map((p) => p[0]).sort())
    for (const [id, type, modifier, windfall, region, shape] of PRINTED) {
      const t = EVENT_TILES[id]!
      expect({ id, type: t.type, modifier: t.modifier, windfall: t.windfall, region: t.region, shape: t.shape }).toEqual({ id, type, modifier, windfall, region, shape })
    }
  })
  it('D2: composition 6 Crisis, 4 Turmoil, 4 Leader, 2 Windfall, 2 Peace, 1 Shuffle, 1 Foreign Invasion', () => {
    const n: Record<string, number> = {}
    for (const t of Object.values(EVENT_TILES)) n[t.type] = (n[t.type] ?? 0) + 1
    expect(n).toEqual({ crisis: 6, turmoil: 4, leader: 4, windfall: 2, peace: 2, shuffle: 1, foreign_invasion: 1 })
  })
  it('D3: the newly set up game has all 20 tiles in the draw stack (discards empty)', () => {
    const s = newGame({ scenario: '1758', players: 4, seed: 3 })
    expect([...s.events.stack, ...s.events.discard].sort()).toEqual(Object.keys(EVENT_TILES).sort())
  })
})

// ───────────────────────────── TU: Turmoil ─────────────────────────────
describe('TU: Turmoil (p31)', () => {
  it('TU1: closes the northernmost open order in the region pictured on the top of the draw stack (new top after the flip)', () => {
    const s = go(mk({ stack: ['punjab_turmoil', 'maratha_crisis', 'delhi_crisis'] }))
    expect(closedOrders(s)).toEqual(['maratha_1'])
    expect(s.events.discard).toEqual(['punjab_turmoil'])
  })
  it('TU2: skips orders that are already closed (northernmost OPEN order)', () => {
    const s0 = mk({ stack: ['punjab_turmoil', 'maratha_crisis', 'delhi_crisis'] })
    s0.orders.maratha_1!.closed = true
    const s = go(s0)
    expect(closedOrders(s)).toEqual(['maratha_1', 'maratha_2'])
  })
  it('TU3: any writer on the order is returned to that player\'s supply (and the filled token flips)', () => {
    const s0 = mk({ stack: ['punjab_turmoil', 'maratha_crisis', 'delhi_crisis'] })
    s0.orders.maratha_1!.writer = { player: 2, presidency: 'bengal' }
    const s = go(s0)
    expect(s.orders.maratha_1).toEqual({ closed: true, filled: false, writer: null })
    const s1 = mk({ stack: ['punjab_turmoil', 'maratha_crisis', 'delhi_crisis'] })
    s1.orders.maratha_1!.filled = true
    expect(go(s1).orders.maratha_1).toEqual({ closed: true, filled: false, writer: null })
  })
  it('TU4: all orders in the region already closed => Cascade closes every open order connected to that region\'s orders', () => {
    const s0 = mk({ stack: ['punjab_turmoil', 'maratha_crisis', 'delhi_crisis'] })
    for (const id of ['maratha_1', 'maratha_2', 'maratha_3']) s0.orders[id]!.closed = true
    const s = go(s0)
    // connected to maratha orders: delhi_2, bengal_1, bombay_2, hyderabad_1
    expect(closedOrders(s).sort()).toEqual(['bengal_1', 'bombay_2', 'delhi_2', 'hyderabad_1', 'maratha_1', 'maratha_2', 'maratha_3'])
  })
  it('TU5: Cascade: a connected order that is already closed closes the northernmost open order of its region instead', () => {
    const s0 = mk({ stack: ['punjab_turmoil', 'maratha_crisis', 'delhi_crisis'] })
    for (const id of ['maratha_1', 'maratha_2', 'maratha_3', 'bombay_2']) s0.orders[id]!.closed = true
    const s = go(s0)
    expect(s.orders.bombay_1!.closed).toBe(true) // northernmost open in Bombay
    expect(s.orders.bombay_3!.closed).toBe(false)
  })
  it('TU6: Cascade: a region whose orders are all closed triggers an additional Cascade, but each region cascades only once per tile', () => {
    const s0 = mk({ stack: ['punjab_turmoil', 'maratha_crisis', 'delhi_crisis'] })
    for (const id of ['maratha_1', 'maratha_2', 'maratha_3', 'hyderabad_1']) s0.orders[id]!.closed = true
    const s = go(s0)
    // Maratha cascades (links to hyderabad_1 which is closed and is Hyderabad's only order -> Hyderabad cascades:
    // mysore_2 and madras_1 close; maratha_3 is closed and Maratha already cascaded -> nothing more)
    expect(closedOrders(s).sort()).toEqual(['bengal_1', 'bombay_2', 'delhi_2', 'hyderabad_1', 'madras_1', 'maratha_1', 'maratha_2', 'maratha_3', 'mysore_2'])
  })
})

// ───────────────────────────── WF: Windfall ─────────────────────────────
describe('WF: Windfall (p31)', () => {
  it('WF1: £1 per writer on an order in the region on top of the stack and in every adjacent region; nobody else gains', () => {
    const s0 = mk({ stack: ['madras_windfall', 'mysore_crisis', 'delhi_crisis'] }) // location Mysore; adjacent Hyderabad, Madras, Bombay
    s0.orders.mysore_1!.writer = { player: 0, presidency: 'madras' }
    s0.orders.mysore_2!.writer = { player: 0, presidency: 'madras' }
    s0.orders.madras_1!.writer = { player: 1, presidency: 'madras' }
    s0.orders.bombay_3!.writer = { player: 1, presidency: 'bombay' }
    s0.orders.hyderabad_1!.writer = { player: 3, presidency: 'madras' }
    s0.orders.delhi_1!.writer = { player: 2, presidency: 'bengal' } // Delhi does not border Mysore
    s0.orders.maratha_1!.writer = { player: 2, presidency: 'bengal' } // Maratha does not border Mysore
    const cash = s0.players.map((p) => p.cash)
    const s = go(s0)
    expect(s.players.map((p, i) => p.cash - cash[i]!)).toEqual([2, 2, 0, 1])
    // writers stay where they are
    expect(s.orders.mysore_1!.writer).not.toBeNull()
  })
  it('WF2: the other windfall tile also pays £1; closed orders hold no writer so pay nothing', () => {
    const s0 = mk({ stack: ['hyderabad_windfall', 'punjab_crisis', 'delhi_crisis'] }) // location Punjab; adjacent Delhi, Bombay
    s0.orders.punjab_1!.writer = { player: 2, presidency: 'bombay' }
    s0.orders.delhi_3!.writer = { player: 2, presidency: 'bombay' }
    s0.orders.bombay_1!.writer = { player: 0, presidency: 'bombay' }
    s0.orders.bengal_1!.writer = { player: 1, presidency: 'bengal' } // not adjacent
    const cash = s0.players.map((p) => p.cash)
    const s = go(s0)
    expect(s.players.map((p, i) => p.cash - cash[i]!)).toEqual([1, 0, 2, 0])
  })
  it('WF3: the location is the top of the stack, not the Elephant', () => {
    const s0 = mk({ stack: ['madras_windfall', 'bengal_crisis', 'delhi_crisis'] }) // Bengal; adjacent Maratha, Delhi
    s0.elephant = { region: 'mysore', facing: 'madras' }
    s0.orders.mysore_1!.writer = { player: 0, presidency: 'madras' }
    s0.orders.bengal_2!.writer = { player: 1, presidency: 'bengal' }
    const cash = s0.players.map((p) => p.cash)
    const s = go(s0)
    expect(s.players.map((p, i) => p.cash - cash[i]!)).toEqual([0, 1, 0, 0])
  })
})

// ───────────────────────────── SH: Shuffle ─────────────────────────────
describe('SH: Shuffle (p31)', () => {
  it('SH1: first the Elephant\'s March (top of the remaining draw stack, shape of the Shuffle tile), then the tile is shuffled in, then the discards go on top', () => {
    const s = go(mk({ stack: ['madras_shuffle', 'mysore_crisis', 'delhi_turmoil'], discard: ['punjab_turmoil', 'bombay_turmoil'] }))
    // March: Mysore, sovereign, circle (Shuffle tile) => faces Bombay
    expect(s.elephant).toEqual({ region: 'mysore', facing: 'bombay' })
    expect(s.events.stack).toHaveLength(5)
    expect(s.events.stack.slice(0, 2).sort()).toEqual(['bombay_turmoil', 'punjab_turmoil'])
    expect(s.events.stack.slice(2).sort()).toEqual(['delhi_turmoil', 'madras_shuffle', 'mysore_crisis'])
    expect(s.events.discard).toEqual([]) // the Shuffle tile itself is not discarded: it is in the stack
  })
  it('SH2: the discards sit on top of the draw stack facedown, so the next event location comes from a discard', () => {
    // two events: Shuffle then another flip taken from the (new) top = one of the discards
    const s = go(mk({ events: 2, stack: ['madras_shuffle', 'mysore_crisis', 'delhi_turmoil'], discard: ['punjab_turmoil', 'bombay_turmoil'] }))
    expect(['punjab_turmoil', 'bombay_turmoil']).toContain(s.events.discard[0])
    expect(s.events.stack).toHaveLength(4)
  })
  it('SH3: draw stack empty after flipping Shuffle: the discards go on top and the Elephant\'s March is performed LAST', () => {
    const s = go(mk({ stack: ['madras_shuffle'], discard: ['punjab_turmoil', 'bombay_turmoil', 'delhi_turmoil'] }))
    expect(s.events.stack).toHaveLength(4)
    expect(s.events.stack[3]).toBe('madras_shuffle')
    expect(s.events.stack.slice(0, 3).sort()).toEqual(['bombay_turmoil', 'delhi_turmoil', 'punjab_turmoil'])
    expect(s.elephant.region).toBe(EVENT_TILES[s.events.stack[0]!]!.region) // March used the NEW top (a discard)
  })
})

// ───────────────────────────── LE: Leader ─────────────────────────────
describe('LE: Leader (p31)', () => {
  it('LE1: region on top of the stack is sovereign (dome, no flag): add a tower level', () => {
    const s = go(mk({ stack: ['punjab_leader', 'bombay_crisis', 'delhi_crisis'] })) // Bombay
    expect(s.regions.bombay.tower).toBe(2)
    expect(s.regions.punjab.tower).toBe(1)
  })
  it('LE2: a capital (empire flag) is sovereign: add a tower level', () => {
    const s0 = mk({ stack: ['punjab_leader', 'bombay_crisis', 'delhi_crisis'] })
    s0.regions.bombay.flag = cap()
    s0.regions.maratha.flag = dom('bombay')
    const s = go(s0)
    expect(s.regions.bombay.tower).toBe(2)
    expect(s.regions.maratha.tower).toBe(1)
  })
  it('LE3: dominated region => Rebellion in the pictured region, strength tower + modifier vs the capital only (other members have no impact); success makes it sovereign and closes its open orders', () => {
    const s0 = mk({ stack: ['hyderabad_leader', 'punjab_turmoil', 'delhi_crisis'] }) // +4, location Punjab
    s0.regions.delhi.flag = cap()
    s0.regions.delhi.tower = 3
    s0.regions.punjab.flag = dom('delhi')
    s0.regions.punjab.tower = 0
    s0.regions.bombay.flag = dom('delhi')
    s0.regions.bombay.tower = 5 // other member: irrelevant
    const s = go(s0)
    expect(s.regions.punjab.flag).toBeNull() // 0 + 4 > 3
    expect(s.regions.delhi.flag).toEqual(cap()) // still has Bombay
    expect(s.orders.punjab_1!.closed).toBe(true)
    expect(s.regions.delhi.tower).toBe(3)
  })
  it('LE4: Rebellion needs strictly more than the capital: a tie fails and the capital loses one tower level', () => {
    const s0 = mk({ stack: ['punjab_leader', 'punjab_turmoil', 'delhi_crisis'] }) // +3, location Punjab
    s0.regions.delhi.flag = cap()
    s0.regions.delhi.tower = 3
    s0.regions.punjab.flag = dom('delhi')
    s0.regions.punjab.tower = 0
    const s = go(s0)
    expect(s.regions.punjab.flag).toEqual(dom('delhi'))
    expect(s.regions.delhi.tower).toBe(2)
    expect(s.orders.punjab_1!.closed).toBe(false)
  })
  it('LE5: the Leader event does not move the Elephant unless it was fully within a Company region that was lost', () => {
    const s0 = mk({ stack: ['punjab_leader', 'punjab_turmoil', 'delhi_crisis'] })
    s0.regions.delhi.flag = cap()
    s0.regions.punjab.flag = dom('delhi')
    s0.regions.punjab.tower = 0
    s0.elephant = { region: 'mysore', facing: 'madras' }
    expect(go(s0).elephant).toEqual({ region: 'mysore', facing: 'madras' })
  })
  it('LE6: Company-controlled region on top of the stack: Rebellion (Attack on the Company) with strength modifier + unrest; held => unrest removed, Commander takes a trophy', () => {
    const s0 = mk({ stack: ['bengal_leader', 'bengal_crisis', 'delhi_crisis'] }) // +2, location Bengal
    company(s0, 'bengal', 'bengal', 1)
    s0.armies.bengal = { commander: 1, pieces: regs(5) }
    s0.elephant = { region: 'mysore', facing: 'madras' }
    const t = s0.players[1]!.trophies
    const s = go(s0)
    expect(s.regions.bengal.controlled).toBe(true)
    expect(exhaustedCount(s, 'bengal')).toBe(3) // 2 + 1 unrest
    expect(s.regions.bengal.unrest).toBe(0)
    expect(s.players[1]!.trophies).toBe(t + 1)
    expect(s.elephant).toEqual({ region: 'mysore', facing: 'madras' })
  })
  it('LE7: Elephant Redirect: Elephant fully within the Company region that successfully rebelled => Elephant\'s March (tile shape); otherwise no move', () => {
    const s0 = mk({ stack: ['bengal_leader', 'bengal_crisis', 'delhi_crisis'] }) // triangle
    company(s0, 'bengal', 'bengal', 2)
    s0.armies.bengal = { commander: 1, pieces: regs(2) } // strength 4 > 2: the Rebellion succeeds
    s0.elephant = { region: 'bengal', facing: null }
    const s = go(s0)
    expect(s.regions.bengal.controlled).toBe(false)
    // March goes to the top of the stack (Bengal, now sovereign) on the triangle border => Delhi
    expect(s.elephant).toEqual({ region: 'bengal', facing: 'delhi' })
    // not fully within: unchanged
    const t0 = mk({ stack: ['bengal_leader', 'bengal_crisis', 'delhi_crisis'] })
    company(t0, 'bengal', 'bengal', 2)
    t0.armies.bengal = { commander: 1, pieces: regs(2) }
    t0.elephant = { region: 'mysore', facing: 'hyderabad' }
    const t = go(t0)
    expect(t.regions.bengal.controlled).toBe(false)
    expect(t.elephant).toEqual({ region: 'mysore', facing: 'hyderabad' })
  })
})

// ───────────────────────────── PE: Peace ─────────────────────────────
describe('PE: Peace (p31)', () => {
  it('PE1: the printed Peace Example: border of Mysore and Madras; Madras order opens, Mysore 2 -> 3, Madras unrest/closed order untouched, March to Mysore pointing at Hyderabad (triangle)', () => {
    const s0 = mk({ stack: ['madras_peace', 'mysore_crisis', 'delhi_crisis'] }) // triangle Peace; Mysore is the new top
    company(s0, 'madras', 'madras', 1)
    s0.regions.mysore.tower = 2
    s0.orders.madras_1!.closed = true
    s0.orders.madras_2!.closed = true
    s0.orders.mysore_2!.closed = true
    s0.elephant = { region: 'mysore', facing: 'madras' }
    const s = go(s0)
    expect(s.orders.madras_2!.closed).toBe(false)
    expect(s.orders.madras_1!.closed).toBe(true) // the other order in Madras remains closed
    expect(s.orders.mysore_2!.closed).toBe(false) // the order on the other end of the connection opens too
    expect(s.regions.mysore.tower).toBe(3)
    expect(s.regions.madras.tower).toBe(0) // Company-controlled: no tower
    expect(s.regions.madras.unrest).toBe(1) // not fully within Madras
    expect(s.elephant).toEqual({ region: 'mysore', facing: 'hyderabad' })
  })
  it('PE2: only orders connected THROUGH the border the Elephant stands on are opened', () => {
    const s0 = mk({ stack: ['mysore_peace', 'punjab_turmoil', 'delhi_crisis'] })
    for (const id of ORDER_IDS) s0.orders[id]!.closed = true
    s0.elephant = { region: 'hyderabad', facing: 'mysore' } // link hyderabad_1 - mysore_2
    const s = go(s0)
    expect(ORDER_IDS.filter((id) => !s.orders[id]!.closed).sort()).toEqual(['hyderabad_1', 'mysore_2'])
  })
  it('PE3: one tower level to each of the two regions touching the Elephant that is not controlled by the Company; others untouched', () => {
    const s0 = mk({ stack: ['mysore_peace', 'punjab_turmoil', 'delhi_crisis'] })
    s0.elephant = { region: 'hyderabad', facing: 'mysore' }
    const s = go(s0)
    expect(s.regions.hyderabad.tower).toBe(2)
    expect(s.regions.mysore.tower).toBe(2)
    expect(s.regions.madras.tower).toBe(1)
    expect(s.regions.bombay.tower).toBe(1)
  })
  it('PE4: Peace occurs where the Elephant is, not where the top tile points; then the Elephant marches (top region, Peace tile shape)', () => {
    const s0 = mk({ stack: ['mysore_peace', 'punjab_turmoil', 'delhi_crisis'] }) // square
    s0.elephant = { region: 'hyderabad', facing: 'mysore' }
    const s = go(s0)
    expect(s.regions.punjab.tower).toBe(1)
    expect(s.elephant).toEqual({ region: 'punjab', facing: 'delhi' }) // square border of Punjab = Delhi
  })
  it('PE5: Elephant wholly within a (Company) region: open all orders there, remove unrest, no tower levels, then March', () => {
    const s0 = mk({ stack: ['madras_peace', 'maratha_crisis', 'delhi_crisis'] })
    company(s0, 'bengal', 'bengal', 2)
    for (const id of ['bengal_1', 'bengal_2']) s0.orders[id]!.closed = true
    s0.elephant = { region: 'bengal', facing: null }
    const s = go(s0)
    expect(s.orders.bengal_1!.closed || s.orders.bengal_2!.closed).toBe(false)
    expect(s.regions.bengal.unrest).toBe(0)
    expect(s.regions.bengal.tower).toBe(0)
    expect(s.regions.maratha.tower).toBe(1)
    expect(s.elephant.region).toBe('maratha')
  })
})

// ───────────────────────────── CR: Crisis ─────────────────────────────
describe('CR: Crisis, Invasion and Rebellion (p32)', () => {
  it('CR1: the printed worked example (Mysore invades Hyderabad)', () => {
    const s0 = mk({ stack: ['bombay_crisis', 'hyderabad_windfall', 'delhi_crisis'] }) // +1 square; normal March would go to Hyderabad
    for (const r of REGIONS) s0.regions[r].tower = 0
    s0.regions.mysore.tower = 2
    s0.regions.hyderabad.tower = 1
    s0.regions.madras.tower = 1
    s0.regions.hyderabad.flag = cap(0)
    s0.regions.madras.flag = dom('hyderabad', 0)
    s0.elephant = { region: 'mysore', facing: 'hyderabad' }
    const s = go(s0)
    expect(s.regions.mysore.flag).toMatchObject({ kind: 'capital' }) // new empire
    expect(s.regions.hyderabad.flag).toMatchObject({ kind: 'dominated', capital: 'mysore' })
    expect(s.regions.madras.flag).toBeNull() // all other regions of the old empire lose their flag
    expect(s.regions.mysore.tower).toBe(2) // no tower change on success
    // Imperial Ambitions: Mysore's square border => Madras
    expect(s.elephant).toEqual({ region: 'mysore', facing: 'madras' })
    expect(s.events.discard).toEqual(['bombay_crisis'])
  })
  it('CR2: attacker strength = its tower + modifier; ties favour the defender; failed Invasion removes one tower from the attacker; the Elephant then marches normally (top region, tile shape)', () => {
    const s0 = mk({ stack: ['bombay_crisis', 'punjab_turmoil', 'delhi_crisis'] }) // +1 square
    s0.regions.mysore.tower = 1
    s0.regions.hyderabad.tower = 2 // 1+1 = 2 vs 2: tie
    s0.elephant = { region: 'mysore', facing: 'hyderabad' }
    const s = go(s0)
    expect(s.regions.hyderabad.flag).toBeNull()
    expect(s.regions.mysore.flag).toBeNull()
    expect(s.regions.mysore.tower).toBe(0)
    expect(s.elephant).toEqual({ region: 'punjab', facing: 'delhi' }) // square border of Punjab
  })
  it('CR3: attacker strength includes the strength of the other regions in its empire; success expands the existing empire (no new flag colour)', () => {
    const s0 = mk({ stack: ['delhi_crisis', 'punjab_turmoil', 'delhi_crisis'] }) // +0
    s0.regions.mysore.flag = cap(1)
    s0.regions.mysore.tower = 1
    s0.regions.bombay.flag = dom('mysore', 1)
    s0.regions.bombay.tower = 1
    s0.regions.hyderabad.tower = 1
    s0.elephant = { region: 'mysore', facing: 'hyderabad' } // 1 + 1 + 0 = 2 > 1
    const s = go(s0)
    expect(s.regions.hyderabad.flag).toEqual(dom('mysore', 1))
    expect(s.regions.mysore.flag).toEqual(cap(1))
  })
  it('CR4: defender strength includes the other regions of ITS empire (tie fails)', () => {
    const s0 = mk({ stack: ['delhi_crisis', 'punjab_turmoil', 'delhi_crisis'] }) // +0
    s0.regions.mysore.flag = cap(1)
    s0.regions.mysore.tower = 1
    s0.regions.bombay.flag = dom('mysore', 1)
    s0.regions.bombay.tower = 1
    s0.regions.hyderabad.tower = 1
    s0.regions.maratha.flag = dom('hyderabad', 2)
    s0.regions.hyderabad.flag = cap(2)
    s0.regions.maratha.tower = 1 // defender 1 + 1 = 2 vs attacker 2: tie
    s0.elephant = { region: 'mysore', facing: 'hyderabad' }
    const s = go(s0)
    expect(s.regions.hyderabad.flag).toEqual(cap(2))
    expect(s.regions.mysore.tower).toBe(0) // attacker's own tower loses a level
    expect(s.regions.bombay.tower).toBe(1)
  })
  it('CR5: Shattered Empire only for a capital defender; a conquered non-capital member leaves its empire (flag replaced), the capital keeps the rest', () => {
    const s0 = mk({ stack: ['maratha_crisis', 'punjab_turmoil', 'delhi_crisis'] }) // +3
    for (const r of REGIONS) s0.regions[r].tower = 0
    s0.regions.punjab.tower = 1
    s0.regions.bengal.flag = cap(0)
    s0.regions.delhi.flag = dom('bengal', 0)
    s0.regions.maratha.flag = dom('bengal', 0)
    s0.regions.bengal.tower = 1
    s0.elephant = { region: 'punjab', facing: 'delhi' } // 1 + 3 = 4 > delhi's empire strength (bengal 1 + delhi 0 + maratha 0 = 1)
    const s = go(s0)
    expect(s.regions.delhi.flag).toMatchObject({ kind: 'dominated', capital: 'punjab' })
    expect(s.regions.punjab.flag).toMatchObject({ kind: 'capital' })
    expect(s.regions.bengal.flag).toEqual(cap(0)) // capital stays, Maratha still dominated by it
    expect(s.regions.maratha.flag).toEqual(dom('bengal', 0))
  })
  it('CR6: a capital that loses its last dominated region is no longer an empire (flag returned)', () => {
    const s0 = mk({ stack: ['maratha_crisis', 'punjab_turmoil', 'delhi_crisis'] })
    for (const r of REGIONS) s0.regions[r].tower = 0
    s0.regions.punjab.tower = 1
    s0.regions.bengal.flag = cap(0)
    s0.regions.delhi.flag = dom('bengal', 0)
    s0.elephant = { region: 'punjab', facing: 'delhi' }
    const s = go(s0)
    expect(s.regions.bengal.flag).toBeNull()
  })
  it('CR7: New Empire: no flag with a star left in the supply => no new empire, no flag on attacker or defender', () => {
    const s0 = mk({ stack: ['bombay_crisis', 'punjab_turmoil', 'delhi_crisis'] })
    s0.regions.punjab.flag = cap(0)
    s0.regions.delhi.flag = dom('punjab', 0)
    s0.regions.bombay.flag = cap(1)
    s0.regions.maratha.flag = dom('bombay', 1)
    s0.regions.bengal.flag = cap(2)
    s0.regions.hyderabad.flag = dom('bengal', 2)
    s0.regions.mysore.tower = 3
    s0.regions.madras.tower = 0
    s0.elephant = { region: 'mysore', facing: 'madras' }
    const s = go(s0)
    expect(s.regions.mysore.flag).toBeNull()
    expect(s.regions.madras.flag).toBeNull()
    expect(s.regions.madras.controlled).toBe(false)
  })
  it('CR8: Crisis location comes from the Elephant, not the pictured region: a dominated tail => Rebellion against its capital only', () => {
    const s0 = mk({ stack: ['maratha_crisis', 'bombay_turmoil', 'delhi_crisis'] }) // +3, top region Bombay
    s0.regions.delhi.flag = cap()
    s0.regions.delhi.tower = 2
    s0.regions.punjab.flag = dom('delhi')
    s0.regions.punjab.tower = 0
    s0.regions.bombay.flag = dom('delhi')
    s0.regions.bombay.tower = 9 // other member: no impact
    s0.elephant = { region: 'punjab', facing: 'delhi' }
    s0.orders.punjab_1!.closed = false
    const s = go(s0)
    expect(s.regions.punjab.flag).toBeNull() // 0 + 3 > 2
    expect(s.orders.punjab_1!.closed).toBe(true) // every open order in the attacking region closes
    expect(s.regions.delhi.flag).toEqual(cap()) // Bombay still dominated
    expect(s.regions.delhi.tower).toBe(2)
    expect(s.elephant.region).toBe('bombay') // March afterwards (no Imperial Ambitions for a Rebellion)
  })
  it('CR9: Rebellion ties fail; failure removes one tower level from the capital', () => {
    const s0 = mk({ stack: ['mysore_crisis', 'bombay_turmoil', 'delhi_crisis'] }) // +2
    s0.regions.delhi.flag = cap()
    s0.regions.delhi.tower = 2
    s0.regions.punjab.flag = dom('delhi')
    s0.regions.punjab.tower = 0
    s0.elephant = { region: 'punjab', facing: 'delhi' }
    const s = go(s0)
    expect(s.regions.punjab.flag).toEqual(dom('delhi'))
    expect(s.regions.delhi.tower).toBe(1)
  })
  it('CR10: successful Rebellion with every order already closed resolves a Cascade; a capital left with no empire loses its flag', () => {
    const s0 = mk({ stack: ['maratha_crisis', 'bombay_turmoil', 'delhi_crisis'] })
    s0.regions.delhi.flag = cap()
    s0.regions.delhi.tower = 1
    s0.regions.punjab.flag = dom('delhi')
    s0.regions.punjab.tower = 0
    s0.orders.punjab_1!.closed = true
    s0.elephant = { region: 'punjab', facing: 'delhi' }
    const s = go(s0)
    expect(s.regions.punjab.flag).toBeNull()
    expect(s.regions.delhi.flag).toBeNull()
    expect(s.orders.delhi_1!.closed).toBe(true) // connected to punjab_1
    expect(s.orders.bombay_1!.closed).toBe(true)
  })
  it('CR11: negative modifier (-1): Punjab-style weak crisis lowers the attacker\'s strength', () => {
    const s0 = mk({ stack: ['punjab_crisis', 'bombay_turmoil', 'delhi_crisis'] }) // -1
    s0.regions.mysore.tower = 2
    s0.regions.hyderabad.tower = 2 // 2 - 1 = 1 < 2
    s0.elephant = { region: 'mysore', facing: 'hyderabad' }
    const s = go(s0)
    expect(s.regions.hyderabad.flag).toBeNull()
    expect(s.regions.mysore.tower).toBe(1)
  })
})

// ───────────────────────────── AC: Attacks against the Company ─────────────────────────────
function attackBase(stack = ['maratha_crisis', 'punjab_turmoil', 'delhi_crisis']): GameState {
  const s = mk({ stack }) // +3 Crisis
  s.regions.maratha.tower = 2
  company(s, 'bengal', 'bengal', 3)
  s.elephant = { region: 'maratha', facing: 'bengal' }
  return s
}
describe('AC: Attacks Against the Company (p33)', () => {
  it('AC1: the printed Region Loss example: 3 (tile) + 2 (Maratha) + 3 unrest = 8 against a strength-6 Army: everything exhausted, region lost, new empire with Maratha as capital', () => {
    const s0 = attackBase()
    s0.armies.bengal = {
      commander: 1,
      pieces: [
        { kind: 'officer', owner: 1, exhausted: false },
        { kind: 'officer', owner: 2, exhausted: false },
        { kind: 'regiment', exhausted: false },
        { kind: 'regiment', exhausted: false },
        { kind: 'alliance', id: 'jagat_seths', exhausted: false },
      ],
    }
    s0.players[1]!.trophies = 3
    s0.offices.governor_bengal.inPlay = true
    s0.offices.governor_bengal.holder = 3
    rigRng(s0, [2, 6]) // Officer rout: owner 1 rolls 2 (kept), owner 2 rolls 6 (removed)
    const s = go(s0)
    expect(s.pending?.kind).not.toBe('events_defend') // the Army cannot reach 8: exhausted automatically, no decision
    expect(s.regions.bengal.controlled).toBe(false)
    expect(s.regions.bengal.tower).toBe(1)
    expect(s.regions.maratha.flag).toMatchObject({ kind: 'capital' })
    expect(s.regions.bengal.flag).toMatchObject({ kind: 'dominated', capital: 'maratha' })
    expect(s.players[1]!.trophies).toBe(1) // 3 trophies lose half rounded up = 2
    expect(s.armies.bengal.commander).toBeNull()
    expect(s.armies.bengal.pieces.filter((p) => p.kind === 'officer')).toEqual([{ kind: 'officer', owner: 1, exhausted: true }])
    expect(s.company.standing).toBe(4) // first region lost this turn: one space
    expect(s.elephant.region).toBe('maratha') // Imperial Ambitions
  })
  it('AC2: attack strength of the primary Crisis = attacker + its empire + modifier + one per unrest in the region; exactly that many pieces are exhausted', () => {
    const s0 = attackBase(['mysore_crisis', 'punjab_turmoil', 'delhi_crisis']) // +2
    s0.regions.bengal.unrest = 2
    s0.armies.bengal = { commander: 1, pieces: regs(10) }
    const s = go(s0)
    expect(s.regions.bengal.controlled).toBe(true)
    expect(exhaustedCount(s, 'bengal')).toBe(2 + 2 + 2)
  })
  it('AC3: the empire of the attacker counts in the attack strength (Invasion)', () => {
    const s0 = attackBase(['delhi_crisis', 'punjab_turmoil', 'delhi_crisis']) // +0
    s0.regions.bengal.unrest = 0
    s0.regions.maratha.flag = cap()
    s0.regions.delhi.flag = dom('maratha')
    s0.regions.delhi.tower = 2
    s0.armies.bengal = { commander: 1, pieces: regs(10) }
    const s = go(s0)
    expect(exhaustedCount(s, 'bengal')).toBe(2 + 2) // Maratha 2 + Delhi 2 + 0
  })
  it('AC4: "or as many as possible": an Army that cannot reach the strength exhausts everything and the Crisis succeeds (Region Loss)', () => {
    const s0 = attackBase()
    s0.armies.bengal = { commander: null, pieces: regs(3) }
    const s = go(s0)
    expect(exhaustedCount(s, 'bengal')).toBe(3)
    expect(s.regions.bengal.controlled).toBe(false)
  })
  it('AC5: equal strength repels the attack: unrest removed, Commander takes ONE trophy; a failed Invasion removes one tower level from the attacker', () => {
    const s0 = attackBase()
    s0.regions.bengal.unrest = 1 // 2 + 3 + 1 = 6
    s0.armies.bengal = { commander: 2, pieces: regs(6) }
    const t = s0.players[2]!.trophies
    const s = go(s0)
    expect(s.regions.bengal.controlled).toBe(true)
    expect(s.regions.bengal.unrest).toBe(0)
    expect(s.players[2]!.trophies).toBe(t + 1)
    expect(s.regions.maratha.tower).toBe(1)
    expect(s.regions.maratha.flag).toBeNull()
  })
  it('AC6: Rebellion Crisis in a Company region (Elephant fully within): strength = modifier + unrest only; lost => no flag, dome with one level', () => {
    const s0 = mk({ stack: ['bombay_crisis', 'punjab_turmoil', 'delhi_crisis'] }) // +1
    company(s0, 'bengal', 'bengal', 2)
    s0.elephant = { region: 'bengal', facing: null }
    s0.armies.bengal = { commander: null, pieces: regs(2) } // 3 needed
    const s = go(s0)
    expect(exhaustedCount(s, 'bengal')).toBe(2)
    expect(s.regions.bengal.controlled).toBe(false)
    expect(s.regions.bengal.flag).toBeNull()
    expect(s.regions.bengal.tower).toBe(1)
  })
  it('AC7: successful Invasion of a Company region follows empire creation/growth: existing empire expands without a new colour', () => {
    const s0 = attackBase()
    s0.regions.maratha.flag = cap(2)
    s0.regions.delhi.flag = dom('maratha', 2)
    s0.armies.bengal = { commander: null, pieces: regs(1) }
    const s = go(s0)
    expect(s.regions.bengal.flag).toEqual(dom('maratha', 2))
    expect(s.regions.maratha.flag).toEqual(cap(2))
  })
  it('AC8: Order of Resolution: primary Crisis first, then every other region with unrest, Presidency by Presidency starting with Bombay (then Madras, Bengal)', () => {
    const s0 = mk({ stack: ['bombay_crisis', 'punjab_turmoil', 'delhi_crisis'] }) // +1
    company(s0, 'madras', 'madras', 0)
    company(s0, 'bombay', 'bombay', 1)
    company(s0, 'bengal', 'bengal', 1)
    s0.regions.mysore.tower = 1
    s0.elephant = { region: 'mysore', facing: 'madras' } // primary on Madras: 1 + 1 = 2
    const army = (a: number, b: number) => [
      { kind: 'officer' as const, owner: a, exhausted: false },
      { kind: 'officer' as const, owner: b, exhausted: false },
      { kind: 'regiment' as const, exhausted: false },
    ]
    s0.armies.madras = { commander: 0, pieces: army(0, 1) }
    s0.armies.bombay = { commander: 2, pieces: army(2, 3) }
    s0.armies.bengal = { commander: 3, pieces: army(3, 1) }
    let s = go(s0)
    const seen: string[] = []
    for (let i = 0; i < 6 && s.pending?.kind === 'events_defend'; i++) {
      seen.push(`${(s.pending.data as { presidency: string }).presidency}:${s.pending.player}`)
      s = apply(s, legalActions(s)[0]!).state
    }
    expect(seen).toEqual(['madras:0', 'bombay:2', 'bengal:3'])
    // secondary Rebellion strength = number of unrest in that region (1 each): exactly one piece exhausted in Bombay and Bengal
    expect(exhaustedCount(s, 'bombay')).toBe(1)
    expect(exhaustedCount(s, 'bengal')).toBe(1)
    expect(exhaustedCount(s, 'madras')).toBe(2)
    expect(s.regions.bombay.unrest).toBe(0)
    expect(s.regions.bengal.unrest).toBe(0)
  })
  it('AC9: in other regions the strength of each Rebellion equals the number of unrest there (not modified by the tile)', () => {
    const s0 = mk({ stack: ['maratha_crisis', 'punjab_turmoil', 'delhi_crisis'] }) // +3
    company(s0, 'bengal', 'bengal', 0)
    company(s0, 'bombay', 'bombay', 3)
    s0.regions.maratha.tower = 2
    s0.elephant = { region: 'maratha', facing: 'bengal' } // primary 2+3 = 5 on Bengal (army 5)
    s0.armies.bengal = { commander: null, pieces: regs(5) }
    s0.armies.bombay = { commander: null, pieces: regs(8) }
    const s = go(s0)
    expect(exhaustedCount(s, 'bengal')).toBe(5)
    expect(exhaustedCount(s, 'bombay')).toBe(3)
    expect(s.regions.bombay.unrest).toBe(0)
  })
  it('AC10: Vacant Commander: Military Affairs chooses (decision goes to that player); no trophy gained or lost by the substitute', () => {
    const mkv = () => {
      const s0 = attackBase()
      s0.regions.bengal.unrest = 0 // strength 5
      s0.armies.bengal = {
        commander: null,
        pieces: [{ kind: 'officer', owner: 3, exhausted: false }, { kind: 'alliance', id: 'jagat_seths', exhausted: false }, ...regs(4)],
      }
      s0.offices.military_affairs.holder = 2
      return s0
    }
    let s = go(mkv())
    expect(s.pending?.kind).toBe('events_defend')
    expect(s.pending!.player).toBe(2)
    const before = s.players.map((p) => p.trophies)
    s = apply(s, legalActions(s)[0]!).state
    expect(s.players.map((p) => p.trophies)).toEqual(before)
    expect(s.regions.bengal.controlled).toBe(true)
    // Military Affairs vacant as well => the Chairman
    const s1 = mkv()
    s1.offices.military_affairs.holder = null
    const t = go(s1)
    expect(t.pending!.player).toBe(t.chairman)
    const before2 = t.players.map((p) => p.trophies)
    expect(apply(t, legalActions(t)[0]!).state.players.map((p) => p.trophies)).toEqual(before2)
  })
  it('AC11: Region Loss with a vacant Commander: nobody (neither Military Affairs nor Chairman) loses trophies', () => {
    const s0 = attackBase()
    s0.armies.bengal = { commander: null, pieces: regs(1) }
    s0.offices.military_affairs.holder = 2
    s0.players.forEach((p) => (p.trophies = 4))
    const s = go(s0)
    expect(s.regions.bengal.controlled).toBe(false)
    expect(s.players.map((p) => p.trophies)).toEqual([4, 4, 4, 4])
  })
  it('AC12: the Commander (not another player) decides, and must exhaust exactly enough pieces', () => {
    const s0 = attackBase()
    s0.regions.bengal.unrest = 0 // 5
    s0.armies.bengal = { commander: 1, pieces: [{ kind: 'officer', owner: 0, exhausted: false }, { kind: 'alliance', id: 'jagat_seths', exhausted: false }, ...regs(5)] }
    const s = go(s0)
    expect(s.pending!.player).toBe(1)
    const act = (pieces: number[], player = 1): Action => ({ type: 'events_defend', player, region: 'bengal', pieces })
    expect(() => apply(s, act([2, 3, 4, 5], 0))).toThrow() // wrong player
    expect(() => apply(s, act([2, 3]))).toThrow() // too few
    expect(() => apply(s, act([0, 1, 2, 3, 4, 5]))).toThrow() // more than needed
    const ok = apply(s, act([0, 1, 2, 3])).state // officer 1 + alliance 2 + 2 regiments = 5
    expect(ok.regions.bengal.controlled).toBe(true)
  })
  it('AC13: exhausted (spent) and unpurchased pieces cannot be used for the defense', () => {
    const s0 = attackBase()
    s0.regions.bengal.unrest = 0 // 5
    s0.armies.bengal = { commander: null, pieces: [...regs(4), { kind: 'regiment', exhausted: true }, { kind: 'alliance', id: 'awadh', exhausted: true }] }
    const s = go(s0)
    expect(s.regions.bengal.controlled).toBe(false) // only 4 ready < 5
  })
  it('AC14: Region Loss follows the Standing rule: second region lost in a turn costs two more spaces', () => {
    const s0 = mk({ stack: ['maratha_crisis', 'punjab_turmoil', 'delhi_crisis'] })
    company(s0, 'bengal', 'bengal', 0)
    company(s0, 'bombay', 'bombay', 1)
    s0.regions.maratha.tower = 2
    s0.elephant = { region: 'maratha', facing: 'bengal' }
    s0.company.standing = 6
    const s = go(s0) // empty Armies: Bengal falls (1 space), then Bombay's Rebellion (strength 1) falls (2 spaces)
    expect(s.regions.bengal.controlled).toBe(false)
    expect(s.regions.bombay.controlled).toBe(false)
    expect(s.company.regionsLostThisTurn).toBe(2)
    expect(s.company.standing).toBe(6 - 1 - 2)
  })
})

// ───────────────────────────── FI: Foreign Invasion ─────────────────────────────
describe('FI: Foreign Invasion (p33)', () => {
  const FI = ['maratha_foreign_invasion', 'hyderabad_windfall', 'delhi_crisis', 'punjab_turmoil']
  it('FI1: storm die West/South/East => Invasion in Bombay/Madras/Bengal; strength = a die roll; success if greater than the region\'s strength (ties hold)', () => {
    const run1 = (face: number, roll: number, tower: number) => {
      const s0 = mk({ stack: FI, dice: [face, roll] })
      for (const r of ['bombay', 'madras', 'bengal'] as RegionId[]) s0.regions[r].tower = 3
      const home = face === 1 ? 'bombay' : face === 2 ? 'madras' : 'bengal'
      s0.regions[home as RegionId].tower = tower
      const s = go(s0)
      return { s, home: home as RegionId }
    }
    for (const face of [1, 2, 3]) {
      const hold = run1(face, 3, 3) // tie
      expect(hold.s.regions[hold.home].tower).toBe(3)
      const fall = run1(face, 4, 3)
      expect(fall.s.regions[fall.home].tower).toBe(2) // half of 4
      // the other two regions are untouched
      for (const r of ['bombay', 'madras', 'bengal'] as RegionId[]) if (r !== fall.home) expect(fall.s.regions[r].tower).toBe(3)
    }
  })
  it('FI2: all three storms => resolve once in each of Bombay, Madras, Bengal, each with its own die; hold at ties; fall sets strength to floor(roll/2)', () => {
    const s0 = mk({ stack: FI, dice: [4, 3, 5, 2] }) // bombay 3, madras 5, bengal 2
    s0.regions.bombay.tower = 2 // 3 > 2 falls -> 1
    s0.regions.madras.tower = 5 // 5 vs 5 holds
    s0.regions.bengal.tower = 1 // 2 > 1 falls -> 1
    const s = go(s0)
    expect(s.regions.bombay.tower).toBe(1)
    expect(s.regions.madras.tower).toBe(5)
    expect(s.regions.bengal.tower).toBe(1)
    expect(closedOrders(s).sort()).toEqual(['bengal_1', 'bengal_2', 'bombay_1', 'bombay_2', 'bombay_3'])
  })
  it('FI3: no storm rolled => resolved in the region on the top card of the draw stack', () => {
    const s0 = mk({ stack: FI, dice: [5, 6] }) // blank face; roll 6; top card after the flip = Hyderabad
    s0.regions.hyderabad.tower = 5
    const s = go(s0)
    expect(s.regions.hyderabad.tower).toBe(3)
    expect(s.orders.hyderabad_1!.closed).toBe(true)
    const t0 = mk({ stack: FI, dice: [6, 5] })
    t0.regions.hyderabad.tower = 5
    expect(go(t0).regions.hyderabad.tower).toBe(5) // 5 vs 5 holds
  })
  it('FI4: success closes every open order in the region; all already closed => Cascade', () => {
    const s0 = mk({ stack: FI, dice: [5, 6] })
    s0.regions.hyderabad.tower = 1
    s0.orders.hyderabad_1!.closed = true
    const s = go(s0)
    expect(closedOrders(s).sort()).toEqual(['hyderabad_1', 'madras_1', 'maratha_3', 'mysore_2'])
    // multi-order region: all open orders close, not only the northernmost
    const t0 = mk({ stack: ['maratha_foreign_invasion', 'maratha_turmoil', 'delhi_crisis'], dice: [5, 6] })
    t0.regions.maratha.tower = 1
    const t = go(t0)
    expect(closedOrders(t).sort()).toEqual(['maratha_1', 'maratha_2', 'maratha_3'])
  })
  it('FI5: a capital that falls returns all flags of that colour; the region\'s flag is returned', () => {
    const s0 = mk({ stack: FI, dice: [5, 6] })
    s0.regions.hyderabad.flag = cap(1)
    s0.regions.hyderabad.tower = 1
    s0.regions.madras.flag = dom('hyderabad', 1)
    s0.regions.mysore.flag = dom('hyderabad', 1)
    s0.regions.madras.tower = 1
    s0.regions.mysore.tower = 1 // empire strength 3 < 6
    const s = go(s0)
    expect(s.regions.hyderabad.flag).toBeNull()
    expect(s.regions.madras.flag).toBeNull()
    expect(s.regions.mysore.flag).toBeNull()
    expect(s.regions.hyderabad.tower).toBe(3)
    expect(s.regions.madras.tower).toBe(1) // other members keep their own strength
  })
  it('FI6: invasion strength is compared with the whole empire of a dominated defender; a fallen dominated region only loses its own flag', () => {
    const s0 = mk({ stack: FI, dice: [5, 4] }) // Hyderabad, roll 4
    s0.regions.maratha.flag = cap(0)
    s0.regions.maratha.tower = 2
    s0.regions.hyderabad.flag = dom('maratha', 0)
    s0.regions.hyderabad.tower = 1
    s0.regions.bengal.flag = dom('maratha', 0)
    s0.regions.bengal.tower = 1 // empire strength 4: roll 4 does not beat it
    const s = go(s0)
    expect(s.regions.hyderabad.flag).toEqual(dom('maratha', 0))
    expect(s.regions.hyderabad.tower).toBe(1)
    const t0 = mk({ stack: FI, dice: [5, 5] })
    t0.regions.maratha.flag = cap(0)
    t0.regions.maratha.tower = 2
    t0.regions.hyderabad.flag = dom('maratha', 0)
    t0.regions.hyderabad.tower = 1
    t0.regions.bengal.flag = dom('maratha', 0)
    t0.regions.bengal.tower = 1
    const t = go(t0)
    expect(t.regions.hyderabad.flag).toBeNull()
    expect(t.regions.hyderabad.tower).toBe(2)
    expect(t.regions.maratha.flag).toEqual(cap(0)) // still has Bengal
    expect(t.regions.bengal.flag).toEqual(dom('maratha', 0))
  })
  it('FI7: roll of 1 sets the region\'s strength to 0 (half, rounded down)', () => {
    const s0 = mk({ stack: FI, dice: [5, 1] })
    s0.regions.hyderabad.tower = 0
    const s = go(s0)
    expect(s.regions.hyderabad.tower).toBe(0)
    expect(s.orders.hyderabad_1!.closed).toBe(true)
  })
  it('FI8: against a Company-controlled region the roll is an Attack on the Company: roll + unrest vs exhausted pieces; held => unrest cleared and trophy', () => {
    const s0 = mk({ stack: FI, dice: [1, 3] }) // West => Bombay, strength 3
    company(s0, 'bombay', 'bombay', 1) // 3 + 1
    s0.armies.bombay = { commander: 2, pieces: regs(6) }
    const t = s0.players[2]!.trophies
    const s = go(s0)
    expect(exhaustedCount(s, 'bombay')).toBe(4)
    expect(s.regions.bombay.controlled).toBe(true)
    expect(s.regions.bombay.unrest).toBe(0)
    expect(s.players[2]!.trophies).toBe(t + 1)
  })
  it('FI9: a successful Foreign Invasion of a Company region returns the dome with floor(roll/2) levels, no flag, orders closed, Region Loss steps applied', () => {
    const s0 = mk({ stack: FI, dice: [1, 5] })
    company(s0, 'bombay', 'bombay', 0)
    s0.armies.bombay = { commander: 2, pieces: regs(4) } // 4 < 5
    s0.players[2]!.trophies = 3
    const s = go(s0)
    expect(s.regions.bombay.controlled).toBe(false)
    expect(s.regions.bombay.tower).toBe(2)
    expect(s.regions.bombay.flag).toBeNull()
    expect(s.regions.bombay.presidency).toBeNull()
    expect(closedOrders(s).sort()).toEqual(['bombay_1', 'bombay_2', 'bombay_3'])
    expect(s.players[2]!.trophies).toBe(1)
    expect(s.armies.bombay.commander).toBeNull()
    expect(s.company.standing).toBe(4)
  })
  it('FI11: three storms against several Company regions: one Foreign Invasion (own die, roll + unrest) per region, each resolved against its own Presidency\'s Army', () => {
    const s0 = mk({ stack: FI, dice: [4, 2, 3, 6] }) // Bombay 2, Madras 3, Bengal 6 (sovereign, tower 1 -> falls to 3)
    company(s0, 'bombay', 'bombay', 0)
    company(s0, 'madras', 'madras', 0)
    s0.armies.bombay = { commander: null, pieces: regs(4) }
    s0.armies.madras = { commander: null, pieces: regs(4) }
    const s = go(s0)
    expect(exhaustedCount(s, 'bombay')).toBe(2)
    expect(exhaustedCount(s, 'madras')).toBe(3)
    expect(s.regions.bombay.controlled && s.regions.madras.controlled).toBe(true)
    expect(s.regions.bengal.tower).toBe(3)
  })
  it('FI10: Elephant Redirect: fully within an invaded Company region => March with the circle shape; otherwise the Elephant does not move', () => {
    const s0 = mk({ stack: FI, dice: [3, 5] }) // East => Bengal
    company(s0, 'bengal', 'bengal', 0)
    s0.elephant = { region: 'bengal', facing: null }
    const s = go(s0)
    expect(s.regions.bengal.controlled).toBe(false)
    expect(s.elephant).toEqual({ region: 'hyderabad', facing: 'madras' }) // circle border of Hyderabad
    const t0 = mk({ stack: FI, dice: [3, 5] })
    company(t0, 'bengal', 'bengal', 0)
    t0.elephant = { region: 'mysore', facing: 'hyderabad' }
    expect(go(t0).elephant).toEqual({ region: 'mysore', facing: 'hyderabad' })
    const u0 = mk({ stack: FI, dice: [3, 5] }) // non-Company invasion does not move it either
    u0.elephant = { region: 'mysore', facing: 'hyderabad' }
    expect(go(u0).elephant).toEqual({ region: 'mysore', facing: 'hyderabad' })
  })
})
