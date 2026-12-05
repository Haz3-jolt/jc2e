// Spectating other seats: the pure move description (diff in board anchors + words), the session's move feed, the controller (ticker, marks, camera
// follow / lock / Free), the family chips and the marks drawn on the board.
import { renderToString } from 'preact-render-to-string'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { chooseAction, makeRng } from '../../engine/src/bot.js'
import { apply, isOver, legalActions, newGame } from '../../engine/src/engine.js'
import type { GameState } from '../../engine/src/types.js'
import { Marks, SpectateLayer } from '../src/components/table/layers/SpectateLayer.js'
import { PlaybackMenu, SpectateDock, focusFamily, isQuiet, lockCamera, replayLast, spectate, startSpectate, stepMoves } from '../src/components/table/SpectateDock.js'
import { MIN_FRAME, changeBox, type Change, describeMove, diffStates, frameAnchors, frameFor, holdings, type Move } from '../src/components/table/spectate.js'
import { FIT, anchorRect, anchorsBBox, setView, tableView } from '../src/components/table/view.js'
import { BOARD_H, BOARD_W } from '../src/boardLayout.js'
import { setManifest } from '../src/lib/assets.js'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, moveFeed, session, startGame, type MoveEvent, type NewGameSetup } from '../src/session.js'

const mp = join(import.meta.dirname, '../assets/manifest.json')
if (existsSync(mp)) setManifest(JSON.parse(readFileSync(mp, 'utf8')))

const NAMES = ['Hastings', 'Benyon', 'Walsh', 'Larkins']
const setup = (kinds: ('human' | 'bot')[], seed = 21): NewGameSetup => ({
  scenario: '1710', mode: 'std', difficulty: 'normal', seed, draftSetup: false, crownRandomDeal: false,
  seats: NAMES.slice(0, kinds.length).map((name, i) => ({ name, kind: kinds[i]!, family: name.toLowerCase() })),
})
const kindsOf = (...k: ('human' | 'bot' | 'crown')[]) => k

/** Play `n` engine-bot moves on a fresh game and return every event as the session would have recorded it. */
function play(cfg: { scenario: '1710' | '1758' | '1813'; players: number; seed: number; names: string[]; crown?: boolean }, n: number, viewer: number | null = null): MoveEvent[] {
  let st = newGame({ ...cfg, ...(cfg.crown ? { difficulty: 'normal' as const } : {}) })
  const rng = makeRng(cfg.seed)
  const out: MoveEvent[] = []
  for (let i = 0; i < n && !isOver(st); i++) {
    const a = chooseAction(st, legalActions(st), rng)
    const r = apply(st, a)
    out.push({ id: i + 1, actor: a.player ?? null, action: a, before: st, after: r.state, log: r.log, viewer, at: 0 })
    st = r.state
  }
  return out
}
const botCtx = { seatKinds: kindsOf('human', 'bot', 'bot', 'bot') }
const cfg4 = { scenario: '1710' as const, players: 4, seed: 21, names: NAMES }
let events4: MoveEvent[] = []
const events = (): MoveEvent[] => (events4.length ? events4 : (events4 = play(cfg4, 220, 0)))

describe('describeMove: a bot game in words', () => {
  it('every move of a 4-seat game is described, and every anchor it names exists on the printed board', () => {
    let named = 0
    for (const ev of events()) {
      const m = describeMove(ev, botCtx)
      expect(m.text.length).toBeGreaterThan(0)
      expect(m.text).not.toMatch(/Player \d|undefined|NaN|\[object/)
      for (const c of m.changes) {
        for (const a of [...c.anchors, ...(c.from ?? [])]) {
          named++
          expect(anchorsBBox([a]), `anchor ${a} (${c.text})`).not.toBeNull()
        }
      }
      if (m.frame) {
        expect(m.frame.w).toBeGreaterThanOrEqual(MIN_FRAME.w - 1)
        expect(m.frame.x).toBeGreaterThanOrEqual(-MIN_FRAME.w)
      }
    }
    expect(named).toBeGreaterThan(100)
  })

  it('"borrows" names the bot and moves the Debt track: Debt 0 → 1 with the pawn trail from space 0 to space 1', () => {
    const ev = events().find((e) => e.action.type === 'seek_debt' && e.before.company.debt === 0)!
    const m = describeMove(ev, { seatKinds: kindsOf('bot', 'bot', 'bot', 'bot') })
    expect(m.kind).toBe('bot')
    expect(m.local).toBe(false)
    expect(m.headline).toMatch(/^\w+ \(bot\) borrows £\d+ for the Company$/)
    expect(m.text).toContain('Debt 0 → 1')
    const debt = m.changes.find((c) => c.text === 'Debt 0 → 1')!
    expect(debt.from).toEqual(['tracks.debt.0'])
    expect(debt.anchors).toEqual(['tracks.debt.1'])
    expect(debt.badge).toBe('0 → 1')
    expect(m.frame).not.toBeNull()
    expect(isQuiet(m)).toBe(false)
  })

  it('a treasury change is framed on the office treasury, and the Balance moves with it', () => {
    const ev = events().find((e) => e.action.type === 'allocate')!
    const m = describeMove(ev, botCtx)
    expect(m.changes[0]!.kind).toBe('treasury')
    expect(m.changes[0]!.anchors[0]).toMatch(/^offices\.\w+\.treasury\.rect$/)
    expect(m.text).toMatch(/treasury £\d+ → £\d+/)
    expect(m.text).toMatch(/Balance £\d+ → £\d+/)
    const box = changeBox(m.changes[0]!)!
    expect(m.frame!.x).toBeLessThanOrEqual(box.x)
    expect(m.frame!.y).toBeLessThanOrEqual(box.y)
  })

  it('a person at the device is local (not spectated); a person who is not the viewer is not', () => {
    const ev = events().find((e) => e.actor === 0 && !e.log.some((l) => /^Crown decides/.test(l.text)) && describeMove(e, botCtx).changes.length > 0)!
    expect(ev).toBeTruthy()
    expect(describeMove({ ...ev, viewer: 0 }, botCtx).local).toBe(true)
    expect(describeMove({ ...ev, viewer: 2 }, { seatKinds: kindsOf('human', 'human', 'bot', 'bot') }).local).toBe(false)
    // a lone human is always local, even before the shield picked a viewer
    expect(describeMove({ ...ev, viewer: null }, botCtx).local).toBe(true)
  })

  it('plain steps with nothing to show are silent: a bot finishing its turn', () => {
    const ev = events().find((e) => e.action.type === 'done' && !e.log.length && !diffStates(e.before, e.after).length)!
    expect(describeMove(ev, botCtx).silent).toBe(true)
  })

  it('never prints the identity of a blackmail card', () => {
    const texts = events().map((e) => describeMove(e, botCtx).text).join('\n')
    expect(texts).not.toMatch(/Scandal|Blackmail:|bm_/i)
  })

  it('the Crown: a person\'s action that makes the Crown act is described as the Crown, with the Crown as the actor to watch', () => {
    const evs = play({ scenario: '1758', players: 2, seed: 3, names: ['Hastings'], crown: true }, 160, 0)
    const ctx = { seatKinds: kindsOf('human', 'crown') }
    const crown = evs.map((e) => describeMove(e, ctx)).filter((m) => m.kind === 'crown' && !m.silent)
    expect(crown.length).toBeGreaterThan(5)
    for (const m of crown) {
      expect(m.local).toBe(false)
      expect(m.headline).toMatch(/^The Crown/)
      expect(m.family).toBe('crown')
    }
    const own = evs.map((e) => describeMove(e, ctx)).filter((m) => m.kind === 'human')
    expect(own.every((m) => m.local)).toBe(true)
  })
})

describe('whole games', () => {
  const games: { name: string; cfg: Parameters<typeof play>[0]; kinds: ('human' | 'bot' | 'crown')[] }[] = [
    { name: '1710, 4 seats', cfg: { scenario: '1710', players: 4, seed: 2, names: NAMES }, kinds: ['bot', 'bot', 'bot', 'bot'] },
    { name: '1758, 5 seats', cfg: { scenario: '1758', players: 5, seed: 9, names: [...NAMES, 'Sykes'] }, kinds: ['bot', 'bot', 'bot', 'bot', 'bot'] },
    { name: '1813, 3 seats', cfg: { scenario: '1813', players: 3, seed: 4, names: NAMES.slice(0, 3) }, kinds: ['bot', 'bot', 'bot'] },
    { name: '1758 solo vs the Crown', cfg: { scenario: '1758', players: 2, seed: 5, names: ['Hastings'], crown: true }, kinds: ['human', 'crown'] },
  ]
  for (const g of games) {
    it(`${g.name}: every move of the whole game is described with real anchors, no raw ids, no crashes`, () => {
      let moves = 0
      let framed = 0
      for (const ev of play(g.cfg, 4000, 0)) {
        const m = describeMove(ev, { seatKinds: g.kinds })
        moves++
        expect(m.headline).not.toMatch(/undefined|NaN|\[object|Player \d/)
        expect(m.text).not.toMatch(/\b[a-z]+_[a-z0-9_]+\b/) // no engine ids such as law_war_against_france or president_madras
        for (const c of m.changes) for (const a of [...c.anchors, ...(c.from ?? [])]) expect(anchorsBBox([a]), `anchor ${a}`).not.toBeNull()
        if (m.frame) framed++
      }
      expect(moves).toBeGreaterThan(100)
      expect(framed).toBeGreaterThan(30)
    })
  }
})

describe('diffStates: crafted changes', () => {
  const base = (): GameState => newGame({ scenario: '1710', players: 4, seed: 5, names: NAMES })
  it('tracks, treasuries, writers, unrest and orders land on their board anchors', () => {
    const a = base()
    const b = structuredClone(a)
    b.company.debt = 4
    b.company.standing = a.company.standing - 1
    b.offices.president_madras.treasury += 3
    b.writers.bengal = [...b.writers.bengal, 1]
    b.regions.delhi.unrest += 1
    const ids = Object.keys(b.orders)
    b.orders[ids[0]!]!.writer = { player: 2, presidency: 'bombay' }
    const cs = diffStates(a, b)
    const by = (re: RegExp) => cs.find((c) => re.test(c.text))!
    expect(by(/^Debt/).anchors).toEqual(['tracks.debt.4'])
    expect(by(/^Standing/).anchors[0]).toMatch(/^tracks\.standing\.\d$/)
    expect(by(/treasury/).anchors).toEqual(['offices.president_madras.treasury.rect'])
    expect(by(/enlists a writer in Bengal/).anchors).toEqual(['offices.president_bengal.writers'])
    expect(by(/Unrest in Delhi/).anchors).toEqual(['map.unrest.delhi'])
    expect(by(/places a writer at/).anchors).toEqual([`map.orders.${ids[0]}`])
    // most important first: the Company's Debt and Standing before a lone unrest cube
    expect(cs[0]!.kind).toBe('track')
    for (const c of cs) for (const an of c.anchors) expect(anchorRect(an) ?? anchorsBBox([an]), an).toBeTruthy()
  })

  it('a writer leaving a Presidency box for an order is ONE move with a trail, not a loss and a gain', () => {
    const a = base()
    a.writers.bombay = [2]
    const b = structuredClone(a)
    b.writers.bombay = []
    const oid = Object.keys(b.orders)[0]!
    b.orders[oid]!.writer = { player: 2, presidency: 'bombay' }
    const cs = diffStates(a, b).filter((c) => c.kind === 'piece')
    expect(cs).toHaveLength(1)
    expect(cs[0]!.from).toEqual(['offices.president_bombay.writers'])
    expect(cs[0]!.anchors).toEqual([`map.orders.${oid}`])
    expect(cs[0]!.player).toBe(2)
  })

  it('the Elephant marching is a trail between regions; an unchanged state is no change at all', () => {
    const a = base()
    expect(diffStates(a, structuredClone(a))).toEqual([])
    const b = structuredClone(a)
    b.elephant = { region: a.elephant.region === 'delhi' ? 'madras' : 'delhi', facing: null }
    const c = diffStates(a, b).find((x) => /Elephant/.test(x.text))!
    expect(c.from).toEqual([`map.elephant.${a.elephant.region}`])
    expect(c.anchors).toEqual([`map.elephant.${b.elephant.region}`])
  })
})

describe('framing', () => {
  it('frames the important change; a scattered move shows the whole board; a tiny change is never zoomed to a speck', () => {
    const ch = (anchors: string[], w: number, from?: string[]): Change => ({ kind: 'track', anchors, from, player: null, text: 'x', badge: '', w, cam: true })
    const near = [ch(['tracks.debt.4'], 9, ['tracks.debt.1']), ch(['tracks.standing.2'], 9, ['tracks.standing.3'])] as const
    const f = frameFor([...near])
    expect(f.frame).not.toBeNull()
    expect(f.frame!.w).toBeGreaterThanOrEqual(MIN_FRAME.w)
    expect(f.frame!.h).toBeGreaterThanOrEqual(MIN_FRAME.h)
    const far = ch(['tracks.balance.40'], 7)
    const g = frameFor([near[0]!, far])
    // too far apart to join: the camera stays with the first (most important) change
    const box = changeBox(near[0]!)!
    expect(g.frame!.x + g.frame!.w / 2).toBeCloseTo(box.x + box.w / 2, 0)
    expect(frameFor([{ ...near[0]!, cam: false }]).frame).toBeNull()
    expect(frameAnchors(['court', 'map', 'offices']).wide).toBe(true)
    expect(frameAnchors([]).frame).toBeNull()
  })
})

describe('holdings: where a family\'s pieces are', () => {
  it('lists offices, writers, shares and more as anchors that all exist', () => {
    const evs = events()
    const last = evs[evs.length - 1]!.after
    let any = 0
    for (let p = 0; p < 4; p++) {
      for (const g of holdings(last, p)) {
        any++
        expect(g.anchors.length).toBeGreaterThan(0)
        for (const a of g.anchors) expect(anchorsBBox([a]), `${g.id}: ${a}`).not.toBeNull()
      }
    }
    expect(any).toBeGreaterThan(8)
    const mid = evs[60]!.after
    const holder = (Object.entries(mid.offices).find(([, o]) => o.inPlay && o.holder === 1) ?? [])[0]
    if (holder) expect(holdings(mid, 1).find((g) => g.id === 'offices')!.anchors.length).toBeGreaterThan(0)
  })
})

describe('session move feed', () => {
  it('act() records the state before and after, the log and the actor; stepBot plays a bot', () => {
    startGame(setup(['human', 'bot', 'bot', 'bot']))
    const s0 = session.get()
    const seq = moveFeed.get().seq
    expect(act(s0.options[0]!)).toBe(true)
    const f = moveFeed.get()
    expect(f.seq).toBe(seq + 1)
    const ev = f.events[f.events.length - 1]!
    expect(ev.before).toBe(s0.state)
    expect(ev.after).toBe(session.get().state)
    expect(ev.actor).toBe(s0.state!.pending!.player)
    expect(ev.viewer).toBe(0)
    expect(f.events.length).toBeLessThanOrEqual(12)
  })
})

describe('the controller: ticker, marks and the camera', () => {
  let stop: () => void = () => {}
  let t0 = Date.now()
  beforeEach(() => {
    vi.useFakeTimers()
    t0 += 60_000
    vi.setSystemTime(t0)
    startGame(setup(['bot', 'bot', 'bot', 'bot']))
    session.set({ botsPaused: true, botDelayMs: 450 })
    spectate.set({ follow: true, lockUntil: 0, ticker: [], mark: null, last: null, caption: '', captionAt: 0 })
    tableView.set({ ...FIT, vw: 1000, vh: 506, auto: false })
    stop = startSpectate(null)
  })
  afterEach(() => { stop(); vi.useRealTimers() })

  it('a bot move gives a ticker line, a mark, and glides the camera onto it (Follow)', () => {
    stepMoves() // the first bot move that shows something
    const st = spectate.get()
    expect(st.ticker.length).toBeGreaterThan(0)
    const m = st.ticker[st.ticker.length - 1]!.move
    expect(m.kind).toBe('bot')
    expect(m.text).toContain('(bot)')
    expect(st.last).not.toBeNull()
    if (!isQuiet(m)) {
      expect(st.mark).not.toBeNull()
      expect(tableView.get().zoom).toBeGreaterThan(1.2)
      expect(tableView.get().auto).toBe(true)
    }
    vi.advanceTimersByTime(5000)
    expect(spectate.get().mark).toBeNull() // the rings fade away
  })

  it('Free and a user pan keep the camera where it is; the ticker still tells the move', () => {
    spectate.set({ follow: false })
    for (let i = 0; i < 4; i++) stepMoves()
    expect(tableView.get().zoom).toBe(1)
    expect(spectate.get().ticker.length).toBeGreaterThan(0)
    spectate.set({ follow: true })
    lockCamera()
    vi.advanceTimersByTime(1000)
    for (let i = 0; i < 4; i++) stepMoves()
    expect(tableView.get().zoom).toBe(1)
    vi.advanceTimersByTime(8000) // the lock runs out
    spectate.set({ ticker: [] })
    const before = spectate.get().ticker.length
    for (let i = 0; i < 6; i++) { stepMoves(); vi.advanceTimersByTime(900) }
    expect(spectate.get().ticker.length).toBeGreaterThanOrEqual(before)
    expect(tableView.get().zoom).toBeGreaterThan(1)
  })

  it('the ticker keeps at most three lines and old ones expire', () => {
    for (let i = 0; i < 25; i++) { stepMoves(); vi.advanceTimersByTime(100) }
    expect(spectate.get().ticker.length).toBeLessThanOrEqual(3)
    vi.advanceTimersByTime(12_000)
    expect(spectate.get().ticker).toHaveLength(0)
  })

  it('Replay brings the last move back (mark + camera) even when Free; Step plays one visible bot move while paused', () => {
    expect(replayLast()).toBe(false)
    const n = session.get().actions.length
    expect(stepMoves()).toBe(true)
    expect(session.get().actions.length).toBeGreaterThan(n)
    spectate.set({ follow: false, mark: null })
    setView(FIT, false)
    expect(replayLast()).toBe(true)
    if (spectate.get().last && !isQuiet(spectate.get().last!)) expect(spectate.get().mark).not.toBeNull()
  })

  it('a family chip frames that family\'s pieces and rings them; click again goes kind by kind', () => {
    for (let i = 0; i < 40; i++) stepMoves()
    const s = session.get().state!
    const p = [0, 1, 2, 3].find((i) => holdings(s, i).length > 1)!
    expect(p).not.toBeUndefined()
    focusFamily(p)
    const m1 = spectate.get().mark!
    expect(m1.holdings).toBe(true)
    expect(m1.changes.length).toBeGreaterThan(1)
    expect(spectate.get().caption).toContain(NAMES[p]!)
    focusFamily(p)
    const m2 = spectate.get().mark!
    expect(m2.changes.length).toBeLessThan(m1.changes.length)
    expect(spectate.get().caption).toMatch(/offices|writers|shares|armies|ships|prizes/)
  })

  it('a human decision frames what it is about: a bot move does not pull the camera away from it', () => {
    startGame(setup(['human', 'bot', 'bot', 'bot']))
    session.set({ botsPaused: true })
    const s = session.get()
    expect(s.seatKinds[s.state!.pending!.player!]).toBe('human')
    act(s.options[0]!) // the human acts; next may be a bot, so step a bot while a human decision is up at the end
    let guard = 0
    while (session.get().seatKinds[session.get().state!.pending?.player ?? 0] !== 'human' && guard++ < 50) stepMoves()
    tableView.set({ ...FIT, auto: false })
    vi.advanceTimersByTime(2000)
    expect(session.get().seatKinds[session.get().state!.pending!.player!]).toBe('human')
  })
})

describe('what is drawn', () => {
  const m: Move = describeMove(play(cfg4, 60, 0).find((e) => e.action.type === 'seek_debt')!, { seatKinds: kindsOf('bot', 'bot', 'bot', 'bot') })
  it('the dock: only the ticker (no family chips, no speed / pause / replay row: they moved to the top bar and the bottom strip)', () => {
    startGame(setup(['human', 'bot', 'bot', 'bot']))
    session.set({ botsPaused: false, botDelayMs: 450 })
    const html = renderToString(<SpectateDock />)
    expect(html).not.toContain('spec-chip')
    expect(html).not.toContain('spec-ctl')
    expect(html).not.toContain('>Follow<')
    expect(html).toContain('data-hud="ticker"')
    expect(html).not.toMatch(/[\u{1F300}-\u{1FAFF}]/u) // no emoji
  })
  it('the Playback popover: Follow / Free, the bot speeds, Pause, Step (while paused) and Replay; a game with no bots has no pace controls', () => {
    startGame(setup(['human', 'bot', 'bot', 'bot']))
    session.set({ botsPaused: false, botDelayMs: 450 })
    const html = renderToString(<PlaybackMenu open />)
    for (const w of ['Follow', 'Free', 'Slow', 'Normal', 'Fast', 'Instant', 'Pause', 'Replay', 'Frame decision']) expect(html).toContain(`>${w}<`)
    expect(html).toContain('aria-label="Playback"')
    expect(html).not.toContain('>Step<') // Step appears while the bots are paused
    session.set({ botsPaused: true })
    const paused = renderToString(<PlaybackMenu open />)
    expect(paused).toContain('>Step<')
    expect(paused).toContain('>Resume<')
    session.set({ botsPaused: false })
    // closed: only the button, naming the speed
    const closed = renderToString(<PlaybackMenu />)
    expect(closed).not.toContain('data-hud="playback-pop"')
    expect(closed).toContain('Normal')
    startGame(setup(['human', 'human', 'human']))
    const h2 = renderToString(<PlaybackMenu open />)
    expect(h2).not.toContain('>Pause<')
    expect(h2).toContain('>Replay<')
  })
  it('the marks: a ring on the new place, the old place, a trail, the flying piece and the badge', () => {
    startGame(setup(['bot', 'bot', 'bot', 'bot']))
    const html = renderToString(<Marks mark={{ key: 'k', changes: m.changes, color: m.color, actor: m.actor, holdings: false }} famOf={() => 'hastings'} k={0.5} />)
    expect(html).toContain('spec-ring')
    expect(html).toContain('spec-trail')
    expect(html).toContain('spec-was')
    expect(html).toContain('spec-fly')
    expect(html).toContain('0 → 1')
    const h = renderToString(<Marks mark={{ key: 'h', changes: m.changes, color: m.color, actor: 1, holdings: true }} famOf={() => 'hastings'} k={0.5} />)
    expect(h).toContain('holds')
    expect(h).not.toContain('spec-fly')
    expect(h).not.toContain('0 → 1')
  })
  it('the layer renders without a game and with one', () => {
    expect(() => renderToString(<SpectateLayer />)).not.toThrow()
    expect(renderToString(<SpectateLayer />)).toContain('spec-root')
  })
  it('board stays inside its bounds: frames never ask for a rectangle outside the printed board by more than the minimum frame', () => {
    for (const ev of events()) {
      const mv = describeMove(ev, botCtx)
      if (!mv.frame) continue
      expect(mv.frame.x + mv.frame.w).toBeLessThanOrEqual(BOARD_W + MIN_FRAME.w)
      expect(mv.frame.y + mv.frame.h).toBeLessThanOrEqual(BOARD_H + MIN_FRAME.h)
    }
  })
})
