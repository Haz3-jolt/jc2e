// Crown setup (rules p43-44): seats, 36-piece family, 12 promise cubes, difficulty, setup-card dealing, seating order, Player Button, first climate.
//
// SEATING (documented decision). The engine's seat order is player id order, clockwise. The rules put the Crown LAST in clockwise order
// starting from whoever was Chairman during setup (or, if the Crown itself is Chairman, immediately BEFORE the human holding the next office
// in the order of offices). The Chairman is only known once the setup cards are distributed, and the humans' choices decide that, so the seat
// ids are fixed at the very end of the Crown setup: while the setup cards are being drawn the humans are provisional seats 0..h-1 and the Crown
// is seat h; then the players are relabelled so that the starting human S (the Chairman, or the human with the next office) gets id 0, the
// other human (two-player) id 1 and the Crown the last id. Names travel with the families. The relabel happens before any piece is placed, so
// nothing else needs to be remapped (players, promise cards, cube counts, Crown state).
import { OFFICE_DEFS, SCENARIOS, SETUP_CARDS, type SetupCardDef } from '../data/index.js'
import { Game, assert } from '../game.js'
import { buildLondonDisplay, giveSetupCards } from '../setup.js'
import type { PendingHandler, PhaseModule } from '../protocol.js'
import type { Action, CrownDifficulty, CrownState, GameConfig, GameState, PlayerId } from '../types.js'
import { setupDraft } from '../phases/setup_draft.js'
import { crownDirection, initAiDeck, setClimateFromChart } from './cards.js'
import { crownHandlers } from './handlers.js'

interface SetupStep {
  player: PlayerId
  keep: number
}
interface CrownSetup {
  deck: string[]
  hands: string[][]
  drawn: string[]
  idx: number
  steps: SetupStep[]
  set: string
}
const stOf = (s: GameState): CrownSetup => s.ext.crownSetup as CrownSetup

/** Called by createInitialState (after the players exist): builds s.crown and prepares the setup-card dealing (step 'crown_setup'). */
export function beginCrownSetup(g: Game, config: GameConfig): void {
  const s = g.s
  const n = s.players.length
  assert(n === 2 || n === 3, 'Crown games have 2 (solo) or 3 (two-player) seats including the Crown')
  assert(!config.draftSetup, 'the draft variant cannot be combined with the Crown')
  const humans = Array.from({ length: n - 1 }, (_, i) => i)
  const difficulty: CrownDifficulty = config.difficulty ?? 'normal'
  const solo = humans.length === 1
  // 12 promise cubes: 6/6 solo, 4/4/4 two-player; hard/expert: 4 more to the Crown (from the humans: 2 each in 2P)
  const hard = difficulty === 'hard' || difficulty === 'expert'
  const crownCubes = (solo ? 6 : 4) + (hard ? 4 : 0)
  const per = solo ? (hard ? 2 : 6) : hard ? 2 : 4
  const c: CrownState = {
    seat: n - 1, humans, mode: solo ? 'solo' : 'two', difficulty, climate: 2, aiDeck: [], aiCurrent: 0, aiDiscard: [],
    cubes: { crown: crownCubes, humans: Object.fromEntries(humans.map((h) => [h, per])) as Record<number, number> },
    button: null, mods: {}, held: null, favorDoneFor: 0, decided: null, windowsDone: [], fallbacks: {}, removedPromises: 0, memo: {},
  }
  s.crown = c
  initAiDeck(g)

  const set = SCENARIOS[config.scenario]!.setupSet
  const base = g.shuffle(SETUP_CARDS.filter((x) => x.scenario === set && !x.extra).map((x) => x.id))
  const hands: string[][] = Array.from({ length: n }, () => [])
  let steps: SetupStep[]
  if (config.crownRandomDeal) {
    // variant: deal randomly, 4 to the soloist and 8 to the Crown (two-player: 4 each)
    for (let i = 0; i < n; i++) hands[i] = base.splice(0, i === n - 1 && solo ? base.length : 4)
    steps = []
  } else if (solo) {
    // draw 3, keep 1, give 2 to the Crown, four times
    steps = Array.from({ length: 4 }, () => ({ player: 0, keep: 1 }))
  } else {
    // each player draws 3, keeps 2, gives 1 to the Crown; two rounds
    steps = [0, 1, 0, 1].map((player) => ({ player, keep: 2 }))
  }
  s.ext.crownSetup = { deck: base, hands, drawn: [], idx: 0, steps, set } satisfies CrownSetup
  s.step = 'crown_setup'
}

function combos<T>(xs: T[], k: number): T[][] {
  if (k === 0) return [[]]
  if (xs.length < k) return []
  const [h, ...t] = xs
  return [...combos(t, k - 1).map((r) => [h!, ...r]), ...combos(t, k)]
}

const keepHandler: PendingHandler = {
  options(g, p) {
    const d = p.data as { drawn: string[]; keep: number }
    return combos(d.drawn, d.keep).map((keep) => ({ type: 'crown_setup_keep', player: p.player!, keep }) as Action)
  },
  apply(g, p, a) {
    const d = p.data as { drawn: string[]; keep: number }
    const st = stOf(g.s)
    assert(a.type === 'crown_setup_keep' && Array.isArray(a.keep), 'expected crown_setup_keep')
    const keep = (a.keep as unknown[]).map(String)
    assert(keep.length === d.keep && new Set(keep).size === keep.length && keep.every((k) => d.drawn.includes(k)), `keep exactly ${d.keep} of the drawn setup cards`)
    const crown = g.s.crown!.seat
    for (const id of d.drawn) (keep.includes(id) ? st.hands[p.player!]! : st.hands[crown]!).push(id)
    // by name, not seat id: the seats are relabelled at the end of the setup, which would make "Player 0" in the log point at the wrong family
    g.log(`${g.s.players[p.player!]!.name} keeps setup card(s) ${keep.join(', ')} and gives the rest to the Crown`)
    st.drawn = []
    st.idx++
  },
}

const defsOf = (ids: string[]): SetupCardDef[] => ids.map((id) => SETUP_CARDS.find((c) => c.id === id)!)

/** Relabel the seats so that `order[i]` (old id) becomes id i. Valid only before anything refers to seat ids (see the header comment). */
function relabel(s: GameState, order: PlayerId[]): void {
  const newId = new Map(order.map((old, i) => [old, i]))
  const old = s.players
  s.players = order.map((o, i) => ({ ...old[o]!, id: i }))
  for (const pr of s.promises) {
    pr.guarantor = newId.get(pr.guarantor)!
    pr.holder = newId.get(pr.holder)!
  }
  const c = s.crown!
  c.humans = c.humans.map((h) => newId.get(h)!).sort((a, b) => a - b)
  c.seat = newId.get(c.seat)!
  c.cubes.humans = Object.fromEntries(Object.entries(c.cubes.humans).map(([h, v]) => [newId.get(Number(h))!, v])) as Record<number, number>
}

/** Which human starts the seat order: the Chairman, else the human holding the next office in the order of offices, else the first human. */
export function startingHuman(s: GameState, hands: string[][]): PlayerId {
  const c = s.crown!
  let best: { p: PlayerId; order: number } | null = null
  for (let p = 0; p < hands.length; p++) {
    for (const card of defsOf(hands[p]!))
      for (const it of card.items) {
        if (it.kind !== 'office') continue
        if (it.office === 'chairman' && c.humans.includes(p)) return p
        if (it.office !== 'chairman' && c.humans.includes(p) && (!best || OFFICE_DEFS[it.office].order < best.order)) best = { p, order: OFFICE_DEFS[it.office].order }
      }
  }
  return best ? best.p : c.humans[0]!
}

function finishCrownSetup(g: Game): void {
  const s = g.s
  const c = s.crown!
  const st = stOf(g.s)
  if (c.difficulty === 'expert') {
    const extras = g.shuffle(SETUP_CARDS.filter((x) => x.extra && x.scenario === st.set).map((x) => x.id))
    st.hands[c.seat]!.push(...extras.slice(0, 3))
    g.log('Expert: the Crown receives 3 extra setup cards')
  }
  const start = startingHuman(s, st.hands)
  // clockwise from the start: S, the other human(s) in cyclic order, then the Crown last
  const hs = c.humans
  const i0 = hs.indexOf(start)
  const order = [...hs.slice(i0), ...hs.slice(0, i0), c.seat]
  relabel(s, order)
  const hands = order.map((o) => defsOf(st.hands[o]!))
  s.ext.crownSetupResult = { hands: order.map((o) => [...st.hands[o]!]) } // record of the setup cards per (final) seat, for UIs and tests
  delete s.ext.crownSetup
  giveSetupCards(g, hands)
  buildLondonDisplay(g)
  setClimateFromChart(g, 'initial')
  if (c.mode === 'two') {
    // Player Button: to the player left (clockwise) / right (counter-clockwise) of the Crown as pointed at by the finger of the faceup AI card
    const n = s.players.length
    c.button = crownDirection(s) === 'cw' ? (c.seat + 1) % n : (c.seat - 1 + n) % n
    g.log(`The Player Button goes to player ${c.button}`)
  }
  g.log(`Crown seat ${c.seat}; the Chairman is player ${s.chairman}`)
}

export const crownSetupModule: PhaseModule = {
  phase: 'setup',
  advance(g) {
    const s = g.s
    if (s.step !== 'crown_setup' || !s.ext.crownSetup) return setupDraft.advance(g)
    const st = stOf(s)
    if (st.idx >= st.steps.length) {
      finishCrownSetup(g)
      g.goto('special_session', 'start')
      return
    }
    const step = st.steps[st.idx]!
    if (st.drawn.length === 0) st.drawn = st.deck.splice(0, 3)
    g.pend('crown_setup_keep', step.player, `Player ${step.player}: keep ${step.keep} of these 3 setup cards (the rest go to the Crown)`, { drawn: [...st.drawn], keep: step.keep, round: st.idx })
  },
  handlers: { ...crownHandlers, crown_setup_keep: keepHandler },
}
