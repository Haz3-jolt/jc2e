// "What happens this turn": the turn's phases in order, each with WHO acts in plain words (the Chairman's and the Prime Minister's family names come
// from the live state), for the Guide's expandable turn preview. Phase order and skipping follow roadmap(); the wording follows PHASES (g_early.ts).
import type { GameState, OfficeId, PlayerId } from '../../../../engine/src/types.js'
import { officeName, playerName } from '../format.js'
import { roadmap, type RoadItem } from './index.js'

export interface PreviewItem { id: string; label: string; badge: string; state: RoadItem['state']; who: string }

const holder = (s: GameState, o: OfficeId): PlayerId | null => (s.offices[o]?.inPlay ? (s.offices[o].holder ?? null) : null)
const fam = (s: GameState, p: PlayerId | null | undefined): string => {
  if (p === null || p === undefined) return 'nobody yet'
  return s.players[p]?.isCrown ? 'the Crown' : `the ${playerName(s, p)} family`
}
/** "the Chairman (the Hastings family)" or just "the Chairman" while the office is empty. */
const named = (s: GameState, role: string, p: PlayerId | null | undefined): string => (p === null || p === undefined ? `the ${role}` : `the ${role} (${fam(s, p)})`)

/** The plain-words "who acts" line of each phase. */
function whoActs(s: GameState, id: string): string {
  const chair = s.offices.chairman?.holder ?? s.chairman
  const pm = s.parliament?.pm
  switch (id) {
    case 'london':
      return `Every officeholder rolls for attrition and may retire. Then each player in turn, starting with ${named(s, 'Chairman', chair)}, may pay to retire a pensioner for victory points, and retirees take prestige cards.`
    case 'family':
      return `Each family in turn, starting with ${named(s, 'Chairman', chair)}, takes one family action; then new Company shares are made.`
    case 'firms':
      return 'All families together, in no set order (invest, fit ships, merge); then every firm manager picks a sea zone in secret.'
    case 'hiring':
      return `${named(s, 'Chairman', chair)} hires first, the Director of Trade hires the Presidents, and each President hires the Governors. A family that picks its own member may need the others’ consent.`
    case 'operation': {
      const offices: [OfficeId, string][] = [['director_of_trade', 'Director of Trade'], ['manager_of_shipping', 'Manager of Shipping'], ['military_affairs', 'Military Affairs']]
      const names = offices.filter(([o]) => holder(s, o) !== null).map(([o]) => `${officeName(o)} (${fam(s, holder(s, o))})`)
      return `The offices act one by one along the ribbon: ${named(s, 'Chairman', chair)}${names.length ? `, ${names.join(', ')}` : ''}, then the three Presidencies (Bombay, Madras, Bengal)${s.company.chinaOpen ? ' and China' : ''}.`
    }
    case 'bonuses':
      return 'Nobody decides: every family collects £1 for each fitted shipyard and each workshop it owns.'
    case 'revenue':
      return `The Company pays its expenses and checks Expectations by itself; then ${named(s, 'Chairman', chair)} decides whether to pay dividends.`
    case 'events':
      return 'Nobody decides: the storm die is rolled and event tiles strike India; the Company’s Armies defend.'
    case 'parliament':
      return `${named(s, 'Prime Minister', pm)} brings a law and sets the policy; every family then spends votes for or against it, and the Opposition Leader is named.`
    case 'upkeep':
      return 'Every family pays upkeep on its prizes; then writers go home, soldiers and ships are readied and the next turn begins.'
    default:
      return ''
  }
}

export function turnPreview(s: GameState): PreviewItem[] {
  return roadmap(s).map((r) => ({
    id: r.id,
    label: r.label,
    badge: r.badge,
    state: r.state,
    who: r.state === 'skipped' ? 'Skipped: the first turn of a game has no London Season.' : whoActs(s, r.id),
  }))
}
