// The three sea zones (the China lane is drawn by OfficesLayer with the office): ship tokens on the zone trays (1.6x the old size, clickable: the ship card), the storm die
// on a zone the storm hit this turn, the Elephant. Ships in port (waiting at a shipyard / fitted to a firm) lie in the "In port" box with the same tokens and the same card.
import type { GameState, SeaZone } from '../../../../../engine/src/types.js'
import * as L from '../../../boardLayout.js'
import { assignFamilies } from '../../../lib/families.js'
import { playerName, regionName } from '../../../lib/format.js'
import { ZONE_NAME } from '../../../mapLayout.js'
import { SHIP_KIND_LABEL, stormZones, type ShipToken } from '../../../lib/mapState.js'
import { useStore } from '../../../lib/store.js'
import { session } from '../../../session.js'
import { Art } from '../../Art.js'
import { Cube, Die, Elephant } from '../../TablePieces.js'
import { At, Box, Ink } from '../kit.js'
import { ShipPiece } from '../ShipPiece.js'
import { openZone, shipUi } from '../ShipCard.js'
import { shipCandidates, shipFacts, type ShipSpec } from '../ship_details.js'
import { ELEPHANT_W, PORT, elephantPlacement, portPlan, seaPlan, shipKey } from './map_logic.js'
import { PORT_SHIP_W, SHIP_W } from './sea_layout.js'

const ZONES: readonly SeaZone[] = ['W', 'S', 'E']

/** Hover text of a ship token: what it is, whose, fatigued or not (the ship card says the rest). */
export function shipTitle(s: GameState, t: ShipToken): string {
  return `${SHIP_KIND_LABEL[t.kind]}${t.name ? ` "${t.name}"` : ''}${t.owner !== undefined && t.owner !== null ? ` of ${playerName(s, t.owner)}` : ''}${t.fatigued ? ' (fatigued)' : ''}`
}
/** The id of a ship token in a sea zone: a family ship by name, Company / leased tokens by sea and index. */
export const tokenId = (z: SeaZone, t: ShipToken): string => (t.kind === 'player' ? t.key : `${t.key[0]}:${z}:${t.key.slice(2)}`)
const specOfToken = (z: SeaZone, t: ShipToken): ShipSpec => (t.kind === 'player' ? { kind: 'player', name: t.name } : { kind: t.kind === 'company' ? 'company' : 'leased', zone: z, i: Number(t.key.slice(2)) })
const pclassOf = (t: ShipToken): string => (t.kind === 'player' ? `ship:${t.name}` : t.kind === 'leased' ? 'ship:leased' : 'ship:company')
/** Hover title: the rules-aware one-liner when the ship exists in the state, else the plain token title. */
const titleOf = (s: GameState, z: SeaZone, t: ShipToken): string => { const f = shipFacts(s, specOfToken(z, t)); return f ? `${f.title1}. Click for the ship card` : shipTitle(s, t) }

export function SeaPieces(p: { s: GameState }) {
  const { s } = p
  const fams = assignFamilies(s)
  const storms = stormZones(s)
  const open = useStore(shipUi, (v) => v.open)
  const options = useStore(session, (x) => x.options)
  const cand = shipCandidates(options)
  return (
    <>
      {ZONES.map((z) => {
        const plan = seaPlan(s, z)
        const name = ZONE_NAME[z]!
        const zoneOpen = open?.kind === 'zone' && open.zone === z
        let firstCompany = true
        return (
          <div class="tm-zone" data-zone={z} key={z}>
            <Box key={`tray:${z}`} r={L.seaZones[z].tray} z={2} class={`tm-zone-box ${zoneOpen ? 'open' : ''}`} still>
              <button type="button" class="tm-zone-btn" data-zone-tray={z} aria-label={`${name}: ${plan.total} ship${plan.total === 1 ? '' : 's'}. List them`} title={`${name}: ${plan.total} ship${plan.total === 1 ? '' : 's'} (click to list them)`}
                onClick={(e) => { e.stopPropagation(); openZone(z, e.currentTarget as HTMLElement) }} />
            </Box>
            {plan.slots.map(({ tok, p: pt }) => {
              const own = tok.kind === 'player' && tok.owner !== undefined && tok.owner !== null ? fams[tok.owner] : undefined
              const id = tokenId(z, tok)
              const isCand = tok.kind === 'player' ? cand.names.has(tok.name ?? '') : tok.kind === 'company' && cand.companyZones.has(z) && firstCompany
              if (tok.kind === 'company') firstCompany = false
              return (
                <ShipPiece key={`ship:${id}`} id={id} p={pt} w={SHIP_W} art={shipKey(tok)} title={titleOf(s, z, tok)} class={`tm-ship-${tok.kind}`} pclass={pclassOf(tok)} zoneOpen={zoneOpen} candidate={isCand}
                  mark={own ? <Cube kind="firm" family={own.id} size={19} title={`${own.name} firm`} /> : undefined} />
              )
            })}
            {plan.more > 0 ? <Ink key={`more:${z}`} p={plan.morePos} size={22} z={13} title={`${plan.total} ships in the ${name}: click the sea to list them`}>+{plan.more}</Ink> : null}
            {storms.includes(z) ? (
              <At key={`storm:${z}`} p={L.seaZones[z].storm} z={14} class="tm-piece tm-storm" title={`Storm in the ${name} this turn`}>
                <button type="button" class="tm-storm-btn" aria-label={`Storm in the ${name} this turn. Show the sea`} onClick={(e) => { e.stopPropagation(); openZone(z, e.currentTarget as HTMLElement) }}>
                  <Die kind="storm" value={z} size={30} title={`Storm in the ${name} this turn`} />
                </button>
              </At>
            ) : null}
          </div>
        )
      })}
    </>
  )
}

/** The Elephant piece: in the middle of the region (a rebellion looms) or on the border facing the region it will invade. */
export function ElephantPiece(p: { s: GameState }) {
  const e = p.s.elephant
  const pl = elephantPlacement(e)
  const title = e.facing ? `The Elephant stands on the border of ${regionName(e.region)}, facing ${regionName(e.facing)}: ${regionName(e.region)} is getting ready to invade ${regionName(e.facing)}.` : `The Elephant stands in the middle of ${regionName(e.region)}: a rebellion is looming there.`
  return (
    <div class="tm-elephant" data-region={e.region}>
      <At key="elephant" p={pl.p} z={25} class="tm-piece" title={title}><Elephant size={ELEPHANT_W} facing={pl.facing} title={title} /></At>
    </div>
  )
}

/** Ships that are not at sea (waiting at their shipyard, or fitted to a firm): a small ruled "In port" box on the empty sea, same real ship tokens, same ship card. */
export function PortPieces(p: { s: GameState }) {
  const { s } = p
  const plan = portPlan(s)
  const options = useStore(session, (x) => x.options)
  if (!plan.total) return null
  const cand = shipCandidates(options)
  const fams = assignFamilies(s)
  return (
    <div class="tm-port" data-zone="port">
      <Box key="port-box" r={PORT.rect} class="tm-port-box" z={1} title="In port: ships waiting at their shipyard or fitted to a firm" />
      <Ink key="port-cap" p={PORT.caption} size={18} class="tm-title">In port</Ink>
      {plan.slots.map(({ ship, p: pt }) => {
        const tok = ship.tok
        const own = ship.owner !== null ? fams[ship.owner] : undefined
        const f = shipFacts(s, { kind: 'player', name: tok.name })
        const title = f ? `${f.title1}. Click for the ship card` : `${shipTitle(s, tok)}: ${ship.where === 'yard' ? 'waiting at its shipyard' : 'fitted to a firm'}`
        return (
          <ShipPiece key={`ship:${tok.key}`} id={tok.key} p={pt} w={PORT_SHIP_W} art={shipKey(tok)} title={title} class="tm-ship-port" pclass={`ship:${tok.name}`} candidate={cand.names.has(tok.name ?? '')}
            mark={own ? <Cube kind="firm" family={own.id} size={15} title={`${own.name} firm`} /> : undefined} />
        )
      })}
      {plan.more > 0 ? <Ink key="port-more" p={[PORT.rect.x + PORT.rect.w - 22, PORT.rect.y + 14]} size={20} z={13} title={`${plan.total} ships in port`}>+{plan.more}</Ink> : null}
    </div>
  )
}

