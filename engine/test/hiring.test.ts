import { describe, expect, it } from 'vitest'
import { apply, legalActions, newGame, run } from '../src/engine.js'
import { Game } from '../src/game.js'
import { checkInvariants } from '../src/invariants.js'
import { piecesOnBoard } from '../src/mech/basic.js'
import { beginHire, hireActive } from '../src/phases/contracts.js'
import type { Action, GameState, OfficeId } from '../src/types.js'

const ALL = (Object.keys(newGame({ scenario: '1710', players: 4, seed: 1 }).offices) as OfficeId[])

/** Blank-slate 4-player state in the Hiring phase: all offices vacant, no pieces anywhere. */
function blank(n = 4, scenario: '1710' | '1813' = '1710'): GameState {
  const s = newGame({ scenario, players: n, seed: 3 })
  for (const o of ALL) {
    s.offices[o].holder = null
    s.offices[o].fatigue = 0
  }
  s.chairman = null
  s.chairmanShare = false
  s.formerChairman = 0
  s.court = []
  s.stock = [null, null, null, null, null]
  s.writers = { bombay: [], madras: [], bengal: [] }
  s.officersInTraining = []
  s.pensioners = []
  s.prizes = s.prizes.map(() => [])
  for (const a of Object.values(s.armies)) {
    a.commander = null
    a.pieces = a.pieces.filter((p) => p.kind !== 'officer')
  }
  for (const o of Object.values(s.orders)) o.writer = null
  for (const p of s.players) p.firm = null
  s.debtorsPrison = []
  s.pending = null
  s.phase = 'hiring'
  s.step = 'start'
  s.ctx = {}
  s.ext = {}
  return s
}
function go(s: GameState): GameState {
  run(new Game(s))
  return s
}
const pick = (s: GameState, pred: (a: Action) => boolean): Action => {
  const a = legalActions(s).find(pred)
  if (!a) throw new Error('no such option: ' + JSON.stringify(legalActions(s)))
  return a
}
const step = (s: GameState, a: Action) => apply(s, a).state

describe('hiring: chairman election', () => {
  it('needs a pure majority; support accumulates and ends the election immediately', () => {
    // rulebook p15: 5 shares, 3 are needed. Blue (0) former chairman holds 1, Yellow(1) 2, Pink(2) 2... Yellow wins with Pink's support
    let s = blank()
    s.court = [0, 1, 1, 2, 2]
    s = go(s)
    expect(s.pending!.kind).toBe('hiring_vote')
    expect(s.pending!.data.required).toBe(3)
    // voters clockwise from former chairman 0: 0,1,2
    s = step(s, { type: 'hiring_vote', player: 0, candidate: null })
    s = step(s, { type: 'hiring_vote', player: 1, candidate: 1 })
    expect(s.chairman).toBeNull()
    s = step(s, { type: 'hiring_vote', player: 2, candidate: 1 })
    expect(s.chairman).toBe(1)
    expect(s.chairmanShare).toBe(true)
    expect(s.court.filter((x) => x === 1)).toHaveLength(1) // one share moved to the Chairman slot
    expect(s.court).toHaveLength(4)
    expect(checkInvariants(s)).toEqual([])
  })
  it('falls back to the former Chairman picking anyone with a share, incl. themselves', () => {
    let s = blank()
    s.court = [0, 1, 2, 3]
    s = go(s)
    for (const p of [0, 1, 2, 3]) s = step(s, { type: 'hiring_vote', player: p, candidate: p })
    expect(s.pending!.kind).toBe('hiring_fallback')
    expect(s.pending!.player).toBe(0)
    expect(legalActions(s)).toHaveLength(4)
    s = step(s, { type: 'hiring_fallback', player: 0, candidate: 0 })
    expect(s.chairman).toBe(0)
  })
  it('cannot support a player without shares', () => {
    let s = blank()
    s.court = [0, 1]
    s = go(s)
    expect(() => apply(s, { type: 'hiring_vote', player: 0, candidate: 3 })).toThrow()
  })
  it('empty court: former chairman becomes chairman automatically using a supply piece', () => {
    const s = go(blank())
    expect(s.chairman).toBe(0)
    expect(s.offices.chairman.holder).toBe(0)
    expect(s.chairmanShare).toBe(true)
    expect(s.court).toHaveLength(0)
  })
  it('empty court with an empty supply takes a piece from a prize', () => {
    const s = blank()
    // put all 18 of player 0's pieces on prize 0
    s.prizes[s.prizes.length - 1] = Array(18).fill(0)
    const vp = s.players[0]!.vp
    go(s)
    expect(s.chairman).toBe(0)
    expect(s.players[0]!.vp).toBeLessThan(vp)
    expect(piecesOnBoard(s, 0)).toBe(18)
  })
  it('empty court with no piece at all: no Chairman, everything dependent is skipped', () => {
    const s = blank()
    s.prizes[0] = []
    s.debtorsPrison = Array(18).fill(0)
    go(s)
    expect(s.chairman).toBeNull()
    expect(s.phase).not.toBe('hiring')
    expect(s.offices.chairman.holder).toBeNull()
  })
  it('a single share-holder becomes Chairman without any decision', () => {
    let s = blank()
    s.court = [2, 2, 2]
    s = go(s)
    expect(s.chairman).toBe(2)
    expect(s.court).toHaveLength(2)
  })
  it('the share moved to the Chairman slot is an immature one when possible', () => {
    let s = blank()
    s.court = [1, 1, 2]
    s.immatureShares = [1]
    s = go(s)
    s = step(s, { type: 'hiring_vote', player: 1, candidate: 1 })
    expect(s.chairman).toBe(1)
    expect(s.immatureShares).toEqual([])
    expect(s.court.filter((x) => x === 1)).toHaveLength(1)
  })
})

describe('hiring: single-pool offices', () => {
  it('Manager of Shipping: chairman hires any writer; no writers => skipped', () => {
    let s = blank()
    s.chairman = 0
    s.chairmanShare = true
    s.offices.chairman.holder = 0
    s.writers.bombay = [1, 2]
    s.writers.madras = [1]
    s = go(s)
    // DoT first (order 2): no officeholders except chairman => any writer
    expect(s.pending!.kind).toBe('hiring_pick')
    expect(s.pending!.data.office).toBe('director_of_trade')
    expect(legalActions(s)).toHaveLength(3) // player1 bombay, player2 bombay, player1 madras
    s = step(s, pick(s, (a) => a.candidate.owner === 2))
    expect(s.offices.director_of_trade.holder).toBe(2)
    expect(s.writers.bombay).toEqual([1])
    expect(s.pending!.data.office).toBe('manager_of_shipping')
  })
  it('hirer vacant => office skipped (no president without a DoT or GG)', () => {
    let s = blank()
    s.chairman = 0
    s.chairmanShare = true
    s.offices.chairman.holder = 0
    // no writers and no officeholders: everything skipped
    s = go(s)
    expect(s.phase).toBe('operation')
    expect(s.offices.president_bombay.holder).toBeNull()
  })
  it('Military Affairs preference: commander > officer > officer-in-training', () => {
    const base = () => {
      const s = blank()
      s.chairman = 0
      s.chairmanShare = true
      s.offices.chairman.holder = 0
      return s
    }
    let s = base()
    s.armies.bombay.commander = 1
    s.armies.madras.pieces.push({ kind: 'officer', owner: 2, exhausted: false })
    s.officersInTraining = [3]
    s.offices.director_of_trade.inPlay = false
    s.offices.manager_of_shipping.inPlay = false
    s = go(s)
    // the only Commander is hired automatically
    expect(s.offices.military_affairs.holder).toBe(1)
    expect(s.armies.bombay.commander).toBeNull()
    // no commander: officers (any army)
    let t = base()
    t.armies.madras.pieces.push({ kind: 'officer', owner: 2, exhausted: false }, { kind: 'officer', owner: 3, exhausted: true })
    t.officersInTraining = [3]
    t.offices.director_of_trade.inPlay = false
    t.offices.manager_of_shipping.inPlay = false
    t = go(t)
    expect(t.pending!.data.office).toBe('military_affairs')
    expect(legalActions(t).map((a) => a.candidate.kind)).toEqual(['officer', 'officer'])
    t = step(t, legalActions(t)[0]!)
    expect(t.offices.military_affairs.holder).toBe(2)
    // no officers: officers-in-training
    let u = base()
    u.officersInTraining = [3, 2]
    u.offices.director_of_trade.inPlay = false
    u.offices.manager_of_shipping.inPlay = false
    u = go(u)
    expect(legalActions(u).map((a) => a.candidate.kind)).toEqual(['oit', 'oit'])
  })
})

describe('hiring: promotions and nepotism (rulebook p16 example)', () => {
  /** Pink(2)=chairman. Military Affairs(0, Yellow), Manager of Shipping(1, Blue), DoT vacant. */
  function setup() {
    const s = blank(3)
    s.chairman = 2
    s.chairmanShare = true
    s.offices.chairman.holder = 2
    s.offices.military_affairs.holder = 0
    s.offices.manager_of_shipping.holder = 1
    s.offices.manager_of_shipping.fatigue = 2
    s.offices.president_bombay.holder = 2 // Pink also holds a President => nepotism pool has own members
    return s
  }
  it('promotes another family: fatigue moves, old office goes vacant and is re-hired later in the phase', () => {
    let s = go(setup())
    expect(s.pending!.data.office).toBe('director_of_trade')
    // candidates: Military Affairs (0), Manager of Shipping (1), President of Bombay (2: own)
    expect(legalActions(s)).toHaveLength(3)
    s = step(s, pick(s, (a) => a.candidate.office === 'manager_of_shipping'))
    expect(s.offices.director_of_trade.holder).toBe(1)
    expect(s.offices.director_of_trade.fatigue).toBe(2)
    expect(s.offices.manager_of_shipping.holder).toBeNull()
    expect(s.offices.manager_of_shipping.fatigue).toBe(0)
    // Manager of Shipping then needs a writer; none => skipped, phase continues on to the President hires
    expect(s.pending?.data.office).not.toBe('manager_of_shipping')
  })
  it('own candidate needs consent of every other player in the pool; refusal bars own candidates', () => {
    let s = go(setup())
    s = step(s, pick(s, (a) => a.candidate.office === 'president_bombay')) // nepotism: Pink's own
    expect(s.pending!.kind).toBe('hiring_consent')
    expect(s.pending!.player).toBe(0)
    s = step(s, { type: 'hiring_consent', player: 0, consent: true })
    expect(s.pending!.kind).toBe('hiring_consent')
    expect(s.pending!.player).toBe(1)
    s = step(s, { type: 'hiring_consent', player: 1, consent: false })
    // back to picking with own candidates barred
    expect(s.pending!.kind).toBe('hiring_pick')
    const opts = legalActions(s)
    expect(opts.every((a) => a.candidate.owner !== 2)).toBe(true)
    expect(opts).toHaveLength(2)
    expect(() => apply(s, { type: 'hiring_pick', player: 2, candidate: { kind: 'office', office: 'president_bombay', owner: 2 } })).toThrow()
  })
  it('unanimous consent installs the own family member and frees their old office', () => {
    let s = go(setup())
    s = step(s, pick(s, (a) => a.candidate.office === 'president_bombay'))
    s = step(s, { type: 'hiring_consent', player: 0, consent: true })
    s = step(s, { type: 'hiring_consent', player: 1, consent: true })
    expect(s.offices.director_of_trade.holder).toBe(2)
    expect(s.offices.president_bombay.holder).toBeNull()
  })
  it('a single-owner pool needs no consent even for own members', () => {
    let s = blank(3)
    s.chairman = 2
    s.chairmanShare = true
    s.offices.chairman.holder = 2
    s.writers.bombay = [2, 2]
    s.offices.manager_of_shipping.inPlay = true
    s.offices.director_of_trade.inPlay = false
    s = go(s)
    expect(s.offices.manager_of_shipping.holder).toBe(2)
    expect(s.writers.bombay).toEqual([2])
  })
})

describe('hiring: presidents, governors, governor general', () => {
  it('President: DoT hires a writer of that Presidency or a Governor of it; promoted Governor is replaced later', () => {
    let s = blank(4)
    s.chairman = 0
    s.chairmanShare = true
    s.offices.chairman.holder = 0
    s.offices.director_of_trade.holder = 1
    s.offices.manager_of_shipping.inPlay = false
    s.regions.punjab.controlled = true
    s.regions.punjab.presidency = 'bengal'
    s.offices.governor_punjab.inPlay = true
    s.offices.governor_punjab.holder = 3
    s.writers.bengal = [2]
    s.writers.bombay = [3]
    s = go(s)
    // military affairs: nobody => skipped. president_bombay: writer 3 only => auto
    expect(s.offices.president_bombay.holder).toBe(3)
    expect(s.offices.president_madras.holder).toBeNull()
    expect(s.pending!.data.office).toBe('president_bengal')
    const opts = legalActions(s)
    expect(opts.map((a) => a.candidate.kind).sort()).toEqual(['office', 'writer'])
    s = step(s, pick(s, (a) => a.candidate.office === 'governor_punjab'))
    expect(s.offices.president_bengal.holder).toBe(3)
    // vacated Governor of Punjab is re-hired later in the same phase by the President of Bengal from Bengal's writers
    expect(s.offices.governor_punjab.holder).toBe(2)
    expect(s.writers.bengal).toEqual([])
  })
  it('Governor: President hires a writer or officer, never a Commander', () => {
    let s = blank(4)
    s.chairman = 0
    s.chairmanShare = true
    s.offices.chairman.holder = 0
    s.offices.director_of_trade.holder = 1
    s.offices.president_bombay.holder = 2
    s.offices.manager_of_shipping.inPlay = false
    s.offices.president_madras.inPlay = false
    s.offices.president_bengal.inPlay = false
    s.offices.military_affairs.inPlay = false
    s.offices.governor_bombay.inPlay = true
    s.writers.bombay = [3]
    s.armies.bombay.commander = 0
    s.armies.bombay.pieces.push({ kind: 'officer', owner: 1, exhausted: false })
    s = go(s)
    expect(s.pending!.kind).toBe('hiring_pick')
    expect(s.pending!.player).toBe(2)
    const opts = legalActions(s)
    expect(opts.map((a) => a.candidate.kind).sort()).toEqual(['officer', 'writer'])
    s = step(s, pick(s, (a) => a.candidate.kind === 'officer'))
    expect(s.offices.governor_bombay.holder).toBe(1)
    expect(s.armies.bombay.pieces.some((p) => p.kind === 'officer')).toBe(false)
    expect(s.armies.bombay.commander).toBe(0)
  })
  it('Governor General (1813): hired by the Chairman from any office but the Chairman; hires Presidents', () => {
    let s = blank(4, '1813')
    s.chairman = 0
    s.chairmanShare = true
    s.offices.chairman.holder = 0
    s.offices.manager_of_shipping.holder = 1
    s.offices.military_affairs.holder = 2
    s.offices.superintendent_china.inPlay = false
    s.writers.madras = [3]
    s = go(s)
    expect(s.pending!.data.office).toBe('governor_general')
    expect(legalActions(s)).toHaveLength(2)
    s = step(s, pick(s, (a) => a.candidate.office === 'military_affairs'))
    expect(s.offices.governor_general.holder).toBe(2)
    // GG (player 2) hires presidents
    expect(s.offices.president_madras.holder).toBe(3)
  })
})

describe('hiring: immediate hire (China)', () => {
  it('beginHire resolves at once when there is one candidate', () => {
    const s = blank(3)
    s.phase = 'operation'
    s.chairman = 0
    s.chairmanShare = true
    s.offices.chairman.holder = 0
    s.offices.superintendent_china.inPlay = true
    s.writers.bengal = [1]
    const g = new Game(s)
    beginHire(g, 'superintendent_china')
    expect(hireActive(g)).toBe(false)
    expect(s.offices.superintendent_china.holder).toBe(1)
  })
  it('beginHire pends when the Chairman must choose, then completes after the answer', () => {
    let s = blank(3)
    s.phase = 'operation'
    s.chairman = 0
    s.chairmanShare = true
    s.offices.chairman.holder = 0
    s.offices.superintendent_china.inPlay = true
    s.writers.bengal = [1, 2]
    const g = new Game(s)
    beginHire(g, 'superintendent_china')
    expect(hireActive(g)).toBe(true)
    expect(s.pending!.kind).toBe('hiring_pick')
    s = structuredClone(s)
    s = apply(s, legalActions(s)[1]!).state
    expect(new Game(s) && hireActive(new Game(s))).toBe(false)
    expect(s.offices.superintendent_china.holder).toBe(2)
  })
  it('beginHire with no candidates leaves the office vacant and inactive', () => {
    const s = blank(3)
    s.phase = 'operation'
    s.chairman = 0
    s.offices.chairman.holder = 0
    s.offices.superintendent_china.inPlay = true
    const g = new Game(s)
    beginHire(g, 'superintendent_china')
    expect(hireActive(g)).toBe(false)
    expect(s.offices.superintendent_china.holder).toBeNull()
  })
})
