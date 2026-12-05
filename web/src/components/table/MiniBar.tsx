// Z2, the family strip: ONE slim row along the bottom edge of the window (also while the page is scrolled down to the Tray). On the left one chip per family (its
// wooden piece, name, purse, a thinking dot; hover pulls that family's MAT up over the map, click pins it: MatDock.tsx), after them a one-line preview of the last thing
// somebody said (it fades after a few seconds; the words live in the chat); on the right the Chat button (unread dot) and the jump to Parliament. Nothing else lives here.
// Narrow screens: the same strip, chips only, along the TOP edge under the bar (the bottom belongs to the decision sheet, which carries the jump to Parliament).
import { useEffect, useState } from 'preact/hooks'
import { familyOfPlayer } from '../../lib/families.js'
import { useStore } from '../../lib/store.js'
import { playerName } from '../../lib/format.js'
import { humanSeats, canSeePrivate, session, type Session } from '../../session.js'
import { ThinkDot } from '../AgentBits.js'
import type { StackCard } from '../CardParts.js'
import { Purse } from '../FamilyArt.js'
import { SAY_MS, chatPop } from './chat_state.js'
import { ChatButton, SayPreview } from './ChatPopover.js'
import { MatChips } from './MatDock.js'
import { scrollToBoard, scrollToTray } from './shell_hooks.js'
import { focusFamily } from './SpectateDock.js'
import type { GameState, PlayerId } from '../../../../engine/src/types.js'
import { openTrade } from '../../lib/tradeUi.js'
import { TradeBadge } from '../Negotiation.js'
import '../../styles/table_dock.css'

/** Whose purse the screen shows: the viewer at the table, else the first human seat; null when every seat is a bot. */
export function meSeat(s: Session): PlayerId | null {
  if (!s.state) return null
  if (s.viewer !== null && s.state.players[s.viewer] && !s.state.players[s.viewer]!.isCrown) return s.viewer
  return humanSeats(s)[0] ?? null
}

/** The cards a family holds that are always public or its own to see: enterprises, spouses, blackmail (face-down ones to everyone else). */
export function handCards(s: GameState, sess: Session, id: PlayerId): StackCard[] {
  const pl = s.players[id]!
  const ents = Object.values(s.enterprises).filter((e) => e.owner === id).sort((a, b) => (a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : a.id < b.id ? -1 : 1))
  const out: StackCard[] = []
  for (const e of ents) out.push(e.kind === 'workshop' && e.invested ? { id: e.id, showBack: true } : { id: e.id })
  for (const x of pl.spouses) out.push({ id: x })
  const see = canSeePrivate(sess, id)
  for (const b of pl.blackmail) out.push(b.faceUp ? { id: b.id, stamp: 'played' } : see ? { id: b.id, note: 'Face-down: only you can see this.' } : { id: b.id, faceDown: true })
  return out
}

/** Your coins as real coin art (the family treasury). */
export function MiniPurse() {
  const sess = useStore(session, (x) => x)
  const me = meSeat(sess)
  if (me === null || !sess.state) return null
  return <span class="mini-purse" title={`${playerName(sess.state, me)}'s purse`}><Purse cash={sess.state.players[me]!.cash} size={20} /></span>
}

// ───────────────────────────── "last said": one line after the chips ─────────────────────────────
/** The newest thing somebody else said (public, or a whisper to you), for ~6 s: the speaker's name and one truncated line (ChatPopover.tsx SayPreview). Agent speech never pops over the map: this line and the chat are where it shows. */
function LastSaid() {
  const said = useStore(chatPop, (x) => x.said)
  const looking = useStore(chatPop, (x) => x.open && !x.min && x.tab === 'talk')
  const st = useStore(session, (x) => x.state)
  const [, tick] = useState(0)
  const newest = Object.values(said).reduce<(typeof said)[number] | null>((m, x) => (!m || x.at > m.at ? x : m), null)
  useEffect(() => {
    if (!newest) return
    const t = setTimeout(() => tick((n) => n + 1), Math.max(0, SAY_MS - (Date.now() - newest.at)) + 30)
    return () => clearTimeout(t)
  }, [newest?.id])
  const live = !!newest && !!st && Date.now() - newest.at < SAY_MS && !looking && !!st.players[newest.seat]
  return (
    <span class="mini-said" role="status" aria-live="off">
      {live ? (
        <>
          <b class="mini-said-n" style={{ '--fam': familyOfPlayer(st!, newest!.seat).colour }}>{playerName(st!, newest!.seat)}</b>
          <SayPreview seat={newest!.seat} />
        </>
      ) : null}
    </span>
  )
}

/** The family strip (Z2). `narrow`: chips only, along the top edge. */
export function MiniBar(p: { onBoard: boolean; narrow?: boolean }) {
  const sess = useStore(session, (x) => x)
  const s = sess.state
  if (!s) return null
  const me = meSeat(sess)
  const narrow = !!p.narrow
  return (
    <div class={`mini desk${narrow ? ' compact' : ''}`} role="region" aria-label="Family mats and chat" data-hud="strip">
      {me === null && !narrow ? <span class="mini-none muted small">Watching the bots play</span> : null}
      <MatChips extra={(id) => <ThinkDot seat={id} />} onLocate={focusFamily} />
      {narrow ? <span class="grow" /> : <LastSaid />}
      {narrow ? null : <button type="button" class="mini-btn trade-btn" onClick={openTrade} title="Trade with the other families: the table comes to the front">Trade<TradeBadge /></button>}
      <ChatButton class="chat-btn" />
      {narrow ? null : p.onBoard ? (
        <button type="button" class="mini-btn" onClick={scrollToTray} title="Parliament and the policy dial, below the board">Parliament <span aria-hidden="true">↓</span></button>
      ) : (
        <button type="button" class="mini-btn primary" onClick={scrollToBoard}>Back to the board <span aria-hidden="true">↑</span></button>
      )}
    </div>
  )
}
