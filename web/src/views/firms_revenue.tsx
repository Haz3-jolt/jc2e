// firms_consent, firms_dividend, firms_emergency: consent requests, dividends and emergency measures (rules p38-42).
import { useState } from 'preact/hooks'
import type { Action, PlayerId } from '../../../engine/src/types.js'
import { Coins, Rule } from '../components/ArtKit.js'
import { Callout, ChoiceCard, ValueSlider } from '../components/ui.js'
import { gbp, playerColor, playerName } from '../lib/format.js'
import { FirmCard, Q, VIA_TEXT } from './firms_parts.js'
import { describeProposal, expensesOf, firmName, firmOf, mergePreview, prisonLoss, sharesIn, vpPerShare } from './firms_util.js'
import { registerView, type DecisionProps } from './registry.js'

// ───────────────────────────── consent ─────────────────────────────
function Consent(props: DecisionProps) {
  const { state, options, act, pending } = props
  const me = pending.player!
  const a = (pending.data as { proposal: Action }).proposal
  const t = describeProposal(state, a, me)
  const yes = options.findIndex((o) => o.type === 'consent')
  const no = options.findIndex((o) => o.type === 'refuse')
  const managers: number[] = a.type === 'merge' ? (a.firms as number[]) : a.type === 'emergency_merge' ? [Number(a.manager), Number(a.partner)] : [Number(a.firm ?? a.manager ?? a.player)]
  const firms = managers.map((m) => firmOf(state, m)).filter((f): f is NonNullable<typeof f> => !!f)
  return (
    <div class="fcc ak">
      <Q>Do you consent?</Q>
      <Callout tone={t.tone} icon="chairman">
        <div>
          <b>{t.title}</b>
          <ul class="fcc-list small">{t.lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
          {t.yours.length ? <div class="small"><b>For you:</b> {t.yours.join(' ')}</div> : null}
        </div>
      </Callout>
      {a.type === 'fit_ship' || a.type === 'buyback' ? null : <div class="fcc-grid">{firms.map((f) => <FirmCard key={f.manager} state={state} firm={f} me={me} compact />)}</div>}
      <div class="fcc-pass">
        <div class="fcc-row">
          <button class="btn big primary" disabled={yes < 0} onClick={() => act(options[yes]!)}>Consent</button>
          <button class="btn big" disabled={no < 0} onClick={() => act(options[no]!)}>Refuse</button>
        </div>
        <span class="small muted">Refusing cancels the proposal; nothing else changes.</span>
      </div>
    </div>
  )
}

// ───────────────────────────── dividends ─────────────────────────────
interface Plan { i: number; count: number; forgo: Record<string, number>; total: number }
function Dividend(props: DecisionProps) {
  const { state, options, act, pending } = props
  const me = pending.player!
  const f = firmOf(state, me)!
  const per = f.shares.length + 1
  const plans: Plan[] = options
    .flatMap((a, i): Plan[] => {
      if (a.type !== 'dividend') return []
      const forgo = (a.forgo ?? {}) as Record<string, number>
      const total = Number(a.count) * per - Object.values(forgo).reduce((n, v) => n + v, 0)
      return [{ i, count: Number(a.count), forgo, total }]
    })
    .sort((x, y) => x.total - y.total || x.count - y.count)
  // the sensible default is the biggest payout that needs nobody's consent
  const plain = plans.reduce((best, p, i) => (Object.keys(p.forgo).every((k) => Number(k) === me) && p.total >= (plans[best]?.total ?? -1) ? i : best), 0)
  const [sel, setSel] = useState<number | null>(null)
  const k = Math.min(sel ?? plain, plans.length - 1)
  const plan = plans[k]!
  const holders = [...new Set([...f.shares, me])].sort((x, y) => x - y)
  const pay = (p: PlayerId) => plan.count * (sharesIn(f, p) + (p === me ? 1 : 0)) - (plan.forgo[String(p)] ?? 0)
  const sails = f.strategy?.kind === 'sail'
  const forgoList = Object.entries(plan.forgo).filter(([p, v]) => v > 0 && Number(p) !== me)
  const ownSkip = plan.forgo[String(me)] ?? 0
  const leftover = f.india - plan.total
  const label = (p: Plan) => (p.count === 0 ? 'None' : `${p.count} dividend${p.count === 1 ? '' : 's'}${Object.keys(p.forgo).length ? ' (with skips)' : ''}`)
  return (
    <div class="fcc ak">
      <Q>Pay dividends from the India treasury (£{f.india})?</Q>
      <FirmCard state={state} firm={f} me={me} compact />
      <>
        <Rule right={<Coins n={plan.total} size={18} />}>How many dividends?</Rule>
        <p class="small muted">Each dividend pays £1 per share plus £1 extra to you as manager: <b>£{per}</b> from the India treasury (£{f.india}). Whatever you do not pay out moves to the London treasury and stays in the firm.</p>
        {plans.length > 1 ? (
          <ValueSlider values={plans.map((_, i) => i)} value={k} onChange={setSel} format={(v) => (plans[v]!.count === 0 ? 'None' : `£${plans[v]!.total}`)} label="Pay out" />
        ) : null}
        <div class="fcc-chips">
          {plans.map((p, i) => (
            <button key={p.i} class={`btn ${i === k ? 'primary' : ''}`} aria-pressed={i === k} onClick={() => setSel(i)}>{label(p)} <span class="small">= {gbp(p.total)}</span></button>
          ))}
        </div>
      </>
      <table class="fcc-table">
        <caption class="small muted">Who gets what</caption>
        <tbody>
          {holders.map((h) => (
            <tr key={h} style={{ '--pc': playerColor(state, h) }}>
              <td><i class="dot" /> {playerName(state, h)}{h === me ? ' (you, manager)' : ''}</td>
              <td class="num"><b>{gbp(Math.max(0, pay(h)))}</b></td>
            </tr>
          ))}
          <tr class="total"><td>Paid out in total</td><td class="num"><b>{gbp(plan.total)}</b></td></tr>
          <tr><td>Moves to London treasury</td><td class="num">{gbp(leftover)}</td></tr>
        </tbody>
      </table>
      {ownSkip > 0 ? (
        <Callout tone="info" icon="chairman">
          <div>This plan pays the treasury out in full because you, as a shareholder, skip £{ownSkip} of your own share payments (rules p42). Nobody else needs to agree.</div>
        </Callout>
      ) : null}
      {forgoList.length ? (
        <Callout tone="warn" icon="chairman">
          <div>This plan pays the treasury out in full by asking {forgoList.map(([p, v]) => `${playerName(state, Number(p))} to skip £${v}`).join(' and ')}. They are asked next and may refuse, in which case you choose again.</div>
        </Callout>
      ) : null}
      <Callout tone={plan.total === 0 && sails ? 'bad' : 'info'} icon="social">
        <div>
          The total paid, <b>{gbp(plan.total)}</b>, becomes your firm's dividend marker: every shareholder's special retirement can spend up to that much.
          {plan.total === 0 && sails ? ' A firm that sailed but paid nothing is disreputable and gives no special retirements.' : ''}
        </div>
      </Callout>
      <div class="fcc-pass">
        <button class="btn big primary" onClick={() => act(options[plan.i]!)}>
          {plan.count === 0 ? 'Pay no dividend' : `Pay ${gbp(plan.total)} in dividends`}
        </button>
      </div>
    </div>
  )
}

// ───────────────────────────── emergency ─────────────────────────────
function Emergency(props: DecisionProps) {
  const { state, options, act, pending } = props
  const me = pending.player!
  const f = firmOf(state, me)!
  const d = pending.data as { expenses: number; available: number }
  const short = Math.max(0, d.expenses - d.available)
  const needed = Math.ceil(short / 5)
  const ex = expensesOf(state, f)
  const invests = options.flatMap((a, i) => (a.type === 'emergency_invest' ? [{ i, who: Number(a.investor), via: a.via as 'share' | 'workshop' }] : []))
  const merges = options.flatMap((a, i) => (a.type === 'emergency_merge' ? [{ i, partner: Number(a.partner), primary: Number(a.primary), a }] : []))
  const dissolve = options.findIndex((a) => a.type === 'dissolve_firm')
  const loss = prisonLoss(f)
  return (
    <div class="fcc ak">
      <Q>Your firm cannot pay its expenses</Q>
      <Callout tone="bad" icon="company_share">
        <div>
          It owes <b>£{d.expenses}</b> (£{ex.ships} for ships, £{ex.shares} for shares or Value) and has <b>£{d.available}</b>: <b>£{short}</b> short.
          Without help it must be dissolved.
        </div>
      </Callout>
      <FirmCard state={state} firm={f} me={me} compact />
      {invests.length ? (
        <>
          <Rule>{`Emergency investments (about ${needed} needed)`}</Rule>
          <p class="small muted">Anyone may invest £5 from the bank, paying as in a normal investment. Each one lowers the firm's Value by a space (now {vpPerShare(f)} VP per share), and cash left over after expenses is lost. The investor gets a new firm share.</p>
          <div class="fcc-grid">
            {invests.map((v) => (
              <ChoiceCard
                key={v.i}
                title={`${v.who === me ? 'You invest' : `${playerName(state, v.who)} invests`} £5`}
                cost="Value −1"
                sub={`${VIA_TEXT[v.via].label}. ${v.who === me ? 'No consent needed.' : `${playerName(state, v.who)} must agree.`}`}
                onClick={() => act(options[v.i]!)}
              />
            ))}
          </div>
        </>
      ) : null}
      {merges.length ? (
        <>
          <Rule>Emergency merger</Rule>
          <p class="small muted">Merge with a firm that can pay its own expenses; the merged firm then pays yours. All shareholders must agree.</p>
          <div class="fcc-grid">
            {merges.map((m) => {
              const pv = mergePreview(state, { type: 'merge', player: me, firms: [me, m.partner], primary: m.primary, drops: m.a.drops })
              return (
                <ChoiceCard
                  key={m.i}
                  title={`Merge with ${firmName(state, m.partner)}`}
                  cost={pv ? `${pv.shares} shares` : ''}
                  sub={`Run by ${playerName(state, m.primary)}${pv ? `, £${pv.london + pv.india} in treasuries, ${pv.ships} ship${pv.ships === 1 ? '' : 's'}` : ''}`}
                  onClick={() => act(options[m.i]!)}
                />
              )
            })}
          </div>
        </>
      ) : null}
      {dissolve >= 0 ? (
        <>
          <Rule>Or give up</Rule>
          <ChoiceCard
            tone="danger"
            title="Dissolve the firm"
            cost="−1 VP per share"
            sub={`Shares go to Debtor's Prison (${loss.map((l) => `${playerName(state, l.owner)} −${l.n}`).join(', ')}). Ships return to their yards and the cash is lost.`}
            onClick={() => act(options[dissolve]!)}
          />
        </>
      ) : null}
    </div>
  )
}

registerView('firms_consent', (p) => ({ node: <Consent {...p} />, handled: p.options.map((_, i) => i) }))
registerView('firms_dividend', (p) => ({ node: <Dividend {...p} />, handled: p.options.map((_, i) => i) }))
registerView('firms_emergency', (p) => ({ node: <Emergency {...p} />, handled: p.options.map((_, i) => i) }))
