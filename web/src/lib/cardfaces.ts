// Mapping from engine card ids to the real printed card art (manifest keys), plus the plain-text facts that stay available
// as tooltips / aria / viewer sidebar. Pure functions: usable from views, components and tests. (Owner: cards.)
import { BLACKMAIL, LAWS, OFFICE_DEFS, PRESTIGE, SETUP_CARDS } from '../../../engine/src/data/index.js'
import type { GameState, OfficeId, PlayerId, PromiseCard } from '../../../engine/src/types.js'
import { asset, cardKey, manifestRaw } from './assets.js'
import { familyOfPlayer } from './families.js'
import { cap, officeName } from './format.js'

export type CardKind = 'spouse' | 'enterprise' | 'blackmail' | 'law' | 'office' | 'shipyard' | 'workshop' | 'luxury' | 'promise' | 'setup' | 'firm' | 'unknown'

export const KIND_LABEL: Record<CardKind, string> = {
  spouse: 'Spouse', enterprise: 'Prestige enterprise', blackmail: 'Blackmail', law: 'Law', office: 'Office',
  shipyard: 'Shipyard', workshop: 'Workshop', luxury: 'Luxury', promise: 'Promise', setup: 'Starting position', firm: 'Firm strategy', unknown: 'Card',
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')
/** firm strategy cards: firm_<family>_<w|s|e|hobnob> */
const FIRM_CARD = /^firm_([a-z]+)_(w|s|e|hobnob)$/
const FIRM_SEA: Record<string, string> = { w: 'West Indian Ocean (Arabian Sea, from Bombay)', s: 'South Indian Ocean (from Madras)', e: 'East Indian Ocean (Bay of Bengal, from Bengal)' }
const isShipyardId = (id: string) => id.startsWith('ship:')
const isWorkshopId = (id: string) => id === 'workshop' || id.startsWith('ws:')
const isLuxuryId = (id: string) => id === 'luxury' || id.startsWith('lx:')
const isPromiseId = (id: string) => id.startsWith('promise_')

/** What kind of card is this id? Accepts engine ids (law_*, spouse_*, ent_*, bm_*, office ids), enterprise ids (ship:Name, ws:N, lx:N) and promise_<family>_<kind>. */
export function cardKind(id: string): CardKind {
  const p = PRESTIGE[id]
  if (p) return p.kind === 'spouse' ? 'spouse' : 'enterprise'
  if (BLACKMAIL[id]) return 'blackmail'
  if (LAWS[id]) return 'law'
  if (OFFICE_DEFS[id as OfficeId]) return 'office'
  if (isShipyardId(id)) return 'shipyard'
  if (isWorkshopId(id)) return 'workshop'
  if (isLuxuryId(id)) return 'luxury'
  if (isPromiseId(id)) return 'promise'
  if (FIRM_CARD.test(id)) return 'firm'
  if (/^(\d{4}|long_1710)_(base|extra)_\d+$/.test(id) || id.startsWith('long_1710_')) return 'setup'
  return 'unknown'
}

/** Printed on its side (landscape) cards: the Mini-sized shipyard / workshop / luxury / promise cards. Everything else is portrait. */
export function isLandscape(id: string): boolean {
  const k = cardKind(id)
  return k === 'shipyard' || k === 'workshop' || k === 'luxury' || k === 'promise'
}
/** width / height of the real art for this id (520x813 portrait, 520x341 landscape). */
export const cardAspect = (id: string): number => (isLandscape(id) ? 520 / 341 : 520 / 813)

/** Manifest key of the front face. */
export function faceKey(id: string): string {
  const k = cardKind(id)
  if (k === 'office') return `cards/office_${id}`
  if (k === 'workshop') return 'cards/workshop'
  if (k === 'luxury') return 'cards/luxury'
  if (k === 'promise') return `cards/${id}`
  return cardKey(id)
}

/** Manifest key of the real back, or null when the print has none / it would just repeat the front (shipyards). */
export function backKey(id: string): string | null {
  const k = cardKind(id)
  if (k === 'shipyard') return null
  if (k === 'workshop') return 'cards/back_workshop_invested'
  if (k === 'luxury') return 'cards/back_luxury'
  const front = faceKey(id).replace(/^cards\//, '')
  const map = (manifestRaw('_cards_by_engine_id') as { back_of?: Record<string, string> } | undefined)?.back_of
  const viaManifest = map?.[front]
  if (viaManifest) return `cards/${viaManifest}`
  const guess =
    k === 'blackmail' ? 'back_blackmail' : k === 'spouse' || k === 'enterprise' ? 'back_prestige' : k === 'law' ? (id === 'law_deregulation' ? 'back_deregulation' : 'back_law')
      : k === 'office' ? `back_${front}` : k === 'promise' ? `back_${front}` : null
  return guess ? `cards/${guess}` : null
}
export const hasBack = (id: string): boolean => {
  const b = backKey(id)
  return b !== null && (asset(b) !== undefined || manifestRaw('_cards_by_engine_id') === undefined)
}

// ── promise cards: the engine has no family names; seats take the printed families via lib/families.ts (cosmetic only) ──
export const FAMILY_NAMES = ['hastings', 'benyon', 'paxton', 'larkins', 'walsh', 'sykes'] as const
export type FamilyName = (typeof FAMILY_NAMES)[number]
/** Which printed family a seat plays (the Crown, which has no promise cards of its own, borrows one by seat). */
export function familyOf(s: GameState | null, id: PlayerId): FamilyName {
  const f = familyOfPlayer(s, id).id
  return f === 'crown' ? FAMILY_NAMES[((id % 6) + 6) % 6]! : f
}
export const familyLabel = (f: string): string => cap(f)

export const PROMISE_INFO: Record<PromiseCard['kind'], { name: string; what: string; text: string }> = {
  consent_nepotism: { name: 'Consent for nepotism', what: 'waives their consent when the caller hires their own family', text: 'The guarantor must waive their nepotism veto when the holder hires.' },
  vote_with_enterprises: { name: 'Vote with my enterprises', what: 'lets the caller cast their enterprise votes', text: 'The holder may cast the guarantor’s enterprise votes in Parliament.' },
  officeholder_bonus: { name: 'Officeholder’s bonus', what: 'hands the caller the personal bonus earned from an office this Operation phase', text: 'The guarantor hands over what they earned from their office this Operation.' },
  take_2_or_less: { name: 'Take £2 or less', what: 'pays the caller up to £2 from their cash', text: 'The guarantor must take no more than £2 when making a choice with a cash prize.' },
  take_london_card: { name: 'Take a London card', what: 'lets the caller take a card from the London Season display on their turn', text: 'The guarantor must take a given card from the London Season Display.' },
}
/** The asset id of a promise card as printed: promise_<family>_<kind>. */
export const promiseCardId = (s: GameState | null, p: Pick<PromiseCard, 'guarantor' | 'kind'>): string => `promise_${familyOf(s, p.guarantor)}_${p.kind}`
const promiseParts = (id: string): { family: string; kind: PromiseCard['kind'] } | null => {
  const m = /^promise_([a-z]+)_(.+)$/.exec(id)
  return m && m[2]! in PROMISE_INFO ? { family: m[1]!, kind: m[2] as PromiseCard['kind'] } : null
}

// ── names and rules text ──
const SETUP_SEA: Record<string, string> = { W: 'Western', S: 'Southern', E: 'Eastern' }
/** What a starting-position card gives its family, item by item (the printed card shows it as icons). */
export function setupCardText(id: string): string {
  const c = SETUP_CARDS.find((x) => x.id === id)
  if (!c) return ''
  const text = c.items.map((it) => {
    switch (it.kind) {
      case 'office': return `the office of ${officeName(it.office)}`
      case 'company_share': return 'a Company share'
      case 'cash': return `£${it.amount}`
      case 'prime_minister': return 'the Prime Minister'
      case 'blackmail': return 'a secret blackmail card'
      case 'shipyard': return it.ship === 'unfitted' ? 'a shipyard (ship not yet fitted)' : `a shipyard with its ship fitted in the ${SETUP_SEA[it.ship] ?? it.ship} sea`
      case 'workshop': return 'a workshop'
      case 'luxury': return 'a luxury (+2 VP)'
      case 'writer': return `a writer in ${cap(it.presidency)}`
      case 'officer': return `an officer in the ${cap(it.army)} army`
      case 'officer_in_training': return 'an officer-in-training'
      case 'commander': return `the Commander of the ${cap(it.army)} army`
      case 'trophy': return `${it.n} trophy${it.n === 1 ? '' : ' tokens'}`
      case 'prize': return `a family member retired on the ${it.vp} VP prize`
      case 'private_firm': return 'a private firm'
      case 'company_ship': return 'a Company ship'
    }
  })
  return `Gives the family: ${text.join('; ')}.`
}

const OFFICE_TEXT: Record<string, string> = {
  chairman: 'Acts first in the Company Operation. May take on Company Debt (£5 into the Balance for each step; more than three needs the consent of a majority of the shares), then hands the whole Balance out to the other offices’ treasuries. The Chairman’s family piece is the share in the Chairman’s slot.',
  director_of_trade: 'Special Envoy: spend treasury money for dice to open trade with China or to open a closed order, then make up to two transfers of writers or ships between Presidencies and sea zones.',
  manager_of_shipping: 'Must spend the treasury down to £2: lease extra ships (£2), fit ships from shipyards (£3) or buy Company ships (£5) and place them in the sea zones.',
  military_affairs: 'Makes up to two Army transfers, assigns every Officer-in-Training to an Army, then appoints Commanders where a player has the most pieces.',
  superintendent_china: 'Runs the China trade once the Director of Trade has opened it, using the ships in the China office treasury.',
  governor_general: 'Replaces the Director of Trade once the Governor General is created. Holds a treasury and commands the Company’s governed territory.',
}
export function officeText(id: string): string {
  if (OFFICE_TEXT[id]) return OFFICE_TEXT[id]!
  const d = OFFICE_DEFS[id as OfficeId]
  if (d?.kind === 'president') return `Runs the Presidency of ${cap(d.presidency ?? '')}: trades to fill orders, deploys officers and regiments to put down unrest and conquer, and administers its region, spending its treasury for dice.`
  if (d?.kind === 'governor') return `Governs the Company-controlled region of ${cap(d.region ?? '')}. The office exists only while the Company controls the region.`
  return ''
}

export function cardTitle(id: string): string {
  const k = cardKind(id)
  if (k === 'setup') return `Starting position${/(\d+)$/.exec(id) ? ` ${Number(/(\d+)$/.exec(id)![1])}` : ''}${/_extra_/.test(id) ? ' (extra)' : ''}`
  if (k === 'shipyard') return `Shipyard ${id.slice(5)}`
  if (k === 'workshop') return 'Workshop'
  if (k === 'luxury') return 'Luxury'
  if (k === 'promise') {
    const p = promiseParts(id)
    return p ? `${cap(p.family)} promise: ${PROMISE_INFO[p.kind].name}` : 'Promise card'
  }
  const fc = FIRM_CARD.exec(id)
  if (fc) return `${cap(fc[1]!)} & Co.: ${fc[2] === 'hobnob' ? 'Hobnob' : `${FIRM_SEA[fc[2]!]!.split(' (')[0]} strategy`}`
  return PRESTIGE[id]?.name ?? BLACKMAIL[id]?.name ?? LAWS[id]?.name ?? (OFFICE_DEFS[id as OfficeId] ? officeName(id) : cap(id))
}
export function cardText(id: string): string {
  const k = cardKind(id)
  if (k === 'setup') return setupCardText(id)
  if (k === 'shipyard') return 'Costs £2. Pays £1 a turn while its ship is fitted; worth 1 vote in Parliament. Shipping enterprise.'
  if (k === 'workshop') return 'Costs £5. Pays £1 a turn and casts 2 votes; worth 1 VP if the Company fails. Flip it to invest in a firm. Manufacturing enterprise.'
  if (k === 'luxury') return 'Costs £4 and is worth 2 VP, but carries a window-tax icon. Social enterprise.'
  const fc = FIRM_CARD.exec(id)
  if (fc) return fc[2] === 'hobnob' ? 'Hobnob: the firm does not trade and pays no dividends, but it still pays expenses and keeps its old dividend marker for special retirements.' : `Played face down with a cash bid: the firm sails in the ${FIRM_SEA[fc[2]!]} and fills orders starting at that home port.`
  if (k === 'promise') {
    const p = promiseParts(id)
    return p ? PROMISE_INFO[p.kind].text : ''
  }
  return PRESTIGE[id]?.text ?? BLACKMAIL[id]?.text ?? LAWS[id]?.text ?? officeText(id)
}

/** What the engine knows about a card's printed numbers, as short statements. `icon` is a printed-icon name (see ?assets=icons/). */
export interface CardFact { icon?: string; text: string; title: string; tone?: 'vp' | 'money' | 'power' | 'tax' }
const TYPE_ICON: Record<string, string> = { social: 'social', shipping: 'shipping', manufacturing: 'manufacturing', company_share: 'company_share' }
const TYPE_LABEL: Record<string, string> = { social: 'Social', shipping: 'Shipping', manufacturing: 'Manufacturing', company_share: 'Company share' }
const EXTRA_LABEL: Record<string, string> = {
  enlist_writer: 'Enlist a writer', enlist_officer: 'Enlist an officer', seek_share: 'Seek a Company share',
  purchase_shipyard: 'Buy a shipyard', purchase_workshop: 'Buy a workshop', purchase_luxury: 'Buy a luxury',
}
export function cardFacts(id: string): CardFact[] {
  const out: CardFact[] = []
  const k = cardKind(id)
  const p = PRESTIGE[id]
  if (p) {
    if (p.vp) out.push({ text: `${p.vp} VP`, title: `${p.vp} victory point${p.vp === 1 ? '' : 's'} at the end`, tone: 'vp' })
    if (p.discount) out.push({ text: `£${p.discount} retirement discount`, title: `Retirement discount of £${p.discount}`, tone: 'money' })
    if (p.enterpriseType) out.push({ icon: TYPE_ICON[p.enterpriseType], text: `${TYPE_LABEL[p.enterpriseType]} enterprise`, title: `Counts as a ${TYPE_LABEL[p.enterpriseType]} enterprise on the Power track` })
    if (p.votes) out.push({ icon: 'vote', text: `${p.votes} vote${p.votes === 1 ? '' : 's'}`, title: `${p.votes} Parliament vote${p.votes === 1 ? '' : 's'}` })
    if (p.power) out.push({ text: `${p.power} Power`, title: `${p.power} Power in Final Scoring`, tone: 'power' })
    if (p.windows) out.push({ icon: 'window_tax', text: `${p.windows} window${p.windows === 1 ? '' : 's'}`, title: `${p.windows} window-tax icons`, tone: 'tax' })
  }
  const b = BLACKMAIL[id]
  if (b?.power) out.push({ text: `${b.power} Power`, title: `${b.power} Power in Final Scoring, face-up or face-down`, tone: 'power' })
  const l = LAWS[id]
  if (l) {
    if (l.support !== null) out.push({ icon: 'vote', text: `Support ${l.support}`, title: `Starting support of ${l.support} votes` })
    if (l.dilemma) out.push({ text: 'Dilemma', title: 'A dilemma law: its vote forces a hard choice', tone: 'tax' })
    if (l.target) out.push({ icon: TYPE_ICON[l.target], text: `Policy: ${TYPE_LABEL[l.target]}`, title: `Sets the dial to the first ${TYPE_LABEL[l.target]} space` })
    if (l.label) out.push({ icon: `policy_${l.label}`, text: `Policy: ${cap(l.label)}`, title: `Sets the dial to the first ${cap(l.label)} space` })
    if (l.extraAction) out.push({ text: `Extra action: ${EXTRA_LABEL[l.extraAction] ?? cap(l.extraAction)}`, title: 'While in force every family may take this extra family action' })
  }
  const o = OFFICE_DEFS[id as OfficeId]
  if (o) {
    if (o.initialDice) out.push({ icon: 'die_3', text: `${o.initialDice} dice`, title: `Starts with ${o.initialDice} dice` })
    if (o.hasTreasury) out.push({ text: 'Treasury', title: 'Has its own treasury', tone: 'money' })
  }
  if (k === 'shipyard') out.push({ icon: 'shipping', text: '£2, 1 vote', title: 'Cost £2; £1 a turn while its ship is fitted; 1 vote' })
  if (k === 'workshop') out.push({ icon: 'manufacturing', text: '£5, 2 votes', title: 'Cost £5; £1 a turn; 2 votes' })
  if (k === 'luxury') out.push({ icon: 'social', text: '£4, 2 VP', title: 'Cost £4; 2 victory points', tone: 'vp' }, { icon: 'window_tax', text: '1 window', title: 'One window-tax icon', tone: 'tax' })
  return out
}
/** One-line plain description used as the tooltip / aria label of a card image. */
export function cardLabel(id: string): string {
  const t = cardText(id)
  return t ? `${cardTitle(id)}. ${t}` : cardTitle(id)
}

/** Where is this card right now? (derived from the public state). `viewerCanSee(owner)` guards face-down blackmail. */
export function whereIsCard(s: GameState, id: string, viewerCanSee: (owner: number) => boolean): string {
  const kind = cardKind(id)
  const who = (n: number) => s.players[n]?.name ?? `Player ${n}`
  if (kind === 'law') {
    if (s.company.passedLaws.includes(id)) return 'In force: passed by Parliament.'
    if (s.parliament.current?.lawId === id) return `On the floor of Parliament now (support ${s.parliament.current.support}).`
    if (s.parliament.lawDiscard.includes(id)) return 'In the law discard pile.'
    return 'In the law deck.'
  }
  if (kind === 'office') {
    const o = s.offices[id as OfficeId]
    if (!o?.inPlay) return 'Not yet created.'
    return o.holder === null ? 'Vacant.' : `Held by ${who(o.holder)}${o.fatigue ? ` (fatigue ${o.fatigue})` : ''}.`
  }
  if (kind === 'enterprise' || kind === 'shipyard' || kind === 'workshop' || kind === 'luxury') {
    const e = s.enterprises[id]
    if (e?.owner !== null && e?.owner !== undefined) return `Owned by ${who(e.owner)}.`
    if (e && kind === 'shipyard') return 'Still in the shipyard supply.'
  }
  if (kind === 'spouse') {
    const h = s.players.find((p) => p.spouses.includes(id))
    if (h) return `Married to a member of ${who(h.id)}’s family.`
  }
  if (kind === 'blackmail') {
    const h = s.players.find((p) => p.blackmail.some((b) => b.id === id))
    if (h) {
      const held = h.blackmail.find((b) => b.id === id)!
      if (held.faceUp) return `Played face-up by ${who(h.id)}.`
      return viewerCanSee(h.id) ? `Held face-down by ${who(h.id)}.` : ''
    }
  }
  if (kind === 'promise') {
    const p = promiseParts(id)
    if (p) return `A promise guaranteed by the ${cap(p.family)} family.`
  }
  if (s.londonDisplay.includes(id)) return 'In the London Season Display.'
  if (s.prestigeDiscard.includes(id)) return 'Discarded.'
  return ''
}
