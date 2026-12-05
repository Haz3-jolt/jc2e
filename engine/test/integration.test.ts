// Cross-module integration (task "wiring"): every contract call site, single sources of truth and shared mechanics.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { apply, legalActions, newGame, run } from '../src/engine.js'
import { Game } from '../src/game.js'
import { checkInvariants } from '../src/invariants.js'
import { PRESTIGE } from '../src/data/index.js'
import { POWER_ADJACENT, enterpriseWindows, powerOf, windowsWithPrizes } from '../src/mech/scoring.js'
import { allShipsCount } from '../src/mech/world.js'
import { FIRM_VP_PER_SHARE, firmVpPerShare } from '../src/phases/econ_firm.js'
import { applyFailureCard, windowsOf as finalWindowsOf } from '../src/phases/final.js'
import { VALUE_HALVES } from '../src/phases/firms_core.js'
import { checkPlay } from '../src/phases/cards_blackmail.js'
import { lawFailedAdvance } from '../src/phases/laws.js'
import { companyExpenses } from '../src/phases/revenue.js'
import { windowItems, totalWindows } from '../src/phases/parliament_util.js'
import type { Action, FirmState, GameState } from '../src/types.js'
import { stateAt } from './helpers.js'

afterEach(() => vi.restoreAllMocks())
const act = (s: GameState, a: Action): GameState => apply(s, a).state
function dice(seq: number[], rest = 4) {
  const q = [...seq]
  vi.spyOn(Game.prototype, 'd6').mockImplementation(() => (q.length ? q.shift()! : rest))
}
const mkFirm = (m: number, o: Partial<FirmState> = {}): FirmState => ({
  manager: m, shares: [m], valueIndex: 0, london: 0, india: 0, dividend: null, strategy: null, tradeInitiative: null, ...o,
})

describe('1. firm Value track has a single source of truth', () => {
  it('econ uses firms VALUE_HALVES: -1, 0, 1/2, 1/2, 1, 1, 1, 1 1/2, 1 1/2, 2', () => {
    expect(FIRM_VP_PER_SHARE).toEqual([-1, 0, 0.5, 0.5, 1, 1, 1, 1.5, 1.5, 2])
    expect(FIRM_VP_PER_SHARE).toEqual(VALUE_HALVES.map((h) => h / 2))
    for (let i = 0; i < 10; i++) expect(firmVpPerShare({ valueIndex: i } as FirmState)).toBe(VALUE_HALVES[i]! / 2)
  })
})

describe('2. firm bid is charged exactly once (at reveal, by the presidency)', () => {
  it('choosing a strategy deducts nothing; the Presidency reveals it and charges the bid once', () => {
    let s = stateAt({ scenario: '1813', players: 4 }, 'firms', 'start', (s) => {
      for (const p of s.players) p.firm = null
      s.court = []
      s.chairmanShare = false
      s.company.deregulated = true
      s.parliament.pm = 0
      s.immatureShares = []
      s.players[2]!.firm = mkFirm(2, { london: 6 })
      const y = Object.values(s.enterprises).find((e) => e.kind === 'shipyard')!
      y.owner = 2
      s.ships[y.ship!]!.location = 'firm:2'
    })
    let n = 0
    while (s.pending?.kind === 'firms_action' && n++ < 50) s = act(s, { type: 'pass', player: s.pending.player! })
    expect(s.pending).toMatchObject({ kind: 'firms_strategy', player: 2 })
    s = act(s, { type: 'sail', player: 2, zone: 'S', bid: 4 })
    expect(s.players[2]!.firm!.london).toBe(6) // not deducted at selection
    expect((s.ext.firms as { revealed: Record<number, boolean> }).revealed[2]).toBe(false) // hidden until revealed

    // reveal in Madras' Operations (zone S)
    const t = stateAt({}, 'operation', 'run', (t) => {
      t.ctx = { idx: 5, sub: {} }
      for (const o of Object.values(t.orders)) (o.closed = false, (o.filled = false), (o.writer = null))
      t.company.deregulated = true
      t.players[2]!.firm = mkFirm(2, { london: 10, strategy: { kind: 'sail', zone: 'S', bid: 4 } })
      t.ships['James']!.location = 'firm:2'
      dice([3, 3, 4, 4]) // the bid roll fails
    })
    vi.restoreAllMocks()
    expect(t.players[2]!.firm!.london).toBe(6) // 10 - 4, once
    expect((t.ext.firms as { revealed: Record<number, boolean> }).revealed[2]).toBe(true)
  })
})

describe('3. events -> econ: Region Loss (p29)', () => {
  function lossSetup() {
    const s = newGame({ scenario: '1758', players: 4, seed: 11 })
    s.pending = null
    s.phase = 'events'
    s.step = 'start'
    s.ctx = {}
    s.ext.events = { forcedFace: 4, forcedEvents: 1 }
    s.events.stack = ['maratha_crisis', 'punjab_crisis', 'delhi_crisis']
    s.events.discard = []
    const g = new Game(s)
    g.goto = (phase) => {
      s.ext.next = phase
      s.phase = 'over'
    }
    s.regions.bengal.unrest = 3
    s.regions.bengal.buildingShip = true
    s.elephant = { region: 'maratha', facing: 'bengal' }
    s.armies.bengal = { commander: 1, pieces: [{ kind: 'officer', owner: 1, exhausted: false }, { kind: 'regiment', exhausted: false }] }
    s.offices.governor_bengal.inPlay = true
    s.offices.governor_bengal.holder = 3
    s.offices.governor_bengal.fatigue = 2
    s.company.standing = 5
    return { s, g }
  }
  it('a lost Governor is reported to econ (noteGovernorLost); buildingShip and the Governor office are cleared', () => {
    const { s, g } = lossSetup()
    dice([1]) // officer rout roll
    run(g)
    vi.restoreAllMocks()
    expect(s.regions.bengal.controlled).toBe(false)
    expect(s.regions.bengal.buildingShip).toBe(false)
    expect(s.offices.governor_bengal).toMatchObject({ inPlay: false, holder: null, fatigue: 0 })
    expect((s.ext.econ as { governorsLost: { turn: number; player: number }[] }).governorsLost).toEqual([{ turn: s.turn, player: 3 }])
  })
  it("'British Despots of India' then costs the lost Governor's owner 2 VP", () => {
    const { s, g } = lossSetup()
    dice([1])
    run(g)
    vi.restoreAllMocks()
    s.players[3]!.vp = 10
    applyFailureCard(new Game(s), 'british_despots_of_india')
    expect(s.players[3]!.vp).toBe(10 - 2)
  })
})

describe('4. parliament -> events: failure effects call the real events helpers', () => {
  it('Relief Demanded failed: Turmoil in every home region, +1 unrest in every Company region', () => {
    const s = newGame({ scenario: '1758', players: 4, seed: 11 })
    const g = new Game(s)
    const before = Object.fromEntries(Object.entries(s.regions).map(([r, v]) => [r, v.unrest]))
    lawFailedAdvance(g, 'law_relief_demanded_for_indian_famine')
    const text = s.log.map((l) => l.text).join('\n')
    for (const r of ['Bombay', 'Madras', 'Bengal']) expect(text).toMatch(new RegExp(`Turmoil in ${r}`, 'i'))
    for (const [r, v] of Object.entries(s.regions)) if (v.controlled) expect(v.unrest).toBe(before[r]! + 1)
  })
  it('War Against France failed: storm die decides, Foreign Invasion strikes the home region of the zone shown', () => {
    const s = newGame({ scenario: '1758', players: 4, seed: 11 })
    const g = new Game(s)
    dice([2, 3]) // storm die 2 = South zone, invasion strength 3
    lawFailedAdvance(g, 'law_war_against_france')
    const text = s.log.map((l) => l.text).join('\n')
    expect(text).toMatch(/Foreign Invasion of Madras: strength 3/)
    expect(text).not.toMatch(/Foreign Invasion of (Bombay|Bengal)/)
  })
  it('no stub storm / invasion contracts remain', async () => {
    const c = (await import('../src/phases/contracts.js')) as Record<string, unknown>
    expect(c.rollStormZones).toBeUndefined()
    expect(c.resolveForeignInvasion).toBeUndefined()
    expect(c.cardsInterrupt).toBeUndefined()
  })
})

describe('5. Royal Protection discard goes through laws.discardPassedLaw', () => {
  it('the law lands in the law discard pile and is logged as discarded', () => {
    const s = stateAt({}, 'revenue', 'start', (s) => {
      for (const a of ['bombay', 'madras', 'bengal'] as const) s.armies[a].pieces = Array.from({ length: 12 }, () => ({ kind: 'regiment', exhausted: false }) as const)
      s.company.passedLaws = ['law_royal_protection']
      s.parliament.lawDiscard = []
      s.company.balance = 3
    })
    expect(s.pending?.kind).toBe('econ_royal_protection')
    const r = act(s, legalActions(s).find((a) => a.type === 'discard_royal_protection')!)
    expect(r.parliament.lawDiscard).toEqual(['law_royal_protection'])
    expect(r.company.passedLaws).not.toContain('law_royal_protection')
    expect(r.log.some((l) => /Royal Protection is discarded/i.test(l.text))).toBe(true)
  })
})

describe("6. cards: Prime Minister's Ear swaps adjacent markers on the Power TREE", () => {
  it('adjacent pairs: top-second, second-each-bottom, bottom-left-bottom-right', () => {
    expect(POWER_ADJACENT.map((p) => p.join('-')).sort()).toEqual(['0-1', '1-2', '1-3', '2-3'])
    const s = stateAt({ players: 4 }, 'london', 'start', (s) => {
      s.players[0]!.blackmail = [{ id: 'bm_prime_ministers_ear', faceUp: false }]
    })
    const g = new Game(s)
    expect(s.phase).toBe('london')
    for (const [a, b] of [[0, 1], [1, 2], [1, 3], [2, 3], [3, 1]] as const) expect(checkPlay(g, 0, 'bm_prime_ministers_ear', { a, b })).toBeNull()
    for (const [a, b] of [[0, 2], [0, 3], [2, 2], [4, 1]] as const) expect(checkPlay(g, 0, 'bm_prime_ministers_ear', { a, b })).not.toBeNull()
    const before = [...s.power.tokens]
    const r = act(s, { type: 'play_blackmail', player: 0, id: 'bm_prime_ministers_ear', a: 1, b: 3 })
    expect(r.power.tokens[1]).toBe(before[3])
    expect(r.power.tokens[3]).toBe(before[1])
    expect(r.power.tokens[0]).toBe(before[0])
  })
})

describe('7. one source of truth for window icons', () => {
  it('Scottish Castle counts 2 in tie-breaks (london/firms/final) and in window tax', () => {
    const s = newGame({ scenario: '1710', players: 4, seed: 11 })
    for (const e of Object.values(s.enterprises)) e.owner = null
    s.enterprises['ent_scottish_castle']!.owner = 1
    Object.values(s.enterprises).find((e) => e.kind === 'luxury')!.owner = 1
    expect(PRESTIGE['ent_scottish_castle']!.windows).toBe(2)
    expect(enterpriseWindows(s, 1)).toBe(3)
    expect(windowsWithPrizes(s, 1)).toBe(3)
    expect(finalWindowsOf(s, 1)).toBe(3)
    expect(totalWindows(s, 1)).toBe(3)
    expect(windowItems(s, 1).reduce((n, x) => n + x.w, 0)).toBe(3)
  })
})

describe('8. China-office ships count as East Indian for expenses', () => {
  it('companyExpenses counts every ship incl. the China office', () => {
    const s = newGame({ scenario: '1710', players: 4, seed: 11 })
    for (const sh of Object.values(s.ships)) sh.location = 'yard'
    s.extraShips = { W: 0, S: 0, E: 0 }
    s.companyShips = { W: 1, S: 0, E: 1 }
    s.offices.superintendent_china.ships = 2
    expect(allShipsCount(s)).toBe(4)
    expect(companyExpenses(s).ships).toBe(4)
  })
})

describe('9. exactly one spouse (Becky Sharp) is worth power', () => {
  it('only Becky Sharp has a power value; powerOf adds it', () => {
    const power = Object.values(PRESTIGE).filter((p) => p.kind === 'spouse' && p.power > 0)
    expect(power.map((p) => [p.id, p.power])).toEqual([['spouse_becky_sharp', 2]])
    const s = newGame({ scenario: '1710', players: 4, seed: 11 })
    const base = powerOf(s, 2)
    s.players[2]!.spouses = ['spouse_mr_rochester']
    expect(powerOf(s, 2)).toBe(base)
    s.players[2]!.spouses = ['spouse_becky_sharp']
    expect(powerOf(s, 2)).toBe(base + 2)
  })
})

describe('integration: invariants', () => {
  it('a fresh game has no invariant errors', () => {
    expect(checkInvariants(newGame({ scenario: '1710', players: 4, seed: 3 }))).toEqual([])
  })
})
