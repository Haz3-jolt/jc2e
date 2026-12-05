// Shared helpers for the Parliament module (rules p34-36): context typing, targets owned, returning pieces, window icons.
import { DIAL, LAWS, PRESTIGE, PRIZES } from '../data/index.js'
import { Game, assert } from '../game.js'
import { addVp, vacate } from '../mech/basic.js'
import { enterprisesOf, windowsOnEnterpriseState } from '../mech/scoring.js'
import type { Action, GameState, PlayerId, PolicyTarget } from '../types.js'

// ───────────────────────────── context shapes ─────────────────────────────
export interface VoteCtx {
  order: PlayerId[]
  idx: number
  round: number
  roundVotes: number
  stage: 'turn' | 'cont' | 'done'
  /** 'for' | 'against' stance of each player this vote (once against, never for again). */
  stance: Record<number, 'for' | 'against'>
  /** votes cast against (incl. coalition votes cast on behalf) credited to each player. */
  against: Record<number, number>
  /** enterprise ids rotated (used) this vote. */
  used: string[]
  /** "vote with my enterprises" promises used this vote (returned to their guarantor when the vote ends). */
  promisesUsed: string[]
  /** coalition offers refused: "voter>target". */
  refused: string[]
  special: boolean
  /** target of the proposed policy (for conditional prestige votes) or null (special session). */
  policyTarget: PolicyTarget | null
  /** Crown: the treasury bonus votes (Crown Handbook p14) were cast already this vote. */
  crownBonusUsed?: boolean
  /** a coalition vote waiting for the consent of its beneficiary. */
  coalition?: { voter: PlayerId; target: PlayerId; cash: number; cards: string[] }
}

export const pctx = (g: Game): Record<string, any> => g.s.ctx as Record<string, any>
export const voteCtx = (g: Game): VoteCtx => pctx(g).vote as VoteCtx

export const law = (id: string) => LAWS[id]!
export const inEffect = (s: GameState, id: string): boolean => s.company.passedLaws.includes(id)

/** Players in clockwise order starting from the current Prime Minister. */
export const fromPm = (g: Game): PlayerId[] => g.clockwise(g.s.parliament.pm)

/** Discard a law that is currently in effect (e.g. Writer Privileges ↔ Graft Reform, Industry Subsidy on deregulation, Royal Protection). */
export function discardPassedLaw(g: Game, id: string): boolean {
  const i = g.s.company.passedLaws.indexOf(id)
  if (i < 0) return false
  g.s.company.passedLaws.splice(i, 1)
  g.s.parliament.lawDiscard.push(id)
  g.log(`${LAWS[id]?.name ?? id} is discarded`)
  return true
}

// ───────────────────────────── windows ─────────────────────────────
/** Window icons on one enterprise: delegates to mech/scoring (single source of truth: luxuries 1, Scottish Castle 2). */
export function windowsOnEnterprise(s: GameState, id: string): number {
  return windowsOnEnterpriseState(s.enterprises[id]!)
}
/** Items that carry window icons for a player: enterprise ids and "prize:<i>" (one entry per family member on that prize). */
export function windowItems(s: GameState, p: PlayerId): { item: string; w: number }[] {
  const out: { item: string; w: number }[] = []
  for (const e of enterprisesOf(s, p)) {
    const w = windowsOnEnterprise(s, e.id)
    if (w > 0) out.push({ item: e.id, w })
  }
  for (let i = 0; i < s.prizes.length; i++) {
    const n = s.prizes[i]!.filter((x) => x === p).length
    for (let k = 0; k < n; k++) if (PRIZES[i]!.windows > 0) out.push({ item: `prize:${i}`, w: PRIZES[i]!.windows })
  }
  return out
}
export function totalWindows(s: GameState, p: PlayerId): number {
  return windowItems(s, p).reduce((n, x) => n + x.w, 0)
}
export function windowWeight(s: GameState, item: string): number {
  if (item.startsWith('prize:')) return PRIZES[Number(item.slice(6))]?.windows ?? 0
  return windowsOnEnterprise(s, item)
}

// ───────────────────────────── targets ─────────────────────────────
/** Items of `target` a player owns: enterprise ids; for company_share: 'share:court' (each) and 'share:chairman'. Invested workshops are no longer enterprises. */
export function targetItems(s: GameState, p: PlayerId, target: PolicyTarget): string[] {
  if (target === 'company_share') {
    const out: string[] = []
    const n = s.court.filter((x) => x === p).length
    for (let i = 0; i < n; i++) out.push('share:court')
    if (s.chairmanShare && s.chairman === p) out.push('share:chairman')
    return out
  }
  return enterprisesOf(s, p)
    .filter((e) => e.type === target)
    .map((e) => e.id)
}

/** Return an enterprise to its supply (VP it granted are lost). */
export function returnEnterprise(g: Game, id: string): void {
  const s = g.s
  const e = s.enterprises[id]!
  const owner = e.owner
  if (owner === null) return
  if (e.kind === 'luxury') addVp(g, owner, -2)
  if (e.kind === 'prestige') addVp(g, owner, -(PRESTIGE[id]?.vp ?? 0))
  e.owner = null
  if (e.kind === 'shipyard') {
    e.orphaned = !!e.ship && s.ships[e.ship]!.location !== 'yard'
    if (!s.shipyardSupply.includes(id)) s.shipyardSupply.push(id)
  } else if (e.kind === 'workshop') {
    e.invested = false
    if (!s.workshopSupply.includes(id)) s.workshopSupply.push(id)
  } else if (e.kind === 'luxury') {
    if (!s.luxurySupply.includes(id)) s.luxurySupply.push(id)
  } else {
    s.prestigeDiscard.push(id)
  }
  g.log(`Player ${owner}'s ${PRESTIGE[id]?.name ?? e.kind} is returned to the supply`)
}

/** Return one tax/window item of player p. */
export function returnItem(g: Game, p: PlayerId, item: string): void {
  const s = g.s
  if (item === 'share:court') {
    const i = s.court.indexOf(p)
    assert(i >= 0, 'no Company share to return')
    s.court.splice(i, 1)
    const remaining = s.court.filter((x) => x === p).length
    const imm = s.immatureShares.filter((x) => x === p).length
    if (imm > remaining) s.immatureShares.splice(s.immatureShares.indexOf(p), 1)
    g.log(`Player ${p}'s Company share is returned to the supply`)
  } else if (item === 'share:chairman') {
    assert(s.chairmanShare && s.chairman === p, 'not the Chairman')
    vacate(g, 'chairman', 'supply')
  } else if (item.startsWith('prize:')) {
    const i = Number(item.slice(6))
    const k = s.prizes[i]!.indexOf(p)
    assert(k >= 0, 'no family member on that prize')
    s.prizes[i]!.splice(k, 1)
    addVp(g, p, -PRIZES[i]!.vp)
    g.log(`Player ${p}'s family member on prize ${i + 1} is returned to the supply (−${PRIZES[i]!.vp} VP)`)
  } else {
    assert(s.enterprises[item]?.owner === p, 'not your enterprise')
    returnEnterprise(g, item)
  }
}

/** Check that `items` (with multiplicity) is a sub-multiset of `have`. */
export function isSubMultiset(items: string[], have: string[]): boolean {
  const left = [...have]
  for (const it of items) {
    const i = left.indexOf(it)
    if (i < 0) return false
    left.splice(i, 1)
  }
  return true
}

/** Up to `cap` distinct k-combinations (as sorted-by-input-order arrays) of `items`; duplicates (equal strings) are collapsed. */
export function combos(items: string[], k: number, cap = 40): string[][] {
  const out: string[][] = []
  const seen = new Set<string>()
  const rec = (start: number, cur: string[]) => {
    if (out.length >= cap) return
    if (cur.length === k) {
      const key = [...cur].sort().join('|')
      if (!seen.has(key)) {
        seen.add(key)
        out.push([...cur])
      }
      return
    }
    for (let i = start; i < items.length; i++) {
      if (items.length - i < k - cur.length) break
      cur.push(items[i]!)
      rec(i + 1, cur)
      cur.pop()
      if (out.length >= cap) return
    }
  }
  rec(0, [])
  // always include the "last k" combination too, so options are not biased to the front
  const last = items.slice(items.length - k)
  const key = [...last].sort().join('|')
  if (k > 0 && !seen.has(key)) out.push(last)
  return out
}

// ───────────────────────────── dial ─────────────────────────────
export const DIAL_SIZE = DIAL.length
/** Does dial space i match the icon printed on the law (target icon, else consequence label)? */
export function dialMatches(lawId: string, i: number): boolean {
  const l = LAWS[lawId]!
  const d = DIAL[i]!
  if (l.target) return d.target === l.target
  if (l.label) return d.consequence === l.label
  return false
}
/** First matching space rotating `dir` (+1 clockwise = increasing index, -1 counter-clockwise) from `from`; null if the law has no icon. */
export function rotateTo(lawId: string, from: number, dir: 1 | -1): number | null {
  const l = LAWS[lawId]!
  if (!l.target && !l.label) return null
  for (let k = 1; k <= DIAL_SIZE; k++) {
    const i = (((from + dir * k) % DIAL_SIZE) + DIAL_SIZE) % DIAL_SIZE
    if (dialMatches(lawId, i)) return i
  }
  return null
}

export const act = (type: string, player: PlayerId, rest: Record<string, unknown> = {}): Action => ({ type, player, ...rest })
