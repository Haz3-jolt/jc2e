// Sentence-level conformance audit: blackmail cards, promise cards, negotiation (rules p8, p9, p12; card texts + promise "TIMING AND CLARIFICATIONS").
// Checklist ids (B*, P*, N*) refer to engine/NOTES/conformance_blackmail_promises.md.
import { describe, expect, it } from 'vitest'
import { apply, legalActions, legalSideActions, newGame, run } from '../../src/engine.js'
import { Game } from '../../src/game.js'
import { checkInvariants } from '../../src/invariants.js'
import { supply } from '../../src/mech/basic.js'
import { powerOf } from '../../src/mech/scoring.js'
import { BLACKMAIL } from '../../src/data/index.js'
import { dropOfficeBonus, noteOfficeBonus, offerReroll, takeRerollOutcome } from '../../src/phases/contracts.js'
import { elephantPositions, highestOpenOrder } from '../../src/phases/cards_blackmail.js'
import { cs } from '../../src/phases/cards_state.js'
import { eligibleCards, voteAdvance, voteInit } from '../../src/phases/parliament_vote.js'
import { shipsInZone } from '../../src/mech/world.js'
import { discountedCost } from '../../src/phases/london.js'
import { REGION_DEFS } from '../../src/data/index.js'
import type { Action, GameState, OfficeId, Phase } from '../../src/types.js'
import { stateAt, vacateAll } from '../helpers.js'

const act = (s: GameState, a: Action) => apply(s, a).state
const pre = (s: GameState) => expect(checkInvariants(s)).toEqual([])

function scrub(s: GameState): void {
  const held = new Set<string>([...s.londonDisplay, ...s.players.flatMap((p) => [...p.blackmail.map((b) => b.id), ...p.spouses])])
  s.prestigeDeck = s.prestigeDeck.filter((x) => !held.has(x))
  s.prestigeDiscard = s.prestigeDiscard.filter((x) => !held.has(x))
}
/** State at (phase, step). london/family/bonuses run through the engine loop (real decision pending); others are static (a dummy pending keeps the loop idle). */
const mk = (phase: Phase, step: string, mut: (s: GameState) => void = () => {}, players = 4): GameState => {
  if (['london', 'family', 'bonuses'].includes(phase))
    return stateAt({ players }, phase, step, (s) => {
      s.turn = 3
      mut(s)
      scrub(s)
    })
  const s = newGame({ scenario: '1710', players, seed: 11 })
  s.pending = { id: 9999, kind: 'test_dummy', player: 0, prompt: '', data: {} }
  s.turn = 3
  s.phase = phase
  s.step = step
  s.ctx = {}
  mut(s)
  scrub(s)
  return s
}
const give = (s: GameState, p: number, id: string, faceUp = false) => {
  s.players[p]!.blackmail.push({ id, faceUp })
  s.prestigeDeck = s.prestigeDeck.filter((x) => x !== id)
  s.londonDisplay = s.londonDisplay.filter((x) => x !== id)
}
const promise = (s: GameState, guarantor: number, kind: string) => s.promises.find((c) => c.guarantor === guarantor && c.kind === kind)!
const play = (s: GameState, player: number, id: string, args: Record<string, unknown> = {}) => act(s, { type: 'play_blackmail', player, id, ...args })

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
const londonPrestige = (mut: (s: GameState) => void = () => {}) =>
  mk('london', 'prestige', (s) => {
    s.ctx = { order: [1, 2], idx: 2, spent: { 1: 4, 2: 2 }, retired: { 1: 1, 2: 1 }, prestigeOrder: [1, 2], prestigeIdx: 0 }
    s.londonDisplay = ['spouse_lady_glencora', 'ent_foundry', 'spouse_lord_highgate']
    mut(s)
  })

// ═══════════════════════════ NEGOTIATION (rules p8) ═══════════════════════════
describe('N: negotiation transfers (p8)', () => {
  it('N1 family cash moves freely at any time; the giver needs the money; no self-transfer; only the giver acts', () => {
    for (const [ph, st] of [['family', 'start'], ['operation', 'run'], ['parliament', 'vote'], ['upkeep', 'start']] as const) {
      const s = mk(ph, st, (s) => {
        s.players[0]!.cash = 5
        s.players[1]!.cash = 1
      })
      const r = act(s, { type: 'xfer_cash', player: 0, from: 0, to: 1, amount: 5 })
      expect([r.players[0]!.cash, r.players[1]!.cash]).toEqual([0, 6])
      expect(() => act(s, { type: 'xfer_cash', player: 0, from: 0, to: 1, amount: 6 })).toThrow()
      expect(() => act(s, { type: 'xfer_cash', player: 0, from: 0, to: 0, amount: 1 })).toThrow()
      expect(() => act(s, { type: 'xfer_cash', player: 1, from: 0, to: 1, amount: 1 })).toThrow()
      expect(() => act(s, { type: 'xfer_cash', player: 0, from: 0, to: 1, amount: 0 })).toThrow()
      expect(() => act(s, { type: 'xfer_cash', player: 0, from: 0, to: 1, amount: -2 })).toThrow()
    }
  })
  it('N2 enterprises: any enterprise card transfers; a luxury takes its 2 VP along ("adjust the victory point total"); shipyard keeps ship', () => {
    const s = mk('family', 'start', (s) => {
      s.enterprises['lx:1']!.owner = 0
      s.players[0]!.vp = 10
      s.players[1]!.vp = 4
      s.enterprises['ws:1']!.owner = 0
      s.enterprises['ship:Atlas']!.owner = 0
    })
    let r = act(s, { type: 'xfer_enterprise', player: 0, from: 0, to: 1, id: 'lx:1' })
    expect([r.players[0]!.vp, r.players[1]!.vp, r.enterprises['lx:1']!.owner]).toEqual([8, 6, 1])
    r = act(r, { type: 'xfer_enterprise', player: 1, from: 1, to: 0, id: 'lx:1' }) // and back again
    expect([r.players[0]!.vp, r.players[1]!.vp]).toEqual([10, 4])
    r = act(r, { type: 'xfer_enterprise', player: 0, from: 0, to: 2, id: 'ws:1' })
    r = act(r, { type: 'xfer_enterprise', player: 0, from: 0, to: 2, id: 'ship:Atlas' })
    expect([r.enterprises['ws:1']!.owner, r.enterprises['ship:Atlas']!.owner]).toEqual([2, 2])
    expect(() => act(r, { type: 'xfer_enterprise', player: 0, from: 0, to: 2, id: 'ws:1' })).toThrow() // no longer yours
    expect(() => act(s, { type: 'xfer_enterprise', player: 1, from: 0, to: 2, id: 'ws:1' })).toThrow() // only the giver
    pre(r)
  })
  it('N2b prestige-card enterprises are enterprises: transferable (Scottish Castle\'s ring is 3 POWER, so no VP moves)', () => {
    const s = mk('family', 'start', (s) => {
      s.enterprises['ent_scottish_castle']!.owner = 0
      s.prestigeDeck = s.prestigeDeck.filter((x) => x !== 'ent_scottish_castle')
      s.players[0]!.vp = 10
      s.players[1]!.vp = 0
    })
    const r = act(s, { type: 'xfer_enterprise', player: 0, from: 0, to: 1, id: 'ent_scottish_castle' })
    expect(r.enterprises['ent_scottish_castle']!.owner).toBe(1)
    expect([r.players[0]!.vp, r.players[1]!.vp]).toEqual([10, 0])
  })
  it('N3 face-down blackmail may be traded; face-up (played) blackmail may not', () => {
    const s = mk('family', 'start', (s) => {
      give(s, 0, 'bm_company_fraud')
      give(s, 0, 'bm_hiring_preference', true)
    })
    expect(() => act(s, { type: 'xfer_blackmail', player: 0, from: 0, to: 1, id: 'bm_hiring_preference' })).toThrow()
    const r = act(s, { type: 'xfer_blackmail', player: 0, from: 0, to: 1, id: 'bm_company_fraud' })
    expect(r.players[1]!.blackmail).toEqual([{ id: 'bm_company_fraud', faceUp: false }])
    expect(r.players[0]!.blackmail).toEqual([{ id: 'bm_hiring_preference', faceUp: true }])
    // the legal-action listing never offers a face-up card
    const offered = legalSideActions(s).filter((a) => a.type === 'xfer_blackmail')
    expect(offered.length).toBeGreaterThan(0)
    for (const a of offered) expect(s.players[a.from as number]!.blackmail.find((b) => b.id === a.id)!.faceUp).toBe(false)
    expect(offered.some((a) => a.id === 'bm_hiring_preference')).toBe(false)
  })
  it('N4 players "may allow others to peek" at face-down blackmail (owner consent); others still cannot see', async () => {
    const { canSeeBlackmail } = await import('../../src/phases/cards_state.js')
    const s = mk('family', 'start', (s) => give(s, 0, 'bm_company_fraud'))
    expect(canSeeBlackmail(s, 1, 'bm_company_fraud')).toBe(false)
    expect(canSeeBlackmail(s, 0, 'bm_company_fraud')).toBe(true)
    const p = act(s, { type: 'peek_blackmail', player: 0, to: 1, id: 'bm_company_fraud' })
    expect(canSeeBlackmail(p, 1, 'bm_company_fraud')).toBe(true)
    expect(canSeeBlackmail(p, 2, 'bm_company_fraud')).toBe(false)
    expect(() => act(s, { type: 'peek_blackmail', player: 1, to: 2, id: 'bm_company_fraud' })).toThrow() // not yours to show
  })
  it('N5 shares: the gaining player returns the previous owner\'s piece to supply and places one of their own', () => {
    const s = mk('family', 'start', (s) => {
      s.court = [0, 0, 1]
      s.immatureShares = []
    })
    const [s0, s1] = [supply(s, 0), supply(s, 1)]
    const r = act(s, { type: 'xfer_share', player: 0, from: 0, to: 1 })
    expect(r.court.filter((x) => x === 0)).toHaveLength(1)
    expect(r.court.filter((x) => x === 1)).toHaveLength(2)
    expect([supply(r, 0), supply(r, 1)]).toEqual([s0 + 1, s1 - 1])
    pre(r)
    expect(() => act(s, { type: 'xfer_share', player: 2, from: 2, to: 1 })).toThrow() // owns none
  })
  it('N6 "You may not transfer the Chairman": the Chairman slot piece is not a tradable share', () => {
    const c = mk('family', 'start', (s) => {
      vacateAll(s)
      s.offices.chairman.holder = 0
      s.chairman = 0
      s.chairmanShare = true
      s.court = []
    })
    expect(() => act(c, { type: 'xfer_share', player: 0, from: 0, to: 1 })).toThrow()
    expect(() => act(c, { type: 'xfer_enterprise', player: 0, from: 0, to: 1, id: 'chairman' })).toThrow()
  })
  it('N7 promise cards: trade with any player, return to guarantor, give to a third party', () => {
    const s = mk('family', 'start')
    const c = promise(s, 0, 'take_2_or_less')
    expect(c.holder).toBe(0)
    let r = act(s, { type: 'xfer_promise', player: 0, from: 0, to: 1, id: c.id })
    r = act(r, { type: 'xfer_promise', player: 1, from: 1, to: 2, id: c.id }) // third party
    expect(r.promises.find((x) => x.id === c.id)!.holder).toBe(2)
    r = act(r, { type: 'xfer_promise', player: 2, from: 2, to: 0, id: c.id }) // back to the guarantor
    expect(r.promises.find((x) => x.id === c.id)!.holder).toBe(0)
    expect(() => act(r, { type: 'xfer_promise', player: 1, from: 1, to: 2, id: c.id })).toThrow()
  })
  it('N8 not transferable: officeholders, writers, officers, spouses, laws, played blackmail, PM, trophies (no such action / id is refused)', () => {
    const s = mk('family', 'start', (s) => {
      s.players[0]!.spouses = ['spouse_lady_glencora']
      s.players[0]!.trophies = 2
    })
    for (const type of ['xfer_office', 'xfer_writer', 'xfer_officer', 'xfer_spouse', 'xfer_law', 'xfer_pm', 'xfer_trophy', 'xfer_trophies'])
      expect(() => act(s, { type, player: 0, from: 0, to: 1, id: 'x' }), type).toThrow()
    expect(() => act(s, { type: 'xfer_enterprise', player: 0, from: 0, to: 1, id: 'spouse_lady_glencora' })).toThrow()
    expect(() => act(s, { type: 'xfer_enterprise', player: 0, from: 0, to: 1, id: 'president_bombay' })).toThrow()
    expect(() => act(s, { type: 'xfer_blackmail', player: 0, from: 0, to: 1, id: 'spouse_lady_glencora' })).toThrow()
    // nothing in the side-action listing moves such items
    const types = new Set(legalSideActions(s).map((a) => a.type))
    for (const t of types) expect(['xfer_cash', 'xfer_enterprise', 'xfer_blackmail', 'xfer_share', 'xfer_promise', 'xfer_firm_share', 'peek_blackmail', 'call_promise', 'play_blackmail', 'grant_stock_broker', 'revoke_stock_broker']).toContain(t)
  })
  it('N9 golden rule: an enterprise that already voted cannot vote again for its new owner', () => {
    const s = mk('parliament', 'vote', (s) => {
      s.parliament.pm = 0
      s.parliament.current = { lawId: 'law_x', policyIndex: 0, support: 0, votes: {} }
      s.enterprises['ws:1']!.owner = 0
      for (const p of s.players) p.cash = 0
      s.players[1]!.cash = 5
    })
    s.pending = null
    const g = new Game(s)
    voteInit(g, false, 'social')
    voteAdvance(g)
    expect(s.pending!.kind).toBe('parl_vote')
    expect(s.pending!.player).toBe(0)
    let r = act(s, { type: 'parl_vote', player: 0, side: 'for', cash: 0, cards: ['ws:1'] })
    expect(r.parliament.current!.support).toBe(2)
    r = act(r, { type: 'xfer_enterprise', player: 0, from: 0, to: 1, id: 'ws:1' })
    expect(r.enterprises['ws:1']!.owner).toBe(1)
    expect(eligibleCards(new Game(r), 1).map((c) => c.id)).not.toContain('ws:1')
  })
  it('N10 once the game is over (Final Scoring) players may not negotiate, cash in promises or play blackmail', () => {
    for (const ph of ['final', 'over'] as const) {
      const s = mk(ph, 'start', (s) => {
        s.players[0]!.cash = 5
        s.enterprises['ws:1']!.owner = 0
        s.court = [0, 1]
        give(s, 0, 'bm_company_fraud')
        give(s, 0, 'bm_scandal_in_india')
        promise(s, 1, 'take_2_or_less').holder = 0
      })
      const tries: Action[] = [
        { type: 'xfer_cash', player: 0, from: 0, to: 1, amount: 1 },
        { type: 'xfer_enterprise', player: 0, from: 0, to: 1, id: 'ws:1' },
        { type: 'xfer_blackmail', player: 0, from: 0, to: 1, id: 'bm_company_fraud' },
        { type: 'xfer_share', player: 0, from: 0, to: 1 },
        { type: 'xfer_promise', player: 0, from: 0, to: 2, id: promise(s, 1, 'take_2_or_less').id },
        { type: 'peek_blackmail', player: 0, to: 1, id: 'bm_company_fraud' },
        { type: 'call_promise', player: 0, id: promise(s, 1, 'take_2_or_less').id },
        { type: 'play_blackmail', player: 0, id: 'bm_scandal_in_india', office: 'president_bombay' },
        { type: 'play_blackmail', player: 0, id: 'bm_company_fraud' },
      ]
      for (const a of tries) expect(() => apply(s, a), `${ph} ${a.type}`).toThrow()
    }
    // ...except where a card explicitly allows it: Letters of Introduction (in Final Scoring)
    const f = mk('final', 'start', (s) => give(s, 0, 'bm_letters_of_introduction'))
    const fa = legalSideActions(f)
    expect(fa.length).toBeGreaterThan(0)
    for (const a of fa) expect([a.type, a.id]).toEqual(['play_blackmail', 'bm_letters_of_introduction'])
    const r = play(f, 0, 'bm_letters_of_introduction')
    expect(r.players[0]!.blackmail).toEqual([{ id: 'bm_letters_of_introduction', faceUp: true }])
    expect(legalSideActions(mk('over', 'start'))).toEqual([])
  })
})

// ═══════════════════════════ PROMISE CARDS (p8 + card backs) ═══════════════════════════
describe('P: promise cards', () => {
  it('P1 every player has five promise cards (one of each kind) and starts holding them', () => {
    for (const n of [3, 4, 5, 6]) {
      const s = newGame({ scenario: '1710', players: n, seed: 5 })
      expect(s.promises).toHaveLength(5 * n)
      for (const p of s.players) {
        const mine = s.promises.filter((c) => c.guarantor === p.id)
        expect(mine.map((c) => c.kind).sort()).toEqual(['consent_nepotism', 'officeholder_bonus', 'take_2_or_less', 'take_london_card', 'vote_with_enterprises'])
        expect(mine.every((c) => c.holder === p.id)).toBe(true)
      }
    }
  })
  it('P2 only the holder may call, never your own promise, the card must exist', () => {
    const s = mk('family', 'start', (s) => {
      s.players[1]!.cash = 5
      promise(s, 1, 'take_2_or_less').holder = 0
    })
    const c = promise(s, 1, 'take_2_or_less')
    expect(() => act(s, { type: 'call_promise', player: 2, id: c.id })).toThrow()
    expect(() => act(s, { type: 'call_promise', player: 0, id: 'promise:nope' })).toThrow()
    expect(() => act(s, { type: 'call_promise', player: 1, id: promise(s, 1, 'take_london_card').id })).toThrow()
    expect(act(s, { type: 'call_promise', player: 0, id: c.id }).players[0]!.cash).toBe(s.players[0]!.cash + 2)
  })
  it('P3 "Take £2 or less from me": 1 or 2, never more, limited by the guarantor\'s cash, callable at any time (even mid-phase); card goes back', () => {
    for (const [ph, st] of [['family', 'start'], ['operation', 'run'], ['upkeep', 'start'], ['hiring', 'start']] as const) {
      const s = mk(ph, st, (s) => {
        s.players[1]!.cash = 5
        promise(s, 1, 'take_2_or_less').holder = 0
      })
      const c = promise(s, 1, 'take_2_or_less')
      const c0 = s.players[0]!.cash
      const r1 = act(s, { type: 'call_promise', player: 0, id: c.id, amount: 1 })
      expect([r1.players[1]!.cash, r1.players[0]!.cash]).toEqual([4, c0 + 1])
      expect(r1.promises.find((x) => x.id === c.id)!.holder).toBe(1)
      const r2 = act(s, { type: 'call_promise', player: 0, id: c.id })
      expect([r2.players[1]!.cash, r2.players[0]!.cash]).toEqual([3, c0 + 2])
      expect(() => act(s, { type: 'call_promise', player: 0, id: c.id, amount: 3 })).toThrow()
      expect(() => act(s, { type: 'call_promise', player: 0, id: c.id, amount: 0 })).toThrow()
    }
    const poor = mk('family', 'start', (s) => {
      s.players[1]!.cash = 1
      promise(s, 1, 'take_2_or_less').holder = 0
    })
    const r = act(poor, { type: 'call_promise', player: 0, id: promise(poor, 1, 'take_2_or_less').id })
    expect([r.players[1]!.cash, r.players[0]!.cash]).toEqual([0, poor.players[0]!.cash + 1])
    const broke = mk('family', 'start', (s) => {
      s.players[1]!.cash = 0
      promise(s, 1, 'take_2_or_less').holder = 0
    })
    expect(() => act(broke, { type: 'call_promise', player: 0, id: promise(broke, 1, 'take_2_or_less').id })).toThrow()
  })
  it('P3b taking cash can prevent a purchase: the guarantor\'s family action is re-planned from current cash (no stale decision)', () => {
    const s = mk('family', 'start')
    const g = s.pending!.player!
    const holder = (g + 1) % 4
    promise(s, g, 'take_2_or_less').holder = holder
    s.players[g]!.cash = 2
    const r = act(s, { type: 'call_promise', player: holder, id: promise(s, g, 'take_2_or_less').id })
    expect(r.players[g]!.cash).toBe(0)
    pre(r)
    if (r.pending) expect(legalActions(r).length).toBeGreaterThan(0)
  })
  it('P4 "Take my card from the London Season Display": start of the guarantor\'s turn in the final London step; guarantor still takes their own', () => {
    const s = londonPrestige((s) => {
      promise(s, 1, 'take_london_card').holder = 0
    })
    expect(s.pending!.kind).toBe('london_prestige')
    expect(s.pending!.player).toBe(1)
    const c = promise(s, 1, 'take_london_card')
    const r = act(s, { type: 'call_promise', player: 0, id: c.id, index: 1 })
    expect(r.enterprises['ent_foundry']!.owner).toBe(0)
    expect(r.londonDisplay).toEqual(['spouse_lady_glencora', 'spouse_lord_highgate'])
    expect(r.pending!.kind).toBe('london_prestige')
    expect(r.pending!.player).toBe(1) // "does not stop you from gaining a card through your own retirements"
    expect(r.promises.find((x) => x.id === c.id)!.holder).toBe(1)
    // not outside the guarantor's own prestige turn
    const other = londonPrestige((s) => {
      promise(s, 2, 'take_london_card').holder = 0
    })
    expect(() => act(other, { type: 'call_promise', player: 0, id: promise(other, 2, 'take_london_card').id, index: 0 })).toThrow()
    const fam = mk('family', 'start', (s) => {
      promise(s, 1, 'take_london_card').holder = 0
    })
    expect(() => act(fam, { type: 'call_promise', player: 0, id: promise(fam, 1, 'take_london_card').id, index: 0 })).toThrow()
  })
  it('P4b the holder may take blackmail from the display (and peek); Esther cannot; Becky\'s deck-top power does not apply to the call', () => {
    const s = londonPrestige((s) => {
      s.londonDisplay = ['bm_scandal_in_india', 'ent_foundry', 'spouse_lord_highgate']
      promise(s, 1, 'take_london_card').holder = 0
    })
    const { canSeeBlackmail } = require_cards_state()
    expect(canSeeBlackmail(s, 0, 'bm_scandal_in_india')).toBe(true) // holder may peek
    expect(canSeeBlackmail(s, 3, 'bm_scandal_in_india')).toBe(false)
    const e = londonPrestige((s) => {
      s.londonDisplay = ['bm_scandal_in_india', 'ent_foundry', 'spouse_lord_highgate']
      s.players[0]!.spouses = ['spouse_esther_summerson']
      promise(s, 1, 'take_london_card').holder = 0
    })
    expect(() => act(e, { type: 'call_promise', player: 0, id: promise(e, 1, 'take_london_card').id, index: 0 })).toThrow()
    const becky = londonPrestige((s) => {
      s.players[0]!.spouses = ['spouse_becky_sharp']
      promise(s, 1, 'take_london_card').holder = 0
    })
    const deckBefore = becky.prestigeDeck.length
    const r = act(becky, { type: 'call_promise', player: 0, id: promise(becky, 1, 'take_london_card').id, index: 0 })
    expect(r.prestigeDeck.length).toBe(deckBefore) // took from the display, not the deck
    expect(r.players[0]!.spouses).toContain('spouse_lady_glencora')
  })
  it('P5 "My consent for nepotism": only the hirer, only while an office is hired (not Commander appointment, not Chairman election)', () => {
    const s = hiringState()
    const hirer = s.pending!.player!
    const guarantor = 2
    const c = promise(s, guarantor, 'consent_nepotism')
    c.holder = hirer
    const called = act(s, { type: 'call_promise', player: hirer, id: c.id })
    expect(called.promises.find((x) => x.id === c.id)!.holder).toBe(guarantor)
    // other player holds it: not the hiring player
    const c3 = promise(s, 3, 'consent_nepotism')
    c3.holder = 1
    expect(() => act(s, { type: 'call_promise', player: 1, id: c3.id })).toThrow()
    // not during a Commander appointment or a Chairman election
    for (const kind of ['ops_mil_appoint', 'hiring_vote', 'hiring_fallback', 'parl_mo_consent']) {
      const t = structuredClone(s)
      t.pending = { id: 77, kind, player: hirer, prompt: '', data: { office: 'chairman' } }
      expect(() => act(t, { type: 'call_promise', player: hirer, id: c.id }), kind).toThrow()
    }
    // outside hiring
    const fam = mk('family', 'start', (s) => {
      promise(s, 2, 'consent_nepotism').holder = 0
    })
    expect(() => act(fam, { type: 'call_promise', player: 0, id: promise(fam, 2, 'consent_nepotism').id })).toThrow()
  })
  it('P5b rulebook p15 example: the Chairman hires a writer of their own with a "Consent to Nepotism" promise ignoring one consenter', () => {
    const s = hiringState()
    const hirer = s.pending!.player!
    const own = (s.pending!.data.candidates as { owner: number }[]).find((c) => c.owner === hirer)
    expect(own).toBeDefined()
    // without: the other candidate's owner(s) are asked for verbal consent
    const r1 = act(s, { type: 'hiring_pick', player: hirer, candidate: own })
    expect(r1.pending!.kind).toBe('hiring_consent')
    const asked = r1.pending!.player!
    // with the guarantor's promise called while that very consent is being asked: waived at once
    const c = promise(r1, asked, 'consent_nepotism')
    c.holder = hirer
    const r2 = act(r1, { type: 'call_promise', player: hirer, id: c.id })
    expect(r2.pending?.kind === 'hiring_consent' ? r2.pending.player : null).not.toBe(asked)
    expect(r2.promises.find((x) => x.id === c.id)!.holder).toBe(asked)
  })
  it('P6 "Take my officeholder\'s bonus": Company phase, after the office acted; amount = personal bonus; limited by cash', () => {
    const s = mk('operation', 'run', (s) => {
      s.players[1]!.cash = 10
      promise(s, 1, 'officeholder_bonus').holder = 0
    })
    const c = promise(s, 1, 'officeholder_bonus')
    expect(() => act(s, { type: 'call_promise', player: 0, id: c.id })).toThrow() // nothing earned yet
    noteOfficeBonus(new Game(s), 1, 'president_bombay', 4)
    const r = act(s, { type: 'call_promise', player: 0, id: c.id })
    expect([r.players[1]!.cash, r.players[0]!.cash]).toEqual([6, s.players[0]!.cash + 4])
    expect(r.promises.find((x) => x.id === c.id)!.holder).toBe(1)
    // limited by the guarantor's cash
    s.players[1]!.cash = 3
    expect(act(s, { type: 'call_promise', player: 0, id: c.id }).players[1]!.cash).toBe(0)
    // a catastrophic removal forfeits the bonus
    dropOfficeBonus(new Game(s), 1, 'president_bombay')
    expect(() => act(s, { type: 'call_promise', player: 0, id: c.id })).toThrow()
    // other phases: not during Company phase
    const fam = mk('family', 'start', (s) => {
      promise(s, 1, 'officeholder_bonus').holder = 0
      noteOfficeBonus(new Game(s), 1, 'president_bombay', 4)
    })
    expect(() => act(fam, { type: 'call_promise', player: 0, id: promise(fam, 1, 'officeholder_bonus').id })).toThrow()
  })
  it('P6b Superintendent in China and Governor General bonuses ("£1 per export icon / controlled region") are recorded as officeholder bonuses and dropped on catastrophe', () => {
    const china = (mut: (s: GameState) => void = () => {}) =>
      stateAt({}, 'operation', 'run', (s) => {
        s.ctx = { idx: 7, sub: {} }
        vacateAll(s)
        s.players.forEach((p) => (p.cash = 10))
        for (const r of Object.values(s.regions)) r.controlled = false
        s.regions.bengal.controlled = true
        s.regions.bombay.controlled = true
        Object.assign(s.offices.superintendent_china, { holder: 1, inPlay: true, ships: 3 })
        promise(s, 1, 'officeholder_bonus').holder = 0
        mut(s)
      })
    const s = china()
    expect(s.pending!.kind).toBe('ops_china_action')
    let paid = 0
    let cat = 0
    for (let k = 1; k < 80 && (!paid || !cat); k++) {
      const t = structuredClone(s)
      t.rng.s = (k * 2654435761) % 4294967296
      const r = apply(t, { type: 'trade', player: 1 })
      const ledger = cs(r.state).bonusLedger.filter((b) => b.player === 1 && b.office === 'superintendent_china').reduce((n, b) => n + b.amount, 0)
      const gained = r.state.players[1]!.cash - 10
      if (gained > 0) {
        paid++
        expect(ledger).toBe(gained) // recorded = what was personally earned
      } else expect(ledger).toBe(0)
      if (r.state.offices.superintendent_china.holder === null) cat++
    }
    expect(paid).toBeGreaterThan(0)
    expect(cat).toBeGreaterThan(0)
    // Governor General's Govern: £1 per Company-controlled region
    const gg = stateAt({}, 'operation', 'run', (s) => {
      s.ctx = { idx: 1, sub: {} }
      vacateAll(s)
      s.players.forEach((p) => (p.cash = 10))
      for (const r of Object.values(s.regions)) r.controlled = false
      s.regions.bengal.controlled = true
      s.regions.bombay.controlled = true
      Object.assign(s.offices.governor_general, { holder: 1, inPlay: true, treasury: 4 })
      s.offices.director_of_trade.inPlay = false
    })
    expect(gg.pending!.player).toBe(1)
    const act0 = legalActions(gg).find((a) => a.type === 'govern')
    expect(act0).toBeDefined()
    let ok = false
    for (let k = 1; k < 80 && !ok; k++) {
      const t = structuredClone(gg)
      t.rng.s = (k * 2654435761) % 4294967296
      const r = apply(t, { type: 'govern', player: 1, spend: 4 })
      const gained = r.state.players[1]!.cash - 10
      if (gained > 0) {
        ok = true
        expect(gained).toBe(2)
        expect(cs(r.state).bonusLedger).toContainEqual({ turn: r.state.turn, player: 1, office: 'governor_general', amount: 2 })
      }
    }
    expect(ok).toBe(true)
  })
  it('P7 "Vote with my enterprises": holder votes the guarantor\'s enterprises as if owned, even the Prime Minister\'s, against the law; card returns afterwards', () => {
    const s = mk('parliament', 'vote', (s) => {
      s.parliament.pm = 0
      s.parliament.current = { lawId: 'law_x', policyIndex: 0, support: 0, votes: {} }
      s.enterprises['ws:1']!.owner = 0 // PM's workshop: 2 votes
      for (const p of s.players) p.cash = 0
      promise(s, 0, 'vote_with_enterprises').holder = 1
    })
    s.pending = null
    const g = new Game(s)
    voteInit(g, false, 'social')
    voteAdvance(g)
    // PM may not vote against by themselves...
    expect(() => act(s, { type: 'parl_vote', player: 0, side: 'against', cash: 0, cards: ['ws:1'] })).toThrow()
    const r = act(s, { type: 'parl_vote', player: 0, side: 'none', cash: 0, cards: [] })
    expect(r.pending!.player).toBe(1)
    expect(eligibleCards(new Game(r), 1).map((c) => c.id)).toContain('ws:1')
    const r2 = act(r, { type: 'parl_vote', player: 1, side: 'against', cash: 0, cards: ['ws:1'] })
    expect(r2.parliament.current!.support).toBe(-2)
    expect(r2.players[0]!.votedCards).toContain('ws:1')
  })
  it('P8 simultaneous calls: the guarantor chooses which to fulfil when they cannot fulfil all', () => {
    const base = (cash: number) =>
      mk('operation', 'run', (s) => {
        s.players[1]!.cash = cash
        for (const p of [0, 2, 3]) s.players[p]!.cash = 0
        promise(s, 1, 'take_2_or_less').holder = 0
        promise(s, 1, 'officeholder_bonus').holder = 2
        noteOfficeBonus(new Game(s), 1, 'president_bombay', 4)
      })
    const calls = (s: GameState): Action[] => [
      { type: 'call', id: promise(s, 1, 'take_2_or_less').id, player: 0, amount: 2 },
      { type: 'call', id: promise(s, 1, 'officeholder_bonus').id, player: 2 },
    ]
    // plenty of cash: everything is honoured at once
    const rich = base(10)
    const r0 = act(rich, { type: 'call_promises', player: 0, calls: calls(rich) })
    expect([r0.players[0]!.cash, r0.players[2]!.cash, r0.players[1]!.cash]).toEqual([2, 4, 4])
    expect(r0.pending!.kind).toBe('test_dummy')
    // £3 cannot cover £2 + £4: player 1 chooses
    const s = base(3)
    const w = act(s, { type: 'call_promises', player: 2, calls: calls(s) })
    expect(w.pending!.kind).toBe('cards_promise_choose')
    expect(w.pending!.player).toBe(1)
    expect(legalActions(w).map((a) => a.id).sort()).toEqual(calls(s).map((c) => c.id).sort())
    expect(() => act(w, { type: 'choose_promise', player: 0, id: calls(s)[0]!.id })).toThrow() // only the guarantor chooses
    // chooses the bonus card: it takes all £3, the £2 call finds nothing left
    const a = act(w, { type: 'choose_promise', player: 1, id: calls(s)[1]!.id })
    expect([a.players[1]!.cash, a.players[2]!.cash, a.players[0]!.cash]).toEqual([0, 3, 0])
    expect(a.pending!.kind).toBe('test_dummy') // displaced decision restored
    expect(a.promises.find((x) => x.id === calls(s)[0]!.id)!.holder).toBe(0) // unfulfilled call keeps its card
    pre(a)
    // chooses the £2 card first: holder 0 gets £2, holder 2 gets the remaining £1
    const b = act(w, { type: 'choose_promise', player: 1, id: calls(s)[0]!.id })
    expect([b.players[1]!.cash, b.players[0]!.cash, b.players[2]!.cash]).toEqual([0, 2, 1])
    // validation: a caller who does not hold the card
    expect(() => act(s, { type: 'call_promises', player: 0, calls: [{ id: calls(s)[0]!.id, player: 3 }] })).toThrow()
  })
  it('P9 no calling promises after the game is over', () => {
    for (const ph of ['final', 'over'] as const) {
      const s = mk(ph, 'start', (s) => {
        promise(s, 1, 'take_2_or_less').holder = 0
      })
      expect(() => apply(s, { type: 'call_promise', player: 0, id: promise(s, 1, 'take_2_or_less').id })).toThrow()
      expect(() => apply(s, { type: 'call_promises', player: 0, calls: [{ id: promise(s, 1, 'take_2_or_less').id, player: 0 }] })).toThrow()
    }
  })
})
function require_cards_state() {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return { canSeeBlackmail: canSee }
}
import { canSeeBlackmail as canSee } from '../../src/phases/cards_state.js'

// ═══════════════════════════ BLACKMAIL CARDS ═══════════════════════════
describe('B: blackmail cards', () => {
  it('B0 ten cards; printed power icons 2,2,1,2,2,1,-,1,2,1; face-up and face-down both count for power; played cards are face up and stay with the player', () => {
    const ids = Object.keys(BLACKMAIL)
    expect(ids).toHaveLength(10)
    expect(ids.map((i) => BLACKMAIL[i]!.power)).toEqual([2, 2, 1, 2, 2, 1, 0, 1, 2, 1])
    const s = mk('family', 'start', (s) => {
      for (const p of s.players) p.blackmail = []
      give(s, 0, 'bm_company_fraud')
      give(s, 0, 'bm_scandal_in_india', true)
    })
    const base = powerOf(mk('family', 'start'), 0)
    expect(powerOf(s, 0)).toBe(base + 4)
  })
  it('B1 The Prime Minister\'s Ear: anytime on a turn before the Family phase; swaps two ADJACENT power markers', () => {
    const mkEar = () =>
      mk('london', 'start', (s) => {
        vacateAll(s)
        s.formerChairman = 0
        s.pensioners = [1]
        s.players[1]!.cash = 3
        give(s, 0, 'bm_prime_ministers_ear')
      })
    const s = mkEar()
    const t0 = [...s.power.tokens]
    // adjacency: top-second, second-bottom-left, second-bottom-right, bottom-left-bottom-right
    for (const [a, b] of [[0, 1], [1, 2], [1, 3], [2, 3]] as const) {
      const r = play(s, 0, 'bm_prime_ministers_ear', { a, b })
      const t = [...t0]
      ;[t[a], t[b]] = [t0[b]!, t0[a]!]
      expect(r.power.tokens).toEqual(t)
      expect(r.players[0]!.blackmail).toEqual([{ id: 'bm_prime_ministers_ear', faceUp: true }])
    }
    for (const [a, b] of [[0, 2], [0, 3], [0, 0], [4, 1]] as const) expect(() => play(s, 0, 'bm_prime_ministers_ear', { a, b })).toThrow()
    // from the Family phase on it is too late
    for (const [ph, st] of [['hiring', 'start'], ['operation', 'run'], ['events', 'start'], ['parliament', 'vote'], ['upkeep', 'start']] as const) {
      const late = mk(ph, st, (s) => give(s, 0, 'bm_prime_ministers_ear'))
      expect(() => play(late, 0, 'bm_prime_ministers_ear', { a: 0, b: 1 }), ph).toThrow()
    }
    // you must hold it face down
    expect(() => play(s, 1, 'bm_prime_ministers_ear', { a: 0, b: 1 })).toThrow()
  })
  it('B2 Company Fraud: start of Revenue; one die per officeholder; Balance lowered by 2x highest (min zero), player takes that much from the bank', () => {
    const mkF = (balance: number, offices: number) =>
      mk('bonuses', 'start', (s) => {
        vacateAll(s)
        const names: OfficeId[] = ['director_of_trade', 'manager_of_shipping', 'president_bombay']
        for (const o of names.slice(0, offices)) s.offices[o].holder = 1
        s.company.balance = balance
        s.players[1]!.cash = 0
        give(s, 1, 'bm_company_fraud')
      })
    const s = mkF(100, 3)
    expect(s.pending!.kind).toBe('cards_fraud_offer')
    // scan rng states: the result is always 2 * (max of 3 dice)
    const seen = new Set<number>()
    for (let k = 1; k < 30; k++) {
      const t = structuredClone(s)
      t.rng.s = k * 2654435761 % 4294967296
      const r = apply(t, { type: 'play_fraud', player: 1 })
      const line = r.log.map((l) => l.text).find((x) => x.startsWith('Company Fraud: rolls'))!
      const m = /rolls \[([\d,]+)\]: Company Balance −£(\d+), player 1 takes £(\d+)/.exec(line)!
      const rolls = m[1]!.split(',').map(Number)
      expect(rolls).toHaveLength(3) // one die per officeholder
      const taken = Number(m[3])
      expect(Number(m[2])).toBe(taken)
      expect(taken).toBe(2 * Math.max(...rolls))
      seen.add(taken)
    }
    expect([...seen].some((x) => x >= 8)).toBe(true) // 3 dice: high maxima occur
    // balance floor of zero: cannot lower below 0
    const low = mkF(3, 3)
    for (let k = 1; k < 20; k++) {
      const t = structuredClone(low)
      t.rng.s = k * 2654435761 % 4294967296
      const r = apply(t, { type: 'play_fraud', player: 1 })
      const m = /Company Balance −£(\d+), player 1 takes £(\d+)/.exec(r.log.map((l) => l.text).find((x) => x.startsWith('Company Fraud'))!)!
      expect(Number(m[1])).toBeLessThanOrEqual(3) // cannot lower the Balance below zero
      expect(m[2]).toBe(m[1])
    }
    // may be declined; goes face up only when played
    const passed = act(s, { type: 'pass_fraud', player: 1 })
    expect(passed.players[1]!.blackmail[0]!.faceUp).toBe(false)
    // no officeholders -> no window and cannot be played
    expect(mkF(100, 0).pending?.kind).not.toBe('cards_fraud_offer')
    // not at other times
    const mid = mk('hiring', 'start', (s) => {
      s.offices.president_bombay.holder = 1
      give(s, 1, 'bm_company_fraud')
    })
    expect(() => play(mid, 1, 'bm_company_fraud')).toThrow()
  })
  it('B2b Company Fraud: exactly one die per officeholder (the roll count = offices held)', () => {
    const s = mk('bonuses', 'start', (s) => {
      vacateAll(s)
      s.offices.president_bombay.holder = 1
      s.company.balance = 100
      s.players[1]!.cash = 0
      give(s, 1, 'bm_company_fraud')
    })
    const r = apply(s, { type: 'play_fraud', player: 1 })
    const line = r.log.map((l) => l.text).find((t) => t.startsWith('Company Fraud: rolls'))!
    expect(line).toMatch(/rolls \[\d\]:/) // a single die
  })
  it('B3 Letters of Introduction: only when retiring; discounts equal to all other players\' spouses; London Season and Final Scoring', () => {
    const s = mk('london', 'start', (s) => {
      vacateAll(s)
      s.formerChairman = 0
      s.pensioners = [1, 1]
      s.players[1]!.cash = 20
      s.players[2]!.spouses = ['spouse_mr_rochester'] // 2
      s.players[3]!.spouses = ['spouse_lady_newcome'] // 2
      s.players[1]!.spouses = ['spouse_lord_highgate'] // own spouse: not "other players'"
      give(s, 1, 'bm_letters_of_introduction')
    })
    expect(s.pending!.kind).toBe('london_retire')
    const own = discountedCost(s, 1, 8).cost
    const r = play(s, 1, 'bm_letters_of_introduction')
    expect(discountedCost(r, 1, 8).cost).toBe(own - 4)
    // someone not retiring may not play it
    expect(() => play(s, 2, 'bm_letters_of_introduction')).toThrow()
    const f = mk('final', 'start', (s) => {
      s.players[2]!.spouses = ['spouse_mr_rochester']
      give(s, 1, 'bm_letters_of_introduction')
    })
    const fr = play(f, 1, 'bm_letters_of_introduction')
    expect(cs(fr).letters[1]!.phase).toBe('final')
    // not in unrelated phases
    expect(() => play(mk('operation', 'run', (s) => give(s, 1, 'bm_letters_of_introduction')), 1, 'bm_letters_of_introduction')).toThrow()
  })
  it('B4/B5 Scandals: when taken from the display or after the Revenue phase; Leadenhall = any office except President/Governor/GG, India = those; vacate without retirement', () => {
    const offices = (s: GameState) => {
      vacateAll(s)
      s.offices.president_bombay.holder = 2
      s.offices.manager_of_shipping.holder = 3
      s.offices.director_of_trade.holder = 1
      s.offices.chairman.holder = 0
      s.chairman = 0
      s.chairmanShare = true
      give(s, 0, 'bm_scandal_in_india')
      give(s, 0, 'bm_scandal_leadenhall_street')
    }
    for (const ph of ['events', 'parliament', 'upkeep'] as const) {
      const s = mk(ph, ph === 'parliament' ? 'vote' : 'start', offices)
      const r = play(s, 0, 'bm_scandal_in_india', { office: 'president_bombay' })
      expect(r.offices.president_bombay.holder).toBeNull()
      expect(r.pensioners).not.toContain(2)
      expect(r.pensioners).toEqual(s.pensioners)
      for (const o of ['manager_of_shipping', 'director_of_trade', 'chairman']) expect(() => play(s, 0, 'bm_scandal_in_india', { office: o })).toThrow()
      for (const o of ['manager_of_shipping', 'director_of_trade', 'chairman']) {
        const l = play(s, 0, 'bm_scandal_leadenhall_street', { office: o })
        expect(l.offices[o as OfficeId].holder).toBeNull()
      }
      expect(() => play(s, 0, 'bm_scandal_leadenhall_street', { office: 'president_bombay' })).toThrow()
      expect(() => play(s, 0, 'bm_scandal_leadenhall_street', { office: 'president_madras' })).toThrow() // vacant: not even a Leadenhall target
    }
    // Governors and the Governor General count as India targets
    const g = mk('upkeep', 'start', (s) => {
      vacateAll(s)
      s.offices.governor_general.holder = 2
      s.offices.governor_general.inPlay = true
      give(s, 0, 'bm_scandal_in_india')
      give(s, 0, 'bm_scandal_leadenhall_street')
    })
    expect(play(g, 0, 'bm_scandal_in_india', { office: 'governor_general' }).offices.governor_general.holder).toBeNull()
    expect(() => play(g, 0, 'bm_scandal_leadenhall_street', { office: 'governor_general' })).toThrow()
    // too early: before / during Revenue
    for (const [ph, st] of [['london', 'start'], ['operation', 'run'], ['hiring', 'start']] as const) {
      const e = mk(ph, st, (s) => {
        s.offices.president_bombay.holder = 2
        give(s, 0, 'bm_scandal_in_india')
      })
      expect(() => play(e, 0, 'bm_scandal_in_india', { office: 'president_bombay' }), ph).toThrow()
    }
    const rev = mk('revenue', 'start', (s) => {
      s.offices.president_bombay.holder = 2
      give(s, 0, 'bm_scandal_in_india')
    })
    expect(() => play(rev, 0, 'bm_scandal_in_india', { office: 'president_bombay' })).toThrow()
  })
  it('B4b scandal taken from the display: the taker may play it immediately; Leadenhall may hit the taker\'s own rivals and vacated Chairman piece returns to supply', () => {
    const s = mk('london', 'prestige', (s) => {
      s.ctx = { order: [1], idx: 1, spent: { 1: 4 }, retired: { 1: 1 }, prestigeOrder: [1], prestigeIdx: 0 }
      s.londonDisplay = ['bm_scandal_leadenhall_street', 'ent_foundry']
      s.offices.manager_of_shipping.holder = 3
    })
    const r = act(s, { type: 'take_prestige', player: 1, index: 0 })
    expect(r.pending!.kind).toBe('cards_scandal_take')
    const out = act(r, { type: 'play_scandal', player: 1, office: 'manager_of_shipping' })
    expect(out.offices.manager_of_shipping.holder).toBeNull()
    expect(out.players[1]!.blackmail).toEqual([{ id: 'bm_scandal_leadenhall_street', faceUp: true }])
    expect(out.pensioners).toEqual(s.pensioners)
  })
  it('B6 Hiring Preference: play during hiring if you are a candidate; the hiring player must choose you; ignores Nepotism; not Chairman election', () => {
    const s = hiringState()
    give(s, 1, 'bm_hiring_preference')
    const r = play(s, 1, 'bm_hiring_preference')
    expect(r.offices.director_of_trade.holder).toBe(1)
    expect(r.players[1]!.blackmail).toContainEqual({ id: 'bm_hiring_preference', faceUp: true })
    expect(r.pending?.kind).not.toBe('hiring_consent')
    // not a candidate
    const t = hiringState()
    give(t, 2, 'bm_hiring_preference')
    expect(() => play(t, 2, 'bm_hiring_preference')).toThrow()
    // hirer picks own writer: consent pending, Preference overrides (candidate owns the writer ⇒ asked player)
    const u = hiringState()
    const hirer = u.pending!.player!
    const own = (u.pending!.data.candidates as { owner: number }[]).find((c) => c.owner === hirer)
    const w = act(u, { type: 'hiring_pick', player: hirer, candidate: own })
    expect(w.pending!.kind).toBe('hiring_consent')
    const asked = w.pending!.player!
    give(w, asked, 'bm_hiring_preference')
    const w2 = play(w, asked, 'bm_hiring_preference')
    expect(w2.offices.director_of_trade.holder).toBe(asked)
    // outside hiring
    const f = mk('family', 'start', (s) => give(s, 1, 'bm_hiring_preference'))
    expect(() => play(f, 1, 'bm_hiring_preference')).toThrow()
    // Chairman election is not hiring
    const el = hiringState()
    el.pending = { id: 88, kind: 'hiring_vote', player: 1, prompt: '', data: { office: 'chairman' } }
    give(el, 1, 'bm_hiring_preference')
    expect(() => play(el, 1, 'bm_hiring_preference')).toThrow()
  })
  it('B7 Envoy to the Mughals: anytime before Events in India; any LEGAL Elephant position; take £ = highest open order in the tail region', () => {
    const s = mk('operation', 'run', (s) => give(s, 2, 'bm_envoy_to_the_mughals'))
    const positions = elephantPositions(s)
    expect(positions.length).toBeGreaterThan(8)
    // every offered position is a real border / centre
    for (const p of positions) {
      if (p.facing !== null) expect(REGION_DEFS[p.region].neighborsClockwise).toContain(p.facing)
    }
    const pos = positions.find((p) => p.facing !== null && highestOpenOrder(s, p.region) > 1)!
    const before = s.players[2]!.cash
    const r = play(s, 2, 'bm_envoy_to_the_mughals', { region: pos.region, facing: pos.facing })
    expect(r.elephant).toEqual({ region: pos.region, facing: pos.facing })
    expect(r.players[2]!.cash).toBe(before + highestOpenOrder(s, pos.region))
    // closed orders are not open: close the best one and the payout drops to the next
    const t = structuredClone(s)
    const best = REGION_DEFS[pos.region].orders.filter((o) => !t.orders[o]!.closed).sort((a, b) => highestOrderValue(b) - highestOrderValue(a))[0]!
    t.orders[best]!.closed = true
    expect(highestOpenOrder(t, pos.region)).toBeLessThan(highestOpenOrder(s, pos.region) + 1)
    for (const o of REGION_DEFS[pos.region].orders) t.orders[o]!.closed = true
    expect(play(t, 2, 'bm_envoy_to_the_mughals', { region: pos.region, facing: pos.facing }).players[2]!.cash).toBe(before)
    // before the Events in India phase only
    for (const [ph, st] of [['london', 'start'], ['hiring', 'start'], ['bonuses', 'start'], ['revenue', 'start']] as const) {
      const e = mk(ph, st, (s) => give(s, 2, 'bm_envoy_to_the_mughals'))
      expect(() => play(e, 2, 'bm_envoy_to_the_mughals', { region: pos.region, facing: pos.facing }), ph).not.toThrow()
    }
    for (const [ph, st] of [['events', 'start'], ['parliament', 'vote'], ['upkeep', 'start']] as const) {
      const e = mk(ph, st, (s) => give(s, 2, 'bm_envoy_to_the_mughals'))
      expect(() => play(e, 2, 'bm_envoy_to_the_mughals', { region: pos.region, facing: pos.facing }), ph).toThrow()
    }
  })
  it('B7b Envoy legal positions follow rules p7/p30: centre of Company-controlled regions; a dominated region faces toward its sovereign (adjacent step); sovereign faces a neighbour it does not dominate', () => {
    const s = mk('operation', 'run')
    // Build a chain empire A-B-C (C not adjacent to capital A) from three regions where A~B~C but A!~C.
    const names = Object.keys(REGION_DEFS) as (keyof typeof REGION_DEFS)[]
    let chain: [string, string, string] | null = null
    for (const a of names) for (const b of REGION_DEFS[a].neighborsClockwise) for (const c of REGION_DEFS[b].neighborsClockwise) if (c !== a && !REGION_DEFS[a].neighborsClockwise.includes(c)) chain ??= [a, b, c]
    expect(chain).not.toBeNull()
    const [a, b, c] = chain!
    for (const r of Object.values(s.regions)) {
      r.controlled = false
      r.flag = null
    }
    const col = 0
    ;(s.regions as any)[a].flag = { kind: 'capital', color: col }
    ;(s.regions as any)[b].flag = { kind: 'dominated', capital: a, color: col }
    ;(s.regions as any)[c].flag = { kind: 'dominated', capital: a, color: col }
    const pos = elephantPositions(s)
    const cFacing = pos.filter((p) => p.region === c).map((p) => p.facing)
    expect(cFacing).toEqual([b]) // not the non-adjacent capital
    expect(pos.filter((p) => p.region === b).map((p) => p.facing)).toEqual([a])
    // the capital never faces a region it already dominates
    expect(pos.filter((p) => p.region === a).every((p) => p.facing !== b && p.facing !== c)).toBe(true)
    // controlled region: centre only
    ;(s.regions as any)[names.find((n) => n !== a && n !== b && n !== c)!].controlled = true
    const ctr = names.find((n) => s.regions[n].controlled)!
    expect(elephantPositions(s).filter((p) => p.region === ctr)).toEqual([{ region: ctr, facing: null }])
  })
  it('B8/B9 Mercantile / Diplomatic Connection: after a check; reroll with half as many dice (rounded down); zero dice = failure; only the matching roll', () => {
    const s = mk('operation', 'run', (s) => {
      s.ctx = { idx: 99, sub: {} }
      give(s, 2, 'bm_mercantile_connection')
      give(s, 3, 'bm_diplomatic_connection')
    })
    s.pending = null
    for (const [dice, half] of [[1, 0], [2, 1], [5, 2], [7, 3], [8, 4]] as const) {
      const t = structuredClone(s)
      expect(offerReroll(new Game(t), 'trade', 0, dice)).toBe(true)
      expect(t.pending!.player).toBe(2) // only the Mercantile holder is asked for a Trade roll
      const r = act(t, { type: 'play_reroll', player: 2 })
      expect(takeRerollOutcome(new Game(r), 'trade', 0)).toEqual({ forced: true, dice: half })
      const d = structuredClone(s)
      expect(offerReroll(new Game(d), 'deploy', 1, dice)).toBe(true)
      expect(d.pending!.player).toBe(3)
      const rd = act(d, { type: 'play_reroll', player: 3 })
      expect(takeRerollOutcome(new Game(rd), 'deploy', 1)).toEqual({ forced: true, dice: half })
    }
    // cannot be played outside the window
    expect(() => play(s, 2, 'bm_mercantile_connection')).toThrow()
    expect(() => play(s, 3, 'bm_diplomatic_connection')).toThrow()
    // a Trade roll never opens a Diplomatic offer and vice versa
    const none = structuredClone(s)
    none.players[2]!.blackmail = []
    expect(offerReroll(new Game(none), 'trade', 0, 4)).toBe(false)
  })
  it('B8b Mercantile Connection through the real President Trade roll: reroll uses half the dice, and the card goes face up', () => {
    const s = presidentTradeState()
    expect(s.pending!.kind).toBe('cards_reroll_offer')
    expect(s.pending!.player).toBe(3)
    expect(s.pending!.data.dice).toBe(4)
    const r = apply(s, { type: 'play_reroll', player: 3 })
    expect(r.state.players[3]!.blackmail).toContainEqual({ id: 'bm_mercantile_connection', faceUp: true })
    expect(r.log.map((l) => l.text).some((t) => /forced to reroll the Trade check with 2 dice/.test(t))).toBe(true)
    // declining leaves the roll as it was
    const p = apply(s, { type: 'pass_reroll', player: 3 })
    expect(p.log.map((l) => l.text).some((t) => /forced to reroll/.test(t))).toBe(false)
    // 1 die halves to zero dice: treated as a failed roll (never a success)
    const one = presidentTradeState(1)
    expect(one.pending!.kind).toBe('cards_reroll_offer')
    const f = apply(one, { type: 'play_reroll', player: 3 })
    expect(f.log.map((l) => l.text).some((t) => /forced to reroll the Trade check with 0 dice/.test(t))).toBe(true)
    expect(f.log.map((l) => l.text).some((t) => /Trade fails/.test(t))).toBe(true)
    expect(f.state.company.balance).toBe(one.company.balance)
  })
  it('B10 Man on the Inside: cancels a played blackmail card, which goes face up into the canceller\'s area; cannot cancel Letters in Final Scoring', () => {
    const base = () =>
      mk('events', 'start', (s) => {
        s.company.balance = 5
        give(s, 0, 'bm_envoy_to_the_mughals')
        give(s, 2, 'bm_man_on_the_inside')
      })
    const s = base()
    const pos = elephantPositions(s).find((p) => p.facing !== null)!
    s.phase = 'upkeep'
    s.step = 'start'
    give(s, 0, 'bm_scandal_in_india')
    s.offices.president_bombay.holder = 3
    const r = play(s, 0, 'bm_scandal_in_india', { office: 'president_bombay' })
    expect(r.pending!.kind).toBe('cards_cancel_offer')
    expect(r.pending!.player).toBe(2)
    expect(legalActions(r).map((a) => a.cancel).sort()).toEqual([false, true])
    expect(r.players[0]!.blackmail.map((b) => b.id)).not.toContain('bm_scandal_in_india') // while the window is open it is off the table
    const c = act(r, { type: 'cancel_blackmail', player: 2, cancel: true })
    expect(c.offices.president_bombay.holder).toBe(3) // effect cancelled
    expect(c.players[2]!.blackmail).toEqual(expect.arrayContaining([{ id: 'bm_scandal_in_india', faceUp: true }, { id: 'bm_man_on_the_inside', faceUp: true }]))
    expect(c.players[0]!.blackmail.map((b) => b.id)).not.toContain('bm_scandal_in_india')
    expect(c.pending!.kind).toBe('test_dummy') // displaced decision comes back
    pre(c)
    // declining lets the card resolve; the player keeps it face up and Man stays hidden
    const d = act(r, { type: 'cancel_blackmail', player: 2, cancel: false })
    expect(d.offices.president_bombay.holder).toBeNull()
    expect(d.players[0]!.blackmail).toContainEqual({ id: 'bm_scandal_in_india', faceUp: true })
    expect(d.players[2]!.blackmail).toEqual([{ id: 'bm_man_on_the_inside', faceUp: false }])
    // Man cannot be played on its own and a player cannot cancel their own card
    expect(() => play(s, 2, 'bm_man_on_the_inside')).toThrow()
    const own = base()
    own.phase = 'upkeep'
    own.players[2]!.blackmail.push({ id: 'bm_scandal_in_india', faceUp: false })
    own.offices.president_bombay.holder = 3
    expect(play(own, 2, 'bm_scandal_in_india', { office: 'president_bombay' }).offices.president_bombay.holder).toBeNull()
    void pos
    // Final Scoring: Letters of Introduction cannot be cancelled
    const f = mk('final', 'start', (s) => {
      give(s, 0, 'bm_letters_of_introduction')
      give(s, 2, 'bm_man_on_the_inside')
    })
    const fr = play(f, 0, 'bm_letters_of_introduction')
    expect(fr.pending!.kind).toBe('test_dummy')
    expect(fr.players[0]!.blackmail).toEqual([{ id: 'bm_letters_of_introduction', faceUp: true }])
    // but in the London Season it can
    const l = mk('london', 'start', (s) => {
      vacateAll(s)
      s.formerChairman = 0
      s.pensioners = [1]
      give(s, 1, 'bm_letters_of_introduction')
      give(s, 2, 'bm_man_on_the_inside')
    })
    expect(play(l, 1, 'bm_letters_of_introduction').pending!.kind).toBe('cards_cancel_offer')
  })
  it('B10b Man on the Inside: several holders are asked in turn order; one cancel ends it', () => {
    const s = mk('upkeep', 'start', (s) => {
      s.offices.president_bombay.holder = 3
      give(s, 0, 'bm_scandal_in_india')
      give(s, 1, 'bm_man_on_the_inside')
      give(s, 2, 'bm_man_on_the_inside')
    })
    const r = play(s, 0, 'bm_scandal_in_india', { office: 'president_bombay' })
    expect(r.pending!.player).toBe(1)
    const pass = act(r, { type: 'cancel_blackmail', player: 1, cancel: false })
    expect(pass.pending!.kind).toBe('cards_cancel_offer')
    expect(pass.pending!.player).toBe(2)
    const c = act(pass, { type: 'cancel_blackmail', player: 2, cancel: true })
    expect(c.offices.president_bombay.holder).toBe(3)
    expect(c.players[2]!.blackmail.filter((b) => b.faceUp).map((b) => b.id).sort()).toEqual(['bm_man_on_the_inside', 'bm_scandal_in_india'])
    expect(c.players[1]!.blackmail).toEqual([{ id: 'bm_man_on_the_inside', faceUp: false }])
  })
  it('B10c Man on the Inside also cancels a scandal played at once on being taken from the display; the canceller takes it face up', () => {
    const s = mk('london', 'prestige', (s) => {
      s.ctx = { order: [1], idx: 1, spent: { 1: 4 }, retired: { 1: 1 }, prestigeOrder: [1], prestigeIdx: 0 }
      s.londonDisplay = ['bm_scandal_in_india', 'ent_foundry']
      s.offices.president_bengal.holder = 3
      give(s, 2, 'bm_man_on_the_inside')
    })
    let r = act(s, { type: 'take_prestige', player: 1, index: 0 })
    expect(r.pending!.kind).toBe('cards_scandal_take')
    r = act(r, { type: 'play_scandal', player: 1, office: 'president_bengal' })
    expect(r.pending!.kind).toBe('cards_cancel_offer')
    expect(r.pending!.player).toBe(2)
    const c = act(r, { type: 'cancel_blackmail', player: 2, cancel: true })
    expect(c.offices.president_bengal.holder).toBe(3)
    expect(c.players[2]!.blackmail).toContainEqual({ id: 'bm_scandal_in_india', faceUp: true })
    expect(c.players[1]!.blackmail.map((b) => b.id)).not.toContain('bm_scandal_in_india')
    expect(c.phase).not.toBe('london') // the London Season carries on
    pre(c)
  })
  it('B11 played blackmail is placed face up in the player area and can never be transferred or replayed', () => {
    const s = mk('upkeep', 'start', (s) => {
      s.offices.president_bombay.holder = 3
      give(s, 0, 'bm_scandal_in_india')
    })
    const r = play(s, 0, 'bm_scandal_in_india', { office: 'president_bombay' })
    expect(r.players[0]!.blackmail).toEqual([{ id: 'bm_scandal_in_india', faceUp: true }])
    expect(() => act(r, { type: 'xfer_blackmail', player: 0, from: 0, to: 1, id: 'bm_scandal_in_india' })).toThrow()
    expect(() => play(r, 0, 'bm_scandal_in_india', { office: 'president_bombay' })).toThrow()
    expect(cs(r).played).toContainEqual({ turn: 3, player: 0, id: 'bm_scandal_in_india' })
  })
})
const highestOrderValue = (id: string): number => ORDER_VALUE(id)
import { ORDER_DEFS } from '../../src/data/index.js'
const ORDER_VALUE = (id: string): number => ORDER_DEFS[id]!.value

/** The Bombay President (player 1) has just rolled a Trade check with `spend` dice; player 3 holds Mercantile Connection. */
function presidentTradeState(spend = 4): GameState {
  let s = stateAt({}, 'operation', 'run', (s) => {
    s.ctx = { idx: 4, sub: {} }
    for (const o of Object.values(s.orders)) Object.assign(o, { closed: false, filled: false, writer: null })
    s.armies.bombay.commander = null
    s.extraShips.W = 0
    s.extraShips.W = 2 - shipsInZone(s, 'W')
    s.players.forEach((p) => (p.cash = 0))
    s.offices.president_bombay.holder = 1
    s.offices.president_bombay.treasury = 4
    give(s, 3, 'bm_mercantile_connection')
    scrub(s)
  })
  s = apply(s, { type: 'pres_pick', position: 'trade', player: 1 }).state
  s = apply(s, { type: 'trade_regions', regions: ['bombay'], player: 1 }).state
  s = apply(s, { type: 'trade_spend', amount: spend, player: 1 }).state
  return s
}
void legalSideActions
void supply
