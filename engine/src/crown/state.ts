// Seats, promise cubes and the Player Button of the Crown automaton (rules p43-46). Pure helpers over GameState / Game.
import { Game, assert } from '../game.js'
import type { CrownState, GameState, PlayerId } from '../types.js'

export const TOTAL_CUBES = 12

export const hasCrown = (s: GameState): boolean => !!s.crown
export function crownOf(s: GameState): CrownState {
  if (!s.crown) throw new Error('this game has no Crown')
  return s.crown
}
export const crownSeat = (s: GameState): PlayerId => crownOf(s).seat
export const isCrownSeat = (s: GameState, p: PlayerId | null | undefined): boolean => !!s.crown && p === s.crown.seat
export const humanSeats = (s: GameState): PlayerId[] => (s.crown ? s.crown.humans : s.players.map((p) => p.id))
export const isSolo = (s: GameState): boolean => s.crown?.mode === 'solo'
export const isTwoPlayer = (s: GameState): boolean => s.crown?.mode === 'two'
/** the other human of a two-player game (null when solo). */
export const otherHuman = (s: GameState, p: PlayerId): PlayerId | null => (s.crown ? (s.crown.humans.find((h) => h !== p) ?? null) : null)
/** difficulty ordering easy < normal < hard < expert. */
export const crownDifficultyAtLeast = (s: GameState, d: 'normal' | 'hard' | 'expert'): boolean => {
  const order = ['easy', 'normal', 'hard', 'expert']
  return !!s.crown && order.indexOf(s.crown.difficulty) >= order.indexOf(d)
}

// ───────────────────────────── promise cubes (closed economy of 12, rules p43/p46) ─────────────────────────────
export const crownCubes = (s: GameState): number => crownOf(s).cubes.crown
export const cubesOf = (s: GameState, p: PlayerId): number => crownOf(s).cubes.humans[p] ?? 0
export const totalCubes = (s: GameState): number => crownOf(s).cubes.crown + Object.values(crownOf(s).cubes.humans).reduce((a, b) => a + b, 0)

/** A human pays n cubes to the Crown. */
export function payCubes(g: Game, p: PlayerId, n: number): void {
  const c = crownOf(g.s)
  assert(Number.isInteger(n) && n >= 0, 'bad cube amount')
  assert((c.cubes.humans[p] ?? 0) >= n, `player ${p} has only ${c.cubes.humans[p] ?? 0} promise cube(s), needs ${n}`)
  c.cubes.humans[p] = (c.cubes.humans[p] ?? 0) - n
  c.cubes.crown += n
  if (n) g.log(`Player ${p} pays ${n} promise cube(s) to the Crown`)
}
/** A human gains up to n cubes from the Crown (a favor that gains more than the Crown holds gains what is left). Returns the cubes gained. */
export function gainCubes(g: Game, p: PlayerId, n: number): number {
  const c = crownOf(g.s)
  assert(Number.isInteger(n) && n >= 0, 'bad cube amount')
  const k = Math.min(n, c.cubes.crown)
  c.cubes.crown -= k
  c.cubes.humans[p] = (c.cubes.humans[p] ?? 0) + k
  if (k) g.log(`Player ${p} gains ${k} promise cube(s) from the Crown`)
  return k
}
/** Two-player: cubes may be traded between the players at any time (rules p44). */
export function transferCubes(g: Game, from: PlayerId, to: PlayerId, n: number): void {
  const c = crownOf(g.s)
  assert(c.humans.includes(from) && c.humans.includes(to) && from !== to, 'cubes can only move between the two players')
  assert(Number.isInteger(n) && n > 0, 'bad cube amount')
  assert((c.cubes.humans[from] ?? 0) >= n, `player ${from} has only ${c.cubes.humans[from] ?? 0} promise cube(s)`)
  c.cubes.humans[from] = (c.cubes.humans[from] ?? 0) - n
  c.cubes.humans[to] = (c.cubes.humans[to] ?? 0) + n
  g.log(`Player ${from} gives ${n} promise cube(s) to player ${to}`)
}

// ───────────────────────────── Player Button (two-player, rules p44) ─────────────────────────────
export const buttonHolder = (s: GameState): PlayerId | null => s.crown?.button ?? null
export function passButton(g: Game): void {
  const c = g.s.crown
  if (!c || c.button === null) return
  const to = otherHuman(g.s, c.button)
  if (to === null) return
  c.button = to
  g.log(`The Player Button passes to player ${to}`)
}
/** Voluntary transfer as part of a negotiation. */
export function giveButton(g: Game, from: PlayerId): void {
  const c = crownOf(g.s)
  assert(c.button === from, 'you do not hold the Player Button')
  passButton(g)
}
/**
 * "Each time the Crown must decide between the two players, they select the player holding the Player Button" and that player must then pass
 * the button. Returns the chosen human (the only human when solo; the Button holder restricted to `among` when given and the holder is not in it).
 */
export function choosePlayerByButton(g: Game, among?: PlayerId[]): PlayerId {
  const s = g.s
  const c = crownOf(s)
  const pool = among && among.length ? among.filter((p) => c.humans.includes(p)) : c.humans
  assert(pool.length > 0, 'no human to choose')
  if (c.button === null) return pool[0]!
  if (pool.includes(c.button)) {
    const chosen = c.button
    passButton(g)
    return chosen
  }
  return pool[0]!
}
/** The human who gets to take free choices / is asked first in favor windows: the Button holder (two-player) or the soloist. */
export function leadHuman(s: GameState): PlayerId {
  const c = crownOf(s)
  return c.button ?? c.humans[0]!
}
