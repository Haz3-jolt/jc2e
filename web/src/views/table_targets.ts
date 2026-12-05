// Money decisions ON THE BOARD (decisions_company). Pure builders turn a decision's engine options + the view's local selection into
//   - board hotspots (ui.boardTargets.anchors / anchorLabels / focus / anchorActions) on the printed board's tracks, treasuries and sea zones, and
//   - a "ghost" (components/table/ghost.ts): translucent coins / pawns showing the not-yet-committed result.
// A hotspot either ACTS (its anchor maps to the option index, Hotspots.tsx calls act(options[idx])) or is LOCAL (a handler in `local`:
// "add a coin to the plan", "select this dividend count"). The engine only accepts whole actions, so a view still commits by finding the option
// with matching fields; nothing here ever builds an action.
import { useEffect } from 'preact/hooks'
import type { Action, GameState } from '../../../engine/src/types.js'
import { clearGhost, setGhost, type GhostPawn, type TableGhost } from '../components/table/ghost.js'
import { officeName } from '../lib/format.js'
import { useBoardTargets, type BoardTargets } from '../ui.js'
import '../styles/table_ghost.css'

// ───────────────────────── anchor names ─────────────────────────
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n))
/** The printed office box that carries an office's treasury (the Governor General overlay lies on the Director of Trade box). */
export function treasuryBox(office: string): string | null {
  if (office === 'governor_general' || office === 'director_of_trade') return 'director_of_trade'
  if (office === 'manager_of_shipping' || office.startsWith('president_')) return office
  return null
}
export const treasurySpot = (office: string): string | null => { const b = treasuryBox(office); return b ? `offices.${b}.treasury.spot` : null }
export const treasuryRect = (office: string): string | null => { const b = treasuryBox(office); return b ? `offices.${b}.treasury.rect` : null }
export const debtAnchor = (n: number): string => `tracks.debt.${clamp(n, 0, 8)}`
export const balanceAnchor = (n: number): string => `tracks.balance.${clamp(n, 0, 40)}`
export const standingAnchor = (n: number): string => `tracks.standing.${clamp(n, 0, 7)}`
/** The sea zone's printed tray (clear sea) or the China lane. */
export const zoneAnchor = (z: string): string => (z === 'china' ? 'china.rect' : `seaZones.${z}.tray`)
export const armyAnchor = (a: string): string => `armies.${a}.rect`

// ───────────────────────── the spec + hook ─────────────────────────
export interface TableSpec {
  /** anchor name -> option index (used when the hotspot has no local handler; -1 = nothing to act on) */
  anchors: Record<string, number>
  labels?: Record<string, string>
  focus?: string[]
  /** anchor name -> local click handler (wins over the option index) */
  local?: Record<string, () => void>
  ghost?: TableGhost
  hint?: string
  /** old-style map targets this decision also uses (regions / orders / zones / offices) */
  also?: Pick<BoardTargets, 'orders' | 'regions' | 'zones' | 'offices'>
}

// The handlers of the latest render, looked up by name when a hotspot is clicked (ui.boardTargets only changes when anchors/labels change,
// so it must not close over one render's state).
const latest = new Map<string, () => void>()
const wrappers = new Map<string, () => boolean>()
const wrapper = (name: string): (() => boolean) => {
  let w = wrappers.get(name)
  if (!w) { w = () => { const h = latest.get(name); if (!h) return false; h(); return true }; wrappers.set(name, w) }
  return w
}
/** Tests / debugging: fire the latest local handler of an anchor (false when the anchor has none). */
export const clickAnchor = (name: string): boolean => { const h = latest.get(name); if (!h) return false; h(); return true }
/** Exported for tests: the BoardTargets a spec produces. */
export function targetsOf(spec: TableSpec): BoardTargets {
  return {
    ...spec.also,
    anchors: spec.anchors,
    anchorLabels: spec.labels,
    focus: spec.focus,
    hint: spec.hint,
    anchorActions: Object.fromEntries(Object.keys(spec.anchors).map((k) => [k, wrapper(k)])),
  }
}

/** Make anchors of the printed board clickable for this decision and draw its ghost. Pass null for "nothing". */
export function useTableTargets(spec: TableSpec | null): void {
  latest.clear()
  if (spec?.local) for (const [k, v] of Object.entries(spec.local)) latest.set(k, v)
  useBoardTargets(spec ? targetsOf(spec) : null)
  const gkey = JSON.stringify(spec?.ghost ?? null)
  useEffect(() => {
    if (spec?.ghost) setGhost(spec.ghost)
    else clearGhost()
    return clearGhost
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gkey])
  useEffect(() => () => { latest.clear() }, [])
}

const firstIdx = (options: Action[], f: (a: Action) => boolean): number => options.findIndex(f)

// ───────────────────────── Chairman: seek debt + allocate ─────────────────────────
export interface ChairmanIn {
  s: GameState
  options: Action[]
  /** the in-progress allocation (clamped to the Balance) and what is left */
  eff: Record<string, number>
  left: number
  free: number
  add: (office: string) => void
  take: (office: string) => void
  payOut: () => void
}
export function chairmanSpec(i: ChairmanIn): TableSpec {
  const { s, options, eff, left } = i
  const anchors: Record<string, number> = {}
  const labels: Record<string, string> = {}
  const local: Record<string, () => void> = {}
  const coins: Record<string, number> = {}
  const focus: string[] = []
  const balance = s.company.balance
  const seekIdx = firstIdx(options, (a) => a.type === 'seek_debt')
  const doneIdx = firstIdx(options, (a) => a.type === 'done')
  if (seekIdx >= 0) {
    const a = debtAnchor(s.company.debt + 1)
    anchors[a] = seekIdx
    labels[a] = i.free > 0 ? 'Borrow +£5' : 'Ask the Court +£5'
    focus.push('tracks.debt')
  }
  const offices = [...new Set(options.filter((a) => a.type === 'allocate').map((a) => a.office as string))]
  let used = 0
  for (const o of offices) {
    const rect = treasuryRect(o)
    const spot = treasurySpot(o)
    if (!rect || !spot) continue
    const mine = eff[o] ?? 0
    used += mine
    anchors[rect] = firstIdx(options, (a) => a.type === 'allocate' && a.office === o)
    if (left > 0) { labels[rect] = `${mine > 0 ? `£${mine}, ` : ''}+£1 to ${officeName(o)}`; local[rect] = () => i.add(o) }
    else if (mine > 0) { labels[rect] = `£${mine}, take £1 back`; local[rect] = () => i.take(o) }
    else { labels[rect] = 'All coins placed: take one back first'; local[rect] = () => undefined }
    if (mine > 0) coins[spot] = mine
    focus.push(spot.replace(/\.spot$/, ''))
  }
  if (balance > 0 && offices.length > 0) {
    if (left === 0) {
      const a = balanceAnchor(balance)
      anchors[a] = -1
      labels[a] = `Pay out £${balance} and finish`
      local[a] = i.payOut
      focus.push(a)
    } else focus.push(balanceAnchor(balance)) // the Balance pawn is where the coins are picked up (drag, components/table/drag): keep it in view
  } else if (doneIdx >= 0) {
    const a = balanceAnchor(balance)
    anchors[a] = doneIdx
    labels[a] = 'Finish'
    focus.push(a)
  }
  const ghost: TableGhost = { coins, pawns: used > 0 ? [{ track: 'balance', index: balance - used }] : undefined }
  return { anchors, labels, local, ghost, focus: focus.length ? focus : undefined, hint: left > 0 && offices.length ? 'Click an office treasury to put a coin in it' : undefined }
}

// ───────────────────────── Chairman: consent to another advance ─────────────────────────
export function consentSpec(s: GameState, options: Action[]): TableSpec {
  const yes = firstIdx(options, (a) => a.type === 'consent')
  const no = firstIdx(options, (a) => a.type === 'refuse')
  const d = s.company.debt
  const anchors: Record<string, number> = {}
  const labels: Record<string, string> = {}
  if (yes >= 0 && d < 8) { anchors[debtAnchor(d + 1)] = yes; labels[debtAnchor(d + 1)] = 'Consent: +£5' }
  if (no >= 0) { anchors[debtAnchor(d)] = no; labels[debtAnchor(d)] = 'Refuse: Debt stays' }
  return { anchors, labels, focus: ['tracks.debt'], hint: 'Move the Debt pawn forward (consent) or leave it (refuse)' }
}

// ───────────────────────── Revenue: dividends on the Balance track ─────────────────────────
export interface DividendIn {
  s: GameState
  options: Action[]
  cost: number
  /** the selected count and the standing it would reach */
  n: number
  standingAfter: number
  enth: number | null
  /** previews a count in the panel (no longer used by the board: a click on the track pays) */
  select?: (n: number) => void
  commit: (n: number) => void
}
export function dividendSpec(i: DividendIn): TableSpec {
  const { s, cost, n } = i
  const bal = s.company.balance
  const counts = i.options.flatMap((a, idx) => (a.type === 'pay_dividends' ? [{ c: a.count as number, idx }] : [])).sort((a, b) => a.c - b.c)
  const step = counts.length > 14 ? Math.ceil(counts.length / 10) : 1
  const keep = (c: number, k: number) => k % step === 0 || c === n || c === i.enth || k === counts.length - 1
  const anchors: Record<string, number> = {}
  const labels: Record<string, string> = {}
  const local: Record<string, () => void> = {}
  // ONE click pays: the ring on the space where the Balance pawn would land IS the action (the undo toast takes it back); the panel's picker only previews
  counts.forEach(({ c, idx }, k) => {
    if (!keep(c, k)) return
    const a = balanceAnchor(bal - c * cost)
    if (a in anchors) return
    anchors[a] = idx
    labels[a] = c === 0 ? 'No dividends' : `Pay ${c} dividend${c === 1 ? '' : 's'} (£${c * cost})${c === i.enth ? ', Public Enthusiasm' : ''}`
    local[a] = () => i.commit(c)
  })
  const pawns: GhostPawn[] = []
  if (n > 0) {
    pawns.push({ track: 'balance', index: clamp(bal - n * cost, 0, 40) })
    if (i.standingAfter !== s.company.standing) pawns.push({ track: 'standing', index: i.standingAfter })
  }
  // frame every landing space of the Balance pawn (and the Standing spaces a Public Enthusiasm would move between)
  const focus = [...new Set(counts.map(({ c }) => balanceAnchor(bal - c * cost)))]
  if (i.enth !== null) focus.push(standingAnchor(s.company.standing), standingAnchor(s.company.standing + 1))
  return { anchors, labels, local, ghost: { coins: {}, pawns: pawns.length ? pawns : undefined }, focus, hint: 'Click the Balance track where you want the pawn: that many dividends are paid' }
}

// ───────────────────────── Revenue: Royal Protection ─────────────────────────
export interface RoyalIn {
  s: GameState
  options: Action[]
  choice: 'discard_royal_protection' | 'take_loans'
  debtAfter: number
  standingIfLoans: number
  standingIfDiscard: number
  loans: number
  /** previews a choice in the panel (the board no longer needs it: a click commits) */
  setChoice?: (c: 'discard_royal_protection' | 'take_loans') => void
  commit: (c: 'discard_royal_protection' | 'take_loans') => void
}
export function royalSpec(i: RoyalIn): TableSpec {
  const { s, choice } = i
  const d = s.company.debt
  const discard = firstIdx(i.options, (a) => a.type === 'discard_royal_protection')
  const loans = firstIdx(i.options, (a) => a.type === 'take_loans')
  const anchors: Record<string, number> = {}
  const labels: Record<string, string> = {}
  const local: Record<string, () => void> = {}
  const loanA = debtAnchor(i.debtAfter)
  const discA = i.debtAfter === d ? standingAnchor(s.company.standing) : debtAnchor(d)
  if (discard >= 0) {
    anchors[discA] = discard
    labels[discA] = 'Discard Royal Protection'
    local[discA] = () => i.commit('discard_royal_protection')
  }
  if (loans >= 0) {
    anchors[loanA] = loans
    labels[loanA] = `Take ${i.loans} loan${i.loans === 1 ? '' : 's'} (Debt ${i.debtAfter})`
    local[loanA] = () => i.commit('take_loans')
  }
  const pawns: GhostPawn[] = [{ track: 'balance', index: 0 }]
  const st = choice === 'take_loans' ? i.standingIfLoans : i.standingIfDiscard
  if (choice === 'take_loans' && i.debtAfter !== d) pawns.push({ track: 'debt', index: i.debtAfter })
  if (st !== s.company.standing) pawns.push({ track: 'standing', index: st })
  return { anchors, labels, local, ghost: { coins: {}, pawns }, focus: ['tracks.debt', 'tracks.standing'], hint: 'Click a space: that is your choice' }
}

// ───────────────────────── a treasury that pays for dice / ships ─────────────────────────
/** Coins lifted off an office treasury: click the treasury to take one more (wraps to the smallest offered amount). */
export function spendSpec(office: string, amounts: number[], value: number, setValue: (v: number) => void, extra?: Partial<TableSpec>): TableSpec | null {
  const rect = treasuryRect(office)
  const spot = treasurySpot(office)
  const box = treasuryBox(office)
  if (!rect || !spot || !box || amounts.length === 0) return null
  const sorted = [...amounts].sort((a, b) => a - b)
  const next = sorted.find((a) => a > value) ?? sorted[0]!
  return {
    anchors: { ...extra?.anchors, [rect]: -1 },
    labels: { ...extra?.labels, [rect]: next > value ? `Spend £${next}` : `Back to £${next}` },
    local: { ...extra?.local, [rect]: () => setValue(next) },
    ghost: { coins: {}, spend: { [spot]: value } },
    focus: extra?.focus ?? [`offices.${box}.card`, `offices.${box}.treasury`],
    hint: extra?.hint ?? 'Click the treasury to take another coin',
    also: extra?.also,
  }
}

// ───────────────────────── Manager of Shipping ─────────────────────────
/** Sea zones as targets. `cost` = coins lifted off the Shipping treasury for this purchase (null: a free ship, e.g. the Governor General's). */
export function shippingSpec(zoneOpts: { zone: string; idx: number }[], cost: number | null): TableSpec {
  const anchors: Record<string, number> = {}
  const labels: Record<string, string> = {}
  for (const z of zoneOpts) { anchors[zoneAnchor(z.zone)] = z.idx; labels[zoneAnchor(z.zone)] = cost ? `Place here (−£${cost})` : 'Place the ship here' }
  const zones = ['seaZones.W.tray', 'seaZones.S.tray', 'seaZones.E.tray']
  return {
    anchors, labels, ghost: { coins: {}, spend: cost ? { [treasurySpot('manager_of_shipping')!]: cost } : undefined },
    focus: cost ? ['offices.manager_of_shipping.treasury', ...zones] : zones,
    hint: zoneOpts.length ? 'Click a sea zone to place the ship' : undefined,
  }
}

/** Armies as targets (a regiment goes into the Army box on the board). */
export function armySpec(armyOpts: { army: string; idx: number }[]): TableSpec {
  const anchors: Record<string, number> = {}
  const labels: Record<string, string> = {}
  for (const a of armyOpts) { anchors[armyAnchor(a.army)] = a.idx; labels[armyAnchor(a.army)] = 'Regiment here' }
  return { anchors, labels, hint: 'Click an Army to add the regiment' }
}

// ───────────────────────── Governor General: where the tax goes ─────────────────────────
export function taxDestSpec(s: GameState, dests: string[], dest: string, setDest: (d: string) => void, also?: TableSpec['also']): TableSpec {
  const anchors: Record<string, number> = {}
  const labels: Record<string, string> = {}
  const local: Record<string, () => void> = {}
  const coins: Record<string, number> = {}
  const pawns: GhostPawn[] = []
  const focus: string[] = []
  for (const d of dests) {
    const a = d === 'balance' ? balanceAnchor(s.company.balance) : treasuryRect(d)
    if (!a) continue
    anchors[a] = -1
    labels[a] = d === dest ? '£2 goes here' : 'Send the £2 here'
    local[a] = () => setDest(d)
    if (d !== 'balance') focus.push(a.replace(/\.rect$/, ''))
  }
  if (dest === 'balance') pawns.push({ track: 'balance', index: clamp(s.company.balance + 2, 0, 40) })
  else { const sp = treasurySpot(dest); if (sp) coins[sp] = 2 }
  return { anchors, labels, local, ghost: { coins, pawns: pawns.length ? pawns : undefined }, also, focus: focus.length ? [balanceAnchor(s.company.balance), ...focus] : undefined }
}
