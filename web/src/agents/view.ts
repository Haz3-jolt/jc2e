// Per-seat information view for an LLM agent: what one seat may legally know about a game (rules p6: everything is public except face-down blackmail
// cards; what the seat peeked at, its own strategy card, ...), as compact JSON. Pure TypeScript (no DOM), importable from Node (tsx) and the browser.
//
//   agentObservation(state, seat)      -> Observation   public board + the seat's own private information + derived numbers
//   eventDigest(prev, next, log, seat) -> string[]      plain-language recap of what happened between two states
//   tokenEstimate(text)                                 rough token count (no tokenizer in the browser)
//   boardReference()                                    static map facts (adjacency, order links) to put in a system prompt once
//   describeDecision(...)                               (view_text.ts, re-exported here) the pending decision as numbered plain language
//
// NEVER included: the rng state, deck / stack orders (law deck, prestige deck, event stack), other seats' face-down blackmail identities or secret
// firm strategy cards, the Crown automaton's AI deck / parked decisions, and any `ext` internals. Never import this from the engine.
import {
  ALLIANCE_BY_ID, BLACKMAIL, DEBT, DIAL, EVENT_TILES, HOME_PORT, LAWS, OFFICE_DEFS, ORDER_DEFS, ORDER_LINKS, PRESTIGE, PRIZES, REGION_DEFS, SCENARIOS,
  STANDING, STOCK_PRICES, POWER_AWARD,
} from '../../../engine/src/data/index.js'
import { sharesOf, supply, totalShares } from '../../../engine/src/mech/basic.js'
import { enterprisesOf, enterpriseVotes, powerValueOf, windowsWithPrizes } from '../../../engine/src/mech/scoring.js'
import { allShipsCount, empireMembers, empireStrength, readyArmyStrength, shipsInZone } from '../../../engine/src/mech/world.js'
import { companyExpenses } from '../../../engine/src/phases/revenue.js'
import { upkeepOwed } from '../../../engine/src/phases/upkeep.js'
import { firmExpenses, firmShipNames, firmValueSpace } from '../../../engine/src/phases/firms_core.js'
import { firmVpPerShare } from '../../../engine/src/phases/econ_firm.js'
import type { EnterpriseState, GameLogEntry, GameState, OfficeId, PlayerId, Presidency, RegionId, SeaZone } from '../../../engine/src/types.js'
import { PRESIDENCIES, REGIONS, SEA_ZONES } from '../../../engine/src/types.js'
import { humanize, regionName } from '../lib/format.js'
import { PHASE_INFO } from '../lib/phaseInfo.js'
import { companyHealth, exposures, publicPower, revenueOutcome, scoreboard } from './company_health.js'
import { blackmailVisibleTo, cardLabel, orderName, setupCardText, tokenEstimate, withSafeNames, zoneName } from './view_text.js'

export { describeDecision, tokenEstimate } from './view_text.js'
export type { AgentAnswer, ChoiceInfo, DecisionText, ParamSpec, Resolution } from './view_text.js'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Observation = Record<string, any>

const PRES_NAME: Record<Presidency, string> = { bombay: 'Bombay', madras: 'Madras', bengal: 'Bengal' }
const nm = (s: GameState, id: PlayerId | null | undefined): string | null => (id === null || id === undefined ? null : (s.players[id]?.name ?? `Player ${id}`))
const officeLabel = (o: OfficeId): string => OFFICE_DEFS[o].name
const isCrownSeat = (s: GameState, id: PlayerId): boolean => !!s.players[id]?.isCrown

// ───────────────────────────── derived numbers (public information only) ─────────────────────────────
export { publicPower }

function powerAwardNow(s: GameState, seat: PlayerId): Record<number, number> {
  const award = POWER_AWARD(s.turn)
  const pw = s.players.map((p) => ({ id: p.id, v: publicPower(s, p.id, p.id === seat) }))
  const levels = [...new Set(pw.map((x) => x.v))].sort((a, b) => b - a)
  const out: Record<number, number> = {}
  const top = pw.filter((x) => x.v === levels[0])
  if (top.length > 1) for (const x of top) out[x.id] = award.second
  else {
    out[top[0]!.id] = award.first
    const second = pw.filter((x) => x.v === levels[1])
    if (levels.length > 1 && second.length === 1) out[second[0]!.id] = award.second
  }
  return out
}

/** VP each family would have if the game ended after this turn's scoring and the Company survived (public information only; ignores final retirements). */
function projectedFinal(s: GameState, seat: PlayerId): Record<number, number> {
  const award = powerAwardNow(s, seat)
  const out: Record<number, number> = {}
  const firmPts: Record<number, number> = {}
  if (s.company.deregulated) {
    for (const pl of s.players) if (pl.firm) for (const o of pl.firm.shares) firmPts[o] = (firmPts[o] ?? 0) + firmVpPerShare(pl.firm)
    for (const o of s.debtorsPrison) firmPts[o] = (firmPts[o] ?? 0) - 1
  }
  for (const p of s.players) out[p.id] = p.vp + (award[p.id] ?? 0) + sharesOf(s, p.id) * s.company.shareValue + Math.floor(firmPts[p.id] ?? 0)
  return out
}

// ───────────────────────────── sections ─────────────────────────────
function enterpriseSummary(s: GameState, p: PlayerId): Observation {
  const es = enterprisesOf(s, p)
  const ships = es.filter((e) => e.kind === 'shipyard').map((e) => shipText(s, e))
  const workshops = es.filter((e) => e.kind === 'workshop')
  const luxuries = es.filter((e) => e.kind === 'luxury').length
  const prestige = es.filter((e) => e.kind === 'prestige').map((e) => PRESTIGE[e.id]?.name ?? e.id)
  const out: Observation = {}
  if (ships.length) out.shipyards = ships
  if (workshops.length) out.workshops = workshops.length + (workshops.some((w) => w.invested) ? ` (${workshops.filter((w) => w.invested).length} invested in a firm)` : '')
  if (luxuries) out.luxuries = luxuries
  if (prestige.length) out.prestigeEnterprises = prestige
  return out
}
function shipText(s: GameState, e: EnterpriseState): string {
  const sh = s.ships[e.ship!]
  const where = !sh || sh.location === 'yard' ? 'unfitted' : sh.location.startsWith('firm:') ? `in ${nm(s, Number(sh.location.slice(5)))}'s firm` : `sailing ${sh.location}`
  return `${e.ship} (${where}${sh?.fatigued ? ', fatigued' : ''})`
}

function officeRows(s: GameState): Observation[] {
  const rows: Observation[] = []
  for (const [id, o] of Object.entries(s.offices) as [OfficeId, GameState['offices'][OfficeId]][]) {
    if (!o.inPlay) continue
    const def = OFFICE_DEFS[id]
    const r: Observation = { office: def.name, holder: nm(s, o.holder) ?? 'VACANT' }
    if (def.hasTreasury) r.treasury = o.treasury
    if (o.fatigue) r.fatigue = o.fatigue
    if (id === 'superintendent_china') r.ships = o.ships
    rows.push(r)
  }
  return rows
}

function armyRows(s: GameState): Observation {
  const out: Observation = {}
  for (const a of PRESIDENCIES) {
    const army = s.armies[a]
    const offs = army.pieces.filter((p) => p.kind === 'officer') as Extract<(typeof army.pieces)[number], { kind: 'officer' }>[]
    const regs = army.pieces.filter((p) => p.kind === 'regiment')
    const alls = army.pieces.filter((p) => p.kind === 'alliance') as Extract<(typeof army.pieces)[number], { kind: 'alliance' }>[]
    out[a] = {
      commander: nm(s, army.commander) ?? 'none',
      officers: offs.map((o) => `${nm(s, o.owner)}${o.exhausted ? ' (spent)' : ''}`),
      regiments: `${regs.filter((r) => !r.exhausted).length} ready of ${regs.length}`,
      alliances: alls.map((al) => `${ALLIANCE_BY_ID[al.id]?.name ?? al.id} strength ${ALLIANCE_BY_ID[al.id]?.strength} (£${ALLIANCE_BY_ID[al.id]?.cost}) ${al.exhausted ? 'not bought' : 'bought'}`),
      readyStrength: readyArmyStrength(s, a),
    }
  }
  return out
}

function regionRows(s: GameState): Observation[] {
  const elephant = s.elephant
  return REGIONS.map((r) => {
    const reg = s.regions[r]
    const def = REGION_DEFS[r]
    const status = reg.controlled
      ? `Company-controlled (${reg.presidency ? PRES_NAME[reg.presidency] : '?'} Presidency)`
      : reg.flag === null
        ? 'independent'
        : reg.flag.kind === 'capital'
          ? `capital of an empire with ${empireMembers(s, r).map((m) => regionName(m)).join(' + ')}`
          : `dominated by ${regionName(reg.flag.capital)}`
    const row: Observation = {
      region: def.name,
      status,
      tower: reg.controlled ? 0 : reg.tower,
      unrest: reg.unrest || undefined,
      empireStrength: reg.controlled ? undefined : empireStrength(s, r),
      loot: reg.loot === 'loot' ? `£${def.lootValue} loot token available` : reg.loot === 'controlled' ? 'held by Presidency' : 'spent',
      orders: def.orders.map((id) => {
        const o = s.orders[id]!
        const d = ORDER_DEFS[id]!
        const w = o.writer ? `, writer: ${nm(s, o.writer.player)}/${PRES_NAME[o.writer.presidency]}` : ''
        return `${orderName(id)}${d.homePort ? ' [home port]' : ''} ${o.closed ? 'CLOSED' : o.filled ? 'filled' : 'open'}${w}`
      }),
    }
    if (elephant.region === r) row.elephant = elephant.facing ? `Elephant here, facing ${regionName(elephant.facing)}` : 'Elephant fully inside (looming rebellion)'
    return row
  })
}

function shipRows(s: GameState): Observation {
  const zones: Observation = {}
  for (const z of SEA_ZONES) {
    const names = Object.entries(s.ships).filter(([, sh]) => sh.location === z).map(([n, sh]) => `${n}${sh.fatigued ? ' (fatigued)' : ''}`)
    zones[z] = {
      name: zoneName(z),
      total: shipsInZone(s, z as SeaZone) + (z === 'E' ? s.offices.superintendent_china.ships : 0),
      playerShips: names,
      company: s.companyShips[z as SeaZone],
      extra: s.extraShips[z as SeaZone],
    }
  }
  return { zones, totalShips: allShipsCount(s), chinaOfficeShips: s.offices.superintendent_china.ships }
}

function votingBlock(s: GameState): Observation | undefined {
  const v = s.ctx?.vote as undefined | { order: PlayerId[]; idx: number; round: number; stance: Record<number, string>; against: Record<number, number>; special: boolean; stage: string }
  if (!v || !s.parliament.current) return undefined
  return {
    round: v.round,
    special: v.special || undefined,
    order: v.order.map((p) => nm(s, p)),
    next: v.stage === 'turn' ? nm(s, v.order[v.idx]) : v.stage === 'cont' ? `${nm(s, s.parliament.pm)} decides whether to open another round` : 'done',
    stance: Object.fromEntries(Object.entries(v.stance).map(([k, side]) => [nm(s, Number(k)), side])),
    votesAgainstBy: Object.fromEntries(Object.entries(v.against).map(([k, n]) => [nm(s, Number(k)), n])),
  }
}

/** Counts of the tiles still in the India draw stack (a multiset: derivable from the public discard pile; the ORDER stays hidden). */
function eventComposition(s: GameState): Observation {
  const c: Record<string, number> = {}
  for (const id of s.events.stack) {
    const t = EVENT_TILES[id]
    if (!t) continue
    const k = t.modifier !== null && t.modifier !== undefined ? `${t.type} ${t.modifier >= 0 ? '+' : ''}${t.modifier}` : t.windfall ? `${t.type} £${t.windfall}` : t.type
    c[k] = (c[k] ?? 0) + 1
  }
  // canonical key order: the insertion order of the keys would otherwise spell out the order of the stack (the first key is the type of the top tile)
  return Object.fromEntries(Object.entries(c).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
}

function crownBlock(s: GameState): Observation | undefined {
  const c = s.crown
  if (!c) return undefined
  return {
    seat: nm(s, c.seat),
    mode: c.mode,
    difficulty: c.difficulty,
    climate: ['bull', 'stag', 'lion', 'bear', 'peacock'][c.climate],
    faceUpAiCard: c.aiCurrent,
    aiDiscardCount: c.aiDiscard.length,
    promiseCubes: { crown: c.cubes.crown, ...Object.fromEntries(Object.entries(c.cubes.humans).map(([k, n]) => [nm(s, Number(k)), n])) },
    humanSeats: c.humans.map((h) => nm(s, h)),
  }
}

function waitingBlock(s: GameState, seat: PlayerId): Observation | undefined {
  const pd = s.pending
  if (!pd) return undefined
  const mine = pd.player === seat
  return {
    // an offer to play a face-down card is made to its holder only: the engine pausing for it would tell everybody who holds which kind of card, so
    // another seat is told nothing specific (neither who nor what)
    on: pd.kind.startsWith('cards_') && !mine ? 'the other players' : (nm(s, pd.player) ?? 'nobody'),
    you: mine || undefined,
    what: mine ? humanize(pd.prompt) : pd.kind.startsWith('cards_') ? 'is resolving something' : humanize(pd.prompt.replace(/^Player \d+:? ?/, '')),
  }
}

function firmRows(s: GameState, seat: PlayerId): Observation[] {
  const rows: Observation[] = []
  const strategyStepOpen = s.phase === 'firms' && s.step === 'strategy'
  const revealed = (s.ext.firms?.revealed ?? {}) as Record<number, boolean>
  for (const pl of s.players) {
    const f = pl.firm
    if (!f) continue
    const ex = firmExpenses(s, f)
    const r: Observation = {
      manager: pl.name,
      valueSpace: firmValueSpace(f),
      vpPerShare: firmVpPerShare(f),
      shares: Object.fromEntries([...new Set(f.shares)].map((o) => [nm(s, o), f.shares.filter((x) => x === o).length])),
      londonTreasury: f.london,
      indiaTreasury: f.india,
      ships: firmShipNames(s, pl.id),
      expensesNextRevenue: ex.total,
      dividendMarker: f.dividend,
    }
    if (f.tradeInitiative !== null) r.tradeInitiative = f.tradeInitiative
    // strategy card: face-down for everybody but its manager until revealed; the amount spent is revealed once all managers have chosen (rules p40)
    const known = pl.id === seat || revealed[pl.id] === true
    if (f.strategy) {
      if (known) r.strategy = f.strategy.kind === 'hobnob' ? 'Hobnob (no trade, keeps dividend marker)' : `sail ${zoneName(f.strategy.zone)}, bid £${f.strategy.bid}`
      else if (!strategyStepOpen) r.strategy = `face-down; cash committed £${f.strategy.kind === 'sail' ? f.strategy.bid : 0}`
      else r.strategy = 'being chosen'
    }
    rows.push(r)
  }
  return rows
}

function privateBlackmail(s: GameState, seat: PlayerId): Observation[] {
  const rows: Observation[] = []
  for (const b of s.players[seat]!.blackmail) {
    if (b.faceUp) continue
    const def = BLACKMAIL[b.id]
    rows.push({ card: def?.name ?? b.id, power: def?.power, text: def?.text })
  }
  return rows
}
/**
 * Face-down blackmail cards of OTHER seats that this seat has been allowed to look at (peek consent, or it once owned the card).
 *
 * The engine remembers WHAT the seat may know, not WHERE the card was when it looked. When a family passes a face-down card on, the table sees a card change
 * hands but cannot tell which of the family's cards it was, so a seat that peeked at one of them must not be told where it went. The public log tells us when
 * the seat last learned the location of a card (a peek granted by the holder, a card it handed to the holder); if a blackmail transfer happened since, the
 * holder is reported as unknown. (Whether the card is still unplayed face-down somewhere is public anyway: the face-down count of each family.)
 */
function peekedBlackmail(s: GameState, seat: PlayerId): Observation[] {
  const rows: Observation[] = []
  const cands: { holder: PlayerId; id: string }[] = []
  for (const pl of s.players) {
    if (pl.id === seat) continue
    for (const b of pl.blackmail) if (!b.faceUp && blackmailVisibleTo(s, seat, b.id)) cands.push({ holder: pl.id, id: b.id })
  }
  if (!cands.length) return rows
  const lastSeen: Record<number, number> = {}
  let lastTransfer = -1
  const PEEK = /^Player (\d+) lets player (\d+) peek at a facedown blackmail card$/
  const XFER = /^Player (\d+) transfers a facedown blackmail card to player (\d+)$/
  s.log.forEach((e, i) => {
    let m = PEEK.exec(e.text)
    if (m) {
      if (Number(m[2]) === seat) lastSeen[Number(m[1])] = i // `holder` showed the seat a card
      return
    }
    m = XFER.exec(e.text)
    if (m) {
      lastTransfer = i
      if (Number(m[1]) === seat) lastSeen[Number(m[2])] = i // the seat itself handed a card to `holder` (it remembers which)
    }
  })
  for (const c of cands) {
    const pl = s.players[c.holder]!
    const sure = lastSeen[c.holder] !== undefined && lastSeen[c.holder]! >= lastTransfer
    const def = BLACKMAIL[c.id]
    rows.push({ holder: sure ? pl.name : 'unknown (a face-down card has changed hands since you saw it)', card: def?.name ?? c.id, power: def?.power, text: def?.text })
  }
  return rows
}

function playerRow(s: GameState, p: PlayerId, seat: PlayerId): Observation {
  const pl = s.players[p]!
  const offices = (Object.keys(s.offices) as OfficeId[]).filter((o) => s.offices[o].holder === p).map(officeLabel)
  const onOrders = Object.values(s.orders).filter((o) => o.writer?.player === p).length
  const writers = Object.fromEntries(PRESIDENCIES.map((a) => [a, s.writers[a].filter((x) => x === p).length]).filter(([, n]) => (n as number) > 0))
  const officers = Object.fromEntries(
    PRESIDENCIES.map((a) => [a, s.armies[a].pieces.filter((pc) => pc.kind === 'officer' && pc.owner === p).length + (s.armies[a].commander === p ? 1 : 0)]).filter(([, n]) => (n as number) > 0),
  )
  const prizes = s.prizes.map((pr, i) => (pr.includes(p) ? `${pr.filter((x) => x === p).length}x ${PRIZES[i]!.vp}VP prize` : null)).filter(Boolean)
  const slotsHeld = s.stock.map((o, i) => (o === p ? `£${STOCK_PRICES[i]} space` : null)).filter(Boolean)
  const row: Observation = {
    seat: p,
    name: pl.name,
    cash: pl.cash,
    vp: pl.vp,
    shares: sharesOf(s, p),
    power: publicPower(s, p, p === seat),
    votesFromEnterprises: enterpriseVotes(s, p),
    trophies: pl.trophies,
    lawTokens: pl.lawTokens,
    offices,
    ...enterpriseSummary(s, p),
    spouses: pl.spouses.map((x) => PRESTIGE[x]?.name ?? x),
    blackmailFaceDown: pl.blackmail.filter((b) => !b.faceUp).length,
    blackmailPlayed: pl.blackmail.filter((b) => b.faceUp).map((b) => BLACKMAIL[b.id]?.name ?? b.id),
    opportunityMarker: pl.opportunity ? pl.opportunity.replace(/_/g, ' ') : null,
    writersWaiting: writers,
    writersOnOrders: onOrders,
    officersAndCommanders: officers,
    officersInTraining: s.officersInTraining.filter((x) => x === p).length,
    pensioners: s.pensioners.filter((x) => x === p).length,
    prizes,
    stockExchange: slotsHeld,
    immatureShares: s.immatureShares.filter((x) => x === p).length || undefined,
    inDebtorsPrison: s.debtorsPrison.filter((x) => x === p).length || undefined,
    familyPiecesInSupply: supply(s, p),
    upkeepOwed: upkeepOwed(s, p),
    windowIcons: windowsWithPrizes(s, p),
  }
  if (isCrownSeat(s, p)) row.isCrown = true
  // drop empties to keep the JSON compact
  for (const k of Object.keys(row)) {
    const v = row[k]
    if (v === undefined || v === null || (Array.isArray(v) && v.length === 0) || (typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === 0) || v === 0 && ['trophies', 'lawTokens', 'writersOnOrders', 'officersInTraining', 'pensioners', 'upkeepOwed', 'windowIcons', 'blackmailFaceDown', 'votesFromEnterprises'].includes(k)) delete row[k]
  }
  return row
}

function lawText(id: string): Observation {
  const l = LAWS[id]
  return { law: l?.name ?? id, text: l?.text, dilemma: l?.dilemma || undefined }
}

// ───────────────────────────── the observation ─────────────────────────────
export function agentObservation(state0: GameState, seat: PlayerId): Observation {
  const state = withSafeNames(state0) // player names are typed by the players: sanitise them before they reach a prompt
  const s = state
  const me = s.players[seat]
  if (!me) throw new Error(`no such seat ${seat}`)
  const sc = SCENARIOS[s.config.scenario]
  const c = s.company
  const exp = companyExpenses(s)
  const ro = revenueOutcome(s, c.balance, { calicoDone: s.phase === 'revenue' && s.step !== 'start' })
  const ex = exposures(s)
  const dial = DIAL[s.parliament.dial]!
  const cur = s.parliament.current
  const pm = s.parliament.pm
  const projection = projectedFinal(s, seat)
  const awards = powerAwardNow(s, seat)
  const draft = s.ext.draft as undefined | { hands: string[][]; taken?: string[][] }

  const obs: Observation = {
    game: {
      scenario: sc?.id ?? s.config.scenario,
      turn: s.turn,
      finalTurn: s.finalTurn,
      turnsAfterThis: Math.max(0, s.finalTurn - s.turn),
      phase: PHASE_INFO[s.phase].title,
      step: s.step,
      seats: s.players.map((p) => ({ seat: p.id, name: p.name, ...(p.isCrown ? { crown: true } : {}) })),
      deregulated: c.deregulated,
      companyFailed: s.companyFailed || undefined,
      over: s.phase === 'over' || undefined,
      winner: s.winner ? s.winner.map((w) => nm(s, w)) : undefined,
    },
    // derived for decisions (company_health.ts): will the Company survive its next Revenue, what does failure cost each seat, who is ahead
    companyHealth: companyHealth(s, seat, ex),
    scoreboard: scoreboard(s, seat, ex),
    you: {
      seat,
      name: me.name,
      // everything below is private to this seat
      faceDownBlackmail: privateBlackmail(s, seat),
      peekedAtOthersBlackmail: peekedBlackmail(s, seat),
      promiseCardsHeld: s.promises.filter((p) => p.holder === seat && p.guarantor !== seat).map((p) => ({ from: nm(s, p.guarantor), promise: promiseText(p.kind) })),
      yourPromisesOutThere: s.promises.filter((p) => p.guarantor === seat && p.holder !== seat).map((p) => ({ heldBy: nm(s, p.holder), promise: promiseText(p.kind) })),
      firmStrategyCard: me.firm?.strategy ? (me.firm.strategy.kind === 'hobnob' ? 'Hobnob' : `sail ${zoneName(me.firm.strategy.zone)} bid £${me.firm.strategy.bid}`) : undefined,
      setupDraft: draft ? { handNow: (draft.hands[seat] ?? []).map((id) => setupCardText(null, id)), alreadyPicked: (draft.taken?.[seat] ?? []).map((id) => setupCardText(null, id)) } : undefined,
    },
    waiting: waitingBlock(s, seat),
    company: {
      balance: c.balance,
      debtSpace: `${c.debt} of ${DEBT.max}`,
      standingSpace: `${c.standing} of ${STANDING.max} (0 = failure)`,
      expectationAtRevenue: STANDING.expectations[c.standing] ?? 0,
      weak: STANDING.lined.includes(c.standing) || DEBT.lined.includes(c.debt) || undefined,
      shareValueVp: c.shareValue,
      totalShares: totalShares(s),
      emergencyLoansThisTurn: c.emergencyLoansThisTurn || undefined,
      regionsLostThisTurn: c.regionsLostThisTurn || undefined,
      chinaOpen: c.chinaOpen,
      passedLaws: c.passedLaws.map((id) => lawText(id)),
    },
    parliament: {
      primeMinister: nm(s, pm),
      oppositionLeader: nm(s, s.parliament.oppositionLeader),
      policyDial: { at: s.parliament.dial, current: `${dial.consequence} ${dial.target}${dial.windowTax ? ' +window tax' : ''}`, ring: DIAL.map((d) => `${d.consequence}:${d.target}${d.windowTax ? '+W' : ''}`) },
      lawOnTheFloor: cur ? { ...lawText(cur.lawId), support: cur.support, votesAgainstByPlayer: Object.fromEntries(Object.entries(cur.votes).map(([k, n]) => [nm(s, Number(k)), n])) } : undefined,
      voting: votingBlock(s),
      lawDeckSize: s.parliament.lawDeck.length,
      lawDiscard: s.parliament.lawDiscard.map((id) => LAWS[id]?.name ?? id),
    },
    powerTrack: s.power.tokens.map((t, i) => ({ position: ['top', 'second', 'bottom-left', 'bottom-right'][i], target: t, power: [2, 1, 0, 0][i] })),
    offices: officeRows(s),
    vacantOffices: (Object.keys(s.offices) as OfficeId[]).filter((o) => s.offices[o].inPlay && s.offices[o].holder === null).map(officeLabel),
    armies: armyRows(s),
    writersInPresidencyBoxes: Object.fromEntries(PRESIDENCIES.map((a) => [a, countBy(s.writers[a].map((w) => nm(s, w)!))])),
    regions: regionRows(s),
    elephant: {
      region: regionName(s.elephant.region),
      facing: s.elephant.facing ? regionName(s.elephant.facing) : null,
      meaning: elephantMeaning(s),
    },
    indiaEventStack: {
      tilesLeft: s.events.stack.length,
      composition: eventComposition(s),
      discarded: s.events.discard.length,
      // the region printed on the BACK of the top tile is visible to everybody (rules p28): it is where the previous event happened; the next event's location is the back of the tile below
      topTileBackRegion: s.events.stack[0] && EVENT_TILES[s.events.stack[0]] ? regionName(EVENT_TILES[s.events.stack[0]]!.region) : undefined,
    },
    ships: shipRows(s),
    courtOfDirectors: {
      chairman: nm(s, s.chairman),
      sharesBy: Object.fromEntries(s.players.map((p) => [p.name, sharesOf(s, p.id)]).filter(([, n]) => (n as number) > 0)),
      stockExchange: s.stock.map((o, i) => ({ price: STOCK_PRICES[i], seeker: nm(s, o) })),
    },
    prizes: s.prizes.map((pr, i) => ({ prize: i + 1, vp: PRIZES[i]!.vp, cost: PRIZES[i]!.cost, upkeep: PRIZES[i]!.upkeep, windows: PRIZES[i]!.windows, family: pr.map((x) => nm(s, x)) })),
    pensionersWaiting: s.pensioners.map((x) => nm(s, x)),
    londonDisplay: s.londonDisplay.map((id) => cardLabel(s, seat, id)),
    prestigeDeck: { cardsLeft: s.prestigeDeck.length, discard: s.prestigeDiscard.map((id) => PRESTIGE[id]?.name ?? 'a face-down blackmail card') },
    promiseCardsInPlay: s.promises.filter((p) => p.holder !== p.guarantor).map((p) => `${nm(s, p.guarantor)}'s "${promiseText(p.kind)}" held by ${nm(s, p.holder)}`),
    firms: c.deregulated || s.players.some((p) => p.firm) ? firmRows(s, seat) : undefined,
    players: s.players.map((p) => playerRow(s, p.id, seat)),
    crown: crownBlock(s),
    derived: {
      companyExpensesAtRevenue: exp,
      balanceAfterExpenses: c.balance - ro.calico - exp.total,
      emergencyLoansIfNoMoreIncome: ro.loans,
      dividendRound: { cost: totalShares(s), eachShareReceives: 1 },
      power: Object.fromEntries(s.players.map((p) => [p.name, publicPower(s, p.id, p.id === seat)])),
      powerAwardIfScoredNow: Object.fromEntries(Object.entries(awards).map(([k, v]) => [nm(s, Number(k)), v])),
      powerValueOfShares: powerValueOf(s, 'company_share'),
      projectedFinalVp: Object.fromEntries(s.players.map((p) => [p.name, projection[p.id]])),
      projectedFinalVpNote: 'vp + power award + Company shares at share value (if the Company survives) + firm shares; other families\' hidden blackmail power is not counted; ignores final retirements',
      yourPower: publicPower(s, seat, true),
      yourVotesAvailable: enterpriseVotes(s, seat),
    },
  }
  // compact: remove undefined/empty
  return compact(obs)
}

function elephantMeaning(s: GameState): string {
  const e = s.elephant
  const reg = s.regions[e.region]
  if (!e.facing) return `${regionName(e.region)} is ${reg.controlled ? 'Company-controlled and faces a looming rebellion' : 'about to rebel'}`
  if (reg.flag?.kind === 'dominated') return `${regionName(e.region)} (dominated) is preparing to rebel against ${regionName(e.facing)}`
  return `${regionName(e.region)} is preparing to invade ${regionName(e.facing)}${s.regions[e.facing].controlled ? ' (an attack on the Company)' : ''}`
}

function promiseText(kind: string): string {
  switch (kind) {
    case 'take_2_or_less': return 'holder may take up to £2 from the guarantor at any time'
    case 'take_london_card': return "holder may take a card from the London Display on the guarantor's turn"
    case 'officeholder_bonus': return "holder may take the guarantor's officeholder bonus"
    case 'vote_with_enterprises': return "holder may cast the guarantor's enterprise votes in Parliament"
    case 'consent_nepotism': return "the guarantor's consent to the holder's nepotism hire"
    default: return kind
  }
}

function countBy(xs: string[]): Record<string, number> {
  const o: Record<string, number> = {}
  for (const x of xs) o[x] = (o[x] ?? 0) + 1
  return o
}

function compact<T>(v: T): T {
  if (Array.isArray(v)) return v.map((x) => compact(x)) as unknown as T
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      if (x === undefined) continue
      out[k] = compact(x)
    }
    return out as T
  }
  return v
}

// ───────────────────────────── static board reference ─────────────────────────────
/** Map facts that never change (borders, order values, dotted links, home ports): put it in the system prompt once, not in every observation. */
export function boardReference(): string {
  const lines: string[] = []
  lines.push('MAP OF INDIA. Regions and their neighbours (clockwise):')
  for (const r of REGIONS) {
    const d = REGION_DEFS[r]
    lines.push(`- ${d.name}: borders ${d.neighborsClockwise.map(regionName).join(', ')}.${d.homePresidency ? ` Home of the ${PRES_NAME[d.homePresidency]} Presidency.` : ''} Orders (north to south): ${d.orders.map((o) => `${orderName(o)}${ORDER_DEFS[o]!.homePort ? ' [home port]' : ''}`).join('; ')}. Export icons ${d.exportIcons}, loot £${d.lootValue}.`)
  }
  lines.push('Dotted links between orders (a writer or trade may only extend along these): ' + ORDER_LINKS.map(([a, b]) => `${orderName(a)} - ${orderName(b)}`).join('; ') + '.')
  lines.push('Home ports: ' + (Object.entries(HOME_PORT) as [Presidency, string][]).map(([p, o]) => `${PRES_NAME[p]} -> ${orderName(o)}`).join('; ') + '.')
  lines.push('Sea zones: W = West Indian Ocean (Bombay), S = South Indian Ocean (Madras), E = East Indian Ocean (Bengal); China counts as East Indian.')
  lines.push('Promise cards (each family has five, one of each kind; the holder may call one in and the guarantor must fulfil it if able; a call is binding, anything merely said in negotiation is not):')
  lines.push('- take up to £2: the holder takes £1 or £2 from the guarantor at any time.')
  lines.push("- take a London Display card: at the start of the guarantor's turn in the London Season the holder takes one display card (the guarantor still takes theirs).")
  lines.push("- officeholder bonus: after the guarantor's office acted in Company Operation the holder takes the guarantor's personal bonus from it.")
  lines.push("- enterprise votes: the holder may cast the guarantor's enterprise votes (rotating their cards) when voting in Parliament.")
  lines.push("- nepotism consent: the holder, when hiring, ignores the guarantor's refusal of a nepotism hire.")
  return lines.join('\n')
}

// ───────────────────────────── event digest ─────────────────────────────
const P_RE = /\b[Pp]layer (\d+)\b/g
const PSHORT_RE = /\bP(\d+)\b/g

/** Log line in plain words: player numbers become names, raw ids become printed names, and a stray pluralisation is repaired. */
export function plainLogLine(s: GameState, text: string): string {
  return humanize(text.replace(P_RE, (_m, n: string) => nm(s, Number(n)) ?? `Player ${n}`).replace(PSHORT_RE, (_m, n: string) => nm(s, Number(n)) ?? `P${n}`)).replace(/\b[a-z]+_\d\b/g, (id) => (ORDER_DEFS[id] ? orderName(id) : id))
}

/**
 * Defence in depth: the engine words its log for the whole table (a face-down blackmail card is "a facedown blackmail card"), but a log line that ever names a
 * blackmail card nobody has played face up is an engine slip and must not reach a seat that cannot see the card.
 */
function scrubHiddenBlackmail(s: GameState, seat: PlayerId | undefined, text: string): string {
  let out = text
  for (const b of Object.values(BLACKMAIL)) {
    if (!out.includes(b.name) && !out.includes(b.id)) continue
    const faceUp = s.players.some((p) => p.blackmail.some((x) => x.id === b.id && x.faceUp))
    // between "plays X" and the end of the Man on the Inside window the card sits in no hand but has been named to the whole table
    const inWindow = s.pending?.kind === 'cards_cancel_offer' && (s.pending.data as { id?: string }).id === b.id
    if (faceUp || inWindow || (seat !== undefined && blackmailVisibleTo(s, seat, b.id))) continue
    out = out.split(b.name).join('a blackmail card').split(b.id).join('a blackmail card')
  }
  return out
}

/**
 * What happened between two states (`log` = the engine log entries produced in between, e.g. ApplyResult.log or next.log.slice(prev.log.length)):
 * the public log in plain words plus a one-line summary of tracks and balances that moved. `seat` (optional) only affects wording of the private line.
 * Long stretches are compressed to `maxLines` (default 60).
 */
export function eventDigest(prev0: GameState, next0: GameState, log: GameLogEntry[], seat?: PlayerId, maxLines = 60): string[] {
  const prev = withSafeNames(prev0)
  const next = withSafeNames(next0)
  const lines: string[] = []
  let lastHeader = ''
  const header = (e: { turn: number; phase: string }) => `Turn ${e.turn}, ${PHASE_INFO[e.phase as keyof typeof PHASE_INFO]?.title ?? e.phase}`
  const entries = log.filter((e) => e.text && !/^──/.test(e.text) || /^──/.test(e.text))
  // the draft (rules p5): what the other seats pick is not announced (the cards passed along are hidden), so only the drafter hears which card it took
  const DRAFT_RE = /^Player (\d+) drafts setup card /
  for (const e0 of entries) {
    const dm = DRAFT_RE.exec(e0.text)
    const e = dm && seat !== Number(dm[1]) ? { ...e0, text: `Player ${dm[1]} drafts a setup card` } : e0
    const h = header(e)
    if (/^──/.test(e.text)) {
      lastHeader = ''
      lines.push(plainLogLine(next, e.text.replace(/^─+\s*/, '').replace(/\s*─+$/, '')))
      continue
    }
    if (h !== lastHeader) {
      lines.push(`[${h}]`)
      lastHeader = h
    }
    lines.push(scrubHiddenBlackmail(next, seat, plainLogLine(next, e.text)))
  }
  // tracks and balances that moved
  const moved: string[] = []
  const pc = prev.company, nc = next.company
  if (pc.balance !== nc.balance) moved.push(`Company Balance £${pc.balance} -> £${nc.balance}`)
  if (pc.debt !== nc.debt) moved.push(`Debt ${pc.debt} -> ${nc.debt}`)
  if (pc.standing !== nc.standing) moved.push(`Standing ${pc.standing} -> ${nc.standing}`)
  if (prev.parliament.dial !== next.parliament.dial) moved.push(`Policy dial ${prev.parliament.dial} -> ${next.parliament.dial}`)
  if (prev.parliament.pm !== next.parliament.pm) moved.push(`Prime Minister ${nm(next, prev.parliament.pm)} -> ${nm(next, next.parliament.pm)}`)
  if (prev.chairman !== next.chairman) moved.push(`Chairman ${nm(next, prev.chairman) ?? 'vacant'} -> ${nm(next, next.chairman) ?? 'vacant'}`)
  if (prev.power.tokens.join() !== next.power.tokens.join()) moved.push(`Power track now ${next.power.tokens.join(' > ')}`)
  for (const id of Object.keys(next.offices) as OfficeId[]) {
    if (prev.offices[id]?.holder !== next.offices[id].holder) moved.push(`${officeLabel(id)}: ${nm(next, prev.offices[id]?.holder) ?? 'vacant'} -> ${nm(next, next.offices[id].holder) ?? 'vacant'}`)
  }
  for (const r of REGIONS) {
    const a = prev.regions[r], b = next.regions[r]
    if (a.controlled !== b.controlled) moved.push(`${regionName(r)} ${b.controlled ? 'came under Company control' : 'is no longer Company-controlled'}`)
    if (a.tower !== b.tower) moved.push(`${regionName(r)} tower ${a.tower} -> ${b.tower}`)
    if (a.unrest !== b.unrest) moved.push(`${regionName(r)} unrest ${a.unrest} -> ${b.unrest}`)
  }
  const money = next.players
    .map((p) => {
      const q = prev.players[p.id]
      if (!q) return ''
      const parts: string[] = []
      if (q.cash !== p.cash) parts.push(`cash £${q.cash} -> £${p.cash}`)
      if (q.vp !== p.vp) parts.push(`VP ${q.vp} -> ${p.vp}`)
      return parts.length ? `${p.name}: ${parts.join(', ')}` : ''
    })
    .filter(Boolean)
  if (moved.length) lines.push('Tracks: ' + moved.join('; ') + '.')
  if (money.length) lines.push('Families: ' + money.join('; ') + '.')
  if (lines.length <= maxLines) return lines
  // too long: keep the first and last parts and the summary lines
  const tail = lines.slice(-(moved.length ? 2 : 1) - (money.length ? 1 : 0))
  const keep = Math.max(10, maxLines - tail.length - 1)
  const head = lines.slice(0, Math.floor(keep * 0.4))
  const end = lines.slice(lines.length - tail.length - Math.ceil(keep * 0.6), lines.length - tail.length)
  return [...head, `... ${lines.length - head.length - end.length - tail.length} more events omitted ...`, ...end, ...tail]
}

void tokenEstimate
void PRESIDENCIES
