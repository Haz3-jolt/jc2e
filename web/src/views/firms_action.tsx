// firms_action: the Firm Investments step (rules p38-39). Every control selects one of the engine's own options.
import { useState } from 'preact/hooks'
import type { Action, FirmState, GameState, PlayerId } from '../../../engine/src/types.js'
import { Coins, Figure, Rule, Tok } from '../components/ArtKit.js'
import { Callout, Segmented } from '../components/ui.js'
import { playerName, gbp } from '../lib/format.js'
import { shipToken } from './art_ids.js'
import { registerView, type DecisionProps } from './registry.js'
import { FirmCard, Q, VIA_TEXT } from './firms_parts.js'
import { cardOptionPicks, matSpec } from './mat_targets.js'
import { useTableTargets } from './table_targets.js'
import {
  MAX_FIRM_SHARES, firmName, firmOf, fundingOf, mergePreview, prisonLoss, shipCost, shipLabel, sharesIn, vpPerShare, halvesLabel, VALUE_HALVES,
} from './firms_util.js'

type Via = 'share' | 'workshop'
let lastVia: Via | null = null
const A = (a: Action, k: string): unknown => (a as Record<string, unknown>)[k]

export interface FirmsIndex {
  pass: number
  form: Partial<Record<Via, number>>
  invest: Map<number, Partial<Record<Via, number>>>
  takeover: Map<number, number>
  merge: Map<number, number[]>
  fit: number[]
  buyback: number[]
  dissolve: number | undefined
}
/** Sorts the engine's options of a firms_action decision into the slots the view needs. */
export function indexFirmsOptions(options: Action[], me: PlayerId): FirmsIndex {
  const ix: FirmsIndex = { pass: -1, form: {}, invest: new Map(), takeover: new Map(), merge: new Map(), fit: [], buyback: [], dissolve: undefined }
  options.forEach((a, i) => {
    switch (a.type) {
      case 'pass': ix.pass = i; break
      case 'form_firm': ix.form[a.via as Via] = i; break
      case 'invest': {
        const m = ix.invest.get(Number(a.firm)) ?? {}
        m[a.via as Via] = i
        ix.invest.set(Number(a.firm), m)
        break
      }
      case 'takeover': ix.takeover.set(Number(a.firm), i); break
      case 'merge': {
        const partner = (a.firms as number[]).find((f) => f !== me)!
        ix.merge.set(partner, [...(ix.merge.get(partner) ?? []), i])
        break
      }
      case 'fit_ship': ix.fit.push(i); break
      case 'buyback': ix.buyback.push(i); break
      case 'dissolve': ix.dissolve = i; break
    }
  })
  return ix
}

function Workshop(p: { state: GameState; id: unknown }) {
  const e = p.state.enterprises[String(p.id)]
  return <>{e ? `${e.type[0]!.toUpperCase()}${e.type.slice(1)} workshop` : 'workshop'}</>
}

function FirmsAction(props: DecisionProps) {
  const { state, options, act, pending } = props
  const me = pending.player!
  const ix = indexFirmsOptions(options, me)
  // the shipyards you can fit a ship from lie on your mat: a ring on each card there
  useTableTargets(matSpec(cardOptionPicks(state, me, options, (a) => `Fit ${String(A(a, 'yard')).replace(/^ship:/, '')}`), 'Click a shipyard on your mat to fit its ship'))
  const myFirm = firmOf(state, me)
  const fund = fundingOf(state, me)
  const vias = (['share', 'workshop'] as Via[]).filter((v) => ix.form[v] !== undefined || [...ix.invest.values()].some((m) => m[v] !== undefined))
  // the chosen way to pay survives the re-render after each action (the view is rebuilt for every new pending), otherwise a second investment silently falls back to a Company share
  const [viaSel, setViaState] = useState<Via | null>(lastVia)
  const setVia = (v: Via) => { lastVia = v; setViaState(v) }
  const via: Via | null = viaSel && vias.includes(viaSel) ? viaSel : (vias[0] ?? null)
  const [panel, setPanel] = useState<string | null>(null)
  const [primarySel, setPrimarySel] = useState<Record<number, number>>({})
  const ctx = state.ctx as { actions?: number; cap?: number }
  const others = state.players.filter((p) => p.firm && p.id !== me).map((p) => p.firm!)
  const go = (i: number | undefined) => i !== undefined && i >= 0 && act(options[i]!)
  const wsOpt = via === 'workshop' ? (ix.form.workshop !== undefined ? options[ix.form.workshop] : [...ix.invest.values()].map((m) => m.workshop).filter((x) => x !== undefined).map((x) => options[x!])[0]) : undefined
  const wsId = wsOpt ? A(wsOpt, 'workshop') : undefined
  const costLine = via ? VIA_TEXT[via].what : ''

  return (
    <div class="fcc ak">
      <Q>Firm Investments: act or pass</Q>
      <p class="small muted fcc-lede">
        Deregulation lets families own firms that trade independently of the Company. Take actions in turn, in any order you like, and pass when you are done:
        the step ends once everyone passes in a row.
        {ctx.cap ? <> Actions used so far: <b>{ctx.actions ?? 0}</b> of {ctx.cap}.</> : null}
      </p>

      <div class="ak-figs" aria-label="What you can pay with">
        <Figure label="Cash"><Coins n={state.players[me]!.cash} size={18} /></Figure>
        <Figure label="Company shares to invest">{fund.weak ? 0 : fund.matureShares}</Figure>
        <Figure label="Workshops to flip">{fund.workshops}</Figure>
        <Figure label="Pieces available">{fund.pieces}</Figure>
      </div>
      {fund.weak ? <Callout tone="warn" icon="company_share">The Company is weak (Standing or Debt is on a lined space), so Company shares cannot be used to form or invest in firms. Workshops still can.</Callout> : null}
      {!fund.weak && fund.immatureShares > 0 ? <p class="small muted">{fund.immatureShares} of your Company share{fund.immatureShares === 1 ? ' was' : 's were'} created this turn and cannot be invested until next turn.</p> : null}

      {vias.length > 0 ? (
        <>
          <Rule>How you pay for an investment</Rule>
          {vias.length > 1 ? (
            <Segmented<Via> label="Pay with" value={via!} onChange={setVia} options={vias.map((v) => ({ value: v, label: VIA_TEXT[v].label }))} />
          ) : (
            <b>{VIA_TEXT[vias[0]!].label}</b>
          )}
          <p class="small muted fcc-via-what">{costLine}{via === 'workshop' && wsId ? <> The <b><Workshop state={state} id={wsId} /></b> will be used.</> : null}</p>
        </>
      ) : null}

      {myFirm ? (
        <>
          <Rule>Your firm</Rule>
          <FirmCard state={state} firm={myFirm} me={me}>
            <ShipActions state={state} options={options} ix={ix} go={go} />
            {ix.invest.get(me) ? <InvestBlock state={state} firm={myFirm} me={me} via={via} idx={via ? ix.invest.get(me)?.[via] : undefined} go={go} /> : null}
            {ix.dissolve !== undefined ? (
              panel === 'dissolve' ? (
                <DissolvePanel state={state} firm={myFirm} onConfirm={() => go(ix.dissolve)} onCancel={() => setPanel(null)} />
              ) : (
                <button class="btn ghost fcc-danger" onClick={() => setPanel('dissolve')}>Dissolve this firm…</button>
              )
            ) : null}
          </FirmCard>
        </>
      ) : null}

      {others.length > 0 ? (
        <>
          <Rule>{myFirm ? 'Other firms' : 'Firms you can join or take over'}</Rule>
          <div class="fcc-grid">
            {others.map((f) => {
              const inv = ix.invest.get(f.manager)
              const invIdx = via ? inv?.[via] : undefined
              const to = ix.takeover.get(f.manager)
              const mg = ix.merge.get(f.manager)
              const mine = sharesIn(f, me)
              return (
                <FirmCard key={f.manager} state={state} firm={f} me={me} compact>
                  {inv ? <InvestBlock state={state} firm={f} me={me} via={via} idx={invIdx} go={go} /> : null}
                  {to !== undefined ? (
                    panel === `takeover:${f.manager}` ? (
                      <TakeoverPanel state={state} firm={f} me={me} onConfirm={() => go(to)} onCancel={() => setPanel(null)} />
                    ) : (
                      <button class="btn" onClick={() => setPanel(`takeover:${f.manager}`)}>Hostile takeover…</button>
                    )
                  ) : null}
                  {mg ? (
                    panel === `merge:${f.manager}` ? (
                      <MergePanel
                        state={state} options={options} idxs={mg} me={me} partner={f.manager}
                        sel={primarySel[f.manager] ?? mg[0]!} onSel={(i) => setPrimarySel({ ...primarySel, [f.manager]: i })}
                        onConfirm={(i) => go(i)} onCancel={() => setPanel(null)}
                      />
                    ) : (
                      <button class="btn" onClick={() => setPanel(`merge:${f.manager}`)}>Merge with your firm…</button>
                    )
                  ) : null}
                </FirmCard>
              )
            })}
          </div>
        </>
      ) : null}

      {!myFirm && (ix.form.share !== undefined || ix.form.workshop !== undefined) ? (
        <>
          <Rule>Start a firm of your own</Rule>
          <div class="fcc-newfirm">
            <div>
              <b>Form a firm</b>
              <ul class="fcc-list small">
                <li>You pay by {via === 'workshop' ? 'flipping one of your workshops' : via === 'share' ? 'returning one of your Company shares' : 'returning a Company share or flipping a workshop'} (see above).</li>
                <li>£5 from the bank goes into your firm's London treasury; you become its manager with one share.</li>
                {state.crown ? <li>The Crown takes <b>3 promise cubes</b> from you for letting a private firm form (as many as you have).</li> : null}
                <li>Later you fit ships, secretly choose where to trade, and pay dividends. You also pay expenses every turn, so a firm with no ships and no trade will slowly drain.</li>
              </ul>
            </div>
            <button class="btn primary" disabled={!via || ix.form[via] === undefined} onClick={() => via && go(ix.form[via])}>Form a firm{via ? ` by ${via === 'workshop' ? 'flipping a workshop' : 'returning a share'}` : ''}</button>
          </div>
        </>
      ) : null}

      <div class="fcc-pass">
        <button class="btn big primary" onClick={() => go(ix.pass)}>Pass: I am done investing</button>
        <span class="small muted">If everyone passes in a row the step ends. You can still act if it comes back to you.</span>
      </div>
    </div>
  )
}

function InvestBlock(p: { state: GameState; firm: FirmState; me: PlayerId; via: Via | null; idx: number | undefined; go: (i: number | undefined) => void }) {
  const { state, firm: f, me, via, idx } = p
  const mine = sharesIn(f, me)
  return (
    <div class="fcc-act">
      <button class="btn primary" disabled={idx === undefined} onClick={() => p.go(idx)} title="The bank adds £5 to this firm's London treasury; you receive a firm share.">
        Invest £5{via ? ` by ${via === 'workshop' ? 'flipping a workshop' : 'returning a share'}` : ''}
      </button>
      <span class="small muted">
        {idx === undefined && via ? 'Not possible with that payment. ' : ''}
        You pay with a Company share or workshop, not cash: the bank adds £5 to the firm's London treasury. You get a firm share ({vpPerShare(f)} VP now){mine ? `, ${mine} already held` : ''}. {f.manager === me ? '' : `${playerName(state, f.manager)} must consent.`}
      </span>
    </div>
  )
}

function ShipActions(p: { state: GameState; options: Action[]; ix: FirmsIndex; go: (i: number) => void }) {
  const { state, options, ix } = p
  if (ix.fit.length === 0 && ix.buyback.length === 0) return null
  const owner = (id: string): PlayerId | null => state.enterprises[id]?.owner ?? null
  return (
    <div class="fcc-ships">
      {ix.fit.length > 0 ? (
        <div>
          <div class="fcc-subtitle">Fit a ship ({gbp(shipCost(state))} from your London treasury)</div>
          <div class="fcc-chips">
            {ix.fit.map((i) => {
              const y = String(A(options[i]!, 'yard'))
              const o = owner(y)
              return (
                <button key={i} class="btn" onClick={() => p.go(i)} title={o !== null && o !== options[i]!.player ? `${playerName(state, o)} must consent` : 'Your own shipyard: no consent needed'}>
                  <Tok k={shipToken(shipLabel(String(state.enterprises[y]?.ship ?? y)))} width={26} alt="" fallback={null} loading="eager" /> {shipLabel(String(state.enterprises[y]?.ship ?? y))}
                  <span class="muted small">{o === options[i]!.player ? 'yours' : playerName(state, o)}</span>
                </button>
              )
            })}
          </div>
          <p class="small muted">The ship leaves its shipyard to sail for the firm. The shipyard owner must consent unless it is yours.</p>
        </div>
      ) : null}
      {ix.buyback.length > 0 ? (
        <div>
          <div class="fcc-subtitle">Buy back a player-owned Company ship</div>
          <div class="fcc-chips">
            {ix.buyback.map((i) => {
              const n = String(A(options[i]!, 'ship'))
              const tired = state.ships[n]?.fatigued
              const o = owner(`ship:${n}`)
              return (
                <button key={i} class="btn" onClick={() => p.go(i)} title={`${o !== null && o !== options[i]!.player ? `${playerName(state, o)} must consent. ` : ''}The money goes to the Shipping office's treasury.`}>
                  <Tok k={shipToken(n, !!tired)} width={26} alt="" fallback={null} loading="eager" /> {n} <Coins n={tired ? 2 : 3} size={14} />
                  <span class="muted small">{tired ? 'fatigued, ' : ''}{o === null ? '' : playerName(state, o)}</span>
                </button>
              )
            })}
          </div>
          <p class="small muted">The firm pays £3 (£2 if the ship is fatigued) to the Shipping office; the Company loses that ship.</p>
        </div>
      ) : null}
    </div>
  )
}

function DissolvePanel(p: { state: GameState; firm: FirmState; onConfirm: () => void; onCancel: () => void }) {
  const loss = prisonLoss(p.firm)
  return (
    <Callout tone="bad" icon="company_share">
      <div>
        <b>Dissolve {firmName(p.state, p.firm.manager)}?</b>
        <ul class="fcc-list small">
          <li>Every share goes to Debtor's Prison, and each is worth −1 VP to its owner: {loss.map((l) => `${playerName(p.state, l.owner)} −${l.n}`).join(', ')}.</li>
          <li>Its ships return to their shipyards. The £{p.firm.london + p.firm.india} in its treasuries is lost.</li>
          <li>Workshops that were invested stay invested. Every shareholder must consent.</li>
        </ul>
        <div class="fcc-row">
          <button class="btn primary" onClick={p.onConfirm}>Propose dissolution</button>
          <button class="btn ghost" onClick={p.onCancel}>Keep the firm</button>
        </div>
      </div>
    </Callout>
  )
}

function TakeoverPanel(p: { state: GameState; firm: FirmState; me: PlayerId; onConfirm: () => void; onCancel: () => void }) {
  const total = p.firm.shares.length
  const mine = sharesIn(p.firm, p.me)
  const need = Math.floor(total / 2) + 1
  return (
    <Callout tone="warn" icon="military_affairs">
      <div>
        <b>Take over {firmName(p.state, p.firm.manager)}?</b>
        <ul class="fcc-list small">
          <li>You hold {mine} of its {total} shares and need more than half ({need}). Other shareholders are asked, largest holdings first, until a majority agrees or it becomes impossible.</li>
          <li>You become the manager and take all its ships, shares and cash. Its strategy resets. {playerName(p.state, p.firm.manager)} stops being the manager.</li>
          <li>You must not already manage a firm (you don't).</li>
        </ul>
        <div class="fcc-row">
          <button class="btn primary" onClick={p.onConfirm}>Ask for consent</button>
          <button class="btn ghost" onClick={p.onCancel}>Cancel</button>
        </div>
      </div>
    </Callout>
  )
}

function MergePanel(p: {
  state: GameState; options: Action[]; idxs: number[]; me: PlayerId; partner: PlayerId; sel: number; onSel: (i: number) => void; onConfirm: (i: number) => void; onCancel: () => void
}) {
  const a = p.options[p.sel]!
  const pv = mergePreview(p.state, a)
  const mine = firmOf(p.state, p.me)!
  const theirs = firmOf(p.state, p.partner)!
  return (
    <Callout tone="warn" icon="chairman">
      <div>
        <b>Merge your firm with {firmName(p.state, p.partner)}?</b>
        {p.idxs.length > 1 ? (
          <div class="fcc-row">
            <span class="small">The two firms are tied in Value; the surviving firm is run by</span>
            <Segmented<number> label="Surviving firm" value={p.sel} onChange={p.onSel} options={p.idxs.map((i) => ({ value: i, label: playerName(p.state, Number(A(p.options[i]!, 'primary'))) }))} />
          </div>
        ) : null}
        {pv ? (
          <ul class="fcc-list small">
            <li>The surviving firm is run by <b>{playerName(p.state, pv.primary)}</b> (the higher Value: {mine.valueIndex >= theirs.valueIndex ? mine.valueIndex + 1 : theirs.valueIndex + 1}, {halvesLabel(VALUE_HALVES[pv.valueIndex] ?? 0)} VP per share).</li>
            <li>It would have <b>{pv.shares}</b> of {MAX_FIRM_SHARES} shares, £{pv.london} London + £{pv.india} India, and {pv.ships} ship{pv.ships === 1 ? '' : 's'}.</li>
            {pv.excess > 0 ? <li>{pv.excess} excess share{pv.excess === 1 ? '' : 's'} go back to supply: {pv.drops.map((d) => playerName(p.state, d)).join(', ')}.</li> : null}
            <li>Every shareholder of both firms must consent.</li>
          </ul>
        ) : null}
        <div class="fcc-row">
          <button class="btn primary" onClick={() => p.onConfirm(p.sel)}>Propose merger</button>
          <button class="btn ghost" onClick={p.onCancel}>Cancel</button>
        </div>
      </div>
    </Callout>
  )
}

registerView('firms_action', (p) => ({
  node: <FirmsAction {...p} />,
  handled: p.options.map((_, i) => i),
}))
