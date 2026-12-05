// Sentence-level conformance audit of Parliament (rules p34-36). Checklist: NOTES/conformance_parliament.md
import { describe, expect, it, vi } from 'vitest'
import { apply, legalActions, newGame, run } from '../../src/engine.js'
import { Game } from '../../src/game.js'
import { DIAL, LAWS, STANDING, DEBT } from '../../src/data/index.js'
import type { Action, GameState, PlayerId } from '../../src/types.js'

vi.mock('../../src/phases/flow.js', async (orig) => ({
  ...(await orig<typeof import('../../src/phases/flow.js')>()),
  finishPhase: (g: Game) => {
    g.pend('test_frozen', null, 'phase finished')
  },
}))
const done = (s: GameState) => s.pending?.kind === 'test_frozen'

function parl(deck: string[], mutate: (s: GameState) => void = () => {}, players = 4): GameState {
  const s = newGame({ scenario: '1710', players, seed: 5 })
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
const step = (s: GameState, a: Action) => apply(s, a).state
const vote = (s: GameState, p: PlayerId, side: 'for' | 'against' | 'none', cash = 0, cards: string[] = [], extra: Record<string, unknown> = {}) =>
  step(s, { type: 'parl_vote', player: p, side, cash, cards, ...extra })
const rejects = (s: GameState, a: Action) => expect(() => apply(s, a)).toThrow()
function passRound(s: GameState): GameState {
  while (s.pending?.kind === 'parl_vote') s = vote(s, s.pending.player!, 'none')
  return s
}
function finish(s: GameState): GameState {
  s = passRound(s)
  if (s.pending?.kind === 'parl_continue') s = step(s, { type: 'parl_continue', player: s.pending.player!, again: false })
  return s
}
function toVote(s: GameState, dir: 'cw' | 'ccw' = 'cw'): GameState {
  if (s.pending?.kind === 'parl_law') s = step(s, { type: 'parl_select', player: s.pending.player!, law: (s.pending.data.revealed as string[])[0]! })
  if (s.pending?.kind === 'parl_policy') s = step(s, { type: 'parl_policy', player: s.pending.player!, dir })
  return s
}
const ents = (s: GameState, kind: string) => Object.values(s.enterprises).filter((e) => e.kind === kind).map((e) => e.id)

describe('C1 selecting a law (p34)', () => {
  it('1.1 up to three laws drawn one at a time; PM selects one; remainder discarded', () => {
    let s = parl(['law_calico_acts', 'law_envoy_to_china', 'law_army_spending', 'law_board_of_control'])
    expect(s.pending!.data.revealed).toEqual(['law_calico_acts'])
    s = step(s, { type: 'parl_draw', player: 0 })
    s = step(s, { type: 'parl_draw', player: 0 })
    expect(s.pending!.data.canDraw).toBe(false)
    rejects(s, { type: 'parl_draw', player: 0 })
    s = step(s, { type: 'parl_select', player: 0, law: 'law_army_spending' })
    expect(s.parliament.lawDeck).toEqual(['law_board_of_control'])
    s = step(s, { type: 'parl_policy', player: 0, dir: 'cw' })
    s = finish(vote(s, 0, 'none'))
    expect(done(s)).toBe(true)
    expect(s.parliament.lawDiscard.sort()).toEqual(['law_army_spending', 'law_calico_acts', 'law_envoy_to_china']) // the failed pick is discarded as well
  })
  it('1.2 PM may select the first card immediately; cannot select an unrevealed law', () => {
    const s = parl(['law_calico_acts', 'law_envoy_to_china'])
    rejects(s, { type: 'parl_select', player: 0, law: 'law_envoy_to_china' })
    expect(step(s, { type: 'parl_select', player: 0, law: 'law_calico_acts' }).pending!.kind).toBe('parl_policy')
  })
  it('1.3 a dilemma drawn as 1st, 2nd or 3rd card must be selected at once', () => {
    for (const [deck, n] of [[['law_masses_demand_franchise'], 0], [['law_calico_acts', 'law_masses_demand_franchise'], 1], [['law_calico_acts', 'law_army_spending', 'law_masses_demand_franchise'], 2]] as [string[], number][]) {
      let s = parl(deck)
      for (let i = 0; i < n; i++) s = step(s, { type: 'parl_draw', player: 0 })
      expect(s.parliament.current!.lawId).toBe('law_masses_demand_franchise')
      expect(s.pending!.kind).toBe('parl_policy')
    }
  })
  it('1.4 laws are marked with their printed starting support', () => {
    const s = toVote(parl(['law_envoy_to_china']))
    expect(s.parliament.current!.support).toBe(-3)
  })
})

describe('C2 policy dial (p34, punch sheet 8)', () => {
  const dial = [
    ['tax', true, 'social'], ['power', false, 'company_share'], ['bonus', false, 'manufacturing'], ['power', false, 'shipping'], ['power', false, 'social'],
    ['tax', true, 'shipping'], ['bonus', false, 'company_share'], ['tax', false, 'manufacturing'], ['bonus', false, 'manufacturing'], ['tax', true, 'social'],
    ['tax', false, 'shipping'], ['power', false, 'manufacturing'], ['tax', false, 'company_share'], ['power', false, 'shipping'],
  ]
  it('2.1 the dial has the 14 spaces clockwise from the top as printed on punch sheet 8; scenario marks 1758/1813/1710', () => {
    expect(DIAL.map((d) => [d.consequence, d.windowTax, d.target])).toEqual(dial)
    expect(DIAL.filter((d) => d.scenarioMark).map((d) => [d.index, d.scenarioMark])).toEqual([[3, '1758'], [7, '1813'], [11, '1710']])
    // window tax appears only on tax spaces
    expect(DIAL.every((d) => !d.windowTax || d.consequence === 'tax')).toBe(true)
  })
  const cards: Record<string, [number, string | null, string | null]> = {
    law_calico_acts: [1, 'manufacturing', null], law_envoy_to_china: [-3, 'shipping', null], law_army_spending: [-4, null, 'tax'], law_board_of_control: [0, null, 'power'],
    law_debt_restructure: [-3, null, 'tax'], law_inclosure_acts: [-4, null, 'bonus'], law_tenure_limits: [0, null, 'power'], law_sepoy_recruitment: [-3, null, 'bonus'],
    law_ship_subsidy: [-3, null, 'tax'], law_trade_regulations: [-1, 'shipping', null], law_zamindar_taxes: [-2, 'company_share', null], law_treasure_reform: [-3, 'company_share', null],
    law_governor_general: [1, 'shipping', null], law_industry_subsidy: [-3, null, 'tax'], law_writer_privileges: [-3, 'manufacturing', null], law_window_tax_repeal: [-5, 'social', null],
    law_military_oversight: [5, 'company_share', null], law_writer_graft_reform: [0, null, 'power'], law_company_aids_government: [1, null, 'power'], law_royal_protection: [-3, 'social', null],
    law_public_demands_impeachment: [1, null, 'power'], law_relief_demanded_for_indian_famine: [1, null, 'tax'], law_masses_demand_franchise: [1, 'social', null], law_war_against_france: [1, null, 'tax'],
  }
  it('2.2 every law: bottom icon (target) or label and starting support equal the printed card (verified on card images)', () => {
    for (const [id, [sup, target, label]] of Object.entries(cards)) {
      expect(LAWS[id]!.support, id).toBe(sup)
      expect(LAWS[id]!.target, id).toBe(target)
      expect(LAWS[id]!.label, id).toBe(label)
    }
    expect(LAWS['law_old_ideas_made_new']!.target).toBeNull() // no bottom bar at all
    expect(LAWS['law_old_ideas_made_new']!.label).toBeNull()
    expect(['law_masses_demand_franchise', 'law_old_ideas_made_new', 'law_public_demands_impeachment', 'law_relief_demanded_for_indian_famine', 'law_war_against_france'].every((i) => LAWS[i]!.dilemma)).toBe(true)
    expect(Object.values(LAWS).filter((l) => l.dilemma)).toHaveLength(5)
  })
  it('2.3 rulebook p34 example: social icon: clockwise Power, counter-clockwise Tax & window tax; Tax is chosen', () => {
    // Calico Acts is flipped first (support +1); the second law, Masses Demand Franchise!, is a dilemma and must be picked
    let s = parl(['law_calico_acts', 'law_masses_demand_franchise'])
    s = step(s, { type: 'parl_draw', player: 0 })
    expect(s.pending!.data).toMatchObject({ cw: 4, ccw: 0 })
    expect(DIAL[4]).toMatchObject({ consequence: 'power', target: 'social' })
    expect(DIAL[0]).toMatchObject({ consequence: 'tax', windowTax: true, target: 'social' })
    s = step(s, { type: 'parl_policy', player: 0, dir: 'ccw' })
    expect(s.parliament.dial).toBe(0)
    // passes: every player pays £1 per social enterprise AND per window icon
    const lux = ents(s, 'luxury')
    s.enterprises[lux[0]!]!.owner = 1
    s.enterprises[lux[1]!]!.owner = 1
    s = finish(s)
    expect(s.players[1]!.cash).toBe(10 - 2 - 2)
    expect(s.players[2]!.cash).toBe(10)
  })
  it('2.4 icon law matches the target on any consequence; label law matches the consequence on any target; both directions stop at first match', () => {
    let s = parl(['law_zamindar_taxes'], (st) => (st.parliament.dial = 0))
    expect(s.pending!.data).toMatchObject({ cw: 1, ccw: 12 }) // company share: power (1) cw, tax (12) ccw
    s = parl(['law_board_of_control'], (st) => (st.parliament.dial = 0)) // POWER label
    expect(s.pending!.data).toMatchObject({ cw: 1, ccw: 13 })
    s = parl(['law_inclosure_acts'], (st) => (st.parliament.dial = 0)) // BONUS label
    expect(s.pending!.data).toMatchObject({ cw: 2, ccw: 8 })
    s = parl(['law_calico_acts'], (st) => (st.parliament.dial = 5)) // manufacturing
    expect(s.pending!.data).toMatchObject({ cw: 7, ccw: 2 })
  })
  it('2.5 the PM must move: the current space is never the answer; the dial ends on the chosen space', () => {
    const s = parl(['law_trade_regulations'], (st) => (st.parliament.dial = 3)) // shipping, currently on a shipping space
    expect(s.pending!.data).toMatchObject({ cw: 5, ccw: 13 })
    rejects(s, { type: 'parl_policy', player: 0, dir: 'sideways' as any })
  })
  it('2.6 only the Prime Minister selects', () => {
    const s = parl(['law_trade_regulations'])
    rejects(s, { type: 'parl_policy', player: 1, dir: 'cw' })
  })
})

describe('C3 policy consequences (p34)', () => {
  const run1 = (law: string, dial: number, dir: 'cw' | 'ccw', mutate: (s: GameState) => void) => {
    let s = parl([law], (st) => {
      st.parliament.dial = dial
      mutate(st)
      st.players[0]!.cash = 40
    })
    s = toVote(s, dir)
    return finish(vote(s, 0, 'for', 20))
  }
  it('3.1 Tax: £1 per target owned to the bank; others unaffected', () => {
    const w = ents(newGame({ scenario: '1710', players: 4, seed: 5 }), 'workshop')
    const s = run1('law_army_spending', 5, 'cw', (st) => { // TAX label from dial 5: cw -> 7 tax manufacturing
      st.enterprises[w[0]!]!.owner = 1
      st.enterprises[w[1]!]!.owner = 1
      st.enterprises[w[2]!]!.owner = 2
      st.parliament.current = null
    })
    expect(s.parliament.dial).toBe(7)
    expect([s.players[0]!.cash, s.players[1]!.cash, s.players[2]!.cash]).toEqual([20, 8, 9]) // PM spent £20 on votes
  })
  it('3.2 Tax that cannot be paid: the target is returned to its supply (including the Chairman share)', () => {
    const s = run1('law_zamindar_taxes', 0, 'ccw', (st) => { // company share: ccw -> 12 tax company share
      st.chairman = 1
      st.chairmanShare = true
      st.players[1]!.cash = 0
      st.court = []
    })
    expect(s.pending!.kind === 'parl_tax_return' || s.chairman === null).toBe(true)
    let t = s
    if (t.pending!.kind === 'parl_tax_return') t = step(t, { type: 'parl_tax_return', player: 1, items: ['share:chairman'] })
    expect(t.chairman).toBeNull()
    expect(t.chairmanShare).toBe(false)
  })
  it('3.3 Tax: a returned shipyard leaves its fitted ship in play and the yard cannot be retaken while the ship is out', () => {
    const base = newGame({ scenario: '1710', players: 4, seed: 5 })
    const yard = ents(base, 'shipyard')[0]!
    let ship = ''
    let s = parl(['law_army_spending'], (st) => {
      st.parliament.dial = 9
      st.enterprises[yard]!.owner = 1
      ship = st.enterprises[yard]!.ship as string
      st.ships[ship]!.location = 'E'
      st.players[1]!.cash = 0
      st.players[0]!.cash = 40
    })
    s = toVote(s, 'cw') // TAX label: 9 -> cw 10 = tax shipping
    expect(s.parliament.dial).toBe(10)
    s = vote(s, 0, 'for', 20)
    s = finish(s)
    expect(s.pending!.kind).toBe('parl_tax_return')
    s = step(s, { type: 'parl_tax_return', player: 1, items: [yard] })
    expect(s.enterprises[yard]!.owner).toBeNull()
    expect(s.ships[ship]!.location).toBe('E') // the ship remains in play
    expect(s.enterprises[yard]!.orphaned).toBe(true)
  })
  it('3.4 Window Tax: pay per window icon on each luxury and each family member on a prize; unpayable items go back', () => {
    const lux = ents(newGame({ scenario: '1710', players: 4, seed: 5 }), 'luxury')
    let s = parl(['law_royal_protection'], (st) => {
      st.parliament.dial = 2
      st.enterprises[lux[0]!]!.owner = 1
      st.prizes[2]![0] = 1 // prize 3 has two windows
      st.players[1]!.cash = 2 // luxury tax £1, then windows: luxury 1 + prize 2 = 3 > 1 left
      st.players[0]!.cash = 40
    })
    s = toVote(s, 'ccw') // social: ccw from 2 -> 0 tax+window
    expect(s.parliament.dial).toBe(0)
    s = finish(vote(s, 0, 'for', 20))
    expect(s.pending!.kind).toBe('parl_window_return')
    expect(s.pending!.player).toBe(1)
  })
  it('3.5 Bonus: each player takes £1 per target owned', () => {
    const w = ents(newGame({ scenario: '1710', players: 4, seed: 5 }), 'workshop')
    const s = run1('law_inclosure_acts', 0, 'cw', (st) => { // bonus: cw -> 2 bonus manufacturing
      st.enterprises[w[0]!]!.owner = 1
      st.enterprises[w[1]!]!.owner = 1
    })
    expect(s.parliament.dial).toBe(2)
    expect(s.players[1]!.cash).toBe(12)
  })
  it('3.6 Power: target marker swaps with the next higher; if already highest, PM swaps any two other markers', () => {
    let s: GameState
    s = run1('law_trade_regulations', 2, 'cw', (st) => { st.power.tokens = ['social', 'company_share', 'shipping', 'manufacturing'] }) // 3 power shipping
    expect(s.power.tokens).toEqual(['social', 'shipping', 'company_share', 'manufacturing'])
    let t = parl(['law_zamindar_taxes'], (st) => { st.parliament.dial = 13; st.power.tokens = ['company_share', 'social', 'shipping', 'manufacturing'] })
    t = toVote(t, 'cw') // first company-share space cw from 13 is 1 (power)
    expect(t.parliament.dial).toBe(1)
    t.players[0]!.cash = 40
    t = finish(vote(t, 0, 'for', 20))
    expect(t.pending!.kind).toBe('parl_power_swap')
    t = step(t, { type: 'parl_power_swap', player: 0, a: 2, b: 3 })
    expect(t.power.tokens).toEqual(['company_share', 'social', 'manufacturing', 'shipping'])
  })
})

describe('C4 voting (p35)', () => {
  const readyVote = (mutate: (s: GameState) => void = () => {}, law = 'law_calico_acts') => toVote(parl([law], mutate), 'cw')
  it('4.1 voting starts with the PM and proceeds clockwise; each £1 is one vote', () => {
    let s = readyVote((st) => (st.parliament.pm = 2))
    expect(s.pending!.player).toBe(2)
    s = vote(s, 2, 'for', 3)
    expect(s.pending!.player).toBe(3)
    s = vote(s, 3, 'none')
    expect(s.pending!.player).toBe(0)
    expect(s.parliament.current!.support).toBe(1 + 3)
    expect(s.players[2]!.cash).toBe(7)
  })
  it('4.2 after all have voted the PM chooses another round or stops; a round without votes resolves the vote', () => {
    let s = readyVote()
    s = vote(s, 0, 'for', 1)
    s = passRound(s)
    expect(s.pending!.kind).toBe('parl_continue')
    expect(s.pending!.player).toBe(0)
    s = step(s, { type: 'parl_continue', player: 0, again: true })
    expect(s.pending!.kind).toBe('parl_vote')
    expect(s.pending!.player).toBe(0)
    s = passRound(s)
    expect(done(s)).toBe(true) // no votes cast in the round: must resolve (no continue offered)
  })
  it('4.3 cards in the play area are worth their vote icons and are rotated (not reusable) until the vote resolves', () => {
    const base = newGame({ scenario: '1710', players: 4, seed: 5 })
    const w = ents(base, 'workshop')[0]!
    const y = ents(base, 'shipyard')[0]!
    let s = readyVote((st) => { st.enterprises[w]!.owner = 1; st.enterprises[y]!.owner = 1 })
    s = vote(s, 0, 'none')
    s = vote(s, 1, 'for', 0, [w, y])
    expect(s.parliament.current!.support).toBe(1 + 2 + 1)
    s = passRound(s)
    s = step(s, { type: 'parl_continue', player: 0, again: true })
    s = vote(s, 0, 'none')
    rejects(s, { type: 'parl_vote', player: 1, side: 'for', cash: 0, cards: [w] })
    expect(s.players[1]!.votedCards.sort()).toEqual([w, y].sort())
    s = finish(s)
    expect(s.players.every((p) => p.votedCards.length === 0)).toBe(true)
  })
  it('4.4 the Votes marker has no limit (beyond +/-10 track ends)', () => {
    let s = readyVote((st) => (st.players[0]!.cash = 40))
    s = vote(s, 0, 'for', 40)
    expect(s.parliament.current!.support).toBe(41)
    let t = readyVote((st) => (st.players[1]!.cash = 40), 'law_envoy_to_china')
    t = vote(t, 0, 'none')
    t = vote(t, 1, 'against', 40)
    expect(t.parliament.current!.support).toBe(-43)
  })
  it('4.5 voting against: once against, never for again; a for-voter may join the opposition later', () => {
    let s = readyVote()
    s = vote(s, 0, 'none')
    s = vote(s, 1, 'for', 1)
    s = vote(s, 2, 'against', 1)
    s = vote(s, 3, 'none')
    s = step(s, { type: 'parl_continue', player: 0, again: true })
    s = vote(s, 0, 'none')
    s = vote(s, 1, 'against', 2) // changed his mind
    rejects(s, { type: 'parl_vote', player: 2, side: 'for', cash: 1, cards: [] })
    s = vote(s, 2, 'against', 1)
    expect(s.parliament.current!.support).toBe(1 + 1 - 1 - 2 - 1)
    expect(s.parliament.oppositionLeader).toBe(1)
  })
  it('4.6 Opposition Leader is the player with most votes against; a tie leaves the previous holder', () => {
    let s = readyVote()
    s = vote(s, 0, 'none')
    s = vote(s, 1, 'against', 2)
    expect(s.parliament.oppositionLeader).toBe(1)
    s = vote(s, 2, 'against', 2)
    expect(s.parliament.oppositionLeader).toBe(1)
    s = vote(s, 3, 'against', 3)
    expect(s.parliament.oppositionLeader).toBe(3)
  })
  it('4.7 the votes against are cumulative over rounds', () => {
    let s = readyVote()
    s = vote(s, 0, 'none')
    s = vote(s, 1, 'against', 2)
    s = vote(s, 2, 'against', 3)
    s = vote(s, 3, 'none')
    s = step(s, { type: 'parl_continue', player: 0, again: true })
    s = vote(s, 0, 'none')
    s = vote(s, 1, 'against', 2)
    expect(s.parliament.oppositionLeader).toBe(1) // 4 > 3
  })
  it('4.8 coalition: votes on behalf of an opposition player with consent count towards that player', () => {
    let s = readyVote()
    s = vote(s, 0, 'none')
    s = vote(s, 1, 'against', 1)
    s = vote(s, 2, 'against', 5, [], { onBehalf: 3 })
    expect(s.pending!.kind).toBe('parl_coalition')
    expect(s.pending!.player).toBe(3)
    s = step(s, { type: 'parl_coalition', player: 3, consent: true })
    expect(s.players[2]!.cash).toBe(5) // the voter's resources
    expect(s.parliament.oppositionLeader).toBe(3)
    expect(s.parliament.current!.support).toBe(1 - 1 - 5)
  })
  it('4.9 PM\'s honor: cannot vote against, nor be the beneficiary of a coalition vote', () => {
    const s = readyVote()
    rejects(s, { type: 'parl_vote', player: 0, side: 'against', cash: 1, cards: [] })
    let t = vote(s, 0, 'none')
    rejects(t, { type: 'parl_vote', player: 1, side: 'against', cash: 1, cards: [], onBehalf: 0 })
  })
  it('4.10 PM\'s enterprises vote against only through a "Vote with my enterprises" promise', () => {
    const base = newGame({ scenario: '1710', players: 4, seed: 5 })
    const w = ents(base, 'workshop')[0]!
    let s = readyVote((st) => {
      st.enterprises[w]!.owner = 0
      st.promises.push({ id: 'pr_t', kind: 'vote_with_enterprises', holder: 1, guarantor: 0 } as any)
    })
    s = vote(s, 0, 'none')
    expect((s.pending!.data.cards as any[]).map((c) => c.id)).toContain(w)
    s = vote(s, 1, 'against', 0, [w])
    expect(s.parliament.current!.support).toBe(1 - 2)
  })
  it('4.11 Tax Collectors-free: Labour Newspaper/Social Magazine conditional votes follow the policy target', () => {
    let s = readyVote((st) => { st.enterprises['ent_labour_newspaper']!.owner = 1; st.enterprises['ent_social_magazine']!.owner = 1 }) // calico: dial 2 cw -> 7? target mfg
    expect(DIAL[s.parliament.dial]!.target).toBe('manufacturing')
    s = vote(s, 0, 'none')
    expect((s.pending!.data.cards as any[]).map((c) => [c.id, c.votes])).toEqual([['ent_labour_newspaper', 4]])
  })
})

describe('C5 resolving the vote (p36)', () => {
  it('5.1 support 0 passes, -1 fails', () => {
    let s = toVote(parl(['law_board_of_control'])) // support 0
    s = finish(s)
    expect(s.company.passedLaws).toContain('law_board_of_control')
    let t = toVote(parl(['law_board_of_control']))
    t = vote(t, 0, 'none')
    t = vote(t, 1, 'against', 1)
    t = finish(t)
    expect(t.company.passedLaws).not.toContain('law_board_of_control')
  })
  it('5.2 failure: law discarded, Opposition Leader becomes PM, moves the policy to an ADJACENT space and it resolves', () => {
    let s = toVote(parl(['law_inclosure_acts']), 'cw') // BONUS -4; dial 2 -> cw 6? first bonus cw from 2 is 6
    const idx = s.parliament.dial
    s = vote(s, 0, 'none')
    s = vote(s, 1, 'against', 1)
    s = vote(s, 2, 'none')
    s = vote(s, 3, 'none')
    s = step(s, { type: 'parl_continue', player: 0, again: false })
    expect(s.parliament.pm).toBe(1)
    expect(s.pending!.kind).toBe('parl_fail_policy')
    expect(s.pending!.player).toBe(1)
    expect(s.pending!.data).toMatchObject({ cw: (idx + 1) % 14, ccw: (idx + 13) % 14 })
    expect(s.parliament.oppositionLeader).toBeNull() // marker returned to the supply
    s = step(s, { type: 'parl_fail_policy', player: 1, dir: 'ccw', window: false })
    expect(s.parliament.dial).toBe((idx + 13) % 14)
    expect(s.parliament.lawDiscard).toContain('law_inclosure_acts')
    expect(s.players[0]!.lawTokens).toBe(0)
    expect(done(s)).toBe(true)
  })
  it('5.3 passing: law placed with passed laws, PM takes a passed-law token, policy then immediate effects', () => {
    let s = toVote(parl(['law_debt_restructure']), 'cw')
    s.company.debt = 4
    s.players[0]!.cash = 100
    s = vote(s, 0, 'for', 10)
    s = finish(s)
    expect(s.company.passedLaws).toContain('law_debt_restructure')
    expect(s.players[0]!.lawTokens).toBe(1)
    expect(s.company.debt).toBe(0)
    expect(done(s)).toBe(true)
  })
  it('5.4 failed dilemma: If-Failed effect resolves (Impeachment: Standing falls one space)', () => {
    let s = parl(['law_public_demands_impeachment'])
    if (s.pending!.kind === 'parl_impeach_pick') s = step(s, { type: 'parl_impeach_pick', player: 0, office: (s.pending!.data.offices as string[])[0] })
    s = toVote(s)
    const st0 = s.company.standing
    s = vote(s, 0, 'none')
    s = vote(s, 1, 'against', 2)
    s = finish(s)
    expect(s.company.standing).toBe(st0 - 1)
  })
  it('5.5 policy of a passed law is resolved before the law\'s effect (Relief Demanded enacts twice)', () => {
    const base = newGame({ scenario: '1710', players: 4, seed: 5 })
    const w = ents(base, 'workshop')
    let s = parl(['law_relief_demanded_for_indian_famine'], (st) => { st.enterprises[w[0]!]!.owner = 1; st.parliament.dial = 5 })
    s = toVote(s, 'cw') // TAX: 5 cw -> 7 tax manufacturing
    s = finish(vote(s, 0, 'for', 1))
    expect(s.players[1]!.cash).toBe(8)
  })
  it('5.6 Legislated Company Failure: Standing 1 + failing Impeachment sets companyFailed after finishing', () => {
    let s = parl(['law_public_demands_impeachment'], (st) => { st.company.standing = 1 })
    if (s.pending!.kind === 'parl_impeach_pick') s = step(s, { type: 'parl_impeach_pick', player: 0, office: (s.pending!.data.offices as string[])[0] })
    s = toVote(s)
    s = vote(s, 0, 'none'); s = vote(s, 1, 'against', 2)
    s = finish(s)
    expect(s.companyFailed).toBe(true)
  })
})

describe('C6 the Vote to Deregulate (p36)', () => {
  function special(mutate: (s: GameState) => void, scenario: '1758' | 'long_1710' | '1710' | '1813' = '1758'): GameState {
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
  it('6.1 Standing track: lined spaces F+1..+3 (star on the first), S at £10; Debt lined 5-8 with star on 8', () => {
    expect(STANDING).toMatchObject({ lined: [1, 2, 3], star: 1, special: 4 })
    expect(STANDING.expectations[STANDING.special]).toBe(10)
    expect(DEBT).toMatchObject({ lined: [5, 6, 7, 8], star: 8 })
  })
  it('6.2 only in 1758 and long 1710; never in 1710 or 1813', () => {
    for (const sc of ['1710', '1813'] as const) {
      const s = special((st) => { st.company.standing = 1; st.company.debt = 8 }, sc)
      expect(s.pending?.kind).not.toBe('parl_special_call')
      expect(s.pending?.kind).not.toBe('parl_vote')
    }
    for (const sc of ['1758', 'long_1710'] as const) expect(special((st) => (st.company.debt = 5), sc).pending!.kind).toBe('parl_special_call')
  })
  it('6.3 lined space: PM may initiate (or decline); no lined space: nothing', () => {
    const s = special((st) => { st.company.standing = 5; st.company.debt = 5 })
    expect(s.pending!.kind).toBe('parl_special_call')
    expect(s.pending!.player).toBe(0)
    expect(step(s, { type: 'parl_special_call', player: 0, call: false }).pending?.kind).not.toBe('parl_vote')
    expect(special((st) => { st.company.standing = 5; st.company.debt = 4 }).pending?.kind).not.toBe('parl_special_call')
  })
  it('6.4 a star space forces the session (Standing star or Debt star)', () => {
    expect(special((st) => { st.company.standing = 1; st.company.debt = 0 }).pending!.kind).toBe('parl_vote')
    expect(special((st) => { st.company.standing = 5; st.company.debt = 8 }).pending!.kind).toBe('parl_vote')
  })
  it('6.5 initial support +2 with one lined marker, +6 with both (card)', () => {
    expect(special((st) => { st.company.standing = 5; st.company.debt = 8 }).parliament.current!.support).toBe(2)
    expect(special((st) => { st.company.standing = 2; st.company.debt = 8 }).parliament.current!.support).toBe(6)
  })
  it('6.6 passing: Debt lowered by half (rounding down), Standing to S, PM gets a passed law token', () => {
    let s = special((st) => { st.company.standing = 2; st.company.debt = 7 })
    s = step(s, { type: 'parl_special_call', player: 0, call: true })
    s = finish(s)
    expect(s.company.debt).toBe(4)
    expect(s.company.standing).toBe(STANDING.special)
    expect(s.company.deregulated).toBe(true)
    expect(s.players[0]!.lawTokens).toBe(1)
    expect(done(s)).toBe(true)
  })
  it('6.7 failing: share value advances (max 3), PM remains, law not discarded, no policy; PM may vote against', () => {
    let s = special((st) => { st.company.standing = 5; st.company.debt = 8; st.parliament.lawDiscard = []; st.players[1]!.cash = 9 })
    expect(s.parliament.dial).toBe(special(() => {}).parliament.dial)
    s = vote(s, 0, 'against', 5)
    s = vote(s, 1, 'against', 5)
    s = finish(s)
    expect(s.parliament.pm).toBe(0)
    expect(s.company.shareValue).toBe(2)
    expect(s.parliament.lawDiscard).not.toContain('law_deregulation')
    expect(s.company.deregulated).toBe(false)
    const m = special((st) => { st.company.standing = 5; st.company.debt = 8; st.company.shareValue = 3 })
    expect(finish(vote(m, 0, 'against', 5)).company.shareValue).toBe(3)
  })
})

describe('C7 votes under laws in effect and Old Ideas (p35 + cards)', () => {
  it('7.1 Masses Demand Franchise in effect: votes cost £2 each and Rotten Boroughs are worth one vote', () => {
    let s = toVote(parl(['law_board_of_control'], (st) => { st.company.passedLaws = ['law_masses_demand_franchise']; st.enterprises['ent_rotten_borough_1']!.owner = 1 }))
    s = vote(s, 0, 'for', 4)
    expect(s.parliament.current!.support).toBe(2)
    rejects(s, { type: 'parl_vote', player: 1, side: 'for', cash: 3, cards: [] })
    s = vote(s, 1, 'for', 0, ['ent_rotten_borough_1'])
    expect(s.parliament.current!.support).toBe(3)
  })
  it('7.2 Old Ideas Made New!: the revived law\'s own support and policy icon are used', () => {
    let s = parl(['law_old_ideas_made_new'], (st) => { st.parliament.lawDiscard = ['law_envoy_to_china'] })
    expect(s.pending!.kind).toBe('parl_old_ideas')
    s = step(s, { type: 'parl_old_ideas', player: 0, law: 'law_envoy_to_china' })
    expect(s.pending!.kind).toBe('parl_policy')
    s = step(s, { type: 'parl_policy', player: 0, dir: 'cw' })
    expect(s.parliament.current!.support).toBe(-3)
    expect(DIAL[s.parliament.dial]!.target).toBe('shipping')
  })
})
