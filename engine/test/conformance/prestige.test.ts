// Sentence-level conformance audit: the 20 prestige cards (10 spouses + 10 enterprise cards).
// Source of truth: Bridge Cards (Fronts) pages 2-3 (+ images), rulebook p8 (transfers), p9 (Power icon / Final Scoring), p11-12 (London Season,
// spouses, discounts), p13-14 (family actions), p34-36 (Parliament). Checklist and verdicts: NOTES/conformance_prestige.md (items P1..P95).
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { apply, legalActions, newGame, run } from '../../src/engine.js'
import { Game } from '../../src/game.js'
import { BLACKMAIL, PRESTIGE, PRIZES } from '../../src/data/index.js'
import { checkInvariants } from '../../src/invariants.js'
import { powerOf, windowsWithPrizes } from '../../src/mech/scoring.js'
import { powerAward } from '../../src/phases/final.js'
import type { Action, GameState, PlayerId } from '../../src/types.js'
import { stateAt, vacateAll } from '../helpers.js'

// Parliament tests stop the game when Parliament finishes (the phases after it belong to other modules).
const frz = vi.hoisted(() => ({ on: false }))
vi.mock('../../src/phases/flow.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/phases/flow.js')>()
  return {
    ...real,
    finishPhase: (g: Game) => {
      if (frz.on) g.pend('test_frozen', null, 'phase finished')
      else real.finishPhase(g)
    },
  }
})

const SPOUSES = [
  'spouse_lord_highgate',
  'spouse_lady_glencora',
  'spouse_william_collins',
  'spouse_becky_sharp',
  'spouse_joseph_sedley',
  'spouse_violet_effingham',
  'spouse_john_thorpe',
  'spouse_esther_summerson',
  'spouse_mr_rochester',
  'spouse_lady_newcome',
]
const ENTERPRISES = [
  'ent_shipbuilders',
  'ent_tax_collectors',
  'ent_labour_newspaper',
  'ent_foundry',
  'ent_stock_broker',
  'ent_social_magazine',
  'ent_scottish_castle',
  'ent_rotten_borough_1',
  'ent_rotten_borough_2',
  'ent_rotten_borough_3',
]
void BLACKMAIL

// ───────────────────────────── helpers ─────────────────────────────
const act = (s: GameState, a: Action): GameState => apply(s, a).state
/** Give an enterprise (any kind) to a player, taking it out of every supply / deck. */
function own(s: GameState, id: string, p: PlayerId | null): void {
  const e = s.enterprises[id]!
  e.owner = p
  if (p !== null) {
    s.workshopSupply = s.workshopSupply.filter((x) => x !== id)
    s.shipyardSupply = s.shipyardSupply.filter((x) => x !== id)
    s.luxurySupply = s.luxurySupply.filter((x) => x !== id)
    s.prestigeDeck = s.prestigeDeck.filter((x) => x !== id)
    s.prestigeDiscard = s.prestigeDiscard.filter((x) => x !== id)
    s.londonDisplay = s.londonDisplay.filter((x) => x !== id)
  }
}
/** Keep decks consistent after hand-editing: nothing held / in the display may also be in the deck or discard. */
function scrub(s: GameState): void {
  const held = new Set<string>([
    ...s.londonDisplay,
    ...s.players.flatMap((p) => [...p.blackmail.map((b) => b.id), ...p.spouses]),
    ...Object.values(s.enterprises).filter((e) => e.kind === 'prestige' && e.owner !== null).map((e) => e.id),
  ])
  s.prestigeDeck = s.prestigeDeck.filter((x) => !held.has(x))
  s.prestigeDiscard = s.prestigeDiscard.filter((x) => !held.has(x))
}
function giveBm(s: GameState, p: PlayerId, id: string, faceUp = false): void {
  s.players[p]!.blackmail.push({ id, faceUp })
  s.prestigeDeck = s.prestigeDeck.filter((x) => x !== id)
  s.londonDisplay = s.londonDisplay.filter((x) => x !== id)
}
/** Strip all starting enterprises/shares so that tests control exactly what players own. */
function clearAssets(s: GameState): void {
  for (const e of Object.values(s.enterprises)) {
    if (e.owner === null) continue
    e.owner = null
    if (e.kind === 'workshop' && !s.workshopSupply.includes(e.id)) s.workshopSupply.push(e.id)
    if (e.kind === 'shipyard' && !s.shipyardSupply.includes(e.id)) s.shipyardSupply.push(e.id)
    if (e.kind === 'luxury' && !s.luxurySupply.includes(e.id)) s.luxurySupply.push(e.id)
  }
  for (const p of s.players) p.vp = 0
}

/** London Season at its start: player 1 has `n` pensioners and lots of cash, nobody holds offices, `display` is set. Player 1 is asked to retire. */
function london(mut: (s: GameState) => void = () => {}, display: string[] = [], pensioners = 1): GameState {
  return stateAt({}, 'london', 'start', (s) => {
    s.turn = 2
    vacateAll(s)
    s.formerChairman = 0
    s.pensioners = Array(pensioners).fill(1)
    s.players[1]!.cash = 40
    s.londonDisplay = display
    mut(s)
    scrub(s)
  })
}
/** Retire player 1 to the cheapest prize (index 0, £2) so that the Prestige Cards step comes next. Returns the state with london_prestige pending for player 1. */
const toPrestige = (s: GameState, prize = 0): GameState => {
  let r = act(s, { type: 'retire', player: 1, prize, useDiscounts: true })
  // further pensioners of other players retire to the cheapest prize so the Prestige Cards step is reached
  while (r.pending?.kind === 'london_retire') r = act(r, { type: 'retire', player: r.pending.player!, prize: 0, useDiscounts: true })
  return r
}
/** London with spouse/blackmail/enterprise state prepared, player 1 retired, display card 0 ready to be taken. */
function atPick(display: string[], mut: (s: GameState) => void = () => {}): GameState {
  const s = toPrestige(london(mut, display))
  expect(s.pending?.kind).toBe('london_prestige')
  expect(s.pending?.player).toBe(1)
  return s
}
const take = (s: GameState, index = 0, p = 1) => act(s, { type: 'take_prestige', player: p, index })
const kinds = (s: GameState) => legalActions(s).map((a) => a.type)

describe('data: printed badges of the 20 prestige cards (Bridge fronts p2-3 images; diamond = VP, round = power)', () => {
  const VP: Record<string, number> = {
    spouse_mr_rochester: 2, spouse_esther_summerson: 2, spouse_john_thorpe: 2, spouse_violet_effingham: 3, spouse_joseph_sedley: 2,
    spouse_becky_sharp: 0, spouse_william_collins: 2, spouse_lady_glencora: 2, spouse_lord_highgate: 3, spouse_lady_newcome: 3,
  }
  const DISC: Record<string, number> = {
    spouse_mr_rochester: 2, spouse_esther_summerson: 1, spouse_john_thorpe: 2, spouse_violet_effingham: 1, spouse_joseph_sedley: 1,
    spouse_becky_sharp: 0, spouse_william_collins: 1, spouse_lady_glencora: 2, spouse_lord_highgate: 2, spouse_lady_newcome: 2,
  }
  it('P1 spouse victory points (diamond badges)', () => {
    for (const id of SPOUSES) expect(PRESTIGE[id]!.vp, id).toBe(VP[id])
  })
  it('P2 spouse retirement discounts (purple badges); Becky Sharp has none', () => {
    for (const id of SPOUSES) expect(PRESTIGE[id]!.discount, id).toBe(DISC[id])
  })
  it('P3 Becky Sharp: round POWER badge 2 and no VP; no other spouse has a power badge', () => {
    expect(PRESTIGE['spouse_becky_sharp']!.power).toBe(2)
    expect(PRESTIGE['spouse_becky_sharp']!.vp).toBe(0)
    for (const id of SPOUSES.filter((x) => x !== 'spouse_becky_sharp')) expect(PRESTIGE[id]!.power, id).toBe(0)
  })
  it('P4 Scottish Castle: its round badge is the POWER icon (3), not a VP diamond; 2 window icons; social', () => {
    const c = PRESTIGE['ent_scottish_castle']!
    expect([c.vp, c.power, c.windows, c.enterpriseType, c.votes]).toEqual([0, 3, 2, 'social', 0])
  })
  it('P5 enterprise cards: type icon (anchor shipping / gear manufacturing / top hat social), vote icons, no windows except the Castle', () => {
    const want: Record<string, [string, number]> = {
      ent_shipbuilders: ['shipping', 0], ent_tax_collectors: ['manufacturing', 0], ent_labour_newspaper: ['manufacturing', 4], ent_foundry: ['manufacturing', 0],
      ent_stock_broker: ['social', 0], ent_social_magazine: ['social', 4], ent_scottish_castle: ['social', 0],
      ent_rotten_borough_1: ['social', 3], ent_rotten_borough_2: ['social', 3], ent_rotten_borough_3: ['social', 3],
    }
    for (const id of ENTERPRISES) {
      const d = PRESTIGE[id]!
      expect([d.kind, d.enterpriseType, d.votes], id).toEqual(['enterprise', want[id]![0], want[id]![1]])
      expect(d.windows, id).toBe(id === 'ent_scottish_castle' ? 2 : 0)
      expect(d.vp + d.discount, id).toBe(0)
    }
    for (const id of SPOUSES) expect([PRESTIGE[id]!.kind, PRESTIGE[id]!.votes, PRESTIGE[id]!.windows], id).toEqual(['spouse', 0, 0])
  })
  it('P6 the 20 prestige cards and 10 blackmail cards are all in the deck/display at game start', () => {
    const s = newGame({ scenario: '1710', players: 4, seed: 3 })
    const all = [...s.prestigeDeck, ...s.londonDisplay, ...s.players.flatMap((p) => p.blackmail.map((b) => b.id))]
    for (const id of [...SPOUSES, ...ENTERPRISES]) expect(all, id).toContain(id)
    expect(Object.keys(PRESTIGE)).toHaveLength(20)
    expect(Object.keys(BLACKMAIL)).toHaveLength(10)
  })
})

describe('taking a prestige card in the London Season (p12)', () => {
  it('P7 each spouse: VP of the diamond badge are added at once; the spouse stays with the family', () => {
    for (const id of SPOUSES) {
      const s = atPick([id])
      const before = s.players[1]!.vp
      const r = take(s)
      expect(r.players[1]!.vp - before, id).toBe(PRESTIGE[id]!.vp)
      expect(r.players[1]!.spouses, id).toContain(id)
      expect(r.londonDisplay, id).not.toContain(id)
    }
  })
  it('P8 each enterprise card is owned by the taker, adds no VP, and is an enterprise of its type', () => {
    for (const id of ENTERPRISES) {
      const s = atPick([id])
      const before = s.players[1]!.vp
      const r = take(s)
      expect(r.enterprises[id]!.owner, id).toBe(1)
      expect(r.enterprises[id]!.type, id).toBe(PRESTIGE[id]!.enterpriseType)
      expect(r.players[1]!.vp - before, id).toBe(0)
    }
  })
  it('P9 spouses cannot be transferred (they are not enterprises); enterprise cards can (rulebook p8, p12)', () => {
    const s = atPick(['spouse_lord_highgate', 'ent_foundry'])
    let r = take(s, 0)
    expect(() => act(r, { type: 'xfer_enterprise', player: 1, from: 1, to: 2, id: 'spouse_lord_highgate' })).toThrow()
    expect(r.players[1]!.spouses).toContain('spouse_lord_highgate')
    r = take(atPick(['ent_foundry']))
    r = act(r, { type: 'xfer_enterprise', player: 1, from: 1, to: 2, id: 'ent_foundry' })
    expect(r.enterprises['ent_foundry']!.owner).toBe(2)
  })
  it('P10 transferring any of the 10 enterprise cards works and (no VP badge) moves no victory points', () => {
    for (const id of ENTERPRISES) {
      const s = stateAt({}, 'family', 'start', (t) => {
        t.turn = 2
        own(t, id, 0)
        t.players[0]!.vp = 7
        t.players[1]!.vp = 1
      })
      const r = act(s, { type: 'xfer_enterprise', player: 0, from: 0, to: 1, id })
      expect([r.players[0]!.vp, r.players[1]!.vp], id).toEqual([7, 1])
      expect(r.enterprises[id]!.owner).toBe(1)
    }
  })
})

describe('retirement discounts (p12: stack, usable by you alone, once per London Season and once per Final Scoring)', () => {
  const retire = (s: GameState, prize: number, useDiscounts = true) => act(s, { type: 'retire', player: 1, prize, useDiscounts })
  it('P11 each spouse discount lowers a retirement by exactly the printed amount (Becky: none)', () => {
    for (const id of SPOUSES) {
      const s = london((t) => {
        t.players[1]!.spouses = [id]
      })
      const cash = s.players[1]!.cash
      const r = retire(s, 3) // £14 prize
      expect(cash - r.players[1]!.cash, id).toBe(14 - PRESTIGE[id]!.discount)
    }
  })
  it('P12 discounts stack, and each is used once per London Season (second pensioner pays full)', () => {
    const s = london((t) => {
      t.players[1]!.spouses = ['spouse_mr_rochester', 'spouse_lady_glencora'] // -£2 -£2
    }, [], 2)
    const cash = s.players[1]!.cash
    let r = retire(s, 2) // £8 - 4 = £4
    expect(cash - r.players[1]!.cash).toBe(4)
    expect(r.pending?.kind).toBe('london_retire') // second pensioner
    const c2 = r.players[1]!.cash
    r = retire(r, 2)
    expect(c2 - r.players[1]!.cash).toBe(8)
  })
  it('P13 a discount never pays more than needed and leftover discounts stay available (cost cannot go below £0)', () => {
    const s = london((t) => {
      t.players[1]!.spouses = ['spouse_mr_rochester', 'spouse_lady_glencora', 'spouse_john_thorpe'] // 2+2+2
    }, [], 2)
    const cash = s.players[1]!.cash
    let r = retire(s, 0) // £2 prize: one £2 discount makes it free
    expect(r.players[1]!.cash).toBe(cash)
    r = retire(r, 1) // £4 prize: remaining two £2 discounts make it free
    expect(r.players[1]!.cash).toBe(cash)
  })
  it('P14 using discounts is optional (useDiscounts:false pays full price and keeps them)', () => {
    const s = london((t) => {
      t.players[1]!.spouses = ['spouse_mr_rochester']
    }, [], 2)
    const cash = s.players[1]!.cash
    let r = retire(s, 2, false)
    expect(cash - r.players[1]!.cash).toBe(8)
    r = retire(r, 2, true)
    expect(cash - 8 - r.players[1]!.cash).toBe(6)
  })
  it('P15 discounts can only be used by their owner: another family\'s spouse does not lower my cost', () => {
    const s = london((t) => {
      t.players[0]!.spouses = ['spouse_mr_rochester']
      t.players[2]!.spouses = ['spouse_lady_glencora']
    })
    const cash = s.players[1]!.cash
    expect(cash - retire(s, 2).players[1]!.cash).toBe(8)
  })
  it('P16 discounts are available again in the next London Season', () => {
    const s = london((t) => {
      t.players[1]!.spouses = ['spouse_mr_rochester']
      t.players[1]!.discountUsed = { spouse_mr_rochester: true }
    })
    // london 'start' resets the per-season usage
    const cash = s.players[1]!.cash
    expect(cash - retire(s, 2).players[1]!.cash).toBe(6)
  })
  it('P17 discounted spending decides the Prestige Cards order (p12 note)', () => {
    // player 1 (3 discounts, £8 prize -> pays £2) vs player 2 (£4 prize, pays £4): player 2 picks first even though prize 2 costs more
    const s = london((t) => {
      t.players[1]!.spouses = ['spouse_mr_rochester', 'spouse_lady_glencora', 'spouse_john_thorpe']
      t.pensioners = [1, 2]
      t.players[2]!.cash = 40
    }, ['ent_foundry', 'ent_shipbuilders', 'ent_stock_broker'])
    let r = retire(s, 2)
    r = act(r, { type: 'retire', player: 2, prize: 1, useDiscounts: true })
    expect(r.pending?.kind).toBe('london_prestige')
    expect(r.pending?.player).toBe(2)
  })
  it('P18 Final Scoring: discounts apply to the final retirement, once per Final Scoring', () => {
    const s = stateAt({}, 'final', 'start', (t) => {
      t.company.deregulated = false
      t.companyFailed = false
      vacateAll(t)
      t.pensioners = [1, 1]
      t.players[1]!.cash = 40
      t.players[1]!.spouses = ['spouse_mr_rochester']
      t.players[1]!.discountUsed = { spouse_mr_rochester: true } // stale usage from the last London Season is reset at Final Scoring start
    })
    expect(s.pending?.kind).toBe('econ_retire')
    const cash = s.players[1]!.cash
    let r = act(s, { type: 'retire', player: 1, prize: 2, useDiscounts: true })
    expect(cash - r.players[1]!.cash).toBe(6)
    const c2 = r.players[1]!.cash
    r = act(r, { type: 'retire', player: 1, prize: 2, useDiscounts: true })
    expect(c2 - r.players[1]!.cash).toBe(8)
  })
})

describe('Lord Highgate: "You may only retire to the 8 or 12 victory point prizes." (diamond 3 VP, -£2)', () => {
  const eight = PRIZES.filter((p) => p.vp >= 8).map((p) => p.index)
  it('P19 the prizes worth 8 and 12 VP are exactly the two top prizes', () => {
    expect(PRIZES.filter((p) => p.vp === 8 || p.vp === 12).map((p) => p.index)).toEqual(eight)
    expect(eight).toEqual([3, 4])
  })
  it('P20 London Season: only those two prizes are offered or accepted', () => {
    const s = london((t) => {
      t.players[1]!.spouses = ['spouse_lord_highgate']
    })
    const offered = new Set(legalActions(s).filter((a) => a.type === 'retire').map((a) => a.prize))
    expect([...offered].sort()).toEqual(eight)
    for (const p of [0, 1, 2]) expect(() => act(s, { type: 'retire', player: 1, prize: p })).toThrow()
    const r = act(s, { type: 'retire', player: 1, prize: 3, useDiscounts: true })
    expect(r.prizes[3]).toContain(1)
  })
  it('P21 Final Scoring: same restriction', () => {
    const s = stateAt({}, 'final', 'start', (t) => {
      t.companyFailed = false
      vacateAll(t)
      t.pensioners = [1]
      t.players[1]!.cash = 40
      t.players[1]!.spouses = ['spouse_lord_highgate']
    })
    expect(s.pending?.kind).toBe('econ_retire')
    expect(() => act(s, { type: 'retire', player: 1, prize: 2 })).toThrow()
    expect(act(s, { type: 'retire', player: 1, prize: 4 }).prizes[4]).toContain(1)
  })
  it('P22 with Highgate and too little cash the pensioner simply stays unretired (skip is always legal)', () => {
    const s = london((t) => {
      t.players[1]!.spouses = ['spouse_lord_highgate']
      t.players[1]!.cash = 5
    })
    expect(kinds(s)).toEqual(['skip_retirement'])
  })
  it('P23 taking Highgate later does not affect pieces already on lower prizes; it only restricts future retirements', () => {
    const s = atPick(['spouse_lord_highgate'], (t) => {
      t.prizes[0]!.push(1)
    })
    const r = take(s)
    expect(r.prizes[0]).toContain(1)
    expect(r.players[1]!.spouses).toContain('spouse_lord_highgate')
  })
})

// ───────────────────────────── family phase helpers ─────────────────────────────
/** Family phase at its start; player 0 acts first (4 players, no office holders => 7 vacancies). */
function family(mut: (s: GameState) => void = () => {}): GameState {
  return stateAt({}, 'family', 'start', (s) => {
    s.turn = 2
    vacateAll(s)
    s.formerChairman = 0
    s.company.passedLaws = []
    for (const p of s.players) p.cash = 20
    mut(s)
    scrub(s)
  })
}
const fam = (player: number, action: string, extra: Record<string, unknown> = {}): Action => ({ type: 'family_action', player, action, ...extra })
const familyActs = (s: GameState) => legalActions(s).filter((a) => a.type === 'family_action').map((a) => a.action as string)

describe('Lady Glencora: opportunity marker removed; never placed (-£2, 2 VP)', () => {
  it('P24 taking her removes the marker from the game (wherever it was)', () => {
    const s = atPick(['spouse_lady_glencora'], (t) => {
      t.players[1]!.opportunity = 'purchase_luxury'
    })
    const r = take(s)
    expect(r.players[1]!.opportunity).toBeNull()
    expect(r.players[1]!.opportunityRemoved).toBe(true)
  })
  it('P25 it is never placed when she takes an action, so choosing the same action every turn never gives a double action', () => {
    let s = family((t) => {
      t.players[0]!.spouses = ['spouse_lady_glencora']
      t.players[0]!.opportunityRemoved = true
      t.players[0]!.opportunity = null
    })
    expect(s.pending?.player).toBe(0)
    s = act(s, fam(0, 'enlist_officer'))
    expect(s.players[0]!.opportunity).toBeNull()
    expect(s.pending?.player).toBe(1) // no repeat decision
    // control: a normal player with the marker on the chosen action takes it twice
    let c = family((t) => {
      t.players[0]!.opportunity = 'enlist_officer'
    })
    c = act(c, fam(0, 'enlist_officer'))
    expect(c.pending?.player).toBe(0)
    expect(c.pending?.data.stage).toBe('repeat')
  })
  it('P26 she still gets extra actions from laws', () => {
    let s = family((t) => {
      t.company.passedLaws = ['law_army_spending'] // extra action: enlist an officer
      t.players[0]!.spouses = ['spouse_lady_glencora']
      t.players[0]!.opportunityRemoved = true
    })
    s = act(s, fam(0, 'purchase_luxury'))
    expect(s.pending?.player).toBe(0)
    expect(s.pending?.data.stage).toBe('extra')
    expect(s.pending?.data.action).toBe('enlist_officer')
    s = act(s, fam(0, 'enlist_officer'))
    expect(s.officersInTraining.filter((x) => x === 0)).toHaveLength(1)
  })
  it('P27 she still gets the extra writer when there are 4+ vacancies', () => {
    const s = family((t) => {
      t.players[0]!.spouses = ['spouse_lady_glencora']
      t.players[0]!.opportunityRemoved = true
    })
    expect(legalActions(s).some((a) => a.action === 'enlist_writer' && (a.presidencies as string[]).length === 2)).toBe(true)
    const r = act(s, fam(0, 'enlist_writer', { presidencies: ['bombay', 'madras'] }))
    expect([...r.writers.bombay, ...r.writers.madras].filter((x) => x === 0)).toHaveLength(2)
  })
})

describe('William Collins / Mr. Rochester: family-action bans with the law-extra exceptions', () => {
  it('P28 Collins may no longer enlist officers as his family action', () => {
    const s = family((t) => {
      t.players[0]!.spouses = ['spouse_william_collins']
    })
    expect(familyActs(s)).not.toContain('enlist_officer')
    expect(() => act(s, fam(0, 'enlist_officer'))).toThrow(/Collins/)
    expect(familyActs(s)).toContain('enlist_writer')
  })
  it('P29 ...but the extra officer from Army Spending is still permitted', () => {
    let s = family((t) => {
      t.company.passedLaws = ['law_army_spending']
      t.players[0]!.spouses = ['spouse_william_collins']
    })
    s = act(s, fam(0, 'purchase_luxury'))
    expect(s.pending?.data.stage).toBe('extra')
    expect(kinds(s)).toContain('family_action')
    s = act(s, fam(0, 'enlist_officer'))
    expect(s.officersInTraining.filter((x) => x === 0)).toHaveLength(1)
  })
  it('P30 Rochester may no longer enlist writers as his family action', () => {
    const s = family((t) => {
      t.players[0]!.spouses = ['spouse_mr_rochester']
    })
    expect(familyActs(s)).not.toContain('enlist_writer')
    expect(() => act(s, fam(0, 'enlist_writer', { presidencies: ['bombay'] }))).toThrow(/Rochester/)
    expect(familyActs(s)).toContain('enlist_officer')
  })
  it('P31 ...but the extra single writer from Tenure Limits is still permitted (and is a single writer only)', () => {
    let s = family((t) => {
      t.company.passedLaws = ['law_tenure_limits']
      t.players[0]!.spouses = ['spouse_mr_rochester']
    })
    s = act(s, fam(0, 'enlist_officer'))
    expect(s.pending?.data.stage).toBe('extra')
    expect(legalActions(s).some((a) => a.action === 'enlist_writer' && (a.presidencies as string[]).length === 2)).toBe(false)
    s = act(s, fam(0, 'enlist_writer', { presidencies: ['bengal'] }))
    expect(s.writers.bengal.filter((x) => x === 0)).toHaveLength(1)
  })
  it('P32 Collins/Rochester do not restrict other families, other actions, nor hold when the spouse is absent', () => {
    const s = family((t) => {
      t.players[1]!.spouses = ['spouse_william_collins', 'spouse_mr_rochester']
    })
    expect(familyActs(s)).toContain('enlist_officer')
    expect(familyActs(s)).toContain('enlist_writer')
  })
})

describe('John Thorpe / Violet Effingham / Joseph Sedley / Esther Summerson: forbidden items', () => {
  it('P33 Thorpe: no more workshop purchases, including the extra workshop from Calico Acts', () => {
    let s = family((t) => {
      t.company.passedLaws = ['law_calico_acts']
      t.players[0]!.spouses = ['spouse_john_thorpe']
    })
    expect(familyActs(s)).not.toContain('purchase_workshop')
    expect(() => act(s, fam(0, 'purchase_workshop'))).toThrow(/Thorpe/)
    s = act(s, fam(0, 'purchase_luxury'))
    expect(s.pending?.player).toBe(1) // no extra-action decision for Thorpe's family
  })
  it('P34 Thorpe: workshops owned when taking him must be traded or discarded, immediately after taking', () => {
    const s = atPick(['spouse_john_thorpe', 'ent_foundry'], (t) => {
      clearAssets(t)
      own(t, 'ws:1', 1)
      own(t, 'ws:2', 1)
      t.pensioners = [1, 2]
    })
    let r = take(s)
    expect(r.pending?.kind).toBe('cards_force_trade')
    expect(r.pending?.player).toBe(1)
    // the only options are discarding one of the two workshops
    expect(legalActions(r).map((a) => `${a.type}:${a.item}:${a.id}`).sort()).toEqual(['force_discard:workshop:ws:1', 'force_discard:workshop:ws:2'])
    // trade one (negotiated trade = transfer) and discard the other
    r = act(r, { type: 'xfer_enterprise', player: 1, from: 1, to: 2, id: 'ws:1' })
    expect(r.enterprises['ws:1']!.owner).toBe(2)
    expect(r.pending?.kind).toBe('cards_force_trade')
    r = act(r, { type: 'force_discard', player: 1, item: 'workshop', id: 'ws:2' })
    expect(r.enterprises['ws:2']!.owner).toBeNull()
    expect(r.workshopSupply).toContain('ws:2')
    expect(r.pending?.kind).toBe('london_prestige') // the London Season carries on with the next player
    expect(r.pending?.player).toBe(2)
  })
  it('P35 Thorpe: workshops cannot be received afterwards either', () => {
    const s = family((t) => {
      clearAssets(t)
      own(t, 'ws:1', 0)
      t.players[1]!.spouses = ['spouse_john_thorpe']
    })
    expect(() => act(s, { type: 'xfer_enterprise', player: 0, from: 0, to: 1, id: 'ws:1' })).toThrow(/Thorpe/)
    // luxuries/other enterprises can still be received
    const t = family((x) => {
      own(x, 'ent_foundry', 0)
      x.players[1]!.spouses = ['spouse_john_thorpe']
    })
    expect(act(t, { type: 'xfer_enterprise', player: 0, from: 0, to: 1, id: 'ent_foundry' }).enterprises['ent_foundry']!.owner).toBe(1)
  })
  it('P36 Violet: no more shipyard purchases (also not the Ship Subsidy extra action)', () => {
    let s = family((t) => {
      t.company.passedLaws = ['law_ship_subsidy']
      t.players[0]!.spouses = ['spouse_violet_effingham']
    })
    expect(familyActs(s)).not.toContain('purchase_shipyard')
    expect(() => act(s, fam(0, 'purchase_shipyard'))).toThrow(/Violet/)
    s = act(s, fam(0, 'purchase_luxury'))
    expect(s.pending?.player).toBe(1)
  })
  it('P37 Violet: shipyards owned must be traded or discarded; fitted ships stay in play; the yard cannot be bought while its ship is in play', () => {
    const s = atPick(['spouse_violet_effingham', 'ent_foundry'], (t) => {
      clearAssets(t)
      own(t, 'ship:Atlas', 1)
      t.ships['Atlas']!.location = 'W'
      t.pensioners = [1, 2]
    })
    let r = take(s)
    expect(r.pending?.kind).toBe('cards_force_trade')
    expect(legalActions(r)).toEqual([{ type: 'force_discard', player: 1, item: 'shipyard', id: 'ship:Atlas' }])
    r = act(r, { type: 'force_discard', player: 1, item: 'shipyard', id: 'ship:Atlas' })
    expect(r.ships['Atlas']!.location).toBe('W') // fitted ship remains in play
    expect(r.enterprises['ship:Atlas']!.owner).toBeNull()
    expect(r.shipyardSupply).toContain('ship:Atlas')
    // Family phase: another player buys a shipyard although the orphaned yard is first in the supply: they get a different one
    let f = family((t) => {
      t.shipyardSupply = ['ship:Atlas', ...r.shipyardSupply.filter((x) => x !== 'ship:Atlas')]
      t.ships['Atlas']!.location = 'W'
      t.enterprises['ship:Atlas']!.orphaned = true
    })
    f = act(f, fam(0, 'purchase_shipyard'))
    expect(f.enterprises['ship:Atlas']!.owner).toBeNull()
    expect(Object.values(f.enterprises).filter((e) => e.kind === 'shipyard' && e.owner === 0)).toHaveLength(1)
  })
  it('P38 Violet: shipyards cannot be received by transfer', () => {
    const s = family((t) => {
      own(t, 'ship:Atlas', 0)
      t.players[1]!.spouses = ['spouse_violet_effingham']
    })
    expect(() => act(s, { type: 'xfer_enterprise', player: 0, from: 0, to: 1, id: 'ship:Atlas' })).toThrow(/Violet/)
  })
  it('P39 Sedley: no more seeking shares (also not via the Debt Restructure extra action)', () => {
    let s = family((t) => {
      t.company.passedLaws = ['law_debt_restructure']
      t.players[0]!.spouses = ['spouse_joseph_sedley']
    })
    expect(familyActs(s)).not.toContain('seek_share')
    expect(() => act(s, fam(0, 'seek_share', { slot: 0 }))).toThrow(/Sedley/)
    s = act(s, fam(0, 'purchase_luxury'))
    expect(s.pending?.player).toBe(1)
  })
  it('P40 Sedley as Chairman: the Chairman piece goes back into the Court as a share, the office is vacated; shares must be traded or removed', () => {
    const s0 = london((t) => {
      t.court = [1, 2, 3]
      t.stock = [1, null, null, null, null]
      t.pensioners = [1, 2]
    }, ['spouse_joseph_sedley', 'ent_foundry'])
    // the Chairman is installed after Attrition (his roll would otherwise be random)
    s0.offices.chairman.holder = 1
    s0.chairman = 1
    s0.chairmanShare = true
    const s = toPrestige(s0)
    let r = take(s)
    expect(r.chairman).toBeNull()
    expect(r.offices.chairman.holder).toBeNull()
    expect(r.chairmanShare).toBe(false)
    expect(r.court.filter((x) => x === 1)).toHaveLength(2) // the former Court share plus the Chairman's piece
    expect(r.pending?.kind).toBe('cards_force_trade')
    expect(legalActions(r)).toEqual([{ type: 'force_discard', player: 1, item: 'share', immature: false }])
    r = act(r, { type: 'xfer_share', player: 1, from: 1, to: 3 }) // trade one
    expect(r.court.filter((x) => x === 1)).toHaveLength(1)
    expect(r.pending?.kind).toBe('cards_force_trade')
    r = act(r, { type: 'force_discard', player: 1, item: 'share', immature: false }) // remove the other
    expect(r.court.filter((x) => x === 1)).toHaveLength(0)
    expect(r.pending?.kind).toBe('london_prestige')
    expect(r.pending?.player).toBe(2)
    expect(checkInvariants(r)).toEqual([])
  })
  it('P41 Sedley: shares cannot be received later; pieces waiting on the Stock Exchange are not kept (they may not become shares)', () => {
    const s = atPick(['spouse_joseph_sedley'], (t) => {
      t.court = [2, 2]
      t.stock = [null, 1, null, null, null]
    })
    const r = take(s)
    expect(r.stock.includes(1)).toBe(false)
    expect(() => act(r, { type: 'xfer_share', player: 2, from: 2, to: 1 })).toThrow(/Sedley/)
  })
  it('P42 Esther: facedown blackmail must be traded or discarded, faceup blackmail is discarded at once', () => {
    const s = atPick(['spouse_esther_summerson', 'bm_company_fraud'], (t) => {
      giveBm(t, 1, 'bm_hiring_preference', true)
      giveBm(t, 1, 'bm_man_on_the_inside')
      giveBm(t, 1, 'bm_mercantile_connection')
      t.pensioners = [1, 2]
    })
    let r = take(s)
    expect(r.players[1]!.blackmail.map((b) => b.id).sort()).toEqual(['bm_man_on_the_inside', 'bm_mercantile_connection'])
    expect(r.prestigeDiscard).toContain('bm_hiring_preference')
    expect(r.pending?.kind).toBe('cards_force_trade')
    r = act(r, { type: 'xfer_blackmail', player: 1, from: 1, to: 2, id: 'bm_man_on_the_inside' })
    expect(r.pending?.kind).toBe('cards_force_trade')
    r = act(r, { type: 'force_discard', player: 1, item: 'blackmail', id: 'bm_mercantile_connection' })
    expect(r.players[1]!.blackmail).toHaveLength(0)
    expect(r.prestigeDiscard).toContain('bm_mercantile_connection')
    expect(r.pending?.kind).toBe('london_prestige')
  })
  it('P43 Esther: cannot take blackmail from the display (Display peek rule unaffected), cannot receive it by transfer', () => {
    const s = atPick(['bm_company_fraud', 'ent_foundry'], (t) => {
      t.players[1]!.spouses = ['spouse_esther_summerson']
      giveBm(t, 2, 'bm_man_on_the_inside')
    })
    expect(legalActions(s).filter((a) => a.type === 'take_prestige').map((a) => a.index)).toEqual([1])
    expect(() => take(s, 0)).toThrow(/Esther/)
    expect(() => act(s, { type: 'xfer_blackmail', player: 2, from: 2, to: 1, id: 'bm_man_on_the_inside' })).toThrow(/Esther/)
    expect(kinds(s)).toContain('discard_prestige') // she may still discard it
  })
  it('P44 Esther + Becky Sharp: a blackmail card drawn from the deck top is discarded, not kept', () => {
    const s = atPick(['ent_foundry'], (t) => {
      t.players[1]!.spouses = ['spouse_esther_summerson', 'spouse_becky_sharp']
      t.prestigeDeck = ['bm_company_fraud', ...t.prestigeDeck.filter((x) => x !== 'bm_company_fraud')]
    })
    const r = act(s, { type: 'take_deck_top', player: 1 })
    expect(r.players[1]!.blackmail).toHaveLength(0)
    expect(r.prestigeDiscard).toContain('bm_company_fraud')
  })
})

describe('Becky Sharp: "When taking prestige cards, you may take a card from the top of the deck instead as long as there is at least one card in the display."', () => {
  it('P45 she may take the top deck card instead of a display card; the display is left alone; effects of the card apply', () => {
    const s = atPick(['ent_foundry', 'ent_shipbuilders'], (t) => {
      t.players[1]!.spouses = ['spouse_becky_sharp']
      t.prestigeDeck = ['spouse_lord_highgate', 'ent_stock_broker', ...t.prestigeDeck.filter((x) => x !== 'spouse_lord_highgate' && x !== 'ent_stock_broker')]
    })
    expect(kinds(s)).toContain('take_deck_top')
    const vp = s.players[1]!.vp
    const r = act(s, { type: 'take_deck_top', player: 1 })
    expect(r.players[1]!.spouses).toContain('spouse_lord_highgate')
    expect(r.players[1]!.vp - vp).toBe(3)
    expect(r.enterprises['ent_foundry']!.owner).toBeNull() // the display cards were not taken (they are discarded at the end of the step)
    expect(r.enterprises['ent_shipbuilders']!.owner).toBeNull()
    expect(r.prestigeDiscard).toEqual(expect.arrayContaining(['ent_foundry', 'ent_shipbuilders']))
  })
  it('P46 only Becky\'s holder gets the option', () => {
    const s = atPick(['ent_foundry'])
    expect(kinds(s)).not.toContain('take_deck_top')
    expect(() => act(s, { type: 'take_deck_top', player: 1 })).toThrow()
  })
  it('P47 with no card left in the display she (like every remaining player) is skipped; the display is then refilled', () => {
    const s = atPick(['ent_foundry'], (t) => {
      t.pensioners = [1, 2]
      t.players[2]!.spouses = ['spouse_becky_sharp']
    })
    expect(s.pending?.player).toBe(1) // player 2 (Becky) would be next
    const r = take(s, 0) // takes the only display card
    expect(r.pending?.kind).not.toBe('london_prestige')
    expect(r.londonDisplay).toHaveLength(3) // refilled to three even though cards were taken
    expect(r.players[2]!.vp).toBe(s.players[2]!.vp)
  })
  it('P48 with Becky and one display card the option exists; deck top works with the reshuffled discard when the deck is empty', () => {
    const s = atPick(['ent_foundry'], (t) => {
      t.players[1]!.spouses = ['spouse_becky_sharp']
      t.prestigeDiscard = ['ent_shipbuilders']
      t.prestigeDeck = []
    })
    const r = act(s, { type: 'take_deck_top', player: 1 })
    expect(r.enterprises['ent_shipbuilders']!.owner).toBe(1)
  })
  it('P49 Becky Sharp is worth 2 power in the Final Scoring Power Award (round badge), no VP', () => {
    const s = stateAt({}, 'final', 'start', (t) => {
      t.companyFailed = false
      vacateAll(t)
      clearAssets(t)
      t.court = []
      t.stock = [null, null, null, null, null]
      for (const p of t.players) p.lawTokens = 0
      for (const p of t.players) p.trophies = 0
      for (const p of t.players) p.blackmail = []
      t.parliament.pm = 3
      t.players[0]!.spouses = ['spouse_becky_sharp']
      t.turn = 6
    })
    expect(powerOf(s, 0)).toBe(2)
    expect(powerOf(s, 1)).toBe(0)
    expect(powerOf(s, 3)).toBe(2) // PM +2: tie for most power with Becky's family
    const aw = powerAward(s, 6)
    expect(aw.get(0)).toBe(aw.get(3)) // tied: lower value to the tied players only
    expect(aw.size).toBe(2)
    s.players[0]!.trophies = 1
    const aw2 = powerAward(s, 6)
    expect(aw2.get(0)).toBe(5)
    expect(aw2.get(3)).toBe(2)
  })
})

// ───────────────────────────── Parliament helpers ─────────────────────────────
/** 4-player 1710 game at the start of Parliament with a rigged law deck; no enterprises owned, £10 each, dial on space 2, PM = player 0. */
function parl(deck: string[], mutate: (s: GameState) => void = () => {}, dial = 2): GameState {
  const s = newGame({ scenario: '1710', players: 4, seed: 5 })
  s.pending = null
  s.phase = 'parliament'
  s.step = 'start'
  s.ctx = {}
  s.parliament.pm = 0
  s.parliament.lawDeck = [...deck]
  s.parliament.lawDiscard = []
  for (const p of s.players) p.cash = 10
  for (const e of Object.values(s.enterprises)) e.owner = null
  s.company.passedLaws = []
  s.parliament.dial = dial
  mutate(s)
  run(new Game(s))
  return s
}
const pend = (s: GameState) => s.pending!
const vote = (s: GameState, p: PlayerId, side: 'for' | 'against' | 'none', cash = 0, cards: string[] = []) =>
  act(s, { type: 'parl_vote', player: p, side, cash, cards })
function passRound(s: GameState): GameState {
  while (s.pending?.kind === 'parl_vote') s = vote(s, s.pending.player!, 'none')
  return s
}
function finish(s: GameState): GameState {
  s = passRound(s)
  if (s.pending?.kind === 'parl_continue') s = act(s, { type: 'parl_continue', player: s.pending.player!, again: false })
  return s
}
/** Select the (single) revealed law and, if asked, rotate the dial `dir`; stops at the first decision after the policy was chosen. */
function toVote(s: GameState, dir: 'cw' | 'ccw' = 'cw'): GameState {
  if (s.pending?.kind === 'parl_law') s = act(s, { type: 'parl_select', player: pend(s).player!, law: (pend(s).data.revealed as string[])[0] })
  if (s.pending?.kind === 'parl_policy') s = act(s, { type: 'parl_policy', player: pend(s).player!, dir })
  return s
}
const cardsOf = (s: GameState): { id: string; votes: number; owner: number }[] => (pend(s).data.cards as any[]) ?? []

describe('Parliament: vote icons of enterprise cards (Labour Newspaper, Social Magazine, Rotten Boroughs) and Lady Newcome', () => {
  frz_hooks()
  const voteCards = (law: string, dial: number, who: PlayerId, mut: (s: GameState) => void) => {
    let s = parl([law], (t) => {
      for (const id of ['ent_labour_newspaper', 'ent_social_magazine', 'ent_rotten_borough_1', 'ent_rotten_borough_2', 'ent_rotten_borough_3']) own(t, id, who)
      mut(t)
    }, dial)
    s = toVote(s, 'cw')
    // the PM votes first; then the next player is asked
    while (s.pending!.kind === 'parl_vote' && s.pending!.player !== who) s = vote(s, s.pending!.player!, 'none')
    return s
  }
  it('P51 Labour Newspaper: 4 votes only when voting on a manufacturing or shipping policy', () => {
    const mfg = voteCards('law_calico_acts', 2, 1, () => {}) // cw: tax manufacturing
    expect(cardsOf(mfg).find((c) => c.id === 'ent_labour_newspaper')?.votes).toBe(4)
    const ship = voteCards('law_trade_regulations', 2, 1, () => {}) // cw: power shipping
    expect(cardsOf(ship).find((c) => c.id === 'ent_labour_newspaper')?.votes).toBe(4)
    const soc = voteCards('law_royal_protection', 2, 1, () => {}) // cw: power social
    expect(cardsOf(soc).find((c) => c.id === 'ent_labour_newspaper')).toBeUndefined()
    const cs = voteCards('law_zamindar_taxes', 2, 1, () => {}) // cw: bonus company share
    expect(cardsOf(cs).find((c) => c.id === 'ent_labour_newspaper')).toBeUndefined()
  })
  it('P52 Social Magazine: 4 votes only when voting on a social or Company share policy', () => {
    const soc = voteCards('law_royal_protection', 2, 1, () => {})
    expect(cardsOf(soc).find((c) => c.id === 'ent_social_magazine')?.votes).toBe(4)
    const cs = voteCards('law_zamindar_taxes', 2, 1, () => {})
    expect(cardsOf(cs).find((c) => c.id === 'ent_social_magazine')?.votes).toBe(4)
    const mfg = voteCards('law_calico_acts', 2, 1, () => {})
    expect(cardsOf(mfg).find((c) => c.id === 'ent_social_magazine')).toBeUndefined()
    const ship = voteCards('law_trade_regulations', 2, 1, () => {})
    expect(cardsOf(ship).find((c) => c.id === 'ent_social_magazine')).toBeUndefined()
  })
  it('P53 Rotten Boroughs: 3 votes each on any policy; only 1 each once Masses Demand Franchise! is in effect', () => {
    for (const law of ['law_calico_acts', 'law_trade_regulations', 'law_royal_protection', 'law_zamindar_taxes']) {
      const s = voteCards(law, 2, 1, () => {})
      const rb = cardsOf(s).filter((c) => c.id.startsWith('ent_rotten_borough'))
      expect(rb.map((c) => c.votes), law).toEqual([3, 3, 3])
    }
    const f = voteCards('law_calico_acts', 2, 1, (t) => {
      t.company.passedLaws = ['law_masses_demand_franchise']
    })
    expect(cardsOf(f).filter((c) => c.id.startsWith('ent_rotten_borough')).map((c) => c.votes)).toEqual([1, 1, 1])
  })
  it('P54 casting the votes moves the Votes marker by the icons on the card; a card without icons for this policy cannot be used', () => {
    const s = voteCards('law_calico_acts', 2, 1, () => {})
    const sup = s.parliament.current!.support
    const r = vote(s, 1, 'for', 0, ['ent_labour_newspaper', 'ent_rotten_borough_1'])
    expect(r.parliament.current!.support).toBe(sup + 4 + 3)
    expect(() => vote(s, 1, 'for', 0, ['ent_social_magazine'])).toThrow()
  })
  it('P55 Lady Newcome: enterprises of hers no longer have vote icons (any of them)', () => {
    const s = voteCards('law_calico_acts', 2, 1, (t) => {
      t.players[1]!.spouses = ['spouse_lady_newcome']
      own(t, 'ws:1', 1)
      own(t, 'ship:Atlas', 1)
    })
    expect(cardsOf(s)).toEqual([])
  })
  it('P56 Lady Newcome: enterprises she transfers cannot be used to vote with that turn (but can next turn)', () => {
    let s = parl(['law_calico_acts'], (t) => {
      t.players[1]!.spouses = ['spouse_lady_newcome']
      own(t, 'ent_labour_newspaper', 1)
      own(t, 'ws:1', 1)
    })
    s = act(s, { type: 'xfer_enterprise', player: 1, from: 1, to: 2, id: 'ent_labour_newspaper' })
    s = act(s, { type: 'xfer_enterprise', player: 1, from: 1, to: 2, id: 'ws:1' })
    s = toVote(s, 'cw')
    while (s.pending!.kind === 'parl_vote' && s.pending!.player !== 2) s = vote(s, s.pending!.player!, 'none')
    expect(pend(s).player).toBe(2)
    expect(cardsOf(s)).toEqual([])
    expect(() => vote(s, 2, 'for', 0, ['ent_labour_newspaper'])).toThrow()
    // next turn the new owner may use them
    let n = parl(['law_calico_acts'], (u) => {
      u.turn = s.turn + 1
      u.ext = structuredClone(s.ext)
      own(u, 'ent_labour_newspaper', 2)
      own(u, 'ws:1', 2)
    })
    n = toVote(n, 'cw')
    while (n.pending!.kind === 'parl_vote' && n.pending!.player !== 2) n = vote(n, n.pending!.player!, 'none')
    expect(cardsOf(n).map((c) => c.id).sort()).toEqual(['ent_labour_newspaper', 'ws:1'])
  })
  it('P57 Lady Newcome: her "Vote with my Enterprises" promise leaves the game when she is taken, even if another player holds it', () => {
    const s = atPick(['spouse_lady_newcome'], (t) => {
      const c = t.promises.find((x) => x.guarantor === 1 && x.kind === 'vote_with_enterprises')!
      c.holder = 3
    })
    expect(s.promises.some((c) => c.guarantor === 1 && c.kind === 'vote_with_enterprises')).toBe(true)
    const r = take(s)
    expect(r.promises.some((c) => c.guarantor === 1 && c.kind === 'vote_with_enterprises')).toBe(false)
    expect(r.promises.some((c) => c.guarantor === 0 && c.kind === 'vote_with_enterprises')).toBe(true) // others are untouched
    expect(r.promises.filter((c) => c.guarantor === 1)).toHaveLength(4)
  })
  it('P58 without Newcome a held "Vote with my Enterprises" promise lets its holder vote with the guarantor\'s enterprises', () => {
    let s = parl(['law_calico_acts'], (t) => {
      own(t, 'ent_labour_newspaper', 2)
      t.promises.find((x) => x.guarantor === 2 && x.kind === 'vote_with_enterprises')!.holder = 1
    })
    s = toVote(s, 'cw')
    while (s.pending!.kind === 'parl_vote' && s.pending!.player !== 1) s = vote(s, s.pending!.player!, 'none')
    expect(cardsOf(s).find((c) => c.id === 'ent_labour_newspaper')).toMatchObject({ votes: 4, owner: 2 })
    // with Lady Newcome as guarantor nothing is lent out (her enterprises have no vote icons)
    let n = parl(['law_calico_acts'], (t) => {
      own(t, 'ent_labour_newspaper', 2)
      t.players[2]!.spouses = ['spouse_lady_newcome']
      t.promises.find((x) => x.guarantor === 2 && x.kind === 'vote_with_enterprises')!.holder = 1
    })
    n = toVote(n, 'cw')
    while (n.pending!.kind === 'parl_vote' && n.pending!.player !== 1) n = vote(n, n.pending!.player!, 'none')
    expect(cardsOf(n)).toEqual([])
  })
})
function frz_hooks(): void {
  // vitest's lifecycle hooks are only valid inside describe: freeze the game when a Parliament phase ends
  beforeAll(() => {
    frz.on = true
  })
  afterAll(() => {
    frz.on = false
  })
}

describe('Tax Collectors (gear, manufacturing): window tax added with the PM\'s consent / by the Opposition Leader', () => {
  frz_hooks()
  const lux = (s: GameState) => Object.values(s.enterprises).find((e) => e.kind === 'luxury')!.id
  /** Calico Acts, dial 2: cw = tax on manufacturing (no printed window). Player 2 owns the Tax Collectors, player 3 a luxury (1 window) and £5. */
  const setup = (mut: (s: GameState) => void = () => {}) => {
    const id = lux(newGame({ scenario: '1710', players: 4, seed: 5 }))
    return parl(['law_calico_acts'], (t) => {
      own(t, 'ent_tax_collectors', 2)
      own(t, id, 3)
      t.players[3]!.cash = 5
      t.players[0]!.cash = 20
      mut(t)
    })
  }
  it('P59 the owner is asked before voting begins; with the PM\'s consent the policy includes a window tax', () => {
    let s = toVote(setup(), 'cw')
    expect(pend(s).kind).toBe('parl_taxcoll')
    expect(pend(s).player).toBe(2)
    s = act(s, { type: 'parl_taxcoll', player: 2, add: true })
    expect(pend(s).kind).toBe('parl_taxcoll_consent')
    expect(pend(s).player).toBe(0) // the Prime Minister
    s = act(s, { type: 'parl_taxcoll_consent', player: 0, consent: true })
    expect(pend(s).kind).toBe('parl_vote') // decided before voting began
    s = finish(vote(s, 0, 'for', 20))
    expect(s.players[3]!.cash).toBe(4) // luxury window tax £1 (no manufacturing enterprise: no plain tax)
    expect(s.players[3]!.cash).toBeLessThan(5)
  })
  it('P60 without the PM\'s consent (or if the owner declines) no window tax is added', () => {
    let s = toVote(setup(), 'cw')
    s = act(s, { type: 'parl_taxcoll', player: 2, add: true })
    s = act(s, { type: 'parl_taxcoll_consent', player: 0, consent: false })
    expect(pend(s).kind).toBe('parl_vote')
    s = finish(vote(s, 0, 'for', 20))
    expect(s.players[3]!.cash).toBe(5)
    let t = toVote(setup(), 'cw')
    t = act(t, { type: 'parl_taxcoll', player: 2, add: false })
    expect(pend(t).kind).toBe('parl_vote')
    t = finish(vote(t, 0, 'for', 20))
    expect(t.players[3]!.cash).toBe(5)
  })
  it('P61 when the Tax Collectors\' owner is the Prime Minister no consent is needed', () => {
    let s = toVote(setup((t) => {
      t.enterprises['ent_tax_collectors']!.owner = 0
      t.players[0]!.cash = 30
    }), 'cw')
    expect(pend(s).player).toBe(0)
    s = act(s, { type: 'parl_taxcoll', player: 0, add: true })
    expect(pend(s).kind).toBe('parl_vote')
    s = finish(vote(s, 0, 'for', 20))
    expect(s.players[3]!.cash).toBe(4)
  })
  it('P62 it is not offered when the policy is not a tax policy or already has a window tax; only the owner is asked', () => {
    // ccw from dial 2 reaches a power space for Calico Acts (manufacturing): nothing to add a window tax to
    let s = toVote(setup(), 'ccw')
    expect(pend(s).kind).toBe('parl_vote')
    // Trade Regulations (shipping) at dial 4: cw = space 5, tax + window tax already
    s = toVote(parl(['law_trade_regulations'], (t) => own(t, 'ent_tax_collectors', 2), 4), 'cw')
    expect(pend(s).kind).toBe('parl_vote')
  })
  it('P63 if you win a vote as the Opposition Leader you may add an additional window tax to the policy you decide', () => {
    // Calico Acts, ccw: power on manufacturing (11). Player 2 (owner) leads the opposition; the law fails; as new PM they move the dial to an
    // adjacent space (10 = tax shipping, 12 = tax company share) and may add a window tax.
    let s = toVote(setup(), 'ccw')
    s = vote(s, 0, 'none')
    s = vote(s, 1, 'none')
    s = vote(s, 2, 'against', 5)
    s = finish(s)
    expect(pend(s).kind).toBe('parl_fail_policy')
    expect(pend(s).player).toBe(2)
    expect(s.parliament.pm).toBe(2)
    const opts = legalActions(s)
    expect(opts.some((a) => a.window === true)).toBe(true)
    const r = act(s, { type: 'parl_fail_policy', player: 2, dir: 'ccw', window: true }) // space 10: tax on shipping, plus the added window tax
    expect(r.players[3]!.cash).toBe(4) // the luxury owner pays the window tax
  })
  it('P64 an Opposition Leader without the Tax Collectors gets no window option', () => {
    let s = toVote(setup(), 'ccw')
    s = vote(s, 0, 'none')
    s = vote(s, 1, 'against', 5)
    s = finish(s)
    expect(pend(s).kind).toBe('parl_fail_policy')
    expect(pend(s).player).toBe(1)
    expect(legalActions(s).some((a) => a.window === true)).toBe(false)
    expect(() => act(s, { type: 'parl_fail_policy', player: 1, dir: 'cw', window: true })).toThrow()
  })
})

describe('policy consequences hit prestige enterprises as enterprises of their type; windows (Scottish Castle 2)', () => {
  frz_hooks()
  it('P65 Tax: each prestige enterprise counts as a target of its type (castle social, tax collectors/labour/foundry manufacturing, shipbuilders shipping)', () => {
    // Calico Acts, cw: tax on manufacturing: Foundry, Labour Newspaper, Tax Collectors count (3), Shipbuilders and Castle do not
    let s = parl(['law_calico_acts'], (t) => {
      for (const id of ['ent_foundry', 'ent_labour_newspaper', 'ent_tax_collectors', 'ent_shipbuilders', 'ent_scottish_castle']) own(t, id, 1)
      t.players[0]!.cash = 20
    })
    s = toVote(s, 'cw')
    s = act(s, { type: 'parl_taxcoll', player: 1, add: false })
    s = finish(vote(s, 0, 'for', 20))
    expect(s.players[1]!.cash).toBe(10 - 3 + 6) // tax on 3 manufacturing enterprises, then Calico Acts pays £2 for each of them
  })
  it('P66 Tax on social enterprises with window tax: £1 per social enterprise (castle, magazine, borough, stock broker) plus the castle\'s 2 window icons', () => {
    // Royal Protection (social icon) with the dial on 8: cw reaches space 9 (tax + window tax on social)
    let s = parl(['law_royal_protection'], (t) => {
      for (const id of ['ent_scottish_castle', 'ent_social_magazine', 'ent_rotten_borough_1', 'ent_stock_broker']) own(t, id, 1)
      t.players[1]!.cash = 20
      t.players[0]!.cash = 20
    }, 8)
    s = toVote(s, 'cw')
    expect(pend(s).kind).toBe('parl_vote')
    s = finish(vote(s, 0, 'for', 20))
    expect(s.players[1]!.cash).toBe(20 - 4 - 2) // 4 social enterprises, 2 window icons
  })
  it('P67 an unpayable window tax returns the Castle to the supply (no VP to lose: it has none)', () => {
    let s = parl(['law_royal_protection'], (t) => {
      own(t, 'ent_scottish_castle', 1)
      t.players[1]!.cash = 2 // pays the £1 social tax, cannot also pay 2 windows
      t.players[1]!.vp = 5
      t.players[0]!.cash = 20
    }, 8)
    s = toVote(s, 'cw')
    s = finish(vote(s, 0, 'for', 20))
    expect(pend(s).kind).toMatch(/parl_(tax|window)_return/)
    const guard = 5
    for (let i = 0; i < guard && /parl_(tax|window)_return/.test(s.pending?.kind ?? ''); i++) s = act(s, legalActions(s)[0]!)
    expect(s.enterprises['ent_scottish_castle']!.owner).toBeNull()
    expect(s.players[1]!.vp).toBe(5)
  })
  it('P68 windows of prestige cards count for the London tie-break (Castle 2, luxuries 1, prizes); other prestige cards have none', () => {
    const s = stateAt({}, 'family', 'start', (t) => {
      own(t, 'ent_scottish_castle', 0)
      own(t, 'ent_foundry', 0)
      own(t, 'ent_social_magazine', 1)
      t.prizes[0]!.push(1)
      t.prizes[1]!.push(1)
    })
    expect(windowsWithPrizes(s, 0)).toBe(2)
    expect(windowsWithPrizes(s, 1)).toBe(PRIZES[0]!.windows + PRIZES[1]!.windows)
  })
})

describe('Shipbuilders (anchor, shipping): "Whenever the Manager of Shipping buys an extra ship or Company ship, take £1 from the bank for each."', () => {
  const shipping = (mut: (s: GameState) => void = () => {}) =>
    stateAt({}, 'operation', 'run', (t) => {
      t.turn = 2
      t.ctx = { idx: 2, sub: {} } // the Manager of Shipping's operation
      for (const e of Object.values(t.enterprises)) if (e.kind === 'shipyard') e.owner = null
      t.offices.manager_of_shipping.holder = 0
      t.offices.manager_of_shipping.treasury = 12
      own(t, 'ent_shipbuilders', 2)
      for (const p of t.players) p.cash = 5
      mut(t)
    })
  it('P69 buying an extra (leased) ship pays the owner £1; buying a Company ship pays another £1', () => {
    let s = shipping()
    expect(s.pending?.kind).toBe('ops_shipping_action')
    expect(s.pending?.player).toBe(0)
    const cash = s.players[2]!.cash
    s = act(s, { type: 'lease', player: 0, zone: 'W' })
    expect(s.players[2]!.cash).toBe(cash + 1)
    expect(s.extraShips.W).toBe(1)
    s = act(s, { type: 'buy', player: 0, zone: 'S' })
    expect(s.players[2]!.cash).toBe(cash + 2)
    expect(s.companyShips.S).toBe(1)
  })
  it('P70 it also pays when the owner is the Manager of Shipping himself, and to whoever owns the card after a transfer', () => {
    let s = shipping((t) => {
      t.enterprises['ent_shipbuilders']!.owner = 0
    })
    const cash = s.players[0]!.cash
    s = act(s, { type: 'lease', player: 0, zone: 'E' })
    expect(s.players[0]!.cash).toBe(cash + 1)
    s = act(s, { type: 'xfer_enterprise', player: 0, from: 0, to: 3, id: 'ent_shipbuilders' })
    const c3 = s.players[3]!.cash
    s = act(s, { type: 'lease', player: 0, zone: 'E' })
    expect(s.players[3]!.cash).toBe(c3 + 1)
  })
  it('P71 fitting a player ship does not pay (only buying an extra or Company ship does)', () => {
    let s = shipping((t) => {
      own(t, 'ship:Atlas', 1)
      t.ships['Atlas']!.location = 'yard'
    })
    const cash = s.players[2]!.cash
    s = act(s, { type: 'fit', player: 0, ship: 'Atlas', zone: 'W' })
    expect(s.players[2]!.cash).toBe(cash)
    expect(s.ships['Atlas']!.location).toBe('W')
  })
  it('P72 without the card nobody is paid', () => {
    let s = shipping((t) => {
      t.enterprises['ent_shipbuilders']!.owner = null
    })
    const cash = s.players.map((p) => p.cash)
    s = act(s, { type: 'lease', player: 0, zone: 'W' })
    expect(s.players.map((p) => p.cash)).toEqual(cash)
  })
})

describe('Foundry (gear): "Each time any player purchases a workshop or a regiment is added to an Army, you take £1 from the bank."', () => {
  it('P73 workshop purchased by any player (family action, also the Calico Acts extra action) pays the owner £1', () => {
    let s = family((t) => {
      own(t, 'ent_foundry', 3)
      t.company.passedLaws = ['law_calico_acts']
      t.players[3]!.cash = 0
    })
    s = act(s, fam(0, 'purchase_workshop'))
    expect(s.players[3]!.cash).toBe(1)
    // player 0 now has the optional extra workshop (law) and takes it: another £1
    expect(s.pending?.data.stage).toBe('extra')
    s = act(s, fam(0, 'purchase_workshop'))
    expect(s.players[3]!.cash).toBe(2)
  })
  it('P74 it also pays when the owner buys the workshop himself, and not for other purchases', () => {
    let s = family((t) => {
      own(t, 'ent_foundry', 0)
      t.players[0]!.cash = 20
    })
    s = act(s, fam(0, 'purchase_workshop'))
    expect(s.players[0]!.cash).toBe(20 - 5 + 1)
    s = act(s, fam(1, 'purchase_luxury'))
    expect(s.players[0]!.cash).toBe(20 - 5 + 1)
  })
  it('P75 each regiment added to an Army pays £1: Army Spending places 2 regiments in each Army (6 regiments = £6)', () => {
    let s = parl(['law_army_spending'], (t) => {
      own(t, 'ent_foundry', 2)
      t.players[0]!.cash = 20
    })
    const reg = (x: GameState) => (['bombay', 'madras', 'bengal'] as const).reduce((n, a) => n + x.armies[a].pieces.filter((p) => p.kind === 'regiment').length, 0)
    const before = reg(s)
    s = toVote(s, 'cw')
    s = finish(vote(s, 0, 'for', 20))
    const added = reg(s) - before
    expect(added).toBe(6)
    expect(s.players[2]!.cash).toBe(10 + 6)
  })
  it('P76 a Governor\'s Administer reward of a regiment pays £1', () => {
    const s = newGame({ scenario: '1710', players: 4, seed: 5 })
    s.phase = 'operation'
    s.step = 'run'
    s.turn = 2
    s.ctx = { idx: 4, sub: { pres: 'bombay', gov: { region: 'bombay', started: true, pool: 0, prev: true, taxes: 0, stage: 'choose' } } }
    own(s, 'ent_foundry', 3)
    s.players[3]!.cash = 0
    const holder = s.offices.governor_bombay.holder ?? 0
    s.offices.governor_bombay.holder = holder
    s.pending = { id: 99, kind: 'pres_admin_choose', player: holder, prompt: '', data: {} }
    const armyBefore = s.armies.bombay.pieces.filter((p) => p.kind === 'regiment').length
    const r = act(s, { type: 'admin_choice', player: holder, choice: 'regiment' })
    expect(r.armies.bombay.pieces.filter((p) => p.kind === 'regiment').length).toBe(armyBefore + 1)
    expect(r.players[3]!.cash).toBe(1)
    // other administer rewards do not pay
    const t = act(s, { type: 'admin_choice', player: holder, choice: 'tax_balance' })
    expect(t.players[3]!.cash).toBe(0)
  })
})

describe('Foundry / Stock Broker: edge cases', () => {
  it('P74b a workshop merely transferred between players is not a purchase (no Foundry income)', () => {
    let s = family((t) => {
      own(t, 'ent_foundry', 3)
      own(t, 'ws:1', 0)
      t.players[3]!.cash = 0
    })
    s = act(s, { type: 'xfer_enterprise', player: 0, from: 0, to: 1, id: 'ws:1' })
    expect(s.players[3]!.cash).toBe(0)
  })
  it('P77b the Stock Broker price also applies to the Debt Restructure extra seek-share action', () => {
    let s = family((t) => {
      t.company.passedLaws = ['law_debt_restructure']
      own(t, 'ent_stock_broker', 0)
      t.players[0]!.cash = 6
    })
    s = act(s, fam(0, 'purchase_luxury')) // £4 -> £2 left
    expect(s.pending?.data.stage).toBe('extra')
    expect(legalActions(s).some((a) => a.action === 'seek_share' && a.slot === 4)).toBe(true) // the £5 space costs only £1
    s = act(s, fam(0, 'seek_share', { slot: 4 }))
    expect(s.players[0]!.cash).toBe(1)
  })
})

describe('Foundry: Governor General regiments', () => {
  it('P76b a regiment commissioned by the Governor General pays the Foundry owner £1 (a Company ship or tax does not)', () => {
    const s = newGame({ scenario: '1710', players: 4, seed: 5 })
    s.phase = 'operation'
    s.step = 'run'
    s.turn = 2
    s.offices.governor_general.inPlay = true
    s.offices.governor_general.holder = 0
    s.ctx = { idx: 1, sub: { stage: 'govern', governed: true, choices: 1, taxed: [] } }
    own(s, 'ent_foundry', 3)
    s.players[3]!.cash = 0
    s.pending = { id: 99, kind: 'ops_gg_choice', player: 0, prompt: '', data: {} }
    const r = act(s, { type: 'regiment', player: 0, army: 'bombay' })
    expect(r.players[3]!.cash).toBe(1)
    const ship = act(s, { type: 'ship', player: 0, zone: 'W' })
    expect(ship.players[3]!.cash).toBe(0)
  })
})

describe('Stock Broker (top hat, social): "When seeking shares, treat every space as if it costs £1. Other players may use this power with your permission."', () => {
  const seek = (slot: number, p = 0) => fam(p, 'seek_share', { slot })
  it('P77 the owner pays £1 for every Stock Exchange space (even the £5 space)', () => {
    let s = family((t) => {
      own(t, 'ent_stock_broker', 0)
      t.players[0]!.cash = 20
    })
    s = act(s, seek(4))
    expect(s.players[0]!.cash).toBe(19)
    expect(s.stock[4]).toBe(0)
  })
  it('P78 with only £1 the owner can still seek a share on the £5 space; without the card he could not', () => {
    const mk = (broker: boolean) =>
      family((t) => {
        if (broker) own(t, 'ent_stock_broker', 0)
        t.players[0]!.cash = 1
      })
    expect(legalActions(mk(true)).some((a) => a.action === 'seek_share' && a.slot === 4)).toBe(true)
    expect(legalActions(mk(false)).some((a) => a.action === 'seek_share' && a.slot === 4)).toBe(false)
  })
  it('P79 other players pay the printed price unless the owner permits them; permission lasts the turn and can be withdrawn', () => {
    let s = family((t) => {
      own(t, 'ent_stock_broker', 1)
      t.players[0]!.cash = 20
    })
    expect(() => act(s, { type: 'grant_stock_broker', player: 0, to: 2 })).toThrow() // only the owner can permit
    const plain = act(s, seek(4, 0))
    expect(plain.players[0]!.cash).toBe(15)
    s = act(s, { type: 'grant_stock_broker', player: 1, to: 0 })
    const permitted = act(s, seek(4, 0))
    expect(permitted.players[0]!.cash).toBe(19)
    const revoked = act(act(s, { type: 'revoke_stock_broker', player: 1 }), seek(4, 0))
    expect(revoked.players[0]!.cash).toBe(15)
    // a different turn: permission is gone
    const later = structuredClone(s)
    later.turn += 1
    expect(act(later, seek(4, 0)).players[0]!.cash).toBe(15)
  })
  it('P80 the power is a property of the card: a new owner has it, the old owner loses it', () => {
    let s = family((t) => {
      own(t, 'ent_stock_broker', 3)
      t.players[0]!.cash = 20
    })
    s = act(s, { type: 'xfer_enterprise', player: 3, from: 3, to: 0, id: 'ent_stock_broker' })
    expect(act(s, seek(4, 0)).players[0]!.cash).toBe(19)
  })
  it('P81 Stock Broker permission granted by a previous owner does not carry over to a new owner\'s card', () => {
    let s = family((t) => {
      own(t, 'ent_stock_broker', 1)
      t.players[0]!.cash = 20
    })
    s = act(s, { type: 'grant_stock_broker', player: 1, to: 2 })
    s = act(s, { type: 'xfer_enterprise', player: 1, from: 1, to: 3, id: 'ent_stock_broker' })
    // player 2 was permitted by player 1, who no longer owns the card; player 3 never gave permission
    s = act(s, { type: 'family_action', player: 0, action: 'purchase_luxury' })
    s = act(s, { type: 'family_action', player: 1, action: 'purchase_luxury' })
    expect(s.pending?.player).toBe(2)
    s.players[2]!.cash = 20
    expect(act(s, seek(4, 2)).players[2]!.cash).toBe(15)
  })
})

describe('Power at Final Scoring: prestige enterprises count with their type; Scottish Castle also carries a round Power icon of 3', () => {
  const finalState = (mut: (s: GameState) => void) =>
    stateAt({}, 'final', 'start', (t) => {
      t.companyFailed = false
      vacateAll(t)
      clearAssets(t)
      t.court = []
      t.stock = [null, null, null, null, null]
      t.chairman = null
      for (const p of t.players) {
        p.lawTokens = 0
        p.trophies = 0
        p.blackmail = []
        p.vp = 0
        p.spouses = []
      }
      t.parliament.pm = 3
      t.pensioners = []
      t.turn = 6
      mut(t)
    })
  it('P82 each prestige enterprise is worth the Power-track value of its type (social 2, Company share 1, shipping/manufacturing 0)', () => {
    const s = finalState((t) => {
      t.power.tokens = ['social', 'company_share', 'shipping', 'manufacturing']
      own(t, 'ent_social_magazine', 1) // social: 2
      own(t, 'ent_stock_broker', 1) // social: 2
      own(t, 'ent_shipbuilders', 2) // shipping: 0
      own(t, 'ent_foundry', 2) // manufacturing: 0
      t.players[3]!.trophies = 0
    })
    expect(powerOf(s, 1)).toBe(4)
    expect(powerOf(s, 2)).toBe(0)
    const t = finalState((u) => {
      u.power.tokens = ['manufacturing', 'shipping', 'social', 'company_share']
      own(u, 'ent_foundry', 1) // 2
      own(u, 'ent_labour_newspaper', 1) // 2
      own(u, 'ent_shipbuilders', 2) // 1
      own(u, 'ent_rotten_borough_1', 2) // social: 0
    })
    expect(powerOf(t, 1)).toBe(4)
    expect(powerOf(t, 2)).toBe(1)
  })
  it('P83 Scottish Castle: 3 Power from its round badge plus the social Power-track value; it gives no VP', () => {
    const s = finalState((t) => {
      t.power.tokens = ['social', 'company_share', 'shipping', 'manufacturing']
      own(t, 'ent_scottish_castle', 1)
    })
    expect(powerOf(s, 1)).toBe(3 + 2)
    // the Final Scoring run (power award, turn 6: 5 VP for most power, 2 VP for second) ends with exactly these VP
    expect(s.phase).toBe('over')
    expect(s.players[1]!.vp).toBe(5)
    expect(s.players[3]!.vp).toBe(2) // Prime Minister's 2 power
  })
  it('P84 a spouse other than Becky Sharp and an enterprise other than the Castle have no extra Power badge', () => {
    const s = finalState((t) => {
      t.power.tokens = ['shipping', 'manufacturing', 'social', 'company_share']
      for (const id of SPOUSES.filter((x) => x !== 'spouse_becky_sharp')) t.players[1]!.spouses.push(id)
      for (const id of ENTERPRISES.filter((x) => x !== 'ent_scottish_castle')) own(t, id, 1)
    })
    // shipping 2 (shipbuilders); manufacturing 1 (tax collectors, labour, foundry: 3 cards x 1); social 0; no badges
    expect(powerOf(s, 1)).toBe(2 + 3)
  })
})

describe('spouse restrictions and discounts also apply to the Deregulation special retirement (p37: discounts can reach prizes above the dividend)', () => {
  const firm = (m: number, shares: number[], dividend: number | null) => ({ manager: m, shares, valueIndex: 0, london: 8, india: 0, dividend, strategy: null, tradeInitiative: null })
  const special = (spouses: string[], dividend: number) =>
    stateAt({ scenario: '1813', players: 4 }, 'london', 'start', (s) => {
      s.turn = 2
      vacateAll(s)
      s.formerChairman = 0
      for (const p of s.players) p.firm = null
      s.pensioners = []
      s.company.deregulated = true
      s.players[0]!.firm = firm(0, [0], dividend)
      s.players[0]!.cash = 40
      s.players[0]!.spouses = spouses
    })
  const offered = (s: GameState) => legalActions(s).filter((a) => a.type === 'special_retire' && a.useDiscounts !== false).map((a) => a.prize)
  it('P85 Lord Highgate: only the 8/12 VP prizes (and the dividend cap still applies)', () => {
    const s = special(['spouse_lord_highgate'], 12)
    expect(s.pending?.kind).toBe('firms_special_retire')
    expect(offered(s)).toEqual([3]) // £14 - £2 discount = £12 <= dividend 12; the £20 prize is too expensive
    expect(() => act(s, { type: 'special_retire', player: 0, prize: 2 })).toThrow()
  })
  it('P86 discounts stack on special retirements: a £3 dividend reaches the £8 prize with £6 of discounts', () => {
    const s = special(['spouse_mr_rochester', 'spouse_lady_glencora', 'spouse_john_thorpe'], 3)
    expect(offered(s)).toContain(2)
    expect(offered(s)).not.toContain(3)
    const r = act(s, { type: 'special_retire', player: 0, prize: 2, useDiscounts: true })
    expect(r.prizes[2]).toContain(0)
    expect(s.players[0]!.cash - r.players[0]!.cash).toBe(2)
  })
})
