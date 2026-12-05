// The map on the real board: every region carries its pieces (tower and dome with the empire flag, unrest cubes, loot / Company-control token),
// every order its Closed / Filled token and writer, the sea zones their ship tokens and storm die, and the Elephant stands where it is.
// Hovering a region says what is there; clicking opens the region details unless the decision names it (then it is a hotspot and picks the option).
import { useEffect } from 'preact/hooks'
import { REGIONS } from '../../../../../engine/src/types.js'
import * as L from '../../../boardLayout.js'
import { regionInfo } from '../../../lib/mapState.js'
import { openModal } from '../../../ui.js'
import { useTable } from '../kit.js'
import { focusRect } from '../view.js'
import { PointHotspots, RegionHotspots } from './map_hot.js'
import { DividerPieces } from './map_dividers.js'
import { OrderPieces } from './map_orders.js'
import { RegionPieces } from './map_regions.js'
import { ElephantPiece, PortPieces, SeaPieces } from './map_sea.js'
import { isRegionId, regionTitle, targetBox } from './map_logic.js'
import '../../../styles/table_map.css'

const polyPoints = (r: L.RegionId): string => L.REGION_POLY[r].map((p) => `${p[0]},${p[1]}`).join(' ')

export function MapLayer() {
  const t = useTable()
  // The camera follows old-style targets too (the table frames `focus` / `anchors` itself).
  const tg = t?.targets
  const named = tg && !tg.focus?.length && !(tg.anchors && Object.keys(tg.anchors).length) ? targetBox(tg) : null
  const camKey = named ? `${named.x}|${named.y}|${named.w}|${named.h}` : ''
  useEffect(() => { if (named) focusRect(named, 110, true) /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [camKey])
  if (!t) return null
  const { s, targets } = t

  // a click on any piece or region of the map: the region's details (a decision's own targets are separate buttons / outlines on top)
  const onClick = (e: MouseEvent) => {
    const el = (e.target as Element | null)?.closest?.('[data-region]')
    const r = el?.getAttribute('data-region')
    if (r && isRegionId(r) && !targets.regions?.[r]) openModal({ kind: 'region', id: r })
  }
  return (
    <div class="tm-root" onClick={onClick}>
      <svg class="tm-hit-svg" viewBox={L.VIEWBOX} width={L.BOARD_W} height={L.BOARD_H} aria-label="Regions of India" role="group">
        {REGIONS.map((r) => (
          <polygon key={r} class="tm-hit" data-region={r} points={polyPoints(r)} tabIndex={0} role="button" aria-label={`${regionTitle(regionInfo(s, r))}. Show region details`}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openModal({ kind: 'region', id: r }) } }}>
            <title>{regionTitle(regionInfo(s, r))}</title>
          </polygon>
        ))}
      </svg>
      <RegionPieces s={s} />
      <OrderPieces s={s} />
      <DividerPieces s={s} />
      <SeaPieces s={s} />
      <PortPieces s={s} />
      <ElephantPiece s={s} />
      <RegionHotspots targets={targets} choose={t.choose} />
      <PointHotspots s={s} targets={targets} choose={t.choose} />
    </div>
  )
}
