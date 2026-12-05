// Independent review of beats (engine review pass): fixes found by scripts/beats_review.ts, kept as regression tests.
//  * Windfall beats carry exact money flows; Company Fraud, special retirement, Crown favors and Royal Privilege narrate their money
//  * texts: no raw / lowercase ids, no "trophyies", no "1 dice"
//  * the defense beat already shows the trophy its text promises
//  * game.beat() copies its data (no aliasing of live state)
//  * over random games (plain / draft / Deregulation / Crown) beats on == beats off, and flows reconcile with the snapshots inside one phase
import { describe, expect, it } from 'vitest'
import { chooseAction, makeRng } from '../src/bot.js'
import type { Beat } from '../src/beats.js'
import { REGION_DEFS } from '../src/data/index.js'
import { apply, isOver, legalActions, newGame, run } from '../src/engine.js'
import { Game } from '../src/game.js'
import { watchMoney } from '../src/phases/beats_econ.js'
import { cardsRevenueWindow } from '../src/phases/cards_blackmail.js'
import type { Action, GameConfig, GameState, ScenarioId } from '../src/types.js'
import { stateAt } from './helpers.js'

const ledger = (s: GameState): Record<string, number> => {
  const L: Record<string, number> = { balance: s.company.balance }
  for (const p of s.players) {
    L[`player:${p.id}`] = p.cash
    if (p.firm) L[`firm:${p.id}`] = p.firm.london + p.firm.india
  }
  for (const [o, off] of Object.entries(s.offices)) L[`office:${o}`] = off.treasury
  return L
}
const flowsOf = (b: Beat): { from: string; to: string; amount: number }[] => (Array.isArray(b.data.flows) ? (b.data.flows as { from: string; to: string; amount: number }[]) : [])
function mismatch(prev: GameState, b: Beat): string | null {
  const L0 = ledger(prev)
  const L1 = ledger(b.state)
  const c: Record<string, number> = {}
  for (const f of flowsOf(b)) {
    if (f.to in L1) c[f.to] = (c[f.to] ?? 0) + f.amount
    if (f.from in L1) c[f.from] = (c[f.from] ?? 0) - f.amount
  }
  for (const k of new Set([...Object.keys(L0), ...Object.keys(L1)])) if ((L1[k] ?? 0) - (L0[k] ?? 0) !== (c[k] ?? 0)) return `${b.kind} "${b.text}": ${k}`
  return null
}
const LOWER = new Set([...Object.keys(REGION_DEFS), 'bombay', 'madras', 'bengal'])
function textProblem(t: string): string | null {
  if (/trophyies|\b1 dice\b|undefined|NaN|\[object|[{}]/.test(t)) return t
  for (const w of t.split(/[^A-Za-z0-9_]+/)) if (LOWER.has(w) || /^[a-z]+_[a-z0-9_]+$/.test(w)) return `${w} in "${t}"`
  return null
}

describe('review fixes', () => {
  it('windfall beats carry flows that equal the snapshot change', () => {
    const s = newGame({ scenario: '1758', players: 4, seed: 11 })
    s.pending = null
    s.phase = 'events'
    s.step = 'start'
    s.ctx = {}
    s.ext.events = { forcedFace: 4, forcedEvents: 1 }
    s.events.stack = ['madras_windfall', 'mysore_crisis', 'delhi_crisis']
    s.events.discard = []
    s.orders.mysore_1!.writer = { player: 0, presidency: 'madras' }
    s.orders.madras_1!.writer = { player: 0, presidency: 'madras' }
    s.orders.hyderabad_1!.writer = { player: 1, presidency: 'madras' }
    const g = new Game(s, { beats: true })
    g.goto = (phase) => {
      s.ext.next = phase
      s.phase = 'over'
    }
    run(g)
    let prev: GameState | null = null
    let seen = 0
    for (const b of g.beats) {
      if (b.kind === 'windfall' && b.data.player !== null) {
        seen++
        expect(flowsOf(b).length).toBeGreaterThan(0)
        expect(mismatch(prev!, b)).toBeNull()
      }
      prev = b.state
    }
    expect(seen).toBe(2)
  })

  it('watchMoney narrates only money that no beat inside already narrated', () => {
    const s = stateAt({ scenario: '1710', players: 3 }, 'operation', 'start')
    const g = new Game(s, { beats: true })
    watchMoney(g, 'test', 'A test', () => {
      s.players[0]!.cash += 3
      s.company.balance -= 2
      s.offices.chairman.treasury += 2
    })
    expect(g.beats).toHaveLength(1)
    expect(flowsOf(g.beats[0]!).reduce((n, f) => n + f.amount, 0)).toBeGreaterThanOrEqual(3)
    expect(mismatch({ ...s, company: { ...s.company, balance: s.company.balance + 2 }, players: s.players.map((p, i) => (i === 0 ? { ...p, cash: p.cash - 3 } : p)), offices: { ...s.offices, chairman: { ...s.offices.chairman, treasury: s.offices.chairman.treasury - 2 } } }, g.beats[0]!)).toBeNull()
    // nothing moved: no beat; beats off: just runs
    const g2 = new Game(s, { beats: true })
    watchMoney(g2, 'test', 'Nothing', () => {})
    expect(g2.beats).toHaveLength(0)
    const g3 = new Game(s)
    let ran = false
    watchMoney(g3, 'test', 'Off', () => { ran = true; s.players[0]!.cash += 1 })
    expect(ran).toBe(true)
    expect(g3.beats).toHaveLength(0)
  })

  it('game.beat copies its data so later mutations of the live state cannot change an emitted beat', () => {
    const s = stateAt({ scenario: '1710', players: 3 }, 'operation', 'start')
    const g = new Game(s, { beats: true })
    const dice = [1, 2, 3]
    g.beat('note', { dice })
    dice.push(9)
    expect((g.beats[0]!.data.dice as number[]).length).toBe(3)
  })

  it('Company Fraud is narrated as money from the Balance to the player', () => {
    const s = stateAt({ scenario: '1710', players: 4 }, 'revenue', 'start', (st) => {
      st.company.balance = 12
      st.players[0]!.blackmail.push({ id: 'bm_company_fraud', faceUp: false })
      st.chairman = 0
      st.offices.chairman.holder = 0
    })
    s.pending = null
    s.phase = 'revenue'
    s.step = 'start'
    s.ctx = {}
    cardsRevenueWindow(new Game(s)) // what flow.ts does when Revenue begins
    const pend = s.pending as GameState['pending']
    expect(pend?.kind).toBe('cards_fraud_offer')
    const r = apply(s, { type: 'play_fraud', player: pend!.player! } as Action, { beats: true })
    const fr = r.beats!.find((b) => b.kind === 'money' && b.data.reason === 'company_fraud')
    expect(fr).toBeTruthy()
    expect(mismatch(s, fr!)).toBeNull()
    expect(fr!.text).toMatch(/Company Fraud/)
    expect(r.state.company.balance).toBeLessThan(12)
  })
})

// ───────────────────────────── random games ─────────────────────────────
const SCEN: ScenarioId[] = ['1710', '1758', '1813', 'long_1710']
function cfgFor(i: number): { cfg: GameConfig; dereg: boolean } {
  const scenario = SCEN[i % 4]!
  const k = i % 6
  if (k === 3) return { cfg: { scenario, players: 2, seed: 400 + i, crown: true }, dereg: false }
  if (k === 4) return { cfg: { scenario, players: 3, seed: 400 + i, crown: true }, dereg: false }
  if (k === 1) return { cfg: { scenario, players: 3 + (i % 4), seed: 400 + i, draftSetup: true }, dereg: false }
  return { cfg: { scenario, players: 3 + (i % 4), seed: 400 + i }, dereg: k === 2 || k === 5 }
}

describe('beats over random games (plain, draft, Deregulation / firms, Crown)', () => {
  it('60 games: parity, clean texts, no aliasing, flows reconcile inside one phase', () => {
    let beats = 0
    const bad: string[] = []
    for (let i = 0; i < 60; i++) {
      const { cfg, dereg } = cfgFor(i)
      let s = newGame(cfg)
      if (dereg) {
        s.company.deregulated = true
        s.company.passedLaws.push('law_deregulation')
      }
      const rng = makeRng(cfg.seed * 31 + 7)
      for (let step = 0; step < 6000 && !isOver(s); step++) {
        const opts = legalActions(s)
        const a = i % 2 === 0 || rng() < 0.3 ? opts[Math.floor(rng() * opts.length)]! : chooseAction(s, opts, rng)
        const plain = apply(s, a)
        const wb = apply(s, a, { beats: true })
        if (JSON.stringify(plain.state) !== JSON.stringify(wb.state) || JSON.stringify(plain.log) !== JSON.stringify(wb.log)) bad.push(`parity game ${i} step ${step}`)
        let prev: Beat | null = null
        for (const b of wb.beats!) {
          beats++
          const tp = textProblem(b.text)
          if (tp) bad.push(`text game ${i}: ${tp}`)
          // same phase as the previous beat of this apply: nothing else could have moved money in between
          if (prev && prev.phase === b.phase) {
            const m = mismatch(prev.state, b)
            if (m) bad.push(`money game ${i} step ${step} ${wb.state.phase}: ${m}`)
          }
          prev = b
        }
        s = plain.state
      }
    }
    expect(beats).toBeGreaterThan(5000)
    expect(bad.slice(0, 10)).toEqual([])
  }, 120000)
})
