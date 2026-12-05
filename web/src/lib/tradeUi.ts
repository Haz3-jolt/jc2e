// Transient state of the negotiation UI (not part of the game) and the "apply a whole deal or nothing" runner.
import type { Action, PlayerId } from '../../../engine/src/types.js'
import { act, claimViewer, exportSave, humanSeats, importSave, session, type Session } from '../session.js'
import { createStore } from './store.js'
import { type Bundle, type Deal, emptyBundle, planDeal } from './trade.js'

export type Sub = 'trade' | 'promises' | 'blackmail'
export interface Draft {
  me: PlayerId | null
  other: PlayerId | null
  give: Bundle
  get: Bundle
}
/** a proposal waiting for a hot-seat human to answer */
export interface Offer {
  deal: Deal
  step: 'handover' | 'review' | 'counter' | 'done' | 'declined' | 'failed'
  message?: string
}
export interface Iou {
  id: number
  creditor: PlayerId
  debtor: PlayerId
  amount: number
}
export interface LastTrade {
  snapshot: string
  /** session.actions.length right after the trade: undo is only offered while nothing else happened */
  after: number
  text: string
}
export interface TradeUi {
  sub: Sub
  draft: Draft
  offer: Offer | null
  last: LastTrade | null
  ious: Iou[]
  /** the game these IOUs/last trade belong to */
  game: unknown
  /** a blackmail card the player asked to put into the next offer */
  note: string
  /** wide screens: the trade table is open at the front of the screen, over the dimmed board (owner, round 12) */
  sheet: boolean
}
export const freshDraft = (me: PlayerId | null): Draft => ({ me, other: null, give: emptyBundle(), get: emptyBundle() })
export const tradeUi = createStore<TradeUi>({ sub: 'trade', draft: freshDraft(null), offer: null, last: null, ious: [], game: null, note: '', sheet: false })

/** Forget everything when a different game is loaded. */
export function syncGame(sess: Session): void {
  const t = tradeUi.get()
  if (t.game !== sess.config) tradeUi.set({ game: sess.config, draft: freshDraft(null), offer: null, last: null, ious: [], note: '' })
}

export type CommitResult = { ok: true; text: string } | { ok: false; error: string }

/** Apply every step of the deal through act(), or none: the plan is validated on a copy first, and if a step still fails the game is restored. */
export function commitDeal(deal: Deal, text: string): CommitResult {
  const sess = session.get()
  if (!sess.state) return { ok: false, error: 'No game in progress.' }
  const plan = planDeal(sess.state, deal)
  if (!plan.ok) return plan
  return commitActions(plan.actions, text)
}
export function commitActions(actions: Action[], text: string): CommitResult {
  const before = session.get()
  const snapshot = exportSave()
  const viewer = before.viewer
  for (const a of actions) {
    if (!act(a)) {
      const error = session.get().error || 'The engine refused part of the deal.'
      importSave(snapshot)
      restoreViewer(viewer)
      return { ok: false, error }
    }
  }
  tradeUi.set({ last: { snapshot, after: session.get().actions.length, text } })
  return { ok: true, text }
}
function restoreViewer(viewer: PlayerId | null): void {
  if (viewer !== null && humanSeats(session.get()).includes(viewer)) claimViewer(viewer)
}
export function canUndoLast(sess: Session): boolean {
  const l = tradeUi.get().last
  return !!l && sess.actions.length === l.after
}
export function undoLast(): void {
  const l = tradeUi.get().last
  const viewer = session.get().viewer
  if (!l || session.get().actions.length !== l.after) return
  importSave(l.snapshot)
  restoreViewer(viewer)
  tradeUi.set({ last: null })
}

let iouId = 1
export function addIou(creditor: PlayerId, debtor: PlayerId, amount: number): void {
  tradeUi.set((t) => ({ ious: [...t.ious, { id: iouId++, creditor, debtor, amount }] }))
}
export function clearIou(id: number): void {
  tradeUi.set((t) => ({ ious: t.ious.filter((i) => i.id !== id) }))
}

/** Open / close the trade table at the front (wide screens). */
export const openTrade = (): void => tradeUi.set({ sheet: true })
export const closeTrade = (): void => tradeUi.set({ sheet: false })
