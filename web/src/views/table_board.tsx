// <BoardSpec spec={...}/>: mounts a decision's board targets + ghost for as long as the view is on screen (for views that are plain functions, where hooks cannot be called).
import { useTableTargets, type TableSpec } from './table_targets.js'

export function BoardSpec(p: { spec: TableSpec | null }) {
  useTableTargets(p.spec)
  return null
}
