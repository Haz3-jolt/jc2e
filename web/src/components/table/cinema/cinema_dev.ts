// Developer helper: window.__cinema, for scripted visual checks (the browser tool, devtools). Nothing here is used by the game itself.
//   __cinema.simulate(['event_draw'])   run the engine's rule bot from the live state on a COPY until an apply produces a beat of that kind -> { before, beats }
//   __cinema.play(rec)                  force-play recorded beats ({ before, beats }) as a cinema (the live game does not move; the table goes back to it at the end)
//   __cinema.advance(['event_draw'])    play the live game forward with the rule bot (every seat) up to just before the apply that makes such a beat, then make that apply for real
//   __cinema.fixture(url)               fetch { before, beats } JSON (see scripts/cinema_fixture.ts) and play it
//   __cinema.autopilot({ human: true, press: false }) a robot thumb: presses Next whenever the cinema waits (unless press: false), and (human: true) plays the person's decisions with the rule bot; returns stop()
//   __cinema.next() / skipEvent() / skipAll() / hold() / mode('full'|'brief'|'off') / playMode('auto'|'click'|'off') / store
import { chooseAction, makeRng } from '../../../../../engine/src/bot.js'
import { apply, isOver, legalActions } from '../../../../../engine/src/engine.js'
import type { Action, GameState } from '../../../../../engine/src/types.js'
import type { Beat } from '../../../lib/beats_types.js'
import { act, session } from '../../../session.js'
import { cinema, endCinema, holdCinema, nextBeat, setCinemaMode, setCinemaPlay, skipAll, skipEvent, startCinema, type CinemaMode, type CinemaPlayChoice } from './cinema_state.js'

export interface Recorded { before: GameState; beats: Beat[] }

/** The rule bot plays every seat from `from` until an apply emits a beat whose kind is in `until`. Returns the apply's beats, the state before it, the actions that led there and the action that made them. */
export function simulate(from: GameState, until: readonly string[], max = 6000, seed = 4242): (Recorded & { actions: Action[]; final: Action }) | null {
  const rng = makeRng(seed)
  let st = from
  const actions: Action[] = []
  for (let i = 0; i < max && !isOver(st); i++) {
    const options = legalActions(st)
    if (!options.length) return null
    const a = chooseAction(st, options, rng)
    const r = apply(st, a, { beats: true })
    if (r.beats?.some((b) => until.includes(b.kind))) return { before: st, beats: r.beats, actions, final: a }
    actions.push(a)
    st = r.state
  }
  return null
}

function advance(until: readonly string[] = ['event_draw'], max = 6000): boolean {
  const s = session.get()
  if (!s.state) return false
  const sim = simulate(s.state, until, max)
  if (!sim) return false
  // the earlier moves happen without a cinema (a fast-forward); the last one is the real thing
  const mode = cinema.get().mode
  cinema.set({ mode: 'off' })
  try {
    for (const a of sim.actions) if (!act(a)) return false
  } finally {
    cinema.set({ mode })
  }
  return act(sim.final)
}

function autopilot(opts: { human?: boolean; everyMs?: number; press?: boolean } = {}): () => void {
  const rng = makeRng(9001)
  const t = setInterval(() => {
    const c = cinema.get()
    if (c.active) { if (opts.press !== false) nextBeat(); return } // press: false = a person who never clicks (Auto has to carry the replay on by itself)
    if (!opts.human) return
    const s = session.get()
    const st = s.state
    const p = st?.pending?.player
    if (!st || isOver(st) || p === null || p === undefined || s.seatKinds[p] !== 'human' || !s.options.length) return
    act(chooseAction(st, s.options, rng))
  }, opts.everyMs ?? 700)
  return () => clearInterval(t)
}

export const cinemaDev = {
  store: cinema,
  simulate: (until: string[] = ['event_draw']) => { const s = session.get().state; return s ? simulate(s, until) : null },
  play: (rec: Recorded) => { endCinema(); return startCinema(rec.beats, rec.before, { blocking: true }) },
  advance,
  async fixture(url: string): Promise<boolean> {
    const r = await fetch(url)
    const rec = (await r.json()) as Recorded
    endCinema()
    return startCinema(rec.beats, rec.before, { blocking: true })
  },
  autopilot,
  next: nextBeat,
  skipEvent,
  skipAll,
  mode: (m: CinemaMode) => setCinemaMode(m),
  playMode: (p: CinemaPlayChoice) => setCinemaPlay(p),
  hold: (on?: boolean) => holdCinema(on),
}
if (typeof window !== 'undefined') (window as unknown as Record<string, unknown>).__cinema = cinemaDev
