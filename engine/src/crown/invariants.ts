// Structural invariants of the Crown automaton (checked by checkInvariants when s.crown exists).
import { AI_CARD_IDS } from '../data/crown_ai.js'
import type { GameState } from '../types.js'
import { TOTAL_CUBES } from './state.js'

export function checkCrownInvariants(s: GameState): string[] {
  const c = s.crown
  if (!c) return []
  const errs: string[] = []
  const n = s.players.length
  if (c.seat !== n - 1 && s.phase !== 'setup') errs.push(`Crown seat ${c.seat} is not the last seat`)
  if (!s.players[c.seat]?.isCrown) errs.push('Crown seat is not flagged isCrown')
  if (s.players.filter((p) => p.isCrown).length !== 1) errs.push('exactly one player must be the Crown')
  if (c.humans.length !== n - 1 || c.humans.includes(c.seat)) errs.push('bad human seats')
  if (!Number.isInteger(c.climate) || c.climate < 0 || c.climate > 4) errs.push(`climate ${c.climate}`)
  // promise cubes: closed economy of 12
  let total = c.cubes.crown
  if (c.cubes.crown < 0) errs.push('negative Crown cubes')
  for (const h of c.humans) {
    const v = c.cubes.humans[h]
    if (v === undefined || v < 0) errs.push(`player ${h} has bad cube count ${v}`)
    else total += v
  }
  if (total !== TOTAL_CUBES) errs.push(`${total} promise cubes in play (expected ${TOTAL_CUBES})`)
  // AI deck: 10 distinct cards across deck / current / discard; the deck is never empty
  const ids = [...c.aiDeck, c.aiCurrent, ...c.aiDiscard]
  if (ids.length !== AI_CARD_IDS.length || new Set(ids).size !== ids.length || ids.some((i) => !AI_CARD_IDS.includes(i))) errs.push(`AI cards are not a partition of 1..10: ${ids.join(',')}`)
  if (c.aiDeck.length === 0) errs.push('AI deck is empty')
  if (c.mode === 'two' ? (c.button === null ? s.phase !== 'setup' : !c.humans.includes(c.button)) : c.button !== null) errs.push(`bad Player Button ${c.button}`)
  if (c.held && !s.pending) errs.push('a Crown decision is parked but nothing is pending')
  return errs
}
