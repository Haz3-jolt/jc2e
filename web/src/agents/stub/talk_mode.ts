// Player-only stand-in for agents/talk_mode.ts: no AI players, so no table talk (the Settings sheet hides the row when `agents` is false).
import { createStore } from '../../lib/store.js'

type TableTalkMode = 'quiet' | 'normal' | 'lively'
export const DEFAULT_TALK_MODE: TableTalkMode = 'normal'
export const isTalkMode = (v: unknown): v is TableTalkMode => v === 'quiet' || v === 'normal' || v === 'lively'
export const talkSetting = createStore<{ mode: TableTalkMode; agents: boolean }>({ mode: 'normal', agents: false })
export const tableTalkMode = (): TableTalkMode => 'normal'
export function setTableTalkMode(_m: TableTalkMode): void {}
export const setAgentsPresent = (_agents: boolean): void => {}
export const TALK_MODE_INFO: Record<TableTalkMode, { label: string; blurb: string }> = {
  quiet: { label: 'Quiet', blurb: '' },
  normal: { label: 'Normal', blurb: '' },
  lively: { label: 'Lively', blurb: '' },
}
