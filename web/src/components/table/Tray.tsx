// The Tray: what the printed board has no room for, laid beside it like the loose things on a real table.
// Parliament (the policy dial with the PM's family piece, the Opposition Leader tile with its family piece, the law on the floor, the laws in force
// as real cards each carrying a passed-law token). The family mats are the MatDock along the bottom edge (MatDock.tsx), no longer part of the Tray. No dashboards: every quantity here is a piece or a card.
import { LAWS } from '../../../../engine/src/data/index.js'
import type { GameState, PlayerId } from '../../../../engine/src/types.js'
import { assignFamilies } from '../../lib/families.js'
import { playerName } from '../../lib/format.js'
import { useStore } from '../../lib/store.js'
import { session } from '../../session.js'
import { Art, Token } from '../Art.js'
import { CardThumb, DeckPile } from '../CardParts.js'
import { DialWheel, spaceLabel } from '../DialWheel.js'
import { FamilyPiece } from '../TablePieces.js'
import '../../styles/table_shell.css'

/** The family piece of a seat, drawn the same way the board's layers draw it (design = seat id so it is stable). */
export function SeatPiece(p: { s: GameState; id: PlayerId; size?: number; title?: string }) {
  const fam = assignFamilies(p.s)[p.id]
  return <FamilyPiece family={fam?.id ?? 'crown'} design={p.id} size={p.size ?? 44} title={p.title ?? `${playerName(p.s, p.id)}`} />
}

/** The printed policy dial; the Prime Minister's piece rests at its top left. */
function Dial(p: { s: GameState }) {
  const { s } = p
  const pm = s.parliament.pm
  return (
    <figure class="tray-obj tray-dial" aria-label="Prime Minister's policy dial">
      <div class="tray-dial-wheel"><DialWheel current={s.parliament.dial} /></div>
      <span class="tray-seat"><SeatPiece s={s} id={pm} size={46} title={`Prime Minister: ${playerName(s, pm)}`} /></span>
      <figcaption class="tray-cap">Prime Minister, {playerName(s, pm)}<span class="sr">; policy dial at {spaceLabel(s.parliament.dial)}</span></figcaption>
    </figure>
  )
}

/** The Leader of the Opposition: the real printed tile, the leader's piece sitting on it. */
function Opposition(p: { s: GameState }) {
  const { s } = p
  const ol = s.parliament.oppositionLeader
  return (
    ol === null ? <p class="tray-cap tray-none">No Leader of the Opposition yet</p> : <figure class="tray-obj tray-opp">
      <span class="tray-opp-tile">
        <Art k="mats/office_opposition_leader" alt="Leader of the Opposition" width="100%" />
        <span class="tray-opp-piece"><SeatPiece s={s} id={ol} size={46} title={`Leader of the Opposition: ${playerName(s, ol)}`} /></span>
      </span>
      <figcaption class="tray-cap">Leader of the Opposition, {playerName(s, ol)}</figcaption>
    </figure>
  )
}

/** The law being voted on, face up, with the law deck beside it. */
function Floor(p: { s: GameState }) {
  const { s } = p
  const cur = s.parliament.current
  return (
    <>
      {cur ? (
        <figure class="tray-obj">
          <CardThumb id={cur.lawId} size={118} setLabel="On the floor of Parliament" title={LAWS[cur.lawId]?.name} />
          <figcaption class="tray-cap">On the floor</figcaption>
        </figure>
      ) : <p class="tray-cap tray-none">No law on the floor</p>}
      <figure class="tray-obj tray-deck">
        <DeckPile kind="law" count={s.parliament.lawDeck.length} size={64} label="Law deck" discard={s.parliament.lawDiscard.length} />
        <figcaption class="tray-cap">Law deck, {s.parliament.lawDeck.length}{s.parliament.lawDiscard.length ? ` (${s.parliament.lawDiscard.length} discarded)` : ''}</figcaption>
      </figure>
    </>
  )
}

/** Laws in force: each real card carries the green passed-law token. */
export function LawsInForce(p: { s: GameState }) {
  const laws = p.s.company.passedLaws
  if (!laws.length) return <p class="tray-cap tray-none">No laws in force yet</p>
  const set = laws.map((id) => ({ id }))
  return (
    <figure class="tray-obj">
      <ul class="tray-laws" aria-label="Laws in force">
        {laws.map((id, i) => (
          <li key={id} class="tray-law" title={LAWS[id]?.name ?? id}>
            <CardThumb id={id} size={92} set={set} index={i} setLabel="Laws in force" />
            <Token name="passed_law" width={34} alt="Passed-law token" class="tray-law-tok" />
          </li>
        ))}
      </ul>
      <figcaption class="tray-cap">In force</figcaption>
    </figure>
  )
}

export function Parliament() {
  const s = useStore(session, (x) => x.state)
  if (!s) return null
  return (
    <section class="tray-parl" aria-labelledby="tray-parl-h">
      <h2 class="tray-h" id="tray-parl-h"><Art k="board/phase_parliament_meets" class="tray-badge" width={56} alt="" />Parliament<span class="tray-h-sub">House of Commons</span></h2>
      <div class="tray-row">
        <Dial s={s} />
        <Opposition s={s} />
        <Floor s={s} />
        <LawsInForce s={s} />
      </div>
    </section>
  )
}

export function Tray() {
  return (
    <div class="tray">
      <Parliament />
    </div>
  )
}
