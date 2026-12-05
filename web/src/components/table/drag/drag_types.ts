// DragKit types (NOTES/flow_drag.md). The table is played with the hands: a piece you pick up (a coin from the Balance, a family piece from the supply, a ship from the
// yard, a writer from its box) can be dropped on the place it goes. A drag NEVER builds an action: a drop zone names a place of the printed board (a board anchor / a
// mat anchor / an order oval) and its `drop` either acts on an ENGINE OPTION (the same `act(options[i])` a hotspot click does) or runs the click handler of the
// decision's own hotspot (`ui.boardTargets.anchorActions`). The hotspot click stays the keyboard / assistive way to do the same thing.
import type { Pt, Rect } from '../../../boardLayout.js'

export type DragKind = 'coin' | 'family' | 'bead' | 'ship' | 'writer' | 'officer' | 'regiment'

/** What the ghost piece under the pointer looks like (rendered once at pick-up; only its transform changes while it moves). */
export type GhostArt =
  | { t: 'coin'; value: number; size: number }
  | { t: 'family'; family: string; design: number; size: number }
  | { t: 'bead'; family: string; size: number }
  | { t: 'token'; k: string; size: number }

/** A place the piece may be dropped. */
export interface DropZone {
  /** the name a `[data-drop]` element carries: a board anchor ('offices.president_madras.treasury.rect'), a mat anchor ('mat.action.enlist_writer') or an own key ('order:bengal_1') */
  name: string
  /** board points: the stage draws a pad there while the piece is carried (mat anchors have no rect: the mat's own ring carries the `data-drop`) */
  rect?: Rect
  label: string
  /** the drop: true = it happened (or was taken as the first half of a two-step move); false = the engine refused, the piece snaps back */
  drop: (o: { all: boolean }) => boolean
}

export interface DragPiece {
  /** stable id (the `data-drag-src` of its handle / mat piece): 'coin', 'family', 'bead', 'ship:Atlas', 'ship:lease', 'writer:2', ... */
  id: string
  kind: DragKind
  art: GhostArt
  /** hover / screen-reader text: "Drag to an office treasury" */
  label: string
  /** whose piece it is (the family whose chip / mat carries it) */
  owner?: number
  /** a piece that stands on the board (its ghost scales with the camera) rather than on a mat / strip */
  onBoard?: boolean
  /** a coin: `one` is carried by a plain drag, `all` when the press is held (or Shift is down): the whole Company Balance */
  coins?: { one: number; all: number }
  zones: DropZone[]
}

/** A piece standing on the printed board that can be picked up: a halo is drawn over it, the stage's hit test finds it by `[data-drag-src]`. */
export interface BoardSource {
  piece: DragPiece
  p: Pt
  w: number
  h: number
  /** the piece has no token on the printed board of its own (a ship waiting in the supply): draw it here, it is the thing you pick up */
  draw?: { k: string; w: number; caption: string }
}

export interface DragPlan {
  board: BoardSource[]
  /** a family piece of the decider: the supply on their mat, their chip in the strip */
  family: DragPiece | null
  /** the opportunity bead on their mat */
  bead: DragPiece | null
}
export const NO_PLAN: DragPlan = { board: [], family: null, bead: null }
