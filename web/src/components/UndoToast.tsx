// The undo toast (NOTES/flow_friction.md): every move you commit is ONE click and stays takeable-back for 6 s: "<what you did>   Undo (Z)". It sits in the ticker's slot
// of the HUD (under it, top-left of the board; classic screen: bottom-left). The same slot asks the few confirmations that remain (retire onto a prize, spend all your
// cash): a question with Yes / Cancel that goes away by itself. State and logic: lib/autoadvance.ts (watchSession, undoFromToast, askConfirm).
import { useEffect, useRef } from 'preact/hooks'
import { answerConfirm, dismissToast, setToastLabeler, undoFromToast, undoToast, useUndoToast, watchSession, type LabelCtx } from '../lib/autoadvance.js'
import { session } from '../session.js'
import { describeMove } from './table/spectate.js'
import { shortcutApplies } from './table/hud_state.js'
import '../styles/undo_toast.css'

/** "Hastings enlists a writer": the spectator's sentence for the move, as the board reads it. */
function sentence(c: LabelCtx): string | null {
  if (!c.before) return null
  const s = session.get()
  const m = describeMove({ id: 0, actor: c.actor, action: c.action, before: c.before, after: c.after, log: c.log, viewer: c.viewer, at: Date.now() }, { seatKinds: s.seatKinds })
  return m.headline || null
}

export function UndoToast() {
  const item = useUndoToast()
  const held = useRef(false)
  useEffect(() => {
    setToastLabeler(sentence)
    const off = watchSession()
    return () => { off(); setToastLabeler(null) }
  }, [])
  // goes away by itself (a confirmation = "no")
  const id = item?.id
  const until = item?.until
  useEffect(() => {
    if (id === undefined || until === undefined || !Number.isFinite(until)) return
    const t = setTimeout(() => {
      const cur = undoToast.get().item
      if (!cur || cur.id !== id || !Number.isFinite(cur.until) || cur.until > Date.now() + 20) return
      if (cur.kind === 'confirm') answerConfirm(false)
      else undoToast.set({ item: null })
    }, Math.max(0, until - Date.now()) + 30)
    return () => clearTimeout(t)
  }, [id, until])
  // keys: Z takes the move back, Y / N answer a question, Escape dismisses
  useEffect(() => {
    if (!item) return
    const kind = item.kind
    const onKey = (e: KeyboardEvent) => {
      if (kind === 'did' && shortcutApplies(e, 'z')) { e.preventDefault(); undoFromToast() }
      else if (kind === 'confirm' && shortcutApplies(e, 'y')) { e.preventDefault(); answerConfirm(true) }
      else if (kind === 'confirm' && shortcutApplies(e, 'n')) { e.preventDefault(); answerConfirm(false) }
      else if (e.key === 'Escape' && !e.defaultPrevented) dismissToast()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [item?.kind, item?.id])
  // round 16 (owner: "i dont want the extra white old ones"): the slip announcing your own move is not drawn any more; Z and the top bar's
  // Undo still take it back. Only the few confirmations show, in the notices' dark leather.
  if (!item || item.kind !== 'confirm') return null
  // pointer over it / focus in it: it waits (the draining bar stops); on leaving it gets a short grace period again
  const hold = () => {
    const cur = undoToast.get().item
    if (!cur || cur.kind === 'confirm' || held.current) return
    held.current = true
    undoToast.set({ item: { ...cur, until: Infinity } })
  }
  const release = () => {
    const cur = undoToast.get().item
    if (!held.current) return
    held.current = false
    if (cur && cur.kind !== 'confirm') undoToast.set({ item: { ...cur, until: Date.now() + 2800 } })
  }
  return (
    <div class={`undo-toast ut-${item.kind}${held.current ? ' held' : ''}`} data-hud="undo" role={item.kind === 'confirm' ? 'alertdialog' : 'status'} aria-live="polite" aria-label={item.kind === 'confirm' ? 'Please confirm' : 'Last move'}
      onMouseEnter={hold} onMouseLeave={release} onFocusIn={hold} onFocusOut={release}>
      <span class="ut-t">
        <span class="ut-label">{item.label}</span>
        {item.detail ? <span class="ut-detail">{item.detail}</span> : null}
      </span>
      <button type="button" class="ut-btn ut-yes" onClick={() => answerConfirm(true)}>{item.confirm}</button>
      <button type="button" class="ut-btn ut-no" onClick={() => answerConfirm(false)}>Cancel</button>
    </div>
  )
}
