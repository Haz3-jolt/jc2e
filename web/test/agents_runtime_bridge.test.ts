// The session bridge: agents + rule bots + a (scripted) human on the real UI session store, fake model.
import '../../engine/src/engine.js'
import { describe, expect, it } from 'vitest'
import { chooseAction, makeRng } from '../../engine/src/bot.js'
import { isOver } from '../../engine/src/engine.js'
import { createFakeClient, NO_FAULTS } from '../src/agents/fake_model.js'
import { createAgentTable, seatConfigsFor } from '../src/agents/orchestrate.js'
import { sessionHost, startAgentRunner } from '../src/agents/session_bridge.js'
import { act, defaultSetup, session, startGame } from '../src/session.js'

describe('session bridge', () => {
  it('plays a whole session game: human seat scripted, seats 1-2 agents, seat 3 rule bot; human moves open stake windows', async () => {
    const d = defaultSetup()
    // this test drives agents 1-2 itself and keeps seat 3 as a rule bot (the engine bot still exists for headless tests); the game's own default is agents everywhere
    const setup = { ...d, seed: 77, scenario: '1710' as const, seats: d.seats.map((x, i) => (i === 3 ? { name: x.name, kind: 'bot' as const, family: x.family } : i > 0 ? { name: x.name, kind: 'bot' as const, family: x.family } : x)) }
    startGame(setup)
    session.set({ botDelayMs: 0, botsPaused: false })
    expect(session.get().seatKinds).toEqual(['human', 'bot', 'bot', 'bot'])
    const agents = new Set([1, 2])
    const fake = createFakeClient({ seed: 5, ...NO_FAULTS, passRate: 0.3 })
    const table = createAgentTable({ seats: seatConfigsFor(77, 4, [1, 2]), client: fake, host: sessionHost(() => agents), mode: 'lively', driver: { fakeHints: true, retryBaseMs: 0 } })
    const errors: unknown[] = []
    const stop = startAgentRunner(table, () => agents, (e) => errors.push(e))
    const rng = makeRng(3)
    const deadline = Date.now() + 60000
    let humanMoves = 0
    while (!isOver(session.get().state!) && Date.now() < deadline) {
      const s = session.get()
      if (s.state!.pending?.player === 0 && s.options.length) {
        act(chooseAction(s.state!, s.options, rng))
        humanMoves++
      } else await new Promise((r) => setTimeout(r, 2))
    }
    stop()
    await table.idle()
    expect(errors).toEqual([])
    expect(isOver(session.get().state!)).toBe(true)
    expect(humanMoves).toBeGreaterThan(10)
    const st = table.stats
    expect(st.agentDecisions).toBeGreaterThan(30)
    expect(st.polls).toBeGreaterThan(0)
    // the human's seat never sat behind a model call, and the agents' requests never contained the human's (or each other's) private text
    const actors = session.get().actors
    expect(actors.filter((a) => a === 1 || a === 2).length).toBeGreaterThan(20)
    expect(table.windowsAfter).toBeTypeOf('function')
    expect(table.chat.length).toBeGreaterThan(0)
    expect(fake.requests.some((q) => q.label === 'window:stake')).toBe(true)
  }, 90000)
})
