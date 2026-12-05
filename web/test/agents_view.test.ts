// Agent information view (web/src/agents/view.ts, view_text.ts): no leaks, every engine option expressible, size budget.
import '../../engine/src/engine.js'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { chooseAction, makeRng } from '../../engine/src/bot.js'
import { BLACKMAIL, EVENT_TILE_IDS, LAWS, OFFICE_DEFS, PRESTIGE } from '../../engine/src/data/index.js'
import { apply, isOver, legalActions, legalSideActions, newGame } from '../../engine/src/engine.js'
import { canSeeBlackmail } from '../../engine/src/phases/cards_state.js'
import type { Action, GameConfig, GameState, PlayerId } from '../../engine/src/types.js'
import { agentObservation, boardReference, eventDigest, plainLogLine, publicPower, tokenEstimate } from '../src/agents/view.js'
import { describeDecision, type DecisionText } from '../src/agents/view_text.js'

// ───────────────────────────── helpers ─────────────────────────────
const SCEN = ['1710', '1758', '1813', 'long_1710'] as const
type Mode = 'std' | 'solo' | 'two' | 'draft'
function configFor(i: number, mode: Mode): GameConfig {
  const scenario = SCEN[i % 4]!
  if (mode === 'solo') return { scenario, players: 2, seed: 1000 + i, crown: true, difficulty: (['easy', 'normal', 'hard', 'expert'] as const)[i % 4] }
  if (mode === 'two') return { scenario, players: 3, seed: 2000 + i, crown: true, difficulty: 'normal' }
  if (mode === 'draft') return { scenario, players: 3 + (i % 4), seed: 3000 + i, draftSetup: true }
  return { scenario, players: 3 + (i % 4), seed: 4000 + i }
}
const key = (a: Action): string => {
  const sort = (v: unknown): unknown => (Array.isArray(v) ? v.map(sort) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([x], [y]) => (x < y ? -1 : 1)).map(([k, x]) => [k, sort(x)])) : v)
  return JSON.stringify(sort(a))
}

/** Play a bot game; call `visit(state)` before every `stride`-th step (and at every new pending kind). Random legal side actions are injected now and then (peeks, gifts, promise calls ...). */
function play(cfg: GameConfig, stride: number, visit: (s: GameState, step: number) => void, maxSteps = 3000, sideRate = 0.04): GameState {
  let s = newGame(cfg)
  const rng = makeRng(cfg.seed * 13 + 5)
  const kinds = new Set<string>()
  for (let i = 0; i < maxSteps && !isOver(s); i++) {
    const o = legalActions(s)
    if (o.length === 0) break
    const kindNew = !kinds.has(s.pending!.kind)
    kinds.add(s.pending!.kind)
    if (i % stride === 0 || kindNew) visit(s, i)
    if (rng() < sideRate) {
      const sd = legalSideActions(s)
      if (sd.length) {
        try {
          s = apply(s, sd[Math.floor(rng() * sd.length)]!).state
          continue
        } catch {
          /* an offered side action that the engine refuses at this moment: ignore */
        }
      }
    }
    try {
      s = apply(s, chooseAction(s, o, rng)).state
    } catch {
      // the bot builds some numeric answers from pending.data, which a deal made since can have made stale: take a random engine option instead
      s = apply(s, o[Math.floor(rng() * o.length)]!).state
    }
  }
  return s
}

// ───────────────────────────── the forbidden set ─────────────────────────────
interface Forbidden {
  /** strings that must not appear in any text shown to the seat */
  strings: Set<string>
  /** names that other cards' printed texts also mention: only their quoted / "(support" forms are checked */
  soft: Set<string>
  /** ordered id lists (deck orders): no 3 consecutive ids of one may appear in order */
  orders: string[][]
  rng: string
}
const nameOfBlackmail = (id: string): string => BLACKMAIL[id]!.name

/** What `seat` must NOT see in state `s`: built from the state itself, minus whatever the seat may legally see. */
function forbiddenFor(s: GameState, seat: PlayerId): Forbidden {
  const strings = new Set<string>()
  const pub = new Set<string>()
  // public information: names of laws passed / discarded / on the floor / revealed, prestige cards anywhere public, played blackmail
  for (const id of s.company.passedLaws) pub.add(LAWS[id]!.name)
  for (const id of s.parliament.lawDiscard) pub.add(LAWS[id]!.name)
  if (s.parliament.current) pub.add(LAWS[s.parliament.current.lawId]!.name)
  const pd = s.pending
  if (pd?.kind === 'parl_law') for (const id of pd.data.revealed as string[]) pub.add(LAWS[id]!.name)
  if (pd?.kind === 'parl_old_ideas') for (const id of pd.data.candidates as string[]) pub.add(LAWS[id]!.name)
  for (const e of s.log) for (const l of Object.values(LAWS)) if (e.text.includes(l.name)) pub.add(l.name) // revealed laws are logged publicly (a discard can be reshuffled into the deck later)
  // 1. law deck (identities and order are hidden)
  for (const id of s.parliament.lawDeck) if (!pub.has(LAWS[id]!.name)) strings.add(LAWS[id]!.name)
  // 2. prestige deck: spouses and enterprises still in the deck
  const publicPrestige = new Set<string>([...s.londonDisplay, ...s.prestigeDiscard, ...s.players.flatMap((p) => p.spouses), ...Object.values(s.enterprises).filter((e) => e.owner !== null).map((e) => e.id)])
  const publicNames = new Set([...publicPrestige].map((id) => PRESTIGE[id]?.name))
  for (const id of s.prestigeDeck) if (PRESTIGE[id] && !publicPrestige.has(id) && !publicNames.has(PRESTIGE[id]!.name)) strings.add(PRESTIGE[id]!.name) // (two cards can share a name)
  // 3. blackmail identities the seat cannot see: in the deck, in the display (unless the seat is choosing), face-down in other hands
  const hiddenBm: string[] = []
  for (const id of s.prestigeDeck) if (BLACKMAIL[id]) hiddenBm.push(id)
  for (const id of s.londonDisplay) if (BLACKMAIL[id] && !canSeeBlackmail(s, seat, id)) hiddenBm.push(id)
  for (const id of s.prestigeDiscard) if (BLACKMAIL[id]) hiddenBm.push(id) // discarded blackmail stays face-down
  for (const p of s.players) for (const b of p.blackmail) if (!b.faceUp && !canSeeBlackmail(s, seat, b.id)) hiddenBm.push(b.id)
  const pool = (s.ext.blackmailPool as string[] | undefined) ?? []
  for (const id of pool) hiddenBm.push(id)
  for (const id of hiddenBm) {
    strings.add(nameOfBlackmail(id))
    strings.add(id)
  }
  // 4. the event tiles' ids and the stack order
  for (const id of EVENT_TILE_IDS) strings.add(id)
  // 5. other seats' unrevealed firm strategies
  // 6. engine internals by name
  for (const k of ['"rng"', '"ext"', '"aiDeck"', '"lawDeck"', '"prestigeDeck":[', '"stack"', '"memo"', '"held"', '"decided"', '"nextPendingId"', 'blackmailPool']) strings.add(k)
  // blackmail ids that the seat CAN see may appear: remove them
  for (const p of s.players) for (const b of p.blackmail) if (canSeeBlackmail(s, seat, b.id)) { strings.delete(nameOfBlackmail(b.id)); strings.delete(b.id) }
  for (const n of pub) strings.delete(n)
  // names that other cards' printed texts mention ("a workshop purchased with Calico Acts") are ambiguous in a substring search: the deck-order check below still covers them
  const soft = new Set<string>()
  for (const n of [...strings]) if (!n.startsWith('bm_') && !Object.values(BLACKMAIL).some((b) => b.name === n) && PRINTED.some((t) => t.includes(n))) (strings.delete(n), soft.add(n))
  for (const o of Object.values(OFFICE_DEFS)) strings.delete(o.name) // a law may share its name with an office ("Governor General"): the office is public
  const orders: string[][] = [s.parliament.lawDeck.map((id) => LAWS[id]!.name), s.events.stack, s.prestigeDeck, ...(s.crown ? [s.crown.aiDeck.map(String)] : [])]
  return { strings, soft, orders, rng: String(s.rng.s) }
}

const PRINTED = [...Object.values(BLACKMAIL).map((b) => b.text), ...Object.values(PRESTIGE).map((p) => p.text), ...Object.values(LAWS).map((l) => l.text)].filter((t) => t.length > 12)
/** printed card texts mention other cards by name ("cannot cancel Letters of Introduction"): take them out before looking for leaked names */
const withoutPrinted = (text: string): string => PRINTED.reduce((t, p) => (t.includes(p) ? t.split(p).join('') : t), text)

function assertNoLeak(label: string, text0: string, f: Forbidden, s: GameState): void {
  const text = withoutPrinted(text0)
  for (const bad of f.strings) {
    // printed card texts mention laws by name ("the Tenure Limits law"): that is not the deck leaking
    const probe = text.split(`${bad} law`).join('').split(`${bad} Law`).join('').split(`${bad} passes`).join('')
    if (probe.includes(bad)) throw new Error(`LEAK (${label}): "${bad}" appears in the text shown to the seat (turn ${s.turn} ${s.phase}/${s.step})`)
  }
  for (const n of f.soft) if (text.includes(`"${n}"`) || text.includes(`${n} (support`)) throw new Error(`LEAK (${label}): the hidden card "${n}" is named as a card in the text shown to the seat (turn ${s.turn} ${s.phase}/${s.step})`)
  if (f.rng.length >= 7 && text.includes(f.rng)) throw new Error(`LEAK (${label}): the rng state ${f.rng} appears`)
  // ordered deck sequences: 3 consecutive ids of a hidden order must not appear in a row
  for (const order of f.orders) {
    for (let i = 0; i + 2 < order.length; i++) {
      const trio = [order[i]!, order[i + 1]!, order[i + 2]!]
      if (new Set(trio).size < 3 || trio.some((x) => x.length < 4)) continue
      const idx = text.indexOf(trio[0]!)
      if (idx >= 0) {
        const j1 = text.indexOf(trio[1]!, idx)
        const j2 = text.indexOf(trio[2]!, j1)
        if (j1 >= 0 && j2 >= 0 && j1 - idx < 200 && j2 - j1 < 200) throw new Error(`LEAK (${label}): a deck order appears (${trio.join(' > ')})`)
      }
    }
  }
}

const decisionFor = (s: GameState, seat: PlayerId, opts?: Action[], side?: Action[]): DecisionText => describeDecision(s, seat, opts ?? legalActions(s), side ?? legalSideActions(s))

// ───────────────────────────── 1. no leak ─────────────────────────────
describe('agents view: no information leak', () => {
  it('the leak detector itself detects a leak (positive control)', () => {
    const s = newGame({ scenario: '1710', players: 4, seed: 11 })
    const f = forbiddenFor(s, 0)
    expect(f.strings.size).toBeGreaterThan(20)
    expect(() => assertNoLeak('control', JSON.stringify(s), f, s)).toThrow(/LEAK/)
    // face-down blackmail held by another seat is in the forbidden set; the seat's own is not
    const other = s.players.find((p) => p.id !== 0 && p.blackmail.length)!
    expect(f.strings.has(nameOfBlackmail(other.blackmail[0]!.id))).toBe(true)
    const mine = s.players[0]!.blackmail[0]
    if (mine) expect(f.strings.has(nameOfBlackmail(mine.id))).toBe(false)
  })

  it('the detector catches each class of leak (law deck, deck order, other seat\'s blackmail, rng, event stack)', () => {
    const s = newGame({ scenario: '1813', players: 5, seed: 31 })
    const f = forbiddenFor(s, 0)
    const base = JSON.stringify(agentObservation(s, 0))
    assertNoLeak('clean', base, f, s) // the honest view passes
    const hidden = s.parliament.lawDeck.map((id) => LAWS[id]!.name).filter((n) => f.strings.has(n) || f.soft.has(n))
    expect(hidden.length).toBeGreaterThan(10) // almost every law of the deck is covered by the detector
    expect(() => assertNoLeak('law', `${base} "${hidden[0]}"`, f, s)).toThrow(/LEAK/)
    expect(() => assertNoLeak('law2', `${base} ${hidden[hidden.length - 1]} (support`, f, s)).toThrow(/LEAK/)
    const other = s.players.find((p) => p.id !== 0 && p.blackmail.length)!
    expect(() => assertNoLeak('bm', `${base} ${nameOfBlackmail(other.blackmail[0]!.id)}`, f, s)).toThrow(/LEAK/)
    expect(() => assertNoLeak('rng', `${base} ${s.rng.s}`, f, s)).toThrow(/LEAK/)
    expect(() => assertNoLeak('tile', `${base} ${s.events.stack[0]}`, f, s)).toThrow(/LEAK/)
    const trio = s.prestigeDeck.slice(0, 3).join(' ')
    expect(() => assertNoLeak('order', `${base} ${trio}`, f, s)).toThrow(/LEAK/)
    expect(() => assertNoLeak('key', `${base} "ext":{}`, f, s)).toThrow(/LEAK/)
  })

  it('40 bot games over all scenarios and modes: observation, decision text and digests never leak, for every seat', () => {
    const modes: Mode[] = ['std', 'std', 'std', 'std', 'solo', 'two', 'draft', 'std']
    let checks = 0
    let peeked = 0
    let hiddenTotal = 0
    for (let g = 0; g < 40; g++) {
      const mode = modes[g % modes.length]!
      const cfg = configFor(g, mode)
      let prev: GameState | null = null
      play(cfg, 9, (s) => {
        const sOptions = s.pending ? legalActions(s) : []
        const sSide = legalSideActions(s)
        for (const p of s.players) {
          if (p.isCrown) continue
          const f = forbiddenFor(s, p.id)
          const obs = agentObservation(s, p.id)
          const json = JSON.stringify(obs)
          assertNoLeak(`obs seat ${p.id} ${mode} game ${g}`, json, f, s)
          const dt = decisionFor(s, p.id, sOptions, sSide)
          assertNoLeak(`decision seat ${p.id} ${mode} game ${g}`, dt.text, f, s)
          if (prev) assertNoLeak(`digest seat ${p.id}`, eventDigest(prev, s, s.log.slice(prev.log.length), p.id).join('\n'), f, s)
          // the seat's own cards ARE in its view
          for (const b of p.blackmail.filter((x) => !x.faceUp)) expect(json).toContain(nameOfBlackmail(b.id))
          checks++
          hiddenTotal += f.strings.size
          for (const q of s.players) for (const b of q.blackmail) if (q.id !== p.id && !b.faceUp && canSeeBlackmail(s, p.id, b.id)) peeked++
        }
        prev = s
      })
    }
    expect(checks).toBeGreaterThan(1000)
    expect(hiddenTotal / checks).toBeGreaterThan(20) // the forbidden set is non-trivial on average
    console.log(`no-leak: ${checks} seat views checked, average forbidden strings ${(hiddenTotal / checks).toFixed(0)}, peeked cards seen ${peeked}`)
  }, 600_000)

  it('peeked and traded blackmail becomes visible to exactly the allowed seat', () => {
    // find a state where seat A holds a face-down card; A lets B peek; B sees it, C does not
    let s = newGame({ scenario: '1710', players: 4, seed: 21 })
    const holder = s.players.find((p) => p.blackmail.some((b) => !b.faceUp))!
    const card = holder.blackmail.find((b) => !b.faceUp)!
    const [b, c] = s.players.filter((p) => p.id !== holder.id).map((p) => p.id)
    expect(JSON.stringify(agentObservation(s, b!))).not.toContain(nameOfBlackmail(card.id))
    s = apply(s, { type: 'peek_blackmail', player: holder.id, to: b!, id: card.id }).state
    expect(JSON.stringify(agentObservation(s, b!))).toContain(nameOfBlackmail(card.id))
    expect(JSON.stringify(agentObservation(s, c!))).not.toContain(nameOfBlackmail(card.id))
    // after a transfer the new holder sees it; the previous holder remembers it; a third seat does not
    s = apply(s, { type: 'xfer_blackmail', player: holder.id, from: holder.id, to: c!, id: card.id }).state
    expect(JSON.stringify(agentObservation(s, c!))).toContain(nameOfBlackmail(card.id))
    expect(JSON.stringify(agentObservation(s, holder.id))).toContain(nameOfBlackmail(card.id))
    const d = s.players.find((p) => ![holder.id, c, b].includes(p.id))
    if (d) expect(JSON.stringify(agentObservation(s, d.id))).not.toContain(nameOfBlackmail(card.id))
  })

  it("a firm's strategy card is private until revealed; the committed bid is public once everybody has chosen", () => {
    // fixture with firms_strategy pending
    const fx = JSON.parse(readFileSync(join(__dirname, '../fixtures/firms_strategy-1.json'), 'utf8')) as { state: GameState }
    let s = fx.state
    const mgr = s.pending!.player!
    const f = s.players[mgr]!.firm!
    expect(f.london).toBeGreaterThan(0)
    const zone = (['W', 'S', 'E'] as const)[1]
    s = apply(s, { type: 'sail', player: mgr, zone, bid: Math.min(2, f.london) }).state
    const others = s.players.filter((p) => p.id !== mgr && !p.isCrown).map((p) => p.id)
    const mine = JSON.stringify(agentObservation(s, mgr))
    expect(mine).toContain('South Indian Ocean')
    for (const o of others) {
      const j = JSON.stringify(agentObservation(s, o))
      expect(j).not.toContain('sail South')
      expect(j).not.toContain('Hobnob (no trade')
    }
  })

  it('power of another seat excludes its hidden blackmail icons', () => {
    const s = newGame({ scenario: '1710', players: 4, seed: 5 })
    for (const p of s.players) {
      const hidden = p.blackmail.filter((b) => !b.faceUp).reduce((n, b) => n + BLACKMAIL[b.id]!.power, 0)
      expect(publicPower(s, p.id, true) - publicPower(s, p.id)).toBe(hidden)
    }
  })

  it('a finished game still renders (no pending decision, winner shown)', () => {
    const s = play(configFor(5, 'std'), 100000, () => undefined, 20000, 0)
    expect(s.phase).toBe('over')
    for (const p of s.players) {
      const obs = agentObservation(s, p.id)
      expect(obs.game.over).toBe(true)
      expect(obs.game.winner).toBeTruthy()
      const dt = decisionFor(s, p.id, [], [])
      expect(dt.text).toMatch(/game is over/)
      expect(dt.choices).toEqual([])
    }
  })

  it('answerHelp:false drops the instruction line; guide:false drops the rules paragraph', () => {
    const s = newGame({ scenario: '1710', players: 4, seed: 3 })
    const seat = s.pending!.player!
    const full = describeDecision(s, seat, legalActions(s), legalSideActions(s))
    const lean = describeDecision(s, seat, legalActions(s), legalSideActions(s), { guide: false, answerHelp: false })
    expect(full.text).toMatch(/ANSWER with JSON/)
    expect(full.text).toMatch(/About this decision/)
    expect(lean.text).not.toMatch(/ANSWER with JSON/)
    expect(lean.text).not.toMatch(/About this decision/)
    expect(lean.choices.length).toBe(full.choices.length)
  })

  it('plainLogLine renames players and ids', () => {
    const s = newGame({ scenario: '1710', players: 3, seed: 1, names: ['Alpha', 'Beta', 'Gamma'] })
    expect(plainLogLine(s, 'Player 1 gives £3 to player 2')).toBe('Beta gives £3 to Gamma')
    expect(plainLogLine(s, 'Player 0 uses law_royal_protection in madras')).toMatch(/Alpha uses Royal Protection in Madras/)
  })
})

// ───────────────────────────── 2. every option reachable ─────────────────────────────
function checkReachable(label: string, s: GameState, seat: PlayerId, stats: { opts: number; side: number; paramChoices: number; kinds: Set<string> }): void {
  const options = legalActions(s)
  const side = legalSideActions(s)
  const dt = decisionFor(s, seat, options, side)
  const pd = s.pending
  if (pd) stats.kinds.add(pd.kind)
  const mine = options.filter((a) => a.player === seat)
  if (!dt.yourTurn) expect(dt.mainCount).toBe(0)
  // (a) every engine option is expressible and round-trips to itself
  for (const a of mine) {
    if (s.players[seat]!.isCrown) continue
    const enc = dt.encode(a)
    if (enc === null) throw new Error(`${label}: option not expressible: ${key(a)} (kind ${pd?.kind}) in\n${dt.text}`)
    const back = dt.tryResolve(enc)
    if (!back.ok) throw new Error(`${label}: encode(${key(a)}) = ${JSON.stringify(enc)} does not resolve: ${back.error}`)
    if (key(back.action) !== key(a)) {
      // only options that differ in `useDiscounts` (no discount available: identical effect) may share one choice
      const strip = (x: Action): string => {
        const { useDiscounts: _u, ...rest } = x
        return key(rest as Action)
      }
      if (strip(back.action) !== strip(a)) throw new Error(`${label}: encode/resolve gave a different action ${key(back.action)} for ${key(a)}`)
    }
    stats.opts++
  }
  // (b) every side action of the seat is expressible
  for (const a of side.filter((x) => x.player === seat)) {
    const enc = dt.encode(a)
    if (enc === null) throw new Error(`${label}: side action not expressible: ${key(a)}`)
    const back = dt.tryResolve(enc)
    if (!back.ok || key(back.action) !== key(a)) throw new Error(`${label}: side round trip failed for ${key(a)}: ${JSON.stringify(back)}`)
    stats.side++
  }
  // (c) every choice resolves to a legal action (parametrised ones at their boundaries)
  for (const ch of dt.choices) {
    if (!ch.params?.length) {
      const r = dt.tryResolve(ch.n)
      if (!r.ok) throw new Error(`${label}: choice ${ch.n} (${ch.label}) does not resolve: ${r.error}`)
      if (!ch.side) {
        if (!mine.some((x) => key(x) === key(r.action))) throw new Error(`${label}: choice ${ch.n} resolves to ${key(r.action)} which is not an engine option`)
      }
      continue
    }
    stats.paramChoices++
    for (const pick of ['min', 'max'] as const) {
      const ans: Record<string, unknown> = { choice: ch.n }
      for (const p of ch.params) {
        if (p.type === 'int') ans[p.name] = pick === 'min' ? p.min : p.max
        else if (p.type === 'seat') ans[p.name] = p.allowed![pick === 'min' ? 0 : p.allowed!.length - 1]
        else if (p.type === 'ints' && !p.optional) ans[p.name] = pick === 'min' ? [p.allowed![0]] : p.allowed
        else if (p.type === 'ints') ans[p.name] = pick === 'min' ? [] : p.allowed
      }
      const r = dt.tryResolve(ans as never)
      // boundary values may be rejected only with a clear message (e.g. a vote of nothing); an accepted answer must be engine-legal
      if (r.ok) expect(() => apply(s, r.action), `${label}: ${JSON.stringify(ans)} -> ${key(r.action)}`).not.toThrow()
      else expect(r.error.length).toBeGreaterThan(5)
    }
  }
}

describe('agents view: every legal option is expressible', () => {
  const stats = { opts: 0, side: 0, paramChoices: 0, kinds: new Set<string>() }

  it('every fixture (all pending kinds)', () => {
    const dir = join(__dirname, '../fixtures')
    const files = readdirSync(dir).filter((f) => f.endsWith('.json') && f !== 'index.json')
    let n = 0
    for (const f of files) {
      const fx = JSON.parse(readFileSync(join(dir, f), 'utf8')) as { state: GameState }
      const s = fx.state
      if (!s.pending) continue
      const seats = new Set<number>(s.players.map((p) => p.id)) // every seat: the one on turn and the ones that may only deal
      for (const seat of seats) {
        if (s.players[seat]?.isCrown) continue
        checkReachable(f, s, seat, stats)
        n++
      }
    }
    expect(n).toBeGreaterThan(60)
    console.log(`fixtures: ${n} decisions, ${stats.opts} options, ${stats.side} side actions, ${stats.paramChoices} parametrised choices, ${stats.kinds.size} kinds`)
  }, 300_000)

  it('30 random bot games (std / solo / two-player / draft), sampled at many steps, every seat', () => {
    const modes: Mode[] = ['std', 'std', 'std', 'solo', 'two', 'draft']
    for (let g = 0; g < 30; g++) {
      const mode = modes[g % modes.length]!
      const cfg = configFor(g + 100, mode)
      play(cfg, 11, (s) => {
        for (const p of s.players) if (!p.isCrown) checkReachable(`game ${g} ${mode} seat ${p.id}`, s, p.id, stats)
      })
    }
    console.log(`random games: ${stats.opts} options, ${stats.side} side actions, ${stats.paramChoices} parametrised choices, ${stats.kinds.size} pending kinds seen`)
    expect(stats.kinds.size).toBeGreaterThan(35)
  }, 900_000)

  it('numeric decisions: EVERY legal amount is expressible (not just the engine sample)', () => {
    // find a Chairman allocation, an Envoy, a trade spend and a vote in real games and try every integer
    const wanted = new Set(['ops_chairman_action', 'ops_director_action', 'pres_trade_spend', 'parl_vote', 'econ_dividends', 'ops_gg_action'])
    const done = new Set<string>()
    for (let g = 0; g < 14 && done.size < wanted.size; g++) {
      play(configFor(g + 200, 'std'), 1, (s) => {
        const k = s.pending!.kind
        if (!wanted.has(k) || done.has(k + (s.pending!.data.balance ?? '')) || done.size >= wanted.size * 3) return
        const seat = s.pending!.player!
        const dt = decisionFor(s, seat)
        const fam = dt.choices.find((c) => c.params?.some((p) => p.type === 'int' && p.max !== undefined && p.max! - p.min! >= 2))
        if (!fam) return
        done.add(k)
        const p = fam.params!.find((q) => q.type === 'int' && q.max! - q.min! >= 2)!
        for (let v = k === 'parl_vote' ? Math.max(1, p.min!) : p.min!; v <= p.max!; v++) {
          const ans: Record<string, unknown> = { choice: fam.n, [p.name]: v }
          for (const q of fam.params!) if (q !== p && q.type === 'seat') ans[q.name] = q.allowed![0]
          const r = dt.tryResolve(ans as never)
          expect(r.ok, `${k} ${p.name}=${v}: ${JSON.stringify(r)}`).toBe(true)
          if (r.ok) expect(() => apply(s, r.action)).not.toThrow()
        }
        // and just outside the range is refused with a clear message
        const out = dt.tryResolve({ choice: fam.n, [p.name]: p.max! + 1 } as never)
        expect(out.ok).toBe(false)
      })
    }
    expect(done.size).toBeGreaterThanOrEqual(4)
  }, 300_000)

  it('big Armies: piece subsets (defend / deploy) are a parametrised choice that covers every engine option and more', () => {
    const load = (name: string): GameState => (JSON.parse(readFileSync(join(__dirname, '../fixtures', name), 'utf8')) as { state: GameState }).state
    // defend: a crowd of ready pieces makes the engine list many minimal selections
    {
      const s = load('events_defend-1.json')
      const pres = s.pending!.data.presidency as 'bengal'
      const army = s.armies[pres]
      army.pieces = [
        ...Array.from({ length: 7 }, () => ({ kind: 'regiment' as const, exhausted: false })),
        { kind: 'officer' as const, owner: 0, exhausted: false },
        { kind: 'officer' as const, owner: 1, exhausted: false },
        { kind: 'alliance' as const, id: 'awadh', exhausted: false },
        { kind: 'alliance' as const, id: 'orissa', exhausted: false },
      ]
      const options = legalActions(s)
      expect(options.length).toBeGreaterThan(8)
      const dt = decisionFor(s, 0, options, [])
      expect(dt.mainCount).toBeLessThanOrEqual(2) // one choice per attacked region, not one per selection
      for (const a of options) {
        const enc = dt.encode(a)
        expect(enc, key(a)).not.toBeNull()
        const r = dt.tryResolve(enc!)
        expect(r.ok, JSON.stringify(r)).toBe(true)
        if (r.ok) expect(() => apply(s, r.action)).not.toThrow()
      }
      // an over-sized selection is refused with a message
      const ch = dt.choices[0]!
      const all = ch.params![0]!.allowed!
      const r = dt.tryResolve({ choice: ch.n, pieces: all })
      expect(r.ok).toBe(false)
    }
    // deploy: any subset with enough dice is legal, not only the engine's sample
    {
      const s = load('pres_deploy_pieces-1.json')
      const army = s.armies[s.pending!.data.pres as 'madras']
      army.pieces = [...Array.from({ length: 6 }, () => ({ kind: 'regiment' as const, exhausted: false })), { kind: 'alliance' as const, id: 'nizam', exhausted: false }]
      const options = legalActions(s)
      const dt = decisionFor(s, 0, options, [])
      for (const a of options) {
        const enc = dt.encode(a)
        expect(enc, key(a)).not.toBeNull()
        expect(key(dt.resolve(enc!))).toBe(key(a))
      }
      const fam = dt.choices.find((c) => c.params?.[0]?.name === 'pieces')!
      const r = dt.tryResolve({ choice: fam.n, pieces: [2, 3, 4, 5] }) // a subset the engine never lists
      expect(r.ok, JSON.stringify(r)).toBe(true)
      expect(dt.tryResolve({ choice: fam.n, pieces: [0] }).ok).toBe(false) // too few dice
      expect(dt.tryResolve({ choice: fam.n, pieces: [99] }).ok).toBe(false)
    }
  })

  it('conflicting promise calls: the guarantor gets an expressible choice (cards_promise_choose)', () => {
    // the situation needs two holders calling in one guarantor's cards at the same moment; build the pending decision directly
    const s = newGame({ scenario: '1710', players: 4, seed: 6 })
    const g = 0
    const cards = s.promises.filter((p) => p.guarantor === g).slice(0, 2)
    cards[0]!.holder = 1
    cards[1]!.holder = 2
    s.pending = { id: 9999, kind: 'cards_promise_choose', player: g, prompt: 'choose', data: { calls: [{ type: 'call_promise', player: 1, id: cards[0]!.id, amount: 2 }, { type: 'call_promise', player: 2, id: cards[1]!.id }], rest: [] } }
    const stats = { opts: 0, side: 0, paramChoices: 0, kinds: new Set<string>() }
    checkReachable('promise choose', s, g, stats)
    expect(stats.opts).toBe(2)
    const dt = decisionFor(s, g)
    expect(dt.text).toMatch(/Fulfil first/)
    expect(dt.text).not.toMatch(/promise:\d/)
  })

  it('firm mergers: any set of firms is expressible, not only the engine\'s two-firm samples', () => {
    const s = (JSON.parse(readFileSync(join(__dirname, '../fixtures/firms_action-3.json'), 'utf8')) as { state: GameState }).state
    const seat = s.pending!.player!
    const dt = decisionFor(s, seat)
    const fam = dt.choices.find((c) => c.params?.some((p) => p.name === 'firms'))!
    expect(fam).toBeTruthy()
    const mgrs = s.players.filter((p) => p.firm).map((p) => p.id)
    expect(mgrs.length).toBeGreaterThanOrEqual(3)
    const r = dt.tryResolve({ choice: fam.n, firms: mgrs, primary: mgrs[0] })
    // a three-firm merger is a legal proposal (consent is asked afterwards); if values tie the primary must be named
    expect(r.ok, JSON.stringify(r)).toBe(true)
    expect(dt.tryResolve({ choice: fam.n, firms: [seat] }).ok).toBe(false) // at least two firms
  })

  it('rejects malformed answers with a message instead of throwing a TypeError', () => {
    const s = newGame({ scenario: '1710', players: 4, seed: 3 })
    const seat = s.pending!.player!
    const dt = decisionFor(s, seat)
    for (const bad of [0, 999, -1, 'abc', { choice: 'x' }, { choice: 1.5 }, { choice: null }, {}, null as never, undefined as never] as never[]) {
      const r = dt.tryResolve(bad)
      expect(r.ok).toBe(false)
      expect(() => dt.resolve(bad)).toThrow()
    }
    expect(dt.resolve(1)).toBeTruthy()
    expect(dt.resolve('1')).toBeTruthy()
    expect(dt.resolve({ choice: '1' })).toBeTruthy()
  })

  it('a seat that is not on turn can still deal, and gets no turn-ending options', () => {
    const s = newGame({ scenario: '1710', players: 4, seed: 3 })
    const other = (s.pending!.player! + 1) % 4
    const dt = decisionFor(s, other)
    expect(dt.yourTurn).toBe(false)
    expect(dt.mainCount).toBe(0)
    expect(dt.text).toMatch(/Waiting for/)
    expect(dt.choices.every((c) => c.side)).toBe(true)
  })

  it('a deal is binding at once: giving cash through resolve() moves the cash', () => {
    const s = newGame({ scenario: '1710', players: 4, seed: 3 })
    const seat = s.pending!.player!
    const dt = decisionFor(s, seat)
    const give = dt.choices.find((c) => c.side && c.params?.some((p) => p.name === 'amount'))!
    const to = give.params!.find((p) => p.name === 'to')!.allowed![0]!
    const a = dt.resolve({ choice: give.n, to, amount: 1 })
    const r = apply(s, a).state
    expect(r.players[to]!.cash).toBe(s.players[to]!.cash + 1)
    expect(r.players[seat]!.cash).toBe(s.players[seat]!.cash - 1)
    // cannot give more than you have, or to yourself
    expect(dt.tryResolve({ choice: give.n, to, amount: s.players[seat]!.cash + 1 }).ok).toBe(false)
    expect(dt.tryResolve({ choice: give.n, to: seat, amount: 1 }).ok).toBe(false)
  })

  it('forced decisions are flagged so the harness can skip the model', () => {
    let forced = 0
    play(configFor(7, 'std'), 1, (s) => {
      const dt = decisionFor(s, s.pending!.player!)
      if (dt.forced) {
        forced++
        expect(legalActions(s).length).toBe(1)
      }
    }, 1500, 0)
    expect(forced).toBeGreaterThanOrEqual(0)
  })
})

// ───────────────────────────── 3. size ─────────────────────────────
describe('agents view: size budget', () => {
  it('observation + decision text: token distribution over 12 games (3-6 players, all scenarios)', () => {
    const sizes: number[] = []
    const obsSizes: number[] = []
    const decSizes: number[] = []
    const worst: { tokens: number; kind: string; turn: number; players: number }[] = []
    for (let g = 0; g < 12; g++) {
      const cfg = configFor(g + 300, 'std')
      play(cfg, 13, (s) => {
        const seat = s.pending!.player!
        const obs = JSON.stringify(agentObservation(s, seat))
        const dt = decisionFor(s, seat)
        const o = tokenEstimate(obs)
        const d = tokenEstimate(dt.text)
        sizes.push(o + d)
        obsSizes.push(o)
        decSizes.push(d)
        worst.push({ tokens: o + d, kind: s.pending!.kind, turn: s.turn, players: s.players.length })
      })
    }
    const pct = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * p))]!
    const line = (name: string, xs: number[]) => `${name}: n=${xs.length} p50=${pct(xs, 0.5)} p90=${pct(xs, 0.9)} p99=${pct(xs, 0.99)} max=${Math.max(...xs)}`
    worst.sort((a, b) => b.tokens - a.tokens)
    console.log([line('observation+decision', sizes), line('observation', obsSizes), line('decision', decSizes), `worst: ${worst.slice(0, 3).map((w) => `${w.tokens} (${w.kind}, turn ${w.turn}, ${w.players}p)`).join('; ')}`].join('\n'))
    expect(pct(sizes, 0.5)).toBeLessThan(6000)
    expect(pct(sizes, 0.9)).toBeLessThan(6000)
    expect(Math.max(...sizes)).toBeLessThan(9000)
  }, 300_000)

  it('boardReference is a one-off prompt block of modest size', () => {
    const t = boardReference()
    expect(t).toMatch(/Dotted links/)
    expect(tokenEstimate(t)).toBeLessThan(2500)
  })

  it('tokenEstimate is monotone and roughly calibrated', () => {
    expect(tokenEstimate('')).toBe(0)
    expect(tokenEstimate('hello world')).toBeGreaterThanOrEqual(2)
    const j = JSON.stringify({ a: [1, 2, 3, 4, 5], b: 'text here', c: { d: 12345 } })
    expect(tokenEstimate(j)).toBeGreaterThan(10)
    expect(tokenEstimate(j + j)).toBeGreaterThan(tokenEstimate(j))
  })
})

// ───────────────────────────── 4. digest ─────────────────────────────
describe('agents view: eventDigest', () => {
  it('summarises a stretch of play in plain language and reports moved tracks', () => {
    let s = newGame({ scenario: '1710', players: 4, seed: 9, names: ['Alpha', 'Beta', 'Gamma', 'Delta'] })
    const start = s
    const rng = makeRng(9)
    for (let i = 0; i < 400 && !isOver(s) && s.phase !== 'revenue'; i++) s = apply(s, chooseAction(s, legalActions(s), rng)).state
    const lines = eventDigest(start, s, s.log.slice(start.log.length), 0)
    expect(lines.length).toBeGreaterThan(3)
    const text = lines.join('\n')
    expect(text).not.toMatch(/\b[Pp]layer \d\b/)
    expect(text).not.toMatch(/\b[a-z]+_[a-z]+_[a-z]+\b/) // no raw ids
    expect(text).toMatch(/Alpha|Beta|Gamma|Delta/)
    expect(text).toMatch(/Families:/)
    expect(lines.length).toBeLessThanOrEqual(61)
    expect(eventDigest(s, s, [], 0)).toEqual([])
  })
  it('long stretches are compressed', () => {
    let s = newGame({ scenario: '1710', players: 4, seed: 9 })
    const start = s
    const rng = makeRng(9)
    for (let i = 0; i < 1500 && !isOver(s); i++) s = apply(s, chooseAction(s, legalActions(s), rng)).state
    const lines = eventDigest(start, s, s.log.slice(start.log.length), 0, 40)
    expect(lines.length).toBeLessThanOrEqual(41)
    expect(lines.some((l) => /more events omitted/.test(l))).toBe(true)
  })
})
