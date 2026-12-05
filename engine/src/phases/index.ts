// Registry of phase modules and side-action handlers.
import type { PhaseModule, SideHandler } from '../protocol.js'
import bonuses from './bonuses.js'
import events from './events.js'
import family from './family.js'
import final from './final.js'
import firms from './firms.js'
import hiring from './hiring.js'
import london from './london.js'
import operation from './operation.js'
import { parliament, specialSession } from './parliament.js'
import revenue from './revenue.js'
import { cardsModule } from './cards_module.js'
import { SIDE } from './side.js'
import { setupDraft } from './setup_draft.js'
import { CROWN_SIDE } from '../crown/favors.js'
import { crownSetupModule } from '../crown/setup.js'
import upkeep from './upkeep.js'

export const MODULES: PhaseModule[] = [crownSetupModule, setupDraft, specialSession, london, family, firms, hiring, operation, bonuses, revenue, events, parliament, upkeep, final, cardsModule]
export const SIDE_HANDLERS: Record<string, SideHandler> = { ...SIDE, ...CROWN_SIDE }
