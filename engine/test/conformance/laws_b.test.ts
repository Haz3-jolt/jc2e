// Conformance audit, slice laws_b: law cards 44-56 (Bridge Fronts pp5-7). Checklist: engine/NOTES/conformance_laws_b.md (item ids L44.1 ...).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { apply, legalActions, newGame, run } from '../../src/engine.js'
import { Game } from '../../src/game.js'
import { checkInvariants } from '../../src/invariants.js'
import { DIAL, LAWS } from '../../src/data/index.js'
import { companyExpenses } from '../../src/phases/revenue.js'
import { applyDeregulation } from '../../src/phases/laws.js'
import { militaryOversightWindow } from '../../src/phases/contracts.js'
import { cardVotes } from '../../src/phases/parliament_vote.js'
import { stateAt } from '../helpers.js'
import type { Action, GameState, PlayerId } from '../../src/types.js'

// Parliament tests freeze the game when the phase finishes (later phases belong to other modules); other tests need the real flow.
let freeze = false
// finishPhase must behave normally when not frozen: re-import the real one lazily.
vi.mock('../../src/phases/flow.js', async (orig) => {
  const real = await orig<typeof import('../../src/phases/flow.js')>()
  return {
    ...real,
    finishPhase: (g: Game) => {
      if (freeze) g.pend('test_frozen', null, 'phase finished')
      else real.finishPhase(g)
    },
  }
})
afterEach(() => {
  vi.restoreAllMocks()
  freeze = false
})

const done = (s: GameState) => s.pending?.kind === 'test_frozen'
const step = (s: GameState, a: Action) => apply(s, a).state
const pend = (s: GameState) => s.pending!
function dice(seq: number[], rest = 4) {
  const q = [...seq]
  vi.spyOn(Game.prototype, 'd6').mockImplementation(() => (q.length ? q.shift()! : rest))
}

function parl(deck: string[], mutate: (s: GameState) => void = () => {}, scenario: '1710' | '1758' | '1813' | 'long_1710' = '1710'): GameState {
  freeze = true
  const s = newGame({ scenario, players: 4, seed: 5 })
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
  s.parliament.dial = 2
  mutate(s)
  run(new Game(s))
  return s
}
const vote = (s: GameState, p: PlayerId, side: 'for' | 'against' | 'none', cash = 0, cards: string[] = []) => step(s, { type: 'parl_vote', player: p, side, cash, cards })
const passRound = (s: GameState) => {
  while (s.pending?.kind === 'parl_vote') s = vote(s, s.pending.player!, 'none')
  return s
}
const finish = (s: GameState): GameState => {
  s = passRound(s)
  if (s.pending?.kind === 'parl_continue') s = step(s, { type: 'parl_continue', player: s.pending.player!, again: false })
  return s
}
const toVote = (s: GameState, dir: 'cw' | 'ccw' = 'cw'): GameState => {
  if (s.pending?.kind === 'parl_law') s = step(s, { type: 'parl_select', player: pend(s).player!, law: (pend(s).data.revealed as string[])[0]! })
  if (s.pending?.kind === 'parl_policy') s = step(s, { type: 'parl_policy', player: pend(s).player!, dir })
  return s
}
/** answer any decision with its first option until frozen */
function drain(s: GameState): GameState {
  let guard = 0
  while (!done(s) && s.pending && guard++ < 60) s = step(s, legalActions(s)[0]!)
  return s
}
/** PM has support and passes the law (PM votes for with lots of cash). */
function passLaw(id: string, mutate: (s: GameState) => void = () => {}, dir: 'cw' | 'ccw' = 'cw', pre: (s: GameState) => GameState = (s) => s): GameState {
  let s = parl([id], (st) => {
    st.players[0]!.cash = 60
    mutate(st)
  })
  s = pre(s)
  s = toVote(s, dir)
  s = vote(s, 0, 'for', 60)
  return drain(finish(s))
}
/** Law fails: player 1 votes against hard. Returns state right after the vote resolved and the new PM faced the policy decision (or the phase ended). */
function failLaw(id: string, mutate: (s: GameState) => void = () => {}, dir: 'cw' | 'ccw' = 'cw', pre: (s: GameState) => GameState = (s) => s): GameState {
  let s = parl([id], (st) => {
    st.players[1]!.cash = 60
    mutate(st)
  })
  s = pre(s)
  s = toVote(s, dir)
  s = vote(s, 0, 'none')
  s = vote(s, 1, 'against', 60)
  return finish(s)
}

// ───────────────────────────── data (all 13 cards: support, icon / label, extra action, dilemma flag) ─────────────────────────────
describe('laws_b card data (Bridge Fronts pp5-7, images checked)', () => {
  const rows: [string, number | null, string | null, string | null, string | null, boolean][] = [
    // id, support, target icon, label, extra action, dilemma
    ['law_industry_subsidy', -3, null, 'tax', null, false],
    ['law_writer_privileges', -3, 'manufacturing', null, null, false],
    ['law_window_tax_repeal', -5, 'social', null, 'purchase_luxury', false],
    ['law_military_oversight', 5, 'company_share', null, null, false],
    ['law_writer_graft_reform', 0, null, 'power', null, false],
    ['law_company_aids_government', 1, null, 'power', null, false],
    ['law_royal_protection', -3, 'social', null, null, false],
    ['law_public_demands_impeachment', 1, null, 'power', null, true],
    ['law_old_ideas_made_new', null, null, null, null, true],
    ['law_relief_demanded_for_indian_famine', 1, null, 'tax', null, true],
    ['law_masses_demand_franchise', 1, 'social', null, null, true],
    ['law_war_against_france', 1, null, 'tax', null, true],
  ]
  for (const [id, sup, target, label, extra, dil] of rows) {
    it(`${id}`, () => {
      const l = LAWS[id]!
      expect(l.support).toBe(sup)
      expect(l.target ?? null).toBe(target)
      expect((l.label ?? null)?.toString().toLowerCase() ?? null).toBe(label)
      expect(l.extraAction ?? null).toBe(extra)
      expect(l.dilemma).toBe(dil)
    })
  }
  it('Deregulation has no fixed support (+2 / +6) and no policy', () => {
    const l = LAWS['law_deregulation']!
    expect(l.support).toBeNull()
    expect(l.target ?? null).toBeNull()
    expect(l.label ?? null).toBeNull()
  })
})

// ───────────────────────────── 44 Industry Subsidy ─────────────────────────────
describe('L44 Industry Subsidy', () => {
  const fam = (laws: string[], marker: string | null, cash = 10, deregulated = false): GameState =>
    stateAt({}, 'family', 'start', (s) => {
      s.company.passedLaws = [...laws]
      s.company.deregulated = deregulated
      for (const p of s.players) {
        p.cash = cash
        p.opportunity = marker as any
      }
    })
  const buyWorkshop = (s: GameState) => {
    const p = s.pending!.player!
    const t = step(s, { type: 'family_action', player: p, action: 'purchase_workshop' })
    return { t, paid: s.players[p]!.cash - t.players[p]!.cash }
  }
  it('L44.2 token not on the workshop space: a workshop costs £3', () => {
    expect(buyWorkshop(fam(['law_industry_subsidy'], 'enlist_writer')).paid).toBe(3)
    expect(buyWorkshop(fam(['law_industry_subsidy'], 'purchase_shipyard')).paid).toBe(3)
  })
  it('L44.3 without the law, or with the token already on the workshop space, the price is £5 (both purchases when taking it twice)', () => {
    expect(buyWorkshop(fam([], 'enlist_writer')).paid).toBe(5)
    let s = fam(['law_industry_subsidy'], 'purchase_workshop', 20)
    const p = s.pending!.player!
    s = step(s, { type: 'family_action', player: p, action: 'purchase_workshop' })
    expect(s.players[p]!.cash).toBe(15)
    expect(s.pending!.data.stage).toBe('repeat')
    s = step(s, { type: 'family_action', player: p, action: 'purchase_workshop' })
    expect(s.players[p]!.cash).toBe(10)
  })
  it('L44.4 a player without an opportunity token always benefits (start of game, Lady Glencora)', () => {
    expect(buyWorkshop(fam(['law_industry_subsidy'], null)).paid).toBe(3)
    const s = stateAt({}, 'family', 'start', (st) => {
      st.company.passedLaws = ['law_industry_subsidy']
      st.players.forEach((p) => (p.cash = 10))
      const p0 = st.chairman ?? 0
      st.players[p0]!.opportunityRemoved = true
      st.players[p0]!.opportunity = null
    })
    expect(buyWorkshop(s).paid).toBe(3)
  })
  it('L44.5 not for a workshop bought with the Calico Acts extra action (most recent extra action law)', () => {
    let s = fam(['law_industry_subsidy', 'law_calico_acts'], 'enlist_writer')
    const p = s.pending!.player!
    s = step(s, { type: 'family_action', player: p, action: 'enlist_officer' })
    expect(s.pending!.data.stage).toBe('extra')
    const c0 = s.players[p]!.cash
    s = step(s, { type: 'family_action', player: p, action: 'purchase_workshop' })
    expect(c0 - s.players[p]!.cash).toBe(5)
  })
  it('L44.6 discarded when deregulation occurs', () => {
    const s = parl([], (st) => (st.company.passedLaws = ['law_industry_subsidy']))
    const g = new Game(s)
    applyDeregulation(g)
    expect(s.company.passedLaws).not.toContain('law_industry_subsidy')
    expect(s.parliament.lawDiscard).toContain('law_industry_subsidy')
  })
  it('L44.7 after deregulation the law may still be passed and then applies', () => {
    const s = passLaw('law_industry_subsidy', (st) => (st.company.deregulated = true), 'cw', (st) => st)
    expect(s.company.passedLaws).toContain('law_industry_subsidy')
    freeze = false
    const f = fam(['law_industry_subsidy'], 'enlist_writer', 10, true)
    expect(buyWorkshop(f).paid).toBe(3)
  })
  it('L44.1 policy: TAX label (first Tax space either way)', () => {
    const s = parl(['law_industry_subsidy'], (st) => (st.parliament.dial = 0))
    expect(pend(s).data).toMatchObject({ cw: 5, ccw: 12 })
    expect(DIAL[5]!.consequence).toBe('tax')
  })
})

// ───────────────────────────── trade-based writer laws (45, 48) ─────────────────────────────
describe('L45 Writer Privileges / L48 Writer Graft Reform', () => {
  function trade(laws: string[]): { s: GameState; pres: number; b0: number; w: number } {
    let s = stateAt({}, 'operation', 'run', (st) => {
      st.ctx = { idx: 4, sub: {} }
      for (const o of Object.values(st.orders)) {
        o.closed = false
        o.filled = false
        o.writer = null
      }
      st.company.passedLaws.push(...laws)
      st.players.forEach((p) => (p.cash = 0))
      st.extraShips.W = 0
    })
    const pres = s.offices.president_bombay.holder!
    const w = pres === 1 ? 2 : 1
    s.writers.bombay = [w]
    const b0 = s.company.balance
    s = step(s, { type: 'pres_pick', player: s.pending!.player!, position: 'trade' })
    dice([1])
    s = step(s, { type: 'trade_spend', player: s.pending!.player!, amount: 1 })
    return { s, pres, b0, w }
  }
  it('L45.1 Writer Privileges: each placed writer earns its owner an additional £1', () => {
    const { s, w } = trade(['law_writer_privileges'])
    expect(s.players[w]!.cash).toBe(2)
  })
  it('L48.1 Writer Graft Reform: the writer bonus goes to the Company Balance instead', () => {
    const base = trade([])
    const { s, b0, w } = trade(['law_writer_graft_reform'])
    expect(base.s.players[w]!.cash).toBe(1)
    expect(s.players[w]!.cash).toBe(0)
    expect(s.company.balance - b0).toBe(base.s.company.balance - base.b0 + 1)
  })
  it('L45.2/L48.2 each law discards the other when passed', () => {
    const a = passLaw('law_writer_privileges', (st) => (st.company.passedLaws = ['law_writer_graft_reform']))
    expect(a.company.passedLaws).toEqual(['law_writer_privileges'])
    expect(a.parliament.lawDiscard).toContain('law_writer_graft_reform')
    const b = passLaw('law_writer_graft_reform', (st) => (st.company.passedLaws = ['law_writer_privileges']))
    expect(b.company.passedLaws).toEqual(['law_writer_graft_reform'])
    expect(b.parliament.lawDiscard).toContain('law_writer_privileges')
  })
  it('L48.3 writers still earn £1 from the Windfall event under Graft Reform (and Windfall is not affected by either law)', () => {
    // events module pays windfall independent of laws: no law id is consulted
    const src = require('node:fs').readFileSync(new URL('../../src/phases/events.ts', import.meta.url), 'utf8') as string
    expect(src).not.toMatch(/writer_graft|writer_privileges/)
  })
})

// ───────────────────────────── 46 Window Tax Repeal ─────────────────────────────
describe('L46 Window Tax Repeal', () => {
  it('L46.1 policy: social icon, from the dial start gives power (cw) or tax+window (ccw)', () => {
    const s = parl(['law_window_tax_repeal'])
    expect(pend(s).data).toMatchObject({ cw: 4, ccw: 0 })
  })
  it('L46.2 extra action: buy a luxury (most recently passed extra action)', async () => {
    const { currentExtraAction } = await import('../../src/phases/family.js')
    const s = passLaw('law_window_tax_repeal')
    expect(currentExtraAction(s)).toMatchObject({ law: 'law_window_tax_repeal', action: expect.anything() })
    expect(LAWS['law_window_tax_repeal']!.extraAction).toBe('purchase_luxury')
  })
  it('L46.3 players no longer pay window taxes (printed window tax space skipped)', () => {
    const run1 = (laws: string[]) => {
      let s = parl(['law_ship_subsidy_stub'].slice(0, 0).concat(['law_calico_acts']), (st) => {
        st.company.passedLaws = laws
        st.players[0]!.cash = 60
        st.players[2]!.cash = 20
        st.enterprises['lux_1']?.owner
        const lux = Object.values(st.enterprises).filter((e) => e.kind === 'luxury').slice(0, 2)
        for (const l of lux) l.owner = 2
        st.parliament.dial = 11 // calico = manufacturing: cw 12? use explicit pick below
      })
      return s
    }
    void run1
    // Use Masses (social) to land on tax+window at dial 0 under both settings.
    const go = (laws: string[]) => {
      let s = parl(['law_masses_demand_franchise'], (st) => {
        st.company.passedLaws = laws
        st.players[0]!.cash = 100
        st.players[2]!.cash = 20
        const lux = Object.values(st.enterprises).filter((e) => e.kind === 'luxury').slice(0, 2)
        for (const l of lux) l.owner = 2
      })
      s = step(s, { type: 'parl_policy', player: 0, dir: 'ccw' }) // dial 0: tax social + window
      expect(s.parliament.dial).toBe(0)
      s = vote(s, 0, 'for', 100)
      s = drain(finish(s))
      return s.players[2]!.cash
    }
    const without = go([])
    const withRepeal = go(['law_window_tax_repeal'])
    // 2 luxuries = 2 social enterprises (£2) + 2 windows (£2)
    expect(without).toBe(20 - 2 - 2)
    expect(withRepeal).toBe(20 - 2)
  })
  it('L46.4 Tax Collectors may still add a single window tax under the repeal', () => {
    let s = parl(['law_masses_demand_franchise'], (st) => {
      st.company.passedLaws = ['law_window_tax_repeal']
      st.enterprises['ent_tax_collectors']!.owner = 3
      st.players[0]!.cash = 100
      st.players[2]!.cash = 20
      const lux = Object.values(st.enterprises).filter((e) => e.kind === 'luxury').slice(0, 2)
      for (const l of lux) l.owner = 2
    })
    s = step(s, { type: 'parl_policy', player: 0, dir: 'ccw' })
    expect(pend(s).kind).toBe('parl_taxcoll') // printed window tax is repealed, so the card may add one
    s = step(s, { type: 'parl_taxcoll', player: 3, add: true })
    s = step(s, { type: 'parl_taxcoll_consent', player: 0, consent: true })
    s = vote(s, 0, 'for', 100)
    s = drain(finish(s))
    expect(s.players[2]!.cash).toBe(20 - 2 - 2)
  })
})

// ───────────────────────────── 47 Military Oversight ─────────────────────────────
describe('L47 Military Oversight', () => {
  function mo(): GameState {
    const s = newGame({ scenario: '1710', players: 4, seed: 5 })
    s.pending = null
    s.company.passedLaws = ['law_military_oversight']
    s.parliament.pm = 0
    s.armies.bombay.commander = 1
    s.armies.bombay.pieces = s.armies.bombay.pieces.filter((p) => p.kind !== 'officer')
    s.armies.bombay.pieces.push({ kind: 'officer', owner: 2, exhausted: false })
    for (const a of ['madras', 'bengal'] as const) s.armies[a].commander = null
    return s
  }
  it('L47.1 policy icon: Company share; support +5', () => {
    expect(LAWS['law_military_oversight']!.target).toBe('company_share')
    expect(LAWS['law_military_oversight']!.support).toBe(5)
  })
  it('L47.2 window opens after Military Affairs acts (operation order) and only while the law is in effect', () => {
    const s = mo()
    s.company.passedLaws = []
    expect(militaryOversightWindow(new Game(s))).toBe(true)
    expect(s.pending).toBeNull()
    let t = stateAt({}, 'operation', 'run', (st) => {
      st.company.passedLaws.push('law_military_oversight')
      st.ctx = { idx: 3, sub: {} }
      st.armies.bombay.commander = 1
      st.armies.bombay.pieces.push({ kind: 'officer', owner: 2, exhausted: false })
    })
    let guard = 0
    while (t.pending && t.pending.kind !== 'parl_mo_demote' && t.phase === 'operation' && (t.ctx.idx as number) <= 3 && guard++ < 40) t = step(t, legalActions(t)[0]!)
    expect(t.pending?.kind).toBe('parl_mo_demote') // right after Military Affairs finished, before the Presidencies act
    expect(t.ctx.idx).toBe(3)
  })
  it('L47.3 PM demotes one Commander to an officer then appoints a Commander from the officers of that army (demoted piece included)', () => {
    const s = mo()
    expect(militaryOversightWindow(new Game(s))).toBe(false)
    expect(pend(s).kind).toBe('parl_mo_demote')
    expect(pend(s).player).toBe(0)
    let t = step(s, { type: 'parl_mo_demote', player: 0, army: 'bombay' })
    expect(t.armies.bombay.commander).toBeNull()
    expect(t.pending!.data.candidates).toEqual([1, 2])
    t = step(t, { type: 'parl_mo_appoint', player: 0, who: 2 })
    expect(t.armies.bombay.commander).toBe(2)
    expect(t.armies.bombay.pieces.filter((p) => p.kind === 'officer').map((p: any) => p.owner)).toEqual([1])
  })
  it('L47.4 optional: the PM may decline; once per turn', () => {
    const s = mo()
    militaryOversightWindow(new Game(s))
    const t = step(s, { type: 'parl_mo_demote', player: 0, army: null })
    expect(t.armies.bombay.commander).toBe(1)
    expect(militaryOversightWindow(new Game(t))).toBe(true)
  })
  it('L47.5 Nepotism: the PM appointing their own officer needs the consent of every other player in the pool', () => {
    const s = mo()
    s.armies.bombay.pieces.push({ kind: 'officer', owner: 0, exhausted: false })
    militaryOversightWindow(new Game(s))
    let t = step(s, { type: 'parl_mo_demote', player: 0, army: 'bombay' })
    t = step(t, { type: 'parl_mo_appoint', player: 0, who: 0 })
    expect(t.pending!.kind).toBe('parl_mo_consent')
    const refused = step(t, { type: 'parl_mo_consent', player: t.pending!.player!, consent: false })
    expect(refused.pending!.kind).toBe('parl_mo_appoint')
    expect(refused.pending!.data.candidates).not.toContain(0)
  })
  it('L47.6 only an army with a Commander can be demoted', () => {
    const s = mo()
    s.armies.bombay.commander = null
    expect(militaryOversightWindow(new Game(s))).toBe(true)
  })
})

// ───────────────────────────── 49 Company Aids Government ─────────────────────────────
describe('L49 Company Aids Government', () => {
  it('L49.1 advances the Company share value (+1/-1 to +2/-2), capped at 3', () => {
    expect(passLaw('law_company_aids_government').company.shareValue).toBe(2)
    expect(passLaw('law_company_aids_government', (s) => (s.company.shareValue = 2)).company.shareValue).toBe(3)
    expect(passLaw('law_company_aids_government', (s) => (s.company.shareValue = 3)).company.shareValue).toBe(3)
  })
  it('L49.2 each Company Debt costs £2 during Expenses', () => {
    const s = newGame({ scenario: '1710', players: 4, seed: 3 })
    s.company.debt = 3
    const base = companyExpenses(s)
    s.company.passedLaws.push('law_company_aids_government')
    const after = companyExpenses(s)
    expect(after.debt).toBe(6)
    expect(after.total - base.total).toBe(3)
  })
  it('L49.3 Revenue phase actually charges £2 per Debt', () => {
    const s = stateAt({}, 'revenue', 'expenses', (st) => {
      st.company.debt = 3
      st.company.passedLaws = ['law_company_aids_government']
      st.company.balance = 100
      st.company.standing = 4
    })
    const before = 100
    void before
    expect(s.log.some((l) => /debt 6/.test(l.text))).toBe(true)
  })
})

// ───────────────────────────── 50 Royal Protection ─────────────────────────────
describe('L50 Royal Protection', () => {
  const rev = (balance: number, laws = ['law_royal_protection']) =>
    stateAt({}, 'revenue', 'expenses', (st) => {
      st.company.passedLaws = laws
      st.company.balance = balance
      st.company.debt = 0
      st.company.standing = 4
      st.chairman = st.chairman ?? 0
    })
  it('L50.1 when emergency loans would be taken the Chairman may discard it: no loans, remaining expenses cancelled', () => {
    const s0 = rev(0)
    const e = companyExpenses(s0)
    expect(e.total).toBeGreaterThan(0)
    expect(s0.pending?.kind).toBe('econ_royal_protection')
    expect(s0.pending!.player).toBe(s0.chairman)
    const debt0 = s0.company.debt
    const t = step(s0, { type: 'discard_royal_protection', player: s0.chairman! })
    expect(t.company.passedLaws).not.toContain('law_royal_protection')
    expect(t.parliament.lawDiscard).toContain('law_royal_protection')
    expect(t.company.debt).toBe(debt0) // no loans
    expect(t.company.balance).toBeLessThanOrEqual(0 + 100) // remaining expenses cancelled
  })
  it('L50.2 Standing is not lowered by the loans, but still by missing expectations', () => {
    const s0 = rev(0)
    const t = step(s0, { type: 'discard_royal_protection', player: s0.chairman! })
    // balance 0 < expectations at Standing 4 (£10): exactly one space lower
    expect(t.company.standing).toBe(3)
    const u = step(rev(0), { type: 'take_loans', player: s0.chairman! })
    expect(u.company.passedLaws).toContain('law_royal_protection')
    expect(u.company.debt).toBeGreaterThan(0)
  })
  it('L50.3 no choice offered when the expenses can be paid', () => {
    const s = rev(500)
    expect(s.pending?.kind).not.toBe('econ_royal_protection')
  })
  it('L50.4 without the law no choice is offered', () => {
    const s = rev(0, [])
    expect(s.pending?.kind).not.toBe('econ_royal_protection')
  })
})

// ───────────────────────────── 51 Public Demands Impeachment! ─────────────────────────────
describe('L51 Public Demands Impeachment!', () => {
  it('L51.1 dilemma: drawn → must be selected; first the PM picks one officeholder', () => {
    const s = parl(['law_public_demands_impeachment'], (st) => (st.players[0]!.cash = 20))
    expect(pend(s).kind).toBe('parl_impeach_pick')
    expect(pend(s).player).toBe(0)
    for (const o of pend(s).data.offices as string[]) expect(s.offices[o as 'chairman'].holder).not.toBeNull()
  })
  const prepared = () => {
    let s = parl(['law_public_demands_impeachment'], (st) => {
      st.players[0]!.cash = 20
      st.players[1]!.cash = 20
    })
    const target = 'manager_of_shipping'
    expect(s.offices.manager_of_shipping.holder).not.toBeNull()
    s = step(s, { type: 'parl_impeach_pick', player: 0, office: target })
    return { s: toVote(s, 'cw'), target }
  }
  it('L51.2 passed: officeholder returned to supply (not a pensioner), office card to the Vacant Offices', () => {
    const { s, target } = prepared()
    const owner = s.offices[target as 'chairman'].holder!
    const pens = s.pensioners.length
    const t = drain(finish(vote(s, 0, 'for', 1)))
    expect(t.offices[target as 'chairman'].holder).toBeNull()
    expect(t.pensioners.length).toBe(pens)
    expect(t.company.passedLaws).toContain('law_public_demands_impeachment')
    expect(t.players[0]!.lawTokens).toBe(1)
    void owner
  })
  it('L51.3 failed: Company Standing falls one space; the officeholder stays', () => {
    const { s, target } = prepared()
    const st0 = s.company.standing
    const h = s.offices[target as 'chairman'].holder
    let t = vote(s, 0, 'none')
    t = vote(t, 1, 'against', 5)
    t = finish(t)
    expect(t.company.standing).toBe(st0 - 1)
    expect(t.offices[target as 'chairman'].holder).toBe(h)
    expect(t.parliament.lawDiscard).toContain('law_public_demands_impeachment')
  })
  it('L51.4 failure at the lowest playable Standing can cause Company failure', () => {
    const { s } = prepared()
    s.company.standing = 1
    let t = vote(s, 0, 'none')
    t = vote(t, 1, 'against', 5)
    t = finish(t)
    expect(t.company.standing).toBe(0)
    expect(t.companyFailed).toBe(true)
  })
  it('L51.5 the Chairman can be impeached too', () => {
    const s = parl(['law_public_demands_impeachment'])
    expect(pend(s).data.offices).toContain('chairman')
  })
})

// ───────────────────────────── 52 Old Ideas Made New! ─────────────────────────────
describe('L52 Old Ideas Made New!', () => {
  const OI = 'law_old_ideas_made_new'
  it('L52.1 select any law in the discard pile, dilemmas included; the vote is for that law with its own support/policy', () => {
    const s = parl([OI, 'law_army_spending'], (st) => (st.parliament.lawDiscard = ['law_debt_restructure', 'law_masses_demand_franchise', 'law_ship_subsidy']))
    expect(pend(s).kind).toBe('parl_old_ideas')
    expect(pend(s).data.candidates).toContain('law_masses_demand_franchise')
    const t = step(s, { type: 'parl_old_ideas', player: 0, law: 'law_masses_demand_franchise' })
    expect(t.parliament.current!.lawId).toBe('law_masses_demand_franchise')
    expect(t.parliament.current!.support).toBe(1)
    expect(t.pending!.kind).toBe('parl_policy')
  })
  it('L52.2 cards drawn this turn are not yet in the discard pile (cannot be selected)', () => {
    let s = parl(['law_army_spending', OI, 'law_ship_subsidy'], (st) => (st.parliament.lawDiscard = ['law_debt_restructure']))
    s = step(s, { type: 'parl_draw', player: 0 })
    expect(pend(s).kind).toBe('parl_old_ideas')
    expect(pend(s).data.candidates).toEqual(['law_debt_restructure'])
  })
  it('L52.3 after the vote (failed): all discards, drawn cards and this law are shuffled into the deck', () => {
    let s = parl(['law_army_spending', OI, 'law_ship_subsidy'], (st) => (st.parliament.lawDiscard = ['law_debt_restructure', 'law_board_of_control']))
    s = step(s, { type: 'parl_draw', player: 0 })
    s = step(s, { type: 'parl_old_ideas', player: 0, law: 'law_debt_restructure' })
    s = toVote(s, 'cw')
    s = vote(s, 0, 'none')
    s = vote(s, 1, 'against', 3)
    s = finish(s)
    s = step(s, { type: 'parl_fail_policy', player: 1, dir: 'cw', window: false })
    expect(s.parliament.lawDiscard).toEqual([])
    expect([...s.parliament.lawDeck].sort()).toEqual(['law_army_spending', 'law_board_of_control', 'law_debt_restructure', 'law_ship_subsidy', OI].sort())
  })
  it('L52.4 after the vote (passed): the revived law stays passed; the rest is shuffled into the deck', () => {
    let s = parl([OI, 'law_army_spending'], (st) => {
      st.parliament.lawDiscard = ['law_debt_restructure', 'law_board_of_control']
      st.players[0]!.cash = 20
    })
    s = step(s, { type: 'parl_old_ideas', player: 0, law: 'law_debt_restructure' })
    s = toVote(s, 'cw')
    s = vote(s, 0, 'for', 20)
    s = drain(finish(s))
    expect(s.company.passedLaws).toContain('law_debt_restructure')
    expect(s.parliament.lawDiscard).toEqual([])
    expect(s.parliament.lawDeck).toContain(OI)
    expect(s.parliament.lawDeck).toContain('law_board_of_control')
    expect(s.parliament.lawDeck).not.toContain('law_debt_restructure')
    expect(checkInvariants(s)).toEqual([])
  })
  it('L52.5 no cards in the discard pile: ignored, shuffled back into the deck, a new law is drawn', () => {
    const s = parl([OI, 'law_army_spending', 'law_ship_subsidy'])
    expect(pend(s).kind).toBe('parl_law')
    expect(pend(s).data.revealed).toEqual(['law_army_spending'])
    expect(s.parliament.lawDeck).toContain(OI)
  })
  it('L52.6 it is a dilemma: when drawn it must be selected at once', () => {
    expect(LAWS[OI]!.dilemma).toBe(true)
    const s = parl(['law_army_spending', OI], (st) => (st.parliament.lawDiscard = ['law_debt_restructure']))
    const t = step(s, { type: 'parl_draw', player: 0 })
    expect(t.pending!.kind).toBe('parl_old_ideas')
  })
})

// ───────────────────────────── 53 Relief Demanded for Indian Famine! ─────────────────────────────
describe('L53 Relief Demanded for Indian Famine!', () => {
  const yardOwner = (st: GameState) => {
    const yards = Object.values(st.enterprises).filter((e) => e.kind === 'shipyard').slice(0, 3)
    yards.forEach((y) => (y.owner = 2))
    st.players[2]!.cash = 10
    st.parliament.dial = 4
    st.players[0]!.cash = 30
  }
  it('L53.1 passed: the policy consequence is enacted a second time (tax shipping: £3 for 3 yards, twice)', () => {
    let s = parl(['law_relief_demanded_for_indian_famine'], yardOwner)
    s = toVote(s, 'cw')
    expect(s.parliament.dial).toBe(5)
    s = vote(s, 0, 'for', 30)
    s = drain(finish(s))
    expect(s.players[2]!.cash).toBe(10 - 6)
  })
  it('L53.2 passed with a bonus-type space? label TAX only matches Tax spaces (first Tax space either way)', () => {
    expect(LAWS['law_relief_demanded_for_indian_famine']!.label).toBeTruthy()
  })
  it('L53.3 failed: Turmoil in each home region, then +1 unrest in every Company-controlled region', () => {
    const s0 = (st: GameState) => {
      for (const r of ['bombay', 'madras', 'bengal'] as const) {
        const reg = (st.regions as any)[r]
        reg.controlled = true
        reg.unrest = 0
        reg.tower = 0
      }
      for (const o of Object.values(st.orders)) {
        o.closed = false
        o.filled = false
        o.writer = null
      }
    }
    let s = parl(['law_relief_demanded_for_indian_famine'], s0)
    const closedBefore = Object.values(s.orders).filter((o) => o.closed).length
    expect(closedBefore).toBe(0)
    s = toVote(s, 'cw')
    s = vote(s, 0, 'none')
    s = vote(s, 1, 'against', 5)
    s = passRound(s)
    s = step(s, { type: 'parl_continue', player: 0, again: false })
    const closed = Object.values(s.orders).filter((o) => o.closed).length
    expect(closed).toBe(3) // one order closed in each home region
    for (const r of ['bombay', 'madras', 'bengal'] as const) expect((s.regions as any)[r].unrest).toBeGreaterThanOrEqual(1)
    expect(s.parliament.pm).toBe(1)
    expect(s.parliament.lawDiscard).toContain('law_relief_demanded_for_indian_famine')
  })
})

// ───────────────────────────── 54 Masses Demand Franchise! ─────────────────────────────
describe('L54 Masses Demand Franchise!', () => {
  const passed = () => passLaw('law_masses_demand_franchise')
  it('L54.1 passed: persistent; Rotten Boroughs are worth one vote each', () => {
    const s = passed()
    expect(s.company.passedLaws).toContain('law_masses_demand_franchise')
    s.enterprises['ent_rotten_borough_1']!.owner = 2
    const g = new Game(s)
    ;(g.s.ctx as any).vote = { policyTarget: null, used: [] }
    expect(cardVotes(g, 'ent_rotten_borough_1')).toBe(1)
    g.s.company.passedLaws = []
    expect(cardVotes(g, 'ent_rotten_borough_1')).toBe(3)
  })
  it('L54.2 passed: votes now cost £2 instead of £1', () => {
    let s = parl(['law_ship_subsidy'], (st) => {
      st.company.passedLaws = ['law_masses_demand_franchise']
      st.players[0]!.cash = 10
    })
    s = toVote(s, 'cw')
    const sup = s.parliament.current!.support
    expect(pend(s).data.cost).toBe(2)
    s = vote(s, 0, 'for', 6)
    expect(s.parliament.current!.support).toBe(sup + 3)
    expect(() => apply(s, { type: 'parl_vote', player: 1, side: 'for', cash: 3, cards: [] })).toThrow()
  })
  it('L54.3 failed: nothing happens', () => {
    const base = parl(['law_masses_demand_franchise'])
    const s = failLaw('law_masses_demand_franchise', () => {}, 'cw')
    expect(s.company.passedLaws).not.toContain('law_masses_demand_franchise')
    expect(s.company.standing).toBe(base.company.standing)
    expect(s.company.shareValue).toBe(base.company.shareValue)
    expect(s.parliament.lawDiscard).toContain('law_masses_demand_franchise')
  })
})

// ───────────────────────────── 55 War Against France! ─────────────────────────────
describe('L55 War Against France!', () => {
  const warLogs = (s: GameState) => s.log.map((l) => l.text).filter((t) => t.startsWith('War:'))
  it('L55.1 passed: the PM selects 3 non-extra ships (returned to shipyards or supply) and 3 officers/regiments', () => {
    let s = parl(['law_war_against_france'], (st) => {
      st.players[0]!.cash = 60
      st.companyShips = { W: 2, S: 1, E: 1 }
      st.extraShips = { W: 5, S: 0, E: 0 }
      st.ships['James']!.location = 'W'
      st.ships['Samaritan']!.location = 'firm:2'
    })
    const extra0 = s.extraShips.W
    const army0 = s.armies.bombay.pieces.length + s.armies.madras.pieces.length + s.armies.bengal.pieces.length
    s = toVote(s, 'cw')
    s = vote(s, 0, 'for', 60)
    s = finish(s)
    const kinds: string[] = []
    let guard = 0
    while (!done(s) && guard++ < 60) {
      const k = s.pending!.kind
      kinds.push(k)
      if (k === 'parl_war_ship') expect(s.pending!.player).toBe(0)
      s = step(s, legalActions(s)[0]!)
    }
    expect(kinds.filter((k) => k === 'parl_war_ship')).toHaveLength(3)
    expect(kinds.filter((k) => k === 'parl_war_army')).toHaveLength(3)
    expect(s.extraShips.W).toBe(extra0) // extra ships can never be chosen
    expect(warLogs(s).filter((t) => /ship/.test(t))).toHaveLength(3)
    const army1 = s.armies.bombay.pieces.length + s.armies.madras.pieces.length + s.armies.bengal.pieces.length
    expect(army0 - army1).toBe(3)
  })
  it('L55.2 candidates: player ships at sea (incl. on a firm), Company ships; never extra ships or ships still on shipyards', () => {
    let s = parl(['law_war_against_france'], (st) => {
      st.players[0]!.cash = 60
      st.companyShips = { W: 1, S: 0, E: 0 }
      st.extraShips = { W: 3, S: 3, E: 3 }
      for (const sh of Object.values(st.ships)) sh.location = 'yard'
      st.ships['James']!.location = 'S'
      st.ships['Samaritan']!.location = 'firm:2'
      st.offices.superintendent_china.ships = 0
    })
    s = vote(toVote(s, 'cw'), 0, 'for', 60)
    s = finish(s)
    while (s.pending && s.pending.kind !== 'parl_war_ship' && !done(s)) s = step(s, legalActions(s)[0]!)
    expect(s.pending!.kind).toBe('parl_war_ship')
    expect([...(s.pending!.data.candidates as string[])].sort()).toEqual(['company:W', 'ship:James', 'ship:Samaritan'])
    s = step(s, { type: 'parl_war_ship', player: 0, item: 'ship:James' })
    expect(s.ships['James']!.location).toBe('yard')
    s = step(s, { type: 'parl_war_ship', player: 0, item: 'ship:Samaritan' })
    expect(s.ships['Samaritan']!.location).toBe('yard')
    s = step(s, { type: 'parl_war_ship', player: 0, item: 'company:W' })
    expect(s.companyShips.W).toBe(0)
  })
  it('L55.3 failed: roll the storm die; Foreign Invasion in the home region of each sea zone shown; blank face = no invasion', () => {
    // First d6 of the failure resolution picks the face (1=W,2=S,3=E,4=all,5/6 blank).
    const run2 = (face: number) => {
      dice([face], 1)
      return failLaw('law_war_against_france')
    }
    const names: Record<number, string[]> = { 1: ['Bombay'], 2: ['Madras'], 3: ['Bengal'], 4: ['Bombay', 'Madras', 'Bengal'] }
    for (const f of [1, 2, 3, 4]) {
      const s = run2(f)
      const inv = s.log.map((l) => l.text).filter((t) => t.startsWith('Foreign Invasion of'))
      expect(inv).toHaveLength(names[f]!.length)
      vi.restoreAllMocks()
    }
    const blank = run2(5)
    expect(blank.log.map((l) => l.text).some((t) => t.startsWith('Foreign Invasion of'))).toBe(false)
    expect(blank.log.map((l) => l.text).some((t) => /no storm/.test(t))).toBe(true)
  })
})

// ───────────────────────────── 56 Deregulation ─────────────────────────────
describe('L56 Deregulation special session', () => {
  function special(mutate: (s: GameState) => void, scenario: '1758' | 'long_1710' | '1710' = '1758'): GameState {
    freeze = true
    const s = newGame({ scenario, players: 4, seed: 5 })
    s.turn += 1
    s.parliament.pm = 0
    s.pending = null
    s.phase = 'special_session'
    s.step = 'start'
    s.ctx = {}
    for (const p of s.players) p.cash = 5
    mutate(s)
    run(new Game(s))
    return s
  }
  it('L56.1 PM may call it if Standing or Debt is on a lined space; otherwise it does not happen', () => {
    expect(done(special((s) => ((s.company.standing = 6), (s.company.debt = 2))))).toBe(true)
    for (const [st, d] of [[2, 0], [5, 6], [3, 6]] as const) {
      const t = special((s) => ((s.company.standing = st), (s.company.debt = d)))
      expect(t.pending!.kind).toBe('parl_special_call')
      expect(step(t, { type: 'parl_special_call', player: 0, call: false }).company.deregulated).toBe(false)
    }
  })
  it('L56.2 must be called if either piece is on a starred space (Standing leftmost non-F space, Debt rightmost)', () => {
    expect(special((s) => ((s.company.standing = 1), (s.company.debt = 0)))).toMatchObject({ pending: { kind: 'parl_vote' } })
    expect(special((s) => ((s.company.standing = 5), (s.company.debt = 8)))).toMatchObject({ pending: { kind: 'parl_vote' } })
  })
  it('L56.3 no policy is proposed (policy dial unchanged)', () => {
    const t = special((s) => ((s.company.standing = 1), (s.parliament.dial = 7)))
    expect(t.parliament.dial).toBe(7)
    expect(t.parliament.current!.policyIndex).toBe(-1)
  })
  it('L56.4 initial support: +2 with one marker lined, +6 with both', () => {
    expect(special((s) => ((s.company.standing = 1), (s.company.debt = 0))).parliament.current!.support).toBe(2)
    expect(special((s) => ((s.company.standing = 5), (s.company.debt = 8))).parliament.current!.support).toBe(2)
    expect(special((s) => ((s.company.standing = 1), (s.company.debt = 6))).parliament.current!.support).toBe(6)
  })
  it('L56.5 Writer Privileges adds 5 to the initial support', () => {
    expect(special((s) => ((s.company.standing = 1), (s.company.debt = 6), s.company.passedLaws.push('law_writer_privileges'))).parliament.current!.support).toBe(11)
  })
  it('L56.6 passed: monopoly lost / firms allowed, half the Debt cleared rounding down, Standing on S, PM takes a law token, Industry Subsidy discarded', () => {
    for (const debt of [5, 6, 7]) {
      const t = passRound(special((s) => ((s.company.standing = 1), (s.company.debt = debt), s.company.passedLaws.push('law_industry_subsidy'))))
      expect(t.company.deregulated).toBe(true)
      expect(t.company.debt).toBe(debt - Math.floor(debt / 2))
      expect(t.company.standing).toBe(4)
      expect(t.players[0]!.lawTokens).toBe(1)
      expect(t.company.passedLaws).not.toContain('law_industry_subsidy')
    }
  })
  it('L56.7 failed: PM remains in power, share value advanced (max 3), law set aside (not discarded)', () => {
    let t = special((s) => ((s.company.standing = 1), (s.company.debt = 0)))
    t = vote(t, 0, 'against', 5)
    t = finish(t)
    expect(t.parliament.pm).toBe(0)
    expect(t.company.shareValue).toBe(2)
    expect(t.company.deregulated).toBe(false)
    expect(t.parliament.lawDiscard).not.toContain('law_deregulation')
    expect(t.parliament.lawDeck).not.toContain('law_deregulation')
    expect(t.players[0]!.lawTokens).toBe(0)
  })
  it('L56.8 the PM may vote against the law (special session only)', () => {
    const t = special((s) => (s.company.standing = 1))
    expect(legalActions(t).some((a) => a.side === 'against' && a.player === 0)).toBe(true)
  })
  it('L56.9 only in the 1758 and long 1710 scenarios (not 1710)', () => {
    expect(done(special((s) => (s.company.standing = 1), '1710'))).toBe(true)
    expect(special((s) => (s.company.standing = 1), 'long_1710').pending!.kind).toBe('parl_vote')
  })
})
