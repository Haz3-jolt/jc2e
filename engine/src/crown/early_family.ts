// Crown Handbook p2 "Family": free writer enlistment, the family action chart per climate, the extra action, Seek Shares and Enlist Writers priorities.
// The family phase (phases/family.ts) delegates the Crown's whole turn to crownFamilyAdvance / crownFamilyOptions / crownFamilyApply; each Crown action is
// a normal 'family_action' pending decision (data.stage === 'crown') answered by the policy below, so ties can still go to the soloist (freeChoice).
//
// Interpretation (recorded in NOTES/crown.md):
//  * The Crown has no opportunity marker (no repeat-the-marker doubling); it takes 2 chart actions (1 in two-player) left to right, skipping what is not viable.
//  * Free writer enlistment: with >= 4 vacant offices at the start of its turn the Crown enlists one writer for free (priorities below), then, if a Presidency
//    has a vacant President and no Crown writer, a second free writer in that Presidency.
//  * Extra action: while walking the chart, the first viable chart action that equals the most recent extra action is taken AS the extra action (it does not
//    count towards the two); after the chart, the extra action is attempted if it has not been taken yet. (Tenure Limits' extra writer: only after the chart and
//    only when no chart action was Enlist Writer, mirroring family.ts.)
import { STOCK_PRICES } from '../data/index.js'
import { familyActionChart, type CrownFamilyAction } from '../data/crown.js'
import { Game, assert } from '../game.js'
import { availablePieces, ensurePiece, vacantOffices } from '../mech/basic.js'
import { currentExtraAction, enumerate, execute, viability } from '../phases/family.js'
import { seekSharePrice } from '../phases/hooks.js'
import type { Action, FamilyAction, GameState, PlayerId, Presidency } from '../types.js'
import { PRESIDENCIES } from '../types.js'
import { crownWriters } from './cards.js'
import { fewestBy, tiePresidency } from './choose.js'
import { registerCrownPolicy } from './registry.js'
import { crownOf, isSolo } from './state.js'

interface CF {
  /** free enlistment stage: undefined = not evaluated, 1 = first free writer, 2 = second, 3 = done */
  free?: number
  pos: number
  done: number
  extraDone: boolean
  tookWriter: boolean
}
const CHART_NAME: Record<CrownFamilyAction, FamilyAction> = {
  seek_shares: 'seek_share',
  purchase_shipyard: 'purchase_shipyard',
  enlist_writer: 'enlist_writer',
  enlist_officer: 'enlist_officer',
  purchase_luxury: 'purchase_luxury',
  purchase_workshop: 'purchase_workshop',
}
type FCtx = { idx: number; stage: string; chosen: FamilyAction | null; crownF?: CF }
const fctx = (g: Game) => g.s.ctx as unknown as FCtx

// ───────────────────────────── queries ─────────────────────────────
const presidentVacant = (s: GameState, pr: Presidency): boolean => s.offices[`president_${pr}` as const].holder === null
const crownPresident = (s: GameState, pr: Presidency): boolean => s.offices[`president_${pr}` as const].holder === crownOf(s).seat
/** Presidencies with a vacant President and no Crown writer ("Vacant Presidencies with no Crown writers"). */
export const vacantNoCrownWriter = (s: GameState): Presidency[] => PRESIDENCIES.filter((pr) => presidentVacant(s, pr) && crownWriters(s, pr) === 0)

/** "When Enlisting Writers" priorities (p2) among candidate Presidencies; AI card breaks the remaining ties. */
export function pickWriterPresidency(s: GameState, cands: readonly Presidency[]): Presidency | undefined {
  if (!cands.length) return undefined
  const vac = cands.filter((pr) => vacantNoCrownWriter(s).includes(pr))
  if (vac.length) return tiePresidency(s, vac)
  const crownPres = cands.filter((pr) => crownPresident(s, pr))
  if (crownPres.length) return tiePresidency(s, fewestBy(crownPres, (pr) => crownWriters(s, pr)))
  return tiePresidency(s, fewestBy(cands, (pr) => crownWriters(s, pr)))
}

/** "When Seeking Shares": the cheapest free space; the rightmost among equally cheap ones. Returns the option index. */
export function pickSeekShare(g: Game, p: PlayerId, opts: readonly Action[]): number {
  let best = -1
  let bestPrice = Infinity
  opts.forEach((o, i) => {
    const slot = Number(o.slot)
    const price = seekSharePrice(g, p, slot, STOCK_PRICES[slot]!)
    if (price < bestPrice || (price === bestPrice && slot > Number(opts[best]!.slot))) {
      best = i
      bestPrice = price
    }
  })
  return best
}

interface Pick {
  pos: number
  action: FamilyAction
  extra: boolean
}
/** The next chart action the Crown takes (or null when its two (one) actions are done / the chart is exhausted). */
export function nextChartPick(g: Game, p: PlayerId, cf: CF): Pick | null {
  const s = g.s
  const chart = familyActionChart(crownOf(s).climate).map((a) => CHART_NAME[a])
  const target = isSolo(s) ? 2 : 1
  const extra = currentExtraAction(s)
  for (let i = cf.pos; i < chart.length && cf.done < target; i++) {
    const a = chart[i]!
    if (extra && extra.law !== 'law_tenure_limits' && a === extra.action && !cf.extraDone && !viability(g, p, a, true)) return { pos: i, action: a, extra: true }
    if (!viability(g, p, a, false)) return { pos: i, action: a, extra: false }
  }
  return null
}
function tailExtra(g: Game, p: PlayerId, cf: CF): FamilyAction | null {
  const extra = currentExtraAction(g.s)
  if (!extra || cf.extraDone) return null
  if (extra.law === 'law_tenure_limits' && cf.tookWriter) return null
  return enumerate(g, p, extra.action, true).length > 0 ? extra.action : null
}

// ───────────────────────────── the phase's Crown turn ─────────────────────────────
const freeWriterOptions = (g: Game, p: PlayerId, prs: readonly Presidency[]): Action[] =>
  availablePieces(g.s, p) > 0 ? prs.map((pr) => ({ type: 'family_action', player: p, action: 'enlist_writer', presidencies: [pr], free: true })) : []

function finish(g: Game): void {
  const c = fctx(g)
  c.idx++
  c.stage = 'main'
  c.chosen = null
  delete c.crownF
}
/** Called by family.ts when it is the Crown's turn: pends the next Crown action (or ends the Crown's turn). */
export function crownFamilyAdvance(g: Game, p: PlayerId): void {
  const s = g.s
  const c = fctx(g)
  const cf = (c.crownF ??= { pos: 0, done: 0, extraDone: false, tookWriter: false })
  if (cf.free === undefined) cf.free = vacantOffices(s).length >= 4 ? 1 : 3
  if (cf.free === 1) {
    if (freeWriterOptions(g, p, PRESIDENCIES).length === 0) cf.free = 3
    else {
      g.pend('family_action', p, `Crown: free Enlist Writer (4+ vacant offices)`, { stage: 'crown', mode: 'free1', action: 'enlist_writer' })
      return
    }
  }
  if (cf.free === 2) {
    if (freeWriterOptions(g, p, vacantNoCrownWriter(s)).length === 0) cf.free = 3
    else {
      g.pend('family_action', p, `Crown: free Enlist Writer in a vacant Presidency with no Crown writer`, { stage: 'crown', mode: 'free2', action: 'enlist_writer' })
      return
    }
  }
  const pick = nextChartPick(g, p, cf)
  if (pick) {
    g.pend('family_action', p, `Crown: family action ${pick.action}${pick.extra ? ' (as the extra action)' : ''}`, { stage: 'crown', mode: pick.extra ? 'chart_extra' : 'chart', action: pick.action, pos: pick.pos })
    return
  }
  const tail = tailExtra(g, p, cf)
  if (tail) {
    g.pend('family_action', p, `Crown: extra action ${tail}`, { stage: 'crown', mode: 'tail', action: tail })
    return
  }
  finish(g)
}

export function crownFamilyOptions(g: Game, p: PlayerId, data: Record<string, unknown>): Action[] {
  const s = g.s
  const mode = String(data.mode)
  if (mode === 'free1') return freeWriterOptions(g, p, PRESIDENCIES)
  if (mode === 'free2') return freeWriterOptions(g, p, vacantNoCrownWriter(s))
  const viaExtra = mode !== 'chart'
  // the Crown's writer actions enlist a single writer (the two-writer vacancy bonus is its free enlistment)
  return enumerate(g, p, data.action as FamilyAction, viaExtra).filter((o) => o.action !== 'enlist_writer' || (o.presidencies as unknown[]).length === 1)
}

export function crownFamilyApply(g: Game, p: PlayerId, a: Action, data: Record<string, unknown>): void {
  const s = g.s
  const c = fctx(g)
  const cf = c.crownF!
  assert(a.type === 'family_action', 'expected family_action')
  const mode = String(data.mode)
  if (mode === 'free1' || mode === 'free2') {
    assert(a.action === 'enlist_writer' && Array.isArray(a.presidencies) && a.presidencies.length === 1, 'the free action enlists one writer')
    const pr = a.presidencies[0] as Presidency
    assert(PRESIDENCIES.includes(pr), 'bad Presidency')
    if (mode === 'free2') assert(vacantNoCrownWriter(s).includes(pr), 'the second free writer goes to a vacant Presidency with no Crown writer')
    assert(ensurePiece(g, p), 'no family piece to place')
    s.writers[pr].push(p)
    g.log(`Crown enlists a free writer in ${pr}`)
    cf.free = mode === 'free1' ? 2 : 3
    return
  }
  assert(a.action === data.action, `this step requires ${String(data.action)}`)
  execute(g, p, a, mode !== 'chart')
  if (mode === 'chart' || mode === 'chart_extra') cf.pos = Number(data.pos) + 1
  if (mode === 'chart') {
    cf.done++
    if (a.action === 'enlist_writer') cf.tookWriter = true
  } else cf.extraDone = true
}

// ───────────────────────────── policy ─────────────────────────────
registerCrownPolicy('family_action', (c) => {
  const d = c.pending.data as { stage?: string; mode?: string; action?: string }
  if (d.stage !== 'crown') return undefined
  const writers = c.options.filter((o) => o.action === 'enlist_writer')
  if (d.action === 'enlist_writer' || d.mode === 'free1' || d.mode === 'free2') {
    const pr = pickWriterPresidency(c.s, writers.map((o) => (o.presidencies as Presidency[])[0]!))
    return writers.find((o) => (o.presidencies as Presidency[])[0] === pr)
  }
  if (d.action === 'seek_share') {
    const i = pickSeekShare(c.g, c.seat, c.options)
    return i >= 0 ? c.options[i] : undefined
  }
  return c.options[0]
})
