// Small shared helpers of the early-phase Crown policies.
import { OFFICE_DEFS } from '../data/index.js'
import type { OfficeId, RegionId } from '../types.js'

/** Region of a Governor office (for region-priority tie-breaks). Offices without a region fall back to 'bengal' (never used for ties then). */
export const crownRegionOf = (office: string): RegionId => (OFFICE_DEFS[office as OfficeId]?.region ?? 'bengal') as RegionId
