import type { GameState, Pending } from '../../../../engine/src/types.js'
export interface GuideText { who: string /* "The Chairman (Hastings)" */; what: string; why: string; tip?: string; next?: string }
export type GuideFn = (s: GameState, p: Pending) => GuideText
export type FocusFn = (s: GameState, p: Pending) => string[]   // optional: board anchor names/prefixes (boardLayout.allAnchors()) to frame, e.g. ['tracks.debt','offices.president_bombay.treasury']
export interface GuideEntry { kinds: string[]; text: GuideFn; focus?: FocusFn }
export interface PhaseGuide { phase: string; title: string; badge?: string /* manifest key board/phase_* */; summary: string; steps: string[] /* the phase in order, plain language */ }
