// The piece under the pointer while a drag is on: the same art as the piece on the table (real coin, wooden family piece, bead, ship token), a little larger and lifted.
import { Art, Coin } from '../../Art.js'
import { Bead, FamilyPiece } from '../../TablePieces.js'
import type { GhostArt } from './drag_types.js'

export function DragGhost(p: { art: GhostArt; px: number; label?: string }) {
  const { art, px } = p
  return (
    <div class="dg-ghost-in">
      {art.t === 'coin' ? <Coin value={art.value} size={px} front />
        : art.t === 'family' ? <FamilyPiece family={art.family} design={art.design} size={px} />
        : art.t === 'bead' ? <Bead family={art.family} size={px} />
        : <Art k={art.k} width={px} alt="" />}
      {p.label ? <span class="dg-ghost-n">{p.label}</span> : null}
    </div>
  )
}
