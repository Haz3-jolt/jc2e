// table_motion: the pure parts of the table's motion (speed, hop paths, arcs, stable piece keys, dice faces, flights, camera keyframes) and that every layer still renders.
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { renderToString } from 'preact-render-to-string'
import { describe, expect, it } from 'vitest'
import type { GameState } from '../../engine/src/types.js'
import * as L from '../src/boardLayout.js'
import { Presence, Fade } from '../src/components/table/MotionKit.js'
import { At } from '../src/components/table/kit.js'
import { camDuration, camKeyframes, camTransform } from '../src/components/table/camera_tween.js'
import { ArmiesLayer } from '../src/components/table/layers/ArmiesLayer.js'
import { CourtLayer } from '../src/components/table/layers/CourtLayer.js'
import { PrizesLayer } from '../src/components/table/layers/PrizesLayer.js'
import { TracksLayer } from '../src/components/table/layers/TracksLayer.js'
import { SpectateLayer } from '../src/components/table/layers/SpectateLayer.js'
import { DUR, arcPoints, assignKeys, bezier, easeOut, flightCoins, hopPath, ms, setReduced, setSpeed, speedForDelay, tumbleFaces, effectiveSpeed, landingDelay, reserveLanding } from '../src/components/table/motion.js'
import { planMotion, balanceSpot, treasurySpot } from '../src/components/table/motion_plan.js'
import { setManifest } from '../src/lib/assets.js'
import { loadState } from '../src/session.js'

const mp = join(import.meta.dirname, '../assets/manifest.json')
if (existsSync(mp)) setManifest(JSON.parse(readFileSync(mp, 'utf8')))
const dir = join(import.meta.dirname, '../fixtures')
const load = (f: string) => JSON.parse(readFileSync(join(dir, f), 'utf8')) as { state: GameState; config: never }
const files = readdirSync(dir).filter((f) => f.endsWith('-1.json')).slice(0, 30)

describe('speed', () => {
  it('maps the bot pace to a multiplier: Instant is 0, Normal is 1, Slow is slower, Fast is faster', () => {
    expect(speedForDelay(0)).toBe(0)
    expect(speedForDelay(450)).toBe(1)
    expect(speedForDelay(1100)).toBeGreaterThan(1.3)
    expect(speedForDelay(150)).toBeLessThan(0.7)
    expect(speedForDelay(150)).toBeGreaterThan(0.4)
  })
  it('instant and prefers-reduced-motion turn every duration to 0', () => {
    setSpeed(1); setReduced(false)
    expect(ms(DUR.md)).toBe(DUR.md)
    setSpeed(0)
    expect(ms(DUR.md)).toBe(0)
    setSpeed(1); setReduced(true)
    expect(effectiveSpeed()).toBe(0)
    expect(ms(DUR.lg)).toBe(0)
    setReduced(false); setSpeed(1)
  })
  it('a landing pad delays a piece that appears where a flight lands', () => {
    reserveLanding([100, 100], 30, Date.now() + 500)
    expect(landingDelay([110, 95])).toBeGreaterThan(300)
    expect(landingDelay([400, 400])).toBe(0)
  })
})

describe('hop paths', () => {
  const track = L.balance
  it('lists the spaces between, not the ends, in the direction of travel', () => {
    expect(hopPath(track, 3, 6)).toEqual([track[4], track[5]])
    expect(hopPath(track, 6, 3)).toEqual([track[5], track[4]])
    expect(hopPath(track, 3, 4)).toEqual([])
    expect(hopPath(track, 5, 5)).toEqual([])
  })
  it('thins a long run to at most max waypoints that all lie on the track between the ends', () => {
    const p = hopPath(track, 0, 40, 8)
    expect(p.length).toBe(8)
    for (const q of p) expect(track.includes(q)).toBe(true)
    const xs = p.map((q) => q[0])
    expect([...xs].sort((a, b) => a - b)).toEqual(xs) // still ordered along the way
  })
  it('works on the votes record (negative spaces)', () => {
    const v = L.votes as unknown as readonly L.Pt[]
    expect(hopPath(v, -2, 2).length).toBe(3)
  })
})

describe('arcs, easing, dice, coins', () => {
  it('an arc starts and ends on its points and rises in between', () => {
    const a: L.Pt = [100, 500]; const b: L.Pt = [400, 520]
    const pts = arcPoints(a, b, 80, 7)
    expect(pts[0]).toEqual(a)
    expect(pts[6]![0]).toBeCloseTo(400)
    expect(pts[6]![1]).toBeCloseTo(520)
    expect(Math.min(...pts.map((p) => p[1]))).toBeLessThan(480)
  })
  it('the bezier easing is monotone from 0 to 1', () => {
    const e = bezier(0.3, 0.7, 0.2, 1)
    expect(e(0)).toBe(0); expect(e(1)).toBe(1)
    let last = 0
    for (let i = 1; i <= 20; i++) { const y = e(i / 20); expect(y).toBeGreaterThanOrEqual(last - 1e-9); last = y }
    expect(easeOut(0.5)).toBeGreaterThan(0.5)
  })
  it('a die tumble is deterministic, always lands on the real result and never repeats a face twice in a row', () => {
    for (let final = 1; final <= 6; final++) {
      const a = tumbleFaces(final, 9, 7)
      expect(a).toEqual(tumbleFaces(final, 9, 7))
      expect(a.length).toBe(9)
      expect(a[a.length - 1]).toBe(final)
      for (let i = 1; i < a.length; i++) expect(a[i]).not.toBe(a[i - 1])
    }
  })
  it('a flight carries at most 5 real coins, largest first, worth the amount when it fits', () => {
    expect(flightCoins(0)).toEqual([])
    expect(flightCoins(3)).toEqual([2, 1])
    expect(flightCoins(17)).toEqual([10, 5, 2])
    expect(flightCoins(87).length).toBe(5)
    expect(flightCoins(1)).toEqual([1])
  })
})

describe('stable piece keys', () => {
  type P = { owner: number; slot: string }
  const keys = (prev: ReturnType<typeof assignKeys>, items: P[]) => { let n = 0; return assignKeys(prev, items, (p) => `o${p.owner}`, (p) => p.slot, (g) => `${g}#${++n + 100}`) }
  it('a piece that stays in its slot keeps its key; one that changes slot keeps the key of its group (it glides); the rest are new', () => {
    const k1 = keys([], [{ owner: 0, slot: 'a' }, { owner: 0, slot: 'b' }, { owner: 1, slot: 'c' }])
    expect(new Set(k1.map((e) => e.key)).size).toBe(3)
    // owner 0's piece in slot a moves to slot d; b stays; owner 1's stays; a new piece of owner 2 appears
    const k2 = keys(k1, [{ owner: 0, slot: 'd' }, { owner: 0, slot: 'b' }, { owner: 1, slot: 'c' }, { owner: 2, slot: 'e' }])
    expect(k2[1]!.key).toBe(k1[1]!.key)
    expect(k2[2]!.key).toBe(k1[2]!.key)
    expect(k2[0]!.key).toBe(k1[0]!.key)
    expect(k1.map((e) => e.key)).not.toContain(k2[3]!.key)
  })
  it('a piece of another owner never takes over a key, and removed pieces free their key', () => {
    const k1 = keys([], [{ owner: 0, slot: 'a' }, { owner: 1, slot: 'b' }])
    const k2 = keys(k1, [{ owner: 1, slot: 'a' }])
    expect(k2[0]!.key).toBe(k1[1]!.key)
    expect(k2[0]!.key).not.toBe(k1[0]!.key)
  })
  it('two pieces that share a slot get two different keys', () => {
    const k = keys([], [{ owner: 0, slot: 'a' }, { owner: 0, slot: 'a' }])
    expect(k[0]!.key).not.toBe(k[1]!.key)
    const k2 = keys(k, [{ owner: 0, slot: 'a' }, { owner: 0, slot: 'a' }])
    expect(k2.map((e) => e.key).sort()).toEqual(k.map((e) => e.key).sort())
  })
})

describe('what flies and tumbles after a move', () => {
  const base = load(files[0]!).state
  const mk = (patch: (s: GameState) => void, log: { text: string; data?: Record<string, unknown> }[] = []) => {
    const before = structuredClone(base)
    const after = structuredClone(base)
    patch(after)
    return { id: 1, before, after, log: log.map((l) => ({ turn: 1, phase: 'operation' as const, ...l })) }
  }
  const view: L.Pt = [1000, 500]
  it('an allocation: coins fly from the Balance pawn to the treasury they pay into', () => {
    const ev = mk((s) => { s.company.balance = base.company.balance - 5; s.offices.president_madras.treasury += 5 })
    const plan = planMotion(ev, null, view)
    expect(plan.coins.length).toBeGreaterThanOrEqual(1)
    expect(plan.coins.length).toBeLessThanOrEqual(5)
    const from = balanceSpot(ev.before)
    const to = treasurySpot('president_madras')!
    for (const c of plan.coins) { expect(c.from).toEqual(from); expect(c.to).toEqual(to) }
    expect(plan.coins.reduce((n, c) => n + c.value, 0)).toBe(5)
    expect(new Set(plan.coins.map((c) => c.id)).size).toBe(plan.coins.length)
  })
  it('an expense: coins leave a treasury towards the place of the move', () => {
    const ev = mk((s) => { s.offices.president_bengal.treasury = Math.max(0, base.offices.president_bengal.treasury) ; s.offices.president_bengal.treasury -= 0 })
    ev.before.offices.president_bengal.treasury = 6
    ev.after.offices.president_bengal.treasury = 3
    const plan = planMotion(ev, [1700, 300], view)
    expect(plan.coins.length).toBeGreaterThan(0)
    expect(plan.coins.every((c) => c.to[0] === 1700 && c.to[1] === 300)).toBe(true)
    // no place known: the coins fade away upwards instead
    const lone = planMotion(ev, null, view)
    expect(lone.coins.every((c) => c.vanish)).toBe(true)
  })
  it('a roll the engine logged becomes a die tumble with the real faces; no roll, no dice', () => {
    const ev = mk(() => {}, [{ text: 'Check with 3 dice: [2,5,1] → success', data: { rolls: [2, 5, 1], result: 'success' } }])
    const plan = planMotion(ev, [1500, 400], view)
    expect(plan.dice.length).toBe(1)
    expect(plan.dice[0]!.faces).toEqual([2, 5, 1])
    expect(plan.dice[0]!.at).toEqual([1500, 400])
    expect(planMotion(mk(() => {}, [{ text: 'Something happens' }]), null, view).dice.length).toBe(0)
  })
  it('the storm die in the log tumbles as the storm die', () => {
    const ev = mk(() => {}, [{ text: 'Storm die: storms in W, S; 1 event in India' }])
    const d = planMotion(ev, null, view).dice
    expect(d.length).toBe(1)
    expect(d[0]!.kind).toBe('storm')
    const none = planMotion(mk(() => {}, [{ text: 'Storm die: no storms; 2 events in India' }]), null, view).dice[0]!
    expect(none.storm).toBe('blank')
  })
  it('a move that changes no money flies no coins', () => {
    expect(planMotion(mk(() => {}), null, view).coins.length).toBe(0)
  })
})

describe('camera tween', () => {
  const a = { cx: 1176, cy: 595, zoom: 1, vw: 1500, vh: 760 }
  const b = { cx: 600, cy: 300, zoom: 3, vw: 1500, vh: 760 }
  it('starts on the old camera, ends on the new one, and every frame is a valid transform', () => {
    const kf = camKeyframes(a, b)
    expect(kf[0]!.transform).toBe(camTransform(a))
    expect(kf[kf.length - 1]!.transform).toBe(camTransform(b))
    expect(kf.length).toBeGreaterThan(8)
    for (const k of kf) expect(k.transform).toMatch(/^translate\(-?[\d.e+-]+px, -?[\d.e+-]+px\) scale\([\d.e+-]+\)$/)
    // offsets run 0..1 in order
    expect(kf.map((k) => k.offset)).toEqual([...kf.map((k) => k.offset)].sort((x, y) => x - y))
  })
  it('a far, big move takes longer than a nudge but stays inside 300-760 ms', () => {
    const far = camDuration(a, b)
    const near = camDuration(a, { ...a, cx: a.cx + 20 })
    expect(far).toBeGreaterThan(near)
    expect(near).toBeGreaterThanOrEqual(300)
    expect(far).toBeLessThanOrEqual(760)
  })
  it('a zoom keeps its target on the screen centre all the way (the path is in centre / log-zoom space)', () => {
    const kf = camKeyframes({ ...a, cx: 800, cy: 400 }, { ...a, cx: 800, cy: 400, zoom: 4 })
    for (const k of kf) {
      const m = /translate\(([-\d.e+]+)px, ([-\d.e+]+)px\) scale\(([\d.e+-]+)\)/.exec(k.transform)!
      const sc = Number(m[3]); const tx = Number(m[1]); const ty = Number(m[2])
      expect((a.vw / 2 - tx) / sc).toBeCloseTo(800, 3)
      expect((a.vh / 2 - ty) / sc).toBeCloseTo(400, 3)
    }
  })
})

describe('layers render with the motion hooks', () => {
  it('Presence renders its children, At and Fade render in the page', () => {
    const html = renderToString(<Presence><At key="a" p={[10, 20]}>x</At><At key="b" p={[30, 40]}>y</At></Presence>)
    expect(html).toContain('left:10px')
    expect(html).toContain('left:30px')
    expect(renderToString(<Fade key="z">hi</Fade>)).toContain('hi')
  })
  it('every fixture renders the animated layers without undefined / NaN', () => {
    for (const f of files) {
      const { state, config } = load(f)
      loadState(state, config)
      const html = renderToString(<><TracksLayer /><ArmiesLayer /><PrizesLayer /><CourtLayer /><SpectateLayer /></>)
      expect(html).not.toMatch(/undefined|NaN|\[object/)
    }
  })
})
