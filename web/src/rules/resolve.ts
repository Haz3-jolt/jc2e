// element -> rule topics. Order of evidence (the first ancestor with an answer wins, nearest first):
//   1. `data-rule="<topic id>"` on the element or an ancestor (rule_attr.ts)
//   2. its class names (the tray, the mats, the dock: ".tray-dial", ".matchip": the more deliberate signal)
//   3. the words a piece says about itself (title / aria-label / alt: "Madras: tower of 3", "Company Debt £4", "Player 2's writer (Bengal)")
//   4. WHERE on the printed board the pointer is: the anchor names of boardLayout.ts ('tracks.debt.3', 'armies.bombay.ready.2', 'offices.president_madras.treasury.spot', a region outline)
//   5. the decision that is open (its kind), else the phase.
// Pure functions over a plain `Node` description so they are tested without a DOM; `chainOf(element)` builds that description.
import type { GameState } from '../../../engine/src/types.js'
import * as L from '../boardLayout.js'
import { regionInfo } from '../lib/mapState.js'
import { hasTopic, pendingTopic, phaseTopic, PHASE_SPACE_TOPIC } from './topics.js'

/** What the resolver looks at on one element. */
export interface RNode { rule?: string | null; title?: string | null; aria?: string | null; alt?: string | null; cls: readonly string[]; text?: string | null }

type Out = string | readonly string[]
const ids = (o: Out): string[] => (typeof o === 'string' ? [o] : [...o])

/** Words -> topics. Tested against the lower-cased title / aria-label / alt of an element. First match wins, so specific patterns come first. */
export const WORD_RULES: readonly (readonly [RegExp, Out])[] = [
  // orders and writers
  [/closed order|order worth.*closed|: closed$/, ['order.closed', 'events.cascade']],
  [/filled order|order worth.*filled/, ['pieces.closed_filled', 'trade.fill']],
  [/home port/, ['order.home_port', 'action.trade']],
  [/order worth|\border\b.*£\d/, ['order.basics', 'action.trade']],
  [/writer/, ['trade.fill', 'action.enlist_writer']],
  // map pieces
  [/unrest/, ['pieces.cubes', 'administer.failure']],
  [/^fatigue|fatigue (cube|marker|track)|\bfatigued\b/, ['attrition', 'pieces.cubes']], // (an office card's title only MENTIONS "(fatigue 1, ...)": the office rules below must win)
  [/loot token|loot spent|: loot /, ['map.loot_control_tokens', 'deploy.loot']],
  [/control token/, ['deploy.governorship', 'map.loot_control_tokens']],
  [/half built|half-built/, ['administer.ship', 'ships.company']],
  [/: company-controlled|company-controlled \(/, ['deploy.governorship', 'office.governor']],
  [/capital of an empire|empire strength/, ['empire', 'crisis.invasion']],
  [/dominated by|flag/, ['empire', 'region.alignment']],
  [/: independent|tower of|tower \d|\bdome\b/, ['region.strength', 'region.alignment']],
  [/elephant/, ['elephant.basics', 'elephant.march']],
  [/next event|event tile|event deck|draw stack/, ['events.resolve', 'phase.events']],
  // ships and the sea
  [/company ship|china office ship/, ['ships.company', 'office.superintendent']],
  [/leased|extra ship/, ['shipping.lease', 'ships.company']],
  [/family ship|player ship|\bship\b.*(in the|fitted|unfitted|in port)|ship card/, ['ships.player', 'shipping.fit']],
  [/in port|shipyard/, ['action.purchase_shipyard', 'ships.player']],
  [/sea:|sea zone|\bsea\b.*ships|west indian|south indian|east indian|indian ocean|click to list/, ['sea.zones', 'storms']],
  [/\bchina\b/, ['office.superintendent', 'action.trade_china']],
  // armies
  [/commander/, ['army.commander', 'army.commander_assign']],
  [/regiment/, ['army.regiments_alliances', 'administer.regiment']],
  [/strength \d.*costs|local alliance|alliance/, ['army.alliance', 'army.alliance_buy']],
  [/officer.*\(exhausted\)|exhausted/, ['army.exhaust', 'army.box']],
  [/officer in the army|officers?-in-training|trainee/, ['army.officers_training', 'army.box']],
  [/\bofficer/, ['army.box', 'army.officers_training']],
  [/\barmy\b/, ['army.box', 'presidency']],
  // offices
  [/governor general/, ['office.governor_general', 'action.govern']],
  [/superintendent/, ['office.superintendent', 'action.trade_china']],
  [/\btreasury:/, ['money.cash_flow', 'chairman.allocate']],
  [/vacant office|vacant offices/, ['office.vacant', 'office.cards']],
  [/\bchairman/, ['office.chairman', 'office.chairman_election']],
  [/director of trade/, ['office.director_of_trade', 'envoy.special']],
  [/manager of shipping/, ['office.manager_of_shipping', 'shipping.fit']],
  [/military affairs/, ['office.military_affairs', 'army.transfers']],
  [/president of|\bpresident\b/, ['office.president', 'action.trade']],
  [/\bgovernor\b/, ['office.governor', 'action.administer']],
  // company tracks
  [/^(no|\d+) dividends?\b/, ['revenue.dividends', 'court.shares']], // the dividend hotspots on the Balance track ("1 dividend (£4)", "No dividends: confirm")
  [/^standing|company is expected|standing f|expectations/, ['track.standing', 'revenue.expectations']],
  [/company debt|\bdebt\b.*£|lined space/, ['track.debt', 'court.new_shares']],
  [/company balance|\bbalance\b.*£/, ['track.balance', 'chairman.allocate']],
  [/turn \d+ of|turn marker/, ['track.turn', 'game.end']],
  [/support for the law|votes? marker|votes track/, ['track.votes', 'votes.round']],
  [/current phase|phase pawn|phase track/, ['track.phase', 'sequence']],
  [/victory point|\bvp\b/, ['track.vp', 'final.scoring']],
  [/power:|power token|power track/, ['track.power', 'power.sources']],
  // court, shares, prizes
  [/debtors?.? prison/, ['firm.debtors_prison', 'firm.expenses']],
  [/stock exchange/, ['action.seek_share', 'court.new_shares']],
  [/share.*(vp|victory)|shares are worth/, ['court.share_vp_token', 'final.court']],
  [/company share|court of directors|\bshares?\b/, ['court.shares', 'revenue.dividends']],
  [/pensioner/, ['pensioners.return', 'retirements']],
  [/prestige deck|blackmail deck|london season|london display/, ['london.display', 'prestige.step']],
  [/prize|upkeep/, ['prizes.box', 'upkeep.pay']],
  [/window tax|window icon/, ['policy.window_tax', 'prizes.upkeep_window']],
  [/\bfirm\b/, ['firm.forming', 'deregulation']],
  // Parliament and the tray
  [/policy dial|current policy|policy/, ['policy.select', 'phase.parliament']],
  [/prime minister/, ['pieces.prime_minister', 'phase.parliament']],
  [/opposition/, ['votes.opposition_leader', 'votes.opposition']],
  [/law deck|laws in force|passed law|\blaw\b/, ['cards.laws', 'vote.pass']],
  [/promise/, ['promise.cards', 'negotiation']],
  [/blackmail/, ['cards.blackmail', 'cards.prestige_blackmail']],
  [/spouse/, ['cards.spouse', 'cards.spouse_discount']],
  [/opportunity/, ['family.opportunity', 'phase.family']],
  [/trophy|trophies/, ['trophy.pieces', 'deploy.trophies']],
  [/at sea|\(fitted|unfitted/, ['ships.player', 'shipping.fit']],
  [/family pieces in the supply|family member/, ['family.members', 'family.out_of_pieces']],
  [/dice|die showing|\bdie\b/, ['check.dice', 'check.results']],
  [/storm/, ['storms', 'storm.die']],
]

/** Class names -> topics (the parts of the screen that carry no title). */
export const CLASS_RULES: readonly (readonly [string, Out])[] = [
  ['tray-dial', ['policy.select', 'phase.parliament']], ['dw-seg', ['policy.select', 'policy.tax']], ['dw', ['policy.select', 'phase.parliament']],
  ['tray-law', ['cards.laws', 'vote.pass']], ['tray-laws', ['cards.laws', 'vote.pass']], ['deck', ['cards.laws', 'phase.parliament']], ['tray-opp', ['votes.opposition_leader', 'votes.opposition']],
  ['tray-seat', ['pieces.prime_minister', 'phase.parliament']], ['tray-floor', ['phase.parliament', 'parliament.debate']], ['tray-parl', ['phase.parliament', 'policy.select']],
  ['matchip', ['family.pieces', 'money.cash_flow']], ['matpanel', ['family.pieces', 'family.members']], ['tray', ['phase.parliament', 'cards.laws']], ['turnctr', ['track.turn', 'game.end']], ['pips', ['track.turn', 'game.end']],
  ['dice-row', ['check.dice', 'check.results']], ['die-real', ['check.dice', 'check.results']], ['die-drawn', ['check.dice', 'check.results']],
  ['log-res', ['check.results', 'check.dice']],
  ['cc-share-vp-hit', ['court.share_vp_token', 'final.court']], ['cc-prison', ['firm.debtors_prison', 'firm.expenses']], ['cc-pile', ['london.display', 'prestige.step']],
  ['of-acting', ['phase.operation', 'board.ribbon']], ['tm-next-tile', ['events.resolve', 'phase.events']], ['tm-elephant', ['elephant.basics', 'elephant.march']],
  ['pc-elephant', ['elephant.basics', 'elephant.march']],
]

/** Printed labels on the family mat (the text of a slot) -> topics. */
export const LABEL_RULES: readonly (readonly [RegExp, Out])[] = [
  [/^shipyard/, ['action.purchase_shipyard', 'ships.player']], [/^workshop/, ['action.purchase_workshop', 'pieces.enterprises']], [/^luxur/, ['action.purchase_luxury', 'pieces.enterprises']],
  [/spouse|blackmail|prestige/, ['cards.prestige_blackmail', 'cards.spouse']], [/^offices?/, ['office.cards', 'phase.hiring']], [/^writers?/, ['action.enlist_writer', 'trade.fill']],
  [/^officers?/, ['action.enlist_officer', 'army.officers_training']], [/^(company )?shares?/, ['court.shares', 'action.seek_share']], [/treasury|^cash|^£/, ['money.cash_flow', 'negotiation.cash']],
  [/^firm|^strateg/, ['firm.forming', 'firm.strategy']], [/^promise/, ['promise.cards', 'negotiation']], [/^trophies|^trophy/, ['trophy.pieces', 'deploy.trophies']],
  [/^pensioner|^retire/, ['retirements', 'pensioners.return']], [/^laws?|^passed/, ['cards.laws', 'vote.pass']], [/^family/, ['family.pieces', 'family.members']],
]
const lc = (s: string | null | undefined): string => (s ?? '').toLowerCase()

/** Phase names as the Guide's roadmap prints them -> topic. */
const PHASE_WORDS: readonly (readonly [RegExp, string])[] = [
  [/^london/, 'phase.london'], [/^family/, 'phase.family'], [/^firms/, 'phase.firms'], [/^hiring/, 'phase.hiring'], [/^(company )?operation/, 'phase.operation'], [/^bonuses/, 'phase.bonuses'],
  [/^revenue/, 'phase.revenue'], [/^events/, 'phase.events'], [/^parliament/, 'phase.parliament'], [/^upkeep/, 'upkeep.pay'],
]
export const topicOfPhaseName = (name: string): string | null => PHASE_WORDS.find(([re]) => re.test(lc(name).trim()))?.[1] ?? null

/** The topics a plain description of one element points at (empty when it says nothing about a rule). */
export function topicsOfNode(n: RNode): string[] {
  if (n.rule) { const r = n.rule.split(',').filter(hasTopic); if (r.length) return r }
  const cls = new Set(n.cls)
  if (cls.has('gd-ph') || cls.has('gd-ph-name')) { const t = topicOfPhaseName(n.title ?? n.text ?? ''); if (t && hasTopic(t)) return [t, 'sequence'] }
  for (const [c, out] of CLASS_RULES) if (cls.has(c)) { const r = ids(out).filter(hasTopic); if (r.length) return r }
  if (n.text && (cls.has('mat-slot-box') || cls.has('mat-ink-t') || cls.has('mat-plaque-t') || cls.has('matpanel-t'))) {
    const w = lc(n.text).trim()
    for (const [re, out] of LABEL_RULES) if (re.test(w)) { const r = ids(out).filter(hasTopic); if (r.length) return r }
  }
  for (const sig of [n.title, n.aria, n.alt]) {
    const w = lc(sig)
    if (!w) continue
    for (const [re, out] of WORD_RULES) if (re.test(w)) { const r = ids(out).filter(hasTopic); if (r.length) return r }
  }
  return []
}

// ───────────────────────────── where on the printed board ─────────────────────────────
/** Anchor-name prefix -> topics. Longest prefix wins. Names are those of boardLayout.allAnchors(). */
const ANCHOR_RULES: readonly (readonly [string, Out])[] = [
  ['tracks.standing', ['track.standing', 'revenue.expectations']], ['tracks.debt', ['track.debt', 'court.new_shares']], ['tracks.balance', ['track.balance', 'chairman.allocate']],
  ['tracks.vpNeg', ['track.vp', 'final.scoring']], ['tracks.vp', ['track.vp', 'final.scoring']], ['tracks.votes', ['track.votes', 'votes.round']], ['tracks.turn', ['track.turn', 'game.end']],
  ['tracks.powerTree', ['track.power', 'power.sources']], ['votePass', ['vote.pass', 'track.votes']], ['voteFail', ['vote.fail', 'track.votes']], ['powerBadge', ['power.sources', 'track.power']],
  ['turnEndMarks', ['game.end', 'track.turn']],
  ['prizes.cost', ['prizes.box', 'retirements.cost']], ['prizes.upkeep', ['upkeep.pay', 'prizes.upkeep_window']], ['prizes.windows', ['policy.window_tax', 'prizes.upkeep_window']],
  ['prizes.vp', ['prizes.box', 'track.vp']], ['prizes', ['prizes.box', 'upkeep.pay']],
  ['court.stock', ['action.seek_share', 'court.new_shares']], ['court.chairman', ['chairman.slot', 'office.chairman']], ['court.lower', ['chairman.slot', 'office.chairman']], ['court', ['court.shares', 'court.new_shares']],
  ['pensioners', ['pensioners.return', 'retirements']], ['vacantOffices', ['office.vacant', 'office.cards']], ['endGameScoring', ['final.scoring', 'power.award']], ['londonSeason', ['london.display', 'prestige.step']],
  ['armies.bombay.commander', ['army.commander', 'army.commander_assign']], ['armies', ['army.box', 'presidency']],
  ['offices.military_affairs.officersInTraining', ['army.officers_training', 'action.enlist_officer']],
  ['seaZones', ['sea.zones', 'storms']], ['china', ['office.superintendent', 'action.trade_china']],
  ['map.orders', ['order.basics', 'action.trade']], ['map.domes', ['region.strength', 'map.tower_dome_flags']], ['map.loot', ['map.loot_control_tokens', 'deploy.loot']], ['map.governor', ['office.governor', 'deploy.governorship']],
  ['map.flag', ['empire', 'map.tower_dome_flags']], ['map.unrest', ['pieces.cubes', 'administer.failure']], ['map.elephant', ['elephant.basics', 'elephant.march']],
  ['map.label', ['region.strength', 'map.regions']], ['map.bbox', ['region.strength', 'map.regions']],
]
const ARMY_PART: Record<string, Out> = {
  commander: ['army.commander', 'army.commander_assign'], ready: ['army.box', 'army.exhaust'], readyRect: ['army.box', 'army.exhaust'], exhausted: ['army.exhaust', 'army.box'], exhaustedRect: ['army.exhaust', 'army.box'],
  allianceHex: ['army.alliance', 'army.alliance_buy'], alliances: ['army.alliance', 'army.alliance_buy'], rect: ['army.box', 'presidency'],
}
const OFFICE_PART: Record<string, Out> = {
  card: ['office.cards', 'office.vacant'], holder: ['office.cards', 'hiring.nepotism'], ribbon: ['board.ribbon', 'phase.operation'], fatigue: ['attrition', 'pieces.cubes'],
  treasury: ['money.cash_flow', 'chairman.allocate'], writers: ['action.enlist_writer', 'trade.fill'], officersInTraining: ['army.officers_training', 'action.enlist_officer'],
}
const OFFICE_ID_TOPIC: Record<string, string> = {
  chairman: 'office.chairman', director_of_trade: 'office.director_of_trade', manager_of_shipping: 'office.manager_of_shipping', military_affairs: 'office.military_affairs',
  president_bombay: 'office.president', president_madras: 'office.president', president_bengal: 'office.president',
}

/** Topics of one named anchor of boardLayout.ts (`tracks.debt.3`). */
export function topicsOfAnchor(name: string): string[] {
  let out: Out | null = null
  const parts = name.split('.')
  if (parts[0] === 'armies' && parts[2]) out = ARMY_PART[parts[2]] ?? null
  else if (parts[0] === 'offices' && parts[1] && parts[2]) {
    const base = OFFICE_ID_TOPIC[parts[1]]
    const part = OFFICE_PART[parts[2]]
    out = part ? (parts[2] === 'card' || parts[2] === 'holder' ? [base ?? 'office.cards', ...ids(part)] : part) : base ? [base] : null
  } else if (parts[0] === 'phase' && parts[1]) {
    const t = PHASE_SPACE_TOPIC[parts[1]]
    out = t ? [t, 'sequence'] : null
  } else {
    let len = -1
    for (const [p, o] of ANCHOR_RULES) if ((name === p || name.startsWith(p + '.')) && p.length > len) { out = o; len = p.length }
  }
  return out ? ids(out).filter(hasTopic) : []
}

/** Anchor lookup (cached): rectangles and points of boardLayout in board points. */
let anchors: ReturnType<typeof L.allAnchors> | null = null
const PT_RADIUS = 30
/** The anchor under a board point: the nearest point anchor within PT_RADIUS (track spaces, slots), else the smallest rectangle that contains it. */
export function anchorAt(bx: number, by: number): string | null {
  anchors ??= L.allAnchors()
  let bestPt: { n: string; d: number } | null = null
  let bestRect: { n: string; a: number } | null = null
  for (const a of anchors) {
    if (a.name.startsWith('map.')) continue // regions are tested by outline below (orders are real pieces with titles)
    if (a.kind === 'pt') {
      const d = Math.hypot(a.x - bx, a.y - by)
      if (d <= PT_RADIUS && (!bestPt || d < bestPt.d)) bestPt = { n: a.name, d }
    } else if (bx >= a.x && bx <= a.x + a.w && by >= a.y && by <= a.y + a.h) {
      const area = a.w * a.h
      if (!bestRect || area < bestRect.a) bestRect = { n: a.name, a: area }
    }
  }
  return bestPt?.n ?? bestRect?.n ?? null
}

/** The region whose outline contains the board point (the map starts at x = 1338). */
export function regionAt(bx: number, by: number): L.RegionId | null {
  if (bx < 1338) return null
  for (const r of L.REGION_IDS) if (L.pointInRegion(r, [bx, by])) return r
  return null
}
/** Topics of a region by its state (Company-controlled, an empire's capital, dominated, independent). */
export function topicsOfRegion(s: GameState | null, r: L.RegionId): string[] {
  if (!s) return ['map.regions', 'region.strength']
  const info = regionInfo(s, r)
  if (info.controlled) return ['deploy.governorship', 'office.governor', 'region.loss']
  if (info.role === 'capital') return ['empire', 'region.strength', 'crisis.invasion']
  if (info.role === 'dominated') return ['region.alignment', 'empire', 'crisis.rebellion']
  return ['region.strength', 'region.alignment', 'map.regions']
}

/** Topics of a point on the board (board points): an anchor first, then a region outline. */
export function topicsOfBoardPoint(s: GameState | null, bx: number, by: number): string[] {
  const a = anchorAt(bx, by)
  if (a) { const t = topicsOfAnchor(a); if (t.length) return t }
  const r = regionAt(bx, by)
  if (r) return topicsOfRegion(s, r)
  return []
}

// ───────────────────────────── the whole answer ─────────────────────────────
export interface Probe {
  /** the element and its ancestors, nearest first (the walk stops at the page) */
  chain: readonly RNode[]
  /** the pointer in board points when it is over the table's stage */
  board?: { x: number; y: number } | null
  /** whether the target is a piece / printed thing of the stage (so the board geometry applies) or the dock / decision panel */
  inStage?: boolean
  inDecision?: boolean
}

/** Resolve a probe to topic ids, best first (at least one). */
export function resolveTopics(p: Probe, s: GameState | null): string[] {
  let generic: string[] | null = null // a family piece is just "a family member": an ancestor that says more (the Commander of an Army, a writer on an order) wins
  for (const n of p.chain) { const t = topicsOfNode(n); if (!t.length) continue; if (t[0] === 'family.members' && !generic) { generic = t; continue } return t }
  if (generic) return generic
  if (p.inStage && p.board) { const t = topicsOfBoardPoint(s, p.board.x, p.board.y); if (t.length) return t }
  const pend = pendingTopic(s?.pending?.kind)
  const phase = phaseTopic(s)
  if (p.inDecision && pend) return [pend, phase]
  return [pend ?? phase, ...(pend ? [phase] : [])]
}
