// The Presidency dividers (rules p21, "The Association of Writers"): if a writer is ever placed on an order adjacent to a writer of a different Presidency, a divider goes on the
// connection between the two orders, so the affiliation of the writers stays separate during the Refresh step (the dividers go back to the supply there, with the writers).
// The ENGINE DOES NOT TRACK DIVIDERS (engine/NOTES/presidency.md: "not modelled", `writer.presidency` carries the affiliation), so they are derived here from the board: every link of
// ORDER_LINKS (the dotted connections) whose two orders both carry a writer, the writers belonging to different Presidencies. That is exactly the rule's condition; the only thing it cannot
// know is a divider placed and then not removed (writers only leave in Refresh, which also returns the dividers), so state and dividers always agree. The box has 6 dividers.
import { ORDER_DEFS, ORDER_LINKS } from '../../../../../engine/src/data/index.js'
import type { GameState } from '../../../../../engine/src/types.js'
import * as L from '../../../boardLayout.js'
import { regionName } from '../../../lib/format.js'
import { presName } from '../../../lib/mapState.js'
import { Art } from '../../Art.js'
import { At } from '../kit.js'

/** The punchboard divider is 155 x 256 (a crimson rounded tile with a staff): it lies across the connection, its long side perpendicular to the link. */
export const DIVIDER_W = 22
export const DIVIDER_H = Math.round((DIVIDER_W * 256) / 155)
/** The physical supply (rules: "There are 6 dividers"). */
export const DIVIDER_SUPPLY = 6

export interface DividerPlace {
  key: string
  /** the two orders it separates */
  a: string
  b: string
  /** midpoint of the connection, board points */
  p: L.Pt
  /** rotation of the token (degrees, clockwise): the link's own angle, so the token's long (vertical) side stands across it */
  angle: number
  title: string
}

const orderName = (id: string): string => `${regionName(ORDER_DEFS[id]!.region)} order ${id.slice(id.lastIndexOf('_') + 1)}`

/** Every connection that needs a divider in this state. */
export function dividerPlan(s: GameState): DividerPlace[] {
  const out: DividerPlace[] = []
  for (const [a, b] of ORDER_LINKS) {
    const wa = s.orders[a]?.writer
    const wb = s.orders[b]?.writer
    if (!wa || !wb || wa.presidency === wb.presidency) continue
    const pa = L.ORDER_POS[a]
    const pb = L.ORDER_POS[b]
    if (!pa || !pb) continue
    const angle = (Math.atan2(pb[1] - pa[1], pb[0] - pa[0]) * 180) / Math.PI
    out.push({
      key: `div:${a}:${b}`, a, b, p: [(pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2], angle,
      title: `Presidency divider between ${orderName(a)} (writer of ${presName(wa.presidency)}) and ${orderName(b)} (writer of ${presName(wb.presidency)}): the writers of different Presidencies stay apart; the divider returns to the supply in the Refresh`,
    })
  }
  return out
}

export function DividerPieces(p: { s: GameState }) {
  const plan = dividerPlan(p.s)
  return (
    <>
      {plan.map((d) => (
        <At key={d.key} p={d.p} z={13} class="tm-piece tm-divider" title={d.title}>
          <span class="tm-divider-turn" style={{ transform: `rotate(${d.angle}deg)` }}><Art k="tokens/divider" width={DIVIDER_W} alt="Presidency divider" /></span>
        </At>
      ))}
    </>
  )
}
