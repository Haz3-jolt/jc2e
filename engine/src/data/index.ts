// Typed, normalised game data. Sources: ./json/*.json (extracted from the print-and-play files and
// spot-checked, see data/SPOTCHECK.md) plus a few hand-coded tables from the rulebook.
import mapJson from './json/map.json'
import eventsJson from './json/events.json'
import lawsJson from './json/law_prestige_cards.json'
import officesJson from './json/offices_failure.json'
import setupJson from './json/setup_cards.json'
import type {
  Consequence,
  EnterpriseType,
  FamilyAction,
  OfficeId,
  PolicyTarget,
  Presidency,
  RegionId,
  ScenarioId,
  SeaZone,
} from '../types.js'
import { REGIONS } from '../types.js'

export type Shape = 'circle' | 'triangle' | 'square'

// ───────────────────────────── map ─────────────────────────────
export interface OrderDef {
  id: string
  region: RegionId
  value: number
  smallValue: number
  homePort: boolean
  /** 1 = northernmost within its region. */
  northRank: number
}
export interface RegionDef {
  id: RegionId
  name: string
  homePresidency: Presidency | null
  neighborsClockwise: RegionId[]
  /** Border markers printed on this region's side: marker shape -> neighbour faced. */
  borderByShape: Partial<Record<Shape, RegionId>>
  orders: string[]
  /** £ printed on the loot token of this region (per-region config). */
  lootValue: number
  exportIcons: number
}

export const REGION_DEFS = {} as Record<RegionId, RegionDef>
export const ORDER_DEFS: Record<string, OrderDef> = {}
for (const r of mapJson.regions as any[]) {
  const id = r.id as RegionId
  const borderByShape: Partial<Record<Shape, RegionId>> = {}
  for (const b of r.borders as { with: RegionId; shape: Shape | null }[]) if (b.shape) borderByShape[b.shape] = b.with
  REGION_DEFS[id] = {
    id,
    name: r.name,
    homePresidency: r.home_presidency,
    neighborsClockwise: r.neighbors_clockwise,
    borderByShape,
    orders: r.orders.map((o: any) => o.id),
    lootValue: r.loot_value,
    exportIcons: r.export_icons,
  }
  for (const o of r.orders) {
    ORDER_DEFS[o.id] = {
      id: o.id,
      region: id,
      value: o.value,
      smallValue: o.small_value,
      homePort: o.home_port,
      northRank: o.north_rank,
    }
  }
}
export const ORDER_IDS = Object.keys(ORDER_DEFS)
/** Dotted links between orders (undirected). */
export const ORDER_LINKS: [string, string][] = (mapJson.order_links as [string, string][]).map(([a, b]) => [a, b])
export const ORDER_NEIGHBORS: Record<string, string[]> = {}
for (const id of ORDER_IDS) ORDER_NEIGHBORS[id] = []
for (const [a, b] of ORDER_LINKS) {
  ORDER_NEIGHBORS[a]!.push(b)
  ORDER_NEIGHBORS[b]!.push(a)
}
/** Presidency -> home port order id and home region. */
export const HOME_PORT: Record<Presidency, string> = { bombay: 'bombay_3', madras: 'madras_1', bengal: 'bengal_2' }
export const HOME_REGION: Record<Presidency, RegionId> = { bombay: 'bombay', madras: 'madras', bengal: 'bengal' }
/** Presidency attached to each sea zone (storms & Foreign Invasion). */
export const ZONE_PRESIDENCY: Record<SeaZone, Presidency> = { W: 'bombay', S: 'madras', E: 'bengal' }
export const PRESIDENCY_ZONE: Record<Presidency, SeaZone> = { bombay: 'W', madras: 'S', bengal: 'E' }
export const EXPORT_ICONS_TOTAL = Object.values(REGION_DEFS).reduce((n, r) => n + r.exportIcons, 0)

export function neighborsOf(r: RegionId): RegionId[] {
  return REGION_DEFS[r].neighborsClockwise
}

// ───────────────────────────── event tiles ─────────────────────────────
export type EventType = 'crisis' | 'turmoil' | 'windfall' | 'leader' | 'peace' | 'shuffle' | 'foreign_invasion'
export interface EventTileDef {
  id: string
  type: EventType
  modifier: number | null
  windfall: number | null
  /** Region painted on the tile's face-down side: where the PREVIOUSLY flipped tile's event happens once this is on top. */
  region: RegionId
  /** Elephant's March shape printed on the tile's event side. */
  shape: Shape | null
}
export const EVENT_TILES: Record<string, EventTileDef> = {}
for (const t of eventsJson.tiles as any[]) {
  EVENT_TILES[t.id] = {
    id: t.id,
    type: t.type,
    modifier: t.modifier,
    windfall: t.windfall_value,
    region: String(t.region).toLowerCase() as RegionId,
    shape: t.shape === 'none' ? null : t.shape,
  }
}
export const EVENT_TILE_IDS = Object.keys(EVENT_TILES)

// ───────────────────────────── laws / policy ─────────────────────────────
export interface LawDef {
  id: string
  name: string
  number: number
  dilemma: boolean
  /** starting support; null for the Deregulation special session (computed from Standing/Debt). */
  support: number | null
  /** bottom icon: target icon OR a consequence label (TAX/POWER/BONUS), or neither. */
  target: PolicyTarget | null
  label: Consequence | null
  extraAction: FamilyAction | null
  text: string
}
export const LAWS: Record<string, LawDef> = {}
for (const l of lawsJson.laws as any[]) {
  LAWS[l.id] = {
    id: l.id,
    name: l.name,
    number: l.number,
    dilemma: l.dilemma,
    support: typeof l.starting_support === 'number' ? l.starting_support : null,
    target: l.policy_icon ? l.policy_icon.value : null,
    label: l.card_label ? (String(l.card_label).toLowerCase() as Consequence) : null,
    extraAction: l.extra_action ? l.extra_action.family_action : null,
    text: l.text ?? '',
  }
}
export const LAW_IDS = Object.keys(LAWS)

export interface DialSpace {
  index: number
  consequence: Consequence
  windowTax: boolean
  target: PolicyTarget
  scenarioMark: ScenarioId | null
}
import tracksJson from './json/tracks_and_dial.json'
export const DIAL: DialSpace[] = (tracksJson.policy_dial as any[]).map((d) => ({
  index: d.index,
  consequence: d.consequence,
  windowTax: d.window_tax,
  target: d.target,
  scenarioMark: d.scenario_mark ? (String(d.scenario_mark) as ScenarioId) : null,
}))
export const DIAL_START: Record<ScenarioId, number> = {
  '1710': DIAL.find((d) => d.scenarioMark === ('1710' as ScenarioId))!.index,
  '1758': DIAL.find((d) => d.scenarioMark === ('1758' as ScenarioId))!.index,
  '1813': DIAL.find((d) => d.scenarioMark === ('1813' as ScenarioId))!.index,
  long_1710: DIAL.find((d) => d.scenarioMark === ('1710' as ScenarioId))!.index,
}

// ───────────────────────────── prestige / blackmail ─────────────────────────────
export interface PrestigeDef {
  id: string
  name: string
  kind: 'spouse' | 'enterprise'
  vp: number
  discount: number
  votes: number
  /** Power icon printed on the card (round badge): Becky Sharp 2, Scottish Castle 3; 0 otherwise. */
  power: number
  /** Window-tax icons printed on the card (Scottish Castle 2). */
  windows: number
  enterpriseType: EnterpriseType | null
  text: string
}
export const PRESTIGE: Record<string, PrestigeDef> = {}
for (const p of lawsJson.prestige as any[]) {
  PRESTIGE[p.id] = {
    id: p.id,
    name: p.name,
    kind: p.kind,
    vp: p.victory_points ?? 0,
    discount: p.retirement_discount_gbp ?? 0,
    votes: p.vote_icons ?? 0,
    power: p.power_value ?? 0,
    windows: p.window_icons ?? 0,
    enterpriseType: p.enterprise_type,
    text: p.text ?? '',
  }
}
export interface BlackmailDef {
  id: string
  name: string
  power: number
  text: string
}
export const BLACKMAIL: Record<string, BlackmailDef> = {}
for (const b of lawsJson.blackmail as any[]) {
  BLACKMAIL[b.id] = { id: b.id, name: b.name, power: b.power_icon_value ?? 0, text: b.text ?? '' }
}
export const SHIP_NAMES: string[] = (lawsJson.enterprises_small as any).shipyard.names

// ───────────────────────────── offices ─────────────────────────────
export type OfficeKind =
  | 'chairman'
  | 'director'
  | 'manager_shipping'
  | 'military_affairs'
  | 'president'
  | 'governor'
  | 'superintendent'
  | 'governor_general'
export interface OfficeDef {
  id: OfficeId
  name: string
  kind: OfficeKind
  /** Hiring order printed on the card back. */
  order: number
  /** Presidency for President offices; for governors: the home presidency if one of the three, else null (dynamic). */
  presidency: Presidency | null
  region: RegionId | null
  attrition: number
  initialDice: number | null
  hasTreasury: boolean
}
const PRES: Presidency[] = ['bombay', 'madras', 'bengal']
export const OFFICE_DEFS: Record<OfficeId, OfficeDef> = {} as Record<OfficeId, OfficeDef>
const addOffice = (o: OfficeDef) => (OFFICE_DEFS[o.id] = o)
addOffice({ id: 'chairman', name: 'Chairman', kind: 'chairman', order: 1, presidency: null, region: null, attrition: 1, initialDice: null, hasTreasury: false })
addOffice({ id: 'director_of_trade', name: 'Director of Trade', kind: 'director', order: 2, presidency: null, region: null, attrition: 0, initialDice: null, hasTreasury: true })
addOffice({ id: 'manager_of_shipping', name: 'Manager of Shipping', kind: 'manager_shipping', order: 3, presidency: null, region: null, attrition: 0, initialDice: null, hasTreasury: true })
addOffice({ id: 'military_affairs', name: 'Military Affairs', kind: 'military_affairs', order: 4, presidency: null, region: null, attrition: 0, initialDice: null, hasTreasury: false /* board box shows barracks + musket, no coins */ })
PRES.forEach((p, i) =>
  addOffice({ id: `president_${p}` as OfficeId, name: `President of ${p[0]!.toUpperCase()}${p.slice(1)}`, kind: 'president', order: 5 + i, presidency: p, region: HOME_REGION[p], attrition: 0, initialDice: null, hasTreasury: true }),
)
addOffice({ id: 'superintendent_china', name: 'Superintendent of Trade in China', kind: 'superintendent', order: 8, presidency: null, region: null, attrition: 0, initialDice: null, hasTreasury: false })
addOffice({ id: 'governor_general', name: 'Governor General', kind: 'governor_general', order: 2, presidency: null, region: null, attrition: 0, initialDice: null, hasTreasury: true })
const GOV_DICE: Record<RegionId, number> = { bombay: 3, madras: 4, bengal: 4, punjab: 3, delhi: 4, maratha: 3, hyderabad: 3, mysore: 3 }
const GOV_ORDER: RegionId[] = ['bombay', 'madras', 'bengal', 'punjab', 'delhi', 'maratha', 'hyderabad', 'mysore']
GOV_ORDER.forEach((r, i) =>
  addOffice({ id: `governor_${r}` as OfficeId, name: `Governor of ${r[0]!.toUpperCase()}${r.slice(1)}`, kind: 'governor', order: 9 + i, presidency: null, region: r, attrition: 0, initialDice: GOV_DICE[r], hasTreasury: false }),
)
export const OFFICE_IDS = Object.keys(OFFICE_DEFS) as OfficeId[]
export function presidentOf(p: Presidency): OfficeId {
  return `president_${p}` as OfficeId
}
export function governorOf(r: RegionId): OfficeId {
  return `governor_${r}` as OfficeId
}
/** Order of company operation along the red ribbon (without presidencies' sub-order). */
export const OPERATION_ORDER: OfficeId[] = [
  'chairman',
  'director_of_trade', // or governor_general in its place
  'manager_of_shipping',
  'military_affairs',
  'president_bombay',
  'president_madras',
  'president_bengal',
  'superintendent_china',
]

export interface FailureCardDef {
  id: string
  name: string
  text: string
}
export const FAILURE_CARDS: FailureCardDef[] = (officesJson.failure_cards as any[]).map((f) => ({ id: f.id, name: f.name, text: f.penalty_text }))

// ───────────────────────────── board tracks ─────────────────────────────
export interface PrizeDef {
  index: number
  cost: number
  vp: number
  upkeep: number
  windows: number
}
export const PRIZES: PrizeDef[] = (tracksJson.prizes as any[]).map((p, i) => ({
  index: i,
  cost: p.purchase_cost,
  vp: p.victory_points,
  upkeep: p.upkeep,
  windows: p.window_tax_icons,
}))
/** Stock Exchange slot prices left→right. The rightmost occupied slot becomes a share first. */
export const STOCK_PRICES = [2, 3, 3, 4, 5]
/** Standing track: index 0 = F (failure). */
export const STANDING = {
  failure: 0,
  expectations: [0, 4, 6, 8, 10, 12, 14, 16], // index 0 unused
  lined: [1, 2, 3],
  star: 1,
  special: 4, // the "S" space placed after Deregulation passes
  max: 7,
}
export const DEBT = { max: 8, lined: [5, 6, 7, 8], star: 8 }
/** Power track positions: 0 top (2), 1 second (1), 2 bottom-left (0), 3 bottom-right (0). */
export const POWER_VALUES = [2, 1, 0, 0]
export const POWER_START: PolicyTarget[] = ['social', 'company_share', 'shipping', 'manufacturing']
export const POWER_AWARD = (finalTurn: number): { first: number; second: number } =>
  finalTurn <= 3 ? { first: 3, second: 1 } : finalTurn <= 6 ? { first: 5, second: 2 } : { first: 8, second: 4 }

// ───────────────────────────── local alliances ─────────────────────────────
export interface AllianceDef {
  id: string
  name: string
  army: Presidency
  strength: number
  cost: number
}
export const ALLIANCES: AllianceDef[] = [
  { id: 'rajput_prince', name: 'Rajput Prince', army: 'bombay', strength: 3, cost: 5 },
  { id: 'sikhs', name: 'Sikhs', army: 'bombay', strength: 2, cost: 3 },
  { id: 'nizam', name: 'The Nizam', army: 'madras', strength: 2, cost: 3 },
  { id: 'arcot', name: 'Arcot', army: 'madras', strength: 2, cost: 4 },
  { id: 'awadh', name: 'Awadh', army: 'bengal', strength: 2, cost: 4 },
  { id: 'jagat_seths', name: 'Jagat Seths', army: 'bengal', strength: 2, cost: 4 },
  { id: 'orissa', name: 'Orissa', army: 'bengal', strength: 1, cost: 2 },
]
export const ALLIANCE_BY_ID: Record<string, AllianceDef> = Object.fromEntries(ALLIANCES.map((a) => [a.id, a]))

// ───────────────────────────── piece limits ─────────────────────────────
export const LIMITS = {
  familyPieces: 18,
  /** the Crown family has the pieces of two players (rules p43). */
  crownFamilyPieces: 36,
  towerLevels: 20,
  regiments: 20,
  unrest: 30,
  flags: 3, // empires (capital + dominated flags of one colour each)
  extraShips: 14, // shared pool of extra + company ships by type is approximate (see rules)
  companyShipsPool: 14,
}

// ───────────────────────────── setup cards ─────────────────────────────
export type SetupItem =
  | { kind: 'office'; office: OfficeId }
  | { kind: 'company_share' }
  | { kind: 'cash'; amount: number }
  | { kind: 'prime_minister' }
  | { kind: 'blackmail' }
  | { kind: 'shipyard'; ship: SeaZone | 'unfitted' }
  | { kind: 'workshop' }
  | { kind: 'luxury' }
  | { kind: 'writer'; presidency: Presidency }
  | { kind: 'officer'; army: Presidency }
  | { kind: 'officer_in_training' }
  | { kind: 'commander'; army: Presidency }
  | { kind: 'trophy'; n: number }
  | { kind: 'prize'; vp: number }
  | { kind: 'private_firm' }
  | { kind: 'company_ship' }
export interface SetupCardDef {
  id: string
  scenario: '1710' | '1758' | '1813'
  extra: boolean
  items: SetupItem[]
}
const pres = (s: string): Presidency => {
  const m = /bombay|madras|bengal/i.exec(s)
  if (!m) throw new Error('presidency not found in ' + s)
  return m[0].toLowerCase() as Presidency
}
function officeFromName(name: string): OfficeId {
  const n = name.toLowerCase()
  if (n.startsWith('chairman')) return 'chairman'
  if (n.startsWith('manager of shipping')) return 'manager_of_shipping'
  if (n.startsWith('military affairs')) return 'military_affairs'
  if (n.startsWith('director of trade')) return 'director_of_trade'
  if (n.startsWith('governor general')) return 'governor_general'
  if (n.includes('china')) return 'superintendent_china'
  if (n.startsWith('president of')) return presidentOf(pres(n))
  if (n.startsWith('governor of')) return `governor_${pres(n)}` as OfficeId
  throw new Error('unknown office ' + name)
}
export const SETUP_CARDS: SetupCardDef[] = (setupJson.cards as any[]).map((c) => {
  const items: SetupItem[] = []
  const raw = c.items as { kind: string; detail: string }[]
  for (let i = 0; i < raw.length; i++) {
    const { kind, detail } = raw[i]!
    switch (kind) {
      case 'office':
      case 'presidency_office':
        items.push({ kind: 'office', office: officeFromName(detail) })
        break
      case 'other':
        if (/^governor of/i.test(detail)) items.push({ kind: 'office', office: officeFromName(detail) })
        else if (/company ship/i.test(detail)) items.push({ kind: 'company_ship' })
        else throw new Error('unknown other item ' + detail)
        break
      case 'company_share':
        items.push({ kind: 'company_share' })
        break
      case 'cash':
        items.push({ kind: 'cash', amount: Number(/(\d+)/.exec(detail)![1]) })
        break
      case 'prime_minister':
        items.push({ kind: 'prime_minister' })
        break
      case 'blackmail':
        items.push({ kind: 'blackmail' })
        break
      case 'shipyard': {
        const next = raw[i + 1]
        if (!next || next.kind !== 'ship_placement') throw new Error('shipyard without placement in ' + c.id)
        const d = next.detail.toLowerCase()
        const ship: SeaZone | 'unfitted' = d.includes('unfitted') ? 'unfitted' : d.includes('west') ? 'W' : d.includes('south') ? 'S' : 'E'
        items.push({ kind: 'shipyard', ship })
        i++
        break
      }
      case 'workshop':
        items.push({ kind: 'workshop' })
        break
      case 'luxury':
        items.push({ kind: 'luxury' })
        break
      case 'writer':
        items.push({ kind: 'writer', presidency: pres(detail) })
        break
      case 'officer':
        items.push({ kind: 'officer', army: pres(detail) })
        break
      case 'officer_in_training':
        items.push({ kind: 'officer_in_training' })
        break
      case 'commander':
        items.push({ kind: 'commander', army: pres(detail) })
        break
      case 'trophy':
        items.push({ kind: 'trophy', n: Number(/(\d+)/.exec(detail)![1]) })
        break
      case 'prize':
        items.push({ kind: 'prize', vp: Number(/(\d+)/.exec(detail)![1]) })
        break
      case 'private_firm':
        items.push({ kind: 'private_firm' })
        break
      default:
        throw new Error(`unhandled setup item kind ${kind} in ${c.id}`)
    }
  }
  const sc = String(c.scenario).startsWith('1710') ? '1710' : String(c.scenario).startsWith('1758') ? '1758' : '1813'
  return { id: c.id, scenario: sc as '1710' | '1758' | '1813', extra: c.is_extra, items }
})

// ───────────────────────────── scenarios ─────────────────────────────
export interface ScenarioRegion {
  tower: number
  /** flag: capital | dominated by <capital> | none. */
  flag: 'capital' | RegionId | null
  closed: string[]
  /** Company-controlled at start (and which Presidency's control token it carries). */
  controlled?: Presidency
}
export interface ScenarioDef {
  id: ScenarioId
  name: string
  setupSet: '1710' | '1758' | '1813'
  startTurn: number
  finalTurn: number
  standing: number
  debt: number
  treasury: number
  passedLaws: string[]
  /** laws kept out of the deck at start (besides passed laws and the Deregulation card). */
  removedLaws: string[]
  regiments: Record<Presidency, number>
  companyShips: Record<SeaZone, number>
  deregulated: boolean
  /** Deregulation special session available (1758 and Long 1710). */
  deregulationVote: boolean
  shareValue: number
  chinaOpen: boolean
  governorGeneral: boolean
  regions: Record<RegionId, ScenarioRegion>
  elephant: { region: RegionId; facing: RegionId | null }
  recommendedPlayers: string
}
const R = (tower: number, flag: ScenarioRegion['flag'], closed: string[] = [], controlled?: Presidency): ScenarioRegion => ({ tower, flag, closed, controlled })
const y1710: Record<RegionId, ScenarioRegion> = {
  punjab: R(0, 'delhi', ['punjab_1']),
  delhi: R(1, 'capital', ['delhi_2', 'delhi_3']),
  bengal: R(1, null),
  maratha: R(2, 'delhi', ['maratha_2']),
  bombay: R(1, null, ['bombay_2']),
  hyderabad: R(1, null, ['hyderabad_1']),
  mysore: R(1, null),
  madras: R(1, null, ['madras_2']),
}
export const SCENARIOS: Record<ScenarioId, ScenarioDef> = {
  '1710': {
    id: '1710', name: '1710 Early Company', setupSet: '1710', startTurn: 1, finalTurn: 5, standing: 4, debt: 0, treasury: 3,
    passedLaws: ['law_royal_protection'], removedLaws: [], regiments: { bombay: 1, madras: 1, bengal: 1 }, companyShips: { W: 0, S: 0, E: 0 },
    deregulated: false, deregulationVote: false, shareValue: 1, chinaOpen: false, governorGeneral: false,
    regions: y1710, elephant: { region: 'maratha', facing: 'delhi' }, recommendedPlayers: '3-6; play first',
  },
  long_1710: {
    id: 'long_1710', name: 'Long 1710', setupSet: '1710', startTurn: 1, finalTurn: 8, standing: 4, debt: 0, treasury: 3,
    passedLaws: ['law_royal_protection'], removedLaws: [], regiments: { bombay: 1, madras: 1, bengal: 1 }, companyShips: { W: 0, S: 0, E: 0 },
    deregulated: false, deregulationVote: true, shareValue: 1, chinaOpen: false, governorGeneral: false,
    regions: y1710, elephant: { region: 'maratha', facing: 'delhi' }, recommendedPlayers: 'experienced; up to 8 turns',
  },
  '1758': {
    id: '1758', name: '1758 Company Under Siege', setupSet: '1758', startTurn: 3, finalTurn: 7, standing: 5, debt: 3, treasury: 4,
    passedLaws: ['law_calico_acts'], removedLaws: [], regiments: { bombay: 1, madras: 1, bengal: 1 }, companyShips: { W: 0, S: 0, E: 1 },
    deregulated: false, deregulationVote: true, shareValue: 1, chinaOpen: false, governorGeneral: false,
    regions: {
      punjab: R(1, 'delhi', ['punjab_1']),
      delhi: R(1, 'capital', ['delhi_2', 'delhi_3']),
      bengal: R(0, null, [], 'bengal'),
      maratha: R(2, null),
      bombay: R(2, null),
      hyderabad: R(1, null, ['hyderabad_1']),
      mysore: R(2, null, ['mysore_2']),
      madras: R(1, null, ['madras_1', 'madras_2']),
    },
    elephant: { region: 'delhi', facing: 'bengal' }, recommendedPlayers: 'after a few 1710 games',
  },
  '1813': {
    id: '1813', name: '1813 Post Monopoly', setupSet: '1813', startTurn: 5, finalTurn: 8, standing: 4, debt: 0, treasury: 3,
    passedLaws: ['law_military_oversight', 'law_deregulation', 'law_calico_acts'], removedLaws: ['law_governor_general'],
    regiments: { bombay: 2, madras: 2, bengal: 2 }, companyShips: { W: 1, S: 1, E: 1 },
    deregulated: true, deregulationVote: false, shareValue: 2, chinaOpen: true, governorGeneral: true,
    regions: {
      punjab: R(2, null, ['punjab_1']),
      delhi: R(1, null, ['delhi_2', 'delhi_3']),
      bengal: R(0, null, ['bengal_1', 'bengal_2'], 'bengal'),
      maratha: R(2, null, ['maratha_2']),
      bombay: R(0, null, [], 'bombay'),
      hyderabad: R(1, null),
      mysore: R(2, null),
      madras: R(0, null, ['madras_2'], 'madras'),
    },
    elephant: { region: 'mysore', facing: 'madras' }, recommendedPlayers: '5-6',
  },
}

export const FAMILY_ACTIONS: FamilyAction[] = ['enlist_writer', 'enlist_officer', 'seek_share', 'purchase_shipyard', 'purchase_workshop', 'purchase_luxury']
export const PROMISE_KINDS = ['consent_nepotism', 'vote_with_enterprises', 'officeholder_bonus', 'take_2_or_less', 'take_london_card'] as const
export { REGIONS }
