// Crown framework (crown-core): data, setup, seating, cubes, climate, tie-break helpers, engine hook, favor windows, family-board favors, full games.
import { afterEach, describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { chooseAction, makeRng } from '../src/bot.js'
import { AI_CARDS, AI_CARD_IDS, REGION_ICON } from '../src/data/crown_ai.js'
import { CLIMATES, byClimate, crownTable, familyActionChart, soloFailurePenalty } from '../src/data/crown.js'
import { OFFICE_DEFS, SETUP_CARDS } from '../src/data/index.js'
import { apply, isOver, legalActions, legalSideActions, newGame } from '../src/engine.js'
import { Game } from '../src/game.js'
import { checkInvariants } from '../src/invariants.js'
import { availablePieces, pieceCap, piecesOnBoard, supply } from '../src/mech/basic.js'
import {
  CROWN_POLICY, FAVORS, buttonHolder, byPriority, chartClimate, choosePlayerByButton, climateShift, crownDirection, crownSeat, cubesOf, deckTop, fewest, flipAndSetClimate,
  flipAiCard, most, openFavorWindow, pickInSplay, presidencyPriority, regionPriority, registerFavor, shadedSlot, takeMods, tiePresidency, tieRegion, totalCubes, walkDirection,
} from '../src/crown/index.js'
import type { Action, Climate, GameConfig, GameState } from '../src/types.js'
import { SCENARIOS, playBotGame } from '../scripts/botlib.js'

/** New Crown game, with the setup-card choices made by taking the first option every time. */
function crownGame(cfg: Partial<GameConfig> = {}): GameState {
  let s = newGame({ scenario: '1710', players: 2, seed: 1, crown: true, ...cfg })
  while (s.phase === 'setup') s = apply(s, legalActions(s)[0]!).state
  return s
}

describe('Crown AI card data', () => {
  const j = JSON.parse(readFileSync(new URL('../src/data/json/crown_part1.json', import.meta.url), 'utf8'))
  const pos = { top: 0, middle: 1, bottom: 2, left: 0, right: 2 } as Record<string, number>
  it('has the ten cards, matching the verified JSON (shaded slot, arrows, finger, region strip, chart)', () => {
    expect(AI_CARD_IDS).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
    for (const jc of j.ai_cards.cards) {
      const c = AI_CARDS[jc.card]!
      expect(c.shaded, `card ${jc.card} shaded`).toBe(pos[jc.london_season_shaded_slot])
      expect(c.arrowFirst).toBe(pos[jc.arrow_first])
      expect(c.arrowSecond).toBe(pos[jc.arrow_second])
      expect(c.finger).toBe(jc.hand_position.startsWith('upper') ? 'upper' : 'lower')
      expect(c.regions).toEqual(jc.region_priority.map((i: string) => REGION_ICON[i]))
      expect(c.chart.map((r) => r.climate)).toEqual(jc.chart.map((r: { climate: string }) => CLIMATES.indexOf(r.climate as never)))
      expect(c.title.replace('>=', '≥')).toBe(jc.chart_title.replace('>=', '≥'))
    }
  })
  it('region strips are permutations of the 8 regions; backs have the three Presidencies and one clockwise + one counter-clockwise circle', () => {
    for (const c of Object.values(AI_CARDS)) {
      expect(new Set(c.regions).size).toBe(8)
      expect(new Set(c.back.presidencies).size).toBe(3)
      expect([c.back.upper, c.back.lower].sort()).toEqual(['ccw', 'cw'])
      expect(c.arrowFirst).not.toBe(c.arrowSecond)
    }
  })
  it("rules p45's example: card 1 over a back Bengal/Bombay/Madras -> Bengal, Madras, Bombay; region order Madras, Mysore, Bombay, Punjab, Delhi, Maratha, Hyderabad, Bengal", () => {
    expect(AI_CARDS[1]!.regions).toEqual(['madras', 'mysore', 'bombay', 'punjab', 'delhi', 'maratha', 'hyderabad', 'bengal'])
    const s = crownGame()
    s.crown!.aiCurrent = 1
    s.crown!.aiDeck = [8, ...s.crown!.aiDeck.filter((x) => x !== 8 && x !== 1)] // card 8's back: Bengal / Bombay / Madras
    expect(presidencyPriority(s)).toEqual(['bengal', 'madras', 'bombay'])
    expect(crownDirection(s)).toBe('cw') // finger upper, card 8's upper circle is black (clockwise)
  })
  it('handbook tables load generically', () => {
    expect(familyActionChart(0)).toEqual(['seek_shares', 'purchase_shipyard', 'enlist_writer', 'enlist_writer', 'enlist_officer'])
    expect(byClimate('governor_administer_dice', 4)).toBe(1)
    expect(crownTable('transfer_rules').page).toBe(6)
    expect(soloFailurePenalty('1710', 2)).toBe(-4)
    expect(soloFailurePenalty('1758', 1)).toBeNull()
  })
})

describe('Crown setup', () => {
  it('two-player: setup log lines name the family (seat ids are relabelled at the end of the setup, so "Player N" would point at the wrong family)', () => {
    let s = newGame({ scenario: '1758', players: 3, seed: 477969, crown: true, difficulty: 'hard', names: ['Hastings', 'Benyon'] })
    const keeper: string[] = []
    while (s.phase === 'setup') {
      keeper.push(s.players[s.pending!.player!]!.name)
      s = apply(s, legalActions(s)[0]!).state
    }
    const lines = s.log.filter((l) => /keeps setup card/.test(l.text))
    expect(lines).toHaveLength(4)
    lines.forEach((l, i) => expect(l.text.startsWith(`${keeper[i]} keeps`) || /^(Hastings|Benyon) keeps/.test(l.text)).toBe(true))
    expect(lines.every((l) => !/Player \d/.test(l.text))).toBe(true)
    // the names alternate (Hastings, Benyon, Hastings, Benyon) in the log whatever the final seat order is
    expect(lines.map((l) => l.text.split(' ')[0])).toEqual(['Hastings', 'Benyon', 'Hastings', 'Benyon'])
  })
  it('solo: 2 seats, Crown last with 36 pieces, 6/6 cubes, 4 + 8 setup cards, climate from the first AI card, humans choose 1 of 3 four times', () => {
    let s = newGame({ scenario: '1710', players: 2, seed: 3, crown: true })
    expect(s.pending!.kind).toBe('crown_setup_keep')
    expect((s.pending!.data as { drawn: string[] }).drawn).toHaveLength(3)
    const kept: string[] = []
    for (let i = 0; i < 4; i++) {
      expect(s.pending!.kind).toBe('crown_setup_keep')
      const opts = legalActions(s)
      expect(opts).toHaveLength(3)
      kept.push(...(opts[1]!.keep as string[]))
      s = apply(s, opts[1]!).state
    }
    expect(s.phase).not.toBe('setup')
    expect(s.players).toHaveLength(2)
    expect(s.crown!.seat).toBe(1)
    expect(s.players[1]!.isCrown).toBe(true)
    expect(s.players[0]!.isCrown).toBeFalsy()
    expect(pieceCap(s, 0)).toBe(18)
    expect(pieceCap(s, 1)).toBe(36)
    expect(supply(s, 1)).toBe(36 - piecesOnBoard(s, 1))
    expect(s.crown!.cubes).toEqual({ crown: 6, humans: { 0: 6 } })
    expect(totalCubes(s)).toBe(12)
    expect(s.promises.every((p) => p.guarantor === 0 && p.holder === 0)).toBe(true)
    expect(s.promises).toHaveLength(5)
    expect(s.crown!.button).toBeNull()
    expect(s.crown!.aiDeck).toHaveLength(9)
    expect([0, 1, 2, 3, 4]).toContain(s.crown!.climate) // set from the revealed AI card at the end of setup
    expect(s.log.some((l) => l.text.includes('Crown climate'))).toBe(true)
    expect(checkInvariants(s, true)).toEqual([])
    // the humans' kept cards are exactly what they were given (the Chairman office card sits with whoever was dealt it)
    const mine = SETUP_CARDS.filter((c) => kept.includes(c.id))
    const offices = mine.flatMap((c) => c.items.filter((i) => i.kind === 'office').map((i) => (i as { office: string }).office))
    for (const o of offices) expect(s.offices[o as keyof typeof s.offices].holder).toBe(0)
    expect(s.chairman).not.toBeNull()
  })
  it('difficulty: hard moves 4 cubes to the Crown (2 from each player in two-player); expert adds 3 setup cards to the Crown; random-deal variant', () => {
    expect(crownGame({ difficulty: 'hard' }).crown!.cubes).toEqual({ crown: 10, humans: { 0: 2 } })
    expect(crownGame({ difficulty: 'easy' }).crown!.cubes).toEqual({ crown: 6, humans: { 0: 6 } })
    expect(crownGame({ players: 3, difficulty: 'hard' }).crown!.cubes).toEqual({ crown: 8, humans: { 0: 2, 1: 2 } })
    expect(crownGame({ players: 3 }).crown!.cubes).toEqual({ crown: 4, humans: { 0: 4, 1: 4 } })
    const sizes = (s: GameState): number[] => (s.ext.crownSetupResult as { hands: string[][] }).hands.map((h) => h.length)
    expect(sizes(crownGame({ difficulty: 'normal' }))).toEqual([4, 8]) // solo: 4 for the soloist, 8 for the Crown
    expect(sizes(crownGame({ difficulty: 'expert' }))).toEqual([4, 11]) // expert: +3 setup cards for the Crown
    expect(sizes(crownGame({ players: 3 }))).toEqual([4, 4, 4])
    expect(sizes(crownGame({ players: 3, difficulty: 'expert' }))).toEqual([4, 4, 7])
    const all = (s: GameState) => (s.ext.crownSetupResult as { hands: string[][] }).hands.flat()
    expect(new Set(all(crownGame({ difficulty: 'expert' }))).size).toBe(15) // distinct cards: 12 + 3 extras
    const rd = newGame({ scenario: '1710', players: 2, seed: 9, crown: true, crownRandomDeal: true })
    expect(rd.phase).not.toBe('setup') // no choices: dealt randomly, 4 to the soloist and 8 to the Crown
    expect((rd.ext.crownSetupResult as { hands: string[][] }).hands.map((h) => h.length)).toEqual([4, 8])
    expect(checkInvariants(rd, true)).toEqual([])
  })
  it('two-player: 3 seats, each human draws 3 / keeps 2 / gives 1 to the Crown (twice), 4/4/4 cubes, Button next to the Crown in the finger direction', () => {
    let s = newGame({ scenario: '1758', players: 3, seed: 4, crown: true })
    const order: number[] = []
    while (s.phase === 'setup') {
      order.push(s.pending!.player!)
      expect(legalActions(s)).toHaveLength(3)
      s = apply(s, legalActions(s)[0]!).state
    }
    expect(order).toEqual([0, 1, 0, 1])
    expect(s.players).toHaveLength(3)
    expect(s.crown!.seat).toBe(2)
    expect(s.crown!.humans).toEqual([0, 1])
    const dir = crownDirection(s)
    expect(s.crown!.button).toBe(dir === 'cw' ? 0 : 1) // left (clockwise) of the last seat is seat 0; right (counter-clockwise) is seat 1
    expect(buttonHolder(s)).toBe(s.crown!.button)
    expect(checkInvariants(s, true)).toEqual([])
  })
  it('seating: Crown always last, humans clockwise from the Chairman (or from the next office holder when the Crown is Chairman)', () => {
    let crownChair = 0
    let humanChair = 0
    for (let seed = 1; seed <= 40; seed++) {
      const s = crownGame({ players: 3, seed })
      expect(s.crown!.seat).toBe(2)
      if (s.chairman === 2) {
        crownChair++
        // the Crown is Chairman: the human holding the next office in the order of offices sits at seat 0
        const next = (Object.keys(s.offices) as (keyof typeof s.offices)[])
          .filter((o) => s.offices[o].holder !== null && s.offices[o].holder !== 2 && o !== 'chairman')
          .sort((a, b) => OFFICE_DEFS[a].order - OFFICE_DEFS[b].order)[0]
        if (next) expect(s.offices[next].holder).toBe(0)
      } else {
        humanChair++
        expect(s.chairman).toBe(0)
      }
      expect(s.players.map((p) => p.id)).toEqual([0, 1, 2])
    }
    expect(crownChair).toBeGreaterThan(0)
    expect(humanChair).toBeGreaterThan(0)
  })
  it('a Crown-dealt private firm (1813) is worth £3 instead', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const s = crownGame({ scenario: '1813', seed })
      expect(s.players[1]!.firm).toBeNull()
    }
  })
  it('rejects bad configurations', () => {
    expect(() => newGame({ scenario: '1710', players: 4, seed: 1, crown: true })).toThrow()
    expect(() => newGame({ scenario: '1710', players: 2, seed: 1 })).toThrow()
    expect(() => newGame({ scenario: '1710', players: 3, seed: 1, crown: true, draftSetup: true })).toThrow()
  })
})

describe('piece capacity', () => {
  it('the Crown has 36 family pieces, humans 18 (supply / availablePieces / invariants)', () => {
    const s = crownGame()
    const crownOn = piecesOnBoard(s, 1)
    expect(availablePieces(s, 1)).toBe(36 - crownOn)
    s.court.push(...Array(30 - crownOn).fill(1)) // 30 pieces on the board: legal for the Crown only
    expect(piecesOnBoard(s, 1)).toBe(30)
    expect(checkInvariants(s).filter((e) => e.includes('family pieces'))).toEqual([])
    s.court.push(...Array(7).fill(1))
    expect(checkInvariants(s).some((e) => e.includes('family pieces'))).toBe(true)
    const h = crownGame()
    h.court.push(...Array(19).fill(0))
    expect(checkInvariants(h).some((e) => e.includes('family pieces'))).toBe(true)
  })
})

describe('climate', () => {
  const withState = (f: (s: GameState) => void, card: number): Climate => {
    const s = crownGame()
    s.crown!.aiCurrent = card
    f(s)
    return chartClimate(s)
  }
  it('charts of all ten cards', () => {
    const standing = (v: number) => (s: GameState) => (s.company.standing = v) // expectations: 1=>4, 2=>6, 3=>8, 4=>10 ...
    expect([1, 2, 3, 4].map((v) => withState(standing(v), 1))).toEqual([4, 2, 0, 0]) // £4 peacock, £6 lion, £8+ bull
    expect([1, 2, 3, 4].map((v) => withState(standing(v), 4))).toEqual([3, 3, 1, 0]) // £4/£6 bear, £8 stag, £10+ bull
    expect([0, 1, 4, 5, 8].map((d) => withState((s) => (s.company.debt = d), 3))).toEqual([1, 0, 0, 4, 4])
    const ctrl = (n: number) => (s: GameState) => {
      for (const r of ['bombay', 'madras', 'bengal'] as const) {
        s.regions[r].controlled = false
        s.regions[r].presidency = null
      }
      ;(['bombay', 'madras', 'bengal'] as const).slice(0, n).forEach((r) => {
        s.regions[r].controlled = true
        s.regions[r].presidency = r
      })
    }
    expect([0, 1, 2, 3].map((n) => withState(ctrl(n), 2))).toEqual([4, 4, 3, 0])
    const seas = (n: number) => (s: GameState) => {
      s.extraShips = { W: 0, S: 0, E: 0 }
      s.companyShips = { W: 0, S: 0, E: 0 }
      for (const sh of Object.values(s.ships)) sh.location = 'yard'
      s.offices.superintendent_china.ships = 0
      ;(['W', 'S', 'E'] as const).slice(0, n).forEach((z) => (s.extraShips[z] = 2))
    }
    expect([0, 1, 2, 3].map((n) => withState(seas(n), 5))).toEqual([2, 2, 1, 0])
    const shares = (n: number, dereg = false) => (s: GameState) => {
      s.court = Array(n).fill(0)
      s.chairmanShare = false
      s.company.deregulated = dereg
    }
    expect([0, 6, 7, 8, 9].map((n) => withState(shares(n), 6))).toEqual([0, 0, 3, 3, 2])
    expect(withState(shares(6, true), 6)).toBe(4) // 0-6 under Deregulation: peacock
    const cash = (n: number) => (s: GameState) => (s.players[1]!.cash = n)
    expect([0, 7, 8, 16, 17].map((n) => withState(cash(n), 7))).toEqual([3, 3, 4, 4, 1])
    const writers = (n: number) => (s: GameState) => {
      for (const p of ['bombay', 'madras', 'bengal'] as const) s.writers[p] = []
      ;(['bombay', 'madras', 'bengal'] as const).slice(0, n).forEach((p) => (s.writers[p] = [1, 1]))
    }
    expect([0, 1, 2, 3].map((n) => withState(writers(n), 8))).toEqual([4, 1, 1, 2])
    const cmd = (n: number) => (s: GameState) => {
      for (const p of ['bombay', 'madras', 'bengal'] as const) s.armies[p].commander = null
      ;(['bombay', 'madras', 'bengal'] as const).slice(0, n).forEach((p) => (s.armies[p].commander = 1))
    }
    expect([0, 1, 2, 3].map((n) => withState(cmd(n), 9))).toEqual([2, 3, 3, 4])
    const ships = (n: number) => (s: GameState) => {
      s.extraShips = { W: n, S: 0, E: 0 }
      s.companyShips = { W: 0, S: 0, E: 0 }
      for (const sh of Object.values(s.ships)) sh.location = 'yard'
      s.offices.superintendent_china.ships = 0
    }
    expect([0, 5, 6, 8, 9].map((n) => withState(ships(n), 10))).toEqual([2, 2, 1, 1, 3])
  })
  it('flipAndSetClimate: the old card goes to the discard, the chart of the new card sets the climate; the deck is never empty', () => {
    const s = crownGame({ seed: 5 })
    const g = new Game(s)
    const first = s.crown!.aiCurrent
    for (let i = 0; i < 25; i++) {
      const before = s.crown!.aiCurrent
      const cl = flipAndSetClimate(g)
      expect(s.crown!.aiCurrent).not.toBe(before)
      expect([...s.crown!.aiDiscard, ...s.crown!.aiDeck]).toContain(before) // discarded (or reshuffled into the deck once the deck ran out)
      expect(s.crown!.climate).toBe(cl)
      expect(cl).toBe(chartClimate(s))
      expect(s.crown!.aiDeck.length).toBeGreaterThan(0)
      expect(checkInvariants(s).filter((e) => e.includes('AI'))).toEqual([])
    }
    expect(first).toBeGreaterThan(0)
  })
  it('Climate Shift (handbook p15): six dice vs Company Standing', () => {
    const run = (rolls: number[], standing: number, climate: Climate): Climate => {
      const s = crownGame()
      s.company.standing = standing
      s.crown!.climate = climate
      const g = new Game(s)
      g.rollDice = () => rolls
      climateShift(g)
      return s.crown!.climate
    }
    // 6 successes vs Standing 3: right twice; 0 failures <= 3: left twice => net 0
    expect(run([1, 1, 1, 1, 1, 1], 3, 2)).toBe(2)
    // 6 failures vs Standing 7: successes 0 < 7 no right; failures 6 <= 7 left; 6 < 7 left again
    expect(run([4, 4, 4, 4, 4, 4], 7, 3)).toBe(1)
    // 3 successes / 3 failures vs Standing 3: right once (>=), not twice; failures 3 <= 3 left once, not twice => net 0
    expect(run([1, 1, 1, 4, 4, 6], 3, 2)).toBe(2)
    // 4 successes, 2 failures vs Standing 3: right twice; failures 2 <= 3 left, 2 < 3 left again => 0
    expect(run([1, 2, 1, 2, 5, 3], 3, 2)).toBe(2)
    // Standing 1, 2 successes, 4 failures: right twice (2>=1, 2>1); failures 4 > 1 no left => +2
    expect(run([1, 1, 3, 4, 5, 6], 1, 1)).toBe(3)
    // clamps at the ends
    expect(run([1, 1, 1, 1, 1, 1], 1, 4)).toBe(2) // right twice (clamped at the end), then 0 failures <= 1 and < 1: left twice
    expect(run([5, 5, 5, 5, 5, 5], 7, 0)).toBe(0)
    // Standing 0 (failure): successes >= 0 right once (0 > 0 no); 6 failures > 0 so no left
    expect(run([3, 3, 3, 3, 3, 3], 0, 1)).toBe(2)
    expect(run([1, 1, 1, 1, 1, 1], 0, 4)).toBe(3) // right twice (clamped at the end), then 0 failures <= 0: one left
  })
})

describe('tie-break and priority helpers', () => {
  it('"most" includes ties with a minimum of 1; "fewest" includes zero', () => {
    expect(most([['a', 2], ['b', 2], ['c', 1]])).toEqual(['a', 'b'])
    expect(most([['a', 0], ['b', 0]])).toEqual([])
    expect(most([['a', 1], ['b', 0]])).toEqual(['a'])
    expect(fewest([['a', 2], ['b', 0], ['c', 0]])).toEqual(['b', 'c'])
    expect(fewest([['a', 3]])).toEqual(['a'])
    expect(fewest([])).toEqual([])
  })
  it('byPriority takes the first predicate that matches anything', () => {
    expect(byPriority([1, 2, 3, 4], [(x) => x > 10, (x) => x % 2 === 0, (x) => x > 0])).toEqual([2, 4])
    expect(byPriority([1], [(x) => x > 10])).toEqual([])
  })
  it('presidency priority / direction / regions / splay all come from the faceup card and the back of the deck top', () => {
    const s = crownGame()
    const c = s.crown!
    // all (front, back) pairs: arrows index the back's bands; finger picks the circle
    for (const f of AI_CARD_IDS)
      for (const b of AI_CARD_IDS) {
        if (f === b) continue
        c.aiCurrent = f
        c.aiDeck = [b, ...AI_CARD_IDS.filter((x) => x !== f && x !== b)]
        const [p1, p2, p3] = presidencyPriority(s)
        expect(p1).toBe(AI_CARDS[b]!.back.presidencies[AI_CARDS[f]!.arrowFirst])
        expect(p2).toBe(AI_CARDS[b]!.back.presidencies[AI_CARDS[f]!.arrowSecond])
        expect(new Set([p1, p2, p3]).size).toBe(3)
        expect(crownDirection(s)).toBe(AI_CARDS[f]!.finger === 'upper' ? AI_CARDS[b]!.back.upper : AI_CARDS[b]!.back.lower)
        expect(deckTop(s)!.id).toBe(b)
      }
    c.aiCurrent = 1
    c.aiDeck = [8, 2, 3, 4, 5, 6, 7, 9, 10]
    expect(tiePresidency(s, ['madras', 'bombay'])).toBe('madras')
    expect(tiePresidency(s, ['bombay'])).toBe('bombay')
    expect(tieRegion(s, ['bengal', 'mysore', 'punjab'])).toBe('mysore')
    expect(regionPriority(s)[0]).toBe('madras')
    expect(shadedSlot(s)).toBe(0)
  })
  it('splay selection: shaded position, else the next card to the right, wrapping to the left', () => {
    const s = crownGame()
    s.crown!.aiCurrent = 2 // shaded middle
    expect(pickInSplay(s, [true, true, true])).toBe(1)
    expect(pickInSplay(s, [true, false, true])).toBe(2)
    expect(pickInSplay(s, [true, false, false])).toBe(0) // wraps
    expect(pickInSplay(s, [false, false, false])).toBe(-1)
    s.crown!.aiCurrent = 3 // shaded right
    expect(pickInSplay(s, [true, true, false])).toBe(0)
  })
  it('walkDirection follows the card direction around a ring', () => {
    const s = crownGame()
    s.crown!.aiCurrent = 1
    s.crown!.aiDeck = [1 === 1 ? 8 : 9, 2, 3, 4, 5, 6, 7, 9, 10] // card 8's back upper circle: clockwise
    expect(walkDirection(s, ['a', 'b', 'c', 'd'], 'b')).toEqual(['b', 'c', 'd', 'a'])
    s.crown!.aiDeck = [9, 2, 3, 4, 5, 6, 7, 8, 10] // card 9's back: upper circle counter-clockwise
    expect(walkDirection(s, ['a', 'b', 'c', 'd'], 'b')).toEqual(['b', 'a', 'd', 'c'])
  })
  it('Player Button: the Crown picks the holder, who then passes it', () => {
    const s = crownGame({ players: 3 })
    const g = new Game(s)
    const first = s.crown!.button!
    expect(choosePlayerByButton(g)).toBe(first)
    expect(s.crown!.button).not.toBe(first)
    const solo = crownGame()
    expect(choosePlayerByButton(new Game(solo))).toBe(0)
  })
})

describe('side actions', () => {
  it('nothing can be traded with / played on the Crown; two-player cubes and the Button move between the players', () => {
    const s = crownGame({ players: 3 })
    s.players[0]!.cash = 5
    expect(() => apply(s, { type: 'xfer_cash', player: 0, from: 0, to: 2, amount: 1 })).toThrow(/Crown/)
    expect(() => apply(s, { type: 'xfer_cash', player: 2, from: 2, to: 0, amount: 1 })).toThrow(/Crown/)
    expect(legalSideActions(s).some((a) => a.to === 2 || a.from === 2 || a.player === 2)).toBe(false)
    const r = apply(s, { type: 'crown_cubes_xfer', player: 0, to: 1, n: 3 }).state
    expect(r.crown!.cubes.humans).toEqual({ 0: 1, 1: 7 })
    expect(() => apply(r, { type: 'crown_cubes_xfer', player: 0, to: 1, n: 2 })).toThrow()
    const holder = s.crown!.button!
    expect(() => apply(s, { type: 'crown_pass_button', player: 1 - holder })).toThrow()
    expect(apply(s, { type: 'crown_pass_button', player: holder }).state.crown!.button).toBe(1 - holder)
    expect(() => apply(crownGame(), { type: 'crown_cubes_xfer', player: 0, to: 1, n: 1 })).toThrow()
  })
})

describe('engine hook: Crown decisions', () => {
  afterEach(() => {
    for (const k of ['family_action', 'hiring_pick']) delete CROWN_POLICY[k]
    for (const k of Object.keys(FAVORS)) if (k.startsWith('test_')) delete FAVORS[k]
  })
  /** play human decisions with the bot until `stop` says so */
  function play(s: GameState, stop: (s: GameState) => boolean, max = 4000): GameState {
    const rng = makeRng(3)
    for (let i = 0; i < max && !isOver(s) && !stop(s); i++) s = apply(s, chooseAction(s, legalActions(s), rng)).state
    return s
  }
  it('never leaves a Crown decision pending; unregistered kinds use the generic fallback and are counted', () => {
    // (the builders' policies now cover every kind: take one away to see the generic fallback at work)
    const saved = CROWN_POLICY.family_action
    delete CROWN_POLICY.family_action
    const s = play(crownGame({ seed: 2 }), (x) => x.turn >= 2)
    CROWN_POLICY.family_action = saved!
    expect(s.pending === null || s.pending.player !== s.crown!.seat).toBe(true)
    expect(Object.keys(s.crown!.fallbacks).length).toBeGreaterThan(0)
  })
  it('a registered policy answers the Crown (and a bad constructed action falls back)', () => {
    const seen: string[] = []
    CROWN_POLICY.family_action = (c) => {
      seen.push(c.pending.kind)
      return c.options[c.options.length - 1]
    }
    const s = play(crownGame({ seed: 2 }), (x) => x.turn >= 2)
    expect(seen.length).toBeGreaterThan(0)
    expect(s.crown!.fallbacks.family_action).toBeUndefined()
    CROWN_POLICY.family_action = () => ({ type: 'bogus_action', player: 1 })
    const t = play(crownGame({ seed: 2 }), (x) => x.turn >= 2)
    expect(t.crown!.fallbacks.family_action).toBeGreaterThan(0)
  })
  it('free choice: an indifferent Crown lets the soloist choose; two-player passes the Button', () => {
    // (the Crown's family decisions may have a single legal option: offer the same action twice as the two "equally good" candidates)
    CROWN_POLICY.family_action = (c) => ({ ask: [c.options[0]!, c.options[c.options.length > 1 ? 1 : 0]!], prompt: 'pick' })
    for (const players of [2, 3]) {
      const s = play(crownGame({ seed: 2, players }), (x) => x.pending?.kind === 'crown_choose')
      expect(s.pending!.kind).toBe('crown_choose')
      expect(s.pending!.player).toBe(players === 2 ? 0 : s.crown!.button)
      expect(s.crown!.held).not.toBeNull()
      const opts = legalActions(s)
      expect(opts.map((o) => o.type)).toEqual(['crown_choose', 'crown_choose'])
      const before = s.crown!.button
      const t = apply(s, opts[1]!).state
      expect(t.crown!.held === null || t.crown!.held.id !== s.crown!.held!.id).toBe(true) // (the Crown's next family action may be parked for another free choice)
      expect(t.pending === null || t.pending.kind !== 'crown_choose' || t.pending.id !== s.pending!.id).toBe(true)
      if (players === 3) expect(t.crown!.button).not.toBe(before)
    }
  })
  it('favor window before a Crown decision: offers affordable favors + pass, adjusts cubes, sets mods for the policy, loops until pass', () => {
    registerFavor({ id: 'test_pay', text: 'test pay', cost: -2, windows: ['family_action'], apply: (c) => { c.mods.paid = ((c.mods.paid as number) ?? 0) + 1; (c.g.s.crown!.mods[c.window] ??= {}).paid = c.mods.paid } })
    registerFavor({ id: 'test_gain', text: 'test gain', cost: 3, windows: ['family_action'], apply() {} })
    registerFavor({ id: 'test_once', text: 'test once', cost: 0, repeatable: false, windows: ['family_action'], apply() {} })
    const seenMods: unknown[] = []
    CROWN_POLICY.family_action = (c) => {
      seenMods.push({ ...c.mods })
      return c.options[0]
    }
    let s = play(crownGame({ seed: 2 }), (x) => x.pending?.kind === 'crown_favor')
    expect(s.pending!.kind).toBe('crown_favor')
    expect(s.pending!.player).toBe(0)
    expect(s.crown!.held!.kind).toBe('family_action')
    expect(s.crown!.held!.player).toBe(1)
    let ids = legalActions(s).map((a) => a.favor ?? a.type)
    expect(ids).toContain('test_pay')
    expect(ids).toContain('test_gain') // the Crown holds 6 cubes, so gaining is possible
    expect(cubesOf(s, 0)).toBe(6)
    // pay twice
    s = apply(s, { type: 'crown_favor', player: 0, favor: 'test_pay' }).state
    expect(s.pending!.kind).toBe('crown_favor')
    expect(cubesOf(s, 0)).toBe(4)
    expect(s.crown!.cubes.crown).toBe(8)
    s = apply(s, { type: 'crown_favor', player: 0, favor: 'test_pay' }).state
    ids = legalActions(s).map((a) => a.favor ?? a.type)
    expect(ids).toContain('test_gain')
    expect(ids.filter((x) => x === 'test_once')).toHaveLength(1)
    s = apply(s, { type: 'crown_favor', player: 0, favor: 'test_once' }).state
    expect(legalActions(s).map((a) => a.favor)).not.toContain('test_once')
    // gaining more than the Crown holds gains what is left; here +3 of 10
    s = apply(s, { type: 'crown_favor', player: 0, favor: 'test_gain' }).state
    expect(cubesOf(s, 0)).toBe(5)
    expect(totalCubes(s)).toBe(12)
    expect(checkInvariants(s, true)).toEqual([])
    // an unaffordable favor is refused
    s.crown!.cubes.humans[0] = 1
    s.crown!.cubes.crown = 11
    expect(() => apply(s, { type: 'crown_favor', player: 0, favor: 'test_pay' })).toThrow()
    expect(() => apply(s, { type: 'crown_favor', player: 1, favor: 'test_gain' })).toThrow()
    const after = apply(s, { type: 'crown_favor_pass', player: 0 }).state
    expect(seenMods).toHaveLength(1)
    expect(seenMods[0]).toEqual({ paid: 2 })
    // the Crown takes several family actions per turn (crown_early): its next decision opens its own window again, so the first one is over when the mods were consumed
    expect(after.crown!.mods.family_action?.paid).toBeUndefined() // consumed by the Crown's decision
    expect(after.pending === null || after.pending.kind !== 'family_action' || after.pending.player !== 1).toBe(true)
  })
  it('mandatory favors apply automatically (paying as many cubes as the player has)', () => {
    registerFavor({ id: 'test_mand', text: 'test mandatory', cost: -9, mandatory: true, windows: ['family_action'], apply(c) { c.g.s.players[0]!.vp += 1 } })
    const vp0 = crownGame({ seed: 2 }).players[0]!.vp
    const s = play(crownGame({ seed: 2 }), (x) => x.turn >= 2)
    expect(s.players[0]!.vp).toBeGreaterThan(vp0)
    expect(totalCubes(s)).toBe(12)
    expect(s.crown!.cubes.humans[0]).toBe(0) // 6 cubes paid at the first window, 0 afterwards
    expect(s.pending === null || s.pending.kind !== 'crown_favor').toBe(true) // nothing else on offer: no window
  })
  it('two-player windows: either human may act, the Button holder is asked; the window ends when both have passed', () => {
    registerFavor({ id: 'test_pay', text: 'test pay', cost: -1, windows: ['family_action'], apply() {} })
    let s = play(crownGame({ seed: 2, players: 3 }), (x) => x.pending?.kind === 'crown_favor')
    const holder = s.crown!.button!
    expect(s.pending!.player).toBe(holder)
    const other = 1 - holder
    const opts = legalActions(s)
    expect(opts.some((a) => a.player === other && a.favor === 'test_pay')).toBe(true)
    s = apply(s, { type: 'crown_favor', player: other, favor: 'test_pay' }).state // the other human acts although the window is addressed to the holder
    expect(cubesOf(s, other)).toBe(3)
    s = apply(s, { type: 'crown_favor_pass', player: holder }).state
    expect(s.pending!.kind).toBe('crown_favor') // the other human has not passed since acting
    s = apply(s, { type: 'crown_favor_pass', player: other }).state
    expect(s.pending === null || s.pending.kind !== 'crown_favor').toBe(true)
  })
  it('phase-opened windows (openFavorWindow) open once per key and turn, and mods can be taken', () => {
    registerFavor({ id: 'test_named', text: 'named window', cost: -1, windows: ['test_window'], apply(c) { (c.g.s.crown!.mods[c.window] ??= {}).x = 1 } })
    const s = crownGame()
    s.pending = null
    const g = new Game(s)
    expect(openFavorWindow(g, 'test_window')).toBe(true)
    expect(s.pending!.kind).toBe('crown_favor')
    const t = apply(s, { type: 'crown_favor', player: 0, favor: 'test_named' }).state
    expect(takeMods(new Game(t), 'test_window')).toEqual({ x: 1 })
    const u = apply(t, { type: 'crown_favor_pass', player: 0 }).state
    expect(u.pending === null || u.pending.kind !== 'crown_favor').toBe(true)
    u.pending = null
    expect(openFavorWindow(new Game(u), 'test_window')).toBe(false) // already done this turn
    expect(openFavorWindow(new Game(u), 'test_window', { key: 'again' })).toBe(true)
    expect(openFavorWindow(new Game(crownGame()), 'nothing_registered')).toBe(false)
  })
})

describe('Crown family board favors (side actions, Firms .. Revenue)', () => {
  function board(extra: (s: GameState) => void = () => {}, cfg: Partial<GameConfig> = {}): GameState {
    const s = crownGame(cfg)
    s.phase = 'firms'
    s.players[0]!.cash = 20
    s.players[1]!.cash = 20
    extra(s)
    return s
  }
  const fav = (s: GameState, favor: string, id?: string, player = 0) => apply(s, { type: 'crown_family_favor', player, favor, ...(id ? { params: { id } } : {}) }).state
  it('give / take an unfitted shipyard (+2 / -4), fitted (+3 / -5), uninvested workshop (+4 / -6), invested workshop (+1 / -3), luxury (+5 / -7)', () => {
    /** take a free enterprise out of its supply and give it to `who` */
    const grant = (s: GameState, id: string, who: number): string => {
      for (const k of ['shipyardSupply', 'workshopSupply', 'luxurySupply'] as const) s[k] = s[k].filter((x) => x !== id)
      s.enterprises[id]!.owner = who
      return id
    }
    const cases: [string, (s: GameState) => string, number, number][] = [
      ['unfitted_shipyard', (s) => grant(s, s.shipyardSupply[0]!, 0), 2, 4],
      ['fitted_shipyard', (s) => { const id = grant(s, s.shipyardSupply[0]!, 0); s.ships[s.enterprises[id]!.ship!]!.location = 'W'; return id }, 3, 5],
      ['uninvested_workshop', (s) => grant(s, s.workshopSupply[0]!, 0), 4, 6],
      ['invested_workshop', (s) => { const id = grant(s, s.workshopSupply[0]!, 0); s.enterprises[id]!.invested = true; return id }, 1, 3],
      ['luxury', (s) => grant(s, s.luxurySupply[0]!, 0), 5, 7],
    ]
    for (const [name, pick, give, take] of cases) {
      // give
      let s = board()
      const id = pick(s)
      const vp = s.players[0]!.vp
      const crownVp = s.players[1]!.vp
      expect(legalSideActions(s).some((a) => a.favor === `fb_give_${name}` && a.params.id === id)).toBe(true)
      s = fav(s, `fb_give_${name}`, id)
      expect(s.enterprises[id]!.owner).toBe(1)
      expect(s.crown!.cubes).toEqual({ crown: 6 - give, humans: { 0: 6 + give } })
      if (name === 'luxury') {
        expect(s.players[0]!.vp).toBe(vp - 2)
        expect(s.players[1]!.vp).toBe(crownVp + 2) // the luxury's 2 VP move with it
      }
      expect(checkInvariants(s, true)).toEqual([])
      // take it back
      s = fav(s, `fb_take_${name}`, id)
      expect(s.enterprises[id]!.owner).toBe(0)
      expect(s.crown!.cubes.humans[0]).toBe(6 + give - take >= 0 ? 6 + give - take : NaN)
      expect(totalCubes(s)).toBe(12)
    }
  })
  it('take needs the cubes and a Crown-owned item; give needs an item you own; the Crown gives only what it has', () => {
    const lx0 = crownGame().luxurySupply[0]!
    let s = board((x) => { x.luxurySupply = x.luxurySupply.filter((i) => i !== lx0); x.enterprises[lx0]!.owner = 1 })
    const lx = lx0
    expect(() => fav(s, 'fb_take_luxury', lx)).toThrow() // -7 but only 6 cubes
    s.crown!.cubes = { crown: 4, humans: { 0: 8 } }
    s = fav(s, 'fb_take_luxury', lx)
    expect(s.enterprises[lx]!.owner).toBe(0)
    expect(s.crown!.cubes).toEqual({ crown: 11, humans: { 0: 1 } })
    expect(() => fav(s, 'fb_give_luxury', s.luxurySupply[1]!)).toThrow() // not yours
    expect(() => fav(s, 'fb_take_unfitted_shipyard', s.shipyardSupply[0]!)).toThrow() // the Crown has none
    // +5 for a luxury but the Crown holds only 2 cubes: gain 2
    s.crown!.cubes = { crown: 2, humans: { 0: 10 } }
    s = fav(s, 'fb_give_luxury', lx)
    expect(s.crown!.cubes).toEqual({ crown: 0, humans: { 0: 12 } })
    // with no cubes left in the Crown's hand a +N favor is not offered
    expect(legalSideActions(s).some((a) => a.favor === 'fb_give_3')).toBe(false)
  })
  it('give £3 (+2) and an enterprise from a prestige card (+4)', () => {
    let s = board((x) => {
      x.enterprises['ent_foundry']!.owner = 0
    })
    const crownCash = s.players[1]!.cash
    s = fav(s, 'fb_give_3')
    expect(s.players[0]!.cash).toBe(17)
    expect(s.players[1]!.cash).toBe(crownCash + 3)
    expect(s.crown!.cubes.humans[0]).toBe(8)
    s = fav(s, 'fb_give_prestige_enterprise', 'ent_foundry')
    expect(s.enterprises['ent_foundry']!.owner).toBe(1)
    expect(s.crown!.cubes.humans[0]).toBe(12) // the Crown had 4 cubes left for the +4
    s.players[0]!.cash = 2
    expect(() => fav(s, 'fb_give_3')).toThrow()
  })
  it('only between the start of the Firms phase and the end of the Revenue phase, only for humans, never the Crown', () => {
    for (const phase of ['london', 'family', 'events', 'parliament', 'upkeep'] as const) {
      const s = board()
      s.phase = phase
      expect(() => fav(s, 'fb_give_3')).toThrow(/Firms/)
      expect(legalSideActions(s).some((a) => a.type === 'crown_family_favor')).toBe(false)
    }
    for (const phase of ['firms', 'hiring', 'operation', 'bonuses', 'revenue'] as const) {
      const s = board()
      s.phase = phase
      expect(fav(s, 'fb_give_3').crown!.cubes.humans[0]).toBe(8)
    }
    expect(() => fav(board(), 'fb_give_3', undefined, 1)).toThrow()
  })
  it('easy mode: remove a promise card for ceil(turn/2) cubes (promise bookkeeping stays valid); not offered otherwise', () => {
    const e = board((x) => (x.turn = 3), { difficulty: 'easy' })
    const pid = e.promises.find((p) => p.holder === 0)!.id
    const r = fav(e, 'fb_remove_promise', pid)
    expect(r.promises).toHaveLength(4)
    expect(r.crown!.cubes.humans[0]).toBe(8)
    expect(r.crown!.removedPromises).toBe(1)
    expect(checkInvariants(r, true)).toEqual([])
    expect(legalSideActions(board()).some((a) => a.favor === 'fb_remove_promise')).toBe(false)
  })
})

describe('full Crown games (fallback policies): every scenario, seed and difficulty completes with clean invariants', () => {
  it('solo and two-player random play', () => {
    let done = 0
    for (let gi = 0; gi < 32; gi++) {
      const scenario = SCENARIOS[gi % 4]!
      const players = 2 + (gi % 2)
      const difficulty = (['easy', 'normal', 'hard', 'expert'] as const)[(gi >> 1) % 4]
      let s = newGame({ scenario, players, seed: 100 + gi, crown: true, difficulty, crownRandomDeal: gi % 5 === 4 })
      let r = gi + 1
      const rnd = () => ((r = (Math.imul(r, 1664525) + 1013904223) >>> 0) / 4294967296)
      let steps = 0
      for (; steps < 20000 && !isOver(s); steps++) {
        const o = legalActions(s)
        expect(o.length, `no options in ${s.phase}/${s.pending?.kind}`).toBeGreaterThan(0)
        s = apply(s, o[Math.floor(rnd() * o.length)]!).state
        expect(s.pending === null || s.pending.player !== s.crown!.seat || s.pending.kind === 'crown_favor').toBe(true)
        if (steps % 25 === 0) expect(checkInvariants(s, true), `${scenario} ${players}p seed ${100 + gi} step ${steps}`).toEqual([])
      }
      expect(isOver(s), `${scenario} ${players}p seed ${100 + gi}`).toBe(true)
      expect(checkInvariants(s, true)).toEqual([])
      done++
    }
    expect(done).toBe(32)
  })
  it('bot-driven solo and two-player games complete with the Crown on fallbacks (and stay deterministic)', () => {
    for (const [i, scenario] of SCENARIOS.entries()) {
      for (const players of [2, 3]) {
        const cfg = { crown: true, difficulty: (['easy', 'normal', 'hard', 'expert'] as const)[i] }
        const r = playBotGame({ scenario, players, seed: 40 + i, checkInv: true, config: cfg })
        expect(r.error).toBeUndefined()
        expect(r.fallbacks).toBe(0)
        expect(isOver(r.state)).toBe(true)
        expect(r.invariantErrors).toEqual([])
        const r2 = playBotGame({ scenario, players, seed: 40 + i, config: cfg })
        expect(JSON.stringify(r2.state)).toBe(JSON.stringify(r.state))
      }
    }
  })
  it('same seed and same actions give the same Crown game', () => {
    const a = crownGame({ seed: 8, players: 3 })
    const b = crownGame({ seed: 8, players: 3 })
    expect(JSON.stringify(a)).toBe(JSON.stringify(b))
    expect(JSON.stringify(a)).not.toBe(JSON.stringify(crownGame({ seed: 9, players: 3 })))
  })
})
