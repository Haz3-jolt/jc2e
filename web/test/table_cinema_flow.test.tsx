// table_cinema_flow: the cinema without confirmations (Auto by default): which moves block, how fast the moments go, the event card's reading time, the countdown with Hold,
// Operation results that never take the table, and the Auto | Click-through | Off switch. Real beats from real rule-bot games; the countdown with fake timers.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderToString } from 'preact-render-to-string'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { chooseAction, makeRng } from '../../engine/src/bot.js'
import { apply, isOver, legalActions, newGame } from '../../engine/src/engine.js'
import type { Action, GameConfig, GameState } from '../../engine/src/types.js'
import { Cinema } from '../src/components/table/cinema/Cinema.js'
import { CinemaSetting } from '../src/components/table/cinema/CinemaSetting.js'
import { ambient, ambientPlan, clearAmbient } from '../src/components/table/cinema/ambient.js'
import { ambientTtl, baseDwell, beatDwell, cardReadMs, createCountdown, isAmbientApply, isBlockingBeat } from '../src/components/table/cinema/cinema_flow.js'
import {
  cinema, endCinema, groupOf, holdCinema, nextBeat, playChoiceOf, playerMounted, setCinemaMode, setCinemaPlay, skipAll, startCinema,
} from '../src/components/table/cinema/cinema_state.js'
import { tileCard } from '../src/components/table/cinema/narrate.js'
import { setManifest } from '../src/lib/assets.js'
import type { Beat } from '../src/lib/beats_types.js'
import { act, cinemaBusy, loadState, moveFeed, session } from '../src/session.js'

const mp = join(import.meta.dirname, '../assets/manifest.json')
if (existsSync(mp)) setManifest(JSON.parse(readFileSync(mp, 'utf8')))

interface Rec { before: GameState; beats: Beat[]; action: Action }
function record(seed: number, players = 4): { recs: Rec[]; config: GameConfig } {
  const config: GameConfig = { scenario: '1710', players, seed, names: ['Hastings', 'Benyon', 'Walsh', 'Larkins'].slice(0, players) }
  let st = newGame(config)
  const rng = makeRng(seed)
  const recs: Rec[] = []
  for (let i = 0; i < 2500 && !isOver(st); i++) {
    const a = chooseAction(st, legalActions(st), rng)
    const r = apply(st, a, { beats: true })
    if (r.beats?.length) recs.push({ before: st, beats: r.beats, action: a })
    st = r.state
  }
  return { recs, config }
}
let games: ReturnType<typeof record>[] = []
beforeAll(() => { games = [3, 21, 77].map((s) => record(s)) }, 120_000)
const allRecs = (): Rec[] => games.flatMap((g) => g.recs)
const allBeats = (): Beat[] => allRecs().flatMap((r) => r.beats)
const opsRec = (): Rec => allRecs().find((r) => isAmbientApply(r.beats) && r.beats.some((b) => groupOf(b) === 'operation'))!
const eventsRec = (): Rec => allRecs().find((r) => r.beats.some((b) => b.kind === 'event_draw'))!

afterEach(() => { vi.useRealTimers(); endCinema(); clearAmbient(); setCinemaPlay('auto'); setCinemaMode('full') })

describe('which moves block the table', () => {
  it('Events in India, Revenue lines, London attrition, Bonuses, Upkeep and Refresh block; Operation results do not', () => {
    const beats = allBeats()
    const kinds = new Set(beats.map((b) => b.kind))
    for (const k of ['event_draw', 'storm', 'order_close', 'elephant', 'expense', 'expectations', 'dividend', 'london_attrition_roll', 'bonus', 'upkeep', 'refresh'] as const) {
      const b = beats.find((x) => x.kind === k)
      if (b) expect(isBlockingBeat(b), k).toBe(true)
    }
    for (const k of ['trade_roll', 'trade_fill', 'payout', 'op_effect', 'deploy_roll', 'administer_roll', 'retire', 'prestige_pick'] as const) {
      const b = beats.find((x) => x.kind === k)
      if (b) expect(isBlockingBeat(b), k).toBe(false)
    }
    expect(kinds.has('trade_roll') || kinds.has('payout')).toBe(true)
  })
  it('a Chairman\'s debt (Operation phase) is a result, the Revenue phase\'s own money / standing lines block', () => {
    const debt = allBeats().find((b) => b.kind === 'debt' && b.phase !== 'revenue')
    if (debt) expect(isBlockingBeat(debt)).toBe(false)
    const line = allBeats().find((b) => ['money', 'standing', 'debt'].includes(b.kind) && b.phase === 'revenue')
    if (line) expect(isBlockingBeat(line)).toBe(true)
  })
  it('an apply blocks as soon as one beat of it does (the last trade that ends the phase starts Bonuses and Revenue)', () => {
    const mixed = allRecs().find((r) => r.beats.some((b) => groupOf(b) === 'operation') && r.beats.some((b) => groupOf(b) === 'bonuses' || b.kind === 'expense'))
    expect(mixed).toBeTruthy()
    expect(isAmbientApply(mixed!.beats)).toBe(false)
    for (const r of allRecs()) if (r.beats.some((b) => b.kind === 'event_draw')) expect(isAmbientApply(r.beats)).toBe(false)
    expect(allRecs().filter((r) => isAmbientApply(r.beats)).length).toBeGreaterThan(20)
  })
})

describe('cadence', () => {
  it('about 1.2 s a moment at Normal, about 0.5 s at Fast, faster speeds are never slower', () => {
    expect(baseDwell(1)).toBe(1200)
    expect(baseDwell(0.577)).toBeGreaterThan(400)
    expect(baseDwell(0.577)).toBeLessThan(650)
    let last = 0
    for (const s of [0.45, 0.6, 0.8, 1, 1.3, 1.8]) { const d = baseDwell(s); expect(d).toBeGreaterThanOrEqual(last); last = d }
    expect(baseDwell(0, false)).toBe(900) // never 0: a replay that has been asked for is still readable
    expect(baseDwell(1, true)).toBe(900) // reduced motion: no animation, a fixed beat
  })
  it('every real beat has a finite dwell; dice stay longer than bookkeeping; a long line gets reading time', () => {
    for (const b of allBeats()) { const d = beatDwell(b, 1); expect(Number.isFinite(d)).toBe(true); expect(d).toBeGreaterThanOrEqual(250); expect(d).toBeLessThanOrEqual(6000) }
    const roll = allBeats().find((b) => b.kind === 'london_attrition_roll' || b.kind === 'trade_roll')
    const money = allBeats().find((b) => b.kind === 'money' || b.kind === 'standing')
    if (roll && money) expect(beatDwell(roll, 1)).toBeGreaterThan(beatDwell(money, 1))
  })
  it('the event card is read at 4 words a second, never under 2.5 s, never over 7 s, for every tile', () => {
    const draws = allBeats().filter((b) => b.kind === 'event_draw')
    expect(draws.length).toBeGreaterThan(5)
    for (const d of draws) {
      const ms = cardReadMs(tileCard(d)!)
      expect(ms).toBeGreaterThanOrEqual(2500)
      expect(ms).toBeLessThanOrEqual(7000)
    }
    expect(cardReadMs({ title: 'Peace', region: null, what: 'one two', steps: [] })).toBe(2500)
    expect(cardReadMs({ title: 'x', region: null, what: Array(100).fill('w').join(' '), steps: [] })).toBe(7000)
    expect(cardReadMs({ title: 'x', region: null, what: Array(20).fill('w').join(' '), steps: [] })).toBe(5250) // 21 words
  })
  it('the extras of an Operation result stay about 1.5 moments', () => {
    expect(ambientTtl(1)).toBe(1800)
    expect(ambientTtl(0.3)).toBeGreaterThanOrEqual(900)
  })
})

describe('the countdown (Hold keeps the time left)', () => {
  it('fires once when the time is up; a new moment restarts it', () => {
    vi.useFakeTimers()
    const fire = vi.fn()
    const cd = createCountdown(fire)
    cd.sync('a', 1000, true)
    vi.advanceTimersByTime(999)
    expect(fire).not.toHaveBeenCalled()
    vi.advanceTimersByTime(2)
    expect(fire).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(5000)
    expect(fire).toHaveBeenCalledTimes(1)
    cd.sync('b', 500, true)
    vi.advanceTimersByTime(501)
    expect(fire).toHaveBeenCalledTimes(2)
  })
  it('Hold freezes it where it stands and Resume carries on with what was left', () => {
    vi.useFakeTimers()
    const fire = vi.fn()
    const cd = createCountdown(fire)
    cd.sync('a', 1000, true)
    vi.advanceTimersByTime(400)
    cd.sync('a', 1000, false) // Hold
    vi.advanceTimersByTime(60_000)
    expect(fire).not.toHaveBeenCalled()
    cd.sync('a', 1000, true) // Resume: 600 ms left
    vi.advanceTimersByTime(590)
    expect(fire).not.toHaveBeenCalled()
    vi.advanceTimersByTime(20)
    expect(fire).toHaveBeenCalledTimes(1)
  })
  it('moving to the next moment while held starts that one held', () => {
    vi.useFakeTimers()
    const fire = vi.fn()
    const cd = createCountdown(fire)
    cd.sync('a', 1000, false)
    cd.sync('b', 800, false)
    vi.advanceTimersByTime(10_000)
    expect(fire).not.toHaveBeenCalled()
    cd.sync('b', 800, true)
    vi.advanceTimersByTime(801)
    expect(fire).toHaveBeenCalledTimes(1)
  })
})

describe('Auto plays a whole replay by itself', () => {
  it('driving the countdown the way the player does walks every moment of an events apply and ends it', () => {
    vi.useFakeTimers()
    const r = eventsRec()
    setCinemaPlay('auto')
    expect(startCinema(r.beats, r.before)).toBe(true)
    let spent = 0
    // the player's loop: each moment's own dwell (the card: its reading time), then nextBeat
    const cd = createCountdown(nextBeat)
    let guard = 0
    while (cinema.get().active && guard++ < 500) {
      const c = cinema.get()
      const draw = c.beats.slice(0, c.idx + 1).reverse().find((b) => b.kind === 'event_draw')
      const dur = c.cardOpen && draw ? cardReadMs(tileCard(draw)!) : beatDwell(c.beats[c.idx]!, 1)
      cd.sync(`${c.seq}:${c.cardOpen ? 1 : 0}`, dur, true)
      vi.advanceTimersByTime(dur + 5)
      spent += dur
    }
    expect(cinema.get().active).toBe(false)
    expect(cinemaBusy()).toBe(false)
    expect(guard).toBeGreaterThan(r.beats.length / 2)
    expect(spent).toBeGreaterThan(2500)
  })
  it('Hold marks the replay held (and only while it plays); Skip all and the end clear it', () => {
    const r = eventsRec()
    holdCinema(true)
    expect(cinema.get().held).toBe(false) // nothing is playing
    startCinema(r.beats, r.before)
    holdCinema()
    expect(cinema.get().held).toBe(true)
    nextBeat() // Space still goes on by hand while held
    expect(cinema.get().held).toBe(true)
    holdCinema()
    expect(cinema.get().held).toBe(false)
    holdCinema(true)
    skipAll()
    expect(cinema.get().active).toBe(false)
    expect(cinema.get().held).toBe(false)
  })
})

describe('Operation results never block', () => {
  it('Auto: an Operation-only apply is not taken by the cinema (false), nothing is active, the extras are laid over the live board', () => {
    const r = opsRec()
    expect(startCinema(r.beats, r.before)).toBe(false)
    expect(cinema.get().active).toBe(false)
    expect(cinemaBusy()).toBe(false)
    const n = (): number => { const p = ambientPlan(ambient.get()); return p.rings.length + p.arrows.length + p.badges.length + p.drops.length }
    expect(n()).toBeGreaterThan(0)
    const p = ambientPlan(ambient.get())
    expect(p.coins).toEqual([]) // the table's own motion flies the coins and tumbles the dice (the move feed), they are not drawn twice
    expect(p.dice).toEqual([])
    clearAmbient()
    expect(n()).toBe(0)
  })
  it('consecutive moves merge into one animation: what is on screen keeps its identity, the new ones join it, badges on one spot stack', () => {
    const recs = allRecs().filter((r) => isAmbientApply(r.beats) && r.beats.some((b) => b.kind === 'trade_roll' || b.kind === 'trade_fill'))
    expect(recs.length).toBeGreaterThan(1)
    startCinema(recs[0]!.beats, recs[0]!.before)
    const ids0 = [...ambientPlan(ambient.get()).rings, ...ambientPlan(ambient.get()).badges].map((x) => x.id)
    startCinema(recs[1]!.beats, recs[1]!.before)
    const p1 = ambientPlan(ambient.get())
    const ids1 = [...p1.rings, ...p1.badges].map((x) => x.id)
    for (const id of ids0) expect(ids1).toContain(id)
    expect(new Set(ids1).size).toBe(ids1.length)
    const spots = p1.badges.map((b) => `${Math.round(b.at[0] / 90)}:${Math.round(b.at[1] / 34)}`)
    expect(new Set(spots).size).toBe(spots.length)
    for (const b of p1.badges) { expect(Number.isFinite(b.at[0])).toBe(true); expect(Number.isFinite(b.at[1])).toBe(true) }
  })
  it('the extras go away by themselves', () => {
    vi.useFakeTimers()
    const r = opsRec()
    startCinema(r.beats, r.before)
    expect(ambientPlan(ambient.get()).rings.length + ambientPlan(ambient.get()).badges.length + ambientPlan(ambient.get()).arrows.length).toBeGreaterThan(0)
    vi.advanceTimersByTime(ambientTtl(1) + 200)
    const p = ambientPlan(ambient.get())
    expect(p.rings.length + p.badges.length + p.arrows.length + p.drops.length).toBe(0)
  })
  it('an Operation move that ends the phase: Auto replays only the part that blocks, the results before it become extras', () => {
    const mixed = allRecs().find((r) => { const f = r.beats.findIndex(isBlockingBeat); return f > 0 && r.beats.slice(0, f).every((b) => !isBlockingBeat(b)) })!
    expect(mixed).toBeTruthy()
    const f = mixed.beats.findIndex(isBlockingBeat)
    expect(startCinema(mixed.beats, mixed.before)).toBe(true)
    const c = cinema.get()
    expect(c.active).toBe(true)
    expect(c.beats.length).toBe(mixed.beats.length - f)
    expect(isBlockingBeat(c.beats[0]!)).toBe(true)
    expect(c.before).toBe(mixed.beats[f - 1]!.state)
    endCinema()
    // click-through keeps all of it in the replay
    setCinemaPlay('click')
    expect(startCinema(mixed.beats, mixed.before)).toBe(true)
    expect(cinema.get().beats.length).toBe(mixed.beats.length)
  })
  it('Click-through keeps the old behaviour: the same apply blocks and is narrated by the cinema', () => {
    setCinemaPlay('click')
    const r = opsRec()
    expect(startCinema(r.beats, r.before)).toBe(true)
    expect(cinema.get().active).toBe(true)
    expect(cinemaBusy()).toBe(true)
  })
  it('through the session: an Operation move in Auto does not stop the runners, the move feed still gets it; an events move does stop them', () => {
    const hadDoc = 'document' in globalThis
    ;(globalThis as { document?: unknown }).document = {}
    playerMounted(1)
    try {
      setCinemaMode('full'); setCinemaPlay('auto')
      const g = games.find((x) => x.recs.some((r) => isAmbientApply(r.beats) && r.beats.some((b) => groupOf(b) === 'operation')))!
      const r = g.recs.find((x) => isAmbientApply(x.beats) && x.beats.some((b) => groupOf(b) === 'operation'))!
      loadState(r.before, g.config)
      const seq0 = moveFeed.get().seq
      expect(act(r.action)).toBe(true)
      expect(cinema.get().active).toBe(false)
      expect(cinemaBusy()).toBe(false)
      expect(moveFeed.get().seq).toBeGreaterThan(seq0) // the ticker, the camera, the agents' memory and the table's flights all still hear of it
      const e = eventsRec()
      const ge = games.find((x) => x.recs.includes(e))!
      loadState(e.before, ge.config)
      expect(act(e.action)).toBe(true)
      expect(cinema.get().active).toBe(true)
      expect(cinemaBusy()).toBe(true)
    } finally {
      endCinema()
      playerMounted(-1)
      if (!hadDoc) delete (globalThis as { document?: unknown }).document
    }
  })
})

describe('the Replay switch: Auto | Click-through | Off', () => {
  it('defaults to Auto; Click and Off are remembered choices; Off brings the detail back on the next choice', () => {
    expect(playChoiceOf(cinema.get())).toBe('auto')
    setCinemaMode('brief')
    setCinemaPlay('click')
    expect(playChoiceOf(cinema.get())).toBe('click')
    setCinemaPlay('off')
    expect(playChoiceOf(cinema.get())).toBe('off')
    expect(cinema.get().mode).toBe('off')
    setCinemaPlay('auto')
    expect(playChoiceOf(cinema.get())).toBe('auto')
    expect(cinema.get().mode).toBe('brief')
  })
  it('Off while playing ends it', () => {
    const r = eventsRec()
    startCinema(r.beats, r.before)
    setCinemaPlay('off')
    expect(cinema.get().active).toBe(false)
  })
  it('the menu rows render Auto, Click, Off and the detail', () => {
    const html = renderToString(<CinemaSetting />)
    for (const w of ['Replay', 'Auto', 'Click', 'Off', 'Detail', 'Full', 'Brief']) expect(html).toContain(w)
  })
  it('the bar in Auto: Hold, Skip, Skip all (Esc), Next with its progress ring, Auto | Click; no Play on', () => {
    const r = eventsRec()
    // a replay that starts on a moment (not the card)
    const noCard = { ...r, beats: r.beats.filter((b) => b.kind !== 'event_draw') }
    startCinema(noCard.beats, r.before)
    const html = renderToString(<Cinema />)
    expect(html).toContain('cin-hold')
    expect(html).toContain('Hold')
    expect(html).toContain('Esc')
    expect(html).toContain('cin-timer')
    expect(html).toContain('animation-duration')
    expect(html).not.toContain('Play on')
    expect(html).toContain('Click')
    cinema.set({ held: true })
    expect(renderToString(<Cinema />)).toContain('Resume')
    expect(renderToString(<Cinema />)).toContain('animation-play-state:paused')
  })
})
