import { describe, expect, it } from 'vitest'
import { apply, legalActions } from '../src/engine.js'
import { discountedCost } from '../src/phases/london.js'
import { currentExtraAction, workshopPrice, viability } from '../src/phases/family.js'
import { Game } from '../src/game.js'
import { stateAt, vacateAll } from './helpers.js'

describe('London Season', () => {
  const london = (mut: (s: any) => void) =>
    stateAt({}, 'london', 'start', (s) => {
      s.turn = 2
      vacateAll(s)
      s.formerChairman = 0
      mut(s)
    })

  it('retiring pays the prize cost, moves the piece and scores VP', () => {
    const s = london((s) => {
      s.pensioners = [1]
      s.players[1].cash = 10
      s.players[1].vp = 0
    })
    expect(s.pending?.kind).toBe('london_retire')
    expect(s.pending?.player).toBe(1)
    const r = apply(s, { type: 'retire', player: 1, prize: 2 }).state // £8, 4 VP
    expect(r.players[1]!.cash).toBe(2)
    expect(r.players[1]!.vp).toBe(4)
    expect(r.prizes[2]).toContain(1)
    expect(r.pensioners).not.toContain(1)
  })

  it('cannot retire to a prize you cannot afford', () => {
    const s = london((s) => {
      s.pensioners = [1]
      s.players[1].cash = 3
    })
    expect(() => apply(s, { type: 'retire', player: 1, prize: 2 })).toThrow()
    const kinds = legalActions(s).map((a) => `${a.type}:${a.prize ?? ''}`)
    expect(kinds).toContain('retire:0')
    expect(kinds).not.toContain('retire:2')
  })

  it('spouse retirement discount applies once per London Season', () => {
    const s = london((s) => {
      s.players[1].spouses = ['spouse_mr_rochester'] // discount £2
    })
    expect(discountedCost(s, 1, 8).cost).toBe(6)
    s.players[1]!.discountUsed['spouse_mr_rochester'] = true
    expect(discountedCost(s, 1, 8).cost).toBe(8)
  })

  it('prestige picks go to the biggest spender first, then windows, then PM order', () => {
    const s = london((s) => {
      s.parliament.pm = 2
      s.pensioners = [0, 1, 3]
      for (const i of [0, 1, 3]) s.players[i].cash = 20
    })
    // everyone retires to the £4 prize except player 3 who takes the £8 prize
    let st = s
    st = apply(st, { type: 'retire', player: 0, prize: 1 }).state // 4
    st = apply(st, { type: 'retire', player: 1, prize: 1 }).state // 4
    st = apply(st, { type: 'retire', player: 3, prize: 2 }).state // 8
    expect(st.pending?.kind).toBe('london_prestige')
    expect(st.pending?.player).toBe(3)
    st = apply(st, { type: 'take_prestige', player: 3, index: 0 }).state
    // tie on spend (4 each) and windows (1 each): PM is player 2 so seat order 3,0,1 -> player 0 before player 1
    expect(st.pending?.player).toBe(0)
  })

  it('refills the display to three and returns pensioners to supply at the end', () => {
    let s = london((s) => {
      s.pensioners = [1, 1]
      s.players[1].cash = 0
    })
    s = apply(s, { type: 'skip_retirement', player: 1 }).state
    expect(s.pensioners).toHaveLength(0)
    expect(s.londonDisplay).toHaveLength(3)
  })

  it('attrition: Chairman rolls +1 and roll+fatigue of 5+ retires', () => {
    // brute-force a seed where the chairman retires and one where nothing happens, then check consistency of the log
    let sawRetire = false
    let sawFatigue = false
    for (let seed = 1; seed < 200 && !(sawRetire && sawFatigue); seed++) {
      const s = stateAt({ seed }, 'london', 'start', (st) => {
        st.turn = 2
      })
      const log = s.log.filter((l) => l.text.startsWith('Attrition')).map((l) => l.text)
      for (const l of log) {
        const m = /rolled (\d)\+(\d+) = (\d+): (.*)/.exec(l)!
        const total = Number(m[3])
        expect(total).toBe(Number(m[1]) + Number(m[2]))
        if (total >= 5) {
          expect(m[4]).toBe('retires')
          sawRetire = true
        } else if (total >= 3) {
          expect(m[4]).toBe('fatigue')
          sawFatigue = true
        }
      }
      const nothing = s.log.filter((l) => /rolled/.test(l.text) && /: (retires|fatigue)$/.test(l.text)).length
      expect(nothing).toBe(log.length)
    }
    expect(sawRetire && sawFatigue).toBe(true)
  })
})

describe('Family phase', () => {
  const fam = (mut: (s: any) => void = () => {}) => stateAt({}, 'family', 'start', (s) => mut(s))

  it('starts with the Chairman and goes clockwise', () => {
    const s = fam()
    expect(s.pending?.kind).toBe('family_action')
    expect(s.pending?.player).toBe(s.chairman)
  })

  it('luxury costs £4 and gives 2 VP; marker moves to the action', () => {
    const s = fam((s) => {
      s.players[s.chairman].cash = 10
      s.players[s.chairman].opportunity = null
    })
    const p = s.chairman!
    const r = apply(s, { type: 'family_action', player: p, action: 'purchase_luxury' }).state
    expect(r.players[p]!.cash).toBe(6)
    expect(r.players[p]!.vp).toBe(s.players[p]!.vp + 2)
    expect(r.players[p]!.opportunity).toBe('purchase_luxury')
  })

  it('taking the action your marker is already on lets you take it twice', () => {
    const s = fam((s) => {
      s.players[s.chairman].cash = 20
      s.players[s.chairman].opportunity = 'purchase_luxury'
    })
    const p = s.chairman!
    let r = apply(s, { type: 'family_action', player: p, action: 'purchase_luxury' }).state
    expect(r.pending?.player).toBe(p)
    expect((r.pending?.data as any).stage).toBe('repeat')
    r = apply(r, { type: 'family_action', player: p, action: 'purchase_luxury' }).state
    expect(r.players[p]!.cash).toBe(12)
    expect(r.pending?.player).not.toBe(p)
  })

  it('four or more vacancies allow one extra writer with Enlist Writer', () => {
    const s = fam((s) => {
      vacateAll(s)
      s.chairman = null
      s.formerChairman = 0
      s.players[0].opportunity = null
    })
    const p = s.pending!.player!
    const opts = legalActions(s).filter((a) => a.action === 'enlist_writer')
    expect(opts.some((a) => a.presidencies.length === 2)).toBe(true)
    const before = Object.values(s.writers).flat().length
    const r = apply(s, { type: 'family_action', player: p, action: 'enlist_writer', presidencies: ['bombay', 'madras'] }).state
    expect(Object.values(r.writers).flat().length).toBe(before + 2)
  })

  it('Industry Subsidy makes a first-time workshop cost £3, not when the marker was already there', () => {
    const s = fam((s) => {
      s.company.passedLaws.push('law_industry_subsidy')
    })
    const g = new Game(structuredClone(s))
    expect(workshopPrice(g, 0, null, false)).toBe(3)
    expect(workshopPrice(g, 0, 'purchase_workshop', false)).toBe(5)
    expect(workshopPrice(g, 0, null, true)).toBe(5)
  })

  it('new Company shares: one per Debt, rightmost Stock Exchange piece first, then slide right', () => {
    const s = stateAt({}, 'family', 'shares', (s) => {
      s.company.debt = 1
      s.stock = [0, null, 1, null, null]
      s.court = []
    })
    expect(s.court).toContain(1) // rightmost piece (player 1) became the share
    expect(s.company.debt).toBe(0)
    expect(s.stock).toEqual([null, null, null, null, 0]) // remaining piece slid fully right
  })

  it('the latest passed law with an extra action decides the extra action', () => {
    const s = fam((s) => {
      s.company.passedLaws = ['law_calico_acts', 'law_army_spending']
    })
    expect(currentExtraAction(s)?.action).toBe('enlist_officer')
  })

  it('spouse restrictions block family actions', () => {
    const s = fam((s) => {
      s.players[0].spouses = ['spouse_william_collins']
      s.players[0].cash = 50
    })
    const g = new Game(structuredClone(s))
    expect(viability(g, 0, 'enlist_officer')).toMatch(/Collins/)
    expect(viability(g, 0, 'enlist_officer', true)).toBeNull()
  })
})
