// Firm value helpers used by Final Scoring (rules p37, firm charter printed track).
import type { FirmState } from '../types.js'
import { VALUE_HALVES } from './firms_core.js'

/** Printed Value track on the firm charter: value 1..10 -> victory points per firm share (halves are rounded down only after totalling). */
export const FIRM_VP_PER_SHARE = VALUE_HALVES.map((h) => h / 2)
/** Firm value (1..10) from the marker position (0..9). */
export const firmValue = (f: FirmState): number => Math.max(1, Math.min(10, f.valueIndex + 1))
export const firmVpPerShare = (f: FirmState): number => FIRM_VP_PER_SHARE[firmValue(f) - 1] ?? 0
