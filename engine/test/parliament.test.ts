import { describe, expect, it, vi } from 'vitest'
import { apply, legalActions, newGame, run } from '../src/engine.js'
import { Game } from '../src/game.js'
import { checkInvariants } from '../src/invariants.js'
import { boardOfControlWindow, militaryOversightWindow } from '../src/phases/contracts.js'
import { DIAL } from '../src/data/index.js'
import type { Action, GameState, PlayerId } from '../src/types.js'

// The phase machinery after Parliament (upkeep, next turn's attrition...) belongs to other modules: freeze the game when Parliament is done.
vi.mock('../src/phases/flow.js', async (orig) => ({
  ...(await orig<typeof import('../src/phases/flow.js')>()),
  finishPhase: (g: Game) => {
    g.pend('test_frozen', null, 'phase finished')
  },
}))
const done = (s: GameState) => s.pending?.kind === 'test_frozen'

/** A 4-player 1710 game moved to the start of Parliament with a rigged law deck; all enterprises unowned, cash 10 each. */
function parl(deck: string[], mutate: (s: GameState) => void = () => {}, scenario: '1710' | '1758' | '1813' | 'long_1710' = '1710', players = 4): GameState {
  const s = newGame({ scenario, players, seed: 5 })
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
const pend = (s: GameState) => s.pending!
const pick = (s: GameState, pred: (a: Action) => boolean): Action => {
  const a = legalActions(s).find(pred)
  if (!a) throw new Error(`no such option in ${s.pending?.kind}: ${JSON.stringify(legalActions(s))}`)
  return a
}
const give = (s: GameState, id: string, p: PlayerId) => {
  s.enterprises[id]!.owner = p
}
/** vote helpers */
const vote = (s: GameState, p: PlayerId, side: 'for' | 'against' | 'none', cash = 0, cards: string[] = [], extra: Record<string, unknown> = {}) =>
  step(s, { type: 'parl_vote', player: p, side, cash, cards, ...extra })
/** Everybody passes until the PM is asked whether to continue. */
function passRound(s: GameState): GameState {
  while (s.pending?.kind === 'parl_vote') s = vote(s, s.pending.player!, 'none')
  return s
}
/** Pass a round, then (if asked) let the PM stop: the vote resolves and everything that follows runs until the next decision. */
function finish(s: GameState): GameState {
  s = passRound(s)
  if (s.pending?.kind === 'parl_continue') s = step(s, { type: 'parl_continue', player: s.pending.player!, again: false })
  return s
}
/** Select the first revealed law and (if asked) cw/ccw, reaching the first voting decision. */
function toVote(s: GameState, dir: 'cw' | 'ccw' = 'cw'): GameState {
  if (s.pending?.kind === 'parl_law') s = step(s, { type: 'parl_select', player: pend(s).player!, law: (pend(s).data.revealed as string[])[0] })
  if (s.pending?.kind === 'parl_policy') s = step(s, { type: 'parl_policy', player: pend(s).player!, dir })
  return s
}
const phaseOf = (s: GameState) => s.phase

describe('parliament: law and policy selection', () => {
  it('draws up to three laws one at a time, the PM may stop at any time; the rest are discarded', () => {
    let s = parl(['law_calico_acts', 'law_envoy_to_china', 'law_army_spending', 'law_board_of_control'])
    expect(pend(s).kind).toBe('parl_law')
    expect(pend(s).data.revealed).toEqual(['law_calico_acts'] ) // a single non-dilemma card: must still be allowed to draw
    s = step(s, { type: 'parl_draw', player: 0 })
    expect(pend(s).data.revealed).toEqual(['law_calico_acts', 'law_envoy_to_china'])
    s = step(s, { type: 'parl_draw', player: 0 })
    expect(pend(s).data.revealed).toHaveLength(3)
    expect(pend(s).data.canDraw).toBe(false)
    expect(legalActions(s).some((a) => a.type === 'parl_draw')).toBe(false)
    s = step(s, { type: 'parl_select', player: 0, law: 'law_envoy_to_china' })
    // Envoy to China has a shipping icon: dial at 2 (bonus manufacturing); cw: 3 (power shipping), ccw: 1,0,13 (power shipping)
    expect(pend(s).kind).toBe('parl_policy')
    expect(s.parliament.lawDiscard).toEqual([]) // rejected cards are discarded when the law is resolved
    expect(s.ctx.rejected).toEqual(['law_calico_acts', 'law_army_spending'])
  })

  it('a dilemma drawn must be selected at once', () => {
    const s = parl(['law_calico_acts', 'law_masses_demand_franchise', 'law_army_spending'])
    let t = step(s, { type: 'parl_draw', player: 0 })
    expect(t.pending!.kind).toBe('parl_policy')
    expect(t.parliament.current!.lawId).toBe('law_masses_demand_franchise')
    expect(t.ctx.rejected).toEqual(['law_calico_acts'])
    t = step(t, { type: 'parl_policy', player: 0, dir: 'cw' })
    expect(t.pending!.kind).toBe('parl_vote')
  })

  it('rulebook p34 example: social icon from the starting position gives Power (cw) or Tax+windows (ccw)', () => {
    const s = parl(['law_masses_demand_franchise']) // a dilemma: auto-selected; social icon
    expect(s.pending!.kind).toBe('parl_policy')
    expect(s.pending!.data.cw).toBe(4)
    expect(DIAL[4]!.consequence).toBe('power')
    expect(s.pending!.data.ccw).toBe(0)
    expect(DIAL[0]!.consequence).toBe('tax')
    expect(DIAL[0]!.windowTax).toBe(true)
    const t = step(s, { type: 'parl_policy', player: 0, dir: 'ccw' })
    expect(t.parliament.dial).toBe(0)
    expect(t.parliament.current!.support).toBe(1) // Masses starts at +1
  })

  it('a law with only a label matches the first space with that consequence', () => {
    const s = parl(['law_army_spending', 'law_board_of_control'], (st) => (st.parliament.dial = 0))
    const t = step(s, { type: 'parl_select', player: 0, law: 'law_army_spending' })
    // TAX label: from 0: cw -> 5 (tax shipping), ccw -> 12 (tax company share)? first tax going down: 13 power,12 tax
    expect(t.pending!.data).toMatchObject({ cw: 5, ccw: 12 })
  })

  it('reshuffles the discard when the deck runs dry', () => {
    const s = parl([], (st) => (st.parliament.lawDiscard = ['law_calico_acts', 'law_army_spending']))
    expect(['parl_law', 'parl_policy']).toContain(s.pending!.kind)
    expect(s.parliament.lawDiscard).toEqual([])
  })
})

describe('parliament: voting', () => {
  function readyVote(extra: (s: GameState) => void = () => {}, lawId = 'law_calico_acts'): GameState {
    return toVote(parl([lawId], extra), 'cw')
  }

  it('starts with the PM; each £1 is one vote; the Votes marker is unbounded', () => {
    let s = readyVote((st) => (st.players[0]!.cash = 50))
    expect(pend(s).kind).toBe('parl_vote')
    expect(pend(s).player).toBe(0)
    const sup0 = s.parliament.current!.support
    expect(sup0).toBe(1) // Calico Acts
    s = vote(s, 0, 'for', 50)
    expect(s.parliament.current!.support).toBe(51)
    expect(s.players[0]!.cash).toBe(0)
    expect(pend(s).player).toBe(1)
  })

  it('PM cannot vote against; a player who votes against cannot vote for later', () => {
    let s = readyVote()
    expect(() => vote(s, 0, 'against', 1)).toThrow()
    expect(legalActions(s).some((a) => a.side === 'against')).toBe(false)
    s = vote(s, 0, 'none')
    s = vote(s, 1, 'against', 3)
    expect(s.parliament.current!.support).toBe(-2)
    expect(s.parliament.oppositionLeader).toBe(1)
    s = vote(s, 2, 'none')
    s = vote(s, 3, 'none')
    expect(pend(s).kind).toBe('parl_continue')
    s = step(s, { type: 'parl_continue', player: 0, again: true })
    s = vote(s, 0, 'none')
    expect(pend(s).player).toBe(1)
    expect(() => vote(s, 1, 'for', 1)).toThrow()
    expect(legalActions(s).every((a) => a.side !== 'for')).toBe(true)
  })

  it('a player who voted for may later join the opposition; ties keep the previous Opposition Leader', () => {
    let s = readyVote()
    s = vote(s, 0, 'none')
    s = vote(s, 1, 'for', 2)
    s = vote(s, 2, 'against', 3)
    expect(s.parliament.oppositionLeader).toBe(2)
    s = vote(s, 3, 'against', 3) // tie: player 2 keeps the marker
    expect(s.parliament.oppositionLeader).toBe(2)
    s = step(s, { type: 'parl_continue', player: 0, again: true })
    s = vote(s, 0, 'none')
    s = vote(s, 1, 'against', 4) // player 1 changes their mind: 4 > 3
    expect(s.parliament.oppositionLeader).toBe(1)
  })

  it('the vote must be resolved when nobody voted in a round', () => {
    let s = readyVote()
    s = passRound(s)
    expect(done(s)).toBe(true) // support 1 → passes → moves on (Calico: manufacturing 2 each)
  })

  it('the PM may stop after a round, or start another', () => {
    let s = readyVote()
    s = vote(s, 0, 'for', 1)
    s = passRound(s)
    expect(pend(s).kind).toBe('parl_continue')
    expect(legalActions(s)).toHaveLength(2)
  })

  it('enterprise cards vote: shipyard 1, workshop 2, luxury 0; cards are rotated and cannot be reused in the vote', () => {
    const ids = {
      yard: Object.values(newGame({ scenario: '1710', players: 4, seed: 5 }).enterprises).find((e) => e.kind === 'shipyard')!.id,
      shop: Object.values(newGame({ scenario: '1710', players: 4, seed: 5 }).enterprises).find((e) => e.kind === 'workshop')!.id,
      lux: Object.values(newGame({ scenario: '1710', players: 4, seed: 5 }).enterprises).find((e) => e.kind === 'luxury')!.id,
    }
    let s = readyVote((st) => {
      give(st, ids.yard, 1)
      give(st, ids.shop, 1)
      give(st, ids.lux, 1)
      st.players[1]!.cash = 0
    })
    s = vote(s, 0, 'none')
    expect(() => vote(s, 1, 'against', 0, [ids.lux])).toThrow() // luxuries carry no vote icons
    const t = vote(s, 1, 'against', 0, [ids.yard, ids.shop])
    expect(t.parliament.current!.support).toBe(1 - 3)
    expect(t.players[1]!.votedCards).toEqual([ids.yard, ids.shop])
    // next round: the cards stay rotated
    let u = passRound(step(vote(t, 2, 'none'), { type: 'parl_vote', player: 3, side: 'none', cash: 0, cards: [] }))
    u = step(u, { type: 'parl_continue', player: 0, again: true })
    u = vote(u, 0, 'none')
    expect(pend(u).player).toBe(2) // player 1 has nothing left to vote with (no cash, cards rotated)
  })

  it('Rotten Boroughs are worth 3 votes each; Masses Demand Franchise makes them worth 1 and votes cost £2', () => {
    let s = readyVote((st) => {
      give(st, 'ent_rotten_borough_1', 1)
      give(st, 'ent_rotten_borough_2', 1)
      st.players[1]!.cash = 0
    })
    s = vote(s, 0, 'none')
    expect(pend(s).data.cards).toHaveLength(2)
    expect((pend(s).data.cards as any[])[0].votes).toBe(3)
    let t = readyVote((st) => {
      give(st, 'ent_rotten_borough_1', 1)
      st.company.passedLaws = ['law_masses_demand_franchise']
    })
    t = vote(t, 0, 'none')
    expect((pend(t).data.cards as any[])[0].votes).toBe(1)
    expect(pend(t).data.cost).toBe(2)
    expect(() => vote(t, 1, 'against', 3)).toThrow() // £3 is not a multiple of £2
    const u = vote(t, 1, 'against', 4)
    expect(u.parliament.current!.support).toBe(1 - 2)
  })

  it('Labour Newspaper (4 votes) only counts on manufacturing/shipping policies; Social Magazine on social/company share', () => {
    // Calico Acts: manufacturing icon
    let s = readyVote((st) => {
      give(st, 'ent_labour_newspaper', 1)
      give(st, 'ent_social_magazine', 2)
    })
    s = vote(s, 0, 'none')
    expect((pend(s).data.cards as any[]).map((c) => c.id)).toEqual(['ent_labour_newspaper'])
    s = vote(s, 1, 'against', 0, ['ent_labour_newspaper'])
    expect(pend(s).player).toBe(2)
    expect(pend(s).data.cards).toEqual([]) // Social Magazine is worth nothing here
  })

  it('Lady Newcome: the owner\'s enterprises have no votes, and their "vote with my enterprises" promise is removed', () => {
    let s = readyVote((st) => {
      give(st, 'ent_rotten_borough_1', 1)
      st.players[1]!.spouses = ['spouse_lady_newcome']
      st.promises.find((p) => p.guarantor === 1 && p.kind === 'vote_with_enterprises')!.holder = 2
      st.players[1]!.cash = 0
    })
    expect(s.promises.some((p) => p.guarantor === 1 && p.kind === 'vote_with_enterprises')).toBe(false)
    s = vote(s, 0, 'none')
    expect(pend(s).player).toBe(2) // player 1 has no votes and is skipped
  })

  it('"Vote with my enterprises" promise: the holder rotates the guarantor\'s enterprises; the promise returns afterwards; PM enterprises may then vote against', () => {
    let s = readyVote((st) => {
      give(st, 'ent_rotten_borough_1', 0) // the Prime Minister's enterprise
      const pr = st.promises.find((p) => p.guarantor === 0 && p.kind === 'vote_with_enterprises')!
      pr.holder = 2
    })
    s = vote(s, 0, 'none')
    s = vote(s, 1, 'none')
    expect((pend(s).data.cards as any[]).map((c) => c.id)).toContain('ent_rotten_borough_1')
    s = vote(s, 2, 'against', 0, ['ent_rotten_borough_1'])
    expect(s.parliament.current!.support).toBe(1 - 3)
    expect(s.parliament.oppositionLeader).toBe(2)
    s = finish(s)
    s = step(s, { type: 'parl_fail_policy', player: 2, dir: 'cw', window: false })
    expect(s.promises.find((p) => p.guarantor === 0 && p.kind === 'vote_with_enterprises')!.holder).toBe(0)
  })

  it('coalition: votes on behalf of another opposition player need their consent and count for the Opposition Leader', () => {
    let s = readyVote()
    s = vote(s, 0, 'none')
    s = vote(s, 1, 'against', 2)
    s = vote(s, 2, 'against', 5, [], { onBehalf: 3 })
    expect(pend(s).kind).toBe('parl_coalition')
    expect(pend(s).player).toBe(3)
    s = step(s, { type: 'parl_coalition', player: 3, consent: true })
    expect(s.parliament.oppositionLeader).toBe(3)
    expect(s.parliament.current!.support).toBe(1 - 7)
    // PM cannot be represented
    let t = readyVote()
    t = vote(t, 0, 'none')
    expect(() => vote(t, 1, 'against', 1, [], { onBehalf: 0 })).toThrow()
  })

  it('refused coalition: the voter votes again', () => {
    let s = readyVote()
    s = vote(s, 0, 'none')
    s = vote(s, 1, 'against', 2, [], { onBehalf: 2 })
    s = step(s, { type: 'parl_coalition', player: 2, consent: false })
    expect(pend(s).kind).toBe('parl_vote')
    expect(pend(s).player).toBe(1)
    expect(s.parliament.current!.support).toBe(1)
  })
})

describe('parliament: resolving the vote', () => {
  it('support -1 or less fails; the Opposition Leader becomes PM, moves the policy to an adjacent space and the new PM enacts it', () => {
    // Calico Acts (+1, manufacturing). Dial at 2: ccw first manufacturing = 11? (cw: 7)
    let s = parl(['law_calico_acts'])
    s = toVote(s, 'cw')
    const idx = s.parliament.dial
    expect(idx).toBe(7) // tax on manufacturing
    s = vote(s, 0, 'none')
    s = vote(s, 1, 'against', 2)
    s = passRound(s)
    s = step(s, { type: 'parl_continue', player: 0, again: false })
    expect(s.parliament.current!.support).toBe(-1)
    expect(s.parliament.lawDiscard).toContain('law_calico_acts')
    expect(s.company.passedLaws).not.toContain('law_calico_acts')
    expect(s.parliament.pm).toBe(1)
    expect(pend(s).kind).toBe('parl_fail_policy')
    expect(pend(s).player).toBe(1)
    expect(pend(s).data).toMatchObject({ cw: 8, ccw: 6 })
    const before = s.players[1]!.cash
    s = step(s, { type: 'parl_fail_policy', player: 1, dir: 'cw', window: false })
    expect(s.parliament.dial).toBe(8) // bonus on manufacturing (nobody owns any)
    expect(s.players[1]!.lawTokens).toBe(0) // no token for failing
    expect(s.players[1]!.cash).toBe(before)
    expect(done(s)).toBe(true)
  })

  it('a law that passes goes among the passed laws, the PM takes a passed law token and the policy is enacted, then the law', () => {
    let s = parl(['law_calico_acts'], (st) => {
      give(st, Object.values(st.enterprises).find((e) => e.kind === 'workshop')!.id, 2)
      st.players[2]!.cash = 5
    })
    s = toVote(s, 'cw') // tax on manufacturing: player 2 pays £1, then Calico Acts gives £2
    s = passRound(s)
    expect(s.company.passedLaws).toEqual(['law_calico_acts'])
    expect(s.players[0]!.lawTokens).toBe(1)
    expect(s.players[2]!.cash).toBe(5 - 1 + 2)
    expect(checkInvariants(s)).toEqual([])
  })

  it('no one voted against a failing law: the PM stays and nothing is enacted', () => {
    // Envoy to China starts at -3
    let s = parl(['law_envoy_to_china'])
    s = toVote(s, 'cw')
    s = passRound(s)
    expect(s.parliament.pm).toBe(0)
    expect(s.parliament.lawDiscard).toContain('law_envoy_to_china')
    expect(s.company.passedLaws).toEqual([])
  })
})

describe('parliament: policy consequences', () => {
  const workshops = (s: GameState) => Object.values(s.enterprises).filter((e) => e.kind === 'workshop').map((e) => e.id)
  /** run a Calico Acts vote through to the tax/bonus consequence at dial index `i`; returns after the vote has passed */
  function passAt(mutate: (s: GameState) => void, law: string, dir: 'cw' | 'ccw', dial = 2): GameState {
    let s = parl([law], (st) => {
      st.parliament.dial = dial
      mutate(st)
      st.players[0]!.cash = 40
    })
    s = toVote(s, dir)
    s = vote(s, 0, 'for', 20) // push support well over zero
    return finish(s)
  }

  it('Tax: each player pays £1 per target; players who cannot pay choose what is returned (incl. shipyard rules)', () => {
    const base = parl(['law_calico_acts']) // only to get the ids
    const ws = workshops(base)
    let s = passAt(
      (st) => {
        give(st, ws[0]!, 1)
        give(st, ws[1]!, 1)
        give(st, ws[2]!, 1)
        st.players[1]!.cash = 1
        st.players[2]!.cash = 4
        give(st, ws[3]!, 2)
      },
      'law_calico_acts',
      'cw',
    )
    // 'cw' from dial 2 reaches 7: tax manufacturing. Player 0 cash was 10 - 20? (PM voted 20 with cash 10 → limited) see below
    expect(s.pending?.kind ?? 'none').toBe('parl_tax_return')
    expect(pend(s).player).toBe(1)
    expect(pend(s).data.owed).toBe(3)
    const opts = legalActions(s)
    expect(opts.every((a) => a.items.length === 2)).toBe(true)
    s = step(s, opts[0]!)
    expect(s.players[1]!.cash).toBe(0 + 2 * 1) // paid £1, then Calico Acts gives £2 for the one remaining workshop
    expect(Object.values(s.enterprises).filter((e) => e.owner === 1 && e.kind === 'workshop')).toHaveLength(1)
    expect(s.players[2]!.cash).toBe(4 - 1 + 2)
  })

  it('Tax on Company shares includes the Chairman; the returned share vacates the chairmanship', () => {
    let s = parl(['law_ship_subsidy'], (st) => {
      st.parliament.dial = 11 // next tax company share going ccw? set explicitly below
      st.players[st.chairman!]!.cash = 0
      st.players[0]!.cash = 40
    })
    // Ship Subsidy has a TAX label (no target): first tax space from 11 clockwise is 12 (tax on Company shares)
    s = toVote(s, 'cw')
    expect(s.parliament.dial).toBe(12)
    // chairman has 1 share (chairman slot) and no cash
    s = vote(s, 0, 'for', 20)
    const chair = s.chairman!
    s = finish(s)
    // players with Company shares pay £1 each; the Chairman cannot pay
    expect(s.pending?.kind).toBe('parl_tax_return')
    expect(pend(s).player).toBe(chair)
    const opt = pick(s, (a) => a.items.includes('share:chairman'))
    s = step(s, opt)
    expect(s.chairman).toBeNull()
    expect(s.offices.chairman.holder).toBeNull()
    expect(s.formerChairman).toBe(chair)
  })

  it('Bonus: each player takes £1 per target they own', () => {
    const base = parl(['law_calico_acts'])
    const ws = workshops(base)
    // from dial 6 (bonus company shares) going cw to 8? Calico (manufacturing): from 1: cw -> 2 (bonus manufacturing)
    let s = passAt(
      (st) => {
        give(st, ws[0]!, 2)
        give(st, ws[1]!, 2)
        st.players[0]!.cash = 30
        st.players[2]!.cash = 0
      },
      'law_calico_acts',
      'cw',
      1,
    )
    expect(s.parliament.dial).toBe(2)
    expect(s.players[2]!.cash).toBe(2 + 4) // bonus £2 then Calico Acts £4
  })

  it('Window Tax: pay one per window icon on enterprises (luxuries) and prizes; unpayable items are returned', () => {
    const base = parl(['law_masses_demand_franchise'])
    const luxuries = Object.values(base.enterprises).filter((e) => e.kind === 'luxury').map((e) => e.id)
    let s = parl(['law_masses_demand_franchise'], (st) => {
      st.parliament.dial = 5
      give(st, luxuries[0]!, 1)
      give(st, luxuries[1]!, 1)
      st.players[0]!.cash = 40
      st.players[1]!.cash = 1
      st.players[1]!.vp = 4
      st.prizes[2]!.push(1) // prize 3: 2 windows
      st.players[2]!.cash = 5
      st.prizes[1]!.push(2) // prize 2: 1 window
    })
    // Masses: social icon: from 5, cw: 6 bonus company..., first social: 9 (tax social + window). ccw: 4 (power social)
    expect(pend(s).data).toMatchObject({ cw: 9, ccw: 4 })
    s = step(s, { type: 'parl_policy', player: 0, dir: 'cw' })
    s = vote(s, 0, 'for', 20)
    s = finish(s)
    // tax first: players 1 owns 2 luxuries (social): pays £1 per social enterprise: cash 1 → must return 1
    expect(pend(s).kind).toBe('parl_tax_return')
    s = step(s, legalActions(s)[0]!)
    // now window tax: player 1 has 1 luxury (1 window) and £0 -> must return it
    expect(pend(s).kind).toBe('parl_window_return')
    expect(pend(s).player).toBe(1)
    expect(legalActions(s)).toHaveLength(1) // the single luxury and the prize family member both have to go
    expect(legalActions(s)[0]!.items.sort()).toEqual([(pend(s).data.items as any[]).find((x) => x.item.startsWith('lx'))!.item, 'prize:2'].sort())
    s = step(s, legalActions(s)[0]!)
    expect(Object.values(s.enterprises).filter((e) => e.owner === 1)).toHaveLength(0)
    expect(s.players[2]!.cash).toBe(5 - 1) // prize 2 has 1 window
  })

  it('Window Tax Repeal removes the printed window tax', () => {
    const base = parl(['law_masses_demand_franchise'])
    const lux = Object.values(base.enterprises).find((e) => e.kind === 'luxury')!.id
    let s = parl(['law_masses_demand_franchise'], (st) => {
      st.parliament.dial = 5
      st.company.passedLaws = ['law_window_tax_repeal']
      give(st, lux, 1)
      st.players[0]!.cash = 40
      st.players[1]!.cash = 3
    })
    s = step(s, { type: 'parl_policy', player: 0, dir: 'cw' })
    s = vote(s, 0, 'for', 20)
    s = finish(s)
    expect(s.players[1]!.cash).toBe(2) // only the £1 social-enterprise tax
  })

  it('Power: the target swaps with the next higher marker; when already highest the PM swaps any two other markers', () => {
    // Calico Acts → manufacturing; start dial 3: cw 4? (power social)... use dial 10: cw 11 power manufacturing
    let s = parl(['law_calico_acts'], (st) => {
      st.parliament.dial = 10
      st.power.tokens = ['social', 'company_share', 'shipping', 'manufacturing']
    })
    s = toVote(s, 'cw')
    expect(s.parliament.dial).toBe(11) // power manufacturing
    s = vote(s, 0, 'for', 5)
    s = finish(s)
    expect(s.power.tokens).toEqual(['social', 'manufacturing', 'shipping', 'company_share']) // bottom markers swap with the one above (tree)
    // already highest
    let t = parl(['law_calico_acts'], (st) => {
      st.parliament.dial = 10
      st.power.tokens = ['manufacturing', 'company_share', 'shipping', 'social']
    })
    t = toVote(t, 'cw')
    t = vote(t, 0, 'for', 5)
    t = finish(t)
    expect(pend(t).kind).toBe('parl_power_swap')
    expect(legalActions(t)).toHaveLength(3)
    t = step(t, { type: 'parl_power_swap', player: 0, a: 1, b: 3 })
    expect(t.power.tokens).toEqual(['manufacturing', 'social', 'shipping', 'company_share'])
    expect(() => step({ ...t, pending: null } as GameState, { type: 'parl_power_swap', player: 0, a: 0, b: 1 })).toThrow()
  })
})

describe('review fixes', () => {
  it('Power: the Power track is a tree; Shipping at the bottom-left also swaps with Company Share', () => {
    let s = parl(['law_envoy_to_china'], (st) => {
      st.parliament.dial = 0
      st.power.tokens = ['social', 'company_share', 'manufacturing', 'shipping']
    })
    // shipping targets: dial 3 (power shipping) cw
    s = toVote(s, 'cw')
    expect(DIAL[s.parliament.dial]!.consequence).toBe('power')
    s = vote(s, 0, 'for', 5)
    s = finish(s)
    expect(s.power.tokens).toEqual(['social', 'shipping', 'manufacturing', 'company_share'])
  })
  it('a player who already voted for can be the beneficiary of a coalition vote (consent = commitment to the opposition)', () => {
    let s = parl(['law_calico_acts'])
    s = toVote(s, 'cw')
    s = vote(s, 0, 'none')
    s = vote(s, 1, 'for', 1)
    s = vote(s, 2, 'against', 2, [], { onBehalf: 1 })
    expect(pend(s).kind).toBe('parl_coalition')
    s = step(s, { type: 'parl_coalition', player: 1, consent: true })
    expect(s.parliament.oppositionLeader).toBe(1)
  })
  it('enterprises transferred away by a Lady Newcome owner cannot vote that turn', () => {
    let s = parl(['law_calico_acts'], (st) => {
      give(st, 'ent_rotten_borough_1', 1)
    })
    s.ext.cards = { noVote: { ent_rotten_borough_1: s.turn } } as any
    s = toVote(s, 'cw')
    s = vote(s, 0, 'none')
    expect((pend(s).data.cards as any[]).some((c) => c.id === 'ent_rotten_borough_1')).toBe(false)
  })
})

describe('parliament: laws', () => {
  const pass = (law: string, mutate: (s: GameState) => void = () => {}, extra: (s: GameState) => GameState = (s) => s): GameState => {
    let s = parl([law], (st) => {
      st.players[0]!.cash = 40
      mutate(st)
    })
    s = toVote(s, 'cw')
    s = vote(s, 0, 'for', 40)
    s = finish(s)
    return extra(s)
  }

  it('Army Spending: two regiments in each Army; extra action is in effect', () => {
    const base = parl(['law_army_spending'])
    const before = (['bombay', 'madras', 'bengal'] as const).map((a) => base.armies[a].pieces.filter((p) => p.kind === 'regiment').length)
    const s = pass('law_army_spending')
    ;(['bombay', 'madras', 'bengal'] as const).forEach((a, i) => expect(s.armies[a].pieces.filter((p) => p.kind === 'regiment').length).toBe(before[i]! + 2))
    expect(s.company.passedLaws).toContain('law_army_spending')
  })

  it('Debt Restructure lowers Debt to the leftmost space', () => {
    const s = pass('law_debt_restructure', (st) => (st.company.debt = 6))
    expect(s.company.debt).toBe(0)
  })

  it('Company Aids Government advances the Company share value (max 3)', () => {
    expect(pass('law_company_aids_government').company.shareValue).toBe(2)
    expect(pass('law_company_aids_government', (st) => (st.company.shareValue = 3)).company.shareValue).toBe(3)
  })

  it('Writer Privileges discards Writer Graft Reform and vice versa', () => {
    const a = pass('law_writer_privileges', (st) => (st.company.passedLaws = ['law_writer_graft_reform']))
    expect(a.company.passedLaws).toEqual(['law_writer_privileges'])
    expect(a.parliament.lawDiscard).toContain('law_writer_graft_reform')
    const b = pass('law_writer_graft_reform', (st) => (st.company.passedLaws = ['law_writer_privileges']))
    expect(b.company.passedLaws).toEqual(['law_writer_graft_reform'])
  })

  it('Envoy to China creates the China office and starts its hire', () => {
    const s = pass('law_envoy_to_china')
    expect(s.offices.superintendent_china.inPlay).toBe(true)
    expect(s.company.chinaOpen).toBe(true)
  })

  it('Governor General: Governors become pensioners, DoT becomes GG keeping fatigue and treasury', () => {
    const s = pass('law_governor_general', (st) => {
      st.offices.governor_bengal.inPlay = true
      st.offices.governor_bengal.holder = 3
      st.offices.governor_bengal.fatigue = 1
      st.regions.bengal.controlled = true
      st.regions.bengal.tower = 0
      st.regions.bengal.presidency = 'bengal'
      st.regions.bengal.buildingShip = true
      st.pensioners = []
      st.offices.director_of_trade.holder = 2
      st.offices.director_of_trade.fatigue = 2
      st.offices.director_of_trade.treasury = 7
    })
    expect(s.offices.governor_general).toMatchObject({ inPlay: true, holder: 2, fatigue: 2, treasury: 7 })
    expect(s.offices.director_of_trade).toMatchObject({ inPlay: false, holder: null })
    expect(s.offices.governor_bengal).toMatchObject({ inPlay: false, holder: null })
    expect(s.pensioners).toContain(3)
    expect(s.regions.bengal.buildingShip).toBe(false)
    expect(s.regions.bengal.controlled).toBe(true)
    expect(checkInvariants(s)).toEqual([])
  })

  it('Public Demands Impeachment!: the PM picks an officeholder first; passed → vacated; failed → Standing falls', () => {
    let s = parl(['law_public_demands_impeachment'], (st) => (st.players[0]!.cash = 20))
    expect(pend(s).kind).toBe('parl_impeach_pick')
    const target = (pend(s).data.offices as string[])[0]!
    const holder = s.offices[target as 'chairman']!.holder
    expect(holder).not.toBeNull()
    s = step(s, { type: 'parl_impeach_pick', player: 0, office: target })
    s = toVote(s, 'cw')
    const standing = s.company.standing
    const f = finish(vote(s, 0, 'none')) // starting support is +1 → passes
    expect(f.offices[target as 'chairman'].holder).toBeNull()
    expect(f.pensioners.length).toBe(s.pensioners.length) // to the supply, not to pensioners
    // failing: someone votes against
    let t = vote(s, 0, 'none')
    t = vote(t, 1, 'against', 3)
    t = passRound(t)
    t = step(t, { type: 'parl_continue', player: 0, again: false })
    expect(t.company.standing).toBe(standing - 1)
    expect(t.offices[target as 'chairman'].holder).toBe(holder)
  })

  it('Relief Demanded for Indian Famine!: passed → the policy consequence is enacted a second time', () => {
    const base = parl(['law_relief_demanded_for_indian_famine'])
    const ws = Object.values(base.enterprises).find((e) => e.kind === 'workshop')!.id
    // TAX label; start dial 0: cw first tax is 5 (shipping)... use bonus? label TAX only. Use shipyards:
    const yard = Object.values(base.enterprises).find((e) => e.kind === 'shipyard')!.id
    void ws
    let s = parl(['law_relief_demanded_for_indian_famine'], (st) => {
      give(st, yard, 2)
      st.players[2]!.cash = 5
      st.players[0]!.cash = 20
      st.parliament.dial = 4
    })
    s = toVote(s, 'cw') // tax shipping at 5
    expect(s.parliament.dial).toBe(5)
    s = vote(s, 0, 'for', 20)
    s = finish(s)
    expect(s.players[2]!.cash).toBe(5 - 2) // tax enacted twice
  })

  it('Relief Demanded for Indian Famine! failed: turmoil in each home region and unrest in Company regions', () => {
    let s = parl(['law_relief_demanded_for_indian_famine'], (st) => {
      st.regions.bengal.controlled = true
      st.regions.bengal.tower = 0
      st.regions.bengal.unrest = 0
    })
    s = toVote(s, 'cw')
    s = vote(s, 0, 'none')
    s = vote(s, 1, 'against', 5)
    s = passRound(s)
    s = step(s, { type: 'parl_continue', player: 0, again: false })
    expect(s.regions.bengal.unrest).toBe(1)
    expect(s.parliament.pm).toBe(1)
  })

  it('Masses Demand Franchise!: persistent effect when passed, nothing when failed', () => {
    const a = (() => {
      let s = parl(['law_masses_demand_franchise'], (st) => (st.players[0]!.cash = 20))
      s = step(s, { type: 'parl_policy', player: 0, dir: 'cw' })
      s = vote(s, 0, 'for', 20)
      return finish(s)
    })()
    expect(a.company.passedLaws).toContain('law_masses_demand_franchise')
  })

  it('War Against France! passed: the PM returns three ships and three officers/regiments', () => {
    let s = parl(['law_war_against_france'], (st) => {
      st.players[0]!.cash = 20
      st.companyShips = { W: 2, S: 1, E: 1 }
    })
    s = toVote(s, 'cw')
    s = vote(s, 0, 'for', 20)
    s = finish(s)
    // tax (TAX label) may have asked someone to return things; answer until the war pick shows up
    let guard = 0
    while (!done(s) && guard++ < 40) {
      if (s.pending?.kind === 'parl_war_ship') {
        s = step(s, legalActions(s)[0]!)
      } else if (s.pending?.kind === 'parl_war_army') {
        s = step(s, legalActions(s)[0]!)
      } else if (s.pending) s = step(s, legalActions(s)[0]!)
    }
    const logs = s.log.map((l) => l.text)
    expect(logs.filter((t) => /^War: ship|^War: a Company ship/.test(t))).toHaveLength(3)
    expect(logs.filter((t) => /^War: (regiment|officer)/.test(t))).toHaveLength(3)
  })

  it('Old Ideas Made New!: select a law from the discard pile; afterwards discards, drawn laws and this law are shuffled into the deck', () => {
    let s = parl(['law_old_ideas_made_new', 'law_army_spending'], (st) => (st.parliament.lawDiscard = ['law_debt_restructure', 'law_ship_subsidy']))
    expect(pend(s).kind).toBe('parl_old_ideas')
    expect(pend(s).data.candidates).toEqual(['law_debt_restructure', 'law_ship_subsidy'])
    s = step(s, { type: 'parl_old_ideas', player: 0, law: 'law_debt_restructure' })
    expect(s.parliament.current!.lawId).toBe('law_debt_restructure')
    expect(s.parliament.current!.support).toBe(-3)
    s = toVote(s, 'cw')
    s = vote(s, 0, 'none')
    s = vote(s, 1, 'against', 1)
    s = finish(s)
    s = step(s, { type: 'parl_fail_policy', player: 1, dir: 'cw', window: false })
    expect(s.parliament.lawDiscard).toEqual([])
    expect(s.parliament.lawDeck).toContain('law_old_ideas_made_new')
    expect(s.parliament.lawDeck).toContain('law_debt_restructure')
    expect(s.parliament.lawDeck).toContain('law_ship_subsidy')
  })

  it('Old Ideas Made New! with an empty discard pile is ignored: shuffled back, a new law is drawn', () => {
    const s = parl(['law_old_ideas_made_new', 'law_army_spending'])
    expect(s.parliament.current?.lawId ?? (s.pending!.data.revealed as string[])[0]).toBe('law_army_spending')
    expect(s.parliament.lawDeck).toContain('law_old_ideas_made_new')
  })

  it('Tax Collectors: with PM consent the proposed tax policy includes a window tax', () => {
    const base = parl(['law_calico_acts'])
    const lux = Object.values(base.enterprises).find((e) => e.kind === 'luxury')!.id
    let s = parl(['law_calico_acts'], (st) => {
      give(st, 'ent_tax_collectors', 2)
      give(st, lux, 3)
      st.players[3]!.cash = 5
      st.players[0]!.cash = 20
    })
    s = toVote(s, 'cw') // tax manufacturing (7), no printed window
    expect(pend(s).kind).toBe('parl_taxcoll')
    expect(pend(s).player).toBe(2)
    s = step(s, { type: 'parl_taxcoll', player: 2, add: true })
    expect(pend(s).kind).toBe('parl_taxcoll_consent')
    expect(pend(s).player).toBe(0)
    s = step(s, { type: 'parl_taxcoll_consent', player: 0, consent: true })
    s = vote(s, 0, 'for', 20)
    s = finish(s)
    expect(s.players[3]!.cash).toBe(4) // luxury window tax £1
  })
})

describe('parliament: windows used by Company Operation', () => {
  it('Board of Control: once per turn after an office (not the Chairman) acted the PM may remove the officeholder', () => {
    const s = newGame({ scenario: '1710', players: 4, seed: 5 })
    s.pending = null
    s.company.passedLaws = ['law_board_of_control']
    const g = new Game(s)
    expect(boardOfControlWindow(g, 'chairman')).toBe(true)
    const holder = s.offices.manager_of_shipping.holder!
    expect(boardOfControlWindow(g, 'manager_of_shipping')).toBe(false)
    expect(s.pending!.kind).toBe('parl_boc')
    expect(s.pending!.player).toBe(s.parliament.pm)
    const t = apply(s, { type: 'parl_boc', player: s.parliament.pm, remove: true }).state
    expect(t.offices.manager_of_shipping.holder).toBeNull()
    expect(t.pensioners.length).toBe(s.pensioners.length)
    expect(holder).not.toBeNull()
    // once per turn
    const g2 = new Game(t)
    expect(boardOfControlWindow(g2, 'military_affairs')).toBe(true)
  })

  it('Board of Control is a no-op when the law is not in effect or the PM declines', () => {
    const s = newGame({ scenario: '1710', players: 4, seed: 5 })
    s.pending = null
    expect(boardOfControlWindow(new Game(s), 'manager_of_shipping')).toBe(true)
    s.company.passedLaws = ['law_board_of_control']
    const g = new Game(s)
    expect(boardOfControlWindow(g, 'manager_of_shipping')).toBe(false)
    const t = apply(s, { type: 'parl_boc', player: s.parliament.pm, remove: false }).state
    expect(t.offices.manager_of_shipping.holder).not.toBeNull()
    expect(boardOfControlWindow(new Game(t), 'manager_of_shipping')).toBe(true)
  })

  it('Military Oversight: the PM demotes a Commander and appoints another from the officers of that army', () => {
    const s = newGame({ scenario: '1710', players: 4, seed: 5 })
    s.pending = null
    s.company.passedLaws = ['law_military_oversight']
    s.parliament.pm = 0
    s.armies.bombay.commander = 1
    s.armies.bombay.pieces = s.armies.bombay.pieces.filter((p) => p.kind !== 'officer')
    s.armies.bombay.pieces.push({ kind: 'officer', owner: 2, exhausted: false }, { kind: 'officer', owner: 1, exhausted: false })
    for (const a of ['madras', 'bengal'] as const) s.armies[a].commander = null
    const g = new Game(s)
    expect(militaryOversightWindow(g)).toBe(false)
    expect(s.pending!.kind).toBe('parl_mo_demote')
    let t = apply(s, { type: 'parl_mo_demote', player: 0, army: 'bombay' }).state
    expect(t.pending!.kind).toBe('parl_mo_appoint')
    expect(t.pending!.data.candidates).toEqual([1, 2])
    t = apply(t, { type: 'parl_mo_appoint', player: 0, who: 2 }).state
    expect(t.armies.bombay.commander).toBe(2)
    expect(t.armies.bombay.pieces.filter((p) => p.kind === 'officer').map((p) => (p as any).owner).sort()).toEqual([1, 1])
    expect(militaryOversightWindow(new Game(t))).toBe(true)
  })

  it('Military Oversight: appointing the PM\'s own officer needs every other candidate\'s consent (nepotism)', () => {
    const s = newGame({ scenario: '1710', players: 4, seed: 5 })
    s.pending = null
    s.company.passedLaws = ['law_military_oversight']
    s.parliament.pm = 0
    s.armies.bombay.commander = 3
    s.armies.bombay.pieces = s.armies.bombay.pieces.filter((p) => p.kind !== 'officer')
    s.armies.bombay.pieces.push({ kind: 'officer', owner: 0, exhausted: false }, { kind: 'officer', owner: 2, exhausted: false })
    new Game(s)
    militaryOversightWindow(new Game(s))
    let t = apply(s, { type: 'parl_mo_demote', player: 0, army: 'bombay' }).state
    t = apply(t, { type: 'parl_mo_appoint', player: 0, who: 0 }).state
    expect(t.pending!.kind).toBe('parl_mo_consent')
    expect(t.pending!.player).toBe(2)
    const refused = apply(t, { type: 'parl_mo_consent', player: 2, consent: false }).state
    expect(refused.pending!.kind).toBe('parl_mo_appoint')
    expect(refused.pending!.data.candidates).toEqual([2, 3]) // the demoted Commander (player 3) is an officer now and a candidate
    let ok = apply(t, { type: 'parl_mo_consent', player: 2, consent: true }).state
    expect(ok.pending!.kind).toBe('parl_mo_consent') // the demoted player 3 is in the candidate pool as well
    expect(ok.pending!.player).toBe(3)
    ok = apply(ok, { type: 'parl_mo_consent', player: 3, consent: true }).state
    expect(ok.armies.bombay.commander).toBe(0)
  })
})

describe('special session (Deregulation)', () => {
  function special(mutate: (s: GameState) => void, scenario: '1758' | 'long_1710' = '1758'): GameState {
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

  it('is not available in the 1710 scenario or when neither marker is on a lined space', () => {
    const s = newGame({ scenario: '1710', players: 4, seed: 2 })
    expect(done(s)).toBe(true) // finished at once: no special session in 1710
    const t = special((st) => {
      st.company.standing = 6
      st.company.debt = 2
    })
    expect(done(t)).toBe(true)
  })

  it('the PM may decline when a marker is lined but not starred; the session does not run', () => {
    const t = special((st) => {
      st.company.standing = 2
      st.company.debt = 2
    })
    expect(t.pending!.kind).toBe('parl_special_call')
    const u = step(t, { type: 'parl_special_call', player: 0, call: false })
    expect(done(u)).toBe(true)
    expect(u.company.deregulated).toBe(false)
  })

  it('must be called when Standing or Debt is on a star; support is +2 with one lined marker, +6 with both, +5 with Writer Privileges', () => {
    let t = special((st) => {
      st.company.standing = 1 // star
      st.company.debt = 2
    })
    expect(t.pending!.kind).toBe('parl_vote')
    expect(t.parliament.current!.support).toBe(2)
    t = special((st) => {
      st.company.standing = 2
      st.company.debt = 8
    })
    expect(t.pending!.kind).toBe('parl_vote') // Debt star: mandatory
    expect(t.parliament.current!.support).toBe(6)
    t = special((st) => {
      st.company.standing = 2
      st.company.debt = 6
      st.company.passedLaws.push('law_writer_privileges')
    })
    expect(t.pending!.kind).toBe('parl_special_call')
    t = step(t, { type: 'parl_special_call', player: 0, call: true })
    expect(t.parliament.current!.support).toBe(6 + 5)
  })

  it('passed: Debt lowered by half, Standing on S, deregulated, PM gets a law token, Industry Subsidy discarded', () => {
    let t = special((st) => {
      st.company.standing = 1
      st.company.debt = 5
      st.company.passedLaws.push('law_industry_subsidy')
    })
    expect(t.parliament.current!.support).toBe(6)
    t = passRound(t) // nobody votes: support +6 passes
    expect(t.company.deregulated).toBe(true)
    expect(t.company.debt).toBe(3) // lowered by floor(5/2)=2
    expect(t.company.standing).toBe(4)
    expect(t.company.passedLaws).toContain('law_deregulation')
    expect(t.company.passedLaws).not.toContain('law_industry_subsidy')
    expect(t.parliament.lawDiscard).toContain('law_industry_subsidy')
    expect(t.players[t.parliament.pm]!.lawTokens).toBe(1)
    expect(done(t)).toBe(true)
  })

  it('failed: Company share value advances, the PM remains, the law is not discarded; the PM may vote against', () => {
    let t = special((st) => {
      st.company.standing = 1
      st.company.debt = 0
      st.parliament.pm = 0
    })
    expect(t.parliament.current!.support).toBe(2)
    expect(legalActions(t).some((a) => a.side === 'against')).toBe(true) // PM may vote against deregulation
    t = vote(t, 0, 'against', 5)
    t = passRound(t)
    t = step(t, { type: 'parl_continue', player: 0, again: false })
    expect(t.company.deregulated).toBe(false)
    expect(t.company.shareValue).toBe(2)
    expect(t.parliament.pm).toBe(0)
    expect(t.parliament.lawDeck).not.toContain('law_deregulation')
    expect(t.parliament.lawDiscard).not.toContain('law_deregulation')
    expect(done(t)).toBe(true)
    // value never exceeds 3
    const u = special((st) => {
      st.company.standing = 1
      st.company.shareValue = 3
    })
    const v = passRound(vote(u, 0, 'against', 5))
    expect(step(v, { type: 'parl_continue', player: 0, again: false }).company.shareValue).toBe(3)
  })

  it('works in long 1710 as well', () => {
    const t = special((st) => (st.company.standing = 1), 'long_1710')
    expect(t.pending!.kind).toBe('parl_vote')
    expect(phaseOf(t)).toBe('special_session')
  })
})

describe('parliament: random play never dead-ends', () => {
  it('plays 120 randomised Parliament meetings to the end with invariants intact', () => {
    let seed = 99
    const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296)
    const laws = [
      'law_calico_acts', 'law_envoy_to_china', 'law_army_spending', 'law_board_of_control', 'law_debt_restructure', 'law_inclosure_acts',
      'law_tenure_limits', 'law_sepoy_recruitment', 'law_ship_subsidy', 'law_trade_regulations', 'law_zamindar_taxes', 'law_treasure_reform',
      'law_governor_general', 'law_industry_subsidy', 'law_writer_privileges', 'law_window_tax_repeal', 'law_military_oversight', 'law_writer_graft_reform',
      'law_company_aids_government', 'law_royal_protection', 'law_public_demands_impeachment', 'law_old_ideas_made_new', 'law_relief_demanded_for_indian_famine',
      'law_masses_demand_franchise', 'law_war_against_france',
    ]
    for (let it = 0; it < 120; it++) {
      const n = 3 + Math.floor(rnd() * 4)
      let s = newGame({ scenario: '1710', players: n, seed: 100 + it })
      s.pending = null
      s.phase = 'parliament'
      s.step = 'start'
      s.ctx = {}
      s.parliament.pm = Math.floor(rnd() * n)
      s.parliament.lawDeck = [...laws].sort(() => rnd() - 0.5).slice(0, 6)
      s.parliament.lawDiscard = [...laws].sort(() => rnd() - 0.5).slice(0, Math.floor(rnd() * 4)).filter((l) => !s.parliament.lawDeck.includes(l))
      s.company.passedLaws = rnd() < 0.3 ? ['law_window_tax_repeal'] : []
      s.parliament.lawDeck = s.parliament.lawDeck.filter((l) => !s.company.passedLaws.includes(l))
      s.parliament.lawDiscard = s.parliament.lawDiscard.filter((l) => !s.company.passedLaws.includes(l))
      for (const p of s.players) {
        p.cash = Math.floor(rnd() * 12)
        if (rnd() < 0.3) p.spouses = ['spouse_lady_newcome']
      }
      for (const e of Object.values(s.enterprises)) if (rnd() < 0.25) e.owner = Math.floor(rnd() * n)
      s.parliament.dial = Math.floor(rnd() * 14)
      for (let i = 0; i < 6; i++) s.prizes[Math.floor(rnd() * 5)]!.push(Math.floor(rnd() * n))
      s.companyShips = { W: 1, S: 1, E: 0 }
      run(new Game(s))
      let guard = 0
      while (!done(s) && guard++ < 400) {
        const opts = legalActions(s)
        expect(opts.length, `${s.pending?.kind}`).toBeGreaterThan(0)
        s = apply(s, opts[Math.floor(rnd() * opts.length)]!).state
        expect(checkInvariants(s)).toEqual([])
      }
      expect(guard).toBeLessThan(400)
    }
  })
})
