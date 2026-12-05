// Game: a mutable working copy of GameState used while applying one action.
// engine.apply() clones the incoming state, wraps it in a Game, mutates, and returns the result.
import { defaultBeatText, type ApplyOptions, type Beat, type BeatKind } from './beats.js'
import { cloneJson } from './clone.js'
import { nextFloat, rollDie, shuffleInPlace } from './rng.js'
import type { GameLogEntry, GameState, Phase, PlayerId, Pending } from './types.js'
import { IllegalAction } from './types.js'

export class Game {
  readonly s: GameState
  /** Log entries produced during this apply(). */
  readonly out: GameLogEntry[] = []
  /** Opt-in narration (see beats.ts): true only when apply() was called with { beats: true }. Guard expensive beat arguments with `if (g.beatsOn)`. */
  readonly beatsOn: boolean
  /** Beats emitted during this apply() (always empty unless beatsOn). */
  readonly beats: Beat[] = []

  constructor(s: GameState, opts?: ApplyOptions) {
    this.s = s
    this.beatsOn = !!opts?.beats
  }

  // ── beats (opt-in narration; a no-op unless beatsOn) ──
  /**
   * Record one moment of this apply() for the cinema. Call it AFTER the mutation it describes; the snapshot is taken now.
   * `actor` defaults to data.player when that is a number. Never mutates the game, never touches the RNG. `data` is copied (emitters often pass arrays that live in the state, e.g. dice).
   */
  beat(kind: BeatKind, data: Record<string, unknown> = {}, text?: string, actor?: PlayerId | null): void {
    if (!this.beatsOn) return
    const a = actor !== undefined ? actor : typeof data.player === 'number' ? (data.player as number) : null
    this.beats.push({ i: this.beats.length, kind, phase: this.s.phase, actor: a, text: text ?? defaultBeatText(kind, data), data: cloneJson(data), state: cloneJson(this.s) })
  }

  // ── randomness (all draws go through the serialised RNG so replays are exact) ──
  rand(): number {
    return nextFloat(this.s.rng)
  }
  d6(): number {
    return rollDie(this.s.rng)
  }
  rollDice(n: number): number[] {
    const r: number[] = []
    for (let i = 0; i < n; i++) r.push(this.d6())
    return r
  }
  shuffle<T>(a: T[]): T[] {
    return shuffleInPlace(this.s.rng, a)
  }
  /** Remove and return a random element. */
  takeRandom<T>(a: T[]): T | undefined {
    if (a.length === 0) return undefined
    const i = Math.floor(this.rand() * a.length)
    return a.splice(i, 1)[0]
  }

  // ── logging ──
  log(text: string, data?: Record<string, unknown>): void {
    const e: GameLogEntry = { turn: this.s.turn, phase: this.s.phase, text, ...(data ? { data } : {}) }
    this.s.log.push(e)
    this.out.push(e)
  }

  // ── flow control ──
  /** Ask a player for a decision. The engine returns control to the caller until it is answered. */
  pend(kind: string, player: PlayerId | null, prompt: string, data: Record<string, unknown> = {}): Pending {
    if (this.s.pending) throw new Error(`pend(${kind}) while ${this.s.pending.kind} still pending`)
    const p: Pending = { id: this.s.nextPendingId++, kind, player, prompt, data }
    this.s.pending = p
    return p
  }
  clearPending(): void {
    this.s.pending = null
  }
  /** Move to a phase/step, resetting ctx unless provided. */
  goto(phase: Phase, step = 'start', ctx: Record<string, unknown> = {}): void {
    this.s.phase = phase
    this.s.step = step
    this.s.ctx = ctx
  }
  step(step: string, ctx?: Record<string, unknown>): void {
    this.s.step = step
    if (ctx) this.s.ctx = ctx
  }

  // ── helpers ──
  get players() {
    return this.s.players
  }
  player(id: PlayerId) {
    const p = this.s.players[id]
    if (!p) throw new IllegalAction(`no such player ${id}`)
    return p
  }
  n(): number {
    return this.s.players.length
  }
  /** Players in clockwise order starting from `first`. */
  clockwise(first: PlayerId): PlayerId[] {
    const n = this.n()
    return Array.from({ length: n }, (_, i) => (first + i) % n)
  }
}

export function illegal(msg: string): never {
  throw new IllegalAction(msg)
}
export function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new IllegalAction(msg)
}
