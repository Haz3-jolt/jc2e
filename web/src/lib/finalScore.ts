// Where did each family's final Victory Points come from? Derived from the engine's final-scoring log lines (phases/final.ts) plus the end state.
// The engine only stores a running total, so anything not logged at the end is reported as "earned during play" (retirements, spouses, prizes, ...).
import { enterprisesOf, powerOf } from '../../../engine/src/mech/scoring.js'
import { sharesOf } from '../../../engine/src/mech/basic.js'
import type { GameState, PlayerId } from '../../../engine/src/types.js'

export type VpSource = 'play' | 'retirement' | 'power' | 'shares' | 'workshops' | 'firms' | 'failure' | 'solo'
export const VP_SOURCE_LABEL: Record<VpSource, string> = {
  play: 'Earned during play',
  retirement: 'Final retirement',
  power: 'Power Award',
  shares: 'Company shares',
  workshops: 'Workshops',
  firms: 'Private firms & prison',
  failure: 'Company failure card',
  solo: 'Solo failure table',
}
export const VP_SOURCE_ORDER: VpSource[] = ['play', 'retirement', 'power', 'shares', 'workshops', 'firms', 'failure', 'solo']
export interface Breakdown {
  id: PlayerId
  total: number
  power: number
  parts: Record<VpSource, number>
}

/** Final VP per family, split by source. Parts always sum to `total`. */
export function breakdownVp(s: GameState): Breakdown[] {
  const parts: Record<PlayerId, Record<VpSource, number>> = {}
  for (const p of s.players) parts[p.id] = { play: 0, retirement: 0, power: 0, shares: 0, workshops: 0, firms: 0, failure: 0, solo: 0 }
  const log = s.log ?? []
  let shareVal: number | null = null
  let workshopsScore = false
  for (const e of log) {
    const t = e.text
    let m = /^Power Award: player (\d+) \(power -?\d+\) gains (-?\d+) VP/.exec(t)
    if (m) parts[Number(m[1])]!.power += Number(m[2])
    else if ((m = /^Final retirement: player (\d+) retires to prize \d+ \(£\d+, \+(-?\d+) VP\)/.exec(t))) parts[Number(m[1])]!.retirement += Number(m[2])
    else if ((m = /^Firms: player (\d+) (scores|loses) (\d+) VP/.exec(t))) parts[Number(m[1])]!.firms += (m[2] === 'loses' ? -1 : 1) * Number(m[3])
    else if ((m = /^Company failure \(turn \d+, [\w]+\): the soloist adjusts their victory points by (-?\d+)/.exec(t))) {
      const solo = s.crown?.humans[0]
      if (solo !== undefined) parts[solo]!.solo += Number(m[1])
    }
    else if (e.phase === 'final' && (m = /^Player (\d+) loses (\d+) VP \(/.exec(t))) parts[Number(m[1])]!.failure -= Number(m[2])
    else if ((m = /^Company shares count (-?\d+) VP each(; workshops score 1 VP each)?/.exec(t))) {
      shareVal = Number(m[1])
      workshopsScore = !!m[2]
    }
  }
  for (const p of s.players) {
    if (shareVal !== null) {
      parts[p.id]!.shares = sharesOf(s, p.id) * shareVal
      if (workshopsScore) parts[p.id]!.workshops = enterprisesOf(s, p.id).filter((e) => e.kind === 'workshop' && !e.invested).length
    }
  }
  return s.players.map((p) => {
    const q = parts[p.id]!
    const final = q.retirement + q.power + q.shares + q.workshops + q.firms + q.failure + q.solo
    q.play = p.vp - final
    return { id: p.id, total: p.vp, power: powerOf(s, p.id), parts: q }
  })
}
