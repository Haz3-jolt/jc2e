// Deterministic PRNG (mulberry32). State is a single uint32 so it serialises into GameState.rng.
import type { RngState } from './types.js'

export function seedRng(seed: number): RngState {
  return { s: seed >>> 0 }
}

/** Advance the generator and return a float in [0, 1). Mutates `r`. */
export function nextFloat(r: RngState): number {
  r.s = (r.s + 0x6d2b79f5) >>> 0
  let t = r.s
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

export function nextInt(r: RngState, n: number): number {
  return Math.floor(nextFloat(r) * n)
}

export function rollDie(r: RngState): number {
  return nextInt(r, 6) + 1
}

/** Fisher-Yates in place. */
export function shuffleInPlace<T>(r: RngState, a: T[]): T[] {
  for (let i = a.length - 1; i > 0; i--) {
    const j = nextInt(r, i + 1)
    const t = a[i] as T
    a[i] = a[j] as T
    a[j] = t
  }
  return a
}
