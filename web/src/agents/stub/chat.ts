// Player-only stand-in for agents/chat.ts (table talk): no chat log is kept or saved.
export function resetChat(): void {
  /* nothing to reset */
}
export function exportChat(): null {
  return null
}
export function importChat(_raw: unknown): void {
  /* saves from the dev build may carry a chat log: ignored */
}
