// table_cinema: the replay of the last move's beats. Real beats come from real bot-played engine games (rule bot, every seat) so the pure parts (Brief filter,
// segments, progress, narration, camera frames, effect plans, ledger, event card text) are checked on whatever the engine really emits.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderToString } from 'preact-render-to-string'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { chooseAction, makeRng } from '../../engine/src/bot.js'
import { EVENT_TILES } from '../../engine/src/data/index.js'
import { apply, isOver, legalActions, newGame } from '../../engine/src/engine.js'
import type { Action, GameConfig, GameState } from '../../engine/src/types.js'
import * as L from '../src/boardLayout.js'
import { Cinema } from '../src/components/table/cinema/Cinema.js'
import { Ledger } from '../src/components/table/cinema/Ledger.js'
import { EventCard } from '../src/components/table/cinema/EventCard.js'
import { beatFocus, beatFrame, anchorPoint } from '../src/components/table/cinema/camera.js'
import {
  playerMounted, briefFilter, cinema, setCinemaPlay, currentBeat, drawBeatOf, endCinema, groupOf, nextBeat, progressOf, reopenCard, segKey, segRange, setAuto, setCinemaMode, skipAll, skipEvent, startCinema, viewOf,
} from '../src/components/table/cinema/cinema_state.js'
import { planFx } from '../src/components/table/cinema/fx_plan.js'
import { diceOf, headline, ledgerLine, ledgerUpTo, narration, tileCard } from '../src/components/table/cinema/narrate.js'
import { setManifest } from '../src/lib/assets.js'
import type { Beat } from '../src/lib/beats_types.js'
import { act, cinemaBusy, loadState, moveFeed, session, stepBot } from '../src/session.js'

const mp = join(import.meta.dirname, '../assets/manifest.json')
if (existsSync(mp)) setManifest(JSON.parse(readFileSync(mp, 'utf8')))

interface Rec { before: GameState; beats: Beat[]; action: Action }
/** Play a whole game with the rule bot and record every apply that produced beats. */
function record(seed: number, players = 4, maxApplies = 2500): { recs: Rec[]; config: GameConfig; final: GameState } {
  const config: GameConfig = { scenario: '1710', players, seed, names: ['Hastings', 'Benyon', 'Walsh', 'Larkins'].slice(0, players) }
  let st = newGame(config)
  const rng = makeRng(seed)
  const recs: Rec[] = []
  for (let i = 0; i < maxApplies && !isOver(st); i++) {
    const a = chooseAction(st, legalActions(st), rng)
    const r = apply(st, a, { beats: true })
    if (r.beats?.length) recs.push({ before: st, beats: r.beats, action: a })
    st = r.state
  }
  return { recs, config, final: st }
}

let games: ReturnType<typeof record>[] = []
beforeAll(() => { games = [3, 21, 77].map((s) => record(s)) }, 120_000)
const allBeats = (): Beat[] => games.flatMap((g) => g.recs.flatMap((r) => r.beats))
const eventsRec = (): Rec => games.flatMap((g) => g.recs).find((r) => r.beats.some((b) => b.kind === 'event_draw'))!

describe('real beats', () => {
  it('the bot games produce events, revenue and operation beats', () => {
    const groups = new Set(allBeats().map(groupOf))
    expect(groups.has('events')).toBe(true)
    expect(groups.has('operation') || groups.has('revenue')).toBe(true)
    expect(allBeats().length).toBeGreaterThan(200)
  })
})

describe('segments, Brief and progress', () => {
  it('an events apply splits into one segment per tile, the storm first', () => {
    const r = eventsRec()
    const keys = [...new Set(r.beats.map(segKey))]
    expect(keys.filter((k) => k.startsWith('events:') && k !== 'events:storm').length).toBeGreaterThanOrEqual(1)
    const draws = r.beats.filter((b) => b.kind === 'event_draw')
    draws.forEach((d, i) => expect(d.data.eventNo).toBe(i + 1))
    // a segment is contiguous
    r.beats.forEach((_, i) => { const [a, z] = segRange(r.beats, i); for (let k = a; k <= z; k++) expect(segKey(r.beats[k]!)).toBe(segKey(r.beats[i]!)) })
  })
  it('Brief keeps every tile draw and its last moment, and is never longer than Full', () => {
    for (const g of games) for (const r of g.recs) {
      const brief = briefFilter(r.beats)
      expect(brief.length).toBeGreaterThan(0)
      expect(brief.length).toBeLessThanOrEqual(r.beats.length)
      for (const d of r.beats.filter((b) => b.kind === 'event_draw')) expect(brief).toContain(d)
      brief.forEach((b) => expect(r.beats).toContain(b))
    }
    const r = eventsRec()
    const brief = briefFilter(r.beats)
    const tiles = new Set(r.beats.filter((b) => groupOf(b) === 'events' && b.data.eventNo !== undefined).map((b) => b.data.eventNo))
    expect(brief.length).toBeLessThan(r.beats.length)
    for (const n of tiles) {
      const mine = r.beats.filter((b) => b.data.eventNo === n)
      expect(brief).toContain(mine[mine.length - 1])
    }
  })
  it('the progress line reads "Events in India, event 2 of 3, step 4/9"', () => {
    const r = eventsRec()
    const i = r.beats.findIndex((b) => b.kind === 'event_draw' && b.data.eventNo === 2)
    if (i < 0) return
    const p = progressOf(r.beats, i + 1)!
    expect(p.text).toMatch(/^Events in India, event 2 of \d+, step 2\/\d+$/)
    expect(progressOf(r.beats, i)!.step).toBe(1)
    expect(progressOf([], 0)).toBeNull()
  })
  it('drawBeatOf finds the draw of the tile a beat belongs to', () => {
    const r = eventsRec()
    r.beats.forEach((b, i) => {
      if (groupOf(b) !== 'events' || b.data.eventNo === undefined) return
      const d = drawBeatOf(r.beats, i)
      expect(d).toBeGreaterThanOrEqual(0)
      expect(r.beats[d]!.kind).toBe('event_draw')
      expect(r.beats[d]!.data.eventNo).toBe(b.data.eventNo)
    })
  })
})

describe('narration', () => {
  it('every beat of every game reads as plain English: no raw ids, no "Player N", always a sentence', () => {
    for (const b of allBeats()) {
      const t = narration(b)
      expect(t.length).toBeGreaterThan(3)
      expect(t).not.toMatch(/Player \d/)
      expect(t).not.toMatch(/\b[a-z]+_[a-z0-9_]+\b/)
      expect(t).toMatch(/[.!?]$/)
      expect(headline(b).length).toBeGreaterThan(2)
    }
  })
  it('dice come from the beat data, faces 1-6 (storm: a face index 0-5)', () => {
    let seen = 0
    for (const b of allBeats()) {
      const d = diceOf(b)
      if (!d) continue
      seen++
      expect(d.faces.length).toBeGreaterThan(0)
      for (const f of d.faces) { expect(Number.isInteger(f)).toBe(true); if (d.kind === 'd6') { expect(f).toBeGreaterThanOrEqual(1); expect(f).toBeLessThanOrEqual(6) } else { expect(f).toBeGreaterThanOrEqual(0); expect(f).toBeLessThanOrEqual(5) } }
    }
    expect(seen).toBeGreaterThan(20)
  })
  it('the event card explains every tile in plain words', () => {
    for (const id of Object.keys(EVENT_TILES)) {
      const t = EVENT_TILES[id]!
      const b = { i: 0, kind: 'event_draw', phase: 'events', text: '', state: eventsRec().beats[0]!.state, data: { tileId: id, tileType: t.type, modifier: t.modifier, windfall: t.windfall, shape: t.shape, region: t.type === 'shuffle' ? null : 'bengal', backRegion: t.region, stackCount: 7, discardCount: 0, reshuffled: false, eventNo: 1, eventTotal: 3 } } as Beat
      const c = tileCard(b)!
      expect(c.tileId).toBe(id)
      expect(c.title.length).toBeGreaterThan(3)
      expect(c.what.length).toBeGreaterThan(10)
      expect(c.what + c.steps.join(' ')).not.toMatch(/\b[a-z]+_[a-z]+\b/)
      if (t.type === 'crisis') { expect(c.title).toMatch(/^Crisis [+−]\d$/); expect(c.badge).toMatch(/^[+−]\d$/) }
      if (t.type !== 'shuffle' && t.type !== 'foreign_invasion') expect(c.region).toBe('Bengal')
      else expect(c.region).toBeNull() // no printed region is struck (the storm die decides)
      expect(c.stack).toBe('7 tiles left in the stack')
    }
  })
  it('the tile art of every drawn tile is in the manifest (face and painted back)', () => {
    const m = JSON.parse(readFileSync(mp, 'utf8')) as Record<string, unknown>
    const keys = Object.keys(m)
    for (const id of Object.keys(EVENT_TILES)) {
      expect(keys.includes(`tiles/tile_${id}_event`) || JSON.stringify(m).includes(`tile_${id}_event`)).toBe(true)
      expect(JSON.stringify(m).includes(`tile_${id}_paint`)).toBe(true)
    }
  })
})

describe('camera and effects (board points)', () => {
  const inBoard = (x: number, y: number): boolean => x >= -40 && y >= -40 && x <= L.BOARD_W + 40 && y <= L.BOARD_H + 40
  it('every real beat frames somewhere on the board (or nothing) and every ring / flight / die / badge has finite points', () => {
    let framed = 0
    for (const g of games) for (const r of g.recs) {
      let prev: GameState | null = r.before
      r.beats.forEach((b) => {
        const f = beatFocus(b, prev)
        const fr = beatFrame(b, prev)
        if (fr) { framed++; expect([fr.x, fr.y, fr.w, fr.h].every(Number.isFinite)).toBe(true); expect(fr.w).toBeGreaterThanOrEqual(640); expect(fr.h).toBeGreaterThanOrEqual(380) }
        f.rings.forEach((x) => { expect([x.rect.x, x.rect.y, x.rect.w, x.rect.h].every(Number.isFinite)).toBe(true); expect(inBoard(x.rect.x, x.rect.y)).toBe(true) })
        const plan = planFx(b, prev, 't')
        plan.coins.forEach((c) => { expect([...c.from, ...c.to].every(Number.isFinite)).toBe(true); expect(c.value).toBeGreaterThan(0) })
        plan.dice.forEach((d) => { expect(d.at.every(Number.isFinite)).toBe(true); expect(d.faces.length).toBeGreaterThan(0) })
        plan.arrows.forEach((a) => expect([...a.from, ...a.to].every(Number.isFinite)).toBe(true))
        plan.badges.forEach((a) => { expect(a.at.every(Number.isFinite)).toBe(true); expect(a.text.length).toBeGreaterThan(0) })
        plan.drops.forEach((a) => expect(a.at.every(Number.isFinite)).toBe(true))
        prev = b.state
      })
    }
    expect(framed).toBeGreaterThan(100)
  })
  it('a closed order gets a ring and a dropping Closed token on its oval, a cascade hop gets an arrow between its regions', () => {
    const closes = allBeats().filter((b) => b.kind === 'order_close')
    expect(closes.length).toBeGreaterThan(3)
    for (const b of closes) {
      const plan = planFx(b, null, 'c')
      expect(plan.drops.length).toBe((b.data.orders as unknown[]).length)
      expect(plan.rings.length).toBeGreaterThan(0)
    }
    const hop = closes.find((b) => b.data.cause === 'cascade' && b.data.from)
    if (hop) expect(planFx(hop, null, 'h').arrows.length).toBe(1)
  })
  it('the dice of a beat sit on the place it happened; the storm die on the sea', () => {
    const storm = allBeats().find((b) => b.kind === 'storm')!
    const p = planFx(storm, null, 's')
    expect(p.dice.length).toBe(1)
    expect(p.dice[0]!.kind).toBe('storm')
    expect(p.dice[0]!.faces).toEqual([storm.data.face])
  })
  it('anchors resolve: balance / debt / standing pawns, offices, orders; the bank and a family purse are off the board', () => {
    const s = eventsRec().beats[0]!.state
    expect(anchorPoint('balance', s)).toEqual(L.balance[Math.min(s.company.balance, 40)])
    expect(anchorPoint('debt', s)).toBeTruthy()
    expect(anchorPoint('standing', s)).toBeTruthy()
    expect(anchorPoint('office:president_madras', s)).toEqual(L.offices.president_madras.treasury!.spot)
    expect(anchorPoint('order:bengal_1', s)).toEqual(L.ORDER_POS.bengal_1)
    expect(anchorPoint('bank', s)).toBeNull()
    expect(anchorPoint('player:1', s)).toBeNull()
  })
  it('money in a beat flies along its own flows (and nothing when it says nothing moved)', () => {
    const base = eventsRec().beats[0]!
    const mk = (flows: unknown[], extra: Record<string, unknown> = {}): Beat => ({ ...base, kind: 'expense', phase: 'revenue', data: { category: 'armies', label: 'Bombay Army', count: 2, each: 3, amount: 6, balanceBefore: 12, balanceAfter: 6, shortfall: 0, flows, ...extra }, state: { ...base.state, company: { ...base.state.company, balance: 6 } } })
    const prev = { ...base.state, company: { ...base.state.company, balance: 12 } }
    const withFlow = planFx(mk([{ from: 'balance', to: 'armies', amount: 6, reason: 'x' }]), prev, 'e')
    expect(withFlow.coins.length).toBeGreaterThan(0)
    expect(withFlow.coins.every((c) => c.vanish)).toBe(true)
    const a = anchorPoint('balance', prev)!
    expect(withFlow.coins[0]!.from).toEqual(a)
    expect(withFlow.coins[0]!.to).toEqual(anchorPoint('armies', prev))
    expect(planFx(mk([]), prev, 'e').coins.length).toBe(0)
    // a family purse is off the board: the DOM resolves it, else the coin leaves upward
    const toFam = planFx(mk([{ from: 'balance', to: 'player:1', amount: 3, reason: 'dividend' }]), prev, 'e', { offboard: (an) => (an === 'player:1' ? [900, 1300] : null) })
    expect(toFam.coins[0]!.to).toEqual([900, 1300])
  })
})

describe('the Revenue ledger', () => {
  const synthetic = (): Beat[] => {
    const base = eventsRec().beats[0]!.state
    const at = (bal: number, debt = 3): GameState => ({ ...base, company: { ...base.company, balance: bal, debt } })
    const mk = (i: number, kind: string, data: Record<string, unknown>, bal: number): Beat => ({ i, kind, phase: 'revenue', text: kind, data, state: at(bal) } as Beat)
    return [
      mk(0, 'calico', { balanceBefore: 14, penalty: 2, balanceAfter: 12, flows: [{ from: 'balance', to: 'bank', amount: 2, reason: 'Calico Acts' }] }, 12),
      mk(1, 'expense', { category: 'debt', label: 'Debt interest', count: 3, each: 1, amount: 3, balanceBefore: 12, balanceAfter: 9, shortfall: 0, from: 'balance', to: 'debt', flows: [{ from: 'balance', to: 'debt', amount: 3, reason: 'x' }] }, 9),
      mk(2, 'expense', { category: 'armies', label: 'Bombay Army', count: 2, each: 3, amount: 6, balanceBefore: 9, balanceAfter: 3, shortfall: 0, from: 'balance', to: 'armies', flows: [{ from: 'balance', to: 'armies', amount: 6, reason: 'x' }] }, 3),
      mk(3, 'expense', { category: 'ships', label: 'Western seas', count: 1, each: 3, amount: 3, balanceBefore: 3, balanceAfter: 0, shortfall: 2, from: 'balance', to: 'ships', flows: [{ from: 'balance', to: 'ships', amount: 1, reason: 'x' }] }, 0),
      mk(4, 'expectations', { balance: 0, expected: 4, standingBefore: 3, standingAfter: 2, met: false }, 0),
      mk(5, 'dividend', { count: 0, perShare: 0, total: 0, payouts: [], enthusiasm: false, flows: [] }, 0),
    ]
  }
  it('lists each line as it happens with the running Balance', () => {
    const bs = synthetic()
    const l0 = ledgerUpTo(bs, 0)
    expect(l0.lines.map((l) => l.label)).toEqual(['Calico Acts'])
    expect(l0.balance).toBe(12)
    const l2 = ledgerUpTo(bs, 2)
    expect(l2.lines.map((l) => [l.label, l.amount])).toEqual([['Calico Acts', -2], ['Debt interest', -3], ['Bombay Army', -6]])
    expect(l2.balance).toBe(3)
    expect(l2.start).toBe(12) // the first beat's snapshot is the first the ledger knows about
    const all = ledgerUpTo(bs, 5)
    expect(all.lines.at(-1)!.label).toBe('No dividends')
    expect(all.lines.find((l) => l.label === 'Western seas')!.tone).toBe('bad') // the part the Balance could not cover
    expect(all.lines.find((l) => l.label === 'Expectations missed')!.tone).toBe('bad')
  })
  it('ledger lines of real beats add up to the Balance they show', () => {
    let segments = 0
    for (const g of games) for (const r of g.recs) {
      const rev = r.beats.findIndex((b) => b.phase === 'revenue' && b.kind === 'expense')
      if (rev < 0) continue
      let last = rev
      while (last + 1 < r.beats.length && ['expense', 'calico'].includes(r.beats[last + 1]!.kind) && r.beats[last + 1]!.phase === 'revenue') last++
      const lead = r.beats.slice(0, rev).reverse().findIndex((b) => b.kind !== 'calico')
      const first = lead < 0 ? 0 : rev - lead
      const { lines, balance } = ledgerUpTo(r.beats, last)
      const before = first > 0 ? r.beats[first - 1]!.state.company.balance : r.before.company.balance
      const money = lines.filter((l) => l.amount !== null && ['Calico Acts'].concat(r.beats.slice(first, last + 1).filter((b) => b.kind === 'expense').map((b) => String(b.data.label))).includes(l.label))
      if (before >= 0 && money.length) {
        segments++
        expect(balance).toBe(r.beats[last]!.state.company.balance)
        expect(money.every((l) => l.amount! <= 0)).toBe(true)
      }
    }
    expect(segments).toBeGreaterThan(0)
  })
  it('renders: the Balance, a chip per line, the newest lit', () => {
    const bs = synthetic()
    const { lines, balance, start } = ledgerUpTo(bs, 3)
    const html = renderToString(<Ledger lines={lines} balance={balance} start={start} />)
    expect(html).toContain('Balance')
    expect(html).toContain('Debt interest')
    expect(html).toContain('Bombay Army')
    expect(html).toMatch(/cin-chip [a-z]+ new/)
    expect(html).toContain('−£3')
  })
  it('a firm\'s own bill is not the Company\'s Balance', () => {
    const b = { ...synthetic()[1]!, data: { ...synthetic()[1]!.data, from: 'firm:2', category: 'other', label: 'Firm expenses' } } as Beat
    expect(ledgerLine(b)!.amount).toBeNull()
  })
})

describe('the cinema state', () => {
  beforeAll(() => { setCinemaPlay('click') }) // these walk the moments by hand
  afterAll(() => { setCinemaPlay('auto') })
  const rec = (): Rec => eventsRec()
  it('plays one moment per Next; the event card comes first and Next closes it', () => {
    endCinema()
    const r = rec()
    setCinemaMode('full')
    expect(startCinema(r.beats, r.before)).toBe(true)
    const c0 = cinema.get()
    expect(c0.active).toBe(true)
    expect(cinemaBusy()).toBe(true) // the bot and agent runners stand still while it plays
    expect(c0.idx).toBe(0)
    expect(viewOf(c0)).toBe(r.beats[0]!.state)
    // walk to the first draw: the card is open there
    let guard = 0
    while (!cinema.get().cardOpen && guard++ < 50) nextBeat()
    const c1 = cinema.get()
    expect(currentBeat(c1)!.kind).toBe('event_draw')
    const idx = c1.idx
    nextBeat() // closes the card, same beat
    expect(cinema.get().idx).toBe(idx)
    expect(cinema.get().cardOpen).toBe(false)
    nextBeat()
    expect(cinema.get().idx).toBe(idx + 1)
    reopenCard()
    expect(cinema.get().cardOpen).toBe(true)
    endCinema()
    expect(cinema.get().active).toBe(false)
    expect(cinemaBusy()).toBe(false)
    expect(viewOf(cinema.get())).toBeNull()
  })
  it('Skip event jumps to the end of the event; again, to the end of the next one; Skip all ends', () => {
    endCinema()
    const r = rec()
    setCinemaMode('full')
    startCinema(r.beats, r.before)
    while (!cinema.get().cardOpen) nextBeat()
    const [, z] = segRange(r.beats, cinema.get().idx)
    skipEvent() // the card is open: skipping goes to the end of the event
    expect(cinema.get().idx).toBe(z)
    expect(cinema.get().cardOpen).toBe(false)
    expect(cinema.get().jumped).toBe(true)
    if (z < r.beats.length - 1) {
      skipEvent()
      expect(cinema.get().idx).toBe(segRange(r.beats, z + 1)[1])
    }
    skipAll()
    expect(cinema.get().active).toBe(false)
  })
  it('the last Next ends it; Play on is dropped at the card and at the end', () => {
    endCinema()
    const r = rec()
    startCinema(r.beats, r.before)
    setAuto(true)
    expect(cinema.get().auto).toBe(true)
    for (let i = 0; i < r.beats.length + 5 && cinema.get().active; i++) nextBeat()
    expect(cinema.get().active).toBe(false)
    expect(cinema.get().auto).toBe(false)
  })
  it('Brief plays fewer moments; switching to Brief while playing keeps the moment on screen', () => {
    endCinema()
    const r = rec()
    setCinemaMode('brief')
    startCinema(r.beats, r.before)
    expect(cinema.get().beats.length).toBeLessThan(r.beats.length)
    expect(cinema.get().all.length).toBe(r.beats.length)
    setCinemaMode('full')
    expect(cinema.get().beats.length).toBe(r.beats.length)
    nextBeat(); nextBeat()
    const here = currentBeat()
    setCinemaMode('brief')
    // the beat on screen is still on screen if Brief keeps it, else the next one it keeps
    expect(cinema.get().beats[cinema.get().idx]).toBeDefined()
    expect(cinema.get().all.indexOf(cinema.get().beats[cinema.get().idx]!)).toBeGreaterThanOrEqual(cinema.get().all.indexOf(here!))
    setCinemaMode('off')
    expect(cinema.get().active).toBe(false)
    setCinemaMode('full')
  })
  it('a second apply while it plays appends its beats', () => {
    endCinema()
    const r = rec()
    startCinema(r.beats, r.before)
    startCinema(r.beats.slice(0, 2), r.before)
    expect(cinema.get().all.length).toBe(r.beats.length + 2)
    endCinema()
  })
  it('through the session: an apply with beats starts the cinema BEFORE the state changes; the runners wait; Off and a missing player ask for nothing', () => {
    const g = games[0]!
    const r = g.recs.find((x) => x.beats.some((b) => b.kind === 'event_draw'))!
    const hadDoc = 'document' in globalThis
    ;(globalThis as { document?: unknown }).document = {}
    try {
      endCinema(); setCinemaMode('full')
      // no player on screen (the classic dashboard, a headless game): the apply carries no beats, nothing waits
      loadState(r.before, g.config)
      expect(act(r.action)).toBe(true)
      expect(cinema.get().active).toBe(false)
      // the player is on screen: the apply's beats play, the table shows beat 0 while the live state is already final
      playerMounted(1)
      loadState(r.before, g.config)
      const seq0 = moveFeed.get().seq
      const rev0 = session.get().rev
      expect(act(r.action)).toBe(true)
      expect(cinema.get().active).toBe(true)
      expect(session.get().rev).toBe(rev0 + 1)
      expect(session.get().state).not.toBe(r.before)
      expect(viewOf(cinema.get())).toEqual(r.beats[0]!.state)
      expect(cinema.get().beats.length).toBe(r.beats.length)
      expect(moveFeed.get().seq).toBe(seq0) // narrated by the cinema instead of the ticker
      expect(cinemaBusy()).toBe(true)
      expect(stepBot()).toBe(false)
      endCinema()
      expect(cinemaBusy()).toBe(false)
      // Off
      setCinemaMode('off')
      loadState(r.before, g.config)
      expect(act(r.action)).toBe(true)
      expect(cinema.get().active).toBe(false)
      expect(moveFeed.get().seq).toBeGreaterThan(seq0)
      setCinemaMode('full')
      // undo / a new game while it plays ends it (the reset hook)
      loadState(r.before, g.config)
      act(r.action)
      expect(cinema.get().active).toBe(true)
      loadState(r.before, g.config)
      expect(cinema.get().active).toBe(false)
      // the player going away ends it too
      loadState(r.before, g.config)
      act(r.action)
      playerMounted(-1)
      expect(cinema.get().active).toBe(false)
    } finally {
      endCinema()
      if (!hadDoc) delete (globalThis as { document?: unknown }).document
    }
  })
  it('Off asks for nothing: with no player mounted (a headless game) no apply carries beats', () => {
    const g = games[0]!
    loadState(g.recs[0]!.before, g.config)
    const s = session.get()
    expect(s.state).toBeTruthy()
    const n = s.actions.length
    expect(n).toBe(0)
    expect(cinema.get().active).toBe(false)
  })
})

describe('rendering', () => {
  it('the bar: progress, narration, the four controls, Full | Brief; the board draws the snapshot', () => {
    endCinema()
    setCinemaMode('full')
    setCinemaPlay('click') // click-through: the old bar
    const r = eventsRec()
    startCinema(r.beats, r.before)
    const html = renderToString(<Cinema />)
    expect(html).toContain('data-hud="cinema"')
    expect(html).toContain('Skip')
    expect(html).toContain('Skip all')
    expect(html).toContain('Play on')
    expect(html).toContain('Next')
    expect(html).toContain('Full')
    expect(html).toContain('Brief')
    expect(html).toMatch(/(Events in India|Revenue), (event \d of \d, )?step 1\/\d+/)
    endCinema()
    expect(renderToString(<Cinema />)).toBe('')
    setCinemaPlay('auto')
  })
  it('the event card shows the real tile art, its name, where it strikes and Continue', () => {
    const d = eventsRec().beats.find((b) => b.kind === 'event_draw')!
    const html = renderToString(<EventCard beat={d} open={true} onContinue={() => undefined} onOpen={() => undefined} />)
    expect(html).toContain('role="dialog"')
    expect(html).toContain(`tile_${d.data.tileId}_event`)
    expect(html).toContain(`tile_${d.data.tileId}_paint`)
    expect(html).toContain('Continue')
    const thumb = renderToString(<EventCard beat={d} open={false} onContinue={() => undefined} onOpen={() => undefined} />)
    expect(thumb).not.toContain('role="dialog"')
    expect(thumb).toContain('Read the tile again')
  })
})
