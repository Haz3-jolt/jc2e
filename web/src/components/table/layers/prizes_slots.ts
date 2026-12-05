// Where the family members retired on the five painted prizes stand: the six slots along the lawn of each painting (reading order = arrival order).
import type { GameState, PlayerId } from '../../../../../engine/src/types.js'
import { prizes, type Pt } from '../../../boardLayout.js'

export interface PrizePiece { key: string; prize: number; owner: PlayerId; p: Pt; slot: number; anchor: string }
export interface PrizesPlacement { pieces: PrizePiece[]; overflow: { prize: number; p: Pt; count: number }[] }

export function prizePlacement(s: GameState): PrizesPlacement {
  const pieces: PrizePiece[] = []
  const overflow: PrizesPlacement['overflow'] = []
  s.prizes.forEach((owners, i) => {
    const box = prizes[i]
    if (!box) return
    const seen = new Map<PlayerId, number>()
    owners.forEach((owner, k) => {
      const n = seen.get(owner) ?? 0
      seen.set(owner, n + 1)
      const over = k >= box.slots.length
      const slot = Math.min(k, box.slots.length - 1)
      const o = over ? (k - box.slots.length + 1) * 3 : 0
      pieces.push({ key: `pz${i}:${owner}:${n}`, prize: i, owner, p: [box.slots[slot]![0] + o, box.slots[slot]![1] - o], slot, anchor: `prizes.${i}.slots.${slot}` })
    })
    if (owners.length > box.slots.length) overflow.push({ prize: i, p: box.slots[box.slots.length - 1]!, count: owners.length - box.slots.length + 1 })
  })
  return { pieces, overflow }
}

export const prizeRectAnchor = (prize: number): string => `prizes.${prize}.rect`
