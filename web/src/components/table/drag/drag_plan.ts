// What can be picked up and where it can be dropped for the open decision: a PURE function of (state, the pending decision, its engine options, the decision's board
// targets). It never builds an action: every drop is `act(<one of the engine's own options>)`, or the click handler of the decision's own hotspot (the two-step picks
// the views keep locally). The four interactions (NOTES/flow_drag.md):
//   (a) Chairman: coins from the Balance pawn onto an office treasury        (ops_chairman_action: allocate)
//   (b) writers / officers: a family piece onto a Presidency's writers box (family_action: enlist_writer), a writer from its box onto an order (pres_trade_place),
//       an officer in training onto an Army (ops_military_assign), a piece from one Army onto another (ops_military_transfer)
//   (c) ships: a ship from the yard ("In port") or the supply onto a sea tray   (ops_shipping_action: fit / lease / buy, ops_gg_choice: ship)
//   (d) family actions: the family piece or the opportunity bead onto an action roundel of the mat, a family piece onto a Stock Exchange oval, a prize
import { supply } from '../../../../../engine/src/mech/basic.js'
import type { Action, GameState, Pending, PlayerId, Presidency } from '../../../../../engine/src/types.js'
import { PRESIDENCIES } from '../../../../../engine/src/types.js'
import * as L from '../../../boardLayout.js'
import type { Pt, Rect } from '../../../boardLayout.js'
import { assignFamilies } from '../../../lib/families.js'
import { officeName, playerName, regionName } from '../../../lib/format.js'
import { act as actNow, batch, session } from '../../../session.js'
import { ui, type BoardTargets } from '../../../ui.js'
import { stockAnchor, writersBoxAnchor } from '../../../views/people_targets.js'
import { treasuryRect } from '../../../views/table_targets.js'
import { OFFICER_SIZE, WRITER_SIZE } from '../layers/offices_geom.js'
import { armyPlacement } from '../layers/armies_slots.js'
import { PORT_SHIP_W } from '../layers/sea_layout.js'
import { portPlan, portSlot, shipKey } from '../layers/map_logic.js'
import { anchorRect } from '../view.js'
import { NO_PLAN, type BoardSource, type DragPiece, type DragPlan, type DropZone } from './drag_types.js'

/** The things a drop does to the game (replaceable in tests). */
export interface DragDeps {
  act: (a: Action) => boolean
  /** the options of the live decision (they change after every act) */
  options: () => Action[]
  /** the click of the decision's own hotspot for this anchor (its local handler first, else its engine option) */
  click: (anchor: string) => boolean
  /** the Company Balance right now */
  balance: () => number
}
export const liveDeps: DragDeps = {
  act: actNow,
  options: () => session.get().options,
  balance: () => session.get().state?.company.balance ?? 0,
  click: (name) => {
    const t = ui.get().boardTargets
    if (t.anchorActions?.[name]?.() === true) return true
    const idx = t.anchors?.[name]
    const o = idx !== undefined && idx >= 0 ? session.get().options[idx] : undefined
    return o ? actNow(o) : false
  },
}

export interface PlanInput {
  s: GameState
  pending: Pending | null
  options: Action[]
  targets: BoardTargets
  /** the decision belongs to a person at the table (an agent's / a bot's moves are never carried out by hand) */
  mine: boolean
  /** a decision key and the first writer already dropped of a two-writer move (see `familyPlan`) */
  key?: string
  firstWriter?: Presidency | null
  setFirstWriter?: (p: Presidency | null) => void
  deps?: DragDeps
}

const cap = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1)
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n))
const famOf = (s: GameState, owner: PlayerId): string => assignFamilies(s)[owner]?.id ?? 'hastings'
/** a rect around a point (board points) */
const around = (p: Pt, w: number, h = w): Rect => ({ x: p[0] - w / 2, y: p[1] - h / 2, w, h })
const rectOf = (name: string): Rect | undefined => {
  const r = anchorRect(name)
  return r && r.w > 0 && r.h > 0 ? r : undefined
}

/** the sea tray (or the China lane) a ship may go to */
const zoneRect = (z: string): Rect | undefined => (z === 'china' ? { ...L.china.rect } : L.seaZones[z as L.SeaZoneId]?.tray)
const zoneName = (z: string): string => (z === 'china' ? 'china.rect' : `seaZones.${z}.tray`)
const ZONE_LABEL: Record<string, string> = { W: 'West Indian Sea', S: 'South Indian Sea', E: 'East Indian Sea', china: 'China' }

// ───────────────────────── (a) Chairman: coins from the Balance onto an office treasury ─────────────────────────
/** Hand `n` coins of the Company Balance to an office through the engine's own `allocate` options (largest offered amount first); when the Balance is empty the Chairman is finished (like "Pay out and finish"). One batch = one Undo. */
export function dropCoins(office: string, n: number, d: DragDeps = liveDeps): boolean {
  return batch(() => {
    let need = n
    let did = false
    while (need > 0) {
      const best = d.options().filter((a) => a.type === 'allocate' && a.office === office && (a.amount as number) <= need).sort((a, b) => (b.amount as number) - (a.amount as number))[0]
      if (!best || !d.act(best)) break
      need -= best.amount as number
      did = true
    }
    if (did && d.balance() === 0) {
      const done = d.options().find((a) => a.type === 'done')
      if (done) d.act(done)
    }
    return did
  })
}
function coinPlan(i: PlanInput, d: DragDeps): BoardSource[] {
  const { s, options } = i
  const balance = s.company.balance
  if (balance <= 0) return []
  const offices = [...new Set(options.filter((a) => a.type === 'allocate').map((a) => a.office as string))]
  const zones: DropZone[] = []
  for (const o of offices) {
    const name = treasuryRect(o)
    const rect = name ? rectOf(name) : undefined
    if (!name || !rect) continue
    zones.push({ name, rect, label: `Give to the ${officeName(o)}`, drop: ({ all }) => dropCoins(o, all ? d.balance() : 1, d) })
  }
  if (!zones.length) return []
  const p = L.balance[clamp(balance, 0, L.balance.length - 1)]!
  const piece: DragPiece = {
    id: 'coin', kind: 'coin', onBoard: true, art: { t: 'coin', value: 1, size: 40 }, coins: { one: 1, all: balance }, zones,
    label: `Drag a £1 coin from the Company Balance to an office treasury (hold, or Shift, to carry all £${balance})`,
  }
  return [{ piece, p, w: 64, h: 64 }]
}

// ───────────────────────── (d) / (b) family pieces and the opportunity bead ─────────────────────────
const pk = (a: Action): Presidency[] => (a.presidencies as Presidency[] | undefined) ?? []

function familyPlan(i: PlanInput, d: DragDeps): { family: DragPiece | null; bead: DragPiece | null } {
  const { s, options, targets, pending } = i
  const me = pending?.player
  if (pending === null || me === null || me === undefined) return { family: null, bead: null }
  const pl = s.players[me]
  if (!pl) return { family: null, bead: null }
  const zones: DropZone[] = []
  const roundels: DropZone[] = []
  const isFamily = pending.kind === 'family_action' && (pending.data as { stage?: string }).stage !== 'crown'
  if (isFamily && supply(s, me) > 0) {
    // enlist a writer: one drop on a Presidency's writers box. With 4+ vacant offices a second writer is free: the first drop picks the first Presidency, the second the bonus one.
    const writers = options.map((a, k) => ({ a, k })).filter(({ a }) => a.type === 'family_action' && a.action === 'enlist_writer')
    const bonus = writers.some(({ a }) => pk(a).length === 2)
    const first = i.firstWriter ?? null
    for (const pr of PRESIDENCIES) {
      const singles = writers.filter(({ a }) => pk(a).length === 1 && pk(a)[0] === pr)
      if (!singles.length) continue
      const name = writersBoxAnchor(pr)
      const rect = rectOf(name)
      if (!rect) continue
      const label = bonus ? (first ? `Second writer, free: ${cap(regionName(pr))}` : `Writer: ${cap(regionName(pr))} (a free second one follows)`) : `Writer: ${cap(regionName(pr))}`
      zones.push({
        name, rect, label,
        drop: () => {
          if (bonus) {
            if (!first) { i.setFirstWriter?.(pr); return true }
            const pair = writers.find(({ a }) => pk(a).length === 2 && pk(a)[0] === first && pk(a)[1] === pr)
            i.setFirstWriter?.(null)
            return pair ? d.act(pair.a) : false
          }
          return singles.length === 1 ? d.act(singles[0]!.a) : d.click(name)
        },
      })
    }
    // seek a Company share: a drop on a free Stock Exchange oval
    const bySlot = new Map<number, Action[]>()
    for (const a of options) if (a.type === 'family_action' && a.action === 'seek_share' && a.slot !== undefined) bySlot.set(Number(a.slot), [...(bySlot.get(Number(a.slot)) ?? []), a])
    for (const [slot, list] of bySlot) {
      const name = stockAnchor(slot)
      const oval = L.court.stock[slot]
      if (!oval) continue
      const rect = around(oval.center as Pt, oval.rx * 2 + 16, oval.ry * 2 + 16)
      zones.push({ name, rect, label: targets.anchorLabels?.[name] ?? 'Seek a Company share here', drop: () => (list.length === 1 ? d.act(list[0]!) : d.click(name)) })
    }
  }
  // the printed action roundels on the mat (the decision's own hotspots: dropping is clicking them)
  for (const name of Object.keys(targets.anchors ?? {})) {
    if (!name.startsWith('mat.action.')) continue
    roundels.push({ name, label: targets.anchorLabels?.[name] ?? 'Take this action', drop: () => d.click(name) })
  }
  // retire to a prize (the decision's own prize hotspots)
  if (options.some((a) => a.type === 'retire' || a.type === 'special_retire')) {
    for (const name of Object.keys(targets.anchors ?? {})) {
      const rect = /^prizes\.\d+\.rect$/.test(name) ? rectOf(name) : undefined
      if (rect) zones.push({ name, rect, label: targets.anchorLabels?.[name] ?? 'Retire to this prize', drop: () => d.click(name) })
    }
  }
  const fam = famOf(s, me)
  const all = [...zones, ...roundels]
  const family: DragPiece | null = all.length
    ? { id: 'family', kind: 'family', owner: me, art: { t: 'family', family: fam, design: me * 3, size: 40 }, label: 'Drag a family piece onto the place it goes', zones: all }
    : null
  const bead: DragPiece | null = roundels.length && pl.opportunity && !pl.opportunityRemoved
    ? { id: 'bead', kind: 'bead', owner: me, art: { t: 'bead', family: fam, size: 40 }, label: 'Drag your opportunity bead onto an action', zones: roundels }
    : null
  return { family, bead }
}

// ───────────────────────── (b) writers: from the box onto an order ─────────────────────────
function writerSlot(pres: Presidency, i: number): Pt {
  const slots = L.offices[`president_${pres}` as 'president_bombay'].writers!.slots
  const slot = slots[Math.min(i, slots.length - 1)]!
  const extra = Math.max(0, i - (slots.length - 1))
  return [slot[0] + extra * 3, slot[1] - extra * 3]
}
function tradePlan(i: PlanInput, d: DragDeps): BoardSource[] {
  const { s, options, pending } = i
  const pres = (pending?.data as { pres?: Presidency } | undefined)?.pres
  if (!pres) return []
  const places = options.filter((a) => a.type === 'trade_place')
  if (!places.length) return []
  const box = s.writers[pres] ?? []
  const owners = [...new Set(places.map((a) => (a.writer === undefined ? null : Number(a.writer))))]
  const out: BoardSource[] = []
  for (const owner of owners) {
    const idx = owner === null ? (box.length ? 0 : -1) : box.indexOf(owner)
    if (idx < 0) continue
    const who = owner ?? box[0]!
    const zones: DropZone[] = []
    for (const a of places) {
      if ((a.writer === undefined ? null : Number(a.writer)) !== owner) continue
      const pos = L.ORDER_POS[a.order as string]
      if (!pos) continue
      zones.push({ name: `order:${a.order}`, rect: around(pos, 72, 80), label: `Place ${owner === null ? 'a writer' : `${playerName(s, owner)}'s writer`} on this order`, drop: () => d.act(a) })
    }
    if (!zones.length) continue
    const piece: DragPiece = {
      id: `writer:${who}`, kind: 'writer', owner: who, onBoard: true, art: { t: 'family', family: famOf(s, who), design: who * 3 + 2, size: 34 }, zones,
      label: `Drag ${playerName(s, who)}'s writer onto an order`,
    }
    out.push({ piece, p: writerSlot(pres, idx), w: Math.max(40, WRITER_SIZE + 12), h: Math.max(40, WRITER_SIZE + 12) })
  }
  return out
}

// ───────────────────────── (b) officers and regiments: onto an Army ─────────────────────────
function armyPlan(i: PlanInput, d: DragDeps): BoardSource[] {
  const { s, options, pending } = i
  const out: BoardSource[] = []
  const armyZone = (army: string, a: Action, label: string): DropZone | null => {
    const name = `armies.${army}.rect`
    const rect = rectOf(name)
    return rect ? { name, rect, label, drop: () => d.act(a) } : null
  }
  if (pending?.kind === 'ops_military_assign') {
    // the first officer in training goes to the Army of your choice
    const owner = (pending.data as { owner?: PlayerId }).owner
    const idx = owner === undefined ? -1 : s.officersInTraining.indexOf(owner)
    const slots = L.offices.military_affairs.officersInTraining?.slots
    if (idx < 0 || !slots) return []
    const zones = options.flatMap((a) => (a.type === 'assign' ? [armyZone(String(a.army), a, `Send the officer to the Army of ${cap(regionName(String(a.army)))}`)] : [])).filter((z): z is DropZone => !!z)
    if (!zones.length) return []
    const slot = slots[Math.min(idx, slots.length - 1)]!
    const piece: DragPiece = { id: `officer:${owner}`, kind: 'officer', owner, onBoard: true, art: { t: 'family', family: famOf(s, owner!), design: owner! * 3 + 4, size: 38 }, zones, label: 'Drag the officer onto an Army' }
    out.push({ piece, p: slot, w: 46, h: 46 })
  } else if (pending?.kind === 'ops_military_transfer') {
    const seen = new Map<string, Action[]>()
    for (const a of options) if (a.type === 'transfer') { const k = `${a.from}|${a.kind}|${a.owner ?? ''}`; seen.set(k, [...(seen.get(k) ?? []), a]) }
    for (const [k, list] of seen) {
      const first = list[0]!
      const from = String(first.from) as Presidency
      const items = armyPlacement(s, from).items.filter((it) => (first.kind === 'officer' ? it.kind === 'officer' && it.owner === Number(first.owner) : it.kind === 'regiment'))
      const it = items.find((x) => !x.exhausted) ?? items[0]
      if (!it) continue
      const zones = list.map((a) => armyZone(String(a.to), a, `To the Army of ${cap(regionName(String(a.to)))}`)).filter((z): z is DropZone => !!z)
      if (!zones.length) continue
      const officer = it.kind === 'officer'
      const piece: DragPiece = {
        id: `move:${k}`, kind: officer ? 'officer' : 'regiment', onBoard: true, owner: officer ? it.owner : undefined, zones,
        art: officer ? { t: 'family', family: famOf(s, it.owner), design: it.owner * 3 + 4, size: 38 } : { t: 'token', k: 'tokens/regiment', size: 40 },
        label: officer ? `Drag ${playerName(s, it.owner)}'s officer to another Army` : 'Drag a regiment to another Army',
      }
      out.push({ piece, p: it.p, w: OFFICER_SIZE + 10, h: OFFICER_SIZE + 10 })
    }
  }
  return out
}

// ───────────────────────── (c) ships: from the yard / the supply onto a sea tray ─────────────────────────
/** Where the leased / Company ship tokens wait to be launched: the two berths of the "In port" box that no family ship ever uses (8 x 3 berths, 22 family ships; the supply of ship tokens has no printed place). */
export const SUPPLY_SHIPS: { company: Pt; leased: Pt } = { leased: portSlot(22), company: portSlot(23) }
function shipPlan(i: PlanInput, d: DragDeps): BoardSource[] {
  const { s, options } = i
  const out: BoardSource[] = []
  const zonesOf = (list: Action[], label: string): DropZone[] => list.flatMap((a) => {
    const z = String(a.zone)
    const rect = zoneRect(z)
    return rect ? [{ name: zoneName(z), rect, label: `${label}: ${ZONE_LABEL[z] ?? z}`, drop: () => d.act(a) }] : []
  })
  // a family ship waiting on its shipyard (fit): it stands In port
  const fits = new Map<string, Action[]>()
  for (const a of options) if (a.type === 'fit' && typeof a.ship === 'string') fits.set(a.ship, [...(fits.get(a.ship) ?? []), a])
  const port = portPlan(s)
  for (const [name, list] of fits) {
    const slot = port.slots.find((x) => x.ship.tok.name === name)
    const zones = zonesOf(list, `Fit ${name}`)
    if (!slot || !zones.length) continue
    out.push({ piece: { id: `ship:${name}`, kind: 'ship', onBoard: true, art: { t: 'token', k: shipKey(slot.ship.tok), size: 52 }, zones, label: `Drag ${name} from the yard onto a sea` }, p: slot.p, w: PORT_SHIP_W + 10, h: PORT_SHIP_W + 6 })
  }
  // a leased / Company ship from the supply
  const supplyOf = (type: 'lease' | 'buy' | 'ship', id: string, at: Pt, art: string, label: string, caption: string): void => {
    const list = options.filter((a) => a.type === type)
    const zones = zonesOf(list, label)
    if (zones.length) out.push({ piece: { id, kind: 'ship', onBoard: true, art: { t: 'token', k: art, size: 52 }, zones, label: `${label}: drag the ship onto a sea` }, p: at, w: PORT_SHIP_W + 6, h: PORT_SHIP_W, draw: { k: art, w: PORT_SHIP_W, caption } })
  }
  supplyOf('lease', 'ship:lease', SUPPLY_SHIPS.leased, 'tokens/ship_extra', 'Lease a ship', '£2')
  supplyOf('buy', 'ship:buy', SUPPLY_SHIPS.company, 'tokens/ship_company', 'Buy a Company ship', '£5')
  if (i.pending?.kind === 'ops_gg_choice') supplyOf('ship', 'ship:gg', SUPPLY_SHIPS.company, 'tokens/ship_company', 'Add a Company ship', '')
  return out
}

// ───────────────────────── the plan ─────────────────────────
/** Everything that can be picked up for the open decision (empty unless a person at the table decides). */
export function planDrags(i: PlanInput): DragPlan {
  const { pending } = i
  if (!i.mine || !pending || i.options.length === 0) return NO_PLAN
  const d = i.deps ?? liveDeps
  const board: BoardSource[] = []
  switch (pending.kind) {
    case 'ops_chairman_action': board.push(...coinPlan(i, d)); break
    case 'pres_trade_place': board.push(...tradePlan(i, d)); break
    case 'ops_military_assign': case 'ops_military_transfer': board.push(...armyPlan(i, d)); break
    case 'ops_shipping_action': case 'ops_gg_choice': board.push(...shipPlan(i, d)); break
    default: break
  }
  const f = familyPlan(i, d)
  if (!board.length && !f.family && !f.bead) return NO_PLAN
  return { board, family: f.family, bead: f.bead }
}

// ───────────────────────── framing ─────────────────────────
/** The board area a drag needs on screen: every piece standing on the board that can be picked up and every board zone it may go to (a family piece's zones too). null when nothing stands on the board. */
export function dragArea(plan: DragPlan): Rect | null {
  const rs: Rect[] = []
  for (const b of plan.board) {
    rs.push(around(b.p, b.w + 24, b.h + 24))
    for (const z of b.piece.zones) if (z.rect) rs.push(z.rect)
  }
  if (rs.length && plan.family) for (const z of plan.family.zones) if (z.rect) rs.push(z.rect)
  if (!rs.length) return null
  const x0 = Math.min(...rs.map((r) => r.x)); const y0 = Math.min(...rs.map((r) => r.y))
  const x1 = Math.max(...rs.map((r) => r.x + r.w)); const y1 = Math.max(...rs.map((r) => r.y + r.h))
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
}
/** Does the camera's window (board points) hold the whole rectangle? */
export function windowHolds(win: Rect, r: Rect, slack = 8): boolean {
  return r.x >= win.x - slack && r.y >= win.y - slack && r.x + r.w <= win.x + win.w + slack && r.y + r.h <= win.y + win.h + slack
}
