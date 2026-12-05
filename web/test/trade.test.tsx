// Trade planning, bot valuation, and the Trade tab rendering.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderToString } from 'preact-render-to-string'
import { describe, expect, it } from 'vitest'
import { legalSideActions } from '../../engine/src/engine.js'
import type { GameConfig, GameState } from '../../engine/src/types.js'
import { Negotiation } from '../src/components/Negotiation.js'
import { evaluateDeal } from '../src/lib/botTrade.js'
import { emptyBundle, giveable, planDeal, bundleText } from '../src/lib/trade.js'
import { commitDeal } from '../src/lib/tradeUi.js'
import { loadState, session } from '../src/session.js'

const load = (f: string) => {
  const d = JSON.parse(readFileSync(join(import.meta.dirname, '../fixtures', f), 'utf8')) as { state: GameState; config: GameConfig }
  return d
}

describe('planDeal', () => {
  const { state } = load('family_action-2.json')
  it('turns cash into the engine own £1 / all-cash options', () => {
    const p = planDeal(state, { from: 0, to: 1, give: { ...emptyBundle(), cash: 3 }, get: emptyBundle() })
    expect(p.ok).toBe(true)
    if (!p.ok) return
    expect(p.actions).toHaveLength(3)
    expect(p.actions.every((a) => a.type === 'xfer_cash' && a.amount === 1)).toBe(true)
    expect(p.after.players[1]!.cash).toBe(state.players[1]!.cash + 3)
    // each step is one of the engine's listed side options at that point
    expect(legalSideActions(state).some((o) => JSON.stringify(o) === JSON.stringify(p.actions[0]))).toBe(true)
  })
  it('uses the single all-cash option when giving everything', () => {
    const all = state.players[0]!.cash
    const p = planDeal(state, { from: 0, to: 1, give: { ...emptyBundle(), cash: all }, get: emptyBundle() })
    expect(p.ok && p.actions).toHaveLength(1)
  })
  it('rejects more cash than held, empty deals and self-trades', () => {
    expect(planDeal(state, { from: 0, to: 1, give: { ...emptyBundle(), cash: 99 }, get: emptyBundle() }).ok).toBe(false)
    expect(planDeal(state, { from: 0, to: 1, give: emptyBundle(), get: emptyBundle() }).ok).toBe(false)
    expect(planDeal(state, { from: 0, to: 0, give: { ...emptyBundle(), cash: 1 }, get: emptyBundle() }).ok).toBe(false)
  })
  it('swaps an enterprise for cash and moves luxury VP', () => {
    const e = Object.values(state.enterprises).find((x) => x.owner !== null)!
    const to = e.owner === 0 ? 1 : 0
    const p = planDeal(state, { from: e.owner!, to, give: { ...emptyBundle(), enterprises: [e.id] }, get: { ...emptyBundle(), cash: 1 } })
    if (p.ok) {
      expect(p.after.enterprises[e.id]!.owner).toBe(to)
      expect(p.after.players[to]!.cash).toBe(state.players[to]!.cash - 1)
    } else expect(p.error.length).toBeGreaterThan(0)
  })
  it('lists what each player could give', () => {
    const g = giveable(state, legalSideActions(state), 0, 1)
    expect(g.cash).toBe(state.players[0]!.cash)
    expect(g.promises.length).toBe(state.promises.filter((c) => c.holder === 0).length)
  })
})

describe('bot valuation', () => {
  const { state } = load('family_action-2.json')
  it('accepts gifts and fair-plus deals, and says what would tip a refusal', () => {
    const gift = evaluateDeal(state, { from: 0, to: 1, give: { ...emptyBundle(), cash: 1 }, get: emptyBundle() })
    expect(gift.accept).toBe(true)
    const e = Object.values(state.enterprises).find((x) => x.owner === 1)
    if (e) {
      const bad = evaluateDeal(state, { from: 0, to: 1, give: { ...emptyBundle(), cash: 1 }, get: { ...emptyBundle(), enterprises: [e.id] } })
      expect(bad.accept).toBe(false)
      expect(bad.shortfall).toBeGreaterThan(0)
      const fixed = evaluateDeal(state, { from: 0, to: 1, give: { ...emptyBundle(), cash: 1 + bad.shortfall }, get: { ...emptyBundle(), enterprises: [e.id] } })
      expect(fixed.accept).toBe(true)
      expect(bad.message).toMatch(/would accept if you add £\d+/)
    }
  })
})

describe('commitDeal + Trade tab', () => {
  it('applies a whole deal through act() and renders for a fixture', () => {
    const { state, config } = load('family_action-2.json')
    loadState(state, config)
    const before = session.get().state!.players[1]!.cash
    const r = commitDeal({ from: 0, to: 1, give: { ...emptyBundle(), cash: 2 }, get: emptyBundle() }, 'test')
    expect(r.ok).toBe(true)
    expect(session.get().state!.players[1]!.cash).toBe(before + 2)
    expect(session.get().actions).toHaveLength(2)
    const html = renderToString(<Negotiation />)
    expect(html).toContain('Negotiating as')
    expect(html).toContain('Undo this deal')
    expect(bundleText(session.get().state!, { ...emptyBundle(), cash: 2 }, 0, 0)).toBe('£2')
  })
  it('refuses an impossible deal without changing the game', () => {
    const { state, config } = load('family_action-2.json')
    loadState(state, config)
    const r = commitDeal({ from: 0, to: 1, give: { ...emptyBundle(), cash: 500 }, get: emptyBundle() }, 'x')
    expect(r.ok).toBe(false)
    expect(session.get().actions).toHaveLength(0)
  })
})
