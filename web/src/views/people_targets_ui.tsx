// Hooks / components that publish the people-decision targets to the table (the pure part is people_targets.ts).
import { useEffect } from 'preact/hooks'
import { clearGhost, setGhost, type TableGhost } from '../components/table/ghost.js'
import { useBoardTargets } from '../ui.js'
import type { DecisionProps } from './registry.js'
import { staticTargets } from './people_targets.js'

/** Mount inside a view whose board targets need no local state: renders nothing, publishes the targets while mounted. */
export function PeopleTargets(p: DecisionProps) {
  useBoardTargets(staticTargets(p.state, p.pending, p.options))
  return null
}

/** Show a ghost (translucent preview) on the board while mounted; cleared on unmount. */
export function useGhostPreview(g: TableGhost | null): void {
  const key = JSON.stringify(g)
  useEffect(() => {
    if (g) setGhost(g)
    else clearGhost()
    return clearGhost
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
}
