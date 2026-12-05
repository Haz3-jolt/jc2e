// Beats for the Company Operation (src/ops/*, engine/NOTES/beats_ops.md): the game is unchanged by them, every pound that moves is a reported flow
// that reconciles with the snapshots, texts are plain English, and the rigged rulebook examples narrate in the right order.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { chooseAction, makeRng } from '../src/bot.js'
import { BEAT_GROUP, type Beat, type Flow } from '../src/beats.js'
import { apply, isOver, legalActions, newGame } from '../src/engine.js'
import { Game } from '../src/game.js'
import { OP_UNITS } from '../src/ops/index.js'
import type { Action, GameConfig, GameState, ScenarioId } from '../src/types.js'
import { stateAt } from './helpers.js'

// ───────────────────────────── helpers ─────────────────────────────
afterEach(() => vi.restoreAllMocks())
/** Make Game.d6 return the scripted values in order (then `rest`). */
function dice(seq: number[], rest = 4) {
  const q = [...seq]
  vi.spyOn(Game.prototype, 'd6').mockImplementation(() => (q.length ? q.shift()! : rest))
}
const flowsOf = (b: Beat): Flow[] => (Array.isArray(b.data.flows) ? (b.data.flows as Flow[]) : [])
/** Value of a money anchor in a state (null = not a tracked pot: bank, debt, region:..., order:...). */
function anchorValue(s: GameState, a: string): number | null {
  if (a === 'balance') return s.company.balance
  const [k, id] = a.split(':') as [string, string]
  if (k === 'player') return s.players[Number(id)]?.cash ?? null
  if (k === 'office') return s.offices[id as keyof GameState['offices']]?.treasury ?? null
  if (k === 'firm') {
    const f = s.players[Number(id)]?.firm
    return f ? f.london + f.india : null
  }
  return null
}
/** All tracked pots of a state. */
function pots(s: GameState): Record<string, number> {
  const out: Record<string, number> = { balance: s.company.balance }
  for (const p of s.players) {
    out[`player:${p.id}`] = p.cash
    if (p.firm) out[`firm:${p.id}`] = p.firm.london + p.firm.india
  }
  for (const [o, off] of Object.entries(s.offices)) if (off.treasury) out[`office:${o}`] = off.treasury
  return out
}
const isOps = (b: Beat): boolean => BEAT_GROUP[b.kind] === 'operation' || (b.kind === 'debt' && b.phase === 'operation')

/** Problems in one apply's beats (empty = fine). `strictGaps` also reports money that moved without being reported. */
function audit(before: GameState, wb: ReturnType<typeof apply>, strictGaps: boolean, reconcile = true): string[] {
  const bad: string[] = []
  const beats = wb.beats ?? []
  let prev = before
  const total: Record<string, number> = {}
  for (const b of beats) {
    if (!isOps(b)) {
      prev = b.state
      continue
    }
    if (!b.text || /undefined|NaN|\[object|_[a-z]|\bplayer \d|\bnull\b/.test(b.text)) bad.push(`#${b.i} ${b.kind} text: ${b.text}`)
    const fl = flowsOf(b)
    const want: Record<string, number> = {}
    for (const f of fl) {
      if (!Number.isInteger(f.amount) || f.amount <= 0) bad.push(`#${b.i} ${b.kind} bad amount ${JSON.stringify(f)}`)
      if (f.from === f.to) bad.push(`#${b.i} ${b.kind} flow from == to ${JSON.stringify(f)}`)
      want[f.to] = (want[f.to] ?? 0) + f.amount
      want[f.from] = (want[f.from] ?? 0) - f.amount
      total[f.to] = (total[f.to] ?? 0) + f.amount
      total[f.from] = (total[f.from] ?? 0) - f.amount
    }
    // money of this beat reconciles with the snapshots
    if (!reconcile) {
      prev = b.state
      continue
    }
    const pb = pots(prev)
    const pa = pots(b.state)
    for (const a of new Set([...Object.keys(want), ...(strictGaps ? [...Object.keys(pb), ...Object.keys(pa)] : [])])) {
      if (anchorValue(b.state, a) === null && !(a in pa)) continue
      const d = (pa[a] ?? 0) - (pb[a] ?? 0)
      const w = want[a] ?? 0
      if (d !== w) bad.push(`#${b.i} ${b.kind}(${String(b.data.reason ?? b.data.topic ?? b.data.action ?? '')}) ${a}: state moved ${d}, flows say ${w}`)
    }
    if (b.kind === 'payout' && fl[0] && (b.data.from !== fl[0].from || b.data.to !== fl[0].to || b.data.amount !== fl[0].amount)) bad.push(`#${b.i} payout headline differs from flows[0]`)
    prev = b.state
  }
  return bad.slice(0, 6)
}

interface Walk {
  beatKinds: Map<string, number>
  topics: Map<string, number>
  reasons: Map<string, number>
  applies: number
  opApplies: number
  moneyBeats: number
  problems: string[]
  identityBreaks: string[]
}
const SCENARIOS: ScenarioId[] = ['1710', '1758', '1813', 'long_1710']
function configFor(i: number): GameConfig {
  const scenario = SCENARIOS[i % 4]!
  if (i % 10 === 7) return { scenario, players: 2, seed: i + 1, crown: true }
  if (i % 10 === 3) return { scenario, players: 3, seed: i + 1, crown: true }
  return { scenario, players: 3 + (i % 4), seed: i + 1 }
}
/** Play `n` bot-driven games applying every action with and without beats. */
function walkGames(n: number, strictGaps: (cfg: GameConfig) => boolean, w: Walk): void {
  for (let gi = 0; gi < n; gi++) {
    const cfg = configFor(gi)
    const rng = makeRng(gi * 7919 + 13)
    let s = newGame(cfg)
    let steps = 0
    while (!isOver(s) && steps < 6000) {
      const opts = legalActions(s)
      if (opts.length === 0) throw new Error(`no legal actions at ${s.phase}/${s.pending?.kind}`)
      let a: Action = rng() < 0.3 ? opts[Math.floor(rng() * opts.length)]! : chooseAction(s, opts, rng)
      let plain: ReturnType<typeof apply>
      try {
        plain = apply(s, a)
      } catch {
        a = opts[Math.floor(rng() * opts.length)]!
        plain = apply(s, a)
      }
      const wb = apply(s, a, { beats: true })
      w.applies++
      if (JSON.stringify(plain.state) !== JSON.stringify(wb.state) || JSON.stringify(plain.log) !== JSON.stringify(wb.log)) w.identityBreaks.push(`game ${gi} step ${steps} ${a.type}`)
      const opsBeats = (wb.beats ?? []).filter(isOps)
      if (opsBeats.length) {
        w.opApplies++
        for (const b of wb.beats ?? []) {
          w.beatKinds.set(b.kind, (w.beatKinds.get(b.kind) ?? 0) + 1)
          if (b.kind === 'op_effect') w.topics.set(String(b.data.topic), (w.topics.get(String(b.data.topic)) ?? 0) + 1)
          if (flowsOf(b).length) {
            w.moneyBeats++
            for (const f of flowsOf(b)) w.reasons.set(f.reason, (w.reasons.get(f.reason) ?? 0) + 1)
          }
        }
        for (const p of audit(s, wb, strictGaps(cfg), !cfg.crown)) w.problems.push(`game ${gi} step ${steps} (${a.type}): ${p}`)
        // whole-apply conservation: everything that moved between the start and the end of an apply that stayed inside Operation
        if (s.phase === 'operation' && wb.state.phase === 'operation' && strictGaps(cfg) && !(wb.beats ?? []).some((b) => b.phase !== 'operation')) {
          const tot: Record<string, number> = {}
          for (const b of wb.beats ?? []) for (const f of flowsOf(b)) ((tot[f.to] = (tot[f.to] ?? 0) + f.amount), (tot[f.from] = (tot[f.from] ?? 0) - f.amount))
          const p0 = pots(s)
          const p1 = pots(wb.state)
          for (const a2 of new Set([...Object.keys(p0), ...Object.keys(p1)])) {
            if (a2.startsWith('firm:')) continue // firm pots also change in London / Revenue code
            const d = (p1[a2] ?? 0) - (p0[a2] ?? 0)
            if (d !== (tot[a2] ?? 0)) w.problems.push(`game ${gi} step ${steps} (${a.type}): whole apply: ${a2} moved ${d} but beats report ${tot[a2] ?? 0}`)
          }
        }
      }
      s = plain.state
      steps++
    }
  }
}
const newWalk = (): Walk => ({ beatKinds: new Map(), topics: new Map(), reasons: new Map(), applies: 0, opApplies: 0, moneyBeats: 0, problems: [], identityBreaks: [] })

// ───────────────────────────── 100 random games ─────────────────────────────
describe('operation beats over 100 random games', () => {
  const w = newWalk()
  it('beats on/off give byte-identical states and logs; money reconciles with the snapshots', () => {
    // Crown games move money in code outside src/ops (crown/*): per-flow checks still apply there, "unreported movement" checks do not
    walkGames(100, (cfg) => !cfg.crown, w)
    console.log(
      `ops beats: ${w.applies} applies (${w.opApplies} with operation beats, ${w.moneyBeats} money beats); kinds ${JSON.stringify(Object.fromEntries(w.beatKinds))}; topics ${JSON.stringify(Object.fromEntries(w.topics))}; reasons ${JSON.stringify(Object.fromEntries(w.reasons))}`,
    )
    expect(w.identityBreaks).toEqual([])
    expect(w.problems.slice(0, 8)).toEqual([])
  }, 600_000)
  it('the random games exercise every family of operation beat', () => {
    for (const k of ['trade_roll', 'trade_fill', 'payout', 'deploy_start', 'deploy_roll', 'administer_roll'] as const) expect(w.beatKinds.get(k) ?? 0, k).toBeGreaterThan(0)
    for (const r of ['trade_dice', 'order_filled', 'president_bonus', 'writer_pay', 'allocation', 'loot', 'governor_pay']) expect(w.reasons.get(r) ?? 0, r).toBeGreaterThan(0)
    expect(w.topics.size).toBeGreaterThan(3)
  })
})

// ───────────────────────────── rulebook examples, rigged ─────────────────────────────
const IDX = { bombay: 4, madras: 5, bengal: 6 } as const
function op(pres: keyof typeof IDX, mutate: (s: GameState) => void = () => {}): GameState {
  return stateAt({}, 'operation', 'run', (s) => {
    s.ctx = { idx: IDX[pres], sub: {} }
    mutate(s)
  })
}
const act = (s: GameState, a: { type: string; [k: string]: unknown }): ReturnType<typeof apply> => apply(s, { ...a, player: s.pending!.player! } as Action, { beats: true })
const clearMap = (s: GameState) => {
  for (const o of Object.values(s.orders)) (o.closed = false, (o.filled = false), (o.writer = null))
}
const kinds = (bs: Beat[] | undefined) => (bs ?? []).map((b) => (b.kind === 'op_effect' ? `op:${String(b.data.topic)}` : b.kind))

describe('Trade beats (rules p21 example: Madras trades in 3 regions with 4 ships)', () => {
  it('spend -> dice -> writers placed -> each order pays the Balance -> President -> writers', () => {
    let s = op('madras', (s) => {
      clearMap(s)
      s.extraShips.S = 3
      s.offices.president_madras.treasury = 6
    })
    const pres = s.offices.president_madras.holder!
    s.writers.madras = [pres, 1 === pres ? 2 : 1, 1 === pres ? 2 : 1]
    const other = s.writers.madras[1]!
    s.players.forEach((p) => (p.cash = 0))
    s = act(s, { type: 'pres_pick', position: 'trade' }).state
    s = act(s, { type: 'trade_regions', regions: ['madras', 'mysore', 'hyderabad'] }).state
    dice([1, 4, 4, 4])
    const r1 = act(s, { type: 'trade_spend', amount: 6 })
    // the roll, then the home port is the only candidate: its writer is placed at once
    expect(kinds(r1.beats)).toEqual(['trade_roll', 'trade_fill'])
    const roll = r1.beats![0]!
    expect(roll.data).toMatchObject({ presidency: 'madras', spent: 6, penalty: 2, pool: 4, dice: [1, 4, 4, 4], success: true, successes: 1, ships: 4, initiative: 3 })
    expect(flowsOf(roll)).toEqual([{ from: 'office:president_madras', to: 'bank', amount: 6, reason: 'trade_dice' }])
    expect(roll.state.offices.president_madras.treasury).toBe(0)
    expect(roll.text).toMatch(/spends £6 .*rolls 4 dice/)
    expect(r1.beats![1]!.data).toMatchObject({ order: 'madras_1', token: 'writer', n: 1, of: 4, by: 'company', player: pres })
    expect(audit(s, r1, true)).toEqual([])
    s = r1.state
    const all: Beat[] = [...r1.beats!]
    for (const order of ['hyderabad_1', 'mysore_2', 'madras_2']) {
      const r = act(s, { type: 'trade_place', order })
      expect(audit(s, r, true)).toEqual([])
      all.push(...(r.beats ?? []))
      s = r.state
    }
    const fills = all.filter((b) => b.kind === 'trade_fill')
    expect(fills.map((b) => b.data.token)).toEqual(['writer', 'writer', 'writer', 'filled']) // 3 writers in the box, so the 4th order gets a filled marker
    const orderPay = all.filter((b) => b.kind === 'payout' && b.data.reason === 'order_filled')
    expect(orderPay.map((b) => b.data.order)).toEqual(['madras_1', 'hyderabad_1', 'mysore_2', 'madras_2'])
    // the Balance climbs order by order and the last order lands exactly where the state ends
    const bal = orderPay.map((b) => b.data.balanceAfter as number)
    expect([...bal].sort((a, b) => a - b)).toEqual(bal)
    expect(bal.at(-1)).toBe(s.company.balance)
    const pay = new Map<string, number>()
    for (const b of all) for (const f of flowsOf(b)) if (f.to.startsWith('player:')) pay.set(f.to, (pay.get(f.to) ?? 0) + f.amount)
    expect(pay.get(`player:${pres}`)).toBe(5) // £4 for four orders + £1 for its own writer
    expect(pay.get(`player:${other}`)).toBe(2) // two writers of the other family
    expect(s.players[pres]!.cash).toBe(5)
    expect(s.players[other]!.cash).toBe(2)
  })
  it('a catastrophic Trade removes the President and says so', () => {
    const s = op('bombay')
    const t = act(s, { type: 'pres_pick', position: 'trade' }).state
    dice([6])
    const r = act(t, { type: 'trade_spend', amount: 1 })
    expect(kinds(r.beats)).toEqual(['trade_roll', 'op:office_lost'])
    expect(r.beats![0]!.data).toMatchObject({ result: 'catastrophe', success: false })
    expect(r.beats![1]!.text).toMatch(/is removed as President of Bombay/)
    expect(audit(t, r, true)).toEqual([])
  })
})

describe('Deploy beats (rules p22-23 example: Hyderabad, 5 dice - 2, £15 loot)', () => {
  const setArmy = (s: GameState, cmd: number, pieces: any[]) => {
    s.armies.madras.commander = cmd
    s.armies.madras.pieces = pieces
  }
  const yourState = () =>
    op('madras', (s) => {
      clearMap(s)
      setArmy(s, 0, [
        { kind: 'officer', owner: 0, exhausted: false },
        { kind: 'officer', owner: 1, exhausted: false },
        { kind: 'officer', owner: 2, exhausted: false },
        { kind: 'regiment', exhausted: false },
        { kind: 'regiment', exhausted: false },
        { kind: 'alliance', id: 'nizam', exhausted: true },
      ])
      s.regions.hyderabad = { ...s.regions.hyderabad, tower: 2, flag: null, unrest: 0, loot: 'loot' }
      s.regions.mysore = { ...s.regions.mysore, tower: 1, flag: { kind: 'dominated', capital: 'bombay', color: 5 } }
      s.regions.bombay = { ...s.regions.bombay, tower: 2, flag: { kind: 'capital', color: 5 } }
      s.regions.madras = { ...s.regions.madras, controlled: true, presidency: 'madras', tower: 0, loot: 'controlled' }
      s.orders['madras_2']!.closed = true
      s.offices.governor_madras.inPlay = true
      s.players.forEach((p) => (p.cash = 0))
      s.offices.president_madras.holder = 3
      s.offices.president_madras.treasury = 2
    })
  const toPieces = (): GameState => {
    let s = yourState()
    s = act(s, { type: 'pres_pick', position: 'commander' }).state
    return act(s, { type: 'deploy_target', region: 'hyderabad' }).state
  }
  it('commit pieces -> roll -> officer loss dice -> loot split -> trophies -> governorship', () => {
    const s = toPieces()
    dice([1, 4, 4, /*loss checks*/ 3, 2, 1])
    const r = act(s, { type: 'deploy_pieces', pieces: [0, 1, 2, 3, 4] })
    expect(kinds(r.beats)).toEqual(['deploy_start', 'deploy_roll', 'deploy_loss', 'deploy_loss', 'deploy_loss', 'payout', 'op:tower_removed', 'op:region_controlled'])
    const [start, roll, , , , loot, tower, ctl] = r.beats!
    expect(start!.data).toMatchObject({ presidency: 'madras', region: 'hyderabad', grossDice: 5, strength: 2, pool: 3 })
    expect((start!.data.pieces as { kind: string }[]).map((p) => p.kind)).toEqual(['officer', 'officer', 'officer', 'regiment', 'regiment'])
    expect(start!.state.armies.madras.pieces.filter((p) => p.exhausted)).toHaveLength(6) // committed pieces are turned down before the dice
    expect(roll!.data).toMatchObject({ dice: [1, 4, 4], pool: 3, result: 'success', success: true })
    expect(flowsOf(loot!).filter((f) => f.to.startsWith('player:'))).toEqual([
      { from: 'region:hyderabad', to: 'player:0', amount: 6, reason: 'loot' },
      { from: 'region:hyderabad', to: 'player:1', amount: 3, reason: 'loot' },
      { from: 'region:hyderabad', to: 'player:2', amount: 2, reason: 'loot' },
    ])
    expect(flowsOf(loot!).find((f) => f.to === 'bank')).toMatchObject({ amount: 4 })
    expect(loot!.state.players[0]!.cash).toBe(6)
    expect(tower!.data).toMatchObject({ towers: 2, trophies: 2 })
    expect(ctl!.text).toMatch(/Hyderabad becomes a Company-controlled region of the Madras Presidency/)
    expect(ctl!.state.regions.hyderabad.controlled).toBe(true)
    expect(audit(s, r, true)).toEqual([])
  })
  it('a 6 on a loss die removes that officer from the army in the very beat that shows the die', () => {
    const s = toPieces()
    dice([1, 4, 4, 6, 2, 1])
    const r = act(s, { type: 'deploy_pieces', pieces: [0, 1, 2, 3, 4] })
    const losses = r.beats!.filter((b) => b.kind === 'deploy_loss')
    expect(losses.map((b) => [b.data.player, b.data.face, b.data.lost])).toEqual([[0, 6, true], [1, 2, false], [2, 1, false]])
    expect(losses[0]!.state.armies.madras.pieces.filter((p) => p.kind === 'officer')).toHaveLength(2)
    expect(losses[0]!.text).toMatch(/is lost in the campaign/)
    expect(audit(s, r, true)).toEqual([])
  })
  it('a failed Deploy and a catastrophe both end in a narrated consequence', () => {
    const s = toPieces()
    dice([3, 3, 3, 1, 1, 1])
    const f = act(s, { type: 'deploy_pieces', pieces: [0, 1, 2, 3, 4] })
    expect(kinds(f.beats).slice(-1)).toEqual(['op:deploy_failed'])
    dice([6, 6, 6, 1, 1, 1])
    const c = act(s, { type: 'deploy_pieces', pieces: [0, 1, 2, 3, 4] })
    expect(kinds(c.beats).slice(-1)).toEqual(['op:commander_removed'])
  })
})

describe('Chairman and Shipping beats', () => {
  function base(): GameState {
    const s = structuredClone(newGame({ scenario: '1710', players: 4, seed: 5 }))
    s.phase = 'operation'
    s.step = 'run'
    s.ctx = { idx: 0, sub: {} }
    s.pending = null
    return s
  }
  function drive(g: Game, id: string): void {
    while (!g.s.pending) if (OP_UNITS[id]!.advance(g)) return
  }
  function answer(g: Game, id: string, a: Record<string, unknown>): void {
    const p = g.s.pending!
    g.s.pending = null
    OP_UNITS[id]!.handlers[p.kind]!.apply(g, p, { ...a, player: p.player! } as Action)
    drive(g, id)
  }
  it('seek debt (+£5) and allocate (Balance -> treasury) are exact flows', () => {
    const s = base()
    s.company.debt = 2
    s.company.balance = 3
    const g = new Game(s, { beats: true })
    drive(g, 'chairman')
    answer(g, 'chairman', { type: 'seek_debt' })
    answer(g, 'chairman', { type: 'allocate', office: 'manager_of_shipping', amount: 6 })
    expect(g.beats.map((b) => b.kind)).toEqual(['debt', 'payout'])
    expect(g.beats[0]!.data).toMatchObject({ before: 2, after: 3, delta: 1, balanceBefore: 3, balanceAfter: 8 })
    expect(flowsOf(g.beats[0]!)).toEqual([{ from: 'debt', to: 'balance', amount: 5, reason: 'chairman_advance' }])
    expect(flowsOf(g.beats[1]!)).toEqual([{ from: 'balance', to: 'office:manager_of_shipping', amount: 6, reason: 'allocation' }])
    expect(g.beats[1]!.state.offices.manager_of_shipping.treasury).toBe(s.offices.manager_of_shipping.treasury)
    expect(g.beats[1]!.text).toMatch(/allocates £6 of the Company Balance to the Manager of Shipping's treasury/)
  })
  it('lease, fit and buy pay from the Manager of Shipping treasury', () => {
    const s = base()
    s.ctx = { idx: 2, sub: {} }
    s.offices.manager_of_shipping.treasury = 12
    s.offices.manager_of_shipping.holder = 1
    const g = new Game(s, { beats: true })
    drive(g, 'shipping')
    answer(g, 'shipping', { type: 'lease', zone: 'S' })
    answer(g, 'shipping', { type: 'buy', zone: 'E' })
    const ps = g.beats.filter((b) => b.kind === 'payout')
    expect(ps.map((b) => [b.data.reason, b.data.amount])).toEqual([['lease_ship', 2], ['buy_ship', 5]])
    expect(ps[1]!.state.offices.manager_of_shipping.treasury).toBe(5)
    expect(ps[1]!.data.purchase).toMatchObject({ what: 'buy', zone: 'E' })
  })
})

describe('beats off', () => {
  it('without the flag nothing is recorded and no snapshot is taken', () => {
    const s = op('madras')
    const r = apply(s, { type: 'pres_pick', position: 'trade', player: s.pending!.player! } as Action)
    expect(r.beats).toBeUndefined()
  })
})
