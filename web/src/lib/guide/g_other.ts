// Guide texts for: the Crown automaton (crown_choose, crown_favor), firms and Deregulation (firms_*), blackmail / promise / spouse card
// decisions (cards_*), and the late-turn decisions that belong to no other group (Revenue dividends and Royal Protection, Upkeep, defending
// a region against an attack in Events in India).
//
// Every text is derived from the real state and the engine module that creates the decision; rule citations are rulebook page numbers
// (docs/text/John_Company_Rules.txt). Texts are written in the third person so that they read correctly for human and bot seats alike.
// engine.js first: the engine modules import each other in a cycle that only resolves when it is the entry point
import { previewCrownDecision } from '../../../../engine/src/engine.js'
import { ALLIANCE_BY_ID, BLACKMAIL, PRESTIGE, PRIZES, STANDING, DEBT } from '../../../../engine/src/data/index.js'
import { FAVORS, offersFor } from '../../../../engine/src/crown/favors.js'
import { Game } from '../../../../engine/src/game.js'
import { matureTradableShares, companyIsWeak, sharesOf, totalShares } from '../../../../engine/src/mech/basic.js'
import { scandalOffices, offending } from '../../../../engine/src/phases/cards_prestige.js'
import { attackStrength } from '../../../../engine/src/phases/events_attack.js'
import type { Attack } from '../../../../engine/src/phases/events_attack.js'
import { phaseProposals } from '../../../../engine/src/phases/firms.js'
import {
  firmExpenses, firmOf, firmShipNames, fx, holdersOf, sharesIn, shipCost,
} from '../../../../engine/src/phases/firms_core.js'
import type { Action, FirmState, GameState, OfficeId, Pending, PlayerId, Presidency } from '../../../../engine/src/types.js'
import { allAnchors } from '../../boardLayout.js'
import { actionText, cap, cardName, gbp, humanize, officeName, orderLabel, playerName, regionName } from '../format.js'
import type { FocusFn, GuideEntry, GuideFn } from './types.js'
import { polished } from './polish.js'

// ───────────────────────────── small helpers ─────────────────────────────
const P = (s: GameState, id: PlayerId | null | undefined): string => playerName(s, id)
const poss = (name: string): string => (name.endsWith('s') ? `${name}'` : `${name}'s`)
const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`
const isCrownId = (s: GameState, id: PlayerId | null | undefined): boolean => !!s.crown && id !== null && id !== undefined && id === s.crown.seat
/** "Hastings", or "The Crown" for the automaton seat. */
const nm = (s: GameState, id: PlayerId | null | undefined): string => P(s, id)
/** "The Chairman (Hastings)"; the Crown seat is flagged as the automaton. */
const who = (s: GameState, id: PlayerId | null | undefined, role: string): string =>
  isCrownId(s, id) ? `${role} (the Crown, playing by its Handbook)` : `${role} (${nm(s, id)})`
const actor = (s: GameState, p: Pending): PlayerId => p.player ?? 0
function listOr(items: string[]): string {
  if (items.length <= 1) return items.join('')
  return `${items.slice(0, -1).join(', ')} or ${items[items.length - 1]}`
}
function list(items: string[]): string {
  if (items.length <= 1) return items.join('')
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`
}
const num = (v: unknown, d = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : d)
const str = (v: unknown, d = ''): string => (typeof v === 'string' ? v : d)

/** Only anchors that really exist on the board layout (so a typo can never frame nothing). */
let anchorSet: Set<string> | null = null
function onlyKnown(names: string[]): string[] {
  anchorSet ??= new Set(allAnchors().map((a) => a.name))
  return names.filter((n) => anchorSet!.has(n) || [...anchorSet!].some((a) => a.startsWith(`${n}.`)))
}

/** Probability that at least one of n dice shows a 1 or 2 (a success), as a whole percent. */
const tradeChance = (n: number): number => Math.round((1 - Math.pow(2 / 3, n)) * 100)
/** Expected value of the highest of n dice. */
function expectedMax(n: number): number {
  let e = 0
  for (let k = 1; k <= 6; k++) e += k * (Math.pow(k / 6, n) - Math.pow((k - 1) / 6, n))
  return e
}

function standingAndExpectation(s: GameState): { standing: number; exp: number } {
  const standing = s.company.standing
  return { standing, exp: STANDING.expectations[standing] ?? 0 }
}

// ───────────────────────────── Crown: favors ─────────────────────────────
const CROWN_WINDOWS: Record<string, { title: string; about: string }> = {
  econ_dividends: { title: 'Company dividends', about: 'The Crown is the Chairman and is about to decide how many dividends the Company pays.' },
  family_board: { title: 'Crown family board', about: 'Enterprises and cash can be traded with the Crown at any time between Firms and Revenue.' },
  firm_formed: { title: 'A private firm was formed', about: 'The Crown asks promise cubes for letting a private firm form.' },
  firms_action: { title: 'Firm investments', about: 'The Crown is about to make a Firms-phase investment.' },
  firms_consent: { title: 'A firm proposal', about: 'The Crown is about to answer a firm proposal that needs its consent.' },
  hiring_consent: { title: 'Hiring consent', about: 'The Crown is about to answer a nepotism consent request.' },
  hiring_fallback: { title: 'Chairman election', about: 'The Crown is about to cast a deciding vote for Chairman.' },
  hiring_pick: { title: 'Hiring', about: 'The Crown is about to choose whom to hire.' },
  hiring_start: { title: 'Start of Hiring', about: 'Before the Hiring phase begins, shares can change hands with the Crown.' },
  hiring_vote: { title: 'Chairman vote', about: 'The Crown is about to vote for Chairman.' },
  london_retired: { title: 'London Season, after retirements', about: 'The Crown has finished retiring its pensioners.' },
  london_start: { title: 'London Season, start', about: 'The Crown has not retired anyone yet.' },
  ops_chairman_action: { title: 'Chairman', about: 'The Crown, as Chairman, is about to spend the Company Balance and move Debt.' },
  ops_chairman_consent: { title: 'Chairman: Debt consent', about: 'The Crown is asked to consent to more Debt.' },
  ops_china_action: { title: 'China trade', about: 'The Crown, as Superintendent of China, is about to trade.' },
  ops_director_action: { title: 'Director of Trade', about: 'The Crown, as Director, is about to send a Special Envoy.' },
  ops_director_envoy: { title: 'Special Envoy', about: 'The Crown is choosing which order its Envoy targets.' },
  ops_director_transfer: { title: 'Director of Trade: transfer', about: 'The Crown is about to move a writer or a ship.' },
  ops_gg_action: { title: 'Governor General', about: 'The Crown, as Governor General, is about to govern.' },
  ops_gg_choice: { title: 'Governor General: result', about: 'The Crown is choosing the result of a successful Govern action.' },
  ops_military_assign: { title: 'Manager of Military Affairs', about: 'The Crown is assigning officers to Presidencies.' },
  ops_military_transfer: { title: 'Military transfers', about: 'The Crown is about to transfer officers or regiments.' },
  ops_reward: { title: 'Favors earned', about: 'A player did something useful for the Crown and may earn cubes.' },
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
  pres_reward: { title: 'Favors earned', about: 'A player did something useful for the Crown and may earn cubes.' },
  pres_trade_place: { title: 'Trade: writers', about: 'The Crown is placing writers on orders.' },
  upkeep_refresh: { title: 'Refresh', about: 'A player has writers in a Crown Presidency, but none returns.' },
}
const windowInfo = (id: string): { title: string; about: string } => CROWN_WINDOWS[id] ?? { title: cap(id), about: '' }

const SEAS: Record<string, string> = { W: 'the Arabian Sea', S: 'the Southern Indian Ocean', E: 'the Bay of Bengal', china: 'the China trade' }
/** One value of a candidate action in words ("company:E" -> "a Company ship in the Bay of Bengal"). */
function itemWords(s: GameState, v: unknown): string {
  if (typeof v === 'string' && v.startsWith('company:')) return `a Company ship in ${SEAS[v.slice(8)] ?? v.slice(8)}`
  if (typeof v === 'string' && v.startsWith('ship:')) return `the ship ${v.slice(5)}`
  if (typeof v === 'string' && v.startsWith('regiment:')) return `a regiment of the ${regionName(v.slice(9))} Army`
  if (typeof v === 'string' && v.startsWith('officer:')) {
    const [, pres, owner] = v.split(':')
    return `${poss(nm(s, Number(owner)))} officer in the ${regionName(pres ?? '')} Army`
  }
  if (typeof v === 'number') return nm(s, v)
  return humanize(String(v))
}
/** The Crown's own decision in a few words (what it will do if nobody pays it to do otherwise). */
function crownDoes(s: GameState, a: Action): string {
  const v = (k: string): string => String(a[k] ?? '')
  switch (a.type) {
    case 'allocate': return `give ${gbp(num(a.amount))} of the Company Balance to the ${officeName(v('office'))}`
    case 'seek_debt': return 'borrow £5 by advancing Company Debt'
    case 'done': case 'skip': case 'pass': case 'admin_stop': case 'deploy_stop': case 'alliance_done': return 'do nothing more here'
    case 'pay_dividends': return num(a.count) === 0 ? 'pay no dividends' : `pay ${plural(num(a.count), 'dividend')}`
    case 'hiring_consent': return a.consent ? 'give its consent' : 'withhold its consent'
    case 'consent': return 'give its consent'
    case 'refuse': return 'refuse its consent'
    case 'invest': return `invest in ${poss(nm(s, Number(a.firm)))} firm`
    case 'hiring_fallback': return `make ${nm(s, Number(a.candidate))} the new Chairman`
    case 'hiring_vote': return a.candidate === null ? 'vote for nobody' : `vote for ${nm(s, Number(a.candidate))}`
    case 'hiring_pick': {
      const c = a.candidate as { kind?: string; office?: string; owner?: number; presidency?: string } | undefined
      if (!c) return 'hire a candidate'
      const what = c.office ? officeName(c.office) : `${cap(String(c.kind))}${c.presidency ? ` in ${regionName(c.presidency)}` : ''}`
      return `hire ${poss(nm(s, c.owner))} ${what}`
    }
    case 'open_order': return `open the order ${orderLabel(v('order'))}`
    case 'trade_place': return `place a writer on ${orderLabel(v('order'))}`
    case 'trade_tie': return `let ${itemWords(s, a.entry)} fill orders first`
    case 'deploy_target': return `deploy to ${regionName(v('region'))}`
    case 'alliance_buy': return `buy the alliance with ${ALLIANCE_BY_ID[v('id')]?.name ?? cap(v('id'))}`
    case 'assign': return `make the Crown Commander of the ${regionName(v('army'))} Army`
    case 'appoint': return `appoint ${nm(s, Number(a.who))} Commander of the ${regionName(v('army'))} Army`
    case 'transfer_writer': return `move ${a.owner === s.crown?.seat ? 'a Crown writer' : `a writer of ${nm(s, Number(a.owner))}`} from ${regionName(v('from'))} to ${regionName(v('to'))}`
    case 'transfer_ship': return `move ${a.kind === 'company' ? 'a Company ship' : a.kind === 'extra' ? 'an extra ship' : `the ship ${v('ship')}`} from ${SEAS[v('from')] ?? v('from')} to ${SEAS[v('to')] ?? v('to')}`
    case 'transfer': return `move ${a.kind === 'regiment' ? 'a regiment' : 'an officer'} from the ${regionName(v('from'))} Army to the ${regionName(v('to'))} Army`
    case 'events_defend': return `exhaust ${plural(Array.isArray(a.pieces) ? a.pieces.length : 0, 'Army piece')} to defend ${regionName(v('region'))}`
    case 'parl_war_ship': return `send back ${itemWords(s, a.item)} (War Against France)`
    case 'parl_war_army': return `send back ${itemWords(s, a.item)} (War Against France)`
    case 'fit': return `fit the ship ${v('ship')} in ${SEAS[v('zone')] ?? v('zone')}`
    case 'buy': return `buy a Company ship for ${SEAS[v('zone')] ?? v('zone')}`
    case 'lease': return `lease a ship into ${SEAS[v('zone')] ?? v('zone')}`
    default: {
      const { type, player: _p, ...rest } = a
      const bits = Object.values(rest).map((x) => itemWords(s, x))
      return `${cap(type).toLowerCase()}${bits.length ? ` ${bits.join(', ')}` : ''}`
    }
  }
}

interface FavorLine { text: string; n: number }
/** Favors the humans can use in this window right now (exact cube amounts from the engine). Empty on any failure. */
function favorLines(s: GameState, window: string, data: Record<string, unknown>, actors: PlayerId[], done: string[]): FavorLine[] {
  try {
    const copy = structuredClone(s)
    const g = new Game(copy)
    const ctx = { g, window, pending: copy.crown?.held ?? null, data, mods: copy.crown?.mods[window] ?? {} }
    const seen = new Map<string, FavorLine>()
    for (const o of offersFor(ctx, actors, done)) {
      const text = (FAVORS[o.favor.id]?.text ?? cap(o.favor.id)).replace(/^\[[^\]]*\]\s*/, '')
      if (!seen.has(text)) seen.set(text, { text, n: o.n })
    }
    return [...seen.values()]
  } catch {
    return []
  }
}

const crownFavor: GuideFn = (s, p) => {
  const d = p.data as { window?: string; actors?: PlayerId[]; done?: string[]; data?: Record<string, unknown> }
  const window = str(d.window)
  const actors = d.actors ?? (s.crown?.humans ?? [])
  const info = windowInfo(window)
  const cr = s.crown
  const two = actors.length > 1
  const lead = p.player ?? actors[0] ?? 0
  const names = actors.map((a) => nm(s, a))
  const mine = actors.map((a) => `${nm(s, a)} holds ${cr?.cubes.humans[a] ?? 0}`)
  const offers = favorLines(s, window, d.data ?? {}, actors, d.done ?? [])
  const pay = offers.filter((o) => o.n < 0)
  const earn = offers.filter((o) => o.n >= 0)
  const heldKind = cr?.held?.kind
  let intent = ''
  try {
    const pv = previewCrownDecision(s)
    if (pv?.ask) intent = ` As things stand its rules give ${pv.ask.length} equally good options, so a free choice comes up next.`
    else if (pv?.action) intent = ` As things stand it will ${crownDoes(s, pv.action)}.`
  } catch { /* the preview is only a courtesy */ }
  const heldPrompt = cr?.held ? humanize(cr.held.prompt.replace(/\bPlayer (\d+)\b/g, (_m, n: string) => nm(s, Number(n)))) : ''
  const offerText = [
    pay.length ? `To make the Crown do something, ${two ? 'a player' : 'they'} can pay cubes (red favors), such as: ${list(pay.slice(0, 3).map((o) => `"${o.text}" (costs ${plural(-o.n, 'cube')})`))}.` : '',
    earn.length ? `To earn cubes, ${two ? 'a player' : 'they'} can help the Crown (blue favors), such as: ${list(earn.slice(0, 3).map((o) => `"${o.text}" (earns ${plural(o.n, 'cube')})`))}.` : '',
  ].filter(Boolean).join(' ')
  return {
    who: two
      ? `${names.join(' and ')} (either may act; ${cr?.button !== null && cr?.button !== undefined ? `${nm(s, cr.button)} holds the Player Button` : 'the Button holder wins ties'})`
      : `${nm(s, lead)}, dealing with the Crown`,
    what: `${info.title}: ${info.about} ${heldPrompt ? `The Crown is about to decide: ${heldPrompt}.` : ''}${intent} Promise cubes now: the Crown holds ${cr?.cubes.crown ?? 0}; ${list(mine)}. ${offerText || 'No favor can be afforded right now.'} The only other choice is to decline: no favor.`.replace(/\s+/g, ' ').trim(),
    why: 'In a game with the Crown, the Crown is run by a fixed Handbook rather than by a player, and promise cubes are the only way to steer it. There are exactly 12 cubes: you pay cubes to make the Crown do something (red favors), and you earn them back by doing something useful for it (blue favors). You can never use a favor you cannot fully pay (rulebook p46).',
    tip: 'Cubes are scarce and only come back by helping the Crown, so spend them where its default choice would really hurt you. The window stays open until everybody who can act has declined in a row.',
    next: heldKind
      ? `Once everyone declines, the Crown makes its decision (${windowInfo(heldKind).title.toLowerCase()}) with any changes you paid for, and play moves on.`
      : 'Once everyone declines, the game carries on with the step that opened this window.',
  }
}

const crownChoose: GuideFn = (s, p) => {
  const d = p.data as { kind?: string; candidates?: Action[] }
  const cands = d.candidates ?? []
  const two = s.crown?.mode === 'two'
  const shown = cands.slice(0, 4).map((c) => crownDoes(s, c))
  const question = /^The Crown is indifferent/.test(p.prompt)
    ? `The Crown is torn between several equally good options (${windowInfo(str(d.kind)).title.toLowerCase()})`
    : humanize(p.prompt.replace(/\bPlayer (\d+)\b/g, (_m, n: string) => nm(s, Number(n)))).replace(/[.:!]+$/, '')
  return {
    who: `${nm(s, actor(s, p))}, choosing for the Crown`,
    what: `${question}. The Crown's Handbook cannot tell its ${cands.length} options apart, so ${nm(s, actor(s, p))} picks the one the Crown will carry out: ${listOr(shown)}${cands.length > shown.length ? `, or ${cands.length - shown.length} more` : ''}.`,
    why: `When the Crown faces several equally good options, the soloist (or the player holding the Player Button) makes a free choice for it (rulebook p46).${two ? ' In a two-player game the Button holder chooses and then passes the Button to the other player (p44).' : ''}`,
    tip: 'This choice is yours to use: pick the option that helps you most or hurts your rivals, since the Crown will not mind.',
    next: 'The Crown carries out the chosen option immediately and the game continues.',
  }
}

// ───────────────────────────── cards: blackmail ─────────────────────────────
function blackmailEffect(s: GameState, id: string, args: Record<string, unknown>): string {
  switch (id) {
    case 'bm_prime_ministers_ear': return `swaps two neighbouring markers on the Power track (positions ${num(args.a) + 1} and ${num(args.b) + 1})`
    case 'bm_company_fraud': return 'lets its player skim the Company: they roll a die for each office they hold and take twice the highest roll out of the Company Balance (never more than it holds)'
    case 'bm_letters_of_introduction': return 'gives its player extra retirement discounts equal to those on the other players\' spouses'
    case 'bm_scandal_leadenhall_street':
    case 'bm_scandal_in_india': {
      const o = str(args.office)
      return o ? `forces the ${officeName(o)} to give up the office without a retirement` : 'forces an officeholder out of their office without a retirement'
    }
    case 'bm_hiring_preference': return 'forces the hiring player to choose its player for the office being filled'
    case 'bm_envoy_to_the_mughals': return `moves the Elephant to ${args.region ? regionName(str(args.region)) : 'a region of its player\'s choice'} and pays its player the value of the highest open order there`
    case 'bm_mercantile_connection': return 'forces a President or firm to reroll a Trade roll with half as many dice'
    case 'bm_diplomatic_connection': return 'forces a Commander to reroll a Deploy roll with half as many dice'
    default: return BLACKMAIL[id]?.text ? 'has a one-time effect described on the card' : 'has a one-time effect'
  }
}

const cardsCancel: GuideFn = (s, p) => {
  const d = p.data as { player: PlayerId; id: string; args?: Record<string, unknown>; queue?: PlayerId[] }
  const me = actor(s, p)
  const caster = nm(s, d.player)
  const card = cardName(d.id)
  const others = (d.queue ?? []).filter((x) => x !== me).length
  return {
    who: who(s, me, 'A holder of Man on the Inside'),
    what: `${caster} has just played the blackmail card ${card}, which ${blackmailEffect(s, d.id, d.args ?? {})}. ${nm(s, me)} holds Man on the Inside and may cancel it. If they cancel, ${card} does nothing and is taken face up into ${poss(nm(s, me))} play area next to the used Man on the Inside. If they pass, ${others > 0 ? 'the next player holding that card is asked; if nobody cancels, ' : ''}the card takes effect.`,
    why: 'Blackmail cards are one-time tricks that others can only stop with Man on the Inside (rulebook p12). Both cards still count for Power at the end of the game, whether face up or face down.',
    tip: 'Cancelling spends your Man on the Inside, so save it for a card that really hurts you or a friend.',
    next: 'The game resumes exactly where it paused, with the card either cancelled or resolved.',
  }
}

const cardsReroll: GuideFn = (s, p) => {
  const d = p.data as { kind?: string; actor?: PlayerId; dice?: number; card?: string }
  const me = actor(s, p)
  const trade = d.kind !== 'deploy'
  const dice = num(d.dice)
  const half = Math.floor(dice / 2)
  const target = nm(s, d.actor)
  const card = cardName(str(d.card, trade ? 'bm_mercantile_connection' : 'bm_diplomatic_connection'))
  return {
    who: who(s, me, `A holder of ${card}`),
    what: `${target} has just rolled ${plural(dice, 'die', 'dice')} for a ${trade ? 'Trade' : 'Deploy'} check. ${nm(s, me)} may play ${card} to force ${target} to throw that roll away and roll again with only ${plural(half, 'die', 'dice')}${half === 0 ? ', which counts as a failure' : ''}. The new result replaces the old one, even if it is better.`,
    why: `${card} is a one-time blackmail card played right after a check (rulebook p12). Fewer dice means fewer chances of a success (a die succeeds on a 1 or 2; roughly ${tradeChance(dice)}% to get at least one with ${plural(dice, 'die', 'dice')}, ${tradeChance(half)}% with ${half}).`,
    tip: `Playing it makes sense when ${target} probably succeeded and you gain from them failing; if the roll already failed, rerolling can only help them.`,
    next: `If played, ${target} rerolls and the ${trade ? 'Trade' : 'Deploy'} continues with the new result; if everyone passes, the first result stands.`,
  }
}

const cardsFraud: GuideFn = (s, p) => {
  const me = actor(s, p)
  const held = (Object.keys(s.offices) as OfficeId[]).filter((o) => s.offices[o].holder === me && s.offices[o].inPlay)
  const n = held.length
  const bal = s.company.balance
  const ev = expectedMax(Math.max(1, n)) * 2
  const queue = ((p.data as { queue?: PlayerId[] }).queue ?? []).length
  return {
    who: who(s, me, 'A holder of Company Fraud'),
    what: `The Revenue phase is about to start. ${nm(s, me)} holds ${n === 0 ? 'Company Fraud but no office' : `${plural(n, 'office')} (${list(held.map(officeName))})`}. If they play Company Fraud, they roll ${plural(n, 'die', 'dice')}, the Company Balance (now ${gbp(bal)}) falls by twice the highest roll (but not below zero) and they take the same amount from the bank${n > 0 ? `. At best they take ${gbp(Math.min(bal, 12))}; a typical roll is worth about ${gbp(Math.round(Math.min(bal, ev)))}` : ''}.`,
    why: 'Company Fraud is a one-time blackmail card played at the start of Revenue (rulebook p12), before the Company pays its expenses. The money comes out of the Company Balance that every shareholder depends on.',
    tip: 'A lower Balance can force emergency loans and a drop in Standing for everyone, you included. It is safest when the Balance is comfortably above the expenses.',
    next: queue > 0
      ? 'Other holders of the card are asked next, then firms pay their expenses and dividends and the Company pays its own expenses.'
      : 'Firms then pay their expenses and dividends, and the Company pays its expenses and checks its Expectations.',
  }
}

const cardsScandalTake: GuideFn = (s, p) => {
  const me = actor(s, p)
  const id = str((p.data as { card?: string }).card, 'bm_scandal_leadenhall_street')
  const targets = scandalOffices(s, id)
  const india = id === 'bm_scandal_in_india'
  const lines = targets.map((o) => `${officeName(o)} (${nm(s, s.offices[o].holder)})`)
  return {
    who: who(s, me, 'The player who just took the card'),
    what: `${nm(s, me)} has taken ${cardName(id)} from the London Season Display. They may play it right now to force ${india ? 'a President or Governor' : 'an officeholder who is not a President or Governor'} out of office with no retirement${lines.length ? `: ${list(lines)}` : ''}, or keep it face down for later.`,
    why: 'A scandal can be played the moment it is taken, or at any later time once the Revenue phase of a turn is over (card text). The victim loses the office and its income without the usual retirement payoff.',
    tip: 'Keeping it hides who might be targeted, and it still counts toward Power. Playing now is best when an office would change hands to your benefit in this turn\'s hiring.',
    next: 'The London Season continues with the next player who takes or discards a card.',
  }
}

const cardsForceTrade: GuideFn = (s, p) => {
  const me = actor(s, p)
  const spouse = str((p.data as { spouse?: string }).spouse)
  const items = offending(s, me)
  const parts: string[] = []
  const count = (k: string): number => items.filter((i) => i.kind === k).length
  if (count('workshop')) parts.push(plural(count('workshop'), 'workshop'))
  if (count('shipyard')) parts.push(plural(count('shipyard'), 'shipyard'))
  if (count('blackmail')) parts.push(plural(count('blackmail'), 'face-down blackmail card'))
  const shares = items.filter((i) => i.kind === 'share').length
  if (shares) parts.push('Company shares')
  const name = PRESTIGE[spouse]?.name ?? cardName(spouse)
  return {
    who: who(s, me, 'The player whose new spouse forbids something'),
    what: `${nm(s, me)} married ${name}, who does not allow them to own ${parts.length ? list(parts) : 'certain items'}. ${items.length === 0 ? 'Nothing forbidden is left, so they can confirm and move on.' : 'They must get rid of every such item: trade it to another player (use the trade tools to negotiate) or discard it.'}`,
    why: 'Most spouses add victory points but carry a restriction for the rest of the game; anything the spouse forbids must be traded or discarded right after taking them (rulebook p12).',
    tip: 'Trading is better than discarding: another player will usually pay something for a workshop, shipyard or share. Discarding is permanent.',
    next: 'Once nothing forbidden remains, the London Season carries on where it paused.',
  }
}

const PROMISE_TEXT = (g: string): Record<string, string> => ({
  take_2_or_less: `take up to £2 from ${g}`,
  take_london_card: `take a card from the London Season Display on ${poss(g)} turn`,
  officeholder_bonus: `take ${poss(g)} officeholder bonus`,
  vote_with_enterprises: `vote with ${poss(g)} enterprises`,
  consent_nepotism: `have ${poss(g)} consent to nepotism waived`,
})
const cardsPromiseChoose: GuideFn = (s, p) => {
  const me = actor(s, p)
  const calls = ((p.data as { calls?: Action[] }).calls ?? [])
  const lines = calls.map((c) => {
    const card = s.promises.find((x) => x.id === c.id)
    return `${nm(s, c.player)} wants to ${card ? PROMISE_TEXT(nm(s, me))[card.kind] ?? 'cash in a promise' : 'cash in a promise'}`
  })
  return {
    who: who(s, me, 'The guarantor of several called promises'),
    what: `Several players called in ${poss(nm(s, me))} promise cards at the same moment, and ${nm(s, me)} (with ${gbp(s.players[me]!.cash)}) cannot honour them all: ${list(lines)}. They choose which one to fulfil first; the others follow if they still can.`,
    why: 'A promise card is a deal one player guarantees to another, and the holder can call it in at any time (rulebook p8). When several are called at once and cannot all be met, the guarantor chooses which to honour.',
    tip: 'Honour the one that costs you least or that helps a friend; the rest are fulfilled afterwards only if you can still afford them.',
    next: 'The chosen promise is paid at once, any others that still can be are paid, and the interrupted step resumes.',
  }
}

// ───────────────────────────── firms (Deregulation) ─────────────────────────────
const firmOfPlayer = (s: GameState, id: PlayerId): FirmState | null => s.players[id]?.firm ?? null
const ZONE_NAME: Record<string, string> = { W: 'the Arabian Sea (Bombay)', S: 'the Southern Indian Ocean (Madras)', E: 'the Bay of Bengal (Bengal)' }

const firmsAction: GuideFn = (s, p) => {
  const me = actor(s, p)
  const f = firmOfPlayer(s, me)
  const can: string[] = []
  try {
    const g = new Game(structuredClone(s))
    const types = new Set(phaseProposals(g, me).map((a) => a.type))
    if (types.has('form_firm')) can.push('form a firm of their own (£5 goes into its London treasury and they become its manager)')
    if (types.has('invest')) can.push('invest in a firm (needs the manager\'s consent; £5 goes into that firm and they get a firm share)')
    if (types.has('takeover')) can.push('try a hostile takeover of a firm (needs a majority of its shares to agree)')
    if (types.has('fit_ship')) can.push(`fit a ship from a shipyard for £${shipCost(s)}`)
    if (types.has('buyback')) can.push('buy back a player-owned Company ship')
    if (types.has('merge')) can.push('merge with another firm')
    if (types.has('dissolve')) can.push('dissolve their firm (every shareholder must agree)')
  } catch { /* fall through to the generic wording */ }
  const weak = companyIsWeak(s)
  const sharesOk = matureTradableShares(s, me)
  const funding = weak
    ? 'Company shares cannot be used to form or fund a firm while the Standing or Debt marker sits on a lined (weak) space.'
    : `Funding an investment means handing back one Company share (${plural(sharesOk, 'eligible share')} now) or flipping an uninvested workshop.`
  const firmLine = f
    ? ` Their firm has ${gbp(f.london)} in London and ${gbp(f.india)} in India, ${plural(f.shares.length, 'share')}, ${plural(firmShipNames(s, me).length, 'ship')}; expenses of ${gbp(firmExpenses(s, f).total)} fall due in Revenue.`
    : ' They do not manage a firm yet.'
  return {
    who: who(s, me, 'A player in the Firm Investments step'),
    what: `${nm(s, me)} may act or pass.${firmLine} ${can.length ? `They can: ${list(can)}.` : 'Nothing is possible for them right now, so passing is the only move.'} ${funding}`.trim(),
    why: 'With Deregulation, families can run private firms that trade in India independently of the Company and give shareholders another way to score (rulebook p37-39). Each firm share is worth the firm\'s Value in victory points at the end, so a bad firm costs points.',
    tip: 'Pass if nothing clearly pays off: a Company share handed back stops earning dividends and its end-of-game points. Passing does not lock you out, since you act again if anyone else does something.',
    next: 'Players keep taking turns, clockwise from the Prime Minister, until all have passed in a row. Then every firm manager secretly picks a strategy, and the Hiring phase begins.',
  }
}

const firmsStrategy: GuideFn = (s, p) => {
  const me = actor(s, p)
  const f = firmOfPlayer(s, me)
  const ships = f ? firmShipNames(s, me).length : 0
  const london = f?.london ?? 0
  const exp = f ? firmExpenses(s, f).total : 0
  const zones = Object.entries(ZONE_NAME).map(([, n]) => n)
  return {
    who: who(s, me, 'A firm manager'),
    what: ships > 0
      ? `${nm(s, me)} secretly chooses where their firm trades (${listOr(zones)}) and how much of its ${gbp(london)} London treasury to bid, or chooses Hobnob. The bid is rolled as that many dice when that Presidency starts operating: each die succeeds on a 1 or 2 (about ${tradeChance(3)}% for £3, ${tradeChance(5)}% for £5), at least one success is needed to trade, and the money is spent either way. The firm has ${plural(ships, 'ship')}, so it can fill up to ${ships + 1} orders. Expenses of ${gbp(exp)} still fall due in Revenue.`
      : `${poss(nm(s, me))} firm has no ship, so it cannot trade. The only choice is Hobnob: no trade and no dividends this turn, but expenses of ${gbp(exp)} must still be paid, and the firm keeps its old dividend record for special retirements.`,
    why: 'All managers choose at the same time and in secret, and strategies are revealed when each Presidency begins operating (rulebook p40). A firm gets one trade attempt per turn, so the bid must be big enough.',
    tip: 'Do not bid so much that the London treasury cannot cover expenses; the trade income lands in the India treasury and pays expenses first. Hobnob is safe but earns nothing.',
    next: 'When every manager has chosen, the Hiring phase begins; strategies stay hidden until the Presidency operations.',
  }
}

function proposalWords(s: GameState, a: Action, consenter: PlayerId): { what: string; why: string; tip: string; role: string } {
  const prop = nm(s, a.player)
  const firmName = (m: unknown): string => `${poss(nm(s, Number(m)))} firm`
  const via = (v: unknown): string => (v === 'workshop' ? 'flipping one of their workshops to its invested side' : 'handing back one of their Company shares')
  switch (a.type) {
    case 'invest': return {
      role: 'The firm\'s manager',
      what: `${prop} wants to invest in ${firmName(a.firm)} by ${via(a.via)}. If the manager consents, £5 goes into the firm's London treasury and ${prop} receives a new firm share.`,
      why: 'Investments need the consent of the firm\'s manager (rulebook p38). More shares spread future dividends but also raise the firm\'s yearly expenses.',
      tip: 'Say yes when you want the cash and are happy to share dividends; a firm is limited to 10 shares, and more shares also mean larger expenses.',
    }
    case 'emergency_invest': return {
      role: 'The player asked to fund the firm',
      what: `${firmName(a.manager)} cannot pay its expenses. ${nm(s, Number(a.investor))} is asked to rescue it by ${via(a.via)}: £5 goes toward the bills and the investor gets a firm share, but the firm's Value drops by one step.`,
      why: 'A firm that cannot pay its expenses must take emergency investments, merge or dissolve; any cash left over after the bills is lost (rulebook p41).',
      tip: 'Only agree if the firm is worth saving: each rescue lowers its Value, and a dissolved firm costs its shareholders a victory point per share.',
    }
    case 'fit_ship': {
      const e = s.enterprises[str(a.yard)]
      const ship = e?.ship ?? str(a.yard).replace(/^ship:/, '')
      return {
        role: 'The shipyard owner',
        what: `${poss(prop)} firm wants to fit the ship ${ship} on the shipyard owned by ${nm(s, e?.owner ?? consenter)}, paying £${shipCost(s)} from its London treasury (to the bank).`,
        why: 'Unlike the Company, a firm can only fit a ship on a shipyard with the shipyard owner\'s consent (rulebook p39).',
        tip: 'A fitted ship also earns its owner £1 in the Bonuses phase, so consenting is usually good for the shipyard owner too.',
      }
    }
    case 'buyback': return {
      role: 'The ship\'s owner',
      what: `${poss(prop)} firm wants to buy back the Company ship ${str(a.ship)} from its owner: £2 if the ship is fatigued, £3 if not, paid out of the firm's London treasury into the Manager of Shipping's treasury.`,
      why: 'A firm can only take over a player-owned ship in the Company with its owner\'s consent (rulebook p39).',
      tip: 'The ship then leaves the Company\'s fleet, so the Company loses a ship that it could trade with.',
    }
    case 'takeover': {
      const c = fx(s).consent
      const f = firmOf(s, Number(a.firm))
      const held = f ? sharesIn(f, consenter) : 0
      const yes = c ? c.base + c.yes.reduce((n, x) => n + (c.weights[x] ?? 0), 0) : 0
      return {
        role: 'A shareholder of the firm',
        what: `${prop} proposes a hostile takeover of ${firmName(a.firm)}, which would make ${prop} its manager and give them the firm's cash, ships and shares. ${nm(s, consenter)} holds ${held} of its ${f?.shares.length ?? 0} shares.${c ? ` Shares in favour so far: ${yes} of ${c.total}; more than half are needed.` : ''}`,
        why: 'A player who manages no firm may take one over if holders of a majority of its shares agree (rulebook p39).',
        tip: 'Agree if the new manager will run the firm better; refusing is safe if you trust the current manager.',
      }
    }
    case 'merge': {
      const mgrs = Array.isArray(a.firms) ? a.firms.map((m) => `${poss(nm(s, Number(m)))} firm`) : []
      return {
        role: 'A shareholder of the firms',
        what: `${prop} proposes merging ${list(mgrs)} into one firm: the highest-Value firm survives and absorbs the others' cash, ships and shareholders. If the result would exceed 10 shares, the excess shares are returned.`,
        why: 'Every shareholder of every firm involved must agree to a negotiated merger (rulebook p39).',
        tip: 'Merging pools treasuries and splits future dividends among more shares; refuse if your own firm is strong on its own.',
      }
    }
    case 'emergency_merge': return {
      role: 'A shareholder of the firms',
      what: `${firmName(a.manager)} cannot pay its expenses and proposes an emergency merger with ${firmName(a.partner)}. The partner pays its own bills first and then the merged firm covers the other's.`,
      why: 'A firm facing dissolution may merge with one other firm, with every shareholder\'s consent (rulebook p41).',
      tip: 'A merger saves the failing firm\'s shares from Debtor\'s Prison but burdens the partner with its bills.',
    }
    case 'dissolve': return {
      role: 'A shareholder of the firm',
      what: `${prop} proposes dissolving ${firmName(a.firm)}. Its shares would go to Debtor's Prison (each costs its owner 1 victory point), its ships return to their shipyards and the firm's cash is lost.`,
      why: 'A firm may be dissolved only if every shareholder consents (rulebook p37, p41).',
      tip: 'Refuse unless the firm is truly hopeless; dissolution costs each owner a point per share.',
    }
    case 'dividend': {
      const forgo = (a.forgo ?? {}) as Record<string, number>
      const mine = forgo[String(consenter)] ?? 0
      return {
        role: 'A shareholder who would forgo pay',
        what: `${prop} proposes ${plural(num(a.count), 'dividend')} so that the firm's India treasury can be emptied exactly. ${nm(s, consenter)} would give up ${gbp(mine)} of dividend money that they would normally receive.`,
        why: 'Any shareholder may choose not to be paid for some dividends, if the manager agrees (rulebook p42); the total paid out sets the cap for the shareholders\' special retirement.',
        tip: 'Agree if you value the larger special retirement; refuse if you want your cash.',
      }
    }
    default: return { role: 'A player asked to consent', what: `${prop} proposes: ${humanize(actionText(s, a))}.`, why: 'Firm decisions that affect other players need their consent (rulebook p38-39).', tip: 'Consent only if the result helps you.' }
  }
}

const firmsConsent: GuideFn = (s, p) => {
  const me = actor(s, p)
  const d = p.data as { proposal?: Action }
  const a: Action = d.proposal ?? { type: 'unknown', player: me }
  const w = proposalWords(s, a, me)
  return {
    who: who(s, me, w.role),
    what: `${w.what} ${nm(s, me)} must answer: consent or refuse.`,
    why: w.why,
    tip: w.tip,
    next: 'If the needed consents are given, the proposal happens at once; if anyone refuses, nothing changes. Then the Firm Investments (or Revenue) step carries on.',
  }
}

const firmsEmergency: GuideFn = (s, p) => {
  const me = actor(s, p)
  const d = p.data as { expenses?: number; available?: number }
  const exp = num(d.expenses)
  const have = num(d.available)
  const short = Math.max(0, exp - have)
  const f = firmOfPlayer(s, me)
  const holders = f ? holdersOf(f).map((h) => `${nm(s, h)} ${sharesIn(f, h)}`) : []
  return {
    who: who(s, me, 'A firm manager in trouble'),
    what: `${poss(nm(s, me))} firm owes ${gbp(exp)} in expenses (£1 per ship plus £1 per share or its Value, whichever is higher) but has only ${gbp(have)} across both treasuries, so it is short by ${gbp(short)}. Options: take emergency investments from players (£5 each, so about ${Math.ceil(short / 5)} needed; each lowers the firm's Value by one and any leftover is lost), propose a merger with another firm, or dissolve${f ? `, which sends ${plural(f.shares.length, 'share')} to Debtor's Prison (-1 victory point each: ${list(holders)})` : ''}.`,
    why: 'A firm that cannot pay its expenses must be rescued or dissolved (rulebook p41). Workshops that were invested in a dissolved firm stay on their invested side for the rest of the game.',
    tip: 'Rescue it yourself if you can: you give up a Company share or workshop but save the firm. Dissolving is a last resort because every owner loses a point per share.',
    next: 'Once the bills are paid, the firm may pay dividends from its India treasury; then the next firm settles, and finally the Company pays its own expenses.',
  }
}

const firmsDividend: GuideFn = (s, p) => {
  const me = actor(s, p)
  const f = firmOfPlayer(s, me)
  const india = num((p.data as { india?: number }).india, f?.india ?? 0)
  const shares = num((p.data as { shares?: number }).shares, f?.shares.length ?? 0)
  const per = shares + 1
  const max = Math.floor(india / per)
  const holders = f ? holdersOf(f).map((h) => `${nm(s, h)} (${plural(sharesIn(f, h), 'share')})`) : []
  return {
    who: who(s, me, 'A firm manager'),
    what: `${poss(nm(s, me))} firm has ${gbp(india)} of trading income in its India treasury and has paid its expenses. Each dividend costs ${gbp(per)} (£1 for every firm share${f ? ` held by ${list(holders)}` : ''} plus £1 for the manager), so up to ${max} full ${max === 1 ? 'dividend' : 'dividends'} can be paid. Some options have shareholders forgo a payment (their consent is asked) so the treasury is emptied exactly. Whatever stays in the India treasury is then moved to the London treasury.`,
    why: 'The total paid out is recorded on the firm\'s dividend marker and caps every shareholder\'s special retirement; a firm that pays nothing is Disreputable and cannot be used for one (rulebook p37, p42).',
    tip: 'Dividends turn firm money into family cash. Money moved to London can only pay firm expenses and ships, never your family.',
    next: 'The firm\'s leftover India cash moves to London, the next firm settles its expenses and dividends, and then the Company pays its own expenses.',
  }
}

// ───────────────────────────── Revenue, Upkeep, Events ─────────────────────────────
const econDividends: GuideFn = (s, p) => {
  const me = actor(s, p)
  const d = p.data as { cost?: number; max?: number }
  const cost = num(d.cost, totalShares(s))
  const max = num(d.max)
  const { standing, exp } = standingAndExpectation(s)
  const needed = Math.floor(exp / Math.max(1, cost)) + 1
  const mine = sharesOf(s, me)
  const enth = standing >= STANDING.max
    ? `Standing is already at its top, so paying dividends cannot raise it further.`
    : needed <= max
      ? `Paying ${plural(needed, 'dividend')} or more (over the Expectations value of ${gbp(exp)}) also raises Standing by one step (Public Enthusiasm).`
      : `Even the most the Balance allows (${plural(max, 'dividend')}, ${gbp(max * cost)}) would not top the Expectations value of ${gbp(exp)}, so Standing will not rise.`
  return {
    who: who(s, me, 'The Chairman'),
    what: `${nm(s, me)}, as Chairman, decides how many dividends the Company pays (0 to ${max}). Each costs ${gbp(cost)} from the Company Balance (now ${gbp(s.company.balance)}), one pound for every Company share, the Chairman's own included, and pays every family £1 per share it holds. ${nm(s, me)} holds ${plural(mine, 'share')} and would receive ${gbp(mine)} per dividend. ${enth}`,
    why: 'Dividends are how families take money out of the Company, but the Balance is also what pays next turn\'s expenses and meets Expectations (rulebook p27).',
    tip: 'Pay dividends from a surplus, not from the money the Company will need for expenses; unspent Balance carries over to the next turn.',
    next: 'Revenue ends and Events in India begins: the storm die is rolled and event tiles strike.',
  }
}
const econDividendsFocus: FocusFn = () => onlyKnown(['tracks.balance', 'tracks.standing', 'court.chairman', 'phase.revenue'])

const econRoyalProtection: GuideFn = (s, p) => {
  const me = actor(s, p)
  const d = p.data as { loans?: number; shortfall?: number }
  const loans = num(d.loans)
  const short = num(d.shortfall)
  const { standing, exp } = standingAndExpectation(s)
  const hit = loans >= 3 ? 2 : 1
  const debtAfter = Math.min(DEBT.max, s.company.debt + loans)
  return {
    who: who(s, me, 'The Chairman'),
    what: `The Company cannot pay its expenses: it is ${gbp(short)} short, which would force ${plural(loans, 'emergency loan')}. ${nm(s, me)} may discard the Royal Protection law to avoid them: no loans, no Debt, the remaining expenses are cancelled and the Balance drops to zero. Otherwise the Company takes the loans: Debt rises from ${s.company.debt} to ${debtAfter}, and Standing falls by ${hit} (Public Embarrassment). Either way the Balance ends at £0, which is below the Expectations value of ${gbp(exp)}, so the next check lowers Standing by one more: ${hit + 1} steps in all with the loans, 1 step if Royal Protection is discarded.`,
    why: 'Emergency loans raise Debt, which is an expense every turn, and lower Standing; if Standing reaches the bottom the Company fails (rulebook p27). Royal Protection avoids the loans once, but the Expectations check still applies.',
    tip: 'Discarding uses up the law for good. It is worth it when Debt is already high or Standing is close to failing.',
    next: 'The Company checks Expectations, and then the Chairman may pay dividends if any Balance remains.',
  }
}
const econRoyalFocus: FocusFn = () => onlyKnown(['tracks.balance', 'tracks.debt', 'tracks.standing'])

const econUpkeep: GuideFn = (s, p) => {
  const me = actor(s, p)
  const d = p.data as { owed?: number; cash?: number; have?: number[] }
  const owed = num(d.owed)
  const cash = num(d.cash, s.players[me]?.cash ?? 0)
  const have = d.have ?? []
  const rows = have
    .map((n, i) => ({ n, i }))
    .filter((r) => r.n > 0)
    .map((r) => `${plural(r.n, 'member')} on the ${PRIZES[r.i]?.vp ?? '?'}-point prize (upkeep £${PRIZES[r.i]?.upkeep ?? 0} each)`)
  const last = s.turn >= s.finalTurn
  return {
    who: who(s, me, 'A family that cannot pay its upkeep'),
    what: `${nm(s, me)} owes ${gbp(owed)} in upkeep for family members living on prizes but has only ${gbp(cash)}: ${list(rows)}. They choose which members to keep (paying for them); the rest leave their prize and cost ${nm(s, me)} the victory points of that prize.`,
    why: 'Each family member on a prize must be paid for every turn; one who is not paid goes back to the supply and the family loses that prize\'s victory points (rulebook p36). Players can transfer cash at any time, so a loan from another player could avoid the loss.',
    tip: 'Keep the prizes with the most victory points per pound of upkeep. Negotiate for a loan before choosing if the points at stake are large.',
    next: last
      ? 'After all upkeep is settled, this is the final turn, so the game goes straight to Final Scoring.'
      : 'After all upkeep is settled, writers, ships and armies refresh and the next turn begins.',
  }
}
const econUpkeepFocus: FocusFn = () => onlyKnown(['prizes', 'pensioners'])

function defenderRole(s: GameState, pres: Presidency, pid: PlayerId): string {
  if (s.armies[pres].commander === pid) return `Commander of the Army of ${regionName(pres)}`
  if (s.offices.military_affairs.holder === pid) return 'Manager of Military Affairs (standing in for the missing Commander)'
  return 'Chairman (standing in for the missing Commander)'
}
const eventsDefend: GuideFn = (s, p) => {
  const me = actor(s, p)
  const d = p.data as { presidency?: Presidency; attacks?: (Attack & { strength?: number })[] }
  const pres = (d.presidency ?? 'bengal') as Presidency
  const attacks = d.attacks ?? []
  const army = s.armies[pres]
  const ready = army.pieces.filter((x) => !x.exhausted)
  const readyStrength = ready.reduce((n, x) => n + (x.kind === 'alliance' ? ALLIANCE_BY_ID[x.id]?.strength ?? 1 : 1), 0)
  const kindWord = (a: Attack): string => (a.kind === 'foreign' ? 'a Foreign Invasion' : a.kind === 'invasion' ? `an Invasion${a.by ? ` from ${regionName(a.by)}` : ''}` : a.kind === 'rebellion' ? 'a Rebellion' : 'a Rebellion over unrest')
  const lines = attacks.map((a) => `${regionName(a.region)} faces ${kindWord(a)} of strength ${attackStrength(s, a)}`)
  const strongest = Math.max(0, ...attacks.map((a) => attackStrength(s, a)))
  return {
    who: who(s, me, defenderRole(s, pres, me)),
    what: `The Army of ${regionName(pres)} is attacked: ${list(lines)}. It has ${plural(ready.length, 'ready piece')} worth ${readyStrength} strength in total. ${nm(s, me)} chooses which pieces to exhaust (tire out) for each attack; they must add up to at least the attack's strength (and no more than needed)${readyStrength < strongest ? ', but this Army is too weak for the biggest attack, so every ready piece is exhausted and that region will fall' : ''}.`,
    why: 'If enough strength is exhausted, the attack fails, the unrest is cleared and the Commander gains a trophy. If not, the region is lost: the Commander loses half their trophies, officers may be routed, the Governor is removed, and the Company\'s Standing falls (rulebook p29, p33).',
    tip: 'Exhausted pieces stay tired until Refresh, so another attack on the same Army this turn faces fewer defenders. Use the weakest pieces that meet the strength; officers and strong alliances are better kept for bigger threats.',
    next: 'Any remaining attacks on the Company are resolved next; then the Elephant marches and the Events in India phase continues.',
  }
}
const eventsDefendFocus: FocusFn = (_s, p) => {
  const pres = str((p.data as { presidency?: string }).presidency, 'bengal')
  return onlyKnown([`armies.${pres}`, 'tracks.standing'])
}

// ───────────────────────────── exports ─────────────────────────────
/**
 * Entries owned by this group. Kinds that another group file ALSO wrote an entry for (the Firm Investments trio, Revenue / Upkeep and
 * the Events defence) live in ALT_ENTRIES instead, so that every kind is covered by exactly one entry across the guide files; move one
 * back into ENTRIES (and delete the other file's entry) if you prefer this wording.
 */
export const ENTRIES: GuideEntry[] = polished([
  { kinds: ['crown_favor'], text: crownFavor },
  { kinds: ['crown_choose'], text: crownChoose },
  { kinds: ['cards_cancel_offer'], text: cardsCancel },
  { kinds: ['cards_reroll_offer'], text: cardsReroll },
  { kinds: ['cards_fraud_offer'], text: cardsFraud, focus: () => onlyKnown(['tracks.balance', 'phase.revenue']) },
  { kinds: ['cards_scandal_take'], text: cardsScandalTake, focus: (s, p) => onlyKnown(scandalOffices(s, str((p.data as { card?: string }).card)).map((o) => `offices.${o}.card`)) },
  { kinds: ['cards_force_trade'], text: cardsForceTrade },
  { kinds: ['cards_promise_choose'], text: cardsPromiseChoose },
  { kinds: ['firms_emergency'], text: firmsEmergency, focus: () => onlyKnown(['phase.revenue']) },
  { kinds: ['firms_dividend'], text: firmsDividend, focus: () => onlyKnown(['phase.revenue']) },
])

/** Alternative wording for kinds that guide files of other groups also cover (not part of ENTRIES, see above). */
export const ALT_ENTRIES: GuideEntry[] = [
  { kinds: ['firms_action'], text: firmsAction, focus: () => onlyKnown(['phase.firms']) },
  { kinds: ['firms_strategy'], text: firmsStrategy, focus: () => onlyKnown(['seaZones.W', 'seaZones.S', 'seaZones.E']) },
  { kinds: ['firms_consent'], text: firmsConsent, focus: () => onlyKnown(['phase.firms']) },
  { kinds: ['econ_dividends'], text: econDividends, focus: econDividendsFocus },
  { kinds: ['econ_royal_protection'], text: econRoyalProtection, focus: econRoyalFocus },
  { kinds: ['econ_upkeep'], text: econUpkeep, focus: econUpkeepFocus },
  { kinds: ['events_defend'], text: eventsDefend, focus: eventsDefendFocus },
]
