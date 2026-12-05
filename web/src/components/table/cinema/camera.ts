// Where a beat happens on the printed board (pure, tested): the rectangle the camera frames, and the points / boxes the effects (rings, arrows, coin flights, dice) use.
// Everything is in BOARD POINTS (boardLayout.ts); nothing here touches the DOM or the camera store.
import type { GameState, PlayerId, RegionId } from '../../../../../engine/src/types.js'
import * as L from '../../../boardLayout.js'
import type { Pt, Rect } from '../../../boardLayout.js'
import type { Beat, BeatDataMap } from '../../../lib/beats_types.js'

const clamp = (n: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, n))
const d = <K extends keyof BeatDataMap>(b: Beat): BeatDataMap[K] => b.data as unknown as BeatDataMap[K]
const isRegion = (r: unknown): r is RegionId => typeof r === 'string' && (L.REGION_IDS as readonly string[]).includes(r)
export const centreOf = (r: Rect): Pt => [r.x + r.w / 2, r.y + r.h / 2]

export function unionRect(rs: readonly Rect[]): Rect | null {
  if (!rs.length) return null
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const r of rs) { x0 = Math.min(x0, r.x); y0 = Math.min(y0, r.y); x1 = Math.max(x1, r.x + r.w); y1 = Math.max(y1, r.y + r.h) }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
}
export const ptRect = (p: Pt, w = 0, h = w): Rect => ({ x: p[0] - w / 2, y: p[1] - h / 2, w, h })
/** The box at least `w` x `h` around the middle of `r` (a coin stack or a single order is not worth zooming to a speck). */
export function atLeast(r: Rect, w: number, h: number): Rect {
  const [cx, cy] = centreOf(r)
  const W = Math.max(r.w, w)
  const H = Math.max(r.h, h)
  return { x: cx - W / 2, y: cy - H / 2, w: W, h: H }
}

// ───────────────────────────── places ─────────────────────────────
export const regionRect = (r: RegionId): Rect => L.REGION_BBOX[r]
export const regionPoint = (r: RegionId): Pt => L.DOME_POS[r]
export const orderPoint = (id: string): Pt | null => L.ORDER_POS[id] ?? null
export const orderRect = (id: string): Rect | null => {
  const p = orderPoint(id)
  return p ? ptRect(p, L.ORDER_TOKEN_SIZE[0] + 14, L.ORDER_TOKEN_SIZE[1] + 14) : null
}
export const trayRect = (z: string): Rect | null => (z === 'W' || z === 'S' || z === 'E' ? L.seaZones[z].tray : null)
const armyId = (pres: string): 'bombay' | 'madras' | 'bengal' | null => (pres === 'bombay' || pres === 'madras' || pres === 'bengal' ? pres : null)
export const armyRect = (pres: string): Rect | null => { const a = armyId(pres); return a ? L.armies[a].rect : null }
const OFFICE_IDS = Object.keys(L.offices) as L.OfficeBoxId[]
export const presidencyWriters = (pres: string): Rect | null => {
  const o = L.offices[`president_${pres}` as L.OfficeBoxId]
  return o?.writers?.rect ?? null
}
export const officeRect = (o: string): Rect | null => (OFFICE_IDS.includes(o as L.OfficeBoxId) ? L.offices[o as L.OfficeBoxId].card : null)

const SEA_ALL = (): Rect => unionRect([L.seaZones.W.tray, L.seaZones.S.tray, L.seaZones.E.tray])!
const ARMIES_ALL = (): Rect => unionRect(Object.values(L.armies).map((a) => a.rect))!
/** The board point an anchor name stands for ('balance', 'debt', 'office:president_madras', 'region:bengal' ...), or null when it is off the board (the bank, a family's purse). */
export function anchorPoint(a: string | undefined | null, s: GameState): Pt | null {
  if (!a) return null
  if (a === 'balance') return L.balance[clamp(s.company.balance, 0, L.balance.length - 1)] ?? null
  if (a === 'debt') return L.debt[clamp(s.company.debt, 0, L.debt.length - 1)] ?? null
  if (a === 'standing') return L.standing[clamp(s.company.standing, 0, L.standing.length - 1)] ?? null
  if (a === 'armies') return centreOf(ARMIES_ALL())
  if (a === 'ships') return centreOf(SEA_ALL())
  const [kind, id] = a.split(':') as [string, string | undefined]
  if (kind === 'order' && id) return orderPoint(id)
  if (kind === 'office' && id) { const o = L.offices[id as L.OfficeBoxId]; return o ? (o.treasury?.spot ?? centreOf(o.card)) : null }
  if (kind === 'region' && isRegion(id)) return L.DOME_POS[id]
  return null // 'bank', 'player:<id>', 'firm:<id>': nothing printed there
}
/** Where a Company Balance / Debt / Standing figure is, as a printed box (for rings). */
export function trackSpot(which: 'balance' | 'debt' | 'standing', s: GameState): Rect {
  const p = anchorPoint(which, s)!
  return ptRect(p, L.TRACK_SPACE_R[which] * 2 + 16)
}

// ───────────────────────────── what a beat is about ─────────────────────────────
export interface BeatFocus {
  /** the box the camera frames (unpadded) */
  frame: Rect | null
  /** boxes to ring */
  rings: { rect: Rect; tone: 'focus' | 'bad' | 'ok' }[]
  /** a place for dice / badges (board point) */
  at: Pt | null
}
const NONE: BeatFocus = { frame: null, rings: [], at: null }

function regionFocus(rs: readonly RegionId[], extra: Rect[] = [], tone: 'focus' | 'bad' | 'ok' = 'focus'): BeatFocus {
  const rects = rs.map(regionRect)
  const frame = unionRect([...rects, ...extra])
  return { frame, rings: [...rs.map((r) => ({ rect: ptRect(L.DOME_POS[r], 92, 92), tone })), ...extra.map((rect) => ({ rect, tone }))], at: rs.length ? L.DOME_POS[rs[0]!] : null }
}

/** Where a beat happens. `prev` is the snapshot shown before (the pawns' old places are in it). */
export function beatFocus(b: Beat, prev: GameState | null): BeatFocus {
  const s = b.state
  switch (b.kind) {
    case 'event_draw': {
      const x = d<'event_draw'>(b)
      const rs = x.region && x.tileType !== 'foreign_invasion' && x.tileType !== 'shuffle' ? [x.region] : []
      return { ...regionFocus(rs), frame: unionRect(L.REGION_IDS.map(regionRect)) }
    }
    case 'shuffle': return NONE
    case 'storm': {
      const zs = d<'storm'>(b).zones.map(trayRect).filter((r): r is Rect => !!r)
      const all = zs.length ? zs : [SEA_ALL()]
      const z0 = d<'storm'>(b).zones[0]
      return { frame: unionRect(all), rings: zs.map((rect) => ({ rect, tone: 'focus' as const })), at: z0 === 'W' || z0 === 'S' || z0 === 'E' ? L.seaZones[z0].storm : L.seaZones.S.storm }
    }
    case 'storm_ship': {
      const t = trayRect(d<'storm_ship'>(b).zone)
      const r = d<'storm_ship'>(b).result
      return t ? { frame: t, rings: [{ rect: t, tone: r === 'sunk' ? 'bad' : r === 'fatigued' ? 'bad' : 'ok' }], at: centreOf(t) } : NONE
    }
    case 'event_dice': {
      const x = d<'event_dice'>(b)
      return x.region ? regionFocus([x.region]) : NONE
    }
    case 'order_close': {
      const x = d<'order_close'>(b)
      const ords = x.orders.map((o) => orderRect(o.id)).filter((r): r is Rect => !!r)
      const regs = [...new Set(x.orders.map((o) => o.region))].filter(isRegion)
      const from = x.from && isRegion(x.from) ? [regionRect(x.from)] : []
      const frame = unionRect([...ords, ...from, ...(ords.length ? [] : regs.map(regionRect))])
      return { frame, rings: ords.map((rect) => ({ rect, tone: 'bad' as const })), at: ords.length ? centreOf(ords[0]!) : regs[0] ? L.DOME_POS[regs[0]] : null }
    }
    case 'order_open': {
      const x = d<'order_open'>(b)
      const ords = x.orders.map(orderRect).filter((r): r is Rect => !!r)
      return { frame: unionRect(ords.length ? ords : [regionRect(x.region)]), rings: ords.map((rect) => ({ rect, tone: 'ok' as const })), at: ords[0] ? centreOf(ords[0]) : L.DOME_POS[x.region] }
    }
    case 'cascade': {
      const x = d<'cascade'>(b)
      return regionFocus(x.from && isRegion(x.from) ? [x.region, x.from] : [x.region], [], 'bad')
    }
    case 'windfall': {
      const x = d<'windfall'>(b)
      const ords = x.orders.map(orderRect).filter((r): r is Rect => !!r)
      return { ...regionFocus([x.region, ...x.regions.filter((r) => r !== x.region)].slice(0, 4)), rings: ords.map((rect) => ({ rect, tone: 'ok' as const })) }
    }
    case 'leader': return regionFocus([d<'leader'>(b).region], [], 'ok')
    case 'peace': return regionFocus([d<'peace'>(b).region, ...(d<'peace'>(b).facing ? [d<'peace'>(b).facing!] : [])], [], 'ok')
    case 'tower': return regionFocus([d<'tower'>(b).region], [], d<'tower'>(b).delta > 0 ? 'focus' : 'bad')
    case 'unrest': return regionFocus([d<'unrest'>(b).region], [], d<'unrest'>(b).delta > 0 ? 'bad' : 'ok')
    case 'rebellion': {
      const x = d<'rebellion'>(b)
      const rs = [x.region, ...(x.regions ?? [])].filter(isRegion)
      return regionFocus(x.capital && isRegion(x.capital) ? [...rs, x.capital] : rs, [], x.success === false ? 'ok' : 'bad')
    }
    case 'invasion': {
      const x = d<'invasion'>(b)
      return regionFocus([x.from, x.to].filter(isRegion), [], x.success === false ? 'ok' : 'bad')
    }
    case 'foreign_invasion': return regionFocus([d<'foreign_invasion'>(b).region], [], d<'foreign_invasion'>(b).success === false ? 'ok' : 'bad')
    case 'defense': {
      const x = d<'defense'>(b)
      const ar = armyRect(x.presidency)
      return regionFocus([x.region], ar ? [ar] : [], x.repelled ? 'ok' : 'bad')
    }
    case 'region_loss': return regionFocus([d<'region_loss'>(b).region], [], 'bad')
    case 'governor_lost': return regionFocus([d<'governor_lost'>(b).region], [], 'bad')
    case 'region_change': { const x = d<'region_change'>(b); return regionFocus([x.region, ...(x.capital && isRegion(x.capital) ? [x.capital] : [])], [], 'focus') }
    case 'elephant': {
      const x = d<'elephant'>(b)
      return regionFocus([x.from.region, x.to.region].filter(isRegion))
    }
    case 'note': {
      const r = (b.data as { region?: unknown }).region
      return isRegion(r) ? regionFocus([r]) : NONE
    }
    // ── Revenue ──
    case 'expense': {
      const x = d<'expense'>(b)
      const to = x.category === 'debt' ? trackSpot('debt', s) : x.category === 'armies' ? ARMIES_ALL() : x.category === 'ships' ? SEA_ALL() : null
      const from = trackSpot('balance', prev ?? s)
      const rings = [{ rect: trackSpot('balance', s), tone: 'bad' as const }, ...(to ? [{ rect: to, tone: 'focus' as const }] : [])]
      return { frame: unionRect([from, trackSpot('balance', s), ...(to ? [to] : [])]), rings, at: centreOf(trackSpot('balance', s)) }
    }
    case 'calico': case 'loan': case 'dividend': case 'expectations': {
      const t = trackSpot('balance', s)
      const extra = b.kind === 'loan' ? [trackSpot('debt', s)] : b.kind === 'expectations' ? [trackSpot('standing', s)] : b.kind === 'dividend' ? [L.court.rect] : []
      return { frame: unionRect([t, ...extra]), rings: [{ rect: t, tone: b.kind === 'expectations' ? (d<'expectations'>(b).met ? 'ok' : 'bad') : 'focus' }, ...extra.map((rect) => ({ rect, tone: 'focus' as const }))], at: centreOf(t) }
    }
    case 'money': case 'payout': {
      const x = b.data as { from?: string; to?: string }
      const pts = [anchorPoint(x.from, prev ?? s), anchorPoint(x.to, s)].filter((p): p is Pt => !!p)
      const rs = pts.map((p) => ptRect(p, 90))
      return { frame: unionRect(rs), rings: rs.map((rect) => ({ rect, tone: 'focus' as const })), at: pts[0] ?? null }
    }
    case 'standing': case 'debt': {
      const r = trackSpot(b.kind, s)
      const delta = (b.data as { delta?: number }).delta ?? 0
      const bad = b.kind === 'standing' ? delta < 0 : delta > 0
      return { frame: r, rings: [{ rect: r, tone: bad ? 'bad' : 'ok' }], at: centreOf(r) }
    }
    case 'trade_fill': {
      const x = d<'trade_fill'>(b)
      const o = orderRect(x.order)
      const w = presidencyWriters(x.presidency)
      return { frame: unionRect([...(o ? [o] : [regionRect(x.region)]), ...(w ? [w] : [])]), rings: o ? [{ rect: o, tone: 'ok' as const }] : [], at: o ? centreOf(o) : L.DOME_POS[x.region] }
    }
    case 'deploy_start': {
      const x = d<'deploy_start'>(b)
      const ar = armyRect(x.presidency)
      return regionFocus([x.region], ar ? [ar] : [])
    }
    case 'deploy_loss': return regionFocus([d<'deploy_loss'>(b).region], [], d<'deploy_loss'>(b).lost ? 'bad' : 'ok')
    case 'op_effect': {
      const x = d<'op_effect'>(b)
      const ar = x.presidency ? armyRect(x.presidency) : null
      if (isRegion(x.region)) return regionFocus([x.region], ar && x.topic !== 'unrest' ? [ar] : [])
      return ar ? { frame: ar, rings: [{ rect: ar, tone: 'focus' as const }], at: centreOf(ar) } : NONE
    }
    case 'prestige_pick': return { frame: L.londonSeason.rect, rings: [{ rect: L.londonSeason.rect, tone: 'focus' }], at: centreOf(L.londonSeason.rect) }
    // ── London / Bonuses / Upkeep ──
    case 'london_attrition_roll': {
      const x = d<'london_attrition_roll'>(b)
      const r = officeRect(x.office)
      return r ? { frame: r, rings: [{ rect: r, tone: x.retires ? 'bad' : 'ok' }], at: centreOf(r) } : { ...NONE, frame: L.londonSeason.rect }
    }
    case 'retire': return { frame: unionRect([L.pensioners.rect, ...L.prizes.map((p) => p.rect)]), rings: [{ rect: L.pensioners.rect, tone: 'focus' }], at: centreOf(L.pensioners.rect) }
    case 'bonus': case 'upkeep': return { frame: unionRect(L.prizes.map((p) => p.rect)), rings: [], at: null }
    case 'refresh': return NONE
    // ── Operations ──
    case 'trade_roll': case 'deploy_roll': case 'administer_roll': {
      const x = b.data as { region?: unknown; regions?: unknown; presidency?: string; office?: string; success?: boolean }
      const reg = isRegion(x.region) ? x.region : Array.isArray(x.regions) ? (x.regions as unknown[]).find(isRegion) : undefined
      const r = reg ? regionRect(reg) : null
      const o = x.presidency ? armyRect(x.presidency) : null
      const rs = [r, b.kind === 'deploy_roll' ? o : null].filter((q): q is Rect => !!q)
      const tone = x.success ? 'ok' : 'bad'
      if (!rs.length) { const off = x.office ? officeRect(x.office) : null; return off ? { frame: off, rings: [{ rect: off, tone }], at: centreOf(off) } : NONE }
      return { frame: unionRect(rs), rings: rs.map((rect) => ({ rect: r && rect === r ? ptRect(L.DOME_POS[reg!], 92) : rect, tone })), at: r ? L.DOME_POS[reg!] : centreOf(rs[0]!) }
    }
    default: return NONE
  }
}

/** The family seat a beat is about, for the little family piece in the narration (null: nobody in particular). */
export const beatActor = (b: Beat): PlayerId | null => (typeof b.actor === 'number' ? b.actor : null)

/** The box the camera should frame for a beat, with a minimum size (never a speck), or null (leave the camera). */
export function beatFrame(b: Beat, prev: GameState | null): Rect | null {
  const f = beatFocus(b, prev)
  return f.frame ? atLeast(f.frame, 640, 380) : null
}
