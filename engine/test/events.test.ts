import { describe, expect, it } from 'vitest'
import { apply, legalActions, newGame, run } from '../src/engine.js'
import { Game } from '../src/game.js'
import { checkInvariants } from '../src/invariants.js'
import { STORM_DIE } from '../src/data/ext_storm.js'
import { loseRegion } from '../src/phases/contracts.js'
import { marchElephant, placeElephant } from '../src/phases/events_core.js'
import { foreignInvasionByStormAuto } from '../src/phases/events.js'
import type { GameState, Presidency, RegionId } from '../src/types.js'
import { REGIONS } from '../src/types.js'
import { ORDER_IDS } from '../src/data/index.js'

/** Build a game positioned at the start of the Events phase, with a rigged stack, storm face and (optional) dice. */
function setup(opts: { scenario?: '1710' | '1758' | '1813'; face?: number; events?: number; stack: string[]; dice?: number[]; players?: number }) {
  const s = newGame({ scenario: opts.scenario ?? '1758', players: opts.players ?? 4, seed: 11 })
  s.pending = null
  s.phase = 'events'
  s.step = 'start'
  s.ctx = {}
  s.ext.events = { forcedFace: opts.face ?? 4, forcedEvents: opts.events ?? 1 } // face 4 = no storm; event count overridden
  s.events.stack = [...opts.stack]
  s.events.discard = []
  const g = new Game(s)
  // stop at the end of the Events phase (do not run Parliament etc.)
  g.goto = (phase) => {
    s.ext.next = phase
    s.phase = 'over'
  }
  if (opts.dice) {
    const q = [...opts.dice]
    g.d6 = () => {
      const d = q.shift()
      if (d === undefined) throw new Error('out of rigged dice')
      return d
    }
  }
  return { s, g }
}
const inv = (s: GameState) => checkInvariants(s).filter((e) => !e.includes('game over'))
const FILL = ['punjab_turmoil', 'delhi_turmoil', 'bombay_turmoil', 'maratha_turmoil']
const clearEmpires = (s: GameState) => {
  for (const r of REGIONS) s.regions[r].flag = null
}
function runEvents(g: Game) {
  // run until the Events phase ends or a decision is pending
  g.s.phase === 'events'
  run(g)
}
const logText = (g: Game) => g.s.log.map((l) => l.text).join('\n')

describe('storm die config', () => {
  it('matches the printed die: 2E, 1 (three storms), 3S, 2W, 4, 4', () => {
    expect(STORM_DIE).toHaveLength(6)
    const sig = STORM_DIE.map((f) => `${f.events}${f.zones.join('')}`).sort()
    expect(sig).toEqual(['1WSE', '2E', '2W', '3S', '4', '4'])
  })
})

describe('storms (p28)', () => {
  it('rolls per ship: 1-2 nothing, 3-4 fatigue / sink, 5-6 sink; Company/extra ships and other zones are untouched', () => {
    const { s, g } = setup({ face: 0 /* W, 2 events */, stack: [...FILL, ...FILL], dice: [1, 3, 4, 5, 6, 6, 6, 6] })
    s.ships = {
      a: { location: 'W', fatigued: false },
      b: { location: 'W', fatigued: false },
      c: { location: 'W', fatigued: true },
      d: { location: 'W', fatigued: false },
      e: { location: 'S', fatigued: false },
      f: { location: 'yard', fatigued: false },
    }
    s.extraShips.W = 3
    s.companyShips.W = 2
    // dice order follows sorted ship names: a=1 b=3 c=4 d=5; the rest are for the events below
    // run only the storm part: stop after the first flip by leaving remaining events to consume dice (turmoil needs none)
    run(g)
    expect(s.ships.a).toEqual({ location: 'W', fatigued: false })
    expect(s.ships.b).toEqual({ location: 'W', fatigued: true })
    expect(s.ships.c).toEqual({ location: 'yard', fatigued: false })
    expect(s.ships.d).toEqual({ location: 'yard', fatigued: false })
    expect(s.ships.e).toEqual({ location: 'S', fatigued: false })
    expect(s.extraShips.W).toBe(3)
    expect(s.companyShips.W).toBe(2)
  })
  it('three storms check every zone; China ships count as East; Hobnob firm ships are safe; Sail firm ships use their zone', () => {
    const { s, g } = setup({ face: 3, stack: [...FILL, ...FILL, ...FILL], dice: [6, 6, 6, 6, 6] })
    s.players[0]!.firm = { manager: 0, shares: [], valueIndex: 0, london: 0, india: 0, dividend: null, strategy: { kind: 'hobnob' }, tradeInitiative: null }
    s.players[1]!.firm = { manager: 1, shares: [], valueIndex: 0, london: 0, india: 0, dividend: null, strategy: { kind: 'sail', zone: 'S', bid: 0 }, tradeInitiative: null }
    s.ships = {
      w: { location: 'W', fatigued: false },
      ch: { location: 'china', fatigued: false },
      h: { location: 'firm:0', fatigued: false },
      f: { location: 'firm:1', fatigued: false },
      e: { location: 'E', fatigued: false },
    }
    run(g)
    expect(s.ships.h!.location).toBe('firm:0')
    for (const n of ['w', 'ch', 'f', 'e']) expect(s.ships[n]!.location).toBe('yard')
  })
})

describe('simple events', () => {
  it('Turmoil closes the northernmost open order of the region on top of the stack (rulebook p28: Maratha)', () => {
    const { s, g } = setup({ stack: ['punjab_turmoil', 'maratha_crisis', 'delhi_crisis'] })
    // punjab_turmoil is flipped; new top = maratha_crisis => Maratha
    s.orders.maratha_1!.closed = false
    run(g)
    expect(s.orders.maratha_1!.closed).toBe(true)
    expect(s.orders.maratha_2!.closed).toBe(false)
    expect(s.events.discard).toContain('punjab_turmoil')
  })
  it('Turmoil returns a writer to supply and flips a filled token', () => {
    const { s, g } = setup({ stack: ['punjab_turmoil', 'maratha_crisis', 'delhi_crisis'] })
    s.orders.maratha_1!.writer = { player: 2, presidency: 'bengal' }
    run(g)
    expect(s.orders.maratha_1!.writer).toBeNull()
    expect(s.orders.maratha_1!.closed).toBe(true)
  })
  it('Cascade: all orders closed in the region closes connected open orders once per region', () => {
    const { s, g } = setup({ stack: ['punjab_turmoil', 'hyderabad_windfall', 'delhi_crisis'] })
    // location Hyderabad: single order hyderabad_1 already closed => cascade into madras_1 / maratha / bombay / mysore neighbours
    s.orders.hyderabad_1!.closed = true
    for (const id of ORDER_IDS) if (id !== 'hyderabad_1') s.orders[id]!.closed = false
    run(g)
    const closed = ORDER_IDS.filter((id) => s.orders[id]!.closed)
    expect(closed).toContain('hyderabad_1')
    expect(closed.length).toBeGreaterThan(1)
    expect(inv(s)).toEqual([])
  })
  it('Windfall pays £1 per writer in the pictured region and adjacent regions', () => {
    const { s, g } = setup({ stack: ['madras_windfall', 'mysore_crisis', 'delhi_crisis'] })
    // location Mysore; adjacent: hyderabad, madras, bombay
    s.orders.mysore_1!.writer = { player: 0, presidency: 'madras' }
    s.orders.madras_1!.writer = { player: 0, presidency: 'madras' }
    s.orders.hyderabad_1!.writer = { player: 1, presidency: 'madras' }
    s.orders.delhi_1!.writer = { player: 2, presidency: 'bengal' } // not adjacent
    const c0 = s.players[0]!.cash, c1 = s.players[1]!.cash, c2 = s.players[2]!.cash
    run(g)
    expect(s.players[0]!.cash - c0).toBe(2)
    expect(s.players[1]!.cash - c1).toBe(1)
    expect(s.players[2]!.cash - c2).toBe(0)
  })
  it('Leader: +1 tower in a sovereign region, Rebellion if dominated (strength tower+modifier vs capital)', () => {
    // sovereign: Maratha in 1758
    let t = setup({ stack: ['bengal_leader', 'maratha_crisis', 'delhi_crisis'] })
    const before = t.s.regions.maratha.tower
    run(t.g)
    expect(t.s.regions.maratha.tower).toBe(before + 1)
    // dominated: Punjab dominated by Delhi (tower 1 vs delhi 1): leader +3 => 1+3 > 1 success
    t = setup({ stack: ['punjab_leader', 'punjab_crisis', 'delhi_crisis'] })
    run(t.g)
    expect(t.s.regions.punjab.flag).toBeNull()
    // leader +2 vs strength: Bombay_leader (+2) rebels in punjab? use stronger capital
    t = setup({ stack: ['bombay_leader', 'punjab_crisis', 'delhi_crisis'] })
    t.s.regions.delhi.tower = 5
    run(t.g)
    expect(t.s.regions.punjab.flag).not.toBeNull()
    expect(t.s.regions.delhi.tower).toBe(4) // failed rebellion: -1 on the capital
  })
  it('Shuffle: March first, then the tile is shuffled in and the discards go on top', () => {
    const { s, g } = setup({ stack: ['madras_shuffle', 'mysore_crisis', 'delhi_crisis', 'bombay_crisis'], face: 4 })
    s.events.discard = ['punjab_turmoil', 'delhi_turmoil']
    run(g)
    expect(s.events.stack).toHaveLength(6)
    expect(s.events.stack.slice(0, 2).sort()).toEqual(['delhi_turmoil', 'punjab_turmoil'])
    expect(s.events.stack).toContain('madras_shuffle')
    expect(s.events.discard).toEqual([])
    expect(s.elephant.region).toBe('mysore') // marched before the shuffle
  })
  it('Shuffle on an empty stack marches last', () => {
    const { s, g } = setup({ stack: ['madras_shuffle'], face: 4 })
    s.events.discard = ['mysore_crisis']
    run(g)
    expect(s.elephant.region).toBe('mysore')
  })
})

describe('Peace (rulebook p31 example)', () => {
  it('opens connected orders across the Elephant border, +1 tower to touching regions, then Marches', () => {
    const { s, g } = setup({ scenario: '1710', stack: ['madras_peace', 'mysore_crisis', 'delhi_crisis'] })
    s.elephant = { region: 'mysore', facing: 'madras' }
    s.regions.mysore.tower = 2
    s.regions.madras.controlled = false
    s.orders.madras_1!.closed = true
    s.orders.madras_2!.closed = true
    s.regions.madras.unrest = 1
    run(g)
    expect(s.orders.madras_2!.closed).toBe(false)
    expect(s.orders.madras_1!.closed).toBe(true)
    expect(s.regions.mysore.tower).toBe(3)
    expect(s.regions.madras.unrest).toBe(1)
    expect(s.elephant).toEqual({ region: 'mysore', facing: 'hyderabad' })
  })
  it('fully inside a Company region: open all orders, clear unrest, no towers', () => {
    const { s, g } = setup({ stack: ['mysore_peace', 'maratha_crisis', 'delhi_crisis'] })
    s.elephant = { region: 'bengal', facing: null }
    s.orders.bengal_1!.closed = true
    s.orders.bengal_2!.closed = true
    s.regions.bengal.unrest = 2
    run(g)
    expect(s.orders.bengal_1!.closed).toBe(false)
    expect(s.regions.bengal.unrest).toBe(0)
    expect(s.regions.bengal.tower).toBe(0)
    expect(s.elephant.region).toBe('maratha')
  })
})

describe('Crisis (rulebook p32 example)', () => {
  it('Mysore invades Hyderabad: 3 vs 2, new empire, shattered old one, Imperial Ambitions to the square border', () => {
    const { s, g } = setup({ scenario: '1710', stack: ['bombay_crisis', 'punjab_crisis', 'delhi_crisis'] })
    clearEmpires(s)
    for (const r of REGIONS) s.regions[r].tower = 0
    s.regions.mysore.tower = 2
    s.regions.hyderabad.tower = 1
    s.regions.madras.tower = 1
    s.regions.hyderabad.flag = { kind: 'capital', color: 0 }
    s.regions.madras.flag = { kind: 'dominated', capital: 'hyderabad', color: 0 }
    s.elephant = { region: 'mysore', facing: 'hyderabad' }
    run(g)
    expect(s.regions.mysore.flag).toMatchObject({ kind: 'capital' })
    expect(s.regions.hyderabad.flag).toMatchObject({ kind: 'dominated', capital: 'mysore' })
    expect(s.regions.madras.flag).toBeNull()
    expect(s.elephant).toEqual({ region: 'mysore', facing: 'madras' })
    expect(inv(s)).toEqual([])
  })
  it('defender wins ties; a failed Invasion costs the attacker a tower level', () => {
    const { s, g } = setup({ scenario: '1710', stack: ['delhi_crisis', 'punjab_crisis', 'delhi_crisis'] }) // +0
    clearEmpires(s)
    s.regions.mysore.tower = 2
    s.regions.hyderabad.tower = 2
    s.elephant = { region: 'mysore', facing: 'hyderabad' }
    run(g)
    expect(s.regions.hyderabad.flag).toBeNull()
    expect(s.regions.mysore.tower).toBe(1)
  })
  it('Rebellion succeeds: flag removed, orders closed, capital without empire loses its flag', () => {
    const { s, g } = setup({ scenario: '1710', stack: ['maratha_crisis', 'punjab_crisis', 'delhi_crisis'] }) // +3
    clearEmpires(s)
    s.regions.delhi.flag = { kind: 'capital', color: 0 }
    s.regions.punjab.flag = { kind: 'dominated', capital: 'delhi', color: 0 }
    s.regions.delhi.tower = 2
    s.regions.punjab.tower = 0
    s.elephant = { region: 'punjab', facing: 'delhi' }
    s.orders.punjab_1!.closed = false
    run(g)
    expect(s.regions.punjab.flag).toBeNull()
    expect(s.regions.delhi.flag).toBeNull() // empire reduced to the capital
    expect(s.orders.punjab_1!.closed).toBe(true)
  })
  it('no free flag colour: no empire is formed', () => {
    const { s, g } = setup({ scenario: '1710', stack: ['bombay_crisis', 'punjab_crisis', 'delhi_crisis'] })
    clearEmpires(s)
    s.regions.punjab.flag = { kind: 'capital', color: 0 }
    s.regions.delhi.flag = { kind: 'dominated', capital: 'punjab', color: 0 }
    s.regions.bombay.flag = { kind: 'capital', color: 1 }
    s.regions.maratha.flag = { kind: 'dominated', capital: 'bombay', color: 1 }
    s.regions.bengal.flag = { kind: 'capital', color: 2 }
    s.regions.hyderabad.flag = { kind: 'dominated', capital: 'bengal', color: 2 }
    for (const r of REGIONS) s.regions[r].tower = 0
    s.regions.mysore.tower = 3
    s.regions.madras.tower = 0
    s.elephant = { region: 'mysore', facing: 'madras' }
    run(g)
    expect(s.regions.mysore.flag).toBeNull()
    expect(s.regions.madras.flag).toBeNull()
  })
})

describe('Elephant placement (p30)', () => {
  it('Company region => centre; dominated => facing sovereign; sovereign => shape border', () => {
    const { s, g } = setup({ scenario: '1758', stack: ['punjab_crisis'] })
    placeElephant(g, 'bengal', 'circle')
    expect(s.elephant).toEqual({ region: 'bengal', facing: null })
    placeElephant(g, 'punjab', 'circle')
    expect(s.elephant).toEqual({ region: 'punjab', facing: 'delhi' })
    placeElephant(g, 'mysore', 'circle')
    expect(s.elephant).toEqual({ region: 'mysore', facing: 'bombay' })
    placeElephant(g, 'mysore', 'triangle')
    expect(s.elephant).toEqual({ region: 'mysore', facing: 'hyderabad' })
  })
  it('skips neighbours already dominated by the acting region, clockwise', () => {
    const { s, g } = setup({ scenario: '1710', stack: ['punjab_crisis'] })
    clearEmpires(s)
    s.regions.mysore.flag = { kind: 'capital', color: 0 }
    s.regions.bombay.flag = { kind: 'dominated', capital: 'mysore', color: 0 }
    placeElephant(g, 'mysore', 'circle') // circle -> bombay dominated -> next clockwise after bombay is hyderabad
    expect(s.elephant).toEqual({ region: 'mysore', facing: 'hyderabad' })
  })
  it('fully formed empire: the Elephant points at the capital', () => {
    const { s, g } = setup({ scenario: '1710', stack: ['punjab_crisis'] })
    clearEmpires(s)
    s.regions.madras.flag = { kind: 'capital', color: 0 }
    s.regions.hyderabad.flag = { kind: 'dominated', capital: 'madras', color: 0 }
    s.regions.mysore.flag = { kind: 'dominated', capital: 'madras', color: 0 }
    placeElephant(g, 'madras', 'circle')
    expect(s.elephant).toEqual({ region: 'hyderabad', facing: 'madras' })
  })
  it('marchElephant uses the top of the stack and the given tile shape', () => {
    const { s, g } = setup({ scenario: '1710', stack: ['mysore_crisis'] })
    clearEmpires(s)
    marchElephant(g, 'madras_peace')
    expect(s.elephant).toEqual({ region: 'mysore', facing: 'hyderabad' })
  })
})

// ───────────── attacks against the Company ─────────────
function companyAttackSetup(extra: Partial<{ dice: number[]; stack: string[] }> = {}) {
  // 1758: Bengal is Company-controlled, Maratha (tower 2) sovereign.
  const t = setup({ scenario: '1758', stack: extra.stack ?? ['maratha_crisis', 'punjab_crisis', 'delhi_crisis'], dice: extra.dice })
  const { s } = t
  s.regions.bengal.unrest = 3
  s.elephant = { region: 'maratha', facing: 'bengal' }
  s.armies.bengal = {
    commander: 1,
    pieces: [
      { kind: 'officer', owner: 1, exhausted: false },
      { kind: 'officer', owner: 2, exhausted: false },
      { kind: 'regiment', exhausted: false },
      { kind: 'regiment', exhausted: false },
      { kind: 'alliance', id: 'jagat_seths', exhausted: false },
    ],
  }
  s.players[1]!.trophies = 3
  s.offices.governor_bengal.inPlay = true
  s.offices.governor_bengal.holder = 3
  return t
}

describe('Region Loss (rulebook p29 example)', () => {
  it('Crisis +3 from Maratha (2) with 3 unrest = 8 beats a 6-strength Army: five steps', () => {
    // officer rout dice: officer of player 1 rolls 2, officer of player 2 rolls 6
    const { s, g } = companyAttackSetup({ dice: [2, 6] })
    s.company.standing = 5
    s.orders.bengal_1!.closed = false
    s.orders.bengal_2!.closed = false
    run(g)
    expect(s.pending).toBeNull() // exhausted automatically: the Army cannot reach 8
    const r = s.regions.bengal
    expect(r.controlled).toBe(false)
    expect(r.tower).toBe(1)
    expect(r.unrest).toBe(0)
    expect(r.loot).toBe('spent')
    expect(r.presidency).toBeNull()
    expect(r.flag).toMatchObject({ kind: 'dominated', capital: 'maratha' })
    expect(s.regions.maratha.flag).toMatchObject({ kind: 'capital' })
    expect(s.orders.bengal_1!.closed && s.orders.bengal_2!.closed).toBe(true)
    // commander tarnished: 3 trophies -> 1, returned to supply
    expect(s.players[1]!.trophies).toBe(1)
    expect(s.armies.bengal.commander).toBeNull()
    // officer rout: player 2's officer removed, player 1's kept
    const officers = s.armies.bengal.pieces.filter((p) => p.kind === 'officer')
    expect(officers).toEqual([{ kind: 'officer', owner: 1, exhausted: true }])
    // governor eliminated
    expect(s.offices.governor_bengal.inPlay).toBe(false)
    expect(s.offices.governor_bengal.holder).toBeNull()
    expect(s.ext.events.lostGovernors).toEqual([{ turn: s.turn, player: 3, region: 'bengal' }])
    // humiliation: first region lost this turn: -1
    expect(s.company.standing).toBe(4)
    expect(s.company.regionsLostThisTurn).toBe(1)
    expect(s.companyFailed).toBeFalsy()
    // Imperial Ambitions: Elephant to Maratha (new capital)
    expect(s.elephant.region).toBe('maratha')
    expect(inv(s)).toEqual([])
  })
  it('second region lost in the same turn lowers Standing by 2 more; Standing F fails the Company but the phase finishes', () => {
    const { s, g } = companyAttackSetup({ dice: [] })
    s.company.standing = 2
    s.armies.bengal.pieces = []
    s.armies.bengal.commander = null
    s.company.regionsLostThisTurn = 1
    loseRegion(g, 'bengal', { invasionCrisis: false })
    expect(s.company.regionsLostThisTurn).toBe(2)
    expect(s.company.standing).toBe(0)
    expect(s.companyFailed).toBe(true)
  })
})

describe('Defense decision', () => {
  it('Commander chooses exactly which pieces to exhaust; success clears unrest and gives a trophy', () => {
    // attack: +3 crisis, attacker maratha 0? use strength via tile: maratha tower 2 + 3 + unrest 1 = 6 vs 6 ready => unique (all pieces)
    const t = companyAttackSetup()
    const { s, g } = t
    s.regions.bengal.unrest = 0 // strength 2+3 = 5 <6: choices
    run(g)
    expect(s.pending?.kind).toBe('events_defend')
    expect(s.pending!.player).toBe(1)
    const opts = legalActions(s)
    expect(opts.length).toBeGreaterThan(1)
    // every option is accepted and leaves the region held
    for (const o of opts) {
      const r = apply(s, o).state
      expect(r.regions.bengal.controlled).toBe(true)
      const used = (o.pieces as number[]).reduce((n, i) => n + (s.armies.bengal.pieces[i]!.kind === 'alliance' ? 2 : 1), 0)
      expect(used).toBeGreaterThanOrEqual(5)
      expect(r.players[1]!.trophies).toBe(4)
      expect(r.regions.bengal.unrest).toBe(0)
    }
    // exhausting too many / too few / wrong player is illegal
    expect(() => apply(s, { type: 'events_defend', player: 1, region: 'bengal', pieces: [0] })).toThrow()
    expect(() => apply(s, { type: 'events_defend', player: 1, region: 'bengal', pieces: [0, 1, 2, 3, 4] })).toThrow()
    expect(() => apply(s, { type: 'events_defend', player: 0, region: 'bengal', pieces: [2, 3, 4, 0] })).toThrow()
    // a failed Invasion costs the attacker a tower level
    const ok = apply(s, opts[0]!).state
    expect(ok.regions.maratha.tower).toBe(1)
  })
  it('Vacant Commander: Military Affairs decides and gains no trophy; else the Chairman', () => {
    const { s, g } = companyAttackSetup()
    s.regions.bengal.unrest = 0
    s.armies.bengal.commander = null
    s.offices.military_affairs.holder = 2
    run(g)
    expect(s.pending!.player).toBe(2)
    const t0 = s.players.map((p) => p.trophies)
    const r = apply(s, legalActions(s)[0]!).state
    expect(r.players.map((p) => p.trophies)).toEqual(t0)
    // now Military Affairs vacant too
    const t2 = companyAttackSetup()
    t2.s.regions.bengal.unrest = 0
    t2.s.armies.bengal.commander = null
    t2.s.offices.military_affairs.holder = null
    run(t2.g)
    expect(t2.s.pending!.player).toBe(t2.s.chairman)
  })
  it('Secondary Rebellions: every other region with unrest, Bombay Commander first; strength = unrest (x2 with Sepoy Recruitment)', () => {
    const { s, g } = setup({ scenario: '1813', stack: ['punjab_turmoil', 'punjab_crisis', 'delhi_crisis'] })
    // 1813: bombay, madras, bengal Company-controlled
    s.elephant = { region: 'maratha', facing: 'bengal' }
    s.regions.maratha.tower = 0
    s.regions.maratha.flag = null
    s.regions.bengal.unrest = 0
    for (const p of ['bombay', 'madras', 'bengal'] as Presidency[]) s.armies[p] = { commander: null, pieces: [{ kind: 'regiment', exhausted: false }, { kind: 'regiment', exhausted: false }] }
    s.regions.bombay.unrest = 2
    s.regions.madras.unrest = 3
    s.company.passedLaws.push('law_sepoy_recruitment')
    // replace the stack tile by a crisis -1 -> modifier -1: use delhi_crisis (+0): attacker maratha 0 + 0 + unrest 0 => strength 0, defended.
    s.events.stack = ['delhi_crisis', 'punjab_crisis', 'delhi_crisis']
    run(g)
    // bombay unrest 2 => strength 4 vs 2 regiments => lost (auto, ready 2 < 4); madras unrest 3 => strength 6 => lost
    expect(s.regions.bombay.controlled).toBe(false)
    expect(s.regions.madras.controlled).toBe(false)
    expect(s.company.regionsLostThisTurn).toBe(2)
    const text = s.log.map((l) => l.text).join('\n')
    expect(text.indexOf('REGION LOSS: Bombay')).toBeLessThan(text.indexOf('REGION LOSS: Madras'))
  })
  it('without Sepoy Recruitment unrest counts once', () => {
    const { s, g } = setup({ scenario: '1813', stack: ['delhi_crisis', 'punjab_crisis', 'delhi_crisis'] })
    s.elephant = { region: 'maratha', facing: 'bengal' }
    s.regions.maratha.tower = 0
    s.regions.maratha.flag = null
    s.regions.bengal.unrest = 0
    s.armies.bombay = { commander: null, pieces: [{ kind: 'regiment', exhausted: false }, { kind: 'regiment', exhausted: false }] }
    s.regions.bombay.unrest = 2
    run(g)
    // strength 2 vs 2 regiments: held; unrest removed
    expect(s.regions.bombay.controlled).toBe(true)
    expect(s.regions.bombay.unrest).toBe(0)
    expect(s.armies.bombay.pieces.every((p) => p.exhausted)).toBe(true)
  })
})

describe('Foreign Invasion (p33)', () => {
  it('storm-linked regions are invaded with a die roll; success closes orders, strips flags and sets strength to half the roll', () => {
    const { s, g } = setup({ scenario: '1710', stack: ['maratha_foreign_invasion', 'punjab_crisis', 'delhi_crisis'], dice: [3 /* storm die face 3 = WSE */, 5, 6, 1] })
    // events: face forced 4 (one event). inside foreign invasion the storm die is rolled: d6 = 3 => index 2 => E => bengal only
    // so dice: storm 3 -> face index 2 (E): Bengal, invasion roll 5
    s.regions.bengal.tower = 1
    s.regions.bengal.flag = { kind: 'capital', color: 0 }
    s.regions.delhi.flag = { kind: 'dominated', capital: 'bengal', color: 0 }
    s.regions.punjab.flag = null
    s.regions.maratha.flag = null
    run(g)
    expect(s.regions.bengal.tower).toBe(2) // half of 5, rounded down
    expect(s.regions.bengal.flag).toBeNull()
    expect(s.regions.delhi.flag).toBeNull()
    expect(s.orders.bengal_1!.closed && s.orders.bengal_2!.closed).toBe(true)
  })
  it('no storm face: the region pictured on the top of the stack is invaded', () => {
    const { s, g } = setup({ scenario: '1710', stack: ['maratha_foreign_invasion', 'madras_windfall', 'delhi_crisis'], dice: [5 /* face index 4: blank */, 6] })
    s.regions.madras.tower = 1
    s.regions.madras.flag = null
    run(g)
    expect(s.regions.madras.tower).toBe(3)
  })
  it('against a Company region: Commander defends; failure to defend = Region Loss with tower = half the roll', () => {
    const { s, g } = setup({ scenario: '1758', stack: ['maratha_foreign_invasion', 'punjab_crisis', 'delhi_crisis'], dice: [3 /* E */, 6, 2, 2] })
    s.armies.bengal = { commander: 1, pieces: [{ kind: 'regiment', exhausted: false }, { kind: 'officer', owner: 2, exhausted: false }] }
    s.regions.bengal.unrest = 0
    s.players[1]!.trophies = 0
    run(g)
    expect(s.regions.bengal.controlled).toBe(false)
    expect(s.regions.bengal.tower).toBe(3)
    expect(s.regions.bengal.flag).toBeNull()
    expect(s.armies.bengal.pieces.filter((p) => p.kind === 'officer')).toHaveLength(1) // rout roll 2 keeps it
  })
  it('Elephant redirect when fully within an invaded Company region', () => {
    const { s, g } = setup({ scenario: '1758', stack: ['maratha_foreign_invasion', 'mysore_crisis', 'delhi_crisis'], dice: [3, 1] })
    s.elephant = { region: 'bengal', facing: null }
    s.armies.bengal = { commander: null, pieces: [{ kind: 'regiment', exhausted: false }, { kind: 'regiment', exhausted: false }] }
    run(g)
    expect(s.regions.bengal.controlled).toBe(true)
    expect(s.elephant.region).toBe('mysore')
  })
  it('foreignInvasionByStormAuto: no storm means no invasion (War Against France)', () => {
    const { s, g } = setup({ scenario: '1758', stack: ['punjab_crisis'], dice: [5] })
    expect(foreignInvasionByStormAuto(g)).toEqual([])
    expect(s.regions.bengal.controlled).toBe(true)
  })
})

describe('Leader rebellion in a Company region', () => {
  it('Elephant fully within a Company region that falls to a Leader rebellion: March (Elephant redirect)', () => {
    const { s, g } = setup({ scenario: '1758', stack: ['hyderabad_leader', 'mysore_crisis', 'delhi_crisis'] })
    // hyderabad_leader +4 picturing... flipped tile hyderabad_leader; new top mysore_crisis => Mysore. Make Mysore Company-controlled.
    s.regions.mysore.controlled = true
    s.regions.mysore.presidency = 'madras'
    s.regions.mysore.tower = 0
    s.regions.mysore.loot = 'controlled'
    s.armies.madras = { commander: null, pieces: [] }
    s.elephant = { region: 'mysore', facing: null }
    run(g)
    expect(s.regions.mysore.controlled).toBe(false)
    expect(s.elephant.facing).not.toBeNull() // redirected: no longer fully within the lost region
    expect(inv(s)).toEqual([])
  })
})

describe('whole phase', () => {
  it('flows through multiple events and finishes the phase', () => {
    const { s, g } = setup({ face: 3 /* WSE */, events: 3, stack: ['punjab_turmoil', 'delhi_turmoil', 'bombay_turmoil', 'maratha_turmoil', 'madras_windfall'] })
    run(g)
    expect(s.ext.next).toBe('parliament')
    expect(s.events.discard).toEqual(['punjab_turmoil', 'delhi_turmoil', 'bombay_turmoil'])
  })
  it('every pending decision has legal options across random rigged states', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const s = newGame({ scenario: (['1710', '1758', '1813'] as const)[seed % 3]!, players: 3 + (seed % 4), seed })
      s.pending = null
      s.phase = 'events'
      s.step = 'start'
      s.ctx = {}
      s.ext.events = { forcedFace: 3, forcedEvents: 3 }
      for (const r of REGIONS) {
        if (s.regions[r].controlled) s.regions[r].unrest = seed % 4
      }
      const g = new Game(s)
      run(g)
      let cur = s
      for (let i = 0; i < 50 && cur.pending && cur.phase === 'events'; i++) {
        const opts = legalActions(cur)
        expect(opts.length).toBeGreaterThan(0)
        cur = apply(cur, opts[opts.length % (i + 1)]!).state
        expect(inv(cur)).toEqual([])
      }
      void (null as unknown as RegionId)
    }
  })
})
void runEvents
void logText

describe('stress: random political states', () => {
  it('never throws, never dead-ends and keeps invariants over 400 random Events phases', () => {
    let rs = 99
    const rnd = (n: number) => ((rs = (Math.imul(rs, 1664525) + 1013904223) >>> 0), Math.floor((rs / 4294967296) * n))
    let defends = 0
    let losses = 0
    for (let iter = 0; iter < 400; iter++) {
      const s = newGame({ scenario: (['1710', '1758', '1813'] as const)[iter % 3]!, players: 3 + (iter % 4), seed: 1000 + iter })
      s.pending = null
      s.phase = 'events'
      s.step = 'start'
      s.ctx = {}
      s.ext.events = { forcedFace: rnd(6) }
      for (const r of REGIONS) s.regions[r].flag = null
      const free = REGIONS.filter((r) => !s.regions[r].controlled)
      for (let c = 0; c < rnd(4); c++) {
        const cap = free[rnd(free.length)]!
        if (s.regions[cap].flag) continue
        s.regions[cap].flag = { kind: 'capital', color: c }
        for (const n of REGIONS) if (n !== cap && !s.regions[n].controlled && !s.regions[n].flag && rnd(4) === 0) s.regions[n].flag = { kind: 'dominated', capital: cap, color: c }
      }
      tidy(s)
      for (const r of REGIONS) {
        const rg = s.regions[r]
        if (!rg.controlled) rg.tower = rnd(3)
        else rg.unrest = rnd(4)
      }
      for (const id of ORDER_IDS) s.orders[id]!.closed = rnd(3) === 0
      for (const p of ['bombay', 'madras', 'bengal'] as Presidency[]) {
        const pieces: GameState['armies'][Presidency]['pieces'] = []
        for (let i = 0, n = rnd(7); i < n; i++) {
          const k = rnd(3)
          pieces.push(k === 0 ? { kind: 'officer', owner: rnd(3), exhausted: rnd(4) === 0 } : k === 1 ? { kind: 'regiment', exhausted: rnd(4) === 0 } : { kind: 'alliance', id: 'sikhs', exhausted: rnd(2) === 0 })
        }
        s.armies[p].pieces = pieces
        if (rnd(3) === 0) s.armies[p].commander = null
      }
      const er = REGIONS[rnd(8)]!
      const nbs = REGION_DEFS[er].neighborsClockwise
      s.elephant = { region: er, facing: rnd(3) === 0 ? null : nbs[rnd(nbs.length)]! }
      const g = new Game(s)
      s.events.stack = g.shuffle([...Object.keys(EVENT_TILES)])
      s.events.discard = s.events.stack.splice(rnd(15))
      g.goto = (phase) => {
        s.ext.next = phase
        s.phase = 'over'
      }
      const lostBefore = s.company.regionsLostThisTurn
      run(g)
      for (let i = 0; i < 80 && (s as GameState).pending; i++) {
        const p = (s as GameState).pending!
        expect(p.kind).toBe('events_defend')
        defends++
        const h = events.handlers[p.kind]!
        const opts = h.options(g, p)
        expect(opts.length).toBeGreaterThan(0)
        const o = opts[rnd(opts.length)]!
        s.pending = null
        h.apply(g, p, o)
        run(g)
      }
      expect(s.pending).toBeNull()
      expect(s.ext.next).toBe(s.companyFailed ? 'final' : 'parliament')
      expect(inv(s)).toEqual([])
      losses += s.company.regionsLostThisTurn - lostBefore
    }
    expect(defends).toBeGreaterThan(20)
    expect(losses).toBeGreaterThan(20)
  })
})
import { EVENT_TILES, REGION_DEFS } from '../src/data/index.js'
import events from '../src/phases/events.js'
import { tidyEmpires } from '../src/phases/events_core.js'
function tidy(s: GameState) {
  tidyEmpires(new Game(s))
}

describe('review fixes', () => {
  it('storm die faces drive the number of events (blank faces: 4; three storms: 1; 3S: 3)', () => {
    const run4 = (face: number) => {
      const s = newGame({ scenario: '1758', players: 4, seed: 5 })
      s.pending = null
      s.phase = 'events'
      s.step = 'start'
      s.ctx = {}
      s.ext.events = { forcedFace: face }
      s.events.stack = [...FILL, ...FILL, ...FILL]
      s.events.discard = []
      const g = new Game(s)
      g.goto = (phase) => {
        s.ext.next = phase
        s.phase = 'over'
      }
      run(g)
      return s.events.discard.length
    }
    expect(run4(4)).toBe(4)
    expect(run4(5)).toBe(4)
    expect(run4(3)).toBe(1)
    expect(run4(1)).toBe(3)
    expect(run4(0)).toBe(2)
    expect(run4(2)).toBe(2)
  })
  it('the Company conquering a region redirects an Elephant standing in it (p23)', async () => {
    const { formGovernorship } = await import('../src/ops/region_control.js')
    const s = newGame({ scenario: '1710', players: 4, seed: 3 })
    const g = new Game(s)
    s.regions.mysore.controlled = false
    s.elephant = { region: 'mysore', facing: 'bombay' }
    formGovernorship(g, 'mysore', 'madras')
    expect(s.elephant).toEqual({ region: 'mysore', facing: null })
    s.regions.hyderabad.controlled = false
    s.elephant = { region: 'hyderabad', facing: null }
    formGovernorship(g, 'hyderabad', 'madras')
    expect(s.elephant).toEqual({ region: 'hyderabad', facing: null })
  })
})
