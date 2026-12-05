// Ghost coins of an uncommitted money decision (components/table/ghost.ts): a translucent pile of real coins floating just above an office's treasury box
// ("+£2" = coins the Chairman is about to put in) or a lifted, opaque pile with "-£3" (coins about to leave the treasury for the dice / a ship).
// Pawn ghosts are drawn by TracksLayer. Nothing here changes the game.
import { Coin } from '../../Art.js'
import { anchorRect } from '../view.js'
import { useGhost } from '../ghost.js'
import { At, Ink } from '../kit.js'
import { coinPile } from './offices_geom.js'

/** Offset of the floating pile above the printed coin stack (board points). */
const RISE = 50

function Pile({ anchor, n, kind }: { anchor: string; n: number; kind: 'add' | 'spend' }) {
  const r = anchorRect(anchor)
  if (!r || n <= 0) return null
  const spot: [number, number] = [r.x, r.y - RISE]
  const items = coinPile(spot, n, `g-${kind}-${anchor}-`, kind === 'add' ? `+£${n} (not yet placed)` : `£${n} lifted from the treasury`)
  return (
    <>
      {items.map((it) =>
        it.t === 'coin' ? (
          <At key={it.key} p={it.p} z={60 + it.z} lift={kind === 'spend'} class={kind === 'add' ? 't-ghost-coin' : 't-spent-coin'} title={it.title}>
            <Coin value={it.value} size={it.size} front={it.front} />
          </At>
        ) : it.t === 'ink' ? (
          <Ink key={it.key} p={it.p} size={it.size} z={80}>{it.text}</Ink>
        ) : null,
      )}
      <Ink key={`g-${kind}-${anchor}-sum`} p={[r.x, r.y - RISE - 24]} size={20} z={80}>{kind === 'add' ? `+£${n}` : `−£${n}`}</Ink>
    </>
  )
}

export function GhostLayer() {
  const g = useGhost()
  const add = Object.entries(g.coins).filter(([, n]) => n > 0)
  const spend = Object.entries(g.spend ?? {}).filter(([, n]) => n > 0)
  if (!add.length && !spend.length) return null
  return (
    <>
      {add.map(([a, n]) => <Pile key={`add-${a}`} anchor={a} n={n} kind="add" />)}
      {spend.map(([a, n]) => <Pile key={`spend-${a}`} anchor={a} n={n} kind="spend" />)}
    </>
  )
}
