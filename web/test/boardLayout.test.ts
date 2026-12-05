import { describe, expect, it } from 'vitest'
import {
  allAnchors, armies, balance, BOARD_H, BOARD_W, court, debt, layout, offices, ORDER_POS, DOME_POS, REGION_IDS, REGION_POLY, pointInRegion, distanceToRegion,
  pensioners, phase, PHASE_ORDER, prizes, ptInRect, rectInRect, seaZones, slotsAlong, standing, turn, UNREST_SPOTS, vp, vpNeg, votes, vacantOffices, londonSeason,
  type Pt, type Rect, type TrackLike,
} from '../src/boardLayout.js'
import { STOCK_PRICES, PRIZES } from '../../engine/src/data/index.js'

const board: Rect = { x: 0, y: 0, w: BOARD_W, h: BOARD_H }
const isPt = (v: unknown): v is Pt => Array.isArray(v) && v.length === 2 && typeof v[0] === 'number'
const isRect = (v: unknown): v is Rect => typeof v === 'object' && v !== null && !Array.isArray(v) && 'w' in v && 'h' in v && 'x' in v

describe('boardLayout: global invariants', () => {
  const anchors = allAnchors()
  it('has a lot of anchors with unique, non-empty names', () => {
    expect(anchors.length).toBeGreaterThan(600)
    const names = anchors.map((a) => a.name)
    expect(names.every((n) => n.length > 0 && !n.startsWith('.'))).toBe(true)
    expect(new Set(names).size).toBe(names.length)
  })
  it('every anchor and rect is inside the board', () => {
    for (const a of anchors) {
      if (a.kind === 'pt') expect(ptInRect([a.x, a.y], board), a.name).toBe(true)
      else expect(rectInRect(a, board), a.name).toBe(true)
      expect(Number.isFinite(a.x) && Number.isFinite(a.y), a.name).toBe(true)
    }
  })
  it('region polygons are inside the board', () => {
    for (const r of REGION_IDS) for (const p of REGION_POLY[r]) expect(ptInRect(p, board), r).toBe(true)
  })
})

describe('boardLayout: tracks', () => {
  const monotone = (t: readonly Pt[], axis: 0 | 1, dir: 1 | -1): boolean => t.every((p, i) => i === 0 || (p[axis] - t[i - 1]![axis]) * dir > 0)
  it('has the printed number of spaces', () => {
    expect(standing).toHaveLength(8)
    expect(debt).toHaveLength(9)
    expect(balance).toHaveLength(41)
    expect(vp).toHaveLength(21)
    expect(Object.keys(vpNeg)).toHaveLength(3)
    expect(Object.keys(votes)).toHaveLength(21)
    expect(Object.keys(turn)).toHaveLength(8)
    expect(layout.tracks.powerTree).toHaveLength(4)
    expect(PHASE_ORDER).toHaveLength(17)
    expect(Object.keys(phase)).toHaveLength(17)
  })
  it('standing / debt / balance / vp run left to right with even spacing on one row', () => {
    for (const [t, pitch] of [[standing, 61.17], [debt, 53.77], [balance, 54.27], [vp, 48.655]] as const) {
      expect(monotone(t, 0, 1)).toBe(true)
      expect(new Set(t.map((p) => p[1])).size).toBe(1)
      for (let i = 1; i < t.length; i++) expect(Math.abs(t[i]![0] - t[i - 1]![0] - pitch)).toBeLessThan(0.3)
    }
  })
  it('negative vp spaces run down, below vp 0', () => {
    expect(vpNeg[1][1]).toBeLessThan(vpNeg[2][1])
    expect(vpNeg[2][1]).toBeLessThan(vpNeg[3][1])
    expect(vpNeg[1][0]).toBeCloseTo(vp[0]![0], 0)
    expect(vpNeg[1][1]).toBeGreaterThan(vp[0]![1])
  })
  it('votes run top (+10, Pass) to bottom (-10, Fail), 0 in the middle', () => {
    const ys = Array.from({ length: 21 }, (_, i) => votes[10 - i]![1])
    expect(ys.every((y, i) => i === 0 || y > ys[i - 1]!)).toBe(true)
    expect(votes[0]![1]).toBeGreaterThan(590)
    expect(votes[0]![1]).toBeLessThan(600)
    expect(layout.votePass.y).toBeLessThan(votes[10]![1])
    expect(layout.voteFail.y).toBeGreaterThan(votes[-10]![1])
  })
  it('turn track runs down the left ribbon', () => {
    const ys = Array.from({ length: 8 }, (_, i) => turn[i + 1]![1])
    expect(ys.every((y, i) => i === 0 || y > ys[i - 1]!)).toBe(true)
  })
  it('standing is above debt, power tree between them and the balance track at the bottom', () => {
    expect(standing[0]![1]).toBeLessThan(debt[0]![1])
    expect(balance[0]![1]).toBeGreaterThan(1100)
    expect(layout.tracks.powerTree[0]![1]).toBeLessThan(layout.tracks.powerTree[1]![1])
    expect(layout.tracks.powerTree[1]![1]).toBeLessThan(layout.tracks.powerTree[2]![1])
    expect(layout.tracks.powerTree[2]![1]).toBe(layout.tracks.powerTree[3]![1])
  })
  it('slotsAlong returns the stretch in order, both directions, and handles signed tracks', () => {
    expect(slotsAlong(balance, 3, 6)).toEqual([balance[3], balance[4], balance[5], balance[6]])
    expect(slotsAlong(balance, 6, 3)).toEqual([balance[6], balance[5], balance[4], balance[3]])
    expect(slotsAlong(votes as TrackLike, -1, 1)).toEqual([votes[-1], votes[0], votes[1]])
    expect(slotsAlong(standing, 0, 99)).toHaveLength(8)
  })
  it('phase pawns follow the ribbon: left down, bottom right, right down', () => {
    const p = PHASE_ORDER.map((k) => phase[k])
    expect(p[0]![1]).toBeLessThan(p[3]![1])
    expect(p[4]![0]).toBeLessThan(p[10]![0])
    expect(p[11]![1]).toBeLessThan(p[16]![1])
  })
})

describe('boardLayout: boxes contain their slots', () => {
  it('every object with a rect/card holds all of its points and sub-rects', () => {
    const bad: string[] = []
    const visit = (name: string, v: unknown, box: Rect | null): void => {
      if (v === null || v === undefined || typeof v !== 'object') return
      if (isPt(v)) { if (box && !ptInRect(v, box, 0.5)) bad.push(name); return }
      if (isRect(v)) { if (box && !rectInRect(v, box, 0.5)) bad.push(name); return }
      let b = box
      const o = v as Record<string, unknown>
      if (!Array.isArray(v)) {
        if (isRect(o.rect)) b = o.rect
        else if (isRect(o.card)) b = o.card
      }
      for (const [k, c] of Object.entries(o)) {
        if (k === 'rect' || k === 'card' || k === 'ribbon' || k === 'bbox') continue
        if (name === 'court' && k === 'chairman') continue // the Chairman's piece is on his roundel in the red ribbon (owner, round 12)
        if (name === 'offices.chairman' && k === 'holder') continue
        // sub boxes (treasury/writers/...) are checked against their parent card, then against themselves below
        visit(`${name}.${k}`, c, b)
      }
    }
    for (const k of ['prizes', 'court', 'pensioners', 'vacantOffices', 'londonSeason', 'armies', 'offices', 'seaZones', 'china'] as const) visit(k, layout[k], null)
    expect(bad).toEqual([])
  })
  it('five prizes top to bottom matching engine data; each has 6 slots', () => {
    expect(prizes).toHaveLength(5)
    expect(PRIZES).toHaveLength(5)
    prizes.forEach((p, i) => {
      expect(p.slots).toHaveLength(6)
      expect(p.windows).toHaveLength(PRIZES[i]!.windows)
      expect(p.vp === null).toBe(PRIZES[i]!.vp === 0)
      expect(p.upkeep === null).toBe(PRIZES[i]!.upkeep === 0)
      if (i) expect(p.rect.y).toBeGreaterThan(prizes[i - 1]!.rect.y)
    })
  })
  it('five stock ovals in STOCK_PRICES order, left to right', () => {
    expect(court.stock.map((s) => s.price)).toEqual(STOCK_PRICES)
    court.stock.forEach((s, i) => { if (i) expect(s.center[0]).toBeGreaterThan(court.stock[i - 1]!.center[0]) })
    expect(court.slots.length).toBeGreaterThanOrEqual(12)
    expect(court.chairman).toEqual(phase.chairman) // the Chairman's piece covers his roundel in the red ribbon (owner, round 12)
  })
  it('pensioners, vacant offices and the london season', () => {
    expect(pensioners.slots.length).toBeGreaterThanOrEqual(12)
    expect(rectInRect(vacantOffices.stack, vacantOffices.rect)).toBe(true)
    expect(londonSeason.cards).toHaveLength(3)
    londonSeason.cards.forEach((c, i) => { if (i) expect(c.x).toBeGreaterThan(londonSeason.cards[i - 1]!.x + londonSeason.cards[i - 1]!.w) })
  })
  it('three armies with commander, ready and exhausted slots and the printed alliances', () => {
    expect(Object.keys(armies)).toEqual(['bombay', 'madras', 'bengal'])
    const ids = Object.values(armies).flatMap((a) => Object.keys(a.alliances)).sort()
    expect(ids).toEqual(['arcot', 'awadh', 'jagat_seths', 'nizam', 'orissa', 'rajput_prince', 'sikhs'])
    for (const a of Object.values(armies)) {
      expect(a.ready.length).toBeGreaterThanOrEqual(12)
      // the unbought alliances lie side by side in the striped half (owner, round 7), so Bengal (three) keeps 11; more tired pieces pile with a count
      expect(a.exhausted.length).toBeGreaterThanOrEqual(11)
      for (const p of Object.values(a.alliances)) expect(ptInRect(p, a.allianceHex)).toBe(true)
      // ready slots are above the banner, exhausted below; the commander oval sits between
      expect(Math.max(...a.ready.map((p) => p[1]))).toBeLessThan(a.commander[1])
      expect(Math.min(...a.exhausted.map((p) => p[1]))).toBeGreaterThan(a.commander[1])
    }
    expect(armies.madras.rect.y).toBeGreaterThan(armies.bombay.rect.y + armies.bombay.rect.h)
  })
  it('seven offices along the ribbon, left to right, each above its ribbon oval', () => {
    const ids = ['chairman', 'director_of_trade', 'manager_of_shipping', 'military_affairs', 'president_bombay', 'president_madras', 'president_bengal'] as const
    let prev = -1
    for (const id of ids) {
      const o = offices[id]
      expect(o.fatigue).toHaveLength(4)
      expect(o.card.y + o.card.h).toBeGreaterThan(1040)
      expect(o.ribbon[1]).toBeGreaterThan(o.card.y + o.card.h - 5)
      expect(o.holder[0]).toBeGreaterThan(prev)
      prev = o.holder[0]
    }
    for (const id of ['director_of_trade', 'manager_of_shipping', 'president_bombay', 'president_madras', 'president_bengal'] as const) {
      const t = offices[id].treasury!
      expect(ptInRect(t.spot, t.rect)).toBe(true)
      expect(rectInRect(t.rect, offices[id].card)).toBe(true)
    }
    for (const id of ['president_bombay', 'president_madras', 'president_bengal'] as const) {
      const w = offices[id].writers!
      expect(w.slots.length).toBeGreaterThanOrEqual(12)
      expect(w.slots.every((p) => ptInRect(p, w.rect))).toBe(true)
    }
    expect(offices.military_affairs.officersInTraining!.slots.length).toBeGreaterThanOrEqual(6)
  })
  it('three sea zones with ship rows, none overlapping the right ribbon (x < 2170)', () => {
    for (const z of ['W', 'S', 'E'] as const) {
      const s = seaZones[z]
      expect(s.ships.length).toBeGreaterThanOrEqual(10)
      expect(s.tray.x + s.tray.w).toBeLessThan(2170)
      expect(s.ships.every((p) => ptInRect(p, s.tray))).toBe(true)
    }
  })
})

describe('boardLayout: the map', () => {
  it('17 orders, 8 domes, 8 unrest blocks, all on their own region', () => {
    expect(Object.keys(ORDER_POS)).toHaveLength(17)
    expect(Object.keys(DOME_POS)).toHaveLength(8)
    for (const r of REGION_IDS) {
      expect(UNREST_SPOTS[r]).toHaveLength(8)
      expect(distanceToRegion(r, DOME_POS[r]), `dome ${r}`).toBeLessThan(40)
    }
  })
  it('orders lie in the region named by their id', () => {
    for (const [id, p] of Object.entries(ORDER_POS)) {
      const r = id.replace(/_\d+$/, '') as (typeof REGION_IDS)[number]
      expect(distanceToRegion(r, p), id).toBeLessThan(40)
    }
  })
  it('unrest cubes sit on their own region and do not overlap each other', () => {
    for (const r of REGION_IDS) {
      const s = UNREST_SPOTS[r]
      for (const p of s) expect(pointInRegion(r, p), `unrest ${r}`).toBe(true)
      for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length; j++) expect(Math.hypot(s[i]![0] - s[j]![0], s[i]![1] - s[j]![1])).toBeGreaterThan(10)
    }
  })
})
