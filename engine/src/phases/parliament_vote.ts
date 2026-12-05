// Voting (rules p35): shared by Parliament Meets and the special Deregulation session.
// Pending kinds: parl_vote, parl_coalition, parl_continue.
// Action  parl_vote {side:'for'|'against'|'none', cash, cards:[enterprise ids], onBehalf?: playerId}
import { PRESTIGE } from '../data/index.js'
import { Game, assert, illegal } from '../game.js'
import { pay } from '../mech/basic.js'
import { enterprisesOf } from '../mech/scoring.js'
import type { PendingHandler } from '../protocol.js'
import type { Action, PlayerId, PolicyTarget } from '../types.js'
import { treasuryVotes } from '../crown/late_hooks.js'
import { isCrownSeat } from '../crown/state.js'
import { enterpriseCannotVote } from './cards_votes.js'
import { type VoteCtx, act, inEffect, pctx, voteCtx } from './parliament_util.js'

/** £ per vote (Masses Demand Franchise! raises it to £2). */
export function voteCost(g: Game): number {
  return inEffect(g.s, 'law_masses_demand_franchise') ? 2 : 1
}

export function voteInit(g: Game, special: boolean, policyTarget: PolicyTarget | null): void {
  const s = g.s
  // Lady Newcome removes her "Vote with my enterprises" promise from the game, even if owned by another player.
  s.promises = s.promises.filter((pr) => !(pr.kind === 'vote_with_enterprises' && !s.players[pr.guarantor]!.isCrown && s.players[pr.guarantor]!.spouses.includes('spouse_lady_newcome')))
  for (const p of s.players) p.votedCards = []
  s.parliament.oppositionLeader = null
  // Crown Handbook p2 (Vote to Deregulate): the Crown always votes last
  const order0 = g.clockwise(s.parliament.pm)
  // Crown Handbook p14 (Parliament Meets): in a regular vote the Crown always votes first
  const order = s.crown ? (special ? [...order0.filter((p) => p !== s.crown!.seat), s.crown.seat] : [s.crown.seat, ...order0.filter((p) => p !== s.crown!.seat)]) : order0
  pctx(g).vote = {
    order,
    idx: 0,
    round: 1,
    roundVotes: 0,
    stage: 'turn',
    stance: {},
    against: {},
    used: [],
    promisesUsed: [],
    refused: [],
    special,
    policyTarget,
  } satisfies VoteCtx
}

/** Votes one enterprise card is worth right now. */
export function cardVotes(g: Game, id: string): number {
  const s = g.s
  const e = s.enterprises[id]
  if (!e || e.owner === null) return 0
  if ((!s.players[e.owner]!.isCrown && s.players[e.owner]!.spouses.includes('spouse_lady_newcome')) || enterpriseCannotVote(g, id)) return 0 // Lady Newcome, or transferred by her owner this turn
  const target = voteCtx(g).policyTarget
  if (e.kind === 'shipyard') return 1
  if (e.kind === 'workshop') return 2 // invested workshops keep their two vote cubes
  if (e.kind === 'luxury') return 0
  if (id.startsWith('ent_rotten_borough')) return inEffect(s, 'law_masses_demand_franchise') ? 1 : 3
  if (id === 'ent_labour_newspaper') return target === 'manufacturing' || target === 'shipping' ? 4 : 0
  if (id === 'ent_social_magazine') return target === 'social' || target === 'company_share' ? 4 : 0
  return PRESTIGE[id]?.votes ?? 0
}

/** Enterprise cards player p can still rotate to vote: their own, plus those of guarantors of "vote with my enterprises" promises they hold. */
export function eligibleCards(g: Game, p: PlayerId): { id: string; votes: number; owner: PlayerId }[] {
  const s = g.s
  const v = voteCtx(g)
  const owners = new Set<PlayerId>([p])
  for (const pr of s.promises) if (pr.kind === 'vote_with_enterprises' && pr.holder === p) owners.add(pr.guarantor)
  const out: { id: string; votes: number; owner: PlayerId }[] = []
  for (const o of [...owners].sort((a, b) => a - b)) {
    for (const e of enterprisesOf(s, o)) {
      if (v.used.includes(e.id)) continue
      const votes = cardVotes(g, e.id)
      if (votes > 0) out.push({ id: e.id, votes, owner: o })
    }
  }
  return out
}

/** Crown Handbook p14: extra votes the Crown receives for its treasury (once per vote). 0 for everybody else. */
export function crownBonusLeft(g: Game, p: PlayerId): number {
  if (!isCrownSeat(g.s, p) || voteCtx(g).special) return 0 // (the treasury votes are a Parliament Meets rule, not part of the special Deregulation session)
  if (voteCtx(g).crownBonusUsed) return 0
  return treasuryVotes(g.player(p).cash)
}

/** Sides a player may take right now. */
export function allowedSides(g: Game, p: PlayerId): ('for' | 'against')[] {
  const v = voteCtx(g)
  if (v.special) return v.stance[p] === 'against' ? ['against'] : ['for', 'against']
  if (p === g.s.parliament.pm && !isCrownSeat(g.s, p)) return ['for'] // the Prime Minister's honor (the Crown may vote against its own law, Handbook p15)
  return v.stance[p] === 'against' ? ['against'] : ['for', 'against']
}
function canVoteAtAll(g: Game, p: PlayerId): boolean {
  // the Crown votes with enterprises and treasury bonus votes; it spends cash only in the special Deregulation session
  if (isCrownSeat(g.s, p)) return eligibleCards(g, p).length > 0 || crownBonusLeft(g, p) > 0 || (voteCtx(g).special && g.player(p).cash >= voteCost(g))
  return g.player(p).cash >= voteCost(g) || eligibleCards(g, p).length > 0
}
/** Players p could cast votes on behalf of (they must be, or become, part of the Opposition). */
function coalitionTargets(g: Game, p: PlayerId): PlayerId[] {
  const v = voteCtx(g)
  const pm = g.s.parliament.pm
  return g.s.players
    .map((x) => x.id)
    .filter((q) => q !== p && !isCrownSeat(g.s, q) && (v.special || q !== pm) && !v.refused.includes(`${p}>${q}`))
}

function turnPrompt(g: Game, p: PlayerId): string {
  const c = g.s.parliament.current
  return `Player ${p}: vote on ${c?.lawId ?? 'the law'} (support ${c?.support ?? 0}); £${voteCost(g)} per vote`
}
function pendVote(g: Game, p: PlayerId): void {
  const v = voteCtx(g)
  g.pend('parl_vote', p, turnPrompt(g, p), {
    law: g.s.parliament.current?.lawId,
    support: g.s.parliament.current?.support,
    round: v.round,
    cost: voteCost(g),
    cash: g.player(p).cash,
    cards: eligibleCards(g, p),
    sides: allowedSides(g, p),
    oppositionLeader: g.s.parliament.oppositionLeader,
    coalitionTargets: coalitionTargets(g, p),
    ...(isCrownSeat(g.s, p) ? { bonus: crownBonusLeft(g, p) } : {}),
  })
}

/** Drive voting. Returns true when voting has stopped; may pend (returns false). */
export function voteAdvance(g: Game): boolean {
  const s = g.s
  const v = voteCtx(g)
  for (;;) {
    if (v.stage === 'done') return true
    if (v.stage === 'cont') {
      g.pend('parl_continue', s.parliament.pm, `Player ${s.parliament.pm} (Prime Minister): start another round of voting or resolve the vote?`, {
        support: s.parliament.current?.support,
      })
      return false
    }
    if (v.idx >= v.order.length) {
      if (v.roundVotes === 0) {
        g.log('No votes were cast in the round: the vote is resolved')
        v.stage = 'done'
        return true
      }
      v.stage = 'cont'
      continue
    }
    const p = v.order[v.idx]!
    if (!canVoteAtAll(g, p)) {
      v.idx++
      continue
    }
    pendVote(g, p)
    return false
  }
}

function updateLeader(g: Game, who: PlayerId): void {
  const v = voteCtx(g)
  const cur = g.s.parliament.oppositionLeader
  if (cur === who) return
  if (cur === null || (v.against[who] ?? 0) > (v.against[cur] ?? 0)) {
    g.s.parliament.oppositionLeader = who
    g.log(`Player ${who} is now the Opposition Leader (${v.against[who]} votes against)`)
  }
}

function cast(g: Game, p: PlayerId, side: 'for' | 'against', cash: number, cards: string[], onBehalf: PlayerId | null, bonus = 0): void {
  const s = g.s
  const v = voteCtx(g)
  const cur = s.parliament.current!
  const cost = voteCost(g)
  const elig = eligibleCards(g, p)
  let votes = cash / cost
  for (const id of cards) votes += elig.find((c) => c.id === id)!.votes
  if (bonus > 0) {
    votes += bonus
    v.crownBonusUsed = true
  }
  if (cash > 0) pay(g, p, cash)
  for (const id of cards) {
    v.used.push(id)
    const owner = s.enterprises[id]!.owner!
    s.players[owner]!.votedCards.push(id)
    if (owner !== p) {
      const pr = s.promises.find((x) => x.kind === 'vote_with_enterprises' && x.holder === p && x.guarantor === owner)
      if (pr && !v.promisesUsed.includes(pr.id)) v.promisesUsed.push(pr.id)
    }
  }
  v.roundVotes += votes
  if (side === 'for') {
    cur.support += votes
    v.stance[p] = v.stance[p] ?? 'for'
    g.log(`Player ${p} casts ${votes} vote(s) for (support ${cur.support})`, { p, votes })
  } else {
    cur.support -= votes
    v.stance[p] = 'against'
    const credit = onBehalf ?? p
    v.stance[credit] = 'against'
    v.against[credit] = (v.against[credit] ?? 0) + votes
    cur.votes[credit] = v.against[credit]!
    g.log(
      `Player ${p} casts ${votes} vote(s) against${onBehalf !== null ? ` on behalf of player ${onBehalf}` : ''} (support ${cur.support})`,
      { p, votes, onBehalf },
    )
    updateLeader(g, credit)
  }
}

/** Representative legal vote actions for player p. */
function voteOptions(g: Game, p: PlayerId): Action[] {
  const cost = voteCost(g)
  const cash = g.player(p).cash
  const maxK = Math.floor(cash / cost)
  const cards = eligibleCards(g, p)
  const out: Action[] = [act('parl_vote', p, { side: 'none', cash: 0, cards: [] })]
  const seen = new Set<string>()
  const add = (a: Action) => {
    const k = JSON.stringify(a)
    if (!seen.has(k)) {
      seen.add(k)
      out.push(a)
    }
  }
  const ks = new Set<number>()
  if (maxK >= 1) [1, 2, Math.ceil(maxK / 2), maxK].forEach((k) => k >= 1 && k <= maxK && ks.add(k))
  const bonus = crownBonusLeft(g, p)
  for (const side of allowedSides(g, p)) {
    if (bonus > 0) {
      // the Crown's treasury bonus votes, alone / with all its enterprise cards (and with cash, special session)
      add(act('parl_vote', p, { side, cash: 0, cards: [], bonus: true }))
      if (cards.length > 0) add(act('parl_vote', p, { side, cash: 0, cards: cards.map((c) => c.id), bonus: true }))
      if (maxK >= 1) add(act('parl_vote', p, { side, cash: maxK * cost, cards: cards.map((c) => c.id), bonus: true }))
    }
    for (const k of ks) add(act('parl_vote', p, { side, cash: k * cost, cards: [] }))
    for (const c of cards) add(act('parl_vote', p, { side, cash: 0, cards: [c.id] }))
    if (cards.length > 1) add(act('parl_vote', p, { side, cash: 0, cards: cards.map((c) => c.id) }))
    if (cards.length > 0 && maxK >= 1) add(act('parl_vote', p, { side, cash: maxK * cost, cards: cards.map((c) => c.id) }))
    if (side === 'against') {
      for (const q of coalitionTargets(g, p)) {
        if (maxK >= 1) add(act('parl_vote', p, { side, cash: maxK * cost, cards: cards.map((c) => c.id), onBehalf: q }))
        else if (cards.length > 0) add(act('parl_vote', p, { side, cash: 0, cards: cards.map((c) => c.id), onBehalf: q }))
      }
    }
  }
  return out
}

export const voteHandlers: Record<string, PendingHandler> = {
  parl_vote: {
    options: (g, pd) => voteOptions(g, pd.player!),
    apply(g, pd, a) {
      const p = pd.player!
      const v = voteCtx(g)
      assert(a.type === 'parl_vote', 'expected parl_vote')
      const side = a.side as string
      assert(side === 'for' || side === 'against' || side === 'none', 'side must be for, against or none')
      const cash = Number(a.cash ?? 0)
      const cards: string[] = Array.isArray(a.cards) ? a.cards : []
      assert(Number.isInteger(cash) && cash >= 0, 'bad cash amount')
      if (side === 'none') {
        assert(cash === 0 && cards.length === 0, 'no votes may be cast with side none')
        v.idx++
        return
      }
      assert(allowedSides(g, p).includes(side), side === 'against' ? 'you may not vote against (Prime Minister or already voted that way)' : 'you may not vote for the law')
      const cost = voteCost(g)
      assert(cash % cost === 0, `votes cost £${cost} each`)
      assert(cash <= g.player(p).cash, 'not enough cash')
      assert(new Set(cards).size === cards.length, 'duplicate card')
      const elig = eligibleCards(g, p)
      for (const id of cards) assert(elig.some((c) => c.id === id), `card ${id} cannot be used to vote`)
      const bonus = a.bonus ? crownBonusLeft(g, p) : 0
      assert(!a.bonus || bonus > 0, 'no treasury bonus votes are available to you')
      assert(cash / cost + bonus + cards.reduce((n, id) => n + elig.find((c) => c.id === id)!.votes, 0) >= 1, 'cast at least one vote')
      let onBehalf: PlayerId | null = null
      if (a.onBehalf !== undefined && a.onBehalf !== null) {
        onBehalf = Number(a.onBehalf)
        assert(side === 'against', 'coalition votes must be against the law')
        assert(coalitionTargets(g, p).includes(onBehalf), 'cannot vote on behalf of that player')
      }
      if (onBehalf !== null) {
        v.coalition = { voter: p, target: onBehalf, cash, cards }
        g.pend('parl_coalition', onBehalf, `Player ${onBehalf}: do you consent to player ${p} casting votes against the law on your behalf?`, { voter: p })
        return
      }
      cast(g, p, side, cash, cards, null, bonus)
      v.idx++
    },
  },
  parl_coalition: {
    options: (g, pd) => [act('parl_coalition', pd.player!, { consent: true }), act('parl_coalition', pd.player!, { consent: false })],
    apply(g, pd, a) {
      const v = voteCtx(g)
      assert(a.type === 'parl_coalition', 'expected parl_coalition')
      const c = v.coalition
      if (!c) illegal('no coalition vote is waiting')
      delete v.coalition // (never assign undefined: the state must stay plain JSON)
      if (a.consent) {
        // The stored cash/cards are only a hint: a side action (transfer) may have moved them while consent was pending. Re-validate; if the
        // vote is no longer castable the voter simply takes their turn again (voteAdvance skips them when they cannot vote at all).
        const elig = eligibleCards(g, c.voter)
        const still = c.cash <= g.player(c.voter).cash && c.cards.every((id) => elig.some((e) => e.id === id)) && coalitionTargets(g, c.voter).includes(c.target)
        if (!still) {
          g.log(`Player ${c.voter}'s coalition vote on behalf of player ${c.target} can no longer be cast; the turn is retaken`)
          return
        }
        cast(g, c.voter, 'against', c.cash, c.cards, c.target)
        v.idx++
      } else {
        v.refused.push(`${c.voter}>${c.target}`)
        g.log(`Player ${c.target} refuses to be represented by player ${c.voter}`)
      }
    },
  },
  parl_continue: {
    options: (_g, pd) => [act('parl_continue', pd.player!, { again: true }), act('parl_continue', pd.player!, { again: false })],
    apply(g, _pd, a) {
      const v = voteCtx(g)
      assert(a.type === 'parl_continue', 'expected parl_continue')
      if (a.again) {
        v.idx = 0
        v.roundVotes = 0
        v.round++
        v.stage = 'turn'
      } else v.stage = 'done'
    },
  },
}

/** After the vote: rotate cards back, return used promises to their guarantors. */
export function voteCleanup(g: Game): void {
  const s = g.s
  const v = pctx(g).vote as VoteCtx | undefined
  for (const p of s.players) p.votedCards = []
  if (v) {
    for (const id of v.promisesUsed) {
      const pr = s.promises.find((x) => x.id === id)
      if (pr) pr.holder = pr.guarantor
    }
    delete pctx(g).vote
  }
}
