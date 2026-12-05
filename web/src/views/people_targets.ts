// Board targets of the "people" decisions (family actions, hiring, London, Parliament people picks, Presidency Army / Governor picks,
// Military Affairs, blackmail targets): pure functions from (state, pending, options) to the anchors of the printed board that answer the
// question. A view never builds actions: every anchor maps to the index of an ENGINE option. Tested in test/table_decisions_people.test.tsx.
//
// Anchor conventions (boardLayout.allAnchors()):
//   offices: `offices.<id>.holder` (the holder's family piece) / `.card` (the office card box) / `.treasury.spot` / `.writers.slots.<k>`
//   army:    `armies.<pres>.commander`, pieces by `armyPlacement` (layers/armies_slots.ts: the same slot the ArmiesLayer draws the piece on)
//   court:   `court.stock.<i>.center`, `court.slots.<k>` (k = index in state.court), `court.chairman`, `londonSeason.cards.<i>`
//   prizes:  `prizes.<i>.rect`            tracks: `tracks.powerTree.<pos>`, `tracks.balance.<n>`, `tracks.votes.<n>`
import { ALLIANCE_BY_ID, PRESIDENCY_ZONE } from '../../../engine/src/data/index.js'
import type { Action, GameState, OfficeId, Pending, PlayerId, Presidency } from '../../../engine/src/types.js'
import * as L from '../boardLayout.js'
import { armyPlacement } from '../components/table/layers/armies_slots.js'
import { seaPlan } from '../components/table/layers/map_logic.js'
import { prizePlacement } from '../components/table/layers/prizes_slots.js'
import { officeName, playerName, regionName } from '../lib/format.js'
import type { BoardTargets } from '../ui.js'
import type { TableSpec } from './table_targets.js'

// ───────────────────────────── plan builder ─────────────────────────────
export interface Plan { anchors: Record<string, number>; labels: Record<string, string>; focus: string[] }
export const newPlan = (): Plan => ({ anchors: {}, labels: {}, focus: [] })
/** Add a hotspot for option `idx` (first writer of an anchor wins; an anchor that does not exist on the board is ignored). */
export function add(plan: Plan, anchor: string | null | undefined, idx: number, label?: string): boolean {
  if (!anchor || idx < 0 || anchor in plan.anchors || !ANCHORS.has(anchor)) return false
  plan.anchors[anchor] = idx
  if (label) plan.labels[anchor] = label
  return true
}
export function toTargets(plan: Plan, extra: Partial<BoardTargets> = {}): BoardTargets | null {
  const has = Object.keys(plan.anchors).length > 0
  if (!has && !plan.focus.length && !Object.keys(extra).length) return null
  return {
    ...(has ? { anchors: plan.anchors, anchorLabels: plan.labels } : {}),
    focus: plan.focus.length ? plan.focus : has ? Object.keys(plan.anchors) : undefined,
    ...extra,
  }
}
/** A plan plus LOCAL picks (clicks that only change the view's own selection; the engine is untouched until the view finds the matching option) as a TableSpec for useTableTargets. */
export function specOf(plan: Plan, local: Record<string, { label?: string; onPick: () => void }> = {}, extra: Partial<TableSpec> = {}): TableSpec | null {
  const anchors: Record<string, number> = { ...plan.anchors }
  const labels: Record<string, string> = { ...plan.labels }
  const handlers: Record<string, () => void> = {}
  for (const [name, l] of Object.entries(local)) {
    anchors[name] = -1
    if (l.label) labels[name] = l.label
    handlers[name] = l.onPick
  }
  if (!Object.keys(anchors).length && !extra.ghost) return null
  const focus = extra.focus ?? (plan.focus.length ? plan.focus : Object.keys(anchors))
  return { anchors, labels, local: handlers, ...extra, focus }
}
let ANCHOR_SET: Set<string> | null = null
const ANCHORS = { has: (n: string): boolean => { if (!ANCHOR_SET) ANCHOR_SET = new Set(L.allAnchors().map((a) => a.name)); return ANCHOR_SET.has(n) } }

// ───────────────────────────── anchors of things ─────────────────────────────
const BOXED: readonly string[] = ['chairman', 'director_of_trade', 'manager_of_shipping', 'military_affairs', 'president_bombay', 'president_madras', 'president_bengal']
/** Where an office's holder stands on the board. Governors stand under their region's dome; the Governor General takes the Director of Trade's place. */
export function officeHolderAnchor(id: string): string | null {
  if (BOXED.includes(id)) return `offices.${id}.holder`
  if (id === 'governor_general') return 'offices.director_of_trade.holder'
  if (id === 'superintendent_china') return 'china.holder'
  if (id.startsWith('governor_')) return `map.governor.${id.slice(9)}`
  return null
}
/** The anchors the camera frames for an office (prefixes are fine). */
export function officeFocus(id: string): string | null {
  if (BOXED.includes(id)) return `offices.${id}`
  if (id === 'governor_general') return 'offices.director_of_trade'
  if (id === 'superintendent_china') return 'china'
  if (id.startsWith('governor_')) return `map.governor.${id.slice(9)}`
  return null
}
/** The writer box slot of the n-th writer of `owner` in a Presidency (slots are filled in the order of state.writers). */
export function writerAnchor(s: GameState, pres: string, owner: PlayerId, nth = 0): string | null {
  const box = s.writers[pres as Presidency]
  if (!box) return null
  let seen = 0
  for (let k = 0; k < box.length; k++) {
    if (box[k] !== owner) continue
    if (seen++ === nth) return k < 15 ? `offices.president_${pres}.writers.slots.${k}` : `offices.president_${pres}.writers.rect`
  }
  return null
}
export function oitAnchor(s: GameState, owner: PlayerId, nth = 0): string | null {
  let seen = 0
  for (let k = 0; k < s.officersInTraining.length; k++) {
    if (s.officersInTraining[k] !== owner) continue
    if (seen++ === nth) return k < 8 ? `offices.military_affairs.officersInTraining.slots.${k}` : 'offices.military_affairs.officersInTraining.rect'
  }
  return null
}
/** The slot an officer of `owner` stands on in an Army (the ArmiesLayer's own placement); `prefer` picks exhausted / ready first. */
export function officerAnchor(s: GameState, pres: string, owner: PlayerId, nth = 0, prefer?: boolean): string | null {
  if (!s.armies[pres as Presidency]) return null
  const items = armyPlacement(s, pres as Presidency).items.filter((it) => it.kind === 'officer' && it.owner === owner)
  const sorted = prefer === undefined ? items : [...items.filter((it) => it.exhausted === prefer), ...items.filter((it) => it.exhausted !== prefer)]
  return sorted[nth]?.anchor ?? null
}
export function regimentAnchor(s: GameState, pres: string, prefer?: boolean): string | null {
  if (!s.armies[pres as Presidency]) return null
  const items = armyPlacement(s, pres as Presidency).items.filter((it) => it.kind === 'regiment')
  const sorted = prefer === undefined ? items : [...items.filter((it) => it.exhausted === prefer), ...items.filter((it) => it.exhausted !== prefer)]
  return sorted[0]?.anchor ?? null
}
/** Every Court anchor on which `owner`'s Company shares stand (the Chairman's slot included). */
export function shareAnchors(s: GameState, owner: PlayerId): string[] {
  const out: string[] = []
  const room = s.court.length > L.court.slots.length ? L.court.slots.length - 1 : s.court.length
  for (let k = 0; k < room; k++) if (s.court[k] === owner) out.push(`court.slots.${k}`)
  if (s.chairmanShare && s.chairman === owner) out.push('court.chairman')
  return out
}
export const stockAnchor = (i: number): string => `court.stock.${i}.center`
export const prizeAnchor = (i: number): string => `prizes.${i}.rect`
export const londonCardAnchor = (i: number): string => `londonSeason.cards.${i}`
export const powerAnchor = (pos: number): string => `tracks.powerTree.${pos}`
export const armyBoxAnchor = (pres: string): string => `armies.${pres}.rect`
export const commanderAnchor = (pres: string): string => `armies.${pres}.commander`
export const treasuryAnchor = (pres: string): string => `offices.president_${pres}.treasury.spot`
export const writersBoxAnchor = (pres: string): string => `offices.president_${pres}.writers.rect`
export const trackVotesAnchor = (support: number): string => `tracks.votes.${Math.max(-10, Math.min(10, support))}`


/** Where one family / Company ship stands on its sea tray: `ship:<name>` (a family ship by name) or `company:<zone>` (a Company ship of that zone). */
export function shipAnchor(s: GameState, item: string): string | null {
  const [kind, id] = [item.slice(0, item.indexOf(':')), item.slice(item.indexOf(':') + 1)]
  const zone = kind === 'ship' ? s.ships[id]?.location : id
  if (zone !== 'W' && zone !== 'S' && zone !== 'E') return null
  const plan = seaPlan(s, zone)
  const k = plan.slots.findIndex((x) => (kind === 'ship' ? x.tok.key === `p:${id}` : x.tok.kind === 'company'))
  return k >= 0 ? `seaZones.${zone}.ships.${k}` : `seaZones.${zone}.tray`
}
/** The board anchor of each item a player may have to hand back (tax / window tax): Company shares in the Court, the Chairman's share, family members on prizes. Enterprises lie on the family mats, which are not on the printed board. */
export function returnAnchors(s: GameState, owner: PlayerId, items: { item: string; key: number }[]): Record<number, string> {
  const out: Record<number, string> = {}
  const shares = shareAnchors(s, owner).filter((a) => a !== 'court.chairman')
  const pieces = prizePlacement(s).pieces.filter((x) => x.owner === owner)
  let nShare = 0
  const nPrize = new Map<number, number>()
  for (const it of items) {
    if (it.item === 'share:court') { const a = shares[nShare++]; if (a) out[it.key] = a }
    else if (it.item === 'share:chairman') out[it.key] = 'court.chairman'
    else if (it.item.startsWith('prize:')) {
      const pr = Number(it.item.slice(6))
      const n = nPrize.get(pr) ?? 0
      nPrize.set(pr, n + 1)
      const a = pieces.filter((x) => x.prize === pr)[n]
      if (a) out[it.key] = a.anchor
    }
  }
  return out
}

const idxWhere = (options: Action[], f: (a: Action) => boolean): number => options.findIndex(f)

// ───────────────────────────── hiring ─────────────────────────────
interface Cand { kind: string; office?: string; presidency?: string; owner: PlayerId; exhausted?: boolean }
function hiringPick(s: GameState, pending: Pending, options: Action[]): Plan {
  const plan = newPlan()
  const cands = ((pending.data as { candidates?: Cand[] }).candidates ?? [])
  const nth = new Map<string, number>()
  const count = (key: string) => { const n = nth.get(key) ?? 0; nth.set(key, n + 1); return n }
  for (const c of cands) {
    const i = idxWhere(options, (o) => o.type === 'hiring_pick' && JSON.stringify(o.candidate) === JSON.stringify(c))
    if (i < 0) continue
    const who = playerName(s, c.owner)
    switch (c.kind) {
      case 'office': add(plan, officeHolderAnchor(c.office!), i, who); break
      case 'writer': add(plan, writerAnchor(s, c.presidency!, c.owner, count(`w${c.presidency}${c.owner}`)), i, `${who}: writer`); break
      case 'officer': add(plan, officerAnchor(s, c.presidency!, c.owner, count(`o${c.presidency}${c.owner}`), c.exhausted), i, `${who}: officer`); break
      case 'oit': add(plan, oitAnchor(s, c.owner, count(`t${c.owner}`)), i, `${who}: officer in training`); break
      case 'commander': add(plan, commanderAnchor(c.presidency!), i, `${who}: Commander`); break
    }
  }
  const office = (pending.data as { office?: string }).office
  if (office && officeFocus(office)) plan.focus.push(officeFocus(office)!)
  // the candidates stand elsewhere than the vacant office (a President being promoted stands in his own box): frame them too, or their rings are off screen
  if (plan.focus.length) plan.focus.push(...Object.keys(plan.anchors))
  return plan
}
/** Chairman election / fallback: a candidate is chosen by clicking one of the Company shares (family pieces) in the Court. */
function chairmanVote(s: GameState, pending: Pending, options: Action[], verb: string): Plan {
  const plan = newPlan()
  const cands = ((pending.data as { candidates?: PlayerId[] }).candidates ?? [])
  for (const c of cands) {
    const i = idxWhere(options, (o) => (o.type === 'hiring_vote' || o.type === 'hiring_fallback') && o.candidate === c)
    if (i < 0) continue
    shareAnchors(s, c).forEach((a, k) => add(plan, a, i, k === 0 ? (verb === 'Support' ? playerName(s, c) : `${verb} ${playerName(s, c)}`) : undefined))
  }
  plan.focus.push('court.slots', 'court.chairman')
  return plan
}

// ───────────────────────────── London ─────────────────────────────
function londonPrestige(_s: GameState, pending: Pending, options: Action[]): Plan {
  const plan = newPlan()
  const display = ((pending.data as { display?: string[] }).display ?? [])
  display.slice(0, L.londonSeason.cards.length).forEach((_, i) => {
    add(plan, londonCardAnchor(i), idxWhere(options, (o) => o.type === 'take_prestige' && o.index === i), 'Take')
  })
  plan.focus.push('londonSeason')
  return plan
}

// ───────────────────────────── Parliament ─────────────────────────────
function impeachPick(s: GameState, _p: Pending, options: Action[]): Plan {
  const plan = newPlan()
  options.forEach((o, i) => { if (o.type === 'parl_impeach_pick') add(plan, officeHolderAnchor(String(o.office)), i, officeName(String(o.office))) })
  void s
  return plan
}
function boc(s: GameState, pending: Pending, options: Action[]): Plan {
  const plan = newPlan()
  const office = String((pending.data as { office?: string }).office ?? '')
  add(plan, officeHolderAnchor(office), idxWhere(options, (o) => o.type === 'parl_boc' && o.remove === true), 'Remove')
  if (officeFocus(office)) plan.focus.push(officeFocus(office)!)
  void s
  return plan
}
function warArmy(s: GameState, _p: Pending, options: Action[]): Plan {
  const plan = newPlan()
  options.forEach((o, i) => {
    if (o.type !== 'parl_war_army') return
    const [kind, army, owner] = String(o.item).split(':')
    if (kind === 'regiment') add(plan, regimentAnchor(s, army!, true), i, `${regionName(army!)} regiment`)
    else add(plan, officerAnchor(s, army!, Number(owner), 0, true), i, `${playerName(s, Number(owner))}: officer`)
  })
  return plan
}
function moDemote(_s: GameState, _p: Pending, options: Action[]): Plan {
  const plan = newPlan()
  options.forEach((o, i) => { if (o.type === 'parl_mo_demote' && o.army) add(plan, commanderAnchor(String(o.army)), i, 'Demote') })
  return plan
}
function moAppoint(s: GameState, pending: Pending, options: Action[]): Plan {
  const plan = newPlan()
  const army = String((pending.data as { army?: string }).army ?? '')
  options.forEach((o, i) => {
    if (o.type !== 'parl_mo_appoint') return
    add(plan, officerAnchor(s, army, Number(o.who)) ?? commanderAnchor(army), i, `${playerName(s, Number(o.who))}: Commander`)
  })
  plan.focus.push(`armies.${army}`)
  return plan
}

// ───────────────────────────── Presidencies ─────────────────────────────
function presAlliance(s: GameState, pending: Pending, options: Action[]): Plan {
  const plan = newPlan()
  const pres = String((pending.data as { pres?: string }).pres ?? '')
  options.forEach((o, i) => { if (o.type === 'alliance_buy') add(plan, `armies.${pres}.alliances.${String(o.id)}`, i, `Buy ${ALLIANCE_BY_ID[String(o.id)]?.name ?? ''} £${ALLIANCE_BY_ID[String(o.id)]?.cost ?? ''}`.trim()) })
  plan.focus.push(`armies.${pres}`)
  void s
  return plan
}
function presNext(s: GameState, pending: Pending, options: Action[]): Plan {
  const plan = newPlan()
  const pres = String((pending.data as { pres?: string }).pres ?? '')
  options.forEach((o, i) => {
    if (o.type !== 'pres_pick') return
    const pos = String(o.position)
    if (pos === 'commander') add(plan, commanderAnchor(pres), i, 'Commander acts')
    else if (pos === 'trade') add(plan, treasuryAnchor(pres), i, 'Trade')
    else if (pos.startsWith('gov_')) add(plan, `map.governor.${pos.slice(4)}`, i, `Governor of ${regionName(pos.slice(4))}`)
  })
  plan.focus.push(`armies.${pres}`, treasuryAnchor(pres))
  void s
  return plan
}
function presAdminChoose(s: GameState, pending: Pending, options: Action[]): Plan {
  const plan = newPlan()
  const pres = String((pending.data as { pres?: Presidency }).pres ?? '') as Presidency
  const bal = Math.min(40, s.company.balance + 2)
  options.forEach((o, i) => {
    if (o.type !== 'admin_choice') return
    switch (String(o.choice)) {
      case 'ship': add(plan, `seaZones.${PRESIDENCY_ZONE[pres]}.tray`, i, 'Company ship'); break
      case 'regiment': add(plan, `armies.${pres}.readyRect`, i, 'Regiment'); break
      case 'tax_balance': add(plan, `tracks.balance.${bal}`, i, '£2 to the Company'); break
      case 'tax_treasury': add(plan, treasuryAnchor(pres), i, '£2 to the treasury'); break
    }
  })
  return plan
}

// ───────────────────────────── Military Affairs / blackmail ─────────────────────────────
function militaryAssign(_s: GameState, _p: Pending, options: Action[]): Plan {
  const plan = newPlan()
  options.forEach((o, i) => { if (o.type === 'assign') add(plan, armyBoxAnchor(String(o.army)), i, `Army of ${regionName(String(o.army))}`) })
  plan.focus.push('offices.military_affairs', 'armies')
  return plan
}
function militaryCommander(s: GameState, pending: Pending, options: Action[]): Plan {
  const plan = newPlan()
  const army = String((pending.data as { army?: string }).army ?? '')
  options.forEach((o, i) => {
    if (o.type === 'appoint') add(plan, officerAnchor(s, army, Number(o.who)) ?? commanderAnchor(army), i, `${playerName(s, Number(o.who))}: Commander`)
  })
  plan.focus.push(`armies.${army}`)
  return plan
}
function scandalTake(s: GameState, _p: Pending, options: Action[]): Plan {
  const plan = newPlan()
  options.forEach((o, i) => {
    if (o.type === 'play_scandal') add(plan, officeHolderAnchor(String(o.office)), i, officeName(String(o.office)))
  })
  void s
  return plan
}

function warShip(s: GameState, _p: Pending, options: Action[]): Plan {
  const plan = newPlan()
  options.forEach((o, i) => {
    if (o.type !== 'parl_war_ship') return
    const item = String(o.item)
    add(plan, shipAnchor(s, item), i, item.startsWith('company:') ? 'Company ship' : item.slice(5))
  })
  return plan
}
/** Trade regions: the sets are nested (home, home + the next region, ...): the ring on a region trades as far out as that region. */
function tradeRegions(s: GameState, pending: Pending, options: Action[]): Plan {
  const plan = newPlan()
  const pres = String((pending.data as { pres?: string }).pres ?? '')
  const sets = options.flatMap((o, i) => (o.type === 'trade_regions' ? [{ i, d: o.regions as string[] }] : [])).sort((a, b) => a.d.length - b.d.length)
  sets.forEach(({ i, d }, n) => {
    for (const r of d) {
      if (`map.domes.${r}` in plan.anchors) continue
      add(plan, `map.domes.${r}`, i, n === 0 ? `Trade in ${regionName(r)} only` : `Trade out to ${regionName(r)}`)
    }
  })
  plan.focus.push(...Object.keys(plan.anchors))
  void s
  void pres
  return plan
}
/** A yes / no about a region's Governor: the camera shows the Governor's dome. */
function adminFocus(_s: GameState, pending: Pending): Plan {
  const plan = newPlan()
  const d = pending.data as { region?: string }
  if (d.region) plan.focus.push(`map.domes.${d.region}`, `map.governor.${d.region}`)
  return plan
}

/** Consent windows: no placement, but the camera shows what the question is about. */
function consentFocus(_s: GameState, pending: Pending): Plan {
  const plan = newPlan()
  const d = pending.data as { office?: string; pres?: string; army?: string }
  if (d.office && officeFocus(d.office)) plan.focus.push(officeFocus(d.office)!)
  if (d.pres) plan.focus.push(`armies.${d.pres}`)
  return plan
}

type Builder = (s: GameState, p: Pending, o: Action[]) => Plan
/** Decision kinds whose targets need no local state (the view just mounts `<PeopleTargets/>`). */
export const STATIC_PLANS: Record<string, Builder> = {
  hiring_pick: hiringPick,
  hiring_vote: (s, p, o) => chairmanVote(s, p, o, 'Support'),
  hiring_fallback: (s, p, o) => chairmanVote(s, p, o, 'Make Chairman'),
  hiring_consent: consentFocus,
  london_prestige: londonPrestige,
  parl_boc: boc,
  parl_war_army: warArmy,
  parl_mo_demote: moDemote,
  parl_mo_appoint: moAppoint,
  parl_mo_consent: (s, p) => {
    const plan = consentFocus(s, { ...p, data: { army: (s.ext as { parliament?: { mo?: { army?: string } } }).parliament?.mo?.army } })
    if (!plan.focus.length) plan.focus.push('offices.military_affairs')
    return plan
  },
  pres_alliance: presAlliance,
  pres_alliance_consent: consentFocus,
  pres_next: presNext,
  pres_admin_choose: presAdminChoose,
  pres_admin: adminFocus,
  pres_trade_regions: tradeRegions,
  parl_war_ship: warShip,
  ops_military_assign: militaryAssign,
  ops_military_commander: militaryCommander,
  cards_scandal_take: scandalTake,
}
/** Targets for the hotspot layer of a static kind (null when the kind has none or nothing applies). */
export function staticTargets(s: GameState, pending: Pending, options: Action[]): BoardTargets | null {
  const b = STATIC_PLANS[pending.kind]
  return b ? toTargets(b(s, pending, options)) : null
}

// builders the views with local state call themselves
export const plans = { impeachPick, scandalTake, hiringPick, warArmy }
export { PRESIDENCY_ZONE }
