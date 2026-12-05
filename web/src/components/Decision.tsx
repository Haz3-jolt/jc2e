// The decision panel: shows whose turn it is and what they must decide. Custom views (views/*) expose the options they
// can present nicely; everything else falls through to the generic option groups, so no legal action is ever unreachable.
import { Fragment } from 'preact'
import { useEffect, useRef } from 'preact/hooks'
import { isOver } from '../../../engine/src/engine.js'
import { act, needsHandover, session, undo, undoLabel } from '../session.js'
import { useStore } from '../lib/store.js'
import { humanize, playerColor, playerName } from '../lib/format.js'
import { familyOfPlayer } from '../lib/families.js'
import { Icon } from './Art.js'
import { TradeBadge } from './Negotiation.js'
import { ui } from '../ui.js'
import { autoPrefs, loneOption, useAutoAdvance } from '../lib/autoadvance.js'
import '../styles/undo_toast.css'
import { CrownEarn } from './CrownEarn.js'
import { OptionGroups } from '../views/generic.js'
import { VIEWS } from '../views/registry.js'
import { windowInfo } from '../views/crown_util.js'
import type { GameState, Pending } from '../../../engine/src/types.js'
import '../views/index.js'

export function PlayerChip(props: { id: number | null; small?: boolean }) {
  const st = useStore(session, (s) => s.state)
  if (props.id === null) return <span class="chip">System</span>
  return (
    <span class={`chip player-chip ${props.small ? 'small' : ''}`} style={{ '--pc': playerColor(st, props.id) }} title={`${playerName(st, props.id)}: ${familyOfPlayer(st, props.id).name}${st?.players[props.id]?.isCrown ? '' : ' family'}`}>
      <i class="dot" />
      {playerName(st, props.id)}
      {st?.players[props.id]?.isCrown ? <Icon name="crown" size={14} /> : null}
    </span>
  )
}

/** A Crown favor window is named by what is happening, not by its internal id ("hiring_start"). */
function favorHeading(pending: Pending): string {
  const d = pending.data as { window?: string; actors?: number[] }
  return `Favors with the Crown: ${windowInfo(d.window ?? '').title}${(d.actors?.length ?? 0) > 1 ? ' (either player may act)' : ''}`
}

/** Prompts the engine writes once, at the moment a decision is created, can go stale while the player trades (side actions never touch the pending decision). */
function livePrompt(st: GameState, pending: Pending): string {
  if (pending.kind === 'econ_upkeep' && pending.player !== null && pending.player !== undefined) {
    const owed = (pending.data as { owed?: number }).owed
    const cash = st.players[pending.player]?.cash
    if (typeof owed === 'number' && typeof cash === 'number') return `Player ${pending.player}: you owe £${owed} upkeep and have £${cash}.${cash < owed ? ' Choose which family members on prizes to keep.' : ' Confirm your upkeep.'}`
  }
  return pending.prompt
}

export function Decision() {
  const s = useStore(session, (x) => x)
  const st = s.state
  const box = useRef<HTMLElement>(null)
  const pid = st?.pending?.id
  // Keyboard / screen-reader users: when the decision changes and the focused control has just been replaced (focus fell back to <body>),
  // park focus on the decision panel so the next Tab starts inside it and its heading is announced.
  useEffect(() => {
    const a = document.activeElement
    if (box.current && (!a || a === document.body || !a.isConnected)) box.current.focus({ preventScroll: true })
  }, [pid])
  // a decision with exactly one legal option has nothing to decide: after a short visible beat the table takes it (lib/autoadvance.ts); Undo steps over it
  useAutoAdvance()
  const autoOn = useStore(autoPrefs, (x) => x.on)
  if (!st) return null
  if (isOver(st)) return null // <GameOver/> is shown by the shell

  const pending = st.pending
  if (!pending) return <section class="panel decision"><h2>Waiting…</h2></section>
  const who = pending.player
  // Hot-seat: until the next person claims the device nothing of their decision is rendered at all (the shield only covers it visually).
  if (needsHandover(s)) return <section class="panel decision human" data-kind="handover" id="decision" ref={box} tabIndex={-1} aria-labelledby="decision-title"><header class="decision-head"><PlayerChip id={who} /><h2 id="decision-title">Waiting for {playerName(st, who)} to take the device</h2></header></section>
  const kind = s.seatKinds[who ?? -1]
  const isBot = kind === 'bot' || kind === 'agent'
  const view = VIEWS[pending.kind]
  let node: preact.ComponentChildren = null
  let handled = new Set<number>()
  if (!isBot && view) {
    try {
      const r = view({ state: st, pending, options: s.options, act, viewer: s.viewer })
      node = r.node
      handled = new Set(r.handled)
    } catch (e) {
      node = <div class="error">View error for {pending.kind}: {(e as Error).message}</div>
    }
  }
  const rest = s.options.flatMap((_, i) => (handled.has(i) ? [] : [i]))
  return (
    <section class={`panel decision ${isBot ? 'bot' : 'human'}${autoOn && loneOption(s) ? ' auto-step' : ''}`} data-kind={pending.kind} id="decision" ref={box} tabIndex={-1} aria-labelledby="decision-title">
      <header class="decision-head">
        <PlayerChip id={who} />
        <h2 id="decision-title">{pending.kind === 'crown_favor' ? favorHeading(pending) : dropSeatPrefix(humanize(livePrompt(st, pending)).replace(/\btheir own Player \d+['’]s\b/gi, 'their own').replace(/\bPlayer (\d+)\b/gi, (_, n) => playerName(st, Number(n))), playerName(st, who))}</h2>
      </header>
      {isBot ? (
        <div class="muted">{s.botsPaused ? `${playerName(st, who)} is waiting: the bots and agents are paused (press Resume).` : `${playerName(st, who)} is thinking…`}</div>
      ) : (
        <>
          {/* keyed by the pending decision: local selections (picked cards, sliders) never carry over to the next player's decision */}
          {st.crown ? <CrownEarn state={st} kind={pending.kind} player={who} /> : null}
          <Fragment key={pending.id}>{node}</Fragment>
          <OptionGroups state={st} options={s.options} indexes={rest} act={act} title={view && handled.size ? 'Other choices' : undefined} />
        </>
      )}
      {s.error ? <div class="error">{s.error}</div> : null}
      <footer class="decision-foot">
        <button class="btn ghost" onClick={undo} disabled={s.actions.length === 0}>
          {undoLabel(s)}
        </button>
        <span class="grow" />
        {/* phones only (CSS): the Trade tab sits under the map, a long way down */}
        <button class="btn ghost jump-side" onClick={() => { ui.set({ tab: 'trade' }); document.querySelector('.side-slot')?.scrollIntoView({ block: 'start' }) }}>Trade<TradeBadge /></button>
        {typeof location !== 'undefined' && /[?&](debug|fixture|gallery)/.test(location.search) ? <span class="muted small">{pending.kind}</span> : null}
      </footer>
    </section>
  )
}

/** The chip beside the title already names who decides: "Walsh: choose your family action" reads "Choose your family action" (round 13). */
export function dropSeatPrefix(title: string, name: string): string {
  if (!name || !title.startsWith(`${name}: `)) return title
  const rest = title.slice(name.length + 2)
  return rest.charAt(0).toUpperCase() + rest.slice(1)
}
