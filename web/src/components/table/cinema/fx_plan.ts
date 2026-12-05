// What flies, tumbles, flashes or drops for one beat (pure, tested): coin flights, dice, rings, arrows, Closed tokens, badges, all in board points.
// Explicit places come from the beat's data (data.from / data.to anchors, order ids, region ids); anything else falls back to the existing motion plan's
// diff of the two snapshots (treasuries and the Balance), so a beat whose owner gave no anchors still moves money.
import type { GameState, RegionId } from '../../../../../engine/src/types.js'
import * as L from '../../../boardLayout.js'
import type { Pt, Rect } from '../../../boardLayout.js'
import { BEAT_GROUP, type Beat, type BeatDataMap } from '../../../lib/beats_types.js'
import { gbp } from '../../../lib/format.js'
import { flightCoins } from '../motion.js'
import { planMotion, type CoinFlight } from '../motion_plan.js'
import { anchorPoint, armyRect, beatFocus, centreOf, orderPoint, presidencyWriters } from './camera.js'
import { diceOf } from './narrate.js'

export type Tone = 'focus' | 'bad' | 'ok'
export interface DiceFx { id: string; at: Pt; faces: number[]; kind: 'd6' | 'storm'; caption?: string }
export interface RingFx { id: string; rect: Rect; tone: Tone }
export interface ArrowFx { id: string; from: Pt; to: Pt; tone: Tone }
export interface DropFx { id: string; at: Pt }
export interface BadgeFx { id: string; at: Pt; text: string; tone: Tone }
export interface FxPlan { coins: CoinFlight[]; dice: DiceFx[]; rings: RingFx[]; arrows: ArrowFx[]; drops: DropFx[]; badges: BadgeFx[] }
export const emptyPlan = (): FxPlan => ({ coins: [], dice: [], rings: [], arrows: [], drops: [], badges: [] })

const d = <K extends keyof BeatDataMap>(b: Beat): BeatDataMap[K] => b.data as unknown as BeatDataMap[K]
const isRegion = (r: unknown): r is RegionId => typeof r === 'string' && (L.REGION_IDS as readonly string[]).includes(r)
const signed = (n: number): string => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : '0')
const up = (p: Pt, dy: number): Pt => [p[0], p[1] - dy]

/** `n` coins of the real denominations for `amount` pounds, flying from `a` to `b`. */
function coinsFor(id: string, from: Pt, to: Pt, amount: number, extra?: Partial<CoinFlight>): CoinFlight[] {
  const vals = flightCoins(amount)
  return vals.map((value, i) => ({ id: `${id}:${i}`, from, to, value, i, n: vals.length, ...extra }))
}

/** Things only the DOM knows: where a family's purse (its chip in the strip) is, as a board point just past the bottom edge of the camera. */
export interface FxEnv { offboard?: (anchor: string) => Pt | null }
interface FlowLike { from?: string; to?: string; amount?: number; reason?: string }
const flowsOf = (b: Beat): FlowLike[] => {
  const f = (b.data as { flows?: unknown }).flows
  return Array.isArray(f) ? (f as FlowLike[]).filter((x) => x && typeof x.amount === 'number' && x.amount > 0) : []
}

export function planFx(b: Beat, prev: GameState | null, key = `b${b.i}`, env: FxEnv = {}): FxPlan {
  const plan = emptyPlan()
  const s = b.state
  const p0 = prev ?? s
  const f = beatFocus(b, prev)
  f.rings.forEach((r, i) => plan.rings.push({ id: `${key}:ring${i}`, rect: r.rect, tone: r.tone }))
  const dice = diceOf(b)
  if (dice && f.at) plan.dice.push({ id: `${key}:dice`, at: f.at, faces: dice.faces.slice(0, 8).map((n) => (dice.kind === 'storm' ? n : Math.max(1, Math.min(6, Math.trunc(n))))), kind: dice.kind })
  const badge = (text: string, tone: Tone, at: Pt | null = f.at, dy = 54): void => { if (at) plan.badges.push({ id: `${key}:badge${plan.badges.length}`, at: up(at, dy), text, tone }) }
  const balance0 = anchorPoint('balance', p0)
  const balance1 = anchorPoint('balance', s)

  // money: the beat's own flows (the engine's contract: they add up to what changed between the snapshots), else the special cases below, else the snapshot diff
  const flows = flowsOf(b)
  let ci = 0
  for (const [fi, fl] of flows.slice(0, 8).entries()) {
    const pA = anchorPoint(fl.from, p0) ?? env.offboard?.(fl.from ?? '') ?? null
    const pB = anchorPoint(fl.to, s) ?? env.offboard?.(fl.to ?? '') ?? null
    const A = pA ?? (pB ? up(pB, 120) : null)
    const B = pB ?? (pA ? up(pA, 120) : null)
    if (!A || !B) continue
    const cs = coinsFor(`${key}:fl${fi}`, A, B, fl.amount!, { ...(pA ? {} : { appear: true }), vanish: true })
    plan.coins.push(...cs.map((c) => ({ ...c, i: ci++, n: 0 })))
  }
  plan.coins.forEach((c) => { c.n = plan.coins.length })
  const hasFlows = Array.isArray((b.data as { flows?: unknown }).flows) // the beat states its money moves (an empty list = nothing moved): never invent flights then
  
  switch (b.kind) {
    case 'order_close': {
      const x = d<'order_close'>(b)
      x.orders.forEach((o, i) => { const p = orderPoint(o.id); if (p) plan.drops.push({ id: `${key}:drop${i}`, at: [p[0], p[1]] }) /* the Closed token falls over the whole oval, where it then lies */ })
      if (x.cause === 'cascade' && x.from && isRegion(x.from)) {
        const via = x.via ? orderPoint(x.via) : null
        const to = orderPoint(x.orderId) ?? L.DOME_POS[x.region]
        plan.arrows.push({ id: `${key}:arrow`, from: via ?? L.DOME_POS[x.from], to, tone: 'bad' })
      }
      break
    }
    case 'cascade': {
      const x = d<'cascade'>(b)
      if (x.from && isRegion(x.from)) plan.arrows.push({ id: `${key}:arrow`, from: L.DOME_POS[x.from], to: L.DOME_POS[x.region], tone: 'bad' })
      break
    }
    case 'invasion': {
      const x = d<'invasion'>(b)
      if (isRegion(x.from) && isRegion(x.to)) plan.arrows.push({ id: `${key}:arrow`, from: L.DOME_POS[x.from], to: L.DOME_POS[x.to], tone: x.success === false ? 'ok' : 'bad' })
      badge(x.defense !== undefined ? `${x.attack} vs ${x.defense}` : `Attack ${x.attack}`, x.success === false ? 'ok' : 'bad', L.DOME_POS[x.to])
      break
    }
    case 'rebellion': {
      const x = d<'rebellion'>(b)
      if (x.attack !== undefined) badge(x.defense !== undefined ? `${x.attack} vs ${x.defense}` : `Attack ${x.attack}`, x.success === false ? 'ok' : 'bad')
      break
    }
    case 'foreign_invasion': {
      const x = d<'foreign_invasion'>(b)
      if (x.attack !== undefined) badge(x.defense !== undefined ? `${x.attack} vs ${x.defense}` : `Attack ${x.attack}`, x.success === false ? 'ok' : 'bad', f.at, 96)
      break
    }
    case 'defense': { const x = d<'defense'>(b); badge(x.repelled ? `Repelled (strength ${x.strength})` : `Overrun (strength ${x.strength})`, x.repelled ? 'ok' : 'bad'); break }
    case 'elephant': {
      const x = d<'elephant'>(b)
      if (x.from.region !== x.to.region) plan.arrows.push({ id: `${key}:arrow`, from: L.DOME_POS[x.from.region], to: L.DOME_POS[x.to.region], tone: 'focus' })
      break
    }
    case 'tower': { const x = d<'tower'>(b); badge(`${signed(x.delta)} tower`, x.delta > 0 ? 'bad' : 'ok'); break }
    case 'unrest': { const x = d<'unrest'>(b); badge(`${signed(x.delta)} unrest`, x.delta > 0 ? 'bad' : 'ok'); break }
    case 'storm_ship': { const x = d<'storm_ship'>(b); badge(x.result === 'sunk' ? 'Sunk' : x.result === 'fatigued' ? 'Fatigued' : 'Unharmed', x.result === 'unharmed' ? 'ok' : 'bad', f.at, 70); break }
    case 'windfall': {
      const x = d<'windfall'>(b)
      if (!hasFlows) x.orders.forEach((id, i) => { const p = orderPoint(id); if (p) plan.coins.push(...coinsFor(`${key}:wf${i}`, p, up(p, 90), x.perOrder, { vanish: true })) })
      if (x.total > 0) badge(`+${gbp(x.total)}`, 'ok')
      break
    }
    // ── Revenue ──
    case 'expense': {
      const x = d<'expense'>(b)
      const to = x.category === 'debt' ? anchorPoint('debt', s) : x.category === 'armies' ? anchorPoint('armies', s) : x.category === 'ships' ? anchorPoint('ships', s) : null
      if (!hasFlows && balance0 && x.amount > 0) plan.coins.push(...coinsFor(`${key}:exp`, balance0, to ?? up(balance0, 110), x.amount, { vanish: true }))
      badge(`−${gbp(x.amount)}`, 'bad', balance1, 46)
      break
    }
    case 'calico': {
      const x = d<'calico'>(b)
      if (!hasFlows && balance0 && x.penalty > 0) plan.coins.push(...coinsFor(`${key}:cal`, balance0, up(balance0, 110), x.penalty, { vanish: true }))
      badge(`−${gbp(x.penalty)}`, 'bad', balance1, 46)
      break
    }
    case 'expectations': { const x = d<'expectations'>(b); badge(x.met ? 'Met' : 'Missed', x.met ? 'ok' : 'bad', anchorPoint('standing', s), 44); break }
    case 'loan': {
      const x = d<'loan'>(b)
      const from = anchorPoint('debt', p0)
      if (!hasFlows && from && balance1 && x.cash > 0) plan.coins.push(...coinsFor(`${key}:loan`, from, balance1, x.cash, { appear: true }))
      badge(`+${gbp(x.cash)}`, 'ok', balance1, 46)
      break
    }
    case 'dividend': {
      const x = d<'dividend'>(b)
      const court = centreOf(L.court.rect)
      if (!hasFlows && balance0 && x.total > 0) plan.coins.push(...coinsFor(`${key}:div`, balance0, court, x.total, { vanish: true }))
      if (x.total > 0) badge(`−${gbp(x.total)}`, 'bad', balance1, 46)
      break
    }
    case 'money': case 'payout': {
      const x = b.data as { from?: string; to?: string; amount?: number }
      const from = anchorPoint(x.from, p0)
      const to = anchorPoint(x.to, s)
      const amount = x.amount ?? 0
      const A = from ?? (to ? up(to, 110) : null)
      const B = to ?? (from ? up(from, 110) : null)
      if (!hasFlows && A && B && amount > 0) plan.coins.push(...coinsFor(`${key}:mv`, A, B, amount, { ...(from ? {} : { appear: true }), ...(to ? {} : { vanish: true }) }))
      break
    }
    case 'standing': case 'debt': {
      const x = b.data as { delta?: number }
      if (x.delta) badge(signed(x.delta), (b.kind === 'standing' ? x.delta < 0 : x.delta > 0) ? 'bad' : 'ok', f.at, 44)
      break
    }
    case 'trade_fill': {
      const x = d<'trade_fill'>(b)
      const to = orderPoint(x.order)
      const w = presidencyWriters(x.presidency)
      if (to && w) plan.arrows.push({ id: `${key}:arrow`, from: centreOf(w), to, tone: 'ok' })
      if (to) badge(`${x.halved ? '½ ' : ''}${gbp(x.value)}`, 'ok', to, 44)
      break
    }
    case 'deploy_start': {
      const x = d<'deploy_start'>(b)
      const ar = armyRect(x.presidency)
      if (ar) plan.arrows.push({ id: `${key}:arrow`, from: centreOf(ar), to: L.DOME_POS[x.region], tone: 'focus' })
      badge(`${x.grossDice} dice − ${x.strength} = ${x.pool}`, 'focus', L.DOME_POS[x.region], 60)
      break
    }
    case 'deploy_loss': { const x = d<'deploy_loss'>(b); badge(x.lost ? 'Lost' : 'Survives', x.lost ? 'bad' : 'ok', f.at, 100); break }
    case 'prestige_pick': { const x = d<'prestige_pick'>(b); badge(x.facedown ? 'Face-down card' : x.cardName, 'focus', f.at, 30); break }
    // ── London / Operations ──
    case 'london_attrition_roll': {
      const x = d<'london_attrition_roll'>(b)
      const out = x.retires || x.outcome === 'retire' ? 'retires' : x.outcome === 'fatigue' ? 'fatigue' : 'no change'
      badge(x.tenure ? 'Tenure limit: retires' : `Total ${x.total}: ${out}`, x.retires || x.outcome === 'retire' ? 'bad' : x.outcome === 'fatigue' ? 'focus' : 'ok', f.at, 80)
      break
    }
    case 'trade_roll': case 'deploy_roll': case 'administer_roll': {
      const x = b.data as { success?: boolean; target?: number }
      badge(x.success ? 'Success' : 'Failed', x.success ? 'ok' : 'bad', f.at, 100)
      break
    }
    default: break
  }

  // nothing explicit moved money: let the two snapshots say what happened to the Balance and the treasuries
  if (!plan.coins.length && !(b.data as { flows?: unknown }).flows && ['revenue', 'operation', 'bonuses', 'upkeep', 'london'].includes(BEAT_GROUP[b.kind]) && prev) {
    const pm = planMotion({ id: b.i, before: prev, after: s, log: [] }, f.at, centreOf(f.frame ?? { x: 0, y: 0, w: L.BOARD_W, h: L.BOARD_H }))
    plan.coins.push(...pm.coins.map((c) => ({ ...c, id: `${key}:${c.id}` })))
  }
  return plan
}
