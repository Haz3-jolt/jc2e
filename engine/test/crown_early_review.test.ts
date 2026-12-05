// crown_early INDEPENDENT REVIEW (Crown Handbook p2-3). Everything here is derived from a fresh reading of the handbook text and of the page IMAGES
// (crown_p2.png / crown_p3.png at 110-260 dpi, bridge_front_10/11.png, punch_front_7.png), not from the implementation: the tables are hard-coded from the
// pictures and compared with the extracted JSON; behaviours are driven through apply() / run() on constructed states.
import { describe, expect, it } from 'vitest'
import { AI_CARDS } from '../src/data/crown_ai.js'
import { DEBT } from '../src/data/index.js'
import { CLIMATES, climateRow, crownTable, deregulateSpend, familyActionChart, LION } from '../src/data/crown.js'
import { apply, legalActions, newGame, run } from '../src/engine.js'
import { Game } from '../src/game.js'
import { checkInvariants } from '../src/invariants.js'
import { cubesOf, totalCubes } from '../src/crown/index.js'
import type { GameConfig, GameState, Phase, PlayerId } from '../src/types.js'

function crownGame(cfg: Partial<GameConfig> = {}): GameState {
  let s = newGame({ scenario: '1710', players: 2, seed: 3, crown: true, ...cfg })
  while (s.phase === 'setup') s = apply(s, legalActions(s)[0]!).state
  return s
}
function at(s: GameState, phase: Phase, step: string, ctx: Record<string, unknown>, mutate: (s: GameState) => void = () => {}): GameState {
  s.pending = null
  s.phase = phase
  s.step = step
  s.ctx = ctx
  mutate(s)
  run(new Game(s))
  return s
}
const crownOf = (s: GameState): PlayerId => s.crown!.seat
const setClimate = (s: GameState, c: number): void => void (s.crown!.climate = c as never)
const logText = (s: GameState): string[] => s.log.map((l) => l.text)

// ───────────────────────────── 1. the printed tables, as read off the page images ─────────────────────────────
describe('review: handbook tables vs the page images', () => {
  it('p2 Vote to Deregulate: £6 / £5 / £4 / £3 / £2 for bull / stag / lion / bear / peacock', () => {
    expect(CLIMATES.map((_, i) => deregulateSpend(i as never))).toEqual([6, 5, 4, 3, 2])
  })
  it('p2 family action chart (icons: heart/EIC = Seek Shares, anchor = shipyard, quill hand = writer, fort+musket = officer, top hat = luxury, gear = workshop)', () => {
    const rows = [
      ['seek_shares', 'purchase_shipyard', 'enlist_writer', 'enlist_writer', 'enlist_officer'], // bull
      ['seek_shares', 'enlist_writer', 'purchase_shipyard', 'enlist_writer', 'enlist_officer'], // stag
      ['purchase_shipyard', 'enlist_officer', 'enlist_writer', 'enlist_officer'], // lion (4 icons)
      ['enlist_officer', 'purchase_luxury', 'purchase_workshop', 'enlist_officer', 'enlist_writer'], // bear
      ['purchase_workshop', 'purchase_luxury', 'enlist_officer', 'enlist_officer', 'enlist_writer'], // peacock
    ]
    rows.forEach((r, i) => expect(familyActionChart(i as never)).toEqual(r))
  })
  it('p3 hiring: take a share -6 | -4 -4 | -3 -3, give a share +2 | -3 -3 | -4 -4 (dividers after bull and after lion)', () => {
    const take = [-6, -4, -4, -3, -3]
    const give = [2, -3, -3, -4, -4]
    for (let c = 0; c < 5; c++) {
      const row = climateRow<{ take_share_from_crown_cubes: number; give_share_to_crown_cubes: number }>('hiring_share_trade', c as never)
      expect([row.take_share_from_crown_cubes, row.give_share_to_crown_cubes]).toEqual([take[c], give[c]])
    }
  })
  it('p3 investing: bull + stag never invest, lion / bear / peacock seek one investment (divider after stag)', () => {
    expect(LION).toBe(2)
    const rows = crownTable('firms_phase_investment').rows as { climate: string; behaviour: string }[]
    expect(rows.map((r) => r.behaviour.startsWith('Will not'))).toEqual([true, true, false, false, false])
  })
  it('AI cards: shaded London slot left / middle / right / left / middle / right / left / middle / right / middle (cards 1..10)', () => {
    const want = [0, 1, 2, 0, 1, 2, 0, 1, 2, 1]
    for (let i = 1; i <= 10; i++) expect(AI_CARDS[i]!.shaded).toBe(want[i - 1])
  })
})

// ───────────────────────────── 2. Vote to Deregulate: "(once)" ─────────────────────────────
describe('review: Vote to Deregulate, the cash is spent at most once, in whichever round it first works', () => {
  const startSpecial = (climate: number): GameState => {
    const s = crownGame({ scenario: '1758' })
    const crown = crownOf(s)
    return at(s, 'special_session', 'start', {}, (x) => {
      x.company.deregulated = false
      x.company.standing = 4
      x.company.debt = DEBT.star // forces the vote: initial support 2
      x.parliament.pm = 0
      x.players[0]!.cash = 30
      x.players[crown]!.cash = 30
      for (const e of Object.values(x.enterprises)) if (e.owner === crown) e.owner = null
      setClimate(x, climate)
    })
  }
  const crownVotes = (s: GameState): string[] => logText(s).filter((l) => l.startsWith(`Player ${crownOf(s)} casts`))
  it('round 1 out of reach, round 2 within reach: the Crown spends in round 2', () => {
    let s = startSpecial(0) // bull: up to £6
    s = apply(s, { type: 'parl_vote', player: 0, side: 'for', cash: 5, cards: [] }).state // support 7: needs 8 > 6
    expect(crownVotes(s)).toHaveLength(0)
    expect(s.pending!.kind).toBe('parl_continue')
    s = apply(s, { type: 'parl_continue', player: 0, again: true }).state
    s = apply(s, { type: 'parl_vote', player: 0, side: 'against', cash: 3, cards: [] }).state // support 4: needs 5 <= 6
    expect(crownVotes(s)[0]).toContain('5 vote(s) against (support -1)')
  })
  it('having spent in round 1 it never spends again in round 2', () => {
    let s = startSpecial(0)
    s = apply(s, { type: 'parl_vote', player: 0, side: 'for', cash: 1, cards: [] }).state // support 3: Crown spends 4 -> -1
    expect(crownVotes(s)).toHaveLength(1)
    s = apply(s, { type: 'parl_continue', player: 0, again: true }).state
    s = apply(s, { type: 'parl_vote', player: 0, side: 'for', cash: 3, cards: [] }).state // support 2: a second spend of 3 would work, but it is "once"
    expect(crownVotes(s)).toHaveLength(1)
  })
})

// ───────────────────────────── 3. closed economy / invariants through the early favor windows ─────────────────────────────
describe('review: promise cubes stay a closed economy through a London window', () => {
  it('-2 take £1 then pass: 12 cubes in total', () => {
    const s = crownGame()
    const t = at(s, 'london', 'start', {})
    expect(t.pending!.kind).toBe('crown_favor')
    const crown = crownOf(t)
    const cash = t.players[crown]!.cash
    const u = apply(t, legalActions(t).find((a) => a.favor === 'london_take_1_start')!).state
    expect(u.players[crown]!.cash).toBe(cash - 1)
    expect(cubesOf(u, 0)).toBe(4)
    expect(totalCubes(u)).toBe(12)
    expect(checkInvariants(u)).toEqual([])
  })
})

// ───────────────────────────── 4. Enlist Writer priorities: the list is lexicographic ─────────────────────────────
describe('review: Enlist Writer priority list is applied in order (p2)', () => {
  const stagFamily = (mutate: (x: GameState) => void): string => {
    const s = crownGame()
    const crown = crownOf(s)
    const before = s.log.length
    const t = at(s, 'family', 'turn', { order: [crown], idx: 0, stage: 'main', chosen: null, bonusUsed: {} }, (x) => {
      for (const o of Object.keys(x.offices) as (keyof typeof x.offices)[]) if (x.offices[o].inPlay && x.offices[o].holder === null) x.offices[o].holder = 0
      x.players[crown]!.cash = 40
      x.stock = [null, null, null, null, null]
      x.company.passedLaws = []
      setClimate(x, 1) // stag: seek shares, ENLIST WRITER, ...
      x.writers = { bombay: [], madras: [], bengal: [] }
      for (const o of Object.keys(x.orders)) x.orders[o]!.writer = null
      x.offices.president_bombay.holder = 0
      x.offices.president_madras.holder = 0
      x.offices.president_bengal.holder = 0
      mutate(x)
    })
    const m = t.log.slice(before).map((l) => /Player \d+ enlists 1 writer\(s\): (\w+)/.exec(l.text)).find(Boolean)
    return m![1]!
  }
  it('a Crown Presidency (even with more Crown writers) beats a non-Crown Presidency with fewer, but a VACANT Presidency without Crown writers beats both', () => {
    const crown = 1
    // Crown holds Bombay (2 Crown writers); Madras / Bengal are held by the soloist with no Crown writer
    const crownPres = stagFamily((x) => {
      x.offices.president_bombay.holder = crown
      x.writers.bombay = [crown, crown]
    })
    expect(crownPres).toBe('bombay')
    const vacant = stagFamily((x) => {
      x.offices.president_bombay.holder = crown
      x.writers.bombay = [crown, crown]
      x.offices.president_madras.holder = null // a vacancy with no Crown writer (fewer than 4 vacant offices: no free action)
    })
    expect(vacant).toBe('madras')
  })
})
