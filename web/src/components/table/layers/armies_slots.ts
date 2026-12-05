// Where every piece of an Army sits in its printed box (pure geometry, no rendering): officers (family pieces), regiments and purchased
// alliances in the ready (top) half, exhausted officers / regiments in the striped half, unpurchased alliances in the printed hexagon,
// the commander in the tricorn oval. Slot order is reading order of boardLayout.armies.<pres>.ready / .exhausted.
import type { ArmyPiece, GameState, PlayerId, Presidency } from '../../../../../engine/src/types.js'
import { ALLIANCE_SIZE, ALLIANCE_STEP, armies, type ArmyId, type Pt } from '../../../boardLayout.js'

export type ArmyItem =
  | { key: string; kind: 'officer'; owner: PlayerId; exhausted: boolean; p: Pt; anchor: string; pieceIndex: number; extra?: number }
  | { key: string; kind: 'regiment'; exhausted: boolean; p: Pt; anchor: string; pieceIndex: number; extra?: number }
  | { key: string; kind: 'alliance'; id: string; exhausted: boolean; p: Pt; anchor: string; pieceIndex: number; size: number; extra?: number }

export interface ArmyPlacement {
  pres: ArmyId
  commander: PlayerId | null
  commanderAt: Pt
  items: ArmyItem[]
  /** pieces beyond the printed slots of a half (they pile on its last slot; `count` is printed there) */
  overflow: { half: 'ready' | 'exhausted'; p: Pt; count: number }[]
}

/** An alliance token is the size of the printed hexagon (54 x 47 pt; the punch-out art is the same flat-topped hex). */
export const ALLIANCE_W = ALLIANCE_SIZE
/** The army's unbought alliances (in printed order) lie side by side, never piled (owner, round 7: "please have them not piled"): the first on the printed
 *  hexagon, the rest leftwards along the army's middle band, each full size. Offsets from the hexagon's centre. */
export function hexSlots(n: number): { size: number; at: Pt[] } {
  return { size: ALLIANCE_W, at: Array.from({ length: Math.max(1, n) }, (_, k): Pt => [-k * ALLIANCE_STEP, 0]) }
}

const pieceRank = (pc: ArmyPiece): number => (pc.kind === 'officer' ? 0 : pc.kind === 'regiment' ? 1 : 2)

export function armyPlacement(s: GameState, pres: Presidency): ArmyPlacement {
  const box = armies[pres]
  const a = s.armies[pres]
  type Ent = { pc: ArmyPiece; i: number }
  const ents: Ent[] = a.pieces.map((pc, i) => ({ pc, i }))
  const items: ArmyItem[] = []
  const overflow: ArmyPlacement['overflow'] = []

  // order inside a half: officers by owner, then regiments (ready before exhausted so the n-th piece of a kind keeps its key when one tires)
  const sorted = (xs: Ent[]): Ent[] => [...xs].sort((x, y) => pieceRank(x.pc) - pieceRank(y.pc) || (x.pc.kind === 'officer' && y.pc.kind === 'officer' ? x.pc.owner - y.pc.owner : 0) || x.i - y.i)
  const ready = sorted(ents.filter((e) => !e.pc.exhausted))
  const tired = sorted(ents.filter((e) => e.pc.exhausted && e.pc.kind !== 'alliance'))
  const hexed = ents.filter((e) => e.pc.exhausted && e.pc.kind === 'alliance')

  // physical-piece keys: ordinal within (kind, owner), ready ones first
  const ordinal = new Map<string, number>()
  const keyOf = (pc: ArmyPiece): string => {
    const base = pc.kind === 'officer' ? `${pres}:o${pc.owner}` : pc.kind === 'regiment' ? `${pres}:r` : `al:${pc.id}`
    const n = ordinal.get(base) ?? 0
    ordinal.set(base, n + 1)
    return pc.kind === 'alliance' ? base : `${base}:${n}`
  }
  const place = (list: Ent[], slots: Pt[], half: 'ready' | 'exhausted') => {
    list.forEach((e, k) => {
      const over = k >= slots.length
      const slot = Math.min(k, slots.length - 1)
      const o = over ? ([(k - slots.length + 1) * 3, -(k - slots.length + 1) * 3] as Pt) : ([0, 0] as Pt)
      const p: Pt = [slots[slot]![0] + o[0], slots[slot]![1] + o[1]]
      const anchor = `armies.${pres}.${half}.${slot}`
      const key = keyOf(e.pc)
      const pc = e.pc
      if (pc.kind === 'officer') items.push({ key, kind: 'officer', owner: pc.owner, exhausted: pc.exhausted, p, anchor, pieceIndex: e.i })
      else if (pc.kind === 'regiment') items.push({ key, kind: 'regiment', exhausted: pc.exhausted, p, anchor, pieceIndex: e.i })
      else items.push({ key, kind: 'alliance', id: pc.id, exhausted: pc.exhausted, p, anchor, pieceIndex: e.i, size: ALLIANCE_W })
    })
    if (list.length > slots.length) overflow.push({ half, p: slots[slots.length - 1]!, count: list.length - slots.length + 1 })
  }
  place(ready, box.ready, 'ready')
  place(tired, box.exhausted, 'exhausted')

  // unpurchased (or spent) alliances: the first on the printed hexagon, the rest beside it
  const ids = Object.keys(box.alliances)
  const inHex = [...hexed].sort((x, y) => ids.indexOf((x.pc as { id: string }).id) - ids.indexOf((y.pc as { id: string }).id))
  const hs = hexSlots(inHex.length)
  const hc: Pt = [box.allianceHex.x + box.allianceHex.w / 2, box.allianceHex.y + box.allianceHex.h / 2]
  inHex.forEach((e, cell) => {
    const pc = e.pc as Extract<ArmyPiece, { kind: 'alliance' }>
    const o = hs.at[cell] ?? [0, 0]
    items.push({ key: keyOf(pc), kind: 'alliance', id: pc.id, exhausted: true, p: [hc[0] + o[0], hc[1] + o[1]], anchor: `armies.${pres}.alliances.${pc.id}`, pieceIndex: e.i, size: hs.size })
  })
  return { pres, commander: a.commander, commanderAt: box.commander, items, overflow }
}

/** The board anchor (for `useBoardTargets({ anchors })`) of the piece with this index in `state.armies[pres].pieces`. */
export function armyPieceAnchor(s: GameState, pres: Presidency, pieceIndex: number): string | undefined {
  return armyPlacement(s, pres).items.find((it) => it.pieceIndex === pieceIndex)?.anchor
}
/** The anchor of an Army box's whole rectangle / its Commander oval (hotspots for "pick an Army" / "pick the Commander"). */
export const armyRectAnchor = (pres: Presidency): string => `armies.${pres}.rect`
export const armyCommanderAnchor = (pres: Presidency): string => `armies.${pres}.commander`
