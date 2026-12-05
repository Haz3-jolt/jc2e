// The trade table at the front of the screen (wide screens; owner, round 12: "trade should cover the screen like decisions does and it should show all
// your stuff eligible for trade as a selectable thing"). Opened from the Trade word in the family strip or the log drawer's Trade tab; laid over the
// dimmed board like a front decision: the families to deal with across the top, your holdings on the left, theirs on the right, the offer between them.
// It is the same Negotiation / TradeComposer as before (nothing here builds an action), given the room to show every card, coin and share.
import { useEffect } from 'preact/hooks'
import { useStore } from '../../lib/store.js'
import { emptyBundle } from '../../lib/trade.js'
import { closeTrade, freshDraft, tradeUi } from '../../lib/tradeUi.js'
import { session } from '../../session.js'
import { ui } from '../../ui.js'
import { Negotiation, actingAs } from '../Negotiation.js'
import { seatKind } from '../TradeComposer.js'
import { dock } from './dock_state.js'
import '../../styles/trade_sheet.css'

export function TradeSheet() {
  const open = useStore(tradeUi, (x) => x.sheet)
  const narrow = useStore(dock, (x) => x.narrow)
  const active = open && !narrow

  // opened with nobody chosen: deal with the first family that negotiates, so your holdings and theirs are on the table at once
  useEffect(() => {
    if (!active) return
    const sess = session.get()
    const s = sess.state
    const me = actingAs(sess)
    if (!s || me === null) return
    const t = tradeUi.get()
    const d = t.draft.me === me ? t.draft : freshDraft(me)
    if (d.other !== null && d.other !== me) return
    const first = s.players.find((pl) => pl.id !== me && seatKind(sess, pl.id) !== 'crown')
    if (first) tradeUi.set({ draft: { ...d, me, other: first.id, give: d.give ?? emptyBundle(), get: emptyBundle() } })
  }, [active])
  // Esc puts the table away (not while typing, or with a dialog of its own open)
  useEffect(() => {
    if (!active) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || e.repeat) return
      const t = e.target as HTMLElement | null
      if (t?.closest?.('input, textarea, select, [contenteditable="true"], .tr-overlay') || ui.get().modal) return
      e.preventDefault()
      closeTrade()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [active])
  // the camera's hotspot labels stay hidden under the sheet, as under a front decision
  useEffect(() => {
    const stage = document.querySelector('.tshell-stage')
    stage?.classList.toggle('fd-on', active)
    return () => stage?.classList.remove('fd-on')
  }, [active])

  if (!active) return null
  return (
    <div class="tsheet desk">
      <div class="tsheet-scrim" aria-hidden="true" onClick={closeTrade} />
      <section class="tsheet-sheet" role="dialog" aria-modal="true" aria-label="Trade">
        <header class="tsheet-h">
          <h2 class="tsheet-t">Trade</h2>
          <span class="grow" />
          <button type="button" class="fd-word" onClick={closeTrade}>Back to the board</button>
          <span class="fd-key" aria-hidden="true">Esc</span>
        </header>
        <div class="tsheet-body"><Negotiation wide /></div>
      </section>
    </div>
  )
}
