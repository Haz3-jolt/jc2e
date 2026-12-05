// Crown Handbook p2 "Vote to Deregulate": the Crown never initiates the vote as Prime Minister unless it must (then the engine starts it without asking),
// always votes last (voteInit orders the special session that way) and against, and may spend up to the climate's amount (once) if that moves the Votes marker
// to a failing position (< 0). Its enterprise cards (free votes) always vote against too.
//
// The 'parl_vote' kind is shared with regular Parliament votes (owned by the parliament builder): this is a PRE-policy that only answers the special session
// and defers (undefined) otherwise.
import { deregulateSpend } from '../data/crown.js'
import { cardVotes, eligibleCards, voteCost } from '../phases/parliament_vote.js'
import { voteCtx } from '../phases/parliament_util.js'
import { registerCrownPolicy, registerCrownPrePolicy, type CrownCtx } from './registry.js'
import { crownOf } from './state.js'

registerCrownPolicy('parl_special_call', (c) => c.options.find((o) => o.call === false))

registerCrownPrePolicy('parl_vote', (c: CrownCtx) => {
  const s = c.s
  const v = voteCtx(c.g)
  if (!v?.special || !s.parliament.current) return undefined
  const seat = c.seat
  const cards = eligibleCards(c.g, seat)
  const freeVotes = cards.reduce((n, x) => n + x.votes, 0)
  const cost = voteCost(c.g)
  const cash = s.players[seat]!.cash
  // marker after the card votes; the cash votes needed to push it below zero
  const after = s.parliament.current.support - freeVotes
  let spend = 0
  // "(once)": the Crown spends cash at most once per vote, in whichever round it first can push the marker below zero. Cash already spent = its votes against
  // beyond those of the enterprise cards it has rotated.
  const cardsUsed = v.used.reduce((n, id) => n + (s.enterprises[id]?.owner === seat ? cardVotes(c.g, id) : 0), 0)
  const spentBefore = (v.against[seat] ?? 0) > cardsUsed
  if (!spentBefore && after >= 0) {
    const need = (Math.floor(after) + 1) * cost
    if (need <= Math.min(deregulateSpend(crownOf(s).climate), cash)) spend = need
  }
  if (freeVotes === 0 && spend === 0) return c.options.find((o) => o.side === 'none')
  return c.options.find((o) => o.side === 'against' && o.cash === spend && !o.onBehalf && sameCards(o.cards as string[], cards.map((x) => x.id))) ?? {
    type: 'parl_vote', player: seat, side: 'against', cash: spend, cards: cards.map((x) => x.id),
  }
})
const sameCards = (a: string[], b: string[]): boolean => a.length === b.length && a.every((x) => b.includes(x))
