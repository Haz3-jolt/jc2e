// Offices on the table: pure geometry + state -> placements (no JSX), so the layer is a dumb renderer and the test can assert the anchors.
// Everything is in BOARD POINTS (boardLayout.ts). One placement = one physical thing on the board (card, tile, family piece, cube, coin, ship, printed count).
import './sea_layout.js' // the sea layout (China lane) must be applied to boardLayout before CHINA_OVERLAY is computed
import { OFFICE_DEFS } from '../../../../../engine/src/data/index.js'
import type { GameState, OfficeId, PlayerId, Presidency } from '../../../../../engine/src/types.js'
import * as L from '../../../boardLayout.js'
import type { OfficeBoxId, Pt, Rect } from '../../../boardLayout.js'
import { assignFamilies, coinsFor } from '../../../lib/families.js'
import { officeName, playerName, regionName } from '../../../lib/format.js'
import { familyColor } from '../../../lib/familyColors.js'
import { designIndex } from '../../TablePieces.js'
import { SHIP_W as SEA_SHIP_W } from './sea_layout.js'

// ───────────────────────────── which printed box shows which office ─────────────────────────────
/** The printed ribbon box (or the Court's lower area for the Chairman) an office is shown in. The Governor General replaces the Director of Trade. */
export const BOX_OF: Readonly<Partial<Record<OfficeId, OfficeBoxId>>> = {
  chairman: 'chairman', director_of_trade: 'director_of_trade', governor_general: 'director_of_trade', manager_of_shipping: 'manager_of_shipping',
  military_affairs: 'military_affairs', president_bombay: 'president_bombay', president_madras: 'president_madras', president_bengal: 'president_bengal',
}
export const REGIONS_ORDER = L.REGION_IDS
const PRESIDENCIES: readonly Presidency[] = ['bombay', 'madras', 'bengal']

/** Treasury anchor names for an office (for decision views: `anchors: { [treasuryAnchors('president_madras')!.spot]: optionIndex }`). null when the office has no printed treasury. */
export function treasuryAnchors(office: OfficeId | OfficeBoxId): { spot: string; rect: string } | null {
  const box = (BOX_OF as Record<string, OfficeBoxId | undefined>)[office] ?? (office as OfficeBoxId)
  const b = L.offices[box]
  if (!b?.treasury) return null
  return { spot: `offices.${box}.treasury.spot`, rect: `offices.${box}.treasury.rect` }
}
/** Anchor name of the office's box (rect) on the printed board, e.g. for a focus list or a hotspot. */
export const officeBoxAnchor = (office: OfficeId | OfficeBoxId): string | null => {
  const box = (BOX_OF as Record<string, OfficeBoxId | undefined>)[office] ?? (L.offices[office as OfficeBoxId] ? (office as OfficeBoxId) : undefined)
  return box ? `offices.${box}.card` : null
}

// ───────────────────────────── sizes (board points) ─────────────────────────────
/** Office holders are the family's wooden piece standing on the office card: bigger than the card's header strip (BANNER_H = 30) so it reads at fit zoom. */
export const HOLDER_SIZE = 46
export const CHAIRMAN_HOLDER_SIZE = 36
/** (owner, round 11: a holder covers its office's printed spot the way a Closed token covers its order oval, instead of standing beside it) */
export const GOV_HOLDER_SIZE = 36
export const CHINA_HOLDER_SIZE = 22
export const WRITER_SIZE = 27
export const OFFICER_SIZE = 33
export const CUBE_SIZE = 15
/** Real coins, big enough to read at fit zoom (a 10 is 36 board points = about 17 px at the 1500 px window). */
export const COIN_SIZE: Record<number, number> = { 1: 26, 2: 29, 5: 32, 10: 36 }
const COIN_STEP = 5.5
const COIN_CAP = 4
/** Distance between the stacks of a treasury (one per denomination): wider than the biggest coin, so the stacks are clearly separate. */
export const COIN_PITCH = 38
/** The coins of a treasury stand on one baseline `COIN_BASE` below the printed coin spot; its printed £N lies `NUM_DY` below the spot (size NUM_SIZE board points = 14 px at fit zoom). */
export const COIN_BASE = 24
export const NUM_DY = 39
export const NUM_SIZE = 30
export const SHIP_W = SEA_SHIP_W

/** The Chairman marker tile (mats/office_chairman, 520 x 314) lies in the Court's lower area next to the Chairman's slot. */
export const CHAIRMAN_TILE: Rect = (() => { const w = 52; const h = (w * 314) / 520; return { x: 424.5, y: 852 - h / 2, w, h } })() // (top left of the Court's lower area; the holder's piece is on the ribbon roundel)
/** The Superintendent of Trade in China overlay (mats/office_superintendent_china, 520 x 588), sized to the printed China area. */
export const CHINA_OVERLAY: Rect = (() => { const w = 54; const h = (w * 588) / 520; return { x: L.china.office.x, y: L.china.office.y - 2, w, h } })()
/** On the medallion printed on the overlay's red band (art 520 x 588, ring centred at 390, 460). */
export const CHINA_HOLDER: Pt = [CHINA_OVERLAY.x + (390 / 520) * CHINA_OVERLAY.w, CHINA_OVERLAY.y + (460 / 588) * CHINA_OVERLAY.h]
/** The Governor General banner (mats/office_governor_general, 520 x 270) goes on the red ribbon over the Director of Trade lettering. */
export const GG_BANNER: Rect = (() => { const w = 92; const h = (w * 270) / 520; const c = L.offices.director_of_trade.ribbon; return { x: c[0] + 72 - w / 2, y: c[1] - h / 2, w, h } })()
/** A Governor's card is a small header crop under the region's dome. */
export const GOV_CARD_SIZE: readonly [number, number] = [58, 35]
export const govCardRect = (r: L.RegionId): Rect => { const c = L.GOVERNOR_POS[r]; return { x: c[0] - GOV_CARD_SIZE[0] / 2, y: c[1] - 10, w: GOV_CARD_SIZE[0], h: GOV_CARD_SIZE[1] } }
/** The Governor overlay (rules p3: "added to the map if a region becomes Company-controlled. The family member serving as Governor is placed on top of the overlay"): the red oval of the Situation
 *  in India legend (`icons/icon_governor_overlay`, 80 x 96) lies at the left end of the Governor's card under the dome, and the Governor's piece stands on it. */
export const GOV_OVERLAY_SIZE: readonly [number, number] = [34, 41]
export const govOverlayRect = (r: L.RegionId): Rect => { const c = govCardRect(r); return { x: c.x + 14 - GOV_OVERLAY_SIZE[0] / 2, y: c.y + 17 - GOV_OVERLAY_SIZE[1] / 2, w: GOV_OVERLAY_SIZE[0], h: GOV_OVERLAY_SIZE[1] } }

/** The printed ribbon boxes have their own art (ghost coin stack, quill hand, fort and pistol): the treasury coins, the writers and the officers must stand on it.
 *  So the office card is shown as its header strip only (title banner), tucked at the top of the box, and never covers the portrait-sized areas below it. */
export const BANNER_H = 30
const BANNER_W: Partial<Record<OfficeBoxId, number>> = { military_affairs: 92, president_bombay: 98, president_madras: 98, president_bengal: 98 }
const BANNER_W_DEFAULT = 108
const BOX_TOP_PAD = 3
/** Where an office card lies in its printed box: a header strip at the top. Over a lone coin stack it is centred (Director, Manager); in a Presidency it leaves room at the left for the
 *  holder and stops before the Writers box; Military Affairs sits at the left of its box, so the holder on its medallion stays clear of the officers-in-training slots. */
export function boxCardRect(box: OfficeBoxId): Rect {
  const b = L.offices[box]
  if (box === 'chairman') return CHAIRMAN_TILE
  const x = box === 'military_affairs' ? b.card.x + 8 : b.writers ? b.card.x + 18 : b.card.x + ((b.card.w - (BANNER_W[box] ?? BANNER_W_DEFAULT)) / 2)
  const w = b.writers ? Math.min(BANNER_W[box] ?? BANNER_W_DEFAULT, Math.floor(b.writers.rect.x - x - 1)) : (BANNER_W[box] ?? BANNER_W_DEFAULT)
  const h = box === 'military_affairs' ? Math.round(BANNER_H * 0.93) : BANNER_H
  return { x, y: b.card.y + BOX_TOP_PAD, w, h }
}
/** The holder covers its office's roundel in the red ribbon along the bottom of the board (owner, round 12: "cover the circle in the red ribbon lines"),
 *  the way a Closed token covers its order oval. The roundels are ~59 x 64 board points; the piece's oval (0.854 x 0.95 of its size) just covers one.
 *  The silver phase pawn stands on top of it while that office acts. */
export const RIBBON_HOLDER_SIZE = 66
export function holderSpot(box: OfficeBoxId): Pt {
  return L.offices[box].ribbon
}
export function holderSize(_box: OfficeBoxId): number {
  return RIBBON_HOLDER_SIZE
}

/** Fatigue cubes of a ribbon box: a row along the bottom edge of the box, left to right (clear of the banner, the holder and the coin pile). */
export function boxFatigueSpots(box: OfficeBoxId, n: number, size = CUBE_SIZE): Pt[] {
  const c = L.offices[box].card
  const pitch = size * 0.95
  return Array.from({ length: n }, (_, i) => [c.x + 10 + (i % 6) * pitch, c.y + c.h - 10 - Math.floor(i / 6) * size * 0.9] as Pt)
}
/** Cubes along the bottom edge of a card, right aligned (small Governor cards, the China overlay). */
export function fatigueSpots(r: Rect, n: number, size = CUBE_SIZE): Pt[] {
  const pitch = size * 0.95
  return Array.from({ length: n }, (_, i) => {
    const col = i % 4
    const row = Math.floor(i / 4)
    return [r.x + r.w - size * 0.8 - (3 - col) * pitch, r.y + r.h - size * 0.8 - row * size * 0.7] as Pt
  })
}

// ───────────────────────────── placements ─────────────────────────────
export type Item =
  | { key: string; t: 'card'; art: string; r: Rect; office: OfficeId; z: number; title: string; back?: boolean; vacant?: boolean; ring?: string }
  | { key: string; t: 'tile'; art: string; r: Rect; z: number; title: string; office?: OfficeId; vacant?: boolean; ring?: string }
  | { key: string; t: 'tbox'; r: Rect; z: number; title: string }
  | { key: string; t: 'family'; p: Pt; family: string; design: number; size: number; z: number; title: string; owner: PlayerId }
  | { key: string; t: 'cube'; p: Pt; size: number; z: number; title: string }
  | { key: string; t: 'coin'; p: Pt; value: number; front: boolean; size: number; z: number; title: string }
  | { key: string; t: 'ship'; p: Pt; w: number; z: number; title: string; id: string; i: number }
  | { key: string; t: 'ink'; p: Pt; text: string; size: number; z: number; title?: string; cls?: string }

/** Hover text after the office's name and holder: fatigue and treasury (the card viewer, on click, says the rest). */
function hoverTail(s: GameState, o: OfficeId): string {
  const st = s.offices[o]
  const bits: string[] = []
  if (st.holder !== null && st.fatigue) bits.push(`fatigue ${st.fatigue}`)
  if (OFFICE_DEFS[o].hasTreasury && o !== 'superintendent_china') bits.push(`treasury £${st.treasury}`)
  return `${bits.length ? ` (${bits.join(', ')})` : ''}. Click for the card`
}

const Z = { card: 4, tile: 5, coin: 12, holder: 16, cube: 18, ink: 20 }

/** Coins of a treasury as real coin pieces, largest denomination at the left, one shingled stack per denomination, all standing on one baseline (more than COIN_CAP of one kind collapse into a stack
 *  plus a printed count). `spot` is the centre of the printed coin art; the stacks are COIN_PITCH apart so they read as separate piles. */
export function coinPile(spot: Pt, treasury: number, prefix: string, title: string): Item[] {
  const groups = coinsFor(treasury)
  const out: Item[] = []
  const pitch = groups.length > 3 ? COIN_PITCH - 5 : COIN_PITCH
  groups.forEach((g, gi) => {
    const gx = spot[0] + (gi - (groups.length - 1) / 2) * pitch
    const shown = Math.min(g.n, COIN_CAP)
    const size = COIN_SIZE[g.value]!
    const base = spot[1] + COIN_BASE - size / 2
    for (let j = 0; j < shown; j++) {
      out.push({ key: `${prefix}c${g.value}-${j}`, t: 'coin', p: [gx, base - j * COIN_STEP], value: g.value, front: j < shown - 1, size, z: Z.coin + j, title })
    }
    if (g.n > COIN_CAP) out.push({ key: `${prefix}n${g.value}`, t: 'ink', p: [gx + size * 0.55, base - (shown - 1) * COIN_STEP - size * 0.3], text: `×${g.n}`, size: 16, z: Z.ink })
  })
  return out
}

/** The printed numeral under a treasury (`£5`): Ink on the parchment, 30 board points. Zero shows an empty dashed box (where the coins would stand) and `£0`. */
export function treasuryNumeral(spot: Pt, treasury: number, key: string, who: string): Item[] {
  const title = `${who} treasury: £${treasury}`
  const out: Item[] = [{ key: `${key}num`, t: 'ink', p: [spot[0], spot[1] + NUM_DY], text: `£${treasury}`, size: NUM_SIZE, z: Z.ink, title, cls: 'of-num' }]
  if (treasury <= 0) out.push({ key: `${key}empty`, t: 'tbox', r: { x: spot[0] - 36, y: spot[1] - 10, w: 72, h: COIN_BASE + 10 + 2 }, z: Z.coin, title })
  return out
}

const designFor = (owner: PlayerId, n: number): number => designIndex(owner * 3 + n)

/** Vacant offices: in play, nobody holds them. Their real card lies face-up (faded) in the office's own printed box, and the hiring phase fills them. */
export function vacantOffices(s: GameState): OfficeId[] {
  return (Object.keys(s.offices) as OfficeId[])
    .filter((o) => s.offices[o].inPlay && s.offices[o].holder === null)
    .sort((a, b) => OFFICE_DEFS[a].order - OFFICE_DEFS[b].order || (a < b ? -1 : 1))
}
/** Offices that do not exist yet (not in play): their card backs lie face-down in the Vacant Offices box. */
export function unusedOffices(s: GameState): OfficeId[] {
  return (Object.keys(s.offices) as OfficeId[])
    .filter((o) => !s.offices[o].inPlay)
    .sort((a, b) => OFFICE_DEFS[a].order - OFFICE_DEFS[b].order || (a < b ? -1 : 1))
}
export const VACANT_CARD: readonly [number, number] = [124, 79]
/** Rect of card i of n in the Vacant Offices box stack (two columns, rows overlap so only the header strip of all but the last row shows: `visible`). */
export function vacantSlot(i: number, n: number): { r: Rect; visible: Rect } {
  const area = L.vacantOffices.rect
  const [w, h] = VACANT_CARD
  const cols = n <= 1 ? 1 : 2
  const rows = Math.ceil(n / cols)
  const top = area.y + 62
  const avail = area.y + area.h - 14 - top
  const pitch = rows > 1 ? Math.min(38, (avail - h) / (rows - 1)) : 0
  const col = i % cols
  const row = Math.floor(i / cols)
  const cx = area.x + area.w / 2 + (cols === 1 ? 0 : (col - 0.5) * (w + 10))
  const r = { x: cx - w / 2, y: top + row * pitch, w, h }
  return { r, visible: i + cols >= n ? r : { ...r, h: Math.max(14, pitch) } }
}

export function officePlan(s: GameState): Item[] {
  const items: Item[] = []
  const fam = assignFamilies(s)
  const famOf = (p: PlayerId): string => fam[p]?.id ?? 'hastings'
  const O = s.offices
  const holderPiece = (o: OfficeId, p: Pt, size = HOLDER_SIZE): void => {
    const h = O[o].holder
    if (h === null) return
    items.push({ key: `h-${o}-${h}`, t: 'family', p, family: famOf(h), design: designFor(h, 1), size, z: Z.holder + 4, title: `${playerName(s, h)} is ${officeName(o)}`, owner: h })
  }
  /** The colour of the family that holds an office: the thin ring / underline on its card. */
  const ringOf = (o: OfficeId): string | undefined => (O[o].holder === null ? undefined : familyColor(famOf(O[o].holder!)).bg)
  const cubes = (o: OfficeId, r: Rect, size = CUBE_SIZE): void => {
    const n = O[o].fatigue
    fatigueSpots(r, n, size).forEach((p, i) => items.push({ key: `f-${o}-${i}`, t: 'cube', p, size, z: Z.cube, title: `${officeName(o)}: ${n} fatigue` }))
  }

  // ── the ribbon boxes + the Chairman ──
  const ribbon: OfficeId[] = ['chairman', s.offices.governor_general.inPlay ? 'governor_general' : 'director_of_trade', 'manager_of_shipping', 'military_affairs', 'president_bombay', 'president_madras', 'president_bengal']
  for (const o of ribbon) {
    const box = BOX_OF[o]!
    const b = L.offices[box]
    const st = O[o]
    const r = boxCardRect(box)
    if (box === 'chairman') {
      items.push({ key: 'tile-chairman', t: 'tile', art: 'mats/office_chairman', r, z: Z.tile, title: `${st.holder === null ? 'The Chairman’s office: vacant' : `The Chairman’s office, held by ${playerName(s, st.holder)}`}${hoverTail(s, 'chairman')}`, office: 'chairman', vacant: st.holder === null, ring: ringOf(o) })
      holderPiece(o, holderSpot(box), holderSize(box))
      // the Chairman's fatigue sits on the printed row of the Court box (offices.chairman.fatigue)
      b.fatigue.slice(0, st.fatigue).forEach((p, i) => items.push({ key: `f-${o}-${i}`, t: 'cube', p, size: CUBE_SIZE, z: Z.cube, title: `${officeName(o)}: ${st.fatigue} fatigue` }))
      continue
    }
    if (st.inPlay && st.holder !== null) {
      items.push({ key: `card-${o}`, t: 'card', art: `office_${o}`, r, office: o, z: Z.card, title: `${officeName(o)}, held by ${playerName(s, st.holder)}${hoverTail(s, o)}`, ring: ringOf(o) })
      holderPiece(o, holderSpot(box), holderSize(box))
      boxFatigueSpots(box, st.fatigue).forEach((p, i) => items.push({ key: `f-${o}-${i}`, t: 'cube', p, size: CUBE_SIZE, z: Z.cube, title: `${officeName(o)}: ${st.fatigue} fatigue` }))
    } else if (st.inPlay) {
      // vacant: the real office card lies face-up in its own printed box (faded: nobody stands on it)
      items.push({ key: `card-${o}`, t: 'card', art: `office_${o}`, r, office: o, z: Z.card, title: `${officeName(o)}: vacant${hoverTail(s, o)}`, vacant: true })
    }
    if (b.treasury && (st.inPlay || st.treasury > 0)) {
      if (st.treasury > 0) items.push(...coinPile(b.treasury.spot, st.treasury, `t-${o}-`, `${officeName(o)} treasury: £${st.treasury}`))
      items.push(...treasuryNumeral(b.treasury.spot, st.treasury, `t-${o}-`, officeName(o)))
    }
    if (b.writers) {
      const pres = o.slice('president_'.length) as Presidency
      const w = s.writers[pres] ?? []
      const seen = new Map<PlayerId, number>()
      w.forEach((owner, i) => {
        const n = seen.get(owner) ?? 0
        seen.set(owner, n + 1)
        const slot = b.writers!.slots[Math.min(i, b.writers!.slots.length - 1)]!
        const extra = Math.max(0, i - (b.writers!.slots.length - 1))
        items.push({ key: `w-${pres}-${owner}-${n}`, t: 'family', p: [slot[0] + extra * 3, slot[1] - extra * 3], family: famOf(owner), design: designFor(owner, 2 + n), size: WRITER_SIZE, z: Z.holder + (i % 3), title: `${playerName(s, owner)}’s writer in ${pres[0]!.toUpperCase()}${pres.slice(1)}`, owner })
      })
      // writers beyond the printed slots pile up on the last one: say how many stand in that pile (like the Armies and the prizes do)
      const slots = b.writers.slots
      if (w.length > slots.length) items.push({ key: `w-${pres}-more`, t: 'ink', p: [slots[slots.length - 1]![0] + 16, slots[slots.length - 1]![1] + 16], text: `×${w.length - slots.length + 1}`, size: 13, z: Z.ink })
    }
    if (b.officersInTraining) {
      const seen = new Map<PlayerId, number>()
      s.officersInTraining.forEach((owner, i) => {
        const n = seen.get(owner) ?? 0
        seen.set(owner, n + 1)
        const slots = b.officersInTraining!.slots
        const slot = slots[Math.min(i, slots.length - 1)]!
        const extra = Math.max(0, i - (slots.length - 1))
        items.push({ key: `oit-${owner}-${n}`, t: 'family', p: [slot[0] + extra * 3, slot[1] - extra * 3], family: famOf(owner), design: designFor(owner, 4 + n), size: OFFICER_SIZE, z: Z.holder + (i % 3), title: `${playerName(s, owner)}’s officer in training`, owner })
      })
      const oslots = b.officersInTraining.slots
      if (s.officersInTraining.length > oslots.length) items.push({ key: 'oit-more', t: 'ink', p: [oslots[oslots.length - 1]![0] + 16, oslots[oslots.length - 1]![1] + 18], text: `×${s.officersInTraining.length - oslots.length + 1}`, size: 13, z: Z.ink })
    }
  }
  if (O.governor_general.inPlay) items.push({ key: 'banner-gg', t: 'tile', art: 'mats/office_governor_general', r: GG_BANNER, z: Z.tile, title: 'Governor General' })

  // ── Superintendent of Trade in China ──
  const cn = O.superintendent_china
  if (cn.inPlay) {
    items.push({ key: 'tile-china', t: 'tile', art: 'mats/office_superintendent_china', r: CHINA_OVERLAY, z: Z.tile, title: `${cn.holder === null ? 'Superintendent of Trade in China: vacant' : `Superintendent of Trade in China, held by ${playerName(s, cn.holder)}`}${hoverTail(s, 'superintendent_china')}`, office: 'superintendent_china', vacant: cn.holder === null, ring: ringOf('superintendent_china') })
    holderPiece('superintendent_china', CHINA_HOLDER, CHINA_HOLDER_SIZE)
    cubes('superintendent_china', CHINA_OVERLAY, 13)
    items.push({ key: 'china-num', t: 'ink', p: [L.china.ships[1]![0] + 16, L.china.ships[1]![1] - 38], text: `×${cn.ships}`, size: NUM_SIZE, z: Z.ink, title: `${cn.ships} Company ship${cn.ships === 1 ? '' : 's'} in the China office`, cls: 'of-num' })
    for (let i = 0; i < cn.ships; i++) {
      const slot = L.china.ships[i % L.china.ships.length]!
      const layer = Math.floor(i / L.china.ships.length)
      items.push({ key: `ship-china-${i}`, t: 'ship', id: `cn:${i}`, i, p: [slot[0] + layer * 5, slot[1] - layer * 7], w: SHIP_W, z: Z.coin + layer, title: `Company ship in the China office (${cn.ships} in all)` })
    }
  }

  // ── Governors of Company-controlled regions ──
  for (const r of L.REGION_IDS) {
    const o = `governor_${r}` as OfficeId
    const st = O[o]
    if (!st?.inPlay) continue
    const rc = govCardRect(r)
    const ov = govOverlayRect(r)
    if (st.holder === null) {
      items.push({ key: `card-${o}`, t: 'card', art: `office_${o}`, r: rc, office: o, z: Z.card, title: `${officeName(o)}: vacant${hoverTail(s, o)}`, vacant: true })
      items.push({ key: `overlay-${o}`, t: 'tile', art: 'icons/icon_governor_overlay', r: ov, z: Z.tile, title: `Governor overlay of ${regionName(r)}: the Governor’s seat is vacant` })
      continue
    }
    items.push({ key: `card-${o}`, t: 'card', art: `office_${o}`, r: rc, office: o, z: Z.card, title: `${officeName(o)}, held by ${playerName(s, st.holder)}${hoverTail(s, o)}`, ring: ringOf(o) })
    items.push({ key: `overlay-${o}`, t: 'tile', art: 'icons/icon_governor_overlay', r: ov, z: Z.tile, title: `Governor overlay of ${regionName(r)}, ${playerName(s, st.holder)} is the Governor` })
    holderPiece(o, [ov.x + ov.w / 2, ov.y + ov.h / 2 - 1], GOV_HOLDER_SIZE)
    cubes(o, rc, 9)
  }

  // ── the Vacant Offices box: the face-down stack of offices not yet created (China, the Governor General, Governors of uncontrolled regions) ──
  const unused = unusedOffices(s)
  unused.forEach((o, i) => {
    const { r } = vacantSlot(i, unused.length)
    items.push({ key: `vac-${o}`, t: 'card', art: `back_office_${o}`, r, office: o, z: Z.card + i, title: `${officeName(o)}: not yet in play (face down)`, back: true })
  })
  return items
}

/** The rectangle on the board that stands for an office (what a click on it chooses; the acting-office ring goes around it). */
export function officeRect(s: GameState, o: OfficeId): Rect | null {
  const st = s.offices[o]
  if (!st) return null
  if (o === 'superintendent_china') return CHINA_OVERLAY
  if (o.startsWith('governor_') && o !== 'governor_general') return govCardRect(o.slice('governor_'.length) as L.RegionId)
  const box = BOX_OF[o]
  if (!box) return null
  return box === 'chairman' ? CHAIRMAN_TILE : L.offices[box].card
}

export const PRESIDENCY_LIST = PRESIDENCIES

/** The line the card viewer adds to an office card (its holder and fatigue are in the viewer's own "where" line): the treasury, the writers / ships / officers that belong to it. */
export function officeNote(s: GameState, o: OfficeId): string {
  const st = s.offices[o]
  if (!st?.inPlay) return ''
  const bits: string[] = []
  if (OFFICE_DEFS[o].hasTreasury && o !== 'superintendent_china') bits.push(`Treasury £${st.treasury}.`)
  if (o === 'superintendent_china') bits.push(`${st.ships} Company ship${st.ships === 1 ? '' : 's'} in its treasury.`)
  if (o.startsWith('president_')) { const w = s.writers[o.slice('president_'.length) as Presidency]?.length ?? 0; bits.push(`${w} writer${w === 1 ? '' : 's'} in its Presidency.`) }
  if (o === 'military_affairs') bits.push(`${s.officersInTraining.length} officer${s.officersInTraining.length === 1 ? '' : 's'} in training.`)
  if (st.holder === null) bits.unshift('Nobody holds this office: it is filled in the Hiring phase.')
  return bits.join(' ')
}
