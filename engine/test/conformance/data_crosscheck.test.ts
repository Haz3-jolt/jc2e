// Data-vs-image cross-check (rules + card/board/tile images re-rendered by hand). Checklist: NOTES/conformance_data_crosscheck.md (ids D..).
// Every expected value below was typed from the printed component (never copied from src/data) and compared with src/data/index.ts.
import { describe, expect, it } from 'vitest'
import {
  ALLIANCES, BLACKMAIL, DEBT, DIAL, EVENT_TILES, EVENT_TILE_IDS, FAILURE_CARDS, LAWS, LAW_IDS, OFFICE_DEFS, OFFICE_IDS, ORDER_DEFS, ORDER_LINKS, POWER_AWARD,
  POWER_START, POWER_VALUES, PRESTIGE, PRIZES, REGION_DEFS, SCENARIOS, STANDING, STOCK_PRICES,
} from '../../src/data/index.js'
import { Game } from '../../src/game.js'
import { newGame } from '../../src/engine.js'
import { companyExpenses } from '../../src/phases/revenue.js'
import { deregulationStatus } from '../../src/phases/parliament_special.js'
import { companyIsWeak } from '../../src/mech/basic.js'
import { stateAt } from '../helpers.js'
import type { OfficeId } from '../../src/types.js'

describe('D1 offices (Bridge cards p7-9 fronts, backs p18-20)', () => {
  // [id, hiring order on the back, attrition modifier, initial dice (governors), has coin treasury box on the board]
  const rows: [OfficeId, number, number, number | null, boolean][] = [
    ['chairman', 1, 1, null, false],
    ['director_of_trade', 2, 0, null, true],
    ['governor_general', 2, 0, null, true],
    ['manager_of_shipping', 3, 0, null, true],
    ['military_affairs', 4, 0, null, false],
    ['president_bombay', 5, 0, null, true],
    ['president_madras', 6, 0, null, true],
    ['president_bengal', 7, 0, null, true],
    ['superintendent_china', 8, 0, null, false],
    ['governor_bombay', 9, 0, 3, false],
    ['governor_madras', 10, 0, 4, false],
    ['governor_bengal', 11, 0, 4, false],
    ['governor_punjab', 12, 0, 3, false],
    ['governor_delhi', 13, 0, 4, false],
    ['governor_maratha', 14, 0, 3, false],
    ['governor_hyderabad', 15, 0, 3, false],
    ['governor_mysore', 16, 0, 3, false],
  ]
  it('there are exactly 17 office cards', () => {
    expect(OFFICE_IDS.length).toBe(17)
    expect(rows.length).toBe(17)
  })
  for (const [id, order, attr, dice, tre] of rows) {
    it(`${id}: order ${order}, attrition +${attr}, dice ${dice}, treasury ${tre}`, () => {
      const d = OFFICE_DEFS[id]
      expect(d.order).toBe(order)
      expect(d.attrition).toBe(attr)
      expect(d.initialDice).toBe(dice)
      expect(d.hasTreasury).toBe(tre)
    })
  }
  it('Governor of X is attached to region X; Presidents to their home region', () => {
    for (const r of ['bombay', 'madras', 'bengal', 'punjab', 'delhi', 'maratha', 'hyderabad', 'mysore'] as const) expect(OFFICE_DEFS[`governor_${r}` as OfficeId].region).toBe(r)
    for (const p of ['bombay', 'madras', 'bengal'] as const) expect(OFFICE_DEFS[`president_${p}` as OfficeId].presidency).toBe(p)
  })
  it('setup: "£3 in every Company treasury" goes only into boxes that have coins (not Military Affairs / China / Chairman)', () => {
    const s = newGame({ scenario: '1710', players: 4, seed: 2 })
    expect(s.offices.director_of_trade.treasury).toBe(3)
    expect(s.offices.manager_of_shipping.treasury).toBe(3)
    for (const p of ['bombay', 'madras', 'bengal']) expect(s.offices[`president_${p}` as OfficeId].treasury).toBe(3)
    expect(s.offices.military_affairs.treasury).toBe(0)
    expect(s.offices.chairman.treasury).toBe(0)
    const s58 = newGame({ scenario: '1758', players: 4, seed: 2 })
    expect(s58.offices.director_of_trade.treasury).toBe(4)
    expect(s58.offices.president_madras.treasury).toBe(4)
    const s13 = newGame({ scenario: '1813', players: 5, seed: 2 })
    expect(s13.offices.governor_general.inPlay).toBe(true)
    expect(s13.offices.governor_general.treasury).toBe(3)
    expect(s13.offices.superintendent_china.inPlay).toBe(true)
  })
  it('six Company failure cards with their printed numbers', () => {
    expect(FAILURE_CARDS.map((f) => f.id)).toEqual([
      'court_of_directors_blameless', 'careless_shipbuilders_indicted', 'industrys_greed_condemned', 'parliament_exposed', 'military_rebuked', 'british_despots_of_india',
    ])
    const t = (id: string) => FAILURE_CARDS.find((f) => f.id === id)!.text
    expect(t('careless_shipbuilders_indicted')).toMatch(/1VP for each of their shipyards/)
    expect(t('parliament_exposed')).toMatch(/1VP for each of their passed law tokens.*2VP/)
    expect(t('military_rebuked')).toMatch(/half of the sum of their officers, Commanders, and trophies \(rounding down\)/)
    expect(t('british_despots_of_india')).toMatch(/2VP for each of their Governors or by 4VP for the Governor General/)
  })
})

describe('D2 board tracks (Game Board)', () => {
  it('prize boxes top to bottom: cost / VP / upkeep / window icons', () => {
    expect(PRIZES.map((p) => [p.cost, p.vp, p.upkeep, p.windows])).toEqual([
      [2, 0, 0, 0],
      [4, 2, 1, 1],
      [8, 4, 2, 2],
      [14, 8, 3, 3],
      [20, 12, 4, 4],
    ])
  })
  it('Standing track: F, then 7 spaces; lined = 1..3 (1 has the star), S = 4; expectations 4..16', () => {
    expect(STANDING.failure).toBe(0)
    expect(STANDING.max).toBe(7)
    expect(STANDING.lined).toEqual([1, 2, 3])
    expect(STANDING.star).toBe(1)
    expect(STANDING.special).toBe(4)
    expect(STANDING.expectations.slice(1)).toEqual([4, 6, 8, 10, 12, 14, 16])
  })
  it('Debt track 0..8: lined 5,6,7,8 and star on 8', () => {
    expect(DEBT.max).toBe(8)
    expect(DEBT.lined).toEqual([5, 6, 7, 8])
    expect(DEBT.star).toBe(8)
  })
  it('Stock Exchange slots flow 2,3,3,4,5 into the Court (5 is rightmost)', () => {
    expect(STOCK_PRICES).toEqual([2, 3, 3, 4, 5])
  })
  it('Power track: Social 2, Company Share 1, Shipping 0, Manufacturing 0', () => {
    expect(POWER_START).toEqual(['social', 'company_share', 'shipping', 'manufacturing'])
    expect(POWER_VALUES).toEqual([2, 1, 0, 0])
  })
  it('Power Award table: turns 1-3 -> 3/1, 4-6 -> 5/2, 7-8 -> 8/4', () => {
    for (const t of [1, 2, 3]) expect(POWER_AWARD(t)).toEqual({ first: 3, second: 1 })
    for (const t of [4, 5, 6]) expect(POWER_AWARD(t)).toEqual({ first: 5, second: 2 })
    for (const t of [7, 8]) expect(POWER_AWARD(t)).toEqual({ first: 8, second: 4 })
  })
  it('Turn track: scenario start marks 1/3/5 (1710/1758/1813) and end lines after 5/7/8', () => {
    expect([SCENARIOS['1710'].startTurn, SCENARIOS['1758'].startTurn, SCENARIOS['1813'].startTurn]).toEqual([1, 3, 5])
    expect([SCENARIOS['1710'].finalTurn, SCENARIOS['1758'].finalTurn, SCENARIOS['1813'].finalTurn]).toEqual([5, 7, 8])
    expect(SCENARIOS.long_1710.startTurn).toBe(1)
    expect(SCENARIOS.long_1710.finalTurn).toBe(8)
    for (const [sc, st, fin] of [['1710', 1, 5], ['1758', 3, 7], ['1813', 5, 8]] as const) {
      const s = newGame({ scenario: sc, players: 4, seed: 4 })
      expect([s.turn, s.finalTurn]).toEqual([st, fin])
    }
  })
  it('the game ends after the printed final turn (upkeep of the final turn goes to Final Scoring, otherwise a new turn starts)', () => {
    const s = stateAt({ scenario: '1710' }, 'upkeep', 'start', (s) => {
      s.turn = 5
    })
    expect(['final', 'over']).toContain(s.phase)
    const t = stateAt({ scenario: '1710' }, 'upkeep', 'start', (s) => {
      s.turn = 4
    })
    expect(t.turn).toBe(5)
    expect(['final', 'over']).not.toContain(t.phase)
  })
})

describe('D3 Company Standing / Debt rules tied to the track', () => {
  const run = (standing: number, balance: number) =>
    stateAt({}, 'revenue', 'start', (s) => {
      for (const a of ['bombay', 'madras', 'bengal'] as const) s.armies[a].pieces = []
      for (const sh of Object.values(s.ships)) sh.location = 'yard'
      s.extraShips = { W: 0, S: 0, E: 0 }
      s.companyShips = { W: 0, S: 0, E: 0 }
      s.offices.superintendent_china.ships = 0
      s.company.debt = 0
      s.company.standing = standing
      s.company.balance = balance
      s.chairman = null
      s.chairmanShare = false
      s.court = []
    })
  for (let i = 1; i <= 7; i++) {
    const exp = [4, 6, 8, 10, 12, 14, 16][i - 1]!
    it(`standing space ${i}: expectation £${exp} (balance ${exp - 1} lowers, ${exp} does not)`, () => {
      expect(run(i, exp - 1).company.standing).toBe(i - 1)
      expect(run(i, exp).company.standing).toBe(i)
    })
  }
  it('Debt expenses: £1 per Debt on the track (£2 with Company Aids Government)', () => {
    const s = newGame({ scenario: '1710', players: 4, seed: 5 })
    for (const a of ['bombay', 'madras', 'bengal'] as const) s.armies[a].pieces = []
    for (const sh of Object.values(s.ships)) sh.location = 'yard'
    s.company.debt = 3
    expect(companyExpenses(s).debt).toBe(3)
    s.company.passedLaws.push('law_company_aids_government')
    expect(companyExpenses(s).debt).toBe(6)
  })
  it('lined spaces: Standing 1,2,3 and Debt 5..8 make shares weak; Standing 4+ / Debt 0..4 do not', () => {
    const s = newGame({ scenario: '1710', players: 4, seed: 5 })
    for (let st = 1; st <= 7; st++)
      for (let d = 0; d <= 8; d++) {
        s.company.standing = st
        s.company.debt = d
        expect(companyIsWeak(s)).toBe(st <= 3 || d >= 5)
      }
  })
  it('star spaces force the Deregulation session (Standing 1 or Debt 8); other lined spaces only allow it', () => {
    const mk = (standing: number, debt: number) => {
      const s = newGame({ scenario: '1758', players: 4, seed: 6 })
      s.company.standing = standing
      s.company.debt = debt
      return deregulationStatus(new Game(s))
    }
    expect(mk(1, 0)).toMatchObject({ available: true, mustCall: true, lined: 1 })
    expect(mk(4, 8)).toMatchObject({ available: true, mustCall: true, lined: 1 })
    expect(mk(2, 3)).toMatchObject({ available: true, mustCall: false, lined: 1 })
    expect(mk(4, 6)).toMatchObject({ available: true, mustCall: false, lined: 1 })
    expect(mk(3, 7)).toMatchObject({ available: true, mustCall: false, lined: 2 })
    expect(mk(4, 4).available).toBe(false)
    expect(mk(5, 0).available).toBe(false)
  })
})

describe('D4 local alliances (punchboard sheets 5-6, Board army boxes)', () => {
  // [id, army box, strength, cost]
  const rows: [string, string, number, number][] = [
    ['rajput_prince', 'bombay', 3, 5],
    ['sikhs', 'bombay', 2, 3],
    ['nizam', 'madras', 2, 3],
    ['arcot', 'madras', 2, 4],
    ['awadh', 'bengal', 2, 4],
    ['jagat_seths', 'bengal', 2, 4],
    ['orissa', 'bengal', 1, 2],
  ]
  it('seven alliance pieces', () => {
    expect(ALLIANCES.length).toBe(7)
  })
  for (const [id, army, str, cost] of rows)
    it(`${id}: ${army} army, strength ${str}, £${cost}`, () => {
      const a = ALLIANCES.find((x) => x.id === id)!
      expect([a.army, a.strength, a.cost]).toEqual([army, str, cost])
    })
})

describe('D5 map: loot, orders, export icons, links', () => {
  it('loot token values (punchboard sheets 1-5)', () => {
    const loot = { punjab: 6, delhi: 8, bengal: 6, bombay: 4, maratha: 3, mysore: 5, madras: 5, hyderabad: 7 }
    for (const [r, v] of Object.entries(loot)) expect(REGION_DEFS[r as keyof typeof REGION_DEFS].lootValue).toBe(v)
  })
  it('export (crate) icons: Delhi 1, Bengal 2, Hyderabad 1, Madras 1', () => {
    const e = Object.fromEntries(Object.values(REGION_DEFS).map((r) => [r.id, r.exportIcons]))
    expect(e).toEqual({ punjab: 0, delhi: 1, bengal: 2, maratha: 0, bombay: 0, hyderabad: 1, mysore: 0, madras: 1 })
  })
  it('orders: big value / small value / home port, north to south', () => {
    const rows: [string, number, number, boolean][] = [
      ['punjab_1', 7, 3, false],
      ['delhi_1', 5, 2, false], ['delhi_2', 5, 2, false], ['delhi_3', 3, 1, false],
      ['bengal_1', 5, 2, false], ['bengal_2', 6, 3, true],
      ['maratha_1', 4, 2, false], ['maratha_2', 3, 1, false], ['maratha_3', 2, 1, false],
      ['bombay_1', 3, 1, false], ['bombay_2', 3, 1, false], ['bombay_3', 4, 2, true],
      ['hyderabad_1', 7, 3, false],
      ['mysore_1', 3, 1, false], ['mysore_2', 6, 3, false],
      ['madras_1', 5, 2, true], ['madras_2', 4, 2, false],
    ]
    expect(Object.keys(ORDER_DEFS).length).toBe(rows.length)
    for (const [id, v, sv, hp] of rows) expect([ORDER_DEFS[id]!.value, ORDER_DEFS[id]!.smallValue, ORDER_DEFS[id]!.homePort]).toEqual([v, sv, hp])
    for (const r of Object.values(REGION_DEFS)) r.orders.forEach((o, i) => expect(ORDER_DEFS[o]!.northRank).toBe(i + 1))
  })
  it('dotted order links (20)', () => {
    const want = [
      ['punjab_1', 'delhi_1'], ['punjab_1', 'bombay_1'], ['delhi_1', 'delhi_3'], ['delhi_3', 'delhi_2'], ['delhi_3', 'bombay_1'], ['delhi_2', 'maratha_1'],
      ['maratha_1', 'bengal_1'], ['bengal_1', 'bengal_2'], ['bengal_1', 'maratha_3'], ['maratha_2', 'bombay_2'], ['maratha_2', 'maratha_3'], ['maratha_3', 'hyderabad_1'],
      ['bombay_1', 'bombay_3'], ['bombay_2', 'bombay_3'], ['bombay_3', 'mysore_1'], ['hyderabad_1', 'mysore_2'], ['hyderabad_1', 'madras_1'], ['mysore_1', 'mysore_2'],
      ['mysore_2', 'madras_2'], ['madras_1', 'madras_2'],
    ].map((p) => [...p].sort().join('|'))
    expect(ORDER_LINKS.map((p) => [...p].sort().join('|')).sort()).toEqual(want.sort())
  })
  it('each region has one marker of each shape, and adjacency is symmetric', () => {
    for (const r of Object.values(REGION_DEFS)) {
      expect(Object.keys(r.borderByShape).sort()).toEqual(['circle', 'square', 'triangle'])
      for (const n of r.neighborsClockwise) expect(REGION_DEFS[n].neighborsClockwise).toContain(r.id)
    }
    // rulebook example: Mysore circle -> Bombay, triangle -> Hyderabad
    expect(REGION_DEFS.mysore.borderByShape.circle).toBe('bombay')
    expect(REGION_DEFS.mysore.borderByShape.triangle).toBe('hyderabad')
  })
})

describe('D6 India event tiles (Ganjifa fronts = region painting, backs = event + small paired-front circle)', () => {
  // [region on the painted side, type, modifier|windfall, shape]
  const want: [string, string, number | null, string | null][] = [
    ['punjab', 'crisis', -1, 'circle'], ['punjab', 'turmoil', null, null], ['punjab', 'leader', 3, 'circle'],
    ['delhi', 'crisis', 0, 'triangle'], ['delhi', 'turmoil', null, null],
    ['bombay', 'crisis', 1, 'square'], ['bombay', 'turmoil', null, null], ['bombay', 'leader', 2, 'square'],
    ['maratha', 'crisis', 3, 'circle'], ['maratha', 'turmoil', null, null], ['maratha', 'foreign_invasion', null, null],
    ['bengal', 'crisis', 1, 'triangle'], ['bengal', 'leader', 2, 'triangle'],
    ['hyderabad', 'windfall', 1, null], ['hyderabad', 'leader', 4, 'triangle'],
    ['mysore', 'crisis', 2, 'square'], ['mysore', 'peace', null, 'square'],
    ['madras', 'windfall', 1, null], ['madras', 'peace', null, 'triangle'], ['madras', 'shuffle', null, 'circle'],
  ]
  it('20 tiles, matching the Pocket Guide to India', () => {
    expect(EVENT_TILE_IDS.length).toBe(20)
    const got = EVENT_TILE_IDS.map((id) => {
      const t = EVENT_TILES[id]!
      return [t.region, t.type, t.type === 'windfall' ? t.windfall : t.modifier, t.shape].join('/')
    }).sort()
    expect(got).toEqual(want.map((w) => w.join('/')).sort())
  })
  it('counts by type: 6 crisis, 4 turmoil, 2 windfall, 4 leader, 2 peace, 1 shuffle, 1 foreign invasion', () => {
    const c: Record<string, number> = {}
    for (const id of EVENT_TILE_IDS) c[EVENT_TILES[id]!.type] = (c[EVENT_TILES[id]!.type] ?? 0) + 1
    expect(c).toEqual({ crisis: 6, turmoil: 4, windfall: 2, leader: 4, peace: 2, shuffle: 1, foreign_invasion: 1 })
  })
})

describe('D7 laws (Bridge cards p4-6 + Deregulation p7)', () => {
  // id: [number, starting support, policy icon, tax/power/bonus label, extra family action, dilemma]
  const T = (x: string | null) => x
  const rows: [string, number, number | null, string | null, string | null, string | null, boolean][] = [
    ['law_calico_acts', 31, 1, 'manufacturing', null, 'purchase_workshop', false],
    ['law_envoy_to_china', 32, -3, 'shipping', null, null, false],
    ['law_army_spending', 33, -4, null, 'tax', 'enlist_officer', false],
    ['law_board_of_control', 34, 0, null, 'power', null, false],
    ['law_debt_restructure', 35, -3, null, 'tax', 'seek_share', false],
    ['law_inclosure_acts', 36, -4, null, 'bonus', null, false],
    ['law_tenure_limits', 37, 0, null, 'power', 'enlist_writer', false],
    ['law_sepoy_recruitment', 38, -3, null, 'bonus', null, false],
    ['law_ship_subsidy', 39, -3, null, 'tax', 'purchase_shipyard', false],
    ['law_trade_regulations', 40, -1, 'shipping', null, null, false],
    ['law_zamindar_taxes', 41, -2, 'company_share', null, null, false],
    ['law_treasure_reform', 42, -3, 'company_share', null, null, false],
    ['law_governor_general', 43, 1, 'shipping', null, null, false],
    ['law_industry_subsidy', 44, -3, null, 'tax', null, false],
    ['law_writer_privileges', 45, -3, 'manufacturing', null, null, false],
    ['law_window_tax_repeal', 46, -5, 'social', null, 'purchase_luxury', false],
    ['law_military_oversight', 47, 5, 'company_share', null, null, false],
    ['law_writer_graft_reform', 48, 0, null, 'power', null, false],
    ['law_company_aids_government', 49, 1, null, 'power', null, false],
    ['law_royal_protection', 50, -3, 'social', null, null, false],
    ['law_public_demands_impeachment', 51, 1, null, 'power', null, true],
    ['law_old_ideas_made_new', 52, null, null, null, null, true],
    ['law_relief_demanded_for_indian_famine', 53, 1, null, 'tax', null, true],
    ['law_masses_demand_franchise', 54, 1, 'social', null, null, true],
    ['law_war_against_france', 55, 1, null, 'tax', null, true],
    ['law_deregulation', 56, null, null, null, null, false],
  ]
  it('26 law cards numbered 31..56', () => {
    expect(LAW_IDS.length).toBe(26)
    expect(LAW_IDS.map((l) => LAWS[l]!.number).sort((a, b) => a - b)).toEqual(Array.from({ length: 26 }, (_, i) => 31 + i))
  })
  for (const [id, num, sup, tgt, lab, extra, dil] of rows)
    it(`${num} ${id}: support ${sup}, icon ${T(tgt)}, label ${T(lab)}, extra ${T(extra)}, dilemma ${dil}`, () => {
      const l = LAWS[id]!
      expect(l.number).toBe(num)
      expect(l.support).toBe(sup)
      expect(l.target).toBe(tgt)
      expect(l.label).toBe(lab)
      expect(l.extraAction).toBe(extra)
      expect(l.dilemma).toBe(dil)
    })
  it('Policy dial has one start mark per scenario', () => {
    expect(DIAL.length).toBeGreaterThan(0)
    const marks = DIAL.filter((d) => d.scenarioMark).map((d) => d.scenarioMark)
    expect(marks.sort()).toEqual(['1710', '1758', '1813'])
  })
})

describe('D8 prestige & blackmail (Bridge cards p1-3)', () => {
  it('blackmail power icons: Prime Minister\'s Ear 2, Company Fraud 2, Letters 1, Leadenhall 2, India 2, Hiring Pref 1, Envoy none, Mercantile 1, Diplomatic 2, Man on the Inside 1', () => {
    const want: Record<string, number> = {
      bm_prime_ministers_ear: 2, bm_company_fraud: 2, bm_letters_of_introduction: 1, bm_scandal_leadenhall_street: 2, bm_scandal_in_india: 2,
      bm_hiring_preference: 1, bm_envoy_to_the_mughals: 0, bm_mercantile_connection: 1, bm_diplomatic_connection: 2, bm_man_on_the_inside: 1,
    }
    expect(Object.keys(BLACKMAIL).sort()).toEqual(Object.keys(want).sort())
    for (const [id, v] of Object.entries(want)) expect(BLACKMAIL[id]!.power).toBe(v)
  })
  it('spouses: VP badge / retirement discount / power (Becky Sharp: power icon 2, no VP, no discount)', () => {
    const want: Record<string, [number, number, number]> = {
      spouse_mr_rochester: [2, 2, 0], spouse_esther_summerson: [2, 1, 0], spouse_john_thorpe: [2, 2, 0], spouse_violet_effingham: [3, 1, 0], spouse_joseph_sedley: [2, 1, 0],
      spouse_becky_sharp: [0, 0, 2], spouse_william_collins: [2, 1, 0], spouse_lady_glencora: [2, 2, 0], spouse_lord_highgate: [3, 2, 0], spouse_lady_newcome: [3, 2, 0],
    }
    for (const [id, [vp, disc, pw]] of Object.entries(want)) expect([PRESTIGE[id]!.vp, PRESTIGE[id]!.discount, PRESTIGE[id]!.power]).toEqual([vp, disc, pw])
  })
  it('prestige enterprises: type, votes, windows', () => {
    const want: Record<string, [string, number, number]> = {
      ent_shipbuilders: ['shipping', 0, 0], ent_tax_collectors: ['manufacturing', 0, 0], ent_labour_newspaper: ['manufacturing', 4, 0], ent_foundry: ['manufacturing', 0, 0],
      ent_stock_broker: ['social', 0, 0], ent_social_magazine: ['social', 4, 0], ent_scottish_castle: ['social', 0, 2],
      ent_rotten_borough_1: ['social', 3, 0], ent_rotten_borough_2: ['social', 3, 0], ent_rotten_borough_3: ['social', 3, 0],
    }
    for (const [id, [t, v, w]] of Object.entries(want)) expect([PRESTIGE[id]!.enterpriseType, PRESTIGE[id]!.votes, PRESTIGE[id]!.windows]).toEqual([t, v, w])
    expect(Object.keys(PRESTIGE).length).toBe(20)
  })
  it('Scottish Castle: the round badge is the Power icon (rules p9 legend: round = Power, diamond = VP), so it is Power 3 and 0 VP (agreed with the cards auditor)', () => {
    expect(PRESTIGE.ent_scottish_castle!.vp).toBe(0)
    expect(PRESTIGE.ent_scottish_castle!.power).toBe(3)
  })
})

describe('D9 scenario cards (Bridge cards p9 fronts and Situation-in-India backs)', () => {
  it('Standing / Debt / treasury / regiments / ships / passed laws', () => {
    const a = SCENARIOS['1710']
    expect([a.standing, STANDING.expectations[a.standing], a.debt, a.treasury, a.passedLaws]).toEqual([4, 10, 0, 3, ['law_royal_protection']])
    expect(a.regiments).toEqual({ bombay: 1, madras: 1, bengal: 1 })
    expect(a.companyShips).toEqual({ W: 0, S: 0, E: 0 })
    const b = SCENARIOS['1758']
    expect([b.standing, STANDING.expectations[b.standing], b.debt, b.treasury, b.passedLaws]).toEqual([5, 12, 3, 4, ['law_calico_acts']])
    expect(b.regiments).toEqual({ bombay: 1, madras: 1, bengal: 1 })
    expect(b.companyShips).toEqual({ W: 0, S: 0, E: 1 })
    expect(b.regions.bengal.controlled).toBe('bengal')
    const c = SCENARIOS['1813']
    expect([c.standing, STANDING.expectations[c.standing], c.debt, c.treasury]).toEqual([4, 10, 0, 3])
    expect(c.passedLaws.sort()).toEqual(['law_calico_acts', 'law_deregulation', 'law_military_oversight'])
    expect(c.regiments).toEqual({ bombay: 2, madras: 2, bengal: 2 })
    expect(c.companyShips).toEqual({ W: 1, S: 1, E: 1 })
    expect(c.shareValue).toBe(2)
    expect(c.chinaOpen).toBe(true)
    expect(c.governorGeneral).toBe(true)
    expect(Object.fromEntries(['bombay', 'madras', 'bengal'].map((p) => [p, c.regions[p as 'bombay'].controlled]))).toEqual({ bombay: 'bombay', madras: 'madras', bengal: 'bengal' })
  })
  // tower level, flag, closed orders, elephant
  const sit: Record<string, { tower: Record<string, number>; flag: Record<string, string | null>; closed: string[]; elephant: [string, string | null] }> = {
    '1710': {
      tower: { punjab: 0, delhi: 1, bengal: 1, maratha: 2, bombay: 1, hyderabad: 1, mysore: 1, madras: 1 },
      flag: { punjab: 'delhi', delhi: 'capital', maratha: 'delhi' },
      closed: ['punjab_1', 'delhi_2', 'delhi_3', 'maratha_2', 'bombay_2', 'hyderabad_1', 'madras_2'],
      elephant: ['maratha', 'delhi'],
    },
    '1758': {
      tower: { punjab: 1, delhi: 1, bengal: 0, maratha: 2, bombay: 2, hyderabad: 1, mysore: 2, madras: 1 },
      flag: { punjab: 'delhi', delhi: 'capital' },
      closed: ['punjab_1', 'delhi_2', 'delhi_3', 'hyderabad_1', 'mysore_2', 'madras_1', 'madras_2'],
      elephant: ['delhi', 'bengal'],
    },
    '1813': {
      tower: { punjab: 2, delhi: 1, bengal: 0, maratha: 2, bombay: 0, hyderabad: 1, mysore: 2, madras: 0 },
      flag: {},
      closed: ['punjab_1', 'delhi_2', 'delhi_3', 'maratha_2', 'bengal_1', 'bengal_2', 'madras_2'],
      elephant: ['mysore', 'madras'],
    },
  }
  for (const sc of ['1710', '1758', '1813'] as const)
    it(`${sc} situation in India (towers, flags, closed orders, Elephant)`, () => {
      const d = SCENARIOS[sc]
      const w = sit[sc]!
      for (const [r, t] of Object.entries(w.tower)) expect(d.regions[r as 'bombay'].tower).toBe(t)
      for (const r of Object.keys(d.regions)) expect(d.regions[r as 'bombay'].flag).toBe(w.flag[r] ?? null)
      expect(Object.values(d.regions).flatMap((r) => r.closed).sort()).toEqual([...w.closed].sort())
      expect([d.elephant.region, d.elephant.facing]).toEqual(w.elephant)
    })
})
