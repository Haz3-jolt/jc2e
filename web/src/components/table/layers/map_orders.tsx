// The printed order ovals: an open order is just the printed oval; a closed order carries the real Closed token, a filled order the Filled token;
// a writer is the family member standing on its order.
import type { GameState } from '../../../../../engine/src/types.js'
import * as L from '../../../boardLayout.js'
import { assignFamilies } from '../../../lib/families.js'
import { playerName, regionName } from '../../../lib/format.js'
import { orderInfo, presName } from '../../../lib/mapState.js'
import { Art } from '../../Art.js'
import { FamilyPiece } from '../../TablePieces.js'
import { At } from '../kit.js'
import { CHIP_W, chipSpot, regionOfOrder } from './map_logic.js'

/** the writer covers the whole printed oval, as the Closed and Filled tokens do (owner, round 13: "the pieces for trade also should fill respective
 *  ovals"); the family oval is 0.854 x 0.95 of its size, so 66 covers the 56 x 66 order oval */
export const WRITER_SIZE = 66
export { CHIP_W, chipSpot }

export function orderTitle(s: GameState, id: string): string {
  const o = orderInfo(s, id)
  const st = o.status === 'open' ? 'open' : o.status === 'closed' ? 'closed' : 'filled'
  return `${regionName(o.region)} order worth £${o.value} (£${o.smallValue} for a small one): ${st}${o.homePort ? ', home port' : ''}${o.writer ? `, writer of ${playerName(s, o.writer.player)} (${presName(o.writer.presidency)})` : ''}`
}

export function OrderPieces(p: { s: GameState }) {
  const { s } = p
  const fams = assignFamilies(s)
  return (
    <>
      {Object.keys(L.ORDER_POS).map((id) => {
        const pos = L.ORDER_POS[id]!
        const o = orderInfo(s, id)
        const title = orderTitle(s, id)
        const fam = o.writer ? fams[o.writer.player] : undefined
        return (
          <div class="tm-order" data-region={regionOfOrder(id)} key={id}>
            {o.status === 'closed' ? (
              // the Closed token lies over the whole printed oval, as on the table; hovering it lifts it to show the order beneath
              <At key={`order:${id}`} p={pos} z={12} class="tm-piece tm-order-token tm-order-closed" title={`${title}. Hover to see the order beneath`}>
                <Art k="tokens/order_closed" width={L.ORDER_TOKEN_SIZE[0]} alt="Closed" />
              </At>
            ) : o.status !== 'open' ? (
              // the Filled token lies over the whole oval too; hovering lifts it like the Closed one
              <At key={`order:${id}`} p={pos} z={12} class="tm-piece tm-order-token tm-order-closed" title={`${title}. Hover to see the order beneath`}>
                <Art k="tokens/order_filled" width={L.ORDER_TOKEN_SIZE[0]} alt="Filled" />
              </At>
            ) : (
              <At key={`order:${id}`} p={pos} z={11} class="tm-piece tm-order-open" title={title} style={{ width: `${L.ORDER_TOKEN_SIZE[0]}px`, height: `${L.ORDER_TOKEN_SIZE[1]}px` }} />
            )}
            {o.writer && fam ? (
              <At key={`writer:${id}`} p={pos} z={16} class="tm-piece" title={title}>
                <FamilyPiece family={fam.id} size={WRITER_SIZE} design={o.writer.player} title={`${playerName(s, o.writer.player)}'s writer (${presName(o.writer.presidency)})`} />
              </At>
            ) : null}
          </div>
        )
      })}
    </>
  )
}
