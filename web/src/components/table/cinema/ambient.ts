// The non-blocking replay: what an Operation result adds on top of the live board (a ring round the office, an arrow for a writer placed or an army marching, a badge
// "Success" / "8 vs 5", the order value). It never takes the controls and never makes anybody wait: the table keeps showing the LIVE state, the move feed keeps
// narrating (ticker, camera, coin flights and dice of the table's own motion) and the beats of consecutive moves of one Operation step MERGE into the same animation
// (an item that is already on screen keeps playing, a new one starts, all go together after the last one's time). See NOTES/cinema_flow.md.
import type { GameState } from '../../../../../engine/src/types.js'
import type { Pt } from '../../../boardLayout.js'
import type { Beat } from '../../../lib/beats_types.js'
import { createStore } from '../../../lib/store.js'
import { effectiveSpeed } from '../motion.js'
import { ambientTtl } from './cinema_flow.js'
import { planFx, type ArrowFx, type BadgeFx, type DropFx, type FxPlan, type RingFx } from './fx_plan.js'

export interface AmbientItem<T> { it: T; until: number }
export interface AmbientState {
  rings: AmbientItem<RingFx>[]
  arrows: AmbientItem<ArrowFx>[]
  drops: AmbientItem<DropFx>[]
  badges: AmbientItem<BadgeFx>[]
  /** bumped on every change (a cheap dependency) */
  seq: number
}
const empty = (): Omit<AmbientState, 'seq'> => ({ rings: [], arrows: [], drops: [], badges: [] })
export const ambient = createStore<AmbientState>({ ...empty(), seq: 0 })

const reducedMotion = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
let counter = 0
let sweeper: ReturnType<typeof setTimeout> | null = null

/** The plan of the extras alone: coins and dice are the table's own motion (the move feed), so they are not drawn twice. */
export function extrasOf(beats: readonly Beat[], before: GameState | null, key: string): FxPlan {
  const out: FxPlan = { coins: [], dice: [], rings: [], arrows: [], drops: [], badges: [] }
  const from = Math.max(0, beats.length - 6) // a move with a long list of results: what it ended with
  beats.forEach((b, i) => {
    if (i < from) return
    const p = planFx(b, i === 0 ? before : beats[i - 1]!.state, `${key}:${i}`)
    out.rings.push(...p.rings)
    out.arrows.push(...p.arrows)
    out.drops.push(...p.drops)
    out.badges.push(...p.badges)
  })
  return out
}

/** Two badges on the same spot would print over each other: later ones stack upward. */
function stackBadges(known: readonly AmbientItem<BadgeFx>[], fresh: BadgeFx[]): BadgeFx[] {
  const taken: Pt[] = known.map((x) => x.it.at)
  return fresh.map((b) => {
    let at = b.at
    for (let guard = 0; guard < 6 && taken.some((t) => Math.abs(t[0] - at[0]) < 90 && Math.abs(t[1] - at[1]) < 34); guard++) at = [at[0], at[1] - 38]
    taken.push(at)
    return { ...b, at }
  })
}

function sweep(): void {
  if (sweeper) { clearTimeout(sweeper); sweeper = null }
  const now = Date.now()
  const a = ambient.get()
  const keep = <T,>(l: AmbientItem<T>[]): AmbientItem<T>[] => l.filter((x) => x.until > now)
  const rings = keep(a.rings)
  const arrows = keep(a.arrows)
  const drops = keep(a.drops)
  const badges = keep(a.badges)
  if (rings.length !== a.rings.length || arrows.length !== a.arrows.length || drops.length !== a.drops.length || badges.length !== a.badges.length) ambient.set({ rings, arrows, drops, badges, seq: a.seq + 1 })
  const next = Math.min(...[...rings, ...arrows, ...drops, ...badges].map((x) => x.until))
  if (Number.isFinite(next)) sweeper = setTimeout(sweep, Math.max(30, next - Date.now() + 10))
}

/** Hand over the beats of one move (or the next move of the same step): they merge into what is already playing. Returns true when something was added. */
export function pushAmbient(beats: readonly Beat[], before: GameState | null): boolean {
  const plan = extrasOf(beats, before, `m${++counter}`)
  const n = plan.rings.length + plan.arrows.length + plan.drops.length + plan.badges.length
  if (!n) return false
  const a = ambient.get()
  const ttl = ambientTtl(effectiveSpeed(), reducedMotion())
  const until = Date.now() + ttl
  const wrap = <T,>(l: T[]): AmbientItem<T>[] => l.map((it) => ({ it, until }))
  // merging: what is on screen keeps playing and lives on until the end of this one too (one short animation, not a queue of them)
  const live = (l: AmbientItem<any>[]): AmbientItem<any>[] => l.map((x) => ({ ...x, until }))
  const badges = stackBadges(a.badges, plan.badges)
  ambient.set({
    rings: [...live(a.rings), ...wrap(plan.rings)].slice(-12),
    arrows: [...live(a.arrows), ...wrap(plan.arrows)].slice(-8),
    drops: [...live(a.drops), ...wrap(plan.drops)].slice(-8),
    badges: [...live(a.badges), ...wrap(badges)].slice(-8),
    seq: a.seq + 1,
  })
  sweep()
  return true
}

export function clearAmbient(): void {
  if (sweeper) { clearTimeout(sweeper); sweeper = null }
  if (ambient.get().seq || ambient.get().rings.length) ambient.set({ ...empty(), seq: ambient.get().seq + 1 })
}

/** What the live board should draw right now for the extras, as one plan. */
export function ambientPlan(a: AmbientState): FxPlan {
  return { coins: [], dice: [], rings: a.rings.map((x) => x.it), arrows: a.arrows.map((x) => x.it), drops: a.drops.map((x) => x.it), badges: a.badges.map((x) => x.it) }
}
