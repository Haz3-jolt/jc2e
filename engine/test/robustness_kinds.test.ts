// Forced-state tests (integration/robustness): decision kinds that random play rarely reaches, and the rule
// "pending.data is only a hint": after a side action (a trade) every pending decision is re-derived from CURRENT state.
import { describe, expect, it } from 'vitest'
import { apply, legalActions, newGame, run } from '../src/engine.js'
import { Game } from '../src/game.js'
import { checkInvariants } from '../src/invariants.js'
import { DIAL } from '../src/data/index.js'
import type { Action, GameState, OfficeId } from '../src/types.js'
import { IllegalAction } from '../src/types.js'
import { stateAt } from './helpers.js'

const act = (s: GameState, a: Action) => apply(s, a).state
const kind = (s: GameState) => s.pending?.kind
const ALL = Object.keys(newGame({ scenario: '1710', players: 4, seed: 1 }).offices) as OfficeId[]

describe('kinds random play rarely reaches', () => {
  it('econ_retire (Final Scoring: pensioners retire to prizes)', () => {
    let s = stateAt({ players: 4 }, 'final', 'retire', (s) => {
      s.pensioners = [1]
      s.players[1]!.cash = 30
      s.ctx = { card: null, order: [0, 1, 2, 3], idx: 0 }
    })
    expect(kind(s)).toBe('econ_retire')
    expect(s.pending!.player).toBe(1)
    const opts = legalActions(s)
    expect(opts.some((a) => a.type === 'skip_retirement')).toBe(true)
    const retire = opts.find((a) => a.type === 'retire')!
    expect(retire).toBeTruthy()
    s = act(s, retire)
    expect(s.pensioners).not.toContain(1)
    expect(s.prizes.flat()).toContain(1)
    expect(checkInvariants(s, true)).toEqual([])
  })

  /** Parliament at the Tax Collectors window: player 1 owns the card, the policy space accepts a window tax. */
  function taxcoll(owner: number, pm = 0): GameState {
    const space = DIAL.find((d) => d.consequence === 'tax' && !d.windowTax)!
    const s = newGame({ scenario: '1710', players: 4, seed: 9 })
    s.pending = null
    s.phase = 'parliament'
    s.step = 'taxcoll'
    s.parliament.pm = pm
    const law = 'law_calico_acts'
    s.parliament.lawDeck = s.parliament.lawDeck.filter((x) => x !== law)
    s.parliament.lawDiscard = s.parliament.lawDiscard.filter((x) => x !== law)
    s.company.passedLaws = s.company.passedLaws.filter((x) => x !== law)
    s.parliament.current = { lawId: law, policyIndex: space.index, support: 0, votes: {} }
    s.parliament.dial = space.index
    s.ctx = { drawn: [], rejected: [], oldIdeas: false, law }
    // the card must leave the deck/display when hand-placed (card conservation)
    for (const k of ['prestigeDeck', 'prestigeDiscard', 'londonDisplay'] as const) s[k] = s[k].filter((x) => x !== 'ent_tax_collectors')
    s.enterprises['ent_tax_collectors']!.owner = owner
    run(new Game(s))
    return s
  }
  it('parl_taxcoll + parl_taxcoll_consent', () => {
    let s = taxcoll(1)
    expect(kind(s)).toBe('parl_taxcoll')
    expect(s.pending!.player).toBe(1)
    expect(legalActions(s)).toHaveLength(2)
    s = act(s, { type: 'parl_taxcoll', player: 1, add: true })
    expect(kind(s)).toBe('parl_taxcoll_consent')
    expect(s.pending!.player).toBe(0) // the Prime Minister consents
    expect(legalActions(s)).toHaveLength(2)
    s = act(s, { type: 'parl_taxcoll_consent', player: 0, consent: true })
    expect(kind(s)).toBe('parl_vote')
    expect(s.ctx.extraWindow).toBe(true)
    expect(checkInvariants(s, true)).toEqual([])
  })
  it('the PM owning the Tax Collectors needs no consent; declining goes to the vote', () => {
    let s = taxcoll(0)
    expect(s.pending!.player).toBe(0)
    s = act(s, { type: 'parl_taxcoll', player: 0, add: true })
    expect(kind(s)).toBe('parl_vote')
    s = taxcoll(2)
    s = act(s, { type: 'parl_taxcoll', player: 2, add: false })
    expect(kind(s)).toBe('parl_vote')
    expect(s.ctx.extraWindow).toBeFalsy()
  })
  it('trading the Tax Collectors while the question is open re-asks the NEW owner; a stale answer is refused', () => {
    const s0 = taxcoll(1)
    const s = act(s0, { type: 'xfer_enterprise', player: 1, from: 1, to: 3, id: 'ent_tax_collectors' })
    expect(kind(s)).toBe('parl_taxcoll')
    expect(s.pending!.player).toBe(3)
    expect(() => apply(s, { type: 'parl_taxcoll', player: 1, add: true })).toThrow(IllegalAction)
    // the new owner is the PM: asked without consent
    const t = act(act(s0, { type: 'xfer_enterprise', player: 1, from: 1, to: 0, id: 'ent_tax_collectors' }), { type: 'parl_taxcoll', player: 0, add: true })
    expect(kind(t)).toBe('parl_vote')
  })
  it('the Tax Collectors going back to the supply during the PM consent drops the question', () => {
    let s = taxcoll(1)
    s = act(s, { type: 'parl_taxcoll', player: 1, add: true })
    expect(kind(s)).toBe('parl_taxcoll_consent')
    s.enterprises['ent_tax_collectors']!.owner = null // (e.g. returned for unpaid tax)
    s.prestigeDiscard.push('ent_tax_collectors')
    s = act(s, { type: 'xfer_cash', player: 0, from: 0, to: 1, amount: 1 })
    expect(kind(s)).toBe('parl_vote')
    expect(s.ctx.extraWindow).toBeFalsy()
  })
})

describe('stale decisions are re-planned after side actions', () => {
  function election(court: number[]): GameState {
    const s = newGame({ scenario: '1710', players: 4, seed: 3 })
    for (const o of ALL) s.offices[o].holder = null
    s.chairman = null
    s.chairmanShare = false
    s.formerChairman = 0
    s.court = [...court]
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
    s.immatureShares = []
    s.pending = null
    s.phase = 'hiring'
    s.step = 'start'
    s.ctx = {}
    s.ext = {}
    run(new Game(s))
    return s
  }
  it('Chairman election: a candidate who traded their only share away cannot be voted in; the receiver can', () => {
    let s = election([0, 1, 1, 2, 2])
    expect(kind(s)).toBe('hiring_vote')
    // player 0 is asked first; meanwhile player 1 gives both shares to player 3 (who had none)
    s = act(s, { type: 'xfer_share', player: 1, from: 1, to: 3 })
    s = act(s, { type: 'xfer_share', player: 1, from: 1, to: 3 })
    const cands = legalActions(s).filter((a) => a.candidate !== null).map((a) => a.candidate)
    expect(cands.sort()).toEqual([0, 2, 3])
    expect(() => apply(s, { type: 'hiring_vote', player: 0, candidate: 1 })).toThrow(IllegalAction)
    s = act(s, { type: 'hiring_vote', player: 0, candidate: 3 })
    // player 1 (no shares any more) is skipped; player 2 is asked; 3 shares needed: 0 + 2 shares... 3 has 2 shares
    expect(s.pending!.player).toBe(2)
    s = act(s, { type: 'hiring_vote', player: 2, candidate: 3 })
    expect(s.chairman).toBe(3)
    expect(checkInvariants(s, true)).toEqual([])
  })
  it('Chairman election fallback: only current share-holders are offered', () => {
    let s = election([0, 1, 2, 3])
    for (const p of [0, 1, 2, 3]) s = act(s, { type: 'hiring_vote', player: p, candidate: p })
    expect(kind(s)).toBe('hiring_fallback')
    s = act(s, { type: 'xfer_share', player: 2, from: 2, to: 1 })
    expect(legalActions(s).map((a) => a.candidate).sort()).toEqual([0, 1, 3])
    expect(() => apply(s, { type: 'hiring_fallback', player: 0, candidate: 2 })).toThrow(IllegalAction)
    s = act(s, { type: 'hiring_fallback', player: 0, candidate: 1 })
    expect(s.chairman).toBe(1)
    expect(checkInvariants(s, true)).toEqual([])
  })

  it('a player who gives away the cash for their only family action is skipped instead of dead-ending', () => {
    let s = stateAt({ players: 3, scenario: '1710' }, 'family', 'start', (s) => {
      for (const p of s.players) p.cash = 0
      s.players[0]!.cash = 2
    })
    // find a state where player 0 is asked to act
    expect(kind(s)).toBe('family_action')
    const who = s.pending!.player!
    s.players[who]!.cash = 3
    s = act(s, { type: 'xfer_cash', player: who, from: who, to: (who + 1) % 3, amount: s.players[who]!.cash })
    // whatever happens next, the game is not stuck
    expect(legalActions(s).length).toBeGreaterThan(0)
    expect(checkInvariants(s, true)).toEqual([])
  })

  it('parl_coalition: cash given away while consent is pending makes the vote be retaken, not crash', () => {
    const s0 = newGame({ scenario: '1710', players: 4, seed: 5 })
    s0.pending = null
    s0.phase = 'parliament'
    s0.step = 'start'
    s0.ctx = {}
    s0.parliament.pm = 0
    for (const p of s0.players) p.cash = 10
    s0.company.passedLaws = s0.company.passedLaws.filter((x) => x !== 'law_calico_acts')
    s0.parliament.lawDeck = ['law_calico_acts', ...s0.parliament.lawDeck.filter((x) => x !== 'law_calico_acts')]
    s0.parliament.lawDiscard = s0.parliament.lawDiscard.filter((x) => x !== 'law_calico_acts')
    run(new Game(s0))
    let s = s0
    if (kind(s) === 'parl_law') s = act(s, legalActions(s).find((a) => a.type === 'parl_select')!)
    if (kind(s) === 'parl_policy') s = act(s, legalActions(s)[0]!)
    // advance to a voter who can speak against on behalf of someone else
    let guard = 0
    while (kind(s) === 'parl_vote' && !legalActions(s).some((a) => a.onBehalf !== undefined) && guard++ < 8) s = act(s, { type: 'parl_vote', player: s.pending!.player!, side: 'none', cash: 0, cards: [] })
    const coal = legalActions(s).find((a) => a.onBehalf !== undefined && a.cash > 0)
    expect(coal, 'a coalition vote must be on offer').toBeTruthy()
    if (!coal) return
    s = act(s, coal)
    expect(kind(s)).toBe('parl_coalition')
    const voter = coal.player as number
    s = act(s, { type: 'xfer_cash', player: voter, from: voter, to: (voter + 1) % 4 === coal.onBehalf ? (voter + 2) % 4 : (voter + 1) % 4, amount: s.players[voter]!.cash })
    s = act(s, { type: 'parl_coalition', player: s.pending!.player!, consent: true })
    expect(checkInvariants(s, true)).toEqual([])
    expect(legalActions(s).length).toBeGreaterThan(0)
  })
})

describe('firms: consent chains are recomputed from current shareholders', () => {
  const mkFirm = (m: number, shares: number[]) => ({ manager: m, shares, valueIndex: 3, london: 4, india: 2, dividend: null as number | null, strategy: null as never, tradeInitiative: null as number | null })
  function takeoverState(): GameState {
    // firm of 0 holds [0,0,0,1,2]; player 3 proposes a hostile takeover (needs 3 of 5): asked 0 (3 shares) first
    let s = stateAt({ scenario: '1813', players: 4 }, 'firms', 'start', (s) => {
      for (const p of s.players) p.firm = null
      s.court = []
      s.chairmanShare = false
      s.chairman = null
      s.offices.chairman.holder = null
      s.company.deregulated = true
      s.company.standing = 6
      s.company.debt = 0
      s.parliament.pm = 0
      s.immatureShares = []
      s.players[0]!.firm = mkFirm(0, [0, 0, 0, 1, 2])
    })
    s = act(s, { type: 'pass', player: 0 })
    s = act(s, { type: 'pass', player: 1 })
    s = act(s, { type: 'pass', player: 2 })
    expect(s.pending!.player).toBe(3)
    s = act(s, { type: 'takeover', player: 3, firm: 0 })
    expect(kind(s)).toBe('firms_consent')
    expect(s.pending!.player).toBe(0)
    return s
  }
  it('a holder who sold out is no longer asked; the new holder is', () => {
    let s = takeoverState()
    // player 1 gives their firm share to player 3 (the proposer): now 0 holds 3, 2 holds 1, 3 holds 1
    s = act(s, { type: 'xfer_firm_share', player: 1, from: 1, to: 3, firm: 0 })
    // player 0 still has to be asked (3 of 5, a majority on their own); the chain was rebuilt from the current holders
    expect(s.pending!.player).toBe(0)
    s = act(s, { type: 'refuse', player: 0 })
    // proposer (1 share) + player 2 (1 share) cannot reach 3: refused
    expect(s.players[0]!.firm).not.toBeNull()
    expect(s.players[3]!.firm).toBeNull()
    expect(checkInvariants(s, true)).toEqual([])
  })
  it('the majority is recomputed: shares given to the proposer mid-chain can make the takeover succeed without further consent', () => {
    let s = takeoverState()
    // players 0 hold 3 shares and are being asked. Player 0 gives 2 shares to the proposer: proposer now has 2... and then a third.
    s = act(s, { type: 'xfer_firm_share', player: 0, from: 0, to: 3, firm: 0 })
    s = act(s, { type: 'xfer_firm_share', player: 0, from: 0, to: 3, firm: 0 })
    s = act(s, { type: 'xfer_firm_share', player: 1, from: 1, to: 3, firm: 0 })
    // proposer 3 now holds 3 of 5: the takeover needs nobody's consent any more and executes at once
    expect(s.players[3]!.firm).not.toBeNull()
    expect(s.players[0]!.firm).toBeNull()
    expect(checkInvariants(s, true)).toEqual([])
  })
})
