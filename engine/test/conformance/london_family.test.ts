// @ts-nocheck
// Sentence-level conformance audit: rules p10-14 (sequence of play, London Season, prestige/blackmail cards, Family phase).
// Checklist ids (S1.., A1.., R1.., P1.., C1.., F1..) match engine/NOTES/conformance_london_family.md.
import { describe, expect, it } from 'vitest'
import { apply, legalActions, legalSideActions, newGame } from '../../src/engine.js'
import { Game } from '../../src/game.js'
import { finishPhase } from '../../src/phases/flow.js'
import { PRESTIGE, PRIZES, STOCK_PRICES } from '../../src/data/index.js'
import { piecesOnBoard, supply, vacantOffices } from '../../src/mech/basic.js'
import { enterprisesOfType, enterpriseVotes, powerOf, windowsWithPrizes } from '../../src/mech/scoring.js'
import { canSeeBlackmail } from '../../src/phases/cards_state.js'
import { stateAt, vacateAll } from '../helpers.js'
import type { GameState, OfficeId } from '../../src/types.js'

const london = (mut: (s: any) => void = () => {}, cfg: any = {}) =>
  stateAt(cfg, 'london', 'start', (s) => {
    s.turn = 2
    mut(s)
  })
/** London Season with no offices held (no attrition dice), former Chairman = player 0 unless overridden. */
const quiet = (mut: (s: any) => void = () => {}) =>
  london((s) => {
    vacateAll(s)
    s.formerChairman = 0
    mut(s)
  })
const fam = (mut: (s: any) => void = () => {}, cfg: any = {}) => stateAt(cfg, 'family', 'start', (s) => mut(s))
/** Fill every free family piece of p into the Officers-in-Training box so that the supply is empty. */
function exhaustSupply(s: GameState, p: number): void {
  while (supply(s, p) > 0) s.officersInTraining.push(p)
}
const act = (s: GameState, a: any) => apply(s, a).state

describe('S: sequence of play (p10)', () => {
  it('S1 phases follow I-IX in order', () => {
    const order = ['london', 'family', 'hiring', 'operation', 'bonuses', 'revenue', 'events', 'parliament', 'upkeep']
    const s = newGame({ scenario: '1710', players: 4, seed: 5 })
    for (let i = 0; i < order.length - 1; i++) {
      const c = structuredClone(s)
      c.phase = order[i] as any
      c.company.deregulated = false
      c.companyFailed = false
      c.turn = 2
      const g = new Game(c)
      finishPhase(g)
      expect(c.phase).toBe(order[i + 1])
    }
  })
  it('S2 the London Season is skipped on the first turn, held on later turns', () => {
    for (const sc of ['1710', '1758', '1813'] as const) {
      const s = newGame({ scenario: sc, players: 4, seed: 3 })
      expect(s.phase).toBe('family')
    }
    // the turn after the first: upkeep -> special_session -> london
    const c = structuredClone(newGame({ scenario: '1710', players: 4, seed: 3 }))
    c.phase = 'upkeep'
    c.turn = 1
    c.finalTurn = 9
    const g = new Game(c)
    finishPhase(g)
    expect(c.turn).toBe(2)
    expect(c.phase).toBe('special_session')
    finishPhase(g)
    expect(c.phase).toBe('london')
  })
})

describe('A: attrition (p11)', () => {
  it('A1-A3 one die per office card; fatigue and Chairman add +1; 1-2 nothing, 3-4 fatigue, 5+ retires (+pensioner, vacant, fatigue returned)', () => {
    const seen = { nothing: 0, fatigue: 0, retire: 0, chairmanRetire: 0 }
    for (let seed = 1; seed <= 400; seed++) {
      const before = newGame({ scenario: '1710', players: 4, seed: 11 })
      // give a few offices different fatigue values
      const offices = Object.keys(before.offices).filter((o) => before.offices[o as OfficeId].holder !== null) as OfficeId[]
      const s = stateAt({}, 'london', 'start', (st) => {
        st.turn = 2
        st.rng.s = seed
        offices.forEach((o, i) => (st.offices[o].fatigue = i % 3))
        for (const o of Object.keys(st.offices)) if (!offices.includes(o as OfficeId)) (st.offices as any)[o].holder = null
      })
      const rolls = s.log.filter((l) => l.text.startsWith('Attrition') && l.data)
      const held = (o: OfficeId) => before.offices[o].holder
      // dice are only logged for 3+ results; reconstruct the "nothing happens" ones from the state
      for (const o of offices) {
        const fat0 = offices.indexOf(o) % 3
        const mod = o === 'chairman' ? 1 : 0
        const entry = rolls.find((l) => (l.data as any).office === o)
        if (entry) {
          const { roll, total } = entry.data as any
          expect(total).toBe(roll + fat0 + mod) // A2: fatigue and Chairman +1 are added to the die
          if (total >= 5) {
            expect(s.offices[o].holder).toBeNull() // retired
            expect(s.offices[o].fatigue).toBe(0) // fatigue returned to supply
            expect(s.pensioners).toContain(held(o))
            seen.retire++
            if (o === 'chairman') seen.chairmanRetire++
          } else {
            expect(s.offices[o].holder).toBe(held(o))
            expect(s.offices[o].fatigue).toBe(fat0 + 1)
            seen.fatigue++
          }
        } else {
          expect(s.offices[o].holder).toBe(held(o))
          expect(s.offices[o].fatigue).toBe(fat0)
          seen.nothing++
        }
      }
    }
    expect(seen.nothing).toBeGreaterThan(20)
    expect(seen.fatigue).toBeGreaterThan(20)
    expect(seen.retire).toBeGreaterThan(20)
    expect(seen.chairmanRetire).toBeGreaterThan(0)
  })

  it('A2 thresholds exactly: fatigue 4 always retires; fatigue 2 never "nothing"; Chairman fatigue 3 always retires', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const s = stateAt({}, 'london', 'start', (st) => {
        st.turn = 2
        st.rng.s = seed
        for (const o of Object.keys(st.offices)) st.offices[o].holder = null
        st.offices.director_of_trade.holder = 1
        st.offices.director_of_trade.fatigue = 4 // total >= 5
        st.offices.manager_of_shipping.holder = 2
        st.offices.manager_of_shipping.fatigue = 2 // total 3..8: fatigue or retire
        st.offices.president_madras.holder = 3
        st.offices.president_madras.fatigue = 1 // total 2..7
        st.chairman = 0
        st.offices.chairman.holder = 0
        st.chairmanShare = true
        st.offices.chairman.fatigue = 3 // 3+1+roll >= 5
      })
      expect(s.offices.director_of_trade.holder).toBeNull()
      expect(s.offices.chairman.holder).toBeNull()
      expect(s.formerChairman).toBe(0)
      expect(s.chairman).toBeNull()
      const mos = s.offices.manager_of_shipping
      expect(mos.holder === null || mos.fatigue === 3).toBe(true)
    }
  })

  it('A4 a player rolls once for EACH office card they hold', () => {
    const s = stateAt({}, 'london', 'start', (st) => {
      st.turn = 2
      for (const o of Object.keys(st.offices)) st.offices[o].holder = null
      st.chairman = null
      st.offices.director_of_trade.holder = 1
      st.offices.manager_of_shipping.holder = 1
      st.offices.military_affairs.holder = 1
      for (const o of ['director_of_trade', 'manager_of_shipping', 'military_affairs']) st.offices[o].fatigue = 4 // log everything
    })
    expect(s.log.filter((l) => l.text.startsWith('Attrition')).length).toBe(3)
    expect(s.pensioners.filter((x) => x === 1)).toHaveLength(3)
  })

  it('A5 Tenure Limits: the Chairman always retires in the first step (no roll)', () => {
    const s = london((st) => {
      st.company.passedLaws.push('law_tenure_limits')
      st.rng.s = 1
    })
    expect(s.chairman).toBeNull()
    expect(s.formerChairman).not.toBeNull()
    expect(s.pensioners.length).toBeGreaterThanOrEqual(1)
  })

  it('A6 printed example p11: Yellow DoT(+1) retires, Madras(+1) gains fatigue; Blue Manager of Shipping retires; retirements £4 / £8; prestige Blue first', () => {
    // find dice that reproduce the illustration
    let found: GameState | null = null
    for (let seed = 1; seed < 5000 && !found; seed++) {
      const s = stateAt({}, 'london', 'start', (st) => {
        st.turn = 2
        st.rng.s = seed
        vacateAll(st)
        st.formerChairman = 0
        st.offices.director_of_trade.holder = 0
        st.offices.director_of_trade.fatigue = 1
        st.offices.president_madras.holder = 0
        st.offices.president_madras.fatigue = 1
        st.offices.manager_of_shipping.holder = 1
        st.players[0].cash = 20
        st.players[1].cash = 20
        st.players[0].vp = 0
        st.players[1].vp = 0
        st.londonDisplay = ['spouse_lord_highgate', 'bm_company_fraud', 'ent_foundry']
        st.players[1].blackmail = []
      })
      if (s.offices.director_of_trade.holder === null && s.offices.president_madras.fatigue === 2 && s.offices.president_madras.holder === 0 && s.offices.manager_of_shipping.holder === null) found = s
    }
    expect(found).not.toBeNull()
    let s = found!
    expect(s.pensioners.sort()).toEqual([0, 1]) // Director of Trade (yellow=0) and Manager of Shipping (blue=1)
    expect(s.pending?.kind).toBe('london_retire')
    expect(s.pending?.player).toBe(0) // former Chairman first (yellow)
    s = act(s, { type: 'retire', player: 0, prize: 1 }) // £4 prize
    expect(s.pending?.player).toBe(1)
    s = act(s, { type: 'retire', player: 1, prize: 2 }) // £8 prize
    expect(s.players[0]!.cash).toBe(16)
    expect(s.players[1]!.cash).toBe(12)
    expect(s.pending?.kind).toBe('london_prestige')
    expect(s.pending?.player).toBe(1) // Blue spent £8 vs £4
    // Blue peeks at the blackmail (allowed while choosing) but takes Lord Highgate; no replacement is drawn
    expect(canSeeBlackmail(s, 1, 'bm_company_fraud')).toBe(true)
    expect(canSeeBlackmail(s, 0, 'bm_company_fraud')).toBe(false)
    s = act(s, { type: 'take_prestige', player: 1, index: 0 })
    expect(s.londonDisplay).toEqual(['bm_company_fraud', 'ent_foundry'])
    expect(s.players[1]!.spouses).toContain('spouse_lord_highgate')
    expect(s.pending?.player).toBe(0)
    s = act(s, { type: 'take_prestige', player: 0, index: 0 }) // the blackmail card
    expect(s.players[0]!.blackmail).toEqual([{ id: 'bm_company_fraud', faceUp: false }])
    // remaining card discarded; display refilled to three
    expect(s.londonDisplay).toHaveLength(3)
    expect(s.londonDisplay).not.toContain('ent_foundry')
    expect(s.prestigeDiscard).toContain('ent_foundry')
    expect(s.pensioners).toEqual([])
    expect(s.phase).toBe('family')
  })
})

describe('R: retirements (p11)', () => {
  it('R1 order starts with the Chairman, clockwise', () => {
    let ok = false
    for (let seed = 1; seed < 100 && !ok; seed++) {
      const s = london((st) => {
        st.rng.s = seed
        for (const o of Object.keys(st.offices)) st.offices[o].holder = null
        st.chairman = 2
        st.offices.chairman.holder = 2
        st.chairmanShare = true
        st.pensioners = [1, 3, 0]
        for (const i of [0, 1, 2, 3]) st.players[i].cash = 20
      })
      if (s.chairman !== 2) continue // chairman retired in attrition; try another seed
      ok = true
      const seq: number[] = []
      let st = s
      while (st.pending?.kind === 'london_retire') {
        seq.push(st.pending.player!)
        st = act(st, { type: 'skip_retirement', player: st.pending.player })
      }
      expect(seq).toEqual([3, 0, 1])
    }
    expect(ok).toBe(true)
  })

  it('R1 order starts with the FORMER Chairman when the office is vacant', () => {
    const s = quiet((st) => {
      st.formerChairman = 1
      st.pensioners = [0, 2, 1]
    })
    const seq: number[] = []
    let st = s
    while (st.pending?.kind === 'london_retire') {
      seq.push(st.pending.player!)
      st = act(st, { type: 'skip_retirement', player: st.pending.player })
    }
    expect(seq).toEqual([1, 2, 0])
  })

  it('R2 each pensioner: choose a prize, pay its cost, move to that box, gain its VP (all five prizes)', () => {
    for (const prize of PRIZES) {
      const s = quiet((st) => {
        st.pensioners = [1]
        st.players[1].cash = 30
        st.players[1].vp = 5
      })
      const r = act(s, { type: 'retire', player: 1, prize: prize.index })
      expect(r.players[1]!.cash).toBe(30 - prize.cost)
      expect(r.players[1]!.vp).toBe(5 + prize.vp)
      expect(r.prizes[prize.index]).toEqual([1])
      expect(r.pensioners).toEqual([])
    }
  })

  it('R2 several pensioners of one player each retire separately, the same player keeps being asked', () => {
    let s = quiet((st) => {
      st.pensioners = [1, 1]
      st.players[1].cash = 30
    })
    s = act(s, { type: 'retire', player: 1, prize: 1 })
    expect(s.pending?.kind).toBe('london_retire')
    expect(s.pending?.player).toBe(1)
    s = act(s, { type: 'retire', player: 1, prize: 3 })
    expect(s.prizes[1]).toEqual([1])
    expect(s.prizes[3]).toEqual([1])
    expect(s.players[1]!.cash).toBe(30 - 4 - 14)
  })

  it('R3 retirement is optional ("may"); unretired pensioners go back to supply; you cannot pay more than you have', () => {
    let s = quiet((st) => {
      st.pensioners = [1]
      st.players[1].cash = 3
    })
    expect(() => act(s, { type: 'retire', player: 1, prize: 2 })).toThrow()
    const before = supply(s, 1)
    s = act(s, { type: 'skip_retirement', player: 1 })
    expect(s.pensioners).toEqual([])
    expect(supply(s, 1)).toBe(before + 1)
  })

  it('R4 only the retiring player is asked, others never retire out of turn', () => {
    const s = quiet((st) => {
      st.pensioners = [1]
    })
    expect(() => act(s, { type: 'retire', player: 2, prize: 0 })).toThrow()
  })

  it('R5 the amount paid sets turn order; cost is paid (not refundable) by the end of the season', () => {
    let s = quiet((st) => {
      st.pensioners = [1]
      st.players[1].cash = 10
    })
    s = act(s, { type: 'retire', player: 1, prize: 2 })
    expect(s.players[1]!.cash).toBe(2)
  })

  it('R6 spouse discounts: stack, each used once per London Season, reduce the amount "spent" for ordering', () => {
    let s = quiet((st) => {
      st.pensioners = [1, 1, 2]
      st.players[1].spouses = ['spouse_mr_rochester', 'spouse_william_collins'] // -2, -1
      st.players[1].cash = 40
      st.players[2].cash = 40
      st.players[1].vp = 0
    })
    s = act(s, { type: 'retire', player: 1, prize: 2, useDiscounts: true }) // 8 - 3 = 5
    expect(s.players[1]!.cash).toBe(35)
    expect(s.players[1]!.vp).toBe(4)
    s = act(s, { type: 'retire', player: 1, prize: 2, useDiscounts: true }) // discounts spent: 8
    expect(s.players[1]!.cash).toBe(27)
    s = act(s, { type: 'retire', player: 2, prize: 2 }) // 8 spent vs player 1's 13
    expect(s.pending?.kind).toBe('london_prestige')
    expect(s.pending?.player).toBe(1)
  })

  it('R6 discounts are the retiring player\'s alone (another player\'s spouse gives no discount)', () => {
    const s = quiet((st) => {
      st.pensioners = [2]
      st.players[1].spouses = ['spouse_mr_rochester']
      st.players[2].cash = 30
    })
    const r = act(s, { type: 'retire', player: 2, prize: 2 })
    expect(r.players[2]!.cash).toBe(22)
  })

  it('R6 discount cannot take a retirement below £0; and discounts can be left unused (they are optional)', () => {
    let s = quiet((st) => {
      st.pensioners = [1]
      st.players[1].spouses = ['spouse_mr_rochester', 'spouse_lady_glencora'] // -2 -2
      st.players[1].cash = 10
    })
    const cheap = act(s, { type: 'retire', player: 1, prize: 0, useDiscounts: true }) // £2 prize
    expect(cheap.players[1]!.cash).toBe(10)
    s = quiet((st) => {
      st.pensioners = [1, 1]
      st.players[1].spouses = ['spouse_mr_rochester', 'spouse_lady_glencora']
      st.players[1].cash = 30
    })
    s = act(s, { type: 'retire', player: 1, prize: 1, useDiscounts: false })
    expect(s.players[1]!.cash).toBe(26)
    // the unused discounts remain available for the next pensioner
    s = act(s, { type: 'retire', player: 1, prize: 2, useDiscounts: true })
    expect(s.players[1]!.cash).toBe(26 - 4)
  })

  it('R6 a player may use SOME of their stacked discounts and save the others for a pricier prize', () => {
    let s = quiet((st) => {
      st.pensioners = [1, 1]
      st.players[1].spouses = ['spouse_mr_rochester', 'spouse_william_collins'] // -2, -1
      st.players[1].cash = 40
    })
    s = act(s, { type: 'retire', player: 1, prize: 1, discounts: ['spouse_william_collins'] }) // 4 - 1 = 3
    expect(s.players[1]!.cash).toBe(37)
    s = act(s, { type: 'retire', player: 1, prize: 3, useDiscounts: true }) // 14 - 2 (Collins already used)
    expect(s.players[1]!.cash).toBe(37 - 12)
  })

  it('R6 discounts reset at the next London Season', () => {
    const s = quiet((st) => {
      st.players[1].spouses = ['spouse_mr_rochester']
      st.players[1].discountUsed = { spouse_mr_rochester: true }
      st.pensioners = [1]
      st.players[1].cash = 20
    })
    const r = act(s, { type: 'retire', player: 1, prize: 2, useDiscounts: true })
    expect(r.players[1]!.cash).toBe(14) // 8 - 2 : the flag was reset when the new season began
  })

  it('R7 Lord Highgate: only the 8 or 12 VP prizes', () => {
    const s = quiet((st) => {
      st.pensioners = [1]
      st.players[1].spouses = ['spouse_lord_highgate']
      st.players[1].cash = 40
    })
    const prizes = legalActions(s)
      .filter((a) => a.type === 'retire')
      .map((a) => a.prize)
    expect([...new Set(prizes)].sort()).toEqual([3, 4])
    expect(() => act(s, { type: 'retire', player: 1, prize: 2 })).toThrow()
  })
})

describe('P: prestige cards step (p12)', () => {
  const retireAll = (s: GameState, picks: [number, number][]) => {
    for (const [p, prize] of picks) s = act(s, { type: 'retire', player: p, prize })
    return s
  }

  it('P1 only players who retired at least one pensioner take a card; most money first', () => {
    let s = quiet((st) => {
      st.pensioners = [0, 1, 2]
      for (const i of [0, 1, 2, 3]) st.players[i].cash = 20
    })
    s = retireAll(s, [
      [0, 1],
      [1, 2],
    ])
    s = act(s, { type: 'skip_retirement', player: 2 })
    expect(s.pending?.kind).toBe('london_prestige')
    expect(s.pending?.player).toBe(1) // spent 8
    s = act(s, { type: 'discard_prestige', player: 1, index: 0 })
    expect(s.pending?.player).toBe(0)
    s = act(s, { type: 'discard_prestige', player: 0, index: 0 })
    expect(s.phase).toBe('family') // players 2 and 3 never retired: straight on to the Family phase
    expect(s.pending?.kind).toBe('family_action')
  })

  it('P2 ties on money broken by most window icons (including prizes retired to this turn), then PM order', () => {
    // equal spend 4: player 1 owns a luxury (1 window) in addition to the prize window
    let s = quiet((st) => {
      st.parliament.pm = 2
      st.pensioners = [0, 1, 3]
      for (const i of [0, 1, 3]) st.players[i].cash = 20
      const lux = st.luxurySupply.shift()
      st.enterprises[lux].owner = 1
    })
    s = retireAll(s, [
      [0, 1],
      [1, 1],
      [3, 1],
    ])
    // windows: p0 1, p1 2, p3 1. PM = 2 so seat order 3,0,1: p1 first on windows, then 3 before 0
    const order: number[] = []
    while (s.pending?.kind === 'london_prestige') {
      order.push(s.pending.player!)
      s = act(s, { type: 'discard_prestige', player: s.pending.player, index: 0 })
    }
    // only 3 cards in the display: all three players act
    expect(order).toEqual([1, 3, 0])
  })

  it('P2 windows tie-break counts the prize retired to THIS turn (higher-window prize wins an equal-spend tie)', () => {
    // equal spend via discount: p1 pays 4 for the £8 prize (window 2); p0 pays 4 for the £4 prize (window 1)
    let s = quiet((st) => {
      st.parliament.pm = 0
      st.pensioners = [0, 1]
      st.players[0].cash = 20
      st.players[1].cash = 20
      st.players[1].spouses = ['spouse_mr_rochester', 'spouse_lady_glencora'] // -4 total
    })
    s = retireAll(s, [
      [0, 1],
      [1, 2],
    ])
    expect(windowsWithPrizes(s, 1)).toBeGreaterThan(windowsWithPrizes(s, 0))
    expect(s.players[1]!.cash).toBe(16)
    expect(s.pending?.player).toBe(1) // tie 4-4 on money; PM is player 0, but player 1 has more window icons
  })

  it('P3 take OR discard: taking removes the card from the display without replacement; discard goes to the discard pile', () => {
    let s = quiet((st) => {
      st.pensioners = [0, 1]
      st.players[0].cash = 20
      st.players[1].cash = 20
      st.londonDisplay = ['ent_foundry', 'ent_stock_broker', 'ent_social_magazine']
    })
    s = retireAll(s, [
      [0, 2],
      [1, 1],
    ])
    s = act(s, { type: 'take_prestige', player: 0, index: 1 })
    expect(s.enterprises['ent_stock_broker']!.owner).toBe(0)
    expect(s.londonDisplay).toEqual(['ent_foundry', 'ent_social_magazine'])
    s = act(s, { type: 'discard_prestige', player: 1, index: 0 })
    expect(s.prestigeDiscard).toContain('ent_foundry')
    // cleanup discards the remaining card and refills to 3
    expect(s.londonDisplay).toHaveLength(3)
    expect(s.prestigeDiscard).toContain('ent_social_magazine')
  })

  it('P4 empty display: all remaining players are skipped', () => {
    let s = quiet((st) => {
      st.pensioners = [0, 1, 2]
      for (const i of [0, 1, 2]) st.players[i].cash = 20
      st.londonDisplay = ['ent_foundry']
    })
    s = retireAll(s, [
      [0, 2],
      [1, 1],
      [2, 1],
    ])
    s = act(s, { type: 'take_prestige', player: 0, index: 0 })
    expect(s.pending?.kind).not.toBe('london_prestige')
    expect(s.phase).toBe('family')
  })

  it('P5 the display is refilled to three EVEN IF nothing was taken (and when no one retired)', () => {
    const s = quiet((st) => {
      st.londonDisplay = ['ent_foundry']
      st.prestigeDeck = ['ent_stock_broker', 'ent_social_magazine', 'ent_scottish_castle', 'ent_tax_collectors']
      st.prestigeDiscard = []
    })
    // nobody retired: pipeline runs straight through
    expect(s.phase).toBe('family')
    expect(s.londonDisplay).toHaveLength(3)
    expect(s.prestigeDiscard).toContain('ent_foundry') // remaining card discarded first
    expect(s.londonDisplay).toEqual(['ent_stock_broker', 'ent_social_magazine', 'ent_scottish_castle'])
  })

  it('P5 an empty deck is replaced by reshuffling the discards', () => {
    const s = quiet((st) => {
      st.londonDisplay = []
      st.prestigeDeck = []
      st.prestigeDiscard = ['ent_foundry', 'ent_stock_broker', 'ent_social_magazine', 'ent_scottish_castle']
    })
    expect(s.londonDisplay).toHaveLength(3)
  })

  it('P6 pensioners that did not retire return to their supplies at the end of the season', () => {
    let s = quiet((st) => {
      st.pensioners = [1, 1, 2]
      st.players[1].cash = 0
      st.players[2].cash = 0
    })
    const b1 = supply(s, 1)
    const b2 = supply(s, 2)
    s = act(s, { type: 'skip_retirement', player: 1 })
    s = act(s, { type: 'skip_retirement', player: 2 })
    expect(s.pensioners).toEqual([])
    expect(supply(s, 1)).toBe(b1 + 2)
    expect(supply(s, 2)).toBe(b2 + 1)
  })

  it('P7 blackmail is placed facedown; Esther Summerson cannot take it; peek only while choosing', () => {
    const s = quiet((st) => {
      st.pensioners = [0, 1]
      st.players[0].cash = 20
      st.players[1].cash = 20
      st.players[1].spouses = ['spouse_esther_summerson']
      st.londonDisplay = ['bm_company_fraud', 'ent_foundry', 'bm_scandal_in_india']
    })
    let r = act(s, { type: 'retire', player: 0, prize: 2 })
    r = act(r, { type: 'retire', player: 1, prize: 1 })
    expect(r.pending?.player).toBe(0)
    expect(canSeeBlackmail(r, 0, 'bm_company_fraud')).toBe(true)
    expect(canSeeBlackmail(r, 1, 'bm_company_fraud')).toBe(false)
    r = act(r, { type: 'take_prestige', player: 0, index: 0 })
    expect(r.players[0]!.blackmail[0]).toEqual({ id: 'bm_company_fraud', faceUp: false })
    // Esther: blackmail cards cannot be taken, only discarded
    const takes = legalActions(r)
      .filter((a) => a.type === 'take_prestige')
      .map((a) => r.londonDisplay[a.index])
    expect(takes).toEqual(['ent_foundry'])
    expect(() => act(r, { type: 'take_prestige', player: 1, index: 1 })).toThrow()
  })
})

describe('C: prestige and blackmail cards in detail (p12)', () => {
  /** Run a London Season in which player 1 retires cheaply and is offered `card`; returns the state right after the card is taken. */
  const takeCard = (card: string, mut: (s: any) => void = () => {}, who = 1) => {
    let s = quiet((st) => {
      st.pensioners = [who]
      st.players[who].cash = 20
      st.londonDisplay = [card, 'ent_foundry', 'ent_stock_broker']
      mut(st)
    })
    s = act(s, { type: 'retire', player: who, prize: 0 })
    expect(s.pending?.kind).toBe('london_prestige')
    return act(s, { type: 'take_prestige', player: who, index: 0 })
  }

  it('C1 spouse: VP on taking; spouses cannot be transferred', () => {
    const s = takeCard('spouse_lord_highgate', (st) => (st.players[1].vp = 0))
    expect(s.players[1]!.vp).toBe(3)
    expect(s.players[1]!.spouses).toEqual(['spouse_lord_highgate'])
    for (const a of legalSideActions(s)) expect(a.type).not.toBe('xfer_spouse')
    expect(() => act(s, { type: 'xfer_spouse', player: 1, from: 1, to: 2, id: 'spouse_lord_highgate' })).toThrow()
    expect(() => act(s, { type: 'xfer_enterprise', player: 1, from: 1, to: 2, id: 'spouse_lord_highgate' })).toThrow()
  })

  it('C1 spouse VP/discount values are as printed', () => {
    const printed: Record<string, [number, number]> = {
      spouse_lady_glencora: [2, 2],
      spouse_william_collins: [2, 1],
      spouse_joseph_sedley: [2, 1],
      spouse_violet_effingham: [3, 1],
      spouse_john_thorpe: [2, 2],
      spouse_esther_summerson: [2, 1],
      spouse_mr_rochester: [2, 2],
      spouse_lord_highgate: [3, 2],
      spouse_lady_newcome: [3, 2],
    }
    for (const [id, [vp, d]] of Object.entries(printed)) {
      expect(PRESTIGE[id]!.vp).toBe(vp)
      expect(PRESTIGE[id]!.discount).toBe(d)
    }
    expect(PRESTIGE['spouse_becky_sharp']!.discount).toBe(0)
  })

  it('C2 Glencora: opportunity marker removed from the game, never placed; extra actions and 4+ vacancy writer remain', () => {
    let s = takeCard('spouse_lady_glencora', (st) => (st.players[1].opportunity = 'purchase_luxury'))
    expect(s.players[1]!.opportunity).toBeNull()
    expect(s.players[1]!.opportunityRemoved).toBe(true)
  })

  it('C2 Glencora in the Family phase: marker never placed, no double action; extra writer with 4+ vacancies and law extra actions remain', () => {
    const mk = (laws: string[]) =>
      fam((st) => {
        vacateAll(st)
        st.formerChairman = 0
        st.players[0].spouses = ['spouse_lady_glencora']
        st.players[0].opportunityRemoved = true
        st.players[0].opportunity = null
        st.players[0].cash = 30
        st.company.passedLaws = laws
      })
    let s = mk([])
    const w0 = Object.values(s.writers).flat().length
    s = act(s, { type: 'family_action', player: 0, action: 'enlist_writer', presidencies: ['bombay', 'madras'] })
    expect(Object.values(s.writers).flat().length).toBe(w0 + 2)
    expect(s.players[0]!.opportunity).toBeNull()
    expect(s.pending?.player).not.toBe(0)
    let t = mk(['law_army_spending'])
    t = act(t, { type: 'family_action', player: 0, action: 'purchase_luxury' })
    expect(t.players[0]!.opportunity).toBeNull()
    expect((t.pending?.data as any).stage).toBe('extra') // never "repeat"
    t = act(t, { type: 'family_action', player: 0, action: 'enlist_officer' })
    expect(t.players[0]!.opportunity).toBeNull()
  })

  it('C11 enterprise votes: shipyard 1, workshop 2 (p13)', () => {
    const s = fam((st) => {
      const y = st.shipyardSupply.shift()
      st.enterprises[y].owner = 3
      const w = st.workshopSupply.shift()
      st.enterprises[w].owner = 3
    })
    const base = enterpriseVotes(s, 3)
    const t = structuredClone(s)
    for (const e of Object.values(t.enterprises)) if (e.owner === 3 && e.kind !== 'prestige') e.owner = null
    expect(base - enterpriseVotes(t, 3)).toBe(Object.values(s.enterprises).filter((e) => e.owner === 3 && e.kind === 'shipyard').length + 2 * Object.values(s.enterprises).filter((e) => e.owner === 3 && e.kind === 'workshop').length)
  })

  it('C3 Violet Effingham: no purchase/ownership of shipyards; owned ones must be traded or discarded; fitted ships remain in play', () => {
    let s = takeCard('spouse_violet_effingham', (st) => {
      const id = st.shipyardSupply.shift()
      st.enterprises[id].owner = 1
      st.ships[st.enterprises[id].ship].location = 'bay'
      st.__yard = id
    })
    expect(s.pending?.kind).toBe('cards_force_trade')
    const id = (s as any).__yard as string
    const ship = s.enterprises[id]!.ship!
    s = act(s, { type: 'force_discard', player: 1, item: 'shipyard', id })
    expect(s.enterprises[id]!.owner).toBeNull()
    expect(s.ships[ship]!.location).not.toBe('yard') // fitted ship remains in play
    expect(s.shipyardSupply).toContain(id)
    expect(s.pending?.kind).not.toBe('cards_force_trade')
  })

  it('C3 ... and the orphaned shipyard cannot be purchased while its ship is in play', () => {
    const s = fam((st) => {
      const id = st.shipyardSupply[0]
      st.ships[st.enterprises[id].ship].location = 'bay'
      st.players[st.chairman].cash = 50
    })
    const p = s.pending!.player!
    const ids = legalActions(s).filter((a) => a.action === 'purchase_shipyard')
    expect(ids.length).toBeGreaterThan(0)
    const r = act(s, { type: 'family_action', player: p, action: 'purchase_shipyard' })
    const bought = Object.values(r.enterprises).find((e) => e.kind === 'shipyard' && e.owner === p)!
    expect(r.ships[bought.ship!]!.location).toBe('yard')
  })

  it('C4 John Thorpe: workshops forbidden (own: trade or discard)', () => {
    let s = takeCard('spouse_john_thorpe', (st) => {
      const id = st.workshopSupply.shift()
      st.enterprises[id].owner = 1
      st.__w = id
    })
    expect(s.pending?.kind).toBe('cards_force_trade')
    s = act(s, { type: 'force_discard', player: 1, item: 'workshop', id: (s as any).__w })
    expect(s.enterprises[(s as any).__w]!.owner).toBeNull()
    expect(s.pending?.kind).not.toBe('cards_force_trade')
  })

  it('C4 ... forced trades can be settled by negotiating the forbidden item away instead of discarding', () => {
    let s = takeCard('spouse_john_thorpe', (st) => {
      const id = st.workshopSupply.shift()
      st.enterprises[id].owner = 1
      st.__w = id
    })
    expect(s.pending?.kind).toBe('cards_force_trade')
    s = act(s, { type: 'xfer_enterprise', player: 1, from: 1, to: 2, id: (s as any).__w })
    expect(s.enterprises[(s as any).__w]!.owner).toBe(2)
    expect(s.pending?.kind).not.toBe('cards_force_trade')
    // and Thorpe's family can never receive one again
    expect(() => act(s, { type: 'xfer_enterprise', player: 2, from: 2, to: 1, id: (s as any).__w })).toThrow()
  })

  it('C5 Esther Summerson: owned facedown blackmail traded or discarded; faceup discarded at once', () => {
    let s = takeCard('spouse_esther_summerson', (st) => {
      st.players[1].blackmail = [
        { id: 'bm_company_fraud', faceUp: false },
        { id: 'bm_scandal_in_india', faceUp: true },
      ]
    })
    expect(s.players[1]!.blackmail).toEqual([{ id: 'bm_company_fraud', faceUp: false }])
    expect(s.pending?.kind).toBe('cards_force_trade')
    s = act(s, { type: 'force_discard', player: 1, item: 'blackmail', id: 'bm_company_fraud' })
    expect(s.players[1]!.blackmail).toEqual([])
  })

  it('C6 Joseph Sedley: shares must be traded or removed; Chairman moves back into the Court as a share and the office is vacated', () => {
    let s = quiet((st) => {
      st.pensioners = [1]
      st.players[1].cash = 20
      st.londonDisplay = ['spouse_joseph_sedley', 'ent_foundry', 'ent_stock_broker']
    })
    s = act(s, { type: 'retire', player: 1, prize: 0 })
    const t = structuredClone(s)
    t.chairman = 1
    t.offices.chairman.holder = 1
    t.chairmanShare = true
    t.stock[0] = 1
    const courtBefore = t.court.filter((x) => x === 1).length
    const r = act(t, { type: 'take_prestige', player: 1, index: 0 })
    expect(r.chairman).toBeNull()
    expect(r.offices.chairman.holder).toBeNull()
    expect(r.court.filter((x) => x === 1).length).toBe(courtBefore + 1)
    expect(r.stock[0]).toBeNull() // may no longer seek shares: piece on the Stock Exchange leaves
    expect(r.pending?.kind).toBe('cards_force_trade')
    expect(r.pending?.player).toBe(1)
  })

  it('C6 ... Sedley cannot Seek Share', () => {
    const s = fam((st) => {
      st.players[st.chairman].spouses = ['spouse_joseph_sedley']
    })
    const acts = legalActions(s).filter((a) => a.action === 'seek_share')
    expect(acts).toHaveLength(0)
  })

  it('C7 William Collins / Mr. Rochester: no officers / writers as the family action, extra-action versions still permitted', () => {
    const s = fam((st) => {
      st.players[st.chairman].spouses = ['spouse_william_collins', 'spouse_mr_rochester']
    })
    const acts = legalActions(s)
    expect(acts.some((a) => a.action === 'enlist_officer')).toBe(false)
    expect(acts.some((a) => a.action === 'enlist_writer')).toBe(false)
    expect(acts.some((a) => a.action === 'purchase_luxury')).toBe(true)
    const p = s.pending!.player!
    // Army Spending (officer) as extra action
    const s2 = fam((st) => {
      st.players[st.chairman].spouses = ['spouse_william_collins']
      st.players[st.chairman].cash = 10
      st.company.passedLaws.push('law_army_spending')
    })
    let r = act(s2, { type: 'family_action', player: s2.pending!.player, action: 'purchase_luxury' })
    expect(r.pending?.data).toMatchObject({ stage: 'extra', action: 'enlist_officer' })
    expect(legalActions(r).some((a) => a.action === 'enlist_officer')).toBe(true)
    // Tenure Limits (writer) as extra action for Rochester
    const s3 = fam((st) => {
      st.players[st.chairman].spouses = ['spouse_mr_rochester']
      st.players[st.chairman].cash = 10
      st.company.passedLaws.push('law_tenure_limits')
    })
    r = act(s3, { type: 'family_action', player: s3.pending!.player, action: 'purchase_luxury' })
    expect(r.pending?.data).toMatchObject({ stage: 'extra', action: 'enlist_writer' })
    void p
  })

  it('C8 Lord Highgate / Becky Sharp: deck-top option needs at least one card in the display', () => {
    let s = quiet((st) => {
      st.pensioners = [1]
      st.players[1].cash = 20
      st.players[1].spouses = ['spouse_becky_sharp']
      st.londonDisplay = ['ent_foundry']
    })
    s = act(s, { type: 'retire', player: 1, prize: 0 })
    expect(legalActions(s).some((a) => a.type === 'take_deck_top')).toBe(true)
    const top = s.prestigeDeck[0]
    const r = act(s, { type: 'take_deck_top', player: 1 })
    expect(JSON.stringify(r)).toContain(top!)
    // empty display: step skipped entirely
    const e = quiet((st) => {
      st.pensioners = [1]
      st.players[1].cash = 20
      st.players[1].spouses = ['spouse_becky_sharp']
      st.londonDisplay = []
      st.prestigeDeck = []
      st.prestigeDiscard = []
    })
    const r2 = act(e, { type: 'retire', player: 1, prize: 0 })
    expect(r2.pending?.kind).not.toBe('london_prestige')
  })

  it('C9 enterprises: owned on taking, transferable, vote/VP/windows/type as printed, count for Final power by type', () => {
    let s = takeCard('ent_scottish_castle', (st) => (st.players[1].vp = 0))
    expect(s.enterprises['ent_scottish_castle']!.owner).toBe(1)
    expect(s.players[1]!.vp).toBe(PRESTIGE['ent_scottish_castle']!.vp)
    expect(windowsWithPrizes(s, 1)).toBeGreaterThanOrEqual(2)
    expect(enterprisesOfType(s, 1, 'social').map((e) => e.id)).toContain('ent_scottish_castle')
    // transferable
    const t = act(s, { type: 'xfer_enterprise', player: 1, from: 1, to: 2, id: 'ent_scottish_castle' })
    expect(t.enterprises['ent_scottish_castle']!.owner).toBe(2)
    expect(t.players[1]!.vp).toBe(s.players[1]!.vp - PRESTIGE['ent_scottish_castle']!.vp)
    expect(t.players[2]!.vp).toBe(s.players[2]!.vp + PRESTIGE['ent_scottish_castle']!.vp)
    // power follows the Social power-track value of its enterprise type
    const u = structuredClone(s)
    u.power.tokens = ['social', 'company_share', 'shipping', 'manufacturing'] as any
    const v = structuredClone(u)
    v.power.tokens = ['manufacturing', 'company_share', 'shipping', 'social'] as any
    expect(powerOf(u, 1)).toBeGreaterThan(powerOf(v, 1))
  })

  it('C10 blackmail: one-time effect, faceup afterwards and then not transferable; all blackmail count for power faceup or down', () => {
    const s = takeCard('bm_company_fraud', (st) => (st.players[1].cash = 30))
    const p0 = powerOf(s, 1)
    const up = structuredClone(s)
    up.players[1].blackmail[0].faceUp = true
    expect(powerOf(up, 1)).toBe(p0) // facedown or faceup: same power
    const none = structuredClone(s)
    none.players[1].blackmail = []
    expect(p0 - powerOf(none, 1)).toBe(2) // Company Fraud's printed power icon
    // facedown card can be transferred, faceup cannot
    const t = act(s, { type: 'xfer_blackmail', player: 1, from: 1, to: 2, id: 'bm_company_fraud' })
    expect(t.players[2]!.blackmail).toHaveLength(1)
    expect(() => act(up, { type: 'xfer_blackmail', player: 1, from: 1, to: 2, id: 'bm_company_fraud' })).toThrow()
  })
})

describe('F: family phase (p13-14)', () => {
  it('F1 the Chairman acts first, then clockwise; each player gets a family_action decision', () => {
    let s = fam((st) => {
      for (const p of st.players) p.cash = 30
    })
    const first = s.chairman!
    const order: number[] = []
    while (s.pending?.kind === 'family_action') {
      order.push(s.pending.player!)
      s = act(s, { type: 'family_action', player: s.pending.player, action: 'purchase_luxury' })
      if ((s.pending?.data as any)?.stage === 'repeat') s = act(s, { type: 'pass', player: s.pending!.player }) // not expected
    }
    expect(order).toEqual([0, 1, 2, 3].map((i) => (first + i) % 4))
  })

  it('F1 with the Chairman vacant the former Chairman starts (AMBIGUOUS: "player with the Chairman title")', () => {
    const s = fam((st) => {
      st.chairman = null
      st.offices.chairman.holder = null
      st.chairmanShare = false
      st.formerChairman = 2
    })
    expect(s.pending?.player).toBe(2)
  })

  it('F2 Enlist Writer: one piece into one of three regional Writers boxes', () => {
    for (const pres of ['bombay', 'madras', 'bengal'] as const) {
      const s = fam((st) => (st.players[st.chairman].opportunity = null))
      const p = s.pending!.player!
      const sup = supply(s, p)
      const r = act(s, { type: 'family_action', player: p, action: 'enlist_writer', presidencies: [pres] })
      expect(r.writers[pres].filter((x) => x === p).length).toBe(s.writers[pres].filter((x) => x === p).length + 1)
      expect(supply(r, p)).toBe(sup - 1)
    }
  })

  it('F2 only ONE writer without 4+ vacancies; second writer refused', () => {
    const s = fam((st) => {
      st.players[st.chairman].opportunity = null
      expect(vacantOffices(st).length).toBeLessThan(4)
    })
    const p = s.pending!.player!
    expect(() => act(s, { type: 'family_action', player: p, action: 'enlist_writer', presidencies: ['bombay', 'madras'] })).toThrow()
  })

  it('F2 4+ vacant offices: additional writer ONCE this turn; with marker repeat that makes up to 3 writers', () => {
    const mk = () =>
      fam((st) => {
        vacateAll(st)
        st.formerChairman = 0
        st.players[0].opportunity = 'enlist_writer'
      })
    let s = mk()
    expect(vacantOffices(s).length).toBeGreaterThanOrEqual(4)
    const w0 = Object.values(s.writers).flat().length
    // first part takes only one writer, repeat then gets the bonus writer
    s = act(s, { type: 'family_action', player: 0, action: 'enlist_writer', presidencies: ['bombay'] })
    expect((s.pending?.data as any).stage).toBe('repeat')
    s = act(s, { type: 'family_action', player: 0, action: 'enlist_writer', presidencies: ['madras', 'bengal'] })
    expect(Object.values(s.writers).flat().length).toBe(w0 + 3)
    // the bonus is once per turn: taking two first, the repeat only gets one
    s = mk()
    s = act(s, { type: 'family_action', player: 0, action: 'enlist_writer', presidencies: ['bombay', 'bombay'] })
    expect(() => act(s, { type: 'family_action', player: 0, action: 'enlist_writer', presidencies: ['madras', 'bengal'] })).toThrow()
    s = act(s, { type: 'family_action', player: 0, action: 'enlist_writer', presidencies: ['madras'] })
    expect(Object.values(s.writers).flat().length).toBe(w0 + 3)
  })

  it('F3 Enlist Officer: one piece to Officers-in-Training', () => {
    const s = fam((st) => (st.players[st.chairman].opportunity = null))
    const p = s.pending!.player!
    const r = act(s, { type: 'family_action', player: p, action: 'enlist_officer' })
    expect(r.officersInTraining.filter((x) => x === p).length).toBe(s.officersInTraining.filter((x) => x === p).length + 1)
  })

  it('F4 Purchase Luxury £4, +2 VP, a social enterprise with a window', () => {
    const s = fam((st) => {
      st.players[st.chairman].cash = 10
      st.players[st.chairman].opportunity = null
    })
    const p = s.pending!.player!
    const r = act(s, { type: 'family_action', player: p, action: 'purchase_luxury' })
    expect(r.players[p]!.cash).toBe(6)
    expect(r.players[p]!.vp).toBe(s.players[p]!.vp + 2)
    const lux = Object.values(r.enterprises).filter((e) => e.kind === 'luxury' && e.owner === p && s.enterprises[e.id]!.owner !== p)
    expect(lux).toHaveLength(1)
    expect(lux[0]!.type).toBe('social')
    expect(windowsWithPrizes(r, p) - windowsWithPrizes(s, p)).toBe(1)
    const poor = fam((st) => {
      st.players[st.chairman].cash = 3
    })
    expect(legalActions(poor).some((a) => a.action === 'purchase_luxury')).toBe(false)
  })

  it('F5 Purchase Shipyard £2, ship token on the shipyard, shipping enterprise, 1 vote', () => {
    const s = fam((st) => {
      st.players[st.chairman].cash = 10
      st.players[st.chairman].opportunity = null
    })
    const p = s.pending!.player!
    const r = act(s, { type: 'family_action', player: p, action: 'purchase_shipyard' })
    expect(r.players[p]!.cash).toBe(8)
    const y = Object.values(r.enterprises).filter((e) => e.kind === 'shipyard' && e.owner === p && s.enterprises[e.id]!.owner !== p)
    expect(y).toHaveLength(1)
    expect(y[0]!.type).toBe('shipping')
    expect(r.ships[y[0]!.ship!]!.location).toBe('yard')
    expect(r.shipyardSupply).not.toContain(y[0]!.id)
  })

  it('F6 Purchase Workshop £5, manufacturing enterprise', () => {
    const s = fam((st) => {
      st.players[st.chairman].cash = 10
      st.players[st.chairman].opportunity = null
    })
    const p = s.pending!.player!
    const r = act(s, { type: 'family_action', player: p, action: 'purchase_workshop' })
    expect(r.players[p]!.cash).toBe(5)
    const w = Object.values(r.enterprises).filter((e) => e.kind === 'workshop' && e.owner === p && s.enterprises[e.id]!.owner !== p)
    expect(w).toHaveLength(1)
    expect(w[0]!.type).toBe('manufacturing')
    const poor = fam((st) => (st.players[st.chairman].cash = 4))
    expect(legalActions(poor).some((a) => a.action === 'purchase_workshop')).toBe(false)
  })

  it('F7 Seek Share: piece on an EMPTY Stock Exchange space, pay that space\'s printed price', () => {
    expect(STOCK_PRICES).toEqual([2, 3, 3, 4, 5])
    for (let slot = 0; slot < 5; slot++) {
      const s = fam((st) => {
        st.players[st.chairman].cash = 10
        st.players[st.chairman].opportunity = null
        st.stock = [null, null, null, null, null]
        st.company.debt = 0
      })
      const p = s.pending!.player!
      const r = act(s, { type: 'family_action', player: p, action: 'seek_share', slot })
      expect(r.players[p]!.cash).toBe(10 - STOCK_PRICES[slot]!)
      expect(r.stock[slot]).toBe(p)
    }
    const s = fam((st) => {
      st.players[st.chairman].cash = 10
      st.stock = [1, null, null, null, null]
    })
    expect(() => act(s, { type: 'family_action', player: s.pending!.player, action: 'seek_share', slot: 0 })).toThrow()
    // cannot afford the £5 space with £4
    const t = fam((st) => {
      st.players[st.chairman].cash = 4
      st.stock = [null, null, null, null, null]
    })
    expect(() => act(t, { type: 'family_action', player: t.pending!.player, action: 'seek_share', slot: 4 })).toThrow()
    expect(legalActions(t).filter((a) => a.action === 'seek_share').map((a) => a.slot)).toEqual([0, 1, 2, 3])
  })

  it('F8 opportunity marker: moves to the chosen action; on the same action at phase start = take it twice; otherwise once', () => {
    const base = (marker: any) =>
      fam((st) => {
        st.players[st.chairman].cash = 30
        st.players[st.chairman].opportunity = marker
      })
    let s = base('purchase_shipyard')
    const p = s.pending!.player!
    s = act(s, { type: 'family_action', player: p, action: 'purchase_shipyard' })
    expect(s.pending?.player).toBe(p)
    expect((s.pending?.data as any).stage).toBe('repeat')
    s = act(s, { type: 'family_action', player: p, action: 'purchase_shipyard' })
    expect(s.players[p]!.cash).toBe(26)
    expect(s.players[p]!.opportunity).toBe('purchase_shipyard')
    expect(s.pending?.player).not.toBe(p)
    // the repeat must be the same action
    let t = base('purchase_shipyard')
    t = act(t, { type: 'family_action', player: p, action: 'purchase_shipyard' })
    expect(() => act(t, { type: 'family_action', player: p, action: 'purchase_luxury' })).toThrow()
    // different action: once, and the marker moves
    let u = base('purchase_shipyard')
    u = act(u, { type: 'family_action', player: p, action: 'purchase_luxury' })
    expect(u.pending?.player).not.toBe(p)
    expect(u.players[p]!.opportunity).toBe('purchase_luxury')
    expect(u.players[p]!.cash).toBe(26)
    // marker at the very start is on no action
    let v = base(null)
    v = act(v, { type: 'family_action', player: p, action: 'purchase_luxury' })
    expect(v.pending?.player).not.toBe(p)
    expect(v.players[p]!.opportunity).toBe('purchase_luxury')
  })

  it('F8 the second action is skipped when it cannot be afforded', () => {
    let s = fam((st) => {
      st.players[st.chairman].cash = 4
      st.players[st.chairman].opportunity = 'purchase_luxury'
    })
    const p = s.pending!.player!
    s = act(s, { type: 'family_action', player: p, action: 'purchase_luxury' })
    expect(s.pending?.player).not.toBe(p)
  })

  it('F9 Extra actions: only the most recently passed one; after the main action(s); marker does not move/benefit', () => {
    const base = (laws: string[], marker: any) =>
      fam((st) => {
        st.company.passedLaws = laws
        st.players[st.chairman].cash = 40
        st.players[st.chairman].opportunity = marker
      })
    let s = base(['law_debt_restructure', 'law_army_spending'], null)
    const p = s.pending!.player!
    s = act(s, { type: 'family_action', player: p, action: 'purchase_luxury' })
    expect((s.pending?.data as any).stage).toBe('extra')
    expect((s.pending?.data as any).action).toBe('enlist_officer') // most recent, not debt_restructure's seek_share
    expect(legalActions(s).some((a) => a.action === 'seek_share')).toBe(false)
    const off0 = s.officersInTraining.length
    s = act(s, { type: 'family_action', player: p, action: 'enlist_officer' })
    expect(s.officersInTraining.length).toBe(off0 + 1)
    expect(s.players[p]!.opportunity).toBe('purchase_luxury') // marker not moved by the extra action
    expect(s.pending?.player).not.toBe(p)
    // optional: may be passed
    let t = base(['law_army_spending'], null)
    t = act(t, { type: 'family_action', player: p, action: 'purchase_luxury' })
    expect(legalActions(t).some((a) => a.type === 'pass')).toBe(true)
    t = act(t, { type: 'pass', player: p })
    expect(t.pending?.player).not.toBe(p)
    // main action is not skippable
    const m = base(['law_army_spending'], null)
    expect(() => act(m, { type: 'pass', player: p })).toThrow()
  })

  it('F9 extra action does not benefit from the marker (no doubling) and comes AFTER both repeats', () => {
    let s = fam((st) => {
      st.company.passedLaws = ['law_army_spending']
      st.players[st.chairman].cash = 40
      st.players[st.chairman].opportunity = 'purchase_luxury'
    })
    const p = s.pending!.player!
    s = act(s, { type: 'family_action', player: p, action: 'purchase_luxury' })
    expect((s.pending?.data as any).stage).toBe('repeat')
    s = act(s, { type: 'family_action', player: p, action: 'purchase_luxury' })
    expect((s.pending?.data as any).stage).toBe('extra')
    s = act(s, { type: 'family_action', player: p, action: 'enlist_officer' })
    expect(s.pending?.player).not.toBe(p) // exactly one extra action
  })

  it('F9 Calico Acts extra workshop costs £5 even with Industry Subsidy; Debt Restructure extra = seek share', () => {
    let s = fam((st) => {
      st.company.passedLaws = ['law_industry_subsidy', 'law_calico_acts']
      st.players[st.chairman].cash = 40
      st.players[st.chairman].opportunity = null
    })
    const p = s.pending!.player!
    s = act(s, { type: 'family_action', player: p, action: 'purchase_luxury' })
    const c = s.players[p]!.cash
    s = act(s, { type: 'family_action', player: p, action: 'purchase_workshop' })
    expect(s.players[p]!.cash).toBe(c - 5)
    let t = fam((st) => {
      st.company.passedLaws = ['law_debt_restructure']
      st.players[st.chairman].cash = 40
      st.players[st.chairman].opportunity = null
      st.stock = [null, null, null, null, null]
    })
    t = act(t, { type: 'family_action', player: p, action: 'purchase_luxury' })
    expect(legalActions(t).filter((a) => a.action === 'seek_share').length).toBe(5)
  })

  it('F9 Tenure Limits extra writer: not after Enlist Writer, single writer even with 4+ vacancies', () => {
    let s = fam((st) => {
      vacateAll(st)
      st.formerChairman = 0
      st.company.passedLaws = ['law_tenure_limits']
      st.players[0].opportunity = null
    })
    s = act(s, { type: 'family_action', player: 0, action: 'enlist_officer' })
    expect((s.pending?.data as any).stage).toBe('extra')
    expect(legalActions(s).filter((a) => a.action === 'enlist_writer' && a.presidencies.length === 2)).toHaveLength(0)
    let t = fam((st) => {
      vacateAll(st)
      st.formerChairman = 0
      st.company.passedLaws = ['law_tenure_limits']
      st.players[0].opportunity = null
    })
    t = act(t, { type: 'family_action', player: 0, action: 'enlist_writer', presidencies: ['bombay'] })
    expect(t.pending?.player).not.toBe(0) // "other than enlist writer"
  })

  it('F10 Industry Subsidy: £3 workshop only when the marker is not on the workshop space (or removed)', () => {
    const base = (marker: any, removed = false) =>
      fam((st) => {
        st.company.passedLaws = ['law_industry_subsidy']
        st.players[st.chairman].cash = 20
        st.players[st.chairman].opportunity = marker
        st.players[st.chairman].opportunityRemoved = removed
      })
    const s1 = base(null)
    const p = s1.pending!.player!
    expect(act(s1, { type: 'family_action', player: p, action: 'purchase_workshop' }).players[p]!.cash).toBe(17)
    const s2 = base('purchase_workshop')
    expect(act(s2, { type: 'family_action', player: p, action: 'purchase_workshop' }).players[p]!.cash).toBe(15)
    const s3 = base(null, true)
    expect(act(s3, { type: 'family_action', player: p, action: 'purchase_workshop' }).players[p]!.cash).toBe(17)
  })

  it('F11 No Action: nothing to do (no pieces, prizes, money) -> skipped, marker goes back to supply', () => {
    const s = fam((st) => {
      const p = st.chairman
      st.players[p].cash = 0
      st.players[p].opportunity = 'purchase_luxury'
      for (let i = 0; i < 18; i++) if (supply(st, p) > 0) st.officersInTraining.push(p)
    })
    const first = s.chairman!
    expect(s.pending?.player).not.toBe(first)
    expect(s.players[first]!.opportunity).toBeNull()
    expect(s.log.some((l) => /cannot take a family action/.test(l.text))).toBe(true)
  })

  it('F12 Out of pieces: take one from a prize (lowering VP by its printed value)', () => {
    let s = fam((st) => {
      const p = st.chairman
      st.players[p].opportunity = null
      st.players[p].cash = 0
      exhaustSupply(st, p)
      // convert one officer-in-training into a piece on the £8 prize (4 VP) and one on the £14 prize (8 VP)
      st.officersInTraining.splice(st.officersInTraining.indexOf(p), 1)
      st.officersInTraining.splice(st.officersInTraining.indexOf(p), 1)
      st.prizes[2].push(p)
      st.prizes[3].push(p)
      st.players[p].vp = 20
    })
    const p = s.pending!.player!
    expect(supply(s, p)).toBe(0)
    const opts = legalActions(s).filter((a) => a.action === 'enlist_officer')
    expect(opts.length).toBeGreaterThanOrEqual(1)
    // the player chooses which prize gives up the piece
    const withChoice = opts.filter((a) => a.fromPrize !== undefined).map((a) => a.fromPrize)
    expect(new Set(withChoice)).toEqual(new Set([2, 3]))
    const r = act(s, { type: 'family_action', player: p, action: 'enlist_officer', fromPrize: 3 })
    expect(r.prizes[3]).not.toContain(p)
    expect(r.prizes[2]).toContain(p)
    expect(r.players[p]!.vp).toBe(20 - 8)
    const r2 = act(s, { type: 'family_action', player: p, action: 'enlist_officer', fromPrize: 2 })
    expect(r2.prizes[2]).not.toContain(p)
    expect(r2.players[p]!.vp).toBe(20 - 4)
    // a prize that holds none of your pieces is not a legal source
    expect(() => act(s, { type: 'family_action', player: p, action: 'enlist_officer', fromPrize: 1 })).toThrow()
  })

  it('F12 out of pieces for Seek Share / writers: shortfall taken from the chosen prize; unspecified falls back to a default prize', () => {
    const mk = () =>
      fam((st) => {
        const p = st.chairman
        st.players[p].opportunity = null
        st.players[p].cash = 10
        st.stock = [null, null, null, null, null]
        exhaustSupply(st, p)
        st.officersInTraining.splice(st.officersInTraining.indexOf(p), 1)
        st.officersInTraining.splice(st.officersInTraining.indexOf(p), 1)
        st.prizes[1].push(p)
        st.prizes[4].push(p)
        st.players[p].vp = 30
      })
    const s = mk()
    const p = s.pending!.player!
    let r = act(s, { type: 'family_action', player: p, action: 'seek_share', slot: 2, fromPrize: 4 })
    expect(r.stock[2]).toBe(p)
    expect(r.prizes[4]).not.toContain(p)
    expect(r.players[p]!.vp).toBe(30 - 12)
    r = act(s, { type: 'family_action', player: p, action: 'enlist_writer', presidencies: ['bengal'], fromPrize: 1 })
    expect(r.writers.bengal).toContain(p)
    expect(r.players[p]!.vp).toBe(30 - 2)
    // no choice given: engine still takes one from some prize (never leaves the player stuck)
    r = act(s, { type: 'family_action', player: p, action: 'enlist_officer' })
    expect(r.prizes.flat().filter((x) => x === p)).toHaveLength(1)
  })

  it('F12 a player with no pieces and nothing on prizes cannot Enlist/Seek but may buy things with money', () => {
    const s = fam((st) => {
      const p = st.chairman
      st.players[p].cash = 10
      st.players[p].opportunity = null
      exhaustSupply(st, p)
    })
    const acts = legalActions(s)
    expect(acts.some((a) => a.action === 'enlist_writer' || a.action === 'enlist_officer' || a.action === 'seek_share')).toBe(false)
    expect(acts.some((a) => a.action === 'purchase_luxury')).toBe(true)
  })

  it('F13 New Company shares: one per Debt from the rightmost piece; debt lowered; remaining slide right only when no Debt', () => {
    let s = stateAt({}, 'family', 'shares', (st) => {
      st.company.debt = 2
      st.stock = [0, 1, null, 2, 3]
      st.court = []
    })
    expect(s.court).toEqual([3, 2]) // rightmost first
    expect(s.company.debt).toBe(0)
    expect(s.stock).toEqual([null, null, null, 0, 1]) // slid right preserving order
    expect(piecesOnBoard(s, 3)).toBeGreaterThanOrEqual(1)
    // more Debt than pieces: all pieces become shares and Debt remains
    s = stateAt({}, 'family', 'shares', (st) => {
      st.company.debt = 4
      st.stock = [null, 1, null, null, 2]
      st.court = []
    })
    expect(s.court).toEqual([2, 1])
    expect(s.company.debt).toBe(2)
    expect(s.stock).toEqual([null, null, null, null, null])
    // Debt remaining -> no sliding needed; no Debt at all: slide only
    s = stateAt({}, 'family', 'shares', (st) => {
      st.company.debt = 0
      st.stock = [1, null, 2, null, null]
      st.court = []
    })
    expect(s.court).toEqual([])
    expect(s.stock).toEqual([null, null, null, 1, 2])
  })

  it('F13 shares created this turn are "new" (immature) and the phase then moves on to Hiring', () => {
    const s = stateAt({}, 'family', 'shares', (st) => {
      st.company.debt = 1
      st.stock = [null, null, null, null, 2]
      st.immatureShares = []
    })
    expect(s.immatureShares).toEqual([2])
    expect(s.phase).not.toBe('family') // Family phase is over
  })
})
