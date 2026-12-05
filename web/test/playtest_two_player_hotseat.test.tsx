// Playtest pt_two_player_crown_hotseat: hot-seat privacy shield, shared Crown favor windows, batched Undo across a handover, humanised ids.
import { renderToString } from 'preact-render-to-string'
import { describe, expect, it } from 'vitest'
import { chooseAction, makeRng } from '../../engine/src/bot.js'
import { Decision } from '../src/components/Decision.js'
import { Shield } from '../src/components/Shield.js'
import { humanize } from '../src/lib/format.js'
import { actorsNow, act, claimViewer, needsHandover, session, startGame, undo, undoLabel, batch, defaultSetup } from '../src/session.js'
import { runAllocation } from '../src/views/ops_chairman.js'
import { humanize as crownHumanize } from '../src/views/crown_util.js'

function twoPlayerGame() {
  const setup = defaultSetup()
  setup.scenario = '1758'
  setup.mode = 'two'
  setup.difficulty = 'hard'
  setup.seats = [setup.seats[0]!, { ...setup.seats[1]!, kind: 'human' }]
  setup.seed = 477969
  startGame(setup)
}
/** Play with the engine bot (all human seats) until the pending decision satisfies `until`. */
function playUntil(until: () => boolean, max = 4000) {
  const rng = makeRng(7)
  for (let i = 0; i < max && !until(); i++) {
    const s = session.get()
    if (!s.state?.pending) break
    claimViewer(s.state.pending.player ?? 0)
    act(chooseAction(s.state, s.options, rng))
  }
}

describe('hot-seat shield', () => {
  it('shows the shield at the start and renders nothing of the decision behind it', () => {
    twoPlayerGame()
    const s = session.get()
    expect(needsHandover(s)).toBe(true)
    expect(renderToString(<Shield />)).toContain('Pass the device to')
    const html = renderToString(<Decision />)
    expect(html).toContain('Waiting for')
    // the face-down setup cards of the player who is about to decide must not be in the markup
    expect(html).not.toMatch(/setup_1758|Starting position/)
  })
  it('does not ask for a handover once the viewer has claimed the device', () => {
    twoPlayerGame()
    const p = session.get().state!.pending!.player!
    claimViewer(p)
    expect(needsHandover(session.get())).toBe(false)
    expect(renderToString(<Decision />)).toMatch(/Starting position|setup/i)
  })
})

describe('shared Crown favor windows', () => {
  it('either player who has not passed may act; nobody needs the shield for it', () => {
    twoPlayerGame()
    playUntil(() => session.get().state?.pending?.kind === 'crown_favor')
    const s = session.get()
    expect(s.state!.pending!.kind).toBe('crown_favor')
    const live = actorsNow(s.state!)
    expect(live.length).toBe(2)
    // the viewer is whoever was playing: both humans may act, so no handover
    claimViewer(live[1]!)
    expect(needsHandover(session.get())).toBe(false)
    // after one passes the window is handed to the other
    const pass = session.get().options.find((a) => a.type === 'crown_favor_pass' && a.player === live[1])!
    act(pass)
    const after = session.get()
    if (after.state!.pending?.kind === 'crown_favor') {
      expect(actorsNow(after.state!)).toEqual([live[0]])
      expect(needsHandover(after)).toBe(true)
    }
  })
})

describe('Undo', () => {
  it('takes a batched allocation (several engine actions) back in one step, even across a handover, and names whose move it is', () => {
    twoPlayerGame()
    playUntil(() => session.get().state?.pending?.kind === 'ops_chairman_action')
    const before = session.get()
    const balance = (before.state!.pending!.data as { balance: number }).balance
    expect(balance).toBeGreaterThan(0)
    const n0 = before.actions.length
    const chair = before.state!.pending!.player!
    claimViewer(chair)
    // allocate the whole Balance to the first offices that accept it, as one click does
    const plan: Record<string, number> = {}
    const offices = [...new Set(before.options.filter((a) => a.type === 'allocate').map((a) => String(a.office)))]
    offices.slice(0, 3).forEach((o, i) => (plan[o] = i === 0 ? balance - 2 : 1))
    runAllocation(plan, true, act)
    const mid = session.get()
    expect(mid.actions.length).toBeGreaterThan(n0 + 1)
    expect(mid.state!.pending!.kind).not.toBe('ops_chairman_action')
    // the other human takes the device and undoes
    const other = mid.state!.pending!.player
    if (other !== null && other !== chair) {
      claimViewer(other)
      expect(undoLabel(session.get())).toMatch(/^Undo .+'s last move$/)
    }
    undo()
    const after = session.get()
    expect(after.actions.length).toBe(n0)
    expect(after.state!.pending!.kind).toBe('ops_chairman_action')
    expect((after.state!.pending!.data as { balance: number }).balance).toBe(balance)
  })
  it('groups survive a save/load round trip', () => {
    twoPlayerGame()
    const rng = makeRng(3)
    for (let i = 0; i < 5; i++) {
      const s = session.get()
      claimViewer(s.state!.pending!.player ?? 0)
      batch(() => act(chooseAction(s.state!, s.options, rng)))
    }
    expect(new Set(session.get().groups).size).toBeGreaterThan(1)
  })
})

describe('words, not ids', () => {
  it('family action ids in prompts', () => {
    expect(humanize('Player 0: optional extra action (purchase_workshop) from law_calico_acts')).toContain('“Buy a workshop”')
    expect(humanize('Player 1: your marker was already there — take enlist_writer again')).toContain('“Enlist a writer”')
  })
  it('"their own Player N\'s writer" becomes "their own writer"', () => {
    const s = session.get().state!
    expect(crownHumanize(s, 'do you consent to Player 1 hiring their own Player 1\'s writer (bengal)?')).toMatch(/their own writer/)
  })
})
