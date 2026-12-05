// Player-only stand-in for components/table/chat_state.ts: the chat popover never opens and nobody has said anything.
import { createStore } from '../../lib/store.js'

export const SAY_MS = 6000
export interface Said { seat: number; text: string; at: number }
export interface ChatPop { open: boolean; min: boolean; tab: string; said: Record<number, Said> }
export const chatPop = createStore<ChatPop>({ open: false, min: false, tab: 'talk', said: {} })
export function closeChat(): void {
  /* never open */
}
