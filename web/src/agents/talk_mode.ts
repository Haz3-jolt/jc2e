// The user setting "Table talk": Quiet / Normal / Lively. It only chooses WHICH negotiation windows are polled (a cost control); what an agent says in a
// window is always its own choice. Persisted per browser. The menu component is components/TableTalkSetting.tsx; windows.ts reads `tableTalkMode()`.
import { createStore } from '../lib/store.js'
import { TABLE_TALK_MODES } from './types.js'
import type { TableTalkMode } from './types.js'

const KEY = 'jc2e.tableTalk'
export const DEFAULT_TALK_MODE: TableTalkMode = 'normal'

export const isTalkMode = (v: unknown): v is TableTalkMode => typeof v === 'string' && (TABLE_TALK_MODES as readonly string[]).includes(v)

function load(): TableTalkMode {
  try {
    const v = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null
    if (isTalkMode(v)) return v
  } catch { /* private mode / no storage */ }
  return DEFAULT_TALK_MODE
}

/** `agents`: whether the running game has LLM seats at all (the runner sets it; the menu hides the setting when false). Default true so a missing runner never hides it. */
export const talkSetting = createStore<{ mode: TableTalkMode; agents: boolean }>({ mode: load(), agents: true })

export const tableTalkMode = (): TableTalkMode => talkSetting.get().mode
export function setTableTalkMode(m: TableTalkMode): void {
  if (!isTalkMode(m)) return
  talkSetting.set({ mode: m })
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(KEY, m)
  } catch { /* ignore */ }
}
export const setAgentsPresent = (agents: boolean): void => talkSetting.set({ agents })

/** One line per mode for the menu and tests: what it polls and roughly what it costs. */
export const TALK_MODE_INFO: Record<TableTalkMode, { label: string; blurb: string }> = {
  quiet: { label: 'Quiet', blurb: 'AI players talk only when spoken to and at the start of a phase. Cheapest.' },
  normal: { label: 'Normal', blurb: 'Also when a decision or a move concerns them. A balance of cost and chatter.' },
  lively: { label: 'Lively', blurb: 'AI players are asked before every negotiable decision. Most chatter, highest cost.' },
}
