// Glue between the UI session (src/session.ts) and the agent table (orchestrate.ts). NEW file; session.ts itself is untouched.
//
//   const table = createAgentTable({ seats, client: createHttpClient(), host: sessionHost(() => agentSeats), mode })
//   const stop = startAgentRunner(table, () => agentSeats)      // REPLACES startBotRunner for the whole game: it also drives the rule-bot seats,
//                                                               // so that they wait (are HELD) until the negotiation windows before them have closed
//   ... on undo / new game / leave:  stop(); table.dispose()
//
// Human seats are never blocked: when their decision becomes pending the windows run next to it (`table.humanTurn`), and every move a human makes is
// diffed for stake windows (`table.moved`) through the session's move feed. Chat typed by a human goes in through `table.said(seat, to, text)`.
import { chooseAction, makeRng } from '../../../engine/src/bot.js'
import { isOver } from '../../../engine/src/engine.js'
import type { Action, PlayerId } from '../../../engine/src/types.js'
import { act, moveFeed, session } from '../session.js'
import { deciderOf } from './orchestrate.js'
import type { AgentTable, SeatKind, TableHost } from './orchestrate.js'

/** A TableHost over the live session. `agentSeats` says which of the session's seats are LLM agents (the session itself only knows human / bot / crown). */
export function sessionHost(agentSeats: () => ReadonlySet<PlayerId> | readonly PlayerId[], botSeed = 20261023): TableHost {
  const rng = makeRng(botSeed)
  const isAgent = (seat: PlayerId): boolean => {
    const a = agentSeats()
    return Array.isArray(a) ? a.includes(seat) : (a as ReadonlySet<PlayerId>).has(seat)
  }
  return {
    state: () => {
      const st = session.get().state
      if (!st) throw new Error('no game is running')
      return st
    },
    options: () => session.get().options,
    side: () => session.get().side,
    seatKind: (seat): SeatKind => {
      const k = session.get().seatKinds[seat]
      return k === 'crown' ? 'crown' : k === 'human' ? 'human' : isAgent(seat) ? 'agent' : 'bot'
    },
    applySide: (seat, a: Action) => a.player === seat && act(a),
    applyMain: (_seat, a: Action) => act(a),
    choose: () => {
      const s = session.get()
      return chooseAction(s.state!, s.options, rng)
    },
  }
}

/**
 * Drive every non-human seat through the table: agents decide with the model, rule bots with the engine bot, both after the windows before them.
 * Returns the stop function. Humans (and the paused-bots switch) are respected; agents ignore `botDelayMs` (their latency is the delay) but rule bots keep it.
 */
export function startAgentRunner(table: AgentTable, agentSeats: () => ReadonlySet<PlayerId> | readonly PlayerId[], onError?: (e: unknown) => void): () => void {
  let stopped = false
  let running = false
  let announced = -1
  const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

  async function loop(): Promise<void> {
    running = true
    try {
      while (!stopped) {
        const s = session.get()
        const st = s.state
        if (!st || isOver(st) || !st.pending || s.botsPaused) break
        const seat = deciderOf(st)
        if (seat === null) break
        const kind = table.host.seatKind(seat)
        if (kind === 'human' || kind === 'crown') {
          if (announced !== st.pending.id) {
            announced = st.pending.id
            if (kind === 'human') table.humanTurn(seat)
          }
          break
        }
        if (kind === 'bot') await sleep(Math.max(0, s.botDelayMs))
        if (stopped) break
        const rev = session.get().rev
        if (kind === 'bot' && rev !== s.rev) continue // the world moved while the bot was "thinking" (undo, a deal): look again
        await table.step()
      }
    } catch (e) {
      if ((e as { name?: string }).name !== 'AbortError') onError?.(e)
    } finally {
      running = false
    }
  }
  const kick = (): void => {
    if (!running && !stopped) void loop()
  }
  const unsub = session.subscribe(kick)
  // human moves -> stake windows
  let seenSeq = moveFeed.get().seq
  const unsubMoves = moveFeed.subscribe(() => {
    const f = moveFeed.get()
    for (const e of f.events) {
      if (e.id <= seenSeq) continue
      const k = e.actor === null ? undefined : session.get().seatKinds[e.actor]
      if (k === 'human') table.moved(e.before, e.after, e.actor)
    }
    seenSeq = f.seq
  })
  kick()
  return () => {
    stopped = true
    unsub()
    unsubMoves()
  }
}
export { sessionHost as default }
