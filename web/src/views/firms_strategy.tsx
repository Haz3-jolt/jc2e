// firms_strategy: the secret Firm Strategy card (rules p40): a sea zone and a cash bid, or Hobnob.
import { useState } from 'preact/hooks'
import { shipsInZoneWithChina } from '../../../engine/src/mech/world.js'
import type { Action, SeaZone } from '../../../engine/src/types.js'
import { CardFace, Coins, Rule } from '../components/ArtKit.js'
import { openCardViewer } from '../components/CardViewer.js'
import { familyOf } from '../lib/cardfaces.js'
import { Callout, OddsBar, ValueSlider } from '../components/ui.js'
import { playerName } from '../lib/format.js'
import { canSeePrivate, session } from '../session.js'
import { FirmCard, Q } from './firms_parts.js'
import { ZONES, expensesOf, firmOf, firmShipNames, zoneInfo } from './firms_util.js'
import { registerView, type DecisionProps } from './registry.js'

const ZONE_LIST: SeaZone[] = ['W', 'S', 'E']

function Strategy(props: DecisionProps) {
  const { state, options, act, pending } = props
  const me = pending.player!
  const f = firmOf(state, me)!
  const visible = canSeePrivate(session.get(), me)
  const hobnobIdx = options.findIndex((a) => a.type === 'hobnob')
  const sails = options.flatMap((a, i) => (a.type === 'sail' ? [{ i, zone: a.zone as SeaZone, bid: Number(a.bid) }] : []))
  const zones = ZONE_LIST.filter((z) => sails.some((s) => s.zone === z))
  const [mode, setMode] = useState<'sail' | 'hobnob'>(sails.length ? 'sail' : 'hobnob')
  const [zoneSel, setZone] = useState<SeaZone | null>(null)
  const [bidSel, setBid] = useState<number | null>(null)
  if (!visible) {
    return (
      <Callout tone="info" icon="eic_seal">
        <div>This is {playerName(state, me)}'s secret choice. Hand the device over; nothing is shown until they take it.</div>
      </Callout>
    )
  }
  const zone = zoneSel && zones.includes(zoneSel) ? zoneSel : zones[0]
  const bids = zone ? sails.filter((s) => s.zone === zone).map((s) => s.bid).sort((a, b) => a - b) : []
  const bid = bidSel !== null && bids.includes(bidSel) ? bidSel : (bids.includes(Math.min(3, f.london)) ? Math.min(3, f.london) : (bids[0] ?? 0))
  const chosen = mode === 'sail' && zone ? sails.find((s) => s.zone === zone && s.bid === bid) : undefined
  const ex = expensesOf(state, f)
  const fam = familyOf(state, me)
  const ships = firmShipNames(state, me).length
  const left = f.london - (mode === 'sail' ? bid : 0)
  const lock = () => {
    const i = mode === 'sail' ? chosen?.i : hobnobIdx
    if (i !== undefined && i >= 0) act(options[i] as Action)
  }
  return (
    <div class="fcc ak">
      <Q>Choose your firm's secret strategy</Q>
      <Callout tone="warn" icon="eic_seal">
        <div>
          <b>Secret choice.</b> Only {playerName(state, me)} should be looking. Others only learn that you chose; your zone and bid are revealed when that Presidency starts its Operations (the card stays face down, the bid is shown).
        </div>
      </Callout>
      <FirmCard state={state} firm={f} me={me} compact />

      <Rule>Your Firm Strategy card</Rule>
      <div class="fcc-strat">
        {ZONE_LIST.map((z) => {
          const ok = zones.includes(z)
          const sel = mode === 'sail' && zone === z
          return (
            <CardFace key={z} id={`firm_${fam}_${z.toLowerCase()}`} width={84} viewLink={false} label={`${ZONES[z].sea} strategy`} selected={sel} dim={!ok}
              onSelect={ok ? () => { setMode('sail'); setZone(z) } : undefined} caption={<span class={sel ? 'fcc-strat-on' : ''}>{ZONES[z].short}</span>} />
          )
        })}
        <CardFace id={`firm_${fam}_hobnob`} width={84} viewLink={false} label="Hobnob strategy" selected={mode === 'hobnob'} dim={hobnobIdx < 0}
          onSelect={hobnobIdx >= 0 ? () => setMode('hobnob') : undefined} caption={<span class={mode === 'hobnob' ? 'fcc-strat-on' : ''}>Hobnob</span>} />
      </div>
      <button type="button" class="ak-view" onClick={() => openCardViewer([...ZONE_LIST.map((z) => `firm_${fam}_${z.toLowerCase()}`), `firm_${fam}_hobnob`], 0, 'Firm Strategy cards')}>Read the four cards full size</button>
      {sails.length === 0 ? <Callout tone="info" icon="shipping">Your firm has no ships, and a firm needs at least one to trade, so it can only Hobnob this turn.</Callout> : null}

      {mode === 'sail' && sails.length > 0 ? (
        <>
          {zone ? (
            <>
              <Rule>{`${ZONES[zone].sea}, ${ZONES[zone].presidency}`}</Rule>
              <p class="small">{(() => { const info = zoneInfo(state, zone); const n = shipsInZoneWithChina(state, zone); return `Home port ${info.homePort}${info.portClosed ? ' (closed: no trade possible until it opens)' : ''}. ${n} Company ship${n === 1 ? '' : 's'} there.` })()}</p>
              <p class="small muted">Your ships are treated as being in this sea if a storm strikes, so pick one that is quiet. The trade happens at the start of that Presidency's Operations; the home port must be open.</p>
            </>
          ) : null}

          <>
          <Rule right={<Coins n={bid} size={18} />}>How much will you spend on the attempt?</Rule>
            {bids.length > 1 ? (
              <ValueSlider values={bids} value={bid} onChange={setBid} format={(v) => `£${v}`} label="Bid" />
            ) : (
              <b>Bid £{bid}</b>
            )}
            <OddsBar dice={bid} />
            <ul class="fcc-list small">
              <li>You roll one die per £ bid. One or more 1s or 2s is a success and lets you fill up to {ships + 1} order{ships + 1 === 1 ? '' : 's'} (ships plus one).</li>
              <li>You only get <b>one</b> attempt this turn, and the bid goes to the bank whether it works or not.</li>
              <li>Each full £6 you earn moves your Value marker up one space.</li>
            </ul>
          </>
        </>
      ) : null}

      {mode === 'hobnob' ? (
        <Callout tone="info" icon="social">
          <div>
            <b>Hobnob:</b> the firm does not trade and pays no dividends, and nothing is bid. It still pays expenses, but it keeps its previous dividend marker, so shareholders can still make a special retirement based on it.
          </div>
        </Callout>
      ) : null}

      <div class={`fcc-expenses ${left + f.india < ex.total ? 'warn' : ''}`}>
        After {mode === 'sail' ? `a £${bid} bid` : 'hobnobbing'} the London treasury holds <b>£{left}</b> (India: £{f.india}). Expenses at the start of Revenue will be <b>£{ex.total}</b> ({ex.ships} for ships, {ex.shares} for shares or Value).
        {left + f.india < ex.total ? ' Unless the trade earns enough, you will need an emergency investment or the firm will be dissolved.' : ''}
      </div>

      <div class="fcc-pass">
        <button class="btn big primary" disabled={mode === 'sail' && !chosen} onClick={lock}>
          Lock in: {mode === 'sail' && zone ? `${ZONES[zone].sea}, £${bid}` : 'Hobnob'}
        </button>
        <span class="small muted">This cannot be changed afterwards.</span>
      </div>
    </div>
  )
}

registerView('firms_strategy', (p) => ({
  node: <Strategy {...p} />,
  handled: canSeePrivate(session.get(), p.pending.player!) ? p.options.map((_, i) => i) : [],
}))
