// The offices along the red ribbon, as things lying on the printed board: the office card in its box, the holder's family piece standing on it, orange fatigue
// cubes on the card, the treasury as a pile of real coins on the printed coin art, writers and officers-in-training in their printed slots, the Chairman marker in
// the Court's lower area, the Superintendent of Trade in China overlay with its ships, Governors under their domes. A VACANT office (in play, nobody holds it) shows its
// real card face-up (faded) in its own printed box; the Vacant Offices box holds the face-down stack of offices not yet created. Every office card opens the card viewer.
// Nothing here is a dashboard: every number is a piece (coins, cubes, pieces); the camera and hotspots only point at them.
import { useEffect, useMemo } from 'preact/hooks'
import { OFFICE_DEFS } from '../../../../../engine/src/data/index.js'
import type { GameState, OfficeId } from '../../../../../engine/src/types.js'
import * as L from '../../../boardLayout.js'
import { officeName } from '../../../lib/format.js'
import { Art, CardArt, Coin } from '../../Art.js'
import { openCardViewer } from '../../CardViewer.js'
import { actingOffice } from '../../CompanyPanel.js'
import { Cube, FamilyPiece } from '../../TablePieces.js'
import { At, Box, Ink, useTable } from '../kit.js'
import { ShipPiece } from '../ShipPiece.js'
import { shipFacts } from '../ship_details.js'
import { focusRect } from '../view.js'
import { BOX_OF, CHAIRMAN_TILE, CHINA_OVERLAY, officeNote, officePlan, officeRect, type Item } from './offices_geom.js'
import '../../../styles/table_offices.css'

export { treasuryAnchors, officeBoxAnchor, officePlan, officeRect } from './offices_geom.js'

/** Click on an office card: the card viewer with the real card, its holder and fatigue (the viewer's "where" line) and the treasury (the note). */
function openOffice(s: GameState, o: OfficeId): void {
  openCardViewer([{ id: o, note: officeNote(s, o) }], 0, officeName(o))
}

function Piece({ it, s }: { it: Item; s: GameState }) {
  switch (it.t) {
    case 'card':
      return (
        <Box r={it.r} z={it.z} title={it.title} class={`of-card of-o-${it.office} ${it.back ? 'of-back' : ''} ${it.vacant ? 'of-vacant' : ''} ${it.ring ? 'of-ringed' : ''}`} style={it.ring ? { '--of-ring': it.ring } : undefined}>
          {it.back ? <CardArt id={it.art} width={it.r.w} alt={it.title} loading="eager" /> : (
            <button type="button" class="of-hit" aria-label={`${it.title}. Open the card`} onClick={() => openOffice(s, it.office)}>
              <CardArt id={it.art} width={it.r.w} alt="" loading="eager" />
            </button>
          )}
        </Box>
      )
    case 'tile':
      return (
        <Box r={it.r} z={it.z} title={it.title} class={`of-tile ${it.office ? `of-o-${it.office}` : ''} ${it.vacant ? 'of-vacant' : ''} ${it.ring ? 'of-ringed' : ''}`} style={it.ring ? { '--of-ring': it.ring } : undefined}>
          {it.office ? (
            <button type="button" class="of-hit" aria-label={`${it.title}. Open the card`} onClick={() => openOffice(s, it.office!)}><Art k={it.art} width={it.r.w} alt="" loading="eager" /></button>
          ) : <Art k={it.art} width={it.r.w} alt={it.title} loading="eager" />}
        </Box>
      )
    case 'family':
      return <At p={it.p} z={it.z} title={it.title}><FamilyPiece family={it.family} design={it.design} size={it.size} title={it.title} /></At>
    case 'cube':
      return <At p={it.p} z={it.z} title={it.title}><Cube kind="fatigue" size={it.size} title={it.title} /></At>
    case 'coin':
      return <At p={it.p} z={it.z} title={it.title} class="of-coin"><Coin value={it.value} size={it.size} front={it.front} /></At>
    case 'ship': {
      const f = shipFacts(s, { kind: 'china', i: it.i })
      return <ShipPiece id={it.id} p={it.p} w={it.w} art="tokens/ship_company" z={it.z} title={f ? `${f.title1}. Click for the ship card` : it.title} class="tm-ship-china" pclass="ship:company" />
    }
    case 'tbox':
      return <Box r={it.r} z={it.z} title={it.title} class="of-empty" />
    case 'ink':
      return <Ink p={it.p} size={it.size} z={it.z} title={it.title} class={it.cls}>{it.text}</Ink>
  }
}

/** The printed box (or marker) the Company Operation is currently running in. */
function actingRect(s: GameState, o: OfficeId): L.Rect | null {
  if (o === 'superintendent_china') return CHINA_OVERLAY
  const box = BOX_OF[o]
  if (!box) return null
  return box === 'chairman' ? CHAIRMAN_TILE : L.offices[box].card
}

/** The vacant office the Hiring phase is filling right now (the pending decision names it), else null. */
export function hiringOffice(s: GameState): OfficeId | null {
  const p = s.pending
  if (!p || !p.kind.startsWith('hiring')) return null
  const o = (p.data as { office?: string } | undefined)?.office
  return o && s.offices[o as OfficeId]?.inPlay && s.offices[o as OfficeId].holder === null ? (o as OfficeId) : null
}

function OfficePieces({ s }: { s: GameState }) {
  const items = useMemo(() => officePlan(s), [s])
  const acting = actingOffice(s)
  const ring = acting ? actingRect(s, acting) : null
  // the Hiring phase fills one vacant office at a time: its (faded) card gets a soft ring so you see which office is being hired
  const hiring = hiringOffice(s)
  const hr = hiring ? officeRect(s, hiring) : null
  return (
    <>
      {items.map((it) => <Piece key={it.key} it={it} s={s} />)}
      {ring ? <Box r={{ x: ring.x - 3, y: ring.y - 3, w: ring.w + 6, h: ring.h + 6 }} z={3} class="of-acting" title={`${officeName(acting!)} is operating`} /> : null}
      {hr && hiring ? <Box key="of-hiring" r={{ x: hr.x - 3, y: hr.y - 3, w: hr.w + 6, h: hr.h + 6 }} z={3} class="of-acting of-hiring" title={`${officeName(hiring)} is being filled`} /> : null}
    </>
  )
}

/** ui.boardTargets.offices: office id -> option index. Each becomes a ring on that office's card (or on its vacant card). */
function OfficeHotspots({ s }: { s: GameState }) {
  const t = useTable()
  const offs = t?.targets.offices ?? {}
  const ids = Object.keys(offs) as OfficeId[]
  const key = ids.join(',')
  const hasOther = !!(t?.targets.focus?.length || (t?.targets.anchors && Object.keys(t.targets.anchors).length))
  const rects = ids.map((id) => ({ id, r: officeRect(s, id) })).filter((x): x is { id: OfficeId; r: L.Rect } => !!x.r)
  useEffect(() => {
    if (!rects.length || hasOther) return
    const x0 = Math.min(...rects.map((x) => x.r.x)); const y0 = Math.min(...rects.map((x) => x.r.y))
    const x1 = Math.max(...rects.map((x) => x.r.x + x.r.w)); const y1 = Math.max(...rects.map((x) => x.r.y + x.r.h))
    focusRect({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, 140, true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, hasOther])
  if (!t || !rects.length) return null
  return (
    <>
      {rects.map(({ id, r }) => (
        <At key={`hot-${id}`} p={[r.x + r.w / 2, r.y + r.h / 2]} z={900} class="t-hot-at">
          <button type="button" class="t-hot rect" style={{ width: `${r.w}px`, height: `${r.h}px` }} aria-label={OFFICE_DEFS[id] ? officeName(id) : id} title={OFFICE_DEFS[id] ? officeName(id) : id} onClick={() => t.choose(offs[id])} />
        </At>
      ))}
    </>
  )
}

export function OfficesLayer() {
  const t = useTable()
  if (!t) return null
  return (
    <>
      <OfficePieces s={t.s} />
      <OfficeHotspots s={t.s} />
    </>
  )
}
