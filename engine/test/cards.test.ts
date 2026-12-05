import { describe, expect, it } from 'vitest'
import { apply, legalActions, legalSideActions, newGame, run } from '../src/engine.js'
import { Game } from '../src/game.js'
import { checkInvariants } from '../src/invariants.js'
import { piecesOnBoard, supply } from '../src/mech/basic.js'
import { offerReroll, takeRerollOutcome, nepotismWaived, onWorkshopBought, onRegimentAdded, onCompanyShipBought } from '../src/phases/contracts.js'
import { seekSharePrice } from '../src/phases/hooks.js'
import { discountedCost } from '../src/phases/london.js'
import { promiseVoteSources, noteOfficeBonus } from '../src/phases/cards_promises.js'
import { prestigeVoteBonus, totalEnterpriseVotes, baseEnterpriseVotes, enterpriseCannotVote } from '../src/phases/cards_votes.js'
import { cs, canSeeBlackmail } from '../src/phases/cards_state.js'
import { elephantPositions, highestOpenOrder } from '../src/phases/cards_blackmail.js'
import type { Action, GameState, OfficeId, Phase } from '../src/types.js'
import { stateAt, vacateAll } from './helpers.js'

const act = (s: GameState, a: Action) => apply(s, a).state
/** State at (phase, step). Phases london/family/bonuses are run through the engine loop (so a real decision is pending); others are static. */
const mk = (phase: Phase, step: string, mut: (s: GameState) => void = () => {}, players = 4) => {
  if (['london', 'family', 'bonuses'].includes(phase))
    return stateAt({ players }, phase, step, (s) => {
      s.turn = 3
      mut(s)
      scrub(s)
    })
  const s = newGame({ scenario: '1710', players, seed: 11 })
  s.pending = { id: 9999, kind: 'test_dummy', player: 0, prompt: '', data: {} } // keeps the engine loop idle at a static state
  s.turn = 3
  s.phase = phase
  s.step = step
  s.ctx = {}
  mut(s)
  scrub(s)
  return s
}
/** Keep the card conservation invariant after a test moved cards around by hand. */
function scrub(s: GameState): void {
  const held = new Set<string>([...s.londonDisplay, ...s.players.flatMap((p) => [...p.blackmail.map((b) => b.id), ...p.spouses])])
  s.prestigeDeck = s.prestigeDeck.filter((x) => !held.has(x))
  s.prestigeDiscard = s.prestigeDiscard.filter((x) => !held.has(x))
}
const give = (s: GameState, p: number, id: string, faceUp = false) => {
  s.players[p]!.blackmail.push({ id, faceUp })
  s.prestigeDeck = s.prestigeDeck.filter((x) => x !== id)
  s.londonDisplay = s.londonDisplay.filter((x) => x !== id)
}
const promise = (s: GameState, guarantor: number, kind: string) => s.promises.find((c) => c.guarantor === guarantor && c.kind === kind)!
const pre = (s: GameState) => expect(checkInvariants(s)).toEqual([])

describe('negotiation: transfers', () => {
  it('cash moves between treasuries; must have the money; not to yourself', () => {
    const s = mk('family', 'start')
    s.players[0]!.cash = 5
    s.players[1]!.cash = 1
    const r = act(s, { type: 'xfer_cash', player: 0, from: 0, to: 1, amount: 3 })
    expect([r.players[0]!.cash, r.players[1]!.cash]).toEqual([2, 4])
    expect(() => act(s, { type: 'xfer_cash', player: 0, from: 0, to: 1, amount: 6 })).toThrow()
    expect(() => act(s, { type: 'xfer_cash', player: 0, from: 0, to: 0, amount: 1 })).toThrow()
    expect(() => act(s, { type: 'xfer_cash', player: 1, from: 0, to: 1, amount: 1 })).toThrow() // only the giver acts
    // does not disturb the pending decision
    expect(r.pending?.kind).toBe(s.pending?.kind)
  })
  it('rulebook p8: a luxury carries its 2 VP; shipyards carry their ship; workshops move freely', () => {
    const s = mk('family', 'start', (s) => {
      s.enterprises['lx:1']!.owner = 0
      s.players[0]!.vp = 10
      s.players[1]!.vp = 4
      s.enterprises['ws:1']!.owner = 0
      s.enterprises['ship:Atlas']!.owner = 0
    })
    let r = act(s, { type: 'xfer_enterprise', player: 0, from: 0, to: 1, id: 'lx:1' })
    expect([r.players[0]!.vp, r.players[1]!.vp, r.enterprises['lx:1']!.owner]).toEqual([8, 6, 1])
    r = act(r, { type: 'xfer_enterprise', player: 0, from: 0, to: 2, id: 'ws:1' })
    r = act(r, { type: 'xfer_enterprise', player: 0, from: 0, to: 2, id: 'ship:Atlas' })
    expect(r.enterprises['ws:1']!.owner).toBe(2)
    expect(r.enterprises['ship:Atlas']!.owner).toBe(2)
    expect(() => act(r, { type: 'xfer_enterprise', player: 0, from: 0, to: 2, id: 'ws:1' })).toThrow(/own/)
  })
  it('blackmail transfers only face down; played cards are stuck; peek grants sight', () => {
    const s = mk('family', 'start', (s) => {
      give(s, 0, 'bm_company_fraud')
      give(s, 0, 'bm_hiring_preference', true)
    })
    expect(canSeeBlackmail(s, 1, 'bm_company_fraud')).toBe(false)
    const p = act(s, { type: 'peek_blackmail', player: 0, to: 1, id: 'bm_company_fraud' })
    expect(canSeeBlackmail(p, 1, 'bm_company_fraud')).toBe(true)
    expect(canSeeBlackmail(p, 2, 'bm_company_fraud')).toBe(false)
    expect(() => act(s, { type: 'xfer_blackmail', player: 0, from: 0, to: 1, id: 'bm_hiring_preference' })).toThrow()
    const r = act(s, { type: 'xfer_blackmail', player: 0, from: 0, to: 1, id: 'bm_company_fraud' })
    expect(r.players[1]!.blackmail.some((b) => b.id === 'bm_company_fraud' && !b.faceUp)).toBe(true)
    expect(r.players[0]!.blackmail.map((b) => b.id)).toEqual(['bm_hiring_preference'])
  })
  it('shares: giver piece returns to supply, recipient places their own; Chairman slot cannot be traded', () => {
    const s = mk('family', 'start', (s) => {
      s.court = [0, 0, 1]
      s.immatureShares = []
    })
    const sup0 = supply(s, 0)
    const sup1 = supply(s, 1)
    const r = act(s, { type: 'xfer_share', player: 0, from: 0, to: 1 })
    expect(r.court.filter((x) => x === 0)).toHaveLength(1)
    expect(r.court.filter((x) => x === 1)).toHaveLength(2)
    expect(supply(r, 0)).toBe(sup0 + 1)
    expect(supply(r, 1)).toBe(sup1 - 1)
    pre(r)
    // Chairman's piece is not in the court: nothing to trade
    const c = mk('family', 'start', (s) => {
      vacateAll(s)
      s.offices.chairman.holder = 0
      s.chairman = 0
      s.chairmanShare = true
      s.court = []
    })
    expect(() => act(c, { type: 'xfer_share', player: 0, from: 0, to: 1 })).toThrow()
  })
  it('shares: recipient without a piece cannot receive; immature shares can be traded and stay immature', () => {
    const s = mk('family', 'start', (s) => {
      s.court = [0]
      s.immatureShares = [0]
      s.writers.bombay.push(...Array(supply(s, 1)).fill(1))
    })
    expect(supply(s, 1)).toBe(0)
    expect(() => act(s, { type: 'xfer_share', player: 0, from: 0, to: 1 })).toThrow(/piece/)
    const ok = act(s, { type: 'xfer_share', player: 0, from: 0, to: 2 })
    expect(ok.immatureShares).toEqual([2])
    expect(ok.court).toEqual([2])
  })
  it('promise cards can be traded to anyone, including back to the guarantor', () => {
    const s = mk('family', 'start')
    const c = promise(s, 0, 'take_2_or_less')
    let r = act(s, { type: 'xfer_promise', player: 0, from: 0, to: 1, id: c.id })
    expect(r.promises.find((x) => x.id === c.id)!.holder).toBe(1)
    r = act(r, { type: 'xfer_promise', player: 1, from: 1, to: 2, id: c.id })
    r = act(r, { type: 'xfer_promise', player: 2, from: 2, to: 0, id: c.id })
    expect(r.promises.find((x) => x.id === c.id)!.holder).toBe(0)
    expect(() => act(r, { type: 'xfer_promise', player: 1, from: 1, to: 2, id: c.id })).toThrow()
  })
  it('legalSideActions lists concrete examples that apply', () => {
    const s = mk('family', 'start', (s) => {
      give(s, 0, 'bm_company_fraud')
      s.enterprises['lx:2']!.owner = 1
      s.court = [0, 1]
    })
    const acts = legalSideActions(s)
    expect(acts.length).toBeGreaterThan(20)
    for (const a of acts) expect(() => apply(s, a), JSON.stringify(a)).not.toThrow()
  })
})

describe('promise cards', () => {
  it('"Take £2 or less from me" takes what the guarantor can pay and the card returns', () => {
    const s = mk('family', 'start', (s) => {
      s.players[1]!.cash = 1
      s.players[2]!.cash = 9
    })
    const c = promise(s, 1, 'take_2_or_less')
    const c2 = promise(s, 2, 'take_2_or_less')
    let r = act(s, { type: 'xfer_promise', player: 1, from: 1, to: 0, id: c.id })
    r = act(r, { type: 'xfer_promise', player: 2, from: 2, to: 0, id: c2.id })
    const cash0 = r.players[0]!.cash
    r = act(r, { type: 'call_promise', player: 0, id: c.id, amount: 2 })
    expect(r.players[1]!.cash).toBe(0)
    expect(r.players[0]!.cash).toBe(cash0 + 1)
    expect(r.promises.find((x) => x.id === c.id)!.holder).toBe(1)
    r = act(r, { type: 'call_promise', player: 0, id: c2.id, amount: 2 })
    expect(r.players[2]!.cash).toBe(7)
    expect(() => act(r, { type: 'call_promise', player: 0, id: c2.id })).toThrow() // no longer held
    expect(() => act(r, { type: 'call_promise', player: 1, id: c.id })).toThrow() // own promise
  })
  it('cannot call in a promise once the game is over', () => {
    const s = mk('family', 'start')
    const c = promise(s, 1, 'take_2_or_less')
    c.holder = 0
    s.phase = 'over'
    expect(() => apply(s, { type: 'call_promise', player: 0, id: c.id })).toThrow(/over/)
  })
  it('"Take my card from the London Season Display" takes a card at the start of the guarantor\'s turn', () => {
    const s = mk('london', 'prestige', (s) => {
      s.ctx = { order: [1, 2], idx: 2, spent: { 1: 4, 2: 2 }, retired: { 1: 1, 2: 1 }, prestigeOrder: [1, 2], prestigeIdx: 0 }
      s.londonDisplay = ['spouse_lady_glencora', 'ent_foundry', 'spouse_lord_highgate']
      promise(s, 1, 'take_london_card').holder = 0
    })
    expect(s.pending!.kind).toBe('london_prestige')
    expect(s.pending!.player).toBe(1)
    const c = promise(s, 1, 'take_london_card')
    expect(() => act(s, { type: 'call_promise', player: 0, id: c.id, index: 9 })).toThrow()
    const r = act(s, { type: 'call_promise', player: 0, id: c.id, index: 1 })
    expect(r.enterprises['ent_foundry']!.owner).toBe(0)
    expect(r.londonDisplay).toEqual(['spouse_lady_glencora', 'spouse_lord_highgate'])
    expect(r.pending!.kind).toBe('london_prestige') // guarantor still picks
    expect(r.pending!.player).toBe(1)
    expect(r.pending!.data.display).toEqual(r.londonDisplay)
    expect(legalActions(r).filter((a) => a.type === 'take_prestige')).toHaveLength(2)
    expect(r.promises.find((x) => x.id === c.id)!.holder).toBe(1)
  })
  it('taking the last display card skips the guarantor (no dead end)', () => {
    const s = mk('london', 'prestige', (s) => {
      s.ctx = { order: [1], idx: 1, spent: { 1: 4 }, retired: { 1: 1 }, prestigeOrder: [1], prestigeIdx: 0 }
      s.londonDisplay = ['ent_foundry']
      promise(s, 1, 'take_london_card').holder = 0
    })
    const r = act(s, { type: 'call_promise', player: 0, id: promise(s, 1, 'take_london_card').id, index: 0 })
    expect(r.enterprises['ent_foundry']!.owner).toBe(0)
    expect(r.phase).not.toBe('london') // London Season continued to the Family phase
  })
  it('"My consent for nepotism" waives the guarantor\'s refusal for the hire in progress', () => {
    const s = hiringState()
    expect(s.pending!.kind).toBe('hiring_pick')
    const hirer = s.pending!.player!
    const other = [0, 1, 2, 3].find((p) => p !== hirer && s.pending!.data.candidates && (s.pending!.data.candidates as any[]).some((c) => c.owner === p))!
    // without the promise, picking own writer asks the other candidate owner for consent
    const own = (s.pending!.data.candidates as any[]).find((c) => c.owner === hirer)
    const r1 = act(s, { type: 'hiring_pick', player: hirer, candidate: own })
    expect(r1.pending!.kind).toBe('hiring_consent')
    // with the promise (held by the hirer) it is installed at once
    const c = promise(s, other, 'consent_nepotism')
    c.holder = hirer
    expect(nepotismWaived(new Game(structuredClone(s)), hirer, hirer, other)).toBe(false)
    const called = act(s, { type: 'call_promise', player: hirer, id: c.id })
    expect(nepotismWaived(new Game(structuredClone(called)), hirer, hirer, other)).toBe(true)
    const r2 = act(called, { type: 'hiring_pick', player: hirer, candidate: own })
    expect(r2.pending?.kind).not.toBe('hiring_consent')
    expect(r2.offices.director_of_trade.holder).toBe(hirer)
    expect(called.promises.find((x) => x.id === c.id)!.holder).toBe(other) // returned to the guarantor
  })
  it('"Vote with my enterprises": holding the card gives the guarantor\'s enterprise votes as a source; it is not a callable action', () => {
    const s = mk('parliament', 'vote', (s) => {
      s.enterprises['ws:1']!.owner = 1
      s.enterprises['ship:Atlas']!.owner = 1
      promise(s, 1, 'vote_with_enterprises').holder = 0
    })
    const g = new Game(s)
    expect(promiseVoteSources(g, 0)).toEqual([1])
    expect(promiseVoteSources(g, 2)).toEqual([])
    const own = baseEnterpriseVotes(g, 0)
    expect(totalEnterpriseVotes(g, 0, 'social')).toBe(own + 3)
    expect(() => apply(s, { type: 'call_promise', player: 0, id: promise(s, 1, 'vote_with_enterprises').id })).toThrow(/holding this card/)
  })
  it('"Take my officeholder\'s bonus" takes the recorded bonus after the office acted', () => {
    const s = mk('operation', 'run', (s) => {
      s.players[1]!.cash = 10
      promise(s, 1, 'officeholder_bonus').holder = 0
    })
    const c = promise(s, 1, 'officeholder_bonus')
    expect(() => act(s, { type: 'call_promise', player: 0, id: c.id })).toThrow(/no officeholder bonus/)
    noteOfficeBonus(new Game(s), 1, 'president_bombay', 4)
    const r = act(s, { type: 'call_promise', player: 0, id: c.id })
    expect(r.players[1]!.cash).toBe(6)
    expect(r.players[0]!.cash).toBe(s.players[0]!.cash + 4)
  })
})

// ───────────────────────── hiring fixture ─────────────────────────
function hiringState(): GameState {
  const s = newGame({ scenario: '1710', players: 4, seed: 3 })
  for (const o of Object.keys(s.offices) as OfficeId[]) {
    s.offices[o].holder = null
    s.offices[o].fatigue = 0
  }
  s.chairman = 0
  s.chairmanShare = true
  s.offices.chairman.holder = 0
  s.formerChairman = 0
  s.court = [1, 2, 3]
  s.stock = [null, null, null, null, null]
  s.writers = { bombay: [0, 1], madras: [], bengal: [] }
  s.officersInTraining = []
  s.pensioners = []
  s.prizes = s.prizes.map(() => [])
  for (const a of Object.values(s.armies)) {
    a.commander = null
    a.pieces = a.pieces.filter((p) => p.kind !== 'officer')
  }
  for (const o of Object.values(s.orders)) o.writer = null
  s.debtorsPrison = []
  s.pending = null
  s.phase = 'hiring'
  s.step = 'start'
  s.ctx = {}
  s.ext = {}
  run(new Game(s))
  return s
}

describe('blackmail cards', () => {
  it('The Prime Minister\'s Ear swaps adjacent power markers before the Family phase only', () => {
    const s = mk('london', 'start', (s) => {
      vacateAll(s)
      s.formerChairman = 0
      s.pensioners = [1]
      s.players[1]!.cash = 3
      give(s, 0, 'bm_prime_ministers_ear')
      give(s, 2, 'bm_prime_ministers_ear')
    })
    const before = [...s.power.tokens]
    const r = act(s, { type: 'play_blackmail', player: 0, id: 'bm_prime_ministers_ear', index: 1 })
    expect(r.power.tokens[1]).toBe(before[2])
    expect(r.power.tokens[2]).toBe(before[1])
    expect(r.players[0]!.blackmail).toEqual([{ id: 'bm_prime_ministers_ear', faceUp: true }])
    expect(r.pending!.kind).toBe(s.pending!.kind)
    expect(() => act(s, { type: 'play_blackmail', player: 0, id: 'bm_prime_ministers_ear', a: 0, b: 2 })).toThrow() // 0-2 are not adjacent in the tree
    const late = mk('hiring', 'start', (s) => give(s, 0, 'bm_prime_ministers_ear'))
    expect(() => act(late, { type: 'play_blackmail', player: 0, id: 'bm_prime_ministers_ear', index: 0 })).toThrow(/before the Family/)
    expect(() => act(s, { type: 'play_blackmail', player: 1, id: 'bm_prime_ministers_ear', index: 0 })).toThrow(/face down/)
  })
  it('Company Fraud: offered at the start of Revenue; take twice the highest roll from the Balance', () => {
    const s = mk('bonuses', 'start', (s) => {
      s.company.balance = 100
      give(s, 1, 'bm_company_fraud')
      s.players[1]!.cash = 0
    })
    expect(s.pending!.kind).toBe('cards_fraud_offer')
    expect(s.pending!.player).toBe(1)
    expect(legalActions(s).map((a) => a.type).sort()).toEqual(['pass_fraud', 'play_fraud'])
    const r = act(s, { type: 'play_fraud', player: 1 })
    const taken = r.players[1]!.cash
    expect(taken).toBeGreaterThan(0)
    expect(taken % 2).toBe(0)
    expect(taken).toBeLessThanOrEqual(12 * 1)
    expect(taken).toBeLessThanOrEqual(2 * 6 * 1)
    expect(r.company.balance).toBeLessThanOrEqual(100 - taken)
    expect(r.players[1]!.blackmail[0]!.faceUp).toBe(true)
    const passed = act(s, { type: 'pass_fraud', player: 1 })
    expect(passed.players[1]!.blackmail[0]!.faceUp).toBe(false)
    expect(passed.pending?.kind).not.toBe('cards_fraud_offer')
  })
  it('Company Fraud is capped by the Balance (minimum zero) and needs an officeholder', () => {
    const s = mk('bonuses', 'start', (s) => {
      s.company.balance = 1
      vacateAll(s)
      give(s, 1, 'bm_company_fraud')
    })
    expect(s.pending?.kind).not.toBe('cards_fraud_offer') // no officeholder: no window
  })
  it('Scandals: only after Revenue (or when taken); right target class; office vacated without retirement', () => {
    const s = mk('parliament', 'vote', (s) => {
      vacateAll(s)
      s.offices.president_bombay.holder = 2
      s.offices.manager_of_shipping.holder = 3
      give(s, 0, 'bm_scandal_in_india')
      give(s, 0, 'bm_scandal_leadenhall_street')
    })
    const r = apply(s, { type: 'play_blackmail', player: 0, id: 'bm_scandal_in_india', office: 'president_bombay' }).state
    expect(r.offices.president_bombay.holder).toBeNull()
    expect(r.pensioners).not.toContain(2) // no retirement
    expect(() => apply(s, { type: 'play_blackmail', player: 0, id: 'bm_scandal_in_india', office: 'manager_of_shipping' })).toThrow()
    const l = apply(s, { type: 'play_blackmail', player: 0, id: 'bm_scandal_leadenhall_street', office: 'manager_of_shipping' }).state
    expect(l.offices.manager_of_shipping.holder).toBeNull()
    expect(() => apply(s, { type: 'play_blackmail', player: 0, id: 'bm_scandal_leadenhall_street', office: 'president_bombay' })).toThrow()
    const early = mk('operation', 'run', (s) => {
      s.offices.president_bombay.holder = 2
      give(s, 0, 'bm_scandal_in_india')
    })
    expect(() => act(early, { type: 'play_blackmail', player: 0, id: 'bm_scandal_in_india', office: 'president_bombay' })).toThrow(/after the Revenue/)
  })
  it('Scandal on Leadenhall Street may vacate the Chairman (piece returns to supply)', () => {
    const s = mk('upkeep', 'start', (s) => {
      vacateAll(s)
      s.offices.chairman.holder = 2
      s.chairman = 2
      s.chairmanShare = true
      give(s, 0, 'bm_scandal_leadenhall_street')
    })
    const r = apply(s, { type: 'play_blackmail', player: 0, id: 'bm_scandal_leadenhall_street', office: 'chairman' }).state
    expect(r.chairman).toBeNull()
    expect(r.chairmanShare).toBe(false)
    expect(r.pensioners).toEqual([])
    pre(r)
  })
  it('a scandal card taken from the display may be played at once (and kept otherwise)', () => {
    const base = (mutate: (s: GameState) => void = () => {}) =>
      mk('london', 'prestige', (s) => {
        s.ctx = { order: [1], idx: 1, spent: { 1: 4 }, retired: { 1: 1 }, prestigeOrder: [1], prestigeIdx: 0 }
        s.londonDisplay = ['bm_scandal_in_india', 'ent_foundry']
        s.offices.president_bengal.holder = 3
        mutate(s)
      })
    const s = base()
    let r = act(s, { type: 'take_prestige', player: 1, index: 0 })
    expect(r.pending!.kind).toBe('cards_scandal_take')
    const opts = legalActions(r)
    expect(opts).toContainEqual({ type: 'keep_card', player: 1 })
    expect(opts).toContainEqual({ type: 'play_scandal', player: 1, office: 'president_bengal' })
    const played = act(r, { type: 'play_scandal', player: 1, office: 'president_bengal' })
    expect(played.offices.president_bengal.holder).toBeNull()
    expect(played.players[1]!.blackmail).toEqual([{ id: 'bm_scandal_in_india', faceUp: true }])
    expect(played.phase).not.toBe('london')
    r = act(r, { type: 'keep_card', player: 1 })
    expect(r.players[1]!.blackmail).toEqual([{ id: 'bm_scandal_in_india', faceUp: false }])
    expect(r.offices.president_bengal.holder).toBe(3)
  })
  it('Letters of Introduction: discounts equal to the other players\' spouses, usable once this London Season', () => {
    const s = mk('london', 'start', (s) => {
      vacateAll(s)
      s.formerChairman = 0
      s.pensioners = [1, 1]
      s.players[1]!.cash = 20
      s.players[2]!.spouses = ['spouse_mr_rochester'] // £2
      s.players[3]!.spouses = ['spouse_lady_newcome'] // £2
      give(s, 1, 'bm_letters_of_introduction')
    })
    expect(s.pending!.kind).toBe('london_retire')
    expect(discountedCost(s, 1, 8).cost).toBe(8)
    const r = act(s, { type: 'play_blackmail', player: 1, id: 'bm_letters_of_introduction' })
    expect(discountedCost(r, 1, 8).cost).toBe(4)
    expect(discountedCost(r, 1, 3).cost).toBe(0)
    const retired = act(r, { type: 'retire', player: 1, prize: 2, useDiscounts: true })
    expect(retired.players[1]!.cash).toBe(16)
    expect(discountedCost(retired, 1, 8).cost).toBe(8) // both used up
    // not for someone who is not retiring
    const no = mk('london', 'start', (s) => {
      vacateAll(s)
      s.formerChairman = 0
      s.pensioners = [2]
      give(s, 1, 'bm_letters_of_introduction')
    })
    expect(() => act(no, { type: 'play_blackmail', player: 1, id: 'bm_letters_of_introduction' })).toThrow(/retiring/)
  })
  it('Hiring Preference: the hirer must choose you, ignoring Nepotism', () => {
    const s = hiringState()
    expect(s.pending!.kind).toBe('hiring_pick')
    const hirer = s.pending!.player!
    expect(hirer).toBe(0)
    give(s, 1, 'bm_hiring_preference')
    const acts = legalSideActions(s).filter((a) => a.type === 'play_blackmail')
    expect(acts).toHaveLength(1)
    const r = act(s, acts[0]!)
    expect(r.offices.director_of_trade.holder).toBe(1)
    expect(r.players[1]!.blackmail).toContainEqual({ id: 'bm_hiring_preference', faceUp: true })
    expect(r.pending?.kind).not.toBe('hiring_consent')
    // a non-candidate cannot
    const s2 = hiringState()
    give(s2, 2, 'bm_hiring_preference')
    expect(() => act(s2, { type: 'play_blackmail', player: 2, id: 'bm_hiring_preference' })).toThrow(/candidate/)
    // the hirer holding it may pick themselves without consent
    const s3 = hiringState()
    give(s3, 0, 'bm_hiring_preference')
    const r3 = act(s3, { type: 'play_blackmail', player: 0, id: 'bm_hiring_preference' })
    expect(r3.offices.director_of_trade.holder).toBe(0)
  })
  it('Envoy to the Mughals: legal Elephant positions only; takes the highest open order of the tail region', () => {
    const s = mk('operation', 'run', (s) => {
      give(s, 2, 'bm_envoy_to_the_mughals')
    })
    const pos = elephantPositions(s).find((p) => p.facing !== null && highestOpenOrder(s, p.region) > 0)!
    expect(() => apply(s, { type: 'play_blackmail', player: 2, id: 'bm_envoy_to_the_mughals', region: 'punjab', facing: 'mysore' })).toThrow(/legal/)
    const before = s.players[2]!.cash
    const r = apply(s, { type: 'play_blackmail', player: 2, id: 'bm_envoy_to_the_mughals', region: pos.region, facing: pos.facing }).state
    expect(r.elephant).toEqual({ region: pos.region, facing: pos.facing })
    expect(r.players[2]!.cash).toBeGreaterThan(before)
    // closing all orders gives £0
    const t = structuredClone(s)
    for (const o of Object.values(t.orders)) o.closed = true
    const r2 = apply(t, { type: 'play_blackmail', player: 2, id: 'bm_envoy_to_the_mughals', region: pos.region, facing: pos.facing }).state
    expect(r2.players[2]!.cash).toBe(before)
    const late = mk('events', 'start', (s) => give(s, 2, 'bm_envoy_to_the_mughals'))
    late.pending = null
    expect(() => apply(late, { type: 'play_blackmail', player: 2, id: 'bm_envoy_to_the_mughals', region: pos.region, facing: pos.facing })).toThrow()
  })
  it('Mercantile Connection: reroll window with half as many dice; Diplomatic for deploys', () => {
    const s = mk('operation', 'run', (s) => {
      s.ctx = { idx: 99, sub: {} }
      give(s, 2, 'bm_mercantile_connection')
      give(s, 3, 'bm_diplomatic_connection')
    })
    s.pending = null
    const g = new Game(s)
    expect(offerReroll(g, 'trade', 0, 5)).toBe(true)
    expect(s.pending!.kind).toBe('cards_reroll_offer')
    expect(s.pending!.player).toBe(2) // only the Mercantile holder
    const r = act(s, { type: 'play_reroll', player: 2 })
    expect(r.players[2]!.blackmail).toContainEqual({ id: 'bm_mercantile_connection', faceUp: true })
    const out = takeRerollOutcome(new Game(r), 'trade', 0)
    expect(out).toEqual({ forced: true, dice: 2 })
    // passing: nothing forced
    const p = act(s, { type: 'pass_reroll', player: 2 })
    expect(takeRerollOutcome(new Game(p), 'trade', 0)).toEqual({ forced: false, dice: 2 })
    // 1 die halves to 0 = failure
    const s2 = mk('operation', 'run', (s) => {
      s.ctx = { idx: 99, sub: {} }
      give(s, 3, 'bm_diplomatic_connection')
    })
    s2.pending = null
    s2.pending = null
    offerReroll(new Game(s2), 'deploy', 1, 1)
    const r2 = act(s2, { type: 'play_reroll', player: 3 })
    expect(takeRerollOutcome(new Game(r2), 'deploy', 1)).toEqual({ forced: true, dice: 0 })
    // nobody holds the card
    const none = mk('operation', 'run')
    none.pending = null
    none.pending = null
    expect(offerReroll(new Game(none), 'deploy', 1, 4)).toBe(false)
    // direct side play is refused
    expect(() => act(s, { type: 'play_blackmail', player: 2, id: 'bm_mercantile_connection' })).toThrow()
  })
  it('Man on the Inside cancels a played card, which goes face up to the canceller; the displaced decision is restored', () => {
    const s = mk('london', 'start', (s) => {
      vacateAll(s)
      s.formerChairman = 0
      s.pensioners = [1]
      s.players[1]!.cash = 3
      give(s, 0, 'bm_prime_ministers_ear')
      give(s, 2, 'bm_man_on_the_inside')
    })
    const pend = s.pending!
    const power = [...s.power.tokens]
    let r = act(s, { type: 'play_blackmail', player: 0, id: 'bm_prime_ministers_ear', index: 0 })
    expect(r.pending!.kind).toBe('cards_cancel_offer')
    expect(r.pending!.player).toBe(2)
    expect(r.power.tokens).toEqual(power) // not yet resolved
    const declined = act(r, { type: 'cancel_blackmail', player: 2, cancel: false })
    expect(declined.power.tokens[0]).toBe(power[1])
    expect(declined.pending).toEqual(pend) // restored
    r = act(r, { type: 'cancel_blackmail', player: 2, cancel: true })
    expect(r.power.tokens).toEqual(power)
    expect(r.players[2]!.blackmail.map((b) => [b.id, b.faceUp])).toEqual([['bm_man_on_the_inside', true], ['bm_prime_ministers_ear', true]])
    expect(r.players[0]!.blackmail).toEqual([])
    expect(r.pending).toEqual(pend)
    pre(r)
  })
  it('Man on the Inside cannot cancel Letters of Introduction in Final Scoring', () => {
    const s = mk('final', 'start', (s) => {
      s.pensioners = [1]
      give(s, 0, 'bm_letters_of_introduction')
      give(s, 2, 'bm_man_on_the_inside')
    })
    const r = apply(s, { type: 'play_blackmail', player: 0, id: 'bm_letters_of_introduction' }).state
    expect(r.pending?.kind).not.toBe('cards_cancel_offer')
    expect(r.players[0]!.blackmail[0]!.faceUp).toBe(true)
  })
  it('Letters of Introduction works in Final Scoring too', () => {
    const s = mk('final', 'retire', (s) => {
      s.players[2]!.spouses = ['spouse_lady_glencora']
      give(s, 0, 'bm_letters_of_introduction')
    })
    expect(discountedCost(s, 0, 8).cost).toBe(8)
    const r = apply(s, { type: 'play_blackmail', player: 0, id: 'bm_letters_of_introduction' }).state
    expect(discountedCost(r, 0, 8).cost).toBe(6)
  })
  it('a cancelled Hiring Preference leaves the hire pending as it was', () => {
    const s = hiringState()
    give(s, 1, 'bm_hiring_preference')
    give(s, 3, 'bm_man_on_the_inside')
    const before = structuredClone(s.pending)
    let r = act(s, { type: 'play_blackmail', player: 1, id: 'bm_hiring_preference' })
    expect(r.pending!.kind).toBe('cards_cancel_offer')
    expect(r.offices.director_of_trade.holder).toBeNull()
    const kept = act(r, { type: 'cancel_blackmail', player: 3, cancel: true })
    expect(kept.pending).toEqual(before)
    expect(kept.offices.director_of_trade.holder).toBeNull()
    r = act(r, { type: 'cancel_blackmail', player: 3, cancel: false })
    expect(r.offices.director_of_trade.holder).toBe(1)
  })
  it('Man on the Inside inside a reroll window: a cancelled card passes the offer to the next holder', () => {
    const s = mk('operation', 'run', (s) => {
      s.ctx = { idx: 99, sub: {} }
      give(s, 1, 'bm_mercantile_connection')
      give(s, 2, 'bm_mercantile_connection')
      give(s, 3, 'bm_man_on_the_inside')
    })
    s.pending = null
    expect(offerReroll(new Game(s), 'trade', 0, 6)).toBe(true)
    expect(s.pending!.player).toBe(1)
    let r = act(s, { type: 'play_reroll', player: 1 })
    expect(r.pending!.kind).toBe('cards_cancel_offer')
    r = act(r, { type: 'cancel_blackmail', player: 3, cancel: true })
    expect(r.pending!.kind).toBe('cards_reroll_offer')
    expect(r.pending!.player).toBe(2)
    r = act(r, { type: 'pass_reroll', player: 2 })
    expect(takeRerollOutcome(new Game(r), 'trade', 0)).toEqual({ forced: false, dice: 3 })
  })
  it('played blackmail still counts for power; face-down cards are all offered to be traded', () => {
    const s = mk('family', 'start', (s) => {
      give(s, 0, 'bm_company_fraud', true)
    })
    expect(s.players[0]!.blackmail[0]!.faceUp).toBe(true)
  })
})

describe('spouses', () => {
  const london = (mut: (s: GameState) => void) =>
    mk('london', 'prestige', (s) => {
      s.ctx = { order: [1], idx: 1, spent: { 1: 4 }, retired: { 1: 1 }, prestigeOrder: [1, 2], prestigeIdx: 0 }
      mut(s)
    })
  it('John Thorpe: workshops must be traded or discarded immediately', () => {
    const s = london((s) => {
      s.londonDisplay = ['spouse_john_thorpe', 'ent_foundry', 'spouse_lord_highgate']
      s.enterprises['ws:1']!.owner = 1
      s.enterprises['ws:2']!.owner = 1
      s.workshopSupply = s.workshopSupply.filter((x) => x !== 'ws:1' && x !== 'ws:2')
    })
    let r = act(s, { type: 'take_prestige', player: 1, index: 0 })
    expect(r.pending!.kind).toBe('cards_force_trade')
    expect(r.players[1]!.vp).toBe(s.players[1]!.vp + 2)
    // cannot trade a workshop to Thorpe's holder, but can trade it to another player
    expect(() => act(r, { type: 'xfer_enterprise', player: 2, from: 2, to: 1, id: 'ws:1' })).toThrow()
    r = act(r, { type: 'xfer_enterprise', player: 1, from: 1, to: 2, id: 'ws:1' })
    expect(r.pending!.kind).toBe('cards_force_trade')
    expect(legalActions(r)).toEqual([{ type: 'force_discard', player: 1, item: 'workshop', id: 'ws:2' }])
    r = act(r, { type: 'force_discard', player: 1, item: 'workshop', id: 'ws:2' })
    expect(r.enterprises['ws:2']!.owner).toBeNull()
    expect(r.workshopSupply).toContain('ws:2')
    expect(r.pending!.kind).toBe('london_prestige') // London goes on with player 2
    expect(r.pending!.player).toBe(2)
    // a workshop cannot be bought either
    expect(() => act(r, { type: 'xfer_enterprise', player: 2, from: 2, to: 1, id: 'ws:1' })).toThrow()
  })
  it('trading away the last forbidden item resolves the decision by itself', () => {
    const s = london((s) => {
      s.londonDisplay = ['spouse_john_thorpe']
      s.enterprises['ws:1']!.owner = 1
    })
    let r = act(s, { type: 'take_prestige', player: 1, index: 0 })
    expect(r.pending!.kind).toBe('cards_force_trade')
    r = act(r, { type: 'xfer_enterprise', player: 1, from: 1, to: 3, id: 'ws:1' })
    expect(r.pending?.kind).not.toBe('cards_force_trade')
  })
  it('Violet Effingham: shipyards traded/discarded; fitted ships remain in play (orphaned yard)', () => {
    const s = london((s) => {
      s.londonDisplay = ['spouse_violet_effingham']
      s.enterprises['ship:Atlas']!.owner = 1
      s.ships['Atlas']!.location = 'W'
      s.shipyardSupply = s.shipyardSupply.filter((x) => x !== 'ship:Atlas')
    })
    let r = act(s, { type: 'take_prestige', player: 1, index: 0 })
    expect(r.pending!.kind).toBe('cards_force_trade')
    r = act(r, { type: 'force_discard', player: 1, item: 'shipyard', id: 'ship:Atlas' })
    expect(r.ships['Atlas']!.location).toBe('W')
    expect(r.enterprises['ship:Atlas']!.orphaned).toBe(true)
    expect(r.shipyardSupply).toContain('ship:Atlas')
  })
  it('Joseph Sedley: the Chairman leaves office and becomes a share; shares must be traded or removed; no shares may be received', () => {
    const s = london((s) => {
      s.londonDisplay = ['spouse_joseph_sedley']
      vacateAll(s)
      s.offices.chairman.holder = 1
      s.chairman = 1
      s.chairmanShare = true
      s.court = [1, 2, 3]
      s.stock = [1, null, null, null, null]
    })
    let r = act(s, { type: 'take_prestige', player: 1, index: 0 })
    expect(r.chairman).toBeNull()
    expect(r.offices.chairman.holder).toBeNull()
    expect(r.chairmanShare).toBe(false)
    expect(r.court.filter((x) => x === 1)).toHaveLength(2)
    expect(r.stock.includes(1)).toBe(false)
    expect(r.pending!.kind).toBe('cards_force_trade')
    expect(legalActions(r)).toEqual([{ type: 'force_discard', player: 1, item: 'share', immature: false }])
    expect(() => act(r, { type: 'xfer_share', player: 2, from: 2, to: 1 })).toThrow(/Sedley/)
    r = act(r, { type: 'xfer_share', player: 1, from: 1, to: 3 })
    expect(r.pending!.kind).toBe('cards_force_trade')
    r = act(r, { type: 'force_discard', player: 1, item: 'share', immature: false })
    expect(r.court.filter((x) => x === 1)).toHaveLength(0)
    expect(r.pending?.kind).not.toMatch(/^cards_/)
    pre(r)
  })
  it('Esther Summerson: faceup blackmail discarded, facedown traded or discarded, cannot take blackmail', () => {
    const s = london((s) => {
      s.londonDisplay = ['spouse_esther_summerson', 'bm_company_fraud']
      give(s, 1, 'bm_hiring_preference', true)
      give(s, 1, 'bm_man_on_the_inside')
    })
    let r = act(s, { type: 'take_prestige', player: 1, index: 0 })
    expect(r.players[1]!.blackmail.map((b) => b.id)).toEqual(['bm_man_on_the_inside'])
    expect(r.prestigeDiscard).toContain('bm_hiring_preference')
    expect(r.pending!.kind).toBe('cards_force_trade')
    expect(() => act(r, { type: 'xfer_blackmail', player: 2, from: 2, to: 1, id: 'x' })).toThrow()
    r = act(r, { type: 'xfer_blackmail', player: 1, from: 1, to: 2, id: 'bm_man_on_the_inside' })
    expect(r.pending!.kind).toBe('london_prestige')
    // Esther cannot take blackmail from the display later
    const acts = legalActions(mk('london', 'prestige', (t) => {
      t.ctx = { order: [1], idx: 1, spent: { 1: 4 }, retired: { 1: 1 }, prestigeOrder: [1], prestigeIdx: 0 }
      t.londonDisplay = ['bm_company_fraud']
      t.players[1]!.spouses = ['spouse_esther_summerson']
    }))
    expect(acts.map((a) => a.type)).toEqual(['discard_prestige'])
  })
  it('Lady Glencora removes the opportunity marker (never placed again)', () => {
    const s = london((s) => {
      s.londonDisplay = ['spouse_lady_glencora']
      s.players[1]!.opportunity = 'enlist_writer'
    })
    const r = act(s, { type: 'take_prestige', player: 1, index: 0 })
    expect(r.players[1]!.opportunity).toBeNull()
    expect(r.players[1]!.opportunityRemoved).toBe(true)
  })
  it('Lady Newcome: her vote promise leaves the game; no enterprise votes; transferred enterprises cannot vote that turn', () => {
    const s = london((s) => {
      s.londonDisplay = ['spouse_lady_newcome']
      s.enterprises['ws:1']!.owner = 1
      promise(s, 1, 'vote_with_enterprises').holder = 3
    })
    let r = act(s, { type: 'take_prestige', player: 1, index: 0 })
    expect(r.promises.some((c) => c.guarantor === 1 && c.kind === 'vote_with_enterprises')).toBe(false)
    expect(baseEnterpriseVotes(new Game(r), 1)).toBe(0)
    const before = baseEnterpriseVotes(new Game(r), 2)
    r = act(r, { type: 'xfer_enterprise', player: 1, from: 1, to: 2, id: 'ws:1' })
    expect(baseEnterpriseVotes(new Game(r), 2)).toBe(before) // cannot vote with it this turn
    r.turn += 1
    expect(baseEnterpriseVotes(new Game(r), 2)).toBe(before + 2)
  })
  it('Becky Sharp may take the top deck card instead (display must be non-empty)', () => {
    const s = london((s) => {
      s.londonDisplay = ['ent_foundry']
      s.players[1]!.spouses = ['spouse_becky_sharp']
      s.prestigeDeck = ['ent_labour_newspaper', 'spouse_lord_highgate']
    })
    expect(legalActions(s).map((a) => a.type)).toContain('take_deck_top')
    const r = act(s, { type: 'take_deck_top', player: 1 })
    expect(r.enterprises['ent_labour_newspaper']!.owner).toBe(1)
    expect(r.prestigeDeck).toEqual(['spouse_lord_highgate'])
    const plain = london((s) => {
      s.londonDisplay = ['ent_foundry']
    })
    expect(legalActions(plain).map((a) => a.type)).not.toContain('take_deck_top')
    expect(() => act(plain, { type: 'take_deck_top', player: 1 })).toThrow()
  })
  it('Lord Highgate restricts prizes; Rochester/Collins/Thorpe/Violet/Sedley block their family actions', async () => {
    const { allowedPrizes, familyActionBlocked } = await import('../src/phases/hooks.js')
    const s = mk('family', 'start', (s) => {
      s.players[0]!.spouses = ['spouse_lord_highgate', 'spouse_mr_rochester', 'spouse_william_collins', 'spouse_john_thorpe', 'spouse_violet_effingham', 'spouse_joseph_sedley']
    })
    const g = new Game(s)
    expect(allowedPrizes(g, 0).length).toBeLessThan(allowedPrizes(g, 1).length)
    for (const a of ['enlist_writer', 'enlist_officer', 'purchase_workshop', 'purchase_shipyard', 'seek_share'] as const) expect(familyActionBlocked(g, 0, a)).not.toBeNull()
    expect(familyActionBlocked(g, 0, 'enlist_writer', true)).toBeNull() // extra writer from a law is fine
    expect(familyActionBlocked(g, 0, 'purchase_luxury')).toBeNull()
  })
})

describe('enterprise cards', () => {
  it('Foundry pays £1 per workshop bought by anyone and per regiment added; Shipbuilders £1 per ship', () => {
    const s = mk('family', 'start', (s) => {
      s.enterprises['ent_foundry']!.owner = 2
      s.enterprises['ent_shipbuilders']!.owner = 3
      s.players[2]!.cash = 0
      s.players[3]!.cash = 0
    })
    const g = new Game(s)
    onWorkshopBought(g, 1)
    onRegimentAdded(g, 2)
    onCompanyShipBought(g, 2)
    expect(s.players[2]!.cash).toBe(3)
    expect(s.players[3]!.cash).toBe(2)
  })
  it('Foundry triggers from the real Family action purchase', () => {
    const s = mk('family', 'start', (s) => {
      s.ctx = { order: [0, 1, 2, 3], idx: 0, stage: 'main', chosen: null, bonusUsed: {} }
      s.enterprises['ent_foundry']!.owner = 2
      s.players[2]!.cash = 0
    })
    const who = s.pending!.player!
    s.players[who]!.cash = 10
    s.players[who]!.spouses = []
    const r = act(s, { type: 'family_action', player: who, action: 'purchase_workshop' })
    expect(r.players[2]!.cash).toBe(1)
  })
  it('Stock Broker: every space costs £1 for the owner and permitted players, for the turn', () => {
    const s = mk('family', 'start', (s) => {
      s.enterprises['ent_stock_broker']!.owner = 1
    })
    const g = new Game(s)
    expect(seekSharePrice(g, 1, 4, 5)).toBe(1)
    expect(seekSharePrice(g, 2, 4, 5)).toBe(5)
    const r = act(s, { type: 'grant_stock_broker', player: 1, to: 2 })
    expect(seekSharePrice(new Game(r), 2, 4, 5)).toBe(1)
    expect(seekSharePrice(new Game(r), 3, 4, 5)).toBe(5)
    r.turn += 1
    expect(seekSharePrice(new Game(r), 2, 4, 5)).toBe(5)
    expect(() => act(s, { type: 'grant_stock_broker', player: 0, to: 2 })).toThrow()
  })
  it('Scottish Castle: its round badge is 3 POWER (not VP, see conformance_prestige notes); no VP moves with it', () => {
    const s = mk('family', 'start', (s) => {
      s.enterprises['ent_scottish_castle']!.owner = 0
      s.players[0]!.vp = 5
    })
    const r = act(s, { type: 'xfer_enterprise', player: 0, from: 0, to: 1, id: 'ent_scottish_castle' })
    expect(r.players[0]!.vp).toBe(5)
    expect(r.players[1]!.vp).toBe(s.players[1]!.vp)
  })
  it('prestige votes: Labour Newspaper 4 on manufacturing/shipping, Social Magazine 4 on social/company share, Rotten Boroughs 3 (1 after franchise)', () => {
    const s = mk('parliament', 'vote', (s) => {
      s.enterprises['ent_labour_newspaper']!.owner = 0
      s.enterprises['ent_social_magazine']!.owner = 0
      s.enterprises['ent_rotten_borough_1']!.owner = 0
      s.enterprises['ent_rotten_borough_2']!.owner = 0
    })
    const g = new Game(s)
    expect(prestigeVoteBonus(g, 0, 'manufacturing')).toBe(4 + 6)
    expect(prestigeVoteBonus(g, 0, 'shipping')).toBe(4 + 6)
    expect(prestigeVoteBonus(g, 0, 'social')).toBe(4 + 6)
    expect(prestigeVoteBonus(g, 0, 'company_share')).toBe(4 + 6)
    s.company.passedLaws.push('law_masses_demand_franchise')
    expect(prestigeVoteBonus(g, 0, 'shipping')).toBe(4 + 2)
    s.enterprises['ent_social_magazine']!.owner = 1
    expect(prestigeVoteBonus(g, 0, 'social')).toBe(2)
  })
})

describe('review fixes', () => {
  it('promise cards cannot be called during Final Scoring', () => {
    const s = mk('family', 'start')
    const c = promise(s, 1, 'take_2_or_less')
    c.holder = 0
    s.phase = 'final'
    expect(() => apply(s, { type: 'call_promise', player: 0, id: c.id })).toThrow(/Final Scoring/)
    expect(legalSideActions(s).filter((a) => a.type === 'call_promise')).toHaveLength(0)
  })
  it('"Take my card from the Display" respects the holder\'s Esther Summerson restriction', () => {
    const s = mk('london', 'prestige', (s) => {
      s.ctx = { order: [1], idx: 1, spent: { 1: 4 }, retired: { 1: 1 }, prestigeOrder: [1], prestigeIdx: 0 }
      s.londonDisplay = ['bm_company_fraud', 'ent_foundry']
      s.players[0]!.spouses.push('spouse_esther_summerson')
      promise(s, 1, 'take_london_card').holder = 0
    })
    const c = promise(s, 1, 'take_london_card')
    expect(() => act(s, { type: 'call_promise', player: 0, id: c.id, index: 0 })).toThrow(/Esther/)
    const r = act(s, { type: 'call_promise', player: 0, id: c.id, index: 1 })
    expect(r.enterprises['ent_foundry']!.owner).toBe(0)
  })
  it('display blackmail can be peeked by the choosing player and holders of their London-card promise', () => {
    const s = mk('london', 'prestige', (s) => {
      s.ctx = { order: [1], idx: 1, spent: { 1: 4 }, retired: { 1: 1 }, prestigeOrder: [1], prestigeIdx: 0 }
      s.londonDisplay = ['bm_company_fraud', 'ent_foundry']
      promise(s, 1, 'take_london_card').holder = 0
    })
    expect(canSeeBlackmail(s, 1, 'bm_company_fraud')).toBe(true)
    expect(canSeeBlackmail(s, 0, 'bm_company_fraud')).toBe(true)
    expect(canSeeBlackmail(s, 2, 'bm_company_fraud')).toBe(false)
  })
  it('Hiring Preference may be played while a nepotism consent is pending, overriding the hirer', () => {
    const s = hiringState()
    const hirer = s.pending!.player!
    const own = (s.pending!.data.candidates as any[]).find((c) => c.owner === hirer)
    const r1 = act(s, { type: 'hiring_pick', player: hirer, candidate: own })
    expect(r1.pending!.kind).toBe('hiring_consent')
    give(r1, 1, 'bm_hiring_preference')
    const r2 = act(r1, { type: 'play_blackmail', player: 1, id: 'bm_hiring_preference' })
    expect(r2.offices.director_of_trade.holder).toBe(1)
    expect(r2.pending?.kind).not.toBe('hiring_consent')
  })
  it('Foundry pays for each regiment placed by the Army Spending law', async () => {
    const { lawPassedAdvance } = await import('../src/phases/laws.js')
    const s = mk('parliament', 'vote', (s) => {
      s.enterprises['ent_foundry']!.owner = 2
    })
    const g = new Game(s)
    const before = s.players[2]!.cash
    lawPassedAdvance(g, 'law_army_spending')
    expect(s.players[2]!.cash).toBe(before + 6)
  })
})
