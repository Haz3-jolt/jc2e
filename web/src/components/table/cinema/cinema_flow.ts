// How the cinema flows without being asked (pure, tested): which beats block the table, how long a moment stays, how long the event card is read.
// The table's rule: the game keeps moving at a readable human pace; the player holds it (H / the Hold button), not the other way round. NOTES/cinema_flow.md.
import type { Beat } from '../../../lib/beats_types.js'
import { BEAT_GROUP } from '../../../lib/beats_types.js'
import { narration, type TileCard } from './narrate.js'

/** Auto: beats advance by themselves, Operation results never block. Click-through: one click per beat, everything blocks (the old behaviour). */
export type CinemaPlay = 'auto' | 'click'
export const isCinemaPlay = (v: unknown): v is CinemaPlay => v === 'auto' || v === 'click'

// ───────────────────────────── blocking or not ─────────────────────────────
/** Revenue's own lines: they only exist in the Revenue phase, so they are always part of the blocking replay. */
const REVENUE_LINES: ReadonlySet<string> = new Set(['expense', 'calico', 'expectations', 'loan', 'dividend'])
/** Generic money / track beats: Revenue when they happen in the Revenue phase, an Operation result (a Chairman's loan, a debt taken) anywhere else. */
const GENERIC: ReadonlySet<string> = new Set(['money', 'standing', 'debt'])

/**
 * Does this beat belong to a moment the table stops for (and then moves on from by itself)?
 * Events in India (the storm, tiles, the Elephant), Revenue, London attrition rolls, Bonuses, Upkeep / Refresh: yes.
 * Everything else (Operation: rolls, payouts, fills, effects; a retirement or a prestige pick; a stray note) is a result the table already shows: it plays over the live state.
 */
export function isBlockingBeat(b: Beat): boolean {
  const g = BEAT_GROUP[b.kind]
  if (g === 'events') return b.kind !== 'note'
  if (g === 'bonuses' || g === 'upkeep') return true
  if (g === 'london') return b.kind === 'london_attrition_roll'
  if (REVENUE_LINES.has(b.kind)) return true
  if (GENERIC.has(b.kind)) return b.phase === 'revenue'
  return false
}
/** An apply whose beats are all Operation-style results (no beat that blocks). */
export const isAmbientApply = (beats: readonly Beat[]): boolean => beats.length > 0 && beats.every((b) => !isBlockingBeat(b))

// ───────────────────────────── cadence ─────────────────────────────
const clamp = (n: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, n))
const words = (t: string): number => (t.trim() ? t.trim().split(/\s+/).length : 0)

/** ms one moment stays at the speed multiplier `speed` (motion.ts effectiveSpeed: Normal 1 -> about 1.2 s, Fast about 0.5 s). Reduced motion: no animation, a fixed readable beat. */
export function baseDwell(speed: number, reduced = false): number {
  if (reduced || speed <= 0) return 900
  return Math.round(clamp(1200 * Math.pow(speed, 1.5), 350, 2600))
}
/** Moments that are only bookkeeping go quicker, dice and verdicts a little slower; a long line gets reading time. */
const WEIGHT: Partial<Record<string, number>> = {
  money: 0.7, standing: 0.7, debt: 0.7, note: 0.6, order_open: 0.7, region_change: 0.7, shuffle: 0.8, elephant: 0.85, refresh: 0.8, upkeep: 0.9,
  storm: 1.25, storm_ship: 1.2, event_dice: 1.25, london_attrition_roll: 1.3, trade_roll: 1.25, deploy_roll: 1.25, administer_roll: 1.25, deploy_loss: 1.2,
  invasion: 1.15, foreign_invasion: 1.25, rebellion: 1.1, defense: 1.1,
}
export function beatDwell(b: Beat, speed: number, reduced = false): number {
  const base = baseDwell(speed, reduced)
  const w = WEIGHT[b.kind] ?? 1
  const extra = Math.max(0, words(narration(b)) - 16) * 70 * (reduced || speed <= 0 ? 1 : clamp(speed, 0.5, 1.5))
  return Math.round(clamp(base * w + extra, 250, 6000))
}

/** ms to read an event tile: its words at 4 a second, never under 2.5 s, never over 7 s (the flip itself is added by the caller). */
export function cardReadMs(card: Pick<TileCard, 'title' | 'region' | 'what' | 'steps'>): number {
  const n = words(card.title) + words(card.region ?? '') + words(card.what) + card.steps.reduce((a, s) => a + words(s), 0)
  return Math.round(clamp((n / 4) * 1000, 2500, 7000))
}

/** How long the extras of an Operation result (rings, arrows, badges) stay on the live board. */
export function ambientTtl(speed: number, reduced = false): number {
  return Math.round(clamp(baseDwell(speed, reduced) * 1.5, 900, 3600))
}

// ───────────────────────────── the countdown ─────────────────────────────
export interface Countdown {
  /** Say which moment is on screen (`key`), how long it lasts, and whether the clock runs. A new key restarts the clock; a stopped clock keeps what is left. */
  sync(key: string, dur: number, running: boolean): void
  stop(): void
}
/** One moment's clock: fires `fire` once when its time is up. Hold = running false (the time left is kept), Resume = running true. */
export function createCountdown(fire: () => void): Countdown {
  let key = ''
  let left = 0
  let t: ReturnType<typeof setTimeout> | null = null
  let t0 = 0
  const pause = (): void => {
    if (t === null) return
    clearTimeout(t)
    t = null
    left = Math.max(0, left - (Date.now() - t0))
  }
  return {
    sync(k, dur, running) {
      if (k !== key) { if (t !== null) { clearTimeout(t); t = null } key = k; left = dur }
      if (!running) { pause(); return }
      if (t === null) { t0 = Date.now(); t = setTimeout(() => { t = null; left = 0; fire() }, Math.max(0, left)) }
    },
    stop() { pause() },
  }
}
