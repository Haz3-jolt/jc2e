// Player-only stand-in for components/AgentSetup.tsx (Setup's Agent seat picker and options): not offered, nothing to configure.
import type { AgentSeatSetup, NewGameSetup, SeatConfig } from '../../session.js'
export const DEFAULT_AGENT = null as unknown as AgentSeatSetup // never used: the player-only Setup creates no agent seats
export function AgentSeatPicker(_p: { seat: SeatConfig; seatNo: number; onChange: (patch: Partial<SeatConfig>) => void }) {
  return null
}
export function AgentSetupOptions(_p: { setup: NewGameSetup; patch: (x: Partial<NewGameSetup>) => void }) {
  return null
}
