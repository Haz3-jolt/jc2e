// Player-only stand-in for agents/react.ts: offers to AI seats do not exist (TradeComposer only calls this for kind 'agent').
export async function makeOffer(_o: unknown): Promise<{ ok: false; error: string }> {
  return { ok: false, error: 'There are no AI players in this version.' }
}
