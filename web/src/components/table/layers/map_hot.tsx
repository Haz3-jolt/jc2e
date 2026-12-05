// What the decision lets you pick on the map: old-style board targets (orders / regions / zones) become rings on the printed board.
// Regions are outlined along their printed border, orders ringed at their oval, sea zones framed on their tray. Clicking calls act(options[idx]).
import type { GameState } from '../../../../../engine/src/types.js'
import * as L from '../../../boardLayout.js'
import { regionName } from '../../../lib/format.js'
import { ZONE_NAME } from '../../../mapLayout.js'
import { orderInfo } from '../../../lib/mapState.js'
import type { BoardTargets } from '../../../ui.js'
import { At } from '../kit.js'
import { isRegionId, regionOfOrder } from './map_logic.js'

const key = (fn: () => void) => (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn() } }
const polyPoints = (r: L.RegionId): string => L.REGION_POLY[r].map((p) => `${p[0]},${p[1]}`).join(' ')

/** Region outlines you can pick (SVG in board points over the whole stage). */
export function RegionHotspots(p: { targets: BoardTargets; choose: (idx: number | undefined) => boolean }) {
  const regions = Object.entries(p.targets.regions ?? {}).filter(([r]) => isRegionId(r)) as [L.RegionId, number][]
  if (!regions.length) return null
  return (
    <svg class="tm-hot-svg" viewBox={L.VIEWBOX} width={L.BOARD_W} height={L.BOARD_H}>
      {regions.map(([r, idx]) => (
        <polygon key={r} class="tm-hot-poly" points={polyPoints(r)} role="button" tabIndex={0} aria-label={`${regionName(r)}: choose this region`}
          onClick={() => p.choose(idx)} onKeyDown={key(() => p.choose(idx))}><title>{`${regionName(r)}: choose this region`}</title></polygon>
      ))}
    </svg>
  )
}

/** Order ovals and sea-zone trays you can pick: buttons on the printed spots. */
export function PointHotspots(p: { s: GameState; targets: BoardTargets; choose: (idx: number | undefined) => boolean }) {
  const { targets: t } = p
  return (
    <>
      {Object.entries(t.orders ?? {}).map(([id, idx]) => {
        const pos = L.ORDER_POS[id]
        if (!pos || !p.s.orders[id]) return null
        const o = orderInfo(p.s, id)
        const label = `${regionName(regionOfOrder(id))} order worth £${o.value}`
        return (
          <At key={`hot:order:${id}`} p={pos} z={900} class="t-hot-at">
            <button type="button" class="t-hot tm-hot-order" aria-label={label} title={label} onClick={() => p.choose(idx)} />
          </At>
        )
      })}
      {Object.entries(t.zones ?? {}).map(([z, idx]) => {
        const box = z === 'china' ? L.china.rect : L.seaZones[z as L.SeaZoneId]?.tray
        if (!box) return null
        const label = z === 'china' ? 'China' : ZONE_NAME[z] ?? z
        return (
          <At key={`hot:zone:${z}`} p={[box.x + box.w / 2, box.y + box.h / 2]} z={900} class="t-hot-at">
            <button type="button" class="t-hot rect tm-hot-zone" style={{ width: `${box.w}px`, height: `${box.h}px` }} aria-label={label} title={label} onClick={() => p.choose(idx)} />
          </At>
        )
      })}
    </>
  )
}
