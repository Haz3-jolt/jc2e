// Builds the initial GameState for a scenario (rules p4-5).
import {
  ALLIANCES, BLACKMAIL, DIAL_START, EVENT_TILE_IDS, LAWS, LAW_IDS, OFFICE_DEFS, OFFICE_IDS, ORDER_IDS, POWER_START,
  PRESTIGE, PRIZES, PROMISE_KINDS, SCENARIOS, SETUP_CARDS, SHIP_NAMES, governorOf, type SetupItem,
} from './data/index.js'
import { Game } from './game.js'
import type { SetupCardDef } from './data/index.js'
import { seedRng } from './rng.js'
import { beginCrownSetup } from './crown/setup.js'
import type {
  ArmyState, EnterpriseState, GameConfig, GameState, OfficeId, OfficeState, OrderState, PlayerId, PlayerState,
  PromiseCard, RegionId, RegionState, SeaZone,
} from './types.js'
import { IllegalAction, PRESIDENCIES, REGIONS, SEA_ZONES } from './types.js'

function blankOffice(): OfficeState {
  return { inPlay: false, holder: null, fatigue: 0, treasury: 0, ships: 0 }
}

export function createInitialState(config: GameConfig): GameState {
  const sc = SCENARIOS[config.scenario]
  if (!sc) throw new IllegalAction(`unknown scenario ${config.scenario}`)
  if (config.crown) {
    if (config.players < 2 || config.players > 3) throw new IllegalAction('Crown games have 2 (solo) or 3 (two-player) seats including the Crown')
    if (config.draftSetup) throw new IllegalAction('the draft variant cannot be combined with the Crown')
  } else if (config.players < 3 || config.players > 6) throw new IllegalAction('3-6 players supported (use crown: true for solo / two-player games)')

  const players: PlayerState[] = Array.from({ length: config.players }, (_, i) => ({
    id: i,
    name: config.names?.[i] ?? (config.crown && i === config.players - 1 ? 'The Crown' : `Player ${i}`),
    cash: 0, vp: 0, trophies: 0, lawTokens: 0,
    opportunity: null, opportunityRemoved: false,
    blackmail: [], spouses: [], firm: null, discountUsed: {}, votedCards: [],
    ...(config.crown && i === config.players - 1 ? { isCrown: true } : {}),
  }))

  const regions = {} as Record<RegionId, RegionState>
  const orders: Record<string, OrderState> = {}
  for (const id of ORDER_IDS) orders[id] = { closed: false, filled: false, writer: null }
  let nextColor = 0
  const colorOf: Partial<Record<RegionId, number>> = {}
  for (const r of REGIONS) {
    const d = sc.regions[r]
    let flag: RegionState['flag'] = null
    if (d.flag === 'capital') {
      colorOf[r] = nextColor++
      flag = { kind: 'capital', color: colorOf[r]! }
    }
    regions[r] = {
      tower: d.tower, unrest: 0, controlled: !!d.controlled, presidency: d.controlled ?? null,
      loot: d.controlled ? 'controlled' : 'loot', buildingShip: false, flag,
    }
  }
  for (const r of REGIONS) {
    const d = sc.regions[r]
    if (d.flag && d.flag !== 'capital') regions[r].flag = { kind: 'dominated', capital: d.flag, color: colorOf[d.flag]! }
    for (const o of d.closed) orders[o]!.closed = true
  }

  const offices = {} as Record<OfficeId, OfficeState>
  for (const id of OFFICE_IDS) offices[id] = blankOffice()
  const inPlay = (o: OfficeId) => (offices[o].inPlay = true)
  ;(['chairman', 'manager_of_shipping', 'military_affairs', 'president_bombay', 'president_madras', 'president_bengal'] as OfficeId[]).forEach(inPlay)
  inPlay(sc.governorGeneral ? 'governor_general' : 'director_of_trade')
  if (sc.chinaOpen) inPlay('superintendent_china')
  if (!sc.governorGeneral) for (const r of REGIONS) if (regions[r].controlled) inPlay(governorOf(r))
  for (const id of OFFICE_IDS) if (offices[id].inPlay && OFFICE_DEFS[id].hasTreasury) offices[id].treasury = sc.treasury

  const armies = {} as Record<'bombay' | 'madras' | 'bengal', ArmyState>
  for (const a of PRESIDENCIES) {
    armies[a] = { commander: null, pieces: [] }
    for (let i = 0; i < sc.regiments[a]; i++) armies[a].pieces.push({ kind: 'regiment', exhausted: false })
  }
  for (const al of ALLIANCES) armies[al.army].pieces.push({ kind: 'alliance', id: al.id, exhausted: true })

  // supplies
  const enterprises: Record<string, EnterpriseState> = {}
  const ships: GameState['ships'] = {}
  const shipyardSupply: string[] = []
  for (const name of SHIP_NAMES) {
    const id = `ship:${name}`
    enterprises[id] = { id, kind: 'shipyard', type: 'shipping', owner: null, ship: name }
    ships[name] = { location: 'yard', fatigued: false }
    shipyardSupply.push(id)
  }
  const workshopSupply: string[] = []
  for (let i = 1; i <= 20; i++) {
    const id = `ws:${i}`
    enterprises[id] = { id, kind: 'workshop', type: 'manufacturing', owner: null, invested: false }
    workshopSupply.push(id)
  }
  const luxurySupply: string[] = []
  for (let i = 1; i <= 16; i++) {
    const id = `lx:${i}`
    enterprises[id] = { id, kind: 'luxury', type: 'social', owner: null }
    luxurySupply.push(id)
  }
  for (const p of Object.values(PRESTIGE)) {
    if (p.kind === 'enterprise') enterprises[p.id] = { id: p.id, kind: 'prestige', type: p.enterpriseType!, owner: null }
  }

  const promises: PromiseCard[] = []
  for (const p of players) if (!p.isCrown) PROMISE_KINDS.forEach((kind, i) => promises.push({ id: `promise:${p.id}:${i}`, guarantor: p.id, kind, holder: p.id }))

  const s: GameState = {
    version: 1, config, rng: seedRng(config.seed),
    turn: sc.startTurn, finalTurn: sc.finalTurn, phase: 'setup', step: 'start', ctx: {},
    pending: null, nextPendingId: 1, players,
    chairman: null, formerChairman: null,
    company: {
      balance: 5, debt: sc.debt, standing: sc.standing, emergencyLoansThisTurn: 0, regionsLostThisTurn: 0,
      shareValue: sc.shareValue, deregulated: sc.deregulated, passedLaws: [...sc.passedLaws], chinaOpen: sc.chinaOpen,
    },
    parliament: { pm: 0, oppositionLeader: null, dial: DIAL_START[sc.id], current: null, lawDeck: [], lawDiscard: [] },
    power: { tokens: [...POWER_START] as GameState['power']['tokens'] },
    offices, armies,
    writers: { bombay: [], madras: [], bengal: [] },
    officersInTraining: [], pensioners: [], prizes: PRIZES.map(() => []),
    court: [], chairmanShare: false, stock: [null, null, null, null, null], immatureShares: [], debtorsPrison: [],
    regions, orders,
    elephant: { region: sc.elephant.region, facing: sc.elephant.facing },
    events: { stack: [], discard: [] },
    ships, extraShips: { W: 0, S: 0, E: 0 }, companyShips: { ...sc.companyShips },
    enterprises, shipyardSupply, workshopSupply, luxurySupply,
    prestigeDeck: [], prestigeDiscard: [], londonDisplay: [],
    promises, log: [], actionCount: 0, winner: null, companyFailed: false, ext: {},
  }
  const g = new Game(s)

  // India event deck
  s.events.stack = g.shuffle([...EVENT_TILE_IDS])

  // Law deck: everything not passed/removed and without the special Deregulation card.
  const out = new Set([...sc.passedLaws, ...sc.removedLaws, 'law_deregulation'])
  s.parliament.lawDeck = g.shuffle(LAW_IDS.filter((l) => !out.has(l)))

  // Supply of shipyards/workshops/luxuries is drawn randomly.
  g.shuffle(s.shipyardSupply)
  g.shuffle(s.workshopSupply)
  g.shuffle(s.luxurySupply)

  if (config.crown) {
    // Crown (rules p43-44): the setup cards are dealt by the 'setup'/'crown_setup' step (crown/setup.ts), which also fixes the seat order.
    beginCrownSetup(g, config)
    return s
  }
  const hands = dealSetupHands(g, sc.setupSet)
  if (config.draftSetup) {
    // Draft Variant (rules p5): the dealt cards become hands; the 'setup'/'draft' step (phases/setup_draft.ts) passes them around and then
    // calls completeSetupFromDraft(), which gives out the picked cards and builds the London Season Display.
    s.ext.draft = { hands: hands.map((h) => h.map((c) => c.id)), taken: hands.map(() => [] as string[]), round: 0, idx: 0 }
    s.step = 'draft'
    return s
  }
  giveSetupCards(g, hands)
  buildLondonDisplay(g)
  return s
}

/** Setup cards of the scenario (12 base + 3 random extras at 5 players, all 6 at 6 players), shuffled and dealt evenly: one hand per player. */
function dealSetupHands(g: Game, set: '1710' | '1758' | '1813'): SetupCardDef[][] {
  const s = g.s
  const base = SETUP_CARDS.filter((c) => c.scenario === set && !c.extra)
  const extra = g.shuffle(SETUP_CARDS.filter((c) => c.scenario === set && c.extra))
  const n = s.players.length
  const deck = [...base, ...(n === 5 ? extra.slice(0, 3) : n === 6 ? extra : [])]
  g.shuffle(deck)
  const per = Math.floor(deck.length / n)
  return Array.from({ length: n }, (_, i) => deck.slice(i * per, (i + 1) * per))
}

/** Draft Variant: after the draft, give every player the cards they picked and finish setup (steps 11-12). */
export function completeSetupFromDraft(g: Game, picked: string[][]): void {
  giveSetupCards(g, picked.map((ids) => ids.map((id) => SETUP_CARDS.find((c) => c.id === id)!)))
  buildLondonDisplay(g)
}

export function giveSetupCards(g: Game, hands: SetupCardDef[][]): void {
  const s = g.s
  const n = s.players.length
  // blackmail cards for setup come from the blackmail pile before the display is built
  const blackmailPool = g.shuffle(Object.keys(BLACKMAIL))
  s.ext.blackmailPool = blackmailPool
  const owned = (p: PlayerId, items: SetupItem[]) => items.map((it) => ({ it, p }))
  const all: { it: SetupItem; p: PlayerId }[] = []
  for (let i = 0; i < n; i++) {
    for (const card of hands[i]!) all.push(...owned(i, card.items))
  }
  // Chairman's piece lives in the Chairman slot and is one of the player's Company shares.
  const chairmanPlayer = all.find((x) => x.it.kind === 'office' && x.it.office === 'chairman')?.p
  let chairmanShareSkipped = false
  for (const { it, p } of all) {
    const pl = s.players[p]!
    switch (it.kind) {
      case 'office':
        s.offices[it.office].holder = p
        s.offices[it.office].inPlay = true
        if (it.office === 'chairman') {
          s.chairman = p
          s.chairmanShare = true
        }
        break
      case 'company_share':
        if (p === chairmanPlayer && !chairmanShareSkipped) chairmanShareSkipped = true // that share *is* the Chairman slot piece
        else s.court.push(p)
        break
      case 'cash': pl.cash += it.amount; break
      case 'prime_minister': s.parliament.pm = p; break
      case 'blackmail': pl.blackmail.push({ id: blackmailPool.shift()!, faceUp: false }); break
      case 'shipyard': {
        const id = s.shipyardSupply.shift()!
        const e = s.enterprises[id]!
        e.owner = p
        if (it.ship !== 'unfitted') s.ships[e.ship!]!.location = it.ship as SeaZone
        break
      }
      case 'workshop': s.enterprises[s.workshopSupply.shift()!]!.owner = p; break
      case 'luxury': s.enterprises[s.luxurySupply.shift()!]!.owner = p; pl.vp += 2; break
      case 'writer': s.writers[it.presidency].push(p); break
      case 'officer': s.armies[it.army].pieces.push({ kind: 'officer', owner: p, exhausted: false }); break
      case 'officer_in_training': s.officersInTraining.push(p); break
      case 'commander': s.armies[it.army].commander = p; break
      case 'trophy': pl.trophies += it.n; break
      case 'prize': {
        const i = PRIZES.findIndex((z) => z.vp === it.vp)
        s.prizes[i]!.push(p)
        pl.vp += PRIZES[i]!.vp
        break
      }
      case 'private_firm':
        if (pl.isCrown) { pl.cash += 3; break } // "or £3 if dealt to the Crown": the Crown never creates a private firm
        pl.firm = { manager: p, shares: [p], valueIndex: 0, london: 8, india: 0, dividend: null, strategy: null, tradeInitiative: null }
        break
      case 'company_ship': s.offices.superintendent_china.ships += 1; break
    }
  }
  // sanity: the Crown-dealt 'private firm' fallback (£3) is not used yet.
}

export function buildLondonDisplay(g: Game): void {
  const s = g.s
  const pool = (s.ext.blackmailPool as string[]) ?? []
  delete s.ext.blackmailPool
  const deck = g.shuffle([...Object.values(PRESTIGE).map((p) => p.id), ...pool])
  s.prestigeDeck = deck
  s.londonDisplay = []
  refillLondonDisplay(g)
}

/** Refill the London Season Display to three cards (does nothing if the deck is empty). */
export function refillLondonDisplay(g: Game): void {
  const s = g.s
  while (s.londonDisplay.length < 3) {
    if (s.prestigeDeck.length === 0) {
      if (s.prestigeDiscard.length === 0) return
      s.prestigeDeck = g.shuffle(s.prestigeDiscard.splice(0))
    }
    s.londonDisplay.push(s.prestigeDeck.shift()!)
  }
}

export function allSeaZones(): readonly SeaZone[] {
  return SEA_ZONES
}
