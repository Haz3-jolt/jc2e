// Money decisions on the board (decisions_company): each decision's hotspots name real anchors of the printed board, map to engine options
// (or to a local handler), ghost pieces are valid, and the Balance-pawn "pay out" really plays the allocation through the engine.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderToString } from 'preact-render-to-string'
import { describe, expect, it } from 'vitest'
import type { Action, GameConfig, GameState } from '../../engine/src/types.js'
import { allAnchors } from '../src/boardLayout.js'
import { clearGhost, setGhost, tableGhost } from '../src/components/table/ghost.js'
import { TracksLayer } from '../src/components/table/layers/TracksLayer.js'
import { anchorsBBox } from '../src/components/table/view.js'
import { loadState, session } from '../src/session.js'
import { VIEWS } from '../src/views/registry.js'
import { runAllocation } from '../src/views/ops_chairman.js'
import {
  balanceAnchor, chairmanSpec, clickAnchor, consentSpec, debtAnchor, dividendSpec, royalSpec, shippingSpec, spendSpec, targetsOf, taxDestSpec, treasurySpot, zoneAnchor,
  type TableSpec,
} from '../src/views/table_targets.js'
import '../src/views/index.js'

const names = new Set(allAnchors().map((a) => a.name))
const load = (kind: string, n: number) => {
  const d = JSON.parse(readFileSync(join(import.meta.dirname, '../fixtures', `${kind}-${n}.json`), 'utf8')) as { state: GameState; config: GameConfig }
  loadState(d.state, d.config)
  const s = session.get()
  return { s: s.state!, options: s.options }
}
/** Every anchor, label key, ghost key and focus name of a spec exists on the printed board. */
function expectValid(spec: TableSpec, options: Action[]) {
  for (const [a, idx] of Object.entries(spec.anchors)) {
    expect(names.has(a), `anchor ${a}`).toBe(true)
    if (idx >= 0) expect(options[idx], `option for ${a}`).toBeTruthy()
    else expect(spec.local?.[a], `local handler for ${a}`).toBeTypeOf('function')
  }
  for (const a of Object.keys(spec.labels ?? {})) expect(spec.anchors[a], `label for ${a}`).toBeDefined()
  for (const a of Object.keys(spec.local ?? {})) expect(spec.anchors[a], `local ${a}`).toBeDefined()
  for (const a of [...Object.keys(spec.ghost?.coins ?? {}), ...Object.keys(spec.ghost?.spend ?? {})]) expect(names.has(a), `ghost ${a}`).toBe(true)
  for (const f of spec.focus ?? []) expect(anchorsBBox([f]), `focus ${f}`).not.toBeNull()
  const t = targetsOf(spec)
  expect(Object.keys(t.anchorActions ?? {}).sort()).toEqual(Object.keys(spec.anchors).sort())
}

describe('chairman: debt pawn + treasuries + Balance pawn', () => {
  for (const n of [1, 2, 3]) {
    it(`ops_chairman_action-${n}`, () => {
      const { s, options } = load('ops_chairman_action', n)
      const offices = [...new Set(options.filter((a) => a.type === 'allocate').map((a) => a.office as string))]
      const plan: Record<string, number> = {}
      const mk = (): TableSpec => {
        const used = Object.values(plan).reduce((x, y) => x + y, 0)
        return chairmanSpec({
          s, options, eff: { ...plan }, left: s.company.balance - used, free: 3,
          add: (o) => { plan[o] = (plan[o] ?? 0) + 1 }, take: (o) => { plan[o] = (plan[o] ?? 0) - 1 }, payOut: () => runAllocation({ ...plan }, true),
        })
      }
      let spec = mk()
      expectValid(spec, options)
      // seek debt: exactly one hotspot on the Debt track, one space ahead of the pawn, mapped to the engine's seek option
      const seek = options.findIndex((a) => a.type === 'seek_debt')
      if (seek >= 0) { expect(spec.anchors[debtAnchor(s.company.debt + 1)]).toBe(seek); expect(spec.labels![debtAnchor(s.company.debt + 1)]).toMatch(/\+£5/) }
      // every receiving office has its treasury as a hotspot
      for (const o of offices) expect(Object.keys(spec.anchors)).toContain(`offices.${o === 'governor_general' ? 'director_of_trade' : o}.treasury.rect`)
      if (offices.length === 0) {
        // nothing to allocate: the Balance pawn itself finishes
        const done = options.findIndex((a) => a.type === 'done')
        expect(spec.anchors[balanceAnchor(s.company.balance)]).toBe(done)
        return
      }
      // click the first office once per coin: the ghost shows the coins, the Balance ghost pawn drops, then the Balance pawn pays out
      const first = offices[0]!
      const rect = `offices.${first === 'governor_general' ? 'director_of_trade' : first}.treasury.rect`
      renderToString(<Probe spec={spec} />)
      expect(clickAnchor(rect)).toBe(true)
      spec = mk()
      expect(spec.ghost!.coins[treasurySpot(first)!]).toBe(1)
      expect(spec.ghost!.pawns![0]).toEqual({ track: 'balance', index: s.company.balance - 1 })
      for (let k = 1; k < s.company.balance; k++) { renderToString(<Probe spec={spec} />); clickAnchor(rect); spec = mk() }
      expect(spec.ghost!.coins[treasurySpot(first)!]).toBe(s.company.balance)
      const pay = balanceAnchor(s.company.balance)
      expect(spec.labels![pay]).toMatch(/Pay out/)
      expectValid(spec, options)
      renderToString(<Probe spec={spec} />)
      const before = s.offices[first as 'chairman'].treasury
      expect(clickAnchor(pay)).toBe(true)
      const after = session.get().state!
      expect(after.company.balance).toBe(0)
      expect(after.offices[first as 'chairman'].treasury - before).toBe(s.company.balance)
    })
  }
  it('with the whole Balance placed, an empty office is a no-op and a filled office takes a coin back', () => {
    const { s, options } = load('ops_chairman_action', 1)
    const a = ['director_of_trade', 'manager_of_shipping']
    let taken = 0
    const spec = chairmanSpec({ s, options, eff: { [a[0]!]: s.company.balance }, left: 0, free: 3, add: () => undefined, take: () => { taken++ }, payOut: () => undefined })
    renderToString(<Probe spec={spec} />)
    expect(clickAnchor('offices.manager_of_shipping.treasury.rect')).toBe(true)
    expect(taken).toBe(0)
    clickAnchor('offices.director_of_trade.treasury.rect')
    expect(taken).toBe(1)
  })
})

describe('consent', () => {
  it('ops_chairman_consent: consent = Debt pawn forward, refuse = pawn stays', () => {
    const { s, options } = load('ops_chairman_consent', 1)
    const spec = consentSpec(s, options)
    expectValid(spec, options)
    expect(options[spec.anchors[debtAnchor(s.company.debt + 1)]!]!.type).toBe('consent')
    expect(options[spec.anchors[debtAnchor(s.company.debt)]!]!.type).toBe('refuse')
  })
})

describe('dividends + royal protection', () => {
  it('econ_dividends: one hotspot per count on the Balance track, ONE click pays (flow_friction.md)', () => {
    const { s, options } = load('econ_dividends', 1)
    const cost = (s.pending!.data as { cost: number }).cost
    let sel = 0
    let paid = -1
    const mk = () => dividendSpec({ s, options, cost, n: sel, standingAfter: s.company.standing, enth: null, select: (c) => { sel = c }, commit: (c) => { paid = c } })
    const spec = mk()
    expectValid(spec, options)
    const counts = options.filter((a) => a.type === 'pay_dividends').map((a) => a.count as number)
    expect(Object.keys(spec.anchors).length).toBe(counts.length)
    const top = Math.max(...counts)
    const a = balanceAnchor(s.company.balance - top * cost)
    renderToString(<Probe spec={spec} />)
    clickAnchor(a)
    expect(paid).toBe(top) // no "select first, click again to pay"
    expect(sel).toBe(0)
    expect(spec.labels![a]).not.toMatch(/confirm/i)
  })
  it('econ_royal_protection: the two outcomes are two spaces of the Debt track, each click commits its own outcome', () => {
    const { s, options } = load('econ_royal_protection', 1)
    const loans = (s.pending!.data as { loans: number }).loans
    const calls: string[] = []
    const spec = royalSpec({ s, options, choice: 'discard_royal_protection', loans, debtAfter: Math.min(8, s.company.debt + loans), standingIfLoans: 1, standingIfDiscard: 2, commit: (c) => calls.push(c) })
    expectValid(spec, options)
    expect(Object.keys(spec.anchors).length).toBe(2)
    expect(spec.ghost!.pawns!.some((p) => p.track === 'balance' && p.index === 0)).toBe(true)
    renderToString(<Probe spec={spec} />)
    clickAnchor(debtAnchor(s.company.debt))
    expect(calls).toEqual(['discard_royal_protection'])
    clickAnchor(debtAnchor(Math.min(8, s.company.debt + loans)))
    expect(calls).toEqual(['discard_royal_protection', 'take_loans'])
  })
})

describe('treasuries that pay', () => {
  it('ops_shipping_action: sea zones are the targets, the cost is lifted off the Shipping treasury', () => {
    const { options } = load('ops_shipping_action', 1)
    const zoneOpts = options.flatMap((a, i) => (a.type === 'lease' ? [{ zone: a.zone as string, idx: i }] : []))
    const spec = shippingSpec(zoneOpts, 2)
    expectValid(spec, options)
    expect(Object.keys(spec.anchors).sort()).toEqual(zoneOpts.map((z) => zoneAnchor(z.zone)).sort())
    expect(spec.ghost!.spend).toEqual({ 'offices.manager_of_shipping.treasury.spot': 2 })
  })
  for (const [kind, office] of [['ops_director_action', 'director_of_trade'], ['ops_gg_action', 'governor_general']] as const) {
    it(`${kind}: clicking the treasury takes the next coin`, () => {
      const { options } = load(kind, 1)
      const vs = options.flatMap((a) => (a.type === 'envoy' || a.type === 'govern' ? [a.spend as number] : []))
      let v = vs[0]!
      const spec = spendSpec(office, vs, v, (x) => { v = x })!
      expectValid(spec, options)
      expect(spec.ghost!.spend).toEqual({ 'offices.director_of_trade.treasury.spot': vs[0] })
      renderToString(<Probe spec={spec} />)
      clickAnchor('offices.director_of_trade.treasury.rect')
      expect(v).toBe(vs[1])
      // at the largest amount the click wraps to the smallest
      const top = spendSpec(office, vs, vs[vs.length - 1]!, (x) => { v = x })!
      renderToString(<Probe spec={top} />)
      clickAnchor('offices.director_of_trade.treasury.rect')
      expect(v).toBe(vs[0])
    })
  }
  it('pres_trade_spend: the President of the Presidency lifts coins off their own box', () => {
    const { s, options } = load('pres_trade_spend', 1)
    const pres = (s.pending!.data as { pres: string }).pres
    const amounts = options.flatMap((a) => (a.type === 'trade_spend' ? [a.amount as number] : []))
    const spec = spendSpec(`president_${pres}`, amounts, 3, () => undefined)!
    expectValid(spec, options)
    expect(spec.ghost!.spend).toEqual({ [`offices.president_${pres}.treasury.spot`]: 3 })
    expect(spec.focus).toContain(`offices.president_${pres}.treasury`)
  })
  it('ops_gg_choice tax: the Balance pawn and the office treasuries choose where the £2 goes', () => {
    const { s, options } = load('ops_gg_choice', 1)
    const dests = [...new Set(options.filter((a) => a.type === 'tax').map((a) => a.to as string))]
    let dest = 'balance'
    const spec = taxDestSpec(s, dests, dest, (d) => { dest = d })
    expectValid(spec, options)
    expect(spec.ghost!.pawns![0]).toEqual({ track: 'balance', index: s.company.balance + 2 })
    renderToString(<Probe spec={spec} />)
    clickAnchor('offices.manager_of_shipping.treasury.rect')
    expect(dest).toBe('manager_of_shipping')
    expect(taxDestSpec(s, dests, 'manager_of_shipping', () => undefined).ghost!.coins).toEqual({ 'offices.manager_of_shipping.treasury.spot': 2 })
  })
})

describe('views mount their targets', () => {
  const KINDS = ['ops_chairman_action', 'ops_chairman_consent', 'econ_dividends', 'econ_royal_protection', 'ops_shipping_action', 'ops_director_action', 'ops_gg_action', 'ops_gg_choice', 'pres_trade_spend', 'firms_dividend']
  for (const k of KINDS) {
    it(`${k} renders without exceptions and registers handlers`, () => {
      for (const n of [1, 2, 3]) {
        const { s, options } = load(k, n)
        const r = VIEWS[k]!({ state: s, pending: s.pending!, options, act: () => true, viewer: null })
        const html = renderToString(<>{r.node}</>)
        expect(html).not.toMatch(/undefined|NaN|\[object/)
      }
    })
  }
})

describe('ghost pieces on the Tracks layer', () => {
  it('draws a translucent pawn on the named track space', () => {
    load('econ_dividends', 1)
    clearGhost()
    expect(renderToString(<TracksLayer />)).not.toContain('t-ghost')
    setGhost({ coins: {}, pawns: [{ track: 'balance', index: 4 }, { track: 'standing', index: 3 }] })
    const html = renderToString(<TracksLayer />)
    expect((html.match(/t-ghost/g) ?? []).length).toBe(2)
    expect(tableGhost.get().pawns).toHaveLength(2)
    clearGhost()
  })
})

import { useTableTargets } from '../src/views/table_targets.js'
function Probe(p: { spec: TableSpec }) { useTableTargets(p.spec); return null }

describe('ghost coins on the Ghost layer', () => {
  it('draws a floating pile of real coins above the named treasury and a lifted pile for spend', async () => {
    const { GhostLayer } = await import('../src/components/table/layers/GhostLayer.js')
    clearGhost()
    expect(renderToString(<GhostLayer />)).toBe('')
    setGhost({ coins: { 'offices.president_madras.treasury.spot': 3 }, spend: { 'offices.manager_of_shipping.treasury.spot': 2 } })
    const html = renderToString(<GhostLayer />)
    expect((html.match(/t-ghost-coin/g) ?? []).length).toBe(2) // 3 = a £2 and a £1 coin
    expect((html.match(/t-spent-coin/g) ?? []).length).toBe(1) // 2 = one £2 coin
    expect(html).toContain('+£3')
    expect(html).toContain('−£2')
    clearGhost()
  })
})

describe('hotspots render on the board and the camera frames them', () => {
  const cases: [string, (s: GameState, o: Action[]) => TableSpec][] = [
    ['ops_chairman_action', (s, options) => chairmanSpec({ s, options, eff: {}, left: s.company.balance, free: 3, add: () => undefined, take: () => undefined, payOut: () => undefined })],
    ['ops_chairman_consent', (s, o) => consentSpec(s, o)],
    ['econ_dividends', (s, options) => dividendSpec({ s, options, cost: (s.pending!.data as { cost: number }).cost, n: 0, standingAfter: s.company.standing, enth: 1, select: () => undefined, commit: () => undefined })],
    ['econ_royal_protection', (s, options) => royalSpec({ s, options, choice: 'discard_royal_protection', loans: 1, debtAfter: Math.min(8, s.company.debt + 1), standingIfLoans: 1, standingIfDiscard: 2, setChoice: () => undefined, commit: () => undefined })],
  ]
  for (const [kind, mk] of cases) for (const n of [1, 2, 3]) {
    it(`${kind}-${n}`, async () => {
      const { s, options } = load(kind, n)
      const spec = mk(s, options)
      const { ui } = await import('../src/ui.js')
      const { Hotspots } = await import('../src/components/table/Hotspots.js')
      ui.set({ boardTargets: targetsOf(spec) })
      const html = renderToString(<Hotspots />)
      expect((html.match(/class="t-hot /g) ?? []).length).toBe(Object.keys(spec.anchors).length)
      for (const [a, label] of Object.entries(spec.labels ?? {})) expect(html, a).toContain(label.replace('£', '£'))
      // every hotspot lies inside the framed area (focus bbox + the camera's 140 pt margin), so none is off screen
      const box = anchorsBBox(spec.focus ?? Object.keys(spec.anchors))
      if (box) {
        const M = 140
        for (const a of Object.keys(spec.anchors)) {
          const r = anchorsBBox([a])!
          expect(r.x + r.w / 2, a).toBeGreaterThanOrEqual(box.x - M)
          expect(r.x + r.w / 2, a).toBeLessThanOrEqual(box.x + box.w + M)
          expect(r.y + r.h / 2, a).toBeGreaterThanOrEqual(box.y - M)
          expect(r.y + r.h / 2, a).toBeLessThanOrEqual(box.y + box.h + M)
        }
      }
      ui.set({ boardTargets: {} })
    })
  }
})
