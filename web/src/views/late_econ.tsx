// Revenue & Upkeep decisions: dividends, royal protection, upkeep.
import { useState } from 'preact/hooks'
import { DEBT, PRIZES, STANDING } from '../../../engine/src/data/index.js'
import type { Action, GameState, Pending } from '../../../engine/src/types.js'
import { Art } from '../components/Art.js'
import { Coins, Figure, Rule } from '../components/ArtKit.js'
import { Callout, Money, ValueSlider } from '../components/ui.js'
import { playerColor, playerName } from '../lib/format.js'
import { Recap, RevenuePreview, StandingTrack } from './late_shared.js'
import { dividendSpec, royalSpec, useTableTargets } from './table_targets.js'
import { dividendCounts, dividendPreview, enthusiasmCount, keepSummaries, royalPreview } from './late_logic.js'
import '../styles/views_late.css'

type P = { state: GameState; pending: Pending; options: Action[]; act: (a: Action) => boolean }
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`
const stName = (n: number) => (n === STANDING.failure ? 'F' : String(n))

// ───────────── dividends ─────────────
export function DividendsView({ state: s, pending, options, act }: P) {
  const cost = pending.data.cost as number
  const counts = dividendCounts(options)
  const exp = STANDING.expectations[s.company.standing] ?? 0
  const enth = enthusiasmCount(counts, cost, exp)
  const max = counts[counts.length - 1] ?? 0
  const [n, setN] = useState<number>(enth ?? 0)
  const pv = dividendPreview(s, cost, n)
  const chairman = pending.player as number
  const go = () => {
    const i = options.findIndex((o) => o.type === 'pay_dividends' && o.count === n)
    if (i >= 0) act(options[i]!)
  }
  // the Balance pawn's possible landing spaces are the hotspots; the selected count shows a ghost Balance (and Standing) pawn on the board
  useTableTargets(dividendSpec({
    s, options, cost, n, standingAfter: pv.standingAfter, enth,
    select: setN,
    commit: (c) => { const i = options.findIndex((o) => o.type === 'pay_dividends' && o.count === c); if (i >= 0) act(options[i]!) }, // one click on the Balance track pays
  }))
  const quick: { n: number; label: string }[] = [{ n: 0, label: 'No dividends' }]
  if (enth !== null) quick.push({ n: enth, label: `Public Enthusiasm (${enth})` })
  if (max > 0 && max !== enth) quick.push({ n: max, label: `Maximum (${max})` })
  const atTop = s.company.standing >= STANDING.max
  return (
    <div class="late dividends ak">
      <Recap state={s} phases={['revenue']} title="Revenue so far" max={8} />
      <p class="lead small muted">
        Each dividend pays every Company share <b>£1</b>, so one dividend costs the Company <b><Money n={cost} /></b> (it has {cost} share{cost === 1 ? '' : 's'}). The Company can afford up to <b>{max}</b>.
      </p>
      <div class="ak-figs">
        <Figure label="Balance"><Coins n={s.company.balance} size={18} /></Figure>
        <Figure label="Expectation"><Coins n={exp} size={18} /></Figure>
        <Figure label="Standing">{stName(s.company.standing)} of {STANDING.max}</Figure>
      </div>

      <div class="chips" role="group" aria-label="Quick choices">
        {quick.map((q) => <button key={q.label} type="button" class={`btn ${q.n === n ? 'on' : ''}`} aria-pressed={q.n === n} onClick={() => setN(q.n)}>{q.label}</button>)}
      </div>
      {counts.length > 2 ? <ValueSlider values={counts} value={n} onChange={setN} label="Dividends" format={(v) => String(v)} /> : null}

      <div class="divbig">
        <div class="n">{n} <small>dividend{n === 1 ? '' : 's'}, <Money n={pv.total} /> from the Balance</small></div>
        <div class="small muted">Balance after: <Money n={pv.balanceAfter} /></div>
      </div>

      <>
        <Rule>Who is paid</Rule>
        <table class="table">
          <tbody>
            {pv.payouts.map((r) => (
              <tr key={r.player} class={r.player === chairman ? 'me' : ''}>
                <th><span class="dot" style={{ '--pc': playerColor(s, r.player) }} /> {playerName(s, r.player)}{r.player === chairman ? ' (Chairman)' : ''}</th>
                <td class="small muted">{plural(r.shares, 'share')}</td>
                <td class="num">{n > 0 ? <b class="good">+<Money n={r.gets} /></b> : <span class="muted">£0</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </>

      <>
        <Rule>Standing</Rule>
        {n === 0 ? <div class="small muted">No dividends: Standing is unchanged. Money left in the Balance counts toward next turn's expectation.</div>
          : pv.enthusiasm ? <div class="small"><b class="good">Public Enthusiasm!</b> Total dividends <Money n={pv.total} /> beat the Expectation of <Money n={exp} />{atTop ? ', but Standing is already at the top.' : `: Standing rises ${stName(s.company.standing)} → ${stName(pv.standingAfter)}.`}</div>
            : <div class="small">Total <Money n={pv.total} /> does not beat the Expectation of <Money n={exp} />, so no Standing gain{enth !== null ? <> (you need {enth} dividend{enth === 1 ? '' : 's'} or more)</> : max > 0 ? ' with the dividends you can afford' : ''}.</div>}
        <StandingTrack from={s.company.standing} to={pv.standingAfter} />
      </>
      <div class="actions">
        <button type="button" class="btn primary big" onClick={go}>{n === 0 ? 'Pay no dividends' : `Pay ${plural(n, 'dividend')} (£${pv.total})`}</button>
      </div>
    </div>
  )
}

// ───────────── royal protection ─────────────
export function RoyalView({ state: s, pending, options, act }: P) {
  const loans = pending.data.loans as number
  const shortfall = pending.data.shortfall as number
  const rv = royalPreview(s, loans, DEBT.max)
  const [choice, setChoice] = useState<'discard_royal_protection' | 'take_loans'>('discard_royal_protection')
  const go = (c: 'discard_royal_protection' | 'take_loans' = choice) => {
    const i = options.findIndex((o) => o.type === c)
    if (i >= 0) act(options[i]!)
  }
  const drop = loans >= 3 ? 2 : 1
  useTableTargets(royalSpec({
    s, options, choice, loans, debtAfter: rv.debtAfter, standingIfLoans: rv.standingIfLoans, standingIfDiscard: rv.standingIfDiscard,
    setChoice, commit: go,
  }))
  return (
    <div class="late royal ak">
      <Recap state={s} phases={['revenue']} title="Revenue so far" max={6} />
      <p class="lead small muted">The Company cannot pay its Expenses. You are Chairman and hold the Royal Protection law: you may spend it to cancel the shortfall instead of borrowing.</p>
      <RevenuePreview state={s} />
      <Callout tone="warn" icon="company_share">Short by <b><Money n={shortfall} /></b>: that is <b>{plural(loans, 'emergency loan')}</b> (£5 each) if you do not use Royal Protection.</Callout>
      <div class="opt-grid" role="radiogroup" aria-label="How to cover the shortfall">
        <button type="button" role="radio" aria-checked={choice === 'discard_royal_protection'} class={`optcard ${choice === 'discard_royal_protection' ? 'on' : ''}`} onClick={() => setChoice('discard_royal_protection')}>
          <span class="t"><span>Discard Royal Protection</span><span class="radio" /></span>
          <span class="badge">{rv.failsIfDiscard ? 'Still risky' : 'Usually best'}</span>
          <ul>
            <li>No emergency loans: Debt stays at {s.company.debt}.</li>
            <li>The remaining expenses are cancelled and the Balance drops to £0.</li>
            <li>No Public Embarrassment Standing loss.</li>
            <li class="muted">The law is gone for good.</li>
          </ul>
        </button>
        <button type="button" role="radio" aria-checked={choice === 'take_loans'} class={`optcard ${choice === 'take_loans' ? 'on' : ''}`} onClick={() => setChoice('take_loans')}>
          <span class="t"><span>Take {plural(loans, 'loan')}</span><span class="radio" /></span>
          <ul>
            <li>Debt rises {s.company.debt} → {rv.debtAfter} (max {DEBT.max}); every Debt is an Expense each turn.</li>
            <li>Public Embarrassment: Standing −{drop}.</li>
            <li>The Balance still ends at £0.</li>
            <li class="muted">You keep Royal Protection for a later emergency.</li>
          </ul>
        </button>
      </div>
      <Callout tone={(choice === 'take_loans' ? rv.failsIfLoans : rv.failsIfDiscard) ? 'bad' : 'info'}>
        With the Balance at £0 the Company then misses its Expectation, so Standing falls by one more either way. Standing after this phase's checks:{' '}
        <b>{stName(choice === 'take_loans' ? rv.standingIfLoans : rv.standingIfDiscard)}</b> (now {stName(s.company.standing)}).
        {(choice === 'take_loans' ? rv.failsIfLoans : rv.failsIfDiscard) ? <b class="bad"> That would make the Company fail!</b> : null}
      </Callout>
      <StandingTrack from={s.company.standing} to={choice === 'take_loans' ? rv.standingIfLoans : rv.standingIfDiscard} />
      <div class="actions"><button type="button" class="btn primary big" onClick={() => go()}>{choice === 'take_loans' ? `Take ${plural(loans, 'loan')}` : 'Discard Royal Protection'}</button></div>
    </div>
  )
}

// ───────────── upkeep ─────────────
export function UpkeepView({ state: s, pending, options, act }: P) {
  const owed = pending.data.owed as number
  const cash = (pending.player !== null && pending.player !== undefined ? s.players[pending.player]?.cash : undefined) ?? (pending.data.cash as number) // live: the player may have traded since the decision was created
  const have = pending.data.have as number[]
  const sums = keepSummaries(options, have)
  const [pick, setPick] = useState<number>(sums[0]?.index ?? 0)
  const cur = sums.find((x) => x.index === pick) ?? sums[0]
  const total = have.reduce((n, h) => n + h, 0)
  return (
    <div class="late upkeep ak">
      <Recap state={s} phases={['upkeep']} title="Upkeep so far" max={4} only={/upkeep|leave prize/i} />
      <p class="lead small muted">
        Each family member on a prize costs upkeep every turn. You owe <b><Money n={owed} /></b>{cash < owed ? <> but have only <b><Money n={cash} /></b>, so some of them must leave. Each member who leaves takes their prize's Victory Points with them.</> : <> and have <b><Money n={cash} /></b>: you can keep everyone.</>}
      </p>
      <>
        <Rule>Your members on prizes</Rule>
        <div class="prize-rows">
          {have.map((h, i) => h > 0 ? (
            <div key={i} class="prize-row">
              <Art k={`board/prize_${i + 1}`} width={150} alt={`Prize ${i + 1}`} class="prize-art" fallback={<b>Prize {i + 1}</b>} />
              <span class="prize-row-t">
                <span><b>{h}</b> member{h === 1 ? '' : 's'}</span>
                <span class="small muted">upkeep {PRIZES[i]!.upkeep ? `£${PRIZES[i]!.upkeep} each` : 'free'}</span>
                <span class="small"><b class="num">{PRIZES[i]!.vp}</b> VP each</span>
              </span>
            </div>
          ) : null)}
        </div>
      </>
      <>
        <Rule>{sums.length > 1 ? 'Choose who stays' : 'Outcome'}</Rule>
        <div class="opt-grid" role="radiogroup" aria-label="Members to keep">
          {sums.map((r, k) => (
            <button key={r.index} type="button" role="radio" aria-checked={r.index === pick} class={`optcard ${r.index === pick ? 'on' : ''}`} onClick={() => setPick(r.index)}>
              <span class="t"><span>{r.lostMembers === 0 ? 'Keep everyone' : `Keep ${total - r.lostMembers} of ${total}`}</span><span class="radio" /></span>
              {k === 0 && sums.length > 1 ? <span class="badge">Keeps the most points</span> : null}
              <ul>
                <li>Pay <b><Money n={r.cost} /></b>, cash left <Money n={cash - r.cost} /></li>
                {r.lost.map((l, i) => l > 0 ? <li key={i} class="bad">{plural(l, 'member')} {l === 1 ? 'leaves' : 'leave'} Prize {i + 1}: −{l * PRIZES[i]!.vp} VP</li> : null)}
                {r.lostMembers === 0 ? <li class="good">No Victory Points lost</li> : <li><b>−{r.vpLost} VP</b> in total</li>}
              </ul>
            </button>
          ))}
        </div>
      </>
      {cur && cur.vpLost > 0 ? <Callout tone="bad" icon="company_share">You are losing {cur.vpLost} Victory Points because you cannot pay. Keep spare cash for Upkeep next time.</Callout> : null}
      <div class="actions"><button type="button" class="btn primary big" onClick={() => cur && act(options[cur.index]!)}>{cur && cur.cost > 0 ? `Pay £${cur.cost} and continue` : 'Continue'}</button></div>
    </div>
  )
}
