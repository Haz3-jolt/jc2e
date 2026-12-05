// Pure helpers for the Crown views and panel: climate names, favor offers with their true cube cost, window wording.
import { AI_CARDS } from '../../../engine/src/data/crown_ai.js'
import { CLIMATES, deregulateSpend, familyActionChart } from '../../../engine/src/data/crown.js'
import { Game } from '../../../engine/src/game.js'
import { FAVORS, offersFor, type FavorCtx, type Offer } from '../../../engine/src/crown/favors.js'
import { measure } from '../../../engine/src/crown/cards.js'
import type { Action, Climate, GameState, Pending, PlayerId } from '../../../engine/src/types.js'
import { previewCrownDecision } from '../../../engine/src/engine.js'
import { ALLIANCE_BY_ID } from '../../../engine/src/data/index.js'
import { spaceTitle } from './parl_shared.js'
import { actionText, cap, fmtVal, humanize as fmtHumanize, humanize as fmtHuman, officeName, orderLabel, playerName, regionName } from '../lib/format.js'

export const CLIMATE_NAME = CLIMATES.map(cap) as string[]

/** Replace the engine's "Player 3" in free text with that player's name. */
export function humanize(s: GameState, text: string): string {
  return fmtHuman(text.replace(/\btheir own Player \d+['’]s\b/gi, 'their own').replace(/\bPlayer (\d+)\b/g, (_, n) => playerName(s, Number(n)))).replace(/!:/g, '!')
}

export const ACTION_LABEL: Record<string, string> = {
  seek_shares: 'seek shares', purchase_shipyard: 'buy a shipyard', enlist_writer: 'enlist a writer', enlist_officer: 'enlist an officer', purchase_luxury: 'buy a luxury', purchase_workshop: 'buy a workshop',
}
/** A short, data-derived description of what a climate makes the Crown do, from the Handbook tables. */
export function climateTraits(c: Climate): string[] {
  const out: string[] = []
  try {
    out.push(`Family actions, tried left to right (skipping any it cannot do): ${familyActionChart(c).map((a) => ACTION_LABEL[a] ?? cap(a)).join(', ')}.`)
    out.push(`Votes to deregulate only if it can spend up to £${deregulateSpend(c)}.`)
  } catch {
    /* tables missing: show nothing */
  }
  return out
}

export const WINDOWS: Record<string, { title: string; about: string }> = {
  econ_dividends: { title: 'Company dividends', about: 'The Crown, as Chairman, is deciding how many dividends to pay.' },
  family_board: { title: 'Crown family board', about: 'Trade enterprises and cash with the Crown at any time from Firms to Revenue.' },
  firm_formed: { title: 'You formed a private firm', about: 'The Crown demands promise cubes for letting a private firm form.' },
  firms_action: { title: 'Firm investments', about: 'The Crown is about to make a Firms-phase investment.' },
  firms_consent: { title: 'A firm proposal', about: 'The Crown is about to answer a firm proposal that needs its consent.' },
  hiring_consent: { title: 'Hiring consent', about: 'The Crown is about to answer a nepotism consent request.' },
  hiring_fallback: { title: 'Chairman election', about: 'The Crown is about to cast a deciding vote for Chairman.' },
  hiring_pick: { title: 'Hiring', about: 'The Crown is about to choose whom to hire.' },
  hiring_start: { title: 'Start of Hiring', about: 'Before the Hiring phase begins, shares can change hands with the Crown.' },
  hiring_vote: { title: 'Chairman vote', about: 'The Crown is about to vote for Chairman.' },
  london_retired: { title: 'London Season: after retirements', about: 'The Crown has finished retiring pensioners.' },
  london_start: { title: 'London Season: start', about: 'The Crown has not retired anyone yet.' },
  ops_chairman_action: { title: 'Chairman', about: 'The Crown, as Chairman, is about to spend the Company Balance and move Debt.' },
  ops_chairman_consent: { title: 'Chairman: Debt consent', about: 'The Crown is asked to consent to more Debt.' },
  ops_china_action: { title: 'China trade', about: 'The Crown, as Superintendent of China, is about to trade.' },
  ops_director_action: { title: 'Director of Trade', about: 'The Crown, as Director, is about to send a Special Envoy.' },
  ops_director_envoy: { title: 'Special Envoy', about: 'The Crown is choosing which order its Envoy targets.' },
  ops_director_transfer: { title: 'Director of Trade: transfer', about: 'The Crown is about to move a writer or ship.' },
  ops_gg_action: { title: 'Governor General', about: 'The Crown, as Governor General, is about to govern.' },
  ops_gg_choice: { title: 'Governor General: result', about: 'The Crown is choosing the result of a successful Govern action.' },
  ops_military_assign: { title: 'Manager of Military Affairs', about: 'The Crown is assigning officers to Presidencies.' },
  ops_military_transfer: { title: 'Military transfers', about: 'The Crown is about to transfer officers or regiments.' },
  ops_reward: { title: 'Favors earned', about: 'You did something useful for the Crown.' },
  ops_shipping_action: { title: 'Manager of Shipping', about: 'The Crown is about to fit and buy ships.' },
  parl_fail_policy: { title: 'Parliament: failed policy', about: 'The Crown, as Prime Minister, is choosing a policy.' },
  parl_law: { title: 'Parliament: laws', about: 'The Crown, as Prime Minister, is drawing and choosing a law.' },
  parl_policy: { title: 'Parliament: policy', about: 'The Crown, as Prime Minister, is choosing a policy.' },
  pres_admin: { title: 'Governor', about: 'The Crown, as Governor, is about to Administer.' },
  pres_admin_choose: { title: 'Governor: result', about: 'The Crown is choosing the result of a successful Administer.' },
  pres_alliance: { title: 'Local Alliance', about: 'The Crown, as Commander, is about to buy a Local Alliance.' },
  pres_alliance_consent: { title: 'Local Alliance consent', about: 'The Crown, as President, is asked to consent to an alliance.' },
  pres_deploy: { title: 'Deploy', about: 'The Crown, as Commander, is about to attempt a Deploy.' },
  pres_deploy_pieces: { title: 'Deploy: pieces', about: 'The Crown is choosing which pieces to deploy.' },
  pres_next: { title: 'Presidency operations', about: 'The Crown, as President, is choosing what to do next.' },
  pres_reward: { title: 'Favors earned', about: 'You did something useful for the Crown.' },
  pres_trade_place: { title: 'Trade: writers', about: 'The Crown is placing writers on orders.' },
  upkeep_refresh: { title: 'Refresh', about: 'You have writers in a Crown Presidency but none returns.' },
}
export const windowInfo = (id: string): { title: string; about: string } => WINDOWS[id] ?? { title: cap(id), about: '' }

/** A favor context over a throwaway copy of the state, so the engine's own cost functions can be asked without touching anything. */
export function favorCtx(s: GameState, window: string, data: Record<string, unknown>, pending: Pending | null): FavorCtx {
  const copy = structuredClone(s)
  return { g: new Game(copy), window, pending: copy.crown?.held ?? pending, data, mods: copy.crown?.mods[window] ?? {} }
}
/** The engine's own list of offers (with true cube amounts) for the humans in a window. */
export function favorOffers(s: GameState, window: string, data: Record<string, unknown>, players: PlayerId[], done: string[] = []): Offer[] {
  try {
    return offersFor(favorCtx(s, window, data, null), players, done)
  } catch {
    return []
  }
}
/** Match an engine option (favor id + params + player) to its Offer. */
export function offerFor(offers: Offer[], a: Action): Offer | undefined {
  const key = JSON.stringify(a.params ?? {})
  return offers.find((o) => o.player === a.player && o.favor.id === a.favor && JSON.stringify(o.params) === key)
}
export const favorText = (id: string): string => (FAVORS[id]?.text ?? cap(id)).replace(/^\[[^\]]*\]\s*/, '')

/** One line about how the Crown's current AI card reads the game: the number it measures and which chart row matches. */
export function chartReading(s: GameState): { title: string; value: number; rows: { range: string; climate: Climate; on: boolean; dereg?: boolean }[] } | null {
  const c = s.crown
  if (!c) return null
  const card = AI_CARDS[c.aiCurrent]
  if (!card) return null
  const value = measure(s, card.measure)
  const rows = card.chart.map((r) => ({
    range: r.min === r.max ? String(r.min) : r.max >= 99 ? `${r.min}+` : `${r.min} to ${r.max}`,
    climate: r.climate,
    dereg: r.dereg,
    on: value >= r.min && value <= r.max && (r.dereg === undefined || r.dereg === s.company.deregulated),
  }))
  return { title: card.title, value, rows }
}

const SEAS: Record<string, string> = { W: 'the Western seas', S: 'the Southern seas', E: 'the Eastern seas', china: 'the China trade' }
const lc = (x: string): string => x.charAt(0).toLowerCase() + x.slice(1)
/** One engine action of the Crown in plain words ("allocate £5 to the President of Bombay"). Unknown actions fall back to the generic label. */
export function crownActionText(s: GameState, a: Action): string {
  const v = (k: string): string => fmtVal(s, k, a[k])
  switch (a.type) {
    case 'allocate': return `allocate £${a.amount} to the ${officeName(String(a.office))}`
    case 'seek_debt': return 'borrow £5 (advance Debt)'
    case 'done': case 'skip': case 'pass': case 'admin_stop': case 'deploy_stop': case 'alliance_done': return 'do nothing more here'
    case 'envoy': return `send a Special Envoy with £${a.spend} of dice`
    case 'govern': return `Govern with £${a.spend} of dice`
    case 'open_order': return `open the order ${orderLabel(String(a.order))}`
    case 'transfer_writer': return `move ${a.owner === s.crown?.seat ? 'a Crown writer' : `${playerName(s, Number(a.owner))}'s writer`} from ${regionName(String(a.from))} to ${regionName(String(a.to))}`
    case 'transfer_ship': return `move ${a.kind === 'company' ? 'a Company ship' : `the ship ${String(a.ship ?? '')}`} from ${SEAS[String(a.from)] ?? v('from')} to ${SEAS[String(a.to)] ?? v('to')}`
    case 'transfer': return `move ${a.kind === 'regiment' ? 'a regiment' : 'an officer'} from the ${regionName(String(a.from))} Army to the ${regionName(String(a.to))} Army`
    case 'deploy_target': return `deploy to ${regionName(String(a.region))}`
    case 'deploy_pieces': return `commit ${(a.pieces as unknown[] | undefined)?.length ?? 0} pieces to the Deploy`
    case 'alliance_buy': return `buy the alliance with ${ALLIANCE_BY_ID[String(a.id)]?.name ?? cap(String(a.id))}`
    case 'administer': return 'Administer'
    case 'admin_choice': return a.choice === 'tax_balance' ? 'collect £2 tax for the Company Balance' : a.choice === 'tax_treasury' ? "collect £2 tax for the President's treasury" : a.choice === 'regiment' ? 'commission a regiment' : a.choice === 'ship' ? 'lay down or sail a Company ship' : cap(String(a.choice))
    case 'regiment': return `commission a regiment for the ${regionName(String(a.army))} Army`
    case 'assign': return `assign the Crown as Commander of the ${regionName(String(a.army))} Army`
    case 'pres_pick': return a.position === 'finish' ? 'finish its Presidency operations' : a.position === 'trade' ? 'Trade next' : a.position === 'commander' ? 'let the Commander act next' : String(a.position).startsWith('gov:') ? `let the Governor of ${regionName(String(a.position).slice(4))} act next` : `act next: ${cap(String(a.position))}`
    case 'parl_policy': case 'parl_fail_policy': {
      const idx = (s.crown?.held?.data as { cw?: number; ccw?: number } | undefined)?.[a.dir === 'cw' ? 'cw' : 'ccw']
      const dir = a.dir === 'cw' ? 'clockwise' : 'counter-clockwise'
      return typeof idx === 'number' ? `turn the policy dial ${dir}: ${spaceTitle(s, idx)}` : `turn the policy dial ${dir}`
    }
    case 'parl_draw': return 'draw a law'
    case 'parl_select': return `bring the law ${v('law')}`
    case 'fit': return `fit the ship ${String(a.ship)} in ${SEAS[String(a.zone)] ?? v('zone')}`
    case 'buy': return `buy a Company ship for ${SEAS[String(a.zone)] ?? v('zone')}`
    case 'lease': return `lease a ship into ${SEAS[String(a.zone)] ?? v('zone')}`
    case 'trade_place': return `place a writer on ${orderLabel(String(a.order))}`
    case 'hiring_consent': return a.consent ? 'give its consent' : 'withhold its consent'
    case 'hiring_vote': return `vote for ${v('candidate')}`
    case 'hiring_pick': { const c = a.candidate as { kind?: string; presidency?: string; owner?: number } | undefined; return c ? `hire ${c.owner === s.crown?.seat ? 'its own' : `${playerName(s, c.owner as number)}'s`} ${cap(String(c.kind))}${c.presidency ? ` in ${regionName(c.presidency)}` : ''}` : 'hire a candidate' }
    case 'pay_dividends': return `pay ${a.count} dividend${a.count === 1 ? '' : 's'}`
    default: return actionText(s, a)
  }
}

/** What the Crown will do with the decision parked behind this favor window if nobody pays it to do otherwise (null: unknown). */
export function crownIntent(s: GameState): { text: string; choice: boolean } | null {
  const r = previewCrownDecision(s)
  if (!r) return null
  if (r.ask) return { text: `${r.ask.length} equally good options, so you choose for it`, choice: true }
  if (!r.action) return null
  return { text: crownActionText(s, r.action), choice: false }
}
