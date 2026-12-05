// Decisions at the front of the screen (wide screens; owner, round 7: the side panel is not for decisions). A decision about a printed card is the lifted
// card (LiftedCard.tsx); every other human decision is shown here, in one of two places:
//   front  nothing to click on the board: a sheet over the dimmed table, put down with "Look at the board" (or Esc) and picked up again from the corner;
//   board  the decision is answered on the board (hotspots, or an office acting with its card held aside): a note at the right edge, no scrim, the camera
//          framing beside it (dock_state.ts dockPads).
// The decision's view stays mounted even while hidden behind a lifted card, because its view puts the hotspots on the board.
import { useEffect, useRef, useState } from 'preact/hooks'
import { isOver } from '../../../../engine/src/engine.js'
import { useStore } from '../../lib/store.js'
import { session } from '../../session.js'
import { ui } from '../../ui.js'
import { Decision } from '../Decision.js'
import { GameOver } from '../GameOver.js'
import { dock, setDockMode } from './dock_state.js'
import { liftSpec } from './lift_specs.js'
import { liftCardDims, liftCardUrl } from './LiftedCard.js'
import { useHumanDecisionKey } from './shell_hooks.js'
import '../../styles/front_decision.css'
import '../../styles/decision_ink.css'

type Place = 'hidden' | 'front' | 'board'

/** The board has something to click for the open decision. */
function useBoardInUse(): boolean {
  return useStore(ui, (x) => {
    const t = x.boardTargets
    const n = (o?: Record<string, unknown>) => !!o && Object.keys(o).length > 0
    return n(t.anchors) || n(t.orders) || n(t.regions) || n(t.zones) || n(t.offices)
  })
}

export function FrontDecision() {
  const narrow = useStore(dock, (x) => x.narrow)
  const logOpen = useStore(dock, (x) => x.mode === 'open')
  const s = useStore(session, (x) => x.state)
  const options = useStore(session, (x) => x.options)
  const key = useHumanDecisionKey()
  const onBoard = useBoardInUse()
  const [peek, setPeek] = useState(false)
  const sheet = useRef<HTMLElement>(null)
  const over = !!s && isOver(s)
  const p = s?.pending
  const spec = s && p && key ? liftSpec(s, p, options) : null
  // owner, round 12: every decision comes to the front over the black, blurred table, like the vote and the setup cards (the board note at the right edge
  // was "cluttery"); one answered on the board is put down with Esc / "Look at the board" to click it there. `board` stays only as a type for the camera.
  void onBoard
  const place = (over ? 'front' : !key ? 'hidden' : spec && spec.mode === 'hold' && spec.cards.length ? 'hidden' : 'front') as Place
  const held = !over && spec?.mode === 'aside' && spec.cards.length ? spec.cards[0]! : null
  const active = !narrow && place !== 'hidden'

  // a new decision is always picked up, from its top
  useEffect(() => {
    setPeek(false)
    if (sheet.current) { sheet.current.scrollTop = 0; sheet.current.querySelector(".fd-body")?.scrollTo(0, 0) }
  }, [key, over])
  // the camera frames beside the board note
  useEffect(() => {
    const front = active && place === 'board' ? 'board' : 'none'
    if (dock.get().front !== front) dock.set({ front })
  }, [active, place])
  useEffect(() => () => dock.set({ front: 'none' }), [])
  // Esc puts the front sheet down and picks it up again (not while typing, in a menu or a dialog)
  useEffect(() => {
    if (!active || place !== 'front') return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || e.repeat) return
      const t = e.target as HTMLElement | null
      if (t?.closest?.('input, textarea, select, [contenteditable="true"], .menu-pop, .pbm-pop, [role="dialog"]:not(.fd-sheet)') || ui.get().modal) return
      e.preventDefault()
      setPeek((v) => !v)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [active, place])
  // the board may be looked at while the sheet is down: hide the table's own hotspot labels only while the sheet is up
  useEffect(() => {
    const stage = document.querySelector('.tshell-stage')
    if (!stage) return
    stage.classList.toggle('fd-on', active && place === 'front' && !peek)
    return () => stage.classList.remove('fd-on')
  }, [active, place, peek])

  if (narrow || !s) return null
  const hide = place === 'hidden'
  // the board note and the open log share the right edge: the log wins until it is hidden again
  const aside = place === 'board' && logOpen
  const down = (place === 'front' && peek) || aside
  const pickUp = () => (aside ? setDockMode('min') : setPeek(false))
  return (
    <div class={`fd fd-${place} desk${down ? ' down' : ''}`} hidden={hide || undefined} aria-hidden={hide || down ? 'true' : undefined}>
      {place === 'front' && !down ? <div class="fd-scrim" aria-hidden="true" /> : null}
      <section ref={sheet} class="fd-sheet" role={place === 'front' ? 'dialog' : 'region'} aria-label={over ? 'The result' : 'Your decision'} {...((hide || down) ? { inert: true } : {})}>
        {/* one place in the tree for the view whatever the placement: remounting it would clear its board targets and flip the placement back */}
        <div class={`fd-main${held ? ' with-card' : ''}`}>
          {held ? <figure class="fd-card"><img src={liftCardUrl(held.id)} alt={`The ${spec!.title} card`} {...liftCardDims(held.id)} decoding="async" /></figure> : null}
          <div class="fd-body">{over ? <GameOver /> : <Decision />}</div>
        </div>
        {place === 'front' ? (
          <div class="fd-foot">
            <button type="button" class="fd-word" onClick={() => setPeek(true)}>Look at the board</button>
            <span class="fd-key" aria-hidden="true">Esc</span>
          </div>
        ) : null}
      </section>
      {down ? (
        <div class="fd-back">
          <button type="button" class="fd-word" onClick={pickUp}>{over ? 'Back to the result' : 'Back to the decision'}</button>
          {aside ? null : <span class="fd-key" aria-hidden="true">Esc</span>}
        </div>
      ) : null}
    </div>
  )
}
