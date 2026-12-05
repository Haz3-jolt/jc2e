// PACE FLOW: the game keeps moving by itself; WAIT freezes it; a NOTE (a negotiation window with a countdown ring) opens by itself only at moments that concern the person.
// Pure rules (agents/pace_concern.ts), the whole session code path with the fake model, the bar and the keys. No API calls.
import '../../engine/src/engine.js'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderToString } from 'preact-render-to-string'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { chooseAction, makeRng } from '../../engine/src/bot.js'
import { isOver } from '../../engine/src/engine.js'
import type { GameConfig, GameState, OfficeId } from '../../engine/src/types.js'
import { agentUi, setNegotiationGate, setTalkMode, startAgentSession } from '../src/agents/driver_session.js'
import { createFakeClient, NO_FAULTS } from '../src/agents/fake_model.js'
import { deciderOf } from '../src/agents/orchestrate.js'
import {
  FLOW, effectiveMode, endNote, extendNote, flowWindowCapMs, paceHoldPoint, paceOnChat, paceUi, setPaceMode, setWaiting, speedKeyOf, toggleWait,
} from '../src/agents/pace.js'
import { decisionConcern, messageConcern, moveConcern } from '../src/agents/pace_concern.js'
import type { LlmClient } from '../src/agents/types.js'
import { currentNegotiation } from '../src/agents/windows.js'
import { PlaybackBar, waitKeyApplies } from '../src/components/PaceBar.js'
import { cinema } from '../src/components/table/cinema/cinema_state.js'
import { setManifest } from '../src/lib/assets.js'
import { act, actorsNow, leaveGame, loadState, session, startGame, undo, type NewGameSetup } from '../src/session.js'
import { ui } from '../src/ui.js'

const here = import.meta.dirname
const mp = join(here, '../assets/manifest.json')
if (existsSync(mp)) setManifest(JSON.parse(readFileSync(mp, 'utf8')))
const fixture = (f: string): { state: GameState; config: GameConfig } => JSON.parse(readFileSync(join(here, '../fixtures', f), 'utf8'))
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T

// ───────────────────────────── the pure rules ─────────────────────────────
describe('concernsHuman: which moments concern the person (pure)', () => {
  const chairmanSplit = (): { st: GameState; decider: number } => {
    const st = fixture('ops_chairman_action-1.json').state
    return { st: clone(st), decider: st.pending!.player! }
  }
  it('the Chairman splits the Balance and the person holds an office with a treasury: yes, once per phase; without an office: no', () => {
    const { st, decider } = chairmanSplit()
    expect(st.pending!.kind).toBe('ops_chairman_action')
    const holders = (Object.keys(st.offices) as OfficeId[]).filter((o) => st.offices[o].holder !== null && st.offices[o].holder !== decider && o !== 'chairman')
    expect(holders.length).toBeGreaterThan(0)
    const human = st.offices[holders[0]!]!.holder!
    const c = decisionConcern(st, decider, [human])
    expect(c).toMatchObject({ kind: 'treasury', human })
    expect(c!.key).toBe(decisionConcern(st, decider, [human])!.key) // same episode, same key
    // the same moment for a seat that holds no office but the Chairman's: nothing
    const s2 = clone(st)
    for (const o of Object.keys(s2.offices) as OfficeId[]) if (s2.offices[o].holder === human) s2.offices[o].holder = null
    expect(decisionConcern(s2, decider, [human])).toBeNull()
  })
  it('a person is never a concern for their own decision, nor a Crown seat', () => {
    const { st, decider } = chairmanSplit()
    expect(decisionConcern(st, decider, [decider])).toBeNull()
    const human = (Object.keys(st.offices) as OfficeId[]).map((o) => st.offices[o].holder).find((h) => h !== null && h !== decider)!
    const s2 = clone(st)
    s2.players[human]!.isCrown = true
    expect(decisionConcern(s2, decider, [human])).toBeNull()
  })
  it('a hiring vote concerns a person who holds a share; the Parliament decisions concern the PM and the Opposition Leader; a Presidency its President', () => {
    const v = clone(fixture('hiring_vote-1.json').state)
    const voter = v.pending!.player!
    const person = v.players.find((x) => !x.isCrown && x.id !== voter)!.id
    v.court = v.court.filter((x) => x !== person)
    v.chairmanShare = false
    for (const o of Object.keys(v.offices) as OfficeId[]) if (v.offices[o].holder === person) v.offices[o].holder = null
    expect(decisionConcern(v, voter, [person])).toBeNull() // no share: not one of the voters
    v.court = [...v.court, person]
    expect(decisionConcern(v, voter, [person])).toMatchObject({ kind: 'vote', human: person })
    expect(decisionConcern(v, voter, [person])!.key).toMatch(/^v:/) // one window per election, not one per voter

    const p = fixture('parl_vote-1.json').state
    const decider = p.pending!.player!
    // a vote lists every seat that a coalition could be offered to, and every ship card that could vote: that is not "this decision names you"
    for (const x of [0, 1]) expect(decisionConcern(p, decider, [x])?.kind).not.toBe('asks_you')
    const pm = p.parliament.pm
    if (pm !== decider) expect(decisionConcern(p, decider, [pm])).toMatchObject({ kind: 'office', human: pm })
    const bystander = p.players.find((x) => !x.isCrown && x.id !== decider && x.id !== pm && x.id !== p.parliament.oppositionLeader)
    if (bystander) {
      const hasNothing = (Object.keys(p.offices) as OfficeId[]).every((o) => p.offices[o].holder !== bystander.id)
      if (hasNothing) expect(decisionConcern(p, decider, [bystander.id])).toBeNull()
    }

    const pr = clone(fixture('pres_next-1.json').state)
    const pd = pr.pending!
    const pres = (pd.data as { pres: string }).pres
    const human = (pd.player! + 1) % 3
    for (const o of Object.keys(pr.offices) as OfficeId[]) if (pr.offices[o].holder === human) pr.offices[o].holder = null
    expect(decisionConcern(pr, pd.player!, [human])).toBeNull()
    pr.offices[`president_${pres}` as OfficeId].holder = human
    expect(decisionConcern(pr, pd.player!, [human])).toMatchObject({ kind: 'region', human })
  })
  it('a decision that names the person (a hire, a request for consent) concerns them', () => {
    const h = clone(fixture('hiring_consent-1.json').state)
    const d = h.pending!.data as { hirer: number }
    const consenter = h.pending!.player!
    const c = decisionConcern(h, consenter, [d.hirer])
    expect(c).toMatchObject({ kind: 'asks_you', human: d.hirer })
    expect(c!.key).toBe(`d:${h.turn}|${h.phase}:hiring_consent`) // asked again in the same phase: the same episode
    expect(decisionConcern(h, consenter, [(d.hirer + 1) % 3 === consenter ? (d.hirer + 2) % 3 : (d.hirer + 1) % 3])?.kind ?? null).not.toBe('asks_you')
  })
  it('a move that took something from the person concerns them; a gain does not; nothing happened is no concern', () => {
    const base = fixture('ops_chairman_action-1.json').state
    const prev = clone(base)
    const next = clone(base)
    next.actionCount = (prev.actionCount ?? 0) + 1
    const human = 2
    expect(moveConcern(prev, next, 0, [human])).toBeNull() // nothing changed
    next.offices.director_of_trade.holder = 1
    expect(moveConcern(prev, next, 0, [human])).toMatchObject({ kind: 'lost', human, why: 'You lost the office of Director of Trade' })
    expect(moveConcern(prev, next, 2, [human])).toBeNull() // their own move
    expect(moveConcern(prev, { ...next, actionCount: prev.actionCount }, 0, [human])).toBeNull() // no move
    // a gain: they get an office
    const gain = clone(prev)
    gain.actionCount = (prev.actionCount ?? 0) + 1
    gain.offices.military_affairs.holder = human
    expect(moveConcern(prev, gain, 0, [human])).toBeNull()
    // cash lost
    const cash = clone(prev)
    cash.actionCount = (prev.actionCount ?? 0) + 1
    cash.players[human]!.cash = prev.players[human]!.cash - 3
    expect(moveConcern(prev, cash, 0, [human])?.why).toBe('You lost £3')
    cash.players[human]!.cash = prev.players[human]!.cash - 2
    expect(moveConcern(prev, cash, 0, [human])).toBeNull()
    expect(moveConcern(null, next, 0, [human])).toBeNull()
  })
  it('an offer or a whisper from an agent to the person; public talk, lines between agents and the person’s own lines are not', () => {
    const person = (seat: number): boolean => seat === 0
    expect(messageConcern({ id: 5, from: 1, to: 0, kind: 'offer-note' }, [0], person)).toMatchObject({ kind: 'offer', human: 0, key: 'o:5' })
    expect(messageConcern({ id: 6, from: 1, to: 0, kind: 'chat' }, [0], person)).toMatchObject({ kind: 'whisper', key: 'w:6' })
    expect(messageConcern({ id: 7, from: 1, to: 'all', kind: 'chat' }, [0], person)).toBeNull()
    expect(messageConcern({ id: 8, from: 1, to: 2, kind: 'chat' }, [0], person)).toBeNull()
    expect(messageConcern({ id: 9, from: 0, to: 1, kind: 'chat' }, [0], person)).toBeNull()
    expect(messageConcern({ id: 10, from: 'system', to: 0, kind: 'chat' }, [0], person)).toBeNull()
  })
})

// ───────────────────────────── the session ─────────────────────────────
const NAMES = ['Hastings', 'Benyon', 'Walsh', 'Larkins']
type K = 'human' | 'bot' | 'agent'
const mk = (kinds: K[], seed = 31): NewGameSetup => ({
  scenario: '1710', mode: 'std', difficulty: 'normal', seed, draftSetup: false, crownRandomDeal: false,
  seats: kinds.map((kind, i) => ({ name: NAMES[i]!, kind, family: NAMES[i]!.toLowerCase(), ...(kind === 'agent' ? { agent: { model: 'claude-sonnet-5-5' as const } } : {}) })),
})
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
async function waitFor(cond: () => boolean, ms = 8000, what = 'condition'): Promise<void> {
  const end = Date.now() + ms
  while (!cond()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}; waiting=${paceUi.get().waiting} note=${JSON.stringify(paceUi.get().note)} parked=${JSON.stringify(paceUi.get().parked)} stall=${JSON.stringify(agentUi.get().stall)} pending=${session.get().state?.pending?.kind}/${session.get().state?.pending?.player}`)
    await sleep(3)
  }
}
const TABLE = { driver: { fakeHints: true, retryBaseMs: 0, maxAttempts: 2, apiRetries: 0 } }
let stops: (() => void)[] = []
const stored = new Map<string, string>()
const fake = (seed = 3, passRate = 1) => createFakeClient({ seed, ...NO_FAULTS, passRate })
/** a model whose DECISIONS take a while (so a decision is in flight when the test acts) */
const slowDecide = (ms: number, base: LlmClient = fake()): LlmClient => ({ async call(req, o) { if (!(req.label ?? '').startsWith('window:')) await sleep(ms); return base.call(req, o) } })
function begin(setup: NewGameSetup, client: LlmClient, talk: 'quiet' | 'normal' | 'lively' = 'quiet', table: Record<string, unknown> = TABLE) {
  setTalkMode(talk)
  session.set({ botDelayMs: 0, botsPaused: false })
  stops.push(startAgentSession({ client, table: table as never }))
  startGame(setup)
}
beforeEach(() => {
  stored.clear()
  ;(globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => void stored.set(k, v), removeItem: (k: string) => void stored.delete(k) }
  paceUi.set({ choice: null, skip: false, hold: null, interactive: true, waiting: false, note: null, parked: null })
  FLOW.scale = 1
})
afterEach(() => {
  for (const s of stops.reverse()) s()
  stops = []
  setNegotiationGate(null)
  leaveGame()
  session.set({ botsPaused: false, botDelayMs: 450 })
  paceUi.set({ choice: null, skip: false, hold: null, agents: false, human: false, interactive: false, waiting: false, note: null, parked: null })
  cinema.set({ active: false })
  ui.set({ modal: null })
  FLOW.scale = 1
  delete (globalThis as { localStorage?: unknown }).localStorage
})
function humanMove(rng = makeRng(5)): boolean {
  const s = session.get()
  const st = s.state
  if (!st || isOver(st)) return false
  const mine = actorsNow(st).find((a) => s.seatKinds[a] === 'human')
  if (mine === undefined || !s.options.length) return false
  const own = st.pending?.kind === 'crown_favor' ? s.options.find((o) => o.type === 'crown_favor_pass' && o.player === mine) : undefined
  return act(own ?? chooseAction(st, s.options, rng))
}
const agentDecides = (): boolean => { const s = session.get(); const st = s.state; return !!st && !!st.pending && !isOver(st) && s.seatKinds[deciderOf(st)!] !== 'human' }
/** play the person's moves until an agent / bot has to decide */
async function toOthersTurn(rng = makeRng(5)): Promise<void> {
  const end = Date.now() + 20000
  while (!agentDecides() && Date.now() < end) { if (!humanMove(rng)) await sleep(2) }
  if (!agentDecides()) throw new Error('no agent turn came')
}

describe('Flow: the game moves by itself', () => {
  it('a whole game with a person and agents plays through with no Confirm, no stop and nobody pressing anything', { timeout: 120000 }, async () => {
    FLOW.scale = 0.02
    begin(mk(['human', 'agent', 'agent', 'bot']), fake())
    await waitFor(() => paceUi.get().agents)
    expect(effectiveMode()).toBe('flow')
    const rng = makeRng(5)
    const end = Date.now() + 90000
    let holds = 0
    while (!isOver(session.get().state!) && Date.now() < end) {
      if (paceUi.get().hold || (paceUi.get().parked && !paceUi.get().note)) holds++ // only a note may ever hold the table in Flow
      if (!humanMove(rng)) await sleep(2)
    }
    expect(isOver(session.get().state!)).toBe(true)
    expect(holds).toBe(0)
  })
  it('over a whole game the notes that open are few, always about the person, and close by themselves', { timeout: 120000 }, async () => {
    FLOW.scale = 0.02
    begin(mk(['human', 'agent', 'agent', 'bot']), fake())
    await waitFor(() => paceUi.get().agents)
    const seen = new Map<number, { kind: string; headline: string; why: string }>()
    const un = paceUi.subscribe(() => { const n = paceUi.get().note; if (n && !seen.has(n.id)) seen.set(n.id, { kind: n.kind, headline: n.headline, why: n.why }) })
    const rng = makeRng(5)
    const end = Date.now() + 90000
    while (!isOver(session.get().state!) && Date.now() < end) { if (!humanMove(rng)) await sleep(2) }
    un()
    expect(isOver(session.get().state!)).toBe(true)
    expect(paceUi.get().note).toBeNull()
    const n = session.get().actions.length
    expect(seen.size).toBeGreaterThan(0)
    expect(seen.size).toBeLessThan(n / 4) // a window now and then, not on every move
    for (const x of seen.values()) {
      expect(['asks_you', 'treasury', 'office', 'shares', 'vote', 'region', 'lost', 'offer', 'whisper']).toContain(x.kind)
      expect(x.headline.length).toBeGreaterThan(5)
      expect(x.why.length).toBeGreaterThan(5)
      expect(x.headline + x.why).not.toMatch(/FAKE-REASON|FAKE-THINK|notebook|private/i)
    }
  })
  it('the speed sets the gap and the length of a note and of the wait for table talk', () => {
    expect(['slow', 'normal', 'fast', 'instant'].map((k, i) => speedKeyOf([1100, 450, 150, 0][i]!))).toEqual(['slow', 'normal', 'fast', 'instant'])
    expect(FLOW.noteMs.slow).toBeGreaterThan(FLOW.noteMs.normal)
    expect(FLOW.noteMs.normal).toBeGreaterThan(FLOW.noteMs.fast)
    expect(FLOW.noteMs.fast).toBeGreaterThan(FLOW.noteMs.instant)
    paceUi.set({ agents: true, interactive: true })
    session.set({ botDelayMs: 450 })
    expect(flowWindowCapMs()).toBe(6000)
    session.set({ botDelayMs: 150 })
    expect(flowWindowCapMs()).toBe(FLOW.windowCapMs.fast)
    paceUi.set({ interactive: false })
    expect(flowWindowCapMs()).toBeNull() // headless: the windows are awaited in full
    paceUi.set({ interactive: true, choice: 'step' })
    expect(flowWindowCapMs()).toBeNull()
  })
})

describe('Wait', () => {
  it('freezes the table at once: the call in flight finishes but its action is held; Resume lets that very seat move; no stop, no Confirm', async () => {
    begin(mk(['human', 'agent', 'agent', 'bot']), slowDecide(120))
    await waitFor(() => paceUi.get().agents)
    await toOthersTurn()
    const n0 = session.get().actions.length
    expect(toggleWait()).toBe(true)
    expect(paceUi.get().waiting).toBe(true)
    await waitFor(() => paceUi.get().parked !== null, 4000, 'the runner to park')
    const p = paceUi.get().parked!
    expect(session.get().actions.length).toBe(n0)
    await sleep(300) // longer than the call: it has finished, its action waits
    expect(session.get().actions.length).toBe(n0)
    expect(paceUi.get().hold).toBeNull()
    expect(session.get().seatKinds[p.seat!]).not.toBe('human')
    expect(setWaiting(false)).toBe(false)
    await waitFor(() => session.get().actions.length > n0, 6000, 'the held seat to move')
    expect(session.get().actors[n0]).toBe(p.seat) // the held seat moves first
    expect(paceUi.get().parked).toBeNull()
  })
  it('a held table can still talk: a line to an agent is answered (its window runs), while nothing moves', async () => {
    begin(mk(['human', 'agent', 'agent', 'agent']), fake(3, 0), 'lively')
    await waitFor(() => paceUi.get().agents)
    await toOthersTurn()
    toggleWait()
    await waitFor(() => paceUi.get().parked !== null, 4000)
    const n0 = session.get().actions.length
    const chat0 = agentUi.get().chat.length
    currentNegotiation()!.said(session.get().viewer ?? 0, 1, 'Benyon, would you support me in the next vote?')
    await waitFor(() => agentUi.get().chat.length > chat0 + 1, 6000, 'an answer in the chat')
    expect(session.get().actions.length).toBe(n0)
    setWaiting(false)
    await waitFor(() => session.get().actions.length > n0, 6000)
  })
  it('exists only in Flow and in a game with agents; leaving the game or switching to Step puts it down', async () => {
    expect(setWaiting(true)).toBe(false) // no game with agents
    begin(mk(['human', 'agent', 'bot', 'bot']), fake())
    await waitFor(() => paceUi.get().agents)
    expect(setWaiting(true)).toBe(true)
    setPaceMode('step')
    expect(paceUi.get().waiting).toBe(false)
    expect(setWaiting(true)).toBe(false) // Step has its own stop
    setPaceMode('flow')
    expect(setWaiting(true)).toBe(true)
    leaveGame()
    expect(paceUi.get().waiting).toBe(false)
  })
  it('Undo while waiting: the table stays frozen (it is the person’s own switch) and nothing slips through', async () => {
    begin(mk(['human', 'agent', 'bot', 'bot']), slowDecide(60))
    await waitFor(() => paceUi.get().agents)
    const rng = makeRng(5)
    await toOthersTurn(rng)
    toggleWait()
    await waitFor(() => paceUi.get().parked !== null, 4000)
    const n0 = session.get().actions.length
    undo()
    await sleep(150)
    expect(paceUi.get().waiting).toBe(true)
    expect(session.get().actions.length).toBeLessThanOrEqual(n0)
    const n1 = session.get().actions.length
    await sleep(150)
    expect(session.get().actions.length).toBe(n1)
    setWaiting(false)
  })
  it('a hold point resolves at once when nothing holds, and is cancelled by a rewind', async () => {
    const base = { seat: 1, actor: 'agent' as const, pendingKind: 'family_action', turn: 1, phase: 'family' as const }
    expect(await paceHoldPoint(base)).toBe('go')
    paceUi.set({ agents: true })
    setWaiting(true)
    const p = paceHoldPoint(base)
    const { resetPace } = await import('../src/agents/pace.js')
    resetPace()
    expect(await p).toBe('cancel')
  })
})

describe('Notes: a negotiation window that opens by itself, only when it concerns the person', () => {
  const whisper = (id: number, from = 1, to = 0) => ({ id, turn: 1, from, to, text: 'psst', atAction: 0, kind: 'chat' as const })
  it('a whisper to the person while the others play opens a note that holds the next action and closes by itself', async () => {
    FLOW.scale = 0.2 // the note of the Instant speed (3 s) lasts 600 ms
    begin(mk(['human', 'agent', 'agent', 'bot']), slowDecide(100))
    await waitFor(() => paceUi.get().agents)
    await toOthersTurn()
    const n0 = session.get().actions.length
    paceOnChat(whisper(9001))
    const note = paceUi.get().note!
    expect(note).toBeTruthy()
    expect(note.kind).toBe('whisper')
    expect(note.headline).toMatch(/is speaking to you$/)
    await sleep(250) // the call (100 ms) finished meanwhile; its action is held by the note
    expect(session.get().actions.length).toBe(n0)
    expect(paceUi.get().parked).not.toBeNull()
    await waitFor(() => paceUi.get().note === null, 3000, 'the note to run out')
    await waitFor(() => session.get().actions.length > n0, 5000, 'the table to go on by itself')
    paceOnChat(whisper(9001)) // the same line again is the same episode: no second window
    expect(paceUi.get().note).toBeNull()
  })
  it('typing / a new line extends it (never past the maximum); "Go on" ends it; Wait takes it over', async () => {
    FLOW.scale = 0.5 // 1.5 s
    begin(mk(['human', 'agent', 'agent', 'bot']), slowDecide(60))
    await waitFor(() => paceUi.get().agents)
    await toOthersTurn()
    paceOnChat(whisper(9101))
    const a = paceUi.get().note!
    await sleep(500)
    expect(extendNote()).toBe(true)
    const b = paceUi.get().note!
    expect(b.id).toBe(a.id)
    expect(b.until).toBeGreaterThan(a.until)
    expect(b.run).toBe(a.run + 1)
    expect(b.until - b.since).toBeLessThanOrEqual(FLOW.maxNoteMs * FLOW.scale + 5)
    for (let i = 0; i < 40; i++) extendNote(100000)
    expect(paceUi.get().note!.until - paceUi.get().note!.since).toBeLessThanOrEqual(FLOW.maxNoteMs * FLOW.scale + 5)
    paceOnChat(whisper(9102)) // another concern while one is open: the one window stays, a little longer
    expect(paceUi.get().note!.id).toBe(a.id)
    const n0 = session.get().actions.length
    toggleWait() // Wait takes over: the note is gone and the table stays frozen
    expect(paceUi.get().note).toBeNull()
    expect(paceUi.get().waiting).toBe(true)
    await sleep(200)
    expect(session.get().actions.length).toBe(n0)
    setWaiting(false)
    paceOnChat(whisper(9103))
    expect(paceUi.get().note).not.toBeNull()
    endNote() // Go on
    expect(paceUi.get().note).toBeNull()
    await waitFor(() => session.get().actions.length > n0, 5000)
  })
  it('no note: public talk, a line between agents, in Step, with no person, headless, or when the person has to decide anyway', async () => {
    begin(mk(['human', 'agent', 'agent', 'bot']), slowDecide(60))
    await waitFor(() => paceUi.get().agents)
    await toOthersTurn()
    paceOnChat({ ...whisper(9201), to: 'all' })
    paceOnChat(whisper(9202, 1, 2))
    paceOnChat(whisper(9203, 0, 1))
    expect(paceUi.get().note).toBeNull()
    paceUi.set({ interactive: false })
    paceOnChat(whisper(9204))
    expect(paceUi.get().note).toBeNull()
    paceUi.set({ interactive: true })
    setPaceMode('step')
    paceOnChat(whisper(9205))
    expect(paceUi.get().note).toBeNull()
    setPaceMode('flow')
    // the person decides: the game waits for them anyway
    const end = Date.now() + 20000
    while (agentDecides() && Date.now() < end) await sleep(2)
    expect(agentDecides()).toBe(false)
    paceOnChat(whisper(9206))
    expect(paceUi.get().note).toBeNull()
  })
  it('a note ends when it is the person’s turn', async () => {
    FLOW.scale = 1
    begin(mk(['human', 'agent', 'bot', 'bot']), slowDecide(30))
    await waitFor(() => paceUi.get().agents)
    await toOthersTurn()
    paceOnChat(whisper(9301))
    expect(paceUi.get().note).not.toBeNull()
    const { paceHumanTurn } = await import('../src/agents/pace.js')
    paceHumanTurn()
    expect(paceUi.get().note).toBeNull()
  })
})

describe('table talk does not hold the table in Flow', () => {
  it('slow window polls are capped: the decider goes on after the cap, the answer still lands as chat; Step and Wait hold for all of it', async () => {
    FLOW.scale = 0.02 // the cap: 120 ms
    const base = createFakeClient({ seed: 3, ...NO_FAULTS, passRate: 0, latencyMs: 0 })
    const slow: LlmClient = { async call(req, o) { if ((req.label ?? '').startsWith('window:')) await sleep(700); return base.call(req, o) } }
    begin(mk(['human', 'agent', 'agent', 'agent']), slow, 'lively')
    await waitFor(() => paceUi.get().agents)
    const rng = makeRng(5)
    const t0 = Date.now()
    const end = t0 + 20000
    const n0 = session.get().actions.length
    // somebody other than the person has moved well before one poll (700 ms) could have been answered
    while (Date.now() < end && !session.get().actors.slice(n0).some((a) => a !== null && a !== 0)) { if (!humanMove(rng)) await sleep(2) }
    const firstOther = Date.now() - t0
    expect(session.get().actors.slice(n0).some((a) => a !== null && a !== 0)).toBe(true)
    // (the first move of an agent needs the cap, not the poll: the polls are 700 ms each and a decision cannot come before the cap's 120 ms + the model)
    expect(firstOther).toBeLessThan(2500)
    const neg = currentNegotiation()!
    await waitFor(() => neg.stats.chats > 0, 8000, 'the late answers to land in the chat')
    expect(neg.stats.timeouts).toBe(0) // not dropped: they were only not waited for
  })
})

// ───────────────────────────── the bar and the keys ─────────────────────────────
describe('the bar', () => {
  it('Flow: a Wait button (aria-pressed, W / Space), the Playback button; no Confirm, no Step | Auto switch, no stop', () => {
    loadState(fixture('family_action-1.json').state, fixture('family_action-1.json').config)
    paceUi.set({ agents: true, human: true, hold: null, waiting: false, note: null, parked: null })
    const html = renderToString(<PlaybackBar />)
    expect(html).toContain('data-pace="wait"')
    expect(html).toMatch(/pb-wait[^>]*aria-pressed="false"|aria-pressed="false"[^>]*pb-wait/)
    expect(html).toContain('aria-keyshortcuts="W Space"')
    expect(html).toContain('>Wait<')
    expect(html).toContain('pbm-btn')
    expect(html.indexOf('pb-wait')).toBeLessThan(html.indexOf('pbm-btn'))
    expect(html).not.toContain('pb-confirm')
    expect(html).not.toContain('>Auto<')
    expect(html).not.toContain('data-pace="stop"')
    expect(html).not.toContain('data-pace="note"')
  })
  it('Waiting: "Waiting — Resume", pressed, and what is held (the kind of decision only)', () => {
    loadState(fixture('family_action-1.json').state, fixture('family_action-1.json').config)
    const st = session.get().state!
    paceUi.set({ agents: true, human: true, waiting: true, parked: { seat: 1, actor: 'agent', pendingKind: 'ops_chairman_action', turn: st.turn, phase: st.phase, stage: 'ready', since: 0 } })
    const html = renderToString(<PlaybackBar />)
    expect(html.replace(/<[^>]+>/g, '')).toContain('Waiting. Resume') // (the "Waiting. " part is its own span: hidden on a phone, where the icon + Resume says it)
    expect(html).toMatch(/aria-pressed="true"/)
    expect(html).toContain('data-pace="waiting"')
    expect(html).toContain('is about to allocate the Balance')
    expect(html).toContain('the move waits for you')
    expect(html).not.toMatch(/\p{Extended_Pictographic}/u)
  })
  it('a note: who is about to do what, why it concerns the person, the countdown ring and "Go on"; no Confirm', () => {
    loadState(fixture('family_action-1.json').state, fixture('family_action-1.json').config)
    paceUi.set({ agents: true, human: true, waiting: false, parked: null, note: { id: 1, run: 0, kind: 'treasury', human: 0, seat: 1, headline: 'Benyon (agent) is about to allocate the Balance', why: 'The Chairman is splitting the Balance and you hold an office with a treasury', since: 0, until: 8000, durationMs: 8000 } })
    const html = renderToString(<PlaybackBar />)
    expect(html).toContain('data-pace="note"')
    expect(html).toContain('Benyon (agent) is about to allocate the Balance')
    expect(html).toContain('you hold an office with a treasury')
    expect(html).toContain('pb-ring-fg')
    expect(html).toContain('--dur:8000ms')
    expect(html).toContain('>Go on<')
    expect(html).not.toContain('pb-confirm')
    expect(html).not.toMatch(/\p{Extended_Pictographic}/u)
  })
  it('Step keeps its stop and its Confirm; Wait is not shown there', () => {
    loadState(fixture('family_action-1.json').state, fixture('family_action-1.json').config)
    paceUi.set({ agents: true, human: true, choice: 'step', waiting: false, note: null, hold: { id: 1, seat: 1, actor: 'bot', pendingId: 1, pendingKind: 'family_action', turn: 1, phase: 'family', phaseStart: false, polling: false, asked: [], chatBase: 0, since: 0, stage: 'open' } })
    const html = renderToString(<PlaybackBar />)
    expect(html).toContain('pb-confirm')
    expect(html).not.toContain('data-pace="wait"')
  })
  it('no bar for the pace in a game without agents', () => {
    loadState(fixture('family_action-1.json').state, fixture('family_action-1.json').config)
    paceUi.set({ agents: false })
    const html = renderToString(<PlaybackBar />)
    expect(html).not.toContain('data-pace="wait"')
    expect(html).toContain('pbm-btn')
  })
})

describe('keys', () => {
  const el = (hit: boolean) => ({ closest: () => (hit ? {} : null), isContentEditable: false })
  it('W and Space toggle Wait unless the key belongs to a field, a button (Space), a link, a dialog, the cinema (Space) or a modal', () => {
    expect(waitKeyApplies({ key: 'w', target: el(false) })).toBe(true)
    expect(waitKeyApplies({ key: 'W', shiftKey: true, target: el(false) })).toBe(false)
    expect(waitKeyApplies({ key: 'W', shiftKey: false, target: el(false) })).toBe(true) // caps lock
    expect(waitKeyApplies({ key: ' ', target: el(false) })).toBe(true)
    expect(waitKeyApplies({ key: ' ', repeat: true, target: el(false) })).toBe(false)
    expect(waitKeyApplies({ key: 'w', ctrlKey: true, target: el(false) })).toBe(false)
    expect(waitKeyApplies({ key: 'x', target: el(false) })).toBe(false)
    expect(waitKeyApplies({ key: ' ', target: el(true) })).toBe(false) // a button / field / dialog owns it
    expect(waitKeyApplies({ key: 'w', target: { closest: (q: string) => (q.includes('textarea') ? {} : null), isContentEditable: false } })).toBe(false) // typing a w
    expect(waitKeyApplies({ key: ' ', target: { closest: () => null, isContentEditable: true } })).toBe(false)
    cinema.set({ active: true })
    expect(waitKeyApplies({ key: ' ', target: el(false) })).toBe(false) // Space is the cinema's
    expect(waitKeyApplies({ key: 'w', target: el(false) })).toBe(true) // W still freezes the table
    cinema.set({ active: false })
    ui.set({ modal: { kind: 'rules' } })
    expect(waitKeyApplies({ key: 'w', target: el(false) })).toBe(false)
    ui.set({ modal: null })
  })
})
