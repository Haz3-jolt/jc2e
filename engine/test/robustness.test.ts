// Robustness property tests (integration): purity of apply(), illegal actions, legalActions soundness, JSON round trips,
// replay determinism, decision-kind coverage and stale-decision re-planning after side actions.
import { describe, expect, it } from 'vitest'
import { cloneJson } from '../src/clone.js'
import { apply, isOver, legalActions, legalSideActions, newGame } from '../src/engine.js'
import { checkInvariants } from '../src/invariants.js'
import { MODULES } from '../src/phases/index.js'
import type { Action, GameState, ScenarioId } from '../src/types.js'
import { IllegalAction } from '../src/types.js'

const SCENARIOS: ScenarioId[] = ['1710', '1758', '1813', 'long_1710']

function lcg(seed: number): () => number {
  let x = (seed * 2654435761) >>> 0
  return () => ((x = (Math.imul(x, 1664525) + 1013904223) >>> 0) / 4294967296)
}
const pick = <T,>(rnd: () => number, a: T[]): T => a[Math.floor(rnd() * a.length)]!

/** One random step: a side action with probability sideProb (type chosen uniformly first), else a pending decision. */
function randomStep(s: GameState, rnd: () => number, sideProb: number, out?: { side: boolean }): Action {
  if (out) out.side = false
  if (sideProb > 0 && rnd() < sideProb) {
    const so = legalSideActions(s)
    if (so.length) {
      const types = [...new Set(so.map((x) => x.type))].sort()
      const ty = pick(rnd, types)
      if (out) out.side = true
      return pick(rnd, so.filter((x) => x.type === ty))
    }
  }
  return pick(rnd, legalActions(s))
}

/** Plays `steps` random steps (or until just before the end) and returns the state plus the actions taken. */
function play(scenario: ScenarioId, players: number, seed: number, steps: number, sideProb: number): { state: GameState; actions: Action[] } {
  const rnd = lcg(seed + 77)
  let s = newGame({ scenario, players, seed })
  const actions: Action[] = []
  for (let i = 0; i < steps && !isOver(s); i++) {
    const a = randomStep(s, rnd, sideProb)
    const next = apply(s, a).state
    if (isOver(next)) break
    s = next
    actions.push(a)
  }
  return { state: s, actions }
}

// 300 mid-game states across every scenario / player count, built once.
let samples: GameState[] | null = null
function getSamples(): GameState[] {
  if (samples) return samples
  const rnd = lcg(4242)
  samples = []
  for (let i = 0; i < 300; i++) {
    const steps = Math.floor(rnd() * rnd() * 1600)
    samples.push(play(SCENARIOS[i % 4]!, 3 + (i % 4), 900 + i, steps, 0.08).state)
  }
  return samples
}

function deepFreeze<T>(o: T): T {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o)
    for (const v of Object.values(o as object)) deepFreeze(v)
  }
  return o
}

describe('cloneJson: the engine state copy', () => {
  it('equals structuredClone, shares nothing with the original, and keeps undefined/-0/key order', () => {
    for (const s of getSamples().slice(0, 60)) {
      const c = cloneJson(s)
      expect(c).toEqual(structuredClone(s))
      expect(JSON.stringify(c)).toBe(JSON.stringify(s))
      expect(c).not.toBe(s)
      expect(c.players).not.toBe(s.players)
      expect(c.players[0]).not.toBe(s.players[0])
      expect(c.log).not.toBe(s.log)
    }
    const odd = { a: undefined, b: [1, [2, { c: null }]], z: -0, y: { x: 1 } }
    const c = cloneJson(odd)
    expect(Object.keys(c)).toEqual(['a', 'b', 'z', 'y'])
    expect(Object.is(c.z, -0)).toBe(true)
    expect(c.b).not.toBe(odd.b)
  })
})

describe('property: apply() is pure', () => {
  it('never mutates its input state, on success or on error (deep-freeze + JSON compare)', { timeout: 120000 }, () => {
    const rnd = lcg(1)
    let threw = 0
    for (const s of getSamples()) {
      const before = JSON.stringify(s)
      const frozen = deepFreeze(structuredClone(s))
      const tries: Action[] = [pick(rnd, legalActions(s)), { type: 'definitely_not_an_action', player: s.pending?.player ?? 0 }, { type: 'pass', player: 99 }]
      const so = legalSideActions(s)
      if (so.length) tries.push(pick(rnd, so))
      for (const a of tries) {
        try {
          apply(frozen, a)
        } catch (e) {
          threw++
          expect(e, `${a.type}`).toBeInstanceOf(IllegalAction)
        }
        expect(JSON.stringify(frozen)).toBe(before)
      }
      // read-only queries must not mutate either
      legalActions(frozen)
      legalSideActions(frozen)
      expect(JSON.stringify(frozen)).toBe(before)
    }
    expect(threw).toBeGreaterThan(100)
  })
})

describe('property: illegal actions', () => {
  it('throw IllegalAction (never a crash) and leave the state valid, including mangled versions of legal actions', { timeout: 120000 }, () => {
    const rnd = lcg(2)
    const mangles: ((a: Action) => Action)[] = [
      (a) => ({ ...a, player: (a.player + 1) % 3 === a.player ? a.player + 7 : a.player + 1 }),
      (a) => ({ ...a, player: -1 }),
      (a) => ({ type: a.type, player: a.player }),
      (a) => {
        const b: Action = { ...a }
        for (const k of Object.keys(b)) if (k !== 'type' && k !== 'player') b[k] = null
        return b
      },
      (a) => {
        const b: Action = { ...a }
        for (const k of Object.keys(b)) if (k !== 'type' && k !== 'player') b[k] = 'zzz'
        return b
      },
      (a) => {
        const b: Action = { ...a }
        for (const k of Object.keys(b)) if (k !== 'type' && k !== 'player') b[k] = typeof b[k] === 'number' ? -5 : b[k]
        return b
      },
      (a) => {
        const b: Action = { ...a }
        for (const k of Object.keys(b)) if (k !== 'type' && k !== 'player') b[k] = typeof b[k] === 'number' ? 1e9 : b[k]
        return b
      },
      (a) => {
        const b: Action = { ...a }
        for (const k of Object.keys(b)) if (k !== 'type' && k !== 'player') b[k] = []
        return b
      },
      (a) => {
        const b: Action = { ...a }
        for (const k of Object.keys(b)) if (k !== 'type' && k !== 'player') b[k] = {}
        return b
      },
    ]
    const crashes: string[] = []
    let accepted = 0
    let illegal = 0
    for (const s of getSamples().slice(0, 150)) {
      const legal = [...legalActions(s), ...legalSideActions(s)]
      if (!legal.length) continue
      for (let k = 0; k < 4; k++) {
        const a = mangles[Math.floor(rnd() * mangles.length)]!(pick(rnd, legal))
        const before = JSON.stringify(s)
        try {
          const r = apply(s, a)
          accepted++
          const inv = checkInvariants(r.state, true)
          if (inv.length) crashes.push(`mangled ${JSON.stringify(a)} accepted but broke invariants: ${inv.join('; ')}`)
        } catch (e) {
          if (e instanceof IllegalAction) illegal++
          else crashes.push(`${(e as Error).name}: ${(e as Error).message} on ${JSON.stringify(a).slice(0, 200)}`)
        }
        expect(JSON.stringify(s)).toBe(before)
      }
    }
    expect(crashes.slice(0, 10)).toEqual([])
    expect(illegal).toBeGreaterThan(100)
    void accepted
  })

  it('basic refusals: wrong player, unknown type, game over', () => {
    const s = newGame({ scenario: '1710', players: 4, seed: 3 })
    const who = s.pending!.player!
    expect(() => apply(s, { type: 'nope', player: who })).toThrow(IllegalAction)
    expect(() => apply(s, { ...legalActions(s)[0]!, player: (who + 1) % 4 })).toThrow(IllegalAction)
    let t = s
    while (!isOver(t)) t = apply(t, legalActions(t)[0]!).state
    expect(() => apply(t, { type: 'pass', player: 0 })).toThrow(IllegalAction)
    expect(legalActions(t)).toEqual([])
    expect(legalSideActions(t)).toEqual([])
  })
})

describe('property: legalActions() are all accepted by apply()', () => {
  it('every pending option and every side option is accepted on 300 random states, and the result satisfies the invariants', { timeout: 300000 }, () => {
    const rnd = lcg(3)
    const bad: string[] = []
    let checked = 0
    for (const s of getSamples()) {
      expect(checkInvariants(s, true)).toEqual([])
      const opts = legalActions(s)
      expect(opts.length, `pending ${s.pending?.kind} has no options`).toBeGreaterThan(0)
      const side = legalSideActions(s)
      // all pending options (capped) + a sample of side options, always including each side type
      const sample = [...(opts.length > 60 ? Array.from({ length: 60 }, () => pick(rnd, opts)) : opts)]
      for (const ty of new Set(side.map((x) => x.type))) sample.push(pick(rnd, side.filter((x) => x.type === ty)))
      for (const a of sample) {
        checked++
        try {
          const r = apply(s, a)
          const inv = checkInvariants(r.state, true)
          if (inv.length) bad.push(`${s.pending?.kind} ${JSON.stringify(a).slice(0, 160)} -> invariant ${inv.join('; ')}`)
          if (!isOver(r.state) && legalActions(r.state).length === 0) bad.push(`${s.pending?.kind} ${JSON.stringify(a).slice(0, 160)} -> dead end (${r.state.pending?.kind})`)
        } catch (e) {
          bad.push(`${s.pending?.kind} ${JSON.stringify(a).slice(0, 160)} -> ${(e as Error).message}`)
        }
      }
    }
    expect(bad.slice(0, 10)).toEqual([])
    expect(checked).toBeGreaterThan(2000)
  })
})

describe('property: stale answers', () => {
  it('an option computed BEFORE a trade is either refused (IllegalAction) or applied to a valid state, never a crash or a corrupt state', { timeout: 300000 }, () => {
    const rnd = lcg(7)
    const bad: string[] = []
    let accepted = 0
    let refused = 0
    for (const s of getSamples()) {
      const stale = legalActions(s)
      const side = legalSideActions(s)
      if (!side.length || !stale.length) continue
      let s2: GameState = s
      try {
        // up to three trades in a row (cash, shares, enterprises...), each chosen by type first
        for (let n = 0; n < 3; n++) {
          const so = legalSideActions(s2)
          if (!so.length) break
          const ty = pick(rnd, [...new Set(so.map((x) => x.type))].sort())
          s2 = apply(s2, pick(rnd, so.filter((x) => x.type === ty))).state
        }
      } catch (e) {
        bad.push(`side action refused: ${(e as Error).message}`)
        continue
      }
      for (let k = 0; k < 6; k++) {
        const a = pick(rnd, stale)
        try {
          const r = apply(s2, a)
          accepted++
          const inv = checkInvariants(r.state, true)
          if (inv.length) bad.push(`stale ${JSON.stringify(a).slice(0, 140)} accepted in ${s2.pending?.kind}: ${inv.join('; ')}`)
        } catch (e) {
          if (e instanceof IllegalAction) refused++
          else bad.push(`stale ${JSON.stringify(a).slice(0, 140)} crashed in ${s2.pending?.kind}: ${(e as Error).message}`)
        }
      }
    }
    expect(bad.slice(0, 10)).toEqual([])
    expect(accepted).toBeGreaterThan(100)
    expect(refused).toBeGreaterThanOrEqual(0)
  })
})

describe('property: JSON round trip', () => {
  it('JSON.parse(JSON.stringify(state)) is identical and behaves identically (options and next states)', { timeout: 120000 }, () => {
    const rnd = lcg(4)
    for (const s of getSamples().slice(0, 150)) {
      const t = JSON.parse(JSON.stringify(s)) as GameState
      expect(JSON.stringify(t)).toBe(JSON.stringify(s))
      expect(legalActions(t)).toEqual(legalActions(s))
      expect(legalSideActions(t)).toEqual(legalSideActions(s))
      const opts = legalActions(s)
      for (const a of [pick(rnd, opts), pick(rnd, opts)]) {
        expect(JSON.stringify(apply(t, a).state)).toBe(JSON.stringify(apply(s, a).state))
      }
    }
  })
  it('a state is plain JSON: no undefined, NaN, Infinity, Map, Set or class instances anywhere', () => {
    const bad: string[] = []
    const walk = (v: unknown, path: string): void => {
      if (bad.length > 5) return
      if (v === undefined) bad.push(`${path} is undefined`)
      else if (typeof v === 'number' && !Number.isFinite(v)) bad.push(`${path} = ${v}`)
      else if (typeof v === 'function' || typeof v === 'symbol' || typeof v === 'bigint') bad.push(`${path} is a ${typeof v}`)
      else if (v && typeof v === 'object') {
        const proto = Object.getPrototypeOf(v)
        if (proto !== Object.prototype && proto !== Array.prototype) bad.push(`${path} is a ${proto?.constructor?.name}`)
        for (const [k, x] of Object.entries(v)) walk(x, `${path}.${k}`)
      }
    }
    for (const s of getSamples().slice(0, 100)) walk(s, 'state')
    expect(bad).toEqual([])
  })
})

describe('property: determinism and replay', () => {
  it('replaying the recorded action list from the seed reproduces the exact final state (including the log)', { timeout: 120000 }, () => {
    for (let i = 0; i < 8; i++) {
      const scenario = SCENARIOS[i % 4]!
      const players = 3 + (i % 4)
      const seed = 31 + i
      const rnd = lcg(seed)
      let s = newGame({ scenario, players, seed })
      const actions: Action[] = []
      for (let k = 0; k < 20000 && !isOver(s); k++) {
        const a = randomStep(s, rnd, 0.05)
        actions.push(a)
        s = apply(s, a).state
      }
      expect(isOver(s)).toBe(true)
      let r = newGame({ scenario, players, seed })
      for (const a of actions) r = apply(r, a).state
      expect(JSON.stringify(r)).toBe(JSON.stringify(s))
      // and through a JSON round trip at every 97th step (a UI that persists the state between moves)
      let q = newGame({ scenario, players, seed })
      actions.forEach((a, k) => {
        q = apply(k % 97 === 0 ? (JSON.parse(JSON.stringify(q)) as GameState) : q, a).state
      })
      expect(JSON.stringify(q)).toBe(JSON.stringify(s))
    }
  })
  it('different seeds give different games, the same seed the same game', () => {
    const a = newGame({ scenario: '1813', players: 5, seed: 1 })
    const b = newGame({ scenario: '1813', players: 5, seed: 1 })
    const c = newGame({ scenario: '1813', players: 5, seed: 2 })
    expect(JSON.stringify(a)).toBe(JSON.stringify(b))
    expect(JSON.stringify(a)).not.toBe(JSON.stringify(c))
  })
})

describe('decision-kind coverage', () => {
  const allKinds = [...new Set(MODULES.flatMap((m) => Object.keys(m.handlers)))].sort()
  it('every registered pending kind is reachable in random play (coverage table), or has a scripted test below', { timeout: 600000 }, () => {
    const hits: Record<string, number> = {}
    for (let i = 0; i < 160; i++) {
      const rnd = lcg(500 + i)
      let s = newGame({ scenario: SCENARIOS[i % 4]!, players: 3 + (i % 4), seed: 500 + i })
      for (let k = 0; k < 20000 && !isOver(s); k++) {
        const info = { side: false }
        const a = randomStep(s, rnd, 0.1, info)
        if (!info.side) hits[s.pending!.kind] = (hits[s.pending!.kind] ?? 0) + 1
        s = apply(s, a).state
      }
    }
    const missing = allKinds.filter((k) => !hits[k])
    const table = allKinds.map((k) => `${k.padEnd(26)}${hits[k] ?? 0}`).join('\n')
    console.log(`decision kind coverage (${allKinds.length - missing.length}/${allKinds.length} by random play)\n${table}`)
    // Kinds that random play of 160 games may not reach have forced-state tests in test/robustness_kinds.test.ts
    const SCRIPTED = new Set(['econ_retire', 'parl_taxcoll', 'parl_taxcoll_consent', 'parl_mo_consent', 'cards_promise_choose', 'setup_draft'])
    // Crown kinds (crown_favor, crown_choose, crown_setup_keep) only occur in Crown games: test/crown*.test.ts and `fuzz.ts --crown` cover them
    expect(missing.filter((k) => !SCRIPTED.has(k) && !k.startsWith('crown_'))).toEqual([])
  })
})
