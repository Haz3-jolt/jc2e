// Chairman: borrow (Debt) and allocate the Company Balance across office treasuries; consent to extra Debt.
// Everything here is selection among engine options: `allocate{office,amount}`, `seek_debt`, `done`, `consent`, `refuse`.
// The allocation form is a PLAN (per-office amounts that must sum to the Balance) that is played out as a sequence of the
// engine's own `allocate` options (largest offered amount first) when the player confirms.
import { useState } from 'preact/hooks'
import { DEBT } from '../../../engine/src/data/index.js'
import { allShipsCount } from '../../../engine/src/mech/world.js'
import { sharesOf, totalShares } from '../../../engine/src/mech/basic.js'
import type { Action, GameState, OfficeId } from '../../../engine/src/types.js'
import { Coins, Figure, Medal, OfficeHead, Rule } from '../components/ArtKit.js'
import { TrackStrip } from '../components/TrackStrip.js'
import { Callout, Meter } from '../components/ui.js'
import { officeName } from '../lib/format.js'
import { act as actNow, batch, session } from '../session.js'
import { commitNote } from '../lib/autoadvance.js'
import { registerView, where } from './registry.js'
import { officeIcon } from './art_ids.js'
import { Who } from './ops_common.js'
import { BoardSpec } from './table_board.js'
import { chairmanSpec, consentSpec, useTableTargets } from './table_targets.js'

const OFFICE_USE: Record<string, string> = {
  director_of_trade: 'Special Envoy dice (£1 = 1 die), then moves writers and ships',
  governor_general: 'Govern checks (£1 = 1 die)',
  manager_of_shipping: 'Leases (£2), fits (£3) and buys (£5) ships; must spend down to £2',
  president_bombay: 'Trade checks (£1 = 1 die) that earn the Balance, and local alliances',
  president_madras: 'Trade checks (£1 = 1 die) that earn the Balance, and local alliances',
  president_bengal: 'Trade checks (£1 = 1 die) that earn the Balance, and local alliances',
}
const sumPlan = (p: Record<string, number>) => Object.values(p).reduce((a, b) => a + b, 0)
/** One coin more for `office`; `full` = that was the last coin of the Balance (the split then pays out by itself). */
export function placeCoin(eff: Record<string, number>, office: string, balance: number): { plan: Record<string, number>; full: boolean } {
  const plan = { ...eff, [office]: (eff[office] ?? 0) + 1 }
  return { plan, full: sumPlan(plan) >= balance }
}
/** "Paid out £12: Madras £5, Bengal £4, Shipping £3": the undo toast's words for a whole allocation. */
export function allocationNote(plan: Record<string, number>): string {
  const parts = Object.entries(plan).filter(([, v]) => v > 0).map(([o, v]) => `${officeName(o).replace(/^President of /, '').replace(/^Manager of /, '').replace(/^Director of /, '')} £${v}`)
  return `Paid out £${sumPlan(plan)}: ${parts.join(', ')}`
}

/** Play a plan out through the engine's own `allocate` options (always picking an offered amount <= what is still needed). */
export function runAllocation(plan: Record<string, number>, finish: boolean, act: (a: Action) => boolean = actNow): void {
  // one click of the UI = several engine actions: batched so that a single Undo takes the whole allocation back
  batch(() => runAllocationSteps(plan, finish, act))
}
function runAllocationSteps(plan: Record<string, number>, finish: boolean, act: (a: Action) => boolean): void {
  for (const office of Object.keys(plan)) {
    let need = plan[office] ?? 0
    while (need > 0) {
      const best = session
        .get()
        .options.filter((a) => a.type === 'allocate' && a.office === office && (a.amount as number) <= need)
        .sort((a, b) => (b.amount as number) - (a.amount as number))[0]
      if (!best || !act(best)) return
      need -= best.amount as number
    }
  }
  if (finish) {
    const done = session.get().options.find((a) => a.type === 'done')
    if (done) act(done)
  }
}

/** Spread `balance` over the staffed offices as evenly as possible (earlier offices get the remainder). */
export function evenSplit(offices: string[], balance: number, staffed: (o: string) => boolean): Record<string, number> {
  const targets = offices.filter(staffed)
  const use = targets.length ? targets : offices
  const out: Record<string, number> = {}
  use.forEach((o, i) => (out[o] = Math.floor(balance / use.length) + (i < balance % use.length ? 1 : 0)))
  return out
}

/** Mirrors the engine's Revenue expenses (Debt, Army officers + regiments, ships in sea zones). Kept local: importing phases/revenue.js here creates an import cycle in the browser bundle. */
function companyExpenses(s: GameState): { debt: number; armies: number; ships: number; total: number } {
  const has = (l: string) => s.company.passedLaws.includes(l)
  const debt = s.company.debt * (has('law_company_aids_government') ? 2 : 1)
  let armies = 0
  for (const a of Object.values(s.armies)) for (const pc of a.pieces) if (pc.kind === 'officer' || (pc.kind === 'regiment' && !has('law_sepoy_recruitment'))) armies++
  const ships = allShipsCount(s)
  return { debt, armies, ships, total: debt + armies + ships }
}

function ChairmanAction(p: { state: GameState; options: Action[]; data: { freeAdvancesLeft?: number }; act: (a: Action) => boolean }) {
  const { state: s, options, act } = p
  const offices = [...new Set(options.filter((a) => a.type === 'allocate').map((a) => a.office as string))]
  const [plan, setPlan] = useState<Record<string, number>>({})
  const balance = s.company.balance
  // clamp the plan to the Balance (it can only shrink through undo)
  let used = 0
  const eff: Record<string, number> = {}
  for (const o of offices) {
    eff[o] = Math.min(plan[o] ?? 0, balance - used)
    used += eff[o]!
  }
  const left = balance - used
  const set = (o: string, v: number) => setPlan({ ...eff, [o]: Math.max(0, Math.min(v, (eff[o] ?? 0) + left)) })

  const seekIdx = options.findIndex((a) => a.type === 'seek_debt')
  const doneIdx = options.findIndex((a) => a.type === 'done')
  const free = p.data.freeAdvancesLeft ?? 0
  const debt = s.company.debt
  const aids = s.company.passedLaws.includes('law_company_aids_government') ? 2 : 1
  const ex = companyExpenses(s)
  const total = totalShares(s)
  const who = s.chairman
  const need = Math.floor(total / 2) + 1
  const staffed = (o: string) => s.offices[o as OfficeId].holder !== null
  const canConfirm = offices.length > 0 && balance > 0 && left === 0
  // the board is the primary control: debt pawn space (borrow), each office treasury (put a coin in), the Balance pawn (pay out); ghost coins show the plan
  // Placing the LAST coin of the Balance pays everything out and finishes by itself (no confirm: the undo toast takes the whole split back); the Balance pawn does it at once for a plan made with the sliders
  const payNow = (plan: Record<string, number>) => { commitNote(allocationNote(plan)); runAllocation(plan, true, act) }
  const addCoin = (o: string) => {
    const r = placeCoin(eff, o, balance)
    if (r.full) payNow(r.plan)
    else setPlan(r.plan)
  }
  useTableTargets(chairmanSpec({ s, options, eff, left, free, add: addCoin, take: (o) => set(o, (eff[o] ?? 0) - 1), payOut: () => payNow(eff) }))

  return (
    <div class="ops-view ak">
      <OfficeHead office="chairman" title="Chairman">
        <div class="ak-figs">
          <Figure label="Company Balance" tone={balance > 0 ? 'warn' : 'good'}><Coins n={balance} size={20} /></Figure>
          <Figure label="Debt" tone={debt >= DEBT.lined[0]! ? 'bad' : undefined}>{debt} / {DEBT.max}</Figure>
          <Figure label="Expenses due"><Coins n={ex.total} size={18} /></Figure>
        </div>
        <span class="ev-note">{left > 0 ? `£${left} still to allocate` : balance > 0 ? 'Allocation fully planned' : 'Nothing to allocate'}. Expenses: Debt {ex.debt}, Army {ex.armies}, ships {ex.ships}</span>
      </OfficeHead>

      {seekIdx >= 0 ? (
        <>
          <Rule>Raise money</Rule>
          <div class="ops-seek">
            <div class="ops-seek-main">
              <b>Seek Debt: +£5 to the Balance now</b>
              <div class="small muted">
                {free > 0
                  ? `${free} free advance${free === 1 ? '' : 's'} left this turn. `
                  : `Further advances need the Court's consent (you plus others holding more than half of the ${total} shares: ${need}+ needed, you hold ${who !== null ? sharesOf(s, who) : 0}). If they refuse, no more Debt this turn. `}
                Each Debt costs the Company £{aids} in expenses every turn until repaid, and at the end of the turn Debt is repaid by turning Stock Exchange family members into new Company shares.
              </div>
            </div>
            <TrackStrip k="board/track_debt" label={`Company Debt ${debt} of ${DEBT.max}; borrowing moves it to ${Math.min(DEBT.max, debt + 1)}`} markers={[{ at: debt, label: String(debt) }, ...(debt < DEBT.max ? [{ at: debt + 1, ghost: true }] : [])]} crop={[0, 64, 1400, 236]} />
            <button class="btn" onClick={() => act(options[seekIdx]!)}>
              <Coins n={5} size={18} label={false} /> {free > 0 ? 'Borrow £5' : 'Ask the Court for £5'}
            </button>
          </div>
        </>
      ) : debt >= DEBT.max ? (
        <Callout tone="warn" icon="company_share">Debt is at the end of the track: no more borrowing.</Callout>
      ) : balance > 0 ? (
        <Callout tone="info" icon="chairman">The Court has refused further Debt this turn.</Callout>
      ) : null}

      {offices.length > 0 ? (
        <>
          <Rule right={<>£{left} to allocate</>}>Allocate the Balance</Rule>
          <div class="alloc-top">
            <div class={`alloc-counter ${left === 0 ? 'ok' : ''}`} aria-live="polite">
              <b>£{left}</b> to allocate <span class="muted">of £{balance}</span>
            </div>
            <span class="grow" />
            <button class="btn" onClick={() => setPlan(evenSplit(offices, balance, staffed))}>Spread evenly</button>
            <button class="btn ghost" onClick={() => setPlan({})}>Clear</button>
          </div>
          <div class="alloc-rows">
            {offices.map((o) => {
              const off = s.offices[o as OfficeId]
              const v = eff[o] ?? 0
              return (
                <div class={`alloc-row ${v > 0 ? 'on' : ''}`} key={o}>
                  <Medal icon={officeIcon(o)} size={44} title={officeName(o)} />
                  <div class="alloc-name">
                    <b>{officeName(o)}</b>
                    <span class="small">{off.holder === null ? <span class="vacant">vacant</span> : <Who s={s} id={off.holder} />}, treasury £{off.treasury}</span>
                    <span class="small muted">{OFFICE_USE[o] ?? ''}</span>
                  </div>
                  <div class="alloc-ctl">
                    <button class="btn step" aria-label={`Less for ${officeName(o)}`} disabled={v <= 0} onClick={() => set(o, v - 1)}>−</button>
                    <input type="range" min={0} max={balance} step={1} value={v} aria-label={`Allocate to ${officeName(o)}`} aria-valuetext={`£${v}`} onInput={(e) => set(o, Number((e.currentTarget as HTMLInputElement).value))} />
                    <button class="btn step" aria-label={`More for ${officeName(o)}`} disabled={left <= 0} onClick={() => addCoin(o)}>+</button>
                    <output class="alloc-v">{v > 0 ? <Coins n={v} size={16} /> : '£0'}</output>
                  </div>
                  <div class="alloc-after small muted">{v > 0 ? `treasury £${off.treasury} → £${off.treasury + v}` : ''}{v > 0 && off.holder === null ? ', nobody to spend it' : ''}</div>
                </div>
              )
            })}
          </div>
          <div class="ops-actions">
            <button class="btn primary big" disabled={!canConfirm} onClick={() => payNow(eff)}>
              {canConfirm ? `Pay out £${balance} and finish` : left > 0 ? `£${left} to place: the last coin pays out` : 'Nothing to allocate'}
            </button>
            {used > 0 && left > 0 ? (
              <button class="btn" onClick={() => { setPlan({}); runAllocation(eff, false, act) }}>Pay out £{used} now, keep planning</button>
            ) : null}
          </div>
          <div class="small muted">The whole Balance must be handed out now. Expenses are paid at Revenue from what trade earns the Balance later this turn; a shortfall forces emergency loans and costs Standing.</div>
        </>
      ) : null}

      {doneIdx >= 0 && !canConfirm ? (
        <div class="ops-actions">
          <button class="btn primary big" onClick={() => act(options[doneIdx]!)}>{balance > 0 ? 'Finish (no office can take money)' : 'Finish: the Balance is allocated'}</button>
        </div>
      ) : null}
    </div>
  )
}

registerView('ops_chairman_action', ({ state, pending, options, act }) => ({
  node: <ChairmanAction state={state} options={options} data={pending.data as { freeAdvancesLeft?: number }} act={act} />,
  handled: where(options, (a) => a.type === 'allocate' || a.type === 'seek_debt' || a.type === 'done'),
}))

// ───────────────────────── consent ─────────────────────────
interface ConsentCtx { yes: number; no: number; queue: number[] }
registerView('ops_chairman_consent', ({ state: s, pending, options, act }) => {
  const d = pending.data as { chairman: number; shares: number; debt: number }
  const total = totalShares(s)
  const k = ((s.ctx as { sub?: { consent?: ConsentCtx } }).sub?.consent) ?? null
  const yes = k?.yes ?? 0
  const need = Math.floor(total / 2) + 1
  const aids = s.company.passedLaws.includes('law_company_aids_government') ? 2 : 1
  const iC = options.findIndex((a) => a.type === 'consent')
  const iR = options.findIndex((a) => a.type === 'refuse')
  return {
    node: (
      <div class="ops-view ak">
        <BoardSpec spec={consentSpec(s, options)} />
        <OfficeHead office="chairman" title="The Chairman wants a fourth advance">
          <div class="ak-figs">
            <Figure label="Chairman"><Who s={s} id={d.chairman} /></Figure>
            <Figure label="Your votes">{d.shares}</Figure>
            <Figure label="Consent so far" tone={yes >= need ? 'good' : undefined}>{yes} / {total}</Figure>
          </div>
          <span class="ev-note">{need} of {total} shares are needed.</span>
        </OfficeHead>
        <Meter value={yes} max={total} tone="ok" label={`${yes} of ${total} shares consent`} />
        <Callout tone="warn" icon="company_share">
          The Chairman has already borrowed three times this turn. A fourth advance (Debt {d.debt} → {Math.min(8, d.debt + 1)}) adds <b>£5 to the Balance now</b>, but costs the Company <b>£{aids} more in expenses every turn</b> and
          is repaid by creating new Company shares. If expenses cannot be paid, the Company takes emergency loans and loses Standing.
        </Callout>
        <div class="ops-choices">
          <button class="choicecard" onClick={() => iC >= 0 && act(options[iC]!)}>
            <span class="cc-title">Consent</span>
            <span class="cc-cost"><Coins n={5} size={16} label={false} /></span>
            <span class="cc-sub">Let the Chairman borrow another £5. Counts {d.shares} share{d.shares === 1 ? '' : 's'} toward the majority.</span>
          </button>
          <button class="choicecard" onClick={() => iR >= 0 && act(options[iR]!)}>
            <span class="cc-title">Refuse</span>
            <span class="cc-sub">If a majority cannot be reached, no more Debt this turn.</span>
          </button>
        </div>
      </div>
    ),
    handled: where(options, (a) => a.type === 'consent' || a.type === 'refuse'),
  }
})
