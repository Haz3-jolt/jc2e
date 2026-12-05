// crown_late: Crown Handbook pages 14-16 -- Revenue, Events in India, Parliament Meets (voting plan, Climate Shift, law drawing, policy marker priority),
// Royal Privilege, Upkeep and Refresh, plus the favors of those pages. The Final Scoring differences live in late_hooks.ts (called by phases/final.ts).
//
// Conventions: every number comes from the verified handbook tables (src/data/crown.ts); every tie is broken by the AI card; "most" = comparatively
// more or equal with a minimum of 1 (`most()` of choose.ts); "the Crown may ..." means it will not, "the Crown's consent" means it refuses.
import { DIAL, LAWS, OFFICE_DEFS, ZONE_PRESIDENCY } from '../data/index.js'
import { byClimate, climateName, crownTable, VOTING_PLAN } from '../data/crown.js'
import { totalShares } from '../mech/basic.js'
import { enterprisesOf } from '../mech/scoring.js'
import { fundingProblem } from '../phases/firms_core.js'
import { firmOf, sharesIn } from '../phases/firms_core.js'
import { allowedSides, crownBonusLeft, eligibleCards } from '../phases/parliament_vote.js'
import { inEffect, targetItems, totalWindows, voteCtx } from '../phases/parliament_util.js'
import type { Action, GameState, OfficeId, PlayerId, Presidency } from '../types.js'
import { PRESIDENCIES } from '../types.js'
import { crownDirection, pickInSplay, presidencyPriority, shadedSlot } from './cards.js'
import { most } from './choose.js'
import { registerFavors, setMod, type FavorCtx } from './favors.js'
import { freeChoice, optionOfType, registerCrownPolicies, registerCrownPolicy, registerCrownPrePolicy, type CrownAsk, type CrownCtx } from './registry.js'
import { crownSeat, humanSeats } from './state.js'
import { royalPrivilege } from './late_hooks.js'

export { treasuryVotes, royalPrivilege, crownFirmDividendReward, soloFailureAdjust, soloPowerAward } from './late_hooks.js'

const opt = (c: CrownCtx, type: string, pred: (a: Action) => boolean = () => true): Action | undefined => c.options.find((a) => a.type === type && pred(a))

// ───────────────────────────── Revenue: Crown is Chairman (p14) ─────────────────────────────
/** £ the Crown tries to leave in the Company Balance, by climate (bull 0, stag 2, lion 4, bear 6, peacock 8). */
export const dividendLeave = (s: GameState): number => byClimate<number>('chairman_dividend_leave_amount', s.crown!.climate, 'leave_pounds')
/** Dividends the Crown pays before favors: one at least, then as many more as keep £X in the Company Balance (never more than affordable). */
export function crownDividendCount(s: GameState): { n: number; max: number } {
  const cost = totalShares(s)
  const max = s.chairman === null || cost <= 0 ? 0 : Math.floor(s.company.balance / cost)
  if (max < 1) return { n: 0, max }
  const n = Math.max(1, Math.floor((s.company.balance - dividendLeave(s)) / cost))
  return { n: Math.min(max, n), max }
}
const clamp = (n: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, n))

registerCrownPolicy('econ_dividends', (c) => {
  const { n, max } = crownDividendCount(c.s)
  const delta = Number(c.mods.delta ?? 0)
  const count = clamp(n + delta, 0, max)
  return opt(c, 'pay_dividends', (a) => a.count === count) ?? { type: 'pay_dividends', player: c.seat, count }
})
/** Royal Protection: "If there are emergency loans, the Crown always will discard Royal Protection if available." */
registerCrownPolicy('econ_royal_protection', (c) => opt(c, 'discard_royal_protection'))

/** Cubes of a Chairman-dividend favor in the current climate (printed negative: the player pays). */
const dividendFavorCubes = (c: FavorCtx, row: 'pay_one_less_dividend' | 'pay_one_more_dividend'): number => {
  const r = (crownTable('chairman_dividend_favors').rows as { id: string; cube_cost_by_climate: Record<string, number> }[]).find((x) => x.id === row)!
  return r.cube_cost_by_climate[climateName(c.g.s.crown!.climate)]!
}

registerFavors([
  {
    id: 'rev_pay_one_less', text: 'The Crown (Chairman) pays out 1 less dividend', cost: -2, windows: ['econ_dividends'],
    cubes: (c) => dividendFavorCubes(c, 'pay_one_less_dividend'),
    available: (c) => {
      const { n } = crownDividendCount(c.g.s)
      return n + Number(c.mods.delta ?? 0) >= 1
    },
    apply: (c) => setMod(c, 'delta', Number(c.mods.delta ?? 0) - 1),
  },
  {
    id: 'rev_pay_one_more', text: 'The Crown (Chairman) pays out 1 more dividend', cost: -1, windows: ['econ_dividends'],
    cubes: (c) => dividendFavorCubes(c, 'pay_one_more_dividend'),
    available: (c) => {
      const { n, max } = crownDividendCount(c.g.s)
      return n + Number(c.mods.delta ?? 0) < max
    },
    apply: (c) => setMod(c, 'delta', Number(c.mods.delta ?? 0) + 1),
  },
])

// ───────────────────────────── Revenue: emergency investments (p14) ─────────────────────────────
/** The Crown never invests in a firm seeking emergency investment ... unless the manager paid the -4 favor (Company shares unless weak, then workshops). */
type Proposal = { type?: string; investor?: number; manager?: number; via?: string }
const proposalOf = (p: { data: Record<string, unknown> } | null | undefined): Proposal => ((p?.data.proposal ?? {}) as Proposal)
/** The funding the Crown uses for an emergency investment: Company shares (unless the Company is weak / it has none to spare), else a workshop. */
export function crownEmergencyVia(s: GameState): 'share' | 'workshop' {
  return fundingProblem(s, crownSeat(s), 'share', undefined, true) === null ? 'share' : 'workshop'
}
registerFavors([
  {
    id: 'rev_emergency_invest', text: 'The Crown makes an emergency investment in your firm (Company shares, else workshops)', cost: -4, windows: ['firms_consent'], repeatable: false,
    available(c, player) {
      const s = c.g.s
      const pr = proposalOf(c.pending)
      if (pr.type !== 'emergency_invest' || Number(pr.investor) !== crownSeat(s) || Number(pr.manager) !== player) return false
      const f = firmOf(s, player)
      if (!f) return false
      if (pr.via !== crownEmergencyVia(s)) return false
      // "players cannot use this bribe if doing so results in the Crown having more firm shares than manager"
      return sharesIn(f, crownSeat(s)) + 1 <= sharesIn(f, player)
    },
    apply: (c) => setMod(c, 'invest', true),
  },
])
registerCrownPrePolicy('firms_consent', (c) => {
  const pr = proposalOf(c.pending)
  if (pr.type !== 'emergency_invest' || Number(pr.investor) !== c.seat) return undefined
  return (c.mods.invest ? opt(c, 'consent') : opt(c, 'refuse')) ?? undefined
})

// ───────────────────────────── Events in India (p14) ─────────────────────────────
/** "If the Crown is a Commander and must defend a Crisis, you choose which pieces will be exhausted" ([2P] the Button holder): a free choice for the soloist. */
registerCrownPolicy('events_defend', (c) => freeChoice(c.options, 'The Crown must defend a Crisis: choose which Army pieces are exhausted'))

// ───────────────────────────── Parliament Meets: Voting Plan (p14, p16) ─────────────────────────────
const NAME = (n: string): string => n.toLowerCase().replace(/[^a-z0-9]/g, '')
/** Law id of every Voting Plan row (by printed law name). */
export const PLAN_LAW_ID: Record<string, string> = Object.fromEntries(Object.values(LAWS).map((l) => [NAME(l.name), l.id]))
const planLawId = (rowName: string): string => PLAN_LAW_ID[NAME(rowName)]!

const count = (s: GameState, f: (p: PlayerId) => number): [PlayerId, number][] => s.players.map((p) => [p.id, f(p.id)])
/** Does the Crown have "most" of something (ties count while it has at least one)? */
export const crownHasMost = (s: GameState, f: (p: PlayerId) => number): boolean => most(count(s, f)).includes(crownSeat(s))

export const nWorkshops = (s: GameState, p: PlayerId): number => enterprisesOf(s, p).filter((e) => e.kind === 'workshop').length
export const nLuxuries = (s: GameState, p: PlayerId): number => enterprisesOf(s, p).filter((e) => e.kind === 'luxury').length
export const nRottenBoroughs = (s: GameState, p: PlayerId): number => enterprisesOf(s, p).filter((e) => e.id.startsWith('ent_rotten_borough')).length
/** Family members on prizes ("prizes" of Inclosure Acts). */
export const nPrizes = (s: GameState, p: PlayerId): number => s.prizes.reduce((n, pr) => n + pr.filter((x) => x === p).length, 0)
export const nGovernors = (s: GameState, p: PlayerId): number =>
  (Object.keys(s.offices) as OfficeId[]).filter((o) => s.offices[o].holder === p && (OFFICE_DEFS[o].kind === 'governor' || OFFICE_DEFS[o].kind === 'governor_general')).length
export const nWritersOnOrders = (s: GameState, p: PlayerId): number => Object.values(s.orders).filter((o) => o.writer?.player === p).length
/** Entities of the proposed policy's target the player owns (workshops/shipyards/shares/luxuries... = the policy target of the current dial space). */
export const nOfPolicy = (s: GameState, p: PlayerId): number => {
  const idx = s.parliament.current?.policyIndex ?? -1
  return idx < 0 ? 0 : targetItems(s, p, DIAL[idx]!.target).length
}

type Side = 'for' | 'against'
/** Conditional rows of the plan (the same condition applies in every climate). `null` = the Crown does not vote on this law. */
const CONDITIONAL: Record<string, (s: GameState) => Side | null> = {
  law_board_of_control: (s) => (s.parliament.pm === crownSeat(s) ? 'for' : 'against'),
  law_calico_acts: (s) => (crownHasMost(s, (p) => nWorkshops(s, p)) ? 'for' : 'against'),
  law_governor_general: (s) => (s.offices.director_of_trade.holder === crownSeat(s) ? 'for' : 'against'),
  law_inclosure_acts: (s) => (crownHasMost(s, (p) => nPrizes(s, p)) ? 'for' : 'against'),
  law_masses_demand_franchise: (s) => (crownHasMost(s, (p) => nRottenBoroughs(s, p)) ? 'against' : 'for'),
  law_military_oversight: (s) => (s.parliament.pm === crownSeat(s) ? 'for' : 'against'),
  law_old_ideas_made_new: () => null, // merged cell: only "if the Crown is PM choose the law randomly"; the vote is on the revived law
  law_public_demands_impeachment: (s) => (s.parliament.pm === crownSeat(s) ? 'for' : 'against'),
  law_relief_demanded_for_indian_famine: (s) => (crownHasMost(s, (p) => nOfPolicy(s, p)) ? 'against' : 'for'),
  law_royal_protection: (s) => (crownHasMost(s, (p) => nLuxuries(s, p)) ? 'for' : 'against'),
  law_tenure_limits: (s) => (s.chairman === crownSeat(s) ? 'against' : 'for'),
  law_war_against_france: (s) => (s.parliament.pm === crownSeat(s) ? 'for' : 'against'),
  law_writer_privileges: (s) => (crownHasMost(s, (p) => nWritersOnOrders(s, p)) ? 'for' : 'against'),
  law_zamindar_taxes: (s) => (crownHasMost(s, (p) => nGovernors(s, p)) ? 'for' : 'against'),
}
export const CONDITIONAL_LAWS = Object.keys(CONDITIONAL)

/** The Crown's Voting Plan: how the Crown votes on law `lawId` in the current climate / state (null = no vote, e.g. Old Ideas Made New!). */
export function crownVotePlan(s: GameState, lawId: string): Side | null {
  const row = VOTING_PLAN.find((r) => planLawId(r.law) === lawId)
  if (!row) return null
  const cell = row.by_climate[climateName(s.crown!.climate)]
  if (cell === 'for' || cell === 'against') return cell
  return CONDITIONAL[lawId]?.(s) ?? null
}

/** The Crown's regular Parliament vote: its plan, with all enterprise votes plus the treasury bonus votes (it spends no cash). */
function regularVote(c: CrownCtx): Action | undefined {
  const g = c.g
  const s = c.s
  const cur = s.parliament.current
  const none = opt(c, 'parl_vote', (a) => a.side === 'none')
  if (!cur) return none
  const side = crownVotePlan(s, cur.lawId)
  if (!side || !allowedSides(g, c.seat).includes(side)) return none
  const cards = eligibleCards(g, c.seat).map((x) => x.id)
  const bonus = crownBonusLeft(g, c.seat) > 0
  if (cards.length === 0 && !bonus) return none
  return { type: 'parl_vote', player: c.seat, side, cash: 0, cards, ...(bonus ? { bonus: true } : {}) }
}
// The special Deregulation vote (handbook p2) is answered by the crown_early pre-policy (early_dereg.ts); this one answers regular Parliament votes.
registerCrownPolicy('parl_vote', (c) => (voteCtx(c.g).special ? undefined : regularVote(c)))
registerCrownPrePolicy('parl_vote', (c) => (voteCtx(c.g).special ? undefined : regularVote(c)))
/** Votes are never continued by the Crown (it has spent all its votes in its turn), nobody can be represented by it, it never consents to coalitions. */
registerCrownPolicies({
  parl_continue: (c) => opt(c, 'parl_continue', (a) => a.again === false),
  parl_coalition: (c) => opt(c, 'parl_coalition', (a) => a.consent === false),
})

// ───────────────────────────── Parliament: Crown is Prime Minister (p15) ─────────────────────────────
/** Law deck: draw until the card at the shaded slot of the AI card is drawn, then select it ("-2": stop earlier / "-2": skip and select the 3rd). */
const lawSkipTurn = (s: GameState): number | undefined => s.crown!.memo.lawSkip as number | undefined
registerCrownPolicy('parl_law', (c) => {
  const s = c.s
  const d = c.pending.data as { revealed: string[]; canDraw: boolean }
  const n = d.revealed.length
  const slot = shadedSlot(s)
  const draw = optionOfType(c, 'parl_draw')
  const select = (i: number): Action | undefined => opt(c, 'parl_select', (a) => a.law === d.revealed[i])
  if (c.mods.stop) return select(n - 1) // "-2: the Crown stops drawing and selects the law just drawn"
  if (lawSkipTurn(s) === s.turn) return d.canDraw && n < 3 && draw ? draw : select(n - 1) // "-2: skips the law drawn and draws again (must select 3rd law drawn)"
  if (n < slot + 1 && d.canDraw && draw) return draw
  const idx = pickInSplay(s, [0, 1, 2].map((i) => i < n))
  return select(idx >= 0 ? idx : n - 1)
})
registerFavors([
  {
    id: 'pm_stop_drawing', text: 'The Crown (PM) stops drawing and selects the law just drawn', cost: -2, windows: ['parl_law'], repeatable: false,
    available(c) {
      const s = c.g.s
      const d = c.pending?.data as { revealed: string[]; canDraw: boolean } | undefined
      return !!d && d.canDraw && d.revealed.length < shadedSlot(s) + 1 && lawSkipTurn(s) !== s.turn
    },
    apply: (c) => setMod(c, 'stop', true),
  },
  {
    id: 'pm_skip_law', text: 'The Crown (PM) skips the law drawn and draws again (it must select the 3rd law drawn)', cost: -2, windows: ['parl_law'], repeatable: false,
    available(c) {
      const s = c.g.s
      const d = c.pending?.data as { revealed: string[]; canDraw: boolean } | undefined
      return !!d && d.canDraw && d.revealed.length < 3 && shadedSlot(s) < 2 && lawSkipTurn(s) !== s.turn
    },
    apply(c) {
      c.g.s.crown!.memo.lawSkip = c.g.s.turn
    },
  },
])

/** "Old Ideas Made New!": if the Crown is PM it chooses the law randomly (the Crown never initiates a random choice for the soloist: the dice decide). */
registerCrownPolicy('parl_old_ideas', (c) => {
  const cands = c.pending.data.candidates as string[]
  if (!cands.length) return undefined
  const law = cands[Math.floor(c.g.rand() * cands.length)]!
  return opt(c, 'parl_old_ideas', (a) => a.law === law)
})

/** Office order along the Company Operation ribbon (left to right). */
const ribbonOrder = (o: string): number => OFFICE_DEFS[o as OfficeId]?.order ?? 99
/** "Public Demands Impeachment!": the Crown PM selects the first player office from left to right on the ribbon; if all are Crown offices, randomly. */
registerCrownPolicy('parl_impeach_pick', (c) => {
  const offices = [...(c.pending.data.offices as string[])].sort((a, b) => ribbonOrder(a) - ribbonOrder(b) || (a < b ? -1 : 1))
  const player = offices.filter((o) => c.s.offices[o as OfficeId].holder !== c.seat)
  const pool = player.length ? [player[0]!] : offices
  const pick = pool[Math.floor(c.g.rand() * pool.length)]!
  return opt(c, 'parl_impeach_pick', (a) => a.office === pick)
})

// ───────────────────────────── Policy marker movement priority (p15) ─────────────────────────────
/**
 * Crown total of enacting dial space `idx` (handbook p15): count the affected Player entities (the target's workshops / shipyards / shares /
 * luxuries ..., plus windows for a window tax) and compare with the Crown's own: crown - players; multiplied by -1 for a tax.
 */
export function policyCrownTotal(s: GameState, idx: number, extraWindow = false): number {
  const d = DIAL[idx]!
  const crown = crownSeat(s)
  const humans = humanSeats(s)
  const n = (p: PlayerId): number => targetItems(s, p, d.target).length
  let diff = n(crown) - humans.reduce((a, h) => a + n(h), 0)
  if (d.consequence === 'tax') {
    if ((d.windowTax && !inEffect(s, 'law_window_tax_repeal')) || extraWindow) diff += totalWindows(s, crown) - humans.reduce((a, h) => a + totalWindows(s, h), 0)
    return -diff
  }
  return diff
}
/** The direction the Crown prefers between two dial spaces (highest Crown total, ties by the AI card's arrows); `alt` = the other one (favor -4). */
export function preferredDirection(s: GameState, spaces: { cw: number; ccw: number }, alt = false): 'cw' | 'ccw' {
  const tc = policyCrownTotal(s, spaces.cw)
  const tw = policyCrownTotal(s, spaces.ccw)
  const best: 'cw' | 'ccw' = tc > tw ? 'cw' : tw > tc ? 'ccw' : crownDirection(s)
  return alt ? (best === 'cw' ? 'ccw' : 'cw') : best
}
registerCrownPolicy('parl_policy', (c) => {
  const dir = preferredDirection(c.s, c.pending.data as { cw: number; ccw: number }, !!c.mods.alt)
  return opt(c, 'parl_policy', (a) => a.dir === dir)
})
registerCrownPolicy('parl_fail_policy', (c) => {
  const dir = preferredDirection(c.s, c.pending.data as { cw: number; ccw: number }, !!c.mods.alt)
  return opt(c, 'parl_fail_policy', (a) => a.dir === dir && !a.window) // "may" add a window tax with the Tax Collectors: it will not
})
registerFavors([
  {
    id: 'pm_policy_alternative', text: 'The Crown (PM) moves the policy marker to the alternative policy', cost: -4, windows: ['parl_policy', 'parl_fail_policy'], repeatable: false,
    apply: (c) => setMod(c, 'alt', true),
  },
])
/** A Power policy whose marker is already highest: "swap the position of the two bottom Power markers". */
registerCrownPolicy('parl_power_swap', (c) => opt(c, 'parl_power_swap', (a) => Number(a.a) === 2 && Number(a.b) === 3) ?? opt(c, 'parl_power_swap', (a) => [a.a, a.b].every((x) => x === 2 || x === 3)))
registerCrownPolicy('parl_taxcoll', (c) => opt(c, 'parl_taxcoll', (a) => a.add === false)) // a card says it "may": it will not
registerCrownPolicy('parl_taxcoll_consent', (c) => opt(c, 'parl_taxcoll_consent', (a) => a.consent === false)) // consent from the Crown: never given

// ───────────────────────────── war, Board of Control, Military Oversight (voting plan notes, p16) ─────────────────────────────
const presRank = (s: GameState, p: Presidency | null): number => (p === null ? 3 : presidencyPriority(s).indexOf(p))
/** War Against France!: the Crown PM selects player ships/officers first, then Company ships, then Crown ships/officers (AI card Presidency order breaks ties). */
function warKey(s: GameState, item: string): [number, number, string] {
  const crown = crownSeat(s)
  const [kind, a, b] = item.split(':') as [string, string, string | undefined]
  if (kind === 'ship') {
    const sh = s.ships[a]!
    const zone = sh.location === 'china' ? 'E' : ['W', 'S', 'E'].includes(sh.location as string) ? (sh.location as 'W' | 'S' | 'E') : null
    return [s.enterprises[`ship:${a}`]?.owner === crown ? 2 : 0, presRank(s, zone ? ZONE_PRESIDENCY[zone] : null), item]
  }
  if (kind === 'company') return [1, presRank(s, a === 'china' ? 'bengal' : ZONE_PRESIDENCY[a as 'W' | 'S' | 'E']), item]
  if (kind === 'regiment') return [1, presRank(s, a as Presidency), item]
  return [Number(b) === crown ? 2 : 0, presRank(s, a as Presidency), item] // officer:<army>:<owner>
}
function warPick(c: CrownCtx, type: 'parl_war_ship' | 'parl_war_army'): Action | CrownAsk | undefined {
  const keyed = c.options.filter((a) => a.type === type).map((a) => ({ a, k: warKey(c.s, String(a.item)) }))
  if (!keyed.length) return undefined
  const best = Math.min(...keyed.map((x) => x.k[0] * 10 + x.k[1]))
  // equally good candidates (same category and Presidency): "the soloist may make a free choice when the rules do not otherwise make a distinction"
  const tied = keyed.filter((x) => x.k[0] * 10 + x.k[1] === best).sort((x, y) => (x.k[2] < y.k[2] ? -1 : x.k[2] > y.k[2] ? 1 : 0))
  return freeChoice(tied.map((x) => x.a), 'War Against France!: the Crown must return a piece; choose among equally good candidates')
}
registerCrownPolicy('parl_war_ship', (c) => warPick(c, 'parl_war_ship'))
registerCrownPolicy('parl_war_army', (c) => warPick(c, 'parl_war_army'))
/** Board of Control: the Crown PM removes a player from office at the first opportunity (never its own). */
registerCrownPolicy('parl_boc', (c) => opt(c, 'parl_boc', (a) => a.remove === ((c.pending.data as { holder: number }).holder !== c.seat)))
/** Military Oversight: a Crown PM demotes a non-Crown Commander if a Crown officer is available in that Army (AI card Presidency order) and appoints that officer. */
registerCrownPolicy('parl_mo_demote', (c) => {
  const s = c.s
  const armies = (c.pending.data.armies as Presidency[]).filter(
    (a) => s.armies[a].commander !== c.seat && s.armies[a].pieces.some((p) => p.kind === 'officer' && p.owner === c.seat),
  )
  const pick = armies.sort((a, b) => presRank(s, a) - presRank(s, b))[0] ?? null
  return opt(c, 'parl_mo_demote', (a) => (a.army ?? null) === pick)
})
registerCrownPolicy('parl_mo_appoint', (c) => opt(c, 'parl_mo_appoint', (a) => Number(a.who) === c.seat) ?? c.options[0])
registerCrownPolicy('parl_mo_consent', (c) => opt(c, 'parl_mo_consent', (a) => a.consent === false)) // nepotism consent from the Crown: never given

// ───────────────────────────── Royal Privilege: taxes and family expenses (p15) ─────────────────────────────
/** A tax the Crown cannot pay: it takes the cash from the Company treasury / emergency loans (Royal Privilege) and then pays in full. */
registerCrownPolicy('parl_tax_return', (c) => {
  royalPrivilege(c.g, c.seat, Number(c.pending.data.owed))
  return { type: 'parl_tax_return', player: c.seat, items: [] }
})
registerCrownPolicy('parl_window_return', (c) => {
  royalPrivilege(c.g, c.seat, Number(c.pending.data.owed))
  return { type: 'parl_window_return', player: c.seat, items: [] }
})
/** Upkeep and Refresh: the Crown pays its family expenses, using Royal Privilege if it cannot afford them. */
registerCrownPolicy('econ_upkeep', (c) => {
  const d = c.pending.data as { owed: number; have: number[] }
  royalPrivilege(c.g, c.seat, Number(d.owed))
  return { type: 'pay_upkeep', player: c.seat, keep: [...d.have] }
})

// ───────────────────────────── Upkeep and Refresh: [SOLO] writer favor (+1) ─────────────────────────────
const claimed = (s: GameState): string[] => {
  const m = s.crown!.memo.refreshClaimed as { turn: number; list: string[] } | undefined
  return m && m.turn === s.turn ? m.list : []
}
registerFavors([
  {
    // "[SOLO] You have one or more writers in a Crown Presidency, but you do not have at least one writer return from filling an order in that Presidency."
    id: 'refresh_writer_unreturned', text: 'You have writers in a Crown Presidency but none returns from an order there', cost: 1, windows: ['upkeep_refresh'], only: 'solo',
    params(c, player) {
      const s = c.g.s
      return PRESIDENCIES.filter((pres) => {
        if (s.offices[`president_${pres}` as OfficeId].holder !== crownSeat(s)) return false
        if (claimed(s).includes(pres)) return false
        if (!s.writers[pres].includes(player)) return false
        return !Object.values(s.orders).some((o) => o.writer?.player === player && o.writer.presidency === pres)
      }).map((presidency) => ({ presidency }))
    },
    apply(c, _player, params) {
      const s = c.g.s
      const m = (s.crown!.memo.refreshClaimed as { turn: number; list: string[] } | undefined)
      const list = m && m.turn === s.turn ? m.list : []
      list.push(String(params.presidency))
      s.crown!.memo.refreshClaimed = { turn: s.turn, list }
    },
  },
])

// ───────────────────────────── cards (p2: "if a card says the Crown may, they will not; consent never given") ─────────────────────────────
registerCrownPolicies({
  cards_force_trade: (c) => opt(c, 'force_trade_done') ?? c.options[0],
  cards_promise_choose: (c) => c.options[0],
})

