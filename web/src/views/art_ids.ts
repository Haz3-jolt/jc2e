// Engine id -> printed art name helpers shared by the decision views (icons, tokens, cards). (Owner: views_art.)
import { OFFICE_DEFS } from '../../../engine/src/data/index.js'
import type { OfficeId } from '../../../engine/src/types.js'

export const slug = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')

/** The printed icon that stands for an office (icons/icon_<name>). */
export function officeIcon(id: string): string {
  const d = OFFICE_DEFS[id as OfficeId]
  switch (d?.kind) {
    case 'chairman': return 'chairman'
    case 'director': return 'director_of_trade'
    case 'manager_shipping': return 'manager_of_shipping'
    case 'military_affairs': return 'military_affairs'
    case 'president': return d.presidency ? `crown_${d.presidency}` : 'crown'
    case 'governor': return 'dome_tower'
    case 'superintendent': return 'export'
    case 'governor_general': return 'crown'
    default: return 'eic_seal'
  }
}

/** Icon for a family piece kind. */
export const pieceIcon = (kind: 'writer' | 'officer' | 'oit' | 'commander' | 'regiment'): string =>
  kind === 'writer' ? 'writer' : kind === 'officer' ? 'officer' : kind === 'oit' ? 'officer_in_training' : kind === 'commander' ? 'commander' : 'officer'

/** The storm-zone letter icon for a sea zone (W / S / E). */
export const zoneIcon = (z: string): string => (z === 'W' ? 'storm_w' : z === 'S' ? 'storm_s' : z === 'E' ? 'storm_e' : 'export')

export const shipToken = (name: string, fatigued = false): string => `tokens/ship_${slug(name)}_${fatigued ? 'fatigued' : 'fresh'}`
/** engine card ids understood by CardFace/CardThumb */
export const shipCard = (name: string): string => `ship:${name}`
export const officeCard = (id: string): string => id
export const phaseCartouche = (office: string): string => `board/phase_${office}`
