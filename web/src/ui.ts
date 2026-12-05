// Transient UI state (not part of the game): board click targets, selected tab, modals, hover.
import { useEffect } from 'preact/hooks'
import { createStore } from './lib/store.js'

/** Things on the board the current decision lets the player click. Values are indexes into session.options. */
export interface BoardTargets {
  orders?: Record<string, number>
  regions?: Record<string, number>
  zones?: Record<string, number>
  offices?: Record<string, number>
  /** Table (board_layout anchors): anchor name (e.g. 'tracks.debt.3', see boardLayout.allAnchors()) -> option index. Rendered by the table's hotspot layer. */
  anchors?: Record<string, number>
  /** Table: short text shown next to each anchor hotspot (e.g. 'Debt £4'), keyed by anchor name. */
  anchorLabels?: Record<string, string>
  /** Table: anchor names (or name prefixes) the camera should frame while this decision is open. */
  focus?: string[]
  /** Table: anchor name -> local click handler (views/table_targets.ts). Return true when the click was handled locally (e.g. "add a coin to the plan"); false/absent falls back to acting on the anchor's option index. */
  anchorActions?: Record<string, () => boolean>
  /** short instruction shown over the board while targets are active */
  hint?: string
}
export type RightTab = 'log' | 'trade' | 'chat' | 'cards' | 'crown'
export interface Modal {
  kind: 'menu' | 'settings' | 'rules' | 'card' | 'region' | 'player' | 'help' | 'about'
  id?: string | number
}
export const ui = createStore<{ boardTargets: BoardTargets; tab: RightTab; modal: Modal | null; hoverRegion: string | null; focusPlayer: number | null }>({
  boardTargets: {}, tab: 'log', modal: null, hoverRegion: null, focusPlayer: null,
})

/** A decision view calls this to make parts of the board clickable while it is mounted. */
export function useBoardTargets(t: BoardTargets | null): void {
  const key = JSON.stringify(t ?? {})
  useEffect(() => {
    ui.set({ boardTargets: t ?? {} })
    return () => ui.set({ boardTargets: {} })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
}
export const openModal = (m: Modal): void => ui.set({ modal: m })
export const closeModal = (): void => ui.set({ modal: null })
