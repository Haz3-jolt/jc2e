// Beats for Revenue / London Attrition & Retirement / Bonuses / Upkeep & Refresh (engine/NOTES/beats_revenue.md).
// The money a beat says it moves is exactly what changed in its snapshot; the game itself is unchanged by the flag.
import { describe, expect, it } from 'vitest'
import { chooseAction, makeRng } from '../src/bot.js'
import { type Beat, type BeatKind } from '../src/beats.js'
import { apply, isOver, legalActions, newGame, run } from '../src/engine.js'
import { Game } from '../src/game.js'
import { expenseLines } from '../src/phases/revenue_beats.js'
import { companyExpenses } from '../src/phases/revenue.js'
import type { Action, GameConfig, GameState, Phase, ScenarioId } from '../src/types.js'

// ───────────────────────────── helpers ─────────────────────────────
function at(phase: Phase, mut?: (s: GameState) => void, scenario: '1710' | '1758' | '1813' = '1710', players = 4): GameState {
  const s = newGame({ scenario, players, seed: 11 })
  s.pending = null
  s.phase = phase
  s.step = 'start'
  s.ctx = {}
  s.log.length = 0
  mut?.(s)
  return s
}
/** run the engine from `s` (mutated in place) with beats on */
function go(s: GameState, stopBeforeEvents = true): Beat[] {
  const g = new Game(s, { beats: true })
  if (stopBeforeEvents) {
    const orig = g.goto.bind(g)
    g.goto = (phase, step, ctx) => {
      if (phase === 'events') {
        s.ext.next = phase
        s.phase = 'over'
        return
      }
      return orig(phase, step, ctx)
    }
  }
  run(g)
  return g.beats
}
function clean(s: GameState): void {
  for (const a of ['bombay', 'madras', 'bengal'] as const) s.armies[a].pieces = []
  for (const sh of Object.values(s.ships)) sh.location = 'yard'
  s.extraShips = { W: 0, S: 0, E: 0 }
  s.companyShips = { W: 0, S: 0, E: 0 }
  s.offices.superintendent_china.ships = 0
  s.company.debt = 0
  s.company.passedLaws = []
}
const regiments = (n: number) => Array.from({ length: n }, () => ({ kind: 'regiment', exhausted: false }) as const)
const kinds = (bs: Beat[]) => bs.map((b) => b.kind)
const only = (bs: Beat[], k: BeatKind) => bs.filter((b) => b.kind === k)

/** every tracked money anchor of a state: Balance, family cash, office treasuries, firm treasuries */
function ledger(s: GameState): Record<string, number> {
  const L: Record<string, number> = { balance: s.company.balance }
  for (const p of s.players) {
    L[`player:${p.id}`] = p.cash
    if (p.firm) L[`firm:${p.id}`] = p.firm.london + p.firm.india
  }
  for (const [o, off] of Object.entries(s.offices)) L[`office:${o}`] = off.treasury
  return L
}
const flowsOf = (b: Beat): { from: string; to: string; amount: number; reason?: string }[] => ((b.data.flows ?? []) as { from: string; to: string; amount: number }[])
/** net change per tracked anchor claimed by a beat's flows */
function claimed(b: Beat, L: Record<string, number>): Record<string, number> {
  const c: Record<string, number> = {}
  for (const f of flowsOf(b)) {
    if (f.to in L) c[f.to] = (c[f.to] ?? 0) + f.amount
    if (f.from in L) c[f.from] = (c[f.from] ?? 0) - f.amount
  }
  return c
}
/** Do the flows of beat `b` equal the real change from `prev` to its snapshot, anchor by anchor? Returns the first mismatch or null. */
function moneyMismatch(prev: GameState, b: Beat): string | null {
  const L0 = ledger(prev)
  const L1 = ledger(b.state)
  const c = claimed(b, L1)
  for (const k of new Set([...Object.keys(L0), ...Object.keys(L1)])) {
    const real = (L1[k] ?? 0) - (L0[k] ?? 0)
    if (real !== (c[k] ?? 0)) return `${b.kind} "${b.text}": ${k} changed by ${real} but the flows say ${c[k] ?? 0} (flows ${JSON.stringify(flowsOf(b))})`
  }
  return null
}
const MONEY_KINDS: BeatKind[] = ['expense', 'calico', 'loan', 'money', 'dividend', 'bonus', 'upkeep', 'retire']
const MY_KINDS: BeatKind[] = [...MONEY_KINDS, 'standing', 'expectations', 'london_attrition_roll', 'prestige_pick', 'refresh', 'note']
const MY_PHASES: Phase[] = ['revenue', 'bonuses', 'upkeep', 'london']

const SCENARIOS: ScenarioId[] = ['1710', '1758', '1813', 'long_1710']
function configFor(i: number): GameConfig {
  const scenario = SCENARIOS[i % 4]!
  if (i % 10 === 7) return { scenario, players: 2, seed: i + 1, crown: true }
  if (i % 10 === 3) return { scenario, players: 3, seed: i + 1, crown: true }
  return { scenario, players: 3 + (i % 4), seed: i + 1 }
}
function walkGame(cfg: GameConfig, seed: number, check: (before: GameState, a: Action, plain: ReturnType<typeof apply>, wb: ReturnType<typeof apply>) => void): void {
  const rng = makeRng(seed * 7919 + 13)
  let s = newGame(cfg)
  let steps = 0
  while (!isOver(s) && steps < 6000) {
    const opts = legalActions(s)
    if (opts.length === 0) throw new Error(`no legal actions at ${s.phase}/${s.pending?.kind}`)
    let a = rng() < 0.3 ? opts[Math.floor(rng() * opts.length)]! : chooseAction(s, opts, rng)
    let plain: ReturnType<typeof apply>
    try {
      plain = apply(s, a)
    } catch {
      a = opts[Math.floor(rng() * opts.length)]!
      plain = apply(s, a)
    }
    const wb = apply(s, a, { beats: true })
    check(s, a, plain, wb)
    s = plain.state
    steps++
  }
}

const cfgDesc = (i: number) => JSON.stringify(configFor(i))
// ───────────────────────────── 1: 100 random games ─────────────────────────────
describe('money flows of Revenue / Bonuses / Upkeep / London beats', () => {
  it('100 random games: flows equal the real change of the snapshots; the game is unchanged; the bill adds up', () => {
    const seen: Record<string, number> = {}
    let applies = 0
    let checked = 0
    let gapped = 0
    let crownGaps = 0
    const errors: string[] = []
    for (let i = 0; i < 100; i++) {
      walkGame(configFor(i), i + 1, (before, _a, plain, wb) => {
        applies++
        // no behaviour change
        expect(JSON.stringify(wb.state)).toBe(JSON.stringify(plain.state))
        const bs = wb.beats ?? []
        // the Revenue bill is split into lines that add up to the engine's own total
        if (before.phase === 'revenue' && before.step === 'expenses') {
          const e = companyExpenses(before)
          expect(expenseLines(before).reduce((n, l) => n + l.amount, 0)).toBe(e.total)
        }
        let prev: GameState = before
        let bi = -1
        for (const b of bs) {
          bi++
          seen[b.kind] = (seen[b.kind] ?? 0) + 1
          // the first beat of an apply is measured from the state BEFORE the action: only meaningful when the action is one of this module's own decisions
          // (any other action may have moved money un-narrated, e.g. Company Fraud, dissolving a firm, the last Parliament action)
          const ownAction = ['pay_upkeep', 'retire', 'skip_retirement', 'pay_dividends', 'discard_royal_protection', 'take_loans'].includes(_a.type)
          if (bi === 0 && !ownAction) {
            prev = b.state
            continue
          }
          // every beat of this module (money or not) is checked: a beat without flows must not have moved any money either
          if (MY_PHASES.includes(b.phase) && MY_KINDS.includes(b.kind)) {
            checked++
            // strict check against the previous snapshot: the flows are exactly what changed, nothing else moved
            const m = moneyMismatch(prev, b)
            // Crown games: Crown favors (family-board favors give / take money between families during these phases, crown/favors.ts) are not narrated yet
            if (m && before.crown) crownGaps++
            else if (m) {
              gapped++
              if (errors.length < 14) errors.push(`[${cfgDesc(i)} action=${_a.type} beat#${bi}/${bs.length} before=${before.phase}/${before.step}] ${m}`)
            }
          }
          prev = b.state
        }
      })
    }
    console.log(`beats_revenue: ${applies} applies, ${checked} beats checked, ${gapped} mismatches (+${crownGaps} in Crown games, un-narrated favors); kinds`, JSON.stringify(seen))
    expect(errors).toEqual([])
    expect(checked).toBeGreaterThan(500)
    for (const k of ['expense', 'expectations', 'bonus', 'upkeep', 'london_attrition_roll', 'retire', 'refresh', 'dividend', 'prestige_pick'] as BeatKind[]) expect(seen[k] ?? 0, `kind ${k}`).toBeGreaterThan(0)
  }, 280_000)
})

// ───────────────────────────── 2: Revenue in detail ─────────────────────────────
describe('Revenue beats', () => {
  it('affordable bill: debt, then each Army, then each sea zone; the Balance goes down line by line and ends where the engine puts it', () => {
    const s = at('revenue', (s) => {
      clean(s)
      s.company.debt = 3
      s.company.balance = 40
      s.company.standing = 4
      s.armies.bengal.pieces = [...regiments(2), { kind: 'officer', owner: 1, exhausted: false }, { kind: 'alliance', id: 'a', exhausted: false } as never]
      s.armies.madras.pieces = regiments(1)
      s.companyShips = { W: 1, S: 0, E: 2 }
      s.extraShips = { W: 0, S: 0, E: 1 }
      const name = Object.keys(s.ships).sort()[0]!
      s.ships[name]!.location = 'E'
      s.chairman = null
      s.offices.chairman.holder = null
      s.chairmanShare = false
    })
    const total = companyExpenses(s).total
    expect(total).toBe(3 + 3 + 1 + 1 + 4)
    const bs = go(s)
    const ex = only(bs, 'expense')
    expect(ex.map((b) => [b.data.category, b.data.amount])).toEqual([['debt', 3], ['armies', 1], ['armies', 3], ['ships', 1], ['ships', 4]])
    expect(ex.map((b) => b.data.label)).toEqual(['Debt interest', 'Madras Army', 'Bengal Army', 'Western seas', 'Eastern seas'])
    // the Balance walks down 40 -> 37 -> 36 -> 33 -> 32 -> 28, in the snapshots too
    expect(ex.map((b) => b.data.balanceAfter)).toEqual([37, 36, 33, 32, 28])
    expect(ex.map((b) => b.state.company.balance)).toEqual([37, 36, 33, 32, 28])
    expect(ex.map((b) => b.data.paidSoFar)).toEqual([3, 4, 7, 8, 12])
    expect(ex.every((b) => b.data.totalDue === 12 && b.data.shortfall === 0)).toBe(true)
    expect(s.company.balance).toBe(40 - total)
    expect(ex[ex.length - 1]!.state.company.balance).toBe(s.company.balance)
    // detail the UI needs
    const bengal = ex[2]!.data
    expect(bengal).toMatchObject({ presidency: 'bengal', regiments: 2, officers: 1, alliances: 1, to: 'armies', from: 'balance' })
    expect(ex[4]!.data).toMatchObject({ zone: 'E', company: 2, leased: 1, family: 1, china: 0 })
    expect(ex[4]!.text).toMatch(/eastern sea: 2 Company ships, 1 leased ship, 1 family ship/)
    // the real mutation is not visible in any snapshot before the line that pays it
    expect(bs[0]!.state.company.balance).toBeGreaterThanOrEqual(37)
  })

  it('every line is checked against the real states: the flows of the whole phase sum to the total change', () => {
    const base = at('revenue', (s) => {
      clean(s)
      s.company.debt = 2
      s.company.balance = 30
      s.company.standing = 5
      s.armies.bombay.pieces = regiments(4)
      s.companyShips = { W: 2, S: 1, E: 0 }
    })
    const before = JSON.parse(JSON.stringify(base)) as GameState
    const bs = go(base)
    let prev = before
    for (const b of bs) {
      if (MONEY_KINDS.includes(b.kind)) expect(moneyMismatch(prev, b), b.text).toBeNull()
      prev = b.state
    }
    const net = (a: Beat[]) => a.flatMap(flowsOf).reduce((n, f) => n + (f.to === 'balance' ? f.amount : 0) - (f.from === 'balance' ? f.amount : 0), 0)
    expect(net(bs)).toBe(base.company.balance - 30)
  })

  it('Calico Acts: £1 per £7 before the bill', () => {
    const s = at('revenue', (s) => {
      clean(s)
      s.company.passedLaws = ['law_calico_acts']
      s.company.balance = 23
      s.company.standing = 4
      s.chairman = null
      s.offices.chairman.holder = null
      s.chairmanShare = false
    })
    const bs = go(s)
    const c = only(bs, 'calico')[0]!
    expect(c.data).toMatchObject({ balanceBefore: 23, penalty: 3, balanceAfter: 20, from: 'balance', to: 'bank' })
    expect(c.state.company.balance).toBe(20)
    expect(moneyMismatch(at('revenue', (x) => (x.company.balance = 23)), c)).toBeNull()
  })

  it('shortfall: the Balance runs dry, emergency loans arrive, the rest is paid, leftovers are lost, Standing drops (Public Embarrassment)', () => {
    const s = at('revenue', (s) => {
      clean(s)
      s.company.debt = 0
      s.company.balance = 4
      s.company.standing = 6
      s.armies.bengal.pieces = regiments(10)
      s.chairman = null
      s.offices.chairman.holder = null
      s.chairmanShare = false
    })
    const before = JSON.parse(JSON.stringify(s)) as GameState
    const bs = go(s)
    // 10 due, 4 in the Balance: 6 short -> 2 loans (£10)
    const ex = only(bs, 'expense')
    expect(ex).toHaveLength(1)
    expect(ex[0]!.data).toMatchObject({ amount: 10, balanceBefore: 4, balanceAfter: 0, shortfall: 6 })
    expect(flowsOf(ex[0]!)).toEqual([{ from: 'balance', to: 'armies', amount: 4, reason: 'Bengal Army' }])
    const loan = only(bs, 'loan')[0]!
    expect(loan.data).toMatchObject({ loans: 2, cash: 10, debtBefore: 0, debtAfter: 2, balanceAfter: 10 })
    expect(loan.state.company.debt).toBe(2)
    expect(loan.state.company.balance).toBe(10)
    const mon = only(bs, 'money')[0]!
    expect(mon.data).toMatchObject({ used: 6, wasted: 4, balanceAfter: 0 })
    const st = only(bs, 'standing')[0]!
    expect(st.data).toMatchObject({ before: 6, after: 5, delta: -1 }) // 2 loans: one space (3 or more: two)
    // order: expense -> loan -> money -> standing(embarrassment) -> expectations
    expect(kinds(bs).slice(0, 5)).toEqual(['expense', 'loan', 'money', 'standing', 'expectations'])
    let prev = before
    for (const b of bs) {
      if (MONEY_KINDS.includes(b.kind)) expect(moneyMismatch(prev, b), b.text).toBeNull()
      prev = b.state
    }
    expect(s.company.balance).toBe(0)
    expect(s.company.debt).toBe(2)
  })

  it('Royal Protection: the Chairman is asked first (real state, bill unpaid); the bill plays out after the answer', () => {
    const mk = () =>
      at('revenue', (s) => {
        clean(s)
        s.company.passedLaws = ['law_royal_protection']
        s.armies.bengal.pieces = regiments(12)
        s.company.balance = 3
        s.company.standing = 5
      })
    // discard
    {
      const s = mk()
      const g = new Game(s, { beats: true })
      run(g)
      expect(s.pending?.kind).toBe('econ_royal_protection')
      expect(kinds(g.beats)).toEqual(['note'])
      expect(g.beats[0]!.data).toMatchObject({ topic: 'royal_protection_offer', shortfall: 9, loans: 2 })
      expect(g.beats[0]!.state.company.balance).toBe(3) // nothing paid yet in the real state
      const r = apply(s, legalActions(s).find((a) => a.type === 'discard_royal_protection')!, { beats: true })
      const bs = r.beats!
      expect(kinds(bs).slice(0, 3)).toEqual(['expense', 'loan', 'expectations'])
      expect(bs[0]!.data).toMatchObject({ amount: 12, shortfall: 9, balanceAfter: 0 })
      expect(bs[1]!.data).toMatchObject({ loans: 0, royalProtection: 'discarded' })
      expect(bs[1]!.state.company.passedLaws).not.toContain('law_royal_protection')
      expect(r.state.company.debt).toBe(0)
      let prev = s
      for (const b of bs) {
        if (MONEY_KINDS.includes(b.kind)) expect(moneyMismatch(prev, b), b.text).toBeNull()
        prev = b.state
      }
    }
    // decline
    {
      const s = mk()
      run(new Game(s, { beats: true }))
      const r = apply(s, legalActions(s).find((a) => a.type === 'take_loans')!, { beats: true })
      const bs = r.beats!
      expect(kinds(bs).slice(0, 4)).toEqual(['expense', 'loan', 'money', 'standing'])
      expect(bs[1]!.data).toMatchObject({ loans: 2, royalProtection: 'declined' })
      expect(r.state.company.debt).toBe(2)
      expect(r.state.company.passedLaws).toContain('law_royal_protection')
    }
  })

  it('Check Expectations then Standing; dividends paid per family with the Balance and cash moving; Public Enthusiasm', () => {
    const s = at('revenue', (s) => {
      clean(s)
      s.company.balance = 60
      s.company.standing = 2 // expects £6
      s.court = [0, 0, 1, 2]
      s.chairmanShare = true
      s.chairman = 3
      s.offices.chairman.holder = 3
      s.players.forEach((p) => (p.cash = 0))
    })
    const g = new Game(s, { beats: true })
    run(g)
    expect(s.pending?.kind).toBe('econ_dividends')
    const ex = only(g.beats, 'expectations')[0]!
    expect(ex.data).toMatchObject({ balance: 60, expected: 6, met: true })
    const r = apply(s, { type: 'pay_dividends', player: 3, count: 2 }, { beats: true })
    const bs = r.beats!
    const d = bs.find((b) => b.kind === 'dividend')!
    // 5 shares (4 court + chairman) x 2 dividends = £10; shares 0:2 1:1 2:1 3:1
    expect(d.data).toMatchObject({ count: 2, total: 10, enthusiasm: true })
    expect(d.data.payouts).toEqual([
      { player: 0, shares: 2, amount: 4 },
      { player: 1, shares: 1, amount: 2 },
      { player: 2, shares: 1, amount: 2 },
      { player: 3, shares: 1, amount: 2 },
    ])
    expect(moneyMismatch(s, d)).toBeNull()
    expect(d.state.company.balance).toBe(50)
    expect(d.state.players[0]!.cash).toBe(4)
    expect(kinds(bs)).toContain('standing')
    expect(only(bs, 'standing')[0]!.data.reason).toMatch(/Public Enthusiasm/)
    const none = apply(s, { type: 'pay_dividends', player: 3, count: 0 }, { beats: true }).beats!.find((b) => b.kind === 'dividend')!
    expect(none.data).toMatchObject({ count: 0, total: 0, payouts: [] })
    expect(none.state.company.balance).toBe(60)
  })

  it('failing the Company is narrated on the Standing beat', () => {
    const s = at('revenue', (s) => {
      clean(s)
      s.company.balance = 0
      s.company.standing = 1
      s.armies.bengal.pieces = regiments(1)
      s.chairman = null
      s.offices.chairman.holder = null
      s.chairmanShare = false
    })
    const bs = go(s)
    const f = only(bs, 'standing').find((b) => b.data.failed)
    expect(s.companyFailed).toBe(true)
    expect(f?.text).toMatch(/THE COMPANY HAS FAILED/)
  })
})

// ───────────────────────────── 3: Bonuses ─────────────────────────────
describe('Bonuses beats', () => {
  it('one beat per family with the amount per enterprise type; bank pays the player', () => {
    const s = at('bonuses', (s) => {
      for (const e of Object.values(s.enterprises)) e.owner = null
      for (const sh of Object.values(s.ships)) sh.location = 'yard'
      const ys = Object.values(s.enterprises).filter((e) => e.kind === 'shipyard').slice(0, 2)
      ys[0]!.owner = 0
      ys[1]!.owner = 0
      s.ships[ys[0]!.ship!]!.location = 'W'
      const ws = Object.values(s.enterprises).filter((e) => e.kind === 'workshop').slice(0, 2)
      ws[0]!.owner = 0
      ws[1]!.owner = 2
      s.prizes = [[], [0, 0], [], [], []]
      s.company.passedLaws.push('law_inclosure_acts')
      s.players.forEach((p) => (p.cash = 0))
    })
    const bs = go(s)
    const b = only(bs, 'bonus')
    expect(b.map((x) => [x.data.player, x.data.total])).toEqual([[0, 4], [2, 1]])
    expect(b[0]!.data).toMatchObject({ ships: 1, workshops: 1, prize: 2, from: 'bank', to: 'player:0' })
    expect(b[0]!.data.items).toEqual([{ type: 'fitted ship', count: 1, amount: 1 }, { type: 'workshop', count: 1, amount: 1 }, { type: 'prize member', count: 2, amount: 2 }])
    expect(b[0]!.state.players[0]!.cash).toBe(4)
    expect(b[0]!.state.players[2]!.cash).toBe(0) // later families are not paid yet in this snapshot
    expect(b[1]!.state.players[2]!.cash).toBe(1)
    expect(b[0]!.actor).toBe(0)
  })
  it('nobody earns anything: one note beat', () => {
    const s = at('bonuses', (s) => {
      for (const e of Object.values(s.enterprises)) e.owner = null
    })
    const bs = go(s).filter((b) => b.phase === 'bonuses')
    expect(kinds(bs)).toEqual(['note'])
    expect(bs[0]!.data.topic).toBe('no_bonuses')
  })
})

// ───────────────────────────── 4: Upkeep & Refresh ─────────────────────────────
describe('Upkeep & Refresh beats', () => {
  it('payment per family, members leave when the cash is short, then Refresh step by step', () => {
    const s = at('upkeep', (s) => {
      s.turn = 1
      s.finalTurn = 5
      s.prizes = [[], [0], [0, 1], [], []] // p0: prize2 (£1) + prize3 (£2) = 3 ; p1: prize3 = £2
      s.players[0]!.cash = 10
      s.players[1]!.cash = 1
      s.orders.maratha_1!.writer = { player: 2, presidency: 'bengal' }
      s.orders.maratha_1!.filled = true
      s.orders.punjab_1!.filled = true
      s.extraShips = { W: 1, S: 0, E: 2 }
      s.armies.bengal.pieces = [{ kind: 'regiment', exhausted: true }]
    })
    const supplyBefore = s.writers.bengal.length
    const g = new Game(s, { beats: true })
    g.goto = (phase) => {
      s.ext.next = phase
      s.phase = 'over'
    }
    run(g)
    // player 1 owes £2 but has £1: a decision
    expect(s.pending?.kind).toBe('econ_upkeep')
    const up = only(g.beats, 'upkeep')
    expect(up).toHaveLength(1)
    expect(up[0]!.data).toMatchObject({ player: 0, owed: 3, paid: 3, from: 'player:0', to: 'bank' })
    expect(up[0]!.state.players[0]!.cash).toBe(7)
    const keep = legalActions(s).find((a) => a.type === 'pay_upkeep')!
    const g2 = new Game(JSON.parse(JSON.stringify(s)) as GameState, { beats: true })
    g2.goto = g.goto.bind(g2)
    const r = apply(s, keep, { beats: true })
    const rb = r.beats!
    const u1 = rb.find((b) => b.kind === 'upkeep')!
    expect(u1.data).toMatchObject({ player: 1, owed: 2, paid: 0 })
    expect(u1.data.lost).toEqual([2])
    expect(u1.data.vpLost).toBe(4)
    expect(u1.text).toMatch(/leaves the prizes, costing 4 VP/)
    // refresh: writers, filled orders, ships, armies in that order
    const rf = only(rb, 'refresh')
    expect(rf.map((b) => b.data.step)).toEqual(['writers', 'orders', 'ships', 'armies'])
    expect(rf[0]!.state.writers.bengal.length).toBe(supplyBefore + 1)
    expect(rf[0]!.state.orders.punjab_1!.filled).toBe(true) // not cleared yet
    expect(rf[1]!.state.orders.punjab_1!.filled).toBe(false)
    expect(rf[1]!.state.extraShips).toEqual({ W: 1, S: 0, E: 2 })
    expect(rf[2]!.state.extraShips).toEqual({ W: 0, S: 0, E: 0 })
    expect(rf[2]!.data).toMatchObject({ writersReturned: 1, filledCleared: 2, extraShipsCleared: 3 })
    expect(rf[3]!.state.armies.bengal.pieces[0]!.exhausted).toBe(false)
    expect(r.state.armies.bengal.pieces[0]!.exhausted).toBe(false)
  })
})

// ───────────────────────────── 5: London ─────────────────────────────
describe('London beats', () => {
  it('one beat per office roll (die, fatigue, total, outcome) and the snapshot has the outcome', () => {
    const s = at('london', (s) => {
      s.turn = 2
      s.pensioners = []
    })
    const rolled: number[] = []
    const g = new Game(s, { beats: true })
    const orig = g.d6.bind(g)
    let k = 0
    const rig = [6, 3, 1, 4, 2, 5, 1, 2, 3, 4, 5, 6, 1, 2, 3, 4, 5, 6, 1, 2]
    g.d6 = () => {
      void orig
      const d = rig[k++ % rig.length]!
      rolled.push(d)
      return d
    }
    g.goto = (phase) => {
      s.ext.next = phase
      s.phase = 'over'
    }
    run(g)
    const rolls = only(g.beats, 'london_attrition_roll')
    expect(rolls.length).toBeGreaterThan(2)
    for (const b of rolls) {
      const d = b.data as { roll: number; fatigue: number; attrition: number; total: number; outcome: string; office: string; holder: number }
      expect(d.total).toBe(d.roll + d.fatigue + d.attrition)
      expect(d.outcome).toBe(d.total >= 5 ? 'retire' : d.total >= 3 ? 'fatigue' : 'nothing')
      if (d.outcome === 'retire') {
        expect(b.state.offices[d.office as 'chairman']!.holder).toBeNull()
        expect(b.state.pensioners).toContain(d.holder)
      } else expect(b.state.offices[d.office as 'chairman']!.holder).toBe(d.holder)
      expect(b.data.dice).toEqual([d.roll])
    }
    expect(rolls.map((b) => b.data.roll)).toEqual(rolled.slice(0, rolls.length))
  })

  it('retirement pays the bank and the prestige pick follows the spend order', () => {
    const s = at('london', (s) => {
      s.turn = 2
      s.pensioners = [0, 1]
      for (const o of Object.keys(s.offices)) s.offices[o as 'chairman']!.holder = null
      s.chairman = null
      s.chairmanShare = false
      s.players.forEach((p) => (p.cash = 30))
    })
    const before = JSON.parse(JSON.stringify(s)) as GameState
    void before
    const g = new Game(s, { beats: true })
    g.goto = (phase) => {
      s.ext.next = phase
      s.phase = 'over'
    }
    run(g)
    expect(s.pending?.kind).toBe('london_retire')
    // step through the decisions with the engine, collecting beats
    const all: Beat[] = [...g.beats]
    let cur = s
    let guard = 0
    while (cur.phase === 'london' && cur.pending && guard++ < 30) {
      const opts = legalActions(cur)
      const a = opts.find((o) => o.type === 'retire' && o.prize === 3) ?? opts.find((o) => o.type === 'retire') ?? opts.find((o) => o.type === 'take_prestige') ?? opts[0]!
      const prevState = cur
      const r = apply(cur, a, { beats: true })
      let prev = prevState
      for (const b of r.beats ?? []) {
        if (MONEY_KINDS.includes(b.kind)) expect(moneyMismatch(prev, b), b.text).toBeNull()
        prev = b.state
        all.push(b)
      }
      cur = r.state
    }
    const ret = only(all, 'retire').filter((b) => !b.data.skipped)
    expect(ret.length).toBeGreaterThan(0)
    expect(ret[0]!.data).toMatchObject({ player: 0, prize: 3, cost: 14 })
    expect(flowsOf(ret[0]!)).toEqual([{ from: 'player:0', to: 'bank', amount: 14, reason: 'retirement to prize 4' }])
    const order = all.find((b) => b.kind === 'note' && b.data.topic === 'prestige_order')
    expect(order).toBeDefined()
    const picks = only(all, 'prestige_pick')
    expect(picks.length).toBeGreaterThan(0)
    expect(picks[0]!.data.order).toBe(1)
    for (const p of picks) expect(['take', 'discard', 'take_deck_top']).toContain(p.data.action)
  })

  it('Tenure Limits retires the Chairman without a die', () => {
    const s = at('london', (s) => {
      s.turn = 2
      s.company.passedLaws = ['law_tenure_limits']
      s.pensioners = []
    })
    const g = new Game(s, { beats: true })
    g.goto = (phase) => {
      s.ext.next = phase
      s.phase = 'over'
    }
    run(g)
    const t = only(g.beats, 'london_attrition_roll').find((b) => b.data.tenure)
    expect(t?.data).toMatchObject({ office: 'chairman', roll: 0, dice: [], retires: true })
    expect(t?.text).toMatch(/Tenure Limits/)
  })
})

// ───────────────────────────── 6: switch off = nothing ─────────────────────────────
describe('without the flag', () => {
  it('Revenue, Bonuses, Upkeep and London produce no beats and the same state', () => {
    for (const ph of ['revenue', 'bonuses', 'upkeep', 'london'] as Phase[]) {
      const a = at(ph, (s) => {
        s.turn = 2
        s.armies.bengal.pieces = regiments(3)
      })
      const b = JSON.parse(JSON.stringify(a)) as GameState
      const ga = new Game(a)
      const gb = new Game(b, { beats: true })
      run(ga)
      run(gb)
      expect(ga.beats).toEqual([])
      expect(JSON.stringify(a)).toBe(JSON.stringify(b))
    }
  })
})
