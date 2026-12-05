// Core state and protocol types for the John Company 2e rules engine.
// Everything in GameState is plain JSON (no classes, Maps, Sets, Dates) so a state can be
// stored, cloned with structuredClone, diffed, replayed and sent over a wire.

export type PlayerId = number

export const PRESIDENCIES = ['bombay', 'madras', 'bengal'] as const
export type Presidency = (typeof PRESIDENCIES)[number]

export const REGIONS = ['punjab', 'delhi', 'bengal', 'maratha', 'bombay', 'hyderabad', 'mysore', 'madras'] as const
export type RegionId = (typeof REGIONS)[number]

/** W = West Indian, S = South Indian, E = East Indian. China is a pseudo zone held by the China office. */
export const SEA_ZONES = ['W', 'S', 'E'] as const
export type SeaZone = (typeof SEA_ZONES)[number]
export type ShipLocation = 'yard' | SeaZone | 'china' | `firm:${PlayerId}`

export type EnterpriseType = 'social' | 'shipping' | 'manufacturing'
export type PolicyTarget = EnterpriseType | 'company_share'
export type Consequence = 'tax' | 'bonus' | 'power'

export type OfficeId =
  | 'chairman'
  | 'director_of_trade'
  | 'manager_of_shipping'
  | 'military_affairs'
  | 'president_bombay'
  | 'president_madras'
  | 'president_bengal'
  | 'superintendent_china'
  | 'governor_general'
  | 'governor_bombay'
  | 'governor_madras'
  | 'governor_bengal'
  | 'governor_punjab'
  | 'governor_delhi'
  | 'governor_maratha'
  | 'governor_hyderabad'
  | 'governor_mysore'

export type FamilyAction =
  | 'enlist_writer'
  | 'enlist_officer'
  | 'seek_share'
  | 'purchase_shipyard'
  | 'purchase_workshop'
  | 'purchase_luxury'

export type ScenarioId = '1710' | '1758' | '1813' | 'long_1710'

export type Phase =
  | 'setup'
  | 'special_session' // optional vote to deregulate before the London Season
  | 'london'
  | 'family'
  | 'firms'
  | 'hiring'
  | 'operation'
  | 'bonuses'
  | 'revenue'
  | 'events'
  | 'parliament'
  | 'upkeep'
  | 'final'
  | 'over'

// ───────────────────────────── map ─────────────────────────────

export interface OrderState {
  closed: boolean
  /** a "filled order" token marks an order filled by the Company or a firm this turn */
  filled: boolean
  writer: { player: PlayerId; presidency: Presidency } | null
}

export type LootState = 'loot' | 'controlled' | 'spent'

export interface RegionState {
  tower: number
  /** null when the region is not part of any empire. */
  flag: null | { kind: 'capital'; color: number } | { kind: 'dominated'; capital: RegionId; color: number }
  unrest: number
  /** Company-controlled (Governor overlay in play or Company icon when a Governor General exists). */
  controlled: boolean
  /** Presidency that holds the control token once the region is Company-controlled. */
  presidency: Presidency | null
  loot: LootState
  /** A partly built Company ship (first of two Administer successes). */
  buildingShip: boolean
}

export interface ElephantState {
  region: RegionId
  /** null = fully within `region` (looming rebellion / Company-controlled). Otherwise the neighbouring region faced. */
  facing: RegionId | null
}

// ───────────────────────────── pieces ─────────────────────────────

export type ArmyPiece =
  | { kind: 'officer'; owner: PlayerId; exhausted: boolean }
  | { kind: 'regiment'; exhausted: boolean }
  /** exhausted=true: unpurchased / spent (bottom half of the Army box); false: purchased and available (top half). */
  | { kind: 'alliance'; id: string; exhausted: boolean }

export interface ArmyState {
  commander: PlayerId | null
  pieces: ArmyPiece[]
}

export interface OfficeState {
  /** Offices not yet created (China, Governor General, Governors of uncontrolled regions) are not in play. */
  inPlay: boolean
  holder: PlayerId | null
  fatigue: number
  treasury: number
  /** Ships in the China office treasury. */
  ships: number
}

export interface ShipState {
  location: ShipLocation
  fatigued: boolean
}

export type EnterpriseKind = 'shipyard' | 'workshop' | 'luxury' | 'prestige'
export interface EnterpriseState {
  id: string
  kind: EnterpriseKind
  type: EnterpriseType
  owner: PlayerId | null
  /** workshops only: invested into a firm (flipped). */
  invested?: boolean
  /** shipyards only: name of the matching ship token. */
  ship?: string
  /** when a shipyard was returned (e.g. unpaid tax) but its fitted ship still sails, it cannot be bought again. */
  orphaned?: boolean
}

export interface BlackmailHeld {
  id: string
  faceUp: boolean
}

export interface PromiseCard {
  id: string
  guarantor: PlayerId
  kind: 'consent_nepotism' | 'vote_with_enterprises' | 'officeholder_bonus' | 'take_2_or_less' | 'take_london_card'
  holder: PlayerId
}

// ───────────────────────────── firms (Deregulation) ─────────────────────────────
export interface FirmState {
  manager: PlayerId
  shares: PlayerId[]
  valueIndex: number // 0..9 index on the Value track
  london: number
  india: number
  /** index of dividend cube on the Company Balance track; null = not yet placed. */
  dividend: number | null
  strategy: null | { kind: 'hobnob' } | { kind: 'sail'; zone: SeaZone; bid: number }
  tradeInitiative: number | null
}

export interface PlayerState {
  id: PlayerId
  name: string
  cash: number
  vp: number
  trophies: number
  /** passed-law tokens held (worth +1 power each). */
  lawTokens: number
  /** where the opportunity marker is. null = not placed / removed. */
  opportunity: FamilyAction | null
  opportunityRemoved: boolean
  blackmail: BlackmailHeld[]
  spouses: string[]
  /** ids of prestige cards held that are not enterprises or spouses are listed here too (e.g. none today). */
  firm: FirmState | null
  /** retirement discount usage this London Season / Final Scoring. */
  discountUsed: Record<string, boolean>
  /** party passed Parliament Meets votes etc. rotate cards used for voting; reset after the vote. */
  votedCards: string[]
  /** the Crown automaton's family (36 pieces, see mech/basic.ts pieceCap). */
  isCrown?: boolean
}

// ───────────────────────────── company ─────────────────────────────
export interface CompanyState {
  balance: number
  debt: number // index on the Debt track 0..8
  standing: number // index on the Standing track 0..7
  emergencyLoansThisTurn: number
  regionsLostThisTurn: number
  /** value of Company shares if the Company succeeds (±1 by default, up to ±3). */
  shareValue: number
  deregulated: boolean
  /** passed laws in order passed; the most recent extra action wins. */
  passedLaws: string[]
  chinaOpen: boolean
}

export interface ParliamentState {
  pm: PlayerId
  oppositionLeader: PlayerId | null
  dial: number // policy dial index 0..13
  /** law being voted on this turn */
  current: null | {
    lawId: string
    policyIndex: number
    support: number
    votes: Record<PlayerId, number> // votes cast for(+)/against(-) cumulative by player, for opposition leader
  }
  lawDeck: string[]
  lawDiscard: string[]
  /** unused dilemma/regular laws returned etc. live in lawDeck/lawDiscard */
}

export interface PowerState {
  // position index -> token. positions: 0 top, 1 second, 2 bottom_left, 3 bottom_right
  tokens: [PolicyTarget, PolicyTarget, PolicyTarget, PolicyTarget]
}

export interface EventsState {
  stack: string[] // tile ids, top = index 0
  discard: string[]
}

export interface RngState {
  s: number
}

/** A decision the engine is waiting on. */
export interface Pending {
  id: number
  kind: string
  player: PlayerId | null
  prompt: string
  data: Record<string, unknown>
}

export interface GameLogEntry {
  turn: number
  phase: Phase
  text: string
  data?: Record<string, unknown>
}

export interface GameConfig {
  scenario: ScenarioId
  players: number
  names?: string[]
  seed: number
  /**
   * Crown AI seat (solo / 2 player; see src/crown/ and NOTES/crown.md). `players` counts ALL seats including the Crown:
   * solo = 2 (1 human + Crown), two-player = 3 (2 humans + Crown). The seat order is fixed at the end of setup (Crown last, see crown/setup.ts).
   */
  crown?: boolean
  /** Crown difficulty (rules p44); default 'normal'. */
  difficulty?: CrownDifficulty
  /** Crown setup variant (rules p43): deal the setup cards randomly (4 to the soloist, 8 to the Crown) instead of draw-3-keep-1. */
  crownRandomDeal?: boolean
  draftSetup?: boolean
}

export type CrownDifficulty = 'easy' | 'normal' | 'hard' | 'expert'
/** Climate: 0 bull, 1 stag, 2 lion, 3 bear, 4 peacock (left to right on the Crown family board). */
export type Climate = 0 | 1 | 2 | 3 | 4

/** State of the Crown automaton (only present when GameConfig.crown). Plain JSON. */
export interface CrownState {
  /** seat (player id) of the Crown. */
  seat: PlayerId
  /** human seats (1 = solo, 2 = two-player). */
  humans: PlayerId[]
  mode: 'solo' | 'two'
  difficulty: CrownDifficulty
  climate: Climate
  /** AI cards (ids 1..10): facedown deck (index 0 = top), the faceup current card and the discard. */
  aiDeck: number[]
  aiCurrent: number
  aiDiscard: number[]
  /** the 12 red promise cubes: held by the Crown or by each human (closed economy). */
  cubes: { crown: number; humans: Record<PlayerId, number> }
  /** two-player Player Button holder (null when solo). */
  button: PlayerId | null
  /** favor-window modifications written by Favor.apply and read by Crown policies: mods[windowId][key]. */
  mods: Record<string, Record<string, unknown>>
  /** a Crown decision parked while a favor window / free choice is open (see crown/index.ts). */
  held: Pending | null
  /** id of the Crown pending whose favor window is finished. */
  favorDoneFor: number
  /** action chosen by a human on behalf of the Crown ('crown_choose'), consumed by the engine hook for pending id `pendingId`. */
  decided: { pendingId: number; action: Action } | null
  /** phase-opened favor windows already completed ("turn|key"). */
  windowsDone: string[]
  /** diagnostics: how often the generic fallback policy answered, per pending kind. */
  fallbacks: Record<string, number>
  /** easy mode: promise cards removed from the game by the 'remove a promise card' favor. */
  removedPromises: number
  /** scratch space for policy builders (plain JSON). */
  memo: Record<string, any>
}

export interface GameState {
  version: 1
  config: GameConfig
  rng: RngState
  turn: number
  finalTurn: number
  phase: Phase
  /** step inside a phase; interpretation belongs to the phase module. */
  step: string
  /** scratch context for the current step; plain JSON. */
  ctx: Record<string, unknown>
  pending: Pending | null
  nextPendingId: number
  players: PlayerState[]
  /** seating order is player id order, clockwise. */
  chairman: PlayerId | null
  /** former chairman (used when the office is vacant). */
  formerChairman: PlayerId | null
  company: CompanyState
  parliament: ParliamentState
  power: PowerState
  offices: Record<OfficeId, OfficeState>
  /** office hiring order bookkeeping: vacant offices box is derived from offices where inPlay && holder == null. */
  armies: Record<Presidency, ArmyState>
  /** writer boxes by presidency; entries are owning players. */
  writers: Record<Presidency, PlayerId[]>
  officersInTraining: PlayerId[]
  pensioners: PlayerId[]
  /** prizes[i] = family members (owners) sitting on prize i (0-based). */
  prizes: PlayerId[][]
  /** Court of Directors: owners of Company shares (the Chairman's slot is separate). */
  court: PlayerId[]
  chairmanShare: boolean // whether a share sits in the Chairman slot (owned by chairman)
  /** Stock Exchange slots left→right (index 0 = £2 … 4 = £5): owner or null. */
  stock: (PlayerId | null)[]
  /** Share family members created this turn (immature). */
  immatureShares: PlayerId[]
  debtorsPrison: PlayerId[]
  regions: Record<RegionId, RegionState>
  orders: Record<string, OrderState>
  elephant: ElephantState
  events: EventsState
  ships: Record<string, ShipState> // keyed by ship name
  extraShips: Record<SeaZone, number>
  companyShips: Record<SeaZone, number>
  enterprises: Record<string, EnterpriseState>
  shipyardSupply: string[]
  workshopSupply: string[]
  luxurySupply: string[]
  prestigeDeck: string[]
  prestigeDiscard: string[]
  /** London Season Display: card ids (prestige or blackmail), index order left→right. */
  londonDisplay: string[]
  /** Promise cards in play. */
  promises: PromiseCard[]
  log: GameLogEntry[]
  /** monotonically increasing counter of applied actions (for replay / ids). */
  actionCount: number
  winner: PlayerId[] | null
  /** set when the Company fails (Standing at F or legislated failure): finish current step, then final scoring. */
  companyFailed: boolean
  /** Crown automaton (solo / two-player games only). */
  crown?: CrownState
  /** per-module persistent extension state (ext.hiring, ext.firms, ...). Plain JSON. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ext: Record<string, any>
}

// ───────────────────────────── actions ─────────────────────────────

/** An input from a player. `type` selects the handler; the rest is payload validated by the handler. */
export interface Action {
  type: string
  player: PlayerId
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  [k: string]: any
}

/** Result of apply(): new state plus human readable events produced by this action. */
export interface ApplyResult {
  state: GameState
  log: GameLogEntry[]
  /** only when apply() was called with { beats: true }: the moments of this action for the cinema (see beats.ts). */
  beats?: import('./beats.js').Beat[]
}

export class IllegalAction extends Error {
  constructor(msg: string) {
    super(msg)
    this.name = 'IllegalAction'
  }
}
