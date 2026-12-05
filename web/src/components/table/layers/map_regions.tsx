// The pieces that stand on each region of the printed map: tower + dome (empire flag), dominated-region flag, unrest cubes, the loot / control token,
// the half-built Company ship. Every one is a physical piece at an anchor of boardLayout.
import type { GameState, Presidency, RegionId } from '../../../../../engine/src/types.js'
import { REGIONS } from '../../../../../engine/src/types.js'
import * as L from '../../../boardLayout.js'
import { regionName } from '../../../lib/format.js'
import { regionInfo, presName } from '../../../lib/mapState.js'
import { Art } from '../../Art.js'
import { Cube, Dome, Flag, stackGeometry } from '../../TablePieces.js'
import { At, Ink } from '../kit.js'
import { MAX_LEVELS, STACK_BASE_DY, flagSlot, STACK_SIZE, buildingSlot, lootKey, lootSlot, regionTitle } from './map_logic.js'

const LOOT_W = 28
const CONTROL_W = 36
const UNREST_SIZE = 17
const MAX_CUBES = 8
const FLAG_H = 36

/** `At` anchored by its bottom-centre (a tower stands on its base, it grows upward). */
const STAND = { transform: 'translate(-50%, -100%)' } as const

export function RegionPieces(p: { s: GameState }) {
  const { s } = p
  return (
    <>
      {REGIONS.map((r) => <Region key={r} s={s} r={r} />)}
      <PresidencyControlTokens s={s} />
    </>
  )
}

/** Where the k-th control token stands on a Presidency box: down the clear strip at its right edge, beside the writers' hand and under the fatigue row. */
const controlSlot = (pres: Presidency, k: number): L.Pt => {
  const c = L.offices[`president_${pres}`].card
  return [c.x + c.w - 17, c.y + 40 + k * 27]
}
const CONTROL_ON_BOX_W = 24

/** The control token of every region a Presidency governs, on that Presidency's box: who took what reads at a glance (Hyderabad's token in Bombay's box). */
function PresidencyControlTokens(p: { s: GameState }) {
  const { s } = p
  const byPres = new Map<Presidency, RegionId[]>()
  for (const r of REGIONS) {
    const info = regionInfo(s, r)
    if (info.loot.state === 'controlled' && info.presidency) byPres.set(info.presidency, [...(byPres.get(info.presidency) ?? []), r])
  }
  return (
    <>
      {[...byPres].flatMap(([pres, rs]) => rs.map((r, k) => (
        <At key={`ctl:${r}`} p={controlSlot(pres, k)} z={13} class="tm-piece tm-loot tm-loot-controlled"
          title={`${regionName(r)} is governed by the ${presName(pres)} Presidency: its control token lies on the Presidency's box`}>
          <span data-region={r} style={{ display: 'block', lineHeight: 0 }}><Art k={lootKey(r, 'controlled')} width={CONTROL_ON_BOX_W} alt={`${regionName(r)} control token`} /></span>
        </At>
      )))}
    </>
  )
}

function Region(p: { s: GameState; r: RegionId }) {
  const { s, r } = p
  const info = regionInfo(s, r)
  const title = regionTitle(info)
  const dome = L.DOME_POS[r]
  const f = s.regions[r].flag
  const levels = Math.min(info.tower, MAX_LEVELS)
  const capital = f?.kind === 'capital' ? f.color : null
  // keep a tall stack inside the printed board (Delhi's octagon is near the top edge)
  const g = stackGeometry(levels, true, capital !== null)
  const stackH = (g.h * STACK_SIZE) / g.w
  const baseY = Math.max(dome[1] + STACK_BASE_DY, stackH + 4)
  const z = 10 + Math.round(dome[1] / 100)
  const spots = L.UNREST_SPOTS[r]
  const cubes = Math.min(info.unrest, MAX_CUBES)
  const unrestTitle = `${info.name}: ${info.unrest} unrest cube${info.unrest === 1 ? '' : 's'}`
  const loot = info.loot
  // a governed region's control token lies on its Presidency's box (setup rules), not in the region: PresidencyControlTokens draws it there
  const showLoot = (loot.value > 0 && loot.state !== 'controlled') || (loot.state === 'controlled' && !info.presidency)
  const lootSpot = lootSlot(r)
  const bp = buildingSlot(r)
  return (
    <div class="tm-region" data-region={r}>
      {!info.controlled ? (
        <At key={`stack:${r}`} p={[dome[0], baseY]} z={z} class="tm-piece tm-stack" title={title} style={STAND}>
          <Dome levels={levels} flag={capital} size={STACK_SIZE} title={`${info.name}: tower of ${info.tower}${capital !== null ? ', capital of an empire' : ''}`} />
        </At>
      ) : null}
      {!info.controlled && info.tower > MAX_LEVELS ? <Ink key={`stackn:${r}`} p={[dome[0] + 30, dome[1] + 24]} size={16} z={z + 1}>{info.tower}</Ink> : null}
      {f?.kind === 'dominated' && !info.controlled ? (
        <At key={`flag:${r}`} p={flagSlot(r)} z={z + 1} class="tm-piece" title={`${info.name} is dominated by the ${regionName(f.capital)} empire`}>
          <Flag color={f.color} size={FLAG_H} />
        </At>
      ) : null}

      {spots.slice(0, cubes).map((pt, i) => (
        <At key={`unrest:${r}:${i}`} p={pt} z={14} class="tm-piece" title={unrestTitle}><Cube kind="unrest" size={UNREST_SIZE} title={unrestTitle} /></At>
      ))}
      {info.unrest > MAX_CUBES ? <Ink key={`unrestn:${r}`} p={[spots[3]![0] + 20, spots[3]![1]]} size={15} z={15} title={unrestTitle}>+{info.unrest - MAX_CUBES}</Ink> : null}

      {showLoot ? (
        <At key={`loot:${r}`} p={lootSpot} z={13} class={`tm-piece tm-loot tm-loot-${loot.state}`}
          title={loot.state === 'loot' ? `${info.name}: loot token worth £${loot.value}` : loot.state === 'controlled' ? `${info.name}: Company control token${info.presidency ? ` (${presName(info.presidency)} Presidency)` : ''}` : `${info.name}: loot spent`}>
          <Art k={lootKey(r, loot.state)} width={loot.state === 'controlled' ? CONTROL_W : LOOT_W} alt={`${info.name} ${loot.state === 'controlled' ? 'control' : 'loot'} token`} />
        </At>
      ) : null}

      {info.building ? (
        <At key={`build:${r}`} p={bp} z={13} class="tm-piece" title={`${info.name}: a Company ship is half built (one more success completes it)`}>
          <span class="tm-half"><Art k="tokens/ship_company" width={30} alt="Half-built Company ship" /></span>
        </At>
      ) : null}
    </div>
  )
}
