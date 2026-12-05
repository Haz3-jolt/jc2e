// Guide texts for the Company Operation phase (rules p17-26): Chairman, Director of Trade / Governor General, Manager of Shipping,
// Military Affairs, the three Presidencies (Trade, Commander, Governors) and the Superintendent of Trade in China.
// Every text reads the real state (and p.data) and follows engine/src/ops/*.ts; wording is for someone who has never read the rulebook.
import {
  ALLIANCE_BY_ID, DEBT, HOME_PORT, HOME_REGION, PRESIDENCY_ZONE, REGION_DEFS, STANDING,
} from '../../../../engine/src/data/index.js'
import { totalShares } from '../../../../engine/src/mech/basic.js'
import { allShipsCount, empireStrength, shipsInZone, unfittedPlayerShips } from '../../../../engine/src/mech/world.js'
import type { GameState, OfficeId, Pending, PlayerId, Presidency, RegionId, SeaZone } from '../../../../engine/src/types.js'
import { PRESIDENCIES, REGIONS } from '../../../../engine/src/types.js'
import { cap, gbp, officeName, orderLabel, playerName, regionName } from '../format.js'
import { checkOdds, pct } from '../odds.js'
import type { GuideEntry } from './types.js'
import { polished } from './polish.js'

// ───────────────────────────── small helpers ─────────────────────────────
const data = <T>(p: Pending): T => p.data as unknown as T
const isCrown = (s: GameState, id: PlayerId | null): boolean => id !== null && s.crown !== undefined && s.crown.seat === id
/** Family name, or "the Crown" for the Crown seat (the automaton). Use `Nm` at the start of a sentence. */
const nm = (s: GameState, id: PlayerId | null | undefined): string =>
  id === null || id === undefined ? 'nobody' : isCrown(s, id) ? 'the Crown' : playerName(s, id)
const Nm = (s: GameState, id: PlayerId | null | undefined): string => nm(s, id).replace(/^./, (c) => c.toUpperCase())
/** "the Hastings family", or "the Crown". */
const fam = (s: GameState, id: PlayerId | null | undefined): string => (isCrown(s, id ?? null) ? 'the Crown' : `the ${nm(s, id)} family`)
const who = (s: GameState, title: string, id: PlayerId | null): string => `${title} (${nm(s, id)})`
const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`
const dice = (n: number): string => count(n, 'die', 'dice')
const joinWith = (xs: string[], word: string, none: string): string => (xs.length === 0 ? none : xs.length === 1 ? xs[0]! : `${xs.slice(0, -1).join(', ')} ${word} ${xs[xs.length - 1]}`)
const list = (xs: string[], none = 'nothing'): string => joinWith(xs, 'and', none)
const listOr = (xs: string[], none = 'nothing'): string => joinWith(xs, 'or', none)
const ZONE: Record<SeaZone, string> = { W: 'West Indian Ocean', S: 'South Indian Ocean', E: 'East Indian Ocean' }
const zoneName = (z: string): string => (z === 'china' ? 'China' : ZONE[z as SeaZone] ?? z)
const hasLaw = (s: GameState, id: string): boolean => s.company.passedLaws.includes(id)
const presOffice = (pres: Presidency): OfficeId => `president_${pres}` as OfficeId
const treasuryOf = (s: GameState, o: OfficeId): number => s.offices[o].treasury

/** "5 dice: 80% success, 1% catastrophic" for a check with n dice. */
function oddsLine(n: number): string {
  const o = checkOdds(n)
  return `${dice(n)}: ${pct(o.success)} chance of success, ${pct(o.catastrophe)} chance of catastrophe`
}
/** Rule of every check in the game, stated once for the first-time player. */
const CHECK_RULE = 'Roll the dice and look only at the lowest one: 1 or 2 is a success, 3 or 4 a failure, 5 or 6 a catastrophe'

// What follows the current step: the next office along the red ribbon that will actually act.
type Unit = 'chairman' | 'director' | 'shipping' | 'military' | Presidency | 'china'
const UNITS: Unit[] = ['chairman', 'director', 'shipping', 'military', 'bombay', 'madras', 'bengal', 'china']
function describeUnit(s: GameState, u: Unit): string | null {
  switch (u) {
    case 'chairman':
      return null
    case 'director': {
      const o: OfficeId = s.offices.governor_general.inPlay ? 'governor_general' : 'director_of_trade'
      const h = s.offices[o].holder
      return h === null ? null : `the ${officeName(o)} (${nm(s, h)}) acts`
    }
    case 'shipping': {
      const h = s.offices.manager_of_shipping.holder
      return h === null ? null : `the Manager of Shipping (${nm(s, h)}) acts`
    }
    case 'military': {
      const h = s.offices.military_affairs.holder
      return h === null ? null : `Military Affairs (${nm(s, h)}) acts`
    }
    case 'china': {
      const o = s.offices.superintendent_china
      return o.inPlay && o.holder !== null ? `the Superintendent of Trade in China (${nm(s, o.holder)}) acts` : null
    }
    default: {
      const h = s.offices[presOffice(u)].holder
      return h === null
        ? `the ${cap(u)} Presidency operates (it has no President, so the Chairman sets the order of its Commander and Governors)`
        : `the ${cap(u)} Presidency operates: its President (${nm(s, h)}) may Trade, and its Commander and any Governors may act`
    }
  }
}
function nextUnit(s: GameState, after: Unit): string {
  for (let i = UNITS.indexOf(after) + 1; i < UNITS.length; i++) {
    const d = describeUnit(s, UNITS[i]!)
    if (d) return `Then ${d}.`
  }
  return 'Then the Company Operation phase is over: the Bonuses phase comes next, followed by Revenue, where the Company pays its expenses.'
}

/** The same as nextUnit but as a clause: "the Manager of Shipping (X) acts." (for "After ..., <clause>"). */
function thenClause(s: GameState, after: Unit): string {
  return nextUnit(s, after).replace(/^Then /, '').replace(/^./, (c) => c.toLowerCase())
}

/** Treasury lines for the offices that can receive money from the Chairman. */
function treasuryLines(s: GameState): string[] {
  const out: string[] = []
  const ids: OfficeId[] = [s.offices.governor_general.inPlay ? 'governor_general' : 'director_of_trade', 'manager_of_shipping', 'president_bombay', 'president_madras', 'president_bengal']
  for (const o of ids) {
    const st = s.offices[o]
    if (!st.inPlay) continue
    out.push(`${officeName(o)} ${gbp(st.treasury)}${st.holder === null ? ' (vacant)' : ''}`)
  }
  return out
}
function presTreasuries(s: GameState): string {
  return PRESIDENCIES.map((p) => `${cap(p)} ${gbp(treasuryOf(s, presOffice(p)))}`).join(', ')
}
function zoneShips(s: GameState): string {
  return (['W', 'S', 'E'] as SeaZone[]).map((z) => `${ZONE[z]} ${shipsInZone(s, z)}`).join(', ')
}

/** What the Company will owe at Revenue (mirrors engine phases/revenue.ts companyExpenses; kept local to avoid a browser import cycle). */
function expenses(s: GameState): { debt: number; armies: number; ships: number; total: number } {
  const debt = s.company.debt * (hasLaw(s, 'law_company_aids_government') ? 2 : 1)
  let armies = 0
  for (const a of PRESIDENCIES) for (const pc of s.armies[a].pieces) if (pc.kind === 'officer' || (pc.kind === 'regiment' && !hasLaw(s, 'law_sepoy_recruitment'))) armies++
  const ships = allShipsCount(s)
  return { debt, armies, ships, total: debt + armies + ships }
}

/** Officers of `q` in an Army, plus one when `q` is its Commander (engine ops/military.ts totalPieces). */
function armyPieces(s: GameState, army: Presidency, q: PlayerId): number {
  const a = s.armies[army]
  return a.pieces.filter((pc) => pc.kind === 'officer' && pc.owner === q).length + (a.commander === q ? 1 : 0)
}
function armyLine(s: GameState, army: Presidency): string {
  const a = s.armies[army]
  const officers = a.pieces.filter((pc) => pc.kind === 'officer').length
  const regiments = a.pieces.filter((pc) => pc.kind === 'regiment').length
  return `${cap(army)} (Commander: ${a.commander === null ? 'vacant' : nm(s, a.commander)}; ${count(officers, 'officer')}, ${count(regiments, 'regiment')})`
}
/** Dice an Army can still roll for a Deploy (ready pieces; a local alliance counts its printed strength). */
function readyDice(s: GameState, army: Presidency): number {
  return s.armies[army].pieces.reduce((n, pc) => n + (pc.exhausted ? 0 : pc.kind === 'alliance' ? (ALLIANCE_BY_ID[pc.id]?.strength ?? 1) : 1), 0)
}
function deployStrength(s: GameState, r: RegionId): number {
  return s.regions[r].controlled ? 0 : empireStrength(s, r)
}
function lootEstimate(s: GameState, r: RegionId): number {
  const rg = s.regions[r]
  return rg.tower * 4 + (rg.loot === 'loot' ? REGION_DEFS[r].lootValue : 0)
}
function openableOrders(s: GameState): string[] {
  const out: string[] = []
  for (const r of REGIONS) if (!s.regions[r].controlled) for (const id of REGION_DEFS[r].orders) if (s.orders[id]?.closed) out.push(id)
  return out
}
const controlledRegions = (s: GameState): RegionId[] => REGIONS.filter((r) => s.regions[r].controlled)

const treasuryAnchors = (): string[] => [
  'offices.director_of_trade.treasury',
  'offices.manager_of_shipping.treasury',
  ...PRESIDENCIES.map((p) => `offices.${presOffice(p)}.treasury`),
]

// ───────────────────────────── Chairman ─────────────────────────────
const chairmanAction: GuideEntry = {
  kinds: ['ops_chairman_action'],
  text(s, p) {
    const d = data<{ balance: number; debt: number; freeAdvancesLeft: number }>(p)
    const ex = expenses(s)
    const exp = STANDING.expectations[s.company.standing] ?? 0
    const lined = d.debt >= DEBT.lined[0]!
    const borrow =
      d.freeAdvancesLeft > 0
        ? `Seeking Debt moves the Debt marker up one space (now ${d.debt} of ${DEBT.max}) and adds £5 to the Company Balance; the Chairman may do this ${count(d.freeAdvancesLeft, 'more time')} on their own.`
        : `The Chairman has used the three free advances, so any further Debt needs the consent of shareholders holding a majority of Company shares (now at ${d.debt} of ${DEBT.max}).`
    return {
      who: who(s, 'The Chairman', p.player),
      what:
        `The Chairman opens the Company Operation phase. First they may borrow. ${borrow} ` +
        `Then they must hand the whole Company Balance (now ${gbp(d.balance)}) out to the other offices' treasuries, which hold ${list(treasuryLines(s))} at the moment. ` +
        `Only if no office can receive money does anything stay in the Balance.`,
      why:
        `An office can only spend what is in its own treasury: Presidents buy trade dice, the Director of Trade buys envoy dice, the Manager of Shipping buys ships. ` +
        `Debt is not free: at Revenue every Debt space costs the Company £${hasLaw(s, 'law_company_aids_government') ? 2 : 1} a turn, and it only falls again when new Company shares are created in the Family phase (rulebook p14, p18, p27). ` +
        `Debt on the last four spaces also marks the Company as weak.` +
        (lined ? ' The Debt marker is already on one of those lined spaces.' : ''),
      tip:
        `Money handed to treasuries is spent on dice and ships, so it does not help pay expenses; only income earned later this phase (trade, China, taxes) is in the Balance at Revenue. ` +
        `Revenue will charge about ${gbp(ex.total)} (Debt ${gbp(ex.debt)}, Army officers and regiments ${gbp(ex.armies)}, ships ${gbp(ex.ships)}), and after that the Balance should reach ${gbp(exp)} (the Expectations at the current Standing) or Standing drops. ` +
        `Give the most to the offices that earn money, usually the Presidents.`,
      next: `Once everything is handed out the Chairman is done. ${nextUnit(s, 'chairman')}`,
    }
  },
  focus: (s) => ['tracks.debt', 'tracks.balance', ...treasuryAnchors()],
}

const chairmanConsent: GuideEntry = {
  kinds: ['ops_chairman_consent'],
  text(s, p) {
    const d = data<{ chairman: PlayerId; shares: number; debt: number }>(p)
    const total = totalShares(s)
    const need = Math.floor(total / 2) + 1
    const c = (s.ctx.sub as { consent?: { yes?: number; no?: number } } | undefined)?.consent
    const tally = c && typeof c.yes === 'number' ? ` So far ${count(c.yes, 'share')} ${c.yes === 1 ? 'agrees' : 'agree'} and ${count(c.no ?? 0, 'share')} ${(c.no ?? 0) === 1 ? 'refuses' : 'refuse'}.` : ''
    const nextLined = d.debt + 1 >= DEBT.lined[0]!
    return {
      who: who(s, 'A Company shareholder', p.player),
      what:
        `${Nm(s, d.chairman)}, the Chairman, has already borrowed three times this turn and asks to push the Company Debt up once more (from ${d.debt} to ${Math.min(DEBT.max, d.debt + 1)}, which adds £5 to the Balance). ` +
        `Shareholders are asked one by one: the Chairman needs a majority of all ${total} Company shares (at least ${need}, counting their own). This player holds ${count(d.shares, 'share')}.${tally}`,
      why:
        `Extra Debt gives the Chairman more money to hand out, but every Debt space costs the Company £1 a turn at Revenue and ` +
        (nextLined ? 'that space is on the lined part of the track, where Company shares can no longer be used to invest. ' : 'the track gets close to its lined danger zone, where Company shares can no longer be used to invest. ') +
        `A Company that fails turns every share into lost victory points (rulebook p14, p18, p28).`,
      tip: `Saying no costs nothing. Say yes only if the extra cash would really help the Company earn money this turn, or if you gain from it yourself.`,
      next: `If enough shares agree, Debt goes up and the Chairman carries on allocating. If a majority becomes impossible, the Court refuses any more Debt this turn.`,
    }
  },
  focus: () => ['tracks.debt', 'tracks.balance', 'court.rect'],
}

// ───────────────────────────── Director of Trade / Governor General ─────────────────────────────
const directorAction: GuideEntry = {
  kinds: ['ops_director_action'],
  text(s, p) {
    const t = data<{ treasury: number }>(p).treasury
    const china = !s.company.chinaOpen && !s.offices.superintendent_china.inPlay
    const orders = openableOrders(s)
    const rewards: string[] = []
    if (china) rewards.push('open trade with China (a new office, the Superintendent of Trade in China, is created)')
    if (orders.length) rewards.push(`reopen one of the ${count(orders.length, 'closed order')} in regions the Company does not control`)
    return {
      who: who(s, 'The Director of Trade', p.player),
      what:
        `The Director of Trade may send a Special Envoy. Each £1 spent from the Director's treasury (now ${gbp(t)}) buys one die, with no penalty. ${CHECK_RULE}. ` +
        `On a success they choose a reward: ${listOr(rewards)}. A failure can simply be tried again while money remains. Declining moves on to shifting writers and ships.`,
      why:
        `A reopened order is a new trading slot the Presidents can fill to earn Company Balance, and China is a new market worth £4 per export icon in Company-controlled regions. ` +
        `The money is spent even if the envoy fails, and a catastrophe throws the Director out of office (rulebook p17-18, p25).`,
      tip: `Chance of success: ${[1, 2, 3, 4].map((n) => `${dice(n)} ${pct(checkOdds(n).success)}`).join(', ')}; catastrophe is rare once you roll 3 or more (${pct(checkOdds(3).catastrophe)} with 3).`,
      next: `After the envoy (or a pass) the Director may make up to two transfers of writers or ships. ${nextUnit(s, 'director')}`,
    }
  },
  focus: (s) => ['offices.director_of_trade.treasury', ...(s.company.chinaOpen ? [] : ['china.office'])],
}

const directorEnvoy: GuideEntry = {
  kinds: ['ops_director_envoy'],
  text(s, p) {
    const d = data<{ china: boolean; orders: string[] }>(p)
    const labels = d.orders.map(orderLabel)
    return {
      who: who(s, 'The Director of Trade', p.player),
      what:
        `The Special Envoy succeeded. The Director must now pick one reward: ` +
        `${d.china ? 'open trade with China, which creates the Superintendent of Trade in China and fills it straight away; or ' : ''}` +
        `reopen one closed order (choices: ${list(labels, 'none')}).`,
      why:
        `An open order lets a President place a writer there when trading and add its value to the Company Balance. ` +
        `China lets ships be sent to a market that pays £4 for every export icon in Company-controlled regions, and gives the hired Superintendent a £1 bonus per icon (rulebook p18, p25).`,
      tip: `Pick the order with the highest value that a President can actually reach (the number after the region is its value), or open China if you expect to control regions with export icons.`,
      next: d.china ? `If China is opened, hiring for the new office happens at once (the Chairman promotes a writer), then the Director may transfer writers and ships.` : `The Director may then try another envoy or move on to transfers.`,
    }
  },
  focus: (_s, p) => {
    const d = data<{ china: boolean; orders: string[] }>(p)
    return [...d.orders.map((o) => `map.orders.${o}`), ...(d.china ? ['china.office'] : [])]
  },
}

const directorTransfer: GuideEntry = {
  kinds: ['ops_director_transfer'],
  text(s, p) {
    const used = data<{ used: number }>(p).used
    return {
      who: who(s, 'The Director of Trade', p.player),
      what:
        `The Director may make up to two transfers (${used} used so far). Each moves either one writer from one Presidency's box to another's, or one ship from one sea zone to another (a Company ship may also go to or from China). ` +
        `Ships now: ${zoneShips(s)}. Writers waiting: ${PRESIDENCIES.map((x) => `${cap(x)} ${s.writers[x].length}`).join(', ')}.`,
      why:
        `Each ship in a Presidency's sea zone lets its President fill one more order when trading, and each writer placed earns its family £1, so moving them decides where trade happens. ` +
        `Ships cost the Company £1 each at Revenue wherever they are (rulebook p18, p20, p27).`,
      tip: `Move ships to a Presidency whose treasury can pay for dice (treasuries: ${presTreasuries(s)}). It is fine to stop early.`,
      next: nextUnit(s, 'director'),
    }
  },
  focus: () => ['seaZones', ...PRESIDENCIES.map((p) => `offices.${presOffice(p)}.writers`)],
}

const ggAction: GuideEntry = {
  kinds: ['ops_gg_action'],
  text(s, p) {
    const t = data<{ treasury: number }>(p).treasury
    const n = controlledRegions(s).length
    const zam = hasLaw(s, 'law_zamindar_taxes')
    return {
      who: who(s, 'The Governor General', p.player),
      what:
        `The Governor General has already added ${gbp(3 * n)} to the Company Balance (£3 for each of the ${count(n, 'Company-controlled region')}). Now they may Govern: each £1 from the treasury (now ${gbp(t)}) buys one die, with no penalty. ` +
        `Every 6 rolled puts one unrest in every Company-controlled region. ${CHECK_RULE}.`,
      why:
        `A success pays the Governor General ${gbp(n + (zam ? 3 : 0))} and lets them choose, for each Company-controlled region, a Company ship, a regiment or a tax. ` +
        `A failure puts ${zam ? 2 : 1} unrest in every one of those regions, and unrest causes rebellions in the Events in India phase; a catastrophe also removes the Governor General. Only one success counts per turn (rulebook p26).`,
      tip: `Chance of success: ${[1, 2, 3, 4].map((x) => `${dice(x)} ${pct(checkOdds(x).success)}`).join(', ')}. Spend only what you can afford to lose: money is not refunded on a failure.`,
      next: `After governing (or declining), ${thenClause(s, 'director')}`,
    }
  },
  focus: (s) => ['offices.director_of_trade.treasury', ...controlledRegions(s).map((r) => `map.label.${r}`)],
}

const ggChoice: GuideEntry = {
  kinds: ['ops_gg_choice'],
  text(s, p) {
    const left = data<{ left: number }>(p).left
    return {
      who: who(s, 'The Governor General', p.player),
      what:
        `The Govern check succeeded, so one benefit is owed for each Company-controlled region (${left} left to choose). Each choice is one of: ` +
        `a new Company ship placed in any sea zone (or China once it is open); a new regiment placed in any Army; or a tax of £2, either added to the Company Balance or placed in another office's treasury, which also puts one unrest in a Company-controlled region (a different region each time this turn).`,
      why:
        `Ships let a President fill more orders, regiments give an Army more strength to defend India, and tax pays for expenses or an office's dice at the price of unrest, which attracts rebellions. ` +
        `The choice is compulsory (rulebook p26).`,
      tip: `Ships and regiments cost the Company £1 each every Revenue, but have no unrest. Tax is the only choice that brings immediate cash.`,
      next: left > 1 ? `${count(left - 1, 'more choice')} follow${left - 1 === 1 ? 's' : ''}. ${nextUnit(s, 'director')}` : nextUnit(s, 'director'),
    }
  },
  focus: (s) => ['seaZones', ...PRESIDENCIES.map((x) => `armies.${x}.rect`), ...controlledRegions(s).map((r) => `map.label.${r}`)],
}

// ───────────────────────────── Manager of Shipping ─────────────────────────────
const shippingAction: GuideEntry = {
  kinds: ['ops_shipping_action'],
  text(s, p) {
    const t = data<{ treasury: number }>(p).treasury
    const waiting = unfittedPlayerShips(s)
    const fit = hasLaw(s, 'law_ship_subsidy') ? 2 : 3
    const owner = (n: string) => s.enterprises[`ship:${n}`]?.owner ?? null
    return {
      who: who(s, 'The Manager of Shipping', p.player),
      what:
        `The Manager of Shipping must spend the treasury (now ${gbp(t)}) until at most £2 is left. Choices: lease an extra ship for £2 (it sails this turn only and returns to the supply at Refresh); ` +
        `fit a ship for ${gbp(fit)} (${waiting.length ? `waiting at shipyards: ${list(waiting.map((n) => `${n} of ${nm(s, owner(n))}`))}` : 'none are waiting at a shipyard right now'}) and place it in a sea zone, with no need for the owner's consent; ` +
        `or buy a permanent Company ship for £5, allowed only when no ship is waiting at a shipyard. Ships now: ${zoneShips(s)}.`,
      why:
        `Each ship in a Presidency's sea zone lets that President fill one more order when trading, which brings in Company Balance. ` +
        `But every ship in the sea zones costs the Company £1 at Revenue, and a fitted ship earns its shipyard's owner £1 in the Bonuses phase (rulebook p19, p27).`,
      tip: `Send ships to the sea zone whose President has money for trade dice and open orders to fill (treasuries: ${presTreasuries(s)}). Fitting a waiting ship is often the better use of £3 than a lease, because it stays.`,
      next: nextUnit(s, 'shipping'),
    }
  },
  focus: () => ['offices.manager_of_shipping.treasury', 'seaZones'],
}

// ───────────────────────────── Military Affairs ─────────────────────────────
const militaryTransfer: GuideEntry = {
  kinds: ['ops_military_transfer'],
  text(s, p) {
    const used = data<{ used: number }>(p).used
    const waiting = s.officersInTraining.length
    return {
      who: who(s, 'Military Affairs', p.player),
      what:
        `Military Affairs may move up to two pieces between the Armies (${used} used so far): one officer or one regiment from one Army to another. Local alliances cannot be moved and moved pieces stay ready for use. ` +
        `Armies now: ${PRESIDENCIES.map((a) => armyLine(s, a)).join('; ')}.`,
      why:
        `The family with the most officers in an Army (the Commander counts as one) becomes its Commander, who runs Deploy attacks and earns loot and trophies worth +1 power each. ` +
        `Pieces are also the dice that Army rolls to attack or defend, and every officer and regiment costs the Company £1 at Revenue wherever it stands (rulebook p19, p22, p27).`,
      tip: `Gather strength in the Army whose Commander plans to attack, or move a regiment to a threatened Presidency. Skipping is allowed.`,
      next: waiting > 0 ? `Next ${count(waiting, 'officer')} in training must be assigned to Armies, then Commanders are appointed.` : `Next Commanders are appointed where another family now has more pieces. ${nextUnit(s, 'military')}`,
    }
  },
  focus: () => PRESIDENCIES.map((a) => `armies.${a}.rect`),
}

const militaryAssign: GuideEntry = {
  kinds: ['ops_military_assign'],
  text(s, p) {
    const owner = data<{ owner: PlayerId }>(p).owner
    const waiting = s.officersInTraining.length
    const line = PRESIDENCIES.map((a) => `${cap(a)} (Commander: ${nm(s, s.armies[a].commander)}; ${nm(s, owner)} has ${count(armyPieces(s, a, owner), 'piece')})`).join('; ')
    return {
      who: who(s, 'Military Affairs', p.player),
      what:
        `An officer of ${fam(s, owner)} has finished training and must join an Army: ${line}. ${waiting > 1 ? `${waiting} officers are waiting in all; they are placed one at a time. ` : ''}The new officer starts ready for use.`,
      why:
        `Each Army belongs to a Presidency. A family with more officers in an Army than its current Commander can take over command, and the Commander leads Deploy attacks, takes loot and wins trophies. ` +
        `This is not hiring, so the Nepotism rule does not apply: Military Affairs may freely favour their own family (rulebook p19).`,
      tip: `Put the officer where the family can overtake the Commander, or where its Presidency is most likely to be attacked and needs bodies. Each officer also adds £1 to the Company's Revenue expenses.`,
      next: waiting > 1 ? `The next waiting officer is assigned, then Commanders are appointed.` : `Then Commanders are appointed where another family now has more pieces than the current one. ${nextUnit(s, 'military')}`,
    }
  },
  focus: () => PRESIDENCIES.map((a) => `armies.${a}.rect`),
}

const militaryCommander: GuideEntry = {
  kinds: ['ops_military_commander'],
  text(s, p) {
    const d = data<{ army: Presidency; candidates: PlayerId[] }>(p)
    const army = d.army
    const own = d.candidates.includes(p.player as PlayerId)
    return {
      who: who(s, 'Military Affairs', p.player),
      what:
        `The Army of ${cap(army)} needs a new Commander and several families are tied for the most pieces in it: ${list(d.candidates.map((c) => `${nm(s, c)} (${count(armyPieces(s, army, c), 'piece')})`))}. ` +
        `Military Affairs picks one; that family's officer moves into the Commander slot and any previous Commander drops back to being an ordinary officer.`,
      why:
        `The Commander of an Army decides when and where it Deploys, asks the President to fund local alliances, and takes the Commander's share of loot plus trophies (+1 power each). ` +
        `If the Commander is lost in a catastrophe, the slot is refilled the same way (rulebook p19, p22-23).`,
      tip: own ? `Military Affairs may choose their own family here; Nepotism does not apply to appointments.` : `Choose the family you want leading this Army; ties are the only time this is a free choice.`,
      next: `Remaining Armies are checked the same way. ${nextUnit(s, 'military')}`,
    }
  },
  focus: (_s, p) => [`armies.${data<{ army: Presidency }>(p).army}.commander`],
}

// ───────────────────────────── Superintendent of Trade in China ─────────────────────────────
const chinaAction: GuideEntry = {
  kinds: ['ops_china_action'],
  text(s, p) {
    const d = data<{ ships: number; icons: number }>(p)
    const per = hasLaw(s, 'law_envoy_to_china') ? 5 : 4
    return {
      who: who(s, 'The Superintendent of Trade in China', p.player),
      what:
        `The Superintendent may trade in China once this turn, rolling one die for each ship in the China office (${d.ships} now). ${CHECK_RULE}.`,
      why:
        `A success adds ${gbp(per)} to the Company Balance for each export icon in Company-controlled regions (${d.icons} now, so ${gbp(per * d.icons)}) and pays the Superintendent ${gbp(d.icons)} personally. ` +
        `There is no second try this turn, and a catastrophe removes the Superintendent (rulebook p25).`,
      tip: `With ${oddsLine(d.ships)}. Nothing is paid to try, but a catastrophe costs the Superintendent the office, so more ships make it safer.`,
      next: nextUnit(s, 'china'),
    }
  },
  focus: () => ['china.office', 'china.ships'],
}

// ───────────────────────────── Presidencies: positions & Trade ─────────────────────────────
const posLabel = (s: GameState, pres: Presidency, pos: string): string => {
  if (pos === 'commander') return `the Commander (${nm(s, s.armies[pres].commander)})`
  if (pos.startsWith('gov:')) {
    const r = pos.slice(4) as RegionId
    return `the Governor of ${regionName(r)} (${nm(s, s.offices[`governor_${r}` as OfficeId]?.holder ?? null)})`
  }
  return pos
}

const presNext: GuideEntry = {
  kinds: ['pres_next'],
  text(s, p) {
    const d = data<{ pres: Presidency; positions: string[]; trade: boolean }>(p)
    const P = cap(d.pres)
    const president = s.offices[presOffice(d.pres)].holder
    const acting = president === p.player
    const t = treasuryOf(s, presOffice(d.pres))
    const options = d.positions.map((x) => posLabel(s, d.pres, x))
    let what: string
    if (d.positions.length === 0 && d.trade) what = `Only the President's Trade action is left in the ${P} Presidency. Choose Trade, or finish and give up trading this turn.`
    else
      what =
        `The ${P} Presidency is operating. Choose which position acts next: ${listOr([...options, ...(d.trade ? ["the President's Trade action"] : [])])}. ` +
        `A position must finish everything it wants to do before another starts. Commanders and Governors are not forced to act.`
    const governors = d.positions.some((x) => x.startsWith('gov:'))
    return {
      who: acting ? who(s, `The President of ${P}`, p.player) : `${Nm(s, p.player)}, acting for the vacant President of ${P}`,
      what,
      why:
        `Trade fills orders and is the Company's main income. The Commander can buy local alliances and attack regions (loot, trophies, new Company-controlled regions), and each Governor can Administer their region. ` +
        `Trade dice and alliances both come out of the President's treasury (now ${gbp(t)}) (rulebook p20-24).${acting ? '' : ' With no President, the Chairman only sets the order: they cannot Trade or approve alliances.'}`,
      tip:
        governors && d.trade
          ? `Governors can tax £2 into the President's treasury, so letting them act before Trade can pay for more dice. Trade can also be done last; it just must not interrupt another position.`
          : `The order matters only because the treasury is shared: spend it first on whatever matters most this turn.`,
      next: `When the ${P} Presidency is finished, ${thenClause(s, d.pres)}`,
    }
  },
  focus: (_s, p) => {
    const pres = data<{ pres: Presidency }>(p).pres
    return [`offices.${presOffice(pres)}`, `armies.${pres}.rect`]
  },
}

function tradeInfo(s: GameState, pres: Presidency): { ships: number; t: number; zone: string; writers: number } {
  return { ships: shipsInZone(s, PRESIDENCY_ZONE[pres]), t: treasuryOf(s, presOffice(pres)), zone: zoneName(PRESIDENCY_ZONE[pres]), writers: s.writers[pres].length }
}

const tradeRegions: GuideEntry = {
  kinds: ['pres_trade_regions'],
  text(s, p) {
    const pres = data<{ pres: Presidency }>(p).pres
    const P = cap(pres)
    const i = tradeInfo(s, pres)
    return {
      who: who(s, `The President of ${P}`, p.player),
      what:
        `The President is about to Trade and first declares the regions to trade in. The home region (${regionName(HOME_REGION[pres])}) is always included and each additional region costs one die. ` +
        `The ${count(i.ships, 'ship')} in the ${i.zone} sea zone allow up to ${count(i.ships, 'order')} to be filled, starting at the home port (${orderLabel(HOME_PORT[pres])}) and spreading to neighbouring open orders within the declared regions. The treasury holds ${gbp(i.t)}.`,
      why:
        `Trade is how the Company earns money: every order filled adds its value to the Company Balance, and the President and the writers' families are paid too. ` +
        `Only regions with open orders you can actually reach from the home port through open orders can be declared, and a President may not fill orders in another President's home region (rulebook p20).`,
      tip: `More regions mean more orders to choose from but fewer dice, so declare only regions you really need, perhaps one neighbour with several valuable open orders.`,
      next: `Next the President chooses how much of the treasury to spend on dice.`,
    }
  },
  focus: (_s, p) => {
    const pres = data<{ pres: Presidency }>(p).pres
    return [`offices.${presOffice(pres)}.treasury`, `map.label.${HOME_REGION[pres]}`]
  },
}

const tradeSpend: GuideEntry = {
  kinds: ['pres_trade_spend'],
  text(s, p) {
    const d = data<{ pres: Presidency; regions: RegionId[] }>(p)
    const P = cap(d.pres)
    const i = tradeInfo(s, d.pres)
    const pen = Math.max(0, d.regions.length - 1)
    const example = Math.min(i.t, pen + 3)
    return {
      who: who(s, `The President of ${P}`, p.player),
      what:
        `Trading in ${list(d.regions.map(regionName))}. Each £1 spent from the treasury (now ${gbp(i.t)}) buys one die. ` +
        (pen === 0 ? 'Only the home region is declared, so no dice are lost. ' : `${dice(pen)} ${pen === 1 ? 'is' : 'are'} lost to the ${count(pen, 'region')} beyond home, so at least ${gbp(pen + 1)} must be spent to roll anything. `) +
        `${CHECK_RULE}.`,
      why:
        `The money goes to the bank whether or not the trade works. On a success the President places one writer per ship (${count(i.ships, 'ship')} now) on open orders. Every order filled adds its value to the Company Balance, ` +
        `earns the President £1, and earns £1 for the family of each writer placed. A failure may be retried this turn; a catastrophe removes the President. A President may succeed in Trade only once a turn (rulebook p17, p20).`,
      tip: example > pen ? `Example: spending ${gbp(example)} rolls ${oddsLine(example - pen)}. More dice cut the risk but cost real money.` : `Spending the minimum leaves very few dice, so the odds are poor.`,
      next: `If the Trade succeeds, writers are placed on orders one at a time; otherwise the President can try again or let the other positions act.`,
    }
  },
  focus: (_s, p) => [`offices.${presOffice(data<{ pres: Presidency }>(p).pres)}.treasury`, 'tracks.balance'],
}

const tradePlace: GuideEntry = {
  kinds: ['pres_trade_place'],
  text(s, p) {
    const d = data<{ pres: Presidency; candidates: string[] }>(p)
    const m = /writer (\d+) of (\d+)/.exec(p.prompt)
    const k = m ? Number(m[1]) : 1
    const n = m ? Number(m[2]) : 1
    const P = cap(d.pres)
    const box = s.writers[d.pres]
    const mixed = new Set(box).size > 1 && (box.length > n - k + 1 || isCrown(s, p.player))
    return {
      who: who(s, `The President of ${P}`, p.player),
      what:
        `The Trade succeeded. The President now places writer ${k} of ${n} on an open, empty order. ` +
        (k === 1 ? `The first writer must go on the home port. ` : `It must sit right next to a writer already placed, inside a declared region. `) +
        `Choices: ${list(d.candidates.map(orderLabel))}.` +
        (mixed ? ` The ${P} writer box holds writers of several families, so the President also chooses whose writer is used.` : ''),
      why:
        `Each order filled adds its value (the £ after the region name) to the Company Balance, pays the President £1 and pays £1 to the family that owns the writer. ` +
        `A President may not fill orders in another President's home region (rulebook p20-21).`,
      tip: mixed ? `Choose your own family's writers when you can, since each earns its owner £1, and aim for the highest-value orders you can chain together.` : `Aim for the highest-value orders you can chain together; if writers run out, a filled-order token is used instead.`,
      next: k < n ? `Writer ${k + 1} of ${n} follows (fewer if no more orders can be reached), then the Company Balance rises and bonuses are paid.` : `Then the Company Balance rises by the orders' value and the bonuses are paid.`,
    }
  },
  focus: (_s, p) => data<{ candidates: string[] }>(p).candidates.map((o) => `map.orders.${o}`),
}

const tradeTie: GuideEntry = {
  kinds: ['pres_trade_tie'],
  text(s, p) {
    const d = data<{ pres: Presidency; tied: string[] }>(p)
    const label = (e: string) => (e === 'pres' ? `the Company's Trade (President of ${cap(d.pres)})` : `the firm of ${nm(s, Number(e.slice(5)))}`)
    return {
      who: who(s, `The President of ${cap(d.pres)}`, p.player),
      what: `Several traders in the ${cap(d.pres)} Presidency ended up with the same initiative (turn order for filling orders): ${list(d.tied.map(label))}. The President decides who fills orders first.`,
      why:
        `Orders are filled from the lowest initiative to the highest, and an order already filled by someone else this turn is worth only half (rounded down) to whoever fills it next. ` +
        `Going first means full value on contested orders (rulebook p40-41).`,
      tip: `Going first is normally best for whoever is sharing orders with a rival.`,
      next: `The chosen trader fills orders, then the rest follow in initiative order.`,
    }
  },
  focus: (_s, p) => [`offices.${presOffice(data<{ pres: Presidency }>(p).pres)}`],
}

// ───────────────────────────── Presidencies: Commander ─────────────────────────────
const presAlliance: GuideEntry = {
  kinds: ['pres_alliance'],
  text(s, p) {
    const d = data<{ pres: Presidency; options: string[] }>(p)
    const P = cap(d.pres)
    const president = s.offices[presOffice(d.pres)].holder
    const t = treasuryOf(s, presOffice(d.pres))
    const opts = d.options.map((id) => `${ALLIANCE_BY_ID[id]?.name ?? cap(id)} (${dice(ALLIANCE_BY_ID[id]?.strength ?? 0)}, £${ALLIANCE_BY_ID[id]?.cost ?? '?'})`)
    return {
      who: who(s, `The Commander of the Army of ${P}`, p.player),
      what:
        `Before deploying, the Commander may ask for a local alliance to be bought: ${list(opts)}. The price is paid from the President's treasury (now ${gbp(t)})` +
        `${president === p.player ? '.' : `, so the President (${nm(s, president)}) must agree.`} ` +
        `An alliance is a temporary Army piece that rolls dice equal to its strength, either for a Deploy attack or to defend in Events in India, but it can be used only once and its strength cannot be split.`,
      why:
        `Extra dice make a hard Deploy possible, which can win loot, trophies and a new Company-controlled region. An alliance helps only on the turn it is bought, and the money spent is no longer available for the President's trade dice (rulebook p22).`,
      tip: `The Army has ${dice(readyDice(s, d.pres))} ready now. Buy an alliance only if you will use it this turn; otherwise choose "done".`,
      next: `Then the Commander may Deploy as many times as they can afford.`,
    }
  },
  focus: (_s, p) => {
    const d = data<{ pres: Presidency; options: string[] }>(p)
    return [...d.options.map((id) => `armies.${d.pres}.alliances.${id}`), `offices.${presOffice(d.pres)}.treasury`]
  },
}

const presAllianceConsent: GuideEntry = {
  kinds: ['pres_alliance_consent'],
  text(s, p) {
    const d = data<{ pres: Presidency; id: string; commander: PlayerId }>(p)
    const a = ALLIANCE_BY_ID[d.id]
    const t = treasuryOf(s, presOffice(d.pres))
    return {
      who: who(s, `The President of ${cap(d.pres)}`, p.player),
      what: `${Nm(s, d.commander)}, Commander of the Army of ${cap(d.pres)}, asks the President to fund ${a?.name ?? cap(d.id)} (${dice(a?.strength ?? 0)} of strength) for ${gbp(a?.cost ?? 0)} from the President's treasury, which now holds ${gbp(t)}.`,
      why:
        `It is the President's money. Approving gives the Army extra dice this turn for a Deploy attack or for defence; refusing keeps the money for trade dice and blocks this alliance for the rest of the turn (rulebook p22).`,
      tip: t - (a?.cost ?? 0) < 1 ? `Paying would leave nothing for Trade dice this turn.` : t - (a?.cost ?? 0) < 3 ? `Paying would leave only ${gbp(t - (a?.cost ?? 0))} for Trade dice.` : `Paying would still leave ${gbp(t - (a?.cost ?? 0))} for Trade dice.`,
      next: `If approved, the Commander may buy more alliances or move on to Deploy; if refused, the Commander moves on.`,
    }
  },
  focus: (_s, p) => {
    const d = data<{ pres: Presidency; id: string }>(p)
    return [`armies.${d.pres}.alliances.${d.id}`, `offices.${presOffice(d.pres)}.treasury`]
  },
}

const presDeploy: GuideEntry = {
  kinds: ['pres_deploy'],
  text(s, p) {
    const d = data<{ pres: Presidency; targets: RegionId[] }>(p)
    const P = cap(d.pres)
    const ready = readyDice(s, d.pres)
    const row = (r: RegionId) =>
      s.regions[r].controlled
        ? `${regionName(r)} (Company-controlled: restores order, no loot, strength 0)`
        : `${regionName(r)} (strength ${deployStrength(s, r)}, loot about ${gbp(lootEstimate(s, r))})`
    return {
      who: who(s, `The Commander of the Army of ${P}`, p.player),
      what:
        `The Commander may Deploy the Army to attack a region. Targets: ${d.targets.map(row).join('; ')}. The Army has ${dice(ready)} ready; ` +
        `each exhausted piece gives one die (an alliance gives its strength) and the target's strength is subtracted. Stopping ends the Commander's turn.`,
      why:
        `On a success the loot is shared among the Commander and the officers who took part, the Commander wins one trophy (+1 power) per tower level, the tower is torn down, all orders open and unrest goes. ` +
        `A region that was not yet Company-controlled becomes part of the Company and gets a Governor. Attacks cost officers (a 6 on their loss die) and risk catastrophe (rulebook p22-23).`,
      tip:
        (Object.values(s.regions).some((r) => r.controlled && r.presidency === d.pres) ? '' : `Until the Company controls a region for ${P}, only its home region can be attacked; taking it opens the neighbouring regions. `) +
        `Only regions the Army can actually beat (net dice of at least 1) are listed. Compare strength with your ${dice(ready)}: the closer they are, the worse the odds.`,
      next: `Next the Commander chooses which pieces to exhaust against the target, then the check is rolled.`,
    }
  },
  focus: (_s, p) => {
    const d = data<{ pres: Presidency; targets: RegionId[] }>(p)
    return [`armies.${d.pres}.readyRect`, ...d.targets.map((r) => `map.label.${r}`)]
  },
}

const presDeployPieces: GuideEntry = {
  kinds: ['pres_deploy_pieces'],
  text(s, p) {
    const d = data<{ pres: Presidency; target: RegionId }>(p)
    const army = s.armies[d.pres]
    const ready = army.pieces.filter((pc) => !pc.exhausted)
    const officers = ready.filter((pc) => pc.kind === 'officer').length
    const regiments = ready.filter((pc) => pc.kind === 'regiment').length
    const allies = ready.filter((pc) => pc.kind === 'alliance').map((pc) => (pc as { id: string }).id)
    const st = deployStrength(s, d.target)
    const total = readyDice(s, d.pres)
    const net = total - st
    return {
      who: who(s, `The Commander of the Army of ${cap(d.pres)}`, p.player),
      what:
        `The target is ${regionName(d.target)}, with strength ${st}${s.regions[d.target].controlled ? ' (it is Company-controlled, so it never resists)' : ''}. Ready pieces: ${count(officers, 'officer')}, ${count(regiments, 'regiment')}${allies.length ? `, ${list(allies.map((a) => `${ALLIANCE_BY_ID[a]?.name ?? a} (${dice(ALLIANCE_BY_ID[a]?.strength ?? 1)})`))}` : ''}. ` +
        `Choose which to exhaust: each gives one die (an alliance gives its strength), and the target's strength is subtracted from the total before rolling. ${CHECK_RULE}.`,
      why:
        `Every officer used then rolls a loss die and a 6 sends that officer home for good. Regiments and alliances are never lost, but their share of the loot goes to the bank instead of to a family. ` +
        `A catastrophe returns half the Commander's trophies and removes the Commander. Exhausted pieces cannot defend India in Events in India (rulebook p22-23, p33).`,
      tip: net >= 1 ? `With everything ready the roll would be ${oddsLine(net)}. Using regiments and alliances first is safer for officers, but each officer used shares in the loot.` : `The ready pieces barely beat the strength, so the odds are poor; "back" returns to the target list.`,
      next: `The dice are rolled, losses are checked, and on success the loot is paid out. The Commander can then Deploy again if able.`,
    }
  },
  focus: (_s, p) => {
    const d = data<{ pres: Presidency; target: RegionId }>(p)
    return [`armies.${d.pres}.readyRect`, `map.label.${d.target}`]
  },
}

// ───────────────────────────── Presidencies: Governors ─────────────────────────────
const govState = (s: GameState): { prev: boolean | null; taxes: number } => {
  const g = (s.ctx.sub as { gov?: { prev?: boolean | null; taxes?: number } } | undefined)?.gov
  return { prev: g?.prev ?? null, taxes: g?.taxes ?? 0 }
}

const presAdmin: GuideEntry = {
  kinds: ['pres_admin'],
  text(s, p) {
    const d = data<{ pres: Presidency; region: RegionId; pool: number }>(p)
    const { prev } = govState(s)
    const zam = hasLaw(s, 'law_zamindar_taxes')
    const unrest = s.regions[d.region].unrest
    return {
      who: who(s, `The Governor of ${regionName(d.region)}`, p.player),
      what:
        `The Governor may Administer ${regionName(d.region)} (which belongs to the ${cap(d.pres)} Presidency) with ${dice(d.pool)} left in their pool. ${CHECK_RULE}. ` +
        `After every roll the pool shrinks by one die, and the Governor may stop at any time.`,
      why:
        `A success pays the Governor personally £${prev === false ? 2 : 1}${prev === false ? ' (the previous roll failed, so a success pays double)' : ''} and lets them build a Company ship, commission a regiment or tax £2. ` +
        `A failure puts ${zam ? 2 : 1} unrest in the region (now ${unrest}), and unrest brings rebellions in Events in India; a catastrophe also removes the Governor (rulebook p24).`,
      tip: `${oddsLine(d.pool)}. The pool only shrinks, so later rolls get riskier.`,
      next: `After a success the Governor picks a reward and rolls again if dice remain; when they stop, the Presidency moves on to its next position.`,
    }
  },
  focus: (_s, p) => [`map.label.${data<{ region: RegionId }>(p).region}`],
}

const presAdminChoose: GuideEntry = {
  kinds: ['pres_admin_choose'],
  text(s, p) {
    const d = data<{ pres: Presidency; region: RegionId; choices: string[] }>(p)
    const rg = s.regions[d.region]
    const { taxes } = govState(s)
    const parts: Record<string, string> = {
      ship: rg.buildingShip
        ? `finish the Company ship begun in ${regionName(d.region)}, which then sails to the ${zoneName(PRESIDENCY_ZONE[d.pres])}`
        : `lay down a Company ship in ${regionName(d.region)} (a second success later finishes it and sends it to the ${zoneName(PRESIDENCY_ZONE[d.pres])}; until then it does nothing)`,
      regiment: `commission a regiment into the Army of ${cap(d.pres)}`,
      tax_balance: `tax £2 into the Company Balance`,
      tax_treasury: `tax £2 into the ${cap(d.pres)} President's treasury (now ${gbp(treasuryOf(s, presOffice(d.pres)))})`,
    }
    return {
      who: who(s, `The Governor of ${regionName(d.region)}`, p.player),
      what: `The Administer check succeeded and paid the Governor. Now choose a reward: ${listOr(d.choices.map((c) => parts[c] ?? cap(c)))}.`,
      why:
        `Ships let a President fill more orders, regiments add strength and cost £1 each at Revenue, and tax is quick cash. ` +
        `${taxes > 0 ? `This Governor has already taxed this turn, so another tax also adds an unrest to ${regionName(d.region)}, and unrest causes rebellions. ` : 'Taxing a second time this turn would add an unrest to the region. '}(rulebook p24)`,
      tip: `Tax into the President's treasury if they are short of trade dice; tax into the Balance if the Company's Revenue looks tight.`,
      next: `If dice remain in the pool, the Governor may Administer again; otherwise the Presidency moves on.`,
    }
  },
  focus: (_s, p) => {
    const d = data<{ pres: Presidency; region: RegionId }>(p)
    return [`map.label.${d.region}`, `armies.${d.pres}.rect`, 'seaZones']
  },
}

export const ENTRIES: GuideEntry[] = polished([
  chairmanAction, chairmanConsent,
  directorAction, directorEnvoy, directorTransfer, ggAction, ggChoice,
  shippingAction,
  militaryTransfer, militaryAssign, militaryCommander,
  chinaAction,
  presNext, tradeRegions, tradeSpend, tradePlace, tradeTie,
  presAlliance, presAllianceConsent, presDeploy, presDeployPieces,
  presAdmin, presAdminChoose,
])
