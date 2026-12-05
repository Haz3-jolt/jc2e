// The session side of the relations ledger: every applied move of the live game (a person's, a bot's, an agent's) is read by the agents' hub.
// Started and stopped by driver_session.ts together with the agent table; idempotent with the table's own host observer (grudge.ts observeHost).
import { moveFeed } from '../session.js'
import type { RelationsHub } from './grudge.js'

export function startRelationsFeed(hub: RelationsHub): () => void {
  let last = moveFeed.get().seq
  const unsub = moveFeed.subscribe(() => {
    const f = moveFeed.get()
    for (const e of f.events) {
      if (e.id <= last) continue
      try {
        hub.observeMove({ action: e.action, before: e.before, after: e.after, log: e.log })
      } catch {
        /* the ledger never breaks the game */
      }
    }
    last = f.seq
  })
  return unsub
}
