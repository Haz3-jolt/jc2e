// Court layer, pure part: which piece sits on which point of the printed board (testable without rendering).
// Everything is a physical piece: a family member per Stock Exchange oval / Court slot / Chairman slot / Pensioners slot / Debtors' Prison
// slot, the three London Season Display cards and the four card piles. The Chairman's piece and the Vacant Offices card backs are drawn by
// OfficesLayer (same physical piece / same cards), so this layer leaves them out.
import { BLACKMAIL } from '../../../../../engine/src/data/index.js'
import type { GameState, PlayerId } from '../../../../../engine/src/types.js'
import * as L from '../../../boardLayout.js'

export type Zone = 'stock' | 'court' | 'pensioners' | 'prison'
export interface FamPlace {
  key: string
  zone: Zone
  owner: PlayerId
  p: L.Pt
  /** piece height, board points */
  size: number
  /** immature Company share (created this turn): drawn dimmed */
  dim?: boolean
  /** boardLayout anchor name a decision may target (ui.boardTargets.anchors) */
  anchor?: string
  /** Stock Exchange price of the oval (stock zone only) */
  price?: number
  /** portrait design number, stable per physical piece */
  design: number
}
export interface InkPlace { key: string; p: L.Pt; text: string; size: number; title?: string }

/** The printed board has no Debtors' Prison. It sits in the free right-hand strip of the Vacant Offices box (x 991..1055), two columns of small family pieces. */
export const PRISON = {
  rect: { x: 995, y: 676, w: 58, h: 224 } as L.Rect,
  slots: Array.from({ length: 14 }, (_, i): L.Pt => [i % 2 === 0 ? 1011 : 1038, 716 + Math.floor(i / 2) * 29]),
  title: [[1024, 668], [1024, 681]] as L.Pt[],
  size: 28,
}

export const SIZE = { stock: 50, court: 38, pensioners: 34 } as const

/** Place `owners` on `slots` in order; when there are more owners than slots the last slot becomes a "+n" count. */
export function placeOnSlots(owners: readonly PlayerId[], slots: readonly L.Pt[]): { placed: { owner: PlayerId; i: number; nth: number }[]; extra: number } {
  const room = owners.length > slots.length ? slots.length - 1 : owners.length
  const seen = new Map<PlayerId, number>()
  const placed: { owner: PlayerId; i: number; nth: number }[] = []
  for (let i = 0; i < room; i++) {
    const owner = owners[i]!
    const nth = seen.get(owner) ?? 0
    seen.set(owner, nth + 1)
    placed.push({ owner, i, nth })
  }
  return { placed, extra: owners.length - room }
}

/** Which Court shares are immature (created this turn): for every owner, the most recently pushed ones. */
export function immatureFlags(court: readonly PlayerId[], immature: readonly PlayerId[]): boolean[] {
  const left = new Map<PlayerId, number>()
  for (const o of immature) left.set(o, (left.get(o) ?? 0) + 1)
  const out = court.map(() => false)
  for (let i = court.length - 1; i >= 0; i--) {
    const n = left.get(court[i]!) ?? 0
    if (n > 0) { out[i] = true; left.set(court[i]!, n - 1) }
  }
  return out
}

/** Face-down in the display: blackmail is never turned up there (same rule as the old London Season panel). */
export const isBlackmail = (id: string): boolean => !!BLACKMAIL[id]
/** Card height in the display slots; the printed slot is 172 x 240, the real cards are 520 x 813 (0.64) so they are 240 tall and narrower. */
export const DISPLAY_CARD = { h: 240, w: Math.round(240 * 520 / 813 * 10) / 10 }

/** Deck / discard piles sit in the two free gaps between the display cards. */
export const PILE_W = 52
export const PILE_H = Math.round(PILE_W * 813 / 520 * 10) / 10
const gap = (a: number, b: number): number => (L.londonSeason.cards[a]!.x + L.londonSeason.cards[a]!.w + L.londonSeason.cards[b]!.x) / 2
export const PILES = {
  prestigeDeck: { p: [gap(0, 1), 412] as L.Pt, ink: [gap(0, 1), 463] as L.Pt },
  prestigeDiscard: { p: [gap(0, 1), 514] as L.Pt, ink: [gap(0, 1), 565] as L.Pt },
  lawDeck: { p: [gap(1, 2), 412] as L.Pt, ink: [gap(1, 2), 463] as L.Pt },
  lawDiscard: { p: [gap(1, 2), 514] as L.Pt, ink: [gap(1, 2), 565] as L.Pt },
}

export function planFamily(s: GameState): { pieces: FamPlace[]; ink: InkPlace[] } {
  const pieces: FamPlace[] = []
  const ink: InkPlace[] = []
  const nthOf = new Map<string, number>()
  const nth = (zone: string, owner: PlayerId): number => { const k = `${zone}:${owner}`; const n = nthOf.get(k) ?? 0; nthOf.set(k, n + 1); return n }
  const design = (owner: PlayerId, n: number) => owner * 3 + n

  s.stock.forEach((owner, i) => {
    if (owner === null || owner === undefined) return
    const n = nth('stock', owner)
    pieces.push({ key: `stock:${owner}:${n}`, zone: 'stock', owner, p: L.court.stock[i]!.center, size: SIZE.stock, anchor: `court.stock.${i}.center`, price: L.court.stock[i]!.price, design: design(owner, n) })
  })

  const imm = immatureFlags(s.court, s.immatureShares)
  const c = placeOnSlots(s.court, L.court.slots)
  for (const { owner, i } of c.placed) {
    const n = nth('court', owner)
    pieces.push({ key: `court:${owner}:${n}`, zone: 'court', owner, p: L.court.slots[i]!, size: SIZE.court, dim: imm[i], anchor: `court.slots.${i}`, design: design(owner, n + 1) })
  }
  if (c.extra > 0) ink.push({ key: 'court+', p: L.court.slots[L.court.slots.length - 1]!, text: `+${c.extra}`, size: 20, title: `${c.extra} more Company shares in the Court` })

  const pn = placeOnSlots(s.pensioners, L.pensioners.slots)
  for (const { owner, i } of pn.placed) {
    const n = nth('pen', owner)
    pieces.push({ key: `pen:${owner}:${n}`, zone: 'pensioners', owner, p: L.pensioners.slots[i]!, size: SIZE.pensioners, anchor: `pensioners.slots.${i}`, design: design(owner, n + 2) })
  }
  if (pn.extra > 0) ink.push({ key: 'pen+', p: L.pensioners.slots[L.pensioners.slots.length - 1]!, text: `+${pn.extra}`, size: 20 })

  const pr = placeOnSlots(s.debtorsPrison, PRISON.slots)
  for (const { owner, i } of pr.placed) {
    const n = nth('prison', owner)
    pieces.push({ key: `prison:${owner}:${n}`, zone: 'prison', owner, p: PRISON.slots[i]!, size: PRISON.size, design: design(owner, n + 4) })
  }
  if (pr.extra > 0) ink.push({ key: 'prison+', p: PRISON.slots[PRISON.slots.length - 1]!, text: `+${pr.extra}`, size: 16 })
  return { pieces, ink }
}

// ── anchors a decision view can name in useBoardTargets({ anchors }) ──
export const stockAnchor = (i: number): string => `court.stock.${i}.center`
export const courtSlotAnchor = (i: number): string => `court.slots.${i}`
export const chairmanAnchor = 'court.chairman'
export const pensionerAnchor = (i: number): string => `pensioners.slots.${i}`
export const londonCardAnchor = (i: number): string => `londonSeason.cards.${i}`

/** Anchor names of every piece `owner` has on the Stock Exchange / in the Court / among the Pensioners (what "choose one of this player's shares" would highlight). */
export function anchorsOf(s: GameState, owner: PlayerId): { stock: string[]; court: string[]; pensioners: string[] } {
  const { pieces } = planFamily(s)
  const pick = (z: Zone) => pieces.filter((f) => f.zone === z && f.owner === owner && f.anchor).map((f) => f.anchor!)
  return { stock: pick('stock'), court: pick('court'), pensioners: pick('pensioners') }
}

// ── the Company share victory point token (rules: "increase the value of Company shares by placing (or flipping) the Company share victory point token in the Court", at most +/-3) ──
/** The Court prints the base worth of a Company share as two ovals, "-1" (the Company failed) and "1" (it survived), at about (490, 853) and (518, 853), just right of the Chairman's marker.
 *  The punchboard token (+2/-2 on its front, +3/-3 on its back) lies over them, turned a quarter so its -N is over the -1 oval, once `company.shareValue` is above 1. */
export const SHARE_VP = {
  /** centre of the two printed ovals */
  at: [504, 853] as L.Pt,
  /** the token's short side (it lies on its long side across the ovals) */
  w: 46,
  /** where the printed "+N VP" stands (right of the ovals, below the Chairman's fatigue row) */
  ink: [583, 855] as L.Pt,
  size: 21,
}
export interface ShareVp {
  /** engine value (`company.shareValue`, 1..3) */
  value: number
  /** the Company has failed: a share costs its owner this many VP instead of paying them */
  failed: boolean
  /** which side of the token lies in the Court (null: value 1 = only the printed ovals) */
  art: 'tokens/company_share_vp_front' | 'tokens/company_share_vp_back' | null
  text: string
  title: string
}
export function shareVp(s: GameState): ShareVp {
  const value = Math.max(1, Math.min(3, Math.trunc(s.company.shareValue || 1)))
  const failed = !!s.companyFailed
  const sign = failed ? '-' : '+'
  const art = value === 2 ? 'tokens/company_share_vp_front' : value === 3 ? 'tokens/company_share_vp_back' : null
  const how = value === 1 ? 'the printed value' : `the Company share token, ${value === 2 ? '+2/-2 side' : '+3/-3 side'}`
  return {
    value, failed, art, text: `${sign}${value} VP`,
    title: `Company shares are worth ${sign}${value} VP each at the end of the game (${how}): +${value} if the Company survives, -${value} if it fails${failed ? '. The Company has failed' : ''}. A failed Deregulation vote or Company Aids Government raises it, to at most 3.`,
  }
}
