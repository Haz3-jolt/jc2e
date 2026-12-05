// What should fly or tumble after one applied action (pure: state before / after + the engine's log lines -> board points). MotionKit.tsx plays the result.
//   coins: when a treasury or the Company Balance changes, 1-5 real coins arc from where the money was to where it went
//   dice : every roll the engine logged (`Check with n dice: [...]`, the storm die) tumbles on the place the move happened
// Nothing here reads the DOM; the geometry is the printed board's anchors, so a test can assert it.
import type { GameState, OfficeId } from '../../../../engine/src/types.js'
import * as L from '../../boardLayout.js'
import type { Pt } from '../../boardLayout.js'
import type { MoveEvent } from '../../session.js'
import { flightCoins } from './motion.js'
import { treasuryAnchors } from './layers/offices_geom.js'
import { anchorRect, anchorsBBox } from './view.js'

export interface CoinFlight { id: string; from: Pt; to: Pt; value: number; i: number; n: number; /** the coin leaves the board (nothing receives it): it fades on the way */ vanish?: boolean; /** it comes from nowhere in particular */ appear?: boolean }
export interface DiceRoll { id: string; at: Pt; faces: number[]; kind: 'd6' | 'storm'; storm?: string; result?: string }
export interface MotionPlan { coins: CoinFlight[]; dice: DiceRoll[] }

const clamp = (n: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, n))
const centreOf = (r: { x: number; y: number; w: number; h: number }): Pt => [r.x + r.w / 2, r.y + r.h / 2]

/** where a treasury's coin stack stands on the printed board */
export function treasurySpot(o: OfficeId): Pt | null {
  const a = treasuryAnchors(o)
  const r = a ? anchorRect(a.spot) : undefined
  return r ? [r.x, r.y] : null
}
/** where the Company Balance pawn stands */
export const balanceSpot = (s: GameState): Pt => L.balance[clamp(s.company.balance, 0, L.balance.length - 1)]!

const STORM_ZONES = /storm die shows ([WSE]+|no storm)|Storm die: (?:storms in ([WSE, ]+)|no storms)/

/** `where`: the place the move happened (board point), if the caller knows it; `view`: the middle of the camera, the fallback. */
export function planMotion(ev: Pick<MoveEvent, 'id' | 'before' | 'after' | 'log'>, where: Pt | null, view: Pt): MotionPlan {
  const { before: a, after: b } = ev
  const coins: CoinFlight[] = []
  const here: Pt = where ?? view
  const bal0 = a.company.balance
  const bal1 = b.company.balance
  let dBal = bal1 - bal0
  const pawn = balanceSpot(dBal >= 0 ? b : a)
  const dividend = ev.log.some((l) => /dividend/i.test(l.text))
  const court = anchorsBBox(['court.stock', 'court.slots'])
  const courtAt: Pt = court ? centreOf(court) : here

  const add = (id: string, from: Pt, to: Pt, amount: number, extra?: Partial<CoinFlight>): void => {
    const vals = flightCoins(amount)
    vals.forEach((value, i) => coins.push({ id: `${ev.id}:${id}:${i}`, from, to, value, i, n: vals.length, ...extra }))
  }

  const offices = Object.keys(b.offices) as OfficeId[]
  const deltas = offices.map((o) => ({ o, d: (b.offices[o]?.treasury ?? 0) - (a.offices[o]?.treasury ?? 0), at: treasurySpot(o) })).filter((x) => x.d !== 0 && x.at)
  // money moving out of the Balance into treasuries (an allocation) and back (a refund / an expense paid from the pawn side)
  for (const x of deltas.filter((y) => y.d > 0)) {
    const fromBalance = dBal < 0
    const used = fromBalance ? Math.min(x.d, -dBal) : 0
    if (used > 0) { add(`in-${x.o}`, pawn, x.at!, used); dBal += used }
    if (x.d - used > 0) add(`in2-${x.o}`, here, x.at!, x.d - used, { appear: true })
  }
  for (const x of deltas.filter((y) => y.d < 0)) {
    const out = -x.d
    const toBalance = dBal > 0 ? Math.min(out, dBal) : 0
    if (toBalance > 0) { add(`out-${x.o}`, x.at!, pawn, toBalance); dBal -= toBalance }
    if (out - toBalance > 0) {
      const dest: Pt | null = where
      if (dest && Math.hypot(dest[0] - x.at![0], dest[1] - x.at![1]) > 30) add(`spend-${x.o}`, x.at!, dest, out - toBalance)
      else add(`spend-${x.o}`, x.at!, [x.at![0], x.at![1] - 70], out - toBalance, { vanish: true })
    }
  }
  // what is left of the Balance change: income arrives from where it was earned, dividends and expenses leave towards the Court / the place of the move
  if (dBal > 0) add('income', where ?? (anchorRect('map.orders') ? centreOf(anchorRect('map.orders')!) : here), pawn, dBal, where ? undefined : { appear: true })
  else if (dBal < 0) {
    const dest = dividend ? courtAt : where ?? courtAt
    add('pay', pawn, dest, -dBal, where || dividend ? undefined : { vanish: true })
  }

  // dice: every roll the engine logged during the action
  const dice: DiceRoll[] = []
  ev.log.forEach((l, k) => {
    const rolls = (l.data as { rolls?: unknown } | undefined)?.rolls
    if (Array.isArray(rolls) && rolls.length && rolls.every((n) => typeof n === 'number')) {
      dice.push({ id: `${ev.id}:d${k}`, at: here, faces: (rolls as number[]).slice(0, 10).map((n) => clamp(Math.trunc(n), 1, 6)), kind: 'd6', result: (l.data as { result?: string }).result })
      return
    }
    const m = STORM_ZONES.exec(l.text)
    if (m) {
      const zones = m[1] !== undefined ? (m[1] === 'no storm' ? '' : m[1]) : (m[2] ?? '').replace(/[^WSE]/g, '')
      const storm = zones === '' ? 'blank' : zones.length === 3 ? 'WSE' : zones[0]!
      dice.push({ id: `${ev.id}:s${k}`, at: here, faces: [0], kind: 'storm', storm })
    }
  })
  return { coins, dice }
}
