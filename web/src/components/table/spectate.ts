// Spectating other seats: PURE logic that turns one applied action (state before + state after + the engine's log lines) into a `Move`:
// who acted, a plain-words sentence ("Hastings (bot) borrows £5 for the Company: Debt 1 → 4"), and the list of `Change`s expressed as BOARD ANCHORS
// (boardLayout names such as `tracks.debt.4`, `offices.president_madras.treasury`, `map.orders.bengal_1`) so the camera, the rings and the trails
// know where to look. Nothing here touches the DOM or the session (SpectateDock.tsx / layers/SpectateLayer.tsx do); see NOTES/table_spectate.md.
import { BLACKMAIL, ORDER_DEFS, STANDING } from '../../../../engine/src/data/index.js'
import type { Action, GameState, OfficeId, PlayerId, Presidency, RegionId, SeaZone } from '../../../../engine/src/types.js'
import { BOARD_H, BOARD_W, type Rect } from '../../boardLayout.js'
import { CROWN_FAMILY, assignFamilies } from '../../lib/families.js'
import { cap, cardName, gbp, humanize, orderLabel, officeName, playerColor, playerName, regionName, slotLabel } from '../../lib/format.js'
import { ZONE_NAME } from '../../mapLayout.js'
import type { MoveEvent } from '../../session.js'
import { officeBoxAnchor, treasuryAnchors } from './layers/offices_geom.js'
import { anchorsBBox } from './view.js'

// ───────────────────────────── types ─────────────────────────────
export type ChangeKind = 'track' | 'treasury' | 'office' | 'piece' | 'army' | 'ship' | 'region' | 'order' | 'card' | 'misc'
export interface Change {
  kind: ChangeKind
  /** where the thing is NOW (anchor names or prefixes, see view.anchorsBBox); empty for things that live off the board (the tray, a family mat) */
  anchors: string[]
  /** where it was (a trail is drawn from here to `anchors`) */
  from?: string[]
  /** the family whose piece moved (null: the Company / nobody in particular) */
  player: PlayerId | null
  /** one phrase for the ticker: "Debt 1 → 4" */
  text: string
  /** the short number printed on the board next to the new place: "1 → 4", "+£3", "+1" */
  badge: string
  /** importance for ranking and for what the camera frames first */
  w: number
  /** counts for framing the camera (false: the turn / phase markers, which move all the time) */
  cam: boolean
}
export type SeatClass = 'human' | 'bot' | 'agent' | 'crown'
export interface MoveCtx {
  /** seat kinds by player id (session.seatKinds) */
  seatKinds: readonly SeatClass[]
}
export interface Move {
  id: number
  actor: PlayerId | null
  /** how the viewer should think of the actor: a bot, the Crown, or a person */
  kind: SeatClass
  /** seats the device belongs to right now: the viewer's own move is not spectated */
  local: boolean
  name: string
  /** "Hastings (bot) borrows £5 for the Company" */
  headline: string
  /** "Debt 1 → 4, Balance £7 → £12" */
  detail: string
  /** headline + ': ' + detail, the ticker line */
  text: string
  changes: Change[]
  /** nothing happened that a spectator could see (a bot's "done", "pass", an empty vote) */
  silent: boolean
  /** colour of the family that acted */
  color: string
  /** the family piece to draw next to the ticker line ('crown' for the Crown) */
  family: string
  /** the board rectangle the camera should frame (null: nothing on the board to frame, or too much: show the whole board) */
  frame: Rect | null
  /** true when the changed places are too many for one view: the camera should show the whole board */
  wide: boolean
}

const BOARD_AREA = BOARD_W * BOARD_H
const PRES_NAME: Record<Presidency, string> = { bombay: 'Bombay', madras: 'Madras', bengal: 'Bengal' }
const zoneName = (z: string): string => ZONE_NAME[z] ?? z
const clamp = (n: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, n))
const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`
const signed = (n: number): string => (n > 0 ? `+${n}` : n === 0 ? '0' : `−${Math.abs(n)}`)
const standingLabel = (i: number): string => (i <= STANDING.failure ? 'F' : String(i))

// ───────────────────────────── anchors of things ─────────────────────────────
const regionOfGovernor = (o: string): RegionId | null => (/^governor_(?!general)/.test(o) ? (o.slice(9) as RegionId) : null)
/** The board anchor where an office's holder (or its card) stands. */
export function officeAnchor(o: OfficeId): string | null {
  if (o === 'superintendent_china') return 'china.office'
  const g = regionOfGovernor(o)
  if (g) return `map.governor.${g}`
  return officeBoxAnchor(o)
}
const trackAnchor = (track: 'standing' | 'debt' | 'balance' | 'vp' | 'votes' | 'turn', i: number): string => {
  const max = { standing: 7, debt: 8, balance: 40, vp: 20, votes: 10, turn: 8 }[track]
  const lo = track === 'votes' ? -10 : track === 'turn' ? 1 : 0
  return `tracks.${track}.${clamp(i, lo, max)}`
}
const vpAnchor = (vp: number): string => (vp < 0 ? `tracks.vpNeg.${clamp(-vp, 1, 3)}` : trackAnchor('vp', vp))
const zoneAnchor = (z: string): string[] => (z === 'china' ? ['china.ships'] : z === 'W' || z === 'S' || z === 'E' ? [`seaZones.${z}.tray`] : [])

// ───────────────────────────── the diff ─────────────────────────────
const mk = (c: Partial<Change> & Pick<Change, 'kind' | 'text'>): Change => ({ anchors: [], player: null, badge: '', w: 5, cam: true, ...c })

/** Where each kind of piece stands, as location keys: `box:bombay` (a Presidency's writers box), `order:bengal_1`, `oit`, `army:madras`, `court`, `stock:2`, `chairman`, `pens`, `prize:3`, `prison`. */
function pieceMap(s: GameState): Map<string, string[]> {
  const m = new Map<string, string[]>()
  const put = (cls: string, loc: string): void => { const a = m.get(cls); if (a) a.push(loc); else m.set(cls, [loc]) }
  for (const pres of ['bombay', 'madras', 'bengal'] as const) {
    for (const p of s.writers[pres] ?? []) put(`writer|${p}`, `box:${pres}`)
    for (const pc of s.armies[pres]?.pieces ?? []) if (pc.kind === 'officer') put(`officer|${pc.owner}`, `army:${pres}`)
  }
  for (const [id, o] of Object.entries(s.orders)) if (o.writer) put(`writer|${o.writer.player}`, `order:${id}`)
  for (const p of s.officersInTraining) put(`officer|${p}`, 'oit')
  for (const p of s.court) put(`share|${p}`, 'court')
  if (s.chairmanShare && s.chairman !== null) put(`share|${s.chairman}`, 'chairman')
  s.stock.forEach((p, i) => { if (p !== null) put(`share|${p}`, `stock:${i}`) })
  for (const p of s.debtorsPrison) put(`share|${p}`, 'prison')
  for (const p of s.pensioners) put(`member|${p}`, 'pens')
  s.prizes.forEach((list, i) => list.forEach((p) => put(`member|${p}`, `prize:${i}`)))
  return m
}
function locAnchors(loc: string): string[] {
  const [k, v] = loc.split(':') as [string, string | undefined]
  switch (k) {
    case 'box': return [`offices.president_${v}.writers`]
    case 'order': return [`map.orders.${v}`]
    case 'oit': return ['offices.military_affairs.officersInTraining']
    case 'army': return [`armies.${v}`]
    case 'court': return ['court.slots']
    case 'stock': return [`court.stock.${v}`]
    case 'chairman': return ['court.chairman']
    case 'pens': return ['pensioners.slots']
    case 'prize': return [`prizes.${v}`]
    case 'prison': return ['court.lower']
    default: return []
  }
}
function locName(loc: string): string {
  const [k, v] = loc.split(':') as [string, string | undefined]
  switch (k) {
    case 'box': return `the ${PRES_NAME[v as Presidency] ?? cap(v ?? '')} Presidency`
    case 'order': return orderLabel(v ?? '')
    case 'oit': return 'Officers in Training'
    case 'army': return `the Army of ${PRES_NAME[v as Presidency] ?? cap(v ?? '')}`
    case 'court': return 'the Court of Directors'
    case 'stock': return slotLabel(Number(v))
    case 'chairman': return "the Chairman's seat"
    case 'pens': return 'the Pensioners'
    case 'prize': return `Prize ${Number(v) + 1}`
    case 'prison': return "Debtors' Prison"
    default: return loc
  }
}
const NOUN: Record<string, [string, string]> = { writer: ['writer', 'writers'], officer: ['officer', 'officers'], share: ['Company share', 'Company shares'], member: ['family member', 'family members'] }

/** Multiset difference of two arrays of location keys. */
function msDiff(a: string[], b: string[]): { removed: string[]; added: string[] } {
  const count = (xs: string[]) => { const m = new Map<string, number>(); for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1); return m }
  const ca = count(a)
  const cb = count(b)
  const removed: string[] = []
  const added: string[] = []
  for (const [k, n] of ca) for (let i = 0; i < n - (cb.get(k) ?? 0); i++) removed.push(k)
  for (const [k, n] of cb) for (let i = 0; i < n - (ca.get(k) ?? 0); i++) added.push(k)
  return { removed, added }
}

function pieceChanges(a: GameState, b: GameState): Change[] {
  const ma = pieceMap(a)
  const mb = pieceMap(b)
  const out: Change[] = []
  for (const cls of new Set([...ma.keys(), ...mb.keys()])) {
    const { removed, added } = msDiff(ma.get(cls) ?? [], mb.get(cls) ?? [])
    if (!removed.length && !added.length) continue
    const [kind, who] = cls.split('|') as [string, string]
    const player = Number(who)
    const name = playerName(b, player)
    const noun = NOUN[kind] ?? [kind, `${kind}s`]
    // pair a removal with an addition: that is one piece MOVING; what is left over was placed or lost
    const moves = new Map<string, { from: string; to: string; n: number }>()
    const rest = [...added]
    const lost: string[] = []
    for (const r of removed) {
      const i = rest.findIndex((x) => x !== r)
      if (i < 0) { lost.push(r); continue }
      const to = rest.splice(i, 1)[0]!
      const key = `${r}>${to}`
      const mv = moves.get(key)
      if (mv) mv.n++
      else moves.set(key, { from: r, to, n: 1 })
    }
    for (const mv of moves.values()) {
      const what = mv.n === 1 ? `${name}'s ${noun[0]}` : `${name}'s ${mv.n} ${noun[1]}`
      let text = `${what} moves from ${locName(mv.from)} to ${locName(mv.to)}`
      if (kind === 'writer' && mv.from.startsWith('box:') && mv.to.startsWith('order:')) text = `${name} places ${mv.n === 1 ? 'a writer' : `${mv.n} writers`} at ${locName(mv.to)}`
      else if (kind === 'writer' && mv.from.startsWith('order:') && mv.to.startsWith('box:')) text = `${what} returns to ${locName(mv.to)}`
      else if (kind === 'share' && mv.from.startsWith('stock:') && mv.to === 'court') text = `${name} takes ${mv.n === 1 ? 'a Company share' : `${mv.n} Company shares`} from the Stock Exchange into the Court`
      else if (kind === 'officer' && mv.from === 'oit' && mv.to.startsWith('army:')) text = `${name}'s ${mv.n === 1 ? 'officer joins' : `${mv.n} officers join`} ${locName(mv.to)}`
      else if (kind === 'member' && mv.to.startsWith('prize:')) text = `${name} retires to ${locName(mv.to)}`
      else if (kind === 'member' && mv.to === 'pens') text = `${name}'s family member becomes a Pensioner`
      out.push(mk({ kind: 'piece', player, from: locAnchors(mv.from), anchors: locAnchors(mv.to), text, badge: mv.n > 1 ? `×${mv.n}` : '', w: 7 }))
    }
    const grouped = (locs: string[]) => { const m = new Map<string, number>(); for (const l of locs) m.set(l, (m.get(l) ?? 0) + 1); return [...m.entries()] }
    for (const [loc, n] of grouped(rest)) {
      const what = n === 1 ? `a ${noun[0]}` : `${n} ${noun[1]}`
      let text = `${name} gains ${what} in ${locName(loc)}`
      if (kind === 'writer' && loc.startsWith('box:')) text = `${name} enlists ${what} in ${PRES_NAME[loc.slice(4) as Presidency] ?? ''}`
      else if (kind === 'officer' && loc === 'oit') text = `${name} enlists ${what}`
      else if (kind === 'share') text = `${name} gains ${what}${loc === 'court' ? ' in the Court' : loc.startsWith('stock:') ? ` at ${locName(loc)}` : ''}`
      else if (kind === 'writer' && loc.startsWith('order:')) text = `${name} places ${what} at ${locName(loc)}`
      else if (kind === 'member' && loc.startsWith('prize:')) text = `${name} retires to ${locName(loc)}`
      out.push(mk({ kind: 'piece', player, anchors: locAnchors(loc), text, badge: `+${n}`, w: 7 }))
    }
    for (const [loc, n] of grouped(lost)) {
      const what = n === 1 ? `a ${noun[0]}` : `${n} ${noun[1]}`
      const text = kind === 'writer' && loc.startsWith('order:') ? `${name} loses ${what} at ${locName(loc)}` : `${name} loses ${what} from ${locName(loc)}`
      out.push(mk({ kind: 'piece', player, anchors: locAnchors(loc), text, badge: `−${n}`, w: 6 }))
    }
  }
  return out
}

function trackChanges(a: GameState, b: GameState): Change[] {
  const out: Change[] = []
  const t = (track: 'standing' | 'debt' | 'balance', label: string, va: number, vb: number, fmt: (n: number) => string, w: number): void => {
    if (va === vb) return
    out.push(mk({ kind: 'track', from: [trackAnchor(track, va)], anchors: [trackAnchor(track, vb)], text: `${label} ${fmt(va)} → ${fmt(vb)}`, badge: `${fmt(va)} → ${fmt(vb)}`, w }))
  }
  t('debt', 'Debt', a.company.debt, b.company.debt, String, 9)
  t('standing', 'Standing', a.company.standing, b.company.standing, standingLabel, 9)
  t('balance', 'Balance', a.company.balance, b.company.balance, gbp, 7)
  const ca = a.parliament.current
  const cb = b.parliament.current
  if (ca && cb && ca.lawId === cb.lawId && ca.support !== cb.support) {
    out.push(mk({ kind: 'track', from: [trackAnchor('votes', ca.support)], anchors: [trackAnchor('votes', cb.support)], text: `Support ${signed(ca.support)} → ${signed(cb.support)}`, badge: `${signed(ca.support)} → ${signed(cb.support)}`, w: 8 }))
  }
  b.players.forEach((p, i) => {
    const pa = a.players[i]
    if (!pa || pa.isCrown || pa.vp === p.vp) return
    out.push(mk({ kind: 'track', player: i, from: [vpAnchor(pa.vp)], anchors: [vpAnchor(p.vp)], text: `${playerName(b, i)} ${pa.vp} → ${p.vp} VP`, badge: `${signed(p.vp - pa.vp)} VP`, w: 6 }))
  })
  if (a.turn !== b.turn && b.turn >= 1 && b.turn <= 8) out.push(mk({ kind: 'track', anchors: [trackAnchor('turn', b.turn)], text: `Turn ${b.turn} begins`, badge: `Turn ${b.turn}`, w: 1, cam: false }))
  if (a.power.tokens.join() !== b.power.tokens.join()) out.push(mk({ kind: 'track', anchors: ['tracks.powerTree'], text: `Power track: ${cap(b.power.tokens[0])} is on top`, badge: '', w: 6 }))
  if (a.company.chinaOpen !== b.company.chinaOpen && b.company.chinaOpen) out.push(mk({ kind: 'misc', anchors: ['china.rect'], text: 'Trade with China opens', badge: '', w: 7 }))
  if (a.company.deregulated !== b.company.deregulated && b.company.deregulated) out.push(mk({ kind: 'misc', text: 'The Company is deregulated', w: 8 }))
  if (a.parliament.pm !== b.parliament.pm) out.push(mk({ kind: 'misc', player: b.parliament.pm, text: `${playerName(b, b.parliament.pm)} becomes Prime Minister`, w: 4 }))
  if (a.parliament.oppositionLeader !== b.parliament.oppositionLeader && b.parliament.oppositionLeader !== null) out.push(mk({ kind: 'misc', player: b.parliament.oppositionLeader, text: `${playerName(b, b.parliament.oppositionLeader)} becomes Leader of the Opposition`, w: 3 }))
  if (a.parliament.dial !== b.parliament.dial) out.push(mk({ kind: 'misc', text: 'The policy dial turns', w: 3 }))
  for (const l of b.company.passedLaws) if (!a.company.passedLaws.includes(l)) out.push(mk({ kind: 'card', text: `${cardName(l)} becomes law`, w: 8 }))
  if (!ca && cb) out.push(mk({ kind: 'card', text: `${cardName(cb.lawId)} is put to Parliament`, w: 5 }))
  return out
}

function officeChanges(a: GameState, b: GameState): Change[] {
  const out: Change[] = []
  for (const id of Object.keys(b.offices) as OfficeId[]) {
    const oa = a.offices[id]
    const ob = b.offices[id]
    if (!oa || !ob) continue
    const where = officeAnchor(id)
    const nm = officeName(id)
    if (oa.treasury !== ob.treasury) {
      const ta = treasuryAnchors(id)
      out.push(mk({ kind: 'treasury', player: ob.holder, anchors: ta ? [ta.rect] : where ? [where] : [], text: `${nm} treasury ${gbp(oa.treasury)} → ${gbp(ob.treasury)}`, badge: signed(ob.treasury - oa.treasury).replace(/(\d)/, '£$1'), w: 8 }))
    }
    if (oa.holder !== ob.holder) {
      const text = ob.holder === null ? `${nm} falls vacant` : oa.holder === null ? `${playerName(b, ob.holder)} becomes ${nm}` : `${playerName(b, ob.holder)} replaces ${playerName(a, oa.holder)} as ${nm}`
      out.push(mk({ kind: 'office', player: ob.holder ?? oa.holder, anchors: ob.holder === null ? ['vacantOffices.rect'] : where ? [where] : [], text, w: 8 }))
    } else if (!oa.inPlay && ob.inPlay) {
      out.push(mk({ kind: 'office', anchors: where ? [where] : [], text: `${nm} is created`, w: 7 }))
    }
    if (oa.fatigue !== ob.fatigue && ob.holder !== null) out.push(mk({ kind: 'office', player: ob.holder, anchors: where ? [where] : [], text: `${nm} ${ob.fatigue > oa.fatigue ? 'tires' : 'rests'} (fatigue ${oa.fatigue} → ${ob.fatigue})`, badge: '', w: 2 }))
    if (oa.ships !== ob.ships) out.push(mk({ kind: 'ship', anchors: ['china.ships'], text: `Ships in China ${oa.ships} → ${ob.ships}`, badge: signed(ob.ships - oa.ships), w: 6 }))
  }
  return out
}

function armyChanges(a: GameState, b: GameState): Change[] {
  const out: Change[] = []
  for (const pres of ['bombay', 'madras', 'bengal'] as const) {
    const xa = a.armies[pres]
    const xb = b.armies[pres]
    if (!xa || !xb) continue
    const army = `the Army of ${PRES_NAME[pres]}`
    if (xa.commander !== xb.commander) {
      out.push(mk({ kind: 'army', player: xb.commander, anchors: [`armies.${pres}.commander`], text: xb.commander === null ? `${cap(army)} has no Commander` : `${playerName(b, xb.commander)} commands ${army}`, w: 7 }))
    }
    const regs = (x: typeof xa) => x.pieces.filter((p) => p.kind === 'regiment')
    const ra = regs(xa).length
    const rb = regs(xb).length
    if (ra !== rb) out.push(mk({ kind: 'army', anchors: [`armies.${pres}`], text: `${cap(army)} ${rb > ra ? `raises ${plural(rb - ra, 'regiment')}` : `loses ${plural(ra - rb, 'regiment')}`}`, badge: signed(rb - ra), w: 6 }))
    const ids = (x: typeof xa) => x.pieces.flatMap((p) => (p.kind === 'alliance' ? [p.id] : []))
    const ia = ids(xa)
    const ib = ids(xb)
    const ex = (x: typeof xa) => x.pieces.filter((p) => p.exhausted).length
    const bought = (x: typeof xa) => x.pieces.filter((p) => p.kind === 'alliance' && !p.exhausted).map((p) => (p as { id: string }).id)
    for (const id of bought(xb)) if (!bought(xa).includes(id)) out.push(mk({ kind: 'army', anchors: [`armies.${pres}`], text: `${cap(army)} buys the ${cap(id)} alliance`, badge: '', w: 7 }))
    if (ia.length !== ib.length && ib.length < ia.length) out.push(mk({ kind: 'army', anchors: [`armies.${pres}`], text: `${cap(army)} loses an alliance`, w: 5 }))
    if (ra === rb && ex(xa) !== ex(xb)) {
      const d = ex(xb) - ex(xa)
      out.push(mk({ kind: 'army', anchors: [`armies.${pres}`], text: d > 0 ? `${cap(army)} exhausts ${plural(d, 'piece')}` : `${cap(army)} refreshes ${plural(-d, 'piece')}`, badge: '', w: 3 }))
    }
  }
  return out
}

function shipChanges(a: GameState, b: GameState): Change[] {
  const out: Change[] = []
  const groups = new Map<string, { from: string; to: string; names: string[] }>()
  for (const [name, sb] of Object.entries(b.ships)) {
    const sa = a.ships[name]
    if (!sa) continue
    if (sa.location !== sb.location) {
      const key = `${sa.location}>${sb.location}`
      const g = groups.get(key)
      if (g) g.names.push(name)
      else groups.set(key, { from: sa.location, to: sb.location, names: [name] })
    } else if (!sa.fatigued && sb.fatigued && zoneAnchor(sb.location).length) {
      out.push(mk({ kind: 'ship', anchors: zoneAnchor(sb.location), text: `${name} is fatigued by the storm`, w: 3 }))
    }
  }
  const where = (l: string): string => (l === 'yard' ? 'its shipyard' : l === 'china' ? 'China' : l.startsWith('firm:') ? `${playerName(b, Number(l.slice(5)))}'s firm` : `the ${zoneName(l)}`)
  for (const g of groups.values()) {
    const n = g.names.length
    const nm = n === 1 ? g.names[0]! : plural(n, 'ship')
    const verb = g.to === 'yard' ? `${nm} ${n === 1 ? 'is' : 'are'} sunk and ${n === 1 ? 'returns' : 'return'} to ${where(g.to)}` : g.from === 'yard' ? `${nm} ${n === 1 ? 'is' : 'are'} fitted into ${where(g.to)}` : `${nm} sail${n === 1 ? 's' : ''} from ${where(g.from)} to ${where(g.to)}`
    out.push(mk({ kind: 'ship', from: zoneAnchor(g.from), anchors: zoneAnchor(g.to), text: verb, badge: n > 1 ? `×${n}` : '', w: 6 }))
  }
  for (const z of ['W', 'S', 'E'] as SeaZone[]) {
    const ca = a.companyShips[z] ?? 0
    const cb = b.companyShips[z] ?? 0
    if (ca !== cb) out.push(mk({ kind: 'ship', anchors: zoneAnchor(z), text: `Company ships in the ${zoneName(z)} ${ca} → ${cb}`, badge: signed(cb - ca), w: 6 }))
    const ea = a.extraShips[z] ?? 0
    const eb = b.extraShips[z] ?? 0
    if (ea !== eb) out.push(mk({ kind: 'ship', anchors: zoneAnchor(z), text: eb > ea ? `A leased ship sails into the ${zoneName(z)}` : `Leased ships leave the ${zoneName(z)}`, badge: signed(eb - ea), w: 4 }))
  }
  return out
}

function regionChanges(a: GameState, b: GameState): Change[] {
  const out: Change[] = []
  for (const r of Object.keys(b.regions) as RegionId[]) {
    const ra = a.regions[r]
    const rb = b.regions[r]
    if (!ra || !rb) continue
    const nm = regionName(r)
    if (ra.unrest !== rb.unrest) out.push(mk({ kind: 'region', anchors: [`map.unrest.${r}`], text: `Unrest in ${nm} ${ra.unrest} → ${rb.unrest}`, badge: signed(rb.unrest - ra.unrest), w: 7 }))
    if (ra.tower !== rb.tower) out.push(mk({ kind: 'region', anchors: [`map.domes.${r}`], text: `${nm} ${rb.tower > ra.tower ? 'raises' : 'loses'} its tower (${ra.tower} → ${rb.tower})`, badge: signed(rb.tower - ra.tower), w: 6 }))
    if (ra.controlled !== rb.controlled || ra.presidency !== rb.presidency) {
      out.push(mk({ kind: 'region', anchors: [`map.domes.${r}`, `map.governor.${r}`], text: rb.controlled ? `${nm} becomes Company-controlled${rb.presidency ? ` (${PRES_NAME[rb.presidency]})` : ''}` : `${nm} is no longer Company-controlled`, w: 9 }))
    }
    if (JSON.stringify(ra.flag) !== JSON.stringify(rb.flag)) out.push(mk({ kind: 'region', anchors: [`map.flag.${r}`], text: rb.flag ? `${nm} is claimed by an empire` : `${nm} leaves its empire`, w: 5 }))
    if (ra.loot !== rb.loot) out.push(mk({ kind: 'region', anchors: [`map.loot.${r}`], text: rb.loot === 'loot' ? `Loot appears in ${nm}` : rb.loot === 'controlled' ? `${nm} is looted` : `The loot of ${nm} is spent`, w: 5 }))
    if (ra.buildingShip !== rb.buildingShip) out.push(mk({ kind: 'region', anchors: [`map.domes.${r}`], text: rb.buildingShip ? `A Company ship is half built in ${nm}` : `The Company ship in ${nm} is finished`, w: 4 }))
  }
  if (a.elephant.region !== b.elephant.region) out.push(mk({ kind: 'region', from: [`map.elephant.${a.elephant.region}`], anchors: [`map.elephant.${b.elephant.region}`], text: `The Elephant marches to ${regionName(b.elephant.region)}`, w: 6 }))
  for (const [id, ob] of Object.entries(b.orders)) {
    const oa = a.orders[id]
    if (!oa) continue
    if (oa.closed && !ob.closed) out.push(mk({ kind: 'order', anchors: [`map.orders.${id}`], text: `${orderLabel(id)} opens`, w: 6 }))
    else if (!oa.closed && ob.closed) out.push(mk({ kind: 'order', anchors: [`map.orders.${id}`], text: `${orderLabel(id)} closes`, w: 4 }))
    if (!oa.filled && ob.filled) out.push(mk({ kind: 'order', anchors: [`map.orders.${id}`], text: `${orderLabel(id)} is filled`, w: 6 }))
  }
  return out
}

function cardChanges(a: GameState, b: GameState): Change[] {
  const out: Change[] = []
  const { removed, added } = msDiff(a.londonDisplay, b.londonDisplay)
  const label = (id: string) => (BLACKMAIL[id] ? 'a blackmail card' : cardName(id))
  for (const id of removed) out.push(mk({ kind: 'card', anchors: ['londonSeason.rect'], text: `${label(id)} leaves the London Season Display`, w: 5 }))
  for (const id of added) out.push(mk({ kind: 'card', anchors: ['londonSeason.rect'], text: `${label(id)} joins the London Season Display`, w: 4 }))
  return out
}

/** Everything that visibly changed between two consecutive states, most important first. Pure. */
export function diffStates(a: GameState, b: GameState): Change[] {
  const all = [...trackChanges(a, b), ...officeChanges(a, b), ...pieceChanges(a, b), ...armyChanges(a, b), ...shipChanges(a, b), ...regionChanges(a, b), ...cardChanges(a, b)]
  return all.map((c, i) => ({ c, i })).sort((x, y) => y.c.w - x.c.w || x.i - y.i).map((x) => x.c)
}

// ───────────────────────────── framing ─────────────────────────────
const area = (r: Rect): number => r.w * r.h
const union = (a: Rect, b: Rect): Rect => {
  const x0 = Math.min(a.x, b.x), y0 = Math.min(a.y, b.y)
  const x1 = Math.max(a.x + a.w, b.x + b.w), y1 = Math.max(a.y + a.h, b.y + b.h)
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
}
/** The board rectangle a change occupies (its new place and, for a move, its old one). null when it lives off the board. */
export function changeBox(c: Change): Rect | null {
  const to = c.anchors.length ? anchorsBBox(c.anchors) : null
  const from = c.from?.length ? anchorsBBox(c.from) : null
  return to && from ? union(to, from) : (to ?? from)
}
/** Minimum size of a camera frame (board points): a lone coin stack must not zoom the camera to a speck. */
export const MIN_FRAME = { w: 760, h: 420 }
/** The largest rectangle two changes may be joined into for one camera frame (board points); farther apart, the more important one wins. */
const MAX_UNION = { w: 1300, h: 620 }
/**
 * The rectangle to frame for a list of changes: the most important change first, then more of them while they still fit in `maxFrac` of the board
 * (a Debt pawn and the Balance pawn sit together; a move across the whole map does not drag the camera there). `wide`: the changes are scattered, show it all.
 */
export function frameFor(changes: readonly Change[], maxFrac = 0.36): { frame: Rect | null; wide: boolean } {
  let acc: Rect | null = null
  for (const c of changes) {
    if (!c.cam) continue
    const box = changeBox(c)
    if (!box) continue
    if (!acc) { acc = box; continue }
    const u = union(acc, box)
    if (area(u) <= maxFrac * BOARD_AREA && u.w <= MAX_UNION.w && u.h <= MAX_UNION.h) acc = u
  }
  if (!acc) return { frame: null, wide: false }
  if (area(acc) > 0.6 * BOARD_AREA) return { frame: null, wide: true }
  const w = Math.max(acc.w, MIN_FRAME.w)
  const h = Math.max(acc.h, MIN_FRAME.h)
  return { frame: { x: acc.x + acc.w / 2 - w / 2, y: acc.y + acc.h / 2 - h / 2, w, h }, wide: false }
}

// ───────────────────────────── words ─────────────────────────────
/** "Player 2 buys shipyard Hampshire" -> "Benyon buys shipyard Hampshire"; ids and plurals are made readable too. */
export function readLog(s: GameState, text: string): string {
  const words = (x: string): string => x.replace(/\b[a-z]+_\d\b/g, (id) => (ORDER_DEFS[id] ? orderLabel(id) : id)).replace(/\b[a-z]+(?:_[a-z0-9]+)+\b/g, (id) => cap(id))
  return words(humanize(text.replace(/\ba (officer|army|alliance|office)\b/g, 'an $1').replace(/\b(their own) (?:Player \d+|\w+)'s /g, '$1 ').replace(/\b[Pp]layer (\d+)(?:'s)?/g, (m, n: string) => `${playerName(s, Number(n))}${m.endsWith("'s") ? "'s" : ''}`)))
}

/** What the action did, as a verb phrase ("borrows £5 for the Company"); '' when the action is a plain step with nothing to say. */
export function verbFor(b: GameState, a: GameState, act: Action): string {
  const t = act.type
  const regs = (rs: unknown): string => (Array.isArray(rs) ? rs.map((r) => regionName(String(r))).join(' and ') : '')
  switch (t) {
    case 'family_action':
      switch (act.action) {
        case 'enlist_writer': return `enlists a writer in ${(act.presidencies as string[] | undefined)?.map((p) => PRES_NAME[p as Presidency] ?? cap(p)).join(' and ') || 'a Presidency'}`
        case 'enlist_officer': return 'enlists an officer'
        case 'seek_share': return 'seeks a Company share'
        case 'purchase_shipyard': return 'buys a shipyard'
        case 'purchase_workshop': return 'buys a workshop'
        case 'purchase_luxury': return 'buys a luxury'
        default: return cap(String(act.action)).toLowerCase()
      }
    case 'seek_debt': return `borrows ${gbp(Math.max(0, a.company.balance - b.company.balance))} for the Company`
    case 'allocate': return `allocates ${gbp(act.amount)} to the ${officeName(act.office)}`
    case 'fit': return `fits ${act.ship} into the ${zoneName(act.zone)}`
    case 'buy': return `buys a Company ship in the ${zoneName(act.zone)}`
    case 'envoy': return `sends a Special Envoy (${gbp(act.spend)})`
    case 'open_order': return `opens ${orderLabel(act.order)}`
    case 'open_china': return 'opens trade with China'
    case 'trade': return 'trades in China'
    case 'pres_pick': return `chooses to ${cap(String(act.position)).toLowerCase()}`
    case 'trade_regions': return `will trade in ${regs(act.regions)}`
    case 'trade_spend': return `spends ${gbp(act.amount)} on trade dice`
    case 'trade_place': return `fills ${orderLabel(act.order)}`
    case 'administer': return 'administers'
    case 'admin_choice': return `chooses to ${cap(String(act.choice)).toLowerCase()}`
    case 'deploy_target': return `sends the Army to ${regionName(act.region)}`
    case 'deploy_pieces': return 'deploys the Army'
    case 'alliance_buy': return `buys the ${cap(String(act.id))} alliance`
    case 'appoint': return `appoints ${playerName(a, act.who)} Commander of the Army of ${cap(String(act.army))}`
    case 'assign': return `joins the Army of ${cap(String(act.army))}`
    case 'pay_dividends': return act.count ? `pays ${plural(act.count, 'dividend')}` : 'pays no dividends'
    case 'dividend': return `pays ${plural(act.count ?? 0, 'dividend')} from the firm`
    case 'parl_policy': case 'parl_fail_policy': return 'turns the policy dial'
    case 'parl_vote': return act.side === 'none' ? 'abstains' : `votes ${act.side}${act.cash ? ` and spends ${gbp(act.cash)}` : ''}`
    case 'done': return 'finishes'
    case 'skip': return 'skips'
    case 'pass': return 'passes'
    case 'alliance_done': return 'finishes buying alliances'
    case 'parl_continue': return act.again ? 'calls another vote' : 'closes the vote'
    case 'parl_select': case 'parl_draw': case 'parl_old_ideas': return 'brings a law before Parliament'
    case 'retire': case 'special_retire': return `retires to Prize ${Number(act.prize) + 1}`
    case 'take_prestige': return 'takes a card from the London Season Display'
    case 'pay_upkeep': return 'pays upkeep'
    case 'events_defend': return `defends ${regionName(act.region)}`
    case 'sail': return `sends the firm to the ${zoneName(act.zone)}`
    case 'hobnob': return 'chooses to hobnob in London'
    case 'fit_ship': return 'fits a ship for the firm'
    case 'hiring_vote': return `votes for ${playerName(a, act.candidate)} as Chairman`
    case 'hiring_consent': return act.consent ? 'consents to the appointment' : 'refuses the appointment'
    case 'hiring_fallback': return `names ${playerName(a, act.candidate)} Chairman`
    case 'play_blackmail': return `plays ${cardName(String(act.id))}`
    case 'discard_royal_protection': return 'discards Royal Protection'
    case 'dissolve_firm': return 'dissolves the firm'
    default: return ''
  }
}

const SILENT_TYPES = new Set(['done', 'skip', 'pass', 'skip_retirement', 'deploy_stop', 'deploy_back', 'admin_stop', 'alliance_done', 'keep_card', 'crown_favor_pass'])

/** Describe one applied action for spectators. Pure. */
export function describeMove(ev: MoveEvent, ctx: MoveCtx): Move {
  const { before: b, after: a, action } = ev
  const changes = diffStates(b, a)
  const lines = ev.log.map((l) => l.text)
  const crownLines = lines.some((l) => /^Crown decides /.test(l))
  const actorKind: SeatClass = ev.actor !== null ? (ctx.seatKinds[ev.actor] ?? 'bot') : 'bot'
  const humans = ctx.seatKinds.filter((k) => k === 'human').length
  const personal = actorKind === 'human' && (ev.viewer === ev.actor || humans <= 1)
  // a Crown reaction packed inside a person's action: the Crown is the one to watch
  const kind: SeatClass = crownLines ? 'crown' : actorKind
  const local = personal && !crownLines
  const fams = assignFamilies(a)
  const actor = ev.actor
  const showName = kind === 'crown' ? 'The Crown' : actor !== null ? playerName(a, actor) : 'Someone'
  const tag = kind === 'bot' ? ' (bot)' : kind === 'agent' ? ' (AI)' : ''

  // the sentence
  const own = kind === 'crown' ? '' : verbFor(b, a, action)
  const meaningful = lines.filter((l) => !/^(Crown decides |Check with |New AI card|Crown climate|──)/.test(l))
  let headline = ''
  if (kind === 'crown') {
    // the first thing that happened after the Crown started deciding
    const at = lines.findIndex((l) => /^Crown decides /.test(l))
    const first = lines.slice(at + 1).find((l) => !/^(Crown decides |Check with |New AI card|Crown climate|──|Player \d+ gains \d+ promise cube|Favor:)/.test(l))
    const line = first ? readLog(a, first) : ''
    headline = !line ? 'The Crown' : /^(The )?Crown /.test(line) ? line.replace(/^Crown /, 'The Crown ') : `The Crown: ${line}`
  } else if (own) headline = `${showName}${tag} ${own}`
  else if (meaningful.length) {
    const first = readLog(a, meaningful[0]!)
    headline = actor !== null && first.startsWith(`${playerName(a, actor)} `) ? `${showName}${tag} ${first.slice(playerName(a, actor).length + 1)}` : `${showName}${tag}: ${first}`
  } else headline = `${showName}${tag} ${cap(action.type).toLowerCase()}`
  const texts: string[] = []
  const seen = new Set<string>()
  for (const c of changes) {
    if (!c.cam && c.kind === 'track' && changes.length > 1) continue
    if (seen.has(c.text)) continue
    seen.add(c.text)
    texts.push(c.text)
  }
  const flat = (x: string) => x.toLowerCase().replace(/ \((bot|ai)\)/g, '').replace(/^the crown /, 'crown ')
  const words = (x: string): string[] => flat(x).split(/[^\p{L}\p{N}£]+/u).filter(Boolean)
  const hw = new Set(words(headline))
  // a change the headline already says (every word of it is in the headline) is not repeated
  const texts2 = texts.filter((x) => !words(x).every((w) => hw.has(w)))
  texts.length = 0
  texts.push(...texts2)
  const shown = texts.slice(0, 3)
  const detail = shown.join(', ') + (texts.length > shown.length ? `, +${texts.length - shown.length} more` : '')
  const silent = !changes.length && (kind === 'crown' ? headline === 'The Crown' : !meaningful.length && (SILENT_TYPES.has(action.type) || !own))
  const { frame, wide } = frameFor(changes)
  const id = kind === 'crown' ? 'crown' : actor !== null ? (fams[actor]?.id ?? 'crown') : 'crown'
  const color = kind === 'crown' ? CROWN_FAMILY.colour : actor !== null ? playerColor(a, actor) : CROWN_FAMILY.colour
  const text = detail ? `${headline}${headline.includes(':') ? '. ' : ': '}${detail}` : headline
  return { id: ev.id, actor, kind, local, name: showName, headline, detail, text, changes, silent, color, family: id, frame, wide }
}

// ───────────────────────────── a family's holdings ─────────────────────────────
export interface HoldingGroup { id: 'offices' | 'writers' | 'shares' | 'armies' | 'ships' | 'prizes'; label: string; anchors: string[] }
/** Where a family's pieces stand on the board: offices, writers, Company shares, officers and armies, ships, prizes. Pure; empty groups are left out. */
export function holdings(s: GameState, p: PlayerId): HoldingGroup[] {
  const offices = new Set<string>()
  for (const [id, o] of Object.entries(s.offices)) if (o.inPlay && o.holder === p) { const a = officeAnchor(id as OfficeId); if (a) offices.add(a) }
  const writers = new Set<string>()
  for (const pres of ['bombay', 'madras', 'bengal'] as const) if ((s.writers[pres] ?? []).includes(p)) writers.add(`offices.president_${pres}.writers`)
  for (const [id, o] of Object.entries(s.orders)) if (o.writer?.player === p) writers.add(`map.orders.${id}`)
  const shares = new Set<string>()
  if (s.court.includes(p)) shares.add('court.slots')
  if (s.chairmanShare && s.chairman === p) shares.add('court.chairman')
  s.stock.forEach((o, i) => { if (o === p) shares.add(`court.stock.${i}`) })
  const armies = new Set<string>()
  if (s.officersInTraining.includes(p)) armies.add('offices.military_affairs.officersInTraining')
  for (const pres of ['bombay', 'madras', 'bengal'] as const) {
    const ar = s.armies[pres]
    if (ar?.commander === p) armies.add(`armies.${pres}.commander`)
    if (ar?.pieces.some((x) => x.kind === 'officer' && x.owner === p)) armies.add(`armies.${pres}`)
  }
  const ships = new Set<string>()
  for (const e of Object.values(s.enterprises)) {
    if (e.owner !== p || e.kind !== 'shipyard' || !e.ship) continue
    for (const z of zoneAnchor(s.ships[e.ship]?.location ?? '')) ships.add(z)
  }
  const prizes = new Set<string>()
  s.prizes.forEach((list, i) => { if (list.includes(p)) prizes.add(`prizes.${i}`) })
  if (s.pensioners.includes(p)) prizes.add('pensioners.slots')
  const groups: HoldingGroup[] = [
    { id: 'offices', label: 'offices', anchors: [...offices] },
    { id: 'writers', label: 'writers', anchors: [...writers] },
    { id: 'shares', label: 'Company shares', anchors: [...shares] },
    { id: 'armies', label: 'officers and armies', anchors: [...armies] },
    { id: 'ships', label: 'ships at sea', anchors: [...ships] },
    { id: 'prizes', label: 'prizes and pensions', anchors: [...prizes] },
  ]
  return groups.filter((g) => g.anchors.length)
}
/** The camera frame for a set of anchors (null: nothing on the board). `wide` when it is too large for one view. */
export function frameAnchors(anchors: readonly string[]): { frame: Rect | null; wide: boolean } {
  const box = anchors.length ? anchorsBBox(anchors) : null
  if (!box) return { frame: null, wide: false }
  if (area(box) > 0.6 * BOARD_AREA) return { frame: null, wide: true }
  const w = Math.max(box.w, MIN_FRAME.w)
  const h = Math.max(box.h, MIN_FRAME.h)
  return { frame: { x: box.x + box.w / 2 - w / 2, y: box.y + box.h / 2 - h / 2, w, h }, wide: false }
}
