// State of the mat dock: which family's mat is pulled up. Three ways in, in order of strength:
//   pinned  (you clicked a chip: the mat stays above the map until you close it / press Escape / click another chip),
//   hover   (the pointer is on a chip or on the raised mat),
//   auto    (the open decision names things on the mat: it rises by itself and lowers when the decision is over, unless you pinned it).
import type { PlayerId } from '../../../../engine/src/types.js'
import { createStore } from '../../lib/store.js'
import type { MatFace } from './mat_layout.js'

export interface MatDockState {
  hover: PlayerId | null
  pinned: PlayerId | null
  auto: PlayerId | null
  /** the decider's mat holds some of the open decision's rings but the board holds others: its chip pulses instead of the mat rising */
  call: PlayerId | null
  /** key of the decision whose auto-raise you dismissed (it stays down until the next decision) */
  dismissed: string | null
  /** which printed face each family's mat shows (the firm charter exists only with a firm) */
  face: Record<number, MatFace>
  /** a pinned mat dragged away from its home (px) */
  drag: { dx: number; dy: number }
}
export const matdock = createStore<MatDockState>({ hover: null, pinned: null, auto: null, call: null, dismissed: null, face: {}, drag: { dx: 0, dy: 0 } })

/** The family whose mat is up: pinned wins over hover wins over the decision's auto-raise. */
export const raisedOf = (m: MatDockState): PlayerId | null => m.pinned ?? m.hover ?? m.auto

export function hoverMat(id: PlayerId | null): void {
  if (matdock.get().hover !== id) matdock.set({ hover: id })
}
/** Click on a chip: pin it; clicking the pinned one again lets go. */
export function togglePin(id: PlayerId): void {
  const m = matdock.get()
  matdock.set(m.pinned === id ? { pinned: null, hover: null, drag: { dx: 0, dy: 0 } } : { pinned: id, hover: null, drag: { dx: 0, dy: 0 } })
}
export function pinMat(id: PlayerId): void {
  if (matdock.get().pinned !== id) matdock.set({ pinned: id, hover: null, drag: { dx: 0, dy: 0 } })
}
/** Close / Escape: drops the pin, the hover and (for this decision) the auto-raise. */
export function closeMat(decisionKey: string | null = null): void {
  matdock.set({ pinned: null, hover: null, drag: { dx: 0, dy: 0 }, ...(decisionKey ? { dismissed: decisionKey } : null) })
}
export const setFace = (id: PlayerId, face: MatFace): void => matdock.set((m) => ({ face: { ...m.face, [id]: face } }))
