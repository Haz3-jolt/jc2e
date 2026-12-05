// Sentence-level conformance tests for rules p14-16 (III. Hiring). Checklist: NOTES/conformance_hiring.md (item ids H1..).
import { describe, expect, it } from 'vitest'
import { apply, legalActions, legalSideActions, newGame, run } from '../../src/engine.js'
import { Game } from '../../src/game.js'
import { checkInvariants } from '../../src/invariants.js'
import { piecesOnBoard, sharesOf, totalShares } from '../../src/mech/basic.js'
import type { Action, GameState, OfficeId } from '../../src/types.js'

const ALL = Object.keys(newGame({ scenario: '1710', players: 4, seed: 1 }).offices) as OfficeId[]

/** Blank-slate state in the Hiring phase (step 'start', not yet run): every office vacant, no pieces anywhere. */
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
  s.immatureShares = []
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
const go = (s: GameState): GameState => (run(new Game(s)), s)
const withChairman = (s: GameState, p = 0): GameState => {
  s.chairman = p
  s.chairmanShare = true
  s.offices.chairman.holder = p
  return s
}
/** Take every currently vacant office except the listed ones out of play, so only those are hired. */
const focus = (s: GameState, ...keep: OfficeId[]): GameState => {
  for (const o of ALL) if (o !== 'chairman' && s.offices[o].holder === null && !keep.includes(o)) s.offices[o].inPlay = false
  return s
}
const step = (s: GameState, a: Action) => apply(s, a).state
const opts = (s: GameState) => legalActions(s)
const pool = (s: GameState) => opts(s).map((a) => a.candidate as { kind: string; owner: number; office?: string; presidency?: string; exhausted?: boolean })
const pickBy = (s: GameState, pred: (c: any) => boolean): Action => {
  const a = opts(s).find((x) => pred(x.candidate))
  if (!a) throw new Error('no such option: ' + JSON.stringify(opts(s)))
  return a
}
const pendingOffice = (s: GameState): string | undefined => s.pending?.data.office as string | undefined
const sorted = (xs: string[]) => [...xs].sort()

// ── H1-H6: general procedure ────────────────────────────────────────────────
describe('H general hiring procedure (p14)', () => {
  it('H1 offices are hired in ascending order of the number on the card back (Chairman 1, DoT 2, Shipping 3, Military 4, Presidents 5-7, China 8, Governors 9-16)', () => {
    const s = blank(4)
    withChairman(s, 0)
    s.regions.punjab.controlled = true
    s.regions.punjab.presidency = 'bengal'
    s.offices.governor_punjab.inPlay = true
    s.offices.governor_bombay.inPlay = true
    s.offices.superintendent_china.inPlay = true
    // writers 1,2 (two owners => every office has a real choice), officers 1,2, commanders 1,2
    s.writers = { bombay: [1, 2], madras: [1, 2], bengal: [1, 2] }
    s.armies.bombay.commander = 1
    s.armies.madras.commander = 2
    s.armies.bombay.pieces.push({ kind: 'officer', owner: 1, exhausted: false }, { kind: 'officer', owner: 2, exhausted: false })
    let t = go(s)
    const seen: string[] = []
    for (let i = 0; i < 40 && t.pending; i++) {
      seen.push(pendingOffice(t) ?? "")
      const a = opts(t)[0]!
      t = step(t, a)
      if (t.pending?.kind === 'hiring_consent') t = step(t, { type: 'hiring_consent', player: t.pending.player!, consent: true })
    }
    const order = ['director_of_trade', 'manager_of_shipping', 'military_affairs', 'president_bombay', 'president_madras', 'president_bengal', 'superintendent_china', 'governor_bombay', 'governor_punjab']
    const firsts = seen.filter((o, i) => o && seen.indexOf(o) === i)
    const rank = (o: string) => order.indexOf(o)
    expect(firsts.map(rank)).toEqual([...firsts.map(rank)].sort((a, b) => a - b))
    expect(firsts.slice(0, 3)).toEqual(['director_of_trade', 'manager_of_shipping', 'military_affairs'])
  })
  it('H1b Chairman (order 1) is hired before every other office, even those listed earlier in the state', () => {
    let s = blank(3)
    s.court = [0, 1, 1]
    s.writers.bombay = [1, 2]
    s.offices.president_bombay.inPlay = false
    s = go(s)
    expect(s.pending!.kind).toBe('hiring_vote')
    s = step(s, { type: 'hiring_vote', player: 0, candidate: 1 })
    s = step(s, { type: 'hiring_vote', player: 1, candidate: 1 })
    expect(s.chairman).toBe(1)
    // then the new Chairman hires the Director of Trade
    expect(s.pending!.kind).toBe('hiring_pick')
    expect(s.pending!.player).toBe(1)
    expect(pendingOffice(s)).toBe('director_of_trade')
  })
  it('H2 a hire moves the family member to the office and gives the player the card; the piece leaves its old place', () => {
    let s = withChairman(blank(4))
    focus(s, 'manager_of_shipping')
    s.writers = { bombay: [1, 2], madras: [], bengal: [] }
    s = go(s)
    s = step(s, pickBy(s, (c) => c.owner === 2))
    expect(s.offices.manager_of_shipping.holder).toBe(2)
    expect(s.writers.bombay).toEqual([1])
    expect(checkInvariants(s)).toEqual([])
  })
  it('H3 Vacant offices can only be hired by the stated officeholder: nobody else is asked', () => {
    let s = withChairman(blank(4), 3)
    focus(s, 'manager_of_shipping')
    s.writers = { bombay: [1, 2], madras: [], bengal: [] }
    s = go(s)
    expect(s.pending!.player).toBe(3)
    expect(() => apply(s, { type: 'hiring_pick', player: 1, candidate: { kind: 'writer', presidency: 'bombay', owner: 1 } })).toThrow()
  })
  it('H4 only offices that are in play (printed on the board) are hired', () => {
    let s = withChairman(blank(4))
    s.writers.bombay = [1, 2]
    s.offices.superintendent_china.inPlay = false // China not yet open
    for (const o of ALL) if (o !== 'chairman' && o !== 'manager_of_shipping') s.offices[o].inPlay = false
    s = go(s)
    expect(pendingOffice(s)).toBe('manager_of_shipping')
    s = step(s, opts(s)[0]!)
    expect(s.offices.superintendent_china.holder).toBeNull()
    expect(s.offices.governor_bombay.holder).toBeNull()
  })
  it('H5 hiring phase with nothing vacant moves straight on', () => {
    const s = blank(4)
    for (const o of ALL) {
      if (s.offices[o].inPlay) s.offices[o].holder = 0
    }
    s.chairman = 0
    s.chairmanShare = true
    go(s)
    expect(s.phase).not.toBe('hiring')
    expect(s.pending?.kind === undefined || !s.pending.kind.startsWith('hiring_')).toBe(true)
  })
})

// ── H10-H14: nepotism ───────────────────────────────────────────────────────
describe('H nepotism (p14)', () => {
  /** p16 example. Pink 0: Chairman, President of Bombay, Military Affairs. Yellow 1: President of Madras. Blue 2: Manager of Shipping (fatigue 2). DoT vacant. */
  function example() {
    const s = blank(3)
    withChairman(s, 0)
    s.offices.president_bombay.holder = 0
    s.offices.military_affairs.holder = 0
    s.offices.president_madras.holder = 1
    s.offices.manager_of_shipping.holder = 2
    s.offices.manager_of_shipping.fatigue = 2
    focus(s, 'director_of_trade', 'manager_of_shipping')
    return s
  }
  it('H10 p16 example: the DoT candidates are every officeholder except the Chairman (4 cards here)', () => {
    const s = go(example())
    expect(pendingOffice(s)).toBe('director_of_trade')
    expect(pool(s).map((c) => c.office).sort()).toEqual(['manager_of_shipping', 'military_affairs', 'president_bombay', 'president_madras'])
  })
  it('H11 p16 example: promoting your own Military Affairs needs the consent of BOTH Yellow and Blue; they withhold -> own members are barred', () => {
    let s = go(example())
    s = step(s, pickBy(s, (c) => c.office === 'military_affairs'))
    expect(s.pending!.kind).toBe('hiring_consent')
    const first = s.pending!.player!
    expect([1, 2]).toContain(first)
    s = step(s, { type: 'hiring_consent', player: first, consent: false })
    // withheld: Pink must pick another candidate (not her own); nothing was hired
    expect(s.offices.director_of_trade.holder).toBeNull()
    expect(s.pending!.kind).toBe('hiring_pick')
    expect(pool(s).every((c) => c.owner !== 0)).toBe(true)
  })
  it('H12 p16 example: Pink promotes the Manager of Shipping; fatigue moves, Shipping card goes to the vacant stack (and is hired later)', () => {
    let s = go(example())
    s = step(s, pickBy(s, (c) => c.office === 'manager_of_shipping'))
    expect(s.offices.director_of_trade.holder).toBe(2)
    expect(s.offices.director_of_trade.fatigue).toBe(2)
    expect(s.offices.manager_of_shipping.holder).toBeNull()
    expect(s.offices.manager_of_shipping.fatigue).toBe(0)
    expect(s.offices.manager_of_shipping.inPlay).toBe(true)
  })
  it('H13 p16 example with the Consent to Nepotism promise from Blue: Blue is not asked, Yellow still is', () => {
    let s = go(example())
    const card = s.promises.find((c) => c.kind === 'consent_nepotism' && c.guarantor === 2)!
    card.holder = 0
    s = go(s)
    s = step(s, pickBy(s, (c) => c.office === 'military_affairs'))
    expect(s.pending!.kind).toBe('hiring_consent')
    // play the promise (hiring player calls it in while the consent question is pending or before)
    s = step(s, { type: 'call_promise', player: 0, id: card.id })
    // Blue's consent is waived; only Yellow can still block
    let guard = 0
    while (s.pending?.kind === 'hiring_consent') {
      expect(s.pending.player).toBe(1)
      s = step(s, { type: 'hiring_consent', player: 1, consent: true })
      if (++guard > 3) throw new Error('loop')
    }
    expect(s.offices.director_of_trade.holder).toBe(0)
    expect(s.offices.military_affairs.holder).toBeNull()
  })
  it('H14 unanimous consent installs your own family member; every other player in the pool is asked once', () => {
    let s = go(example())
    s = step(s, pickBy(s, (c) => c.office === 'president_bombay'))
    const asked: number[] = []
    while (s.pending?.kind === 'hiring_consent') {
      asked.push(s.pending.player!)
      s = step(s, { type: 'hiring_consent', player: s.pending.player!, consent: true })
    }
    expect(asked.sort()).toEqual([1, 2])
    expect(s.offices.director_of_trade.holder).toBe(0)
    expect(s.offices.president_bombay.holder === 0 || s.offices.president_bombay.holder === null).toBe(true)
  })
  it('H15 nepotism applies only to the hirer\'s own pieces: hiring someone else\'s needs no consent', () => {
    let s = go(example())
    s = step(s, pickBy(s, (c) => c.office === 'president_madras'))
    expect(s.offices.director_of_trade.holder).toBe(1)
  })
  it('H16 a pool made only of the hirer\'s own members needs nobody\'s consent', () => {
    let s = withChairman(blank(3), 0)
    focus(s, 'manager_of_shipping')
    s.writers.bombay = [0, 0]
    s = go(s)
    expect(s.offices.manager_of_shipping.holder).toBe(0)
    expect(s.pending?.kind.startsWith('hiring_') ?? false).toBe(false)
  })
  it('H17 consent is only owed by players who have a candidate in the pool (an uninvolved player is never asked)', () => {
    let s = withChairman(blank(4), 0)
    focus(s, 'manager_of_shipping')
    s.writers.bombay = [0, 1] // player 2, 3 have nothing
    s = go(s)
    s = step(s, pickBy(s, (c) => c.owner === 0))
    expect(s.pending!.kind).toBe('hiring_consent')
    expect(s.pending!.player).toBe(1)
    s = step(s, { type: 'hiring_consent', player: 1, consent: true })
    expect(s.offices.manager_of_shipping.holder).toBe(0)
  })
})

// ── H20-: promotions ────────────────────────────────────────────────────────
describe('H promotions (p14)', () => {
  it('H20 a promoted family member\'s old office card is added to the vacant stack and hired in its ascending place within the same phase', () => {
    let s = withChairman(blank(4), 0)
    s.offices.president_bombay.holder = 2
    s.offices.president_bombay.fatigue = 1
    s.offices.military_affairs.holder = 3
    s.writers.bombay = [1, 3]
    focus(s, 'director_of_trade', 'president_bombay')
    s = go(s)
    expect(pendingOffice(s)).toBe('director_of_trade')
    s = step(s, pickBy(s, (c) => c.office === 'president_bombay'))
    expect(s.offices.director_of_trade.holder).toBe(2)
    // vacated President of Bombay is now hired by the NEW DoT (player 2) from writers
    expect(pendingOffice(s)).toBe('president_bombay')
    expect(s.pending!.player).toBe(2)
  })
  it('H21 fatigue on the previous card is moved to the new office card (added to any fatigue already there)', () => {
    let s = withChairman(blank(4), 0)
    s.offices.manager_of_shipping.holder = 1
    s.offices.manager_of_shipping.fatigue = 3
    s.offices.military_affairs.holder = 2
    focus(s, 'director_of_trade', 'manager_of_shipping')
    s = go(s)
    s = step(s, pickBy(s, (c) => c.office === 'manager_of_shipping'))
    expect(s.offices.director_of_trade.fatigue).toBe(3)
    expect(s.offices.manager_of_shipping.fatigue).toBe(0)
  })
  it('H22 the vacated card is hired later even for a promotion into a LOWER-numbered office (Governor General case)', () => {
    let s = blank(4, '1813')
    withChairman(s, 0)
    s.offices.manager_of_shipping.holder = 1
    s.offices.military_affairs.holder = 2
    s.writers.bombay = [3, 1]
    focus(s, 'governor_general', 'manager_of_shipping')
    s = go(s)
    expect(pendingOffice(s)).toBe('governor_general')
    s = step(s, pickBy(s, (c) => c.office === 'manager_of_shipping'))
    expect(s.offices.governor_general.holder).toBe(1)
    expect(pendingOffice(s)).toBe('manager_of_shipping')
  })
  it('H23 piece accounting stays consistent after a chain of promotions', () => {
    let s = withChairman(blank(4), 0)
    s.offices.president_bombay.holder = 2
    s.writers.bombay = [1, 3]
    s.offices.military_affairs.holder = 3
    const before = [0, 1, 2, 3].map((p) => piecesOnBoard(s, p))
    focus(s, 'director_of_trade', 'president_bombay')
    s = go(s)
    s = step(s, pickBy(s, (c) => c.office === 'president_bombay'))
    s = step(s, opts(s)[0]!)
    expect([0, 1, 2, 3].map((p) => piecesOnBoard(s, p))).toEqual(before)
    expect(checkInvariants(s)).toEqual([])
  })
})

// ── H30-: no candidates or hirer ────────────────────────────────────────────
describe('H no candidates or hirer (p14)', () => {
  it('H30 no eligible candidates: the office is skipped and stays vacant', () => {
    const s = withChairman(blank(4))
    focus(s, 'manager_of_shipping', 'military_affairs')
    go(s)
    expect(s.offices.manager_of_shipping.holder).toBeNull()
    expect(s.offices.military_affairs.holder).toBeNull()
    expect(s.phase).not.toBe('hiring')
  })
  it('H31 an office skipped for lack of candidates is not hired again later in that phase (stays vacant through the turn)', () => {
    let s = withChairman(blank(4))
    focus(s, 'manager_of_shipping', 'military_affairs', 'president_madras')
    s.offices.director_of_trade.holder = 1
    s.writers.madras = [2, 3]
    s = go(s)
    // Military Affairs: no Commander/officer/OIT => skipped. Shipping is not vacant-in-play (focus). President of Madras: DoT 1 hires a writer.
    expect(s.offices.military_affairs.holder).toBeNull()
    expect(pendingOffice(s)).toBe('manager_of_shipping')
    s = step(s, opts(s)[0]!)
    expect(s.offices.president_madras.holder).toBe(3) // the remaining writer, hired automatically by DoT 1
    expect(s.phase).not.toBe('hiring')
    expect(s.offices.military_affairs.holder).toBeNull()
  })
  it('H32 the hirer\'s office is vacant: the office is skipped (no Chairman => nobody hires DoT/Shipping/Military/China; no DoT => no Presidents)', () => {
    const s = blank(4)
    s.court = [] // empty court and
    s.formerChairman = null // no former Chairman: no Chairman can exist
    s.writers = { bombay: [1, 2], madras: [1, 2], bengal: [1, 2] }
    go(s)
    expect(s.offices.chairman.holder).toBeNull()
    expect(s.offices.director_of_trade.holder).toBeNull()
    expect(s.offices.manager_of_shipping.holder).toBeNull()
    expect(s.offices.president_bombay.holder).toBeNull()
    expect(s.phase).not.toBe('hiring')
  })
  it('H33 vacant President => its Governor is skipped', () => {
    let s = withChairman(blank(4), 0)
    s.offices.director_of_trade.holder = 1
    s.writers.bombay = []
    s.armies.bombay.pieces.push({ kind: 'officer', owner: 2, exhausted: false })
    focus(s, 'president_bombay', 'governor_bombay')
    s.offices.governor_bombay.inPlay = true
    go(s)
    // President of Bombay has no candidates (no writer / no governor) => skipped => governor has no hirer
    expect(s.offices.president_bombay.holder).toBeNull()
    expect(s.offices.governor_bombay.holder).toBeNull()
  })
  it('H34 Presidents are skipped when the Director of Trade is vacant', () => {
    const t = withChairman(blank(4), 0)
    t.writers.bombay = [1, 2]
    focus(t, 'president_bombay')
    go(t)
    expect(t.offices.president_bombay.holder).toBeNull()
  })
})

// ── Chairman election ───────────────────────────────────────────────────────
describe('H Chairman (p15)', () => {
  it('H40 p15 example: 5 shares (Blue 1 former Chairman, Yellow 2, Pink 2): 3 are required; Yellow + Pink\'s support elects Yellow', () => {
    // Blue 0 (former), Yellow 1, Pink 2
    let s = blank(3)
    s.court = [0, 1, 1, 2, 2]
    s = go(s)
    expect(s.pending!.kind).toBe('hiring_vote')
    expect(s.pending!.data.required).toBe(3)
    expect(s.log.some((l) => /declares 3 of 5/.test(JSON.stringify(l)))).toBe(true)
    s = step(s, { type: 'hiring_vote', player: 0, candidate: null })
    s = step(s, { type: 'hiring_vote', player: 1, candidate: 1 }) // Yellow supports herself: 2 shares
    expect(s.chairman).toBeNull()
    s = step(s, { type: 'hiring_vote', player: 2, candidate: 1 }) // Pink throws support behind Yellow: 4
    expect(s.chairman).toBe(1)
    expect(s.offices.chairman.holder).toBe(1)
  })
  it('H41 pure majority = more than half: 4 shares -> 3, 5 -> 3, 6 -> 4', () => {
    for (const [court, need] of [[[0, 1, 2, 3], 3], [[0, 0, 1, 2, 3], 3], [[0, 0, 1, 1, 2, 3], 4]] as const) {
      const s = blank(4)
      s.court = [...court]
      go(s)
      expect(s.pending!.data.required).toBe(need)
    }
  })
  it('H42 the election ends the moment a candidate has the required supporting shares (later voters are not asked)', () => {
    let s = blank(4)
    s.court = [0, 1, 1, 1, 2, 3]
    s = go(s)
    expect(s.pending!.data.required).toBe(4)
    s = step(s, { type: 'hiring_vote', player: 0, candidate: 1 }) // 1 share
    s = step(s, { type: 'hiring_vote', player: 1, candidate: 1 }) // +3 => 4: over
    expect(s.chairman).toBe(1)
    expect(s.pending?.kind).not.toBe('hiring_vote')
  })
  it('H43 a player may support themselves with all their shares and win alone if they alone hold a majority', () => {
    let s = blank(3)
    s.court = [2, 2, 2, 0, 1]
    s = go(s)
    s = step(s, { type: 'hiring_vote', player: 0, candidate: null })
    s = step(s, { type: 'hiring_vote', player: 1, candidate: null })
    s = step(s, { type: 'hiring_vote', player: 2, candidate: 2 })
    expect(s.chairman).toBe(2)
  })
  it('H44 any player with a Company share may be a candidate; a player without one cannot', () => {
    const s = go(Object.assign(blank(4), { court: [0, 1, 1] }))
    expect(() => apply(s, { type: 'hiring_vote', player: 0, candidate: 3 })).toThrow()
    expect(() => apply(s, { type: 'hiring_vote', player: 0, candidate: 2 })).toThrow()
    expect(() => apply(s, { type: 'hiring_vote', player: 0, candidate: 1 })).not.toThrow()
  })
  it('H45 the elected Chairman takes the marker and moves ONE of their shares to the Chairman slot; it still counts as a share', () => {
    let s = blank(3)
    s.court = [0, 1, 1, 2, 2]
    s = go(s)
    const total = totalShares(s)
    s = step(s, { type: 'hiring_vote', player: 0, candidate: 1 })
    s = step(s, { type: 'hiring_vote', player: 1, candidate: 1 })
    expect(s.chairman).toBe(1)
    expect(s.chairmanShare).toBe(true)
    expect(s.court).toEqual([0, 1, 2, 2]) // one of Yellow's two moved to the slot
    expect(totalShares(s)).toBe(total)
    expect(sharesOf(s, 1)).toBe(2)
    expect(checkInvariants(s)).toEqual([])
  })
  it('H46 the slot piece cannot be traded or used for firm investment (it is not in the tradable Court shares)', () => {
    let s = blank(3)
    s.court = [1, 2]
    s = go(s)
    s = step(s, { type: 'hiring_vote', player: 1, candidate: 1 }) // 1 of 2 not enough (needs 2)
    s = step(s, { type: 'hiring_vote', player: 2, candidate: 1 })
    expect(s.chairman).toBe(1)
    expect(s.court).toEqual([2])
    // player 1 now owns 1 share (the slot piece) and zero tradable court shares
    const tradable = s.court.filter((x) => x === 1).length
    expect(tradable).toBe(0)
    expect(() => apply(s, { type: 'xfer_share', player: 1, from: 1, to: 2 })).toThrow()
  })
  it('H47 if no candidate gets the support, the former Chairman picks ANY player with a share, including themselves (and the pick needs no Nepotism consent)', () => {
    let s = blank(4)
    s.court = [0, 1, 2, 3]
    s = go(s)
    for (const p of [0, 1, 2, 3]) s = step(s, { type: 'hiring_vote', player: p, candidate: p })
    expect(s.pending!.kind).toBe('hiring_fallback')
    expect(s.pending!.player).toBe(0)
    expect(opts(s).map((a) => a.candidate).sort()).toEqual([0, 1, 2, 3])
    s = step(s, { type: 'hiring_fallback', player: 0, candidate: 0 })
    expect(s.chairman).toBe(0)
    expect(s.pending?.kind).not.toBe('hiring_consent')
  })
  it('H48 fallback pick may be somebody else, and only players holding a share are eligible', () => {
    let s = blank(4)
    s.court = [1, 2, 3, 3]
    s.formerChairman = 0 // holds no share
    s = go(s)
    for (const p of [0, 1, 2, 3]) {
      if (s.pending?.kind !== 'hiring_vote') break
      s = step(s, { type: 'hiring_vote', player: s.pending.player!, candidate: null })
    }
    expect(s.pending!.kind).toBe('hiring_fallback')
    expect(s.pending!.player).toBe(0)
    expect(opts(s).map((a) => a.candidate).sort()).toEqual([1, 2, 3])
    expect(() => apply(s, { type: 'hiring_fallback', player: 0, candidate: 0 })).toThrow()
    s = step(s, { type: 'hiring_fallback', player: 0, candidate: 2 })
    expect(s.chairman).toBe(2)
  })
  it('H49 empty Court: the former Chairman becomes Chairman automatically and places a piece from their supply in the slot', () => {
    const s = blank(3)
    s.formerChairman = 1
    const before = piecesOnBoard(s, 1)
    go(s)
    expect(s.chairman).toBe(1)
    expect(s.chairmanShare).toBe(true)
    expect(s.court).toEqual([])
    expect(piecesOnBoard(s, 1)).toBe(before + 1)
  })
  it('H50 empty Court and empty supply: the piece is taken from a prize if possible', () => {
    const s = blank(3)
    s.formerChairman = 1
    s.prizes[1] = Array(18).fill(1)
    const vp = s.players[1]!.vp
    go(s)
    expect(s.chairman).toBe(1)
    expect(s.prizes[1]!.length).toBe(17)
    expect(s.players[1]!.vp).toBeLessThan(vp)
  })
  it('H51 empty Court, no supply and no prize piece: there is no Chairman', () => {
    const s = blank(3)
    s.formerChairman = 1
    s.debtorsPrison = Array(18).fill(1)
    go(s)
    expect(s.chairman).toBeNull()
    expect(s.offices.chairman.holder).toBeNull()
  })
})

// ── Director of Trade ───────────────────────────────────────────────────────
describe('H Director of Trade (p16)', () => {
  it('H60 any current officeholder except the Chairman or a Governor (Presidents, Shipping, Military, China ok); Commanders/writers/officers are not candidates', () => {
    let s = withChairman(blank(5), 0)
    s.offices.manager_of_shipping.holder = 1
    s.offices.military_affairs.holder = 2
    s.offices.president_bengal.holder = 3
    s.offices.superintendent_china.inPlay = true
    s.offices.superintendent_china.holder = 4
    s.regions.punjab.controlled = true
    s.regions.punjab.presidency = 'bengal'
    s.offices.governor_punjab.inPlay = true
    s.offices.governor_punjab.holder = 2
    s.writers.bombay = [1]
    s.armies.bombay.commander = 4
    s.armies.madras.pieces.push({ kind: 'officer', owner: 3, exhausted: false })
    focus(s, 'director_of_trade')
    s = go(s)
    expect(pendingOffice(s)).toBe('director_of_trade')
    expect(sorted(pool(s).map((c) => c.office!))).toEqual(['manager_of_shipping', 'military_affairs', 'president_bengal', 'superintendent_china'])
    expect(pool(s).every((c) => c.kind === 'office')).toBe(true)
  })
  it('H61 if all offices are vacant, any writer (of any Presidency) can be chosen', () => {
    let s = withChairman(blank(4), 0)
    s.writers = { bombay: [1], madras: [2], bengal: [3, 1] }
    focus(s, 'director_of_trade')
    s = go(s)
    expect(sorted(pool(s).map((c) => `${c.kind}:${c.owner}:${c.presidency}`))).toEqual(['writer:1:bengal', 'writer:1:bombay', 'writer:2:madras', 'writer:3:bengal'])
  })
  it('H62 only Governors and the Chairman holding offices counts as "no officeholder": writers are then eligible', () => {
    let s = withChairman(blank(4), 0)
    s.regions.punjab.controlled = true
    s.regions.punjab.presidency = 'bengal'
    s.offices.governor_punjab.inPlay = true
    s.offices.governor_punjab.holder = 1
    s.writers = { bombay: [2, 3], madras: [], bengal: [] }
    focus(s, 'director_of_trade')
    s = go(s)
    expect(pool(s).every((c) => c.kind === 'writer')).toBe(true)
    expect(pool(s)).toHaveLength(2)
  })
  it('H63 the DoT is hired by the Chairman', () => {
    let s = withChairman(blank(4), 2)
    s.writers = { bombay: [1, 3], madras: [], bengal: [] }
    focus(s, 'director_of_trade')
    s = go(s)
    expect(s.pending!.player).toBe(2)
  })
  it('H64 a Commander is not an officeholder (cannot be promoted to DoT)', () => {
    let s = withChairman(blank(4), 0)
    s.armies.bombay.commander = 1
    s.writers.bombay = [2, 3]
    focus(s, 'director_of_trade')
    s = go(s)
    expect(pool(s).every((c) => c.kind === 'writer')).toBe(true)
  })
})

// ── Manager of Shipping / China ─────────────────────────────────────────────
describe('H Manager of Shipping and Superintendent of Trade in China (p16)', () => {
  it('H70 Manager of Shipping: the Chairman hires any writer (every Presidency), nothing else', () => {
    let s = withChairman(blank(4), 0)
    s.writers = { bombay: [1], madras: [2], bengal: [3] }
    s.offices.military_affairs.holder = 3
    s.armies.bombay.commander = 2
    focus(s, 'manager_of_shipping')
    s = go(s)
    expect(pool(s).every((c) => c.kind === 'writer')).toBe(true)
    expect(pool(s)).toHaveLength(3)
    s = step(s, pickBy(s, (c) => c.presidency === 'madras'))
    expect(s.offices.manager_of_shipping.holder).toBe(2)
    expect(s.writers.madras).toEqual([])
  })
  it('H71 Superintendent of Trade in China: the Chairman hires any writer', () => {
    let s = withChairman(blank(4), 0)
    s.writers = { bombay: [1], madras: [], bengal: [3] }
    s.offices.superintendent_china.inPlay = true
    focus(s, 'superintendent_china')
    s = go(s)
    expect(pendingOffice(s)).toBe('superintendent_china')
    expect(pool(s).every((c) => c.kind === 'writer')).toBe(true)
    expect(pool(s)).toHaveLength(2)
    s = step(s, pickBy(s, (c) => c.owner === 3))
    expect(s.offices.superintendent_china.holder).toBe(3)
  })
  it('H72 China office is hired after Presidents (order 8) and only once created', () => {
    let s = withChairman(blank(4), 0)
    s.writers = { bombay: [1, 2], madras: [1, 2], bengal: [1, 2] }
    s.offices.director_of_trade.holder = 3
    s.offices.superintendent_china.inPlay = true
    focus(s, 'president_bombay', 'superintendent_china')
    s = go(s)
    expect(pendingOffice(s)).toBe('president_bombay')
    s = step(s, opts(s)[0]!)
    expect(pendingOffice(s)).toBe('superintendent_china')
  })
  it('H73 two writers of one owner in one Presidency are a single option; hiring takes just one of them', () => {
    let s = withChairman(blank(4), 0)
    s.writers = { bombay: [1, 1, 2], madras: [], bengal: [] }
    focus(s, 'manager_of_shipping')
    s = go(s)
    expect(pool(s)).toHaveLength(2)
    s = step(s, pickBy(s, (c) => c.owner === 1))
    expect(s.writers.bombay.slice().sort()).toEqual([1, 2])
  })
})

// ── Military Affairs ────────────────────────────────────────────────────────
describe('H Military Affairs (p16)', () => {
  const base = () => focus(withChairman(blank(4), 0), 'military_affairs')
  it('H80 any Commander in a Presidential Army (any of the three) comes first; officers/OITs are not offered while a Commander exists', () => {
    let s = base()
    s.armies.bombay.commander = 1
    s.armies.bengal.commander = 2
    s.armies.madras.pieces.push({ kind: 'officer', owner: 3, exhausted: false })
    s.officersInTraining = [3]
    s = go(s)
    expect(pool(s).map((c) => `${c.kind}:${c.presidency}:${c.owner}`)).toEqual(['commander:bombay:1', 'commander:bengal:2'])
    s = step(s, opts(s)[1]!)
    expect(s.offices.military_affairs.holder).toBe(2)
    expect(s.armies.bengal.commander).toBeNull()
    expect(s.armies.bombay.commander).toBe(1)
  })
  it('H81 with no Commander, any officer (ready or exhausted, any army); OITs are not offered', () => {
    let s = base()
    s.armies.bombay.pieces.push({ kind: 'officer', owner: 1, exhausted: false })
    s.armies.madras.pieces.push({ kind: 'officer', owner: 2, exhausted: true })
    s.officersInTraining = [3]
    s = go(s)
    expect(pool(s).map((c) => `${c.kind}:${c.owner}`).sort()).toEqual(['officer:1', 'officer:2'])
    s = step(s, pickBy(s, (c) => c.owner === 2))
    expect(s.offices.military_affairs.holder).toBe(2)
    expect(s.armies.madras.pieces.some((p) => p.kind === 'officer' && p.owner === 2)).toBe(false)
  })
  it('H82 with neither, any piece in the Officers-in-Training box', () => {
    let s = base()
    s.officersInTraining = [3, 2]
    s = go(s)
    expect(pool(s).map((c) => `${c.kind}:${c.owner}`).sort()).toEqual(['oit:2', 'oit:3'])
    s = step(s, pickBy(s, (c) => c.owner === 3))
    expect(s.offices.military_affairs.holder).toBe(3)
    expect(s.officersInTraining).toEqual([2])
  })
  it('H83 nothing at all: skipped', () => {
    const s = go(base())
    expect(s.offices.military_affairs.holder).toBeNull()
    expect(s.phase).not.toBe('hiring')
  })
  it('H84 Military Affairs is hired by the Chairman; own Commander needs the consent of the other Commanders\' owners (Nepotism)', () => {
    let s = base()
    s.armies.bombay.commander = 0
    s.armies.madras.commander = 1
    s = go(s)
    expect(s.pending!.player).toBe(0)
    s = step(s, pickBy(s, (c) => c.owner === 0))
    expect(s.pending!.kind).toBe('hiring_consent')
    expect(s.pending!.player).toBe(1)
  })
})

// ── Presidents ──────────────────────────────────────────────────────────────
describe('H Presidents (p16)', () => {
  function govSetup() {
    const s = withChairman(blank(4), 0)
    s.offices.director_of_trade.holder = 1
    s.regions.punjab.controlled = true
    s.regions.punjab.presidency = 'bengal'
    s.offices.governor_punjab.inPlay = true
    s.offices.governor_punjab.holder = 3 // associated with Bengal
    s.regions.delhi.controlled = true
    s.regions.delhi.presidency = 'madras'
    s.offices.governor_delhi.inPlay = true
    s.offices.governor_delhi.holder = 2 // associated with Madras
    return s
  }
  it('H90 the Director of Trade hires any writer or Governor associated with that Presidency', () => {
    let s = govSetup()
    s.writers = { bombay: [2], madras: [3], bengal: [2, 1] }
    focus(s, 'president_bengal')
    s = go(s)
    expect(s.pending!.player).toBe(1) // the DoT
    expect(sorted(pool(s).map((c) => `${c.kind}:${c.owner}:${c.presidency ?? c.office}`))).toEqual(['office:3:governor_punjab', 'writer:1:bengal', 'writer:2:bengal'])
  })
  it('H91 a writer or Governor of ANOTHER Presidency is not a candidate', () => {
    let s = govSetup()
    s.writers = { bombay: [2], madras: [3], bengal: [] }
    focus(s, 'president_madras')
    s = go(s)
    expect(sorted(pool(s).map((c) => `${c.kind}:${c.owner}:${c.presidency ?? c.office}`))).toEqual(['office:2:governor_delhi', 'writer:3:madras'])
  })
  it('H92 Presidents are ordered Bombay, Madras, Bengal (cards 5, 6, 7)', () => {
    let s = govSetup()
    s.writers = { bombay: [2, 3], madras: [2, 3], bengal: [2, 3] }
    focus(s, 'president_bombay', 'president_madras', 'president_bengal')
    s = go(s)
    const seq: string[] = []
    while (s.pending && seq.length < 3) {
      seq.push(pendingOffice(s) ?? "")
      s = step(s, opts(s)[0]!)
    }
    expect(seq).toEqual(['president_bombay', 'president_madras', 'president_bengal'])
  })
  it('H93 promoting a Governor to President: the Governor office is re-hired afterwards by that President', () => {
    let s = govSetup()
    s.writers = { bombay: [], madras: [], bengal: [2] }
    focus(s, 'president_bengal', 'governor_punjab')
    s = go(s)
    s = step(s, pickBy(s, (c) => c.office === 'governor_punjab'))
    expect(s.offices.president_bengal.holder).toBe(3)
    expect(pendingOffice(s)).toBeUndefined() // single candidate: the Bengal writer, hired automatically
    expect(s.offices.governor_punjab.holder).toBe(2)
  })
  it('H94 with a Governor General, Presidents are hired by the Governor General', () => {
    let s = blank(4, '1813')
    withChairman(s, 0)
    s.offices.director_of_trade.inPlay = false
    s.offices.governor_general.inPlay = true
    s.offices.governor_general.holder = 2
    s.writers = { bombay: [1, 3], madras: [], bengal: [] }
    focus(s, 'president_bombay')
    s = go(s)
    expect(s.pending!.player).toBe(2)
  })
  it('H95 Presidents are skipped when there is no Director of Trade / Governor General holder', () => {
    const s = withChairman(blank(4), 0)
    s.writers = { bombay: [1, 3], madras: [], bengal: [] }
    focus(s, 'president_bombay')
    go(s)
    expect(s.offices.president_bombay.holder).toBeNull()
  })
  it('H96 own writer hired as President needs the consent of the other players in the pool (Nepotism)', () => {
    let s = govSetup()
    s.writers = { bombay: [1, 2], madras: [], bengal: [] }
    focus(s, 'president_bombay')
    s = go(s)
    s = step(s, pickBy(s, (c) => c.owner === 1))
    expect(s.pending!.kind).toBe('hiring_consent')
    expect(s.pending!.player).toBe(2)
  })
})

// ── Governors ───────────────────────────────────────────────────────────────
describe('H Governors (p16)', () => {
  function setup() {
    const s = withChairman(blank(4), 0)
    s.offices.director_of_trade.holder = 1
    s.offices.president_bombay.holder = 2
    s.offices.governor_bombay.inPlay = true
    return s
  }
  it('H100 the associated President hires from any writer or officer of that Presidency; Commanders are not candidates', () => {
    let s = setup()
    s.writers = { bombay: [3], madras: [1], bengal: [] }
    s.armies.bombay.commander = 0
    s.armies.bombay.pieces.push({ kind: 'officer', owner: 1, exhausted: false })
    s.armies.madras.pieces.push({ kind: 'officer', owner: 3, exhausted: false })
    focus(s, 'governor_bombay')
    s = go(s)
    expect(s.pending!.player).toBe(2)
    expect(sorted(pool(s).map((c) => `${c.kind}:${c.owner}`))).toEqual(['officer:1', 'writer:3'])
  })
  it('H101 the hired piece takes the Governor office and leaves its army/writer slot; the Commander stays', () => {
    let s = setup()
    s.writers = { bombay: [3], madras: [], bengal: [] }
    s.armies.bombay.commander = 0
    s.armies.bombay.pieces.push({ kind: 'officer', owner: 1, exhausted: true })
    focus(s, 'governor_bombay')
    s = go(s)
    s = step(s, pickBy(s, (c) => c.kind === 'officer'))
    expect(s.offices.governor_bombay.holder).toBe(1)
    expect(s.armies.bombay.pieces.some((p) => p.kind === 'officer')).toBe(false)
    expect(s.armies.bombay.commander).toBe(0)
  })
  it('H102 each Governor has its own President: Governor of Punjab (card 12) is chosen by "its" President = the Presidency of the region', () => {
    let s = withChairman(blank(4), 0)
    s.offices.director_of_trade.holder = 1
    s.offices.president_bengal.holder = 3
    s.offices.president_bombay.holder = 2
    s.regions.punjab.controlled = true
    s.regions.punjab.presidency = 'bengal'
    s.offices.governor_punjab.inPlay = true
    s.writers = { bombay: [1, 2], madras: [], bengal: [1, 2] }
    focus(s, 'governor_punjab')
    s = go(s)
    expect(s.pending!.player).toBe(3)
    expect(pool(s).every((c) => c.presidency === 'bengal')).toBe(true)
  })
  it('H103 Governors of the home regions are hired by the home Presidency\'s President (Bombay 9, Madras 10, Bengal 11)', () => {
    let s = withChairman(blank(4), 0)
    s.offices.director_of_trade.holder = 1
    s.offices.president_madras.holder = 2
    s.offices.governor_madras.inPlay = true
    s.writers = { bombay: [1, 3], madras: [1, 3], bengal: [] }
    focus(s, 'governor_madras')
    s = go(s)
    expect(s.pending!.player).toBe(2)
    expect(pool(s).every((c) => c.presidency === 'madras')).toBe(true)
  })
  it('H104 the Governor is hired from candidates of its own Presidency only (no cross-Presidency)', () => {
    let s = setup()
    s.writers = { bombay: [3], madras: [1, 2], bengal: [1, 2] }
    focus(s, 'governor_bombay')
    s = go(s)
    // only one eligible candidate: hired automatically
    expect(s.offices.governor_bombay.holder).toBe(3)
  })
  it('H105 with a Governor General, Governor offices no longer exist (not hired)', () => {
    let s = blank(4, '1813')
    withChairman(s, 0)
    s.offices.director_of_trade.inPlay = false
    s.offices.governor_general.inPlay = true
    s.offices.governor_general.holder = 1
    s.offices.president_bombay.holder = 2
    for (const o of ALL) if (OFFICE_GOV.includes(o)) s.offices[o].inPlay = false
    s.writers.bombay = [3, 2]
    focus(s)
    go(s)
    for (const o of OFFICE_GOV) expect(s.offices[o].holder).toBeNull()
  })
  it('H106 a Governor needs a President: the hirer is the President, a vacant President => skipped', () => {
    const s = withChairman(blank(4), 0)
    s.writers.bombay = [3, 2]
    focus(s, 'governor_bombay')
    s.offices.governor_bombay.inPlay = true
    go(s)
    expect(s.offices.governor_bombay.holder).toBeNull()
  })
  it('H107 own writer as Governor needs the other pool owners\' consent', () => {
    let s = setup()
    s.writers = { bombay: [2, 3], madras: [], bengal: [] }
    focus(s, 'governor_bombay')
    s = go(s)
    s = step(s, pickBy(s, (c) => c.owner === 2))
    expect(s.pending!.kind).toBe('hiring_consent')
    expect(s.pending!.player).toBe(3)
  })
})
const OFFICE_GOV = ALL.filter((o) => o.startsWith('governor_') && o !== 'governor_general')

// ── Governor General ────────────────────────────────────────────────────────
describe('H Governor General hiring (p26 cross-reference)', () => {
  it('H110 hired like the Director of Trade by the Chairman: any office except the Chairman; if none, writers', () => {
    let s = blank(4, '1813')
    withChairman(s, 0)
    s.offices.director_of_trade.inPlay = false
    s.offices.governor_general.inPlay = true
    s.offices.manager_of_shipping.holder = 1
    s.offices.president_bengal.holder = 2
    s.writers.bombay = [3]
    focus(s, 'governor_general')
    s = go(s)
    expect(pendingOffice(s)).toBe('governor_general')
    expect(s.pending!.player).toBe(0)
    expect(sorted(pool(s).map((c) => c.office!))).toEqual(['manager_of_shipping', 'president_bengal'])
    let t = blank(4, '1813')
    withChairman(t, 0)
    t.offices.director_of_trade.inPlay = false
    t.offices.governor_general.inPlay = true
    t.writers.bombay = [3, 1]
    focus(t, 'governor_general')
    t = go(t)
    expect(pool(t).every((c) => c.kind === 'writer')).toBe(true)
  })
})
