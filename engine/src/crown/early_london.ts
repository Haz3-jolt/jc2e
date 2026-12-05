// Crown Handbook p2 "London Season": retirements (incl. [HARD/EXPERT] final retirement), special retirements, prestige cards and the London favors.
import { PRIZES } from '../data/index.js'
import { assert } from '../game.js'
import { discountedCost } from '../phases/london.js'
import { faceDown } from '../phases/cards_state.js'
import { NEGOTIATION } from '../phases/negotiation.js'
import { receiveBlocked } from '../phases/cards_prestige.js'
import type { Action, GameState } from '../types.js'
import { pickInSplay } from './cards.js'
import { registerFavors, type FavorCtx } from './favors.js'
import { registerCrownPolicy, type CrownCtx } from './registry.js'
import { crownDifficultyAtLeast, crownOf } from './state.js'

const crownCash = (s: GameState): number => s.players[crownOf(s).seat]!.cash
interface LCtx { retired?: Record<number, number>; slots?: string[] }
/** "The Crown will only retire to the £2 space if it entitles them to a card from the London Season": no retirement yet this season and a card to take. */
const entitlesCard = (s: GameState): boolean => s.phase === 'london' && ((s.ctx as LCtx).retired?.[crownOf(s).seat] ?? 0) === 0 && s.londonDisplay.length > 0

/**
 * The Crown retires pensioners one at a time, each time choosing the highest VP prize costing no more than half (rounded up) of its remaining
 * treasury (spouse discounts apply). `final` = Final Scoring retirement: [HARD/EXPERT] the Crown spends as much as possible (the highest VP prize it can afford).
 */
export function retireChoice(c: CrownCtx, final: boolean): Action | undefined {
  const s = c.s
  const seat = c.seat
  const limit = Math.ceil(s.players[seat]!.cash / 2)
  const spendAll = final && crownDifficultyAtLeast(s, 'hard')
  let best: Action | undefined
  for (const o of c.options) {
    if (o.type !== 'retire' || o.useDiscounts === false) continue
    const prize = Number(o.prize)
    const cost = discountedCost(s, seat, PRIZES[prize]!.cost, true).cost
    if (!spendAll && cost > limit) continue
    if (prize === 0 && !spendAll && (final || !entitlesCard(s))) continue
    if (!best || prize > Number(best.prize)) best = o
  }
  return best ?? c.options.find((o) => o.type === 'skip_retirement')
}
registerCrownPolicy('london_retire', (c) => retireChoice(c, false))
registerCrownPolicy('econ_retire', (c) => retireChoice(c, true))

/** Special retirement (Deregulation): the single highest VP special retirement the Crown can afford. */
registerCrownPolicy('firms_special_retire', (c) => {
  const mode = (c.pending.data as { mode?: string }).mode
  let best: Action | undefined
  for (const o of c.options) {
    if (o.type !== 'special_retire' || o.useDiscounts === false) continue
    if (!best || Number(o.prize) > Number(best.prize)) best = o
  }
  // the £2 space is worth nothing by itself: only when it entitles the Crown to a London Season card
  if (best && Number(best.prize) === 0 && !(mode === 'london' && entitlesCard(c.s))) best = undefined
  return best ?? c.options.find((o) => o.type === 'skip_special_retirement')
})

/** Prestige cards: the card in the position of the shaded slot of the faceup AI card; if gone, the next to the right (wrapping). */
registerCrownPolicy('london_prestige', (c) => {
  const s = c.s
  const slots = (s.ctx as LCtx).slots ?? s.londonDisplay
  const avail = [0, 1, 2].map((i) => slots[i] !== undefined && s.londonDisplay.includes(slots[i]!))
  const i = pickInSplay(s, avail)
  if (i < 0) return undefined
  const index = s.londonDisplay.indexOf(slots[i]!)
  return c.options.find((o) => o.type === 'take_prestige' && o.index === index)
})

// ───────────────────────────── favors ─────────────────────────────
const START = 'london_start'
const RETIRED = 'london_retired'
const ownedPrestige = (c: FavorCtx) => Object.values(c.g.s.enterprises).filter((e) => e.owner === crownOf(c.g.s).seat && e.kind === 'prestige')
const takeCash = (c: FavorCtx, player: number): void => {
  const s = c.g.s
  const crown = crownOf(s).seat
  assert(s.players[crown]!.cash >= 1, 'the Crown has no £1')
  s.players[crown]!.cash -= 1
  s.players[player]!.cash += 1
}
registerFavors([
  { id: 'london_take_1_start', text: 'Take £1 from the Crown family treasury (start of the London Season)', cost: -2, windows: [START], available: (c) => crownCash(c.g.s) >= 1, apply: (c, p) => takeCash(c, p) },
  { id: 'london_take_1_retired', text: 'Take £1 from the Crown family treasury (after the Crown retired)', cost: -1, windows: [RETIRED], available: (c) => crownCash(c.g.s) >= 1, apply: (c, p) => takeCash(c, p) },
  {
    id: 'london_take_enterprise',
    text: 'Take an enterprise prestige card from the Crown',
    cost: -5,
    windows: [START, RETIRED],
    params: (c) => ownedPrestige(c).map((e) => ({ id: e.id })),
    apply(c, p, params) {
      const crown = crownOf(c.g.s).seat
      NEGOTIATION.xfer_enterprise!.apply(c.g, { type: 'xfer_enterprise', player: crown, from: crown, to: p, id: String(params.id) })
    },
  },
  {
    id: 'london_take_blackmail',
    text: 'Take a (facedown, unseen) blackmail card from the Crown',
    cost: -4,
    windows: [START, RETIRED],
    available: (c, p) => faceDown(c.g.s, crownOf(c.g.s).seat).length > 0 && !receiveBlocked(c.g.s, p, 'blackmail'),
    apply(c, p) {
      const crown = crownOf(c.g.s).seat
      const cards = faceDown(c.g.s, crown)
      assert(cards.length > 0, 'the Crown holds no blackmail card')
      const id = cards[Math.floor(c.g.rand() * cards.length)]! // the player may not peek: a random facedown card
      NEGOTIATION.xfer_blackmail!.apply(c.g, { type: 'xfer_blackmail', player: crown, from: crown, to: p, id })
    },
  },
])
