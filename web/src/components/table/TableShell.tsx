// The table game screen (the default; the old dashboard is /?classic): the printed board FULL-BLEED with a small, fixed set of HUD zones around it (NOTES/ux_layout.md):
//   Z1 top bar (Header compact): brand, turn, the playback group (Step | Auto, Playback popover, Confirm), Undo, Menu
//   Z2 bottom strip (MiniBar): the family chips with their "last said" preview, the Chat button, Parliament
//   Z3 right dock (Dock): the decision, the Guide, Log / Trade / Crown (a bottom sheet on narrow screens)
//   Z4 board corner (Table.tsx's camera buttons, restyled by table_hud.css): zoom +, -, Fit
//   Z5 ticker (SpectateDock): one transient line of what the other seats just did
// Below the board, reached by scrolling, the Tray (Parliament). The chat is a messenger popover over the board (mounted below by its own line; hud_state.ts says whether it is open).
// Mirrors Shell.tsx's behaviours (skip link, modals, hot-seat shield). The engine-log toasts are collected but not shown here (Toasts quiet).
import { useEffect, useLayoutEffect, useState } from 'preact/hooks'
import { useStore } from '../../lib/store.js'
import { session } from '../../session.js'
import { Header } from '../Header.js'
import { Modals } from '../Modals.js'
import { Shield } from '../Shield.js'
import { Toasts } from '../Toasts.js'
import { UndoToast } from '../UndoToast.js'
import { ChatPopover } from './ChatPopover.js'
import { LiftedCard } from './LiftedCard.js'
import { Cinema } from './cinema/Cinema.js'
import { Dock } from './Dock.js'
import './hud_audit.js'
import { NARROW_MAX, dock, dockPads, setDockMode } from './dock_state.js'
import { hud } from './hud_state.js'
import { MatDock } from './MatDock.js'
import { FrontDecision } from './FrontDecision.js'
import { TradeSheet } from './TradeSheet.js'
import '../../styles/desk.css'
import { MiniBar } from './MiniBar.js'
import { installPopoverRule } from './popover_rule.js'
import { scrollToBoard, useHumanDecisionKey, usePhoneCamera, usePhoneFloor, useStageVisible, useTopbarHeight } from './shell_hooks.js'
import { Table } from './Table.js'
import { Tray } from './Tray.js'
import '../../styles/table_hud.css'
import '../../styles/table_shell.css'
import '../../styles/table_dock.css'

/** While a human decision is pending and the page is scrolled down to the Tray, a pill brings you back to it. */
function DecisionPill(p: { pending: boolean; onBoard: boolean }) {
  if (!p.pending || p.onBoard) return null
  return (
    <button type="button" class="tshell-pill" data-hud="pill" onClick={() => { if (dock.get().narrow) setDockMode('open'); scrollToBoard() }}>
      Your decision <span aria-hidden="true">↑</span>
    </button>
  )
}

/** Table.tsx (not ours) draws the zoom buttons and Fit: tag them as the board-corner cluster so the layout audit (and the stylesheet) can find them. */
function useCornerMarks(): void {
  useEffect(() => {
    document.querySelectorAll('.tshell .table-ctl, .tshell .table-cam').forEach((el) => el.setAttribute('data-hud', 'zoom'))
  }, [])
}

export function TableShell() {
  // the table has a dock from its very first render on, so the camera's first measure already leaves its area free
  useState(() => dock.set(typeof window === 'undefined' ? { active: true } : { active: true, narrow: window.innerWidth <= NARROW_MAX, winH: window.innerHeight }))
  const s = useStore(session, (x) => x.state)
  const narrow = useStore(dock, (x) => x.narrow)
  const padR = useStore(dock, (x) => dockPads(x).r)
  const padB = useStore(dock, (x) => dockPads(x).b)
  const chatOpen = useStore(hud, (x) => x.chatOpen)
  const key = useHumanDecisionKey()
  const onBoard = useStageVisible()
  useTopbarHeight()
  usePhoneCamera(narrow)
  usePhoneFloor(narrow)
  useCornerMarks()
  useEffect(() => installPopoverRule(), []) // one popover at a time (chat vs a raised mat), the sheet folds under a popover on narrow screens
  useEffect(() => { window.scrollTo(0, 0) }, []) // a new game or a loaded fixture starts at the top
  // the table now has a dock: until this runs the camera uses the whole viewport (Table.tsx measures it minus dockPads())
  useLayoutEffect(() => {
    dock.set({ active: true, narrow: window.innerWidth <= NARROW_MAX, winH: window.innerHeight })
    return () => dock.set({ active: false })
  }, [])
  if (!s) return null
  // the space the dock and the strip take, as variables for every HUD cluster (the chat popover anchors to them: table_hud.css)
  const hudVars = { '--hud-pad-r': `${padR}px`, '--hud-pad-b': `${padB}px` } as never
  return (
    <div class={`shell tshell ${narrow ? 'narrow' : 'wide'}${chatOpen ? ' chat-open' : ''}`} style={hudVars}>
      <a class="skip-link" href="#decision" onClick={(e) => {
        e.preventDefault()
        if (dock.get().narrow && dock.get().mode === 'min') setDockMode('open') // narrow: the decision lives in the sheet (wide: it is at the front)
        if (dock.get().narrow && dock.get().sheet === 'peek') dock.set({ sheet: 'half' })
        setTimeout(() => document.getElementById('decision')?.focus(), 30)
      }}>Skip to the decision</a>
      <Header compact />
      <main class="tshell-stage tshell-table" id="board" aria-label="The board">
        <Table />
        <Dock />
        <FrontDecision />
        <TradeSheet />
        <LiftedCard />
        <UndoToast />{/* "what you just did - Undo (Z)" for 6 s, and the few confirmations (flow_friction.md): in the ticker's slot, just under it */}
      </main>
      <div class="tshell-tray desk"><Tray /></div>
      <MiniBar onBoard={onBoard} narrow={narrow} />
      <MatDock narrow={narrow} />
      <DecisionPill pending={!!key} onBoard={onBoard} />
      {/* the chat popover mounts here (owned by the chat task): it reads hud.chatOpen, sits on [data-hud="chat"] and anchors to --hud-pad-r / --hud-pad-b */}
      <ChatPopover />
      <Toasts quiet />
      <Cinema />{/* the replay of the last move's beats (events, revenue, rolls): its bar sits on [data-hud="cinema"], the board draws its snapshots (kit.tsx useGameView) */}
      <Modals />
      <Shield />
    </div>
  )
}
