// Derived, decision-oriented numbers for an LLM seat: "will the Company survive its next Revenue, and what does that do to ME?" (companyHealth) and
// "who is ahead, who is exposed, who is moving?" (scoreboard). Public information only (plus the seat's own power, which includes its own face-down
// blackmail icons). Pure TypeScript, no DOM; nothing here is imported by the engine.
//
// The Revenue arithmetic is the engine's own: companyExpenses() and the step order of phases/revenue.ts (Calico Acts, expenses, emergency loans and
// Public Embarrassment, Check Expectations) are replayed by `revenueOutcome`; the failure-card penalties are produced by running the engine's own
// applyFailureCard on a throw-away copy. Test: test/agents_company_health.test.ts replays 100 random games and compares with the real Revenue phase.
import { DEBT, FAILURE_CARDS, OFFICE_DEFS, PRIZES, STANDING } from '../../../engine/src/data/index.js'
import { Game } from '../../../engine/src/game.js'
import { sharesOf } from '../../../engine/src/mech/basic.js'
import { enterpriseVotes, enterprisesOf, powerOf } from '../../../engine/src/mech/scoring.js'
import { treasuryOffices } from '../../../engine/src/ops/ops_helpers.js'
import { applyFailureCard } from '../../../engine/src/phases/final.js'
import { companyExpenses, type ExpenseBreakdown } from '../../../engine/src/phases/revenue.js'
import type { GameState, OfficeId, PlayerId } from '../../../engine/src/types.js'
import { SEA_ZONES } from '../../../engine/src/types.js'
import { shipsInZoneWithChina } from '../../../engine/src/mech/world.js'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Obs = Record<string, any>

const lawOn = (s: GameState, id: string): boolean => s.company.passedLaws.includes(id)
const sgn = (n: number): string => (n > 0 ? `+${n}` : `${n}`)
const r1 = (n: number): number => Math.round(n * 10) / 10

/** Power of `p` as every seat can compute it: other families' face-down blackmail icons do not count (the seat's own do). */
export function publicPower(s: GameState, p: PlayerId, withHidden = false): number {
  if (withHidden) return powerOf(s, p)
  const players = s.players.map((x, i) => (i === p ? { ...x, blackmail: x.blackmail.filter((b) => b.faceUp) } : x))
  return powerOf({ ...s, players }, p)
}

// ───────────────────────────── Revenue arithmetic (the engine's order) ─────────────────────────────
export interface RevenueOutcome {
  /** Balance when the Revenue phase starts (input) */
  balanceIn: number
  /** Calico Acts penalty (floor(Balance / 7), not when deregulated) */
  calico: number
  expenses: ExpenseBreakdown
  /** expenses minus the Balance after Calico (0 when the Balance covers them) */
  shortfall: number
  loans: number
  /** Standing after Public Embarrassment (before Check Expectations) */
  standingAfterLoans: number
  /** Expectation compared with the Balance after expenses (null: not checked because the Company has already failed) */
  expectation: number | null
  missedExpectations: boolean
  standingAfter: number
  debtAfter: number
  balanceAfter: number
  fails: boolean
  /** Royal Protection in force and the Chairman seated: discarding it instead of taking the loans (no loans, Balance 0, Expectations still missed) */
  royalProtection?: { standingAfter: number; fails: boolean }
}

/**
 * The Revenue phase of rules p27 replayed on paper from the CURRENT tracks, for a given Balance at the start of Revenue (phases/revenue.ts, steps `laws`,
 * `expenses`, `expectations`). Expenses come from the engine's own companyExpenses(). Dividends are not paid ("nothing else changes").
 * `calicoDone`: the Calico Acts step has already run (Balance is the post-Calico figure).
 */
export function revenueOutcome(s: GameState, balanceIn: number, opts: { calicoDone?: boolean } = {}): RevenueOutcome {
  const c = s.company
  const calico = !opts.calicoDone && lawOn(s, 'law_calico_acts') && !c.deregulated ? Math.floor(balanceIn / 7) : 0
  let bal = balanceIn - calico
  const e = companyExpenses(s)
  let standing = c.standing
  let standingAfterLoans = c.standing
  let debt = c.debt
  let loans = 0
  let shortfall = 0
  let royal: RevenueOutcome['royalProtection']
  if (bal >= e.total) bal -= e.total
  else {
    shortfall = e.total - bal
    loans = Math.ceil(shortfall / 5)
    debt = Math.min(DEBT.max, debt + loans)
    bal = 0
    standing = Math.max(STANDING.failure, standing - (loans >= 3 ? 2 : 1))
    standingAfterLoans = standing
    if (lawOn(s, 'law_royal_protection') && s.chairman !== null) {
      // discarding the law: no loans, no Public Embarrassment, the Balance is wiped; Expectations are then still checked against 0
      const st = c.standing > STANDING.failure && 0 < (STANDING.expectations[c.standing] ?? 0) ? c.standing - 1 : c.standing
      royal = { standingAfter: st, fails: st === STANDING.failure }
    }
  }
  const expectation = standing > STANDING.failure ? (STANDING.expectations[standing] ?? 0) : null
  const missed = expectation !== null && bal < expectation
  if (missed) standing -= 1
  return { balanceIn, calico, expenses: e, shortfall, loans, standingAfterLoans, expectation, missedExpectations: missed, standingAfter: standing, debtAfter: debt, balanceAfter: bal, fails: standing === STANDING.failure, ...(royal ? { royalProtection: royal } : {}) }
}

// ───────────────────────────── where in the turn are we? ─────────────────────────────
export type Stage = 'before_allocation' | 'after_allocation' | 'revenue_now' | 'after_revenue' | 'ended'

/** `before_allocation`: the Chairman has not yet allocated the Balance this turn (it will leave for the treasuries); `after_allocation`: Operation income is
 *  still to come; `revenue_now`: Revenue about to run (Balance final apart from Company Fraud); `after_revenue`: this turn's Revenue is done (next one is next turn). */
export function stageOf(s: GameState): Stage {
  if (s.companyFailed || s.phase === 'final' || s.phase === 'over') return 'ended'
  switch (s.phase) {
    case 'bonuses':
      return 'after_allocation'
    case 'revenue':
      return s.step === 'start' || s.step === 'laws' ? 'revenue_now' : 'after_revenue'
    case 'events':
    case 'parliament':
    case 'upkeep':
      return 'after_revenue'
    case 'operation': {
      const idx = typeof s.ctx?.idx === 'number' ? (s.ctx.idx as number) : 0
      return idx >= 1 ? 'after_allocation' : 'before_allocation'
    }
    default:
      return 'before_allocation'
  }
}

/** Will the Chairman's allocation take the Balance away before Revenue? (A vacant Chairman allocates nothing; with no treasury to fund the Balance stays.) */
function allocationWillEmpty(s: GameState): boolean {
  if (treasuryOffices(s).length === 0) return false
  if (s.offices.chairman.holder !== null) return true
  // a vacant Chairman seat is filled by the election in the Hiring phase, which comes before Operation
  return s.phase === 'setup' || s.phase === 'special_session' || s.phase === 'london' || s.phase === 'family' || s.phase === 'firms' || s.phase === 'hiring' || s.phase === 'upkeep' || s.phase === 'parliament' || s.phase === 'events' || s.phase === 'revenue'
}

// ───────────────────────────── history from the log ─────────────────────────────
export interface PastRevenue {
  turn: number
  /** Balance when expenses were charged (after Calico Acts) */
  balance: number
  expenses: number
  loans: number
  standingFrom: number | null
  standingTo: number | null
}
const EXP_RE = /^Company expenses £(\d+) \(debt (\d+), armies (\d+), ships (\d+)\); Balance £(\d+)/
const LOAN_RE = /^The Company takes (\d+) emergency loan/
const STAND_RE = /^Standing (\d+)→(\d+) \((.*)\)$/
export function pastRevenues(s: GameState): PastRevenue[] {
  const out: PastRevenue[] = []
  let cur: PastRevenue | null = null
  for (const e of s.log) {
    if (e.phase !== 'revenue') continue
    let m = EXP_RE.exec(e.text)
    if (m) {
      cur = { turn: e.turn, balance: Number(m[5]), expenses: Number(m[1]), loans: 0, standingFrom: null, standingTo: null }
      out.push(cur)
      continue
    }
    if (!cur || cur.turn !== e.turn) continue
    m = LOAN_RE.exec(e.text)
    if (m) {
      cur.loans += Number(m[1])
      continue
    }
    m = STAND_RE.exec(e.text)
    if (m) {
      if (cur.standingFrom === null) cur.standingFrom = Number(m[1])
      cur.standingTo = Number(m[2])
    }
  }
  return out
}

function trendLines(s: GameState): string[] {
  const rows = pastRevenues(s).slice(-2)
  return rows.map((r) => {
    const st = r.standingFrom !== null ? `, Standing ${r.standingFrom}->${r.standingTo}` : ''
    const ln = r.loans ? `, ${r.loans} emergency loan${r.loans > 1 ? 's' : ''}` : ''
    return `T${r.turn} Revenue: Balance £${r.balance} vs expenses £${r.expenses}${ln}${st}`
  })
}

// ───────────────────────────── exposure to Company failure ─────────────────────────────
export interface Exposure {
  seat: PlayerId
  shares: number
  /** VP the shares are worth at the end if the Company lives (shares x shareValue) */
  sharesIfLives: number
  /** VP from uninvested workshops if it fails (1 each, except Industry's Greed Condemned) */
  workshops: number
  shipyards: number
  lawTokens: number
  /** pieces that would be lost to Military Rebuked (officers + Commanders + trophies, half of them) */
  militaryPoints: number
  pensioners: number
  /** VP the final retirement of the pensioners would add if the Company lives (cash only, no discounts: an estimate; a failure cancels it) */
  retirementIfLives: number
  /** mean over the 6 failure cards of (final-scoring VP if the Company fails) minus (if it lives) */
  swing: number
  /** the worst card for this family */
  worst: number
  /** expected VP the family gets from final scoring items affected by failure, if it lives / if it fails (mean over the 6 cards) */
  ifLives: number
  ifFails: number
}

function retirementValue(s: GameState, p: PlayerId): number {
  let cash = s.players[p]!.cash
  let n = s.pensioners.filter((x) => x === p).length
  let vp = 0
  const prizes = [...PRIZES].sort((a, b) => b.vp - a.vp)
  while (n > 0) {
    const best = prizes.find((z) => z.cost <= cash && z.vp > 0)
    if (!best) break
    cash -= best.cost
    vp += best.vp
    n--
  }
  return vp
}

/** VP each family loses to each failure card, by running the engine's own applyFailureCard on a throw-away copy. */
function cardPenalties(s: GameState): Record<string, Record<number, number>> {
  const out: Record<string, Record<number, number>> = {}
  const t: GameState = { ...s, players: s.players.map((x) => ({ ...x })), log: [] }
  const g = new Game(t)
  for (const card of FAILURE_CARDS) {
    const before = t.players.map((x) => x.vp)
    const per: Record<number, number> = {}
    try {
      applyFailureCard(g, card.id)
    } catch {
      /* a card the engine cannot apply to this state costs nothing here */
    }
    for (const x of t.players) {
      per[x.id] = x.vp - before[x.id]!
      x.vp = before[x.id]!
    }
    out[card.id] = per
  }
  return out
}

/** Per failure card, the VP change of each family from the failure items of final scoring (shares at -shareValue, or +shareValue under Court Blameless;
 *  +1 per uninvested workshop except under Industry's Greed; the card's own penalty). Excludes the Power Award and firms, which do not depend on failing. */
export function failureDeltas(s: GameState): Record<string, number[]> {
  const pen = cardPenalties(s)
  const sv = s.company.shareValue
  const out: Record<string, number[]> = {}
  for (const card of FAILURE_CARDS) {
    out[card.id] = s.players.map((pl) => {
      const k = sharesOf(s, pl.id)
      const workshops = enterprisesOf(s, pl.id).filter((e) => e.kind === 'workshop' && !e.invested).length
      return (card.id === 'court_of_directors_blameless' ? 1 : -1) * k * sv + (card.id === 'industrys_greed_condemned' ? 0 : workshops) + (pen[card.id]?.[pl.id] ?? 0)
    })
  }
  return out
}

export function exposures(s: GameState): Exposure[] {
  const deltas = failureDeltas(s)
  const cards = Object.keys(deltas)
  const sv = s.company.shareValue
  return s.players.map((pl) => {
    const p = pl.id
    const k = sharesOf(s, p)
    const ent = enterprisesOf(s, p)
    const workshops = ent.filter((e) => e.kind === 'workshop' && !e.invested).length
    let military = pl.trophies
    for (const a of ['bombay', 'madras', 'bengal'] as const) {
      if (s.armies[a].commander === p) military++
      military += s.armies[a].pieces.filter((pc) => pc.kind === 'officer' && pc.owner === p).length
    }
    const retire = retirementValue(s, p)
    const lives = k * sv + retire
    const fails = cards.map((c) => deltas[c]![p]!)
    const mean = fails.reduce((a, b) => a + b, 0) / fails.length
    return {
      seat: p,
      shares: k,
      sharesIfLives: k * sv,
      workshops,
      shipyards: ent.filter((e) => e.kind === 'shipyard').length,
      lawTokens: pl.lawTokens,
      militaryPoints: military,
      pensioners: s.pensioners.filter((x) => x === p).length,
      retirementIfLives: retire,
      swing: r1(mean - lives),
      worst: r1(Math.min(...fails) - lives),
      ifLives: r1(lives),
      ifFails: r1(mean),
    }
  })
}

// ───────────────────────────── the company health block ─────────────────────────────
export type Level = 'safe' | 'watch' | 'danger' | 'failing' | 'failed'

const ZONE_LETTER: Record<string, string> = { W: 'W', S: 'S', E: 'E' }
/** "W1 S1 E4": ships (Company, leased, player, China) per sea zone, each costing £1 at Revenue. */
function shipsByZone(s: GameState): string {
  return SEA_ZONES.map((z) => [z, shipsInZoneWithChina(s, z)] as const)
    .filter(([, n]) => n > 0)
    .map(([z, n]) => `${ZONE_LETTER[z]}${n}`)
    .join(' ')
}

function regionThreat(s: GameState): string | undefined {
  const e = s.elephant
  const name = (r: string) => r.replace(/_/g, ' ')
  if (!e.facing) return s.regions[e.region].controlled ? `Elephant inside Company ${name(e.region)} (rebellion looming)` : undefined
  if (s.regions[e.facing].controlled) return `invasion of Company ${name(e.facing)} looming (a lost region costs Standing 1, a second the same turn 2, a third 3)`
  return undefined
}

const CHANCE: Record<string, string> = {
  safe: 'small',
  watch: 'low but real',
  danger: 'high: one bad Revenue or a lost region can finish it',
  failing: 'near certain unless income or the tracks change',
}

export function companyHealth(s: GameState, seat: PlayerId, ex: Exposure[] = exposures(s)): Obs {
  const c = s.company
  const stage = stageOf(s)
  const E = STANDING.expectations
  const exp = companyExpenses(s)
  const expectationNow = c.standing > STANDING.failure ? (E[c.standing] ?? 0) : 0
  const me = ex[seat]!
  const leader = [...s.players].sort((a, b) => b.vp - a.vp || a.id - b.id)[0]!
  const others = s.players.filter((p) => p.id !== seat)
  const byExposure = [...others].sort((a, b) => ex[a.id]!.swing - ex[b.id]!.swing)

  const h: Obs = {
    standing: { now: c.standing, of: STANDING.max, stepsToFailure: c.standing, expectationNow },
    debt: { now: c.debt, of: DEBT.max, interestPerRevenue: exp.debt, weak: c.debt >= DEBT.lined[0]! || undefined },
    balanceNow: c.balance,
  }
  if (stage === 'ended') {
    h.level = s.companyFailed ? 'failed' : 'safe'
    h.headline = s.companyFailed ? 'THE COMPANY HAS FAILED: shares score negative (unless Court of Directors Blameless is drawn), no final retirement.' : 'Final scoring.'
    h.you = youBlock(me)
    return h
  }

  // which Revenue are we talking about, and what Balance will it start with?
  const after = stage === 'after_revenue' // this turn's Revenue is over: the next one is next turn
  const revTurn = after ? s.turn + 1 : s.turn
  if (after && s.turn >= s.finalTurn) {
    h.level = 'safe'
    h.headline = 'The last Revenue of the game is over; only a lost region or a failed Impeachment can still change Standing.'
    h.you = youBlock(me)
    return h
  }
  const recent = pastRevenues(s).filter((r) => r.turn < revTurn).slice(-2)
  const ref = recent.length ? Math.round(recent.reduce((a, r) => a + r.balance, 0) / recent.length) : null
  const emptied = stage === 'before_allocation' || after ? allocationWillEmpty(s) : false
  const nr: Obs = { turn: revTurn, expenses: { debt: exp.debt, armies: exp.armies, ships: exp.ships, shipsByZone: shipsByZone(s), total: exp.total } }
  let o: RevenueOutcome | null = null
  if (stage === 'revenue_now' || stage === 'after_allocation') {
    nr.basis = stage === 'revenue_now' ? 'exact (barring a hidden blackmail card that cuts the Balance)' : 'the Balance now; Operation income can only add'
    nr.balanceAtRevenue = c.balance
    o = revenueOutcome(s, c.balance, { calicoDone: s.phase === 'revenue' && s.step !== 'start' })
  } else {
    const startBal = emptied ? 0 : c.balance
    nr.basis = emptied ? `the Chairman allocates the £${c.balance} Balance away; Revenue starts with Operation income only` : 'current Balance plus Operation income'
    nr.mustEarn = { noLoans: Math.max(0, exp.total - startBal), keepStanding: Math.max(0, exp.total + expectationNow - startBal) }
    if (ref !== null) {
      nr.lastBalanceAtRevenue = ref
      o = revenueOutcome(s, startBal + ref, { calicoDone: true }) // the logged Balance is already after Calico Acts
      nr.projectedIfIncomeRepeats = true
    }
  }
  if (o) {
    nr.shortfall = o.shortfall || undefined
    nr.loans = o.loans || undefined
    nr.calico = o.calico || undefined
    nr.expectation = o.expectation ?? undefined
    nr.missedExpectation = o.missedExpectations || undefined
    nr.standingAfter = o.standingAfter
    nr.debtAfter = o.debtAfter
    nr.fails = o.fails || undefined
    if (o.royalProtection) nr.royalProtection = `Royal Protection: Chairman may discard it to skip loans (Standing ends ${o.royalProtection.standingAfter})`
  }
  const lost = o ? c.standing - o.standingAfter : 0
  const endS = o ? o.standingAfter : c.standing
  const threat = regionThreat(s)
  let level: Level = 'safe'
  if (o?.fails) level = 'failing'
  else if (endS <= 2 || (lost > 0 && endS <= 3)) level = 'danger'
  else if (lost > 0 || endS <= 4 || c.debt >= DEBT.lined[0]! || threat) level = 'watch'
  h.level = level
  h.chanceOfFailureByEndOfNextTurn = CHANCE[level]
  if (lost > 0) {
    const failTurn = revTurn + Math.ceil(c.standing / lost) - 1
    h.pace = `loses ${lost} Standing per Revenue: fails at the Revenue of turn ${failTurn}${failTurn <= s.finalTurn ? ' (before the game ends)' : ' (after the game ends)'}`
  }
  const rev = after ? `Revenue of turn ${revTurn}` : 'This Revenue'
  const basis = !o || stage === 'revenue_now' || stage === 'after_allocation' ? '' : ` IF Operation earns what the last ${recent.length > 1 ? 'two Revenues' : 'Revenue'} did (£${ref})`
  if (!o) h.headline = `${rev}: expenses £${exp.total}; the Company must earn £${nr.mustEarn.noLoans} to avoid loans and £${nr.mustEarn.keepStanding} to keep Standing (no earlier Revenue to compare).`
  else {
    const bal = o.balanceIn - o.calico
    const loans = o.loans ? `, ${o.loans} emergency loan${o.loans > 1 ? 's' : ''} (Debt ${c.debt}->${o.debtAfter})` : ''
    if (o.fails) h.headline = `${rev}${basis}: expenses £${o.expenses.total} vs Balance £${bal}${loans}: Standing ${c.standing} -> 0, THE COMPANY FAILS.`
    else if (lost > 0) h.headline = `${rev}${basis}: expenses £${o.expenses.total} vs Balance £${bal}${loans}${o.missedExpectations ? `, misses Expectation £${o.expectation}` : ''}: Standing ${c.standing} -> ${o.standingAfter}.`
    else h.headline = `${rev}${basis}: expenses £${o.expenses.total} vs Balance £${bal}: covered, Expectation £${o.expectation} met, Standing stays ${c.standing}.`
  }
  if (threat) h.regionThreat = threat
  h.nextRevenue = nr
  const trend = trendLines(s)
  if (trend.length) h.trend = trend
  h.you = youBlock(me)
  h.others = {
    leader: leader.id === seat ? 'you' : `${leader.name} ${leader.vp} VP, if it fails ${sgn(ex[leader.id]!.swing)}`,
    mostExposed: byExposure.filter((p) => ex[p.id]!.swing < -0.5).slice(0, 2).map((p) => `${p.name} ${sgn(ex[p.id]!.swing)}`),
    gainsFromFailure: byExposure.filter((p) => ex[p.id]!.swing > 0.5).map((p) => `${p.name} ${sgn(ex[p.id]!.swing)}`),
  }
  for (const k of ['mostExposed', 'gainsFromFailure']) if (!(h.others[k] as string[]).length) delete h.others[k]
  return h
}

function youBlock(me: Exposure): Obs {
  const y: Obs = { shares: me.shares, sharesVpIfLives: me.sharesIfLives, sharesVpIfFails: -me.sharesIfLives }
  if (me.workshops) y.uninvestedWorkshops = me.workshops // +1 VP each when it fails (not under Industry's Greed Condemned)
  if (me.shipyards) y.shipyards = me.shipyards // -1 VP each under Careless Shipbuilders
  if (me.lawTokens) y.lawTokens = me.lawTokens // -1 VP each under Parliament Exposed
  if (me.militaryPoints) y.officersCommandersTrophies = me.militaryPoints // half lost under Military Rebuked
  if (me.pensioners) y.pensionersAwaitingRetirement = `${me.pensioners} (final retirement, about +${me.retirementIfLives} VP, is skipped if it fails)`
  y.expectedSwingIfItFailsNowVp = me.swing
  y.worstCardSwingVp = me.worst
  return y
}

// ───────────────────────────── the scoreboard ─────────────────────────────
const looks = new Map<string, { ac: number; turn: number; vp: number[] }[]>()
/** Forget the remembered looks (tests; a new game with the same seed starts with a clean memory anyway because the action count restarts). */
export function resetLooks(): void {
  looks.clear()
}
/** VP of each seat at the previous time this seat looked (an earlier action count of the same game), or null. Records the current look. */
function vpAtLastLook(s: GameState, seat: PlayerId): { vp: number[]; turn: number } | null {
  const key = `${s.config.seed}|${s.config.scenario}|${s.players.length}|${seat}`
  let arr = looks.get(key)
  if (!arr) looks.set(key, (arr = []))
  // drop looks at this action count or later (a repeat within one decision, or a rewound / restarted game): what remains is strictly earlier
  while (arr.length && arr[arr.length - 1]!.ac >= s.actionCount) arr.pop()
  const prev = arr.length ? arr[arr.length - 1]! : null
  arr.push({ ac: s.actionCount, turn: s.turn, vp: s.players.map((p) => p.vp) })
  if (arr.length > 400) arr.splice(0, arr.length - 400)
  return prev ? { vp: prev.vp, turn: prev.turn } : null
}

export function scoreboard(s: GameState, seat: PlayerId, ex: Exposure[] = exposures(s)): Obs {
  const prev = vpAtLastLook(s, seat)
  const order = [...s.players].sort((a, b) => b.vp - a.vp || b.cash - a.cash || a.id - b.id)
  const me = s.players[seat]!
  const leader = order[0]!
  const second = order[1]
    const rows = order.map((p, i) => {
    const offices = (Object.keys(s.offices) as OfficeId[]).filter((o) => s.offices[o].holder === p.id).map((o) => OFFICE_DEFS[o].name)
    const prizes = s.prizes.map((pr, k) => (pr.includes(p.id) ? PRIZES[k]!.vp : null)).filter((x): x is number => x !== null)
    const row: Obs = {
      name: p.id === seat ? `${p.name} (YOU)` : p.name,
      vp: p.vp,
      cash: p.cash,
      shares: sharesOf(s, p.id),
      ent: enterprisesOf(s, p.id).length,
      offices: offices.length ? offices : undefined,
      power: publicPower(s, p.id, p.id === seat),
      votes: enterpriseVotes(s, p.id) || undefined,
      pensioners: ex[p.id]!.pensioners || undefined,
      prizeVp: prizes.length ? prizes.join('+') : undefined,
      gapToLeader: p.id === leader.id ? undefined : leader.vp - p.vp,
      gapToYou: p.id === seat ? undefined : p.vp - me.vp,
      ifCompanyFails: ex[p.id]!.swing,
      moved: prev && prev.vp[p.id] !== undefined && p.vp !== prev.vp[p.id] ? p.vp - prev.vp[p.id]! : undefined,
    }
    return row
  })
  const myEx = ex[seat]!
  const board: Obs = {
    leader: leader.id === seat ? 'you' : leader.name,
    leadOverSecond: second ? leader.vp - second.vp : 0,
    yourRank: order.findIndex((p) => p.id === seat) + 1,
    yourGapToLeader: leader.vp - me.vp,
    rows,
    yourShareAndRetirementVp: { ifCompanyLives: myEx.ifLives, ifItFails: myEx.ifFails },
  }
  if (prev) board.movedSince = prev.turn === s.turn ? 'your last look this turn' : `your last look (turn ${prev.turn})`
  return board
}

// ───────────────────────────── text for the top of a decision ─────────────────────────────
export function healthText(h: Obs): string {
  const L: string[] = []
  L.push(`COMPANY HEALTH: ${String(h.level).toUpperCase()}${h.chanceOfFailureByEndOfNextTurn ? ` (failure by the end of next turn: ${h.chanceOfFailureByEndOfNextTurn})` : ''}. ${h.headline}`)
  const st = h.standing as Obs
  const d = h.debt as Obs
  const nr = h.nextRevenue as Obs | undefined
  let line = `Standing ${st.now}/${st.of} (${st.stepsToFailure} step${st.stepsToFailure === 1 ? '' : 's'} from failure; Expectation £${st.expectationNow}); Debt ${d.now}/${d.of} (£${d.interestPerRevenue} a Revenue${d.weak ? ', weak' : ''}); Balance now £${h.balanceNow}.`
  if (nr) {
    const x = nr.expenses as Obs
    line += ` Expenses: debt £${x.debt} + armies £${x.armies} + ships £${x.ships}${x.shipsByZone ? ` (${x.shipsByZone})` : ''} = £${x.total}${nr.calico ? `; Calico Acts takes £${nr.calico} first` : ''}.`
    if (nr.mustEarn) line += ` Operation must earn £${nr.mustEarn.noLoans} to avoid loans, £${nr.mustEarn.keepStanding} to keep Standing.`
    if (nr.royalProtection) line += ' ' + nr.royalProtection + '.'
  }
  L.push(line)
  if (h.pace) L.push(`At this pace: ${h.pace}.`)
  if (h.regionThreat) L.push(`Threat: ${h.regionThreat}.`)
  if (h.trend) L.push(`Trend: ${(h.trend as string[]).join(' | ')}`)
  const y = h.you as Obs
  if (y) {
    const bits = [`${y.shares} Company share${y.shares === 1 ? '' : 's'} (${sgn(y.sharesVpIfLives)} VP if it lives, ${sgn(y.sharesVpIfFails)} if it fails)`]
    if (y.uninvestedWorkshops) bits.push(`${y.uninvestedWorkshops} workshop${y.uninvestedWorkshops > 1 ? 's' : ''} (+1 VP each if it fails)`)
    if (y.shipyards) bits.push(`${y.shipyards} shipyard${y.shipyards > 1 ? 's' : ''} (-1 VP each on one failure card)`)
    if (y.lawTokens) bits.push(`${y.lawTokens} law token${y.lawTokens > 1 ? 's' : ''} (-1 each on one card)`)
    if (y.officersCommandersTrophies) bits.push(`${y.officersCommandersTrophies} officers/Commanders/trophies (half lost on one card)`)
    if (y.pensionersAwaitingRetirement) bits.push(`pensioners ${y.pensionersAwaitingRetirement}`)
    L.push(`YOUR EXPOSURE: ${bits.join('; ')}. If it fails now: ${sgn(y.expectedSwingIfItFailsNowVp)} VP expected (worst ${sgn(y.worstCardSwingVp)}).`)
  }
  const o = h.others as Obs | undefined
  if (o) {
    const bits = [`leader ${o.leader}`]
    if (o.mostExposed) bits.push(`most exposed ${(o.mostExposed as string[]).join(', ')}`)
    if (o.gainsFromFailure) bits.push(`gain from failure ${(o.gainsFromFailure as string[]).join(', ')}`)
    L.push(`Others: ${bits.join('; ')}.`)
  }
  L.push('(The Company fails ONLY when Standing hits F; Debt never fails it, it only adds expenses. Loan turns cost Standing 2-3.)')
  return L.join('\n')
}

export function scoreboardText(b: Obs): string {
  const L: string[] = []
  const nth = (n: number) => `${n}${['st', 'nd', 'rd'][n - 1] ?? 'th'}`
  const lead = b.leader === 'you' ? `you lead by ${b.leadOverSecond}` : `${b.leader} leads${b.leadOverSecond ? ` by ${b.leadOverSecond}` : ''}; you are ${nth(b.yourRank)}, ${b.yourGapToLeader} behind`
  L.push(`SCOREBOARD (${lead}${b.movedSince ? `; "moved" = VP change since ${b.movedSince}` : ''}):`)
  for (const [i, r] of (b.rows as Obs[]).entries()) {
    const bits = [`${r.vp} VP`, `£${r.cash}`, `shares ${r.shares}`, `enterprises ${r.ent}`, `power ${r.power}`]
    if (r.votes) bits.push(`votes ${r.votes}`)
    if (r.offices) bits.push((r.offices as string[]).join('/'))
    if (r.prizeVp) bits.push(`prizes ${r.prizeVp}`)
    if (r.pensioners) bits.push(`${r.pensioners} pensioner${r.pensioners > 1 ? 's' : ''}`)
    const gap = r.gapToLeader ? `-${r.gapToLeader} to leader` : 'leader'
    const vs = r.gapToYou === undefined ? '' : `, ${sgn(r.gapToYou)} vs you`
    const mv = r.moved ? `, moved ${sgn(r.moved)}` : ''
    L.push(`${i + 1}. ${r.name}: ${bits.join(', ')} | ${gap}${vs}${mv} | if Company fails ${sgn(r.ifCompanyFails)}`)
  }
  const s = b.yourShareAndRetirementVp as Obs
  L.push(`Your share and retirement VP at scoring: ${s.ifCompanyLives} if the Company lives, ${s.ifItFails} if it fails.`)
  return L.join('\n')
}

/** Both blocks as text for the top of a decision. */
export function companyAndScoreText(s: GameState, seat: PlayerId): string {
  const ex = exposures(s)
  return healthText(companyHealth(s, seat, ex)) + '\n\n' + scoreboardText(scoreboard(s, seat, ex))
}
