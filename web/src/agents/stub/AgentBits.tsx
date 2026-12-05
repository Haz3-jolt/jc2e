// Player-only stand-in for components/AgentBits.tsx: the thinking dot, the dock, the Menu rows and the Debrief of the LLM agents. Without agents they all render nothing.
export function ThinkDot(_p: { seat: number }) {
  return null
}
export function ApiStatus(_p: { class?: string; fake?: boolean }) {
  return null
}
export function AgentBanner() {
  return null
}
export function AgentDock(_p: { legacy?: boolean } = {}) {
  return null
}
export function AgentMenu() {
  return null
}
export function AgentDebrief() {
  return null
}
