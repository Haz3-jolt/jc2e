// HTML pieces around the map: hover tooltips, the region strip (keyboard / phone access), the map key, the event stack. Owner: map_tokens.
import type { ComponentChildren } from 'preact'
import { EVENT_TILES } from '../../../engine/src/data/index.js'
import type { GameState, RegionId, SeaZone } from '../../../engine/src/types.js'
import { REGIONS } from '../../../engine/src/types.js'
import { asset } from '../lib/assets.js'
import { playerColor, playerName, regionName } from '../lib/format.js'
import {
  PRES_COLORS, SHIP_KIND_LABEL, empireColor, initial, orderInfo, presName, regionInfo, stormZones, zoneShips, type OrderInfo, type RegionInfo,
} from '../lib/mapState.js'
import { ZONE_NAME } from '../mapLayout.js'
import { useManifestTick } from './Art.js'
import { ElephantIcon, Octagon, Pennant, SvgArt, TowerStack, UnrestCube } from './MapGlyphs.js'
import { Pic, RegionEmblem, WriterPiece, ZoomPic } from './Pieces.js'

export const FamilyDot = (p: { s: GameState; id: number; label?: boolean }) => (
  <span class="fam" style={{ '--pc': playerColor(p.s, p.id) }}><i class="fam-dot">{initial(p.s, p.id)}</i>{p.label !== false ? playerName(p.s, p.id) : null}</span>
)

export const orderStatusText = (s: GameState, o: OrderInfo): string =>
  o.status === 'closed' ? 'closed (trade disrupted)' : o.writer ? `filled by ${playerName(s, o.writer.player)}'s writer (${presName(o.writer.presidency)})` : o.status === 'filled' ? 'filled this turn' : 'open'

const TILE_TYPE: Record<string, string> = { crisis: 'Crisis', turmoil: 'Turmoil', windfall: 'Windfall', leader: 'Leader', peace: 'Peace', shuffle: 'Shuffle', foreign_invasion: 'Foreign invasion' }
export const tileTypeName = (id: string | undefined): string => (id && EVENT_TILES[id] ? (TILE_TYPE[EVENT_TILES[id]!.type] ?? EVENT_TILES[id]!.type) : '')

/** One line per fact about a region, in plain language. `full` adds the rule explanations used in the details dialog. */
export function RegionFacts(p: { s: GameState; id: RegionId; full?: boolean }) {
  useManifestTick()
  const { s, full } = p
  const i = regionInfo(s, p.id)
  return (
    <div class="facts">
      <div class="fact-role">
        {i.role === 'company' ? (
          <span><i class="sw" style={{ background: PRES_COLORS[i.presidency ?? 'bombay'] }} /><b>Company-controlled</b>{i.presidency ? `, ${presName(i.presidency)} Presidency` : ''}</span>
        ) : i.role === 'capital' ? (
          <span><i class="sw" style={{ background: empireColor(i.empire!.color) }} /><b>Capital of an empire</b> with {i.empire!.members.length - 1} dominated region{i.empire!.members.length === 2 ? '' : 's'}</span>
        ) : i.role === 'dominated' ? (
          <span><i class="sw" style={{ background: empireColor(i.empire!.color) }} /><b>Dominated</b> by {regionName(i.empire!.capital)}</span>
        ) : (
          <span><b>Independent</b> state</span>
        )}
      </div>
      {i.governor ? <div>Governor: {i.governor.holder === null ? <i class="muted">vacant</i> : <FamilyDot s={s} id={i.governor.holder} />}</div> : null}
      {!i.controlled ? (
        <div class="fact-strength">
          <span class="tw-mini"><svg viewBox="-16 -26 32 46" width="18" height="26" aria-hidden="true"><TowerStack levels={i.tower} /></svg></span>
          Tower <b>{i.tower}</b>
          {i.empire && i.empire.members.length > 1 ? <>, empire strength <b>{i.strength}</b> <span class="muted">({i.empire.members.map(regionName).join(' + ')})</span></> : null}
        </div>
      ) : (
        <div class="muted">Strength 0: a Company-controlled region cannot defend itself.</div>
      )}
      <div class="fact-unrest">
        <Pic k="icons/icon_unrest_cube" w={12} class="icon-bare" alt="" fallback={<svg viewBox="-8 -8 16 16" width="12" height="12" aria-hidden="true"><UnrestCube x={0} y={0} /></svg>} /> Unrest <b>{i.unrest}</b>
        {i.unrest ? <span class="muted"> (+{i.unrest * i.unrestEach} to attacks launched here)</span> : null}
      </div>
      {full ? null : <div class="fact-orders">
        {i.orders.map((o) => (
          <span key={o.id} class={`ord ord-${o.status}`} title={orderStatusText(s, o)}>
            {o.status === 'closed' ? <Pic k="tokens/order_closed" w={13} alt="" /> : o.status === 'filled' ? <Pic k="tokens/order_filled" w={13} alt="" /> : null}
            <b>£{o.value}</b> {o.writer ? <FamilyDot s={s} id={o.writer.player} label={false} /> : null}{o.status === 'closed' ? 'closed' : o.writer ? 'writer' : o.status === 'filled' ? 'filled' : 'open'}
            {o.homePort ? <Pic k="icons/icon_shipping" w={12} title="Home port" alt="home port" /> : null}
          </span>
        ))}
      </div>}
      {!i.controlled ? (
        <div class="fact-loot">
          <Pic k={i.loot.state === 'loot' ? `tokens/loot_${i.id}` : `tokens/loot_${i.id}_emblem`} w={full ? 26 : 14} class={i.loot.state === 'spent' ? 'tired' : ''} alt="" />
          <span>Loot if taken: <b>£{i.lootNow}</b>
            <span class="muted"> (£4 × {i.tower} tower{i.tower === 1 ? '' : 's'}{i.loot.state === 'loot' ? ` + £${i.loot.value} loot token` : ', loot token already taken'})</span></span>
        </div>
      ) : (
        <div class="fact-loot muted">
          <Pic k={i.loot.state === 'controlled' ? `tokens/control_${i.id}` : `tokens/loot_${i.id}_emblem`} w={(i.loot.state === 'controlled' ? 18 : 14) * (full ? 1.7 : 1)} alt="" />
          <span>Loot token (£{i.loot.value}): {i.loot.state === 'spent' ? 'already taken' : 'flipped over to mark Company control'}.</span>
        </div>
      )}
      {i.building ? <div class="fact-ship"><Pic k="tokens/ship_company" w={18} class="tired" alt="" /> A Company ship is half built here.</div> : null}
      {i.elephant ? <div class="fact-ele"><svg viewBox="-24 -17 48 36" width="30" height="22" aria-hidden="true"><ElephantIcon scale={1.1} /></svg> {i.elephant === 'centre' ? 'The Elephant stands here: rebellion looming.' : i.elephant === 'tail' ? `The Elephant is poised to invade ${regionName(s.elephant.facing!)}.` : `The Elephant faces ${i.name}: an invasion is looming.`}</div> : null}
      {full ? (
        <p class="muted small fact-help">
          {i.role === 'company'
            ? 'Company regions are defended by the Army of their Presidency; unrest here can lead to Company failure.'
            : 'When this region (or its empire) attacks, it rolls its combined tower strength plus unrest. The Army must beat that to protect the Company.'}
        </p>
      ) : null}
    </div>
  )
}

export function RegionTip(p: { s: GameState; id: RegionId }) {
  return (
    <>
      <div class="tip-h"><RegionEmblem region={p.id} size={26} />{regionName(p.id)}</div>
      <RegionFacts s={p.s} id={p.id} />
      <div class="tip-foot muted small">Click for details</div>
    </>
  )
}

export function OrderTip(p: { s: GameState; id: string }) {
  const o = orderInfo(p.s, p.id)
  return (
    <>
      <div class="tip-h"><RegionEmblem region={o.region} size={26} />{regionName(o.region)} order, £{o.value}</div>
      <div>Status: <b>{orderStatusText(p.s, o)}</b></div>
      {o.homePort ? <div>Home port: the Presidency's trade starts here.</div> : null}
      {o.status === 'open' ? <div class="muted">Filling it adds £{o.value} to the Company balance.</div> : null}
      <div class="tip-foot muted small">Click for region details</div>
    </>
  )
}

export function ZoneTip(p: { s: GameState; z: SeaZone }) {
  const ships = zoneShips(p.s, p.z)
  const storms = stormZones(p.s).includes(p.z)
  const by = new Map<string, number>()
  for (const t of ships) {
    const k = t.kind === 'player' ? `${t.name} (${t.owner === null || t.owner === undefined ? '–' : playerName(p.s, t.owner)})${t.fatigued ? ' – fatigued' : ''}` : SHIP_KIND_LABEL[t.kind]
    by.set(k, (by.get(k) ?? 0) + 1)
  }
  return (
    <>
      <div class="tip-h">{ZONE_NAME[p.z]}</div>
      {storms ? <div class="bad fact-storm"><Pic k={`icons/storm_${p.z.toLowerCase()}`} w={20} alt="" /> Storm this turn</div> : null}
      {ships.length === 0 ? <div class="muted">No ships here.</div> : [...by.entries()].map(([k, n]) => <div key={k}>{n > 1 ? `${n} × ` : ''}{k}</div>)}
      <div class="muted small">Ships here count for the {p.z === 'W' ? 'Bombay' : p.z === 'S' ? 'Madras' : 'Bengal'} Presidency's trade, expenses and storms.</div>
    </>
  )
}

/** A row of small buttons, one per region (the round painting, name, tower, unrest): keyboard and touch access to region details (and region targets). */
export function RegionStrip(p: { s: GameState; infos: Record<RegionId, RegionInfo>; targets?: Record<string, number>; hover: string | null; onPick: (r: RegionId) => void; onHover: (r: string | null) => void }) {
  useManifestTick()
  return (
    <ul class="region-strip" aria-label="Regions">
      {REGIONS.map((r) => {
        const i = p.infos[r]
        const tgt = p.targets?.[r] !== undefined
        const col = i.controlled && i.presidency ? PRES_COLORS[i.presidency] : i.empire ? empireColor(i.empire.color) : 'var(--line-2)'
        return (
          <li key={r}>
            <button
              type="button" class={`rs ${tgt ? 'is-target' : ''} ${p.hover === r ? 'on' : ''}`} style={{ '--rc': col }}
              onClick={() => p.onPick(r)} onPointerEnter={() => p.onHover(r)} onPointerLeave={() => p.onHover(null)} onFocus={() => p.onHover(r)} onBlur={() => p.onHover(null)}
              aria-label={`${i.name}: ${i.controlled ? 'Company-controlled' : `tower ${i.tower}`}, unrest ${i.unrest}${tgt ? '. Choose this region' : '. Show details'}`}
            >
              <RegionEmblem region={r} size={26} />
              <span class="rs-name">{i.name}</span>
              <span class="rs-meta">
                {i.controlled ? <Pic k="icons/icon_eic_seal" w={15} class="icon-bare" title="Company-controlled" alt="Company-controlled" fallback={<b class="rs-eic">EIC</b>} /> : <span title="tower levels" class="rs-tower">T{i.tower}</span>}
                {i.unrest ? <span class="rs-unrest" title="unrest"><Pic k="icons/icon_unrest_cube" w={9} class="icon-bare" alt="" fallback={null} />{i.unrest}</span> : null}
              </span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}

/** The Events stack: the painted back of the top tile and the event face of the last resolved tile. The back does not say where the next event strikes:
 *  a flipped tile's event happens in the region on the back of the tile beneath it (rules, Events in India), unknown until the flip. */
export function EventStack(p: { s: GameState }) {
  useManifestTick()
  const { s } = p
  const top = s.events.stack[0]
  const last = s.events.discard[s.events.discard.length - 1]
  const n = s.events.stack.length
  const nextR = top ? EVENT_TILES[top]?.region : undefined
  return (
    <div class="evstack" role="group" aria-label="Events stack">
      <figure class="ev-fig">
        <div class={`ev-pile ${n > 2 ? 'deep' : n > 1 ? 'mid' : ''}`}>
          {top ? <Pic k={`tiles/tile_${top}_paint`} w={52} alt={`Back of the top event tile: ${nextR ? regionName(nextR) : 'a region'}`} fallback={<span class="ev-blank">?</span>} /> : <span class="ev-blank" aria-label="The stack is empty">–</span>}
        </div>
        <figcaption><b>Events stack</b><span>{nextR ? `${regionName(nextR)} on top` : 'empty'}</span><span class="muted">{n} tile{n === 1 ? '' : 's'} left</span></figcaption>
      </figure>
      <figure class="ev-fig">
        <div class="ev-last">
          {last && asset(`tiles/tile_${last}_event`) ? <ZoomPic k={`tiles/tile_${last}_event`} alt={`Last event tile: ${tileTypeName(last)}`} w={52} /> : <span class="ev-blank" aria-label="No event yet">–</span>}
        </div>
        <figcaption><b>Last event</b><span>{last ? tileTypeName(last) : 'none yet'}</span></figcaption>
      </figure>
    </div>
  )
}

/** Collapsible legend explaining every symbol on the map, drawn with the same real tokens. */
export function MapKey(p: { s: GameState }) {
  useManifestTick()
  const oct = 'M28.6,-11.9 L11.9,-28.6 L-11.9,-28.6 L-28.6,-11.9 L-28.6,11.9 L-11.9,28.6 L11.9,28.6 L28.6,11.9Z'
  return (
    <details class="map-key">
      <summary>Map key</summary>
      <div class="key-grid">
        <KeyItem label="Open order: the printed £ oval on the board. Its value goes to the Company when a writer fills it">
          <svg viewBox="-26 -30 52 60" class="key-svg" aria-hidden="true"><ellipse rx={20.5} ry={24} class="k-oval" /><ellipse rx={16.5} ry={20} class="k-oval-in" /><text y={8} class="k-oval-txt">£5</text></svg>
        </KeyItem>
        <KeyItem label="Closed order (trade disrupted)"><Pic k="tokens/order_closed" w={34} class="key-tok" alt="Closed order token" /></KeyItem>
        <KeyItem label="Filled order"><Pic k="tokens/order_filled" w={34} class="key-tok" alt="Filled order token" /></KeyItem>
        <KeyItem label="Writer on an order (printed quill; the ring is the family colour)"><span class="key-fig"><WriterPiece s={p.s} owner={0} size={28} /></span></KeyItem>
        <KeyItem label="Tower levels: the region's strength when it attacks">
          <svg viewBox="-34 -34 68 68" class="key-svg" aria-hidden="true"><path d={oct} class="oct-open" /><TowerStack levels={3} /></svg>
        </KeyItem>
        <KeyItem label="Company control: the EIC seal, ringed in the Presidency colour, with its Governor">
          <svg viewBox="-38 -38 76 76" class="key-svg" aria-hidden="true"><Octagon r={34} class="oct-company" style={{ stroke: PRES_COLORS.madras }} /><SvgArt k="icons/icon_eic_seal" w={59} /></svg>
        </KeyItem>
        <KeyItem label="Empire flag: star = capital, letter = capital of the empire a dominated region serves">
          <svg viewBox="-12 -42 44 52" class="key-svg" aria-hidden="true"><Pennant color={0} capital /></svg>
        </KeyItem>
        <KeyItem label="Unrest cubes"><span class="key-fig key-row"><Pic k="icons/icon_unrest_cube" w={14} class="icon-bare" alt="" /><Pic k="icons/icon_unrest_cube" w={14} class="icon-bare" alt="" /><Pic k="icons/icon_unrest_cube" w={14} class="icon-bare" alt="Unrest cube" /></span></KeyItem>
        <KeyItem label="Loot token: its £ face while the loot is there; the region's oval once Company-controlled; face down when spent">
          <span class="key-fig key-row"><Pic k="tokens/loot_bengal" w={17} alt="Loot token" /><Pic k="tokens/control_bengal" w={20} alt="Control token" /><Pic k="tokens/loot_bengal_emblem" w={17} class="tired" alt="Spent loot token" /></span>
        </KeyItem>
        <KeyItem label="The Elephant: its tail is in the region that will invade the region it faces">
          <svg viewBox="-30 -20 60 40" class="key-svg" aria-hidden="true"><ElephantIcon scale={1.5} /></svg>
        </KeyItem>
        <KeyItem label="Ships: a family's named ship (blue = fresh, amber = fatigued), the red Company ship, the black leased ship">
          <span class="key-fig key-row"><Pic k="tokens/ship_atlas_fresh" w={30} alt="Fresh ship" /><Pic k="tokens/ship_atlas_fatigued" w={30} alt="Fatigued ship" /><Pic k="tokens/ship_company" w={30} alt="Company ship" /><Pic k="tokens/ship_extra" w={30} alt="Leased ship" /></span>
        </KeyItem>
        <KeyItem label="Storm this turn (ships in that sea are at risk)"><span class="key-fig"><Pic k="icons/storm_w" w={36} class="icon-bare" alt="Storm" /></span></KeyItem>
        <KeyItem label="Next event: the painting on the top Events tile shows where it strikes"><span class="key-fig"><Pic k={`tiles/tile_${p.s.events.stack[0] ?? 'punjab_crisis'}_paint`} w={34} alt="Painted event tile" /></span></KeyItem>
      </div>
      <p class="muted small key-pres">Presidency colours: {(['bombay', 'madras', 'bengal'] as const).map((k) => <span key={k} class="chip small"><i class="sw" style={{ background: PRES_COLORS[k] }} />{presName(k)}</span>)}</p>
    </details>
  )
}
function KeyItem(p: { label: string; children: ComponentChildren }) {
  return <div class="key-item">{p.children}<span>{p.label}</span></div>
}
