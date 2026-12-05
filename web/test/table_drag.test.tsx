// DragKit (components/table/drag): what can be picked up and where it goes, for real engine decisions (fixtures). A drop is always an engine option (or the
// decision's own hotspot click); the pointer machinery is checked in the browser (NOTES/flow_drag.md), the pure parts (hit test, plan, framing) here.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { renderToString } from 'preact-render-to-string'
import { describe, expect, it } from 'vitest'
import type { Action, GameConfig, GameState, Presidency } from '../../engine/src/types.js'
import { allAnchors, balance as BALANCE } from '../src/boardLayout.js'
import { DragLayer } from '../src/components/table/drag/DragLayer.js'
import { DROP_SLOP, dragStore, ghostPx, hitZone, setDragPlan } from '../src/components/table/drag/drag_core.js'
import { dragArea, dropCoins, planDrags, windowHolds, type DragDeps } from '../src/components/table/drag/drag_plan.js'
import { NO_PLAN, type DragPiece, type DragPlan } from '../src/components/table/drag/drag_types.js'
import { MatCanvas } from '../src/components/table/mat_pieces.js'
import { planMat } from '../src/components/table/mat_layout.js'
import { act as realAct, isHumanSeat, loadState, session } from '../src/session.js'
import { ui } from '../src/ui.js'
import '../src/views/index.js'

const names = new Set(allAnchors().map((a) => a.name))
const load = (kind: string, n: number) => {
  const d = JSON.parse(readFileSync(join(import.meta.dirname, '../fixtures', `${kind}-${n}.json`), 'utf8')) as { state: GameState; config: GameConfig }
  loadState(d.state, d.config)
  const s = session.get()
  return { s: s.state!, options: s.options }
}
/** deps that go through the real session (the engine) */
const realDeps = (): DragDeps => ({ act: realAct, options: () => session.get().options, click: () => false, balance: () => session.get().state!.company.balance })
/** deps that only record what a drop would do */
function recorder(options: Action[]) {
  const acted: Action[] = []
  const clicked: string[] = []
  const deps: DragDeps = { act: (a) => { acted.push(a); return true }, options: () => options, click: (n) => { clicked.push(n); return true }, balance: () => session.get().state?.company.balance ?? 0 }
  return { acted, clicked, deps }
}
const planOf = (s: GameState, options: Action[], deps: DragDeps, extra: Partial<Parameters<typeof planDrags>[0]> = {}): DragPlan =>
  planDrags({ s, pending: s.pending, options, targets: {}, mine: true, deps, ...extra })
const boardPiece = (p: DragPlan, id: string): DragPiece => p.board.find((b) => b.piece.id === id)!.piece

describe('hit test', () => {
  const box = (left: number, top: number, w = 40, h = 40) => ({ left, top, width: w, height: h })
  it('takes the zone under the pointer, the nearest centre when two overlap, nothing far away', () => {
    const c = [{ name: 'a', box: box(0, 0) }, { name: 'b', box: box(30, 0) }]
    expect(hitZone(10, 20, c)).toBe('a')
    expect(hitZone(55, 20, c)).toBe('b')
    expect(hitZone(36, 20, c)).toBe('b') // inside both: closer to b's centre (50) than a's (20)? 36 -> a:16, b:14
    expect(hitZone(300, 300, c)).toBeNull()
  })
  it('is forgiving by a few pixels at the edge, and ignores empty boxes (a hidden mat)', () => {
    expect(hitZone(-DROP_SLOP + 1, 5, [{ name: 'a', box: box(0, 0) }])).toBe('a')
    expect(hitZone(-DROP_SLOP - 3, 5, [{ name: 'a', box: box(0, 0) }])).toBeNull()
    expect(hitZone(5, 5, [{ name: 'a', box: box(0, 0, 0, 0) }])).toBeNull()
  })
  it('ghost size scales with the camera for board pieces but stays easy to hold', () => {
    expect(ghostPx(40, true, 0.3)).toBe(32)
    expect(ghostPx(40, true, 3)).toBe(60)
    expect(ghostPx(40, false, 0.3)).toBe(40)
  })
})

describe('(a) Chairman: coins from the Balance onto an office treasury', () => {
  for (const n of [1, 2]) {
    it(`ops_chairman_action-${n}: the Balance pawn is the source, every treasury that can take money a zone`, () => {
      const { s, options } = load('ops_chairman_action', n)
      const { deps } = recorder(options)
      const plan = planOf(s, options, deps)
      expect(plan.board.map((b) => b.piece.id)).toEqual(['coin'])
      const b = plan.board[0]!
      expect(b.p).toEqual(BALANCE[s.company.balance]) // stands on the pawn
      expect(b.piece.coins).toEqual({ one: 1, all: s.company.balance })
      const offices = [...new Set(options.filter((a) => a.type === 'allocate').map((a) => a.office as string))]
      expect(b.piece.zones.length).toBe(offices.length)
      for (const z of b.piece.zones) {
        expect(names.has(z.name), z.name).toBe(true)
        expect(z.rect && z.rect.w > 0 && z.rect.h > 0).toBe(true)
        expect(z.name).toMatch(/\.treasury\.rect$/)
      }
    })
  }
  it('a plain drop hands £1 over through the engine; a held / Shift drop the whole Balance and finishes', () => {
    const { s, options } = load('ops_chairman_action', 1)
    const plan = planOf(s, options, realDeps())
    const zone = boardPiece(plan, 'coin').zones.find((z) => z.name === 'offices.president_bombay.treasury.rect')!
    const before = s.company.balance
    expect(zone.drop({ all: false })).toBe(true)
    const mid = session.get().state!
    expect(mid.company.balance).toBe(before - 1)
    expect(mid.offices.president_bombay.treasury).toBe(s.offices.president_bombay.treasury + 1)
    expect(mid.pending?.kind).toBe('ops_chairman_action')
    const z2 = boardPiece(planOf(mid, session.get().options, realDeps()), 'coin').zones.find((z) => z.name === 'offices.president_madras.treasury.rect')!
    expect(z2.drop({ all: true })).toBe(true)
    const end = session.get().state!
    expect(end.company.balance).toBe(0)
    expect(end.offices.president_madras.treasury).toBe(s.offices.president_madras.treasury + before - 1)
    expect(end.pending?.kind).not.toBe('ops_chairman_action') // the Chairman is finished: Balance fully allocated
    // the whole thing is Undo-able as one move per drop
    expect(session.get().actions.filter((a) => a.type === 'allocate').length).toBe(2)
  })
  it('dropCoins never asks the engine for an amount it does not offer', () => {
    const { options } = load('ops_chairman_action', 1)
    const { acted, deps } = recorder(options)
    expect(dropCoins('president_bombay', 3, deps)).toBe(true)
    expect(acted.every((a) => a.type === 'allocate' && a.office === 'president_bombay' && options.some((o) => o.type === 'allocate' && o.office === a.office && o.amount === a.amount))).toBe(true)
    expect(acted.reduce((n, a) => n + (a.amount as number), 0)).toBe(3)
  })
  it('nothing to carry when the Balance is empty (ops_chairman_action-3)', () => {
    const { s, options } = load('ops_chairman_action', 3)
    expect(planOf(s, options, recorder(options).deps).board).toEqual([])
  })
})

describe('(d) family action: the family piece and the opportunity bead', () => {
  it('family_action-1: writers boxes and free Stock Exchange ovals take a drop; each is the engine option', () => {
    const { s, options } = load('family_action', 1)
    const { acted, deps } = recorder(options)
    const plan = planOf(s, options, deps)
    expect(plan.family).not.toBeNull()
    expect(plan.family!.owner).toBe(s.pending!.player)
    const zones = plan.family!.zones
    for (const pr of ['bombay', 'madras', 'bengal'] as Presidency[]) {
      const z = zones.find((x) => x.name === `offices.president_${pr}.writers.rect`)!
      expect(z, pr).toBeTruthy()
      expect(names.has(z.name)).toBe(true)
      acted.length = 0
      expect(z.drop({ all: false })).toBe(true)
      expect(acted).toEqual([options.find((o) => o.action === 'enlist_writer' && (o.presidencies as string[])[0] === pr)])
    }
    const slots = options.filter((o) => o.action === 'seek_share').map((o) => Number(o.slot))
    const ovals = zones.filter((z) => /^court\.stock\.\d\.center$/.test(z.name))
    expect(ovals.map((z) => Number(z.name.split('.')[2])).sort()).toEqual(slots.sort())
    for (const z of ovals) { acted.length = 0; z.drop({ all: false }); expect(acted[0]).toEqual(options.find((o) => o.action === 'seek_share' && Number(o.slot) === Number(z.name.split('.')[2]))) }
  })
  it('the printed roundels are the decision\'s own hotspots: a drop is their click; the bead goes only there', () => {
    const { s, options } = load('family_action', 1)
    const { clicked, deps } = recorder(options)
    const targets = { anchors: { 'mat.action.enlist_officer': -1, 'mat.action.purchase_shipyard': -1 }, anchorLabels: { 'mat.action.enlist_officer': 'Officer' } }
    const plan = planOf(s, options, deps, { targets })
    const round = plan.family!.zones.filter((z) => z.name.startsWith('mat.action.'))
    expect(round.map((z) => z.name)).toEqual(['mat.action.enlist_officer', 'mat.action.purchase_shipyard'])
    expect(round.every((z) => z.rect === undefined)).toBe(true) // the mat's own ring carries the marker, the stage draws no pad
    round[0]!.drop({ all: false })
    expect(clicked).toEqual(['mat.action.enlist_officer'])
    // the bead exists only when the marker is on the board
    const me = s.pending!.player!
    const withBead = { ...s, players: s.players.map((p) => (p.id === me ? { ...p, opportunity: 'enlist_writer' as const, opportunityRemoved: false } : p)) } as GameState
    const p2 = planOf(withBead, options, deps, { targets })
    expect(p2.bead).not.toBeNull()
    expect(p2.bead!.zones.every((z) => z.name.startsWith('mat.action.'))).toBe(true)
    expect(plan.bead).toBeNull()
  })
  it('family_action-3 (4+ vacant offices): the second writer is free, so a drop on a Presidency picks the first and a second drop completes the pair', () => {
    const { s, options } = load('family_action', 3)
    const { acted, deps } = recorder(options)
    let first: Presidency | null = null
    const mk = () => planOf(s, options, deps, { firstWriter: first, setFirstWriter: (p) => { first = p } })
    const z0 = mk().family!.zones.find((z) => z.name === 'offices.president_madras.writers.rect')!
    expect(z0.label).toMatch(/free second one follows/)
    expect(z0.drop({ all: false })).toBe(true)
    expect(acted).toEqual([]) // nothing committed yet
    expect(first).toBe('madras')
    const z1 = mk().family!.zones.find((z) => z.name === 'offices.president_bengal.writers.rect')!
    expect(z1.label).toMatch(/Second writer, free/)
    expect(z1.drop({ all: false })).toBe(true)
    expect(acted).toEqual([options.find((o) => o.action === 'enlist_writer' && JSON.stringify(o.presidencies) === JSON.stringify(['madras', 'bengal']))])
    expect(first).toBeNull()
  })
  it('an agent\'s decision (not a person at the table) offers nothing to pick up', () => {
    const { s, options } = load('family_action', 1)
    expect(planDrags({ s, pending: s.pending, options, targets: {}, mine: false })).toBe(NO_PLAN)
  })
})

describe('(c) ships: from the yard / the supply onto a sea tray', () => {
  it('ops_shipping_action-1: a leased and a Company ship token, each with the three sea trays', () => {
    const { s, options } = load('ops_shipping_action', 1)
    const { acted, deps } = recorder(options)
    const plan = planOf(s, options, deps)
    expect(plan.board.map((b) => b.piece.id).sort()).toEqual(['ship:buy', 'ship:lease'])
    for (const b of plan.board) {
      expect(b.draw).toBeTruthy() // the supply token has no printed place: it is drawn in a spare berth of the In port box
      expect(b.piece.zones.map((z) => z.name).sort()).toEqual(['seaZones.E.tray', 'seaZones.S.tray', 'seaZones.W.tray'])
    }
    const buy = boardPiece(plan, 'ship:buy').zones.find((z) => z.name === 'seaZones.S.tray')!
    buy.drop({ all: false })
    expect(acted).toEqual([{ type: 'buy', player: s.pending!.player, zone: 'S' }])
  })
  it('ops_shipping_action-3: a family ship waiting on its yard is picked up from the In port box', () => {
    const { s, options } = load('ops_shipping_action', 3)
    const { acted, deps } = recorder(options)
    const plan = planOf(s, options, deps)
    const fits = options.filter((o) => o.type === 'fit')
    const ids = plan.board.map((b) => b.piece.id).filter((id) => id.startsWith('ship:') && !['ship:lease', 'ship:buy'].includes(id))
    expect(ids.sort()).toEqual([...new Set(fits.map((o) => `ship:${o.ship}`))].sort())
    const p = boardPiece(plan, ids[0]!)
    expect(p.zones.length).toBeGreaterThan(0)
    p.zones[0]!.drop({ all: false })
    expect(acted[0]!.type).toBe('fit')
    expect(`ship:${acted[0]!.ship}`).toBe(ids[0])
  })
  it('ops_gg_choice: a Company ship goes to a sea', () => {
    const { s, options } = load('ops_gg_choice', 1)
    const plan = planOf(s, options, recorder(options).deps)
    expect(plan.board.map((b) => b.piece.id)).toContain('ship:gg')
  })
})

describe('(b) writers and officers', () => {
  it('pres_trade_place: a writer in its box goes onto an order; the owner decides who earns', () => {
    const { s, options } = load('pres_trade_place', 1)
    const { acted, deps } = recorder(options)
    const plan = planOf(s, options, deps)
    expect(plan.board.map((b) => b.piece.id).sort()).toEqual(['writer:1', 'writer:2'])
    const z = boardPiece(plan, 'writer:2').zones[0]!
    expect(z.name).toBe('order:bengal_1')
    z.drop({ all: false })
    expect(acted).toEqual([options.find((o) => o.writer === 2)])
  })
  it('ops_military_assign: the officer in training goes to an Army box', () => {
    const { s, options } = load('ops_military_assign', 1)
    const { acted, deps } = recorder(options)
    const plan = planOf(s, options, deps)
    expect(plan.board.length).toBe(1)
    expect(plan.board[0]!.piece.owner).toBe((s.pending!.data as { owner: number }).owner)
    const z = plan.board[0]!.piece.zones.find((x) => x.name === 'armies.madras.rect')!
    z.drop({ all: false })
    expect(acted).toEqual([options.find((o) => o.type === 'assign' && o.army === 'madras')])
  })
  it('ops_military_transfer: a piece in one Army goes to another (every transfer option is reachable)', () => {
    const { s, options } = load('ops_military_transfer', 1)
    const { acted, deps } = recorder(options)
    const plan = planOf(s, options, deps)
    const transfers = options.filter((o) => o.type === 'transfer')
    expect(plan.board.reduce((n, b) => n + b.piece.zones.length, 0)).toBe(transfers.length)
    const p = plan.board.find((b) => b.piece.id === 'move:madras|regiment|')!.piece
    p.zones.find((z) => z.name === 'armies.bombay.rect')!.drop({ all: false })
    expect(acted).toEqual([options.find((o) => o.from === 'madras' && o.to === 'bombay')])
  })
})

describe('every fixture: a plan is sound', () => {
  const kinds = [...new Set(readdirSync(join(import.meta.dirname, '../fixtures')).filter((f) => f.endsWith('.json') && f !== 'index.json').map((f) => f.replace(/-\d+\.json$/, '')))]
  it('zones name places of the printed board, and offer only engine options', () => {
    let withPlan = 0
    for (const k of kinds) {
      for (const n of [1, 2, 3]) {
        let loaded: ReturnType<typeof load>
        try { loaded = load(k, n) } catch { continue }
        const { s, options } = loaded
        if (!s.pending) continue
        const { acted, clicked, deps } = recorder(options)
        const mine = isHumanSeat(session.get(), s.pending.player)
        const plan = planOf(s, options, deps, { mine })
        const pieces = [...plan.board.map((b) => b.piece), ...(plan.family ? [plan.family] : []), ...(plan.bead ? [plan.bead] : [])]
        if (pieces.length) withPlan++
        for (const p of pieces) {
          expect(p.zones.length, `${k}-${n} ${p.id}`).toBeGreaterThan(0)
          for (const z of p.zones) {
            expect(z.name.startsWith('mat.') || z.name.startsWith('order:') || names.has(z.name), `${k}-${n} ${z.name}`).toBe(true)
            if (z.rect) for (const v of [z.rect.x, z.rect.y, z.rect.w, z.rect.h]) expect(Number.isFinite(v)).toBe(true)
            acted.length = 0; clicked.length = 0
            z.drop({ all: false })
            // a drop acts on one of the engine's own options (or clicks the decision's hotspot), nothing else
            for (const a of acted) expect(options.some((o) => JSON.stringify(o) === JSON.stringify(a)), `${k}-${n} ${z.name}`).toBe(true)
          }
        }
        if (!mine) expect(plan).toBe(NO_PLAN)
      }
    }
    expect(withPlan).toBeGreaterThan(8)
  })
})

describe('framing', () => {
  it('the area is the pieces and their zones; a window that holds it needs no camera move', () => {
    const { s, options } = load('pres_trade_place', 1)
    const plan = planOf(s, options, recorder(options).deps)
    const area = dragArea(plan)!
    for (const b of plan.board) { expect(b.p[0]).toBeGreaterThanOrEqual(area.x); expect(b.p[1]).toBeLessThanOrEqual(area.y + area.h) }
    expect(windowHolds({ x: area.x - 50, y: area.y - 50, w: area.w + 100, h: area.h + 100 }, area)).toBe(true)
    expect(windowHolds({ x: area.x + 100, y: area.y, w: area.w, h: area.h }, area)).toBe(false)
    expect(dragArea(NO_PLAN)).toBeNull()
  })
})

describe('what is drawn', () => {
  it('the stage draws a halo on the pieces that can be picked up (and nothing for an agent\'s decision)', () => {
    load('ops_chairman_action', 1)
    const html = renderToString(<DragLayer />)
    expect(html).not.toContain('dg-pad') // pads only while a piece is carried
    // (the plan is published by an effect, which a string render does not run: the halo list comes from the same pure plan)
    const { s, options } = load('ops_chairman_action', 1)
    expect(planOf(s, options, recorder(options).deps).board[0]!.piece.label).toMatch(/Drag a £1 coin/)
  })
  it('the mat marks the supply pieces and the bead of the deciding family as pick-up pieces, only that family', () => {
    const { s, options } = load('family_action', 1)
    const me = s.pending!.player!
    const withBead = { ...s, players: s.players.map((p) => (p.id === me ? { ...p, opportunity: 'enlist_officer' as const, opportunityRemoved: false } : p)) } as GameState
    const plan = planOf(withBead, options, recorder(options).deps, { targets: { anchors: { 'mat.action.enlist_officer': -1 } } })
    setDragPlan(plan)
    const mat = (owner: number) => renderToString(<MatCanvas plan={planMat({ s: withBead, owner, see: true })} k={0.5} />)
    const mine = mat(me)
    expect((mine.match(/data-drag-src="family"/g) ?? []).length).toBe(Math.min(11, 18)) // 11 pieces in the supply
    expect(mine).toContain('data-drag-src="bead"')
    expect(mat(me === 0 ? 1 : 0)).not.toContain('data-drag-src')
    setDragPlan(NO_PLAN)
    expect(mat(me)).not.toContain('data-drag-src')
    expect(dragStore.get().active).toBeNull()
  })
  it('the stylesheet carries the drag states, shake and reduced-motion off', () => {
    const css = readFileSync(join(import.meta.dirname, '../src/styles/table_drag.css'), 'utf8')
    for (const t of ['.dg-ghost', '.dg-pad', 'data-dg="over"', 'dg-shake', 'prefers-reduced-motion', 'data-dg-mat="away"']) expect(css).toContain(t)
  })
  it('the hotspot rings of the decision are untouched: the click path still has its anchors', () => {
    const { s } = load('ops_chairman_action', 1)
    expect(ui.get().boardTargets).toBeDefined()
    expect(s.pending!.kind).toBe('ops_chairman_action')
  })
})
