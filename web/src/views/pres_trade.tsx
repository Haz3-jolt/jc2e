// Presidency Trade decisions: declare regions, spend on dice, break initiative ties, place writers (rules p20-21, p40-41).
import { useEffect, useMemo, useState } from 'preact/hooks'
import { ORDER_DEFS, REGION_DEFS } from '../../../engine/src/data/index.js'
import type { Action, GameState, Pending, PlayerId, Presidency, RegionId } from '../../../engine/src/types.js'
import { REGIONS } from '../../../engine/src/types.js'
import { Coins, Medal, OrderDisc, Rule } from '../components/ArtKit.js'
import { RegionEmblem } from '../components/Pieces.js'
import { Callout, OddsBar, ValueSlider } from '../components/ui.js'
import { checkOdds, pct } from '../lib/odds.js'
import { playerName, regionName } from '../lib/format.js'
import { useBoardTargets } from '../ui.js'
import { spendSpec, useTableTargets } from './table_targets.js'
import { DicePips, Facts, OrderChip, Outcome, Route, Who } from './pres_bits.js'
import {
  bestRoute, fillsOf, opensUp, orderValue, otherHomeRegions, pendingFirms, presName, presTreasury, presidentOfPres, subOf, tradePayout, zoneShips, halved,
} from './pres_lib.js'
import { registerView, where } from './registry.js'
import { treasuryAnchor } from './people_targets.js'
import { PeopleTargets, useGhostPreview } from './people_targets_ui.js'

interface P {
  state: GameState
  pending: Pending
  options: Action[]
  act: (a: Action) => boolean
}
const ZONE_NAME: Record<Presidency, string> = { bombay: 'West Indian', madras: 'South Indian', bengal: 'East Indian' }
const money = (n: number) => `£${n}`

/** What a successful Trade pays, in words. */
function PayoutLine({ state, ids, total }: { state: GameState; ids: string[]; total: number }) {
  const pay = tradePayout(state, ids, total)
  const pres = presidentOfPres(state, subOf(state).pres as Presidency)
  return (
    <span>
      Company Balance <b class="good">+£{total}</b>
      {pay.presidentToBalance ? <>. The President's £{pay.president} bonus also goes to the Company (Trade Regulations)</> : <>, <Who state={state} id={pres} /> <b class="good">+£{pay.president}</b> (£1 per order)</>}
      {pay.writersToBalance ? <>. Writers' £1 each goes to the Company (Graft Reform)</> : <>, each writer's owner <b class="good">+£{pay.perWriter}</b></>}
    </span>
  )
}

// ───────────────────────────── pres_trade_regions ─────────────────────────────
function TradeRegions({ state, pending, options, act }: P) {
  const pres = pending.data.pres as Presidency
  const ships = zoneShips(state, pres)
  const treasury = presTreasury(state, pres)
  const sets = options.flatMap((o, i) =>
    o.type === 'trade_regions' ? [{ i, D: o.regions as RegionId[], route: bestRoute(state, pres, o.regions as RegionId[], ships) }] : [],
  ).sort((a, b) => a.D.length - b.D.length)
  const bestTotal = Math.max(0, ...sets.map((x) => x.route.total))
  const bestIdx = sets.find((x) => x.route.total === bestTotal)?.i
  const home = sets[0]
  const cancel = options.findIndex((o) => o.type === 'trade_cancel')
  const firms = pendingFirms(state, pres)
  return (
    <div class="pr ak">
      <p class="pr-lede">
        A Trade fills orders along the sea routes from {presName(pres)}'s home port, one writer per ship. Choose which regions to trade in: more regions mean more orders to fill, but each extra region costs one die.
      </p>
      <Facts items={[
        { label: `Treasury`, value: money(treasury) },
        { label: `${ZONE_NAME[pres]} ships`, value: ships },
        { label: 'Writers to place', value: `up to ${ships}` },
      ]} />
      <div class="pr-cards">
        {sets.map(({ i, D, route }) => {
          const pen = D.length - 1
          const extra = home && D !== home.D ? route.total - home.route.total : 0
          const pay = tradePayout(state, route.ids, route.total)
          return (
            <button key={i} type="button" class={`pr-card ${i === bestIdx ? 'best' : ''}`} onClick={() => act(options[i]!)}>
              <span class="pr-card-head">
                <span class="pr-card-title"><span class="pr-paints">{D.map((r) => <RegionEmblem key={r} region={r} size={30} />)}</span>{D.map(regionName).join(' + ')}</span>
                {i === bestIdx && sets.length > 1 ? <span class="pr-badge">Most valuable</span> : null}
              </span>
              <span class="pr-card-line"><Route state={state} ids={route.ids} /></span>
              <span class="pr-card-line">
                <b>{route.ids.length}</b> {route.ids.length === 1 ? 'order' : 'orders'} → <b class="good">£{route.total}</b> to the Company
                {pay.presidentToBalance ? '' : <>, <b class="good">£{pay.president}</b> to you</>}
              </span>
              <span class="pr-card-foot">
                <span>{pen === 0 ? 'No dice penalty' : <>Dice penalty <b class="bad">−{pen}</b></>}</span>
                <span>Needs at least £{D.length}</span>
                {extra > 0 ? <span class="good">+£{extra} vs home only</span> : null}
              </span>
              {route.reach > ships ? <span class="pr-card-note">{route.reach} orders are reachable but you only have {ships} {ships === 1 ? 'ship' : 'ships'}, so the best {ships} are shown.</span> : null}
            </button>
          )
        })}
      </div>
      {firms.length > 0 ? (
        <Callout icon="manager_of_shipping">
          {firms.length === 1 ? 'A firm is' : `${firms.length} firms are`} also trading in {presName(pres)} this turn ({firms.map((f) => playerName(state, f.player)).join(', ')}). Firms that fill an order first make it worth half to whoever fills it second.
        </Callout>
      ) : null}
      {cancel >= 0 ? (
        <div class="pr-actions">
          <button type="button" class="btn ghost" onClick={() => act(options[cancel]!)}>Not now – decide later</button>
        </div>
      ) : null}
    </div>
  )
}
registerView('pres_trade_regions', (p) => ({ node: <><PeopleTargets {...p} /><TradeRegions {...p} /></>, handled: where(p.options, (a) => a.type === 'trade_regions' || a.type === 'trade_cancel') }))

// ───────────────────────────── pres_trade_spend ─────────────────────────────
function TradeSpend({ state, pending, options, act }: P) {
  const pres = pending.data.pres as Presidency
  const regions = (pending.data.regions as RegionId[]) ?? []
  const pen = Math.max(0, regions.length - 1)
  const ships = zoneShips(state, pres)
  const treasury = presTreasury(state, pres)
  const amounts = options.flatMap((o) => (o.type === 'trade_spend' ? [o.amount as number] : [])).sort((a, b) => a - b)
  const route = useMemo(() => bestRoute(state, pres, regions, ships), [state, pres, regions.join(), ships])
  const defaultAmount = amounts.find((a) => checkOdds(a - pen).success >= 0.8) ?? amounts[amounts.length - 1] ?? 0
  const [amount, setAmount] = useState(defaultAmount)
  useEffect(() => { if (!amounts.includes(amount)) setAmount(defaultAmount) }, [amounts.join()])
  const dice = Math.max(0, amount - pen)
  const o = checkOdds(dice)
  // the President's treasury box on the board: click it to take another coin; the coins lifted off the stack are what is spent on dice
  useTableTargets(spendSpec(`president_${pres}`, amounts, amount, setAmount))
  const idx = options.findIndex((x) => x.type === 'trade_spend' && x.amount === amount)
  const cancel = options.findIndex((x) => x.type === 'trade_cancel')
  const exp = o.success * route.total
  const pay = tradePayout(state, route.ids, route.total)
  const cheapest = amounts[0]
  const safe = amounts.find((a) => checkOdds(a - pen).success >= 0.9)
  const maxA = amounts[amounts.length - 1]
  const presId = presidentOfPres(state, pres)
  // the coins about to leave the treasury lift off its coin stack on the board
  useGhostPreview(amount > 0 ? { coins: {}, spend: { [treasuryAnchor(pres)]: amount } } : null)
  return (
    <div class="pr ak">
      <Facts items={[
        { label: 'Treasury', value: money(treasury) },
        { label: regions.length > 1 ? `Regions (${regions.map(regionName).join(', ')})` : `Region (${regionName(regions[0] ?? '')})`, value: regions.length },
        { label: 'Dice penalty', value: pen === 0 ? '0' : `−${pen}`, tone: pen > 0 ? 'warn' : undefined },
        { label: 'Writers', value: `${Math.min(ships, route.reach)}` },
      ]} />
      <>
        <Rule right={<Coins n={amount} size={18} />}>How much to spend (£1 = 1 die)</Rule>
        <ValueSlider values={amounts} value={amount} onChange={setAmount} format={money} label="Spend" />
        <div class="pr-quick">
          {cheapest !== undefined ? <button type="button" class={`btn small ${amount === cheapest ? 'on' : ''}`} onClick={() => setAmount(cheapest)}>Cheapest £{cheapest}</button> : null}
          {safe !== undefined && safe !== cheapest ? <button type="button" class={`btn small ${amount === safe ? 'on' : ''}`} onClick={() => setAmount(safe)}>≈90% sure £{safe}</button> : null}
          {maxA !== undefined && maxA !== cheapest && maxA !== safe ? <button type="button" class={`btn small ${amount === maxA ? 'on' : ''}`} onClick={() => setAmount(maxA)}>All in £{maxA}</button> : null}
        </div>
        <div class="pr-dicecalc">
          <span class="num"><b>£{amount}</b> spent</span>
          {pen > 0 ? <span class="num">− {pen} for {pen === 1 ? 'the extra region' : 'extra regions'}</span> : null}
          <span class="num">= <b>{dice}</b> {dice === 1 ? 'die' : 'dice'}</span>
          <DicePips n={dice} />
        </div>
        <OddsBar dice={dice} label={`${dice} ${dice === 1 ? 'die' : 'dice'} (lowest die decides)`} />
      </>
      <div class="pr-outcomes">
        <Outcome tone="good" title="Success" pct={pct(o.success)}>
          Place {Math.min(ships, route.reach)} {Math.min(ships, route.reach) === 1 ? 'writer' : 'writers'} along <Route state={state} ids={route.ids} />. <PayoutLine state={state} ids={route.ids} total={route.total} />. Each die showing 1–2 improves your initiative against competing firms.
        </Outcome>
        <Outcome tone="warn" title="Failure" pct={pct(o.failure)}>
          The £{amount} is spent. You may try again this turn with what is left (£{treasury - amount}).
        </Outcome>
        <Outcome tone="bad" title="Catastrophe" pct={pct(o.catastrophe)}>
          The £{amount} is spent <b>and {presId !== null ? playerName(state, presId) : 'the President'} loses the Presidency</b> of {presName(pres)}.
        </Outcome>
      </div>
      <div class="pr-expect">
        Expected for the Company: <b>£{exp.toFixed(1)}</b> from a £{route.total} route{pay.presidentToBalance ? '' : <>, your bonus <b>£{(o.success * pay.president).toFixed(1)}</b></>}. After this the treasury holds <b>£{treasury - amount}</b>, which also pays for the Commander's alliances.
      </div>
      <div class="pr-actions">
        <button type="button" class="btn primary big" disabled={idx < 0} onClick={() => idx >= 0 && act(options[idx]!)}>Roll {dice} {dice === 1 ? 'die' : 'dice'}, spend £{amount}</button>
        {cancel >= 0 ? <button type="button" class="btn ghost" onClick={() => act(options[cancel]!)}>Not now</button> : null}
      </div>
    </div>
  )
}
registerView('pres_trade_spend', (p) => ({ node: <TradeSpend {...p} />, handled: where(p.options, (a) => a.type === 'trade_spend' || a.type === 'trade_cancel') }))

// ───────────────────────────── pres_trade_tie ─────────────────────────────
function TradeTie({ state, pending, options, act }: P) {
  const pres = pending.data.pres as Presidency
  const t = subOf(state).trade
  const regions = (t?.regions ?? [pres]) as RegionId[]
  const ships = t?.ships ?? zoneShips(state, pres)
  const entries = options.flatMap((o, i) => (o.type === 'trade_tie' ? [{ i, entry: o.entry as string }] : []))
  const president = presidentOfPres(state, pres)
  return (
    <div class="pr ak">
      <p class="pr-lede">
        The Company and {entries.length - 1 === 1 ? 'a firm' : 'some firms'} have the same initiative. Whoever fills orders first takes the best ones; anything already filled is worth only half to the next in line.
      </p>
      <div class="pr-cards">
        {entries.map(({ i, entry }) => {
          if (entry === 'pres') {
            const r = bestRoute(state, pres, regions, ships)
            return (
              <button key={i} type="button" class="pr-card" onClick={() => act(options[i]!)}>
                <span class="pr-card-head"><span class="pr-card-title"><Medal icon={`crown_${pres}`} size={34} />The Company</span><Who state={state} id={president} /></span>
                <span class="pr-card-line">Best route with {ships} {ships === 1 ? 'writer' : 'writers'}: <Route state={state} ids={r.ids} /></span>
                <span class="pr-card-line">Worth <b class="good">£{r.total}</b> to the Company Balance now</span>
              </button>
            )
          }
          const p = Number(entry.slice(5)) as PlayerId
          const nShips = Object.values(state.ships).filter((sh) => sh.location === `firm:${p}`).length
          const r = bestRoute(state, pres, REGIONS as unknown as RegionId[], nShips + 1, {
            ok: (id) => !state.orders[id]!.closed && !fillsOf(state, id).firms.includes(p) && !otherHomeRegions(pres).includes(ORDER_DEFS[id]!.region),
          })
          return (
            <button key={i} type="button" class="pr-card" onClick={() => act(options[i]!)}>
              <span class="pr-card-head"><span class="pr-card-title"><Medal icon="manufacturing" size={34} />Firm of {playerName(state, p)}</span><Who state={state} id={p} /></span>
              <span class="pr-card-line">Fills up to {nShips + 1} connected orders: <Route state={state} ids={r.ids} /></span>
              <span class="pr-card-line">Worth about <b class="good">£{r.total}</b> to the firm's profits</span>
            </button>
          )
        })}
      </div>
      <p class="muted small">Filled orders from a firm are halved for the Company, and vice-versa, so the order only matters where your routes overlap.</p>
    </div>
  )
}
registerView('pres_trade_tie', (p) => ({ node: <TradeTie {...p} />, handled: where(p.options, (a) => a.type === 'trade_tie') }))

// ───────────────────────────── pres_trade_place ─────────────────────────────
function TradePlace({ state, pending, options, act }: P) {
  const pres = pending.data.pres as Presidency
  const t = subOf(state).trade
  const placed = t?.placed ?? []
  const regions = (t?.regions ?? [pres]) as RegionId[]
  const ships = t?.ships ?? zoneShips(state, pres)
  const writerOpts = [...new Set(options.flatMap((o) => (o.type === 'trade_place' && o.writer !== undefined ? [o.writer as PlayerId] : [])))]
  const president = presidentOfPres(state, pres)
  const [writer, setWriter] = useState<PlayerId | undefined>(writerOpts.includes(president as number) ? (president as number) : writerOpts[0])
  useEffect(() => { if (writerOpts.length && !writerOpts.includes(writer as number)) setWriter(writerOpts[0]) }, [writerOpts.join()])
  const cands = options.flatMap((o, i) => (o.type === 'trade_place' && (writerOpts.length === 0 || o.writer === writer) ? [{ i, id: o.order as string }] : []))
  const box = state.writers[pres]
  const sofar = (t?.values ?? []).reduce((a, b) => a + b, 0)
  const orders: Record<string, number> = {}
  for (const c of cands) orders[c.id] = c.i
  useBoardTargets({ orders, hint: writerOpts.length ? `Click an order to place ${playerName(state, writer)}'s writer` : 'Click an order to place your next writer' })
  const left = ships - placed.length
  return (
    <div class="pr ak">
      <p class="pr-lede" title="Each order adds its value to the Company Balance and the President earns £1 per order; every placed writer pays its owner £1.">
        Place writer {placed.length + 1} of {ships} on an open order beside one already filled.
      </p>
      {placed.length > 0 ? (
        <div class="pr-sofar">
          <span class="small muted">So far</span> <Route state={state} ids={placed} values={t?.values} /> <b class="good">£{sofar}</b>
        </div>
      ) : (
        <div class="pr-sofar small muted">The first writer must go on {presName(pres)}'s home port.</div>
      )}
      {writerOpts.length > 1 ? (
        <>
          <Rule>Whose writer goes here?</Rule>
          <div class="pr-seg" role="radiogroup" aria-label="Writer owner">
            {writerOpts.map((w) => (
              <button key={w} type="button" role="radio" aria-checked={w === writer} class={`pr-pick ${w === writer ? 'on' : ''}`} onClick={() => setWriter(w)}>
                <Who state={state} id={w} />
                <small>{box.filter((x) => x === w).length} in the box</small>
              </button>
            ))}
          </div>
          <p class="muted small pr-why">{box.length} writers wait and {left} will be placed: the one you choose earns £1.</p>
        </>
      ) : null}
      <>
        <Rule>{left > 1 ? `Open orders (${left} writers left to place)` : 'Open orders (last writer)'}</Rule>
        <div class="pr-cards">
          {cands.map(({ i, id }) => {
            const opens = opensUp(state, pres, regions, id, [...placed, id]).filter((o) => !cands.some((c) => c.id === o))
            const def = ORDER_DEFS[id]!
            const best = Math.max(...cands.map((c) => orderValue(state, c.id)))
            return (
              <button key={i} type="button" class={`pr-card compact ${orderValue(state, id) === best && cands.length > 1 ? 'best' : ''}`} onClick={() => act(options[i]!)}>
                <span class="pr-card-head">
                  <span class="pr-card-title"><OrderDisc value={orderValue(state, id)} half={halved(state, id)} port={!!def.homePort} size={34} />{regionName(def.region)} <small class="muted">{REGION_DEFS[def.region].orders.length > 1 ? `order ${def.northRank} from the north` : ''}</small></span>
                </span>
                {halved(state, id) ? <span class="pr-card-note">Already filled by a firm: worth half (normally £{def.value})</span> : null}
                <span class="pr-card-line small">{opens.length > 0 ? <>Opens next: {opens.map((o) => <OrderChip key={o} state={state} id={o} />)}</> : 'Leads nowhere new'}</span>
              </button>
            )
          })}
        </div>
      </>
      {cands.length === 0 ? <Callout tone="warn">No order can take a writer with this choice.</Callout> : null}
    </div>
  )
}
registerView('pres_trade_place', (p) => ({ node: <TradePlace {...p} />, handled: where(p.options, (a) => a.type === 'trade_place') }))
