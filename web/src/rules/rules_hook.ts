// Cmd-click (macOS) / Ctrl-click (elsewhere) on anything of the game, or a 500 ms long-press on touch, opens the RulesPopover for what is under the pointer.
// One set of document-level CAPTURE listeners: the modified click never reaches the piece's own click handler (no card viewer, no hotspot action, no hop).
import { createStore } from '../lib/store.js'
import { session } from '../session.js'
import { probeOf } from './dom_probe.js'
import { resolveTopics } from './resolve.js'
import { hasTopic } from './topics.js'

export interface RulesPopState {
  open: boolean
  /** the topic on show, then the topics the element pointed at after it */
  ids: string[]
  /** topics visited before this one (the popover's Back) */
  trail: string[]
  /** where the pointer was (window px) */
  x: number
  y: number
  /** the thing the lookup is about, for the heading ("Debt track") when it is known */
  seq: number
}
export const rulesPop = createStore<RulesPopState>({ open: false, ids: [], trail: [], x: 0, y: 0, seq: 0 })

let lastFocus: HTMLElement | null = null
export function openRules(ids: readonly string[], at: { x: number; y: number }): void {
  const good = ids.filter(hasTopic)
  if (!good.length) return
  const a = typeof document === 'undefined' ? null : document.activeElement
  if (!rulesPop.get().open && a && 'focus' in a && a !== document.body) lastFocus = a as HTMLElement
  rulesPop.set({ open: true, ids: good, trail: [], x: at.x, y: at.y, seq: rulesPop.get().seq + 1 })
}
/** Show another topic inside the open popover (a "Related" chip); the previous one goes on the trail. */
export function gotoTopic(id: string): void {
  const s = rulesPop.get()
  if (!hasTopic(id) || s.ids[0] === id) return
  rulesPop.set({ ids: [id, ...s.ids.filter((x) => x !== id)], trail: [...s.trail, s.ids[0]!], seq: s.seq + 1 })
}
export function backTopic(): void {
  const s = rulesPop.get()
  const prev = s.trail[s.trail.length - 1]
  if (!prev) return
  rulesPop.set({ ids: [prev, ...s.ids.filter((x) => x !== prev)], trail: s.trail.slice(0, -1), seq: s.seq + 1 })
}
export function closeRules(): void {
  if (!rulesPop.get().open) return
  rulesPop.set({ open: false })
  const f = lastFocus
  lastFocus = null
  if (f && typeof document !== 'undefined' && document.contains(f)) f.focus({ preventScroll: true })
}

const IS_MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)
export const MOD_NAME = IS_MAC ? 'Cmd' : 'Ctrl'
const inPopover = (t: EventTarget | null): boolean => t instanceof Element && !!t.closest('[data-rules-pop]')
const inGame = (t: EventTarget | null): t is Element => t instanceof Element && !!t.closest('#app') && session.get().state !== null && !t.closest('input, textarea, select, [contenteditable="true"]')

/** Resolve what is under a point and open the popover for it. */
export function lookUp(target: Element, x: number, y: number): boolean {
  const ids = resolveTopics(probeOf(target, x, y), session.get().state)
  openRules(ids, { x, y })
  return rulesPop.get().open
}

const LONG_MS = 500
const MOVE_PX = 10

/** Install the listeners once; returns the uninstall function. */
export function installRulesHook(): () => void {
  let suppressUntil = 0
  let press: { id: number; x: number; y: number; timer: ReturnType<typeof setTimeout>; target: Element } | null = null
  const stop = (e: Event): void => { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation() }
  const cancelPress = (): void => { if (press) { clearTimeout(press.timer); press = null } }

  const onClick = (e: MouseEvent): void => {
    if (Date.now() < suppressUntil) { stop(e); return }
    if (!(e.metaKey || e.ctrlKey) || e.altKey || inPopover(e.target) || !inGame(e.target)) return
    stop(e)
    // a click made with the keyboard (Ctrl+Enter on a focused control) has no position: use the middle of the element
    const r = e.target.getBoundingClientRect()
    const kb = e.detail === 0 && e.clientX === 0 && e.clientY === 0
    lookUp(e.target, kb ? r.left + r.width / 2 : e.clientX, kb ? r.top + r.height / 2 : e.clientY)
  }
  // Ctrl-click on a Mac is a context-menu gesture: take it too (it never produces a click there)
  const onContext = (e: MouseEvent): void => {
    if (Date.now() < suppressUntil) { e.preventDefault(); return }
    if (IS_MAC && e.ctrlKey && !e.metaKey && !inPopover(e.target) && inGame(e.target)) { stop(e); lookUp(e.target, e.clientX, e.clientY) }
  }
  const onDown = (e: PointerEvent): void => {
    if (rulesPop.get().open && !inPopover(e.target)) closeRules()
    if (e.pointerType !== 'touch' || !inGame(e.target) || inPopover(e.target)) return
    cancelPress()
    const target = e.target
    press = {
      id: e.pointerId, x: e.clientX, y: e.clientY, target,
      timer: setTimeout(() => {
        if (!press) return
        const { x, y } = press
        press = null
        suppressUntil = Date.now() + 900 // the finger lifting after the press must not click the thing under it
        lookUp(target, x, y)
      }, LONG_MS),
    }
  }
  const onMove = (e: PointerEvent): void => { if (press && press.id === e.pointerId && Math.hypot(e.clientX - press.x, e.clientY - press.y) > MOVE_PX) cancelPress() }
  const onUp = (e: PointerEvent): void => { if (press && press.id === e.pointerId) cancelPress() }
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape' && rulesPop.get().open) { stop(e); closeRules(); return }
    // keyboard: Cmd/Ctrl+Enter on a focused control looks up its rule (a native click would run the control's own action)
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.altKey && !inPopover(e.target) && inGame(document.activeElement) && document.activeElement !== document.body) {
      const el = document.activeElement as Element
      stop(e)
      const r = el.getBoundingClientRect()
      lookUp(el, r.left + r.width / 2, r.top + r.height / 2)
    }
  }
  const opts = { capture: true } as const
  document.addEventListener('click', onClick, opts)
  document.addEventListener('contextmenu', onContext, opts)
  document.addEventListener('pointerdown', onDown, opts)
  document.addEventListener('pointermove', onMove, opts)
  document.addEventListener('pointerup', onUp, opts)
  document.addEventListener('pointercancel', onUp, opts)
  document.addEventListener('keydown', onKey, opts)
  return () => {
    document.removeEventListener('click', onClick, opts); document.removeEventListener('contextmenu', onContext, opts)
    document.removeEventListener('pointerdown', onDown, opts); document.removeEventListener('pointermove', onMove, opts)
    document.removeEventListener('pointerup', onUp, opts); document.removeEventListener('pointercancel', onUp, opts)
    document.removeEventListener('keydown', onKey, opts)
    cancelPress()
  }
}
