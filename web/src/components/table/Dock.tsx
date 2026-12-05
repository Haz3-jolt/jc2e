// The log drawer. Wide screens: a right-hand panel with the Guide and the Log / Trade / Crown tabs, hidden behind a slim "Log" handle until you open it;
// it never shows a decision (decisions come to the front: LiftedCard.tsx for printed cards, FrontDecision.tsx for the rest; owner, round 7).
// Narrow screens: still the bottom sheet with a drag handle (peek / half / full) carrying the Guide, the Decision and the tabs.
// Everything stays mounted while the drawer is collapsed, it is only hidden and made inert.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { isOver } from '../../../../engine/src/engine.js'
import { explainAgentMove } from '../../agents/driver_session.js'
import { guideFor } from '../../lib/guide/index.js'
import { useStore } from '../../lib/store.js'
import { needsHandover, session } from '../../session.js'
import { ui, type RightTab } from '../../ui.js'
import { CrownPanel } from '../CrownPanel.js'
import { Decision } from '../Decision.js'
import { GameOver } from '../GameOver.js'
import { Guide, firstSentence } from '../Guide.js'
import { LogPanel } from '../LogPanel.js'
import { Negotiation, TradeBadge } from '../Negotiation.js'
import { ChatKeeper } from './ChatPanel.js'
import { familyOfPlayer } from '../../lib/families.js'
import { FamilyPiece } from '../TablePieces.js'
import { dock, foldPlan, nearestSheet, setDockMode, setSheet, sheetHeight, type SheetSize } from './dock_state.js'
import { openChat } from './hud_state.js'
import { MiniPurse } from './MiniBar.js'
import { spectate } from './SpectateDock.js'
import { decisionUsesBoard, scrollToBoard, scrollToTray, useHumanDecisionKey, useStageVisible } from './shell_hooks.js'
import { openTrade } from '../../lib/tradeUi.js'
import '../../styles/table_dock.css'

const TABS: { id: RightTab; label: string }[] = [
  { id: 'log', label: 'Log' },
  { id: 'trade', label: 'Trade' },
  { id: 'crown', label: 'Crown' },
]
type View = 'decision' | 'panels'

/** The Guide, with the spectate feed's description of the last bot / Crown move behind its "Explain this" button (QA: the Guide supported it but nothing passed it). */
function GuideWithMove() {
  const last = useStore(spectate, (x) => x.last)
  return <Guide compact lastMove={last && !last.local && !last.silent ? explainAgentMove(last) : null} />
}

/** What the bottom sheet's headline says while it is folded down: who acts and the first sentence of the step. */
function PeekLine() {
  const sess = useStore(session, (x) => x)
  const st = sess.state
  const pid = st?.pending?.id ?? -1
  const g = useMemo(() => (st && !isOver(st) ? guideFor(st, sess.seatKinds) : null), [st, pid, sess.seatKinds])
  if (!st) return null
  if (isOver(st)) return <span class="pk-text"><b class="pk-kick">Game over</b></span>
  if (needsHandover(sess)) return <span class="pk-text"><b class="pk-kick">Hot seat</b><span class="pk-what">Pass the device on.</span></span>
  if (!g || !g.text) return <span class="pk-text"><span class="pk-what muted">Waiting for the next decision.</span></span>
  const mine = g.player !== null && sess.seatKinds[g.player] === 'human'
  const fam = g.player !== null ? familyOfPlayer(st, g.player) : null
  return (
    <>
      {fam ? <span class="pk-piece" aria-hidden="true"><FamilyPiece family={fam.id} size={30} design={g.player ?? 0} /></span> : null}
      <span class="pk-text">
        <b class={`pk-kick ${mine ? 'mine' : ''}`}>{mine ? 'Your decision' : g.bot ? 'Now, a bot' : g.crown ? 'Now, the Crown' : 'Now'}</b>
        <span class="pk-what">{g.text.who}. {firstSentence(g.text.what)}</span>
      </span>
    </>
  )
}

/** The sheet's grip: drag up / down, or tap to fold / unfold. */
function Grip(props: { children?: preact.ComponentChildren }) {
  const d = useStore(dock, (x) => x)
  const drag = useRef({ y0: 0, h0: 0, moved: false, id: -1 })
  const cur = d.dragH ?? sheetHeight(d.sheet, d.winH)
  const onDown = (e: PointerEvent) => {
    drag.current = { y0: e.clientY, h0: sheetHeight(dock.get().sheet, dock.get().winH), moved: false, id: e.pointerId }
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  }
  const onMove = (e: PointerEvent) => {
    if (drag.current.id !== e.pointerId) return
    const dy = drag.current.y0 - e.clientY
    if (!drag.current.moved && Math.abs(dy) < 6) return
    drag.current.moved = true
    const w = dock.get().winH
    dock.set({ dragH: Math.max(sheetHeight('peek', w) - 8, Math.min(sheetHeight('full', w), drag.current.h0 + dy)) })
  }
  const onUp = (e: PointerEvent) => {
    if (drag.current.id !== e.pointerId) return
    drag.current.id = -1
    const { winH, dragH, sheet } = dock.get()
    if (drag.current.moved && dragH !== null) {
      const dy = drag.current.y0 - e.clientY
      let target = nearestSheet(dragH, winH)
      if (target === sheet && Math.abs(dy) > 24) target = dy > 0 ? (sheet === 'peek' ? 'half' : 'full') : (sheet === 'full' ? 'half' : 'peek') // a short flick still moves one step
      setSheet(target)
    }
  }
  // a tap, Enter or Space folds / unfolds (a drag already moved it: its trailing click is ignored)
  const onClick = () => {
    if (drag.current.moved) { drag.current.moved = false; return }
    const sheet = dock.get().sheet
    setSheet(sheet === 'peek' ? 'half' : 'peek')
  }
  const onKey = (e: KeyboardEvent) => {
    const order: SheetSize[] = ['peek', 'half', 'full']
    const i = order.indexOf(dock.get().sheet)
    if (e.key === 'ArrowUp') { e.preventDefault(); setSheet(order[Math.min(2, i + 1)]!) }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setSheet(order[Math.max(0, i - 1)]!) }
  }
  return (
    <button type="button" class="sheet-grip" aria-expanded={d.sheet !== 'peek'} aria-controls="dock-panel" aria-label={d.sheet === 'peek' ? 'Open the decision panel' : 'Fold the decision panel down'}
      onClick={onClick} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => { drag.current.id = -1; dock.set({ dragH: null }) }} onKeyDown={onKey} data-h={cur}>
      <span class="grip-bar" aria-hidden="true" />
      {props.children}
    </button>
  )
}

export function Dock() {
  const sess = useStore(session, (x) => x)
  const s = sess.state
  const d = useStore(dock, (x) => x)
  const rawTab = useStore(ui, (x) => x.tab)
  const tab: RightTab = rawTab === 'chat' || (rawTab === 'trade' && !d.narrow) ? 'log' : rawTab // the chat is the messenger popover (hud_state.ts); on wide screens trade is the table at the front (TradeSheet.tsx)
  const key = useHumanDecisionKey()
  const [view, setView] = useState<View>('decision')
  const scroller = useRef<HTMLDivElement>(null)
  const over = !!s && isOver(s)
  const onBoard = useStageVisible()
  // a sheet would cover the Tray you scroll down to read: it folds down first
  const toTray = () => { if (dock.get().narrow) setSheet('peek'); scrollToTray() }

  // narrow: a new decision shows from its top, in the decision view
  useEffect(() => {
    if (!dock.get().narrow) { setView('panels'); return }
    const plan = foldPlan(dock.get(), !!key, over)
    if (plan) dock.set(plan)
    if (!key) {
      if (!over) setView('panels') // while the bots play, the Log is what to watch
      return
    }
    setView('decision')
    if (scroller.current && scroller.current.scrollTop > 0) scroller.current.scrollTop = 0
    // narrow: a decision that is answered on the panel (no board hotspots) must not wait behind a folded sheet
    if (dock.get().narrow && dock.get().sheet === 'peek' && !decisionUsesBoard()) setSheet('half')
  }, [key])
  // somebody asked for a tab (the Crown cubes in the bar, a trade offer): show the panels, and the panel itself if it was collapsed
  const first = useRef(true)
  useEffect(() => {
    if (rawTab === 'chat') { ui.set({ tab: 'log' }); openChat(); return } // somebody asked for the old Chat tab
    if (rawTab === 'trade' && !dock.get().narrow) { openTrade(); ui.set({ tab: 'log' }); first.current = true; return } // wide: the trade table comes to the front (owner, round 12)
    if (first.current) { first.current = false; return }
    setView('panels')
    if (dock.get().mode === 'min') dock.set({ mode: 'open', autoFolded: false })
    if (dock.get().narrow && dock.get().sheet === 'peek') setSheet('half')
  }, [rawTab])
  // the end of the game: the result belongs in front (wide screens: FrontDecision shows it)
  useEffect(() => {
    if (!over || !dock.get().narrow) return
    setView('decision')
    dock.set({ mode: 'open', autoFolded: false })
    if (dock.get().narrow) setSheet('full')
  }, [over])

  if (!s) return null
  const crown = !!s.crown
  const narrow = d.narrow
  const folded = narrow ? d.sheet === 'peek' : d.mode === 'min'
  const mine = !!key
  const shown: View = narrow ? view : 'panels'
  const style = narrow ? { height: `${d.dragH ?? sheetHeight(d.sheet, d.winH)}px` } : undefined
  const inert = (folded ? { inert: true, 'aria-hidden': 'true' } : {}) as preact.JSX.HTMLAttributes<HTMLDivElement>
  // the panel's tabs (wide screens: they are its title, beside Hide; owner round 8, no title repeated in a tab)
  const tabNav = (
    <nav class="tabs" role="tablist" aria-label="Log, trade and Crown panels">
      {TABS.filter((t) => t.id !== 'crown' || crown).map((t) => (
        <button key={t.id} role="tab" aria-selected={tab === t.id} class={tab === t.id ? 'on' : ''} onClick={() => (t.id === 'trade' && !narrow ? openTrade() : ui.set({ tab: t.id }))}>{t.label}{t.id === 'trade' ? <TradeBadge /> : null}</button>
      ))}
    </nav>
  )
  return (
    <>
      {!narrow && d.mode === 'min' ? (
        <button type="button" data-hud="dock-handle" class="dock-handle" aria-expanded={false} aria-controls="dock-panel" onClick={() => setDockMode('open', mine)} title="Show the log, trades and the guide">
          <span class="dh-chev" aria-hidden="true">‹</span>
          <span class="dh-label">Log</span>
          <TradeBadge />
        </button>
      ) : null}
      <ChatKeeper />
      <aside id="dock-panel" data-hud="dock" class={`dock desk ${narrow ? `sheet size-${d.sheet} ${d.dragH !== null ? 'dragging' : ''}` : `panel ${d.mode}`}`} style={style} aria-label={narrow ? 'Decision, guide, log and trade' : 'Log, trade and guide'}>
        {narrow ? (
          <div class="sheet-head">
            <Grip>
              <span class="sheet-peek">
                <PeekLine />
                <MiniPurse />
              </span>
            </Grip>
            <button type="button" class="peek-nav" onClick={onBoard ? toTray : scrollToBoard} aria-label={onBoard ? 'Parliament, below the board' : 'Back to the board'} title={onBoard ? 'Parliament, below the board' : 'Back to the board'}>
              <span aria-hidden="true">{onBoard ? '↓' : '↑'}</span>
            </button>
          </div>
        ) : null}
        <div class="dock-body" {...inert}>
        <div class="dock-bar" role="group" aria-label="Panel">
          {narrow ? <>
            <button type="button" class={`dk-tab ${view === 'decision' ? 'on' : ''}`} aria-pressed={view === 'decision'} onClick={() => setView('decision')}>{over ? 'Result' : 'Decision'}</button>
            <button type="button" class={`dk-tab ${view === 'panels' ? 'on' : ''}`} aria-pressed={view === 'panels'} onClick={() => setView('panels')}>Log and trade{crown ? ', Crown' : ''}<TradeBadge /></button>
          </> : tabNav}
          <span class="grow" />
          <button type="button" class="dk-act" onClick={toTray} title="Parliament and the policy dial, below the board (family mats: the chips along the edge)">Parliament <span aria-hidden="true">↓</span></button>
          {!narrow ? <button type="button" class="dk-close" onClick={() => setDockMode('min')} aria-label="Hide the log" title="Hide the log">Hide</button> : null}
        </div>
        <div class="dock-scroll" ref={scroller}>
          {narrow ? (
            <div class="decision-slot" hidden={shown !== 'decision'}>
              <GuideWithMove />
              {over ? <GameOver /> : <Decision />}
            </div>
          ) : null}
          <div class="side-slot" hidden={shown !== 'panels'}>
            {narrow ? null : <GuideWithMove />}
            {narrow ? tabNav : null}
            <div role="tabpanel" aria-label={TABS.find((t) => t.id === tab)?.label}>{tab === 'log' ? <LogPanel /> : tab === 'trade' ? <Negotiation /> : <CrownPanel />}</div>
          </div>
        </div>
        </div>
      </aside>
    </>
  )
}
