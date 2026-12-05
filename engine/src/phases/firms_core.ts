// Shared firm mechanics (rules p37-42): state helpers, investments, mergers, dissolution and the generic consent chain.
// Used by firms.ts (Firms phase), firms_revenue.ts (expenses & dividends) and firms_final.ts (special retirement, final scoring).
import { Game, assert, illegal } from '../game.js'
import { availablePieces, companyIsWeak, ensurePiece, matureTradableShares } from '../mech/basic.js'
import type { Action, EnterpriseState, FirmState, GameState, PlayerId, SeaZone } from '../types.js'

export const MAX_FIRM_SHARES = 10
/** Value track printed under the markers on the charter (spaces 1..10), in HALF victory points. */
export const VALUE_HALVES = [-2, 0, 1, 1, 2, 2, 2, 3, 3, 4]
export const INVESTMENT = 5
export const SHIP_COST = 3
export const SUBSIDY_SHIP_COST = 2
/** Cost for a firm to fit a ship: £3, or £2 under the Ship Subsidy law ("Fitting player ships now costs £2 for the Manager of Shipping and for private firms"). */
export function shipCost(s: GameState): number {
  return s.company.passedLaws.includes('law_ship_subsidy') ? SUBSIDY_SHIP_COST : SHIP_COST
}

// ───────────────────────────── persistent extension state ─────────────────────────────
export interface ConsentState {
  action: Action
  queue: PlayerId[]
  yes: PlayerId[]
  no: PlayerId[]
  mode: 'all' | 'majority'
  /** weight (share count) of every possible consenter; majority mode only */
  weights: Record<number, number>
  base: number
  total: number
  origin: 'phase' | 'rev'
}
export interface FirmsExt {
  /** manager id -> whether the firm's strategy card has been revealed (hidden information for UIs until true). */
  revealed: Record<number, boolean>
  consent: ConsentState | null
  /** last consent outcome, for UIs and tests */
  lastOutcome: null | { kind: string; ok: boolean; text: string }
  revDoneTurn: number
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  rev?: any
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  sr?: any
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  final?: any
}
export function fx(s: GameState): FirmsExt {
  if (!s.ext.firms) s.ext.firms = { revealed: {}, consent: null, lastOutcome: null, revDoneTurn: -1 } satisfies FirmsExt
  return s.ext.firms as FirmsExt
}

// ───────────────────────────── queries ─────────────────────────────
export function firmOf(s: GameState, manager: PlayerId): FirmState | null {
  return s.players[manager]?.firm ?? null
}
export function allFirms(s: GameState): FirmState[] {
  return s.players.filter((p) => p.firm).map((p) => p.firm!)
}
export function sharesIn(f: FirmState, p: PlayerId): number {
  return f.shares.filter((x) => x === p).length
}
export function holdersOf(f: FirmState): PlayerId[] {
  return [...new Set(f.shares)].sort((a, b) => a - b)
}
/** Value on the charter as printed number of the space (1..10) = amount used for expenses. */
export function firmValueSpace(f: FirmState): number {
  return f.valueIndex + 1
}
export function firmValueHalves(f: FirmState): number {
  return VALUE_HALVES[f.valueIndex]!
}
export function firmShipNames(s: GameState, manager: PlayerId): string[] {
  return Object.keys(s.ships)
    .filter((n) => s.ships[n]!.location === `firm:${manager}`)
    .sort()
}
export function firmExpenses(s: GameState, f: FirmState): { ships: number; shares: number; total: number } {
  const ships = firmShipNames(s, f.manager).length
  const shares = Math.max(f.shares.length, firmValueSpace(f))
  return { ships, shares, total: ships + shares }
}
/** Sea zone a firm's ships are treated as being in (storms, rules p42). null for Hobnob / no strategy: unaffected. */
export function getFirmZone(s: GameState, manager: PlayerId): SeaZone | null {
  const f = firmOf(s, manager)
  if (!f || !f.strategy || f.strategy.kind !== 'sail') return null
  return f.strategy.zone
}
/** Firms (manager ids) whose strategy is `zone`, ascending by manager id. */
export function firmsInZone(s: GameState, zone: SeaZone): PlayerId[] {
  return allFirms(s)
    .filter((f) => f.strategy?.kind === 'sail' && f.strategy.zone === zone)
    .map((f) => f.manager)
    .sort((a, b) => a - b)
}
export function revealFirmStrategy(g: Game, manager: PlayerId): void {
  fx(g.s).revealed[manager] = true
}
/** Cash earned in trade goes to the India treasury; the Value marker advances one space per full £6 (rules p40). */
export function addFirmTradeRevenue(g: Game, manager: PlayerId, amount: number): void {
  const f = firmOf(g.s, manager)
  assert(f, 'no such firm')
  f.india += amount
  const steps = Math.floor(amount / 6)
  f.valueIndex = Math.min(9, f.valueIndex + steps)
}
export function workshopsOf(s: GameState, p: PlayerId): EnterpriseState[] {
  return Object.values(s.enterprises)
    .filter((e) => e.kind === 'workshop' && e.owner === p && !e.invested)
    .sort((a, b) => (a.id < b.id ? -1 : 1))
}

// ───────────────────────────── funding an investment (Company share or workshop) ─────────────────────────────
export type Via = 'share' | 'workshop'
/** Reason player p cannot fund a firm investment/formation with `via`, or null. `needsPiece`: a new share piece must be placed. */
export function fundingProblem(s: GameState, p: PlayerId, via: unknown, workshop: unknown, needsPiece: boolean): string | null {
  if (via === 'share') {
    if (companyIsWeak(s)) return 'weak Company shares cannot be used'
    if (matureTradableShares(s, p) <= 0) return 'no mature Company share to return'
    return null
  }
  if (via === 'workshop') {
    const ws = workshopsOf(s, p)
    if (ws.length === 0) return 'no uninvested workshop'
    if (workshop !== undefined && !ws.some((w) => w.id === workshop)) return 'that workshop is not yours or already invested'
    if (needsPiece && availablePieces(s, p) < 1) return 'no family piece available for the share'
    return null
  }
  return 'via must be share or workshop'
}
function consumeFunding(g: Game, p: PlayerId, via: Via, workshop: unknown): void {
  if (via === 'share') {
    const i = g.s.court.indexOf(p)
    assert(i >= 0, 'no Company share')
    g.s.court.splice(i, 1)
    g.log(`Player ${p} returns a Company share to their supply`)
  } else {
    const ws = workshopsOf(g.s, p)
    const w = (workshop !== undefined ? ws.find((x) => x.id === workshop) : ws[0])!
    w.invested = true
    g.log(`Player ${p} flips a workshop to its invested side`)
  }
}
function createShare(g: Game, p: PlayerId, f: FirmState): void {
  if (f.shares.length >= MAX_FIRM_SHARES) {
    g.log(`Firm of player ${f.manager} already has ${MAX_FIRM_SHARES} shares: no new share piece`)
    return
  }
  assert(ensurePiece(g, p), 'no family piece available')
  f.shares.push(p)
}

// ───────────────────────────── firm operations ─────────────────────────────
export function formFirm(g: Game, p: PlayerId, via: Via, workshop?: unknown): void {
  const pl = g.player(p)
  assert(!pl.firm, 'you already manage a firm')
  const prob = fundingProblem(g.s, p, via, workshop, true)
  assert(!prob, prob ?? '')
  consumeFunding(g, p, via, workshop)
  const f: FirmState = { manager: p, shares: [], valueIndex: 0, london: INVESTMENT, india: 0, dividend: null, strategy: null, tradeInitiative: null }
  pl.firm = f
  createShare(g, p, f)
  g.log(`Player ${p} forms a firm (£${INVESTMENT} in the London treasury)`)
}
export function investInFirm(g: Game, investor: PlayerId, manager: PlayerId, via: Via, workshop: unknown, emergency: boolean): void {
  const f = firmOf(g.s, manager)
  assert(f, 'no such firm')
  const prob = fundingProblem(g.s, investor, via, workshop, f.shares.length < MAX_FIRM_SHARES)
  assert(!prob, prob ?? '')
  consumeFunding(g, investor, via, workshop)
  if (!emergency) f.london += INVESTMENT
  createShare(g, investor, f)
  g.log(`Player ${investor} invests £${INVESTMENT} in the firm of player ${manager}${emergency ? ' (emergency)' : ''}`)
}
/** Dissolve a firm (rules p41): shares to Debtor's Prison, ships to their shipyards, charter flips back; cash lost. */
export function dissolveFirm(g: Game, manager: PlayerId, why: string): void {
  const s = g.s
  const f = firmOf(s, manager)
  assert(f, 'no such firm')
  for (const o of f.shares) s.debtorsPrison.push(o)
  for (const n of firmShipNames(s, manager)) {
    s.ships[n]!.location = 'yard'
    s.ships[n]!.fatigued = false
  }
  s.players[manager]!.firm = null
  delete fx(s).revealed[manager]
  g.log(`The firm of player ${manager} is dissolved (${why}); ${f.shares.length} shares go to Debtor's Prison`)
}
/** Move the whole firm under a new manager (hostile takeover). */
export function takeOverFirm(g: Game, taker: PlayerId, oldManager: PlayerId): void {
  const s = g.s
  const f = firmOf(s, oldManager)!
  assert(!s.players[taker]!.firm, 'taker already manages a firm')
  for (const n of firmShipNames(s, oldManager)) s.ships[n]!.location = `firm:${taker}`
  s.players[oldManager]!.firm = null
  s.players[taker]!.firm = { ...f, manager: taker, strategy: null, tradeInitiative: null }
  delete fx(s).revealed[oldManager]
  g.log(`Player ${taker} takes over the firm of player ${oldManager}`)
}

export interface MergePlan {
  primary: PlayerId
  secondary: PlayerId[]
  drops: PlayerId[]
  excess: number
}
/** Check a merge proposal; returns a plan or an error string. */
export function mergePlan(s: GameState, a: Action): MergePlan | string {
  const mgrs: PlayerId[] = Array.isArray(a.firms) ? a.firms.map(Number) : []
  if (mgrs.length < 2) return 'a merger needs at least two firms'
  if (new Set(mgrs).size !== mgrs.length) return 'duplicate firms'
  for (const m of mgrs) if (!firmOf(s, m)) return `player ${m} manages no firm`
  if (!mgrs.includes(a.player)) return 'only a manager of an involved firm may propose a merger'
  const best = Math.max(...mgrs.map((m) => firmOf(s, m)!.valueIndex))
  const ties = mgrs.filter((m) => firmOf(s, m)!.valueIndex === best)
  const primary = a.primary === undefined ? (ties.length === 1 ? ties[0]! : -1) : Number(a.primary)
  if (primary < 0) return 'choose the primary firm among those tied'
  if (!ties.includes(primary)) return 'the primary firm must be the highest value firm'
  const all = mgrs.flatMap((m) => firmOf(s, m)!.shares)
  const excess = Math.max(0, all.length - MAX_FIRM_SHARES)
  const drops: PlayerId[] = Array.isArray(a.drops) ? a.drops.map(Number) : []
  if (drops.length !== excess) return `exactly ${excess} excess share(s) must be returned`
  const left = [...all]
  for (const d of drops) {
    const i = left.indexOf(d)
    if (i < 0) return `player ${d} has no such share to return`
    left.splice(i, 1)
  }
  return { primary, secondary: mgrs.filter((m) => m !== primary), drops, excess }
}
/** Default choice of excess shares to return: from the owners holding the most, sparing the primary manager when possible. */
export function defaultDrops(s: GameState, mgrs: PlayerId[], primary: PlayerId): PlayerId[] {
  const all = mgrs.flatMap((m) => firmOf(s, m)!.shares)
  const excess = Math.max(0, all.length - MAX_FIRM_SHARES)
  const cnt = new Map<number, number>()
  for (const o of all) cnt.set(o, (cnt.get(o) ?? 0) + 1)
  const drops: PlayerId[] = []
  for (let k = 0; k < excess; k++) {
    const cands = [...cnt.entries()].filter(([, c]) => c > 0).sort((x, y) => (x[0] === primary ? 1 : 0) - (y[0] === primary ? 1 : 0) || y[1] - x[1] || x[0] - y[0])
    const pick = cands.find(([o, c]) => o !== primary || c > 1) ?? cands[0]!
    drops.push(pick[0])
    cnt.set(pick[0], pick[1] - 1)
  }
  return drops
}
export function executeMerge(g: Game, plan: MergePlan): void {
  const s = g.s
  const prim = firmOf(s, plan.primary)!
  for (const m of plan.secondary) {
    const sec = firmOf(s, m)!
    prim.shares.push(...sec.shares)
    prim.london += sec.london
    prim.india += sec.india
    for (const n of firmShipNames(s, m)) s.ships[n]!.location = `firm:${plan.primary}`
    s.players[m]!.firm = null
    delete fx(s).revealed[m]
  }
  for (const d of plan.drops) {
    const i = prim.shares.indexOf(d)
    prim.shares.splice(i, 1)
    g.log(`Player ${d} returns a firm share to their supply (merger excess)`)
  }
  g.log(`Firms merge into the firm of player ${plan.primary} (${prim.shares.length} shares)`)
}

// ───────────────────────────── proposals (actions needing consent) ─────────────────────────────
/** The consent each proposal needs: players to ask, and the rule. Proposer's own agreement is implied. */
export function consentersFor(s: GameState, a: Action): { queue: PlayerId[]; mode: 'all' | 'majority' } {
  switch (a.type) {
    case 'invest': {
      const m = Number(a.firm)
      // the Crown's investment (Crown Handbook p3) needs no consent: the soloist's counter-play is the 'deny' favor
      return { queue: m === a.player || s.players[a.player]?.isCrown ? [] : [m], mode: 'all' }
    }
    case 'emergency_invest': {
      const inv = Number(a.investor)
      return { queue: inv === a.manager ? [] : [inv], mode: 'all' }
    }
    case 'fit_ship': {
      const owner = s.enterprises[String(a.yard)]?.owner
      return { queue: owner == null || owner === a.player ? [] : [owner], mode: 'all' }
    }
    case 'buyback': {
      const owner = s.enterprises[`ship:${a.ship}`]?.owner
      return { queue: owner == null || owner === a.player ? [] : [owner], mode: 'all' }
    }
    case 'takeover': {
      const f = firmOf(s, Number(a.firm))!
      const q = holdersOf(f).filter((h) => h !== a.player)
      q.sort((x, y) => sharesIn(f, y) - sharesIn(f, x) || x - y)
      return { queue: q, mode: 'majority' }
    }
    case 'merge':
    case 'emergency_merge': {
      const mgrs: number[] = a.type === 'merge' ? a.firms.map(Number) : [Number(a.manager), Number(a.partner)]
      const q = [...new Set(mgrs.flatMap((m) => firmOf(s, m)?.shares ?? []))].filter((h) => h !== a.player).sort((x, y) => x - y)
      return { queue: q, mode: 'all' }
    }
    case 'dissolve': {
      const f = firmOf(s, Number(a.firm))!
      return { queue: holdersOf(f).filter((h) => h !== a.player), mode: 'all' }
    }
    case 'dividend': {
      const forgo = (a.forgo ?? {}) as Record<string, number>
      const q = Object.keys(forgo)
        .map(Number)
        .filter((p) => (forgo[p] ?? 0) > 0 && p !== a.manager)
        .sort((x, y) => x - y)
      return { queue: q, mode: 'all' }
    }
    default:
      return { queue: [], mode: 'all' }
  }
}
export function proposalText(a: Action): string {
  switch (a.type) {
    case 'invest': return `Player ${a.player} invests in the firm of player ${a.firm} (via ${a.via})`
    case 'emergency_invest': return `Player ${a.investor} makes an emergency investment in the firm of player ${a.manager} (via ${a.via})`
    case 'fit_ship': return `Player ${a.player}'s firm fits the ship of shipyard ${a.yard}`
    case 'buyback': return `Player ${a.player}'s firm buys back the Company ship ${a.ship}`
    case 'takeover': return `Player ${a.player} proposes a hostile takeover of the firm of player ${a.firm}`
    case 'merge': return `Player ${a.player} proposes a merger of the firms of players ${a.firms.join(', ')} (primary: ${a.primary ?? 'highest'})`
    case 'emergency_merge': return `Emergency merger of the firms of players ${a.manager} and ${a.partner}`
    case 'dissolve': return `Player ${a.player} proposes dissolving the firm of player ${a.firm}`
    case 'dividend': return `Player ${a.manager} proposes ${a.count} dividend(s) with some shares forgoing payment`
    default: return a.type
  }
}

export type Executor = (g: Game, a: Action) => void

/** Start a proposal: executes at once when no consent is needed; otherwise opens the consent chain. */
export function submitProposal(g: Game, a: Action, origin: 'phase' | 'rev', exec: Executor): void {
  const { queue, mode } = consentersFor(g.s, a)
  if (queue.length === 0) {
    exec(g, a)
    return
  }
  let weights: Record<number, number> = {}
  let base = 0
  let total = 0
  if (mode === 'majority') {
    const f = firmOf(g.s, Number(a.firm))!
    total = f.shares.length
    for (const h of holdersOf(f)) weights[h] = sharesIn(f, h)
    base = sharesIn(f, a.player)
  } else weights = {}
  fx(g.s).consent = { action: a, queue, yes: [], no: [], mode, weights, base, total, origin }
}
/**
 * Re-derive who must still consent, and the majority arithmetic, from the CURRENT firm membership. Firm shares can be traded at any time
 * (also while a chain is open), so the queue / weights stored when the proposal was made are only a hint. Answers already given stand.
 * Returns false when the proposal can no longer exist (its firm is gone).
 */
function refreshConsent(s: GameState, c: ConsentState): boolean {
  let fresh: { queue: PlayerId[]; mode: 'all' | 'majority' }
  try {
    fresh = consentersFor(s, c.action)
    if (c.mode === 'majority') {
      const f = firmOf(s, Number(c.action.firm))
      if (!f) return false
      c.total = f.shares.length
      c.weights = {}
      for (const h of holdersOf(f)) c.weights[h] = sharesIn(f, h)
      c.base = sharesIn(f, c.action.player)
    }
  } catch {
    return false
  }
  const answered = new Set([...c.yes, ...c.no])
  const keep = c.queue.filter((p) => fresh.queue.includes(p))
  c.queue = [...keep, ...fresh.queue.filter((p) => !answered.has(p) && !keep.includes(p))]
  return true
}
function consentVerdict(c: ConsentState): 'ok' | 'fail' | 'ask' {
  if (c.mode === 'all') {
    if (c.no.length) return 'fail'
    return c.queue.length === 0 ? 'ok' : 'ask'
  }
  const yesW = c.base + c.yes.reduce((n, p) => n + (c.weights[p] ?? 0), 0)
  const remW = c.queue.reduce((n, p) => n + (c.weights[p] ?? 0), 0)
  if (yesW * 2 > c.total) return 'ok'
  if ((yesW + remW) * 2 <= c.total) return 'fail'
  return 'ask'
}
/** Drive the consent chain. Returns true when it set a pending decision (caller must return). Executes the proposal on success. */
export function consentAdvance(g: Game, origin: 'phase' | 'rev', exec: Executor): boolean {
  const x = fx(g.s)
  const c = x.consent
  if (!c || c.origin !== origin) return false
  if (!refreshConsent(g.s, c)) {
    x.consent = null
    x.lastOutcome = { kind: c.action.type, ok: false, text: `lapsed: ${proposalText(c.action)}` }
    g.log(`The proposal lapsed (the firm changed): ${proposalText(c.action)}`)
    return false
  }
  const verdict = consentVerdict(c)
  if (verdict === 'ask') {
    const q = c.queue[0]!
    g.pend('firms_consent', q, `Player ${q}: ${proposalText(c.action)} — do you consent?`, { proposal: c.action as unknown as Record<string, unknown>, proposer: c.action.player })
    return true
  }
  x.consent = null
  if (verdict === 'fail') {
    x.lastOutcome = { kind: c.action.type, ok: false, text: `refused: ${proposalText(c.action)}` }
    g.log(`Consent refused: ${proposalText(c.action)}`)
    return false
  }
  try {
    exec(g, c.action)
    x.lastOutcome = { kind: c.action.type, ok: true, text: proposalText(c.action) }
  } catch (e) {
    x.lastOutcome = { kind: c.action.type, ok: false, text: `failed: ${(e as Error).message}` }
    g.log(`Proposal failed: ${(e as Error).message}`)
  }
  return false
}
export const consentHandler = {
  options(_g: Game, p: { player: PlayerId | null }): Action[] {
    return [
      { type: 'consent', player: p.player! },
      { type: 'refuse', player: p.player! },
    ]
  },
  apply(g: Game, p: { player: PlayerId | null }, a: Action): void {
    const c = fx(g.s).consent
    assert(c && c.queue[0] === p.player, 'no consent is awaited from you')
    assert(a.type === 'consent' || a.type === 'refuse', 'consent or refuse')
    c.queue.shift()
    if (a.type === 'consent') c.yes.push(p.player!)
    else c.no.push(p.player!)
  },
  /** After a trade: keep the question only if the same player is still the one to ask and the outcome is still open. */
  replan(g: Game, p: { player: PlayerId | null }): boolean {
    const c = fx(g.s).consent
    if (!c) return true
    if (!refreshConsent(g.s, c)) return true
    return c.queue[0] !== p.player || consentVerdict(c) !== 'ask'
  },
}

export { illegal }
