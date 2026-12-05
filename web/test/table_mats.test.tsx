// table_mats: the player-mat dock. mat_layout.ts anchors against the printed rasters (measured), the plan of pieces for every fixture, privacy of face-down
// cards, the decision spec builders, hotspot rings on the mat, the chip strip and the pure fit of the raised mat.
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { renderToString } from 'preact-render-to-string'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { FAMILY_ACTIONS } from '../../engine/src/data/index.js'
import type { Action, GameConfig, GameState } from '../../engine/src/types.js'
import { MatChips, MatDock, fitMat } from '../src/components/table/MatDock.js'
import { Tray } from '../src/components/table/Tray.js'
import {
  CHARTER, CHARTER_ROUNDEL_X, CROWN_CLIMATE_X, CROWN_IMG, CHARTER_ROUNDEL_Y, COMPACT_CROP, MAT_IMG, ROUNDEL, ROUNDEL_R, T, TABLEAU, VALUE_BOX, matAnchor, matFrame, planMat, rowPitch, valueBoxCentre,
  type MatItem, type MatPlan,
} from '../src/components/table/mat_layout.js'
import { MatCanvas } from '../src/components/table/mat_pieces.js'
import { closeMat, matdock, pinMat, raisedOf, togglePin } from '../src/components/table/mat_state.js'
import { FAMILIES } from '../src/lib/families.js'
import { setManifest, asset } from '../src/lib/assets.js'
import { faceKey } from '../src/lib/cardfaces.js'
import { loadState, session } from '../src/session.js'
import { ui, type BoardTargets } from '../src/ui.js'
import { VIEWS } from '../src/views/registry.js'
import '../src/views/index.js'
import { cardOptionPicks, familyMatSpec, matSpec, mergeSpec } from '../src/views/mat_targets.js'

// record what every view hands to ui.useBoardTargets (the real hook still runs)
const captured: BoardTargets[] = []
vi.mock('../src/ui.js', async (orig) => {
  const m = await orig<typeof import('../src/ui.js')>()
  return { ...m, useBoardTargets: (t: BoardTargets | null) => { captured.push(t ?? {}); m.useBoardTargets(t) } }
})

const dir = join(import.meta.dirname, '../fixtures')
const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json') && f !== 'index.json') : []
const mp = join(import.meta.dirname, '../assets/manifest.json')
if (existsSync(mp)) setManifest(JSON.parse(readFileSync(mp, 'utf8')))

const load = (f: string): { state: GameState; config: GameConfig; options: Action[] } => {
  const d = JSON.parse(readFileSync(join(dir, f), 'utf8')) as { state: GameState; config: GameConfig }
  loadState(d.state, d.config)
  return { state: d.state, config: d.config, options: session.get().options }
}
const size = (file: string): [number, number] => {
  const b = readFileSync(join(import.meta.dirname, '../assets', file))
  const fmt = b.toString('ascii', 12, 16)
  if (fmt === 'VP8X') return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)]
  if (fmt === 'VP8 ') return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff]
  const v = b.readUInt32LE(21)
  return [1 + (v & 0x3fff), 1 + ((v >> 14) & 0x3fff)]
}

// ───────────────────────────── the printed rasters ─────────────────────────────
/** MEASURED in the browser on the real rasters (connected components of dark pixels, ring bounding boxes: centre x, centre y, outer diameter ~74). Order of the six: as found, sorted below. */
const MEASURED_BOARD: Record<string, [number, number][]> = {
  hastings: [[92, 332], [338, 332], [92, 413], [338, 413], [92, 493], [338, 493]],
  benyon: [[90, 332], [336, 332], [90, 413], [336, 413], [90, 494], [336, 494]],
  paxton: [[92, 332], [338, 332], [92, 413], [338, 413], [92, 493], [338, 493]],
  larkins: [[92, 332], [338, 332], [92, 413], [338, 412], [91, 493], [338, 493]],
  walsh: [[92, 332], [338, 332], [92, 413], [338, 413], [92, 493], [338, 493]],
  sykes: [[92, 332], [338, 332], [92, 413], [338, 413], [92, 493], [338, 493]],
}
const MEASURED_CHARTER_X: Record<string, number[]> = {
  hastings: [869, 955, 1041, 1128, 1214, 1299], benyon: [869, 955, 1041, 1128, 1214, 1299], paxton: [869, 955, 1041, 1128, 1214, 1299],
  larkins: [869, 955, 1041, 1128, 1214, 1299], walsh: [867, 953, 1039, 1126, 1212, 1297], sykes: [867, 953, 1039, 1126, 1212, 1297],
}
describe('mat_layout against the printed art', () => {
  it('every family mat raster is 1400 x 577 (the frame the anchors live in)', () => {
    for (const f of FAMILIES) {
      expect(size(`mats/family_${f.id}_board.webp`)).toEqual([MAT_IMG.w, MAT_IMG.h])
      expect(size(`mats/family_${f.id}_charter.webp`)).toEqual([MAT_IMG.w, MAT_IMG.h])
    }
  })
  it('the six action roundels sit on the measured rings of all six boards (within 3 px)', () => {
    for (const f of FAMILIES) {
      const m = MEASURED_BOARD[f.id]!
      for (const a of FAMILY_ACTIONS) {
        const [x, y] = ROUNDEL[a]
        const near = m.filter(([mx, my]) => Math.hypot(mx - x, my - y) <= 3)
        expect(near.length, `${f.id} ${a}`).toBe(1)
      }
    }
  })
  it('roundels do not overlap (ring diameter 74, pitch >= 80) and lie inside the left third of the board', () => {
    const pts = FAMILY_ACTIONS.map((a) => ROUNDEL[a])
    for (let i = 0; i < pts.length; i++) {
      expect(pts[i]![0] + ROUNDEL_R).toBeLessThan(COMPACT_CROP)
      for (let j = i + 1; j < pts.length; j++) expect(Math.hypot(pts[i]![0] - pts[j]![0], pts[i]![1] - pts[j]![1])).toBeGreaterThanOrEqual(2 * ROUNDEL_R + 5)
    }
  })
  it('the charter repeats the six icons in a row at the measured x (within 3 px)', () => {
    for (const f of FAMILIES) CHARTER_ROUNDEL_X.forEach((x, i) => expect(Math.abs(x - MEASURED_CHARTER_X[f.id]![i]!)).toBeLessThanOrEqual(3))
    expect(CHARTER_ROUNDEL_Y).toBeGreaterThan(MAT_IMG.h * 0.8)
  })
  it('the ten Value boxes tile the printed track (measured rules at x 448 ... 1121) and the printed places lie on the card', () => {
    expect(valueBoxCentre(0)[0]).toBeCloseTo(448.5 + 33.6, 0)
    expect(VALUE_BOX.x0 + VALUE_BOX.pitch * 10).toBeCloseTo(1121, 0)
    expect(valueBoxCentre(99)).toEqual(valueBoxCentre(9)) // clamped to the last box
    for (const [x, y] of [CHARTER.india, CHARTER.london, CHARTER.strategy]) { expect(x).toBeGreaterThan(0); expect(x).toBeLessThan(MAT_IMG.w); expect(y).toBeGreaterThan(0); expect(y).toBeLessThan(MAT_IMG.h) }
    const r = CHARTER.ships
    expect(r.x + r.w).toBeLessThan(MAT_IMG.w)
    expect(r.y + r.h).toBeLessThan(MAT_IMG.h)
  })
  it('frames: wide = tableau beside the face, compact = tableau above it; Crown face is a portrait', () => {
    const w = matFrame('wide', 'board')
    expect(w).toMatchObject({ w: TABLEAU.w + MAT_IMG.w, h: MAT_IMG.h, face: { x: TABLEAU.w, y: 0, w: MAT_IMG.w } })
    const c = matFrame('compact', 'board')
    expect(c).toMatchObject({ w: TABLEAU.w, h: TABLEAU.h + MAT_IMG.h, face: { x: 0, y: TABLEAU.h, w: TABLEAU.w, crop: { w: COMPACT_CROP } } })
    expect(matFrame('compact', 'charter').w).toBe(MAT_IMG.w)
    const crown = matFrame('wide', 'board', true)
    expect(crown.face.w).toBeLessThan(MAT_IMG.w / 2)
  })
  it('tableau slots fit their rows and do not collide', () => {
    expect(T.rows.x + T.rows.w).toBeLessThanOrEqual(TABLEAU.w)
    const ys = Object.values(T.rows.ys)
    const h = Math.round((T.rows.card * 341) / 520)
    ys.forEach((y, i) => { expect(y + h).toBeLessThanOrEqual(i + 1 < ys.length ? ys[i + 1]! : T.small.y) })
    expect(T.small.y + Math.round((T.small.card * 813) / 520)).toBeLessThanOrEqual(T.supply.y - T.supply.size / 2 + 2)
    expect(T.supply.y + T.supply.size / 2).toBeLessThanOrEqual(TABLEAU.h)
    expect(T.supply.x + T.supply.max * T.supply.pitch).toBeLessThan(TABLEAU.w)
    expect(T.cash.x + T.cash.w).toBeLessThanOrEqual(T.tokens.x)
    expect(rowPitch(1, 144, 478)).toBe(150)
    expect(rowPitch(6, 144, 478)).toBeLessThan(144)
  })
})

// ───────────────────────────── the plan for every fixture ─────────────────────────────
const inside = (p: MatPlan, x: number, y: number, pad = 0) => x >= -pad && y >= -pad && x <= p.frame.w + pad && y <= p.frame.h + pad
describe('planMat on every fixture, every family', () => {
  for (const f of files) {
    it(f, () => {
      const { state } = load(f)
      for (const pl of state.players) for (const mode of ['wide', 'compact'] as const) {
        const p = planMat({ s: state, owner: pl.id, see: true, mode, face: 'board' })
        const keys = p.items.map((i) => i.key)
        expect(new Set(keys).size, `${f} p${pl.id} unique keys`).toBe(keys.length)
        for (const it of p.items) {
          expect(Number.isFinite(it.x) && Number.isFinite(it.y), `${it.key}`).toBe(true)
          expect(inside(p, it.x, it.y, 20), `${f} p${pl.id} ${it.key} at ${it.x},${it.y} in ${p.frame.w}x${p.frame.h}`).toBe(true)
        }
        // every enterprise, spouse and held office of the family has a piece AND a hotspot anchor
        for (const e of Object.values(state.enterprises).filter((q) => q.owner === pl.id)) {
          expect(p.items.some((i) => i.t === 'card' && i.id === e.id), e.id).toBe(true)
          expect(p.anchors[matAnchor.ent(e.id)], e.id).toBeTruthy()
        }
        for (const sp of pl.spouses) expect(p.anchors[matAnchor.spouse(sp)]).toBeTruthy()
        for (const o of p.offices) { expect(state.offices[o].holder).toBe(pl.id); expect(p.anchors[matAnchor.office(o)]).toBeTruthy() }
        // cards are real art (manifest has the face)
        for (const it of p.items) if (it.t === 'card' && !it.faceDown) expect(asset(faceKey(it.id)), it.id).toBeTruthy()
        // the six roundels have anchors on the family board face
        if (!pl.isCrown) for (const a of FAMILY_ACTIONS) expect(p.anchors[matAnchor.action(a)]).toBeTruthy()
        // cash coins add up (up to 5 shown per denomination; the rest is the printed ×n)
        const coins = p.items.filter((i): i is Extract<MatItem, { t: 'coin' }> => i.t === 'coin')
        if (pl.cash > 0) expect(coins.length).toBeGreaterThan(0)
        expect(coins.reduce((n, c) => n + c.value, 0)).toBeLessThanOrEqual(pl.cash)
        const html = renderToString(<MatCanvas plan={p} k={0.5} />)
        expect(html).not.toMatch(/NaN|undefined|\[object/)
      }
    })
  }
})

describe('what a mat shows', () => {
  let s: GameState
  beforeAll(() => { s = JSON.parse(JSON.stringify(load('family_action-1.json').state)) as GameState })
  const withStuff = (): GameState => {
    const st = JSON.parse(JSON.stringify(s)) as GameState
    const pl = st.players[1]!
    pl.cash = 27
    pl.vp = 7
    pl.trophies = 2
    pl.lawTokens = 1
    pl.opportunity = 'purchase_workshop'
    pl.opportunityRemoved = false
    pl.blackmail = [{ id: 'bm_company_fraud', faceUp: false }, { id: 'bm_envoy_to_the_mughals', faceUp: true }]
    pl.spouses = ['spouse_mr_rochester']
    const yard = Object.values(st.enterprises).find((e) => e.kind === 'shipyard')!
    yard.owner = 1
    const ws = Object.values(st.enterprises).find((e) => e.kind === 'workshop')!
    ws.owner = 1
    ws.invested = true
    st.offices.president_bombay.holder = 1
    st.offices.president_bombay.fatigue = 2
    st.offices.president_bombay.treasury = 4
    return st
  }
  it('cash as real coins with greedy change, VP / trophy / law tokens, the bead on its action, family pieces in the supply', () => {
    const st = withStuff()
    const p = planMat({ s: st, owner: 1, see: true })
    const coins = p.items.filter((i) => i.t === 'coin').map((i) => (i as Extract<MatItem, { t: 'coin' }>).value).sort((a, b) => b - a)
    expect(coins).toEqual([10, 10, 5, 2]) // 27 = 10+10+5+2
    expect(p.items.some((i) => i.t === 'ink' && /Treasury\s+£27/.test(i.text))).toBe(true)
    expect(p.items.find((i) => i.t === 'vp')).toMatchObject({ label: '7 VP' })
    expect(p.items.filter((i) => i.t === 'token' && i.name === 'trophy')).toHaveLength(2)
    expect(p.items.filter((i) => i.t === 'token' && i.name === 'passed_law')).toHaveLength(1)
    const bead = p.items.find((i) => i.t === 'bead')!
    const r = p.anchors[matAnchor.action('purchase_workshop')]!
    expect(Math.abs(bead.x - (r.x + r.w / 2))).toBeLessThan(ROUNDEL_R) // on the roundel of its action
    expect(Math.abs(bead.y - (r.y + r.h / 2))).toBeLessThan(ROUNDEL_R)
    expect(p.items.filter((i) => i.t === 'family').length).toBeGreaterThan(0)
    const fam = p.items.filter((i) => i.t === 'family') as Extract<MatItem, { t: 'family' }>[]
    expect(new Set(fam.map((x) => x.family)).size).toBe(1)
    expect(p.offices).toContain('president_bombay')
    expect(p.items.filter((i) => i.t === 'cube' && i.kind === 'fatigue')).toHaveLength(2)
    expect(p.items.some((i) => i.t === 'ink' && i.text === '£4')).toBe(true) // the office treasury
  })
  it('the opportunity bead is gone once the marker is removed', () => {
    const st = withStuff()
    st.players[1]!.opportunityRemoved = true
    expect(planMat({ s: st, owner: 1, see: true }).items.some((i) => i.t === 'bead')).toBe(false)
  })
  it('enterprises sit in their rows: shipyards above workshops above luxuries; an invested workshop shows its back', () => {
    const st = withStuff()
    const p = planMat({ s: st, owner: 1, see: true })
    const card = (id: string) => p.items.find((i) => i.t === 'card' && i.id === id) as Extract<MatItem, { t: 'card' }>
    const yard = Object.values(st.enterprises).find((e) => e.kind === 'shipyard' && e.owner === 1)!
    const ws = Object.values(st.enterprises).find((e) => e.kind === 'workshop' && e.owner === 1)!
    expect(card(yard.id).y).toBeLessThan(card(ws.id).y)
    expect(card(ws.id).showBack).toBe(true)
    expect(p.items.some((i) => i.t === 'token' && i.name.startsWith('ship_'))).toBe(true) // the shipyard's ship token
  })
  it('another family\'s face-down blackmail never shows its identity; its owner sees it', () => {
    const st = withStuff()
    const hidden = planMat({ s: st, owner: 1, see: false })
    const down = hidden.items.filter((i) => i.t === 'card' && i.faceDown) as Extract<MatItem, { t: 'card' }>[]
    expect(down).toHaveLength(1)
    const html = renderToString(<MatCanvas plan={hidden} k={0.5} />)
    expect(html).not.toContain('company_fraud')
    expect(html).not.toMatch(/Company Fraud/i)
    expect(JSON.stringify(down)).not.toContain('company_fraud')
    expect(hidden.items.some((i) => i.t === 'card' && i.id === 'bm_envoy_to_the_mughals')).toBe(true) // the played (face-up) one is public
    const own = planMat({ s: st, owner: 1, see: true })
    expect(own.items.some((i) => i.t === 'card' && i.id === 'bm_company_fraud' && !i.faceDown)).toBe(true)
    const peeked = planMat({ s: st, owner: 1, see: false, peek: new Set(['bm_company_fraud']) })
    expect(peeked.items.some((i) => i.t === 'card' && i.id === 'bm_company_fraud' && !i.faceDown)).toBe(true)
  })
  it('offices overflow squeezes the rail instead of leaving the mat', () => {
    const st = withStuff()
    for (const o of Object.keys(st.offices) as (keyof GameState['offices'])[]) { st.offices[o].holder = 1; st.offices[o].inPlay = true }
    const p = planMat({ s: st, owner: 1, see: true })
    expect(p.offices.length).toBeGreaterThan(8)
    for (const it of p.items) if (it.t === 'card' && it.key.startsWith('office:')) expect(it.y).toBeLessThan(TABLEAU.h)
  })
  it('the firm charter (Deregulation): value cube on its Value box, treasuries as coins, shares as family pieces, strategy hidden from others', () => {
    const st = withStuff()
    st.players[1]!.firm = { manager: 1, shares: [1, 1, 2], valueIndex: 3, london: 13, india: 6, dividend: null, strategy: { kind: 'sail', zone: 'E', bid: 3 }, tradeInitiative: null }
    const p = planMat({ s: st, owner: 1, see: false, face: 'charter' })
    expect(p.face).toBe('charter')
    const cube = p.items.find((i) => i.t === 'cube' && i.kind === 'firm')!
    const [vx, vy] = valueBoxCentre(3)
    expect(cube.x).toBe(p.frame.face.x + vx)
    expect(cube.y).toBe(p.frame.face.y + vy)
    expect(p.items.filter((i) => i.key.startsWith('fsh:'))).toHaveLength(3)
    const lon = p.items.filter((i) => i.t === 'coin' && i.key.startsWith('london:')) as Extract<MatItem, { t: 'coin' }>[]
    expect(lon.reduce((n, c) => n + c.value, 0)).toBe(13)
    expect(p.items.find((i) => i.t === 'plaque')).toMatchObject({ text: 'Set (hidden)' })
    expect(planMat({ s: st, owner: 1, see: true, face: 'charter' }).items.find((i) => i.t === 'plaque')).toMatchObject({ text: 'Sail E, bid £3' })
    // no firm: the charter does not exist, the plan falls back to the family board
    expect(planMat({ s: withStuff(), owner: 1, see: true, face: 'charter' }).face).toBe('board')
  })
  it('the Crown has a mat too (its printed board, its supply)', () => {
    const f = files.find((x) => x.startsWith('crown_choose'))
    if (!f) return
    const { state } = load(f)
    const c = state.players.find((q) => q.isCrown)!
    const p = planMat({ s: state, owner: c.id, see: false })
    expect(p.crown).toBe(true)
    expect(p.items.some((i) => i.t === 'family')).toBe(true)
    expect(p.anchors[matAnchor.action('enlist_writer')]).toBeUndefined()
    // the climate cube stands on the printed climate circle of the Crown board, the promise cubes lie in the tableau (12 in all)
    const cl = p.items.find((i) => i.key === 'climate')!
    const k = p.frame.face.h / CROWN_IMG.h
    expect(cl.x).toBeCloseTo(p.frame.face.x + CROWN_CLIMATE_X[state.crown!.climate]! * k, 5)
    expect(p.items.filter((i) => i.t === 'ink' && /^×\d+$/.test(i.text) && i.key.startsWith('cc:')).length).toBeGreaterThan(0)
  })
})

// ───────────────────────────── decisions answered on the mat ─────────────────────────────
describe('decision specs on the mat', () => {
  it('family_action: a ring on each action roundel you can take; params actions are local picks, the rest act', () => {
    const { state, options } = load('family_action-1.json')
    const setSel = vi.fn()
    const go = vi.fn()
    const sp = familyMatSpec({ actions: FAMILY_ACTIONS, options, sel: null, choice: null, params: (a) => a === 'enlist_writer' || a === 'seek_share', label: (a) => `do ${a}`, setSel, go })!
    const offered = FAMILY_ACTIONS.filter((a) => options.some((o) => o.type === 'family_action' && o.action === a))
    expect(offered.length).toBeGreaterThan(0)
    expect(Object.keys(sp.anchors).sort()).toEqual(offered.map((a) => matAnchor.action(a)).sort())
    for (const a of offered) {
      expect(sp.labels![matAnchor.action(a)]).toBe(`do ${a}`)
      sp.local![matAnchor.action(a)]!()
    }
    expect(setSel).toHaveBeenCalledWith('enlist_writer')
    const direct = offered.filter((a) => a !== 'enlist_writer' && a !== 'seek_share')
    expect(go).toHaveBeenCalledTimes(direct.length)
    expect(state.pending?.kind).toBe('family_action')
  })
  it('no rings once an action is opened on the dock (the board takes over) or while a prize is chosen', () => {
    const { options } = load('family_action-1.json')
    const base = { actions: FAMILY_ACTIONS, options, params: () => false, label: () => '', setSel: vi.fn(), go: vi.fn() }
    expect(familyMatSpec({ ...base, sel: 'enlist_writer', choice: null })).toBeNull()
    expect(familyMatSpec({ ...base, sel: null, choice: [0] })).toBeNull()
  })
  it('mergeSpec keeps the board half\'s focus and adds the mat anchors', () => {
    const m = matSpec({ [matAnchor.ent('ship:Atlas')]: { label: 'x', idx: 4 } }, 'hint')!
    expect(m.anchors).toEqual({ 'mat.ent.ship:Atlas': 4 })
    const merged = mergeSpec({ anchors: { 'prizes.0.rect': 1 }, focus: ['prizes.0'], hint: 'board' }, m)!
    expect(merged.anchors).toEqual({ 'prizes.0.rect': 1, 'mat.ent.ship:Atlas': 4 })
    expect(merged.focus).toEqual(['prizes.0'])
    expect(merged.hint).toBe('board')
    expect(mergeSpec(null, m)).toBe(m)
    expect(matSpec({})).toBeNull()
  })
  it('options that name your enterprise / blackmail card (discard, fit a ship) get a ring on that card', () => {
    const { state } = load('family_action-1.json')
    const st = JSON.parse(JSON.stringify(state)) as GameState
    const yard = Object.values(st.enterprises).find((e) => e.kind === 'shipyard')!
    yard.owner = 0
    const other = Object.values(st.enterprises).find((e) => e.kind === 'shipyard' && e.id !== yard.id)!
    other.owner = 2
    st.players[0]!.blackmail = [{ id: 'bm_company_fraud', faceUp: false }]
    const options: Action[] = [
      { type: 'fit_ship', player: 0, yard: yard.id }, { type: 'fit_ship', player: 0, yard: other.id },
      { type: 'force_discard', player: 0, item: 'blackmail', id: 'bm_company_fraud' }, { type: 'force_discard', player: 0, item: 'share', immature: false },
    ]
    const picks = cardOptionPicks(st, 0, options, () => 'go')
    expect(Object.keys(picks).sort()).toEqual([matAnchor.blackmail('bm_company_fraud'), matAnchor.ent(yard.id)].sort()) // the other family's yard is not on your mat
    expect(picks[matAnchor.ent(yard.id)]!.idx).toBe(0)
    expect(picks[matAnchor.blackmail('bm_company_fraud')]!.idx).toBe(2)
  })
})

describe('the decision views publish mat anchors that exist on the decider\'s mat', () => {
  const kinds = ['family_action', 'parl_tax_return', 'parl_window_return', 'cards_force_trade', 'firms_action']
  let seen = 0
  for (const f of files.filter((x) => kinds.includes(x.replace(/-\d+\.json$/, '')))) {
    it(f, () => {
      const { state, options } = load(f)
      const kind = state.pending!.kind
      captured.length = 0
      const r = VIEWS[kind]!({ state, pending: state.pending!, options, act: () => true, viewer: null })
      expect(renderToString(<>{r.node}</>)).not.toContain('View error')
      const t = captured[captured.length - 1] ?? {}
      const plan = planMat({ s: state, owner: state.pending!.player!, see: true })
      for (const [a, idx] of Object.entries(t.anchors ?? {})) {
        if (!a.startsWith('mat.')) continue
        seen++
        expect(plan.anchors[a], `${f}: ${a} is a place on the mat of the player who decides`).toBeTruthy()
        if (idx >= 0) expect(options[idx], `${f}: option behind ${a}`).toBeTruthy()
        else expect(t.anchorActions?.[a], `${f}: handler for ${a}`).toBeTypeOf('function')
      }
    })
  }
  it('at least the family action roundels were published', () => expect(seen).toBeGreaterThan(5))
})

// ───────────────────────────── the dock ─────────────────────────────
describe('chips, hotspot rings, raise state', () => {
  it('one chip per family, with the wooden piece, the name and the purse, and no dashboard words', () => {
    const { state } = load('family_action-1.json')
    session.set({ viewer: 0, seatKinds: state.players.map((_, i) => (i === 0 ? 'human' : 'bot')) })
    const html = renderToString(<MatChips />)
    expect((html.match(/class="matchip /g) ?? []).length).toBe(state.players.length)
    expect(html).toContain('families/coin_')
    expect(html).toContain('pc-fam') // the real FamilyPiece
    expect(html).toContain(`£${state.players[0]!.cash}`)
    expect(html).toContain('aria-expanded="false"')
    expect(html).not.toMatch(/Dashboard|Stats/)
  })
  it('nothing of any mat is rendered while none is raised', () => {
    closeMat()
    matdock.set({ auto: null, hover: null, pinned: null })
    const html = renderToString(<MatDock />)
    expect(html).not.toContain('matpanel')
    expect(html).not.toContain('mat-canvas')
  })
  it('hover < auto < pin; click pins, click again lets go', () => {
    closeMat()
    matdock.set({ hover: 2, auto: 1, pinned: null })
    expect(raisedOf(matdock.get())).toBe(2)
    matdock.set({ hover: null })
    expect(raisedOf(matdock.get())).toBe(1)
    pinMat(3)
    expect(raisedOf(matdock.get())).toBe(3)
    togglePin(3)
    expect(matdock.get().pinned).toBeNull()
    togglePin(0)
    togglePin(1)
    expect(matdock.get().pinned).toBe(1) // another chip switches the pin
    closeMat('k')
    expect(matdock.get()).toMatchObject({ pinned: null, hover: null, dismissed: 'k' })
    matdock.set({ auto: null, dismissed: null })
  })
  it('the decider\'s mat carries the open rings; another family\'s mat does not', () => {
    const { state, options } = load('family_action-1.json')
    const me = state.pending!.player!
    const idx = options.findIndex((o) => o.type === 'family_action')
    ui.set({ boardTargets: { anchors: { [matAnchor.action('enlist_officer')]: idx }, anchorLabels: { [matAnchor.action('enlist_officer')]: 'Enlist an officer' } } })
    const mine = renderToString(<MatCanvas plan={planMat({ s: state, owner: me, see: true })} k={0.5} />)
    expect(mine).toContain('mat-hot')
    expect(mine).toContain('Enlist an officer')
    const other = renderToString(<MatCanvas plan={planMat({ s: state, owner: (me + 1) % state.players.length, see: false })} k={0.5} />)
    expect(other).not.toContain('mat-hot')
    ui.set({ boardTargets: {} })
  })
  it('a ring names only anchors that exist on that mat', () => {
    const { state, options } = load('family_action-1.json')
    const me = state.pending!.player!
    ui.set({ boardTargets: { anchors: { 'mat.ent.ship:Nowhere': 0, [matAnchor.action('seek_share')]: Math.max(0, options.findIndex((o) => o.type === 'family_action')) } } })
    const html = renderToString(<MatCanvas plan={planMat({ s: state, owner: me, see: true })} k={0.5} />)
    expect((html.match(/class="mat-hot /g) ?? []).length).toBe(1)
    ui.set({ boardTargets: {} })
  })
  it('the Tray no longer carries the dashboard-like family mats', () => {
    load('family_action-1.json')
    const html = renderToString(<Tray />)
    expect(html).not.toContain('class="panel mats"')
    expect(html).not.toContain('tray-mats')
    expect(html).toContain('tray-parl')
  })
})

describe('fitMat', () => {
  const frame = matFrame('wide', 'board')
  it('wide: the biggest scale that fits beside the decision panel, never above 1, centred in the free space', () => {
    const f = fitMat({ w: 1500, h: 900 }, 440, false, frame)
    expect(f.mode).toBe('wide')
    expect(f.k).toBeLessThanOrEqual(1)
    expect(f.k).toBeGreaterThanOrEqual(0.45)
    expect(f.left).toBeGreaterThanOrEqual(12)
    expect(f.left + f.w).toBeLessThanOrEqual(1500 - 440 + 12)
    expect(f.h).toBeLessThanOrEqual(900 * 0.44 + 60)
  })
  it('too little room beside the panel: the mat may cover part of it rather than shrink below 0.45', () => {
    const f = fitMat({ w: 1000, h: 700 }, 360, false, frame)
    expect(f.k).toBeGreaterThanOrEqual(0.45 - 1e-9)
    expect(f.left + f.w).toBeLessThanOrEqual(1000)
  })
  it('narrow: compact frame, scale between 0.42 and 1, on screen', () => {
    const c = matFrame('compact', 'board')
    const f = fitMat({ w: 390, h: 800 }, 0, true, c)
    expect(f.mode).toBe('compact')
    expect(f.k).toBeGreaterThanOrEqual(0.42)
    expect(f.k).toBeLessThanOrEqual(1)
    expect(f.left).toBeGreaterThanOrEqual(6)
    expect(f.w).toBeLessThanOrEqual(390)
  })
})

describe('whole-game soak: mats of bot-played games', () => {
  it('every seat plans cleanly at every 40th step of a bot game, with and without privacy', async () => {
    const { chooseAction, makeRng } = await import('../../engine/src/bot.js')
    const { newGame, legalActions, apply } = await import('../../engine/src/engine.js')
    const rng = makeRng(31)
    const g = newGame({ scenario: '1710', players: 4, seed: 9, names: ['Hastings', 'Benyon', 'Walsh', 'Larkins'] })
    let st = g
    let n = 0
    while (st.pending && n < 1500) {
      const a = chooseAction(st, legalActions(st), rng)
      st = apply(st, a).state
      n++
      if (n % 40 === 0) {
        loadState(st, { scenario: '1710', players: 4, seed: 9, names: ['Hastings', 'Benyon', 'Walsh', 'Larkins'] })
        for (const pl of st.players) for (const see of [true, false]) {
          const p = planMat({ s: st, owner: pl.id, see })
          expect(new Set(p.items.map((i) => i.key)).size).toBe(p.items.length)
          expect(renderToString(<MatCanvas plan={p} k={0.5} />)).not.toMatch(/NaN|undefined/)
        }
      }
    }
    expect(n).toBeGreaterThan(200)
  })
})
