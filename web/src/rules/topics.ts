// The rulebook topics (generated text in rules_text.ts) and what to do with one: look it up, link to the real PDF, find the topic of the phase / decision the game is in.
import type { GameState } from '../../../engine/src/types.js'
import { SOURCES, TOPICS } from './rules_text.js'
import type { Topic } from './rules_types.js'
import { assetPath } from '../lib/assets.js'

export { SOURCES, TOPICS }
export type { Topic }

const BY_ID = new Map<string, Topic>(TOPICS.map((t) => [t.id, t]))
export const topicById = (id: string): Topic | undefined => BY_ID.get(id)
export const hasTopic = (id: string): boolean => BY_ID.has(id)

/** Credit line shown under every excerpt (the rulebook is CC BY-NC-SA 4.0). */
export const ATTRIBUTION = 'John Company, Second Edition by Cole Wehrle, Wehrlegig Games, licensed CC BY-NC-SA 4.0'

/** URL of the real rulebook PDF opened at the topic's page (browsers' PDF viewers understand #page=N). */
export function pdfHref(t: Topic): string {
  return assetPath(`rules/${SOURCES[t.src].file}#page=${t.page}`)
}
export const sourceTitle = (t: Topic): string => SOURCES[t.src].title

/** Split an excerpt at its bullets ("• ") into a lead paragraph and list items. */
export function excerptParts(excerpt: string): { lead: string; items: string[] } {
  const [lead, ...items] = excerpt.split(/ • /)
  return { lead: lead!.replace(/^• /, ''), items: lead!.startsWith('• ') ? [lead!.slice(2), ...items] : items }
}

/** Topics matching a word or phrase (title first, then summary / excerpt): for the Guide glossary and a future search box. */
export function searchTopics(q: string, limit = 8): Topic[] {
  const n = q.trim().toLowerCase()
  if (!n) return []
  const score = (t: Topic): number => (t.title.toLowerCase().includes(n) ? 3 : 0) + (t.id.includes(n) ? 2 : 0) + (t.summary.toLowerCase().includes(n) ? 1 : 0) + (t.excerpt.toLowerCase().includes(n) ? 0.5 : 0)
  return TOPICS.map((t) => ({ t, s: score(t) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).slice(0, limit).map((x) => x.t)
}

/** Guide glossary term id -> topic id (components/GuideTerm.tsx links "Rulebook" with it). */
export const GLOSSARY_TOPIC: Readonly<Record<string, string>> = {
  presidency: 'presidency', standing: 'track.standing', balance: 'track.balance', debt: 'track.debt', writer: 'action.enlist_writer', power: 'power.sources', opposition: 'votes.opposition',
  chairman: 'office.chairman', pm: 'pieces.prime_minister', share: 'court.shares', dividend: 'revenue.dividends', fatigue: 'attrition', unrest: 'pieces.cubes', closed: 'order.closed',
  order: 'order.basics', tower: 'region.strength', flag: 'empire',
}

// ───────────────────────── the phase / the decision the game is in ─────────────────────────
/** printed phase-track space (boardLayout PhaseId) -> topic */
export const PHASE_SPACE_TOPIC: Readonly<Record<string, string>> = {
  london_season: 'phase.london', family: 'phase.family', firms: 'phase.firms', hiring: 'phase.hiring', chairman: 'office.chairman', director_of_trade: 'office.director_of_trade',
  manager_of_shipping: 'office.manager_of_shipping', military_affairs: 'office.military_affairs', crown_bombay: 'office.president', crown_madras: 'office.president',
  crown_bengal: 'office.president', upkeep_refresh: 'upkeep.pay', parliament_meets: 'phase.parliament', events_in_india: 'phase.events', revenue: 'phase.revenue', bonuses: 'phase.bonuses', china: 'office.superintendent',
}
/** engine phase -> topic (used when the phase pawn is not on a printed space) */
const ENGINE_PHASE_TOPIC: Readonly<Record<string, string>> = {
  special_session: 'vote.deregulate', london: 'phase.london', family: 'phase.family', firms: 'phase.firms', hiring: 'phase.hiring', operation: 'phase.operation', bonuses: 'phase.bonuses',
  revenue: 'phase.revenue', events: 'phase.events', parliament: 'phase.parliament', upkeep: 'upkeep.pay', final: 'final.scoring', over: 'final.scoring',
}
export function phaseTopic(s: GameState | null): string {
  if (!s) return 'sequence'
  return ENGINE_PHASE_TOPIC[s.phase] ?? 'sequence'
}

/** The pending decision's kind -> the rule it is about (longest prefix wins); null when there is no better answer than the phase. */
const PENDING_TOPIC: readonly (readonly [string, string])[] = [
  ['pres_trade', 'action.trade'], ['pres_deploy', 'action.deploy'], ['pres_alliance', 'army.alliance_buy'], ['pres_admin', 'action.administer'], ['pres_next', 'office.president'],
  ['ops_chairman', 'office.chairman'], ['ops_director_transfer', 'envoy.transfers'], ['ops_director', 'envoy.special'], ['ops_shipping', 'office.manager_of_shipping'],
  ['ops_military_transfer', 'army.transfers'], ['ops_military_commander', 'army.commander_assign'], ['ops_military', 'office.military_affairs'], ['ops_china', 'action.trade_china'], ['ops_gg', 'action.govern'],
  ['hiring_vote', 'office.chairman_election'], ['hiring_consent', 'hiring.nepotism'], ['hiring', 'phase.hiring'],
  ['london_retire', 'retirements'], ['london_prestige', 'prestige.step'], ['family_action', 'phase.family'],
  ['econ_dividends', 'revenue.dividends'], ['econ_upkeep', 'upkeep.pay'], ['econ', 'phase.revenue'],
  ['events_defend', 'attack.defense'], ['events', 'phase.events'],
  ['parl_vote', 'votes.round'], ['parl_policy', 'policy.select'], ['parl_law', 'phase.parliament'], ['parl_', 'phase.parliament'],
  ['firms_strategy', 'firm.strategy'], ['firms_dividend', 'firm.dividends'], ['firms_special', 'firm.special_retirement'], ['firms_emergency', 'firm.expenses'], ['firms_', 'phase.firms'],
  ['crown_', 'crown.intro'], ['cards_', 'cards.blackmail'], ['setup_draft', 'setup.draft'],
]
export function pendingTopic(kind: string | undefined | null): string | null {
  if (!kind) return null
  let best: string | null = null; let len = -1
  for (const [p, t] of PENDING_TOPIC) if (kind.startsWith(p) && p.length > len && hasTopic(t)) { best = t; len = p.length }
  return best
}
