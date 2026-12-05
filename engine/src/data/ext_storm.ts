// Storm die configuration (rules p28). Faces are taken from the die net printed in the Wood Manifest (see NOTES/events.md).
import type { SeaZone } from '../types.js'

export interface StormFace {
  /** Sea zones with a storm icon on this face (empty = blank face: no storms, Foreign Invasion falls back to the top tile's region). */
  zones: SeaZone[]
  /** The number printed on the face = number of Events in India this turn. */
  events: number
}

/** Six faces, one per die value 1..6. Read from the printed die net in the Wood Manifest (p4): 2E, 1 with three storms, 3S, 2W, 4, 4. */
export const STORM_DIE: StormFace[] = [
  { zones: ['W'], events: 2 },
  { zones: ['S'], events: 3 },
  { zones: ['E'], events: 2 },
  { zones: ['W', 'S', 'E'], events: 1 },
  { zones: [], events: 4 },
  { zones: [], events: 4 },
]
