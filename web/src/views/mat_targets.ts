// Decisions answered ON THE PLAYER MAT: pure builders from (state, options, the view's local selection) to the `mat.<slot>` anchors of the deciding
// player's mat (components/table/mat_layout.ts). A mat anchor either ACTS (its option index, like a board hotspot) or is LOCAL (an onPick that only
// changes the view's own selection). Nothing here builds an action. The MatDock raises the mat by itself while such anchors are open.
import type { Action, FamilyAction, GameState } from '../../../engine/src/types.js'
import { matAnchor } from '../components/table/mat_layout.js'
import type { TableSpec } from './table_targets.js'

export interface MatPick {
  /** text shown beside the ring */
  label?: string
  /** act on this option when clicked (-1 / absent: nothing, use onPick) */
  idx?: number
  /** local click (wins over idx) */
  onPick?: () => void
}

/** A spec holding only mat anchors (no board focus: the camera stays where it is). */
export function matSpec(picks: Record<string, MatPick>, hint?: string): TableSpec | null {
  const names = Object.keys(picks)
  if (!names.length) return null
  const anchors: Record<string, number> = {}
  const labels: Record<string, string> = {}
  const local: Record<string, () => void> = {}
  for (const n of names) {
    const p = picks[n]!
    anchors[n] = p.onPick ? -1 : p.idx ?? -1
    if (p.label) labels[n] = p.label
    if (p.onPick) local[n] = p.onPick
  }
  return { anchors, labels, local, hint }
}

/** Two specs as one (the board half keeps its focus, ghost and hint). */
export function mergeSpec(a: TableSpec | null, b: TableSpec | null): TableSpec | null {
  if (!a) return b
  if (!b) return a
  return {
    ...a,
    anchors: { ...a.anchors, ...b.anchors },
    labels: { ...a.labels, ...b.labels },
    local: { ...a.local, ...b.local },
    hint: a.hint ?? b.hint,
  }
}

/** The family decision on the mat: a ring on each printed action roundel you can take. `sel` (an action already opened on the dock) hands the choice over to the board, so no ring then. */
export function familyMatSpec(i: {
  actions: readonly FamilyAction[]
  options: Action[]
  sel: FamilyAction | null
  choice: unknown
  /** actions that open a panel / a board choice first (enlist a writer, seek a share) */
  params: (a: FamilyAction) => boolean
  label: (a: FamilyAction) => string
  setSel: (a: FamilyAction | null) => void
  go: (idxs: number[]) => void
}): TableSpec | null {
  if (i.sel !== null || i.choice) return null
  const picks: Record<string, MatPick> = {}
  for (const a of i.actions) {
    const idxs = i.options.flatMap((o, k) => (o.type === 'family_action' && o.action === a ? [k] : []))
    if (!idxs.length) continue
    picks[matAnchor.action(a)] = { label: i.label(a), onPick: () => (i.params(a) ? i.setSel(a) : i.go(idxs)) }
  }
  return matSpec(picks, 'Choose a family action on your mat')
}

/** Enterprise items (ids of s.enterprises) of the deciding player that a view lets the player toggle: `mat.ent.<id>` local picks. */
export function enterprisePicks(s: GameState, owner: number, items: { item: string; key?: number }[], pick: (it: { item: string; key?: number }) => MatPick): Record<string, MatPick> {
  const out: Record<string, MatPick> = {}
  for (const it of items) {
    const e = s.enterprises[it.item]
    if (!e || e.owner !== owner) continue
    out[matAnchor.ent(it.item)] = pick(it)
  }
  return out
}

/** Options that name one of your enterprises / blackmail cards by id (force_discard, fit_ship): a ring on that card. */
export function cardOptionPicks(s: GameState, owner: number, options: Action[], label: (a: Action) => string): Record<string, MatPick> {
  const out: Record<string, MatPick> = {}
  options.forEach((a, idx) => {
    const id = typeof a.id === 'string' ? a.id : typeof a.yard === 'string' ? a.yard : null
    if (!id) return
    const kind = a.type === 'force_discard' && a.item === 'blackmail' ? 'bm' : s.enterprises[id]?.owner === owner ? 'ent' : null
    if (!kind) return
    out[kind === 'bm' ? matAnchor.blackmail(id) : matAnchor.ent(id)] = { label: label(a), idx }
  })
  return out
}
