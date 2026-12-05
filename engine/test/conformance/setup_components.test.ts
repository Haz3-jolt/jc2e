// Conformance audit: setup & components (rules p1-9): components, setup steps 1-13, ALL 54 setup cards, the 3 scenario cards,
// concepts (cash flow, presidencies, map reading, empires, Elephant), component limits/proxies, negotiation p8, promise basics, Game End.
// Checklist and verdicts: NOTES/conformance_setup_components.md (item numbers in the test names, e.g. "[C12]").
import { afterEach, describe, expect, it, vi } from 'vitest'
import { apply, legalActions, legalSideActions, newGame, run } from '../../src/engine.js'
import { Game } from '../../src/game.js'
import { checkInvariants } from '../../src/invariants.js'
import { createInitialState } from '../../src/setup.js'
import {
  ALLIANCES, BLACKMAIL, DIAL, DIAL_START, EVENT_TILE_IDS, FAILURE_CARDS, HOME_PORT, LAW_IDS, LIMITS, OFFICE_DEFS, OFFICE_IDS, ORDER_DEFS,
  ORDER_IDS, PRESIDENCY_ZONE, PRESTIGE, PRIZES, PROMISE_KINDS, REGION_DEFS, SCENARIOS, SETUP_CARDS, SHIP_NAMES, STANDING, DEBT,
  ZONE_PRESIDENCY, POWER_AWARD, POWER_START, type SetupCardDef, type SetupItem,
} from '../../src/data/index.js'
import { adjustStanding, piecesOnBoard, supply, sharesOf } from '../../src/mech/basic.js'
import { addRegiment, addTowerLevel, addUnrest, cubesInUse, empireStrength, isDominated, isOpen, isSovereign, regimentSupply, totalTowerLevels, towerSupply, towerOf } from '../../src/mech/world.js'
import { powerOf } from '../../src/mech/scoring.js'
import { attackStrength, unrestValue } from '../../src/phases/events_attack.js'
import { conquer, freeFlagColor, placeElephant, tidyEmpires } from '../../src/phases/events_core.js'
import { powerAward } from '../../src/phases/final.js'
import type { GameState, GameConfig, OfficeId, Presidency, RegionId, ScenarioId } from '../../src/types.js'
import { PRESIDENCIES, REGIONS, SEA_ZONES } from '../../src/types.js'
import { stateAt } from '../helpers.js'

afterEach(() => vi.restoreAllMocks())

const raw = (scenario: ScenarioId, players = 4, seed = 5): GameState => createInitialState({ scenario, players, seed })
const gameOf = (s: GameState) => new Game(s)
/** A running game (first decision pending) with plain-JSON edits applied; side actions are legal at any time. */
const quiet = (cfg: Partial<GameConfig>, mutate: (s: GameState) => void = () => {}): GameState => {
  const s = newGame({ scenario: '1710', players: 4, seed: 5, ...cfg })
  mutate(s)
  return s
}

// ───────────────────────────────────────────────────────────────────────────────
// Independent transcription of ALL 54 setup cards from the printed images
// (Cards/John Company Cards (MiniEuro, Fronts).pdf pages 6-9).  Item DSL:
//   office:<id> share cash:N pm blackmail ship:W|S|E|unfitted workshop luxury writer:<pres> officer:<pres> oit cmdr:<pres>
//   trophy:N prize:VP firm cship
// ───────────────────────────────────────────────────────────────────────────────
const PRINTED: Record<string, string[]> = {
  '1710_base_01': ['office:chairman', 'share', 'cash:1'],
  '1710_base_02': ['office:manager_of_shipping', 'share', 'cash:2'],
  '1710_base_03': ['office:president_bengal', 'share'],
  '1710_base_04': ['office:president_madras', 'share', 'cash:1'],
  '1710_base_05': ['office:president_bombay', 'share', 'cash:1'],
  '1710_base_06': ['pm', 'blackmail'],
  '1710_base_07': ['ship:W', 'cash:4'],
  '1710_base_08': ['cmdr:bombay', 'writer:bombay', 'cash:4'],
  '1710_base_09': ['cmdr:madras', 'writer:madras', 'cash:3'],
  '1710_base_10': ['cmdr:bengal', 'writer:bengal', 'cash:3'],
  '1710_base_11': ['office:director_of_trade', 'ship:S', 'cash:1'],
  '1710_base_12': ['office:military_affairs', 'ship:E', 'cash:1'],
  '1710_extra_01': ['oit', 'oit', 'oit', 'cash:2'],
  '1710_extra_02': ['ship:unfitted', 'ship:unfitted'],
  '1710_extra_03': ['blackmail', 'cash:3'],
  '1710_extra_04': ['share', 'cash:3'],
  '1710_extra_05': ['luxury', 'cash:2'],
  '1710_extra_06': ['blackmail', 'cash:3'],
  '1758_base_01': ['office:chairman', 'share', 'cash:3'],
  '1758_base_02': ['office:manager_of_shipping', 'share', 'ship:E', 'cash:2'],
  '1758_base_03': ['office:president_bengal', 'share', 'cash:2'],
  '1758_base_04': ['office:president_madras', 'workshop', 'officer:bengal'],
  '1758_base_05': ['office:president_bombay', 'share', 'cash:2'],
  '1758_base_06': ['pm', 'blackmail', 'ship:unfitted', 'cash:1'],
  '1758_base_07': ['office:governor_bengal', 'ship:W', 'ship:S'],
  '1758_base_08': ['cmdr:bombay', 'writer:bombay', 'trophy:1', 'cash:4'],
  '1758_base_09': ['cmdr:madras', 'writer:madras', 'trophy:1', 'cash:4'],
  '1758_base_10': ['cmdr:bengal', 'writer:bengal', 'trophy:1', 'cash:4'],
  '1758_base_11': ['office:director_of_trade', 'ship:E', 'cash:2'],
  '1758_base_12': ['office:military_affairs', 'ship:E', 'cash:2'],
  '1758_extra_01': ['oit', 'workshop'],
  '1758_extra_02': ['luxury'],
  '1758_extra_03': ['blackmail', 'cash:3'],
  '1758_extra_04': ['share', 'ship:unfitted'],
  '1758_extra_05': ['luxury'],
  '1758_extra_06': ['blackmail', 'cash:3'],
  '1813_base_01': ['office:chairman', 'share', 'prize:2', 'cash:2'],
  '1813_base_02': ['office:manager_of_shipping', 'share', 'ship:E', 'cash:2'],
  '1813_base_03': ['office:president_bengal', 'share', 'officer:bengal', 'cash:3'],
  '1813_base_04': ['office:president_madras', 'share', 'cmdr:bengal', 'cash:3'],
  '1813_base_05': ['office:president_bombay', 'share', 'prize:2', 'ship:unfitted'],
  '1813_base_06': ['pm', 'blackmail', 'ship:W'],
  '1813_base_07': ['office:governor_general', 'ship:S', 'cash:1'],
  '1813_base_08': ['office:military_affairs', 'writer:madras', 'cmdr:madras', 'trophy:2'],
  '1813_base_09': ['writer:bengal', 'officer:bengal', 'firm'],
  '1813_base_10': ['cmdr:bombay', 'writer:bombay', 'ship:W', 'cash:4'],
  '1813_base_11': ['workshop', 'workshop'],
  '1813_base_12': ['office:superintendent_china', 'cship', 'ship:E', 'workshop'],
  '1813_extra_01': ['ship:unfitted', 'workshop', 'cash:3'],
  '1813_extra_02': ['ship:unfitted', 'ship:unfitted', 'cash:4'],
  '1813_extra_03': ['share', 'share', 'cash:2'],
  '1813_extra_04': ['luxury', 'cash:2'],
  '1813_extra_05': ['workshop', 'workshop'],
  '1813_extra_06': ['blackmail', 'blackmail', 'cash:2'],
}
function dsl(it: SetupItem): string {
  switch (it.kind) {
    case 'office': return `office:${it.office}`
    case 'company_share': return 'share'
    case 'cash': return `cash:${it.amount}`
    case 'prime_minister': return 'pm'
    case 'blackmail': return 'blackmail'
    case 'shipyard': return `ship:${it.ship}`
    case 'workshop': return 'workshop'
    case 'luxury': return 'luxury'
    case 'writer': return `writer:${it.presidency}`
    case 'officer': return `officer:${it.army}`
    case 'officer_in_training': return 'oit'
    case 'commander': return `cmdr:${it.army}`
    case 'trophy': return `trophy:${it.n}`
    case 'prize': return `prize:${it.vp}`
    case 'private_firm': return 'firm'
    case 'company_ship': return 'cship'
  }
}
const cardItems = (c: SetupCardDef) => c.items.map(dsl).sort()

/** Expected per-player summary from a list of dealt cards. */
interface Sum {
  cash: number; vp: number; trophies: number; shares: number; blackmail: number; workshops: number; ships: string[]
  offices: string[]; writers: Record<string, number>; officers: Record<string, number>; oit: number; cmdr: string[]; pm: boolean
  prizes: number[]; firm: boolean; cship: number
}
function expectedSum(cards: SetupCardDef[]): Sum {
  const out: Sum = { cash: 0, vp: 0, trophies: 0, shares: 0, blackmail: 0, workshops: 0, ships: [], offices: [], writers: {}, officers: {}, oit: 0, cmdr: [], pm: false, prizes: [], firm: false, cship: 0 }
  for (const c of cards) for (const it of c.items) {
    switch (it.kind) {
      case 'office': out.offices.push(it.office); break
      case 'company_share': out.shares++; break
      case 'cash': out.cash += it.amount; break
      case 'prime_minister': out.pm = true; break
      case 'blackmail': out.blackmail++; break
      case 'shipyard': out.ships.push(String(it.ship)); break
      case 'workshop': out.workshops++; break
      case 'luxury': out.vp += 2; break
      case 'writer': out.writers[it.presidency] = (out.writers[it.presidency] ?? 0) + 1; break
      case 'officer': out.officers[it.army] = (out.officers[it.army] ?? 0) + 1; break
      case 'officer_in_training': out.oit++; break
      case 'commander': out.cmdr.push(it.army); break
      case 'trophy': out.trophies += it.n; break
      case 'prize': out.prizes.push(it.vp); out.vp += it.vp; break
      case 'private_firm': out.firm = true; break
      case 'company_ship': out.cship++; break
    }
  }
  return out
}
function actualSum(s: GameState, p: number): Sum {
  const pl = s.players[p]!
  const ships: string[] = []
  for (const e of Object.values(s.enterprises)) if (e.kind === 'shipyard' && e.owner === p) ships.push(s.ships[e.ship!]!.location === 'yard' ? 'unfitted' : s.ships[e.ship!]!.location)
  const writers: Record<string, number> = {}
  for (const pr of PRESIDENCIES) { const n = s.writers[pr].filter((x) => x === p).length; if (n) writers[pr] = n }
  const officers: Record<string, number> = {}
  for (const pr of PRESIDENCIES) { const n = s.armies[pr].pieces.filter((x) => x.kind === 'officer' && x.owner === p).length; if (n) officers[pr] = n }
  const prizes: number[] = []
  s.prizes.forEach((pz, i) => pz.filter((x) => x === p).forEach(() => prizes.push(PRIZES[i]!.vp)))
  return {
    cash: pl.cash, vp: pl.vp, trophies: pl.trophies, shares: sharesOf(s, p), blackmail: pl.blackmail.length,
    workshops: Object.values(s.enterprises).filter((e) => e.kind === 'workshop' && e.owner === p).length, ships,
    offices: (Object.keys(s.offices) as OfficeId[]).filter((o) => s.offices[o].holder === p),
    writers, officers, oit: s.officersInTraining.filter((x) => x === p).length,
    cmdr: PRESIDENCIES.filter((a) => s.armies[a].commander === p), pm: s.parliament.pm === p, prizes,
    firm: !!pl.firm, cship: s.offices.superintendent_china.holder === p ? s.offices.superintendent_china.ships : 0,
  }
}
const norm = (x: Sum): Sum => ({ ...x, ships: [...x.ships].sort(), offices: [...x.offices].sort(), cmdr: [...x.cmdr].sort(), prizes: [...x.prizes].sort() })

// ═══════════════════════════════════════════════════════════════════════════════
describe('setup cards: data equals the printed cards (54 cards)', () => {
  it('[S1] exactly 54 setup cards: 3 scenarios x (12 base + 6 extra) (rules p3: 18 per scenario)', () => {
    expect(SETUP_CARDS).toHaveLength(54)
    for (const sc of ['1710', '1758', '1813'] as const) {
      expect(SETUP_CARDS.filter((c) => c.scenario === sc && !c.extra)).toHaveLength(12)
      expect(SETUP_CARDS.filter((c) => c.scenario === sc && c.extra)).toHaveLength(6)
    }
    expect(Object.keys(PRINTED)).toHaveLength(54)
  })
  for (const [id, items] of Object.entries(PRINTED)) {
    it(`[S2] ${id} items/cash/ships/regions/officers match the printed card`, () => {
      const c = SETUP_CARDS.find((x) => x.id === id)
      expect(c, id).toBeTruthy()
      expect(cardItems(c!)).toEqual([...items].sort())
      expect(c!.extra).toBe(id.includes('_extra_'))
    })
  }
})

describe('setup: dealing the setup cards (rules p5)', () => {
  const scen: ('1710' | '1758' | '1813')[] = ['1710', '1758', '1813']
  for (const sc of scen) {
    for (const n of [3, 4, 5, 6]) {
      it(`[S3] ${sc}, ${n} players: base cards always used, +3 extras at 5, +6 at 6, dealt evenly, each player gets everything on their cards`, () => {
        let deck: SetupCardDef[] | null = null
        const real = Game.prototype.shuffle
        vi.spyOn(Game.prototype, 'shuffle').mockImplementation(function (this: Game, a: unknown[]): any {
          const r = real.call(this, a)
          if (r.length >= 12 && (r as any)[0]?.items && (r as any)[0]?.scenario === sc) deck = r as unknown as SetupCardDef[]
          return r
        } as any)
        const s = raw(sc, n, 31)
        vi.restoreAllMocks()
        expect(deck).not.toBeNull()
        const d = deck!
        const extras = n === 5 ? 3 : n === 6 ? 6 : 0
        expect(d.length).toBe(12 + extras)
        expect(d.filter((c) => !c.extra)).toHaveLength(12)
        expect(d.filter((c) => c.extra)).toHaveLength(extras)
        expect(new Set(d.map((c) => c.id)).size).toBe(d.length) // no card twice
        expect(d.every((c) => c.scenario === sc)).toBe(true) // only the matching scenario's cards
        const per = d.length / n
        expect(Number.isInteger(per)).toBe(true) // evenly
        for (let p = 0; p < n; p++) {
          const mine = d.slice(p * per, (p + 1) * per)
          const want = expectedSum(mine)
          const got = actualSum(s, p)
          // the Chairman's piece sits in the Chairman slot and IS one of the Company shares (AMBIGUOUS, see notes [S9])
          expect(norm(got), `player ${p}`).toEqual(norm(want))
        }
        expect(checkInvariants(s, true)).toEqual([])
      })
    }
  }
  it('[S4] the 6 extra cards used at 5 players are a random 3 of the 6 (varies with the seed, always extras of the scenario)', () => {
    const seen = new Set<string>()
    for (let seed = 1; seed <= 12; seed++) {
      const s = raw('1710', 5, seed)
      // cash identifies extras: 2,0,3,3,2,3 (oit/ship/bm/share/lux/bm)
      seen.add(`${s.officersInTraining.length}:${Object.values(s.enterprises).filter((e) => e.kind === 'luxury' && e.owner !== null).length}`)
    }
    expect(seen.size).toBeGreaterThan(1)
  })
  it('[S5] player-count restriction: 3-6 players only (Crown seat not part of this engine)', () => {
    expect(() => raw('1710', 2)).toThrow()
    expect(() => raw('1710', 7)).toThrow()
  })
  it('[S6] a different seed deals different cards; the same seed the same (deterministic)', () => {
    const a = raw('1710', 4, 1), b = raw('1710', 4, 1), c = raw('1710', 4, 2)
    expect(JSON.stringify(a)).toBe(JSON.stringify(b))
    expect(JSON.stringify(a.players.map((p) => p.cash))).not.toBe(JSON.stringify(c.players.map((p) => p.cash)))
  })
  it('[S7] luxury at setup: +2 VP each (family VP marker starts at 0, then +2 per starting luxury)', () => {
    for (let seed = 1; seed < 30; seed++) {
      const s = raw('1710', 6, seed) // 6 players: extra_05 (luxury) is always in
      const owner = Object.values(s.enterprises).find((e) => e.kind === 'luxury' && e.owner !== null)!.owner!
      expect(s.players[owner]!.vp).toBe(2)
      for (const p of s.players) if (p.id !== owner) expect(p.vp).toBe(0)
    }
  })
  it('[S8] shipyard with a sea-zone anchor puts the MATCHING ship in that zone; unfitted ships stay on the shipyard', () => {
    const s = raw('1758', 6, 3)
    const fitted = Object.values(s.enterprises).filter((e) => e.kind === 'shipyard' && e.owner !== null)
    for (const e of fitted) {
      const loc = s.ships[e.ship!]!.location
      expect(['yard', 'W', 'S', 'E']).toContain(loc)
      expect(s.ships[e.ship!]!.fatigued).toBe(false)
    }
    // 1758 six players: ships W,S (gov), E (mgr), E (DoT), E (mil), unfitted (pm), unfitted (extra_04)
    const locs = fitted.map((e) => s.ships[e.ship!]!.location).sort()
    expect(locs.filter((l) => l === 'E')).toHaveLength(3)
    expect(locs.filter((l) => l === 'W')).toHaveLength(1)
    expect(locs.filter((l) => l === 'S')).toHaveLength(1)
    expect(locs.filter((l) => l === 'yard')).toHaveLength(2)
  })
  it('[S9] AMBIGUOUS: the Chairman card (office + share icon) yields ONE piece: the Chairman-slot piece which still counts as a Company share', () => {
    const s = raw('1710', 4, 4)
    const ch = s.chairman!
    expect(s.chairmanShare).toBe(true)
    expect(s.offices.chairman.holder).toBe(ch)
    expect(sharesOf(s, ch)).toBe(1 + s.court.filter((x) => x === ch).length)
    // 1710 base: 5 share icons (Chairman, Manager, 3 Presidents) = 5 Company shares incl. the Chairman slot (rules p15 example "5 shares")
    expect(s.court.length + 1).toBe(5)
    for (const p of s.players) expect(piecesOnBoard(s, p.id)).toBeLessThanOrEqual(18)
  })
  it('[S10] blackmail cards on setup cards are dealt facedown and come from the blackmail deck (never duplicated, never also in the London display)', () => {
    for (let seed = 1; seed < 10; seed++) {
      const s = raw('1813', 6, seed)
      const held = s.players.flatMap((p) => p.blackmail)
      expect(held.every((b) => !b.faceUp)).toBe(true)
      const ids = [...held.map((b) => b.id), ...s.londonDisplay.filter((c) => BLACKMAIL[c]), ...s.prestigeDeck.filter((c) => BLACKMAIL[c])]
      expect(new Set(ids).size).toBe(ids.length)
      expect(ids).toHaveLength(Object.keys(BLACKMAIL).length) // all 10 accounted for
    }
  })
  it('[S11] private firm on a 1813 card: 1 share (the dealt player) and £8 in the firm London treasury (family cash untouched)', () => {
    let found = 0
    for (let seed = 1; seed < 8; seed++) {
      const s = raw('1813', 4, seed)
      const owner = s.players.find((p) => p.firm)!
      expect(owner.firm!.shares).toEqual([owner.id])
      expect(owner.firm!.manager).toBe(owner.id)
      expect(owner.firm!.london).toBe(8)
      expect(owner.firm!.india).toBe(0)
      expect(s.players.filter((p) => p.firm)).toHaveLength(1)
      found++
    }
    expect(found).toBe(7)
  })
  it('[S12] S. of Trade in China card: office holder + 1 Company ship in the China office (1813 only)', () => {
    const s = raw('1813', 4, 2)
    expect(s.offices.superintendent_china.holder).not.toBeNull()
    expect(s.offices.superintendent_china.ships).toBe(1)
    expect(s.offices.superintendent_china.inPlay).toBe(true)
    // the starting "1 Company Ship in each sea zone" is separate
    expect(s.companyShips).toEqual({ W: 1, S: 1, E: 1 })
  })
  it('[S13] "Prize worth 2": the family member sits in the VP-2 prize box and the VP marker moves +2', () => {
    const s = raw('1813', 4, 2)
    const i = PRIZES.findIndex((p) => p.vp === 2)
    expect(s.prizes[i]!.length).toBe(2) // base_01 and base_05
    for (const o of s.prizes[i]!) expect(s.players[o]!.vp).toBeGreaterThanOrEqual(2)
  })
  it('[S14] officers on cards go to the Army box named; officers-in-training to the OiT box; commanders to the Army slot with NO office card', () => {
    const s = raw('1710', 6, 9)
    expect(s.officersInTraining.length).toBe(3)
    for (const a of PRESIDENCIES) expect(s.armies[a].commander).not.toBeNull()
    expect(OFFICE_IDS.some((o) => /commander/.test(o))).toBe(false)
  })
})

// ═══════════════════════════════════════════════════════════════════════════════
describe('setup steps 1-13 (rules p4-5)', () => {
  it('[T2] step 2: India event tiles (20) are shuffled: all 20, random order, differs by seed', () => {
    const a = raw('1710', 4, 1), b = raw('1710', 4, 2)
    expect([...a.events.stack].sort()).toEqual([...EVENT_TILE_IDS].sort())
    expect(a.events.stack).toHaveLength(20)
    expect(a.events.discard).toHaveLength(0)
    expect(a.events.stack).not.toEqual(b.events.stack)
    expect(a.events.stack).not.toEqual(EVENT_TILE_IDS) // shuffled, not catalogue order
  })
  it('[T3] step 3: local alliances sit in the Army boxes where listed (unpurchased)', () => {
    const s = raw('1710')
    const where = (id: string) => PRESIDENCIES.find((a) => s.armies[a].pieces.some((p) => p.kind === 'alliance' && p.id === id))
    expect(ALLIANCES).toHaveLength(7)
    expect(where('rajput_prince')).toBe('bombay'); expect(where('sikhs')).toBe('bombay')
    expect(where('nizam')).toBe('madras'); expect(where('arcot')).toBe('madras')
    expect(where('awadh')).toBe('bengal'); expect(where('jagat_seths')).toBe('bengal'); expect(where('orissa')).toBe('bengal')
    for (const a of PRESIDENCIES) for (const p of s.armies[a].pieces) if (p.kind === 'alliance') expect(p.exhausted).toBe(true)
    // printed strengths and costs (setup page 5 sample + alliance pieces): Rajput 3/£5, Sikhs 2/£3, Nizam 2/£3, Arcot 2/£4 (map p5 label), Awadh 2/£4, Seths 2/£4, Orissa 1/£2
    const m = Object.fromEntries(ALLIANCES.map((a) => [a.id, [a.strength, a.cost]]))
    expect(m).toEqual({ rajput_prince: [3, 5], sikhs: [2, 3], nizam: [2, 3], arcot: [2, 4], awadh: [2, 4], jagat_seths: [2, 4], orissa: [1, 2] })
  })
  it('[T4] step 4: Company Balance marker on 5 in every scenario', () => {
    for (const sc of ['1710', '1758', '1813', 'long_1710'] as ScenarioId[]) expect(raw(sc).company.balance).toBe(5)
  })
  it('[T5] step 5: the four power tokens start on their indicated spaces (Social 2, Company share 1, Shipping 0, Manufacturing 0)', () => {
    const s = raw('1710')
    expect(s.power.tokens).toEqual(['social', 'company_share', 'shipping', 'manufacturing'])
    expect(POWER_START).toEqual(['social', 'company_share', 'shipping', 'manufacturing'])
  })
  it('[T6] step 6: one family set per player (18 pieces, 5 promise cards); VP marker on 0 (before luxuries/prizes); Opportunity marker unplaced', () => {
    for (const n of [3, 4, 5, 6]) {
      const s = raw('1710', n, 3)
      expect(s.players).toHaveLength(n)
      expect(s.promises).toHaveLength(5 * n)
      for (const p of s.players) {
        const mine = s.promises.filter((c) => c.guarantor === p.id)
        expect(mine.map((c) => c.kind).sort()).toEqual([...PROMISE_KINDS].sort())
        expect(mine.every((c) => c.holder === p.id)).toBe(true)
        expect(supply(s, p.id) + piecesOnBoard(s, p.id)).toBe(18)
        expect(p.opportunity).toBeNull()
        expect(p.firm).toBeNull()
      }
    }
    const s = raw('1710', 3) // no luxuries/prizes in 1710 base cards: everyone's VP marker is on 0
    for (const p of s.players) expect(p.vp).toBe(0)
  })
  it('[T7] step 7: tower levels (20), domes (8), flags (3 sets) near the board: supply derived; dome iff region not Company-controlled', () => {
    expect(LIMITS.towerLevels).toBe(20)
    expect(LIMITS.flags).toBe(3)
    expect(REGIONS).toHaveLength(8)
    for (const sc of ['1710', '1758', '1813'] as ScenarioId[]) {
      const s = raw(sc)
      expect(totalTowerLevels(s)).toBeLessThanOrEqual(20)
      expect(towerSupply(s)).toBe(20 - totalTowerLevels(s))
      for (const r of REGIONS) {
        const reg = s.regions[r]
        if (reg.controlled) expect(reg.tower).toBe(0) // domeless: no tower levels
      }
    }
  })
  it('[T9] step 9: every loot token sits in its matching region, £ side up (Company-controlled regions carry theirs on the Presidency)', () => {
    for (const sc of ['1710', '1758', '1813'] as ScenarioId[]) {
      const s = raw(sc)
      for (const r of REGIONS) expect(s.regions[r].loot).toBe(s.regions[r].controlled ? 'controlled' : 'loot')
    }
    // the printed £ values on the tokens (loot_source: Punjab 6, Delhi 8, Bengal 6, Bombay 4, Maratha 3, Mysore 5, Madras 5, Hyderabad 7)
    expect(Object.fromEntries(REGIONS.map((r) => [r, REGION_DEFS[r].lootValue]))).toEqual({ punjab: 6, delhi: 8, bengal: 6, bombay: 4, maratha: 3, mysore: 5, madras: 5, hyderabad: 7 })
  })
  it('[T10] step 10: scenario sets turn marker, final turn, PM dial arm (matching date) and recommended player counts', () => {
    const expectTurn: Record<ScenarioId, [number, number]> = { '1710': [1, 5], '1758': [3, 7], '1813': [5, 8], long_1710: [1, 8] }
    for (const sc of Object.keys(expectTurn) as ScenarioId[]) {
      const s = raw(sc)
      expect([s.turn, s.finalTurn]).toEqual(expectTurn[sc])
      const mark = DIAL[s.parliament.dial]!.scenarioMark
      expect(mark).toBe(sc === 'long_1710' ? '1710' : sc)
    }
    expect(DIAL_START).toEqual({ '1710': 11, '1758': 3, '1813': 7, long_1710: 11 })
  })
  it('[T10b] Long 1710 begins identically to 1710 (same cards, regions, tracks) but runs to turn 8 and offers Deregulation', () => {
    const a = raw('1710', 4, 8), b = raw('long_1710', 4, 8)
    const strip = (s: GameState) => { const c = JSON.parse(JSON.stringify(s)); delete c.finalTurn; delete c.config; return c }
    expect(strip(a)).toEqual(strip(b))
    expect(SCENARIOS.long_1710.finalTurn).toBe(8)
    expect(SCENARIOS.long_1710.deregulationVote).toBe(true)
    expect(SCENARIOS['1710'].deregulationVote).toBe(false)
  })
  it('[T11] step 11: office cards not given out are vacant (in the Vacant Offices box when in play, otherwise set aside)', () => {
    const s = raw('1710', 3, 6) // 3 players: all 12 base cards dealt
    for (const o of ['chairman', 'manager_of_shipping', 'military_affairs', 'director_of_trade', 'president_bombay', 'president_madras', 'president_bengal'] as OfficeId[]) expect(s.offices[o].holder).not.toBeNull()
    for (const o of ['superintendent_china', 'governor_general'] as OfficeId[]) expect(s.offices[o]).toMatchObject({ inPlay: false, holder: null })
    for (const r of REGIONS) expect(s.offices[`governor_${r}` as OfficeId]).toMatchObject({ inPlay: false, holder: null })
    const s2 = raw('1758', 4, 2)
    // 1758: Bengal is Company-controlled: its Governor office is in play (card base_07 seats it)
    expect(s2.offices.governor_bengal.inPlay).toBe(true)
    expect(s2.offices.governor_bengal.holder).not.toBeNull()
  })
  it('[T12] step 12: London Season Display = 3 cards from the shuffled prestige+blackmail deck; prestige faceup, blackmail facedown (hidden)', () => {
    for (let seed = 1; seed < 15; seed++) {
      const s = raw('1710', 4, seed)
      expect(s.londonDisplay).toHaveLength(3)
      const all = [...s.londonDisplay, ...s.prestigeDeck, ...s.players.flatMap((p) => p.blackmail.map((b) => b.id))]
      expect(new Set(all).size).toBe(30) // 20 prestige + 10 blackmail, nothing duplicated or lost
      expect(all.filter((c) => PRESTIGE[c])).toHaveLength(20)
      expect(all.filter((c) => BLACKMAIL[c])).toHaveLength(10)
    }
    // the deck is shuffled: prestige and blackmail interleave and the order depends on the seed
    const a = raw('1710', 4, 1), b = raw('1710', 4, 2)
    expect(a.prestigeDeck).not.toEqual(b.prestigeDeck)
  })
  it('[T13] step 13: remaining law cards (26 less passed laws, Deregulation and the Governor General law where set aside) shuffled as the deck', () => {
    expect(LAW_IDS).toHaveLength(26)
    const s = raw('1710')
    expect(s.parliament.lawDeck).toHaveLength(26 - 1 - 1) // Royal Protection passed; Deregulation card only used in some scenarios
    expect(s.parliament.lawDeck).not.toContain('law_royal_protection')
    expect(s.parliament.lawDeck).not.toContain('law_deregulation')
    const s58 = raw('1758')
    expect(s58.parliament.lawDeck).toHaveLength(26 - 1 - 1)
    expect(s58.parliament.lawDeck).not.toContain('law_calico_acts')
    const s13 = raw('1813')
    expect(s13.parliament.lawDeck).toHaveLength(26 - 3 - 1) // MilOversight, Deregulation, Calico passed; Governor General law back in the box
    for (const l of ['law_military_oversight', 'law_deregulation', 'law_calico_acts', 'law_governor_general']) expect(s13.parliament.lawDeck).not.toContain(l)
    expect([...raw('1710', 4, 1).parliament.lawDeck]).not.toEqual([...raw('1710', 4, 2).parliament.lawDeck])
    expect(s.parliament.lawDiscard).toEqual([])
    expect(s.parliament.current).toBeNull()
  })
})

// ═══════════════════════════════════════════════════════════════════════════════
// Scenario cards (Bridge Cards fronts p9 text + backs p9 Situation in India maps)
// ═══════════════════════════════════════════════════════════════════════════════
type RegionPrint = { tower: number; flag: 'capital' | RegionId | null; closed: string[]; controlled?: Presidency }
const MAP: Record<'1710' | '1758' | '1813', Record<RegionId, RegionPrint>> = {
  '1710': {
    punjab: { tower: 0, flag: 'delhi', closed: ['punjab_1'] },
    delhi: { tower: 1, flag: 'capital', closed: ['delhi_2', 'delhi_3'] }, // the east £5 and the £3; top £5 open
    bengal: { tower: 1, flag: null, closed: [] },
    maratha: { tower: 2, flag: 'delhi', closed: ['maratha_2'] }, // the £3
    bombay: { tower: 1, flag: null, closed: ['bombay_2'] }, // the middle £3
    hyderabad: { tower: 1, flag: null, closed: ['hyderabad_1'] },
    mysore: { tower: 1, flag: null, closed: [] },
    madras: { tower: 1, flag: null, closed: ['madras_2'] }, // the £4
  },
  '1758': {
    punjab: { tower: 1, flag: 'delhi', closed: ['punjab_1'] },
    delhi: { tower: 1, flag: 'capital', closed: ['delhi_2', 'delhi_3'] },
    bengal: { tower: 0, flag: null, closed: [], controlled: 'bengal' },
    maratha: { tower: 2, flag: null, closed: [] },
    bombay: { tower: 2, flag: null, closed: [] },
    hyderabad: { tower: 1, flag: null, closed: ['hyderabad_1'] },
    mysore: { tower: 2, flag: null, closed: ['mysore_2'] }, // the £6
    madras: { tower: 1, flag: null, closed: ['madras_1', 'madras_2'] },
  },
  '1813': {
    punjab: { tower: 2, flag: null, closed: ['punjab_1'] },
    delhi: { tower: 1, flag: null, closed: ['delhi_2', 'delhi_3'] },
    bengal: { tower: 0, flag: null, closed: ['bengal_1', 'bengal_2'], controlled: 'bengal' },
    maratha: { tower: 2, flag: null, closed: ['maratha_2'] },
    bombay: { tower: 0, flag: null, closed: [], controlled: 'bombay' },
    hyderabad: { tower: 1, flag: null, closed: [] },
    mysore: { tower: 2, flag: null, closed: [] },
    madras: { tower: 0, flag: null, closed: ['madras_2'], controlled: 'madras' },
  },
}
describe('scenario cards (Bridge Cards fronts/backs page 9)', () => {
  for (const sc of ['1710', '1758', '1813'] as const) {
    it(`[N1-${sc}] "Situation in India" map: towers, flags, closed orders, control tokens, unrest 0`, () => {
      const s = raw(sc)
      const caps = REGIONS.filter((r) => MAP[sc][r].flag === 'capital')
      for (const r of REGIONS) {
        const want = MAP[sc][r]
        const reg = s.regions[r]
        expect(reg.tower, `${sc} ${r} tower`).toBe(want.tower)
        expect(reg.unrest).toBe(0)
        expect(reg.controlled, `${sc} ${r} controlled`).toBe(!!want.controlled)
        expect(reg.presidency).toBe(want.controlled ?? null)
        expect(reg.buildingShip).toBe(false)
        if (want.flag === null) expect(reg.flag).toBeNull()
        else if (want.flag === 'capital') expect(reg.flag?.kind).toBe('capital')
        else expect(reg.flag).toMatchObject({ kind: 'dominated', capital: want.flag })
        const closed = ORDER_IDS.filter((o) => REGION_DEFS[r].orders.includes(o) && s.orders[o]!.closed).sort()
        expect(closed, `${sc} ${r} closed`).toEqual([...want.closed].sort())
      }
      // all closed orders are exactly those printed; no filled tokens or writers on the map at start
      expect(Object.values(s.orders).filter((o) => o.closed).length).toBe(REGIONS.reduce((n, r) => n + MAP[sc][r].closed.length, 0))
      for (const o of Object.values(s.orders)) { expect(o.filled).toBe(false); expect(o.writer).toBeNull() }
      // dominated flags share the colour of their capital
      for (const r of REGIONS) { const f = s.regions[r].flag; if (f?.kind === 'dominated') expect(f.color).toBe(s.regions[f.capital]!.flag!.color) }
      expect(caps.length).toBeLessThanOrEqual(1)
    })
  }
  it('[N2] closed orders by printed £ value (card back): 1710 Punjab 7; Delhi 5 and 3; Maratha 3; Bombay 3; Hyderabad 7; Madras 4', () => {
    const vals = (sc: ScenarioId, r: RegionId) => REGION_DEFS[r].orders.filter((o) => raw(sc).orders[o]!.closed).map((o) => ORDER_DEFS[o]!.value).sort()
    expect(vals('1710', 'punjab')).toEqual([7]); expect(vals('1710', 'delhi')).toEqual([3, 5]); expect(vals('1710', 'maratha')).toEqual([3])
    expect(vals('1710', 'bombay')).toEqual([3]); expect(vals('1710', 'hyderabad')).toEqual([7]); expect(vals('1710', 'madras')).toEqual([4])
    expect(vals('1758', 'mysore')).toEqual([6]); expect(vals('1758', 'madras')).toEqual([4, 5])
    expect(vals('1813', 'bengal')).toEqual([5, 6]); expect(vals('1813', 'madras')).toEqual([4])
    // the middle (maratha-linked) Bombay £3 is bombay_2; the northern £3 (bombay_1, linked to Punjab/Delhi) stays open in 1710
    expect(raw('1710').orders['bombay_1']!.closed).toBe(false)
  })
  it('[N3] Elephant positions: 1710 Maratha->Delhi (Maratha tail), 1758 Delhi->Bengal, 1813 Mysore->Madras; always in play', () => {
    expect(raw('1710').elephant).toEqual({ region: 'maratha', facing: 'delhi' })
    expect(raw('long_1710').elephant).toEqual({ region: 'maratha', facing: 'delhi' })
    expect(raw('1758').elephant).toEqual({ region: 'delhi', facing: 'bengal' })
    expect(raw('1813').elephant).toEqual({ region: 'mysore', facing: 'madras' })
    for (const sc of ['1710', '1758', '1813'] as ScenarioId[]) {
      const s = raw(sc)
      const nb = REGION_DEFS[s.elephant.region].neighborsClockwise
      expect(nb).toContain(s.elephant.facing!) // faces a real neighbour
    }
  })
  it('[N4] Elephant meaning (p7): border between regions = Invasion by the tail region; faces its dominator or sits mid-region = Rebellion', () => {
    const s = raw('1710')
    // Maratha (dominated by Delhi) faces Delhi, its sovereign: an impending REBELLION
    expect(isDominated(s, 'maratha')).toBe(true)
    expect(s.regions.maratha.flag).toMatchObject({ kind: 'dominated', capital: s.elephant.facing })
    // 1758 Delhi (sovereign) faces Bengal (Company): an impending INVASION
    const s58 = raw('1758')
    expect(isSovereign(s58, s58.elephant.region)).toBe(true)
    expect(s58.regions[s58.elephant.facing!].controlled).toBe(true)
    // 1813 Mysore (sovereign, no flag) faces Madras: INVASION
    const s13 = raw('1813')
    expect(isSovereign(s13, 'mysore')).toBe(true)
    // placing the Elephant in a Company-controlled region = centre of the region (Rebellion)
    const g = gameOf(s13)
    placeElephant(g, 'madras', null)
    expect(s13.elephant).toEqual({ region: 'madras', facing: null })
    // in a dominated region it faces the dominating (capital) region
    const g2 = gameOf(s)
    placeElephant(g2, 'maratha', null)
    expect(s.elephant).toEqual({ region: 'maratha', facing: 'delhi' })
  })
  it('[N5] 1710 card: Standing above £10 expectations, Debt 0, £3 in every Company treasury, Royal Protection passed, 1 regiment per Army, no Company ships', () => {
    const s = raw('1710')
    expect(STANDING.expectations[s.company.standing]).toBe(10)
    expect(s.company.debt).toBe(0)
    for (const o of OFFICE_IDS) expect(s.offices[o].treasury).toBe(s.offices[o].inPlay && OFFICE_DEFS[o].hasTreasury ? 3 : 0)
    // the offices with a treasury box: DoT, Manager of Shipping, 3 Presidents (Chairman, Military Affairs (p19: no funds), Governors and China hold no cash)
    expect(OFFICE_IDS.filter((o) => OFFICE_DEFS[o].hasTreasury && s.offices[o].inPlay).sort()).toEqual(['director_of_trade', 'manager_of_shipping', 'president_bengal', 'president_bombay', 'president_madras'])
    expect(s.company.passedLaws).toEqual(['law_royal_protection'])
    for (const a of PRESIDENCIES) expect(s.armies[a].pieces.filter((p) => p.kind === 'regiment')).toHaveLength(1)
    expect(s.companyShips).toEqual({ W: 0, S: 0, E: 0 })
    expect(s.offices.superintendent_china.ships).toBe(0)
    expect(s.company.deregulated).toBe(false)
    expect(s.company.chinaOpen).toBe(false)
    expect(s.company.shareValue).toBe(1) // Court share token on its printed (+1/-1) side
  })
  it('[N6] 1758 card: Standing above £12, Debt 3, £4 in every treasury, Calico Acts passed, 1 regiment per Army, 1 Company ship in East Indian, Bengal control token', () => {
    const s = raw('1758')
    expect(STANDING.expectations[s.company.standing]).toBe(12)
    expect(s.company.debt).toBe(3)
    for (const o of OFFICE_IDS) expect(s.offices[o].treasury).toBe(s.offices[o].inPlay && OFFICE_DEFS[o].hasTreasury ? 4 : 0)
    expect(s.company.passedLaws).toEqual(['law_calico_acts'])
    for (const a of PRESIDENCIES) expect(s.armies[a].pieces.filter((p) => p.kind === 'regiment')).toHaveLength(1)
    expect(s.companyShips).toEqual({ W: 0, S: 0, E: 1 })
    expect(s.regions.bengal).toMatchObject({ controlled: true, presidency: 'bengal', loot: 'controlled' })
    expect(REGIONS.filter((r) => s.regions[r].controlled)).toEqual(['bengal'])
    expect(s.company.deregulated).toBe(false)
  })
  it('[N7] 1813 card: Standing above £10, Debt 0, £3 treasuries, Military Oversight + Deregulation + Calico passed, GG law back in box and GG overlay over DoT, 2 regiments per Army, 1 Company ship per zone, share token +2/-2, China office, 3 control tokens', () => {
    const s = raw('1813')
    expect(STANDING.expectations[s.company.standing]).toBe(10)
    expect(s.company.debt).toBe(0)
    expect(s.company.passedLaws.sort()).toEqual(['law_calico_acts', 'law_deregulation', 'law_military_oversight'])
    expect(s.company.deregulated).toBe(true)
    expect(s.parliament.lawDeck).not.toContain('law_governor_general')
    expect(s.parliament.lawDiscard).not.toContain('law_governor_general')
    expect(s.company.passedLaws).not.toContain('law_governor_general')
    expect(s.offices.governor_general.inPlay).toBe(true)
    expect(s.offices.director_of_trade.inPlay).toBe(false)
    expect(s.offices.governor_general.treasury).toBe(3)
    expect(s.offices.director_of_trade.treasury).toBe(0)
    for (const o of ['president_bombay', 'president_madras', 'president_bengal', 'manager_of_shipping'] as OfficeId[]) expect(s.offices[o].treasury).toBe(3)
    expect(s.offices.military_affairs.treasury).toBe(0)
    for (const a of PRESIDENCIES) expect(s.armies[a].pieces.filter((p) => p.kind === 'regiment')).toHaveLength(2)
    expect(s.companyShips).toEqual({ W: 1, S: 1, E: 1 })
    expect(s.company.shareValue).toBe(2)
    expect(s.company.chinaOpen).toBe(true)
    expect(s.offices.superintendent_china.inPlay).toBe(true)
    for (const a of PRESIDENCIES) expect(s.regions[a as RegionId]).toMatchObject({ controlled: true, presidency: a, loot: 'controlled' })
    // no Governor offices while a Governor General exists
    for (const r of REGIONS) expect(s.offices[`governor_${r}` as OfficeId].inPlay).toBe(false)
  })
  it('[N8] 1710/1758: Governors exist only for Company-controlled regions (none in 1710, Bengal in 1758)', () => {
    const s = raw('1710')
    for (const r of REGIONS) expect(s.offices[`governor_${r}` as OfficeId].inPlay).toBe(false)
    expect(raw('1758').offices.governor_bengal.inPlay).toBe(true)
    expect(REGIONS.filter((r) => raw('1758').offices[`governor_${r}` as OfficeId].inPlay)).toEqual(['bengal'])
  })
  it('[N9] Standing marker: 1710/1813 on the £10 space (index 4), 1758 on the £12 space (index 5); expectations printed 4..16, F leftmost', () => {
    expect(STANDING.expectations.slice(1)).toEqual([4, 6, 8, 10, 12, 14, 16])
    expect(raw('1710').company.standing).toBe(4)
    expect(raw('1758').company.standing).toBe(5)
    expect(raw('1813').company.standing).toBe(4)
    expect(STANDING.failure).toBe(0)
    expect(DEBT.max).toBe(8)
  })
  it('[N10] Failure cards (6) and their printed text: the three on page 9 are Court Blameless / Careless Shipbuilders / Industry\'s Greed / Parliament Exposed / Military Rebuked', () => {
    expect(FAILURE_CARDS).toHaveLength(6)
    const names = FAILURE_CARDS.map((f) => f.id)
    for (const id of ['court_of_directors_blameless', 'industrys_greed_condemned']) expect(names).toContain(id)
  })
  it('[N11] the scenario table in SCENARIOS agrees with the cards: start/final turns (1710 1-5, 1758 3-7, 1813 5-8) and recommended players', () => {
    expect([SCENARIOS['1710'].startTurn, SCENARIOS['1710'].finalTurn]).toEqual([1, 5])
    expect([SCENARIOS['1758'].startTurn, SCENARIOS['1758'].finalTurn]).toEqual([3, 7])
    expect([SCENARIOS['1813'].startTurn, SCENARIOS['1813'].finalTurn]).toEqual([5, 8])
    expect(SCENARIOS['1813'].recommendedPlayers).toBe('5-6')
  })
})

// ═══════════════════════════════════════════════════════════════════════════════
describe('components (rules p2-4)', () => {
  it('[C1] component counts: 22 shipyards/ships, 20 workshops, 16 luxuries (58 small enterprises); 20 prestige, 10 blackmail, 26 laws, 17 offices, 6 failure cards, 20 event tiles, 17 orders, 7 alliances', () => {
    const s = raw('1710', 4, 1)
    expect(SHIP_NAMES).toHaveLength(22)
    const kinds = (k: string) => Object.values(s.enterprises).filter((e) => e.kind === k)
    expect(kinds('shipyard')).toHaveLength(22)
    expect(kinds('workshop')).toHaveLength(20)
    expect(kinds('luxury')).toHaveLength(16)
    expect(kinds('prestige').length).toBe(10) // the 10 prestige cards that are enterprises (top-right icon)
    expect(Object.keys(PRESTIGE)).toHaveLength(20)
    expect(Object.keys(BLACKMAIL)).toHaveLength(10)
    expect(LAW_IDS).toHaveLength(26)
    expect(OFFICE_IDS).toHaveLength(17)
    expect(FAILURE_CARDS).toHaveLength(6)
    expect(EVENT_TILE_IDS).toHaveLength(20)
    expect(ORDER_IDS).toHaveLength(17) // 17 closed/filled order tokens, one per order
    expect(ALLIANCES).toHaveLength(7)
    expect(REGIONS).toHaveLength(8)
    expect(Object.keys(s.ships)).toHaveLength(22)
  })
  it('[C2] supplies after setup: shipyards/workshops/luxuries not dealt are in the supply; dealt ones are owned; nothing lost or duplicated', () => {
    for (const n of [3, 4, 5, 6]) for (const sc of ['1710', '1758', '1813'] as const) {
      const s = raw(sc, n, 4)
      const owned = (k: string) => Object.values(s.enterprises).filter((e) => e.kind === k && e.owner !== null).length
      expect(s.shipyardSupply.length + owned('shipyard')).toBe(22)
      expect(s.workshopSupply.length + owned('workshop')).toBe(20)
      expect(s.luxurySupply.length + owned('luxury')).toBe(16)
      for (const id of s.shipyardSupply) expect(s.enterprises[id]!.owner).toBeNull()
    }
  })
  it('[C3] six pawns / two dice sets / coins: the bank and the Balance/VP/Vote tracks have no limit (no engine cap; strict invariants tolerate huge values)', () => {
    const s = raw('1710')
    s.company.balance = 400
    s.players[0]!.cash = 10_000
    s.players[1]!.vp = 250
    s.players[2]!.vp = -12 // scores may drop below zero
    expect(checkInvariants(s, true)).toEqual([])
  })
  it('[C4] 14 Extra/Company ship tokens are one shared supply: shipTokenSupply = 14 - tokens in play', async () => {
    const { shipTokenSupply } = await import('../../src/ops/ops_helpers.js')
    expect(LIMITS.extraShips).toBe(14)
    const s = raw('1813')
    expect(shipTokenSupply(s)).toBe(14 - 3 - 1) // 3 Company ships in the zones + 1 in China
    expect(shipTokenSupply(raw('1710'))).toBe(14)
  })
  it('[C5] 20 regiments, 7 alliances: starting regiments are taken from the pool', () => {
    expect(LIMITS.regiments).toBe(20)
    expect(regimentSupply(raw('1710'))).toBe(17)
    expect(regimentSupply(raw('1813'))).toBe(14)
  })
  it('[C6] proxies: when the 20 regiments run out the Company still gets regiments (rules p6 "may use proxies ... regiments")', () => {
    const s = raw('1710')
    const g = gameOf(s)
    for (let i = 0; i < 40; i++) expect(addRegiment(g, 'bengal')).toBe(true)
    expect(s.armies.bengal.pieces.filter((p) => p.kind === 'regiment').length).toBe(41)
    expect(regimentSupply(s)).toBeGreaterThan(0) // never blocks an action
    expect(checkInvariants(s, true)).toEqual([])
  })
  it('[C7] limited pieces: tower levels stop at 20 (complete as much of the action as possible)', () => {
    const s = raw('1710')
    const g = gameOf(s)
    s.regions.punjab.tower = 0
    s.regions.delhi.tower = 20 - (totalTowerLevels(s) - s.regions.delhi.tower) - 3 // leave exactly 3 free
    expect(towerSupply(s)).toBe(3)
    expect(addTowerLevel(g, 'punjab', 5)).toBe(3)
    expect(totalTowerLevels(s)).toBe(20)
    expect(addTowerLevel(g, 'punjab', 2)).toBe(0)
    expect(towerSupply(s)).toBe(0)
  })
  it('[C8] the 30 orange cubes are one pool: office fatigue plus unrest (rules p2); unrest stops when the pool is empty', () => {
    expect(LIMITS.unrest).toBe(30)
    const s = raw('1813')
    const g = gameOf(s)
    s.offices.chairman.fatigue = 4
    s.offices.military_affairs.fatigue = 6
    expect(cubesInUse(s)).toBe(10)
    addUnrest(g, 'madras', 100)
    expect(s.regions.madras.unrest).toBe(20)
    expect(cubesInUse(s)).toBe(30)
    addUnrest(g, 'bengal', 3)
    expect(s.regions.bengal.unrest).toBe(0)
  })
  it('[C9] attrition fatigue takes a cube from the shared pool (no cube left: no fatigue; cubes left: fatigue)', () => {
    const run = (unrest: number) => {
      vi.spyOn(Game.prototype, 'd6').mockReturnValue(3) // 3 (+attrition) = fatigue for everyone, Chairman 4 as well
      const s = stateAt({ scenario: '1813', players: 4, seed: 3 }, 'london', 'start', (st) => {
        for (const r of REGIONS) st.regions[r].unrest = 0
        st.regions.madras.unrest = unrest
        for (const o of Object.keys(st.offices) as OfficeId[]) st.offices[o].fatigue = 0
      })
      vi.restoreAllMocks()
      return s
    }
    const full = run(30)
    for (const o of Object.values(full.offices)) expect(o.fatigue).toBe(0)
    expect(cubesInUse(full)).toBe(30)
    const some = run(28) // two cubes left for six or more officeholders
    expect(cubesInUse(some)).toBe(30)
    expect(Object.values(some.offices).reduce((n, o) => n + o.fatigue, 0)).toBe(2)
    const free = run(0)
    expect(Object.values(free.offices).filter((o) => o.holder !== null).every((o) => o.fatigue === 1)).toBe(true)
  })
  it('[C10] flags: three empire flag sets; a fourth empire cannot form (no free colour)', () => {
    const s = raw('1813')
    expect(freeFlagColor(s)).toBe(0)
    s.regions.punjab.flag = { kind: 'capital', color: 0 }; s.regions.delhi.flag = { kind: 'dominated', capital: 'punjab', color: 0 }
    s.regions.mysore.flag = { kind: 'capital', color: 1 }; s.regions.hyderabad.flag = { kind: 'dominated', capital: 'mysore', color: 1 }
    s.regions.maratha.flag = { kind: 'capital', color: 2 }; s.regions.bengal.flag = null
    expect(freeFlagColor(s)).toBeNull()
  })
  it('[C11] the Chairman, Opposition Leader marker, pawns: Chairman is a state field; PM is player of the PM setup card', () => {
    const s = raw('1710', 4, 2)
    expect(s.chairman).not.toBeNull()
    expect(s.parliament.oppositionLeader).toBeNull()
    expect(s.parliament.pm).toBe(s.players.findIndex((_, i) => actualSum(s, i).pm))
  })
  it('[C12] ship sets: each player-owned ship matches exactly one shipyard (22 each); extra/Company tokens are separate pools', () => {
    const s = raw('1710', 4, 2)
    for (const name of SHIP_NAMES) expect(s.enterprises[`ship:${name}`]!.ship).toBe(name)
    expect(s.extraShips).toEqual({ W: 0, S: 0, E: 0 })
  })

  it('[C14] enterprise anatomy (p3): shipyard £2/1 vote/+£1 with a fitted ship; workshop £5/2 votes/+£1/1 VP on failure; luxury £4/2 VP/0 votes/1 window', async () => {
    const { enterpriseVotes, enterpriseWindows } = await import('../../src/mech/scoring.js')
    const s = raw('1710', 4, 1)
    for (const e of Object.values(s.enterprises)) e.owner = null
    s.enterprises['ws:1']!.owner = 0
    expect(enterpriseVotes(s, 0)).toBe(2)
    s.enterprises['ws:1']!.owner = null
    s.enterprises['lx:1']!.owner = 0
    expect(enterpriseVotes(s, 0)).toBe(0)
    expect(enterpriseWindows(s, 0)).toBe(1)
    s.enterprises['lx:1']!.owner = null
    s.enterprises[`ship:${SHIP_NAMES[0]}`]!.owner = 0
    expect(enterpriseVotes(s, 0)).toBe(1)
  })
  it('[C15] 17 office cards: Chairman, DoT, Manager, Military, 3 Presidents, China, GG, 8 Governors (+8 Governor overlays, 1 China overlay, 1 GG overlay)', () => {
    expect(OFFICE_IDS.filter((o) => OFFICE_DEFS[o].kind === 'governor')).toHaveLength(8)
    expect(OFFICE_IDS.filter((o) => OFFICE_DEFS[o].kind === 'president')).toHaveLength(3)
    for (const k of ['chairman', 'director', 'manager_shipping', 'military_affairs', 'superintendent', 'governor_general'])
      expect(OFFICE_IDS.filter((o) => OFFICE_DEFS[o].kind === k)).toHaveLength(1)
  })
  it('[C16] empty supplies: with no shipyard/workshop/luxury left in the supply the family action cannot be taken (complete as much as possible)', async () => {
    const { viability } = await import('../../src/phases/family.js')
    const s = raw('1710', 4, 1)
    for (const p of s.players) p.cash = 20
    const g = gameOf(s)
    expect(viability(g, 0, 'purchase_luxury')).toBeNull()
    expect(viability(g, 0, 'purchase_workshop')).toBeNull()
    expect(viability(g, 0, 'purchase_shipyard')).toBeNull()
    s.luxurySupply = []; s.workshopSupply = []; s.shipyardSupply = []
    expect(viability(g, 0, 'purchase_luxury')).not.toBeNull()
    expect(viability(g, 0, 'purchase_workshop')).not.toBeNull()
    expect(viability(g, 0, 'purchase_shipyard')).not.toBeNull()
  })
  it('[C13] Presidency concept: each Presidency has Army, writers, ships in its sea zone, home port and (later) Governors; home regions/ports/zones', () => {
    expect(HOME_PORT).toEqual({ bombay: 'bombay_3', madras: 'madras_1', bengal: 'bengal_2' })
    expect(PRESIDENCY_ZONE).toEqual({ bombay: 'W', madras: 'S', bengal: 'E' })
    expect(ZONE_PRESIDENCY).toEqual({ W: 'bombay', S: 'madras', E: 'bengal' })
    const s = raw('1710')
    for (const a of PRESIDENCIES) {
      expect(s.armies[a]).toBeTruthy(); expect(s.writers[a]).toBeTruthy()
      expect(OFFICE_DEFS[`president_${a}` as OfficeId].presidency).toBe(a)
      expect(ORDER_DEFS[HOME_PORT[a]]!.homePort).toBe(true)
      expect(REGION_DEFS[ORDER_DEFS[HOME_PORT[a]]!.region].homePresidency).toBe(a)
    }
    expect(SEA_ZONES).toEqual(['W', 'S', 'E'])
  })
})

// ═══════════════════════════════════════════════════════════════════════════════
describe('concepts: cash flow, map reading, empires (rules p6-7)', () => {
  it('[K1] cash has a location: family treasury vs office treasury vs Company Balance; Chairman, Governors and China hold no cash', () => {
    expect(OFFICE_DEFS.chairman.hasTreasury).toBe(false)
    expect(OFFICE_DEFS.superintendent_china.hasTreasury).toBe(false)
    for (const r of REGIONS) expect(OFFICE_DEFS[`governor_${r}` as OfficeId].hasTreasury).toBe(false)
    const s = raw('1710')
    // office treasury cash is not in any family treasury, and a family transfer never touches it
    const before = s.offices.president_bengal.treasury
    const a = apply(s, { type: 'xfer_cash', player: 0, from: 0, to: 1, amount: Math.min(1, s.players[0]!.cash) || 1 })
    void a
    expect(s.offices.president_bengal.treasury).toBe(before)
  })
  it('[K2] reading India: orders are 17 circles with values; 3 home ports (heavy outline); small number for Deregulation', () => {
    expect(ORDER_IDS).toHaveLength(17)
    expect(ORDER_IDS.filter((o) => ORDER_DEFS[o]!.homePort).sort()).toEqual(['bengal_2', 'bombay_3', 'madras_1'])
    // READING INDIA EXAMPLE (p7): the £7 order generates £7 if filled by a President; its small deregulation number is 3
    for (const id of ['punjab_1', 'hyderabad_1']) { expect(ORDER_DEFS[id]!.value).toBe(7); expect(ORDER_DEFS[id]!.smallValue).toBe(3) }
    expect(Object.values(ORDER_DEFS).filter((o) => o.value === 5).length).toBeGreaterThanOrEqual(3) // the £5 orders on the example map
  })
  it('[K3] closed orders (covered by a token) cannot be filled: isOpen is false', () => {
    const s = raw('1710')
    expect(isOpen(s, 'punjab_1')).toBe(false)
    expect(isOpen(s, 'delhi_1')).toBe(true)
  })
  it('[K4] sovereign = large flag or dome without any flag; dominated = small flag; Company-controlled (no dome) is neither', () => {
    const s = raw('1710')
    expect(isSovereign(s, 'delhi')).toBe(true) // large (star) flag
    expect(isSovereign(s, 'bengal')).toBe(true) // dome without flag
    expect(isDominated(s, 'punjab')).toBe(true) // small flag
    expect(isDominated(s, 'maratha')).toBe(true)
    const s13 = raw('1813')
    expect(isSovereign(s13, 'madras')).toBe(false); expect(isDominated(s13, 'madras')).toBe(false)
  })
  it('[K5] READING INDIA EXAMPLE (p7): one empire, capital Hyderabad extending into Mysore, combined strength 3 (2+1); Bombay sovereign strength 0; Madras controlled with 2 unrest', () => {
    const s = raw('1710')
    for (const r of REGIONS) { s.regions[r].flag = null; s.regions[r].tower = 1; s.regions[r].controlled = false; s.regions[r].unrest = 0 }
    s.regions.hyderabad.tower = 2; s.regions.hyderabad.flag = { kind: 'capital', color: 0 }
    s.regions.mysore.tower = 1; s.regions.mysore.flag = { kind: 'dominated', capital: 'hyderabad', color: 0 }
    s.regions.bombay.tower = 0
    s.regions.madras.controlled = true; s.regions.madras.presidency = 'madras'; s.regions.madras.tower = 0; s.regions.madras.unrest = 2
    s.regions.hyderabad.loot = 'loot'; s.regions.mysore.loot = 'loot'
    expect(empireStrength(s, 'hyderabad')).toBe(3)
    expect(empireStrength(s, 'mysore')).toBe(3)
    expect(isSovereign(s, 'bombay')).toBe(true)
    expect(empireStrength(s, 'bombay')).toBe(0)
    expect(towerOf(s, 'madras')).toBe(0) // its strength depends on the Army, not towers
    // 2 unrest cubes strengthen attacks against the Company in Madras (+1 each; +2 each with Sepoy Recruitment)
    expect(attackStrength(s, { base: 1, region: 'madras' } as any)).toBe(3)
    s.company.passedLaws.push('law_sepoy_recruitment')
    expect(unrestValue(s)).toBe(2)
    expect(attackStrength(s, { base: 1, region: 'madras' } as any)).toBe(5)
  })
  it('[K6] empires: conquest forms an empire (capital + dominated) or expands the existing one; flags share a colour', () => {
    const s = raw('1813')
    const g = gameOf(s)
    conquer(g, 'hyderabad', 'mysore')
    expect(s.regions.hyderabad.flag?.kind).toBe('capital')
    expect(s.regions.mysore.flag).toMatchObject({ kind: 'dominated', capital: 'hyderabad' })
    const c = s.regions.hyderabad.flag!.color
    conquer(g, 'hyderabad', 'maratha')
    expect(s.regions.maratha.flag).toMatchObject({ kind: 'dominated', capital: 'hyderabad', color: c })
    expect(s.regions.hyderabad.flag).toMatchObject({ kind: 'capital', color: c })
    expect(empireStrength(s, 'maratha')).toBe(s.regions.hyderabad.tower + s.regions.mysore.tower + s.regions.maratha.tower)
  })
  it('[K7] Empire Decline: an empire reduced to only its capital returns its flag to the supply', () => {
    const s = raw('1710') // Delhi + Punjab + Maratha
    const g = gameOf(s)
    s.regions.punjab.flag = null
    tidyEmpires(g)
    expect(s.regions.delhi.flag?.kind).toBe('capital') // Maratha still dominated
    s.regions.maratha.flag = null
    tidyEmpires(g)
    expect(s.regions.delhi.flag).toBeNull()
  })
  it('[K8] the Elephant is always in play (state always has a position, from setup to end)', () => {
    for (const sc of ['1710', '1758', '1813', 'long_1710'] as ScenarioId[]) {
      const s = raw(sc)
      expect(REGIONS).toContain(s.elephant.region)
    }
  })
})

// ═══════════════════════════════════════════════════════════════════════════════
describe('negotiation & promise cards (rules p8)', () => {
  const sideTypes = (s: GameState) => new Set(legalSideActions(s).map((a) => a.type))
  /** a mid-setup state with something to trade */
  const base = (): GameState => {
    const s = quiet({ scenario: '1813', players: 4, seed: 5 })
    return s
  }
  it('[P1] transferable: cash (any amount from the family treasury), enterprises, facedown blackmail, shares, promise cards', () => {
    const s = base()
    const t = sideTypes(s)
    for (const k of ['xfer_cash', 'xfer_enterprise', 'xfer_share', 'xfer_promise']) expect(t.has(k), k).toBe(true)
  })
  it('[P2] NOT transferable: officeholders, writers, officers, pieces on prizes, spouses, passed laws, played blackmail, PM dial, trophies, the Chairman', () => {
    const s = base()
    for (const k of ['xfer_office', 'xfer_writer', 'xfer_officer', 'xfer_prize', 'xfer_spouse', 'xfer_law', 'xfer_pm', 'xfer_trophy', 'xfer_chairman', 'xfer_commander'])
      expect(() => apply(s, { type: k, player: 0, to: 1 }), k).toThrow()
    // the only negotiation actions in existence are the ones for the transferable assets
    const known = new Set(['xfer_cash', 'xfer_enterprise', 'xfer_share', 'xfer_promise', 'xfer_blackmail', 'xfer_firm_share', 'peek_blackmail'])
    for (const t of sideTypes(s)) if (t.startsWith('xfer') || t.startsWith('peek')) expect(known.has(t), t).toBe(true)
    // a prestige spouse / passed-law id cannot be passed as an "enterprise"
    expect(() => apply(s, { type: 'xfer_enterprise', player: 0, from: 0, to: 1, id: 'spouse_becky_sharp' })).toThrow()
    expect(() => apply(s, { type: 'xfer_enterprise', player: 0, from: 0, to: 1, id: 'law_royal_protection' })).toThrow()
  })
  it('[P3] cash: freely transferred between family treasuries; cannot exceed what you have; not to yourself', () => {
    const s = base()
    s.players[0]!.cash = 4
    const [a, b] = [s.players[0]!.cash, s.players[1]!.cash]
    const r = apply(s, { type: 'xfer_cash', player: 0, from: 0, to: 1, amount: a }).state
    expect(r.players[0]!.cash).toBe(0)
    expect(r.players[1]!.cash).toBe(a + b)
    expect(() => apply(s, { type: 'xfer_cash', player: 0, from: 0, to: 1, amount: a + 1 })).toThrow()
    expect(() => apply(s, { type: 'xfer_cash', player: 0, from: 0, to: 0, amount: 1 })).toThrow()
    expect(() => apply(s, { type: 'xfer_cash', player: 0, from: 0, to: 1, amount: 0 })).toThrow()
  })
  it('[P4] enterprises: any enterprise card may be traded; luxuries move their VP (adjust the VP total)', () => {
    const s = quiet({ scenario: '1710', players: 4, seed: 5 }, (st) => {
      st.enterprises['lx:1']!.owner = 0; st.players[0]!.vp += 2
      st.enterprises['ws:1']!.owner = 0
      st.luxurySupply = st.luxurySupply.filter((x) => x !== 'lx:1'); st.workshopSupply = st.workshopSupply.filter((x) => x !== 'ws:1')
    })
    const vp0 = s.players[0]!.vp, vp1 = s.players[1]!.vp
    const r = apply(s, { type: 'xfer_enterprise', player: 0, from: 0, to: 1, id: 'lx:1' }).state
    expect(r.enterprises['lx:1']!.owner).toBe(1)
    expect(r.players[0]!.vp).toBe(vp0 - 2)
    expect(r.players[1]!.vp).toBe(vp1 + 2)
    const w = apply(s, { type: 'xfer_enterprise', player: 0, from: 0, to: 2, id: 'ws:1' }).state
    expect(w.enterprises['ws:1']!.owner).toBe(2)
    expect(() => apply(s, { type: 'xfer_enterprise', player: 1, from: 1, to: 2, id: 'ws:1' })).toThrow() // not yours
  })
  it('[P5] facedown blackmail can be traded (and shown); faceup (played) blackmail cannot', () => {
    const s = quiet({ scenario: '1710', players: 4, seed: 5 }, (st) => {
      st.players[0]!.blackmail = [{ id: Object.keys(BLACKMAIL)[0]!, faceUp: false }, { id: Object.keys(BLACKMAIL)[1]!, faceUp: true }]
    })
    const [down, up] = [Object.keys(BLACKMAIL)[0]!, Object.keys(BLACKMAIL)[1]!]
    const r = apply(s, { type: 'xfer_blackmail', player: 0, from: 0, to: 2, id: down }).state
    expect(r.players[2]!.blackmail.map((b) => b.id)).toContain(down)
    expect(r.players[0]!.blackmail.map((b) => b.id)).not.toContain(down)
    expect(() => apply(s, { type: 'xfer_blackmail', player: 0, from: 0, to: 2, id: up })).toThrow()
    // peeking is voluntary
    const p = apply(s, { type: 'peek_blackmail', player: 0, to: 1, id: down }).state
    expect(p.players[0]!.blackmail[0]!.faceUp).toBe(false)
  })
  it('[P6] shares: the receiver places a family member from THEIR supply, the giver\'s piece returns to their supply; the Chairman slot cannot be transferred', () => {
    const s = quiet({ scenario: '1710', players: 4, seed: 5 }, (st) => { st.immatureShares = [] })
    const giver = s.court[0]!
    const taker = [0, 1, 2, 3].find((p) => p !== giver)!
    const sg = supply(s, giver), st0 = supply(s, taker)
    const r = apply(s, { type: 'xfer_share', player: giver, from: giver, to: taker }).state
    expect(supply(r, giver)).toBe(sg + 1)
    expect(supply(r, taker)).toBe(st0 - 1)
    expect(r.court.length).toBe(s.court.length)
    expect(sharesOf(r, taker)).toBe(sharesOf(s, taker) + 1)
    // the Chairman: only his Chairman-slot piece (no court share) -> nothing to transfer
    const t = quiet({ scenario: '1710', players: 4, seed: 5 }, (st) => { st.immatureShares = []; st.court = st.court.filter((x) => x !== st.chairman) })
    expect(t.chairmanShare).toBe(true)
    expect(() => apply(t, { type: 'xfer_share', player: t.chairman!, from: t.chairman!, to: (t.chairman! + 1) % 4 })).toThrow()
    expect(legalSideActions(t).some((a) => a.type === 'xfer_share' && a.from === t.chairman)).toBe(false)
  })
  it('[P7] promise cards: trade with any player, including back to the guarantor or on to a third party', () => {
    const s = base()
    const card = s.promises.find((c) => c.guarantor === 1)!
    const a = apply(s, { type: 'xfer_promise', player: 1, from: 1, to: 2, id: card.id }).state
    expect(a.promises.find((c) => c.id === card.id)!.holder).toBe(2)
    const b = apply(a, { type: 'xfer_promise', player: 2, from: 2, to: 3, id: card.id }).state // third party
    expect(b.promises.find((c) => c.id === card.id)!.holder).toBe(3)
    const c = apply(b, { type: 'xfer_promise', player: 3, from: 3, to: 1, id: card.id }).state // back to the guarantor
    expect(c.promises.find((x) => x.id === card.id)!.holder).toBe(1)
    expect(() => apply(s, { type: 'xfer_promise', player: 0, from: 0, to: 2, id: card.id })).toThrow() // does not hold it
  })
  it('[P8] promise cards: 5 kinds with the printed texts; you "call in" a card to force the guarantor to fulfil it if they can (Take £2 or less)', () => {
    expect(PROMISE_KINDS).toEqual(['consent_nepotism', 'vote_with_enterprises', 'officeholder_bonus', 'take_2_or_less', 'take_london_card'])
    const s = quiet({ scenario: '1710', players: 4, seed: 5 }, (st) => {
      st.players[1]!.cash = 5; st.players[2]!.cash = 0
      const c = st.promises.find((x) => x.guarantor === 1 && x.kind === 'take_2_or_less')!; c.holder = 2
    })
    const card = s.promises.find((x) => x.guarantor === 1 && x.kind === 'take_2_or_less')!
    const r = apply(s, { type: 'call_promise', player: 2, id: card.id, amount: 2 }).state
    expect(r.players[2]!.cash).toBe(2)
    expect(r.players[1]!.cash).toBe(3)
    // "if they can": a guarantor with £1 gives what they have
    const poor = quiet({ scenario: '1710', players: 4, seed: 5 }, (st) => {
      st.players[1]!.cash = 1; st.players[2]!.cash = 0
      st.promises.find((x) => x.guarantor === 1 && x.kind === 'take_2_or_less')!.holder = 2
    })
    const r2 = apply(poor, { type: 'call_promise', player: 2, id: card.id, amount: 2 }).state
    expect(r2.players[2]!.cash).toBe(1)
    expect(r2.players[1]!.cash).toBe(0)
  })
  it('[P9] simultaneous calls submit through call_promises (the full guarantor-chooses matrix is in conformance/blackmail_promises.test.ts)', () => {
    const s = quiet({ scenario: '1710', players: 4, seed: 5 }, (st) => {
      st.players[1]!.cash = 2; st.players[2]!.cash = 0; st.players[3]!.cash = 0
      const cs = st.promises.filter((x) => x.guarantor === 1 && x.kind === 'take_2_or_less'); cs[0]!.holder = 2
      // a second "take 2" does not exist per guarantor: use the officeholder-bonus-free alternative: two holders cannot hold the same card, so call take_2 + one more cash card is not available -> chosen via call_promises of the same card kinds
    })
    const c = s.promises.find((x) => x.guarantor === 1 && x.kind === 'take_2_or_less')!
    const r = apply(s, { type: 'call_promises', player: 2, calls: [{ id: c.id, player: 2, amount: 2 }] }).state
    expect(r.players[2]!.cash).toBe(2)
  })
  it('[P10] golden rule: something transferred cannot activate twice (Bonuses: workshop paid before the sale does not pay the buyer again this round)', () => {
    // Bonuses pay everything in one automatic step; afterwards a sale cannot cause a second payment in the same turn
    const s = stateAt({ scenario: '1710', players: 4, seed: 5 }, 'bonuses', 'start', (st) => {
      st.enterprises['ws:1']!.owner = 0
      st.workshopSupply = st.workshopSupply.filter((x) => x !== 'ws:1')
      for (const p of st.players) p.cash = 0
      for (const e of Object.values(st.enterprises)) if (e.kind === 'shipyard' && e.owner !== null) e.owner = null
      for (const e of Object.values(st.enterprises)) if (e.kind === 'workshop' && e.id !== 'ws:1') e.owner = null
    })
    expect(s.phase).not.toBe('bonuses') // bonuses is automatic
    expect(s.players[0]!.cash).toBe(1) // Cati collects £1 for her workshop
    const sold = apply(s, { type: 'xfer_enterprise', player: 0, from: 0, to: 1, id: 'ws:1' }).state
    expect(sold.players[1]!.cash).toBe(0) // the buyer is not paid again
    expect(sold.players[0]!.cash).toBe(1)
  })
  it('[P11] golden rule: an enterprise that already voted in the Parliament vote cannot vote again for its new owner', () => {
    const s0 = newGame({ scenario: '1710', players: 4, seed: 5 })
    s0.pending = null; s0.phase = 'parliament'; s0.step = 'start'; s0.ctx = {}
    s0.parliament.pm = 0; s0.parliament.lawDeck = ['law_calico_acts']; s0.parliament.lawDiscard = []; s0.parliament.dial = 2
    for (const p of s0.players) p.cash = 10
    for (const e of Object.values(s0.enterprises)) e.owner = null
    s0.company.passedLaws = []
    s0.enterprises['ws:1']!.owner = 1; s0.workshopSupply = s0.workshopSupply.filter((x) => x !== 'ws:1') // a workshop: 2 votes
    run(new Game(s0))
    let s = s0
    if (s.pending!.kind === 'parl_law') s = apply(s, { type: 'parl_select', player: s.pending!.player!, law: 'law_calico_acts' }).state
    if (s.pending!.kind === 'parl_policy') s = apply(s, { type: 'parl_policy', player: s.pending!.player!, dir: 'cw' }).state
    // everyone before player 1 passes; player 1 votes with the workshop
    while (s.pending!.kind === 'parl_vote' && s.pending!.player !== 1) s = apply(s, { type: 'parl_vote', player: s.pending!.player!, side: 'none', cash: 0, cards: [] }).state
    expect(s.pending!.player).toBe(1)
    s = apply(s, { type: 'parl_vote', player: 1, side: 'for', cash: 0, cards: ['ws:1'] }).state
    // player 1 sells the (rotated) workshop to player 2 before player 2 votes
    s = apply(s, { type: 'xfer_enterprise', player: 1, from: 1, to: 2, id: 'ws:1' }).state
    expect(s.enterprises['ws:1']!.owner).toBe(2)
    let guard = 0
    while (s.pending!.kind === 'parl_vote' && s.pending!.player !== 2 && guard++ < 6) s = apply(s, { type: 'parl_vote', player: s.pending!.player!, side: 'none', cash: 0, cards: [] }).state
    expect(s.pending!.kind).toBe('parl_vote')
    expect(s.pending!.player).toBe(2)
    expect(() => apply(s, { type: 'parl_vote', player: 2, side: 'for', cash: 0, cards: ['ws:1'] })).toThrow()
    expect(legalActions(s).some((a) => (a.cards ?? []).includes('ws:1'))).toBe(false)
  })
  it('[P12] transfers are binding and immediate: the new owner immediately owns/can act with the asset (no escrow)', () => {
    const s = quiet({ scenario: '1710', players: 4, seed: 5 }, (st) => { st.players[0]!.cash = 3 })
    const r = apply(s, { type: 'xfer_cash', player: 0, from: 0, to: 3, amount: 3 }).state
    expect(r.players[3]!.cash).toBe(s.players[3]!.cash + 3)
    expect(r.actionCount).toBe(s.actionCount + 1)
  })
})

// ═══════════════════════════════════════════════════════════════════════════════
describe('game end & final scoring basics (rules p9)', () => {
  it('[G1] each scenario concludes at the end of its final turn: Upkeep of the final turn leads to Final Scoring, earlier turns to the next turn', () => {
    for (const sc of ['1710', '1758', '1813', 'long_1710'] as ScenarioId[]) {
      const fin = SCENARIOS[sc].finalTurn
      const s = stateAt({ scenario: sc, players: 4, seed: 9 }, 'upkeep', 'start', (st) => { st.turn = fin })
      expect(['final', 'over']).toContain(s.phase)
      const mid = stateAt({ scenario: sc, players: 4, seed: 9 }, 'upkeep', 'start', (st) => { st.turn = fin - 1 })
      expect(['final', 'over']).not.toContain(mid.phase)
    }
  })
  it('[G2] the game ends immediately when Standing reaches the leftmost (F) space: the Company fails and Final Scoring follows at once', () => {
    const s = quiet({ scenario: '1710', players: 4, seed: 9 }, (st) => { st.company.standing = 1 })
    const g = gameOf(s)
    adjustStanding(g, -1, 'test')
    expect(s.company.standing).toBe(0)
    expect(s.companyFailed).toBe(true)
    s.pending = null
    run(g)
    expect(['final', 'over']).toContain(s.phase)
    expect(s.log.some((l) => l.text.includes('FINAL SCORING: the Company has failed'))).toBe(true)
    // it cannot go below the leftmost space
    const g2 = gameOf(quiet({ scenario: '1710' }, (st) => { st.company.standing = 0 }))
    adjustStanding(g2, -3, 'again')
    expect(g2.s.company.standing).toBe(0)
  })
  it('[G3] after the game is over: no negotiating, calling promises or playing blackmail (state `over`, and Final Scoring phase refuses transfers)', () => {
    const fin = stateAt({ scenario: '1710', players: 4, seed: 9 }, 'upkeep', 'start', (st) => { st.turn = st.finalTurn; for (const p of st.players) p.cash = 5 })
    // Final scoring may be waiting on a retirement decision: transfers are refused there
    if (fin.phase === 'final') {
      expect(() => apply(fin, { type: 'xfer_cash', player: 0, from: 0, to: 1, amount: 1 })).toThrow()
      const promise = fin.promises[0]!
      expect(() => apply(fin, { type: 'call_promise', player: promise.holder === 0 ? 1 : 0, id: promise.id })).toThrow()
      expect(legalSideActions(fin).filter((a) => a.type.startsWith('xfer'))).toEqual([])
    }
    const over = { ...fin, phase: 'over' as const, pending: null }
    expect(() => apply(over, { type: 'xfer_cash', player: 0, from: 0, to: 1, amount: 1 })).toThrow()
    expect(legalSideActions(over)).toEqual([])
  })
  const withPower = (target: number[], turn: number): GameState => {
    const s = raw('1710', target.length, 4)
    for (const p of s.players) { p.trophies = 0; p.lawTokens = 0 }
    const base = s.players.map((p) => powerOf(s, p.id))
    s.players.forEach((p, i) => { p.trophies = target[i]! - base[i]! })
    s.turn = turn
    expect(s.players.map((p) => powerOf(s, p.id))).toEqual(target)
    return s
  }

  /** A 4-player 1710 game wiped down to a known final position, then run through Final Scoring. */
  const finalGame = (failed: boolean, card?: string): GameState => {
    const s = newGame({ scenario: '1710', players: 4, seed: 6 })
    for (const o of Object.keys(s.offices) as OfficeId[]) s.offices[o].holder = null
    s.chairman = null; s.chairmanShare = false; s.formerChairman = null; s.pensioners = []; s.officersInTraining = []
    s.court = [0, 0, 1]; s.stock = [null, null, null, null, null]; s.immatureShares = []
    for (const e of Object.values(s.enterprises)) e.owner = null
    s.enterprises['lx:1']!.owner = 2; s.enterprises['ws:1']!.owner = 2; s.enterprises[`ship:${SHIP_NAMES[0]}`]!.owner = 3
    for (const p of s.players) { p.vp = 0; p.trophies = 0; p.lawTokens = 0; p.blackmail = []; p.spouses = [] }
    s.players[2]!.vp = 2 // the luxury's starting VP
    s.players[0]!.trophies = 3; s.players[2]!.trophies = 1
    s.parliament.pm = 3
    s.turn = 5; s.pending = null; s.phase = 'final'; s.step = 'start'; s.ctx = {}
    s.companyFailed = failed
    if (card) vi.spyOn(Game.prototype, 'takeRandom').mockReturnValue(card as never)
    run(new Game(s))
    vi.restoreAllMocks()
    return s
  }
  it('[G7] Final Scoring, Company survived: 1 Power Award (5/2 on turn 5), 2 Court shares +1 VP each, 3 final retirement; game is over with a winner', () => {
    const s = finalGame(false)
    // power: P0 2 shares(1 each)+3 trophies=5, P2 lux 2 + workshop 0 + 1 trophy = 3, P3 PM 2 + shipyard 0 = 2, P1 1
    expect(s.players.map((p) => p.vp)).toEqual([5 + 2, 1, 2 + 2 + 0, 0])
    expect(s.phase).toBe('over')
    expect(s.winner).toEqual([0])
  })
  it('[G8] Final Scoring, Company failed: shares cost the Court value, workshops score 1 each (not if invested), the drawn failure card resolves (Careless Shipbuilders: -1 per shipyard)', () => {
    const s = finalGame(true, 'careless_shipbuilders_indicted')
    // P0: 5 award -2 shares; P1: -1 share; P2: 2 + 2 award + 1 workshop; P3: -1 shipyard
    expect(s.players.map((p) => p.vp)).toEqual([3, -1, 5, -1]) // scores may drop below zero
    expect(s.winner).toEqual([2])
  })
  it('[G9] final ties are broken by window icons, then clockwise from the Prime Minister', () => {
    const tied = (setup: (s: GameState) => void): GameState => {
      const s = newGame({ scenario: '1710', players: 4, seed: 6 })
      for (const e of Object.values(s.enterprises)) e.owner = null
      for (const p of s.players) p.vp = 10
      s.parliament.pm = 1
      setup(s)
      s.pending = null; s.phase = 'final'; s.step = 'rank'; s.ctx = {}
      run(new Game(s))
      return s
    }
    // players 0 and 2 tie at the top (players 1,3 on 3): P2 owns a luxury (window icon) -> P2 wins
    const a = tied((s) => { s.players[1]!.vp = 3; s.players[3]!.vp = 3; s.enterprises['lx:1']!.owner = 2 })
    expect(a.winner).toEqual([2])
    // no windows anywhere: Prime Minister order (P1, P2, P3, P0): of the tied 0 and 2, P2 is first clockwise from PM 1
    const b = tied((s) => { s.players[1]!.vp = 3; s.players[3]!.vp = 3 })
    expect(b.winner).toEqual([2])
    // PM among the tied players wins the final tie
    const c = tied((s) => { s.parliament.pm = 3; s.players[0]!.vp = 3; s.players[1]!.vp = 3; s.players[2]!.vp = 10 })
    expect(c.winner).toEqual([3])
  })
  it('[G4] Power Award table (p9 + board): final turn 1-3 -> 3/1 VP, 4-6 -> 5/2, 7-8 -> 8/4', () => {
    expect(POWER_AWARD(1)).toEqual({ first: 3, second: 1 }); expect(POWER_AWARD(3)).toEqual({ first: 3, second: 1 })
    expect(POWER_AWARD(4)).toEqual({ first: 5, second: 2 }); expect(POWER_AWARD(6)).toEqual({ first: 5, second: 2 })
    expect(POWER_AWARD(7)).toEqual({ first: 8, second: 4 }); expect(POWER_AWARD(8)).toEqual({ first: 8, second: 4 })
    const s = withPower([20, 25, 22, 21], 5)
    expect([...powerAward(s, 5)]).toEqual([[1, 5], [2, 2]])
  })
  it('[G5] tie for most power: the tied players get the LOWER award and nobody gets a second award; tie for second gets nothing', () => {
    const s = withPower([25, 25, 22, 22], 5)
    expect([...powerAward(s, 5)].sort()).toEqual([[0, 2], [1, 2]])
    const t = withPower([25, 22, 22, 10], 8)
    expect([...powerAward(t, 8)]).toEqual([[0, 8]])
    const u = withPower([25, 25, 25, 10], 3)
    expect([...powerAward(u, 3)].sort()).toEqual([[0, 1], [1, 1], [2, 1]])
  })
  it('[G6] power sources: track value per enterprise/Company share, +1 per passed-law token, +2 Prime Minister, +1 per trophy, blackmail faceup or down', () => {
    const s = raw('1710', 4, 4)
    for (const p of s.players) { p.trophies = 0; p.lawTokens = 0; p.blackmail = [] }
    for (const e of Object.values(s.enterprises)) e.owner = null
    s.court = []; s.chairmanShare = false; s.chairman = null; s.stock = [null, null, null, null, null]
    s.parliament.pm = 3
    const base = powerOf(s, 0)
    expect(base).toBe(0)
    s.enterprises['lx:1']!.owner = 0 // social at the top of the Power track: 2
    expect(powerOf(s, 0)).toBe(2)
    s.enterprises['ws:1']!.owner = 0 // manufacturing: bottom space, 0
    expect(powerOf(s, 0)).toBe(2)
    s.court = [0, 0] // company_share second space: 1 each
    expect(powerOf(s, 0)).toBe(4)
    s.players[0]!.lawTokens = 2
    s.players[0]!.trophies = 3
    expect(powerOf(s, 0)).toBe(9)
    expect(powerOf(s, 3)).toBe(2) // the PM
    const pw = Object.values(BLACKMAIL).find((b) => b.power > 0)!
    s.players[1]!.blackmail = [{ id: pw.id, faceUp: false }]
    const down = powerOf(s, 1)
    s.players[1]!.blackmail[0]!.faceUp = true
    expect(powerOf(s, 1)).toBe(down)
    expect(down).toBe(pw.power)
    s.players[2]!.spouses = ['spouse_becky_sharp']
    expect(powerOf(s, 2)).toBe(2)
    expect(s.power.tokens.indexOf('shipping')).toBeGreaterThanOrEqual(2)
  })
})

describe('Draft Variant (rules p5)', () => {
  it('[D1] draftSetup: cards are dealt as hands; each player picks one and passes the rest to the player on their left until none remain', () => {
    for (const [sc, n] of [['1710', 4], ['1758', 3], ['1813', 6], ['1710', 5]] as [ScenarioId, number][]) {
      let s = newGame({ scenario: sc, players: n, seed: 21, draftSetup: true })
      expect(s.phase).toBe('setup')
      expect(s.pending!.kind).toBe('setup_draft')
      const per = Math.floor((12 + (n === 5 ? 3 : n === 6 ? 6 : 0)) / n)
      const hands0 = (s.ext.draft as { hands: string[][] }).hands.map((h) => [...h])
      expect(hands0.every((h) => h.length === per)).toBe(true)
      expect(new Set(hands0.flat()).size).toBe(per * n)
      // nothing has been handed out yet
      expect(s.players.every((p) => p.cash === 0)).toBe(true)
      const seen: Record<number, string[]> = {}
      let round1First: string | null = null
      let guard = 0
      while (s.pending?.kind === 'setup_draft' && guard++ < 200) {
        const p = s.pending.player!
        const opts = legalActions(s)
        expect(opts.every((o) => o.type === 'setup_pick')).toBe(true)
        const hand = (s.pending.data.hand as string[])
        expect(opts.map((o) => o.card).sort()).toEqual([...hand].sort())
        if (s.pending.data.round === 1 && p === 1 && !round1First) { round1First = hand.join(',') }
        // always take the first option
        const pick = opts[0]!
        ;(seen[p] ??= []).push(pick.card)
        expect(() => apply(s, { type: 'setup_pick', player: p, card: 'nope' })).toThrow()
        s = apply(s, pick).state
      }
      // round 2: player 1 sees what player 0 passed on (hand 0 minus player 0's first pick)
      expect(round1First).toBe(hands0[0]!.filter((c) => c !== seen[0]![0]).join(','))
      expect(s.phase).not.toBe('setup')
      expect(s.ext.draft).toBeUndefined()
      expect(checkInvariants(s, true)).toEqual([])
      // every dealt card was given to exactly one player: its owner's totals include its cash
      const dealt = hands0.flat()
      const total = dealt.reduce((m, id) => m + SETUP_CARDS.find((c) => c.id === id)!.items.reduce((k, it) => k + (it.kind === 'cash' ? it.amount : 0), 0), 0)
      expect(s.players.reduce((m, p) => m + p.cash, 0)).toBe(total)
      expect(s.londonDisplay).toHaveLength(3)
      expect(s.chairman).not.toBeNull()
      const res = s.ext.draftResult as string[][]
      expect(res.map((r) => r.length)).toEqual(hands0.map(() => per))
      expect(res.flat().sort()).toEqual([...dealt].sort())
      for (let p = 0; p < n; p++) {
        expect(res[p]!.slice(0, seen[p]!.length)).toEqual(seen[p]) // what they picked themselves comes first
        expect(norm(actualSum(s, p))).toEqual(norm(expectedSum(picksOf(s, p, { [p]: res[p]! }))))
      }
    }
  })
  it('[D2] without draftSetup the cards are dealt at random and no draft decision exists', () => {
    const s = newGame({ scenario: '1710', players: 4, seed: 21 })
    expect(s.pending!.kind).not.toBe('setup_draft')
    expect(s.ext.draft).toBeUndefined()
  })
})
function picksOf(_s: GameState, p: number, seen: Record<number, string[]>): SetupCardDef[] {
  return (seen[p] ?? []).map((id) => SETUP_CARDS.find((c) => c.id === id)!)
}

void ({} as GameConfig)
