// Generic helpers for the Crown's deterministic priority lists and tie-breaks (rules p45-46, handbook passim).
import type { Presidency, RegionId, GameState } from '../types.js'
import { crownDirection, presidencyPriority, regionPriority } from './cards.js'

/** All items with the maximum score (empty input -> []). */
export function maxBy<T>(items: readonly T[], score: (t: T) => number): T[] {
  if (!items.length) return []
  const sc = items.map(score)
  const m = Math.max(...sc)
  return items.filter((_, i) => sc[i] === m)
}
export function minBy<T>(items: readonly T[], score: (t: T) => number): T[] {
  if (!items.length) return []
  const sc = items.map(score)
  const m = Math.min(...sc)
  return items.filter((_, i) => sc[i] === m)
}

/**
 * "Most" (rules p46): comparatively more or equal, with a minimum of 1 -> every key tied for the maximum, provided the maximum is >= 1
 * (so nothing qualifies when everybody has 0). `values` are [key, count] pairs.
 */
export function most<K>(values: readonly (readonly [K, number])[]): K[] {
  const m = Math.max(0, ...values.map((v) => v[1]))
  return m >= 1 ? values.filter((v) => v[1] === m).map((v) => v[0]) : []
}
/** "Fewest" (rules p46): comparatively less or equal, zero included -> every key tied for the minimum. */
export function fewest<K>(values: readonly (readonly [K, number])[]): K[] {
  if (!values.length) return []
  const m = Math.min(...values.map((v) => v[1]))
  return values.filter((v) => v[1] === m).map((v) => v[0])
}
/** "Most"/"fewest" over a function of the candidates. */
export const mostBy = <T>(items: readonly T[], f: (t: T) => number): T[] => most(items.map((t) => [t, f(t)] as const))
export const fewestBy = <T>(items: readonly T[], f: (t: T) => number): T[] => fewest(items.map((t) => [t, f(t)] as const))

/**
 * Priority list: returns the candidates matching the FIRST predicate in `list` that matches anything (all of them, in input order).
 * Typical use: `byPriority(options, [isA, isB, isC])` then break the remaining ties with tiePresidency / tieRegion / firstOf.
 */
export function byPriority<T>(items: readonly T[], list: readonly ((t: T) => boolean)[]): T[] {
  for (const p of list) {
    const hit = items.filter(p)
    if (hit.length) return hit
  }
  return []
}

// ───────────────────────────── AI-card tie-breaks ─────────────────────────────
/** The candidate Presidency that comes first in the AI card's Presidency priority (black arrow, white arrow, remaining). */
export function tiePresidency<T extends Presidency>(s: GameState, candidates: readonly T[]): T | undefined {
  for (const p of presidencyPriority(s)) if (candidates.includes(p as T)) return p as T
  return undefined
}
/** Sort by the AI card's Presidency priority. */
export const sortPresidencies = <T>(s: GameState, items: readonly T[], key: (t: T) => Presidency): T[] => {
  const order = presidencyPriority(s)
  return [...items].sort((a, b) => order.indexOf(key(a)) - order.indexOf(key(b)))
}
/** The candidate region that comes first in the AI card's region priority list. */
export function tieRegion<T extends RegionId>(s: GameState, candidates: readonly T[]): T | undefined {
  for (const r of regionPriority(s)) if (candidates.includes(r as T)) return r as T
  return undefined
}
export const sortRegions = <T>(s: GameState, items: readonly T[], key: (t: T) => RegionId): T[] => {
  const order = regionPriority(s)
  return [...items].sort((a, b) => order.indexOf(key(a)) - order.indexOf(key(b)))
}
/**
 * Walk a ring (e.g. the Company Operation ribbon, or the seats) in the AI card's direction. `ringClockwise` lists the ring clockwise;
 * the result starts at `start` (included, if given) and goes round once in the card's direction.
 */
export function walkDirection<T>(s: GameState, ringClockwise: readonly T[], start?: T): T[] {
  const ring = crownDirection(s) === 'cw' ? [...ringClockwise] : [...ringClockwise].reverse()
  const i = start === undefined ? 0 : Math.max(0, ring.indexOf(start))
  return [...ring.slice(i), ...ring.slice(0, i)]
}
