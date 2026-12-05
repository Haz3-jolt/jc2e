// One ship token on the table, shared by the sea layer (trays, In port) and the offices layer (China lane): the real token art, a hover title, a focusable button
// that opens the ship card, a ring while its card is open / its sea is listed, and a quieter ring while the pending decision is about it.
import type { ComponentChildren } from 'preact'
import type { Pt } from '../../boardLayout.js'
import { useStore } from '../../lib/store.js'
import { Art } from '../Art.js'
import { At } from './kit.js'
import { openShip, shipUi } from './ShipCard.js'
import '../../styles/table_ships.css'

export interface ShipPieceProps {
  /** ship id (ship_details.shipId): `p:Name`, `c:W:0`, `x:S:1`, `cn:0` */
  id: string
  p: Pt
  /** token width, board points */
  w: number
  art: string
  title: string
  z?: number
  class?: string
  /** the family firm cube / mark standing on the token's corner */
  mark?: ComponentChildren
  /** ringed because its sea is open in the ship card list */
  zoneOpen?: boolean
  /** the pending decision is about this ship */
  candidate?: boolean
  /** physical class for the glide between layers: the named ship, or `ship:company` / `ship:leased` */
  pclass: string
  from?: Pt
}
export function ShipPiece(p: ShipPieceProps) {
  const open = useStore(shipUi, (v) => v.open)
  const own = open?.kind === 'ship' && open.id === p.id
  const hl = own || !!p.zoneOpen
  return (
    <At p={p.p} z={(p.z ?? 12) + (hl ? 20 : 0)} class={`tm-piece tm-ship ${p.class ?? ''} ${hl ? 'hl' : ''} ${p.candidate ? 'cand' : ''}`} title={p.title} pclass={p.pclass} from={p.from}>
      <button type="button" class="tm-ship-hit" data-ship={p.id} aria-label={`${p.title}. Show the ship card`} aria-pressed={own} onClick={(e) => { e.stopPropagation(); openShip(p.id, e.currentTarget as HTMLElement) }}>
        <Art k={p.art} width={p.w} alt="" />
        {p.mark ? <span class="tm-ship-mark">{p.mark}</span> : null}
      </button>
    </At>
  )
}
