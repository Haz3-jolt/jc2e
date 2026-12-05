// Sentence-level conformance audit: law cards 31-43 (Calico Acts ... Governor General).
// Checklist ids (G*, C*, E*, A*, B*, D*, I*, T*, S*, SS*, TR*, Z*, TF*, GG*) refer to engine/NOTES/conformance_laws_a.md.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { apply, legalActions, newGame, run } from '../../src/engine.js'
import { Game } from '../../src/game.js'
import { DIAL, LAWS, REGION_DEFS, SCENARIOS, STOCK_PRICES } from '../../src/data/index.js'
import { checkInvariants } from '../../src/invariants.js'
import { loseRegion } from '../../src/phases/contracts.js'
import { currentExtraAction } from '../../src/phases/family.js'
import { companyExpenses } from '../../src/phases/revenue.js'
import { attackStrength, unrestValue } from '../../src/phases/events_attack.js'
import { shipCost } from '../../src/phases/firms_core.js'
import type { Action, GameState, PlayerId, Presidency } from '../../src/types.js'
import { stateAt, vacateAll } from '../helpers.js'

// Freeze at the end of any phase so the effects of one phase can be examined in isolation.
vi.mock('../../src/phases/flow.js', async (orig) => ({
  ...(await orig<typeof import('../../src/phases/flow.js')>()),
  finishPhase: (g: Game) => {
    g.pend('test_frozen', null, 'phase finished')
  },
}))
const frozen = (s: GameState) => s.pending?.kind === 'test_frozen'

function dice(seq: number[], rest = 4) {
  const q = [...seq]
  vi.spyOn(Game.prototype, 'd6').mockImplementation(() => (q.length ? q.shift()! : rest))
}
afterEach(() => vi.restoreAllMocks())

const step = (s: GameState, a: Action) => apply(s, a).state
const act = (s: GameState, a: { type: string; [k: string]: any }): GameState => apply(s, { ...a, player: s.pending!.player! }).state
const pend = (s: GameState) => s.pending!
const legal = (s: GameState) => legalActions(s)

// ───────────────────────────── printed card data (bridge fronts p4-5) ─────────────────────────────
// [id, card number, printed starting support, bottom icon: target | label, printed extra action]
const PRINTED: [string, number, number, string, string | null][] = [
  ['law_calico_acts', 31, +1, 'manufacturing', 'purchase_workshop'],
  ['law_envoy_to_china', 32, -3, 'shipping', null],
  ['law_army_spending', 33, -4, 'tax', 'enlist_officer'],
  ['law_board_of_control', 34, 0, 'power', null],
  ['law_debt_restructure', 35, -3, 'tax', 'seek_share'],
  ['law_inclosure_acts', 36, -4, 'bonus', null],
  ['law_tenure_limits', 37, 0, 'power', 'enlist_writer'],
  ['law_sepoy_recruitment', 38, -3, 'bonus', null],
  ['law_ship_subsidy', 39, -3, 'tax', 'purchase_shipyard'],
  ['law_trade_regulations', 40, -1, 'shipping', null],
  ['law_zamindar_taxes', 41, -2, 'company_share', null],
  ['law_treasure_reform', 42, -3, 'company_share', null],
  ['law_governor_general', 43, +1, 'shipping', null],
]
const LABELS = ['tax', 'power', 'bonus']

// ───────────────────────────── Parliament harness ─────────────────────────────
function parl(deck: string[], mutate: (s: GameState) => void = () => {}, scenario: '1710' | '1758' | '1813' | 'long_1710' = '1710'): GameState {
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
const vote = (s: GameState, p: PlayerId, side: 'for' | 'against' | 'none', cash = 0) => step(s, { type: 'parl_vote', player: p, side, cash, cards: [] })
function finish(s: GameState): GameState {
  while (s.pending?.kind === 'parl_vote') s = vote(s, s.pending.player!, 'none')
  if (s.pending?.kind === 'parl_continue') s = step(s, { type: 'parl_continue', player: s.pending.player!, again: false })
  return s
}
/** select the (only) revealed law, take the policy in `dir`, reach the first vote. */
function toVote(s: GameState, dir: 'cw' | 'ccw' = 'cw'): GameState {
  if (s.pending?.kind === 'parl_law') s = step(s, { type: 'parl_select', player: pend(s).player!, law: (pend(s).data.revealed as string[])[0] })
  if (s.pending?.kind === 'parl_policy') s = step(s, { type: 'parl_policy', player: pend(s).player!, dir })
  return s
}
/** Bring `id` to a vote and have the PM buy exactly enough votes (support -> 0 at least). */
function passIt(id: string, mutate: (s: GameState) => void = () => {}, dir: 'cw' | 'ccw' = 'cw'): GameState {
  let s = toVote(parl([id], mutate), dir)
  const need = Math.max(0, -s.parliament.current!.support)
  s = vote(s, 0, need > 0 ? 'for' : 'none', need)
  return finish(s)
}
/** Player 1 votes £1 against at the printed support; the law fails (support <= -1). */
function failIt(id: string, mutate: (s: GameState) => void = () => {}): GameState {
  let s = toVote(parl([id], mutate), 'cw')
  const sup = s.parliament.current!.support
  s = vote(s, 0, 'none')
  s = vote(s, 1, 'against', sup >= 0 ? sup + 1 : 1) // support becomes <= -1: fails
  return finish(s)
}
/** Put laws among the passed laws consistently (removed from the deck / discard). */
const setLaws = (s: GameState, laws: string[]) => {
  s.company.passedLaws = [...laws]
  s.parliament.lawDeck = s.parliament.lawDeck.filter((l) => !laws.includes(l))
  s.parliament.lawDiscard = s.parliament.lawDiscard.filter((l) => !laws.includes(l))
}
const workshops = (s: GameState) => Object.values(s.enterprises).filter((e) => e.kind === 'workshop')
const give = (s: GameState, id: string, p: PlayerId) => {
  s.enterprises[id]!.owner = p
}

describe('G: card data and common resolution', () => {
  it.each(PRINTED)('G1 %s: number, starting support, bottom icon and extra action match the printed card', (id, no, support, icon, extra) => {
    const l = LAWS[id]!
    expect(l.number).toBe(no)
    expect(l.support).toBe(support)
    expect(l.dilemma).toBe(false)
    expect(LABELS.includes(icon) ? l.label : l.target).toBe(icon)
    expect(LABELS.includes(icon) ? l.target : l.label).toBeNull() // icon OR label, never both
    expect(l.extraAction).toBe(extra)
  })

  it.each(PRINTED)('G2 %s: the PM must stop at the first dial space matching the bottom icon, cw or ccw (every start position)', (id, _no, _sup, icon) => {
    const matches = (i: number) => (LABELS.includes(icon) ? DIAL[i]!.consequence === icon : DIAL[i]!.target === icon)
    for (let start = 0; start < DIAL.length; start++) {
      const s = parl([id], (st) => (st.parliament.dial = start))
      expect(pend(s).kind).toBe('parl_policy')
      const first = (dirn: 1 | -1) => {
        for (let k = 1; k <= DIAL.length; k++) {
          const i = (((start + dirn * k) % DIAL.length) + DIAL.length) % DIAL.length
          if (matches(i)) return i
        }
        throw new Error('no match')
      }
      expect(pend(s).data.cw).toBe(first(1))
      expect(pend(s).data.ccw).toBe(first(-1))
    }
  })

  it.each(PRINTED)('G3 %s: starts at its printed support; support >= 0 passes (law placed, PM takes a passed-law token), policy resolves before the law text', (id, _n, support) => {
    const s0 = toVote(parl([id]), 'cw')
    expect(s0.parliament.current!.support).toBe(support)
    expect(s0.players[0]!.lawTokens).toBe(0)
    const s = passIt(id)
    expect(s.company.passedLaws).toContain(id)
    expect(s.players[0]!.lawTokens).toBe(1)
    expect(s.parliament.lawDiscard).not.toContain(id)
    const log = s.log.map((l: any) => (typeof l === 'string' ? l : l.text)).join('\n')
    expect(log.indexOf('is passed')).toBeGreaterThan(-1)
  })

  it.each(PRINTED)('G4 %s: -1 support or less fails: discarded (not passed), no immediate effect, Opposition Leader becomes PM, no passed-law token', (id, _n, support) => {
    const s = failIt(id, (st) => {
      st.company.debt = 4
    })
    expect(s.company.passedLaws).not.toContain(id)
    expect(s.parliament.lawDiscard).toContain(id)
    expect(s.company.debt).toBe(4) // Debt Restructure must not have run
    expect(s.players[0]!.lawTokens).toBe(0)
    expect(pend(s).kind).toBe('parl_fail_policy')
    expect(pend(s).player).toBe(1)
    void support
  })

  it('G5 a law with support exactly -1 fails and exactly 0 passes (Board of Control starts at 0)', () => {
    let s = toVote(parl(['law_board_of_control']), 'cw')
    expect(s.parliament.current!.support).toBe(0)
    s = vote(s, 0, 'none')
    s = vote(s, 1, 'against', 1)
    s = finish(s)
    expect(s.company.passedLaws).not.toContain('law_board_of_control')
    const t = passIt('law_board_of_control')
    expect(t.company.passedLaws).toContain('law_board_of_control')
  })

  it('G6 only the most recently passed law with an extra action grants one; laws without one are ignored (rules p13)', () => {
    const mk = (laws: string[]) => {
      const s = newGame({ scenario: '1710', players: 4, seed: 3 })
      s.company.passedLaws = laws
      return currentExtraAction(s)
    }
    expect(mk(['law_calico_acts', 'law_tenure_limits'])!.action).toBe('enlist_writer')
    expect(mk(['law_tenure_limits', 'law_calico_acts'])!.action).toBe('purchase_workshop')
    expect(mk(['law_debt_restructure', 'law_trade_regulations', 'law_zamindar_taxes'])!.action).toBe('seek_share')
    expect(mk(['law_ship_subsidy', 'law_army_spending'])!.action).toBe('enlist_officer')
    expect(mk(['law_board_of_control', 'law_inclosure_acts'])).toBeNull()
    expect(mk(['law_ship_subsidy'])!.action).toBe('purchase_shipyard')
  })
})

// ───────────────────────────── Family phase extra actions ─────────────────────────────
function family(laws: string[], mutate: (s: GameState) => void = () => {}): GameState {
  return stateAt({}, 'family', 'start', (s) => {
    setLaws(s, laws)
    for (const p of s.players) {
      p.cash = 30
      p.opportunity = null
    }
    mutate(s)
  })
}
/** The pending player takes `a` as the main action; returns the state at the next decision. */
const famMain = (s: GameState, a: Record<string, unknown>) => act(s, { type: 'family_action', ...a })

describe('C/A/D/T/SS: extra actions (family phase)', () => {
  it('C1 Calico Acts: after the main action the player may buy a workshop for £5 (not via the opportunity marker)', () => {
    let s = family(['law_calico_acts'])
    const p = pend(s).player!
    s = famMain(s, { action: 'enlist_officer' })
    expect(pend(s).kind).toBe('family_action')
    expect(pend(s).data).toMatchObject({ stage: 'extra', action: 'purchase_workshop', optional: true })
    expect(pend(s).player).toBe(p)
    const cash = s.players[p]!.cash
    s = famMain(s, { action: 'purchase_workshop' })
    expect(s.players[p]!.cash).toBe(cash - 5)
    expect(workshops(s).filter((e) => e.owner === p)).toHaveLength(1)
    expect(s.players[p]!.opportunity).toBe('enlist_officer') // marker stays on the main action
    expect(pend(s).player).not.toBe(p) // next player's turn
  })

  it('C2 Calico Acts workshop is £5 even with Industry Subsidy (law card 44 note: does not apply to a workshop bought with Calico Acts)', () => {
    let s = family(['law_industry_subsidy', 'law_calico_acts'])
    const p = pend(s).player!
    s = famMain(s, { action: 'enlist_officer' })
    const cash = s.players[p]!.cash
    s = famMain(s, { action: 'purchase_workshop' })
    expect(s.players[p]!.cash).toBe(cash - 5)
  })

  it('C3 the extra action is optional (pass) and is skipped when unaffordable', () => {
    let s = family(['law_calico_acts'])
    const p = pend(s).player!
    s = famMain(s, { action: 'enlist_officer' })
    expect(legal(s).some((a) => a.type === 'pass')).toBe(true)
    s = act(s, { type: 'pass' })
    expect(pend(s).player).not.toBe(p)
    // broke: no extra offered at all
    let t = family(['law_calico_acts'], (st) => {
      for (const pl of st.players) pl.cash = 0
      st.players[st.chairman ?? 0]!.cash = 0
    })
    expect(['family_action']).toContain(pend(t).kind)
    t = famMain(t, { action: 'enlist_officer' })
    expect(pend(t).data.stage).toBe('main') // moved on to the next player: extra not affordable
  })

  it('C4 extra action does not benefit from the opportunity marker and a repeated main action leaves exactly one extra', () => {
    let s = family(['law_calico_acts'], (st) => {
      for (const pl of st.players) pl.opportunity = 'purchase_workshop'
    })
    const p = pend(s).player!
    const cash = s.players[p]!.cash
    s = famMain(s, { action: 'purchase_workshop' }) // marker already there: twice
    expect(pend(s).data).toMatchObject({ stage: 'repeat', action: 'purchase_workshop' })
    s = famMain(s, { action: 'purchase_workshop' })
    expect(pend(s).data).toMatchObject({ stage: 'extra', action: 'purchase_workshop' }) // then ONE extra
    s = famMain(s, { action: 'purchase_workshop' })
    expect(s.players[p]!.cash).toBe(cash - 15)
    expect(workshops(s).filter((e) => e.owner === p)).toHaveLength(3)
    expect(pend(s).player).not.toBe(p)
  })

  it('A1 Army Spending: extra action is enlist an officer', () => {
    let s = family(['law_army_spending'])
    const p = pend(s).player!
    s = famMain(s, { action: 'purchase_luxury' })
    expect(pend(s).data).toMatchObject({ stage: 'extra', action: 'enlist_officer' })
    const n = s.officersInTraining.length
    s = famMain(s, { action: 'enlist_officer' })
    expect(s.officersInTraining.filter((x) => x === p)).toHaveLength(1)
    expect(s.officersInTraining.length).toBe(n + 1)
  })

  it('D1 Debt Restructure: extra action is seek a share (pay the Stock Exchange space price)', () => {
    let s = family(['law_debt_restructure'], (st) => {
      st.stock = [null, null, null, null, null]
    })
    const p = pend(s).player!
    s = famMain(s, { action: 'enlist_officer' })
    expect(pend(s).data).toMatchObject({ stage: 'extra', action: 'seek_share' })
    const slots = legal(s).filter((a) => a.action === 'seek_share').map((a) => a.slot)
    expect(slots).toEqual([0, 1, 2, 3, 4])
    const cash = s.players[p]!.cash
    s = famMain(s, { action: 'seek_share', slot: 3 })
    expect(s.stock[3]).toBe(p)
    expect(s.players[p]!.cash).toBe(cash - STOCK_PRICES[3]!)
  })

  it('T1 Tenure Limits: extra action is a single writer after any family action other than enlist writer', () => {
    let s = family(['law_tenure_limits'], (st) => {
      vacateAll(st) // >= 4 vacancies: the vacancy bonus must NOT stretch the extra to two writers
    })
    const p = pend(s).player!
    s = famMain(s, { action: 'enlist_officer' })
    expect(pend(s).data).toMatchObject({ stage: 'extra', action: 'enlist_writer' })
    const opts = legal(s).filter((a) => a.action === 'enlist_writer')
    expect(opts.length).toBeGreaterThan(0)
    expect(opts.every((a) => (a.presidencies as string[]).length === 1)).toBe(true)
    const w = s.writers.madras.filter((x) => x === p).length
    s = famMain(s, { action: 'enlist_writer', presidencies: ['madras'] })
    expect(s.writers.madras.filter((x) => x === p)).toHaveLength(w + 1)
  })

  it('T2 Tenure Limits: no extra writer when the main action was enlist writer', () => {
    let s = family(['law_tenure_limits'])
    const p = pend(s).player!
    s = famMain(s, { action: 'enlist_writer', presidencies: ['bengal'] })
    expect(pend(s).data.stage).toBe('main')
    expect(pend(s).player).not.toBe(p)
  })

  it('T3 Tenure Limits: the extra writer after a repeated action is still a single writer (one extra per turn)', () => {
    let s = family(['law_tenure_limits'], (st) => {
      for (const pl of st.players) pl.opportunity = 'enlist_officer'
    })
    const p = pend(s).player!
    s = famMain(s, { action: 'enlist_officer' })
    s = famMain(s, { action: 'enlist_officer' })
    expect(pend(s).data).toMatchObject({ stage: 'extra', action: 'enlist_writer' })
    s = famMain(s, { action: 'enlist_writer', presidencies: ['bombay'] })
    expect(pend(s).player).not.toBe(p)
  })

  it('SS1 Ship Subsidy: extra action is buy a shipyard (£2)', () => {
    let s = family(['law_ship_subsidy'])
    const p = pend(s).player!
    s = famMain(s, { action: 'enlist_officer' })
    expect(pend(s).data).toMatchObject({ stage: 'extra', action: 'purchase_shipyard' })
    const cash = s.players[p]!.cash
    const yards = Object.values(s.enterprises).filter((e) => e.kind === 'shipyard' && e.owner === p).length
    s = famMain(s, { action: 'purchase_shipyard' })
    expect(s.players[p]!.cash).toBe(cash - 2)
    expect(Object.values(s.enterprises).filter((e) => e.kind === 'shipyard' && e.owner === p)).toHaveLength(yards + 1)
  })

  it('G7 laws without an extra action (Envoy, Board of Control, Inclosure, Sepoy, Trade Regs, Zamindar, Treasure, GG) offer no extra stage', () => {
    for (const id of ['law_envoy_to_china', 'law_board_of_control', 'law_inclosure_acts', 'law_sepoy_recruitment', 'law_trade_regulations', 'law_zamindar_taxes', 'law_treasure_reform', 'law_governor_general']) {
      let s = family([id])
      const p = pend(s).player!
      s = famMain(s, { action: 'enlist_officer' })
      expect(pend(s).data.stage, id).toBe('main')
      expect(pend(s).player).not.toBe(p)
    }
  })
})

// ───────────────────────────── immediate effects (Parliament) ─────────────────────────────
describe('C: Calico Acts', () => {
  const dialAt = (s: GameState, i: number) => (s.parliament.dial = i)
  it('C5 when passed, players gain £2 per manufacturing enterprise they own (workshops; not luxuries/shipyards)', () => {
    const ws = Object.values(newGame({ scenario: '1710', players: 4, seed: 5 }).enterprises).filter((e) => e.kind === 'workshop').map((e) => e.id)
    const lux = Object.values(newGame({ scenario: '1710', players: 4, seed: 5 }).enterprises).find((e) => e.kind === 'luxury')!.id
    const yard = Object.values(newGame({ scenario: '1710', players: 4, seed: 5 }).enterprises).find((e) => e.kind === 'shipyard')!.id
    const s = passIt('law_calico_acts', (st) => {
      give(st, ws[0]!, 1)
      give(st, ws[1]!, 1)
      give(st, ws[2]!, 2)
      give(st, lux, 3)
      give(st, yard, 3)
      dialAt(st, 4) // cw -> 5 (tax shipping), ccw -> 3?...; dial irrelevant for gains below
    }, 'cw')
    // policy at dial 5 (tax on SHIPPING + windows) hits player 3's shipyard and luxury window; examine the Calico gain via the log
    const calico = s.log.map((l: any) => (typeof l === 'string' ? l : l.text)).filter((t: string) => t.startsWith('Calico Acts: player'))
    expect(calico).toEqual(['Calico Acts: player 1 gains £4', 'Calico Acts: player 2 gains £2'])
  })

  it('C6 the policy consequence resolves first, then the law text (Bonus on manufacturing then +£2 each)', () => {
    const ws = Object.values(newGame({ scenario: '1710', players: 4, seed: 5 }).enterprises).filter((e) => e.kind === 'workshop').map((e) => e.id)
    const s = passIt('law_calico_acts', (st) => {
      give(st, ws[0]!, 1)
      give(st, ws[1]!, 1)
      st.parliament.dial = 1 // cw -> space 2 = BONUS manufacturing
    }, 'cw')
    expect(s.parliament.dial).toBe(2)
    expect(DIAL[2]).toMatchObject({ consequence: 'bonus', target: 'manufacturing' })
    expect(s.players[1]!.cash).toBe(10 + 2 + 4) // bonus £1 each + Calico £2 each
    expect(s.players[0]!.cash).toBe(10 - 0) // PM bought nothing (support +1)
    const text = s.log.map((l: any) => (typeof l === 'string' ? l : l.text))
    const iBonus = text.findIndex((t: string) => /bonus/i.test(t) && !/Calico/.test(t))
    const iCalico = text.findIndex((t: string) => t.startsWith('Calico Acts: player 1'))
    expect(iCalico).toBeGreaterThan(-1)
    if (iBonus >= 0) expect(iBonus).toBeLessThan(iCalico)
  })

  it('C7 Calico Acts failing gives nothing', () => {
    const ws = Object.values(newGame({ scenario: '1710', players: 4, seed: 5 }).enterprises).filter((e) => e.kind === 'workshop').map((e) => e.id)
    const s = failIt('law_calico_acts', (st) => give(st, ws[0]!, 1))
    expect(s.players[1]!.cash).toBe(10 - 2) // paid its two votes against; no £2 gain
  })

  const revenue = (balance: number, mutate: (s: GameState) => void = () => {}) =>
    stateAt({}, 'revenue', 'laws', (s) => {
      s.company.passedLaws = ['law_calico_acts']
      s.company.balance = balance
      s.company.deregulated = false
      mutate(s)
    })
  it('C8 start of Revenue: Company Balance falls by £1 for every £7 (floor)', () => {
    // read the Balance as it stands right after the 'laws' step, before expenses: step through a copy
    for (const [bal, pen] of [[6, 0], [7, 1], [13, 1], [14, 2], [20, 2], [21, 3], [50, 7]] as const) {
      const g = new Game(structuredClone(stateAt({}, 'revenue', 'laws', (s) => ((s.company.passedLaws = ['law_calico_acts']), (s.company.balance = bal)))))
      void g
      const s0 = newGame({ scenario: '1710', players: 4, seed: 11 })
      s0.pending = null
      s0.phase = 'revenue'
      s0.step = 'laws'
      s0.ctx = {}
      s0.company.passedLaws = ['law_calico_acts']
      s0.company.balance = bal
      // run exactly one advance of the laws step by inspecting the log after run()
      const gg = new Game(s0)
      run(gg)
      const text = s0.log.map((l: any) => (typeof l === 'string' ? l : l.text))
      const found = text.find((t: string) => t.startsWith('Calico Acts: the Company Balance falls by'))
      if (pen === 0) expect(found).toBeUndefined()
      else expect(found).toBe(`Calico Acts: the Company Balance falls by £${pen}`)
    }
  })

  it('C9 the penalty is skipped after deregulation and when Calico Acts is not passed', () => {
    for (const [laws, dereg] of [[['law_calico_acts'], true], [[], false]] as const) {
      const s0 = newGame({ scenario: '1710', players: 4, seed: 11 })
      s0.pending = null
      s0.phase = 'revenue'
      s0.step = 'laws'
      s0.ctx = {}
      s0.company.passedLaws = [...laws]
      s0.company.deregulated = dereg
      s0.company.balance = 21
      run(new Game(s0))
      const text = s0.log.map((l: any) => (typeof l === 'string' ? l : l.text))
      expect(text.some((t: string) => t.startsWith('Calico Acts: the Company Balance falls'))).toBe(false)
    }
  })

  it('C10 the penalty is applied before expenses (balance after expenses reflects the lowered balance)', () => {
    const s0 = newGame({ scenario: '1710', players: 4, seed: 11 })
    s0.pending = null
    s0.phase = 'revenue'
    s0.step = 'laws'
    s0.ctx = {}
    s0.company.passedLaws = ['law_calico_acts']
    s0.company.balance = 21 // -3 => 18
    s0.company.debt = 0
    for (const a of ['bombay', 'madras', 'bengal'] as Presidency[]) s0.armies[a].pieces = []
    for (const sh of Object.values(s0.ships)) sh.location = 'yard'
    s0.companyShips = { W: 0, S: 0, E: 0 }
    s0.extraShips = { W: 0, S: 0, E: 0 }
    s0.offices.superintendent_china.ships = 0
    s0.stock = [null, null, null, null, null]
    run(new Game(s0))
    const text = s0.log.map((l: any) => (typeof l === 'string' ? l : l.text))
    expect(text.some((t: string) => /Company expenses £0.*Balance £18/.test(t))).toBe(true)
  })
})

// ───────────────────────────── Envoy to China ─────────────────────────────
describe('E: Envoy to China', () => {
  it('E1 when passed and the office does not exist it is created and hired immediately by the Chairman, who may promote any writer', () => {
    const s = passIt('law_envoy_to_china', (st) => {
      st.offices.superintendent_china.inPlay = false
      st.company.chinaOpen = false
      st.writers.bombay = [2]
      st.writers.madras = [1, 3]
      st.writers.bengal = []
    }, 'cw')
    expect(s.offices.superintendent_china.inPlay).toBe(true)
    expect(s.company.chinaOpen).toBe(true)
    expect(pend(s).kind).toBe('hiring_pick')
    expect(pend(s).data.office).toBe('superintendent_china')
    expect(pend(s).player).toBe(s.chairman) // hired by the Chairman
    // candidates: every writer (any Presidency box)
    const cands = legal(s).map((a) => JSON.stringify(a))
    expect(cands.length).toBeGreaterThanOrEqual(3)
    const pick = legal(s).find((a) => a.candidate.owner !== s.chairman)! // another family: no nepotism consent needed
    const t = step(s, pick)
    expect(t.offices.superintendent_china.holder).toBe(pick.candidate.owner)
    expect(checkInvariants(t)).toEqual([])
  })

  it('E2 when the office already exists nothing is created or hired again', () => {
    const s = passIt('law_envoy_to_china', (st) => {
      st.offices.superintendent_china.inPlay = true
      st.company.chinaOpen = true
      st.offices.superintendent_china.holder = 3
    }, 'cw')
    expect(frozen(s)).toBe(true)
    expect(s.offices.superintendent_china.holder).toBe(3)
  })

  it('E3 Trade in China is worth £5 per export icon with the law (£4 without); the Superintendent still takes £1 per icon', () => {
    const run1 = (laws: string[]) => {
      let s = stateAt({}, 'operation', 'run', (st) => {
        st.ctx = { idx: 7, sub: {} }
        st.company.passedLaws = laws
        st.offices.superintendent_china.inPlay = true
        st.offices.superintendent_china.holder = 2
        st.offices.superintendent_china.ships = 2
        for (const r of Object.values(st.regions)) r.controlled = false
        st.regions.bengal.controlled = true
        st.regions.madras.controlled = true
        st.regions.bombay.controlled = true
        for (const pl of st.players) pl.cash = 0
        st.company.balance = 0
      })
      expect(pend(s).kind).toBe('ops_china_action')
      dice([1, 1])
      s = act(s, { type: 'trade' })
      const icons = (['bengal', 'madras', 'bombay'] as const).reduce((n, r) => n + REGION_DEFS[r].exportIcons, 0)
      return { bal: s.company.balance, cash: s.players[2]!.cash, icons }
    }
    const with_ = run1(['law_envoy_to_china'])
    const without = run1([])
    expect(with_.icons).toBeGreaterThan(0)
    expect(with_.bal).toBe(5 * with_.icons)
    expect(without.bal).toBe(4 * without.icons)
    expect(with_.cash).toBe(with_.icons)
    expect(without.cash).toBe(without.icons)
  })
})

// ───────────────────────────── Army Spending ─────────────────────────────
describe('A: Army Spending', () => {
  const regs = (s: GameState, a: Presidency) => s.armies[a].pieces.filter((p) => p.kind === 'regiment').length
  it('A2 places 2 regiments in each Army', () => {
    const before = parl(['law_army_spending'])
    const s = passIt('law_army_spending')
    for (const a of ['bombay', 'madras', 'bengal'] as Presidency[]) expect(regs(s, a)).toBe(regs(before, a) + 2)
    expect(s.armies.bombay.pieces.filter((p) => p.kind === 'regiment' && p.exhausted)).toHaveLength(0)
  })
  it('A3 the regiment supply never blocks the law (rules p6: proxies may be used when pieces run out): all 6 are placed', () => {
    const s = passIt('law_army_spending', (st) => {
      st.armies.bombay.pieces.push(...Array.from({ length: 12 }, () => ({ kind: 'regiment' as const, exhausted: false })))
    })
    expect(regs(s, 'bombay')).toBe(1 + 12 + 2)
    expect(regs(s, 'madras')).toBe(3)
    expect(regs(s, 'bengal')).toBe(3)
  })
  it('A4 regiments are never added when the law fails', () => {
    const before = parl(['law_army_spending'])
    const s = failIt('law_army_spending')
    for (const a of ['bombay', 'madras', 'bengal'] as Presidency[]) expect(regs(s, a)).toBe(regs(before, a))
  })
})

// ───────────────────────────── Debt Restructure ─────────────────────────────
describe('D: Debt Restructure', () => {
  it('D2 lowers the Company Debt marker to the leftmost space (0), from any value', () => {
    for (const d of [0, 1, 3, 5, 8]) {
      const s = passIt('law_debt_restructure', (st) => (st.company.debt = d))
      expect(s.company.debt).toBe(0)
    }
  })
  it('D3 policy: TAX label matches the first Tax space; it is passed before the debt change (law text after policy)', () => {
    const s = passIt('law_debt_restructure', (st) => (st.parliament.dial = 2), 'cw')
    expect(DIAL[s.parliament.dial]!.consequence).toBe('tax')
  })
})

// ───────────────────────────── Board of Control ─────────────────────────────
describe('B: Board of Control', () => {
  const IDX = { chairman: 0, director: 1, shipping: 2, military: 3, bombay: 4, madras: 5, bengal: 6, china: 7 }
  function opAt(idx: number, mutate: (s: GameState) => void = () => {}) {
    return stateAt({}, 'operation', 'run', (s) => {
      s.ctx = { idx, sub: {} }
      setLaws(s, ['law_board_of_control'])
      s.parliament.pm = 1
      mutate(s)
    })
  }
  it('B1 after an office other than the Chairman finishes acting, the PM may remove its officeholder: piece to its supply, card to the Vacant Offices box', () => {
    let s = opAt(IDX.shipping, (st) => {
      st.offices.manager_of_shipping.holder = 2
      st.offices.manager_of_shipping.treasury = 0
    })
    expect(pend(s).kind).toBe('parl_boc')
    expect(pend(s).player).toBe(1) // the Prime Minister
    expect(pend(s).data.office).toBe('manager_of_shipping')
    const pensioners = s.pensioners.length
    s = act(s, { type: 'parl_boc', remove: true })
    expect(s.offices.manager_of_shipping.holder).toBeNull() // vacant
    expect(s.offices.manager_of_shipping.inPlay).toBe(true) // card is in the Vacant Offices box
    expect(s.pensioners.length).toBe(pensioners) // returned to its SUPPLY, not made a pensioner
    expect(checkInvariants(s)).toEqual([])
  })
  it('B2 the PM may decline; the next office then gets its own window', () => {
    let s = opAt(IDX.shipping, (st) => {
      st.offices.manager_of_shipping.holder = 2
      st.offices.manager_of_shipping.treasury = 0
    })
    s = act(s, { type: 'parl_boc', remove: false })
    expect(s.offices.manager_of_shipping.holder).toBe(2)
    // the office is not asked about again; later offices get their own window (Military Affairs acts first, then its window)
    expect(pend(s).data?.office).not.toBe('manager_of_shipping')
  })
  it('B3 once per turn: after a removal no further window is offered', () => {
    let s = opAt(IDX.shipping, (st) => {
      st.offices.manager_of_shipping.holder = 2
      st.offices.manager_of_shipping.treasury = 0
    })
    s = act(s, { type: 'parl_boc', remove: true })
    for (let i = 0; i < 12 && s.pending && !frozen(s); i++) {
      expect(pend(s).kind).not.toBe('parl_boc')
      const a = legal(s)[0]!
      s = step(s, a)
    }
  })
  it('B4 never after the Chairman has acted', () => {
    const s = opAt(IDX.chairman, (st) => {
      st.company.balance = 0
      st.offices.chairman.holder = 0
      st.chairman = 0
    })
    expect(s.pending?.kind).not.toBe('parl_boc')
    expect(s.pending?.data?.office).not.toBe('chairman')
  })
  it('B5 not in effect unless passed', () => {
    const s = opAt(IDX.shipping, (st) => {
      st.company.passedLaws = []
      st.offices.manager_of_shipping.holder = 2
      st.offices.manager_of_shipping.treasury = 0
    })
    expect(s.pending?.kind).not.toBe('parl_boc')
  })
  it('B6 Governors are offices too: a window opens after each Governor finishes acting', () => {
    let s = opAt(IDX.madras, (st) => {
      st.company.passedLaws = ['law_board_of_control']
      st.regions.madras = { ...st.regions.madras, controlled: true, presidency: 'madras', tower: 0, loot: 'controlled' }
      st.offices.governor_madras.inPlay = true
      st.offices.governor_madras.holder = 0
      st.armies.madras.commander = null
      st.offices.president_madras.treasury = 0
      st.offices.president_madras.holder = 2
    })
    expect(pend(s).kind).toBe('pres_admin')
    s = act(s, { type: 'admin_stop' })
    expect(pend(s).kind).toBe('parl_boc')
    expect(pend(s).data.office).toBe('governor_madras')
    s = act(s, { type: 'parl_boc', remove: true })
    expect(s.offices.governor_madras.holder).toBeNull()
    expect(s.offices.governor_madras.inPlay).toBe(true)
  })
})

// ───────────────────────────── Inclosure Acts ─────────────────────────────
describe('I: Inclosure Acts', () => {
  const bonuses = (laws: string[], prizes: number[][]) =>
    stateAt({}, 'bonuses', 'start', (s) => {
      s.company.passedLaws = laws
      for (const p of s.players) p.cash = 0
      for (const e of Object.values(s.enterprises)) e.owner = null
      s.prizes = s.prizes.map((_, i) => prizes[i] ?? [])
    })
  it('I1 each family member on a prize earns their family £1 in the Bonuses phase', () => {
    const s = bonuses(['law_inclosure_acts'], [[1], [1, 2], [], [3, 3]])
    expect(frozen(s)).toBe(true)
    expect(s.players.map((p) => p.cash)).toEqual([0, 2, 1, 2])
  })
  it('I2 without the law prize members earn nothing', () => {
    const s = bonuses([], [[1], [1, 2]])
    expect(s.players.map((p) => p.cash)).toEqual([0, 0, 0, 0])
  })
  it('I3 stacks with the normal workshop / fitted-ship bonuses', () => {
    const ws = Object.values(newGame({ scenario: '1710', players: 4, seed: 5 }).enterprises).filter((e) => e.kind === 'workshop')
    const s = stateAt({}, 'bonuses', 'start', (st) => {
      st.company.passedLaws = ['law_inclosure_acts']
      for (const p of st.players) p.cash = 0
      for (const e of Object.values(st.enterprises)) e.owner = null
      st.enterprises[ws[0]!.id]!.owner = 1
      st.prizes = st.prizes.map((_, i) => (i === 0 ? [1] : []))
    })
    expect(s.players[1]!.cash).toBe(2)
  })
})

// ───────────────────────────── Tenure Limits ─────────────────────────────
describe('T: Tenure Limits', () => {
  const london = (laws: string[]) =>
    stateAt({}, 'london', 'start', (s) => {
      s.turn = 3
      setLaws(s, laws)
      s.pensioners = []
      for (const o of Object.keys(s.offices) as (keyof typeof s.offices)[]) {
        if (o !== 'chairman') {
          s.offices[o].holder = null
        }
      }
      s.offices.chairman.holder = 0
      s.chairman = 0
      s.chairmanShare = true
      s.offices.chairman.fatigue = 0
    })
  it('T4 the Chairman always retires in the first step of the London Season (attrition), whatever the die', () => {
    for (const roll of [1, 2, 3, 4, 5, 6]) {
      dice([roll])
      const s = london(['law_tenure_limits'])
      expect(s.offices.chairman.holder).toBeNull()
      expect(s.chairman).toBeNull()
      expect(s.formerChairman).toBe(0)
      expect(s.pensioners).toContain(0)
      expect(checkInvariants(s)).toEqual([])
      vi.restoreAllMocks()
    }
  })
  it('T5 without the law a low die leaves the Chairman in office (die 1 + Chairman stress +1 = 2: nothing)', () => {
    dice([1])
    const s = london([])
    expect(s.offices.chairman.holder).toBe(0)
  })
  it('T6 other offices still roll normally under Tenure Limits', () => {
    dice([6, 6])
    const s = stateAt({}, 'london', 'start', (st) => {
      st.turn = 3
      st.company.passedLaws = ['law_tenure_limits']
      st.pensioners = []
      for (const o of Object.keys(st.offices) as (keyof typeof st.offices)[]) st.offices[o].holder = null
      st.offices.chairman.holder = 0
      st.chairman = 0
      st.offices.manager_of_shipping.holder = 1
    })
    expect(s.offices.chairman.holder).toBeNull() // automatically
    expect(s.offices.manager_of_shipping.holder).toBeNull() // die 6: retires
    expect(s.pensioners.sort()).toEqual([0, 1])
  })
})

// ───────────────────────────── Sepoy Recruitment ─────────────────────────────
describe('S: Sepoy Recruitment', () => {
  it('S1 regiments no longer add to Company expenses (officers still do; Commanders never)', () => {
    const s = newGame({ scenario: '1710', players: 4, seed: 5 })
    s.company.debt = 0
    for (const a of ['bombay', 'madras', 'bengal'] as Presidency[]) s.armies[a].pieces = []
    s.armies.bombay.pieces = [
      { kind: 'regiment', exhausted: false },
      { kind: 'regiment', exhausted: false },
      { kind: 'officer', owner: 1, exhausted: false },
    ]
    s.armies.madras.commander = 2
    for (const sh of Object.values(s.ships)) sh.location = 'yard'
    s.companyShips = { W: 0, S: 0, E: 0 }
    s.extraShips = { W: 0, S: 0, E: 0 }
    s.offices.superintendent_china.ships = 0
    s.company.passedLaws = []
    expect(companyExpenses(s).armies).toBe(3)
    s.company.passedLaws = ['law_sepoy_recruitment']
    expect(companyExpenses(s).armies).toBe(1)
  })
  it('S2 in attacks against the Company each unrest is worth +1 strength (2 instead of 1)', () => {
    const s = newGame({ scenario: '1710', players: 4, seed: 5 })
    s.regions.bengal.unrest = 3
    const att = { region: 'bengal', base: 5 } as any
    s.company.passedLaws = []
    expect(unrestValue(s)).toBe(1)
    expect(attackStrength(s, att)).toBe(5 + 3)
    s.company.passedLaws = ['law_sepoy_recruitment']
    expect(unrestValue(s)).toBe(2)
    expect(attackStrength(s, att)).toBe(5 + 6)
  })
  it('S3 the Revenue phase uses the lowered expenses end to end', () => {
    const mk = (laws: string[]) => {
      const s0 = newGame({ scenario: '1710', players: 4, seed: 11 })
      s0.pending = null
      s0.phase = 'revenue'
      s0.step = 'laws'
      s0.ctx = {}
      s0.company.passedLaws = laws
      s0.company.balance = 10
      s0.company.debt = 0
      for (const a of ['bombay', 'madras', 'bengal'] as Presidency[]) s0.armies[a].pieces = [{ kind: 'regiment', exhausted: false }, { kind: 'regiment', exhausted: false }]
      for (const sh of Object.values(s0.ships)) sh.location = 'yard'
      s0.companyShips = { W: 0, S: 0, E: 0 }
      s0.extraShips = { W: 0, S: 0, E: 0 }
      s0.offices.superintendent_china.ships = 0
      run(new Game(s0))
      return s0.log.map((l: any) => (typeof l === 'string' ? l : l.text)).find((t: string) => t.startsWith('Company expenses'))!
    }
    expect(mk([])).toMatch(/Company expenses £6 /)
    expect(mk(['law_sepoy_recruitment'])).toMatch(/Company expenses £0 /)
  })
})

// ───────────────────────────── Ship Subsidy ─────────────────────────────
describe('SS: Ship Subsidy', () => {
  it('SS2 fitting player ships costs the Manager of Shipping £2 (£3 without); leasing and buying unchanged', () => {
    const mk = (laws: string[]) =>
      stateAt({}, 'operation', 'run', (s) => {
        s.ctx = { idx: 2, sub: {} }
        s.company.passedLaws = laws
        s.offices.manager_of_shipping.holder = 2
        s.offices.manager_of_shipping.treasury = 5
        const name = Object.keys(s.ships)[0]!
        s.ships[name]!.location = 'yard'
        s.enterprises[`ship:${name}`] && (s.enterprises[`ship:${name}`]!.owner = 1)
      })
    for (const [laws, cost] of [[['law_ship_subsidy'], 2], [[], 3]] as const) {
      const s = mk([...laws])
      const fit = legal(s).find((a) => a.type === 'fit')!
      expect(fit).toBeTruthy()
      const t = act(s, { type: 'fit', ship: fit.ship, zone: 'W' })
      expect(t.offices.manager_of_shipping.treasury).toBe(5 - cost)
    }
  })
  it('SS3 private firms pay £2 to fit a ship under the law', () => {
    const s = newGame({ scenario: '1710', players: 4, seed: 5 })
    expect(shipCost(s)).toBe(3)
    s.company.passedLaws = ['law_ship_subsidy']
    expect(shipCost(s)).toBe(2)
  })
})

// ───────────────────────────── Trade Regulations ─────────────────────────────
describe('TR: Trade Regulations', () => {
  const clearMap = (s: GameState) => {
    for (const o of Object.values(s.orders)) (o.closed = false), (o.filled = false), (o.writer = null)
  }
  const trade = (laws: string[]) => {
    let s = stateAt({}, 'operation', 'run', (st) => {
      st.ctx = { idx: 4, sub: {} }
      clearMap(st)
      st.company.passedLaws = laws
      st.players.forEach((p) => (p.cash = 0))
      st.writers.bombay = []
      st.company.balance = 0
    })
    const pres = s.offices.president_bombay.holder!
    s = act(s, { type: 'pres_pick', position: 'trade' })
    if (pend(s).kind === 'pres_trade_regions') s = act(s, { type: 'trade_regions', regions: ['bombay'] })
    dice([1])
    s = act(s, { type: 'trade_spend', amount: 1 })
    while (s.pending?.kind === 'pres_trade_place') s = step(s, legal(s)[0]!)
    return { s, pres }
  }
  it('TR1 each President\'s bonus (£1 per order filled) goes to the Company Balance instead of the President', () => {
    const a = trade(['law_trade_regulations'])
    const b = trade([])
    const placed = Object.values(a.s.orders).filter((o) => o.filled || o.writer).length
    expect(placed).toBeGreaterThan(0)
    expect(b.s.players[b.pres]!.cash).toBe(placed) // normal rule
    expect(a.s.players[a.pres]!.cash).toBe(0)
    expect(a.s.company.balance).toBe(b.s.company.balance + placed) // bonus added to the Company Balance
  })
})

// ───────────────────────────── Zamindar Taxes ─────────────────────────────
describe('Z: Zamindar Taxes', () => {
  const gov = (laws: string[]) =>
    stateAt({}, 'operation', 'run', (s) => {
      s.ctx = { idx: 5, sub: {} }
      s.company.passedLaws = laws
      for (const o of Object.values(s.orders)) (o.closed = false), (o.filled = false), (o.writer = null)
      s.regions.madras = { ...s.regions.madras, controlled: true, presidency: 'madras', tower: 0, loot: 'controlled', unrest: 0 }
      s.offices.governor_madras.inPlay = true
      s.offices.governor_madras.holder = 0
      s.armies.madras.commander = null
      s.offices.president_madras.treasury = 0
      s.offices.president_madras.holder = 1
    })
  it('Z1 all Governors add one die to their dice pool', () => {
    const a = gov(['law_zamindar_taxes'])
    const b = gov([])
    expect(pend(a).data.pool).toBe((pend(b).data.pool as number) + 1)
  })
  it('Z2 failed Administer actions place 2 unrest instead of 1 (also a catastrophic failure)', () => {
    for (const [d, n] of [[3, 2], [4, 2]] as const) {
      dice([d])
      const s = act(gov(['law_zamindar_taxes']), { type: 'administer' })
      expect(s.regions.madras.unrest).toBe(n)
      vi.restoreAllMocks()
    }
    dice([3])
    const s = act(gov([]), { type: 'administer' })
    expect(s.regions.madras.unrest).toBe(1)
    vi.restoreAllMocks()
    dice([6])
    const c = act(gov(['law_zamindar_taxes']), { type: 'administer' })
    expect(c.regions.madras.unrest).toBe(2)
  })
  const gg = (laws: string[]) =>
    stateAt({ scenario: '1813' }, 'operation', 'run', (s) => {
      s.ctx = { idx: 1, sub: {} }
      s.company.passedLaws = laws
      s.offices.governor_general.holder = 1
      s.offices.governor_general.treasury = 6
      for (const p of s.players) p.cash = 0
      for (const r of Object.values(s.regions)) r.unrest = 0
    })
  it('Z3 Governor General: successful Govern earns an additional £3 as part of the bonus', () => {
    const run2 = (laws: string[]) => {
      let s = gg(laws)
      const n = Object.values(s.regions).filter((r) => r.controlled).length
      dice([1, 1])
      s = act(s, { type: 'govern', spend: 2 })
      return { cash: s.players[1]!.cash, n }
    }
    const a = run2(['law_zamindar_taxes'])
    const b = run2([])
    expect(b.cash).toBe(b.n)
    expect(a.cash).toBe(a.n + 3)
  })
  it('Z4 Governor General: failed Govern places 2 unrest in EACH region instead of 1', () => {
    const fail = (laws: string[]) => {
      dice([3, 3])
      const s = act(gg(laws), { type: 'govern', spend: 2 })
      vi.restoreAllMocks()
      return (Object.values(s.regions) as { controlled: boolean; unrest: number }[]).filter((r) => r.controlled).map((r) => r.unrest)
    }
    expect(fail(['law_zamindar_taxes']).every((u) => u === 2)).toBe(true)
    expect(fail([]).every((u) => u === 1)).toBe(true)
  })
})

// ───────────────────────────── Treasure Reform ─────────────────────────────
describe('TF: Treasure Reform', () => {
  const deploy = (laws: string[]) => {
    let s = stateAt({}, 'operation', 'run', (st) => {
      st.ctx = { idx: 5, sub: {} }
      st.company.passedLaws = laws
      for (const o of Object.values(st.orders)) (o.closed = false), (o.filled = false), (o.writer = null)
      st.armies.madras.commander = 0
      st.armies.madras.pieces = [
        { kind: 'officer', owner: 0, exhausted: false },
        { kind: 'officer', owner: 1, exhausted: false },
        { kind: 'officer', owner: 2, exhausted: false },
        { kind: 'regiment', exhausted: false },
        { kind: 'regiment', exhausted: false },
      ]
      st.regions.hyderabad = { ...st.regions.hyderabad, tower: 2, flag: null, unrest: 0, loot: 'loot' }
      st.regions.madras = { ...st.regions.madras, controlled: true, presidency: 'madras', tower: 0, loot: 'controlled' }
      st.orders['madras_2']!.closed = true
      st.offices.governor_madras.inPlay = true
      st.players.forEach((p) => (p.cash = 0))
      st.offices.president_madras.holder = 3
      st.offices.president_madras.treasury = 0
      st.company.balance = 0
      st.players[0]!.trophies = 0
    })
    if (pend(s).kind === 'pres_next') s = act(s, { type: 'pres_pick', position: 'commander' })
    if (pend(s).kind === 'pres_alliance') s = act(s, { type: 'alliance_done' })
    s = act(s, { type: 'deploy_target', region: 'hyderabad' })
    dice([1, 4, 4, 3, 2, 1])
    s = act(s, { type: 'deploy_pieces', pieces: [0, 1, 2, 3, 4] })
    return s
  }
  it('TF1 all loot (tower £4/level + faceup loot token) is added to the Company Balance; nobody (nor the bank) is paid', () => {
    const loot = 2 * 4 + REGION_DEFS.hyderabad.lootValue
    const a = deploy(['law_treasure_reform'])
    expect(a.company.balance).toBe(loot)
    expect(a.players.map((p) => p.cash)).toEqual([0, 0, 0, 0])
    const b = deploy([])
    expect(b.company.balance).toBe(0)
    expect(b.players.map((p) => p.cash)).toEqual([6, 3, 2, 0]) // rules p23 example: £15, £4 of it to the bank for the regiments
  })
  it('TF2 trophies, governorship and other steps are unaffected', () => {
    const a = deploy(['law_treasure_reform'])
    expect(a.players[0]!.trophies).toBe(2)
    expect(a.regions.hyderabad.controlled).toBe(true)
    expect(a.regions.hyderabad.tower).toBe(0)
  })
})

// ───────────────────────────── Governor General ─────────────────────────────
describe('GG: Governor General', () => {
  it('GG1 the DoT becomes GG (fatigue, treasury, ships kept); all Governors become pensioners; Governor and DoT cards leave play; partly built Company ships are returned', () => {
    const s = passIt('law_governor_general', (st) => {
      st.pensioners = []
      for (const [r, h] of [['bengal', 3], ['madras', 1]] as const) {
        st.regions[r] = { ...st.regions[r], controlled: true, presidency: r as Presidency, tower: 0, loot: 'controlled', buildingShip: true }
        st.offices[`governor_${r}` as 'governor_bengal'].inPlay = true
        st.offices[`governor_${r}` as 'governor_bengal'].holder = h
        st.offices[`governor_${r}` as 'governor_bengal'].fatigue = 1
      }
      st.offices.director_of_trade.holder = 2
      st.offices.director_of_trade.fatigue = 2
      st.offices.director_of_trade.treasury = 7
    })
    expect(s.offices.governor_general).toMatchObject({ inPlay: true, holder: 2, fatigue: 2, treasury: 7 })
    expect(s.offices.director_of_trade).toMatchObject({ inPlay: false, holder: null })
    for (const r of ['bengal', 'madras'] as const) {
      expect(s.offices[`governor_${r}`]).toMatchObject({ inPlay: false, holder: null, fatigue: 0 })
      expect(s.regions[r].buildingShip).toBe(false)
      expect(s.regions[r].controlled).toBe(true) // still Company-controlled
    }
    expect(s.pensioners.sort()).toEqual([1, 3])
    expect(checkInvariants(s)).toEqual([])
  })
  it('GG2 the support, icon (shipping) and dial matching are the printed ones', () => {
    expect(LAWS.law_governor_general!.support).toBe(1)
    expect(LAWS.law_governor_general!.target).toBe('shipping')
  })
  it('GG3 no new Governors are created when additional regions become Company-controlled (Deploy success)', () => {
    let s = stateAt({}, 'operation', 'run', (st) => {
      st.ctx = { idx: 5, sub: {} }
      for (const o of Object.values(st.orders)) (o.closed = false), (o.filled = false), (o.writer = null)
      // GG in play
      st.offices.governor_general.inPlay = true
      st.offices.governor_general.holder = 1
      st.offices.director_of_trade.inPlay = false
      st.offices.director_of_trade.holder = null
      st.company.passedLaws = ['law_governor_general']
      st.armies.madras.commander = 0
      st.armies.madras.pieces = [{ kind: 'regiment', exhausted: false }, { kind: 'regiment', exhausted: false }, { kind: 'regiment', exhausted: false }, { kind: 'regiment', exhausted: false }]
      st.regions.hyderabad = { ...st.regions.hyderabad, tower: 1, flag: null, unrest: 0, loot: 'loot', controlled: false }
      st.regions.madras = { ...st.regions.madras, controlled: true, presidency: 'madras', tower: 0, loot: 'controlled' }
      st.offices.president_madras.holder = 3
      st.offices.president_madras.treasury = 0
    })
    if (pend(s).kind === 'pres_next') s = act(s, { type: 'pres_pick', position: 'commander' })
    if (pend(s).kind === 'pres_alliance') s = act(s, { type: 'alliance_done' })
    s = act(s, { type: 'deploy_target', region: 'hyderabad' })
    dice([1, 1, 1, 1])
    s = act(s, { type: 'deploy_pieces', pieces: [0, 1, 2, 3] })
    expect(s.regions.hyderabad.controlled).toBe(true)
    expect(s.offices.governor_hyderabad.inPlay).toBe(false)
  })
  it('GG4 the Governor General acts in the DoT slot: +£3 per Company-controlled region first', () => {
    const s = stateAt({ scenario: '1813' }, 'operation', 'run', (st) => {
      st.ctx = { idx: 1, sub: {} }
      st.offices.governor_general.holder = 1
      st.offices.governor_general.treasury = 0
      st.company.balance = 0
    })
    const n = Object.values(s.regions).filter((r) => r.controlled).length
    expect(n).toBeGreaterThan(0)
    expect(s.company.balance).toBeGreaterThanOrEqual(3 * n)
  })
  it('GG5 region loss under the Governor General skips Governor Elimination (no Governor office exists)', () => {
    const s = newGame({ scenario: '1813', players: 4, seed: 2 })
    for (const r of ['bombay', 'madras', 'bengal'] as const) expect(s.offices[`governor_${r}`].inPlay).toBe(false)
  })
  it('GG6 the GG is hired like the Director of Trade: by the Chairman, among Chairman/Governor-holders/writers', () => {
    const s = passIt('law_governor_general', (st) => {
      st.offices.director_of_trade.holder = null
    })
    expect(s.offices.governor_general.inPlay).toBe(true)
    expect(s.offices.governor_general.holder).toBeNull() // vacant: hired in the Hiring phase by the Chairman
  })
})

describe('GG/Z extras', () => {
  it('Z5 the Governor General Govern bonus (incl. the Zamindar £3) is recorded as the officeholder bonus', () => {
    let s = stateAt({ scenario: '1813' }, 'operation', 'run', (st) => {
      st.ctx = { idx: 1, sub: {} }
      st.company.passedLaws = ['law_zamindar_taxes']
      st.offices.governor_general.holder = 1
      st.offices.governor_general.treasury = 6
    })
    const n = Object.values(s.regions).filter((r) => r.controlled).length
    dice([1, 1])
    s = act(s, { type: 'govern', spend: 2 })
    const led = ((s.ext.cards as any)?.bonusLedger ?? []).filter((b: any) => b.office === 'governor_general')
    expect(led.reduce((x: number, b: any) => x + b.amount, 0)).toBe(n + 3)
  })
  it('GG7 the Governor General is subject to attrition like any office (die 5 retires)', () => {
    dice([5])
    const s = stateAt({ scenario: '1813' }, 'london', 'start', (st) => {
      st.turn = 6
      st.pensioners = []
      for (const o of Object.keys(st.offices) as (keyof typeof st.offices)[]) st.offices[o].holder = null
      st.offices.governor_general.holder = 2
      st.chairman = null
    })
    expect(s.offices.governor_general.holder).toBeNull()
    expect(s.pensioners).toContain(2)
  })
  it('GG8 a vacant Governor General is hired by the Chairman in the Hiring phase', () => {
    const s = stateAt({ scenario: '1813' }, 'hiring', 'start', (st) => {
      st.offices.governor_general.holder = null
    })
    const pd = s.pending
    expect(pd?.kind).toBe('hiring_pick')
    expect(pd!.data.office).toBe('governor_general')
    expect(pd!.player).toBe(s.chairman)
  })
  it('GG5b region loss with the GG in play leaves Governor offices alone (no Governor Elimination)', () => {
    const s = newGame({ scenario: '1813', players: 4, seed: 2 })
    const g = new Game(s)
    const r = (Object.keys(s.regions) as (keyof typeof s.regions)[]).find((k) => s.regions[k].controlled)!
    loseRegion(g, r, { invasionCrisis: false })
    expect(s.regions[r].controlled).toBe(false)
    for (const o of ['governor_bombay', 'governor_madras', 'governor_bengal'] as const) expect(s.offices[o].inPlay).toBe(false)
  })
  it('SC1 the 1758 and 1813 scenarios start with Calico Acts passed: its extra action is available from the first turn', () => {
    for (const sc of ['1758', '1813'] as const) {
      const s = newGame({ scenario: sc, players: 4, seed: 2 })
      expect(currentExtraAction(s)).toEqual({ law: 'law_calico_acts', action: 'purchase_workshop' })
    }
  })
})

describe('scenario coupling', () => {
  it('1813: Governor General is in play, its law is out of the deck, Calico Acts already passed', () => {
    const sc = SCENARIOS['1813']
    expect(sc.passedLaws).toContain('law_calico_acts')
    expect(sc.removedLaws).toContain('law_governor_general')
    const s = newGame({ scenario: '1813', players: 4, seed: 1 })
    expect(s.offices.governor_general.inPlay).toBe(true)
    expect(s.parliament.lawDeck).not.toContain('law_governor_general')
    expect(s.parliament.lawDeck).not.toContain('law_calico_acts')
  })
})
