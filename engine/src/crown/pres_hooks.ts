// Hook points called by the Presidency Operations modules (src/ops/*) when a HUMAN player does something the Crown Handbook rewards
// (p10-13: Governor / Commander / President favors that gain promise cubes). Kept free of imports so the ops modules can import it
// without cycles; src/crown/pres.ts installs the implementation (a no-op in games without a Crown).
import type { Game } from '../game.js'

export type PresHookEvent =
  | 'gov_tax' //        a Governor chose Tax into the President's treasury          {player, pres}
  | 'gov_ship' //       a Governor sailed a Company ship into the sea zone          {player, pres}
  | 'gov_regiment' //   a Governor commissioned a regiment                          {player, pres}
  | 'deploy_success' // a Commander finished a successful Deploy                    {player, pres, region, wasControlled, usedCrownOfficer}
  | 'alliance_consent' // a human President consented to a Crown Commander's alliance {player, pres}
  | 'crown_writers' //  a human President placed n Crown writers                     {player, pres, n}
export type PresHookFn = (g: Game, event: PresHookEvent, data: Record<string, unknown>) => void
export const presHooks: { fn: PresHookFn | null } = { fn: null }
export function crownPresHook(g: Game, event: PresHookEvent, data: Record<string, unknown>): void {
  if (g.s.crown && presHooks.fn) presHooks.fn(g, event, data)
}
