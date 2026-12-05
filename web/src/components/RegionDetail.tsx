// Region detail dialog content (opened by clicking a region on the map). Owner: board.
import { REGION_DEFS } from '../../../engine/src/data/index.js'
import type { RegionId } from '../../../engine/src/types.js'
import { regionName } from '../lib/format.js'
import { useStore } from '../lib/store.js'
import { PRES_COLORS, orderInfo, presName, regionInfo } from '../lib/mapState.js'
import { session } from '../session.js'
import { openModal } from '../ui.js'
import '../styles/board.css'
import { useManifestTick } from './Art.js'
import { FamilyDot, RegionFacts, orderStatusText } from './BoardParts.js'
import { EngraveDefs } from './MapGlyphs.js'
import { Pic, RegionEmblem, ZoomPic } from './Pieces.js'

export function RegionModal(props: { id: string }) {
  const s = useStore(session, (x) => x.state)
  useManifestTick()
  const id = props.id as RegionId
  if (!s || !REGION_DEFS[id]) return <div><h2>{regionName(props.id)}</h2></div>
  const info = regionInfo(s, id)
  const def = REGION_DEFS[id]
  return (
    <div class="region-modal">
      <EngraveDefs />
      <h2 class="rm-title">
        <ZoomPic k={`tiles/region_${id}_paint`} alt={`the painting of ${info.name}`} w={72} fallback={<RegionEmblem region={id} size={72} />} />
        <span>{info.name}</span>
        {info.homePresidency ? <i class="sw big" style={{ background: PRES_COLORS[info.homePresidency] }} title={`${presName(info.homePresidency)} home region`} /> : null}
      </h2>
      {info.homePresidency ? <p class="muted small">Home region of the {presName(info.homePresidency)} Presidency{info.exportIcons ? `, ${info.exportIcons} export crate${info.exportIcons === 1 ? '' : 's'}` : ''}.</p> : info.exportIcons ? <p class="muted small">{info.exportIcons} export crate{info.exportIcons === 1 ? '' : 's'}.</p> : null}
      {info.exportIcons ? <p class="rm-crates" aria-hidden="true">{Array.from({ length: info.exportIcons }, (_, i) => <Pic key={i} k="icons/icon_export" w={26} alt="" />)}</p> : null}
      <RegionFacts s={s} id={id} full />
      <h3 class="rm-sub">Orders</h3>
      <ul class="rm-orders">
        {def.orders.map((oid) => {
          const o = orderInfo(s, oid)
          return (
            <li key={oid} class={`o-${o.status}`}>
              <span class="rm-tok">{o.status === 'closed' ? <Pic k="tokens/order_closed" w={22} alt="Closed" /> : o.status === 'filled' ? <Pic k="tokens/order_filled" w={22} alt="Filled" /> : null}</span>
              <b class="rm-val">£{o.value}</b>
              <span>{orderStatusText(s, o)}{o.homePort ? ', home port' : ''}</span>
              {o.homePort ? <Pic k="icons/icon_shipping" w={16} alt="home port" /> : null}
              {o.writer ? <FamilyDot s={s} id={o.writer.player} label={false} /> : null}
            </li>
          )
        })}
      </ul>
      <h3 class="rm-sub">Borders</h3>
      <div class="rm-borders">
        {def.neighborsClockwise.map((n) => <button key={n} type="button" class="chip" onClick={() => openModal({ kind: 'region', id: n })}>{regionName(n)}</button>)}
      </div>
    </div>
  )
}
