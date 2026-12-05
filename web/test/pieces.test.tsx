// table_pieces: every table piece renders (renderToString) without error, with sensible markup, for every variant.
import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { renderToString } from 'preact-render-to-string'
import { describe, expect, it } from 'vitest'
import { FAMILY_COLORS, FAMILY_IDS_ORDER, FLAG_METALS, PAWN_COLORS, darken, familyColor, hexToRgb, lighten, mix } from '../src/lib/familyColors.js'
import { ColourTable, PiecesGallery } from '../src/components/PiecesGallery.js'
import { Bead, Cube, Die, Dome, Elephant, FamilyPiece, Flag, PIECE_MM, Pawn, Tower, VpMarker, designIndex, pieceUrl, pxFor, stackGeometry } from '../src/components/TablePieces.js'

const bad = /undefined|NaN|\[object|null/
const root = join(import.meta.dirname, '..')
const SIZES = [16, 24, 48, 96]

describe('table pieces render', () => {
  for (const size of SIZES) {
    it(`every piece at ${size}px`, () => {
      const out: string[] = []
      for (const c of ['red', 'black', 'silver'] as const) out.push(renderToString(<Pawn color={c} size={size} />))
      for (const f of [...FAMILY_IDS_ORDER, 'crown'] as const) {
        for (const d of [0, 7, 17]) out.push(renderToString(<FamilyPiece family={f} design={d} size={size} />))
        out.push(renderToString(<VpMarker family={f} size={size} />), renderToString(<Cube kind="firm" family={f} size={size} />), renderToString(<Bead family={f} size={size} />))
      }
      for (const k of ['fatigue', 'unrest', 'promise'] as const) out.push(renderToString(<Cube kind={k} size={size} />))
      out.push(renderToString(<Bead size={size} />))
      for (let v = 1; v <= 6; v++) out.push(renderToString(<Die value={v} size={size} />))
      for (let v = 0; v < 6; v++) out.push(renderToString(<Die kind="storm" value={v} size={size} />))
      for (const v of ['W', 'S', 'E', 'WSE', 'blank']) out.push(renderToString(<Die kind="storm" value={v} size={size} />))
      for (const c of [0, 1, 2, ...FLAG_METALS]) for (const star of [true, false]) out.push(renderToString(<Flag color={c} star={star} size={size} />))
      out.push(renderToString(<Elephant size={size} />), renderToString(<Elephant size={size} facing="left" />))
      for (const n of [0, 1, 3, 20]) out.push(renderToString(<Tower levels={n} size={size} />), renderToString(<Dome levels={n} size={size} />), renderToString(<Dome levels={n} flag={1} size={size} />))
      for (const html of out) {
        expect(html.length).toBeGreaterThan(40)
        expect(html).not.toMatch(bad)
      }
    })
  }
  it('gallery and colour table', () => {
    const html = renderToString(<PiecesGallery />)
    expect(html).toContain('Storm die')
    expect(html).toContain('Hastings')
    expect(html).not.toMatch(bad)
    expect(renderToString(<ColourTable />)).toContain('#97daea')
  })
  it('accessible names and pip counts', () => {
    expect(renderToString(<Pawn color="silver" />)).toContain('aria-label="silver pawn"')
    expect(renderToString(<FamilyPiece family="walsh" />)).toContain('Walsh family member')
    expect(renderToString(<Die value={5} />)).toContain('die showing 5')
    expect(renderToString(<Die kind="storm" value={3} />)).toContain('storm die: 1 with W+S+E storm')
    expect(renderToString(<Die kind="storm" value={5} />)).toContain('storm die: 4')
    expect(renderToString(<Dome levels={2} />)).toContain('dome on a tower of 2 levels')
    expect(renderToString(<Tower levels={1} />)).toContain('tower of 1 level')
    expect((renderToString(<Die value={6} />).match(/<circle/g) ?? []).length).toBe(12) // 6 pips x (shadow + pip)
    expect((renderToString(<Die value={1} />).match(/<circle/g) ?? []).length).toBe(2)
  })
  it('sizes follow the size prop', () => {
    expect(renderToString(<Pawn size={100} />)).toMatch(/height="100px"/)
    expect(renderToString(<FamilyPiece family="benyon" size={64} />)).toContain('--pc-s:64px')
    expect(pxFor('pawn', 2)).toBe(56)
    expect(PIECE_MM.family.h).toBe(23.425)
    expect(designIndex(-1)).toBe(17)
    expect(designIndex(19)).toBe(1)
  })
  it('stack geometry is consistent', () => {
    const a = stackGeometry(3, true)
    expect(a.h).toBeCloseTo(3 * 77 + 102.7, 5)
    expect(stackGeometry(99, false).levels).toBe(20)
    expect(stackGeometry(2, true, true).flagH).toBeGreaterThan(0)
  })
})

describe('family colours', () => {
  it('six families with distinct pairs, valid hex, ink darker than body', () => {
    const lum = (h: string) => { const [r, g, b] = hexToRgb(h); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
    const seen = new Set<string>()
    for (const f of FAMILY_IDS_ORDER) {
      const c = FAMILY_COLORS[f]
      expect(c.bg).toMatch(/^#[0-9a-f]{6}$/)
      expect(c.ink).toMatch(/^#[0-9a-f]{6}$/)
      expect(lum(c.ink)).toBeLessThan(lum(c.bg))
      seen.add(c.bg).add(c.ink)
    }
    expect(seen.size).toBe(12)
    expect(PAWN_COLORS.red.count + PAWN_COLORS.black.count + PAWN_COLORS.silver.count).toBe(6)
  })
  it('unknown family falls back, helpers behave', () => {
    expect(familyColor('nobody')).toBe(FAMILY_COLORS.paxton)
    expect(mix('#000000', '#ffffff', 0.5)).toBe('#808080')
    expect(darken('#ffffff', 1)).toBe('#000000')
    expect(lighten('#000000', 1)).toBe('#ffffff')
  })
})

describe('assets', () => {
  it('all 18 faces, STL art and manifest are on disk', () => {
    for (let i = 0; i < 18; i++) expect(existsSync(join(root, 'assets/pieces', `face_${String(i).padStart(2, '0')}.webp`))).toBe(true)
    for (const n of ['elephant', 'elephant_fill', 'dome', 'dome_fill', 'tower']) expect(existsSync(join(root, 'assets/pieces', `${n}.webp`))).toBe(true)
    const m = JSON.parse(readFileSync(join(root, 'assets/manifest.pieces.json'), 'utf8')) as Record<string, { file?: string }>
    for (const [k, v] of Object.entries(m)) if (!k.startsWith('_')) expect(existsSync(join(root, 'assets', v.file ?? 'missing'))).toBe(true)
    expect(pieceUrl('face_00')).toBe('/assets/pieces/face_00.webp')
  })
})
