// Runtime polish of the LLM agents: windows model routing, effort chains for multi-step decisions, prose next to a tool call, note hygiene, the spend guard
// (estimate, soft budget, menu) and the strategy text that keeps the seats from all buying luxuries. Fake / scripted models only: no network, no cost.
import '../../engine/src/engine.js'
import { h } from 'preact'
import { renderToString } from 'preact-render-to-string'
import { afterEach, describe, expect, it } from 'vitest'
import { chooseAction, makeRng } from '../../engine/src/bot.js'
import { apply, isOver, legalActions, legalSideActions, newGame } from '../../engine/src/engine.js'
import type { GameState } from '../../engine/src/types.js'
import { createFakeClient, NO_FAULTS } from '../src/agents/fake_model.js'
import { applyNote } from '../src/agents/memory.js'
import {
  DEFAULT_SOFT_BUDGET, LOAD, PROFILES, WINDOW_MODEL, budgetFor, callUsd, estimateGame, estimateSeat, modelPrefs, setSoftBudget, setWindowsModel, windowModelOf,
} from '../src/agents/model_prefs.js'
import { cleanNote, substantive, tidyNotebook } from '../src/agents/note_clean.js'
import { makeTable } from '../src/agents/persona.js'
import { KIND_PLAYBOOK, STRATEGY_PLAYBOOK, systemKnowledge } from '../src/agents/prompts/index.js'
import { CHAIN_KNOB, DEFAULT_THINKING, MULTI_STEP, callShape, createAgentDriver, lowerKnob, thinkingFor } from '../src/agents/runtime.js'
import { newMemory } from '../src/agents/types.js'
import type { AgentModel, AgentSeatConfig, DecideHelpers, LlmClient, LlmContentBlock, LlmRequest, LlmResponse, TalkWindow } from '../src/agents/types.js'
import { describeDecision } from '../src/agents/view_text.js'
import { agentUi } from '../src/agents/driver_session.js'
import { SpendGuard, TableTalkSetting, WindowsModelSetting, haikuWindowRatio } from '../src/components/TableTalkSetting.js'
import { estimateCost } from '../src/components/AgentSetup.js'
import { talkSetting } from '../src/agents/talk_mode.js'
import type { NewGameSetup } from '../src/session.js'

// ───────────────────────────── helpers ─────────────────────────────
const SONNET: AgentModel = 'claude-sonnet-5-5'
const HAIKU: AgentModel = 'claude-haiku-5-5'
const cfg = (seed = 3) => ({ scenario: '1710', players: 4, seed }) as const
function seatsFor(model: AgentModel = SONNET, models: Partial<Record<number, AgentModel>> = {}): AgentSeatConfig[] {
  return makeTable(11, 4).map((persona, seat) => ({ seat, persona, model: models[seat] ?? model }))
}
function reach(pred: (s: GameState) => boolean, seed = 3, max = 3000): GameState {
  let s = newGame(cfg(seed))
  const rng = makeRng(seed + 1)
  for (let i = 0; i < max && !isOver(s); i++) {
    if (s.pending && pred(s)) return s
    s = apply(s, chooseAction(s, legalActions(s), rng)).state
  }
  throw new Error('predicate never held')
}
/** A bot game in which the same seat is Chairman on two different turns: the Chairman decision of the first turn and of a later one. */
function chairmanTwice(): { seat: number; first: GameState; later: GameState } {
  for (let seed = 1; seed <= 30; seed++) {
    let s = newGame(cfg(seed))
    const rng = makeRng(seed + 1)
    const seen = new Map<number, GameState>()
    for (let i = 0; i < 3000 && !isOver(s); i++) {
      if (s.pending?.kind === 'ops_chairman_action' && s.pending.player !== null) {
        const p = s.pending.player
        const prev = seen.get(p)
        if (prev && prev.turn < s.turn) return { seat: p, first: prev, later: s }
        if (!prev) seen.set(p, s)
      }
      s = apply(s, chooseAction(s, legalActions(s), rng)).state
    }
  }
  throw new Error('no game with the same Chairman twice')
}
const helpers = (over: Partial<DecideHelpers> = {}): DecideHelpers => ({ applySide: () => null, chat: [], actionCount: 0, ...over })
const resp = (content: LlmContentBlock[]): LlmResponse => ({
  content, stop_reason: content.some((b) => b.type === 'tool_use') ? 'tool_use' : 'end_turn', usage: { input_tokens: 1000, output_tokens: 50, cache_read_input_tokens: 20000, cache_creation_input_tokens: 0 }, ms: 1,
})
/** A client wrapped around the seeded fake model: records every request, and lets a test patch the tool input of an answer. */
function recording(patch?: (req: LlmRequest, n: number, input: Record<string, unknown>) => Record<string, unknown> | void, extraText?: (n: number) => string | null): LlmClient & { reqs: LlmRequest[] } {
  const fake = createFakeClient({ seed: 7, ...NO_FAULTS })
  const reqs: LlmRequest[] = []
  return {
    reqs,
    async call(req, o) {
      reqs.push(req)
      const r = await fake.call(req, o)
      const content = r.content.map((b) => (b.type === 'tool_use' && patch ? { ...b, input: { ...b.input, ...(patch(req, reqs.length, b.input) ?? {}) } } : b))
      const t = extraText?.(reqs.length)
      return { ...r, content: t ? [{ type: 'text' as const, text: t }, ...content] : content }
    },
  }
}
/** The answer object selecting what the rule bot would choose here. */
function botAnswer(s: GameState, seat: number): Record<string, unknown> {
  const options = legalActions(s).filter((a) => a.player === seat)
  const dt = describeDecision(s, seat, options, legalSideActions(s), { answerHelp: false })
  return dt.encode(chooseAction(s, options, makeRng(1))) as Record<string, unknown>
}
const textOf = (r: LlmRequest): string => r.messages.map((m) => (typeof m.content === 'string' ? m.content : JSON.stringify(m.content))).join('\n')
const win = (id = 'w1'): TalkWindow => ({ kind: 'addressed', id, reason: 'Someone said hello.' })

afterEach(() => {
  setWindowsModel('haiku')
  setSoftBudget(DEFAULT_SOFT_BUDGET)
})

// ───────────────────────────── windows model ─────────────────────────────
describe('windows model routing', () => {
  it('windows go to Haiku for every seat while decisions keep the seat model; "same" and the live getter both apply at once', async () => {
    const s = reach((st) => st.pending?.kind === 'family_action')
    const seat = s.pending!.player!
    let pref: AgentModel | undefined = WINDOW_MODEL
    const client = recording((req) => (req.label?.startsWith('decide') ? botAnswer(s, seat) : undefined))
    const driver = createAgentDriver({ seats: seatsFor(SONNET), client, retryBaseMs: 0, windowModelOf: () => pref })
    const options = legalActions(s).filter((a) => a.player === seat)
    await driver.decide(s, seat, options, legalSideActions(s), helpers())
    await driver.window(s, seat, win('a'), { ...helpers(), side: [] })
    pref = undefined // the menu switched to "Same as seat"
    await driver.window(s, seat, win('b'), { ...helpers(), side: [] })
    const models = client.reqs.map((r) => `${r.label?.split(':')[0]}:${r.model}`)
    expect(models).toEqual([`decide:${SONNET}`, `window:${WINDOW_MODEL}`, `window:${SONNET}`])
    // the Haiku window carries Haiku's call shape (thinking off, forced tool), not Sonnet's
    expect(client.reqs[1]!.thinking).toEqual({ type: 'disabled' })
    expect(client.reqs[1]!.tool_choice).toEqual({ type: 'tool', name: 'table_talk' })
    expect(client.reqs[2]!.thinking).toEqual({ type: 'adaptive' })
    // billed at the model that answered
    const u = driver.usage().bySeat[seat]!
    expect(u.usd).toBeGreaterThan(0)
  })
  it('the preference store: Haiku by default, persisted values are validated, the getter follows it', () => {
    expect(modelPrefs.get().windowsModel).toBe('haiku')
    expect(windowModelOf()).toBe(WINDOW_MODEL)
    setWindowsModel('same')
    expect(windowModelOf()).toBeUndefined()
    setWindowsModel('nonsense' as never)
    expect(modelPrefs.get().windowsModel).toBe('same')
    setWindowsModel('haiku')
    expect(WINDOW_MODEL).toBe('claude-haiku-5-5')
  })
})

// ───────────────────────────── multi-step decisions ─────────────────────────────
describe('multi-step decisions (Chairman allocation)', () => {
  it('the first call deliberates and writes STEPS; later calls run at effort low with that plan, and the plan stays out of the notebook', async () => {
    const s0 = reach((st) => st.pending?.kind === 'ops_chairman_action' && (st.pending.player ?? -1) >= 0)
    const seat = s0.pending!.player!
    const client = recording((_req, n, input) => (n === 1 ? { note: 'STEPS: Bombay 4, Madras 2, Bengal 1', ...(input.choice ? {} : {}) } : undefined))
    const driver = createAgentDriver({ seats: seatsFor(SONNET), client, retryBaseMs: 0, fakeHints: true })
    let s = s0
    let steps = 0
    while (s.pending?.kind === 'ops_chairman_action' && s.pending.player === seat && steps < 10) {
      const res = await driver.decide(s, seat, legalActions(s).filter((a) => a.player === seat), legalSideActions(s), helpers())
      s = apply(s, res.action).state
      steps++
    }
    const decided = client.reqs.filter((r) => r.label === 'decide:ops_chairman_action')
    expect(decided.length).toBeGreaterThanOrEqual(2)
    expect(decided[0]!.effort).toBe('medium') // HIGH_STAKES: the first call deliberates
    for (const r of decided.slice(1)) expect(r.effort).toBe(CHAIN_KNOB)
    expect(textOf(decided[0]!)).toContain('MULTI-STEP DECISION')
    expect(textOf(decided[0]!)).toContain('"STEPS: ..."')
    expect(textOf(decided[1]!)).toContain('step 2')
    expect(textOf(decided[1]!)).toContain('Bombay 4, Madras 2, Bengal 1')
    expect(driver.stats.chainSteps).toBe(decided.length - 1)
    // the plan lives with the chain, not in the standing notebook
    expect(driver.memory(seat).notebook).not.toContain('Bombay 4')
  })
  it('a new turn starts a new chain (full effort again); other kinds are not chains', async () => {
    const { seat, first, later } = chairmanTwice()
    const client = recording()
    const driver = createAgentDriver({ seats: seatsFor(SONNET), client, retryBaseMs: 0, fakeHints: true })
    let s = first
    while (s.pending?.kind === 'ops_chairman_action' && s.pending.player === seat) {
      const res = await driver.decide(s, seat, legalActions(s).filter((a) => a.player === seat), legalSideActions(s), helpers())
      s = apply(s, res.action).state
    }
    const before = client.reqs.length
    expect(before).toBeGreaterThanOrEqual(1)
    await driver.decide(later, seat, legalActions(later).filter((a) => a.player === seat), legalSideActions(later), helpers())
    expect(client.reqs[before]!.effort).toBe('medium')
    expect(textOf(client.reqs[before]!)).toContain('MULTI-STEP DECISION: the engine asks')
    expect(MULTI_STEP.test('ops_chairman_action')).toBe(true)
    expect(MULTI_STEP.test('family_action')).toBe(false)
    expect(MULTI_STEP.test('parl_vote')).toBe(false)
  })
  it('a chain step never thinks more than the seat policy (Haiku stays off)', () => {
    expect(lowerKnob(CHAIN_KNOB, thinkingFor(seatsFor(HAIKU)[0]!, 'ops_chairman_action'))).toBe('low')
    expect(lowerKnob(CHAIN_KNOB, DEFAULT_THINKING[HAIKU].base)).toBe('off')
    expect(lowerKnob(CHAIN_KNOB, 'medium')).toBe('low')
  })
})

// ───────────────────────────── call shape and prose ─────────────────────────────
describe('call shape and prose', () => {
  it('max_tokens ceilings are sized for the measured outputs and stay below the proxy limit', () => {
    for (const m of [SONNET, HAIKU]) for (const k of ['off', 'low', 'medium', 'high'] as const) {
      const c = callShape(m, k)
      expect(c.max_tokens).toBeGreaterThanOrEqual(1000)
      expect(c.max_tokens).toBeLessThanOrEqual(16000)
    }
    expect(callShape(SONNET, 'low').max_tokens).toBeLessThan(3000)
    expect(callShape(SONNET, 'medium').max_tokens).toBeLessThan(5500)
    expect(callShape(SONNET, 'low').canForce).toBe(false)
  })
  it('every decision request ends with the tool-only instruction; prose next to the tool call is counted and ignored', async () => {
    const s = reach((st) => st.pending?.kind === 'family_action')
    const seat = s.pending!.player!
    const client = recording((req) => (req.label?.startsWith('decide') ? botAnswer(s, seat) : undefined), () => 'I will think about this at length before choosing.')
    const driver = createAgentDriver({ seats: seatsFor(SONNET), client, retryBaseMs: 0 })
    const res = await driver.decide(s, seat, legalActions(s).filter((a) => a.player === seat), legalSideActions(s), helpers())
    expect(res.fallback).toBeNull()
    expect(driver.stats.prose).toBe(1)
    expect(textOf(client.reqs[0]!)).toContain('Reply with the tool call only: no sentence before or after it')
    // the prose never reaches the table or the notebook
    expect(JSON.stringify(res)).not.toContain('think about this at length')
  })
  it('Haiku requests carry the note discipline line, Sonnet requests do not', async () => {
    const s = reach((st) => st.pending?.kind === 'family_action')
    const seat = s.pending!.player!
    for (const [model, has] of [[HAIKU, true], [SONNET, false]] as const) {
      const client = recording((req) => (req.label?.startsWith('decide') ? botAnswer(s, seat) : undefined))
      const driver = createAgentDriver({ seats: seatsFor(model), client, retryBaseMs: 0 })
      await driver.decide(s, seat, legalActions(s).filter((a) => a.player === seat), legalSideActions(s), helpers())
      expect(textOf(client.reqs[0]!).includes('Notes: write one only when your plan changes')).toBe(has)
    }
  })
})

// ───────────────────────────── note hygiene ─────────────────────────────
describe('note hygiene', () => {
  it('strips repeated turn prefixes, stat parentheticals and board restatements; keeps promises and stances', () => {
    expect(cleanNote('T2: T2: Declined the alliance. TOLD Player 1 I back him; I will not.')).toBe('Declined the alliance. TOLD Player 1 I back him. I will not.')
    expect(cleanNote('T1: bought luxury (VP 2, cash 4). Player 0 leads projection (7). Watch P0 (leader projected 7).')).toBe('Watch P0.')
    expect(cleanNote('OWED: Player 3 owes me 5 from T2')).toBe('OWED: Player 3 owes me 5 from T2.')
    // a number that carries the reason stays
    expect(cleanNote('PLAN: seek share slot1 (Debt 3 converts). Cash 7 after luxury.')).toBe('PLAN: seek share slot1 (Debt 3 converts)')
    expect(cleanNote('T3: converts with Debt 3')).toBe('Converts with Debt 3.')
  })
  it('drops clauses the notebook already says, and a note with nothing new', () => {
    const m = newMemory()
    applyNote(m, cleanNote('Stay friendly with P1 Chairman. Keep cash for T2 retirements/upkeep.', m.notebook), 2)
    const again = cleanNote('Keep cash for T3 retirements and upkeep. Stay friendly with P1 Chairman.', m.notebook)
    expect(again).toBe('')
    const more = cleanNote('Keep cash for T3 retirements. P2 asked for a loan; I refused.', m.notebook)
    expect(more).toBe('P2 asked for a loan. I refused.')
  })
  it('a routine note after a window that ended in a pass is dropped unless it holds a plan or a stance', () => {
    expect(cleanNote('T2: Player 0 deciding DoT transfers; no table talk aimed at me. Passed. Plan unchanged.', '', { routineOk: false })).toBe('')
    expect(cleanNote('Player 3 asked for a loan; I refused.', '', { routineOk: false })).toContain('refused')
    expect(cleanNote('PLAN: stay honest broker', '', { routineOk: false })).toBe('PLAN: stay honest broker')
    expect(substantive('I promise to repay')).toBe(true)
    expect(substantive('Bombay treasury 4')).toBe(false)
  })
  it('tidyNotebook repairs "T2: T2:" in a loaded notebook and drops repeated lines; the plan line is untouched', () => {
    const out = tidyNotebook('PLAN: x (VP 3)\nT2: T2: foo bar baz. Keep cash for upkeep\nT3: T3: Keep cash for T3 upkeep. New thing here')
    expect(out).toBe('PLAN: x (VP 3)\nT2: foo bar baz. Keep cash for upkeep.\nT3: New thing here.')
  })
  it('never throws on junk', () => {
    for (const j of ['', '   ', '(((', 'T1:', '£', '.'.repeat(500), 'PLAN:', '\n\n']) {
      expect(() => cleanNote(j, 'PLAN: a\nT1: b')).not.toThrow()
      expect(() => tidyNotebook(j)).not.toThrow()
    }
  })
  it('the driver stores cleaned notes: no doubled prefix, Haiku routine notes dropped, a window pass note dropped', async () => {
    const s = reach((st) => st.pending?.kind === 'family_action')
    const seat = s.pending!.player!
    const make = (model: AgentModel, note: string) => {
      const client = recording((req) => (req.label?.startsWith('decide') ? { ...botAnswer(s, seat), note } : undefined))
      return { client, driver: createAgentDriver({ seats: seatsFor(model), client, retryBaseMs: 0 }) }
    }
    const opts = legalActions(s).filter((a) => a.player === seat)
    const sonnet = make(SONNET, 'T2: T2: Told P3 I back him (a lie). Cash 4 after luxury.')
    await sonnet.driver.decide(s, seat, opts, legalSideActions(s), helpers())
    const nb = sonnet.driver.memory(seat).notebook
    expect(nb).not.toContain('T2: T2:')
    expect(nb).toContain('Told P3 I back him')
    expect(nb).not.toContain('Cash 4')
    expect(sonnet.driver.stats.notesCleaned).toBe(1)
    const haiku = make(HAIKU, 'T2: Bombay treasury 4. Chose the shipyard.')
    await haiku.driver.decide(s, seat, opts, legalSideActions(s), helpers())
    expect(haiku.driver.memory(seat).notebook).toBe('')
    expect(haiku.driver.stats.notesDropped).toBe(1)
    // a window pass with a routine note
    const wclient = recording((req) => (req.label?.startsWith('window') ? { act: 'pass', utterances: [], deals: [], offer_replies: [], notebook_note: 'T2: Passed, nothing to say.' } : undefined))
    const wdriver = createAgentDriver({ seats: seatsFor(SONNET), client: wclient, retryBaseMs: 0 })
    const r = await wdriver.window(s, seat, win(), { ...helpers(), side: [] })
    expect(r.act).toBe('pass')
    expect(wdriver.memory(seat).notebook).toBe('')
  })
  it('importMemory tidies a saved notebook', () => {
    const driver = createAgentDriver({ seats: seatsFor(SONNET), client: recording(), retryBaseMs: 0 })
    const mem = { ...newMemory(), notebook: 'PLAN: go\nT2: T2: one two three. Keep cash\nT3: T3: Keep cash for T3. Other thing' }
    driver.importMemory({ 0: mem })
    expect(driver.memory(0).notebook).toBe('PLAN: go\nT2: one two three. Keep cash.\nT3: Other thing.')
  })
})

// ───────────────────────────── spend guard ─────────────────────────────
describe('cost estimate and soft budget', () => {
  it('comes from prices.json: Haiku seats and Haiku windows are much cheaper, lively costs more, longer scenarios more', () => {
    const ratio = callUsd(SONNET, PROFILES.window[SONNET]) / callUsd(HAIKU, PROFILES.window[HAIKU])
    expect(ratio).toBeGreaterThan(10)
    expect(haikuWindowRatio()).toBeCloseTo(ratio, 6)
    const sonnetSame = estimateSeat(SONNET, 'normal', 'same')
    const sonnetHaikuWin = estimateSeat(SONNET, 'normal', 'haiku')
    expect(sonnetHaikuWin).toBeLessThan(sonnetSame)
    expect(estimateSeat(HAIKU, 'normal', 'haiku')).toBeLessThan(sonnetHaikuWin / 5)
    expect(estimateSeat(SONNET, 'lively', 'same')).toBeGreaterThan(estimateSeat(SONNET, 'quiet', 'same'))
    expect(estimateSeat(SONNET, 'normal', 'haiku', 'long_1710')).toBeGreaterThan(sonnetHaikuWin)
    const e = estimateGame({ models: [SONNET, SONNET, HAIKU, HAIKU], talk: 'normal', windowsModel: 'haiku' })
    expect(e.total).toBeCloseTo(e.perSeat.reduce((a, b) => a + b, 0), 9)
    expect(e.allSonnet).toBeGreaterThan(e.total)
    expect(e.allHaiku).toBeLessThan(e.total)
    expect(e.lo).toBeLessThan(e.total)
    expect(e.hi).toBeGreaterThan(e.total)
    // a whole all-Sonnet game with Haiku windows stays in the range the review measured (single digits of dollars)
    const four = estimateGame({ models: [SONNET, SONNET, SONNET, SONNET], talk: 'normal', windowsModel: 'haiku' })
    expect(four.total).toBeGreaterThan(3)
    expect(four.total).toBeLessThan(12)
    expect(LOAD.windows.quiet).toBeLessThan(LOAD.windows.normal)
  })
  it('Setup estimate follows the seats, the talk mode and the windows model', () => {
    const setup = (models: AgentModel[]): NewGameSetup => ({
      scenario: '1710', mode: 'std', difficulty: 'normal', seed: 1, draftSetup: false, crownRandomDeal: false,
      seats: models.map((m, i) => ({ name: 'S' + i, kind: 'agent' as const, agent: { model: m } })),
    })
    const a = estimateCost(setup([SONNET, SONNET, SONNET, SONNET]), 'normal')!
    const b = estimateCost(setup([HAIKU, HAIKU, HAIKU, HAIKU]), 'normal')!
    expect(a.total).toBeGreaterThan(b.total * 5)
    expect(a.allHaiku).toBeCloseTo(b.total, 6)
    setWindowsModel('same')
    expect(estimateCost(setup([SONNET, SONNET, SONNET, SONNET]), 'normal')!.total).toBeGreaterThan(a.total)
    expect(estimateCost({ ...setup([SONNET]), agentFake: true }, 'normal')).toBeNull()
  })
  it('there is no spending cap: budgetFor never limits (the user never asked for one)', () => {
    for (const soft of [2, 5, 10, 14, 17]) {
      const b = budgetFor(soft)
      expect(b.softUsd).toBe(Number.POSITIVE_INFINITY)
      expect(b.hardUsd).toBe(Number.POSITIVE_INFINITY)
    }
  })
  it('the menu shows the spend so far and the windows model next to Table talk (and nothing without agents)', () => {
    talkSetting.set({ agents: true })
    const html = renderToString(h(TableTalkSetting, {}))
    expect(html).toContain('Table talk')
    expect(html).toContain('data-testid="spend-guard"')
    expect(html).not.toContain('Soft budget')
    expect(html).toContain('Windows model')
    expect(html).toContain('Haiku 5.5 (default')
    expect(html).toMatch(/so far this game/)
    expect(renderToString(h(WindowsModelSetting, {}))).toContain('Same as seat')
    const spent = { ...agentUi.get().usage }
    agentUi.set({ usage: { total: { inTok: 0, outTok: 0, cacheRead: 0, cacheWrite: 0, usd: 9 }, bySeat: {} } })
    expect(renderToString(h(SpendGuard, {}))).toContain('ag-spend ok')
    agentUi.set({ usage: spent, budget: budgetFor(DEFAULT_SOFT_BUDGET) })
    talkSetting.set({ agents: false })
    expect(renderToString(h(TableTalkSetting, {}))).toBe('')
    talkSetting.set({ agents: true })
  })
})

// ───────────────────────────── strategy text ─────────────────────────────
describe('strategic variety text', () => {
  it('no longer calls the luxury the default best purchase, and teaches engines by temperament', () => {
    expect(STRATEGY_PLAYBOOK).not.toContain('Usually the best plain VP purchase')
    // company_awareness: section K is now a persona-neutral decision framework by situation (the persona text supplies the slant), keyed to the Company risk level
    expect(STRATEGY_PLAYBOOK).toContain('## K. The family action: a decision framework')
    for (const w of ['Company in danger or failing', 'persona supplies the slant', 'do not copy the other seats']) expect(STRATEGY_PLAYBOOK).toContain(w)
    const fam = KIND_PLAYBOOK.family_action!
    expect(fam).toContain('ONE action a turn')
    expect(fam).toContain('builds nothing')
    for (const w of ['seek_share', 'enlist_officer', 'shipyard', 'workshop', 'writers']) expect(fam).toContain(w)
    expect(systemKnowledge()).toContain('With T = 1 or 2 engines cannot repay')
  })
  it('stays rules-accurate on the numbers it quotes', () => {
    const fam = KIND_PLAYBOOK.family_action!
    // prices and effects as the rules digest states them
    expect(fam).toContain('shipyard £2')
    expect(fam).toContain('workshop £5')
    expect(fam).toContain('+2 VP for £4')
    expect(STRATEGY_PLAYBOOK).toMatch(/loot £4 per tower/)
  })
})

// ───────────────────────────── the session wiring ─────────────────────────────
describe('session wiring (driver_session.ts)', () => {
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
  async function until(cond: () => boolean, ms = 8000, what = 'condition'): Promise<void> {
    const end = Date.now() + ms
    while (!cond()) {
      if (Date.now() > end) throw new Error('timed out waiting for ' + what)
      await sleep(5)
    }
  }
  it('windows are asked of Haiku by default and of the seat model after the switch, decisions keep the seat model', async () => {
    const { startAgentSession, getAgentTable } = await import('../src/agents/driver_session.js')
    const { startGame, leaveGame, session } = await import('../src/session.js')
    const { setTableTalkMode } = await import('../src/agents/talk_mode.js')
    const client = recording()
    setTableTalkMode('lively')
    session.set({ botDelayMs: 20, botsPaused: false })
    const stop = startAgentSession({ client, table: { driver: { fakeHints: true, retryBaseMs: 0, maxAttempts: 2, apiRetries: 0 } } })
    try {
      startGame({
        scenario: '1710', mode: 'std', difficulty: 'normal', seed: 31, draftSetup: false, crownRandomDeal: false,
        seats: ['Hastings', 'Benyon', 'Walsh', 'Larkins'].map((name, i) => ({ name, kind: i < 2 ? ('agent' as const) : ('bot' as const), family: name.toLowerCase(), ...(i < 2 ? { agent: { model: SONNET } } : {}) })),
      })
      await until(() => client.reqs.some((r) => r.label?.startsWith('window')) && client.reqs.some((r) => r.label?.startsWith('decide')), 8000, `a window and a decision (saw ${client.reqs.map((r) => r.label).join(',')}; stall=${JSON.stringify(agentUi.get().stall)} pending=${session.get().state?.pending?.kind})`)
      session.set({ botsPaused: true }) // hold the game while the settings change
      const w1 = client.reqs.filter((r) => r.label?.startsWith('window'))
      expect(w1.every((r) => r.model === WINDOW_MODEL)).toBe(true)
      expect(client.reqs.filter((r) => r.label?.startsWith('decide')).every((r) => r.model === SONNET)).toBe(true)
      // no spending cap anywhere
      expect(getAgentTable()!.budget.hardUsd).toBe(Number.POSITIVE_INFINITY)
      // "Same as seat" applies to the next window
      setWindowsModel('same')
      await sleep(150) // calls already in flight finish
      const seen = client.reqs.length
      session.set({ botsPaused: false })
      await until(() => client.reqs.slice(seen).some((r) => r.label?.startsWith('window')), 8000, `a window after the switch (calls ${client.reqs.length}, guard ${agentUi.get().guard}, spent ${agentUi.get().usage.total.usd}, pending ${session.get().state?.pending?.kind}, over ${session.get().state ? isOver(session.get().state!) : '-'})`)
      expect(client.reqs.slice(seen).filter((r) => r.label?.startsWith('window')).every((r) => r.model === SONNET)).toBe(true)
    } finally {
      stop()
      leaveGame()
      session.set({ botsPaused: false, botDelayMs: 450 })
      setTableTalkMode('normal')
    }
  }, 20000)
})
