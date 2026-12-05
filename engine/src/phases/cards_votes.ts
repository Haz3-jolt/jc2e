// Parliament voting helpers for the Parliament module (rules p34-35): enterprise votes including prestige cards,
// Lady Newcome, transferred-enterprise restrictions and called "Vote with my enterprises" promises.
import { PRESTIGE } from '../data/index.js'
import type { Game } from '../game.js'
import type { PlayerId, PolicyTarget } from '../types.js'
import { promiseVoteSources } from './cards_promises.js'
import { cs, has } from './cards_state.js'

/** True when the player's own enterprises have no votes at all this turn (Lady Newcome, or lent out by a called promise). */
function votesBlocked(g: Game, p: PlayerId): boolean {
  return has(g.s, p, 'spouse_lady_newcome')
}
/** True when enterprise `id` may not vote this turn: its owner has Lady Newcome, or it was transferred away by a Lady Newcome holder this turn. */
export function enterpriseCannotVote(g: Game, id: string): boolean {
  const e = g.s.enterprises[id]
  if (!e || e.owner === null) return true
  return votesBlocked(g, e.owner) || cs(g).noVote[id] === g.s.turn
}

/**
 * Votes from prestige-card enterprises owned by `player` for a policy whose target is `target`
 * (Labour Newspaper 4 on manufacturing/shipping; Social Magazine 4 on social/company share; Rotten Boroughs 3 each, 1 each once
 * "Masses Demand Franchise!" has passed). Ignores Newcome / just-transferred enterprises.
 * NOTE: mech/scoring.enterpriseVotes() already counts every prestige card's printed vote icons unconditionally; a Parliament module that
 * uses this helper must use baseEnterpriseVotes() (non-prestige) + prestigeVoteBonus(), or simply totalEnterpriseVotes().
 */
export function prestigeVoteBonus(g: Game, player: PlayerId, target: PolicyTarget): number {
  if (votesBlocked(g, player)) return 0
  const s = g.s
  let n = 0
  for (const e of Object.values(s.enterprises)) {
    if (e.owner !== player || e.kind !== 'prestige') continue
    if (cs(g).noVote[e.id] === s.turn) continue
    switch (e.id) {
      case 'ent_labour_newspaper':
        if (target === 'manufacturing' || target === 'shipping') n += PRESTIGE[e.id]!.votes
        break
      case 'ent_social_magazine':
        if (target === 'social' || target === 'company_share') n += PRESTIGE[e.id]!.votes
        break
      default:
        if (e.id.startsWith('ent_rotten_borough')) n += s.company.passedLaws.includes('law_masses_demand_franchise') ? 1 : PRESTIGE[e.id]!.votes
    }
  }
  return n
}
/** Votes from shipyards (1) and workshops (2, invested or not) the player may use this turn (0 for Lady Newcome / just-transferred ones). */
export function baseEnterpriseVotes(g: Game, player: PlayerId): number {
  if (votesBlocked(g, player)) return 0
  const s = g.s
  let n = 0
  for (const e of Object.values(s.enterprises)) {
    if (e.owner !== player || cs(g).noVote[e.id] === s.turn) continue
    if (e.kind === 'shipyard') n += 1
    else if (e.kind === 'workshop') n += 2
  }
  return n
}
/** All enterprise votes `voter` may cast on a policy with `target`: own + guarantors of "Vote with my enterprises" promises they hold. */
export function totalEnterpriseVotes(g: Game, voter: PlayerId, target: PolicyTarget): number {
  let n = baseEnterpriseVotes(g, voter) + prestigeVoteBonus(g, voter, target)
  for (const src of promiseVoteSources(g, voter)) n += baseEnterpriseVotes(g, src) + prestigeVoteBonus(g, src, target)
  return n
}
