// The small viewer-local state of the table's HUD (what is open over the board): the chat popover. Remembered across reloads (a preference, never game data).
// The chat popover itself (components/table/Chat*.tsx) reads `hud.chatOpen`; the Chat button in the bottom strip (MiniBar.tsx) and the key "C" write it. See NOTES/ux_layout.md.
import { createStore } from '../../lib/store.js'

export interface HudState {
  /** the messenger popover is open (bottom-right of the board, left of the dock) */
  chatOpen: boolean
}

const KEY = 'jc2e.chat.open.v1'
function load(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(KEY) === '1'
  } catch {
    return false
  }
}
export const hud = createStore<HudState>({ chatOpen: load() })

export function setChatOpen(open: boolean): void {
  if (hud.get().chatOpen === open) return
  hud.set({ chatOpen: open })
  try {
    localStorage.setItem(KEY, open ? '1' : '0')
  } catch {
    /* not remembered */
  }
}
export const toggleChat = (): void => setChatOpen(!hud.get().chatOpen)
export const openChat = (): void => setChatOpen(true)
export const closeChat = (): void => setChatOpen(false)

/** The element a keyboard event came from takes the key for itself (a line being typed, a button, a link, a dialog)? Used by the "C" shortcut. */
const OWN_KEY = 'input, textarea, select, [contenteditable="true"], [role="textbox"], [role="dialog"], [role="alertdialog"]'
export function shortcutApplies(e: { key: string; repeat?: boolean; defaultPrevented?: boolean; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean; target?: unknown }, key: string): boolean {
  if (e.repeat || e.defaultPrevented || e.key.toLowerCase() !== key) return false
  if (e.ctrlKey || e.metaKey || e.altKey) return false
  const t = e.target as { closest?: (q: string) => unknown; isContentEditable?: boolean } | null | undefined
  return !(t && (t.isContentEditable || t.closest?.(OWN_KEY)))
}
