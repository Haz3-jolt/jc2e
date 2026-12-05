// The player MAT as a coordinate system (like boardLayout.ts is for the board): where things lie on a family's mat, in mat CANVAS pixels.
//
// The mat the player sees is a canvas made of two parts laid side by side (wide screens) or one above the other (phones):
//   * the PRINTED FACE: the real family board (front: nameplate, the six printed action roundels, London Season rules, reminders) or, flipped, the
//     real firm charter (back: Value track, Ships, Shares, India / London treasury, Firm Strategy). Image coordinates below were MEASURED on the
//     1400 x 577 rasters (assets/mats/family_<name>_board|_charter.webp; the six families share one layout to within 3 px): the roundel rings by
//     connected components of dark pixels, the Value boxes by the pink rules, the treasuries / arrow by their ink bounding boxes.
//   * the TABLEAU: the part of a real table the print has no room for: an office rail, the purse, the shipyard / workshop / luxury rows, spouses and
//     blackmail, the family pieces still in the supply. Its slots are laid out here and drawn as faint printed outlines.
// Everything is a pure function of (GameState, owner, what the viewer may see), so it is testable without a DOM: `planMat` returns the pieces
// with their positions and the hotspot anchors ('mat.<slot>') a decision can name through ui.boardTargets.anchors.
import { FAMILY_ACTIONS, PRESTIGE } from '../../../../engine/src/data/index.js'
import { pieceCap, piecesOnBoard } from '../../../../engine/src/mech/basic.js'
import type { EnterpriseState, FamilyAction, GameState, OfficeId, PlayerId } from '../../../../engine/src/types.js'
import { assignFamilies, coinsFor, type Family } from '../../lib/families.js'

// ───────────────────────────── the printed faces (image px) ─────────────────────────────
export const MAT_IMG = { w: 1400, h: 577 } as const
/** The Crown's board is a tall portrait (1000 x 1630); it is drawn at the canvas height. */
export const CROWN_IMG = { w: 1000, h: 1630 } as const
/** The five printed climate circles of the Crown board (centre x, shared y in the 1000 x 1630 raster; from scripts/assets/families.py `centers`). */
export const CROWN_CLIMATE_X = [172, 337, 500, 665, 829] as const
export const CROWN_CLIMATE_Y = 517
const CLIMATES = ['Bull', 'Stag', 'Lion', 'Bear', 'Peacock']
export type MatFace = 'board' | 'charter'
export type MatMode = 'wide' | 'compact'

/** Printed roundel centres on the family board (front), measured; ring outer diameter 74. */
export const ROUNDEL: Record<FamilyAction, readonly [number, number]> = {
  enlist_writer: [92, 332], enlist_officer: [92, 413], seek_share: [92, 493],
  purchase_shipyard: [338, 332], purchase_workshop: [338, 413], purchase_luxury: [338, 493],
}
export const ROUNDEL_R = 37
/** The same six icons repeat in a row on the firm charter ("Family Action"): x of each (order of FAMILY_ACTIONS), y 494. */
export const CHARTER_ROUNDEL_X = [869, 955, 1041, 1128, 1214, 1299] as const
export const CHARTER_ROUNDEL_Y = 494
/** The ten printed Value boxes of the firm charter: left edge of the first, pitch, top, height. */
export const VALUE_BOX = { x0: 448.5, pitch: 67.25, y: 64, h: 67 } as const
export const valueBoxCentre = (i: number): [number, number] => [VALUE_BOX.x0 + VALUE_BOX.pitch * (Math.max(0, Math.min(9, i)) + 0.5), VALUE_BOX.y + VALUE_BOX.h / 2]
/** Other printed places on the charter. */
export const CHARTER = {
  india: [1243, 134] as const, // the printed coin pile of the India Treasury
  london: [112, 452] as const, // ... and of the London Treasury
  ships: { x: 470, y: 300, w: 235, h: 170 }, // under "Ships" (the printed brig lies behind the tokens)
  shares: { x0: 762, y: 332, pitch: 38 }, // the row under "Shares (Max 10)"
  strategy: [330, 522] as const, // the black arrow under "Firm Strategy"
  value: { x: 448, y: 64, w: 673, h: 67 },
} as const

// ───────────────────────────── the tableau (local px) ─────────────────────────────
export const TABLEAU = { w: 640, h: 577 } as const
export const T = {
  rail: { x: 0, y: 0, w: 140, h: 577 },
  office: { w: 104, x: 18, y0: 40, pitch: 64 },
  cash: { x: 154, y: 12, w: 326, h: 130, coin: 72, pitch: 86, shingle: 9 },
  tokens: { x: 488, y: 12, w: 144, h: 134 },
  rows: { x: 154, w: 478, card: 144, h: 94, ys: { shipyard: 148, workshop: 248, luxury: 348 } as Record<'shipyard' | 'workshop' | 'luxury', number> },
  small: { x: 154, y: 448, w: 478, h: 104, card: 64 },
  supply: { x: 164, y: 562, size: 30, pitch: 22, max: 18 },
} as const
export const ROW_CARD_H = Math.round((T.rows.card * 341) / 520)

export interface Rect { x: number; y: number; w: number; h: number }
export interface MatFrame {
  /** canvas size, px */
  w: number
  h: number
  /** top-left of the tableau and of the printed face in the canvas */
  tableau: { x: number; y: number }
  face: Rect & { crop: { x: number; w: number } }
}
const CROWN_FACE_W = Math.round((CROWN_IMG.w * MAT_IMG.h) / CROWN_IMG.h)
/** How much of the printed family board is shown in compact (phone) mode: the left column (nameplate + the six roundels), up to its printed rule at x ~ 521. */
export const COMPACT_CROP = 524
export function matFrame(mode: MatMode, face: MatFace, crown = false): MatFrame {
  // the visible part of the raster (crop) and the room it gets on the canvas (w): a cropped board is centred-left on the paper the tableau also lies on
  const cropW = crown ? CROWN_FACE_W : face === 'board' && mode === 'compact' ? COMPACT_CROP : MAT_IMG.w
  const fw = crown || face === 'charter' || mode === 'wide' ? cropW : TABLEAU.w
  const crop = { x: 0, w: cropW }
  if (mode === 'wide') return { w: TABLEAU.w + fw, h: MAT_IMG.h, tableau: { x: 0, y: 0 }, face: { x: TABLEAU.w, y: 0, w: fw, h: MAT_IMG.h, crop } }
  return { w: Math.max(TABLEAU.w, fw), h: TABLEAU.h + MAT_IMG.h, tableau: { x: 0, y: 0 }, face: { x: 0, y: TABLEAU.h, w: fw, h: MAT_IMG.h, crop } }
}

// ───────────────────────────── anchor names ─────────────────────────────
/** Names a decision uses in ui.boardTargets.anchors to make a place on the mat clickable. They belong to the mat of the player who decides. */
export const matAnchor = {
  action: (a: FamilyAction | string): string => `mat.action.${a}`,
  ent: (id: string): string => `mat.ent.${id}`,
  spouse: (id: string): string => `mat.spouse.${id}`,
  blackmail: (id: string): string => `mat.bm.${id}`,
  promise: (id: string): string => `mat.promise.${id}`,
  office: (id: OfficeId | string): string => `mat.office.${id}`,
  cash: 'mat.cash',
  tokens: 'mat.tokens',
  supply: 'mat.supply',
  firm: 'mat.firm',
  firmValue: 'mat.firm.value',
  firmShares: 'mat.firm.shares',
  firmShips: 'mat.firm.ships',
  firmStrategy: 'mat.firm.strategy',
} as const
export const isMatAnchor = (name: string): boolean => name.startsWith('mat.')

// ───────────────────────────── the plan: pieces + their positions ─────────────────────────────
export interface MatBase { key: string; x: number; y: number; z?: number; anchor?: string; title?: string }
export type MatItem =
  | (MatBase & { t: 'card'; id: string; w: number; faceDown?: boolean; showBack?: boolean; note?: string; stamp?: string; dim?: boolean })
  | (MatBase & { t: 'coin'; value: number; size: number })
  | (MatBase & { t: 'token'; name: string; size: number; dim?: boolean })
  | (MatBase & { t: 'family'; family: string; design: number; size: number; dim?: boolean })
  | (MatBase & { t: 'bead'; family: string; size: number })
  | (MatBase & { t: 'cube'; kind: 'fatigue' | 'firm' | 'promise'; family?: string; size: number })
  | (MatBase & { t: 'vp'; family: string; label: string; size: number })
  | (MatBase & { t: 'ink'; text: string; size: number; align?: 'left' | 'center' | 'right' })
  | (MatBase & { t: 'slot'; w: number; h: number; label?: string; round?: boolean; right?: boolean })
  | (MatBase & { t: 'plaque'; w: number; h: number; text: string })

export interface MatPlan {
  owner: PlayerId
  family: Family
  mode: MatMode
  face: MatFace
  frame: MatFrame
  crown: boolean
  items: MatItem[]
  /** hotspot places: anchor name -> rectangle in canvas px (a point is a 0-size rect) */
  anchors: Record<string, Rect>
  /** offices held (public), in rail order */
  offices: OfficeId[]
}

const slug = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')
const ORDER_KIND: Record<string, number> = { shipyard: 0, workshop: 1, luxury: 2, prestige: 3 }
const cmpEnt = (a: EnterpriseState, b: EnterpriseState): number => (ORDER_KIND[a.kind]! - ORDER_KIND[b.kind]!) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

/** A row of `n` cards of width `w` starting at x0 and fitting in `span` px: pitch shrinks (cards overlap) when they do not fit. */
export function rowPitch(n: number, w: number, span: number, gap = 6): number {
  if (n <= 1) return w + gap
  return Math.min(w + gap, (span - w) / (n - 1))
}

/** Every office a family holds, in a stable order: the six printed boxes first, then governors. */
export function officesHeld(s: GameState, id: PlayerId): OfficeId[] {
  return (Object.keys(s.offices) as OfficeId[]).filter((o) => s.offices[o].holder === id && s.offices[o].inPlay !== false)
}

export interface PlanInput {
  s: GameState
  owner: PlayerId
  /** may the viewer see this family's face-down cards and secret strategy? (canSeePrivate) */
  see: boolean
  /** blackmail ids the viewer was shown by a card effect (peek) */
  peek?: ReadonlySet<string>
  mode?: MatMode
  face?: MatFace
}

function shipOf(s: GameState, e: EnterpriseState): { loc: string; fatigued: boolean } | null {
  const sh = e.ship ? s.ships[e.ship] : undefined
  return sh ? { loc: sh.location, fatigued: !!sh.fatigued } : null
}
const ZONE_LETTER: Record<string, string> = { W: 'W', S: 'S', E: 'E', china: 'China' }

export function planMat(inp: PlanInput): MatPlan {
  const { s, owner, see } = inp
  const mode = inp.mode ?? 'wide'
  const pl = s.players[owner]!
  const fam = assignFamilies(s)[owner]!
  const crown = !!pl.isCrown
  const face: MatFace = crown || !pl.firm ? 'board' : inp.face ?? 'board'
  const frame = matFrame(mode, face, crown)
  const items: MatItem[] = []
  const anchors: Record<string, Rect> = {}
  const tx = frame.tableau.x, ty = frame.tableau.y
  const fx = frame.face.x, fy = frame.face.y
  const anchor = (name: string, r: Rect) => { anchors[name] = r }
  const famKey = fam.id

  // ── the tableau slots (faint printed outlines, drawn first) ──
  const slotW = T.rows.card
  for (const k of ['shipyard', 'workshop', 'luxury'] as const) {
    const y = ty + T.rows.ys[k]
    for (let i = 0; i < 3; i++) items.push({ t: 'slot', key: `slot:${k}:${i}`, x: tx + T.rows.x + slotW / 2 + i * (slotW + 6), y: y + ROW_CARD_H / 2, w: slotW, h: ROW_CARD_H, label: i === 0 ? (k === 'shipyard' ? 'Shipyards' : k === 'workshop' ? 'Workshops' : 'Luxuries') : undefined })
  }
  items.push({ t: 'slot', key: 'slot:small', x: tx + T.small.x + T.small.w / 2, y: ty + T.small.y + T.small.h / 2, w: T.small.w, h: T.small.h, label: 'Spouses, blackmail, prestige', right: true })

  // ── purse ──
  const cash = pl.cash
  const groups = coinsFor(cash)
  const baseY = ty + T.cash.y + T.cash.h - T.cash.coin / 2 - 6
  anchor(matAnchor.cash, { x: tx + T.cash.x, y: ty + T.cash.y, w: T.cash.w, h: T.cash.h })
  items.push({ t: 'ink', key: 'purse:label', x: tx + T.cash.x + 4, y: ty + T.cash.y + 8, text: `Treasury  £${cash}`, size: 17, align: 'left', title: `£${cash} in the family treasury` })
  groups.forEach((g, gi) => {
    const cx = tx + T.cash.x + 40 + gi * T.cash.pitch
    const shown = Math.min(g.n, 5)
    for (let i = 0; i < shown; i++) items.push({ t: 'coin', key: `coin:${g.value}:${i}`, value: g.value, size: T.cash.coin, x: cx, y: baseY - i * T.cash.shingle, z: i, title: `£${g.value} coin` })
    if (g.n > 5) items.push({ t: 'ink', key: `coin:${g.value}:n`, x: cx + T.cash.coin / 2 - 2, y: baseY + T.cash.coin / 2 - 4, text: `×${g.n}`, size: 18, title: `${g.n} coins of £${g.value}` })
  })
  if (!groups.length) items.push({ t: 'slot', key: 'purse:empty', x: tx + T.cash.x + 40, y: baseY, w: T.cash.coin, h: T.cash.coin, round: true, title: 'No coins' })

  // ── victory points, trophies, passed-law tokens ──
  anchor(matAnchor.tokens, { x: tx + T.tokens.x, y: ty + T.tokens.y, w: T.tokens.w, h: T.tokens.h })
  items.push({ t: 'vp', key: 'vp', family: famKey, label: pl.vp >= 0 ? `${pl.vp} VP` : `−${-pl.vp} VP`, size: 58, x: tx + T.tokens.x + 34, y: ty + T.tokens.y + 36, title: `${pl.vp} victory points` })
  const row = (name: string, n: number, y: number, size: number, title: string) => {
    const shown = Math.min(n, 4)
    for (let i = 0; i < shown; i++) items.push({ t: 'token', key: `${name}:${i}`, name, size, x: tx + T.tokens.x + 26 + i * (size * 0.62), y, z: i, title })
    if (n > 4) items.push({ t: 'ink', key: `${name}:n`, x: tx + T.tokens.x + 26 + 4 * (size * 0.62) + 8, y, text: `×${n}`, size: 17, title })
  }
  if (pl.trophies) row('trophy', pl.trophies, ty + T.tokens.y + 88, 40, `${pl.trophies} trophies (+1 Power each)`)
  if (pl.lawTokens) row('passed_law', pl.lawTokens, ty + T.tokens.y + 124, 38, `${pl.lawTokens} passed-law tokens (+1 Power each)`)

  // ── enterprises, in their rows ──
  const ents = Object.values(s.enterprises).filter((e) => e.owner === owner).sort(cmpEnt)
  for (const kind of ['shipyard', 'workshop', 'luxury'] as const) {
    const list = ents.filter((e) => e.kind === kind)
    const pitch = rowPitch(list.length, slotW, T.rows.w, 6)
    list.forEach((e, i) => {
      const x = tx + T.rows.x + slotW / 2 + i * pitch
      const y = ty + T.rows.ys[kind] + ROW_CARD_H / 2
      const a = matAnchor.ent(e.id)
      anchor(a, { x: x - slotW / 2, y: y - ROW_CARD_H / 2, w: slotW, h: ROW_CARD_H })
      const sh = kind === 'shipyard' ? shipOf(s, e) : null
      const note = kind === 'shipyard'
        ? `${sh ? (sh.loc === 'yard' ? 'Unfitted: the ship is still in the yard' : sh.loc === 'china' ? 'Fitted: sailing in China' : sh.loc.startsWith('firm:') ? 'Sailing for a firm' : `Fitted: ${ZONE_LETTER[sh.loc] ?? sh.loc} zone`) : 'Shipyard'}${e.orphaned ? ', orphaned' : ''}`
        : kind === 'workshop' ? (e.invested ? 'Invested in a firm (card turned over)' : 'Two votes in Parliament') : 'Carries a window tax'
      items.push({ t: 'card', key: `ent:${e.id}`, id: e.id, w: slotW, x, y, z: i, anchor: a, showBack: kind === 'workshop' && !!e.invested, note, stamp: e.orphaned ? 'orphaned' : sh?.fatigued ? 'fatigued' : undefined, title: note })
      if (kind === 'shipyard' && e.ship) {
        const atYard = !sh || sh.loc === 'yard'
        items.push({
          t: 'token', key: `ship:${e.ship}`, name: `ship_${slug(e.ship)}_${sh?.fatigued ? 'fatigued' : 'fresh'}`, size: 54, x: x + slotW / 2 - 22, y: y + ROW_CARD_H / 2 - 6, z: 30 + i, dim: !atYard,
          title: atYard ? `${e.ship}: in the yard` : `${e.ship} is at sea (${ZONE_LETTER[sh!.loc] ?? sh!.loc})`,
        })
        if (!atYard) items.push({ t: 'ink', key: `ship:${e.ship}:z`, x: x + slotW / 2 - 22, y: y + ROW_CARD_H / 2 - 6, text: sh!.loc.startsWith('firm:') ? 'firm' : ZONE_LETTER[sh!.loc] ?? '', size: 17, z: 40 + i })
      }
    })
  }

  // ── spouses, prestige enterprises, blackmail, promises ──
  const smallH = Math.round((T.small.card * 813) / 520)
  const smallY = ty + T.small.y + smallH / 2
  const small: { key: string; id: string; anchor: string; faceDown?: boolean; note?: string; stamp?: string; title?: string }[] = []
  for (const x of pl.spouses) small.push({ key: `sp:${x}`, id: x, anchor: matAnchor.spouse(x), title: `${PRESTIGE[x]?.name ?? 'Spouse'}: ${PRESTIGE[x]?.vp ?? 0} VP` })
  for (const e of ents.filter((q) => q.kind === 'prestige')) small.push({ key: `ent:${e.id}`, id: e.id, anchor: matAnchor.ent(e.id), note: 'A prestige enterprise' })
  pl.blackmail.forEach((b, bi) => {
    const known = b.faceUp || see || (inp.peek?.has(b.id) ?? false)
    // a card the viewer may not know is only a card back: no id in its key, anchor, title or art (a rule the test checks)
    small.push(known
      ? { key: `bm:${b.id}`, id: b.id, anchor: matAnchor.blackmail(b.id), stamp: b.faceUp ? 'played' : undefined, note: b.faceUp ? 'Played face up' : 'Face-down: only you can see this.' }
      : { key: `bm:down:${bi}`, id: 'back_blackmail', anchor: '', faceDown: true, title: 'A face-down blackmail card' })
  })
  const sp = rowPitch(small.length, T.small.card, T.small.w, 6)
  small.forEach((c, i) => {
    const x = tx + T.small.x + T.small.card / 2 + i * sp
    if (c.anchor) anchor(c.anchor, { x: x - T.small.card / 2, y: smallY - smallH / 2, w: T.small.card, h: smallH })
    items.push({ t: 'card', key: c.key, id: c.id, w: T.small.card, x, y: smallY, z: i, anchor: c.anchor || undefined, faceDown: c.faceDown, note: c.note, stamp: c.stamp, title: c.title })
  })

  // ── the office rail: every office the family holds as its real card ──
  const offices = officesHeld(s, owner)
  const op = offices.length > 1 ? Math.min(T.office.pitch, (T.rail.h - T.office.y0 - 20 - (T.office.w * 813) / 520) / (offices.length - 1)) : T.office.pitch
  const oh = (T.office.w * 813) / 520
  items.push({ t: 'ink', key: 'rail:label', x: tx + T.rail.w / 2, y: ty + 18, text: offices.length ? 'Offices' : 'No offices', size: 17, align: 'center' })
  offices.forEach((o, i) => {
    const x = tx + T.office.x + T.office.w / 2
    const y = ty + T.office.y0 + oh / 2 + i * op
    const a = matAnchor.office(o)
    anchor(a, { x: x - T.office.w / 2, y: y - oh / 2, w: T.office.w, h: Math.min(op, oh) })
    const off = s.offices[o]
    items.push({ t: 'card', key: `office:${o}`, id: o, w: T.office.w, x, y, z: i, anchor: a, note: off.fatigue ? `${off.fatigue} fatigue` : undefined })
    for (let f = 0; f < Math.min(off.fatigue, 5); f++) items.push({ t: 'cube', key: `office:${o}:f${f}`, kind: 'fatigue', size: 26, x: x - T.office.w / 2 + 16 + f * 17, y: y - oh / 2 + Math.min(op, oh) - 14, z: 50 + i, title: `${off.fatigue} fatigue` })
    if (off.treasury) items.push({ t: 'ink', key: `office:${o}:t`, x: x + T.office.w / 2 - 6, y: y - oh / 2 + 12, text: `£${off.treasury}`, size: 17, align: 'right', z: 50 + i, title: `£${off.treasury} in the office treasury` })
  })

  // ── family pieces still in the supply ──
  const cap = pieceCap(s, owner)
  const sup = Math.max(0, cap - piecesOnBoard(s, owner))
  anchor(matAnchor.supply, { x: tx + T.supply.x - 14, y: ty + T.supply.y - 20, w: T.supply.max * T.supply.pitch + 40, h: 40 })
  const shownPieces = Math.min(sup, T.supply.max)
  for (let i = 0; i < shownPieces; i++) items.push({ t: 'family', key: `sup:${i}`, family: famKey, design: owner * 3 + i, size: T.supply.size, x: tx + T.supply.x + i * T.supply.pitch, y: ty + T.supply.y, z: i, title: `${sup} family pieces in the supply` })
  if (sup > shownPieces) items.push({ t: 'ink', key: 'sup:n', x: tx + T.supply.x + shownPieces * T.supply.pitch + 12, y: ty + T.supply.y, text: `+${sup - shownPieces}`, size: 17, align: 'left' })
  if (!sup) items.push({ t: 'ink', key: 'sup:none', x: tx + T.supply.x, y: ty + T.supply.y, text: 'no pieces left in the supply', size: 16, align: 'left' })

  // ── the printed face ──
  if (!crown && face === 'board') {
    FAMILY_ACTIONS.forEach((a) => {
      const [rx, ry] = ROUNDEL[a]
      const x = fx + rx, y = fy + ry
      anchor(matAnchor.action(a), { x: x - ROUNDEL_R - 3, y: y - ROUNDEL_R - 3, w: 2 * ROUNDEL_R + 6, h: 2 * ROUNDEL_R + 6 })
    })
    if (pl.opportunity && !pl.opportunityRemoved) {
      const [rx, ry] = ROUNDEL[pl.opportunity]
      items.push({ t: 'bead', key: 'bead', family: famKey, size: 38, x: fx + rx + 6, y: fy + ry + 4, z: 80, title: 'The opportunity marker: take this action twice' })
    }
  }
  if (crown && s.crown) {
    // the printed climate strip of the Crown board (centres measured on the 1000 x 1630 raster) carries the climate cube; the promise cubes lie in the tableau
    const k = frame.face.h / CROWN_IMG.h
    const cx = CROWN_CLIMATE_X[s.crown.climate] ?? CROWN_CLIMATE_X[2]!
    items.push({ t: 'cube', key: 'climate', kind: 'promise', size: 36, x: fx + cx * k, y: fy + CROWN_CLIMATE_Y * k - 4, z: 5, title: `Climate: ${CLIMATES[s.crown.climate] ?? ''}` })
    const cubes = (name: string, n: number, y: number, who?: PlayerId) => {
      if (who !== undefined) items.push({ t: 'family', key: `cc:${name}:who`, family: assignFamilies(s)[who]?.id ?? 'crown', design: who, size: 30, x: tx + T.tokens.x + 14, y, title: `Promise cubes held by ${s.players[who]?.name ?? 'a player'}` })
      for (let i = 0; i < Math.min(n, 4); i++) items.push({ t: 'cube', key: `cc:${name}:${i}`, kind: 'promise', size: 30, x: tx + T.tokens.x + 44 + i * 20, y, z: i, title: `${n} promise cubes` })
      items.push({ t: 'ink', key: `cc:${name}:n`, x: tx + T.tokens.x + 44 + Math.min(n, 4) * 20 + 6, y, text: `×${n}`, size: 17, title: `${n} promise cubes` })
    }
    cubes('crown', s.crown.cubes.crown, ty + T.tokens.y + 80)
    Object.entries(s.crown.cubes.humans).slice(0, 2).forEach(([h, n], i) => cubes(`h${h}`, n, ty + T.tokens.y + 110 + i * 30, Number(h)))
  }
  if (!crown && face === 'charter' && pl.firm) {
    const f = pl.firm
    anchor(matAnchor.firm, { x: fx, y: fy, w: frame.face.w, h: frame.face.h })
    anchor(matAnchor.firmValue, { x: fx + CHARTER.value.x, y: fy + CHARTER.value.y, w: CHARTER.value.w, h: CHARTER.value.h })
    const [vx, vy] = valueBoxCentre(f.valueIndex)
    items.push({ t: 'cube', key: 'firm:value', kind: 'firm', family: famKey, size: 54, x: fx + vx, y: fy + vy, z: 5, title: `Firm value ${f.valueIndex + 1}` })
    // treasuries: the printed coin piles
    const pile = (name: string, n: number, cx: number, cy: number) => {
      const gs = coinsFor(n)
      gs.forEach((g, gi) => {
        const shown = Math.min(g.n, 4)
        for (let i = 0; i < shown; i++) items.push({ t: 'coin', key: `${name}:${g.value}:${i}`, value: g.value, size: 46, x: fx + cx + (gi - (gs.length - 1) / 2) * 44, y: fy + cy - i * 7, z: i, title: `£${n} ${name === 'india' ? 'in the India Treasury' : 'in the London Treasury'}` })
        if (g.n > 4) items.push({ t: 'ink', key: `${name}:${g.value}:n`, x: fx + cx + (gi - (gs.length - 1) / 2) * 44 + 18, y: fy + cy + 24, text: `×${g.n}`, size: 16 })
      })
      items.push({ t: 'ink', key: `${name}:n`, x: fx + cx, y: fy + cy + 40, text: `£${n}`, size: 19, align: 'center' })
    }
    pile('india', f.india, CHARTER.india[0], CHARTER.india[1] - 14)
    pile('london', f.london, CHARTER.london[0], CHARTER.london[1] - 14)
    // shares: family pieces of whoever holds them
    f.shares.slice(0, 10).forEach((o, i) => items.push({ t: 'family', key: `fsh:${i}`, family: assignFamilies(s)[o]?.id ?? 'crown', design: o * 3 + i, size: 46, x: fx + CHARTER.shares.x0 + i * CHARTER.shares.pitch, y: fy + CHARTER.shares.y, z: i, title: `A firm share held by player ${o}` }))
    anchor(matAnchor.firmShares, { x: fx + 735, y: fy + 295, w: 390, h: 70 })
    // ships fitted for the firm
    const ships = Object.keys(s.ships).filter((n) => s.ships[n]!.location === `firm:${owner}`).sort()
    ships.forEach((n, i) => items.push({ t: 'token', key: `fship:${n}`, name: `ship_${slug(n)}_${s.ships[n]!.fatigued ? 'fatigued' : 'fresh'}`, size: 58, x: fx + CHARTER.ships.x + 34 + i * 50, y: fy + CHARTER.ships.y + 60 + (i % 2) * 8, z: i, title: `${n} trades for this firm` }))
    anchor(matAnchor.firmShips, { x: fx + CHARTER.ships.x, y: fy + CHARTER.ships.y, w: CHARTER.ships.w, h: CHARTER.ships.h })
    // strategy: secret until revealed
    const revealed = !!(s.ext.firms as { revealed?: Record<number, boolean> } | undefined)?.revealed?.[owner]
    const st = f.strategy
    anchor(matAnchor.firmStrategy, { x: fx + CHARTER.strategy[0] - 70, y: fy + CHARTER.strategy[1] - 20, w: 140, h: 40 })
    if (st) items.push({ t: 'plaque', key: 'firm:strategy', w: 128, h: 32, x: fx + CHARTER.strategy[0], y: fy + CHARTER.strategy[1], text: see || revealed ? (st.kind === 'hobnob' ? 'Hobnob in London' : `Sail ${st.zone}, bid £${st.bid}`) : 'Set (hidden)', title: see || revealed ? 'The firm’s strategy' : 'Secret until revealed' })
  }
  return { owner, family: fam, mode, face, frame, crown, items, anchors, offices }
}

/** Does this plan hold a piece for every named anchor? (a decision's `mat.*` names that the mat cannot place are dropped by the dock) */
export const hasAnchor = (p: MatPlan, name: string): boolean => name in p.anchors
