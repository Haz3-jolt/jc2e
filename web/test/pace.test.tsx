// PACE (Flow | Step): Step stops the table before every bot / agent action until the person presses Confirm (the optional mode); Flow, the default, never does. Fake model only, no API calls.
// Flow, Wait and the notes are in test/pace_flow.test.tsx. agents/pace.ts + the hooks in windows.ts (Negotiation.pace) and agents/driver_session.ts, components/PaceBar.tsx.
import '../../engine/src/engine.js'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderToString } from 'preact-render-to-string'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { chooseAction, makeRng } from '../../engine/src/bot.js'
import { isOver } from '../../engine/src/engine.js'
import { agentUi, setNegotiationGate, setTalkMode, startAgentSession, getAgentTable } from '../src/agents/driver_session.js'
import { createFakeClient, NO_FAULTS } from '../src/agents/fake_model.js'
import { deciderOf } from '../src/agents/orchestrate.js'
import {
  FLOW, PACE_KEY, PHRASE, STEP_TIMEBOX_MS, actionPhrase, confirmPace, effectiveMode, holdWords, newMessagesSince, paceStepping, paceTimeboxMs, paceUi, setPaceMode, skipToMyTurn,
} from '../src/agents/pace.js'
import type { LlmClient, LlmRequest, LlmResponse } from '../src/agents/types.js'
import { currentNegotiation } from '../src/agents/windows.js'
import { PaceBar, confirmKeyApplies } from '../src/components/PaceBar.js'
import { setManifest } from '../src/lib/assets.js'
import { act, actorsNow, exportSave, importSave, leaveGame, session, startGame, undo, type NewGameSetup } from '../src/session.js'
import { ui } from '../src/ui.js'

const mp = join(import.meta.dirname, '../assets/manifest.json')
if (existsSync(mp)) setManifest(JSON.parse(readFileSync(mp, 'utf8')))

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
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}; hold=${JSON.stringify(paceUi.get().hold)} stall=${JSON.stringify(agentUi.get().stall)} error=${session.get().error} pending=${session.get().state?.pending?.kind}/${session.get().state?.pending?.player}`)
    await sleep(3)
  }
}
const TABLE = { driver: { fakeHints: true, retryBaseMs: 0, maxAttempts: 2, apiRetries: 0 } }
let stops: (() => void)[] = []
const stored = new Map<string, string>()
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
  FLOW.scale = 0.02 // notes last a few ms in these tests
})
afterEach(() => {
  for (const s of stops.reverse()) s()
  stops = []
  setNegotiationGate(null)
  leaveGame()
  session.set({ botsPaused: false, botDelayMs: 450 })
  paceUi.set({ choice: null, skip: false, hold: null, agents: false, human: false, interactive: false, waiting: false, note: null, parked: null })
  FLOW.scale = 1
  delete (globalThis as { localStorage?: unknown }).localStorage
})
const fake = (seed = 3, passRate = 1) => createFakeClient({ seed, ...NO_FAULTS, passRate })

/** the person plays seat(s) with the engine bot when they have to decide (Crown favor window aside) */
function humanMove(rng = makeRng(5)): boolean {
  const s = session.get()
  const st = s.state
  if (!st || isOver(st)) return false
  const mine = actorsNow(st).find((a) => s.seatKinds[a] === 'human')
  if (mine === undefined || !s.options.length) return false
  const own = st.pending?.kind === 'crown_favor' ? s.options.find((o) => o.type === 'crown_favor_pass' && o.player === mine) : undefined
  return act(own ?? chooseAction(st, s.options, rng))
}

describe('the setting', () => {
  const U = (o: Partial<ReturnType<typeof paceUi.get>>) => ({ choice: null, agents: true, human: true, interactive: true, skip: false, hold: null, waiting: false, note: null, parked: null, ...o })
  it('default: Flow; Step only when chosen (and remembered); games without agents are always Flow; "auto" of an older version means Flow', () => {
    expect(effectiveMode(U({}))).toBe('flow')
    expect(effectiveMode(U({ human: false }))).toBe('flow')
    expect(effectiveMode(U({ interactive: false }))).toBe('flow')
    expect(effectiveMode(U({ agents: false, human: true }))).toBe('flow')
    expect(effectiveMode(U({ choice: 'step' }))).toBe('step')
    expect(effectiveMode(U({ choice: 'step', human: false }))).toBe('step')
    expect(effectiveMode(U({ choice: 'flow' }))).toBe('flow')
    expect(effectiveMode(U({ choice: 'step', agents: false }))).toBe('flow') // no agents: Pace does not exist
    paceUi.set({ agents: true, human: true })
    expect(paceStepping()).toBe(false)
    setPaceMode('step')
    expect(stored.get(PACE_KEY)).toBe('step')
    expect(paceStepping()).toBe(true)
    expect(paceTimeboxMs()).toBe(STEP_TIMEBOX_MS)
    skipToMyTurn()
    expect(paceStepping()).toBe(false)
    expect(paceTimeboxMs()).toBeNull()
    setPaceMode('auto') // the old name
    expect(stored.get(PACE_KEY)).toBe('flow')
    expect(paceStepping()).toBe(false)
    setPaceMode('bogus' as never)
    expect(paceUi.get().choice).toBe('flow')
  })
  it('a game with agents starts in Flow, with or without a person', async () => {
    begin(mk(['agent', 'agent', 'bot', 'bot']), fake())
    await waitFor(() => paceUi.get().agents)
    expect(effectiveMode()).toBe('flow')
    leaveGame()
    begin(mk(['human', 'agent', 'bot', 'bot']), fake())
    await waitFor(() => paceUi.get().agents && paceUi.get().human)
    expect(effectiveMode()).toBe('flow')
    expect(paceUi.get().hold).toBeNull()
    leaveGame()
    expect(paceUi.get().agents).toBe(false)
  })
})

describe('the words', () => {
  beforeEach(() => { paceUi.set({ choice: 'step' }) })
  it('says who is about to do what kind of thing, from the pending decision only', async () => {
    begin(mk(['human', 'agent', 'agent', 'bot']), fake())
    await waitFor(() => !!paceUi.get().hold)
    const h = paceUi.get().hold!
    const st = session.get().state!
    const w = holdWords(st, h)
    expect(w.headline).toMatch(/^(Benyon|Walsh|Larkins) \((agent|bot)\) is about to /)
    expect(w.kicker).toBe(h.phaseStart ? 'Phase begins: negotiate first' : 'Table open')
    expect(w.headline).not.toMatch(/[^\x00-⯿]/) // no emoji, no pictographs
    expect(actionPhrase(st, { ...st.pending!, kind: 'ops_chairman_action' })).toBe('allocate the Balance')
    // kinds nobody wrote a phrase for fall back to the engine's prompt in plain words, without the "Name:" prefix
    const odd = actionPhrase(st, { ...st.pending!, kind: 'no_such_kind', prompt: 'Bombay Presidency: which position acts next?' })
    expect(odd).toBe('which position acts next')
    expect(Object.values(PHRASE).every((p) => p.length > 3 && !/[?]/.test(p))).toBe(true)
  })
  it('counts the messages that reached the person while the table was open (not their own, not system lines, not other people’s whispers)', () => {
    const chat = [
      { id: 1, from: 1 as const, to: 'all' as const },
      { id: 2, from: 0 as const, to: 1 as const }, // the person's own whisper
      { id: 3, from: 'system' as const, to: 1 as const },
      { id: 4, from: 1 as const, to: 0 as const }, // whisper to the person
      { id: 5, from: 1 as const, to: 2 as const }, // whisper between others
      { id: 6, from: 2 as const, to: 'all' as const },
    ]
    expect(newMessagesSince(chat, 0, 0, false)).toBe(3)
    expect(newMessagesSince(chat, 3, 0, false)).toBe(2)
    expect(newMessagesSince(chat, 0, null, true)).toBe(5) // a table without people sees everything but system lines
  })
  it('Space / Enter confirm, unless the key belongs to a field, a button, a link or a dialog', () => {
    const el = (hit: boolean) => ({ closest: () => (hit ? {} : null), isContentEditable: false })
    expect(confirmKeyApplies({ key: ' ', target: el(false) })).toBe(true)
    expect(confirmKeyApplies({ key: 'Enter', target: el(false) })).toBe(true)
    expect(confirmKeyApplies({ key: 'Enter', target: el(true) })).toBe(false)
    expect(confirmKeyApplies({ key: ' ', repeat: true, target: el(false) })).toBe(false)
    expect(confirmKeyApplies({ key: ' ', ctrlKey: true, target: el(false) })).toBe(false)
    expect(confirmKeyApplies({ key: 'a', target: el(false) })).toBe(false)
    expect(confirmKeyApplies({ key: ' ', target: { closest: () => null, isContentEditable: true } })).toBe(false)
    ui.set({ modal: { kind: 'rules' } })
    expect(confirmKeyApplies({ key: ' ', target: el(false) })).toBe(false)
    ui.set({ modal: null })
  })
})

describe('Step: the table stops before every bot / agent action', () => {
  beforeEach(() => { paceUi.set({ choice: 'step' }) })
  it('nothing moves until Confirm; Confirm releases exactly the held seat; human decisions are never held; the table opens again at the next one', async () => {
    begin(mk(['human', 'agent', 'agent', 'bot']), fake())
    const rng = makeRng(5)
    const holds: { seat: number; phaseStart: boolean; kind: string }[] = []
    let seenIds = new Set<number>()
    const end = Date.now() + 60000
    let confirms = 0
    while (confirms < 120 && !isOver(session.get().state!) && Date.now() < end) {
      const h = paceUi.get().hold
      if (h && h.stage === 'open') {
        if (seenIds.has(h.id)) { await sleep(2); continue }
        seenIds.add(h.id)
        await waitFor(() => !paceUi.get().hold?.polling || paceUi.get().hold?.id !== h.id, 4000, 'windows to settle')
        const st = session.get().state!
        const n0 = session.get().actions.length
        expect(session.get().seatKinds[h.seat]).not.toBe('human')
        expect(deciderOf(st)).toBe(h.seat)
        expect(st.pending!.id).toBe(h.pendingId)
        await sleep(25) // the runner is parked on the stop: nothing may move
        expect(session.get().actions.length).toBe(n0)
        holds.push({ seat: h.seat, phaseStart: h.phaseStart, kind: h.pendingKind })
        expect(confirmPace()).toBe(true)
        confirms++
        expect(confirmPace()).toBe(false) // a second press while closing is ignored
        await waitFor(() => session.get().actions.length > n0, 8000, 'the held seat to move')
        expect(session.get().actors[n0]).toBe(h.seat) // the first move after Confirm is the held seat's
      } else if (!humanMove(rng)) await sleep(2)
    }
    expect(confirms).toBeGreaterThanOrEqual(40)
    expect(new Set(holds.map((x) => x.seat)).size).toBeGreaterThanOrEqual(3) // agents and the rule bot
    expect(holds.some((x) => x.phaseStart)).toBe(true)
    // every bot / agent action went through a stop: moves by seats 1-3 = confirms, plus the side deals an agent may make while it decides (fake dealRate), which share its stop
    const botMoves = session.get().actors.filter((a) => a !== null && a !== 0).length
    expect(botMoves).toBeGreaterThanOrEqual(confirms)
    expect(botMoves).toBeLessThanOrEqual(confirms + 8)
  })

  it('the camera follows afterwards: the moveFeed carries each held move, in order', async () => {
    begin(mk(['human', 'agent', 'bot', 'bot']), fake())
    await waitFor(() => !!paceUi.get().hold && !paceUi.get().hold!.polling)
    const { moveFeed } = await import('../src/session.js')
    const seq0 = moveFeed.get().seq
    const seat = paceUi.get().hold!.seat
    confirmPace()
    await waitFor(() => moveFeed.get().seq > seq0)
    const ev = moveFeed.get().events.find((e) => e.id > seq0)!
    expect(ev.actor).toBe(seat)
  })

  it('Flow: no stop at all; the game plays through; the choice is remembered', async () => {
    setPaceMode('flow')
    begin(mk(['human', 'agent', 'agent', 'bot']), fake())
    const rng = makeRng(5)
    const end = Date.now() + 90000
    let stopsSeen = 0
    while (!isOver(session.get().state!) && Date.now() < end) {
      if (paceUi.get().hold) stopsSeen++
      if (!humanMove(rng)) await sleep(2)
    }
    expect(isOver(session.get().state!)).toBe(true)
    expect(stopsSeen).toBe(0)
    expect(stored.get(PACE_KEY)).toBe('flow')
  })

  it('switching to Flow on a stop releases it and nothing stops again', async () => {
    begin(mk(['human', 'agent', 'agent', 'bot']), fake())
    await waitFor(() => !!paceUi.get().hold)
    const n0 = session.get().actions.length
    setPaceMode('flow')
    await waitFor(() => session.get().actions.length > n0)
    const rng = makeRng(5)
    for (let i = 0; i < 40; i++) { humanMove(rng); await sleep(3); expect(paceUi.get().hold).toBeNull() }
  })

  it('Skip to my turn: the others play on without stopping until a person has to decide, then Step is back', async () => {
    begin(mk(['human', 'agent', 'agent', 'bot']), fake())
    const rng = makeRng(5)
    // get past the first person's decision so that others are due
    const end = Date.now() + 30000
    while (!paceUi.get().hold && Date.now() < end) { if (!humanMove(rng)) await sleep(2) }
    const h = paceUi.get().hold!
    expect(h).toBeTruthy()
    const n0 = session.get().actions.length
    skipToMyTurn()
    expect(paceUi.get().skip).toBe(true)
    await waitFor(() => session.get().actions.length > n0 + 1, 8000, 'several moves with no stop')
    let sawHold = false
    await waitFor(() => { if (paceUi.get().hold) sawHold = true; const s = session.get(); return !isOver(s.state!) && s.seatKinds[s.state!.pending!.player!] === 'human' }, 15000, 'a person to decide')
    await waitFor(() => !paceUi.get().skip, 3000, 'skip to end')
    expect(sawHold).toBe(false)
    // the person acts; the next bot action stops again
    const before = session.get().actions.length
    while (session.get().actions.length === before) { humanMove(rng); await sleep(2) }
    await waitFor(() => !!paceUi.get().hold || (session.get().seatKinds[session.get().state!.pending!.player!] === 'human'), 8000)
  })

  it('Pause: while the table is open Pause still holds; Confirm then resumes for the move', async () => {
    begin(mk(['human', 'agent', 'bot', 'bot']), fake())
    await waitFor(() => !!paceUi.get().hold && !paceUi.get().hold!.polling)
    const n0 = session.get().actions.length
    session.set({ botsPaused: true })
    await sleep(30)
    expect(session.get().actions.length).toBe(n0)
    expect(paceUi.get().hold).toBeTruthy()
    confirmPace()
    expect(session.get().botsPaused).toBe(false)
    await waitFor(() => session.get().actions.length > n0)
  })

  it('Undo while the table is open: the stop is dropped, the held seat does not move, and the new situation stops by itself', async () => {
    begin(mk(['human', 'agent', 'bot', 'bot']), fake())
    const rng = makeRng(5)
    // play until a person move has happened and a stop is open
    const end = Date.now() + 30000
    let people = 0
    while (Date.now() < end && !(people > 0 && paceUi.get().hold)) {
      const h = paceUi.get().hold
      if (h && people === 0) { confirmPace(); await sleep(5); continue }
      if (humanMove(rng)) people++
      else await sleep(2)
    }
    const h = paceUi.get().hold!
    expect(h).toBeTruthy()
    await waitFor(() => !paceUi.get().hold?.polling)
    const n0 = session.get().actions.length
    undo()
    expect(session.get().actions.length).toBeLessThan(n0)
    await sleep(40)
    const after = paceUi.get().hold
    expect(after?.id === h.id).toBe(false) // the old stop is gone
    if (after) expect(after.pendingId).toBe(session.get().state!.pending!.id)
    expect(session.get().actions.length).toBeLessThan(n0) // nothing slipped in
  })

  it('a reload during a stop: the saved game comes back and the same seat stops again for the same decision', async () => {
    begin(mk(['human', 'agent', 'agent', 'bot']), fake())
    await waitFor(() => !!paceUi.get().hold && !paceUi.get().hold!.polling)
    const h = paceUi.get().hold!
    const save = exportSave()
    expect(save).not.toMatch(/"pace"|"hold"/) // pace is UI state, not part of the save
    leaveGame()
    expect(paceUi.get().hold).toBeNull()
    expect(importSave(save)).toBe(true)
    await waitFor(() => !!paceUi.get().hold)
    const h2 = paceUi.get().hold!
    expect(h2.seat).toBe(h.seat)
    expect(h2.pendingId).toBe(h.pendingId)
    expect(session.get().actions.length).toBe(JSON.parse(save).actions.length)
  })
})

/** a client that answers the window polls of chosen seats with a scripted talk, and everything else with the fake */
function scripted(script: (seat: number, n: number) => Record<string, unknown> | null, base = fake()): LlmClient & { windowCalls: { seat: number; text: string }[]; decides: LlmRequest[] } {
  let n = 0
  const windowCalls: { seat: number; text: string }[] = []
  const decides: LlmRequest[] = []
  return {
    windowCalls,
    decides,
    async call(req, o): Promise<LlmResponse> {
      const isWindow = (req.label ?? '').startsWith('window:')
      const seat = (req.meta as { seat?: number } | undefined)?.seat ?? -1
      if (!isWindow) {
        decides.push(req)
        return base.call(req, o)
      }
      windowCalls.push({ seat, text: JSON.stringify(req.messages) })
      const input = script(seat, ++n)
      if (!input) return base.call(req, o)
      return { content: [{ type: 'tool_use', id: `toolu_s${n}`, name: 'table_talk', input }], stop_reason: 'tool_use', usage: { input_tokens: 10, output_tokens: 10 }, ms: 0, model: req.model }
    },
  }
}

describe('while the table is open', () => {
  beforeEach(() => { paceUi.set({ choice: 'step' }) })
  it('the person can talk: a line to an agent opens its window again (the table stays open); an answer addressed to another agent chains; N new messages counts; Confirm then lets the held seat decide having read it', async () => {
    const client = scripted((seat, n) => {
      if (seat === 1) return { act: 'act', private_reason: 'SECRET-REASON-1', utterances: [{ to: '2', text: `PSST-FROM-1-${n}` }] }
      if (seat === 2) return { act: 'act', private_reason: 'SECRET-REASON-2', utterances: [{ to: 'all', text: `OPEN-FROM-2-${n}` }] }
      return null
    })
    begin(mk(['human', 'agent', 'agent', 'bot']), client)
    const rng = makeRng(5)
    // wait for a stop of the rule bot / seat 3 or seat 1 / 2: any stop is fine, then speak to seat 1
    const end = Date.now() + 30000
    while (!paceUi.get().hold && Date.now() < end) { if (!humanMove(rng)) await sleep(2) }
    await waitFor(() => !!paceUi.get().hold && !paceUi.get().hold!.polling)
    const h = paceUi.get().hold!
    const neg = currentNegotiation()!
    const n0 = session.get().actions.length
    const calls0 = client.windowCalls.length
    const viewer = session.get().viewer ?? 0
    const base = h.chatBase
    neg.said(viewer, 1, 'Benyon, would you back me in the next vote?') // a whisper to seat 1
    await waitFor(() => client.windowCalls.filter((c) => c.seat === 1).length > 0 && client.windowCalls.length >= calls0 + 2, 6000, 'seat 1 answered and seat 2 was asked in turn')
    await waitFor(() => agentUi.get().chat.some((m) => /OPEN-FROM-2/.test(m.text)))
    expect(client.windowCalls.slice(calls0).some((c) => c.seat === 2 && /PSST-FROM-1/.test(c.text))).toBe(true) // 1 whispered to 2: 2 was polled for it
    expect(paceUi.get().hold?.id).toBe(h.id) // the table is still open
    expect(session.get().actions.length).toBe(n0) // and nothing moved
    const chat = agentUi.get().chat
    expect(newMessagesSince(chat.filter((m) => m.id > base), base, viewer, false)).toBeGreaterThanOrEqual(1)
    // the bar shows the count and never the reasoning
    const html = renderToString(<PaceBar />)
    expect(html).toMatch(/new message/)
    expect(html).not.toMatch(/SECRET-REASON/)
    // Confirm: the held seat decides and its prompt carries what was said at the table
    const decides0 = client.decides.length
    confirmPace()
    await waitFor(() => session.get().actions.length > n0, 8000)
    if (getAgentTable()!.driver.isAgent(h.seat)) {
      const mine = client.decides.slice(decides0).filter((r) => (r.meta as { seat?: number } | undefined)?.seat === h.seat)
      expect(mine.length).toBeGreaterThan(0)
      expect(JSON.stringify(mine[0]!.messages)).toMatch(/Benyon, would you back me|OPEN-FROM-2|PSST/)
    }
  })

  it('the windows are not closed by the usual timebox: a slow answer still lands while the table is open', async () => {
    // the usual timebox would drop it (25 ms here); in Step it is replaced by STEP_TIMEBOX_MS
    const base = createFakeClient({ seed: 3, ...NO_FAULTS, passRate: 0, latencyMs: 0 })
    const slow: LlmClient = {
      async call(req, o) {
        if ((req.label ?? '').startsWith('window:')) await sleep(120)
        return base.call(req, o)
      },
    }
    begin(mk(['human', 'agent', 'agent', 'agent']), slow, 'lively', { ...TABLE, budget: { windowTimeboxMs: 25 } })
    await waitFor(() => !!paceUi.get().hold)
    await waitFor(() => !paceUi.get().hold?.polling, 6000, 'the slow windows to settle')
    const neg = currentNegotiation()!
    expect(neg.stats.polls).toBeGreaterThan(0)
    expect(neg.stats.timeouts).toBe(0)
    expect(neg.stats.chats).toBeGreaterThan(0) // the slow answers were applied
    expect(paceUi.get().hold?.stage).toBe('open')
  })

  it('for contrast, in Flow the same 25 ms timebox drops the slow answers', async () => {
    setPaceMode('flow')
    const base = createFakeClient({ seed: 3, ...NO_FAULTS, passRate: 0 })
    const slow: LlmClient = {
      async call(req, o) {
        if ((req.label ?? '').startsWith('window:')) await sleep(120)
        return base.call(req, o)
      },
    }
    begin(mk(['human', 'agent', 'agent', 'agent']), slow, 'lively', { ...TABLE, budget: { windowTimeboxMs: 25 } })
    const rng = makeRng(5)
    const end = Date.now() + 20000
    while (currentNegotiation()?.stats.timeouts === 0 || !currentNegotiation()) { if (Date.now() > end) break; if (!humanMove(rng)) await sleep(3) }
    expect(currentNegotiation()!.stats.timeouts).toBeGreaterThan(0)
  })
})

describe('the bar', () => {
  beforeEach(() => { paceUi.set({ choice: 'step' }) })
  it('renders the stop with real art: family piece, phase badge, a Confirm button with an SVG arrow, Skip to my turn, Flow; no emoji and nothing private', async () => {
    begin(mk(['human', 'agent', 'agent', 'bot']), fake())
    await waitFor(() => !!paceUi.get().hold)
    const html = renderToString(<PaceBar />)
    expect(html).toContain('data-pace="stop"')
    expect(html).toMatch(/is about to /)
    expect(html).toMatch(/pc-fam/) // the wooden family piece of the seat
    expect(html).toMatch(/<svg[^>]*pace-arrow/)
    expect(html).toContain('Confirm')
    expect(html).toContain('Skip to my turn')
    expect(html).toMatch(/>Flow</)
    expect(html).toContain('Nothing moves until you press Confirm')
    expect(html).not.toMatch(/\p{Extended_Pictographic}/u)
    expect(html).not.toMatch(/FAKE-REASON|FAKE-THINK|notebook/i)
    if (existsSync(mp)) expect(html).toMatch(/<img[^>]*phase_/) // the printed phase badge from the manifest
    const h = paceUi.get().hold!
    expect(html).toContain(h.phaseStart ? 'Phase begins: negotiate first' : 'Table open')
  })
  it('only in a game with agents; the switch is there without a stop', async () => {
    expect(renderToString(<PaceBar />)).toBe('')
    begin(mk(['human', 'agent', 'bot', 'bot']), fake())
    await waitFor(() => paceUi.get().agents)
    setPaceMode('flow')
    await waitFor(() => !paceUi.get().hold)
    const html = renderToString(<PaceBar />)
    expect(html).toContain('Pace of the AI and bot players')
    expect(html).not.toContain('data-pace="stop"')
    expect(html).toMatch(/aria-pressed="true"[^>]*>Flow</)
  })
  it('a game without agents is not touched: no negotiation, no stop, the bot runner plays', async () => {
    session.set({ botDelayMs: 0 })
    startGame(mk(['human', 'bot', 'bot', 'bot']))
    await sleep(60)
    expect(paceUi.get().agents).toBe(false)
    expect(paceUi.get().hold).toBeNull()
    expect(renderToString(<PaceBar />)).toBe('')
  })
})
