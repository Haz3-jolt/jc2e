// The five painted prize houses: every family member retired onto a prize stands on the lawn of its painting (six slots per prize).
// Cost, upkeep, victory points and window tax are printed on the paintings themselves, so the only things added are the family pieces.
import { PRIZES } from '../../../../../engine/src/data/index.js'
import { familyOfPlayer } from '../../../lib/families.js'
import { playerName } from '../../../lib/format.js'
import { FamilyPiece, designIndex } from '../../TablePieces.js'
import { At, Ink, useTable } from '../kit.js'
import { Presence, useStableKeys } from '../MotionKit.js'
import { prizePlacement } from './prizes_slots.js'
import '../../../styles/table_armies.css'

const PIECE = 32

export function PrizesLayer() {
  const t = useTable()
  const pl = t ? prizePlacement(t.s) : { pieces: [], overflow: [] }
  // a family member is the same piece wherever it stands: retiring onto another prize (or from the Pensioners) glides there
  const keys = useStableKeys(pl.pieces, (pc) => `member:${pc.owner}`, (pc) => `${pc.prize}:${pc.slot}`, 'prize')
  if (!t) return null
  const { s } = t
  return (
    <>
      <Presence>
        {pl.pieces.map((pc, i) => {
          const def = PRIZES[pc.prize]
          const k = Number(keys[i]!.split('#')[1] ?? 0) // the portrait belongs to the physical piece, so it does not change while the piece walks to another prize
          return (
            <At key={keys[i]!} p={pc.p} z={20 + pc.slot} pclass={`member:${pc.owner}`} title={`${playerName(s, pc.owner)} is retired on prize ${pc.prize + 1}${def ? ` (cost £${def.cost}, ${def.vp} VP, upkeep £${def.upkeep} a turn)` : ''}`}>
              <span class="t-army-piece"><FamilyPiece family={familyOfPlayer(s, pc.owner).id} design={designIndex(pc.owner * 5 + pc.prize * 3 + k)} size={PIECE} /></span>
            </At>
          )
        })}
      </Presence>
      {pl.overflow.map((o) => <Ink key={`pzmore${o.prize}`} p={[o.p[0] + 14, o.p[1] + 14]} z={40} class="t-army-count" size={13}>×{o.count}</Ink>)}
    </>
  )
}
