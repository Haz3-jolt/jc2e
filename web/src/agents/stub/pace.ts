// Player-only stand-in for agents/pace.ts: there are no agent seats, so there is no Pace, no Wait and no note. Only the store other modules read (`paceUi.get().waiting`) is kept, always idle.
import { createStore } from '../../lib/store.js'

export const paceUi = createStore({ choice: null as 'flow' | 'step' | null, agents: false, human: false, interactive: false, skip: false, hold: null as null, waiting: false, note: null as null, parked: null as null })
export const paceWaiting = (): boolean => false
