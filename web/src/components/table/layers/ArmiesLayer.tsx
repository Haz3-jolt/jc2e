// The three Army boxes of the printed board as the real game lays them out: the Commander's family piece in the tricorn oval, officers (family
// pieces of their owner), regiments and bought local alliances (the real punch-out tokens) in the ready top half, tired officers / regiments in
// the striped half, and the local alliances not yet bought on the printed hexagon. Nothing here is a panel; every piece is a piece.
import { ALLIANCE_BY_ID } from '../../../../../engine/src/data/index.js'
import type { Presidency } from '../../../../../engine/src/types.js'
import type * as L from '../../../boardLayout.js'
import { familyOfPlayer } from '../../../lib/families.js'
import { playerName } from '../../../lib/format.js'
import { Art } from '../../Art.js'
import { FamilyPiece, designIndex } from '../../TablePieces.js'
import { At, Ink, useTable } from '../kit.js'
import { Presence, useStableKeys } from '../MotionKit.js'
import { armyPlacement, type ArmyItem } from './armies_slots.js'
import '../../../styles/table_armies.css'

const PRES: Presidency[] = ['bombay', 'madras', 'bengal']
const PRES_NAME: Record<string, string> = { bombay: 'Bombay', madras: 'Madras', bengal: 'Bengal' }
const OFFICER = 32
const REGIMENT = 30
const COMMANDER = 44

type Ent =
  | { kind: 'cmd'; pres: Presidency; owner: number; p: L.Pt; group: string; slot: string }
  | { kind: 'item'; pres: Presidency; it: ArmyItem; group: string; slot: string }

export function ArmiesLayer() {
  const t = useTable()
  // every piece of the three armies in one list, keyed by physical piece: an officer that tires, an alliance that is bought or an officer sent to another army glides there
  const ents: Ent[] = []
  const placements = t ? PRES.map((pres) => ({ pres, pl: armyPlacement(t.s, pres) })) : []
  for (const { pres, pl } of placements) {
    if (pl.commander !== null) ents.push({ kind: 'cmd', pres, owner: pl.commander, p: pl.commanderAt, group: `officer:${pl.commander}`, slot: `${pres}:cmd` })
    for (const it of pl.items) ents.push({ kind: 'item', pres, it, group: it.kind === 'officer' ? `officer:${it.owner}` : it.kind === 'regiment' ? 'regiment' : `alliance:${it.id}`, slot: it.anchor })
  }
  const keys = useStableKeys(ents, (e) => e.group, (e) => e.slot, 'army')
  if (!t) return null
  const { s } = t
  return (
    <>
      <Presence>
        {ents.map((e, i) => {
          const where = PRES_NAME[e.pres]!
          const key = keys[i]!
          if (e.kind === 'cmd') {
            return (
              <At key={key} p={e.p} z={22} pclass={`officer:${e.owner}`} title={`${playerName(s, e.owner)} is Commander of the Army of ${where}`}>
                <span class="t-army-piece"><FamilyPiece family={familyOfPlayer(s, e.owner).id} design={designIndex(e.owner * 7 + PRES.indexOf(e.pres))} size={COMMANDER} /></span>
              </At>
            )
          }
          const it = e.it
          if (it.kind === 'officer') {
            return (
              <At key={key} p={it.p} z={20} pclass={`officer:${it.owner}`} title={`${playerName(s, it.owner)}: officer in the Army of ${where}${it.exhausted ? ' (exhausted)' : ''}`}>
                <span class="t-army-piece"><FamilyPiece family={familyOfPlayer(s, it.owner).id} design={designIndex(it.owner * 5 + 1)} size={OFFICER} /></span>
              </At>
            )
          }
          if (it.kind === 'regiment') {
            return (
              <At key={key} p={it.p} z={20} title={`Regiment in the Army of ${where}${it.exhausted ? ' (exhausted)' : ''}`}>
                <Art k="tokens/regiment" class={`t-army-tok ${it.exhausted ? 'tired' : ''}`} width={REGIMENT} alt="Regiment" loading="eager" />
              </At>
            )
          }
          const d = ALLIANCE_BY_ID[it.id]
          return (
            <At key={key} p={it.p} z={it.exhausted ? 19 : 21} title={`${d?.name ?? it.id}: strength ${d?.strength}, costs £${d?.cost}${it.exhausted ? ' (not bought)' : ' (bought)'}`}>
              <Art k={`tokens/alliance_${it.id}`} class="t-army-tok" width={it.size} alt={d?.name ?? it.id} loading="eager" />
            </At>
          )
        })}
      </Presence>
      {placements.flatMap(({ pres, pl }) => pl.overflow.map((o) => <Ink key={`more:${pres}:${o.half}`} p={[o.p[0] + 14, o.p[1] + 14]} z={40} class="t-army-count" size={13} title={`${o.count} pieces pile up here`}>×{o.count}</Ink>))}
    </>
  )
}
