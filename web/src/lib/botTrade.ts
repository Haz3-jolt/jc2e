// A transparent valuation heuristic for bot trading partners. Everything is converted to "pounds of value to this bot":
//   cash 1:1 · enterprise = bonus income over the turns left + votes + VP + power · Company share = VP value + dividend/influence
//   promise card = what calling it in would be worth · face-down blackmail = its Power plus a play value.
// The bot accepts when it gains at least MARGIN pounds of value (or is simply given something) and says what would tip it.
import { BLACKMAIL } from '../../../engine/src/data/index.js'
import { companyIsWeak } from '../../../engine/src/mech/basic.js'
import { enterpriseVotes } from '../../../engine/src/mech/scoring.js'
import type { GameState, PlayerId } from '../../../engine/src/types.js'
import { playerName } from './format.js'
import { type Bundle, type Deal, bundleIsEmpty, entInfo, entLabel, PROMISE_TITLES, promiseLabel } from './trade.js'

export const MARGIN = 1
const VOTE = 0.5 // £ per Parliament vote icon
const VP = 2 // £ per victory point (a retirement prize costs about £2 per VP)
const POWER = 0.8 // £ per power point (the Power award is worth 3-8 VP shared between two players)

export interface Line {
  label: string
  value: number
  why: string
}
const turnsLeft = (s: GameState): number => Math.max(1, s.finalTurn - s.turn + 1)

export function valueEnterprise(s: GameState, id: string): Line {
  const e = s.enterprises[id]
  if (!e) return { label: id, value: 0, why: 'unknown' }
  const i = entInfo(s, e)
  const t = turnsLeft(s)
  const income = i.income * Math.min(t, 6)
  const parts = [income ? `£${i.income}/turn × ${Math.min(t, 6)}` : '', i.votes ? `${i.votes} votes` : '', i.vp ? `${i.vp} VP` : '', i.power ? `power ${i.power}` : ''].filter(Boolean)
  // prestige enterprises with printed powers (Foundry, Stock Broker, Shipbuilders...) earn roughly a pound every other turn
  const special = e.kind === 'prestige' && i.vp === 0 && i.votes === 0 && /take|£1/.test(i.text) ? Math.min(t, 6) * 0.6 : 0
  return { label: entLabel(s, e), value: income + i.votes * VOTE + i.vp * VP + i.power * POWER + special, why: parts.join(' + ') || 'little direct value' }
}
export function valueShare(s: GameState): Line {
  const sv = s.company.shareValue
  const weak = companyIsWeak(s)
  const value = Math.max(1, 2 + sv * VP * (weak ? 0.4 : 0.8) + (weak ? -1 : 1))
  return { label: 'Company share', value, why: `${sv} VP if the Company survives${weak ? ', but the Company looks weak' : ''}` }
}
export function valuePromise(s: GameState, id: string, bot: PlayerId): Line {
  const c = s.promises.find((p) => p.id === id)
  if (!c) return { label: id, value: 0, why: 'unknown' }
  const own = c.guarantor === bot
  let v = 1
  switch (c.kind) {
    case 'take_2_or_less': v = 1.5; break
    case 'take_london_card': v = 2; break
    case 'officeholder_bonus': v = 1.5; break
    case 'vote_with_enterprises': v = 0.5 + enterpriseVotes(s, c.guarantor) * VOTE * 0.5; break
    case 'consent_nepotism': v = 1; break
  }
  return { label: promiseLabel(s, c), value: v, why: own ? `${PROMISE_TITLES[c.kind]}: a promise the bot itself would have to honour` : PROMISE_TITLES[c.kind] }
}
export function valueBlackmail(s: GameState, id: string, holder: PlayerId, knows: boolean): Line {
  const d = BLACKMAIL[id]
  if (!knows || !d) return { label: 'Face-down blackmail card', value: 2.5, why: 'unknown card, valued at the average' }
  void holder
  return { label: d.name, value: 2 + d.power * POWER, why: `${d.power} power + a playable effect` }
}
export function valueFirmShare(s: GameState, manager: PlayerId): Line {
  const f = s.players[manager]?.firm
  return { label: `Share in ${playerName(s, manager)}'s firm`, value: 2 + (f ? f.valueIndex * 0.3 : 0), why: 'dividends and firm value' }
}

/** Value (to `bot`) of everything in a bundle that is held/handed by `owner`. */
export function valueBundle(s: GameState, b: Bundle, owner: PlayerId, bot: PlayerId): { total: number; lines: Line[] } {
  const lines: Line[] = []
  if (b.cash) lines.push({ label: `£${b.cash}`, value: b.cash, why: 'cash is worth its face value' })
  for (const id of b.enterprises) lines.push(valueEnterprise(s, id))
  if (b.shares) {
    const one = valueShare(s)
    lines.push({ label: `${b.shares} Company share${b.shares > 1 ? 's' : ''}`, value: one.value * b.shares, why: one.why })
  }
  for (const m of b.firmShares) lines.push(valueFirmShare(s, m))
  for (const id of b.promises) lines.push(valuePromise(s, id, bot))
  for (const id of b.blackmail) lines.push(valueBlackmail(s, id, owner, owner === bot))
  return { total: lines.reduce((n, l) => n + l.value, 0), lines }
}

export interface Verdict {
  accept: boolean
  /** value the bot gains (positive = in its favour) */
  gain: number
  receives: { total: number; lines: Line[] }
  gives: { total: number; lines: Line[] }
  /** extra £ the human would need to add (or ask for less) to tip the bot */
  shortfall: number
  message: string
}
/** `bot` is one side of the deal. `deal.from` is the human/proposer; the bot is `deal.to`. */
export function evaluateDeal(s: GameState, deal: Deal, bot: PlayerId = deal.to): Verdict {
  const botIsTo = bot === deal.to
  const botGets = botIsTo ? deal.give : deal.get // what the bot receives
  const botGives = botIsTo ? deal.get : deal.give
  const other = botIsTo ? deal.from : deal.to
  const receives = valueBundle(s, botGets, other, bot)
  const gives = valueBundle(s, botGives, bot, bot)
  const gain = receives.total - gives.total
  const gift = bundleIsEmpty(botGives) && !bundleIsEmpty(botGets)
  const accept = gift || gain >= MARGIN
  const shortfall = accept ? 0 : Math.ceil(MARGIN - gain)
  const name = playerName(s, bot)
  const message = accept
    ? gift
      ? `${name} gladly accepts a gift.`
      : `${name} would accept: it values this at ${gain >= 0 ? '+' : '−'}£${Math.abs(Math.round(gain * 10) / 10)} to them.`
    : `${name} would accept if you add £${shortfall}.`
  return { accept, gain, receives, gives, shortfall, message }
}
