// "Ghost" pieces: the in-progress, not yet committed result of a money decision, shown ON the board as translucent pieces.
// A decision view (views/table_targets.ts) writes it; layers (OfficesLayer, TracksLayer) READ it and draw ghosts next to the real pieces.
// The engine only accepts whole actions, so a ghost is purely a preview: it never changes the game.
//
// CONTRACT (layer owners):
//   coins : anchorName -> number of ghost coins to ADD on top of the real stack, e.g. { 'offices.president_madras.treasury.spot': 2 }
//           draw them translucent (opacity ~.55, dashed ring) beside / on top of the real coin stack, plus an Ink "+2".
//   spend : anchorName -> number of coins that are about to LEAVE that stack (pres_trade_spend: coins lifted off the treasury onto the dice).
//           draw the top `n` coins of the real stack lifted / faded.
//   pawn  : a ghost red pawn at a track space, e.g. { track: 'debt', index: 4 } (the space the pawn would move to).
//           track 'standing' | 'debt' | 'balance'; index = the track space (boardLayout tracks.<track>.<index>).
//   pawns : same, several at once (e.g. dividends move the Balance pawn AND the Standing pawn). TracksLayer draws `pawn` and `pawns`.
import { useEffect, useState } from 'preact/hooks'
import { createStore } from '../../lib/store.js'
import '../../styles/table_ghost.css'

export interface TableGhost {
  coins: Record<string, number>
  spend?: Record<string, number>
  pawn?: GhostPawn
  pawns?: GhostPawn[]
}
/** track 'votes' (parl_vote): a ghost BLACK pawn; index = the Support value -10..10 (boardLayout votes[-10..10]). */
export interface GhostPawn { track: 'debt' | 'balance' | 'standing' | 'votes'; index: number }
export const EMPTY_GHOST: TableGhost = { coins: {} }
export const tableGhost = createStore<TableGhost>({ ...EMPTY_GHOST })

export const setGhost = (g: TableGhost): void => { tableGhost.set({ coins: g.coins, spend: g.spend, pawn: g.pawn, pawns: g.pawns }) }
export const clearGhost = (): void => { tableGhost.set({ coins: {}, spend: undefined, pawn: undefined, pawns: undefined }) }

/** Reactive ghost for a layer. */
export function useGhost(): TableGhost {
  const [g, setG] = useState<TableGhost>(() => tableGhost.get())
  useEffect(() => {
    const check = () => setG(tableGhost.get())
    check()
    return tableGhost.subscribe(check)
  }, [])
  return g
}
