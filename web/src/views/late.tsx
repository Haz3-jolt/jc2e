// Decision views: the late phases — Events (defending against attacks), Revenue (royal protection, dividends) and Upkeep.
// Every control only selects among the engine's options; see views/late_logic.ts for the pure helpers.
import { registerView } from './registry.js'
import { DefendView } from './late_defend.js'
import { DividendsView, RoyalView, UpkeepView } from './late_econ.js'
import './late_shared.js'

const all = (n: number) => Array.from({ length: n }, (_, i) => i)

registerView('events_defend', (p) => ({ node: <DefendView key={p.pending.id} {...p} />, handled: all(p.options.length) }))
registerView('econ_dividends', (p) => ({ node: <DividendsView key={p.pending.id} {...p} />, handled: all(p.options.length) }))
registerView('econ_royal_protection', (p) => ({ node: <RoyalView key={p.pending.id} {...p} />, handled: all(p.options.length) }))
registerView('econ_upkeep', (p) => ({ node: <UpkeepView key={p.pending.id} {...p} />, handled: all(p.options.length) }))
export { RevenuePreview, Recap, StandingTrack } from './late_shared.js'
