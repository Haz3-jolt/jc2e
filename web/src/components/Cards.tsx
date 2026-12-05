// Card rendering: CardView / CardModal now show the REAL printed card art (see CardParts.tsx for the building blocks and
// CardViewer.tsx for the full-screen viewer). Names, rules text and facts come from the engine data (lib/cardfaces.ts) and stay
// available as tooltips, aria labels and the viewer sidebar. (Owner: cards; originally company_mats.)
import { LAWS, OFFICE_DEFS } from '../../../engine/src/data/index.js'
import type { FamilyAction, OfficeId } from '../../../engine/src/types.js'
import { cap } from '../lib/format.js'
import {
  cardFacts, cardKind, cardText, cardTitle, KIND_LABEL, officeText, whereIsCard, type CardFact, type CardKind,
} from '../lib/cardfaces.js'
import { useStore } from '../lib/store.js'
import { canSeePrivate, session } from '../session.js'
import { Icon } from './Art.js'
import { CardThumb } from './CardParts.js'
import { openCardViewer } from './CardViewer.js'
import { closeModal } from '../ui.js'
import { TARGET_LABEL } from './Tracks.js'
import '../styles/cards.css'
import '../styles/cardart.css'

export { cardKind, cardText, cardTitle, officeText, whereIsCard }
export type { CardKind }
// the building blocks other code can import from here too
export { CardRow, CardStack, CardThumb, DeckPile, type CardSize, type CardThumbProps, type StackCard } from './CardParts.js'
export { closeCardViewer, openCardViewer, type ViewerCard } from './CardViewer.js'

export const FAMILY_ACTION_LABEL: Record<FamilyAction, string> = {
  enlist_writer: 'Enlist a writer', enlist_officer: 'Enlist an officer', seek_share: 'Seek a Company share',
  purchase_shipyard: 'Buy a shipyard', purchase_workshop: 'Buy a workshop', purchase_luxury: 'Buy a luxury',
}
export const FAMILY_ACTION_ICON: Record<FamilyAction, string> = {
  enlist_writer: '✍️', enlist_officer: '🎖️', seek_share: '📜', purchase_shipyard: '⚓', purchase_workshop: '🏭', purchase_luxury: '🥂',
}

interface Badge { icon: string; text: string; title: string; tone?: string }
/** The printed numbers of a card as short badges (plain text; no emoji). Prefer `cardFacts` (lib/cardfaces.ts) for new code. */
export function cardBadges(id: string): Badge[] {
  return cardFacts(id).map((f: CardFact) => ({ icon: '', text: f.text, title: f.title, tone: f.tone }))
}

export interface CardViewProps {
  id: string
  /** hide the identity (private blackmail, display backs): the real blackmail back is shown and the id is NOT rendered. */
  faceDown?: boolean
  /** a small thumbnail instead of a full-size face */
  compact?: boolean
  /** show the rules text under the card */
  full?: boolean
  /** override the default click (open the viewer); pass `noModal` to make it inert */
  onClick?: () => void
  noModal?: boolean
  /** blackmail that has been played face-up */
  played?: boolean
  /** small note, e.g. "only you can see this" */
  note?: string
  selected?: boolean
}

/** A real card face (or a thumbnail). Click opens the full-screen viewer. */
export function CardView(props: CardViewProps) {
  const size = props.compact ? 'sm' : 'lg'
  const thumb = (
    <CardThumb
      id={props.id}
      size={size}
      faceDown={props.faceDown}
      stamp={props.played ? 'played' : undefined}
      note={props.note}
      selected={props.selected}
      inert={props.noModal && !props.onClick}
      onClick={props.onClick ? () => props.onClick!() : undefined}
    />
  )
  if (props.compact || props.faceDown || (!props.full && !props.note)) return thumb
  const text = cardText(props.id)
  return (
    <span class="cview">
      {thumb}
      {props.full && text ? <span class="cview-cap">{text}</span> : null}
      {props.note ? <span class="cview-note">{props.note}</span> : null}
    </span>
  )
}

function Fact(p: { f: CardFact }) {
  return (
    <li title={p.f.title}>
      {p.f.icon ? <Icon name={p.f.icon} size={18} /> : <span aria-hidden="true" style={{ width: '18px', textAlign: 'center' }}>•</span>}
      <span>{p.f.text}</span>
    </li>
  )
}

/** Full-size detail of a card (opened from ui.modal {kind:'card', id}): the real face, the rules and where it is now. */
export function CardModal(props: { id: string }) {
  const sess = useStore(session, (x) => x)
  const s = sess.state
  const kind = cardKind(props.id)
  const where = s ? whereIsCard(s, props.id, (o) => canSeePrivate(sess, o)) : ''
  const l = LAWS[props.id]
  const o = OFFICE_DEFS[props.id as OfficeId]
  const text = cardText(props.id)
  const facts = cardFacts(props.id)
  // the viewer is its own full-screen layer: leave the modal first so the two focus traps do not fight
  const enlarge = () => { closeModal(); openCardViewer([props.id]) }
  return (
    <div class="cardmodal">
      <h2 class="cm-title">{cardTitle(props.id)}</h2>
      <div class="cm-body">
        <div class="cm-art">
          <CardThumb id={props.id} size="xl" title="Click to enlarge" onClick={enlarge} />
          <button type="button" class="btn ghost cm-more" onClick={enlarge}>Enlarge and turn over</button>
        </div>
        <div class="cm-side">
          <div class="small muted">{KIND_LABEL[kind]}{l ? `, No. ${l.number}` : ''}</div>
          {text ? <p class="cm-text">{text}</p> : null}
          {facts.length ? <ul class="cm-chips">{facts.map((f, i) => <Fact key={i} f={f} />)}</ul> : null}
          {l ? (
            <ul class="cm-facts">
              {l.support !== null ? <li>Starts with <b>{l.support}</b> support; each vote for or against moves it.</li> : <li>Support is worked out from the Company’s Standing and Debt.</li>}
              {l.dilemma ? <li><b>Dilemma:</b> this law forces a hard choice on the families.</li> : null}
              {l.target ? <li>Brings the policy dial to the first <b>{TARGET_LABEL[l.target]}</b> space.</li> : null}
              {l.label ? <li>Brings the policy dial to the first <b>{cap(l.label)}</b> space.</li> : null}
            </ul>
          ) : null}
          {o ? (
            <ul class="cm-facts">
              <li>Acts in position <b>{o.order}</b> of the Company Operation.</li>
              {o.initialDice ? <li>Starts with <b>{o.initialDice}</b> dice.</li> : null}
              {o.hasTreasury ? <li>Has its own treasury, paid in by the Chairman.</li> : null}
            </ul>
          ) : null}
          {kind === 'blackmail' ? <p class="small muted">Blackmail gives a one-time effect: it is kept face-down, then turned face-up when used. Its Power counts at the end whether it is face-up or face-down.</p> : null}
          {where ? <p class="cm-where small">{where}</p> : null}
        </div>
      </div>
    </div>
  )
}
