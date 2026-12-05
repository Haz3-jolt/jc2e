// Beats: an OPT-IN, read-only narration of what one apply() did, moment by moment (for the web "cinema").
//
// apply(state, action, { beats: true }) additionally returns result.beats: Beat[]. Each Beat carries a snapshot of the whole GameState taken
// right AFTER that moment's mutation, so a UI can replay the apply one moment at a time (existing animation machinery diffs consecutive
// snapshots). Beats never change the game: without the flag Game.beat() is a no-op, and with it the final state / log are byte-identical.
// Rules for emitters: call g.beat() AFTER the mutation it describes, keep the order of effects identical to the engine's real order, guard
// expensive argument building with `if (g.beatsOn)`, never mutate state in order to emit a beat (state must not depend on the flag).
// The data shape of every kind is documented in engine/NOTES/beats.md and typed below (BeatDataMap).
import { ORDER_DEFS, REGION_DEFS } from './data/index.js'
import type { GameState, Phase, PlayerId, RegionId } from './types.js'

export interface ApplyOptions {
  /** also return result.beats (default false: zero cost). */
  beats?: boolean
}

export type BeatKind =
  // ── Events in India ──
  | 'event_draw' //     an event tile is drawn (BEFORE its effects)
  | 'shuffle' //        the Shuffle tile reshuffles the stack
  | 'storm' //          the storm die is rolled (Events start, or a Foreign Invasion)
  | 'storm_ship' //     one ship rolls against a storm
  | 'event_dice' //     any other d6 of the Events phase (officer rout, ...)
  | 'order_close' //    one or more orders close (turmoil, cascade hop, rebellion, region loss ...)
  | 'order_open' //     orders re-open (Peace)
  | 'cascade' //        a region has no open orders left: the closing spills over to its neighbours
  | 'windfall' //       a Windfall pays writers (one beat per paid player)
  | 'leader' //         a Leader event in a sovereign region (tower +1)
  | 'peace' //          a Peace event (orders open, unrest removed)
  | 'tower' //          a tower level is added / removed
  | 'unrest' //         unrest cubes added / removed in a Company region
  | 'rebellion' //      a rebellion (looming / unrest / dominated region against its capital)
  | 'invasion' //       an Invasion Crisis
  | 'foreign_invasion' // a Foreign Invasion strikes one region
  | 'defense' //        the Army defends a Company region (repelled or not)
  | 'region_loss' //    a Company region falls (headline)
  | 'governor_lost' //  the Governor of a lost region is eliminated
  | 'region_change' //  flag / empire / control changes of a region
  | 'elephant' //       the Elephant moves or is re-placed
  | 'note' //           anything else worth a pause
  // ── Revenue ──
  | 'money' //          cash moves between two anchors
  | 'expense' //        the Company pays an expense (debt interest / armies / ships)
  | 'calico' //         Calico Acts erodes the Balance
  | 'expectations' //   Check Expectations
  | 'loan' //           emergency loans
  | 'dividend' //       dividends paid
  | 'standing' //       the Company's Standing moves
  | 'debt' //           the Debt track moves
  // ── London / Bonuses / Upkeep & Refresh ──
  | 'london_attrition_roll' // an office holder rolls Attrition
  | 'retire' //         a pensioner retires to a prize
  | 'bonus' //          a player takes Bonuses
  | 'upkeep' //         a player pays prize upkeep
  | 'refresh' //        the Refresh step
  | 'prestige_pick' //  a London Season prestige card is taken or discarded
  // ── Company Operation results ──
  | 'trade_roll' //     a Trade dice check
  | 'deploy_roll' //    a Deploy dice check
  | 'administer_roll' // an Administer dice check
  | 'payout' //         money paid out as the result of an operation
  | 'trade_fill' //     a writer / token is placed on an order during a Trade (or a firm fills it)
  | 'deploy_start' //   the Commander commits pieces against a region (before the dice)
  | 'deploy_loss' //    the loss die of one committed officer
  | 'op_effect' //      any other non-money result of an Operation (see OpEffect topics)

export interface Beat {
  /** index in this apply's beat list (0-based, consecutive). */
  i: number
  kind: BeatKind
  /** phase the engine was in when the beat was emitted. */
  phase: Phase
  /** the player most concerned (null / absent = nobody in particular). */
  actor?: PlayerId | null
  /** plain English for a first-time player (no raw ids; uses region / office names; players as their `name`). */
  text: string
  /** structured details; see BeatDataMap / engine/NOTES/beats.md. */
  data: Record<string, unknown>
  /** full snapshot of the game AFTER this moment's mutation. */
  state: GameState
}

// ───────────────────────────── data shapes (documentation + types for consumers) ─────────────────────────────
/** Where money (or a marker) is: 'bank' | 'balance' (Company Balance) | 'debt' | 'standing' | `player:<id>` | `office:<officeId>` (its treasury) | `region:<id>` | `order:<id>` (an order space on the map) | `firm:<playerId>` | 'armies' | 'ships'. */
export type Anchor = string

/** (ops, also valid on any other beat that moves money) one exact money flow. Sum of `flows` over a beat == the change of the named anchors in that beat's snapshot. */
/** (revenue / london / bonuses / upkeep) exact money moves of a beat; `from` / `to` repeat the first flow. Sum of `flows` == change of the tracked anchors
 *  (balance, player:<id>, office:<id>, firm:<id>) between the previous snapshot and this beat's snapshot. */
export interface EconInfo {
  flows?: Flow[]
  from?: Anchor
  to?: Anchor
}
export interface Flow {
  from: Anchor
  to: Anchor
  amount: number
  reason: string
}
/** Extra fields the Operation beats (trade_roll / deploy_roll / administer_roll / payout / ...) may carry. `order:<id>` is also an Anchor (an order space on the map). */
export interface OpInfo {
  /** exact money moves of this moment (absent = none). */
  flows?: Flow[]
  presidency?: string
  /** what was being done ('special_envoy' | 'govern' | 'china_trade' | 'firm_bid' | ...), absent for the plain President / Commander / Governor action. */
  action?: string
  /** this roll replaces an earlier one (Mercantile / Diplomatic Connection forced a reroll). */
  reroll?: boolean
  /** Company Balance around this moment when the balance moves. */
  balanceBefore?: number
  balanceAfter?: number
}
/** Present on every beat of the Events phase. */
export interface EventInfo {
  /** 1-based number of the tile being resolved and how many tiles this Events phase draws. */
  eventNo?: number
  eventTotal?: number
}
export type CloseCause = 'turmoil' | 'cascade' | 'rebellion_fell' | 'foreign_invasion' | 'region_loss' | 'other'
export interface ClosedOrder {
  id: string
  region: RegionId
  /** a writer sat on it and went back to its owner's supply. */
  writerLost: { player: PlayerId; presidency: string } | null
  /** a "filled order" token was flipped to closed. */
  hadFilled: boolean
}
export interface BeatDataMap {
  event_draw: EventInfo & {
    tileId: string
    tileType: string
    modifier: number | null
    windfall: number | null
    shape: string | null
    /** region where the event happens (null for Shuffle). */
    region: RegionId | null
    /** region pictured on the tile's face-down side (that region's event happens when this tile is turned up next). */
    backRegion: RegionId
    stackCount: number
    discardCount: number
    reshuffled: boolean
  }
  shuffle: EventInfo & { stackCount: number; discardsPlacedOnTop: number }
  storm: EventInfo & { purpose: 'events' | 'foreign_invasion'; die: number; face: number; zones: string[]; events: number }
  storm_ship: EventInfo & { ship: string; owner: PlayerId | null; zone: string; die: number; result: 'unharmed' | 'fatigued' | 'sunk' }
  event_dice: EventInfo & { purpose: string; dice: number[]; result?: string; region?: RegionId; player?: PlayerId | null }
  order_close: EventInfo & {
    cause: CloseCause
    /** first closed order (same as orders[0].id) and its region. */
    orderId: string
    region: RegionId
    orders: ClosedOrder[]
    /** cascade hops: region where the cascade came from, the order there that the dotted line leaves from, and the order the line leads to. */
    from?: RegionId
    via?: string
    linked?: string
    /** the cause of the whole chain when this closing is a cascade hop. */
    root?: string
    openLeft: number
  }
  order_open: EventInfo & { cause: string; region: RegionId; orders: string[] }
  cascade: EventInfo & { region: RegionId; from?: RegionId; via?: string; cause: string }
  windfall: EventInfo & EconInfo & { region: RegionId; regions: RegionId[]; perOrder: number; player: PlayerId | null; orders: string[]; total: number }
  leader: EventInfo & { region: RegionId; modifier: number | null; outcome: 'tower'; tower: { before: number; after: number } }
  peace: EventInfo & { region: RegionId; facing: RegionId | null; opened: string[]; unrestRemoved: number }
  tower: EventInfo & { region: RegionId; delta: number; before: number; level: number; cause: string; supplyLimited?: boolean }
  unrest: EventInfo & { region: RegionId; delta: number; before: number; after: number; cause: string }
  rebellion: EventInfo & {
    kind: 'company' | 'dominated' | 'unrest'
    region: RegionId
    /** attacking strength incl. modifier (company: base + unrest * value). */
    attack?: number
    defense?: number
    modifier?: number | null
    success?: boolean
    capital?: RegionId
    regions?: RegionId[]
    /** which tile started it ('crisis' | 'leader'); absent for further (unrest) rebellions. */
    source?: string
  }
  invasion: EventInfo & { from: RegionId; to: RegionId; modifier: number | null; attack: number; defense?: number; companyTarget: boolean; success?: boolean }
  foreign_invasion: EventInfo & { region: RegionId; roll: number; defense?: number; attack?: number; companyTarget: boolean; success?: boolean; tower?: number }
  defense: EventInfo & {
    region: RegionId
    kind: string
    presidency: string
    strength: number
    exhausted: number
    pieces: { kind: string; owner?: PlayerId; strength: number }[]
    repelled: boolean
    commander: PlayerId | null
  }
  region_loss: EventInfo & { region: RegionId; presidency: string }
  governor_lost: EventInfo & { region: RegionId; player: PlayerId | null }
  region_change: EventInfo & {
    region: RegionId
    what: 'conquered' | 'flag_removed' | 'empire_shattered' | 'empire_declined' | 'sovereign_again' | 'fell_to_invaders' | 'company_lost'
    capital?: RegionId | null
    newEmpire?: boolean
    cause?: string
  }
  elephant: EventInfo & { from: { region: RegionId; facing: RegionId | null }; to: { region: RegionId; facing: RegionId | null }; why: string; mood: 'invasion' | 'rebellion' | 'rebellion_fully' | 'fully_formed_empire' }
  note: EventInfo & { topic?: string }
  // ── Revenue (emitted by the revenue module; shapes fixed here) ──
  money: EconInfo & { from: Anchor; to: Anchor; amount: number; reason: string; balanceBefore?: number; balanceAfter?: number }
  expense: EconInfo & {
    category: 'debt' | 'armies' | 'ships' | 'law' | 'other'
    label: string
    /** how many units (debt steps, army pieces, ships) and the price of each. */
    count: number
    each: number
    amount: number
    balanceBefore: number
    balanceAfter: number
    /** part of `amount` the Balance could not cover (becomes emergency loans). */
    shortfall: number
    /** running totals so the UI can show a bar filling up. */
    totalDue?: number
    paidSoFar?: number
    /** extra detail: presidency / zone / ship kinds / regiments / officers / alliances (see engine/NOTES/beats_revenue.md). */
    [k: string]: unknown
  }
  calico: EconInfo & { balanceBefore: number; penalty: number; balanceAfter: number }
  expectations: EconInfo & { balance: number; expected: number; standingBefore: number; standingAfter: number; met: boolean }
  loan: EconInfo & { loans: number; cash: number; debtBefore: number; debtAfter: number; balanceAfter: number; royalProtection?: 'discarded' | 'declined' | null }
  dividend: EconInfo & { count: number; perShare: number; total: number; payouts: { player: PlayerId; shares: number; amount: number }[]; enthusiasm: boolean }
  standing: { before: number; after: number; delta: number; reason: string; failed?: boolean }
  debt: { before: number; after: number; delta: number; reason: string }
  // ── London / Bonuses / Upkeep ──
  london_attrition_roll: {
    /** the die as a list (for the dice tumble) and what happened; `tenure` = Tenure Limits retired the Chairman with no roll. */
    dice?: number[]
    outcome?: 'nothing' | 'fatigue' | 'retire'
    tenure?: boolean
    fatigueAdded?: boolean
    office: string
    holder: PlayerId | null
    roll: number
    fatigue: number
    attrition: number
    total: number
    retires: boolean
  }
  retire: EconInfo & {
    vp?: number
    discountsUsed?: string[]
    player: PlayerId
    prize: number | null
    cost: number
    paid: number
    skipped?: boolean
  }
  bonus: EconInfo & {
    items?: { type: string; count: number; amount: number }[]
    player: PlayerId
    ships: number
    workshops: number
    prize: number
    total: number
  }
  upkeep: EconInfo & {
    vpLost?: number
    perPrize?: { prize: number; members: number; each: number; kept: number }[]
    player: PlayerId
    owed: number
    paid: number
    lost?: number[]
  }
  prestige_pick: {
    player: PlayerId
    action: 'take' | 'discard' | 'take_deck_top'
    /** card id (null for a facedown blackmail card). */
    card: string | null
    cardName: string
    facedown: boolean
    /** 1-based position in the pick order (most spent first) and how many players pick. */
    order: number
    of: number
    spent: number
    /** index in the display the card was taken from. */
    displayIndex?: number
    displayLeft: number
    declinedBecause?: string
  }
  refresh: {
    /** which Refresh step this moment shows. */
    step?: 'writers' | 'orders' | 'ships' | 'armies'
    writersReturned: number
    filledCleared: number
    extraShipsCleared: number
    armiesReady: boolean
  }
  // ── Operations ──
  /** President Trade check (action absent), firm bid ('firm_bid'), Special Envoy ('special_envoy') or the Superintendent in China ('china_trade'). `dice` = the faces rolled; `pool` = how many were rolled. */
  trade_roll: OpInfo & {
    player: PlayerId | null
    office?: string
    presidency?: string
    order?: string
    region?: RegionId
    regions?: RegionId[]
    dice: number[]
    pool?: number
    /** £ taken from the treasury for the dice (also in flows) and the region penalty that reduced the pool. */
    spent?: number
    penalty?: number
    ships?: number
    successes?: number
    /** President / firm: ships - successes when the check succeeded, else null (lower acts first). */
    initiative?: number | null
    target?: number
    success: boolean
    result?: string
  }
  /** Commander Deploy check. `pool` = net dice after the region's strength was subtracted. */
  deploy_roll: OpInfo & { player: PlayerId | null; office?: string; presidency?: string; region?: RegionId; dice: number[]; pool?: number; strength?: number; target?: number; success: boolean; result?: string }
  /** Governor Administer ('administer', absent) or Governor General Govern ('govern') check. `pool` = dice rolled, `poolLeft` = dice remaining for later rolls. */
  administer_roll: OpInfo & {
    player: PlayerId | null
    office?: string
    presidency?: string
    region?: RegionId
    dice: number[]
    pool?: number
    poolLeft?: number
    /** sixes rolled (Govern: each adds unrest everywhere). */
    sixes?: number
    target?: number
    success: boolean
    result?: string
  }
  /** Money that moves as a result of an operation (loot, order values, writer pay, allocations, ship / alliance purchases, taxes ...). `purchase` is set for ship and alliance buys. */
  payout: OpInfo & {
    from: Anchor
    to: Anchor
    amount: number
    reason: string
    player?: PlayerId | null
    order?: string
    region?: RegionId
    purchase?: { what: 'lease' | 'fit' | 'buy' | 'alliance'; zone?: string; ship?: string; alliance?: string; name?: string; strength?: number }
  }
  /** A writer (or a "filled" token when the box is empty) is placed on an order. */
  trade_fill: OpInfo & {
    player: PlayerId | null
    presidency: string
    order: string
    region: RegionId
    /** value credited (halved when the order was already filled this turn). */
    value: number
    halved: boolean
    token: 'writer' | 'filled'
    /** this is the n-th of `of` orders the Company can fill with its ships; firm fills have of = number of orders in the set. */
    n: number
    of: number
    by: 'company' | 'firm'
    firm?: PlayerId
  }
  /** The Commander commits pieces: `pieces` are exhausted (turned down) and give `grossDice`, the region's `strength` is subtracted to give `pool`. */
  deploy_start: OpInfo & {
    player: PlayerId
    presidency: string
    region: RegionId
    pieces: { index: number; kind: 'officer' | 'regiment' | 'alliance'; owner?: PlayerId; id?: string; name?: string; dice: number }[]
    grossDice: number
    strength: number
    pool: number
  }
  deploy_loss: OpInfo & { player: PlayerId; presidency: string; region: RegionId; face: number; lost: boolean }
  /** Non-money results of an Operation; `topic` says which (see engine/NOTES/beats_ops.md for the data of each). */
  op_effect: OpInfo & { topic: OpTopic; player?: PlayerId | null; region?: RegionId; presidency?: string } & Record<string, unknown>
}

/** Topics of op_effect beats. */
export type OpTopic =
  | 'firm_value' | 'firm_no_trade' | 'office_lost'
  | 'debt_refused' | 'consent_vote'
  | 'army_transfer' | 'officer_assigned' | 'commander_appointed' | 'alliance_refused'
  | 'commander_removed' | 'deploy_failed' | 'tower_removed' | 'flags_removed' | 'order_imposed' | 'region_controlled'
  | 'ship_progress' | 'regiment_commissioned' | 'unrest'
  | 'china_opened' | 'order_opened' | 'writer_moved' | 'ship_moved' | 'ship_placed'

/** Which part of the turn a kind belongs to (the web uses it for the Cinema "Brief" filter and for icons). */
export const BEAT_GROUP: Record<BeatKind, 'events' | 'revenue' | 'london' | 'bonuses' | 'upkeep' | 'operation'> = {
  event_draw: 'events', shuffle: 'events', storm: 'events', storm_ship: 'events', event_dice: 'events', order_close: 'events', order_open: 'events',
  cascade: 'events', windfall: 'events', leader: 'events', peace: 'events', tower: 'events', unrest: 'events', rebellion: 'events', invasion: 'events',
  foreign_invasion: 'events', defense: 'events', region_loss: 'events', governor_lost: 'events', region_change: 'events', elephant: 'events', note: 'events',
  money: 'revenue', expense: 'revenue', calico: 'revenue', expectations: 'revenue', loan: 'revenue', dividend: 'revenue', standing: 'revenue', debt: 'revenue',
  london_attrition_roll: 'london', retire: 'london', prestige_pick: 'london', bonus: 'bonuses', upkeep: 'upkeep', refresh: 'upkeep',
  trade_roll: 'operation', deploy_roll: 'operation', administer_roll: 'operation', payout: 'operation',
  trade_fill: 'operation', deploy_start: 'operation', deploy_loss: 'operation', op_effect: 'operation',
}

// ───────────────────────────── text helpers ─────────────────────────────
export const regionName = (r: RegionId): string => REGION_DEFS[r]?.name ?? String(r)
/** "the northernmost order of Bengal", "order 2 from the north in Bengal". */
export function orderLabel(id: string): string {
  const d = ORDER_DEFS[id]
  if (!d) return 'an order'
  const rn = regionName(d.region)
  return d.northRank === 1 ? `the northernmost order of ${rn}` : `the order ${d.northRank} from the north in ${rn}`
}
/** "bombay" -> "Bombay" (presidency / region ids in sentences). */
export const cap = (id: string): string => (id ? `${id[0]!.toUpperCase()}${id.slice(1)}` : id)
/** "1 die" / "3 dice". */
export const diceWord = (n: number): string => `${n} ${n === 1 ? 'die' : 'dice'}`
/** "1 trophy" / "2 trophies". */
export const trophyWord = (n: number): string => `${n} ${n === 1 ? 'trophy' : 'trophies'}`
export const playerName = (s: GameState, p: PlayerId | null | undefined): string => (p === null || p === undefined ? 'nobody' : (s.players[p]?.name ?? `Player ${p}`))
const fmtMod = (n: number | null | undefined): string => (n === null || n === undefined ? '' : n >= 0 ? `+${n}` : `${n}`)
export { fmtMod as signed }

/** Fallback sentence when an emitter passes no text. */
export function defaultBeatText(kind: BeatKind, data: Record<string, unknown>): string {
  const reason = typeof data.reason === 'string' ? ` (${data.reason})` : ''
  switch (kind) {
    case 'money':
    case 'payout':
      return `£${String(data.amount ?? 0)} moves${reason}`
    case 'standing':
      return `Company Standing moves from ${String(data.before)} to ${String(data.after)}${reason}`
    case 'debt':
      return `Company Debt moves from ${String(data.before)} to ${String(data.after)}${reason}`
    default:
      return kind.replace(/_/g, ' ')
  }
}
