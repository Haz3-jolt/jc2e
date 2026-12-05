// Transient "what just happened" notices, summarised from session.lastLog after each action, plus a collapsible history.
import { useEffect, useState } from 'preact/hooks'
import { summarizeLog, type ToastItem } from '../lib/logfmt.js'
import { createStore, useStore } from '../lib/store.js'
import { session } from '../session.js'
import '../styles/log.css'
import { Dice, LogMark } from './Marks.js'
import { LogText } from './LogPanel.js'

interface Entry extends ToastItem { id: number; left: number; turn: number }
export const toastStore = createStore<{ items: Entry[]; history: Entry[] }>({ items: [], history: [] })
const LIFE = 5500
const MAX_VISIBLE = 3
const MAX_HISTORY = 40
let seq = 0

/** Push the notices for one action's log. Exported for tests. */
export function pushToasts(items: ToastItem[], turn: number): void {
  if (!items.length) return
  const made: Entry[] = items.map((t) => ({ ...t, id: ++seq, left: LIFE, turn }))
  const { items: cur, history } = toastStore.get()
  toastStore.set({ items: [...cur, ...made].slice(-MAX_VISIBLE), history: [...history, ...made].slice(-MAX_HISTORY) })
}

/** `quiet` (the table screen): the notices are still collected (the history) but nothing floats over the board; the ticker and the Log tab say what happened. */
export function Toasts(props: { quiet?: boolean } = {}) {
  const items = useStore(toastStore, (x) => x.items)
  const history = useStore(toastStore, (x) => x.history)
  const [paused, setPaused] = useState(false)
  const [showHistory, setShowHistory] = useState(false)

  // derive notices from each new action
  useEffect(() => {
    let lastRev = session.get().rev
    return session.subscribe(() => {
      const s = session.get()
      if (s.rev === lastRev) return
      const fresh = s.rev === lastRev + 1
      lastRev = s.rev
      if (!fresh || !s.state || !s.lastLog.length) return
      const actor = s.actors[s.actors.length - 1]
      const bot = actor !== null && actor !== undefined && s.seatKinds[actor] !== 'human'
      pushToasts(summarizeLog(s.state, s.lastLog, { botActor: bot ? 'bot' : undefined }), s.state.turn)
    })
  }, [])

  // age the visible toasts (paused while hovered or focused)
  useEffect(() => {
    if (paused || !items.length) return
    const t = setInterval(() => {
      const cur = toastStore.get().items
      const next = cur.map((x) => ({ ...x, left: x.left - 250 })).filter((x) => x.left > 0)
      toastStore.set({ items: next })
    }, 250)
    return () => clearInterval(t)
  }, [paused, items.length])

  if (props.quiet) return null
  const s = session.get().state
  const dismiss = (id: number) => toastStore.set({ items: toastStore.get().items.filter((x) => x.id !== id) })
  return (
    <div class="toasts" aria-live="polite" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)} onFocusIn={() => setPaused(true)} onFocusOut={() => setPaused(false)}>
      {showHistory ? (
        <div class="toast-history panel" role="region" aria-label="Recent events">
          <div class="toast-hhead"><b>Recent events</b><button type="button" class="btn ghost" onClick={() => setShowHistory(false)} aria-label="Close history">Close</button></div>
          {history.length ? [...history].reverse().map((t) => (
            <div key={t.id} class={`toast-h tone-${t.tone}`}><LogMark kind={t.kind} size={11} /><span class="muted small">T{t.turn}</span><span><LogText state={s} text={t.text} /></span>{t.dice ? <Dice rolls={t.dice.rolls} size={16} /> : null}</div>
          )) : <p class="muted small">Nothing yet.</p>}
        </div>
      ) : null}
      {items.map((t) => (
        <div key={t.id} class={`toast tone-${t.tone}`}>
          <LogMark kind={t.kind} size={16} />
          <div class="toast-tx">
            <LogText state={s} text={t.text} />
            {t.dice ? <div class="toast-dice"><Dice rolls={t.dice.rolls} size={22} /></div> : null}
          </div>
          <button type="button" class="toast-x" onClick={() => dismiss(t.id)} aria-label="Dismiss this notice">×</button>
        </div>
      ))}
      {history.length ? (
        <button type="button" class="btn toast-hist-btn" aria-expanded={showHistory} aria-label="Recent events" onClick={() => setShowHistory(!showHistory)} title="Recent events">
          {showHistory ? 'Hide' : 'Recent'}
        </button>
      ) : null}
    </div>
  )
}
