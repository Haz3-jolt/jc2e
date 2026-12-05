// The LLM agents inside the UI session: seat kind 'agent', the runner (undo cancels in-flight calls, stall banner with Retry / fallback bot / Pause, pace, pause),
// the save file carrying the agents' memory, the bits on the table (thinking dot, bubbles, menu, cost), Setup's Agent seat, and the Debrief. Fake model only: no API calls.
import '../../engine/src/engine.js'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderToString } from 'preact-render-to-string'
import { afterEach, describe, expect, it } from 'vitest'
import { chooseAction, makeRng } from '../../engine/src/bot.js'
import { isOver } from '../../engine/src/engine.js'
import { ARCHETYPES } from '../src/agents/persona.js'
import {
  agentSeatConfigs, agentUi, explainAgentMove, sayAtTable, getAgentTable, pauseAgents, retryAgent, returnToModel, setNegotiationGate, setTalkMode, startAgentSession, useFallbackBot, visibleInUi,
} from '../src/agents/driver_session.js'
import { talkSetting } from '../src/agents/talk_mode.js'
import { currentNegotiation } from '../src/agents/windows.js'
import { createFakeClient, NO_FAULTS, type FakeClient } from '../src/agents/fake_model.js'
import { LlmError, type LlmClient } from '../src/agents/types.js'
import { AgentBanner, AgentDebrief, AgentDock, AgentMenu, ThinkDot } from '../src/components/AgentBits.js'
import { AgentSeatPicker } from '../src/components/AgentSetup.js'
import { GameOver } from '../src/components/GameOver.js'
import { setManifest } from '../src/lib/assets.js'
import { act, actorsNow, exportSave, importSave, leaveGame, session, startBotRunner, startGame, undo, type NewGameSetup } from '../src/session.js'

const mp = join(import.meta.dirname, '../assets/manifest.json')
if (existsSync(mp)) setManifest(JSON.parse(readFileSync(mp, 'utf8')))

const NAMES = ['Hastings', 'Benyon', 'Walsh', 'Larkins']
type K = 'human' | 'bot' | 'agent'
const mk = (kinds: K[], seed = 31, extra: Partial<NewGameSetup> = {}): NewGameSetup => ({
  scenario: '1710', mode: 'std', difficulty: 'normal', seed, draftSetup: false, crownRandomDeal: false,
  seats: kinds.map((kind, i) => ({ name: NAMES[i]!, kind, family: NAMES[i]!.toLowerCase(), ...(kind === 'agent' ? { agent: { model: i === 2 ? ('claude-haiku-5-5' as const) : ('claude-sonnet-5-5' as const) } } : {}) })),
  ...extra,
})
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
async function waitFor(cond: () => boolean, ms = 8000, what = 'condition'): Promise<void> {
  const end = Date.now() + ms
  while (!cond()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}; stall=${JSON.stringify(agentUi.get().stall)} error=${session.get().error} paused=${session.get().botsPaused} pending=${session.get().state?.pending?.kind}/${session.get().state?.pending?.player}`)
    await sleep(3)
  }
}
const TABLE = { driver: { fakeHints: true, retryBaseMs: 0, maxAttempts: 2, apiRetries: 0 } }
let stops: (() => void)[] = []
function begin(setup: NewGameSetup, client: LlmClient, talk: 'quiet' | 'normal' | 'lively' = 'quiet') {
  setTalkMode(talk)
  session.set({ botDelayMs: 0, botsPaused: false })
  stops.push(startAgentSession({ client, table: TABLE }))
  startGame(setup)
}
afterEach(() => {
  for (const s of stops.reverse()) s()
  stops = []
  setNegotiationGate(null)
  leaveGame()
  session.set({ botsPaused: false, botDelayMs: 450 })
})

/** Play the human seat(s) with the engine bot until `stop()` or the game ends. */
async function playHumans(stop: () => boolean = () => false, ms = 90000): Promise<void> {
  const rng = makeRng(5)
  const end = Date.now() + ms
  while (!stop() && Date.now() < end) {
    const s = session.get()
    const st = s.state
    if (!st || isOver(st)) return
    const mine = actorsNow(st).find((a) => s.seatKinds[a] === 'human')
    if (mine !== undefined && s.options.length) {
      // a shared Crown favor window: the person passes with their own seat's option
      const own = st.pending?.kind === 'crown_favor' ? s.options.find((o) => o.type === 'crown_favor_pass' && o.player === mine) : undefined
      act(own ?? chooseAction(st, s.options, rng))
    } else await sleep(2)
  }
}
const fake = (seed = 3): FakeClient => createFakeClient({ seed, ...NO_FAULTS, passRate: 0.4 })

describe('seat kind agent', () => {
  it('startGame gives the seat the kind agent, also for the second person of a two-player Crown game', () => {
    startGame(mk(['human', 'agent', 'agent', 'bot']))
    expect(session.get().seatKinds).toEqual(['human', 'agent', 'agent', 'bot'])
    leaveGame()
    startGame({ ...mk(['human', 'agent']), mode: 'two' })
    expect(session.get().seatKinds).toEqual(['human', 'agent', 'crown'])
  })
  it('the rule-bot runner never plays an agent seat', async () => {
    startGame(mk(['agent', 'bot', 'bot', 'bot']))
    session.set({ botDelayMs: 0, botsPaused: false })
    const stop = startBotRunner()
    await sleep(250)
    stop()
    expect(session.get().actors.includes(0)).toBe(false)
    expect(session.get().state!.pending?.player === 0 || session.get().actors.length > 0).toBe(true)
  })
  it('personas are seeded from the game seed (same seed, same table) and honour a chosen archetype', () => {
    const a = agentSeatConfigs(mk(['human', 'agent', 'agent', 'bot'], 77), 4)
    const b = agentSeatConfigs(mk(['human', 'agent', 'agent', 'bot'], 77), 4)
    expect(a.map((c) => c.persona.archetypeId)).toEqual(b.map((c) => c.persona.archetypeId))
    expect(a[1]!.model).toBe('claude-haiku-5-5')
    const forced = mk(['human', 'agent', 'bot', 'bot'], 77)
    forced.seats[1]!.agent = { model: 'claude-sonnet-5-5', archetype: 'charming_liar' }
    expect(agentSeatConfigs({ ...forced, agentDifficulty: 'sharp' }, 4)[0]!.persona).toMatchObject({ archetypeId: 'charming_liar', difficulty: 'sharp' })
  })
})

describe('the runner', () => {
  it('plays a whole game: a person, two agents (one Haiku) and a rule bot; every agent move is an ordinary recorded action; the Debrief names who they were', async () => {
    const client = fake()
    begin(mk(['human', 'agent', 'agent', 'bot']), client, 'normal')
    await playHumans()
    const s = session.get()
    expect(isOver(s.state!)).toBe(true)
    const by = (n: number) => s.actors.filter((a) => a === n).length
    expect(by(1)).toBeGreaterThan(5)
    expect(by(2)).toBeGreaterThan(5)
    expect(by(3)).toBeGreaterThan(5) // the rule bot went through the same runner
    expect(getAgentTable()!.driver.stats.decisions).toBeGreaterThan(10)
    // the table talk of windows.ts ran around the decisions: bot and agent deciders were held, the person never
    const ns = currentNegotiation()!.stats
    expect(ns.polls).toBeGreaterThan(5)
    expect(ns.held).toBeGreaterThan(10)
    expect(ns.unheld).toBeGreaterThan(3)
    expect(client.requests.length).toBeGreaterThan(5)
    // the game was recorded: replaying {config, actions} from the save reaches the same end
    const saved = JSON.parse(exportSave())
    expect(saved.actions.length).toBe(s.actions.length)
    expect(saved.agents.v).toBe(1)
    // Debrief
    const html = renderToString(<AgentDebrief />)
    const cfg = agentSeatConfigs(s.setup!, 4)
    for (const c of cfg) expect(html).toContain(c.persona.archetype)
    expect(html).toContain('notebook')
    expect(html).toContain('Grudges and favours it kept') // each agent's relations ledger, shown only after the game
    expect(renderToString(<GameOver />)).toContain('Debrief')
  }, 120000)

  it('hot-seat privacy: archetype names never appear on the table while the game runs', async () => {
    begin(mk(['human', 'agent', 'agent', 'bot']), fake(), 'normal')
    await playHumans(() => session.get().actions.length > 25)
    const names = ARCHETYPES.map((a) => a.name)
    const ui = renderToString(<><AgentDock /><AgentMenu /><ThinkDot seat={1} /></>)
    for (const n of names) expect(ui).not.toContain(n)
    for (const c of agentSeatConfigs(session.get().setup!, 4)) expect(ui).not.toContain(c.persona.displayName ?? 'zzz')
    expect(renderToString(<AgentDebrief />)).toBe('') // not before the end
  })

  it('pause stops the agents and resume continues', async () => {
    begin(mk(['agent', 'agent', 'agent', 'agent']), fake())
    session.set({ botDelayMs: 15 })
    await waitFor(() => session.get().actions.length > 3, 8000, 'first moves')
    session.set({ botsPaused: true })
    await sleep(60) // let the decision in flight finish
    const n = session.get().actions.length
    await sleep(200)
    expect(session.get().actions.length).toBe(n)
    session.set({ botsPaused: false })
    await waitFor(() => isOver(session.get().state!), 40000, 'the game to finish after resume')
    expect(session.get().actions.length).toBeGreaterThan(n + 10)
  }, 60000)

  it('the Bot speed setting is only a MINIMUM gap between two moves of agents', async () => {
    begin(mk(['agent', 'agent', 'agent', 'agent']), fake())
    session.set({ botDelayMs: 120 })
    await waitFor(() => session.get().actions.length >= 3, 8000, 'a start')
    const m = session.get().actions.length
    const t0 = Date.now()
    await waitFor(() => session.get().actions.length >= m + 5, 15000, 'paced moves')
    expect(Date.now() - t0).toBeGreaterThanOrEqual(400)
  }, 60000)

  it('undo cancels the call in flight, never applies its answer, and play resumes', async () => {
    const inner = fake()
    const st = { hang: true, started: 0, aborted: 0 }
    const client: LlmClient = {
      call(req, opt) {
        if (st.hang && req.label?.startsWith('decide')) {
          st.started++
          return new Promise((_, rej) => opt?.signal?.addEventListener('abort', () => { st.aborted++; rej(Object.assign(new Error('aborted'), { name: 'AbortError' })) }, { once: true }))
        }
        return inner.call(req, opt)
      },
    }
    begin(mk(['human', 'agent', 'bot', 'bot']), client)
    await playHumans(() => st.started > 0)
    expect(st.started).toBe(1)
    const before = session.get().actions.length
    st.hang = false
    undo()
    expect(st.aborted).toBe(1)
    expect(session.get().actions.length).toBeLessThan(before)
    const after = session.get().actions.length
    await sleep(30)
    expect(session.get().actions.length).toBe(after) // nothing slipped in from the cancelled call
    await playHumans(() => session.get().actors.includes(1), 20000)
    expect(session.get().actors.includes(1)).toBe(true)
    expect(agentUi.get().stall).toBeNull()
  }, 60000)

  it('a failing API stops at a banner (Retry / Use fallback bot / Pause) instead of silently stalling; each button works', async () => {
    const inner = fake()
    const st = { fail: true, calls: 0 }
    const client: LlmClient = {
      call(req, opt) {
        if (st.fail && req.label?.startsWith('decide')) { st.calls++; return Promise.reject(new LlmError('LLM proxy 500: upstream down', 500, false)) }
        return inner.call(req, opt)
      },
    }
    begin(mk(['human', 'agent', 'bot', 'bot']), client)
    await playHumans(() => agentUi.get().stall !== null)
    const stall = agentUi.get().stall!
    expect(stall).toMatchObject({ seat: 1, kind: 'api' })
    expect(stall.message).toMatch(/API failure/)
    const html = renderToString(<AgentBanner />)
    expect(html).toContain('role="alert"')
    for (const b of ['Retry', 'Use fallback bot', 'Pause']) expect(html).toContain(b)
    const n = session.get().actions.length
    await sleep(80)
    expect(session.get().actions.length).toBe(n) // it really waits for the person
    const calls = st.calls
    // Retry while the API is still down: asks the model again, stalls again
    retryAgent()
    await waitFor(() => st.calls > calls && agentUi.get().stall !== null, 3000, 'second stall')
    // Pause clears the banner and holds everything
    pauseAgents()
    expect(agentUi.get().stall).toBeNull()
    expect(session.get().botsPaused).toBe(true)
    // Resume: the model is asked again; fix the API and it goes on
    st.fail = false
    session.set({ botsPaused: false })
    await playHumans(() => session.get().actors.includes(1), 20000)
    expect(session.get().actors.includes(1)).toBe(true)
    expect(agentUi.get().stall).toBeNull()
  }, 60000)

  it('"Use fallback bot" hands the seat to the rule bot (flagged) and "Return to model" takes it back', async () => {
    const inner = fake()
    const st = { fail: true, calls: 0 }
    const client: LlmClient = {
      call(req, opt) {
        if (st.fail && req.label?.startsWith('decide')) { st.calls++; return Promise.reject(new LlmError('LLM proxy 500: upstream down', 500, false)) }
        return inner.call(req, opt)
      },
    }
    begin(mk(['human', 'agent', 'bot', 'bot']), client)
    await playHumans(() => agentUi.get().stall !== null)
    useFallbackBot()
    expect(agentUi.get().stall).toBeNull()
    expect(agentUi.get().fallbackSeats).toEqual([1])
    const callsAtSwitch = st.calls
    await playHumans(() => session.get().actors.filter((a) => a === 1).length >= 3, 20000)
    expect(session.get().actors.filter((a) => a === 1).length).toBeGreaterThanOrEqual(3)
    expect(st.calls).toBe(callsAtSwitch) // the fallback seat makes no model decision calls
    expect(renderToString(<ThinkDot seat={1} />)).toContain('fallback bot')
    st.fail = false
    returnToModel(1)
    expect(agentUi.get().fallbackSeats).toEqual([])
  }, 60000)

  it('waits for the negotiation gate before a bot or agent decides, never for a person', async () => {
    const seen: number[] = []
    let release: () => void = () => undefined
    const held = new Promise<void>((r) => { release = r })
    setNegotiationGate((state) => { seen.push(state.pending!.player as number); return held })
    begin(mk(['agent', 'bot', 'bot', 'bot']), fake())
    await sleep(120)
    expect(seen.length).toBe(1)
    expect(session.get().actions.length).toBe(0) // held at the gate
    release()
    await waitFor(() => session.get().actions.length > 3, 8000, 'play after the gate opens')
  })
})

describe('saving: the agents keep their memory', () => {
  it('a game without agents saves no agent block', () => {
    startGame(mk(['human', 'bot', 'bot', 'bot']))
    expect(JSON.parse(exportSave()).agents).toBeUndefined()
  })
  it('the save carries each agent notebook, and a reload continues with the SAME memory and chat', async () => {
    begin(mk(['human', 'agent', 'agent', 'bot']), fake(9), 'lively')
    await playHumans(() => session.get().actions.length > 40)
    session.set({ botsPaused: true })
    await sleep(80)
    const json = exportSave()
    const saved = JSON.parse(json)
    expect(saved.agents.v).toBe(1)
    const m1 = saved.agents.table.memory['1']
    expect(m1.calls).toBeGreaterThan(0)
    expect(m1.recap.length + m1.lastDecisions.length).toBeGreaterThan(0)
    // load it again: a fresh table is built and restored
    expect(importSave(json)).toBe(true)
    const t = getAgentTable()!
    expect(t.driver.memory(1)).toEqual(m1)
    expect(t.driver.memory(2)).toEqual(saved.agents.table.memory['2'])
    expect(t.chat.length).toBe(saved.agents.table.chat.length)
    // and the game goes on from there
    const n = session.get().actions.length
    session.set({ botsPaused: false })
    await playHumans(() => session.get().actions.length > n + 6, 30000)
    expect(session.get().actions.length).toBeGreaterThan(n + 6)
  }, 90000)
})

describe('the bits on the table', () => {

  it('the menu has Table talk (Quiet / Normal / Lively) that changes the live table, and a cost line', async () => {
    begin(mk(['human', 'agent', 'bot', 'bot']), fake())
    const html = renderToString(<AgentMenu />)
    for (const w of ['Table talk', 'Quiet', 'Normal', 'Lively', 'tokens in']) expect(html).toContain(w)
    setTalkMode('lively')
    expect(currentNegotiation()!.mode).toBe('lively')
    expect(talkSetting.get().mode).toBe('lively')
  })

  it('speech bubbles show public lines and whispers to the viewer, never whispers between other seats; the thinking dot follows the model call', async () => {
    begin(mk(['human', 'agent', 'agent', 'bot']), fake(), 'quiet')
    session.set({ botsPaused: true })
    const t = getAgentTable()!
    t.post(1, 'all', 'Gentlemen, I propose we all keep our heads.')
    t.post(1, 0, 'Between us, Hastings: Walsh cannot be trusted.')
    t.post(1, 2, 'Secret plan for Walsh only.')
    const html = renderToString(<AgentDock legacy />)
    expect(html).toContain('keep our heads')
    expect(html).toContain('Walsh cannot be trusted')
    expect(html).not.toContain('Secret plan')
    expect(visibleInUi(t.chat[2]!, 0, false)).toBe(false)
    expect(visibleInUi(t.chat[2]!, 2, false)).toBe(true)
    agentUi.set({ thinking: [1] })
    expect(renderToString(<ThinkDot seat={1} />)).toContain('ag-dot on')
    expect(renderToString(<ThinkDot seat={0} />)).toBe('')
    agentUi.set({ thinking: [] })
  })

  it('"Explain this" for an agent move is its public line only, never its private reasoning', async () => {
    begin(mk(['human', 'agent', 'bot', 'bot']), fake(), 'quiet')
    session.set({ botsPaused: true })
    const t = getAgentTable()!
    t.thoughts.push({ seat: 1, turn: 1, kind: 'x', reason: 'PRIVATE-REASON-do-not-leak' })
    t.driver.record(1, 'PRIVATE-NOTE-do-not-leak', 'note')
    const quiet = explainAgentMove({ actor: 1, text: 'Benyon borrows £2.' })
    expect(quiet).toContain('Benyon borrows £2.')
    expect(quiet).toContain('said nothing')
    t.post(1, 'all', 'The Company needs cash; I am happy to lend.')
    const loud = explainAgentMove({ actor: 1, text: 'Benyon borrows £2.' })
    expect(loud).toContain('The Company needs cash')
    expect(loud).not.toContain('PRIVATE')
    expect(explainAgentMove({ actor: 0, text: 'Hastings does a thing.' })).toBe('Hastings does a thing.')
  })
})

describe('talking to the agents', () => {
  it('a person whispering to an agent opens its window; the answer arrives as chat (and a pass costs nothing but a poll)', async () => {
    begin(mk(['human', 'agent', 'agent', 'bot']), createFakeClient({ seed: 4, ...NO_FAULTS, passRate: 0 }), 'quiet')
    session.set({ botsPaused: true })
    const neg = currentNegotiation()!
    const polls = neg.stats.polls
    expect(sayAtTable('Benyon, will you back my plan for the Chairman?', 1, 0)).toBe(true)
    await waitFor(() => neg.stats.polls > polls && getAgentTable()!.chat.some((m) => m.from === 1), 8000, 'the agent to answer')
    const reply = getAgentTable()!.chat.find((m) => m.from === 1)!
    expect(visibleInUi(reply, 0, false) || reply.to === 'all' || reply.to === 0).toBe(true)
  })
})

describe('Crown two-player with an agent as the second person', () => {
  it('the agent plays its seat in the shared Crown game', async () => {
    const setup: NewGameSetup = { ...mk(['human', 'agent']), mode: 'two', difficulty: 'normal' }
    begin(setup, fake())
    expect(session.get().seatKinds).toEqual(['human', 'agent', 'crown'])
    await playHumans(() => session.get().actors.filter((a) => a === 1).length >= 8, 60000)
    expect(session.get().actors.filter((a) => a === 1).length).toBeGreaterThanOrEqual(8)
    expect(agentUi.get().stall).toBeNull()
  }, 90000)
})
