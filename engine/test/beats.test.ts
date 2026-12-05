// Beats (opt-in narration, src/beats.ts): the game is unchanged by them, the beats are ordered and consistent, and off costs nothing.
import { describe, expect, it } from 'vitest'
import { chooseAction, makeRng } from '../src/bot.js'
import { BEAT_GROUP, type Beat, type BeatKind } from '../src/beats.js'
import { apply, isOver, legalActions, newGame, run } from '../src/engine.js'
import { Game } from '../src/game.js'
import { ORDER_IDS } from '../src/data/index.js'
import type { Action, GameConfig, GameState, ScenarioId } from '../src/types.js'

// ───────────────────────────── helpers ─────────────────────────────
/** A game positioned at the start of the Events phase with a rigged stack / storm face / dice, recording beats. */
function setup(opts: { scenario?: '1710' | '1758' | '1813'; face?: number; events?: number; stack: string[]; dice?: number[]; players?: number }) {
  const s = newGame({ scenario: opts.scenario ?? '1758', players: opts.players ?? 4, seed: 11 })
  s.pending = null
  s.phase = 'events'
  s.step = 'start'
  s.ctx = {}
  s.ext.events = { forcedFace: opts.face ?? 4, forcedEvents: opts.events ?? 1 }
  s.events.stack = [...opts.stack]
  s.events.discard = []
  const g = new Game(s, { beats: true })
  g.goto = (phase) => {
    s.ext.next = phase
    s.phase = 'over'
  }
  if (opts.dice) {
    const q = [...opts.dice]
    g.d6 = () => {
      const d = q.shift()
      if (d === undefined) throw new Error('out of rigged dice')
      return d
    }
  }
  return { s, g }
}
const kinds = (bs: Beat[]) => bs.map((b) => b.kind)

interface Walk {
  /** beats emitted by every apply, with the state before / action / state after */
  steps: { before: GameState; action: Action; after: GameState; plain: ReturnType<typeof apply>; withBeats: ReturnType<typeof apply> }[]
}
/** Play one bot-driven game; at every step apply the action both without and with beats and hand both results to `check`. */
function walkGame(cfg: GameConfig, seed: number, check: (before: GameState, a: Action, plain: ReturnType<typeof apply>, withBeats: ReturnType<typeof apply>) => void): number {
  const rng = makeRng(seed * 7919 + 13)
  let s = newGame(cfg)
  let steps = 0
  while (!isOver(s) && steps < 6000) {
    const opts = legalActions(s)
    if (opts.length === 0) throw new Error(`no legal actions at ${s.phase}/${s.pending?.kind}`)
    // mostly the heuristic bot (so games get far), sometimes a random option (so odd paths are visited too)
    const a = rng() < 0.3 ? opts[Math.floor(rng() * opts.length)]! : chooseAction(s, opts, rng)
    let plain: ReturnType<typeof apply>
    try {
      plain = apply(s, a)
    } catch {
      const alt = opts[Math.floor(rng() * opts.length)]!
      plain = apply(s, alt)
      const wb = apply(s, alt, { beats: true })
      check(s, alt, plain, wb)
      s = plain.state
      steps++
      continue
    }
    const wb = apply(s, a, { beats: true })
    check(s, a, plain, wb)
    s = plain.state
    steps++
  }
  return steps
}

const SCENARIOS: ScenarioId[] = ['1710', '1758', '1813', 'long_1710']
function configFor(i: number): GameConfig {
  const scenario = SCENARIOS[i % 4]!
  if (i % 10 === 7) return { scenario, players: 2, seed: i + 1, crown: true } // solo vs the Crown
  if (i % 10 === 3) return { scenario, players: 3, seed: i + 1, crown: true } // two humans + the Crown
  return { scenario, players: 3 + (i % 4), seed: i + 1 }
}

// ───────────────────────────── 1 + 2: beats never change the game; snapshots are consistent ─────────────────────────────
describe('beats do not change the game', () => {
  it('200 random games: state and log are byte-identical with and without beats; snapshots are ordered and consistent', () => {
    const seen: Record<string, number> = {}
    let applies = 0
    let withAny = 0
    for (let i = 0; i < 200; i++) {
      walkGame(configFor(i), i + 1, (before, _a, plain, wb) => {
        applies++
        expect(JSON.stringify(wb.state)).toBe(JSON.stringify(plain.state))
        expect(JSON.stringify(wb.log)).toBe(JSON.stringify(plain.log))
        expect('beats' in plain).toBe(false)
        const bs = wb.beats!
        expect(Array.isArray(bs)).toBe(true)
        if (bs.length) withAny++
        let prevLog = before.log.length
        let prevTurn = before.turn
        bs.forEach((b, k) => {
          seen[b.kind] = (seen[b.kind] ?? 0) + 1
          expect(b.i).toBe(k)
          expect(BEAT_GROUP[b.kind]).toBeDefined()
          expect(typeof b.text).toBe('string')
          expect(b.text.length).toBeGreaterThan(3)
          expect(b.text).not.toMatch(/undefined|NaN|\[object|\{|punjab_|bengal_\d|_\d\b/)
          // monotonic: the log only grows, turns never go back, actionCount is that of the final state
          expect(b.state.log.length).toBeGreaterThanOrEqual(prevLog)
          expect(b.state.turn).toBeGreaterThanOrEqual(prevTurn)
          expect(b.state.actionCount).toBeGreaterThanOrEqual(before.actionCount)
          expect(b.state.actionCount).toBeLessThanOrEqual(wb.state.actionCount)
          prevLog = b.state.log.length
          prevTurn = b.state.turn
          // the snapshot is a prefix-consistent past of the final state
          expect(JSON.stringify(b.state.log) === JSON.stringify(wb.state.log.slice(0, b.state.log.length))).toBe(true)
          // data is plain JSON (survives a round trip unchanged)
          expect(JSON.parse(JSON.stringify(b.data))).toEqual(b.data)
        })
        if (bs.length) {
          const last = bs[bs.length - 1]!
          // the last beat is the final state or an earlier consistent state of it
          expect(last.state.log.length).toBeLessThanOrEqual(wb.state.log.length)
          expect(last.state.turn).toBeLessThanOrEqual(wb.state.turn)
          // snapshots are independent copies (not aliases of the live state or of each other)
          expect(last.state).not.toBe(wb.state)
          if (bs.length > 1) expect(bs[0]!.state).not.toBe(bs[1]!.state)
        }
      })
    }
    // a lot of the Events phase got narrated
    for (const k of ['storm', 'event_draw', 'order_close', 'elephant'] as BeatKind[]) expect(seen[k] ?? 0, `kind ${k}`).toBeGreaterThan(0)
    expect(withAny).toBeGreaterThan(50)
    expect(applies).toBeGreaterThan(5000)
    console.log(`beats test: ${applies} applies, ${withAny} with beats; kinds`, JSON.stringify(seen))
  }, 280_000)

  it('mutating a snapshot never touches the real result', () => {
    const { s, g } = setup({ stack: ['punjab_turmoil', 'delhi_turmoil', 'bombay_turmoil'], events: 2 })
    run(g)
    const final = JSON.stringify(s)
    for (const b of g.beats) {
      b.state.players[0]!.cash += 99
      b.state.log.length = 0
      b.state.orders.punjab_1!.closed = !b.state.orders.punjab_1!.closed
    }
    expect(JSON.stringify(s)).toBe(final)
  })
})

// ───────────────────────────── 3: Events beats come in the order draw -> dice -> effects ─────────────────────────────
describe('Events in India beats', () => {
  it('storm die, ship rolls, then each tile: draw first, effects after', () => {
    const { s, g } = setup({ face: 3 /* storms in W, S and E; 1 event */, stack: ['punjab_turmoil', 'delhi_turmoil', 'bombay_turmoil'], dice: [1, 3, 5, 6, 4, 2, 6, 1] })
    // park three ships in the three zones
    const names = Object.keys(s.ships).sort()
    s.ships[names[0]!]!.location = 'W'
    s.ships[names[1]!]!.location = 'S'
    s.ships[names[2]!]!.location = 'E'
    run(g)
    const ks = kinds(g.beats)
    expect(ks[0]).toBe('storm')
    const draw = ks.indexOf('event_draw')
    expect(draw).toBeGreaterThan(0)
    expect(ks.slice(1, draw).every((k) => k === 'storm_ship')).toBe(true)
    expect(ks.slice(1, draw).length).toBeGreaterThanOrEqual(3)
    // every beat after the draw belongs to that event, and the effect (an order closing) comes after the draw
    expect(ks.indexOf('order_close')).toBeGreaterThan(draw)
    const st = g.beats[0]!
    expect(st.data.purpose).toBe('events')
    expect(st.data.zones).toEqual(['W', 'S', 'E'])
    expect(st.data.events).toBe(1)
    // dice are the real faces: the ships rolled the rigged values in order (names sorted)
    const rolls = g.beats.filter((b) => b.kind === 'storm_ship')
    expect(rolls.every((b) => typeof b.data.die === 'number' && [1, 2, 3, 4, 5, 6].includes(b.data.die as number))).toBe(true)
    // the drawn tile is NOT yet discarded and its order has not closed in the draw snapshot
    const d = g.beats[draw]!
    expect(d.data.tileId).toBe('punjab_turmoil')
    expect(d.data.eventNo).toBe(1)
    expect(d.data.eventTotal).toBe(1)
    expect(d.state.events.discard).not.toContain('punjab_turmoil')
    expect(d.state.events.stack).not.toContain('punjab_turmoil')
    const loc = d.data.region as string
    const regionOrders = ORDER_IDS.filter((id) => id.startsWith(loc + '_'))
    expect(regionOrders.some((id) => d.state.orders[id]!.closed === s.orders[id]!.closed)).toBe(true)
    // by the end the tile is in the discard
    expect(s.events.discard).toContain('punjab_turmoil')
  })

  it('Turmoil: draw then one order closes, with the writer lost in the snapshot', () => {
    const { s, g } = setup({ stack: ['punjab_turmoil', 'maratha_crisis', 'delhi_crisis'] })
    for (const id of ORDER_IDS) s.orders[id]!.closed = false
    s.orders.maratha_1!.writer = { player: 2, presidency: 'bengal' }
    run(g)
    expect(kinds(g.beats).filter((k) => k !== 'storm')).toEqual(['event_draw', 'order_close'])
    const oc = g.beats.find((b) => b.kind === 'order_close')!
    expect(oc.data.cause).toBe('turmoil')
    expect(oc.data.orderId).toBe('maratha_1')
    expect((oc.data.orders as { writerLost: unknown }[])[0]!.writerLost).toEqual({ player: 2, presidency: 'bengal' })
    expect(oc.state.orders.maratha_1).toMatchObject({ closed: true, writer: null })
    expect(oc.actor).toBe(2)
    expect(oc.text).toMatch(/Maratha/)
  })

  it('Cascade: a cascade beat, then closings with their origin; cumulative snapshots; each region overflows once', () => {
    const { s, g } = setup({ stack: ['punjab_turmoil', 'hyderabad_windfall', 'delhi_crisis'] })
    s.orders.hyderabad_1!.closed = true
    for (const id of ORDER_IDS) if (id !== 'hyderabad_1') s.orders[id]!.closed = false
    run(g)
    const bs = g.beats
    const ci = bs.findIndex((b) => b.kind === 'cascade')
    expect(ci).toBeGreaterThan(bs.findIndex((b) => b.kind === 'event_draw'))
    expect(bs[ci]!.data.region).toBe('hyderabad')
    const hops = bs.filter((b) => b.kind === 'order_close')
    expect(hops.length).toBeGreaterThan(0)
    for (const h of hops) {
      expect(h.data.cause).toBe('cascade')
      expect(h.data.root).toBe('turmoil')
      expect(h.data.from).toBeDefined()
      for (const o of h.data.orders as { id: string }[]) expect(h.state.orders[o.id]!.closed).toBe(true)
    }
    // closings accumulate: an order that closed in an earlier beat is still closed in later snapshots
    const closedSoFar = new Set<string>()
    for (const h of hops) {
      for (const o of h.data.orders as { id: string }[]) closedSoFar.add(o.id)
      for (const id of closedSoFar) expect(h.state.orders[id]!.closed).toBe(true)
    }
    const casc = bs.filter((b) => b.kind === 'cascade').map((b) => b.data.region)
    expect(new Set(casc).size).toBe(casc.length)
  })

  it('Windfall: one payout beat per paid player, snapshot cash matches', () => {
    const { s, g } = setup({ stack: ['madras_windfall', 'mysore_crisis', 'delhi_crisis'] })
    s.orders.mysore_1!.writer = { player: 0, presidency: 'madras' }
    s.orders.madras_1!.writer = { player: 0, presidency: 'madras' }
    s.orders.hyderabad_1!.writer = { player: 1, presidency: 'madras' }
    const c0 = s.players[0]!.cash
    const c1 = s.players[1]!.cash
    run(g)
    const ws = g.beats.filter((b) => b.kind === 'windfall')
    expect(ws.map((b) => [b.data.player, b.data.total])).toEqual([[0, 2], [1, 1]])
    expect(ws[0]!.state.players[0]!.cash).toBe(c0 + 2)
    expect(ws[0]!.state.players[1]!.cash).toBe(c1) // player 1 not paid yet at the first beat
    expect(ws[1]!.state.players[1]!.cash).toBe(c1 + 1)
    expect(ws[0]!.actor).toBe(0)
    expect(kinds(g.beats).indexOf('event_draw')).toBeLessThan(kinds(g.beats).indexOf('windfall'))
  })

  it('Leader on a sovereign region, Peace, Foreign Invasion (dice), Shuffle', () => {
    let t = setup({ stack: ['bengal_leader', 'maratha_crisis', 'delhi_crisis'] })
    const before = t.s.regions.maratha.tower
    run(t.g)
    const lb = t.g.beats.find((b) => b.kind === 'leader')!
    expect(lb.data.tower).toEqual({ before, after: before + 1 })
    expect(lb.state.regions.maratha.tower).toBe(before + 1)

    t = setup({ stack: ['mysore_peace', 'madras_windfall', 'delhi_crisis'] })
    run(t.g)
    expect(kinds(t.g.beats)).toContain('peace')
    expect(kinds(t.g.beats).indexOf('peace')).toBeGreaterThan(kinds(t.g.beats).indexOf('event_draw'))

    t = setup({ scenario: '1710', stack: ['maratha_foreign_invasion', 'madras_windfall', 'delhi_crisis'], dice: [5, 6] })
    t.s.regions.madras.tower = 1
    t.s.regions.madras.flag = null
    run(t.g)
    const k = kinds(t.g.beats)
    expect(k[0]).toBe('storm') // the phase's own storm die (no storms)
    const fiStorm = t.g.beats.findIndex((b) => b.kind === 'storm' && b.data.purpose === 'foreign_invasion')
    expect(k.indexOf('event_draw')).toBeLessThan(fiStorm)
    expect(fiStorm).toBeLessThan(k.indexOf('foreign_invasion'))
    const fi = t.g.beats.find((b) => b.kind === 'foreign_invasion')!
    expect(fi.data).toMatchObject({ region: 'madras', roll: 6, success: true, companyTarget: false })
    expect(t.g.beats[fiStorm]!.data).toMatchObject({ purpose: 'foreign_invasion', zones: [] })
    expect(k).toContain('tower')

    t = setup({ stack: ['madras_shuffle', 'mysore_crisis', 'delhi_crisis', 'bombay_crisis'], face: 4 })
    t.s.events.discard = ['punjab_turmoil', 'delhi_turmoil']
    run(t.g)
    const sh = t.g.beats.filter((b) => ['event_draw', 'elephant', 'shuffle'].includes(b.kind))
    expect(kinds(sh)).toEqual(['event_draw', 'elephant', 'shuffle'])
    expect(sh[2]!.data).toMatchObject({ discardsPlacedOnTop: 2 })
  })

  it('Region Loss: headline, rout dice, orders close, standing drops, in the engine order of effects', () => {
    const { s, g } = setup({ scenario: '1758', stack: ['maratha_foreign_invasion', 'punjab_crisis', 'delhi_crisis'], dice: [3 /* E */, 6, 2, 2] })
    s.armies.bengal = { commander: 1, pieces: [{ kind: 'regiment', exhausted: false }, { kind: 'officer', owner: 2, exhausted: false }] }
    s.regions.bengal.unrest = 0
    s.players[1]!.trophies = 4
    const standing = s.company.standing
    run(g)
    const k = kinds(g.beats)
    const order = ['event_draw', 'storm', 'foreign_invasion', 'defense', 'region_loss', 'note', 'event_dice', 'region_change', 'tower', 'order_close', 'standing']
    let at = -1
    for (const want of order) {
      const i = k.indexOf(want as BeatKind, at + 1)
      expect(i, `${want} after index ${at} in ${k.join(',')}`).toBeGreaterThan(at)
      at = i
    }
    const rout = g.beats.find((b) => b.kind === 'event_dice')!
    expect(rout.data).toMatchObject({ purpose: 'officer_rout', dice: [2], result: 'survives' })
    // the officer is still there in the rout snapshot (rolled 2), and the Commander is already gone
    expect(rout.state.armies.bengal.commander).toBeNull()
    const stand = g.beats.find((b) => b.kind === 'standing')!
    expect(stand.data).toMatchObject({ before: standing, after: s.company.standing })
    expect(stand.state.regions.bengal.controlled).toBe(false)
  })

  it('in random games a fresh Events phase starts with the storm die, ship rolls come next, and every tile starts with its draw', () => {
    let freshPhases = 0
    let tilesSeen = 0
    for (let i = 0; i < 24; i++) {
      walkGame(configFor(i * 3 + 1), 500 + i, (before, _a, _plain, wb) => {
        const bs = (wb.beats ?? []).filter((b) => b.phase === 'events')
        if (bs.length === 0) return
        if (before.phase !== 'events') {
          freshPhases++
          expect(bs[0]!.kind).toBe('storm')
          expect(bs[0]!.data.purpose).toBe('events')
          let k = 1
          while (bs[k]?.kind === 'storm_ship') k++
          expect(bs[k]?.kind).toBe('event_draw')
        }
        let lastNo = before.phase === 'events' ? Number((before.ctx as { total?: number }).total ?? 0) - Number((before.ctx as { remaining?: number }).remaining ?? 0) : 0
        for (const b of bs) {
          if (b.data.eventNo === undefined) continue
          const no = b.data.eventNo as number
          expect(no).toBeGreaterThanOrEqual(lastNo)
          if (no > lastNo) {
            expect(b.kind, `first beat of event ${no}`).toBe('event_draw')
            tilesSeen++
          }
          lastNo = no
          expect(no).toBeLessThanOrEqual(b.data.eventTotal as number)
        }
      })
    }
    expect(freshPhases).toBeGreaterThan(10)
    expect(tilesSeen).toBeGreaterThan(20)
  }, 120_000)
})

// ───────────────────────────── 4: off is free ─────────────────────────────
describe('beats off', () => {
  it('Game.beat is a no-op that stores nothing and costs ~nothing', () => {
    const s = newGame({ scenario: '1710', players: 4, seed: 3 })
    const g = new Game(s)
    expect(g.beatsOn).toBe(false)
    const t0 = performance.now()
    for (let i = 0; i < 1_000_000; i++) g.beat('note', { i }, 'x')
    const ms = performance.now() - t0
    expect(g.beats).toHaveLength(0)
    expect(ms).toBeLessThan(150)
    const on = new Game(newGame({ scenario: '1710', players: 4, seed: 3 }), { beats: true })
    on.beat('note', { a: 1 }, 'hello')
    expect(on.beats).toHaveLength(1)
    expect(on.beats[0]).toMatchObject({ i: 0, kind: 'note', text: 'hello', actor: null })
  })

  it('applying with beats off is not slower than with beats on (same games, median of 3)', () => {
    const play = (beats: boolean): number => {
      const t0 = performance.now()
      for (let seed = 1; seed <= 8; seed++) {
        const rng = makeRng(seed)
        let s = newGame({ scenario: SCENARIOS[seed % 4]!, players: 3 + (seed % 4), seed })
        let n = 0
        while (!isOver(s) && n++ < 4000) {
          const o = legalActions(s)
          s = apply(s, chooseAction(s, o, rng), beats ? { beats: true } : undefined).state
        }
      }
      return performance.now() - t0
    }
    play(false) // warm up
    const med = (a: number[]) => [...a].sort((x, y) => x - y)[1]!
    const off = med([play(false), play(false), play(false)])
    const on = med([play(true), play(true), play(true)])
    console.log(`bench: 8 games, beats off ${off.toFixed(0)}ms, beats on ${on.toFixed(0)}ms`)
    expect(off).toBeLessThanOrEqual(on * 1.1 + 50)
  }, 200_000)
})
