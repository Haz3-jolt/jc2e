// flow_friction (NOTES/flow_friction.md): fewer confirmations. Lone-option decisions are taken by the table after a beat (Undo steps over them), every committed human move
// shows an Undo toast that really rewinds exactly that move (a whole batch included), board hotspots commit with ONE click, the few real confirmations ask in the same toast,
// and the Guide is one line by default. Real games (engine + session), no fake model.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderToString } from 'preact-render-to-string'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { legalActions } from '../../engine/src/engine.js'
import type { Action, GameConfig, GameState } from '../../engine/src/types.js'
import { Guide, restates } from '../src/components/Guide.js'
import {
  AUTO_BEAT_MS, AUTO_CHAIN_MS, addAutoAdvanceBlocker, answerConfirm, askConfirm, autoPrefs, commitNote, dismissToast, loneOption, setAutoAdvance, startAutoAdvance, undoFromToast, undoToast, watchSession,
} from '../src/lib/autoadvance.js'
import { effectiveLevel, guidePrefs } from '../src/lib/guide/index.js'
import { act, actAuto, batch, defaultSetup, isAutoStep, loadState, session, startGame, undo, type NewGameSetup } from '../src/session.js'
import { allocationNote, placeCoin } from '../src/views/ops_chairman.js'
import { clickAnchor } from '../src/views/table_targets.js'
import { VIEWS } from '../src/views/registry.js'
import '../src/views/index.js'

const fx = (name: string) => JSON.parse(readFileSync(join(import.meta.dirname, '../fixtures', name), 'utf8')) as { kind: string; state: GameState; config: GameConfig }
const loadFx = (name: string) => {
  const d = fx(name)
  loadState(d.state, d.config)
  session.set({ botsPaused: false })
  return d
}
/** four seats, all at the table (a person each): every action is a human one */
const humans = (): NewGameSetup => ({ ...defaultSetup(), seed: 4242, seats: defaultSetup().seats.map((s) => ({ ...s, kind: 'human' as const, agent: undefined })) })

beforeEach(() => { vi.useFakeTimers(); setAutoAdvance(true); undoToast.set({ item: null }) })
afterEach(() => { vi.useRealTimers(); undoToast.set({ item: null }) })

describe('a decision with one legal option is taken by the table', () => {
  it('loneOption: exactly one option of a person, nothing else', () => {
    loadFx('london_retire-1.json') // only "Don't retire"
    expect(loneOption(session.get())).toMatchObject({ type: 'skip_retirement' })
    loadFx('family_action-1.json')
    expect(session.get().options.length).toBeGreaterThan(1)
    expect(loneOption(session.get())).toBeNull()
    loadFx('london_retire-1.json')
    const k = session.get().seatKinds.map((x, i) => (i === session.get().state!.pending!.player ? 'bot' : x)) as never
    session.set({ seatKinds: k })
    expect(loneOption(session.get())).toBeNull() // a bot / agent seat is never played by this
    loadFx('london_retire-1.json')
    const st = session.get().state!
    session.set({ state: { ...st, pending: { ...st.pending!, kind: 'crown_favor' } } })
    expect(loneOption(session.get())).toBeNull() // the Crown's favor window is where a person trades
  })

  it('after the visible beat the lone option is applied, marked as the table\'s own step', () => {
    loadFx('london_retire-1.json')
    const stop = startAutoAdvance()
    vi.advanceTimersByTime(AUTO_BEAT_MS - 40)
    expect(session.get().actions.length).toBe(0) // the beat is visible: it is not instant
    vi.advanceTimersByTime(120)
    expect(session.get().actions.length).toBe(1)
    expect(session.get().actions[0]).toMatchObject({ type: 'skip_retirement' })
    expect(isAutoStep(0)).toBe(true)
    stop()
  })

  it('waits while the replay runs, while the bots are paused and while a Wait holds the table; off means off', () => {
    loadFx('london_retire-1.json')
    session.set({ botsPaused: true })
    const stop = startAutoAdvance()
    vi.advanceTimersByTime(AUTO_BEAT_MS + 800)
    expect(session.get().actions.length).toBe(0)
    session.set({ botsPaused: false })
    let hold = true
    const off = addAutoAdvanceBlocker(() => hold)
    vi.advanceTimersByTime(1000)
    expect(session.get().actions.length).toBe(0)
    hold = false
    vi.advanceTimersByTime(300)
    expect(session.get().actions.length).toBe(1)
    off()
    stop()
    loadFx('london_retire-1.json')
    setAutoAdvance(false)
    const stop2 = startAutoAdvance()
    vi.advanceTimersByTime(3000)
    expect(session.get().actions.length).toBe(0)
    expect(autoPrefs.get().on).toBe(false)
    stop2()
  })

  it('a chain of lone steps runs quicker than the first one', () => {
    expect(AUTO_CHAIN_MS).toBeLessThan(AUTO_BEAT_MS)
  })

  it('Undo steps over steps the table took by itself and goes back to the player\'s own move', () => {
    startGame(humans())
    act(session.get().options[0]!)
    act(session.get().options[0]!)
    const mine = session.get().actions.length
    act(session.get().options[0]!) // the player's own move
    // ... then two steps the table takes by itself (any legal action stands in for a lone option here: the marking is what is tested)
    expect(actAuto(session.get().options[0]!)).toBe(true)
    expect(actAuto(session.get().options[0]!)).toBe(true)
    expect(isAutoStep(mine + 1) && isAutoStep(mine + 2) && !isAutoStep(mine)).toBe(true)
    undo()
    // the two forced steps AND the player's move are gone: Undo did not stay on a forced step (which would only re-advance by itself)
    expect(session.get().actions.length).toBe(mine)
    expect(isAutoStep(mine + 1)).toBe(false)
  })
})

describe('the undo toast', () => {
  it('a human move opens it; Undo takes back exactly that move', () => {
    startGame(humans())
    const stop = watchSession()
    act(session.get().options[0]!)
    act(session.get().options[0]!)
    const n = session.get().actions.length
    act(session.get().options[0]!)
    const it1 = undoToast.get().item
    expect(it1?.kind).toBe('did')
    expect(it1 && it1.kind === 'did' ? it1.i0 : -1).toBe(n)
    expect(it1 && it1.kind === 'did' ? it1.label : '').toMatch(/\S/)
    expect(undoFromToast()).toBe(true)
    expect(session.get().actions.length).toBe(n)
    const it2 = undoToast.get().item
    expect(it2?.kind).toBe('undone')
    expect(it2 && it2.kind === 'undone' ? it2.label : '').toMatch(/^Undone: /)
    stop()
  })

  it('one click that plays several engine steps is ONE toast and ONE Undo', () => {
    startGame(humans())
    const stop = watchSession()
    act(session.get().options[0]!)
    const n = session.get().actions.length
    commitNote('Did three things in one click')
    batch(() => { act(session.get().options[0]!); act(session.get().options[0]!); act(session.get().options[0]!) })
    expect(session.get().actions.length).toBe(n + 3)
    const it = undoToast.get().item
    expect(it?.kind).toBe('did')
    expect(it && it.kind === 'did' ? it.label : '').toBe('Did three things in one click')
    expect(it && it.kind === 'did' ? it.n : 0).toBe(n + 3)
    expect(undoFromToast()).toBe(true)
    expect(session.get().actions.length).toBe(n) // the whole batch, not one step of it
    stop()
  })

  it('the table\'s own steps and the other seats\' moves do not open it', () => {
    startGame({ ...humans(), seats: humans().seats.map((s, i) => ({ ...s, kind: i === 0 ? ('human' as const) : ('bot' as const) })) })
    const stop = watchSession()
    // seat 0 acts once as a person; then the pending decision belongs to someone else for a while
    let guard = 0
    while (session.get().state?.pending && session.get().seatKinds[session.get().state!.pending!.player!] === 'human' && guard++ < 3) act(session.get().options[0]!)
    undoToast.set({ item: null })
    guard = 0
    while (session.get().state?.pending && session.get().seatKinds[session.get().state!.pending!.player!] === 'bot' && guard++ < 40) act(session.get().options[0]!)
    expect(guard).toBeGreaterThan(0)
    expect(undoToast.get().item).toBeNull()
    stop()
  })

  it('a loaded or restarted game clears it, and an Undo from elsewhere says "Undone"', () => {
    startGame(humans())
    const stop = watchSession()
    act(session.get().options[0]!)
    expect(undoToast.get().item?.kind).toBe('did')
    undo() // the Undo button of the top bar / the decision panel
    expect(undoToast.get().item?.kind).toBe('undone')
    act(session.get().options[0]!)
    startGame(humans())
    expect(undoToast.get().item).toBeNull()
    stop()
  })

  it('does nothing when the move is no longer in the history', () => {
    startGame(humans())
    const stop = watchSession()
    act(session.get().options[0]!)
    const it = undoToast.get().item
    expect(it?.kind).toBe('did')
    stop()
    session.set({ actions: [] }) // as after a reload that dropped it
    expect(undoFromToast()).toBe(false)
    expect(undoToast.get().item).toBeNull()
  })

  it('a confirmation asks in the toast: nothing happens until Yes; Cancel, a new decision and the clock drop it', () => {
    startGame(humans())
    const stop = watchSession()
    const yes = vi.fn()
    askConfirm({ label: 'Retire onto Prize 3?', confirm: 'Retire', onConfirm: yes })
    expect(undoToast.get().item?.kind).toBe('confirm')
    answerConfirm(false)
    expect(yes).not.toHaveBeenCalled()
    expect(undoToast.get().item).toBeNull()
    askConfirm({ label: 'again', onConfirm: yes })
    answerConfirm(true)
    expect(yes).toHaveBeenCalledTimes(1)
    askConfirm({ label: 'stale', onConfirm: yes })
    act(session.get().options[0]!) // the game moves on
    expect(undoToast.get().item?.kind === 'confirm' ? 'still' : 'gone').toBe('gone')
    askConfirm({ label: 'dismissed', onConfirm: yes })
    dismissToast()
    expect(yes).toHaveBeenCalledTimes(1)
    stop()
  })
})

describe('one click on the board commits', () => {
  it('the Chairman\'s split pays out by itself when the last coin of the Balance is placed', () => {
    expect(placeCoin({}, 'president_madras', 3)).toEqual({ plan: { president_madras: 1 }, full: false })
    expect(placeCoin({ president_madras: 1 }, 'president_bengal', 3).full).toBe(false)
    const last = placeCoin({ president_madras: 1, president_bengal: 1 }, 'president_madras', 3)
    expect(last.full).toBe(true)
    expect(last.plan).toEqual({ president_madras: 2, president_bengal: 1 })
    expect(allocationNote(last.plan)).toBe('Paid out £3: Madras £2, Bengal £1')
  })

  it('a vote is cast from the Votes track with one click (no "select, then press the button")', () => {
    const d = loadFx('parl_vote-1.json')
    const acts: Action[] = []
    const r = VIEWS[d.kind]!({ state: session.get().state!, pending: session.get().state!.pending!, options: session.get().options, act: (a) => { acts.push(a); return true }, viewer: null })
    renderToString(<>{r.node}</>)
    const sup = session.get().state!.parliament.current!.support
    let hit = ''
    for (let n = -10; n <= 10 && !hit; n++) if (clickAnchor(`tracks.votes.${n}`)) hit = `tracks.votes.${n}`
    expect(hit).not.toBe('')
    expect(acts.length).toBe(1) // the click IS the vote
    const n = Number(hit.slice('tracks.votes.'.length))
    expect(acts[0]).toMatchObject({ type: 'parl_vote', side: n > sup ? 'for' : 'against' })
    expect(undoToast.get().item?.kind === 'confirm').toBe(false) // a small vote is not "all your cash"
  })

  it('spending ALL your cash on one vote asks first; a smaller vote does not', () => {
    const d = fx('parl_vote-1.json')
    d.state.players[d.state.pending!.player!]!.cash = 4 // £1 a vote: 4 votes = everything
    loadState(d.state, d.config)
    const st = session.get().state!
    const acts: Action[] = []
    renderToString(<>{VIEWS[d.kind]!({ state: st, pending: st.pending!, options: session.get().options, act: (a) => { acts.push(a); return true }, viewer: null }).node}</>)
    const sup = st.parliament.current!.support
    expect(clickAnchor(`tracks.votes.${sup + 4}`)).toBe(true) // 4 votes for the law
    expect(acts.length).toBe(0)
    expect(undoToast.get().item?.kind).toBe('confirm')
    answerConfirm(true)
    expect(acts.length).toBe(1)
    expect(acts[0]).toMatchObject({ type: 'parl_vote', side: 'for', cash: 4 })
    expect(clickAnchor(`tracks.votes.${sup + 2}`)).toBe(true) // 2 votes: just cast
    expect(acts.length).toBe(2)
  })
})

describe('the Guide is one line by default', () => {
  it('auto = Brief for everybody; an explicit choice wins', () => {
    expect(effectiveLevel({ on: true, collapsed: false, level: 'auto' }, false)).toBe('brief')
    expect(effectiveLevel({ on: true, collapsed: false, level: 'auto' }, true)).toBe('brief')
    expect(effectiveLevel({ on: true, collapsed: false, level: 'full' }, false)).toBe('full')
  })
  it('it does not say again what the decision card says', () => {
    expect(restates('Allocate the Company Balance across the office treasuries.', 'Allocate the Balance across the office treasuries', 'The Chairman')).toBe(true)
    expect(restates('Spreading the money evenly keeps every office able to act.', 'Allocate the Balance', 'The Chairman')).toBe(false)
    expect(restates('Go.', 'anything')).toBe(false)
  })
  it('the compact (table) card in Brief drops the road of phases; More brings it back', () => {
    guidePrefs.set({ on: true, collapsed: false, level: 'auto' })
    loadFx('ops_chairman_action-1.json')
    const compact = renderToString(<Guide compact />)
    expect(compact).toContain('gd-brief')
    expect(compact).not.toContain('gd-road')
    guidePrefs.set({ on: true, collapsed: false, level: 'full' })
    expect(renderToString(<Guide compact />)).toContain('gd-road')
    guidePrefs.set({ on: true, collapsed: false, level: 'auto' })
  })
})
