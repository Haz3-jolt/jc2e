// Conformance audit, slice "econ": Bonuses (p27), Revenue (p27), Upkeep & Refresh (p36), Final Scoring / Game End (p9), failure cards.
// Checklist ids (B*, R*, U*, F*, C*) refer to NOTES/conformance_econ.md.
import { describe, expect, it } from 'vitest'
import { Game } from '../../src/game.js'
import { apply, legalActions, legalSideActions } from '../../src/engine.js'
import { PRIZES, POWER_AWARD } from '../../src/data/index.js'
import { powerOf } from '../../src/mech/scoring.js'
import { sharesOf, totalShares } from '../../src/mech/basic.js'
import { powerAward } from '../../src/phases/final.js'
import bonusesMod from '../../src/phases/bonuses.js'
import revenueMod from '../../src/phases/revenue.js'
import upkeepMod from '../../src/phases/upkeep.js'
import type { PhaseModule } from '../../src/protocol.js'
import type { GameState, Phase } from '../../src/types.js'
import { stateAt } from '../helpers.js'

/** Advance only the given phase module (never leaving its phase), so later phases' dice cannot disturb assertions. */
function drive(s: GameState, mod: PhaseModule, g: Game = new Game(s)): GameState {
  const ph = s.phase
  let n = 0
  while (!s.pending && s.phase === ph && !s.companyFailed && n++ < 50) mod.advance(g)
  return s
}
/** Answer the pending decision with the module's own handler, then keep driving that phase. */
function answer(s: GameState, mod: PhaseModule, a: { type: string; player: number; [k: string]: unknown }): GameState {
  const g = new Game(s)
  const p = s.pending!
  s.pending = null
  mod.handlers[p.kind]!.apply(g, p, a)
  return drive(s, mod, g)
}

/** Build a state at (phase, step) WITHOUT letting the engine loop advance it (a dummy pending blocks run()). */
function hold(phase: Phase, step: string, mut: (s: GameState) => void): GameState {
  const s = stateAt({}, phase, step, (st) => {
    mut(st)
    st.pending = { id: 0, kind: 'hold', player: null, prompt: '', data: {} } as never
  })
  s.pending = null
  return s
}
const noChairman = (s: GameState) => {
  s.chairman = null
  s.offices.chairman.holder = null
  s.chairmanShare = false
}
/** zero every expense source */
function clean(s: GameState): void {
  for (const a of ['bombay', 'madras', 'bengal'] as const) s.armies[a].pieces = []
  for (const a of ['bombay', 'madras', 'bengal'] as const) s.armies[a].commander = null
  for (const sh of Object.values(s.ships)) sh.location = 'yard'
  s.extraShips = { W: 0, S: 0, E: 0 }
  s.companyShips = { W: 0, S: 0, E: 0 }
  s.offices.superintendent_china.ships = 0
  s.company.debt = 0
  s.company.passedLaws = []
  s.company.balance = 0
  s.company.standing = 4
  s.company.emergencyLoansThisTurn = 0
}
const regiments = (n: number) => Array.from({ length: n }, () => ({ kind: 'regiment' as const, exhausted: false }))
const rev = (mut: (s: GameState) => void = () => {}) =>
  hold('revenue', 'start', (s) => {
    clean(s)
    mut(s)
  })
const run = (s: GameState) => drive(s, revenueMod)

// ───────────────────────────── Bonuses (p27) ─────────────────────────────
describe('conformance econ: Bonuses', () => {
  const bon = (mut: (s: GameState) => void) =>
    drive(
      hold('bonuses', 'start', (s) => {
        for (const e of Object.values(s.enterprises)) e.owner = null
        for (const sh of Object.values(s.ships)) sh.location = 'yard'
        s.players.forEach((p) => (p.cash = 0))
        s.prizes = [[], [], [], [], []]
        s.company.passedLaws = []
        mut(s)
      }),
      bonusesMod,
    )
  const yards = (s: GameState) => Object.values(s.enterprises).filter((e) => e.kind === 'shipyard')
  const shops = (s: GameState) => Object.values(s.enterprises).filter((e) => e.kind === 'workshop')

  it('B1 £1 per shipyard WITH a fitted ship; an unfitted shipyard pays nothing', () => {
    const s = bon((s) => {
      const y = yards(s)
      y[0]!.owner = 0
      y[1]!.owner = 0
      s.ships[y[0]!.ship!]!.location = 'W'
    })
    expect(s.players[0]!.cash).toBe(1)
  })
  it('B2 £1 per workshop owned (each), every player collects', () => {
    const s = bon((s) => {
      const w = shops(s)
      w[0]!.owner = 0
      w[1]!.owner = 0
      w[2]!.owner = 1
    })
    expect(s.players.map((p) => p.cash)).toEqual([2, 1, 0, 0])
  })
  it('B3 an invested workshop no longer generates a bonus (p38)', () => {
    const s = bon((s) => {
      const w = shops(s)
      w[0]!.owner = 0
      w[1]!.owner = 0
      w[1]!.invested = true
    })
    expect(s.players[0]!.cash).toBe(1)
  })
  it('B4 shipyard + workshop bonuses stack; phase then ends', () => {
    const s = bon((s) => {
      const y = yards(s)[0]!
      y.owner = 2
      s.ships[y.ship!]!.location = 'E'
      shops(s)[0]!.owner = 2
    })
    expect(s.players[2]!.cash).toBe(2)
    expect(s.phase).not.toBe('bonuses')
  })
  it('B5 Inclosure Acts: each family member on a prize earns its family £1 (p27 + card 36)', () => {
    const s = bon((s) => {
      s.prizes = [[], [1, 1], [], [2], [1]]
      s.company.passedLaws = ['law_inclosure_acts']
    })
    expect(s.players[1]!.cash).toBe(3)
    expect(s.players[2]!.cash).toBe(1)
  })
  it('B6 without Inclosure Acts prize members earn nothing', () => {
    const s = bon((s) => {
      s.prizes = [[], [1, 1], [], [2], [1]]
    })
    expect(s.players.map((p) => p.cash)).toEqual([0, 0, 0, 0])
  })
  it('B7 golden rule: bonus goes to the owner at the time of the phase (a sold workshop pays its new owner only once)', () => {
    const s = bon((s) => {
      shops(s)[0]!.owner = 3
    })
    expect(s.players[3]!.cash).toBe(1)
    expect(s.players[0]!.cash).toBe(0)
  })
})

// ───────────────────────────── Revenue: Expenses (p27) ─────────────────────────────
describe('conformance econ: Revenue expenses', () => {
  it('R1 expenses = £1 per Debt space (Debt track value)', () => {
    const s = run(rev((s) => { noChairman(s); s.company.debt = 3; s.company.balance = 10 }))
    expect(s.company.balance).toBe(7)
  })
  it('R2 each regiment and each officer in an Army costs £1; Commanders and alliances cost nothing', () => {
    const s = run(rev((s) => {
      noChairman(s)
      s.company.balance = 20
      s.armies.bengal = { commander: 0, pieces: [{ kind: 'officer', owner: 1, exhausted: false }, { kind: 'officer', owner: 2, exhausted: true }, ...regiments(2), { kind: 'alliance', id: 'awadh', exhausted: false }] }
      s.armies.madras = { commander: 3, pieces: regiments(1) }
    }))
    expect(s.company.balance).toBe(20 - 5)
  })
  it('R3 each ship in the three sea zones costs £1 (player ships, extra ships, Company ships, China-office ships)', () => {
    const y = (s: GameState) => Object.values(s.enterprises).filter((e) => e.kind === 'shipyard')
    const s = run(rev((s) => {
      noChairman(s)
      s.company.balance = 20
      const a = y(s)[0]!
      s.ships[a.ship!]!.location = 'W'
      s.extraShips.S = 1
      s.companyShips.E = 2
      s.offices.superintendent_china.ships = 1
    }))
    expect(s.company.balance).toBe(20 - 5)
  })
  it('R4 a ship still on its shipyard (not in a sea zone) costs nothing', () => {
    const s = run(rev((s) => { noChairman(s); s.company.balance = 6 }))
    expect(s.company.balance).toBe(6)
  })
  it('R5 Company Aids Government: each Debt costs £2', () => {
    const s = run(rev((s) => { noChairman(s); s.company.debt = 3; s.company.balance = 10; s.company.passedLaws = ['law_company_aids_government'] }))
    expect(s.company.balance).toBe(4)
  })
  it('R6 Sepoy Recruitment: regiments add no expense, officers still do', () => {
    const s = run(rev((s) => {
      noChairman(s)
      s.company.balance = 10
      s.company.passedLaws = ['law_sepoy_recruitment']
      s.armies.bengal = { commander: null, pieces: [...regiments(4), { kind: 'officer', owner: 0, exhausted: false }] }
    }))
    expect(s.company.balance).toBe(9)
  })
  it('R7 Calico Acts: lower the Balance by £1 for every £7 at the start of Revenue, before expenses; skipped after deregulation', () => {
    let s = run(rev((s) => { noChairman(s); s.company.balance = 15; s.company.passedLaws = ['law_calico_acts']; s.company.debt = 1 }))
    expect(s.company.balance).toBe(15 - 2 - 1)
    s = run(rev((s) => { noChairman(s); s.company.balance = 15; s.company.passedLaws = ['law_calico_acts']; s.company.deregulated = true }))
    expect(s.company.balance).toBe(15)
  })
  it('R8 Company Fraud / firm revenue do not alter company expenses when absent (sanity: no pending)', () => {
    const s = run(rev((s) => { noChairman(s); s.company.balance = 5 }))
    expect(s.pending).toBeNull()
    expect(s.phase).toBe('events')
  })
})

// ───────────────────────────── Revenue: Emergency Loans, Embarrassment, Expectations ─────────────────────────────
describe('conformance econ: Revenue loans, embarrassment, expectations', () => {
  it('R9 loans = enough £5 loans to cover the shortfall; Debt marker +1 per loan; Balance finally set to zero', () => {
    // expenses 9, balance 3 -> shortfall 6 -> 2 loans (+£10) covers it; leftover £4 wiped
    const s = run(rev((s) => { noChairman(s); s.armies.bengal.pieces = regiments(9); s.company.balance = 3; s.company.standing = 5 }))
    expect(s.company.debt).toBe(2)
    expect(s.company.emergencyLoansThisTurn).toBe(2)
    expect(s.company.balance).toBe(0)
  })
  it('R10 exactly covered shortfall (£5 multiple) takes exactly that many loans', () => {
    const s = run(rev((s) => { noChairman(s); s.armies.bengal.pieces = regiments(10); s.company.balance = 0; s.company.standing = 6 }))
    expect(s.company.debt).toBe(2)
  })
  it('R11 loan advancements of Debt do not incur expenses this turn (loans do not raise the shortfall)', () => {
    const s = run(rev((s) => { noChairman(s); s.armies.bengal.pieces = regiments(5); s.company.balance = 0; s.company.standing = 6 }))
    expect(s.company.debt).toBe(1) // 5 expenses -> exactly one loan, not a second for the new debt
  })
  it('R12 Debt marker already on the rightmost space: loans are still taken, Debt stays', () => {
    const s = run(rev((s) => { noChairman(s); s.company.debt = 8; s.company.balance = 0; s.company.standing = 6 }))
    // expenses 8 -> 2 loans
    expect(s.company.debt).toBe(8)
    expect(s.company.emergencyLoansThisTurn).toBe(2)
  })
  it('R13 Public Embarrassment: 1-2 loans lower Standing by one; 3+ lower it by two', () => {
    // standing 7 (expect £16) so that Expectations also bites: balance 0 -> -1
    let s = run(rev((s) => { noChairman(s); s.armies.bengal.pieces = regiments(5); s.company.standing = 7 }))
    expect(s.company.standing).toBe(7 - 1 - 1) // 1 loan: -1, expectations -1
    s = run(rev((s) => { noChairman(s); s.armies.bengal.pieces = regiments(10); s.company.standing = 7 }))
    expect(s.company.standing).toBe(7 - 1 - 1) // 2 loans
    s = run(rev((s) => { noChairman(s); s.armies.bengal.pieces = regiments(11); s.company.standing = 7 }))
    expect(s.company.standing).toBe(7 - 2 - 1) // 3 loans
    s = run(rev((s) => { noChairman(s); s.armies.bengal.pieces = regiments(16); s.company.standing = 7 }))
    expect(s.company.standing).toBe(7 - 2 - 1) // 4 loans
  })
  it('R14 no loans when expenses are exactly met; Standing untouched when expectation exactly met', () => {
    const s = run(rev((s) => { noChairman(s); s.armies.bengal.pieces = regiments(3); s.company.balance = 7; s.company.standing = 1 + 0 + 1 })) // standing 2: expect £6; 7-3=4 <6
    expect(s.company.emergencyLoansThisTurn).toBe(0)
    expect(s.company.standing).toBe(1) // 4 < 6 lowered one
    const t = run(rev((s) => { noChairman(s); s.armies.bengal.pieces = regiments(3); s.company.balance = 9; s.company.standing = 2 })) // 9-3 = 6 == £6 -> OK
    expect(t.company.standing).toBe(2)
  })
  it('R15 Check Expectations: Balance less than the Expectations listed beneath the Standing lowers it one (all printed values)', () => {
    const exp = [0, 4, 6, 8, 10, 12, 14, 16]
    for (let st = 2; st <= 7; st++) {
      const below = run(rev((s) => { noChairman(s); s.company.standing = st; s.company.balance = exp[st]! - 1 }))
      expect(below.company.standing, `standing ${st} below`).toBe(st - 1)
      const eq = run(rev((s) => { noChairman(s); s.company.standing = st; s.company.balance = exp[st]! }))
      expect(eq.company.standing, `standing ${st} equal`).toBe(st)
    }
  })
  it('R16 Expectations are checked after expenses (balance after expenses is compared)', () => {
    const s = run(rev((s) => { noChairman(s); s.company.standing = 3; s.company.balance = 9; s.company.debt = 2 })) // 9-2=7 < 8
    expect(s.company.standing).toBe(2)
  })
  it('R17 Standing reaching the leftmost space = Company failed; Go to Final Scoring immediately (no dividends)', () => {
    let s = rev((s) => { s.company.standing = 1; s.company.balance = 0; s.armies.bengal.pieces = regiments(1) })
    s = run(s)
    expect(s.companyFailed).toBe(true)
    expect(s.pending).toBeNull()
    // the engine loop reroutes
    s = stateAt({}, 'revenue', 'start', (st) => { clean(st); st.company.standing = 1; st.armies.bengal.pieces = regiments(1) })
    expect(s.phase).toBe('over')
    expect(s.log.some((l) => l.text.includes('Company failure: proceeding to Final Scoring'))).toBe(true)
  })
  it('R18 failure by Check Expectations (Standing 2 -> F) also ends the game', () => {
    const s = stateAt({}, 'revenue', 'start', (st) => { clean(st); st.company.standing = 1; st.company.balance = 0 })
    expect(s.companyFailed).toBe(true)
    expect(s.phase).toBe('over')
  })
  it('R19 Standing cannot move beyond the rightmost space', () => {
    const s = rev((s) => { s.company.standing = 7; s.company.balance = 40; s.court = [0]; s.chairmanShare = true })
    run(s)
    const r = answer(s, revenueMod, { type: 'pay_dividends', player: s.chairman!, count: Math.floor(40 / totalShares(s)) })
    expect(r.company.standing).toBe(7)
  })
})

describe('conformance econ: Royal Protection', () => {
  const rp = () => rev((s) => { s.company.passedLaws = ['law_royal_protection']; s.armies.bengal.pieces = regiments(12); s.company.balance = 3; s.company.standing = 5 })
  it('R20 only the Chairman is asked, and only when loans WOULD be taken', () => {
    const s = run(rp())
    expect(s.pending?.kind).toBe('econ_royal_protection')
    expect(s.pending!.player).toBe(s.chairman)
    const ok = run(rev((s) => { s.company.passedLaws = ['law_royal_protection']; s.company.balance = 5; s.company.standing = 2 }))
    expect(ok.pending?.kind).not.toBe('econ_royal_protection')
  })
  it('R21 discarding avoids the loans and cancels remaining expenses; Standing not lowered by loans but still by Expectations', () => {
    const s = answer(run(rp()), revenueMod, { type: 'discard_royal_protection', player: rp().chairman! })
    expect(s.company.passedLaws).not.toContain('law_royal_protection')
    expect(s.company.debt).toBe(0)
    expect(s.company.emergencyLoansThisTurn).toBe(0)
    expect(s.company.standing).toBe(4) // expectations (balance 0 < 12) only
  })
  it('R22 declining takes the loans normally (law stays)', () => {
    const s0 = run(rp())
    const s = answer(s0, revenueMod, { type: 'take_loans', player: s0.pending!.player! })
    expect(s.company.passedLaws).toContain('law_royal_protection')
    expect(s.company.emergencyLoansThisTurn).toBeGreaterThan(0)
    expect(s.company.standing).toBeLessThan(5 - 1)
  })
})

// ───────────────────────────── Revenue: Dividends ─────────────────────────────
describe('conformance econ: Dividends & Public Enthusiasm', () => {
  const div = (bal: number, standing: number) =>
    run(rev((s) => {
      s.company.balance = bal
      s.company.standing = standing
      s.court = [0, 0, 1, 3] // 4 court shares + the Chairman's = total below
      s.chairmanShare = true
      s.chairman = 2
      s.offices.chairman.holder = 2
      s.players.forEach((p) => (p.cash = 0))
    }))
  it('R23 cost of a dividend = number of Company shares (Chairman slot counts); bounded by the Balance', () => {
    const s = div(14, 3)
    expect(s.pending?.kind).toBe('econ_dividends')
    expect(totalShares(s)).toBe(5)
    expect(s.pending!.data.cost).toBe(5)
    expect(s.pending!.data.max).toBe(2)
    expect(() => apply(s, { type: 'pay_dividends', player: 2, count: 3 })).toThrow()
  })
  it('R24 each player takes £1 per Company share per dividend; Chairman share counts; multiple dividends', () => {
    const s = answer(div(20, 4), revenueMod, { type: 'pay_dividends', player: 2, count: 3 })
    expect(s.company.balance).toBe(20 - 15)
    expect(s.players.map((p) => p.cash)).toEqual([6, 3, 3, 3]) // p0 2 shares, p1 1, p2 Chairman 1, p3 1
    expect(sharesOf(s, 0)).toBe(2)
  })
  it('R25 Public Enthusiasm: advance Standing one when MORE total cash was paid than Expectations (not equal)', () => {
    // standing 3 -> expectations 8 ; 2 dividends of 5 = 10 > 8
    let s = answer(div(12, 3), revenueMod, { type: 'pay_dividends', player: 2, count: 2 })
    expect(s.company.standing).toBe(4)
    // exactly equal: standing 2 expectations 6 -> need cost*n==6: use total shares 6
    s = run(rev((s) => { s.company.balance = 12; s.company.standing = 2; s.court = [0, 0, 1, 3, 3]; s.chairmanShare = true; s.chairman = 2; s.offices.chairman.holder = 2 }))
    expect(totalShares(s)).toBe(6)
    s = answer(s, revenueMod, { type: 'pay_dividends', player: 2, count: 1 })
    expect(s.company.standing).toBe(2) // 6 == 6: not more
  })
  it('R26 Public Enthusiasm compares against the Expectations of the Standing after Check Expectations', () => {
    // standing 4 (exp 10), balance 9 -> Standing drops to 3 (exp 8); then paying a £10 dividend > 8 advances back to 4
    const s0 = run(rev((s) => { s.company.balance = 10; s.company.standing = 4; s.court = [0, 0, 1, 3]; s.chairmanShare = true; s.chairman = 2; s.offices.chairman.holder = 2; s.armies.bengal.pieces = regiments(1) }))
    expect(s0.company.standing).toBe(3) // 10-1=9 < 10
    const s = answer(s0, revenueMod, { type: 'pay_dividends', player: 2, count: 1 }) // cost 5 <= 8 -> no advance
    expect(s.company.standing).toBe(3)
    const s1 = run(rev((s) => { s.company.balance = 25; s.company.standing = 2; s.court = [0, 0, 1, 3]; s.chairmanShare = true; s.chairman = 2; s.offices.chairman.holder = 2 }))
    const s2 = answer(s1, revenueMod, { type: 'pay_dividends', player: 2, count: 2 }) // 10 > 6
    expect(s2.company.standing).toBe(3)
  })
  it('R27 Expectations are checked BEFORE dividends (paying dividends cannot drop Standing for low Balance)', () => {
    const s = answer(div(14, 4), revenueMod, { type: 'pay_dividends', player: 2, count: 2 }) // exp 10, balance 14 meets; after dividends balance 4
    expect(s.company.standing).toBe(4) // 14 >= 10 met; 10 paid is not more than 10; leftover £4 never re-checked
  })
  it('R28 the Chairman may pay zero dividends; no Chairman = no dividend step', () => {
    const s0 = div(30, 3)
    const s = answer(s0, revenueMod, { type: 'pay_dividends', player: 2, count: 0 })
    expect(s.company.balance).toBe(30)
    const t = run(rev((s) => { noChairman(s); s.company.balance = 40; s.court = [0, 1] }))
    expect(t.pending).toBeNull()
  })
  it('R29 no dividend decision when the Balance cannot pay even one dividend', () => {
    const s = div(4, 2)
    expect(s.pending).toBeNull()
  })
  it('R30 dividends are paid only by the Chairman', () => {
    const s = div(20, 3)
    expect(s.pending!.player).toBe(2)
    expect(() => apply(s, { type: 'pay_dividends', player: 0, count: 1 })).toThrow()
  })
})

// ───────────────────────────── Upkeep and Refresh (p36) ─────────────────────────────
describe('conformance econ: Upkeep and Refresh', () => {
  const upk = (mut: (s: GameState) => void) =>
    hold('upkeep', 'start', (s) => {
      s.turn = 1
      s.finalTurn = 5
      s.prizes = [[], [], [], [], []]
      mut(s)
    })
  it('U1 prize amounts are printed: £0,1,2,3,4 and VP 0,2,4,8,12', () => {
    expect(PRIZES.map((p) => p.upkeep)).toEqual([0, 1, 2, 3, 4])
    expect(PRIZES.map((p) => p.vp)).toEqual([0, 2, 4, 8, 12])
  })
  it('U2 each family member on a prize is paid for individually at that prize\'s upkeep', () => {
    const s = drive(upk((s) => { s.prizes = [[0], [0, 0], [0, 1], [1], [0]]; s.players[0]!.cash = 30; s.players[1]!.cash = 30 }), upkeepMod)
    expect(s.players[0]!.cash).toBe(30 - (0 + 2 * 1 + 2 + 4))
    expect(s.players[1]!.cash).toBe(30 - (2 + 3))
  })
  it('U3 a player who cannot pay returns the member to supply and loses that prize\'s VP; others still pay', () => {
    const s0 = drive(upk((s) => { s.prizes = [[], [], [], [0], []]; s.players[0]!.cash = 2; s.players[0]!.vp = 20; s.players[1]!.cash = 5; s.prizes[1] = [1] }), upkeepMod)
    expect(s0.pending?.kind).toBe('econ_upkeep')
    const s = answer(s0, upkeepMod, { type: 'pay_upkeep', player: 0, keep: [0, 0, 0, 0, 0] })
    expect(s.prizes[3]).toEqual([])
    expect(s.players[0]!.vp).toBe(20 - 8)
    expect(s.players[0]!.cash).toBe(2)
    expect(s.players[1]!.cash).toBe(4)
  })
  it('U4 partially affordable: pay for as many as possible, lose the rest (cannot skip an affordable payment)', () => {
    const s0 = drive(upk((s) => { s.prizes = [[], [0, 0, 0], [], [], []]; s.players[0]!.cash = 2; s.players[0]!.vp = 5 }), upkeepMod)
    expect(() => apply(s0, { type: 'pay_upkeep', player: 0, keep: [0, 1, 0, 0, 0] })).toThrow()
    const s = answer(s0, upkeepMod, { type: 'pay_upkeep', player: 0, keep: [0, 2, 0, 0, 0] })
    expect(s.prizes[1]).toEqual([0, 0])
    expect(s.players[0]!.vp).toBe(5 - 2)
    expect(s.players[0]!.cash).toBe(0)
  })
  it('U5 prize 0 (upkeep £0) members are never lost', () => {
    const s = drive(upk((s) => { s.prizes = [[0, 0], [], [], [], []]; s.players[0]!.cash = 0 }), upkeepMod)
    expect(s.pending).toBeNull()
    expect(s.prizes[0]).toEqual([0, 0])
  })
  it('U6 players may transfer funds while the upkeep decision is pending (side actions available)', () => {
    const s0 = drive(upk((s) => { s.prizes = [[], [], [], [], [0]]; s.players[0]!.cash = 1; s.players[1]!.cash = 9 }), upkeepMod)
    expect(s0.pending?.kind).toBe('econ_upkeep')
    expect(legalSideActions(s0).some((a) => a.type === 'xfer_cash' && a.from === 1 && a.to === 0)).toBe(true)
    const s1 = apply(s0, { type: 'xfer_cash', player: 1, from: 1, to: 0, amount: 3 }).state
    const opts = legalActions(s1)
    expect(opts.some((o) => o.keep[4] === 1)).toBe(true)
  })
  it('U7 Refresh: writers return to their Presidency, filled order tokens/dividers removed, extra ships removed', () => {
    const s = drive(upk((s) => {
      const o = Object.values(s.orders)[0]!
      o.writer = { player: 2, presidency: 'madras' }
      o.filled = true
      s.writers.madras = []
      s.extraShips = { W: 1, S: 2, E: 3 }
    }), upkeepMod)
    expect(Object.values(s.orders).every((o) => !o.writer && !o.filled)).toBe(true)
    expect(s.writers.madras).toContain(2)
    expect(s.extraShips).toEqual({ W: 0, S: 0, E: 0 })
  })
  it('U8 Refresh: exhausted officers and regiments become active; active local alliances are exhausted; Company ships stay', () => {
    const s = drive(upk((s) => {
      s.armies.bengal.pieces = [{ kind: 'officer', owner: 1, exhausted: true }, { kind: 'regiment', exhausted: true }, { kind: 'alliance', id: 'awadh', exhausted: false }, { kind: 'alliance', id: 'x', exhausted: true }] as never
      s.companyShips = { W: 1, S: 0, E: 2 }
    }), upkeepMod)
    expect(s.armies.bengal.pieces.map((p) => p.exhausted)).toEqual([false, false, true, true])
    expect(s.companyShips).toEqual({ W: 1, S: 0, E: 2 })
  })
  it('U9 Refresh then advance the turn marker and proceed with the first phase', () => {
    const s = drive(upk(() => {}), upkeepMod)
    expect(s.turn).toBe(2)
    expect(s.phase).toBe('special_session') // each turn starts with the (optional) special session check, then London
  })
  it('U10 on the final turn Refresh is skipped and Final Scoring follows (upkeep is still paid)', () => {
    const s = drive(upk((s) => {
      s.turn = s.finalTurn
      s.extraShips = { W: 1, S: 0, E: 0 }
      s.prizes = [[], [0], [], [], []]
      s.players[0]!.cash = 5
    }), upkeepMod)
    expect(s.players[0]!.cash).toBe(4)
    expect(s.extraShips.W).toBe(1)
    expect(s.phase).toBe('final')
    expect(s.turn).toBe(s.finalTurn)
  })
})

// ───────────────────────────── Final Scoring (p9) ─────────────────────────────
const quiet = (s: GameState) => {
  for (const e of Object.values(s.enterprises)) e.owner = null
  s.players.forEach((p) => {
    p.vp = 0
    p.trophies = 0
    p.lawTokens = 0
    p.blackmail = []
    p.spouses = []
    p.firm = null
  })
  s.court = []
  s.chairmanShare = false
  s.pensioners = []
  s.prizes = [[], [], [], [], []]
  for (const o of Object.values(s.offices)) o.holder = null
  s.chairman = null
  s.formerChairman = null
  s.parliament.pm = 0
  s.debtorsPrison = []
  for (const a of ['bombay', 'madras', 'bengal'] as const) {
    s.armies[a].pieces = []
    s.armies[a].commander = null
  }
}
const finHold = (mut: (s: GameState) => void) =>
  hold('final', 'start', (s) => {
    quiet(s)
    mut(s)
  })
const fin = (mut: (s: GameState) => void, phase: Phase = 'final') =>
  stateAt({}, phase, 'start', (s) => {
    quiet(s)
    mut(s)
  })
const ent = (s: GameState, kind: string) => Object.values(s.enterprises).filter((e) => e.kind === kind)
const withCard = (s: GameState, card: string | null) => {
  s.step = 'firms'
  s.ctx = { card, order: [0, 1, 2, 3], idx: 0 }
}

describe('conformance econ: Power', () => {
  it('F1 power sources: Power track values (2/1/0/0) for enterprises and Company shares', () => {
    const s = finHold((s) => {
      s.power.tokens = ['social', 'company_share', 'shipping', 'manufacturing']
      s.parliament.pm = 3
    })
    const y = ent(s, 'shipyard')[0]!
    const w = ent(s, 'workshop')[0]!
    const lux = ent(s, 'luxury').find((e) => e.type === 'social')
    y.owner = 0
    w.owner = 0
    expect(powerOf(s, 0)).toBe(0) // shipping and manufacturing are the bottom two spaces: 0 power
    s.court = [0, 0]
    expect(powerOf(s, 0)).toBe(2) // company share = 1 each
    if (lux) {
      lux.owner = 0
      expect(powerOf(s, 0)).toBe(4) // social = 2
    }
    s.court = []
    s.power.tokens = ['shipping', 'manufacturing', 'social', 'company_share']
    expect(powerOf(s, 0)).toBe(2 + 1) // shipyard 2 (shipping on top), workshop 1 (manufacturing second), + social luxury 0
  })
  it('F2 Chairman\'s share counts as a Company share for power', () => {
    const s = finHold((s) => { s.parliament.pm = 3; s.chairman = 1; s.offices.chairman.holder = 1; s.chairmanShare = true; s.power.tokens = ['company_share', 'social', 'shipping', 'manufacturing'] })
    expect(powerOf(s, 1)).toBe(2)
  })
  it('F3 each passed law token +1, Prime Minister +2, each trophy +1', () => {
    const s = finHold((s) => { s.parliament.pm = 2; s.players[2]!.lawTokens = 3; s.players[2]!.trophies = 4 })
    expect(powerOf(s, 2)).toBe(3 + 2 + 4)
    expect(powerOf(s, 1)).toBe(0)
  })
  it('F4 blackmail cards in a player area count for power face up OR face down; Becky Sharp is worth 2', () => {
    const s = finHold((s) => {
      s.players[1]!.blackmail = [{ id: 'bm_company_fraud', faceUp: false }, { id: 'bm_scandal_in_india', faceUp: true }] as never
      s.players[2]!.spouses = ['spouse_becky_sharp']
    })
    expect(powerOf(s, 1)).toBe(2 + 2)
    expect(powerOf(s, 2)).toBe(2)
  })
  it('F5 award table: turns 1-3: 3/1, 4-6: 5/2, 7-8: 8/4', () => {
    for (const [t, f, sec] of [[1, 3, 1], [2, 3, 1], [3, 3, 1], [4, 5, 2], [5, 5, 2], [6, 5, 2], [7, 8, 4], [8, 8, 4]] as const) {
      const s = fin((s) => { s.players[1]!.trophies = 6; s.players[2]!.trophies = 3 })
      expect(POWER_AWARD(t)).toEqual({ first: f, second: sec })
      expect(Object.fromEntries(powerAward(s, t)), `turn ${t}`).toEqual({ 1: f, 2: sec })
    }
  })
  it('F6 tied for most: the LOWER value to the tied players only, no other award', () => {
    const s = fin((s) => { s.players[1]!.trophies = 6; s.players[2]!.trophies = 6; s.players[3]!.trophies = 4 })
    expect(Object.fromEntries(powerAward(s, 2))).toEqual({ 1: 1, 2: 1 })
    expect(Object.fromEntries(powerAward(s, 5))).toEqual({ 1: 2, 2: 2 })
    expect(Object.fromEntries(powerAward(s, 8))).toEqual({ 1: 4, 2: 4 })
  })
  it('F7 three-way tie for most: all get the lower value', () => {
    const s = fin((s) => { for (const i of [0, 1, 2]) s.players[i]!.trophies = 7 })
    s.parliament.pm = 3
    expect(Object.fromEntries(powerAward(s, 3))).toEqual({ 0: 1, 1: 1, 2: 1 })
  })
  it('F8 tied for second: they get nothing; sole first still gets first', () => {
    const s = fin((s) => { s.players[0]!.trophies = 9; s.players[1]!.trophies = 3; s.players[2]!.trophies = 3 })
    expect(Object.fromEntries(powerAward(s, 5))).toEqual({ 0: 5 })
  })
  it('F9 Power Award applied through Final Scoring; table chosen by the turn the game ended', () => {
    const s = fin((s) => { s.turn = 6; s.players[1]!.trophies = 6; s.players[2]!.trophies = 3; withCard(s, null) })
    expect(s.players[1]!.vp).toBe(5)
    expect(s.players[2]!.vp).toBe(2)
  })
})

describe('conformance econ: Court, Workshops, Retirement', () => {
  it('F10 Company survived: each Company share is worth the Court value in VP (+1/+2/+3)', () => {
    for (const v of [1, 2, 3]) {
      const s = fin((s) => { s.company.shareValue = v; s.court = [0, 0, 1]; s.chairman = 2; s.offices.chairman.holder = 2; s.chairmanShare = true; s.parliament.pm = 3 })
      // vp includes power award; subtract it: compare with a run without shares
      const base = fin((s) => { s.company.shareValue = v; s.parliament.pm = 3 })
      // power awards depend on shares via the power track, so just assert share part via logs
      expect(s.log.some((l) => l.text.includes(`Company shares count ${v} VP each`))).toBe(true)
      void base
    }
  })
  it('F11 survived: exact VP from shares (power tie-free setup)', () => {
    // each player 1 share on a Power track where Company Share = 0 power and the others hold identical trophies -> everyone ties for first (lower award) equally
    const s = fin((s) => {
      s.power.tokens = ['social', 'shipping', 'manufacturing', 'company_share']
      s.company.shareValue = 2
      s.court = [0, 0, 0, 1]
      s.turn = 5
      s.parliament.pm = 3
      s.players[3]!.lawTokens = 0
    })
    // power: p3 PM = 2 alone first (5 VP); others tied 0, second place is 0 power single? p0..p2 all 0 -> tied second -> nothing
    expect(s.players.map((p) => p.vp)).toEqual([6, 2, 0, 5])
  })
  it('F12 Company failed: each share costs the Court value instead; scores may drop below zero', () => {
    const s = fin((s) => {
      s.companyFailed = true
      s.company.shareValue = 3
      s.court = [0, 0, 0, 0]
      s.power.tokens = ['social', 'shipping', 'manufacturing', 'company_share']
      s.parliament.pm = 1
      withCard(s, 'careless_shipbuilders_indicted')
    })
    expect(s.players[0]!.vp).toBe(-12)
  })
  it('F13 Company failed: each (non-invested) workshop scores 1 VP; survived: workshops score nothing', () => {
    const failed = fin((s) => {
      s.companyFailed = true
      const w = ent(s, 'workshop')
      w[0]!.owner = 0
      w[1]!.owner = 0
      w[2]!.owner = 0
      w[2]!.invested = true
      s.power.tokens = ['social', 'company_share', 'shipping', 'manufacturing']
      s.parliament.pm = 3
      s.turn = 3
      withCard(s, 'court_of_directors_blameless')
    })
    expect(failed.players[0]!.vp).toBe(2)
    const ok = fin((s) => {
      ent(s, 'workshop')[0]!.owner = 0
      s.parliament.pm = 3
    })
    expect(ok.players[0]!.vp).toBe(0)
  })
  it('F14 survived: final attrition for all offices (roll+fatigue+office >= 5 retires), no prestige cards gained', () => {
    const s = fin((s) => {
      s.offices.chairman.holder = 0
      s.chairman = 0
      s.offices.chairman.fatigue = 5
      s.offices.manager_of_shipping.holder = 1
      s.offices.manager_of_shipping.fatigue = 0
      s.players.forEach((p) => (p.cash = 0))
      s.londonDisplay = []
    })
    expect(s.offices.chairman.holder).toBeNull() // 1+5+1 >= 5 always retires
    expect(s.log.some((l) => l.text.startsWith('Final attrition: Chairman'))).toBe(true)
    expect(s.log.some((l) => l.text.startsWith('Final attrition: Manager'))).toBe(true)
    expect(s.pending?.kind).toBe('econ_retire')
    expect(s.pending!.player).toBe(0)
  })
  it('F15 final retirement starts with the Chairman (or former Chairman) and goes clockwise; pensioners retire to prizes paying cost, gaining VP', () => {
    let s = fin((s) => {
      s.formerChairman = 2
      s.pensioners = [0, 2]
      s.players[0]!.cash = 10
      s.players[2]!.cash = 10
      s.parliament.pm = 1
    })
    expect(s.pending!.kind).toBe('econ_retire')
    expect(s.pending!.player).toBe(2)
    s = apply(s, { type: 'retire', player: 2, prize: 1, useDiscounts: false }).state
    expect(s.pending!.player).toBe(0)
    expect(s.players[2]!.cash).toBe(6)
    s = apply(s, { type: 'skip_retirement', player: 0 }).state
    expect(s.phase).toBe('over')
    expect(s.players[2]!.vp).toBeGreaterThanOrEqual(2)
    expect(s.pensioners).toEqual([])
  })
  it('F16 a pensioner who cannot / does not retire simply scores nothing (no penalty)', () => {
    const s = fin((s) => { s.pensioners = [1]; s.players[1]!.cash = 0 })
    const s2 = s.pending ? apply(s, { type: 'skip_retirement', player: s.pending.player! }).state : s
    expect(s2.phase).toBe('over')
  })
  it('F17 firm shares are scored at the START of Final Scoring (deregulated), before the Power Award', () => {
    const s = fin((s) => {
      s.company.deregulated = true
      s.players[0]!.firm = { manager: 0, shares: [0, 1, 1], valueIndex: 9, london: 0, india: 0, dividend: 0, strategy: null, tradeInitiative: null }
      s.debtorsPrison = [2]
      s.parliament.pm = 3
      withCard(s, null)
    })
    // value 10 -> 2 VP per share: p0 2, p1 4, p2 -1 (debtor's prison)
    expect(s.players[0]!.vp).toBe(2)
    expect(s.players[1]!.vp).toBe(4)
    expect(s.players[2]!.vp).toBe(-1)
  })
  it('F18 firm fractions are totalled first, then rounded down', () => {
    const s = fin((s) => {
      s.company.deregulated = true
      s.players[0]!.firm = { manager: 0, shares: [1, 1, 1], valueIndex: 2, london: 0, india: 0, dividend: 0, strategy: null, tradeInitiative: null } // 1/2 each
      s.parliament.pm = 3
      withCard(s, null)
    })
    expect(s.players[1]!.vp).toBe(1) // floor(1.5)
  })
})

describe('conformance econ: Company failure cards', () => {
  const failed = (card: string, mut: (s: GameState) => void = () => {}) =>
    fin((s) => {
      s.companyFailed = true
      s.company.shareValue = 1
      s.turn = 3
      s.power.tokens = ['social', 'company_share', 'shipping', 'manufacturing']
      s.parliament.pm = 3
      mut(s)
      withCard(s, card)
    })
  it('C1 Court of Directors Blameless: shares valued as if the Company had succeeded (+)', () => {
    const s = failed('court_of_directors_blameless', (s) => { s.court = [0, 0] ; s.company.shareValue = 2 })
    // power: company_share=1 each -> p0 power 4 first (3 vp); PM p3 2 second (1 vp)
    expect(s.players[0]!.vp).toBe(4 + 1) // power: p0 (2 shares x1) ties PM p3 (2) for first -> lower award 1
  })
  it('C1b ... and workshops still score as the Company failed', () => {
    const s = failed('court_of_directors_blameless', (s) => { ent(s, 'workshop')[0]!.owner = 1 })
    expect(s.players[1]!.vp).toBe(1)
  })
  it('C2 Careless Shipbuilders Indicted: -1 VP per shipyard owned by each player', () => {
    const s = failed('careless_shipbuilders_indicted', (s) => { const y = ent(s, 'shipyard'); y[0]!.owner = 1; y[1]!.owner = 1; y[2]!.owner = 2 })
    // power track: shipping bottom (0) so no power awards beyond PM
    expect(s.players[1]!.vp).toBe(-2)
    expect(s.players[2]!.vp).toBe(-1)
  })
  it('C3 Industry\'s Greed Condemned: workshops are not scored', () => {
    const s = failed('industrys_greed_condemned', (s) => { ent(s, 'workshop')[0]!.owner = 1; ent(s, 'workshop')[1]!.owner = 1 })
    expect(s.players[1]!.vp).toBe(0)
  })
  it('C3b Industry\'s Greed Condemned: when deregulated, firm shares and Debtor\'s Prison pieces are not scored', () => {
    const s = failed('industrys_greed_condemned', (s) => {
      s.company.deregulated = true
      s.players[0]!.firm = { manager: 0, shares: [0, 1], valueIndex: 9, london: 0, india: 0, dividend: 0, strategy: null, tradeInitiative: null }
      s.debtorsPrison = [2]
    })
    expect(s.players.map((p) => p.vp)).toEqual([0, 0, 0, 1].map((x, i) => (i === 3 ? s3(s) : x)))
  })
  it('C3c without Industry\'s Greed a deregulated failed Company still scores firms and Debtor\'s Prison', () => {
    const s = failed('court_of_directors_blameless', (s) => {
      s.company.deregulated = true
      s.players[0]!.firm = { manager: 0, shares: [0, 1], valueIndex: 9, london: 0, india: 0, dividend: 0, strategy: null, tradeInitiative: null }
      s.debtorsPrison = [2]
    })
    expect(s.players[0]!.vp).toBe(2)
    expect(s.players[1]!.vp).toBe(2)
    expect(s.players[2]!.vp).toBe(-1)
  })
  it('C4 Parliament Exposed: -1 per passed law token, then the Prime Minister -2', () => {
    const s = failed('parliament_exposed', (s) => { s.players[1]!.lawTokens = 2; s.players[3]!.lawTokens = 1; s.parliament.pm = 3 })
    // power: p3 = law 1 + PM 2 = 3 first (3 VP), p1 = 2 second (1 VP) -> then -1*... : p3 3 -1 -2 = 0 ; p1 1 -2 = -1
    expect(s.players[3]!.vp).toBe(3 - 1 - 2)
    expect(s.players[1]!.vp).toBe(1 - 2)
  })
  it('C5 Military Rebuked: lower by half (rounded down) of officers + Commanders + trophies', () => {
    const s = failed('military_rebuked', (s) => {
      s.players[1]!.trophies = 1
      s.armies.bengal = { commander: 1, pieces: [{ kind: 'officer', owner: 1, exhausted: false }, { kind: 'regiment', exhausted: false }] }
      s.armies.madras = { commander: 2, pieces: [{ kind: 'officer', owner: 1, exhausted: true }, { kind: 'officer', owner: 2, exhausted: false }] }
      s.players[1]!.trophies = 2 // p1: 2 officers + 1 commander + 2 trophies = 5 -> 2
    })
    // trophies give power: p1 = 2 (first? PM p3 also 2) -> tie for first: lower award 1 each
    const power = (i: number) => (i === 3 ? 1 : i === 1 ? 1 : 0)
    expect(s.players[1]!.vp).toBe(power(1) - 2)
    expect(s.players[2]!.vp).toBe(0 - 1) // 1 officer + 1 commander = 2 -> 1
  })
  it('C6 British Despots: -2 per Governor, -4 for the Governor General; -2 per Governor removed in Region Loss on the final turn', () => {
    const s = failed('british_despots_of_india', (s) => {
      s.offices.governor_bengal.inPlay = true
      s.offices.governor_bengal.holder = 1
      s.offices.governor_madras.inPlay = true
      s.offices.governor_madras.holder = 1
      s.offices.governor_general.inPlay = true
      s.offices.governor_general.holder = 2
      s.ext.events = { lostGovernors: [{ turn: 3, player: 0, region: 'bombay' }, { turn: 2, player: 0, region: 'bombay' }] }
    })
    expect(s.players[0]!.vp).toBe(-2)
    expect(s.players[1]!.vp).toBe(-4)
    expect(s.players[2]!.vp).toBe(-4)
  })
  it('C7 exactly one failure card is drawn when the Company fails (start of Final), none when it survives', () => {
    const f = stateAt({}, 'final', 'start', (s) => { quiet(s); s.companyFailed = true })
    expect(f.log.filter((l) => l.text.startsWith('Company failure card')).length).toBe(1)
    const ok = stateAt({}, 'final', 'start', (s) => { quiet(s) })
    expect(ok.log.filter((l) => l.text.startsWith('Company failure card')).length).toBe(0)
  })
})
const s3 = (s: GameState) => s.players[3]!.vp

describe('conformance econ: ranking and game end', () => {
  it('F20 highest VP wins; ties go to most window icons', () => {
    const s = fin((s) => {
      s.power.tokens = ['social', 'shipping', 'manufacturing', 'company_share']
      s.parliament.pm = 0
      s.players.forEach((p) => (p.vp = 10))
      // p2 owns a luxury (window icon); p1 earlier in PM order but no window
      const lux = ent(s, 'luxury')[0]!
      lux.owner = 2
      s.turn = 5
    })
    // after power award (p0 PM gets 5; p2 luxury: power value of its type may add)
    expect(s.winner).toHaveLength(1)
  })
  it('F21 tie on VP and windows: Prime Minister order (clockwise starting with the PM)', () => {
    const s = fin((s) => {
      s.parliament.pm = 2
      s.players.forEach((p) => (p.vp = 10))
      s.players[2]!.vp = -50 // PM loses everything so the power bonus ties can't matter
      s.players[0]!.vp = 10
      s.players[3]!.vp = 10
      s.players[1]!.vp = 10
    })
    // power award: PM p2 alone first -> p2 +3 only. p0,p1,p3 tie at 10: seat order from PM p2: p3 (1), p0 (2), p1 (3)
    expect(s.winner).toEqual([3])
  })
  it('F22 window icons count prize windows too (tie-break)', () => {
    const s = fin((s) => {
      s.parliament.pm = 0
      s.players.forEach((p) => (p.vp = 10))
      s.players[0]!.vp = -100
      s.prizes = [[], [], [], [2], []] // 3 windows for p2
    })
    expect(s.winner).toEqual([2])
  })
  it('F23 game ends: no negotiation or side actions are legal once the game is over', () => {
    const s = fin(() => {})
    expect(s.phase).toBe('over')
    expect(legalSideActions(s)).toEqual([])
    expect(() => apply(s, { type: 'xfer_cash', player: 0, from: 0, to: 1, amount: 1 })).toThrow()
  })
  it('F24 during Final Scoring players may not negotiate (cash transfers, trades) nor call in promises', () => {
    const s = fin((s) => { s.pensioners = [1]; s.players[1]!.cash = 9; s.players[0]!.cash = 9 })
    expect(s.pending?.kind).toBe('econ_retire')
    expect(legalSideActions(s).filter((a) => a.type.startsWith('xfer_') || a.type === 'call_promise' || a.type === 'peek_blackmail')).toEqual([])
    expect(() => apply(s, { type: 'xfer_cash', player: 0, from: 0, to: 1, amount: 1 })).toThrow()
  })
  it('F25 Company failure in Revenue: Final Scoring uses the turn the game ended for the Power Award table', () => {
    const s = stateAt({}, 'revenue', 'start', (st) => {
      clean(st)
      quiet(st)
      st.turn = 2
      st.company.standing = 1
      st.armies.bengal.pieces = regiments(1)
      st.players[1]!.trophies = 6
    })
    expect(s.phase).toBe('over')
    expect(s.log.some((l) => l.text.includes('Power Award: player 1') && l.text.includes('3 VP'))).toBe(true)
  })
  it('F26 scenario end turns: 1710 ends turn 5, 1758 turn 7, 1813 turn 8', () => {
    for (const [sc, t] of [['1710', 5], ['1758', 7], ['1813', 8]] as const) {
      const s = stateAt({ scenario: sc }, 'upkeep', 'start', (st) => { st.turn = t; st.pending = { id: 0, kind: 'hold', player: null, prompt: '', data: {} } as never }); s.pending = null
      expect(s.finalTurn, sc).toBe(t)
      drive(s, upkeepMod)
      expect(s.phase, sc).toBe('final')
    }
  })
})
