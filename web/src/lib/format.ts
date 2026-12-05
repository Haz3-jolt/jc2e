// Names, colours and human-readable labels for engine ids, actions and values.
import {
  BLACKMAIL, LAWS, OFFICE_DEFS, ORDER_DEFS, PRESTIGE, PRIZES, REGION_DEFS, STOCK_PRICES,
} from '../../../engine/src/data/index.js'
import type { Action, GameState, OfficeId, PlayerId, RegionId } from '../../../engine/src/types.js'
import { REGIONS } from '../../../engine/src/types.js'
import { CROWN_FAMILY, FAMILIES, familyOfPlayer } from './families.js'

export const PLAYER_COLORS = FAMILIES.map((f) => f.colour)
export const CROWN_COLOR = CROWN_FAMILY.colour
/** The family's ink colour (lib/families.ts): stable per seat, the same on the map, mats, log and chips. */
export const playerColor = (s: GameState | null, id: PlayerId): string => familyOfPlayer(s, id).colour
export const playerName = (s: GameState | null, id: PlayerId | null | undefined): string =>
  id === null || id === undefined ? '–' : (s?.players[id]?.name ?? `Player ${id}`)
export const isRegion = (v: string): v is RegionId => (REGIONS as readonly string[]).includes(v)

export const cap = (x: string): string => x.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase())
export const gbp = (n: number): string => `£${n}`
export const officeName = (o: string): string => OFFICE_DEFS[o as OfficeId]?.name ?? cap(o)
export const regionName = (r: string): string => (isRegion(r) ? REGION_DEFS[r].name : cap(r))
export const orderLabel = (id: string): string => (ORDER_DEFS[id] ? `${REGION_DEFS[ORDER_DEFS[id]!.region].name} £${ORDER_DEFS[id]!.value}` : id)
export const prizeLabel = (i: number): string => `Prize ${i + 1} (${PRIZES[i]?.vp ?? '?'} VP, £${PRIZES[i]?.cost ?? '?'})`
export const slotLabel = (i: number): string => `Stock Exchange space £${STOCK_PRICES[i] ?? i}`
export const cardName = (id: string): string => PRESTIGE[id]?.name ?? BLACKMAIL[id]?.name ?? LAWS[id]?.name ?? id

const PLAYER_KEYS = new Set(['player', 'to', 'from', 'owner', 'who', 'candidate', 'voter', 'onBehalf', 'target', 'actor', 'holder', 'guarantor', 'hirer'])
const MONEY_KEYS = new Set(['cash', 'amount', 'spend', 'bid', 'cost', 'price', 'pay'])

/** Format any value found in a pending decision or action payload for display. */
export function fmtVal(s: GameState | null, k: string, v: unknown): string {
  if (v === null || v === undefined) return '–'
  if (Array.isArray(v)) return v.map((x) => fmtVal(s, k, x)).join(', ') || '–'
  if (typeof v === 'boolean') return v ? 'yes' : 'no'
  if (typeof v === 'number') {
    if (PLAYER_KEYS.has(k) && s?.players[v]) return playerName(s, v)
    if (MONEY_KEYS.has(k)) return gbp(v)
    if (k === 'prize') return prizeLabel(v)
    if (k === 'slot') return slotLabel(v)
    return String(v)
  }
  if (typeof v === 'string') {
    if (OFFICE_DEFS[v as OfficeId]) return officeName(v)
    if (LAWS[v] || PRESTIGE[v] || BLACKMAIL[v]) return cardName(v)
    if (ORDER_DEFS[v]) return orderLabel(v)
    if (isRegion(v)) return regionName(v)
    if (v.startsWith('ship:')) return v.slice(5)
    if (v.startsWith('lx:')) return 'Luxury'
    if (v.startsWith('ws:')) return 'Workshop'
    if (/^\d+$/.test(v)) return v
    return cap(v)
  }
  if (typeof v === 'object') {
    const o = v as Record<string, unknown>
    if ('kind' in o && 'owner' in o) return `${cap(String(o.kind))}${o.presidency ? ` (${cap(String(o.presidency))})` : ''}, ${playerName(s, o.owner as number)}`
    return Object.entries(o).map(([kk, vv]) => `${cap(kk)}: ${fmtVal(s, kk, vv)}`).join(', ')
  }
  return String(v)
}

/** "Enlist writer, Presidencies: Bombay" style label for any engine action. */
export function describeAction(s: GameState | null, a: Action): { title: string; detail: string } {
  const { type, player: _p, ...rest } = a
  const detail = Object.entries(rest).map(([k, v]) => `${cap(k)}: ${fmtVal(s, k, v)}`).join(', ')
  return { title: cap(type), detail }
}
export const actionText = (s: GameState | null, a: Action): string => {
  const d = describeAction(s, a)
  return d.detail ? `${d.title}, ${d.detail}` : d.title
}

/** "2 writer(s)" -> "2 writers", "1 order(s)" -> "1 order", "1 success(es)" -> "1 success": the engine writes plurals with a placeholder. */
export function fixPlurals(text: string): string {
  return text.replace(/\b(\d+) ((?:[A-Za-z]+ )?[A-Za-z]+?)\((s|es)\)/g, (_m, n: string, w: string, suf: string) => `${n} ${n === '1' ? w : w + suf}`)
}

/** Engine prompts embed raw ids ("Army of bengal", "vote on law_zamindar_taxes", "president_madras"); show them as printed names. Pure text in, text out. */
const ACTION_WORDS: Record<string, string> = {
  enlist_writer: '“Enlist a writer”', enlist_officer: '“Enlist an officer”', seek_share: '“Seek a Company share”', purchase_shipyard: '“Buy a shipyard”',
  purchase_workshop: '“Buy a workshop”', purchase_luxury: '“Buy a luxury”',
}
/** Promise-card kinds as the engine log prints them ("a promise card guaranteed by player 1 (take_2_or_less)"). */
export const PROMISE_WORDS: Record<string, string> = {
  take_2_or_less: 'Take £2 or less', take_london_card: 'Take a card from the London Display', officeholder_bonus: "Take my officeholder's bonus",
  vote_with_enterprises: 'Vote with my enterprises', consent_nepotism: 'My consent for nepotism',
}
const POWER_TARGET_WORDS: Record<string, string> = { social: 'Social', company_share: 'Company shares', shipping: 'Shipping', manufacturing: 'Manufacturing' }
export function humanize(text: string): string {
  return fixPlurals(text)
    .replace(/ \(space \d+\)/g, '') // the dial's space numbers mean nothing to a player
    .replace(/!:/g, '!') // card names like "Old Ideas Made New!" and "War Against France!" keep a stray colon from the prompt
    .replace(/\b(enlist_writer|enlist_officer|seek_share|purchase_shipyard|purchase_workshop|purchase_luxury)\b/g, (id) => ACTION_WORDS[id]!)
    .replace(/\b(social|company_share|shipping|manufacturing) is already top of the Power track/g, (_m, t: string) => `${POWER_TARGET_WORDS[t]} is already top of the Power track`)
    .replace(/\b[a-z]+(?:_[a-z0-9]+)+\b/g, (id) => (LAWS[id] ? LAWS[id]!.name : OFFICE_DEFS[id as OfficeId] ? OFFICE_DEFS[id as OfficeId].name : PRESTIGE[id]?.name ?? BLACKMAIL[id]?.name ?? PROMISE_WORDS[id] ?? id))
    .replace(/\b(bengal|madras|bombay|delhi|maratha|mysore|punjab|hyderabad)\b/g, (r) => REGION_DEFS[r as RegionId]?.name ?? r)
}
