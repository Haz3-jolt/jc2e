// Table flow, the "no confirmations" half (NOTES/flow_friction.md):
//  1. AUTO-ADVANCE: a decision of a person with exactly ONE legal option (a second "Enlist", "No more alliances - on to Deploy", "Finish - no (more) Deploys",
//     "Don't retire", a lone "Continue") has nothing to decide. After a short visible beat the table applies it by itself (session.actAuto), so the player never
//     clicks a button that only says "go on". Chains of such steps run a little quicker. Undo steps over them (session.ts autoSteps).
//  2. UNDO TOAST (the store + watcher; components/UndoToast.tsx draws it): every committed human action shows "<what you did> - Undo (Z)" for 6 s in the HUD
//     (the ticker's slot). Undo is session.undo(): the whole batch of the click goes back, the table rewinds to just before it. A move that should keep a
//     confirmation (retire onto a prize, spending all your cash) asks in the same toast: `askConfirm`.
import { useEffect } from 'preact/hooks'
import { isOver } from '../../../engine/src/engine.js'
import type { Action, GameState, PlayerId } from '../../../engine/src/types.js'
import { actionText } from './format.js'
import { paceUi } from '../agents/pace.js'
import { createStore, useStore } from './store.js'
import { actAuto, cinemaBusy, isAutoStep, needsHandover, session, undo, type Session } from '../session.js'

// ───────────────────────────── auto-advance ─────────────────────────────
const KEY = 'jc2e.autoadvance.v1'
function loadOn(): boolean {
  try {
    return typeof localStorage === 'undefined' || localStorage.getItem(KEY) !== '0'
  } catch {
    return true
  }
}
/** The preference "take steps with nothing to decide for me" (on by default). Viewer-local. */
export const autoPrefs = createStore<{ on: boolean }>({ on: loadOn() })
export function setAutoAdvance(on: boolean): void {
  autoPrefs.set({ on })
  try { localStorage.setItem(KEY, on ? '1' : '0') } catch { /* not remembered */ }
}

/** the visible beat before a lone option is taken, and the shorter one for the next step of a chain */
export const AUTO_BEAT_MS = 500
export const AUTO_CHAIN_MS = 280
/** decisions that stay even with one option: the Crown's favor window is where a person trades with the Crown, "passing" is their call */
const KEEP = new Set(['crown_favor'])

/** The only legal action of the person's pending decision when there is nothing to decide, else null. */
export function loneOption(s: Session): Action | null {
  const st = s.state
  const pd = st?.pending
  if (!st || !pd || isOver(st) || s.error) return null
  const who = pd.player
  if (who === null || who === undefined || s.seatKinds[who] !== 'human') return null
  if (s.options.length !== 1 || KEEP.has(pd.kind) || needsHandover(s)) return null
  return s.options[0]!
}

const blockers = new Set<() => boolean>()
/** The Wait control (paceUi.waiting) always freezes the auto steps; anything else can too: return true while they must wait. Returns the remover. */
export function addAutoAdvanceBlocker(fn: () => boolean): () => void {
  blockers.add(fn)
  return () => blockers.delete(fn)
}
const blocked = (): boolean => paceUi.get().waiting || [...blockers].some((f) => { try { return f() } catch { return false } })

let lastAutoAt = 0
/** Watch the session: while the pending decision of a person has exactly one legal option, take it after the visible beat. Returns the stop function. Works without a component (tests). */
export function startAutoAdvance(): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null
  let armedFor: number | undefined
  const clear = () => { if (timer) clearTimeout(timer); timer = null; armedFor = undefined }
  const fire = () => {
    timer = null
    const cur = session.get()
    const only = autoPrefs.get().on ? loneOption(cur) : null
    if (!only || cur.state?.pending?.id !== armedFor) { armedFor = undefined; tick(); return }
    if (cinemaBusy() || cur.botsPaused || blocked()) { timer = setTimeout(fire, 250); return } // the replay / a Wait is on: the beat starts when it ends
    lastAutoAt = Date.now()
    actAuto(only)
  }
  const tick = () => {
    const s = session.get()
    const pid = s.state?.pending?.id
    if (!autoPrefs.get().on || !loneOption(s)) { clear(); return }
    if (timer && armedFor === pid) return
    clear()
    armedFor = pid
    timer = setTimeout(fire, Date.now() - lastAutoAt < 1500 ? AUTO_CHAIN_MS : AUTO_BEAT_MS)
  }
  const off1 = session.subscribe(tick)
  const off2 = autoPrefs.subscribe(tick)
  tick()
  return () => { off1(); off2(); clear() }
}
/** Mounted by the decision panel. */
export function useAutoAdvance(): void {
  useEffect(() => startAutoAdvance(), [])
}

// ───────────────────────────── the undo toast ─────────────────────────────
export const TOAST_MS = 6000
export const UNDONE_MS = 2600
export const CONFIRM_MS = 15000

export type ToastItem =
  | { kind: 'did'; id: number; label: string; /** index of the click's first action in the history, and the history length after its last */ i0: number; n: number; action: Action; group: number; until: number }
  | { kind: 'undone'; id: number; label: string; until: number }
  | { kind: 'confirm'; id: number; label: string; detail?: string; confirm: string; onConfirm: () => void; pid: number | undefined; until: number }
export const undoToast = createStore<{ item: ToastItem | null }>({ item: null })
let seq = 0
const setItem = (item: ToastItem | null) => undoToast.set({ item })

/** A view names what its next click does ("Allocated £6 to 3 offices"); the toast uses it instead of the generic wording. Valid for the next action only. */
let note: { label: string; at: number } | null = null
export function commitNote(label: string): void {
  note = { label, at: Date.now() }
}
function takeNote(): string | null {
  const n = note
  note = null
  return n && Date.now() - n.at < 2000 ? n.label : null
}

/** Wording for an applied action; UndoToast.tsx installs the one that reads the board (spectate.ts describeMove). */
export interface LabelCtx { action: Action; before: GameState | null; after: GameState; log: Session['lastLog']; actor: PlayerId | null; viewer: PlayerId | null }
let labeler: ((c: LabelCtx) => string | null) | null = null
export function setToastLabeler(fn: ((c: LabelCtx) => string | null) | null): void {
  labeler = fn
}
function labelOf(c: LabelCtx): string {
  let l: string | null = null
  try { l = labeler ? labeler(c) : null } catch { l = null }
  return l || actionText(c.after, c.action)
}

/** Ask for a confirmation in the toast's slot (retire onto a prize, spend all cash): nothing happens unless the button is pressed; it goes away by itself. */
export function askConfirm(q: { label: string; detail?: string; confirm?: string; onConfirm: () => void }): void {
  setItem({ kind: 'confirm', id: ++seq, label: q.label, detail: q.detail, confirm: q.confirm ?? 'Yes', onConfirm: q.onConfirm, pid: session.get().state?.pending?.id, until: Date.now() + CONFIRM_MS })
}
export function answerConfirm(yes: boolean): void {
  const it = undoToast.get().item
  if (!it || it.kind !== 'confirm') return
  setItem(null)
  if (yes) it.onConfirm()
}

/** Take back the action the toast shows. True when it did. Only while that action is still in the history (a loaded / restarted game clears the toast). */
export function undoFromToast(): boolean {
  const it = undoToast.get().item
  if (!it || it.kind !== 'did') return false
  const s = session.get()
  if (s.actions[it.i0] !== it.action) { setItem(null); return false }
  undo()
  // the watcher turns the item into "Undone: ..." when the history shrinks below it; make sure of it
  if (undoToast.get().item?.kind === 'did') setItem({ kind: 'undone', id: ++seq, label: `Undone: ${it.label}`, until: Date.now() + UNDONE_MS })
  return true
}
export function dismissToast(): void {
  const it = undoToast.get().item
  if (it?.kind === 'confirm') answerConfirm(false)
  else setItem(null)
}

/** Follow the session: a new human action (not one the table took by itself) opens the toast; the history shrinking over it says "Undone". Returns the unsubscribe. */
export function watchSession(): () => void {
  let seen = session.get().actions.length
  let prev: GameState | null = session.get().state
  let cfg = session.get().config
  return session.subscribe(() => {
    const s = session.get()
    const n = s.actions.length
    const it = undoToast.get().item
    if (s.config !== cfg || (n === 0 && seen === 0 && !s.state)) { cfg = s.config; seen = n; prev = s.state; if (it) setItem(null); return }
    if (n < seen) {
      if (it?.kind === 'did' && n <= it.i0) setItem({ kind: 'undone', id: ++seq, label: `Undone: ${it.label}`, until: Date.now() + UNDONE_MS })
      else if (it?.kind === 'confirm') setItem(null)
      seen = n
      prev = s.state
      return
    }
    if (it?.kind === 'confirm' && it.pid !== s.state?.pending?.id) setItem(null) // the question is stale: the game moved on
    if (n > seen) {
      const i = n - 1
      const actor = s.actors[i] ?? null
      const mine = actor !== null && s.seatKinds[actor] === 'human' && !isAutoStep(i)
      if (mine && s.state) {
        const action = s.actions[i]!
        const group = s.groups?.[i] ?? 0
        const cur = undoToast.get().item
        if (group !== 0 && cur?.kind === 'did' && cur.group === group) {
          setItem({ ...cur, n, until: Date.now() + TOAST_MS }) // one click, several engine steps: still ONE toast; the first action stays the anchor for "is it still there"
        } else {
          const label = takeNote() ?? labelOf({ action, before: n - seen === 1 ? prev : null, after: s.state, log: s.lastLog, actor, viewer: s.viewer })
          setItem({ kind: 'did', id: ++seq, label, i0: i, n, action, group, until: Date.now() + TOAST_MS })
        }
      }
      seen = n
    }
    prev = s.state
  })
}

/** Hook for components: the current toast item (null: nothing). */
export const useUndoToast = (): ToastItem | null => useStore(undoToast, (x) => x.item)
