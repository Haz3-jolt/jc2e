// Re-export of the engine's Beat types so the web can import them from one place (see engine/NOTES/beats.md).
export { BEAT_GROUP, orderLabel, playerName, regionName } from '../../../engine/src/beats.js'
export type { Anchor, ApplyOptions, Beat, BeatDataMap, BeatKind, ClosedOrder, CloseCause, EventInfo } from '../../../engine/src/beats.js'
