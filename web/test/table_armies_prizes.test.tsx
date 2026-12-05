// table_armies_prizes: the Armies and Prizes layers put every piece on the right printed anchor.
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { renderToString } from 'preact-render-to-string'
import { describe, expect, it } from 'vitest'
import { PRIZES } from '../../engine/src/data/index.js'
import type { GameState, Presidency } from '../../engine/src/types.js'
import { allAnchors, armies, prizes } from '../src/boardLayout.js'
import { ArmiesLayer } from '../src/components/table/layers/ArmiesLayer.js'
import { PrizesLayer } from '../src/components/table/layers/PrizesLayer.js'
import { armyPieceAnchor, armyPlacement } from '../src/components/table/layers/armies_slots.js'
import { prizePlacement } from '../src/components/table/layers/prizes_slots.js'
import { setManifest } from '../src/lib/assets.js'
import { loadState } from '../src/session.js'

const mp = join(import.meta.dirname, '../assets/manifest.json')
if (existsSync(mp)) setManifest(JSON.parse(readFileSync(mp, 'utf8')))
const dir = join(import.meta.dirname, '../fixtures')
const load = (f: string) => JSON.parse(readFileSync(join(dir, f), 'utf8')) as { state: GameState; config: never }
const PRES: Presidency[] = ['bombay', 'madras', 'bengal']
const anchors = new Map(allAnchors().map((a) => [a.name, a]))
const near = (p: readonly [number, number], q: { x: number; y: number }, d = 45) => Math.hypot(p[0] - q.x, p[1] - q.y) <= d

function withPieces(s: GameState): GameState {
  const c = structuredClone(s)
  c.armies.bombay.commander = 1
  c.armies.bombay.pieces = [
    { kind: 'officer', owner: 0, exhausted: false }, { kind: 'officer', owner: 1, exhausted: true },
    { kind: 'regiment', exhausted: false }, { kind: 'regiment', exhausted: true }, { kind: 'regiment', exhausted: false },
    { kind: 'alliance', id: 'sikhs', exhausted: false }, { kind: 'alliance', id: 'rajput_prince', exhausted: true },
  ]
  // overfull ready half: 25 regiments
  c.armies.madras.pieces = Array.from({ length: 25 }, () => ({ kind: 'regiment' as const, exhausted: false }))
  c.armies.bengal.pieces = [{ kind: 'alliance', id: 'awadh', exhausted: true }, { kind: 'alliance', id: 'jagat_seths', exhausted: true }, { kind: 'alliance', id: 'orissa', exhausted: true }]
  c.prizes = [[0, 1], [], [2, 2, 3], [], [0, 1, 2, 3, 4, 5, 0, 1]]
  return c
}

describe('armies layer', () => {
  const files = readdirSync(dir).filter((f) => f.endsWith('-1.json')).slice(0, 40)
  it('places every piece of every fixture on an existing anchor, inside its box, without exceptions', () => {
    for (const f of files) {
      const s = load(f).state
      for (const pres of PRES) {
        const pl = armyPlacement(s, pres)
        const box = armies[pres]
        expect(pl.items.length).toBe(s.armies[pres].pieces.length)
        for (const it of pl.items) {
          expect(anchors.has(it.anchor)).toBe(true)
          expect(it.p[0] >= box.rect.x - 5 && it.p[0] <= box.rect.x + box.rect.w + 5 && it.p[1] >= box.rect.y && it.p[1] <= box.rect.y + box.rect.h + 5).toBe(true)
        }
        expect(new Set(pl.items.map((i) => i.key)).size).toBe(pl.items.length)
      }
      loadState(s, load(f).config)
      const html = renderToString(<ArmiesLayer />) + renderToString(<PrizesLayer />)
      expect(html).not.toMatch(/undefined|NaN|\[object/)
    }
  })
  it('puts ready pieces on top-half slots, tired ones on striped slots, unbought alliances on the hexagon', () => {
    const base = files.length ? load(files[0]!).state : (null as never)
    const s = withPieces(base)
    const pl = armyPlacement(s, 'bombay')
    const by = (pred: (i: (typeof pl.items)[number]) => boolean) => pl.items.filter(pred)
    const box = armies.bombay
    for (const it of by((i) => !i.exhausted)) expect(it.anchor).toMatch(/^armies\.bombay\.ready\.\d+$/)
    for (const it of by((i) => i.exhausted && i.kind !== 'alliance')) expect(it.anchor).toMatch(/^armies\.bombay\.exhausted\.\d+$/)
    const raj = pl.items.find((i) => i.kind === 'alliance' && i.id === 'rajput_prince')!
    expect(raj.p[0]).toBeGreaterThan(box.allianceHex.x)
    expect(raj.p[0]).toBeLessThan(box.allianceHex.x + box.allianceHex.w)
    expect(near(raj.p, { x: box.allianceHex.x + box.allianceHex.w / 2, y: box.allianceHex.y + box.allianceHex.h / 2 }, 30)).toBe(true)
    // ready order: officers, regiments, bought alliance
    expect(pl.items.filter((i) => !i.exhausted).map((i) => i.kind)).toEqual(['officer', 'regiment', 'regiment', 'alliance'])
    expect(pl.commanderAt).toEqual(box.commander)
    expect(armyPieceAnchor(s, 'bombay', 0)).toBe('armies.bombay.ready.0')
    expect(armyPieceAnchor(s, 'bombay', 1)).toBe('armies.bombay.exhausted.0')
  })
  it('three unbought alliances sit in three different hexagon cells; an overfull half piles on its last slot with a count', () => {
    const s = withPieces(load(readdirSync(dir).filter((f) => f.endsWith('-1.json'))[0]!).state)
    const bg = armyPlacement(s, 'bengal').items.map((i) => i.p.join(','))
    expect(new Set(bg).size).toBe(3)
    const md = armyPlacement(s, 'madras')
    expect(md.overflow).toEqual([{ half: 'ready', p: armies.madras.ready[20], count: 5 }])
    loadState(s, load(readdirSync(dir).filter((f) => f.endsWith('-1.json'))[0]!).config)
    const html = renderToString(<ArmiesLayer />)
    expect(html).toContain('×5')
    expect(html).toContain('tokens/regiment')
    expect(html).toContain('alliance')
    expect(html).toContain('Commander of the Army of Bombay')
  })
  it('key of the n-th piece of a kind is stable when one of them tires', () => {
    const s = withPieces(load(readdirSync(dir).filter((f) => f.endsWith('-1.json'))[0]!).state)
    const before = armyPlacement(s, 'bombay').items.filter((i) => i.kind === 'regiment').map((i) => i.key).sort()
    s.armies.bombay.pieces[2] = { kind: 'regiment', exhausted: true }
    const after = armyPlacement(s, 'bombay').items.filter((i) => i.kind === 'regiment').map((i) => i.key).sort()
    expect(after).toEqual(before)
  })
})

describe('prizes layer', () => {
  it('stands family pieces on the six slots of each prize, extras pile up', () => {
    const s = withPieces(load(readdirSync(dir).filter((f) => f.endsWith('-1.json'))[0]!).state)
    const pl = prizePlacement(s)
    expect(pl.pieces.length).toBe(2 + 3 + 8)
    for (const pc of pl.pieces) expect(anchors.has(pc.anchor)).toBe(true)
    const p2 = pl.pieces.filter((p) => p.prize === 2)
    expect(p2.map((p) => p.slot)).toEqual([0, 1, 2])
    expect(new Set(pl.pieces.map((p) => p.key)).size).toBe(pl.pieces.length)
    expect(p2[0]!.p).toEqual(prizes[2]!.slots[0])
    expect(pl.overflow).toEqual([{ prize: 4, p: prizes[4]!.slots[5], count: 3 }])
    loadState(s, load(readdirSync(dir).filter((f) => f.endsWith('-1.json'))[0]!).config)
    const html = renderToString(<PrizesLayer />)
    expect(html).toContain(`retired on prize 3 (cost £${PRIZES[2]!.cost}`)
    expect(html).toContain('×3')
  })
})
