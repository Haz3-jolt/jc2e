// Player-only stand-in for agents/driver_session.ts: there are no agent seats, so nothing is started.
export function startAgentSession(): void {
  /* no agents in the player-only build */
}
/** "Explain this" for a move: without agents it is just the move's own description. */
export function explainAgentMove(m: { actor: number | null; text: string }): string {
  return m.text
}
