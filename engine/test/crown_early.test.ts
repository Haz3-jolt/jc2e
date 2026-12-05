// crown_early: Crown Handbook p2-3 (Vote to Deregulate, London Season, Family, Firms, Hiring): every table row / climate / favor through apply() on constructed states.
import { describe, expect, it } from 'vitest'
import { AI_CARDS } from '../src/data/crown_ai.js'
import { PRIZES, STOCK_PRICES } from '../src/data/index.js'
import { apply, legalActions, newGame, run } from '../src/engine.js'
import { Game } from '../src/game.js'
import { checkInvariants } from '../src/invariants.js'
import { availablePieces } from '../src/mech/basic.js'
import { CROWN_POLICY, presidencyPriority, cubesOf, crownCubes, totalCubes } from '../src/crown/index.js'
import { pickSeekShare } from '../src/crown/early_family.js'
import type { Action, GameConfig, GameState, Phase, PlayerId, Presidency } from '../src/types.js'

/** New Crown game with the setup choices made (first option every time). */
function crownGame(cfg: Partial<GameConfig> = {}): GameState {
  let s = newGame({ scenario: '1710', players: 2, seed: 1, crown: true, ...cfg })
  while (s.phase === 'setup') s = apply(s, legalActions(s)[0]!).state
  return s
}
/** Re-enter the engine loop at (phase, step) after rewriting plain-JSON state. */
function at(s: GameState, phase: Phase, step: string, ctx: Record<string, unknown>, mutate: (s: GameState) => void = () => {}): GameState {
  s.pending = null
  s.phase = phase
  s.step = step
  s.ctx = ctx
  mutate(s)
  run(new Game(s))
  return s
}
/** Close every open Crown favor window by passing for all humans. */
function settle(s: GameState): GameState {
  while (s.pending?.kind === 'crown_favor') {
    const d = s.pending.data as { actors: PlayerId[]; passed: PlayerId[] }
    const who = d.actors.find((a) => !d.passed.includes(a))!
    s = apply(s, { type: 'crown_favor_pass', player: who }).state
  }
  return s
}
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T
const crownOf = (s: GameState): PlayerId => s.crown!.seat
const setClimate = (s: GameState, c: number): void => void (s.crown!.climate = c as never)
/** the AI card id whose shaded London slot is `slot` */
const cardWithShade = (slot: number): number => Number(Object.values(AI_CARDS).find((c) => c.shaded === slot)!.id)
/** Make `id` the faceup AI card (keeps the 1..10 partition: the old card takes its place in the deck / discard). */
function setCard(s: GameState, id: number): void {
  const c = s.crown!
  if (c.aiCurrent === id) return
  const i = c.aiDeck.indexOf(id)
  if (i >= 0) c.aiDeck[i] = c.aiCurrent
  else c.aiDiscard[c.aiDiscard.indexOf(id)] = c.aiCurrent
  c.aiCurrent = id
}
const logText = (s: GameState, from = 0): string[] => s.log.slice(from).map((l) => l.text)

/** London Season at the retirement step with only the Crown retiring. */
function londonRetire(s: GameState, cash: number, pensioners: number, mutate: (s: GameState) => void = () => {}): GameState {
  const crown = crownOf(s)
  return settle(
    at(s, 'london', 'retire', { order: [crown], idx: 0, spent: {}, retired: {}, prestigeOrder: [], prestigeIdx: 0 }, (x) => {
      x.players[crown]!.cash = cash
      x.pensioners = Array(pensioners).fill(crown)
      mutate(x)
      ;(x.ctx as { slots?: string[] }).slots = [...x.londonDisplay]
    }),
  )
}
const prizesOf = (s: GameState, p: PlayerId): number[] => s.prizes.map((pr) => pr.filter((x) => x === p).length)

describe('London Season: retirements (p2)', () => {
  it('retires to the highest VP prize costing at most half (rounded up) of the treasury', () => {
    // prize costs 2/4/8/14/20
    for (const [cash, prize] of [[20, 2], [27, 3], [28, 3], [16, 2], [15, 2], [8, 1], [7, 1], [38, 3], [39, 4], [40, 4]] as const) {
      const s = londonRetire(crownGame(), cash, 1, (x) => (x.londonDisplay = []))
      const got = prizesOf(s, crownOf(s)).findIndex((n) => n > 0)
      expect(got, `cash ${cash}`).toBe(prize)
    }
  })
  it('retires pensioners one at a time, re-evaluating the remaining treasury each time', () => {
    const s = londonRetire(crownGame(), 40, 3, (x) => (x.londonDisplay = []))
    // 40 -> limit 20: prize 4 (£20, 12VP); 20 -> limit 10: prize 2 (£8); 12 -> limit 6: prize 1 (£4)
    expect(prizesOf(s, crownOf(s))).toEqual([0, 1, 1, 0, 1])
    expect(s.players[crownOf(s)]!.vp).toBeGreaterThanOrEqual(12 + 4 + 2 - 20) // VP gained (other VP sources aside)
  })
  it('the £2 space only when it entitles the Crown to a London Season card (first retirement, card available)', () => {
    // cash 3: limit 2 -> only the £2 prize is possible
    const a = londonRetire(crownGame(), 3, 1)
    expect(prizesOf(a, crownOf(a))[0]).toBe(1)
    const b = londonRetire(crownGame(), 3, 1, (x) => (x.londonDisplay = [])) // no card to take
    expect(prizesOf(b, crownOf(b))[0]).toBe(0)
    // second pensioner: the first retirement (prize 1, £4) already entitles; no £2 afterwards (cash 6 -> after 4 left 2 -> limit 1)
    const c = londonRetire(crownGame(), 9, 2)
    expect(prizesOf(c, crownOf(c))).toEqual([0, 1, 0, 0, 0])
  })
  it('cannot afford anything: skips and keeps waiting', () => {
    const s = londonRetire(crownGame(), 1, 2)
    expect(prizesOf(s, crownOf(s)).every((n) => n === 0)).toBe(true)
  })
  it('a spouse retirement discount is used (cheaper, higher prize)', () => {
    const s = londonRetire(crownGame(), 20, 1, (x) => {
      x.londonDisplay = []
      x.players[crownOf(x)]!.spouses.push('spouse_mr_rochester') // discount £2
      x.players[crownOf(x)]!.discountUsed = {}
    })
    // prize cost 20 - 2 = 18 > 10; prize 3 costs 14-2 = 12 > 10; prize 2: 8-2 = 6 ... limit stays ceil(20/2)=10: prize 3 (12) too dear
    expect(prizesOf(s, crownOf(s)).findIndex((n) => n > 0)).toBe(2)
    const t = londonRetire(crownGame(), 24, 1, (x) => {
      x.londonDisplay = []
      x.players[crownOf(x)]!.spouses.push('spouse_mr_rochester')
    })
    expect(prizesOf(t, crownOf(t)).findIndex((n) => n > 0)).toBe(3) // 14 - 2 = 12 <= 12
    expect(logText(t).some((l) => l.includes('retires to prize 4 (£12'))).toBe(true)
  })
  it('[HARD/EXPERT] Final Retirement: spends as much as possible; normal: half of the treasury and never the £2 space', () => {
    const run1 = (difficulty: 'normal' | 'hard', cash: number) => {
      const s = crownGame({ difficulty })
      const crown = crownOf(s)
      return at(s, 'final', 'retire', { order: [crown], idx: 0, card: null }, (x) => {
        x.players[crown]!.cash = cash
        x.pensioners = [crown]
      })
    }
    const n = run1('normal', 28)
    expect(prizesOf(n, crownOf(n)).findIndex((v) => v > 0)).toBe(3) // limit 14
    const h = run1('hard', 28)
    expect(prizesOf(h, crownOf(h)).findIndex((v) => v > 0)).toBe(4) // spends £20
    const e = run1('hard', 5)
    expect(prizesOf(e, crownOf(e)).findIndex((v) => v > 0)).toBe(1) // £4 (highest affordable)
    const n2 = run1('normal', 3)
    expect(prizesOf(n2, crownOf(n2)).every((v) => v === 0)).toBe(true) // no card in Final Scoring: no £2 retirement
    const h2 = run1('hard', 2)
    expect(prizesOf(h2, crownOf(h2))[0]).toBe(1) // spends as much as possible
  })
})

describe('London Season: prestige cards (p2)', () => {
  const display = (s: GameState, ids: string[]) => {
    s.londonDisplay = [...ids]
  }
  it('picks the card in the shaded slot of the faceup AI card, else the next to the right, wrapping to the leftmost', () => {
    for (const shade of [0, 1, 2]) {
      const s = crownGame()
      setCard(s, cardWithShade(shade))
      const ids = ['ent_foundry', 'ent_stock_broker', 'ent_shipbuilders']
      const t = londonRetire(s, 20, 1, (x) => display(x, ids))
      const got = ids.find((id) => t.enterprises[id]!.owner === crownOf(t))
      expect(got, `shade ${shade}`).toBe(ids[shade])
    }
  })
  it('the display slot is fixed at the start of the phase: a missing card means the next one to the right', () => {
    const s = crownGame()
    setCard(s, cardWithShade(1))
    const ids = ['ent_foundry', 'ent_stock_broker', 'ent_shipbuilders']
    // the middle card was taken before the Crown chooses (e.g. by a human with higher priority): the Crown takes the right-hand one
    const crown = crownOf(s)
    const t = at(s, 'london', 'prestige', { order: [crown], idx: 1, spent: { [crown]: 4 }, retired: { [crown]: 1 }, prestigeOrder: [crown], prestigeIdx: 0, slots: ids }, (x) => {
      display(x, ['ent_foundry', 'ent_shipbuilders'])
    })
    expect(t.enterprises['ent_shipbuilders']!.owner).toBe(crown)
    const u = crownGame()
    setCard(u, cardWithShade(2))
    const c2 = crownOf(u)
    const v = at(u, 'london', 'prestige', { order: [c2], idx: 1, spent: { [c2]: 4 }, retired: { [c2]: 1 }, prestigeOrder: [c2], prestigeIdx: 0, slots: ids }, (x) => {
      display(x, ['ent_foundry', 'ent_stock_broker'])
    })
    expect(v.enterprises['ent_foundry']!.owner).toBe(c2) // slot 2 gone: wraps to the leftmost
  })
  it('a spouse is taken for VP / discount but its text effects are ignored; blackmail stays facedown; no scandal offer', () => {
    const s = crownGame()
    setCard(s, cardWithShade(0))
    const crown = crownOf(s)
    const vp0 = s.players[crown]!.vp
    const t = londonRetire(s, 20, 1, (x) => (x.londonDisplay = ['spouse_lady_glencora', 'bm_scandal_in_india', 'ent_foundry']))
    expect(t.players[crown]!.spouses).toContain('spouse_lady_glencora')
    expect(t.players[crown]!.opportunityRemoved).toBeFalsy() // Glencora's text (remove the marker) is ignored
    expect(t.players[crown]!.vp).toBeGreaterThan(vp0)
    const u = crownGame()
    setCard(u, cardWithShade(1))
    const c2 = crownOf(u)
    const v = londonRetire(u, 20, 1, (x) => (x.londonDisplay = ['ent_foundry', 'bm_scandal_in_india', 'spouse_esther_summerson']))
    expect(v.players[c2]!.blackmail).toEqual([{ id: 'bm_scandal_in_india', faceUp: false }])
    expect(v.pending === null || v.pending.kind !== 'cards_scandal_take').toBe(true)
    // Esther (cannot hold blackmail) and Sedley/Thorpe/Violet restrictions do not bind the Crown
    const w = crownGame()
    setCard(w, cardWithShade(0))
    const c3 = crownOf(w)
    const x = londonRetire(w, 20, 1, (y) => {
      y.londonDisplay = ['spouse_joseph_sedley', 'ent_foundry', 'ent_stock_broker']
      y.players[c3]!.spouses.push('spouse_esther_summerson')
      y.players[c3]!.blackmail.push({ id: 'bm_company_fraud', faceUp: false })
    })
    expect(x.players[c3]!.blackmail).toHaveLength(1)
    expect(x.players[c3]!.spouses).toContain('spouse_joseph_sedley')
    expect(checkInvariants(x)).toEqual([])
  })
  it('Lord Highgate / Esther style restrictions never limit the Crown: allowedPrizes ignores spouse text', () => {
    const s = londonRetire(crownGame(), 8, 1, (x) => {
      x.londonDisplay = []
      x.players[crownOf(x)]!.spouses.push('spouse_lord_highgate') // would forbid prizes below 8 VP for a human
    })
    expect(prizesOf(s, crownOf(s)).findIndex((n) => n > 0)).toBe(1) // limit 4: the £4 prize despite Highgate
  })
})

describe('London Season: favors (p2)', () => {
  const pendingWindow = (s: GameState) => s.pending!.kind === 'crown_favor'
  const startLondon = (s: GameState, cash: number): GameState =>
    at(s, 'london', 'start', {}, (x) => {
      x.players[crownOf(x)]!.cash = cash
    })
  it('-2: take £1 at the start of the phase (before retirements); needs 2 cubes and £1 in the Crown treasury', () => {
    const s = startLondon(crownGame(), 7)
    expect(pendingWindow(s)).toBe(true)
    const offers = legalActions(s).map((a) => a.favor)
    expect(offers).toContain('london_take_1_start')
    expect(offers).not.toContain('london_take_1_retired')
    const t = apply(s, { type: 'crown_favor', player: 0, favor: 'london_take_1_start' }).state
    expect(cubesOf(t, 0)).toBe(4)
    expect(crownCubes(t)).toBe(8)
    expect(t.players[crownOf(t)]!.cash).toBe(6)
    expect(totalCubes(t)).toBe(12)
    const poor = startLondon(crownGame(), 0)
    expect(poor.pending === null || poor.pending.kind !== 'crown_favor' || !legalActions(poor).some((a) => a.favor === 'london_take_1_start')).toBe(true)
    // cannot be paid with too few cubes
    const broke = crownGame()
    broke.crown!.cubes.humans[0] = 1
    broke.crown!.cubes.crown = 11
    const u = startLondon(broke, 7)
    expect(u.pending === null || !legalActions(u).some((a) => a.favor === 'london_take_1_start')).toBe(true)
  })
  it('-1: take £1 once the Crown has completed its retirements', () => {
    const s = crownGame()
    s.pensioners = []
    const t = at(s, 'london', 'retire', { order: [crownOf(s)], idx: 0, spent: {}, retired: {}, prestigeOrder: [], prestigeIdx: 0 }, (x) => {
      x.players[crownOf(x)]!.cash = 9
    })
    expect(pendingWindow(t)).toBe(true)
    expect(legalActions(t).map((a) => a.favor)).toContain('london_take_1_retired')
    const u = apply(t, { type: 'crown_favor', player: 0, favor: 'london_take_1_retired' }).state
    expect(cubesOf(u, 0)).toBe(5)
    expect(u.players[0]!.cash).toBe(t.players[0]!.cash + 1)
  })
  it('-5 enterprise prestige card and -4 blackmail card from the Crown', () => {
    const s = crownGame()
    const crown = crownOf(s)
    s.enterprises['ent_foundry']!.owner = crown
    s.londonDisplay = s.londonDisplay.filter((x) => x !== 'ent_foundry')
    s.players[crown]!.blackmail.push({ id: 'bm_company_fraud', faceUp: false })
    s.londonDisplay = s.londonDisplay.filter((x) => x !== 'bm_company_fraud')
    s.crown!.cubes.humans[0] = 10
    s.crown!.cubes.crown = 2
    const t = startLondon(s, 7)
    const offers = legalActions(t).filter((a) => a.type === 'crown_favor')
    expect(offers.map((a) => a.favor)).toEqual(expect.arrayContaining(['london_take_enterprise', 'london_take_blackmail']))
    const vp = t.players[0]!.vp
    const u = apply(t, offers.find((a) => a.favor === 'london_take_enterprise')!).state
    expect(u.enterprises['ent_foundry']!.owner).toBe(0)
    expect(cubesOf(u, 0)).toBe(5)
    expect(u.players[0]!.vp).toBeGreaterThanOrEqual(vp)
    const v = apply(u, legalActions(u).find((a) => a.favor === 'london_take_blackmail')!).state
    expect(v.players[crown]!.blackmail).toHaveLength(0)
    expect(v.players[0]!.blackmail.map((b) => b.id)).toContain('bm_company_fraud')
    expect(cubesOf(v, 0)).toBe(1)
    expect(totalCubes(v)).toBe(12)
  })
})

// ───────────────────────────── Family ─────────────────────────────
/** The Crown's family turn (alone in the order), everything staffed (no vacancies), ample cash unless stated. */
function crownFamily(s: GameState, mutate: (s: GameState) => void = () => {}): { s: GameState; acts: string[] } {
  const crown = crownOf(s)
  const before = s.log.length
  const t = settle(
    at(s, 'family', 'turn', { order: [crown], idx: 0, stage: 'main', chosen: null, bonusUsed: {} }, (x) => {
      for (const o of Object.keys(x.offices) as (keyof typeof x.offices)[]) if (x.offices[o].inPlay && x.offices[o].holder === null) x.offices[o].holder = 0
      x.players[crown]!.cash = 40
      x.stock = [null, null, null, null, null]
      mutate(x)
    }),
  )
  void before
  // the Crown's family actions, in order (execute() logs these; the free enlistment logs 'Crown enlists a free writer')
  const acts = logText(t, before).filter((l) => /seeks a share|buys shipyard|buys a luxury|buys a workshop|enlists|free writer/.test(l))
  return { s: t, acts }
}
/** Presidencies of the writers the Crown enlisted, in order (from the log: the hiring phase that follows may promote them). */
const writerPresidencies = (acts: string[]): string[] =>
  acts.flatMap((l) => {
    const m = /enlists (?:1 )?writer\(s\): (\w+)|free writer in (\w+)/.exec(l)
    return m ? [m[1] ?? m[2]!] : []
  })
const kinds = (acts: string[]): string[] =>
  acts.map((l) => (l.includes('seeks a share') ? 'share' : l.includes('shipyard') ? 'yard' : l.includes('luxury') ? 'lux' : l.includes('workshop') ? 'work' : l.includes('officer') ? 'off' : l.includes('free writer') ? 'free' : 'writer'))

describe('Family: the action chart per climate (p2)', () => {
  const expectFirst: Record<number, string[]> = {
    0: ['share', 'yard'], // bull
    1: ['share', 'writer'], // stag
    2: ['yard', 'off'], // lion
    3: ['off', 'lux'], // bear
    4: ['work', 'lux'], // peacock
  }
  for (const [climate, expected] of Object.entries(expectFirst)) {
    it(`climate ${climate}: two actions left to right`, () => {
      const r = crownFamily(crownGame(), (x) => setClimate(x, Number(climate)))
      expect(kinds(r.acts)).toEqual(expected)
    })
  }
  it('skips any action that is not viable or cannot be afforded and continues to the right', () => {
    // bull: seek shares, shipyard, writer, writer, officer. With £0: share/yard skipped -> two writers
    expect(kinds(crownFamily(crownGame(), (x) => { setClimate(x, 0); x.players[crownOf(x)]!.cash = 0 }).acts)).toEqual(['writer', 'writer'])
    // £2: the cheapest share costs £2 and takes everything: then the shipyard cannot be paid -> writer
    expect(kinds(crownFamily(crownGame(), (x) => { setClimate(x, 0); x.players[crownOf(x)]!.cash = 3 }).acts)).toEqual(['share', 'writer'])
    // lion with £1: no shipyard (£2) -> officer, then writer
    expect(kinds(crownFamily(crownGame(), (x) => { setClimate(x, 2); x.players[crownOf(x)]!.cash = 1 }).acts)).toEqual(['off', 'writer'])
    // peacock with £3: no workshop (£5), no luxury (£4) -> officer, officer
    expect(kinds(crownFamily(crownGame(), (x) => { setClimate(x, 4); x.players[crownOf(x)]!.cash = 3 }).acts)).toEqual(['off', 'off'])
    // no workshops left in supply: skipped
    expect(kinds(crownFamily(crownGame(), (x) => { setClimate(x, 4); x.workshopSupply = [] }).acts)).toEqual(['lux', 'off'])
  })
  it('[2P] the Crown takes one family action each turn', () => {
    const r = crownFamily(crownGame({ players: 3 }), (x) => setClimate(x, 3))
    expect(kinds(r.acts)).toEqual(['off'])
    const solo = crownFamily(crownGame(), (x) => setClimate(x, 3))
    expect(kinds(solo.acts)).toHaveLength(2)
  })
  it('extra action: the most recently passed extra action is taken as an extra action (up to 3 chart actions), else attempted after the chart', () => {
    // peacock: workshop, luxury, officer, officer, writer; extra = workshop: the first chart workshop IS the extra, so luxury and officer follow
    const a = crownFamily(crownGame(), (x) => { setClimate(x, 4); x.company.passedLaws = ['law_calico_acts'] })
    expect(kinds(a.acts)).toEqual(['work', 'lux', 'off'])
    // bull with the same law: chart (share, yard) then the extra workshop afterwards
    const b = crownFamily(crownGame(), (x) => { setClimate(x, 0); x.company.passedLaws = ['law_calico_acts'] })
    expect(kinds(b.acts)).toEqual(['share', 'yard', 'work'])
    // extra officer under bear: the first chart officer is the extra, then luxury and workshop
    const c = crownFamily(crownGame(), (x) => { setClimate(x, 3); x.company.passedLaws = ['law_army_spending'] })
    expect(kinds(c.acts)).toEqual(['off', 'lux', 'work'])
    // only the MOST RECENT extra action counts
    const d = crownFamily(crownGame(), (x) => { setClimate(x, 0); x.company.passedLaws = ['law_calico_acts', 'law_window_tax_repeal'] })
    expect(kinds(d.acts)).toEqual(['share', 'yard', 'lux'])
    // an extra action that cannot be taken is simply not taken
    const e = crownFamily(crownGame(), (x) => { setClimate(x, 0); x.company.passedLaws = ['law_calico_acts']; x.workshopSupply = [] })
    expect(kinds(e.acts)).toEqual(['share', 'yard'])
  })
  it('Tenure Limits: the extra single writer only after the chart and only when no chart action was Enlist Writer', () => {
    const a = crownFamily(crownGame(), (x) => { setClimate(x, 4); x.company.passedLaws = ['law_tenure_limits'] })
    expect(kinds(a.acts)).toEqual(['work', 'lux', 'writer'])
    const b = crownFamily(crownGame(), (x) => { setClimate(x, 1); x.company.passedLaws = ['law_tenure_limits'] })
    expect(kinds(b.acts)).toEqual(['share', 'writer']) // the chart already enlisted a writer: no extra
  })
  it('Seek Shares: the cheapest space (prices 2/3/3/4/5), the rightmost of equally cheap ones', () => {
    const priceAfter = (occupied: number[]): number => {
      const r = crownFamily(crownGame(), (x) => {
        setClimate(x, 0)
        x.stock = [null, null, null, null, null]
        for (const i of occupied) x.stock[i] = 0
      })
      return Number(/space £(\d)/.exec(r.acts[0]!)![1])
    }
    expect(STOCK_PRICES).toEqual([2, 3, 3, 4, 5])
    expect([[], [0], [0, 2], [0, 1, 2], [0, 1, 2, 3]].map(priceAfter)).toEqual([2, 3, 3, 4, 5])
    // the tie-break itself (which of the two £3 spaces): the policy picks the rightmost
    const s = crownGame()
    const g = new Game(s)
    const opts = [1, 2].map((slot) => ({ type: 'family_action', player: crownOf(s), action: 'seek_share', slot }))
    expect(pickSeekShare(g, crownOf(s), opts)).toBe(1) // slot 2
    expect(pickSeekShare(g, crownOf(s), [...opts].reverse())).toBe(0) // still slot 2
    expect(pickSeekShare(g, crownOf(s), [{ type: 'family_action', player: 1, action: 'seek_share', slot: 3 }, ...opts])).toBe(2)
  })
})

describe('Family: Enlist Writer priorities and free writer enlistment (p2)', () => {
  const officeKeys = (pr: string) => `president_${pr}` as OfficeKey
  /** writers of `who` per Presidency */
  const writersOf = (s: GameState, who: PlayerId): Record<Presidency, number> => ({
    bombay: s.writers.bombay.filter((w) => w === who).length,
    madras: s.writers.madras.filter((w) => w === who).length,
    bengal: s.writers.bengal.filter((w) => w === who).length,
  })
  const base = (x: GameState) => {
    setClimate(x, 3)
    x.company.passedLaws = []
    x.writers = { bombay: [], madras: [], bengal: [] }
    for (const o of Object.keys(x.orders)) x.orders[o]!.writer = null
  }
  it('1. a vacant Presidency with no Crown writer', () => {
    const r = crownFamily(crownGame(), (x) => {
      base(x)
      setClimate(x, 3) // bear: officer, luxury - no writer; use the free enlistment below instead
    })
    expect(kinds(r.acts)).toEqual(['off', 'lux'])
    // stag: [share, writer, yard, writer, officer]: first writer, then 'writer' again as the second chart writer? (2 actions only: share, writer)
    const s2 = crownGame()
    const crown = crownOf(s2)
    const r2 = crownFamily(s2, (x) => {
      base(x)
      setClimate(x, 1)
      x.offices.president_madras.holder = null // vacant Presidency (3 vacancies only: no free enlistment)
      x.offices.president_bengal.holder = crown
      x.offices.president_bombay.holder = 0
    })
    expect(writerPresidencies(r2.acts)).toEqual(['madras'])
  })
  it('2. Crown Presidencies with the fewest Crown writers; 3. any Presidency with the fewest; 4. AI card Presidency priority', () => {
    const s = crownGame()
    const crown = crownOf(s)
    // Crown holds Bombay and Bengal; Bombay already has 2 Crown writers: -> Bengal (fewest among Crown Presidencies), even though Madras has none
    const r = crownFamily(s, (x) => {
      base(x)
      setClimate(x, 1)
      x.offices.president_bombay.holder = crown
      x.offices.president_bengal.holder = crown
      x.offices.president_madras.holder = 0
      x.writers.bombay = [crown, crown]
      x.writers.bengal = [crown]
      x.writers.madras = []
    })
    expect(writerPresidencies(r.acts)).toEqual(['bengal'])
    // no Crown Presidency: the Presidency with the fewest Crown writers overall (Madras 0)
    const t = crownFamily(crownGame(), (x) => {
      base(x)
      setClimate(x, 1)
      for (const pr of ['bombay', 'madras', 'bengal']) x.offices[officeKeys(pr)].holder = 0
      x.writers.bombay = [crownOf(x), crownOf(x)]
      x.writers.bengal = [crownOf(x)]
    })
    expect(writerPresidencies(t.acts)).toEqual(['madras'])
    // all equal: the AI card's Presidency priority decides
    const u = crownGame()
    const prio = (() => {
      const x = clone(u)
      return x
    })()
    void prio
    const v = crownFamily(u, (x) => {
      base(x)
      setClimate(x, 1)
      for (const pr of ['bombay', 'madras', 'bengal']) x.offices[officeKeys(pr)].holder = 0
    })
    expect(writerPresidencies(v.acts)).toEqual([presidencyPriority(clone(u))[0]]) // all equal: the first Presidency of the AI card's priority
  })
  it('free action: with 4+ vacant offices the Crown first enlists a writer for free, then another in a vacant Presidency without a Crown writer', () => {
    const s = crownGame()
    const crown = crownOf(s)
    const r = crownFamily(s, (x) => {
      base(x)
      setClimate(x, 3) // bear: officer, luxury (no writers in the chart)
      x.offices.president_madras.holder = null
      x.offices.president_bombay.holder = null
      x.offices.manager_of_shipping.holder = null
      x.offices.director_of_trade.holder = null
    })
    expect(kinds(r.acts).slice(0, 2)).toEqual(['free', 'free'])
    expect(writerPresidencies(r.acts).slice(0, 2).sort()).toEqual(['bombay', 'madras']) // both vacant Presidencies got a free writer (never Bengal)
    // with fewer than 4 vacant offices: no free writer
    const r2 = crownFamily(crownGame(), (x) => {
      base(x)
      setClimate(x, 3)
      x.offices.president_madras.holder = null
    })
    expect(kinds(r2.acts)).toEqual(['off', 'lux'])
  })
  it('the free action still counts when no Presidency is vacant: one free writer by the priorities', () => {
    const s = crownGame()
    const crown = crownOf(s)
    const r = crownFamily(s, (x) => {
      base(x)
      setClimate(x, 3)
      // 4 vacant non-presidential offices
      x.offices.manager_of_shipping.holder = null
      x.offices.military_affairs.holder = null
      x.offices.director_of_trade.holder = null
      x.offices.chairman.holder = null
      for (const pr of ['bombay', 'madras', 'bengal']) x.offices[officeKeys(pr)].holder = 0
      x.offices.president_bengal.holder = crown
    })
    expect(kinds(r.acts)[0]).toBe('free')
    expect(writerPresidencies(r.acts)[0]).toBe('bengal') // the Crown's own Presidency with the fewest Crown writers
    expect(kinds(r.acts).filter((k) => k === 'free')).toHaveLength(1)
  })
})

// ───────────────────────────── Firms ─────────────────────────────
import { firmOf } from '../src/phases/firms_core.js'
const mkFirm = (manager: PlayerId, shares: PlayerId[], valueIndex = 2) => ({ manager, shares, valueIndex, london: 5, india: 0, dividend: null, strategy: null, tradeInitiative: null })
/** pass for every human decision of the Firm Investments step and every favor window, until something else is pending. */
function drainFirms(s: GameState, only: 'favors' | 'all' = 'all'): GameState {
  for (let i = 0; i < 40; i++) {
    s = settle(s)
    if (only === 'all' && s.pending?.kind === 'firms_action' && s.crown!.humans.includes(s.pending.player!)) s = apply(s, { type: 'pass', player: s.pending.player! }).state
    else break
  }
  return s
}
function firmsEnd(s: GameState, mutate: (s: GameState) => void = () => {}): GameState {
  const n = s.players.length
  return at(s, 'firms', 'invest', { order: Array.from({ length: n }, (_, i) => i), idx: 0, passes: n, actions: 0, cap: 20 }, (x) => {
    x.company.deregulated = true
    x.company.standing = 5
    x.company.debt = 2
    x.immatureShares = []
    // the Crown holds the majority of the Company shares (4 of 6)
    x.court = [crownOf(x), crownOf(x), crownOf(x), crownOf(x), 0, 0]
    x.chairmanShare = false
    x.chairman = null
    for (const p of x.players) p.firm = null
    x.players[0]!.firm = mkFirm(0, [0, 0])
    mutate(x)
  })
}
const crownShares = (s: GameState): number => s.court.filter((x) => x === crownOf(s)).length
const crownInFirm = (s: GameState, m: PlayerId): number => firmOf(s, m)!.shares.filter((x) => x === crownOf(s)).length

describe('Firms: investing in a firm (p3)', () => {
  it('bull / stag: the Crown does not invest on its own; for 2 cubes it invests in your firm for one investment (with a Company share)', () => {
    for (const climate of [0, 1]) {
      const s = crownGame()
      setClimate(s, climate)
      const t = firmsEnd(s)
      expect(t.pending!.kind).toBe('crown_favor')
      expect(legalActions(t).map((a) => a.favor)).toContain('crown_invest_your_firm')
      const u = settle(t)
      expect(crownInFirm(u, 0)).toBe(0)
      expect(crownShares(u)).toBe(4)
      // buy the favor
      const v = apply(t, { type: 'crown_favor', player: 0, favor: 'crown_invest_your_firm' }).state
      expect(cubesOf(v, 0)).toBe(4)
      const w = drainFirms(v)
      expect(crownInFirm(w, 0)).toBe(1)
      expect(crownShares(w)).toBe(3) // invested with a Company share
      expect(firmOf(w, 0)!.london).toBe(10)
      expect(firmOf(w, 0)!.shares).toHaveLength(3)
      expect(checkInvariants(w)).toEqual([])
    }
  })
  it('lion / bear / peacock: it seeks one investment in a firm; the soloist can deny it for X cubes (X = value of the firm)', () => {
    for (const climate of [2, 3, 4]) {
      const s = crownGame()
      setClimate(s, climate)
      const t = firmsEnd(s)
      expect(t.pending!.kind).toBe('crown_favor')
      const deny = legalActions(t).filter((a) => a.favor === 'crown_deny_investment')
      expect(deny).toHaveLength(1)
      // value space 3 (valueIndex 2): 3 cubes
      const v = apply(t, deny[0]!).state
      expect(cubesOf(v, 0)).toBe(3)
      const w = drainFirms(v)
      expect(crownInFirm(w, 0)).toBe(0)
      expect(crownShares(w)).toBe(4)
      // not denied: invests (once)
      const u = drainFirms(t)
      expect(crownInFirm(u, 0)).toBe(1)
      expect(crownShares(u)).toBe(3)
      expect(firmOf(u, 0)!.london).toBe(10)
      expect(u.step).toBe('strategy') // the Crown invested once, then the step ended when everybody passed again
    }
  })
  it('only once all players have finished investing; each human acts first', () => {
    const s = crownGame()
    setClimate(s, 2)
    const t = at(s, 'firms', 'invest', { order: [0, 1], idx: 0, passes: 0, actions: 0, cap: 20 }, (x) => {
      x.company.deregulated = true
      x.company.standing = 5
      x.company.debt = 2
      x.immatureShares = []
      x.court = [1, 1, 1, 1, 0, 0]
      x.chairmanShare = false
      x.players[0]!.firm = mkFirm(0, [0, 0])
    })
    expect(t.pending!.kind).toBe('firms_action')
    expect(t.pending!.player).toBe(0)
    expect(crownInFirm(t, 0)).toBe(0)
    const u = apply(t, { type: 'pass', player: 0 }).state
    expect(u.pending!.kind).toBe('crown_favor') // the Crown's turn came only after the human passed
  })
  it('needs the majority of Company shares (strictly more than half)', () => {
    const s = crownGame()
    setClimate(s, 2)
    const t = drainFirms(firmsEnd(s, (x) => (x.court = [crownOf(x), crownOf(x), crownOf(x), 0, 0, 0])))
    expect(crownInFirm(t, 0)).toBe(0)
    expect(t.step).toBe('strategy')
    const u = drainFirms(firmsEnd(crownGame(), (x) => { setClimate(x, 2); x.court = [crownOf(x), crownOf(x), crownOf(x), crownOf(x), 0, 0, 0] }))
    expect(crownInFirm(u, 0)).toBe(1) // 4 of 7
  })
  it('never invests if it would give the Crown the majority of the firm', () => {
    const run2 = (shares: PlayerId[]) => {
      const s = crownGame()
      setClimate(s, 2)
      return drainFirms(firmsEnd(s, (x) => (x.players[0]!.firm = mkFirm(0, shares.map((v) => (v < 0 ? crownOf(x) : v))))))
    }
    expect(crownInFirm(run2([-1, -1, 0]), 0)).toBe(2) // 2 of 3 -> 3 of 4: majority: no
    expect(crownInFirm(run2([-1, 0, 0]), 0)).toBe(2) // 1 of 3 -> 2 of 4: equal, not a majority: invests
    expect(crownInFirm(run2([-1, -1, -1, 0, 0]), 0)).toBe(3) // 3 of 5 -> 4 of 6 majority: no
    expect(crownInFirm(run2([-1, -1, 0, 0, 0]), 0)).toBe(3) // 2 of 5 -> 3 of 6: not a majority: invests
    const full = run2([-1, -1, -1, -1, -1, 0, 0, 0, 0, 0])
    expect([crownInFirm(full, 0), firmOf(full, 0)!.shares.length, firmOf(full, 0)!.london]).toEqual([5, 10, 10]) // a full firm: 5 of 10 stays (no new share): the investment is made
    const major = run2([-1, -1, -1, -1, -1, -1, 0, 0, 0, 0])
    expect([crownInFirm(major, 0), firmOf(major, 0)!.london]).toEqual([6, 5]) // 6 of 10: already a majority: no investment
  })
  it('weak Company shares cannot be used: it invests with a workshop instead (and not at all without one)', () => {
    const s = crownGame()
    setClimate(s, 2)
    const crown = crownOf(s)
    const mk = (workshop: boolean) =>
      drainFirms(
        firmsEnd(crownGame(), (x) => {
          setClimate(x, 2)
          x.company.standing = 2 // lined: weak
          for (const e of Object.values(x.enterprises)) if (e.kind === 'workshop') e.owner = workshop ? crown : null
        }),
      )
    const a = mk(true)
    expect(crownInFirm(a, 0)).toBe(1)
    expect(crownShares(a)).toBe(4) // no Company share spent
    expect(Object.values(a.enterprises).filter((e) => e.kind === 'workshop' && e.owner === crown && e.invested)).toHaveLength(1)
    expect(crownInFirm(mk(false), 0)).toBe(0)
  })
  it('two-player: the Button holder chooses the firm (free choice) and passes the Button after each investment', () => {
    const s = crownGame({ players: 3 })
    setClimate(s, 3)
    const t = firmsEnd(s, (x) => {
      x.court = [2, 2, 2, 2, 0, 1]
      x.players[0]!.firm = mkFirm(0, [0, 0])
      x.players[1]!.firm = mkFirm(1, [1, 1])
    })
    const w = t.pending!.kind === 'crown_favor' ? settle(t) : t
    expect(w.pending!.kind).toBe('crown_choose')
    const lead = w.pending!.player!
    expect(lead).toBe(w.crown!.button)
    const idx = (w.pending!.data as { candidates: Action[] }).candidates.findIndex((a) => Number(a.firm) === 1)
    const x = apply(w, { type: 'crown_choose', player: lead, index: idx }).state
    expect(x.crown!.button).not.toBe(lead)
    expect(crownInFirm(drainFirms(x), 1)).toBe(1)
    expect(crownInFirm(drainFirms(x), 0)).toBe(0)
  })
})

describe('Firms: consent, private firms, acquiring ships (p3)', () => {
  it('-3 mandatory: forming a private firm pays 3 promise cubes (as many as you have if fewer); the Crown never forms one', () => {
    for (const [cubes, left] of [[6, 3], [2, 0], [3, 0]] as const) {
      const s = crownGame()
      s.crown!.cubes.humans[0] = cubes
      s.crown!.cubes.crown = 12 - cubes
      const t = at(s, 'firms', 'invest', { order: [0, 1], idx: 0, passes: 0, actions: 0, cap: 20 }, (x) => {
        x.company.deregulated = true
        x.company.standing = 5
        x.company.debt = 2
        x.immatureShares = []
        x.court = [0, 0]
        x.chairmanShare = false
        x.players[0]!.cash = 10
      })
      expect(t.pending!.kind).toBe('firms_action')
      const forms = legalActions(t).filter((a) => a.type === 'form_firm')
      expect(forms.length).toBeGreaterThan(0)
      const u = apply(t, forms[0]!).state
      expect(u.players[0]!.firm).not.toBeNull()
      expect(cubesOf(u, 0)).toBe(left)
      expect(totalCubes(u)).toBe(12)
    }
    // the Crown is never offered / never forms a firm anywhere in a long game
    const g = crownGame({ scenario: '1758' })
    expect(g.players[crownOf(g)]!.firm).toBeNull()
  })
  it('the Crown always consents to dissolution and merging', () => {
    const s = crownGame()
    const crown = crownOf(s)
    const t = at(s, 'firms', 'invest', { order: [0, 1], idx: 0, passes: 0, actions: 0, cap: 20 }, (x) => {
      x.company.deregulated = true
      x.players[0]!.firm = mkFirm(0, [0, crown, crown])
    })
    expect(t.pending!.kind).toBe('firms_action')
    const u = apply(t, { type: 'dissolve', player: 0, firm: 0 }).state
    expect(u.players[0]!.firm).toBeNull() // dissolved: the Crown (a shareholder) consented
    // merge two firms: needs the consent of every shareholder: the Crown holds a share in each (two-player: second human manager)
    const s2 = crownGame({ players: 3 })
    const c2 = crownOf(s2)
    const t2 = at(s2, 'firms', 'invest', { order: [0, 1, 2], idx: 0, passes: 0, actions: 0, cap: 20 }, (x) => {
      x.company.deregulated = true
      x.players[0]!.firm = mkFirm(0, [0, c2])
      x.players[1]!.firm = mkFirm(1, [1, c2])
    })
    const merge = legalActions(t2).find((a) => a.type === 'merge' && a.player === 0)!
    let v = apply(t2, merge).state
    // player 1 (a shareholder and manager of the other firm) is asked too; the Crown is asked as well and consents
    while (v.pending && v.pending.kind === 'firms_consent') v = apply(v, { type: 'consent', player: v.pending.player! }).state
    expect(v.players[0]!.firm ?? v.players[1]!.firm).not.toBeNull()
    expect([v.players[0]!.firm, v.players[1]!.firm].filter((f) => f !== null)).toHaveLength(1)
  })
  it('-2 each: consent to fit a Crown ship; consent to buy back a Crown-owned ship (otherwise refused)', () => {
    const mk = () => {
      const s = crownGame()
      const crown = crownOf(s)
      const yardId = Object.values(s.enterprises).find((e) => e.kind === 'shipyard' && s.ships[e.ship!]!.location === 'yard')!.id
      const t = at(s, 'firms', 'invest', { order: [0, 1], idx: 0, passes: 0, actions: 0, cap: 20 }, (x) => {
        x.company.deregulated = true
        x.players[0]!.firm = { ...mkFirm(0, [0]), london: 6 }
        x.enterprises[yardId]!.owner = crown
      })
      return { t, yardId, crown }
    }
    // fit a Crown ship
    const { t, yardId } = mk()
    const q = apply(t, { type: 'fit_ship', player: 0, yard: yardId }).state
    expect(q.pending!.kind).toBe('crown_favor')
    expect(legalActions(q).map((a) => a.favor)).toContain('crown_consent_fit')
    const refused = settle(q)
    expect(s0(refused, yardId)).toBe('yard') // refused: not fitted
    const ok = settle(apply(q, { type: 'crown_favor', player: 0, favor: 'crown_consent_fit' }).state)
    expect(cubesOf(ok, 0)).toBe(4)
    expect(s0(ok, yardId)).toBe('firm:0')
    // buy back a Crown-owned ship from the Company (location 'W')
    const m = mk()
    m.t.ships[m.t.enterprises[m.yardId]!.ship!]!.location = 'W'
    const ship = m.t.enterprises[m.yardId]!.ship!
    const b = apply(m.t, { type: 'buyback', player: 0, ship }).state
    expect(b.pending!.kind).toBe('crown_favor')
    const offers = legalActions(b).map((a) => a.favor)
    expect(offers).toContain('crown_consent_buyback')
    expect(offers).not.toContain('crown_consent_fit')
    expect(m.t.ships[ship]!.location).toBe('W')
    const bad = settle(b)
    expect(bad.ships[ship]!.location).toBe('W')
    const good = settle(apply(b, { type: 'crown_favor', player: 0, favor: 'crown_consent_buyback' }).state)
    expect(good.ships[ship]!.location).toBe('firm:0')
    expect(cubesOf(good, 0)).toBe(4)
  })
  it('[2P] -X: the Crown consents to a hostile takeover by the Button holder (X = Crown shares in the firm); never solo', () => {
    const s = crownGame({ players: 3 })
    const crown = crownOf(s)
    const t = at(s, 'firms', 'invest', { order: [0, 1, 2], idx: 0, passes: 0, actions: 0, cap: 20 }, (x) => {
      x.company.deregulated = true
      x.players[1]!.firm = mkFirm(1, [crown, crown, crown, 0])
      x.crown!.button = 0
      x.pending = null
    })
    expect(t.pending!.player).toBe(0)
    const take = apply(t, { type: 'takeover', player: 0, firm: 1 }).state
    expect(take.pending!.kind).toBe('crown_favor')
    const favor = legalActions(take).find((a) => a.favor === 'crown_consent_takeover')!
    expect(favor).toBeDefined()
    const after = settle(apply(take, favor).state)
    expect(cubesOf(after, 0)).toBe(1) // 4 - 3
    expect(after.players[0]!.firm).not.toBeNull()
    expect(after.players[1]!.firm).toBeNull()
    // without the favor the Crown refuses
    const refused = settle(take)
    expect(refused.players[1]!.firm).not.toBeNull()
    // only the Button holder can ask
    const t2 = at(crownGame({ players: 3 }), 'firms', 'invest', { order: [1, 0, 2], idx: 0, passes: 0, actions: 0, cap: 20 }, (x) => {
      x.company.deregulated = true
      x.players[0]!.firm = mkFirm(0, [2, 2, 2, 1])
      x.crown!.button = 0
    })
    const take2 = apply(t2, { type: 'takeover', player: 1, firm: 0 }).state
    expect(take2.pending === null || !legalActions(take2).some((a) => a.favor === 'crown_consent_takeover')).toBe(true)
  })
})
const s0 = (s: GameState, yardId: string): string => s.ships[s.enterprises[yardId]!.ship!]!.location

// ───────────────────────────── Hiring ─────────────────────────────
import { crownDirection, deckTop } from '../src/crown/index.js'
import { sharesOf } from '../src/mech/basic.js'
type OfficeKey = keyof GameState['offices']
/** Fill every in-play office with `holder` except `vacant`. */
function staff(x: GameState, holder: PlayerId, vacant: OfficeKey[] = []): void {
  for (const o of Object.keys(x.offices) as OfficeKey[]) {
    if (!x.offices[o].inPlay) continue
    x.offices[o].holder = vacant.includes(o) ? null : holder
    x.offices[o].fatigue = 0
  }
  x.chairman = x.offices.chairman.holder
  x.chairmanShare = x.chairman !== null
}
const hired = (s: GameState): string[] => logText(s).filter((l) => / hired: /.test(l))
function hiring(s: GameState, step: string, mutate: (x: GameState) => void): GameState {
  return at(s, 'hiring', step, {}, (x) => {
    x.ext.hiring = { cur: null, skipped: [] }
    mutate(x)
  })
}
/** Find (card, deckTop) so that the AI direction is `dir`. */
function withDirection(s: GameState, dir: 'cw' | 'ccw'): void {
  for (const a of Object.values(AI_CARDS)) for (const b of Object.values(AI_CARDS)) {
    if (a.id === b.id) continue
    const t = clone(s)
    setCard(t, Number(a.id))
    const c = t.crown!
    const j = c.aiDeck.indexOf(Number(b.id))
    if (j < 0) continue
    ;[c.aiDeck[0], c.aiDeck[j]] = [c.aiDeck[j]!, c.aiDeck[0]!]
    if (crownDirection(t) === dir) {
      setCard(s, Number(a.id))
      const k = s.crown!.aiDeck.indexOf(Number(b.id))
      ;[s.crown!.aiDeck[0], s.crown!.aiDeck[k]] = [s.crown!.aiDeck[k]!, s.crown!.aiDeck[0]!]
      return
    }
  }
  throw new Error('no AI card combination gives that direction')
}

describe('Hiring: shares (p3)', () => {
  const start = (climate: number, mutate: (x: GameState) => void = () => {}, crownCubesN = 0): GameState => {
    const s = crownGame()
    s.crown!.cubes.humans[0] = 12 - crownCubesN
    s.crown!.cubes.crown = crownCubesN
    return at(s, 'hiring', 'start', {}, (x) => {
      setClimate(x, climate)
      x.immatureShares = []
      staff(x, 0) // the human is the Chairman (1 share in the Chairman slot)
      x.court = [crownOf(x), crownOf(x), crownOf(x), crownOf(x), 0] // 4 of 6: the Crown has the majority
      mutate(x)
    })
  }
  it('the window opens once the New Company Shares step is complete (at the start of Hiring), not before', () => {
    const s = start(0)
    expect(s.pending!.kind).toBe('crown_favor')
    expect(s.phase).toBe('hiring')
    expect(s.step).toBe('start')
    // not in the Family phase (where the new shares are still being created)
    const f = crownGame()
    const t = at(f, 'family', 'turn', { order: [crownOf(f)], idx: 0, stage: 'main', chosen: null, bonusUsed: {} })
    expect(t.pending?.kind === 'crown_favor' && t.phase === 'family').toBe(false)
  })
  it('+1: give £1 to the Crown if it has a majority of the Company shares', () => {
    const s = start(0, (x) => (x.players[0]!.cash = 5), 6)
    expect(legalActions(s).map((a) => a.favor)).toContain('crown_give_1')
    const cash = s.players[0]!.cash
    const t = apply(s, { type: 'crown_favor', player: 0, favor: 'crown_give_1' }).state
    expect(t.players[0]!.cash).toBe(cash - 1)
    expect(cubesOf(t, 0)).toBe(7)
    const no = start(0, (x) => { x.players[0]!.cash = 5; x.court = [crownOf(x), crownOf(x), 0, 0] }, 6) // 2 of 5
    expect(legalActions(no).map((a) => a.favor)).not.toContain('crown_give_1') // 2 of 4: no majority
  })
  const TAKE = [-6, -4, -4, -3, -3]
  const GIVE = [2, -3, -3, -4, -4]
  for (const climate of [0, 1, 2, 3, 4]) {
    it(`climate ${climate}: take a share costs ${-TAKE[climate]!}; give a share ${GIVE[climate]! > 0 ? 'gains ' + GIVE[climate] : 'costs ' + -GIVE[climate]!}`, () => {
      const s = start(climate)
      const crown = crownOf(s)
      const before = { crown: crownShares(s), me: s.court.filter((x) => x === 0).length }
      const t = apply(s, { type: 'crown_favor', player: 0, favor: 'crown_take_share' }).state
      expect(cubesOf(t, 0)).toBe(12 + TAKE[climate]!)
      expect(crownShares(t)).toBe(before.crown - 1)
      expect(t.court.filter((x) => x === 0).length).toBe(before.me + 1)
      // give a share: gains need cubes in the Crown (it has 0 here): give it some first
      const s2 = start(climate)
      if (GIVE[climate]! > 0) {
        s2.crown!.cubes.humans[0] = 10
        s2.crown!.cubes.crown = 2
      }
      const u = apply(s2, { type: 'crown_favor', player: 0, favor: 'crown_give_share' }).state
      expect(cubesOf(u, 0) - cubesOf(s2, 0)).toBe(GIVE[climate]! > 0 ? 2 : GIVE[climate]!)
      expect(crownShares(u)).toBe(before.crown + 1)
      expect(u.court.filter((x) => x === 0).length).toBe(before.me - 1)
      expect(totalCubes(u)).toBe(12)
      void crown
    })
  }
  it('you cannot take a share you cannot afford or the Crown does not have', () => {
    const s = start(0, (x) => (x.court = [0, 0, 0, 0, 0, crownOf(x)]))
    s.crown!.cubes.humans[0] = 5
    s.crown!.cubes.crown = 7
    expect(legalActions(s).map((a) => a.favor)).not.toContain('crown_take_share') // 6 needed
    const t = start(0, (x) => (x.court = [0, 0]))
    expect(legalActions(t).map((a) => a.favor)).not.toContain('crown_take_share')
  })
})

describe('Hiring: Chairman election (p3)', () => {
  /** vacant Chairman, hiring phase at the vote (humans: seats 0 (and 1 in two-player)). */
  function election(opts: { shares: PlayerId[]; former: PlayerId; players?: number; dereg?: boolean; cubes?: number; climate?: number }): GameState {
    const s = crownGame({ players: opts.players ?? 2 })
    s.crown!.cubes.humans[0] = opts.cubes ?? 6
    s.crown!.cubes.crown = 12 - (opts.cubes ?? 6) - (s.crown!.humans.length > 1 ? s.crown!.cubes.humans[1]! : 0)
    return hiring(s, 'run', (x) => {
      staff(x, 0, ['chairman'])
      x.chairman = null
      x.chairmanShare = false
      x.formerChairman = opts.former
      x.immatureShares = []
      x.court = opts.shares.map((v) => (v < 0 ? crownOf(x) : v))
      x.company.deregulated = !!opts.dereg
      setClimate(x, opts.climate ?? 0)
    })
  }
  const voteRaw = (s: GameState, player: PlayerId, candidate: number | null) => apply(s, { type: 'hiring_vote', player, candidate }).state
  const vote = (s: GameState, player: PlayerId, candidate: number | null) => settle(voteRaw(s, player, candidate))
  it('the Crown elects itself when it has the majority of shares', () => {
    let s = election({ shares: [-1, -1, -1, 0, 0], former: 0 })
    expect(s.pending!.kind).toBe('hiring_vote')
    expect(s.pending!.player).toBe(0)
    s = vote(s, 0, 0) // 2 votes for the human: not enough
    expect(s.chairman).toBe(crownOf(s)) // the Crown (3 of 5) votes for itself
  })
  it('equality: the Crown elects itself only when it is the former Chairman (as the former Chairman it also breaks the deadlock)', () => {
    let s = election({ shares: [-1, -1, 0, 0], former: 1 })
    expect(s.pending!.player).toBe(0) // human first? the former Chairman is the Crown (seat 1): it votes first
    void s
    // Crown is former Chairman: it votes first (for itself); the human votes for themselves; the Crown picks itself in the fallback
    s = settle(election({ shares: [-1, -1, 0, 0], former: 1 }))
    s = vote(s, 0, 0)
    expect(s.chairman).toBe(1)
    // the human is the former Chairman: deadlock -> the HUMAN picks (hiring_fallback), the Crown does not elect itself
    let t = election({ shares: [-1, -1, 0, 0], former: 0 })
    t = vote(t, 0, 0)
    expect(t.pending!.kind).toBe('hiring_fallback')
    expect(t.pending!.player).toBe(0)
    expect(t.chairman).toBeNull()
  })
  it('the Crown without a majority supports nobody (the human with the majority wins)', () => {
    let s = election({ shares: [-1, 0, 0, 0], former: 0 })
    s = vote(s, 0, 0)
    expect(s.chairman).toBe(0)
  })
  it('-3 (-12 under Deregulation): bribe the Crown (majority or equality as former Chairman) to elect you', () => {
    // human votes first (former Chairman) for the Crown?? no: for themselves; at the Crown's vote the window opens
    for (const dereg of [false, true]) {
      const cost = dereg ? 12 : 3
      let s = election({ shares: [-1, -1, -1, 0, 0], former: 0, dereg, cubes: 12 })
      s = voteRaw(s, 0, 0)
      expect(s.pending!.kind).toBe('crown_favor')
      expect(legalActions(s).map((a) => a.favor)).toContain('crown_bribe_chairman')
      const t = apply(s, { type: 'crown_favor', player: 0, favor: 'crown_bribe_chairman' }).state
      expect(cubesOf(t, 0)).toBe(12 - cost)
      const u = settle(t)
      expect(u.chairman).toBe(0) // the Crown voted for the human: 3 + 2 = 5 shares
      expect(totalCubes(u)).toBe(12)
    }
    // with 6 cubes the -12 favor is not affordable under Deregulation
    let s = election({ shares: [-1, -1, -1, 0, 0], former: 0, dereg: true, cubes: 6 })
    s = voteRaw(s, 0, 0)
    expect(s.pending === null || s.pending.kind !== 'crown_favor' || !legalActions(s).some((a) => a.favor === 'crown_bribe_chairman')).toBe(true)
    // equality and the Crown is the former Chairman: bribable (the Crown votes first)
    const e = election({ shares: [-1, -1, 0, 0], former: 1, cubes: 6 })
    expect(e.pending!.kind).toBe('crown_favor')
    expect(legalActions(e).map((a) => a.favor)).toContain('crown_bribe_chairman')
    const f = settle(apply(e, { type: 'crown_favor', player: 0, favor: 'crown_bribe_chairman' }).state)
    expect(f.pending!.kind).toBe('hiring_vote')
    expect(vote(f, 0, 0).chairman).toBe(0)
    // not offered when the Crown has neither
    const n = election({ shares: [-1, 0, 0, 0], former: 0 })
    expect(n.pending!.kind).toBe('hiring_vote')
  })
  it('+3 (+6 under Deregulation): a human with the majority (or equality as former Chairman) who votes for the Crown', () => {
    for (const dereg of [false, true]) {
      let s = election({ shares: [-1, 0, 0, 0], former: 0, dereg, cubes: 3 })
      s.crown!.cubes.crown = 9
      const before = cubesOf(s, 0)
      s = vote(s, 0, crownOf(s))
      expect(cubesOf(s, 0) - before).toBe(dereg ? 6 : 3)
      expect(s.chairman).toBe(crownOf(s)) // 3 + 1 shares for the Crown
      expect(totalCubes(s)).toBe(12)
    }
    // equality and the human is the former Chairman
    let e = election({ shares: [-1, -1, 0, 0], former: 0, cubes: 3 })
    e.crown!.cubes.crown = 9
    e = vote(e, 0, crownOf(e))
    expect(cubesOf(e, 0)).toBe(6)
    // no majority, no cubes
    let n = election({ shares: [-1, -1, -1, 0], former: 0, cubes: 3 })
    n.crown!.cubes.crown = 9
    n = vote(n, 0, crownOf(n))
    expect(cubesOf(n, 0)).toBe(3)
  })
  it('[2P] -X: persuade the Crown (no majority) to support your election (X = Crown shares)', () => {
    // players 0 and 1 hold 2 shares each, the Crown 1 (required 3); the Crown is the former Chairman and votes first
    const s = election({ shares: [-1, 0, 0, 1, 1], former: 2, players: 3, cubes: 4 })
    s.crown!.cubes.humans[1] = 4
    s.crown!.cubes.crown = 4
    expect(s.pending!.kind).toBe('crown_favor')
    const offers = legalActions(s).filter((a) => a.favor === 'crown_persuade_chairman')
    expect(offers.map((a) => a.player).sort()).toEqual([0, 1])
    const t = apply(s, offers.find((a) => a.player === 0)!).state
    expect(cubesOf(t, 0)).toBe(3) // X = 1 Crown share
    let u = settle(t)
    expect(u.pending!.kind).toBe('hiring_vote')
    u = vote(u, u.pending!.player!, 0)
    if (u.pending?.kind === 'hiring_vote') u = vote(u, u.pending.player!, 0)
    expect(u.chairman).toBe(0) // 1 (Crown) + 2 + 2 ... elected with the first player's own votes
    // not offered when the Crown has the majority
    const m = election({ shares: [-1, -1, -1, 0, 1], former: 2, players: 3, cubes: 4 })
    expect(legalActions(m).some((a) => a.favor === 'crown_persuade_chairman')).toBe(false)
  })
  it('former-Chairman fallback: the Crown picks itself with a majority / equality, otherwise the soloist or Button holder chooses', () => {
    // three shares each between a human and the Crown (former): equality -> deadlock -> the Crown picks itself
    let s = settle(election({ shares: [-1, -1, -1, 0, 0, 0], former: 1 }))
    s = vote(s, 0, 0)
    expect(s.chairman).toBe(1)
    // two-player: the Crown (former Chairman) holds the fewest shares, nobody has a majority: free choice by the Button holder
    let t = election({ shares: [-1, 0, 0, 1, 1], former: 2, players: 3, cubes: 4 })
    t = settle(t)
    for (let i = 0; i < 3 && t.pending?.kind === 'hiring_vote'; i++) t = vote(t, t.pending.player!, null)
    expect(t.pending!.kind).toBe('crown_choose')
    expect(t.pending!.player).toBe(t.crown!.button)
  })
})

describe('Hiring: when you are hiring (p3)', () => {
  /** Chairman = human 0 hires the Manager of Shipping from the writers. */
  function hireShipping(mutate: (x: GameState) => void, players = 2): GameState {
    return hiring(crownGame({ players }), 'run', (x) => {
      staff(x, 0, ['manager_of_shipping'])
      x.writers = { bombay: [], madras: [], bengal: [] }
      for (const o of Object.keys(x.orders)) x.orders[o]!.writer = null
      mutate(x)
    })
  }
  it('+1: hire a Crown family member over any non-Crown family member', () => {
    const crown = 1
    const s = hireShipping((x) => (x.writers = { bombay: [0], madras: [crown], bengal: [] }))
    expect(s.pending!.kind).toBe('hiring_pick')
    const opts = legalActions(s)
    const mine = opts.find((a) => (a.candidate as { owner: number }).owner === 0)!
    const theirs = opts.find((a) => (a.candidate as { owner: number }).owner === crown)!
    expect(cubesOf(apply(s, theirs).state, 0)).toBe(7)
    expect(cubesOf(apply(s, mine).state, 0)).toBe(6)
    // only Crown candidates: nothing to prefer
    const only = hireShipping((x) => (x.writers = { bombay: [], madras: [crown], bengal: [] }))
    expect(only.pending === null || only.pending.kind !== 'hiring_pick').toBe(true)
    expect(cubesOf(only, 0)).toBe(6)
  })
  it('-2: consent for nepotism (the Crown refuses to let you hire your own family over its writer unless you pay)', () => {
    const crown = 1
    let s = hireShipping((x) => (x.writers = { bombay: [0], madras: [crown], bengal: [] }))
    const mine = legalActions(s).find((a) => (a.candidate as { owner: number }).owner === 0)!
    s = apply(s, mine).state // nepotism: the Crown must consent
    expect(s.pending!.kind).toBe('crown_favor')
    expect(legalActions(s).map((a) => a.favor)).toContain('crown_consent_nepotism')
    const paid = settle(apply(s, { type: 'crown_favor', player: 0, favor: 'crown_consent_nepotism' }).state)
    expect(cubesOf(paid, 0)).toBe(4)
    expect(hired(paid)[0]).toContain("Player 0's writer")
    const refused = settle(s)
    expect(hired(refused)[0]).toContain("Player 1's writer") // refused: the Crown's own writer is the only one left
    expect(cubesOf(refused, 0)).toBe(6)
  })
})

describe('Hiring: when the Crown is hiring (p3)', () => {
  /** Chairman = the Crown hires the Manager of Shipping from the writers. */
  function crownHires(mutate: (x: GameState) => void, players = 2, vacant: OfficeKey[] = ['manager_of_shipping'], holder?: PlayerId): GameState {
    return hiring(crownGame({ players }), 'run', (x) => {
      staff(x, holder ?? 0, vacant)
      x.offices.chairman.holder = crownOf(x)
      x.chairman = crownOf(x)
      x.chairmanShare = true
      x.writers = { bombay: [], madras: [], bengal: [] }
      for (const o of Object.keys(x.orders)) x.orders[o]!.writer = null
      mutate(x)
    })
  }
  it('always hires its own family if able; ties by the AI card Presidency priority', () => {
    const crown = 1
    const s = crownGame()
    const prio = presidencyPriority(s)
    // a human writer in the best Presidency, Crown writers in the other two: the Crown picks its own, the first of the AI order
    const t = crownHires((x) => {
      x.writers = { bombay: [], madras: [], bengal: [] }
      x.writers[prio[0]] = [0]
      x.writers[prio[1]] = [crown]
      x.writers[prio[2]] = [crown]
    })
    // only consent from the soloist could block: the Crown proposes its own writer: the soloist is asked (nepotism)
    const u = t.pending!.kind === 'hiring_consent' ? apply(t, { type: 'hiring_consent', player: 0, consent: true }).state : t
    const logged = hired(settleAll(u))[0] ?? ''
    expect(logged).toContain(`Player ${crown}'s writer (${prio[1]})`)
  })
  it('candidate priority: writers, then officers, then Governors', () => {
    const crown = 1
    // Military Affairs: Commanders / officers are all "officers"; Governor General / DoT pool = officeholders
    const s = crownHires(
      (x) => {
        x.armies.bombay.commander = 0
        x.armies.madras.commander = crown
        x.armies.bengal.commander = null
      },
      2,
      ['military_affairs'],
    )
    const u = s.pending?.kind === 'hiring_consent' ? apply(s, { type: 'hiring_consent', player: 0, consent: true }).state : s
    expect(hired(settleAll(u))[0]).toContain("Player 1's Commander (madras)")
  })
  it('Director of Trade: the first eligible officeholder along the ribbon from the Chairman, in the direction of the AI card (own family first)', () => {
    const crown = 1
    const run = (dir: 'cw' | 'ccw', crownHolds: OfficeKey[]) => {
      const s = crownGame()
      withDirection(s, dir)
      const t = crownHires(
        (x) => {
          // the Crown holds some offices, the human the rest
          for (const o of crownHolds) x.offices[o].holder = crown
        },
        2,
        ['director_of_trade'],
      )
      void t
      return hired(settleAll(t.pending?.kind === 'hiring_consent' ? apply(t, { type: 'hiring_consent', player: 0, consent: true }).state : t))[0] ?? ''
    }
    // ribbon: chairman, director, shipping, military, bombay, madras, bengal, china. The pool excludes the Chairman and Governors.
    // clockwise: the first Crown office after the Chairman is Military Affairs; counter-clockwise: from Chairman backwards: bengal / madras / bombay come first
    void run
    const cw = crownGame()
    withDirection(cw, 'cw')
    expect(crownDirection(cw)).toBe('cw')
    const a = hiring(cw, 'run', (x) => {
      staff(x, 0, ['director_of_trade'])
      x.offices.chairman.holder = crown
      x.chairman = crown
      x.offices.military_affairs.holder = crown
      x.offices.president_madras.holder = crown
    })
    const ha = hired(settleAll(a.pending?.kind === 'hiring_consent' ? apply(a, { type: 'hiring_consent', player: 0, consent: true }).state : a))[0]!
    expect(ha).toContain("Player 1's Military Affairs")
    const ccw = crownGame()
    withDirection(ccw, 'ccw')
    expect(crownDirection(ccw)).toBe('ccw')
    const b = hiring(ccw, 'run', (x) => {
      staff(x, 0, ['director_of_trade'])
      x.offices.chairman.holder = crown
      x.chairman = crown
      x.offices.military_affairs.holder = crown
      x.offices.president_madras.holder = crown
    })
    const hb = hired(settleAll(b.pending?.kind === 'hiring_consent' ? apply(b, { type: 'hiring_consent', player: 0, consent: true }).state : b))[0]!
    expect(hb).toContain("Player 1's President of Madras")
  })
  it('[SOLO] +2: the soloist must consent to nepotism for the Crown when it holds 2 or more cubes (optional otherwise)', () => {
    const crown = 1
    const mk = (crownCubesN: number) => {
      const s = crownGame()
      s.crown!.cubes.crown = crownCubesN
      s.crown!.cubes.humans[0] = 12 - crownCubesN
      return crownHires((x) => (x.writers = { bombay: [crown], madras: [0], bengal: [] }), 2, ['manager_of_shipping'])
    }
    void mk
    const s = crownGame()
    s.crown!.cubes.crown = 6
    s.crown!.cubes.humans[0] = 6
    let t = hiring(s, 'run', (x) => {
      staff(x, 0, ['manager_of_shipping'])
      x.offices.chairman.holder = crown
      x.chairman = crown
      x.writers = { bombay: [crown], madras: [0], bengal: [] }
    })
    const t0 = t
    t = settle(t0) // the -3 'hiring decision' window comes first
    expect(t.pending!.kind).toBe('hiring_consent')
    expect(t.pending!.player).toBe(0)
    expect(legalActions(t).map((a) => a.consent)).toEqual([true]) // mandatory: the Crown holds 6 cubes
    const u = apply(t, { type: 'hiring_consent', player: 0, consent: true }).state
    expect(cubesOf(u, 0)).toBe(8)
    expect(hired(u)[0]).toContain("Player 1's writer")
    // fewer than 2 cubes: optional; consenting gains what is left
    const s2 = crownGame()
    s2.crown!.cubes.crown = 1
    s2.crown!.cubes.humans[0] = 11
    const t2 = settle(
      hiring(s2, 'run', (x) => {
        staff(x, 0, ['manager_of_shipping'])
        x.offices.chairman.holder = crown
        x.chairman = crown
        x.writers = { bombay: [crown], madras: [0], bengal: [] }
      }),
    )
    expect(legalActions(t2).map((a) => a.consent).sort()).toEqual([false, true])
    const v = apply(t2, { type: 'hiring_consent', player: 0, consent: true }).state
    expect(cubesOf(v, 0)).toBe(12)
    const w = apply(t2, { type: 'hiring_consent', player: 0, consent: false }).state
    expect(cubesOf(w, 0)).toBe(11)
    expect(hired(w)[0]).toContain("Player 0's writer") // refused: the Crown must hire a non-Crown candidate
  })
  it('[2P] +1 each when both players are candidates and consent unanimously', () => {
    const s = crownGame({ players: 3 })
    const crown = 2
    const t = settle(
      hiring(s, 'run', (x) => {
        staff(x, 0, ['manager_of_shipping'])
        x.offices.chairman.holder = crown
        x.chairman = crown
        x.writers = { bombay: [crown], madras: [0], bengal: [1] }
      }),
    )
    expect(t.pending!.kind).toBe('hiring_consent')
    const a = apply(t, { type: 'hiring_consent', player: t.pending!.player!, consent: true }).state
    expect(a.pending!.kind).toBe('hiring_consent')
    const b = apply(a, { type: 'hiring_consent', player: a.pending!.player!, consent: true }).state
    expect(cubesOf(b, 0)).toBe(5)
    expect(cubesOf(b, 1)).toBe(5)
    // one refuses: nobody gains
    const c = apply(a, { type: 'hiring_consent', player: a.pending!.player!, consent: false }).state
    expect(cubesOf(c, 0)).toBe(4)
    expect(cubesOf(c, 1)).toBe(4)
    expect(totalCubes(c)).toBe(12)
  })
  it('-3: make a hiring decision for the Crown', () => {
    const crown = 1
    const s = hiring(crownGame(), 'run', (x) => {
      staff(x, 0, ['manager_of_shipping'])
      x.offices.chairman.holder = crown
      x.chairman = crown
      x.writers = { bombay: [crown, 0], madras: [0], bengal: [] }
    })
    // the Crown's own writer needs the soloist's consent (+2, mandatory) -> answer it, then the Crown would hire it: instead pay -3 to choose the other
    const w = hiring(crownGame(), 'run', (x) => {
      staff(x, 0, ['manager_of_shipping'])
      x.offices.chairman.holder = crown
      x.chairman = crown
      x.writers = { bombay: [crown, 0], madras: [0], bengal: [] }
    })
    void s
    expect(w.pending!.kind).toBe('crown_favor')
    const offers = legalActions(w).filter((a) => a.favor === 'crown_hiring_decision')
    expect(offers.length).toBeGreaterThan(1)
    const pick = offers.find((a) => (a.params as { candidate: { owner: number; presidency: string } }).candidate.owner === 0 && (a.params as { candidate: { presidency: string } }).candidate.presidency === 'madras')!
    const t = apply(w, pick).state
    expect(cubesOf(t, 0)).toBe(3)
    const u = settleAll(t)
    expect(hired(u)[0]).toContain("Player 0's writer (madras)")
  })
})
/** resolve every remaining favor window and nepotism consent in a hiring scenario, answering 'consent'; stop at anything else */
function settleAll(s: GameState): GameState {
  for (let i = 0; i < 20; i++) {
    s = settle(s)
    if (s.pending?.kind === 'hiring_consent') s = apply(s, { type: 'hiring_consent', player: s.pending.player!, consent: true }).state
    else break
  }
  return s
}
void sharesOf
void deckTop
void availablePieces
void PRIZES

// ───────────────────────────── Vote to Deregulate ─────────────────────────────
import { DEBT } from '../src/data/index.js'
describe('Vote to Deregulate (p2)', () => {
  const startSpecial = (cfg: Partial<GameConfig>, mutate: (x: GameState) => void): GameState => {
    const s = crownGame({ scenario: '1758', ...cfg })
    return at(s, 'special_session', 'start', {}, (x) => {
      x.company.deregulated = false
      x.company.standing = 4 // not lined
      x.company.debt = DEBT.star // on a star: the Prime Minister must call the vote
      for (const e of Object.values(x.enterprises)) if (e.owner === crownOf(x)) e.owner = null // no card votes unless a test gives some
      mutate(x)
    })
  }
  const supportLogs = (s: GameState): string[] => logText(s).filter((l) => /casts .* vote\(s\)/.test(l))
  it('the Crown never initiates the vote when it is Prime Minister unless it must', () => {
    const s = crownGame({ scenario: '1758' })
    const crown = crownOf(s)
    const t = at(s, 'special_session', 'start', {}, (x) => {
      x.company.deregulated = false
      x.company.standing = 2 // lined (not a star): the PM may call the vote
      x.company.debt = 2
      x.parliament.pm = crown
    })
    expect(logText(t).some((l) => l.includes('declines to call a special session'))).toBe(true)
    expect(t.phase).not.toBe('special_session')
    // on a star the vote is forced
    const u = startSpecial({}, (x) => (x.parliament.pm = crown))
    expect(logText(u).some((l) => l.includes('vote to Deregulate'))).toBe(true)
  })
  it('the Crown always votes last (even as Prime Minister) and against', () => {
    const s = crownGame({ scenario: '1758' })
    const crown = crownOf(s)
    const t = startSpecial({}, (x) => {
      x.parliament.pm = crown
      x.players[crown]!.cash = 10
      setClimate(x, 0)
    })
    expect(t.pending!.kind).toBe('parl_vote')
    expect(t.pending!.player).toBe(0) // the soloist votes before the Crown although the Crown is the Prime Minister
    const u = apply(t, { type: 'parl_vote', player: 0, side: 'none', cash: 0, cards: [] }).state
    // support 2: the Crown (bull: up to £6) spends £3 to move the marker to -1
    expect(supportLogs(u).find((l) => l.startsWith(`Player ${crown} casts`))).toContain('3 vote(s) against (support -1)')
    expect(logText(u).some((l) => l.includes('FAILS'))).toBe(true)
  })
  // initial support 2 (one lined space), the soloist adds h votes for: the Crown needs (2 + h) + 1 cash votes to push the marker below 0
  const SPEND = [6, 5, 4, 3, 2]
  for (const climate of [0, 1, 2, 3, 4]) {
    it(`climate ${climate}: may spend up to £${SPEND[climate]} (once) if it moves the Votes marker to a failing position`, () => {
      const max = SPEND[climate]!
      for (const [h, spends] of ([[max - 3, true], [max - 2, false], [0, max >= 3]] as const).filter(([x]) => x >= 0)) {
        const s = crownGame({ scenario: '1758' })
        const crown = crownOf(s)
        s.players[0]!.cash = 20
        const t = startSpecial({}, (x) => {
          x.parliament.pm = 0
          x.players[0]!.cash = 20
          x.players[crown]!.cash = 20
          setClimate(x, climate)
        })
        // the soloist is the PM: calls the vote (a star forces it)
        expect(t.pending!.player).toBe(0)
        const u = apply(t, { type: 'parl_vote', player: 0, side: h > 0 ? 'for' : 'none', cash: h, cards: [] }).state
        const crownVote = supportLogs(u).find((l) => l.startsWith(`Player ${crown} casts`))
        const need = 2 + h + 1
        if (spends && need > 0 && need <= max) {
          expect(crownVote, `climate ${climate} h=${h}`).toContain(`${need} vote(s) against (support -1)`)
        } else {
          expect(crownVote, `climate ${climate} h=${h}`).toBeUndefined()
        }
      }
    })
  }
  it('enterprise cards (free votes) always vote against first; cash only as needed and never more than it has', () => {
    const mk = (cash: number) => {
      const s = crownGame({ scenario: '1758' })
      const crown = crownOf(s)
      return startSpecial({}, (x) => {
        x.parliament.pm = 0
        x.players[0]!.cash = 20
        x.players[crown]!.cash = cash
        setClimate(x, 0)
        // a workshop (2 votes) and a shipyard (1 vote) of the Crown
        const w = Object.values(x.enterprises).find((e) => e.kind === 'workshop')!
        const y = Object.values(x.enterprises).find((e) => e.kind === 'shipyard')!
        w.owner = crown
        y.owner = crown
      })
    }
    const crown = 1
    const vote = (s: GameState) => supportLogs(apply(s, { type: 'parl_vote', player: 0, side: 'for', cash: 1, cards: [] }).state).find((x) => x.startsWith(`Player ${crown} casts`))
    // support 3 after the soloist: the cards bring it to 0, one cash vote is needed
    expect(vote(mk(1))).toContain('4 vote(s) against (support -1)')
    // no cash: only the cards, the vote passes
    expect(vote(mk(0))).toContain('3 vote(s) against (support 0)')
  })
})

describe('Special retirement and other Crown card rules (p2)', () => {
  it('Deregulation: the single highest VP special retirement the Crown can afford (cap = highest firm dividend of a firm it holds a share in)', () => {
    const run2 = (cap: number, cash: number, climateBlind = true) => {
      void climateBlind
      const s = crownGame()
      const crown = crownOf(s)
      const t = at(s, 'london', 'special', { order: [crown], idx: 1, spent: {}, retired: {}, prestigeOrder: [], prestigeIdx: 0, slots: [] }, (x) => {
        x.company.deregulated = true
        x.players[0]!.firm = { ...mkFirm(0, [0, crown]), dividend: cap }
        x.players[crown]!.cash = cash
        x.londonDisplay = []
      })
      return prizesOf(t, crown)
    }
    // prize costs 2/4/8/14/20: cap 8 and cash 30: the £8 prize (index 2), not limited by half the treasury
    expect(run2(8, 30)).toEqual([0, 0, 1, 0, 0])
    expect(run2(14, 30)).toEqual([0, 0, 0, 1, 0])
    expect(run2(20, 30)).toEqual([0, 0, 0, 0, 1])
    expect(run2(20, 9)).toEqual([0, 0, 1, 0, 0]) // limited by the treasury: £8
    // the £2 space (0 VP): only for a London Season card; with an empty display nothing
    expect(run2(2, 30)).toEqual([0, 0, 0, 0, 0])
  })
  it('the Crown declines optional card powers and never plays blackmail / never consents through card prompts', () => {
    const fake = (options: Action[]) => ({ options }) as never
    expect(CROWN_POLICY.cards_reroll_offer!(fake([{ type: 'play_reroll', player: 1 }, { type: 'pass_reroll', player: 1 }]))).toEqual({ type: 'pass_reroll', player: 1 })
    expect(CROWN_POLICY.cards_fraud_offer!(fake([{ type: 'play_fraud', player: 1 }, { type: 'pass_fraud', player: 1 }]))).toEqual({ type: 'pass_fraud', player: 1 })
    expect(CROWN_POLICY.cards_cancel_offer!(fake([{ type: 'cancel_blackmail', player: 1, cancel: true }, { type: 'cancel_blackmail', player: 1, cancel: false }]))).toEqual({ type: 'cancel_blackmail', player: 1, cancel: false })
    expect(CROWN_POLICY.cards_scandal_take!(fake([{ type: 'play_scandal', player: 1, office: 'x' }, { type: 'keep_card', player: 1 }]))).toEqual({ type: 'keep_card', player: 1 })
  })
  it('spouse restrictions never bind the Crown: Collins / Rochester / Thorpe / Violet / Sedley do not stop its family actions', () => {
    for (const [spouse, climate, expected] of [
      ['spouse_william_collins', 3, ['off', 'lux']], // Collins forbids enlisting officers
      ['spouse_john_thorpe', 4, ['work', 'lux']], // Thorpe forbids workshops
      ['spouse_violet_effingham', 2, ['yard', 'off']], // Violet forbids shipyards
      ['spouse_joseph_sedley', 0, ['share', 'yard']], // Sedley forbids Company shares
      ['spouse_mr_rochester', 1, ['share', 'writer']], // Rochester forbids enlisting writers
    ] as const) {
      const r = crownFamily(crownGame(), (x) => {
        setClimate(x, climate)
        x.players[crownOf(x)]!.spouses.push(spouse)
      })
      expect(kinds(r.acts), spouse).toEqual(expected)
    }
  })
})

// ───────────────────────────── whole games: no generic fallback in this module's area ─────────────────────────────
import { playBotGame, SCENARIOS } from '../scripts/botlib.js'
import { isOver } from '../src/engine.js'
const MY_KINDS = [
  'london_retire', 'london_prestige', 'econ_retire', 'firms_special_retire', 'family_action', 'firms_action', 'firms_consent', 'hiring_pick', 'hiring_consent',
  'hiring_vote', 'hiring_fallback', 'parl_special_call', 'cards_cancel_offer', 'cards_reroll_offer', 'cards_fraud_offer', 'cards_scandal_take',
]
describe('whole games: the Crown never falls back to the generic default on the early-phase kinds', () => {
  it('bot-driven solo and two-player games in every scenario', () => {
    const fb: Record<string, number> = {}
    const decided: Record<string, number> = {}
    for (let gi = 0; gi < 16; gi++) {
      const r = playBotGame({ scenario: SCENARIOS[gi % 4]!, players: 2 + (gi % 2), seed: 100 + gi, config: { crown: true, difficulty: (['easy', 'normal', 'hard', 'expert'] as const)[(gi >> 2) % 4] }, checkInv: true })
      expect(r.error, `seed ${100 + gi}`).toBeUndefined()
      for (const [k, n] of Object.entries(r.state.crown!.fallbacks)) fb[k] = (fb[k] ?? 0) + n
      for (const l of r.state.log) {
        const m = /^Crown decides (\S+)/.exec(l.text)
        if (m) decided[m[1]!] = (decided[m[1]!] ?? 0) + 1
      }
    }
    for (const k of MY_KINDS) expect(fb[k] ?? 0, `fallbacks of ${k}`).toBe(0)
    for (const k of ['family_action', 'london_retire', 'hiring_pick', 'hiring_vote']) expect(decided[k] ?? 0, `${k} decided`).toBeGreaterThan(0)
  })
  it('random play (all legal favors / free choices) keeps the invariants and never falls back either', () => {
    let rng = 12345
    const rnd = () => ((rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0) / 4294967296)
    const fb: Record<string, number> = {}
    for (let gi = 0; gi < 10; gi++) {
      let s = newGame({ scenario: SCENARIOS[gi % 4]!, players: 2 + (gi % 2), seed: 500 + gi, crown: true, difficulty: (['easy', 'normal', 'hard', 'expert'] as const)[gi % 4] })
      for (let i = 0; i < 6000 && !isOver(s); i++) {
        const opts = legalActions(s)
        expect(opts.length).toBeGreaterThan(0)
        s = apply(s, opts[Math.floor(rnd() * opts.length)]!).state
        if (i % 50 === 0) expect(checkInvariants(s, true)).toEqual([])
      }
      for (const [k, n] of Object.entries(s.crown!.fallbacks)) fb[k] = (fb[k] ?? 0) + n
    }
    for (const k of MY_KINDS) expect(fb[k] ?? 0, `fallbacks of ${k}`).toBe(0)
  })
})
