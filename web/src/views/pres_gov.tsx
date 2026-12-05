// Governor decisions: the Administer action and its reward (rules p24), and the order in which Presidency positions act (rules p20).
import type { ComponentChildren } from 'preact'
import { PRESIDENCY_ZONE } from '../../../engine/src/data/index.js'
import { Game } from '../../../engine/src/game.js'
import { regimentSupply } from '../../../engine/src/mech/world.js'
import { tradeBlockReason } from '../../../engine/src/ops/trade.js'
import type { Action, GameState, Pending, Presidency, RegionId } from '../../../engine/src/types.js'
import { Coin } from '../components/Art.js'
import { Cartouche, Coins, Medal, PieceDisc, Tok } from '../components/ArtKit.js'
import { RegionEmblem, RegimentToken } from '../components/Pieces.js'
import { Callout, OddsBar } from '../components/ui.js'
import { checkOdds, pct } from '../lib/odds.js'
import { regionName } from '../lib/format.js'
import { plainText } from '../lib/logfmt.js'
import { DicePips, Facts, Outcome, Who } from './pres_bits.js'
import { bestRoute, closedOrders, govInfo, pendingFirms, presName, presTreasury, presidentOfPres, readyDice, subOf, zoneShips } from './pres_lib.js'
import { registerView, where } from './registry.js'
import { PeopleTargets } from './people_targets_ui.js'

interface P {
  state: GameState
  pending: Pending
  options: Action[]
  act: (a: Action) => boolean
}
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

// ───────────────────────────── pres_next ─────────────────────────────
/** Why the President cannot Trade right now (the engine's own explanation, in words), so a missing Trade card is never a mystery. */
function NoTradeNote({ state, pres }: { state: GameState; pres: Presidency }) {
  let why: string | null = null
  try {
    why = tradeBlockReason(new Game(structuredClone(state)), pres)
  } catch {
    why = null
  }
  return why ? <p class="small muted">Trade is not possible in {presName(pres)} now: {plainText(state, why)}.</p> : null
}
function Next({ state, pending, options, act }: P) {
  const pres = pending.data.pres as Presidency
  const positions = (pending.data.positions as string[]) ?? []
  const tradeOk = !!pending.data.trade
  const sub = subOf(state)
  const acted = sub.acted ?? []
  const president = presidentOfPres(state, pres)
  const pick = (pos: string) => options.findIndex((o) => o.type === 'pres_pick' && o.position === pos)
  const finish = pick('finish')
  const army = state.armies[pres]
  const ships = zoneShips(state, pres)
  const homeRoute = bestRoute(state, pres, [pres as RegionId], ships)
  const firms = pendingFirms(state, pres)
  const decider = pending.player
  return (
    <div class="pr ak">
      <div class="pr-head">
        <Cartouche k={`board/phase_crown_${pres}`} height={62} label={`${presName(pres)} Presidency`} />
        <p class="pr-lede">
        {president === decider ? 'As President' : <>{<Who state={state} id={decider} />} (the Chairman, as the Presidency has no President)</>} you decide who acts next in {presName(pres)}.
        Each position finishes everything before the next begins; Commander and Governors must each get the chance to act, and Trade can be taken between any of them.
        </p>
      </div>
      {acted.length > 0 ? (
        <p class="small muted">Done this turn: {acted.map((a) => (a === 'commander' ? 'Commander' : `Governor of ${regionName(a.slice(4))}`)).join(', ')}.</p>
      ) : null}
      <div class="pr-cards">
        {positions.map((pos) => {
          const i = pick(pos)
          if (i < 0) return null
          if (pos === 'commander') {
            const cmd = army.commander
            const unbought = army.pieces.filter((pc) => pc.kind === 'alliance' && pc.exhausted).length
            return (
              <button key={pos} type="button" class="pr-card" onClick={() => act(options[i]!)}>
                <span class="pr-card-head"><span class="pr-card-title">{cmd !== null ? <PieceDisc state={state} owner={cmd} icon="commander" size={38} /> : <Medal icon="commander" size={38} />}Commander</span><Who state={state} id={cmd} /></span>
                <span class="pr-card-line">Buys local alliances with the President's money, then may Deploy against a region for loot and {state.offices.governor_general.inPlay ? 'Company control of it' : 'a new Governorship'}.</span>
                <span class="pr-card-foot"><span>Ready dice <b>{readyDice(state, pres)}</b></span><span>Alliances to buy {unbought}</span><span>Treasury £{presTreasury(state, pres)}</span></span>
              </button>
            )
          }
          const region = pos.slice(4) as RegionId
          const g = govInfo(state, region)
          const dice = g.initial + (g.zamindar ? 1 : 0)
          return (
            <button key={pos} type="button" class="pr-card" onClick={() => act(options[i]!)}>
              <span class="pr-card-head"><span class="pr-card-title"><RegionEmblem region={region} size={38} />Governor of {regionName(region)}</span><Who state={state} id={g.holder} /></span>
              <span class="pr-card-line">Administers with a shrinking pool of <b>{dice}</b> dice: £ for themselves, plus ships, regiments or tax for the Company.</span>
              <span class="pr-card-foot"><span>Unrest here <b class={g.unrest > 0 ? 'bad' : ''}>{g.unrest}</b></span><span>Closed orders {closedOrders(state, region)}</span></span>
            </button>
          )
        })}
        {tradeOk && pick('trade') >= 0 ? (
          <button type="button" class="pr-card trade" onClick={() => act(options[pick('trade')]!)}>
            <span class="pr-card-head"><span class="pr-card-title"><Medal icon="export" size={38} />Trade</span><Who state={state} id={president} /></span>
            <span class="pr-card-line">Spend treasury on dice to fill orders from the {presName(pres)} home port. Once per turn if it succeeds; may retry after a failure.</span>
            <span class="pr-card-foot">
              <span>Treasury £{presTreasury(state, pres)}</span><span>{ships} {ships === 1 ? 'ship' : 'ships'}</span>
              <span>Home region alone ≈ <b class="good">£{homeRoute.total}</b></span>
            </span>
          </button>
        ) : null}
      </div>
      {tradeOk && positions.length > 0 ? (
        <Callout>
          Governors who tax into the treasury (£2 each) can fund your Trade dice; a Commander buying alliances spends from the same treasury. Trading <i>last</i> sees the final treasury. Whenever you trade, orders are filled lowest initiative first (ships minus successes), your Trade and any firm bidding here alike.
        </Callout>
      ) : null}
      {!tradeOk && president !== null && !sub.traded ? <NoTradeNote state={state} pres={pres} /> : null}
      {firms.length > 0 && tradeOk ? <p class="small muted">Firms bidding here ({firms.length}) fill orders in initiative order with your Trade, or after every position has acted if you do not trade.</p> : null}
      {finish >= 0 ? (
        <div class="pr-actions">
          <button type="button" class="btn primary" onClick={() => act(options[finish]!)}>
            {tradeOk ? 'Skip Trade and finish this Presidency' : 'Finish this Presidency'}
          </button>
        </div>
      ) : null}
    </div>
  )
}
registerView('pres_next', (p) => ({ node: <><PeopleTargets {...p} /><Next {...p} /></>, handled: where(p.options, (a) => a.type === 'pres_pick') }))

// ───────────────────────────── pres_admin ─────────────────────────────
function Admin({ state, pending, options, act }: P) {
  const region = pending.data.region as RegionId
  const pres = pending.data.pres as Presidency
  const pool = pending.data.pool as number
  const gov = subOf(state).gov
  const g = govInfo(state, region)
  const o = checkOdds(pool)
  const bonus = gov?.prev === false ? 2 : 1
  const unrestAdd = g.zamindar ? 2 : 1
  const go = options.findIndex((x) => x.type === 'administer')
  const stop = options.findIndex((x) => x.type === 'admin_stop')
  const taxes = gov?.taxes ?? 0
  return (
    <div class="pr ak">
      <div class="pr-head">
        <RegionEmblem region={region} size={56} />
        <p class="pr-lede">
        Governor of {regionName(region)}: each Administer rolls the whole remaining pool, and the pool shrinks by one die every time, win or lose. Keep going while the odds are good; stop whenever you like.
        </p>
      </div>
      <Facts items={[
        { label: 'Dice in pool', value: pool },
        { label: 'Bonus if it succeeds', value: <Coins n={bonus} size={16} />, tone: bonus === 2 ? 'good' : undefined },
        { label: `Unrest in ${regionName(region)}`, value: g.unrest, tone: g.unrest > 1 ? 'bad' : undefined },
        { label: 'Taxes this turn', value: taxes },
      ]} />
      <div class="pr-dicecalc"><DicePips n={pool} /><span class="small muted">{gov?.prev === false ? 'Last roll failed, so a success now pays £2 instead of £1.' : gov?.prev ? 'Last roll succeeded.' : 'First roll of this turn.'}</span></div>
      <OddsBar dice={pool} label={`${plural(pool, 'die', 'dice')}`} />
      <div class="pr-outcomes">
        <Outcome tone="good" title="Success" pct={pct(o.success)}>You take <b>£{bonus}</b>, then pick a reward: a Company ship, a regiment, or £2 of tax. Pool drops to {pool - 1}.</Outcome>
        <Outcome tone="warn" title="Failure" pct={pct(o.failure)}>
          {plural(unrestAdd, 'unrest cube')} in {regionName(region)} (now {g.unrest} → {g.unrest + unrestAdd}); unrest feeds rebellions in the Events phase. Pool drops to {pool - 1}; the next success pays £2.
        </Outcome>
        <Outcome tone="bad" title="Catastrophe" pct={pct(o.catastrophe)}>As a failure, <b>and you lose the Governorship</b> of {regionName(region)} and your pool.</Outcome>
      </div>
      <div class="pr-expect">Expected pay for this roll: <b>£{(o.success * bonus).toFixed(2)}</b> and a {pct(o.catastrophe)} risk of losing the office.</div>
      <div class="pr-actions two">
        {go >= 0 ? <button type="button" class="btn primary big" onClick={() => act(options[go]!)}>Administer with {plural(pool, 'die', 'dice')}, {pct(o.success)}</button> : null}
        {stop >= 0 ? <button type="button" class="btn big" onClick={() => act(options[stop]!)}>Stop here</button> : null}
      </div>
      <p class="small muted">President of {presName(pres)}: <Who state={state} id={presidentOfPres(state, pres)} /></p>
    </div>
  )
}
registerView('pres_admin', (p) => ({ node: <><PeopleTargets {...p} /><Admin {...p} /></>, handled: where(p.options, (a) => a.type === 'administer' || a.type === 'admin_stop') }))

// ───────────────────────────── pres_admin_choose ─────────────────────────────
function AdminChoose({ state, pending, options, act }: P) {
  const region = pending.data.region as RegionId
  const pres = pending.data.pres as Presidency
  const gov = subOf(state).gov
  const g = govInfo(state, region)
  const rg = state.regions[region]
  const taxes = gov?.taxes ?? 0
  const repeat = taxes >= 1
  const available = (c: string) => options.findIndex((o) => o.type === 'admin_choice' && o.choice === c)
  const zone = PRESIDENCY_ZONE[pres]
  const regimentsLeft = regimentSupply(state)
  const president = presidentOfPres(state, pres)
  const ships = zoneShips(state, pres)
  type Card = { c: string; title: string; icon: ComponentChildren; body: ComponentChildren; foot: ComponentChildren; unavailable: string }
  const cards: Card[] = [
    {
      c: 'ship', icon: <Tok k="tokens/ship_company" width={38} alt="" fallback={null} loading="eager" />, title: rg.buildingShip ? 'Finish the Company ship' : 'Begin a Company ship',
      body: rg.buildingShip
        ? <>A ship is already being built in {regionName(region)}. Completing it sends it to the {zone} sea zone: <b>{ships} → {ships + 1}</b> ships for {presName(pres)} (one more writer for each Trade, more trade income).</>
        : <>Lays down a ship in {regionName(region)}. It has no effect until a second success completes it and sends it to sea.</>,
      foot: <span>Company ships in {zone}: {state.companyShips[zone]}</span>,
      unavailable: 'The shared pool of ships is used up.',
    },
    {
      c: 'regiment', icon: <RegimentToken size={36} />, title: 'Commission a regiment',
      body: <>Adds a regiment to the Army of {presName(pres)}: <b>{readyDice(state, pres)} → {readyDice(state, pres) + 1}</b> ready dice. Regiments never die in loss checks, but their loot goes to the bank.</>,
      foot: <span>{regimentsLeft} regiments left in supply</span>,
      unavailable: 'No regiments left in supply.',
    },
    {
      c: 'tax_balance', icon: <Coin value={2} size={36} />, title: 'Tax → Company Balance',
      body: <>£2 into the Company Balance (now <b>£{state.company.balance}</b> → £{state.company.balance + 2}), helping the Company stay solvent.</>,
      foot: <span>Helps every shareholder</span>,
      unavailable: '',
    },
    {
      c: 'tax_treasury', icon: <Coin value={2} size={36} front />, title: "Tax → President's treasury",
      body: <>£2 into the {presName(pres)} treasury (<b>£{presTreasury(state, pres)}</b> → £{presTreasury(state, pres) + 2}), funding Trade dice and alliances for <Who state={state} id={president} />.</>,
      foot: <span>Benefits the President</span>,
      unavailable: '',
    },
  ]
  return (
    <div class="pr ak">
      <p class="pr-lede">
        Success: your bonus is in your pocket. Now pick the reward for {regionName(region)}. {gov?.pool !== undefined ? <>Dice left in your pool: <b>{gov.pool}</b>.</> : null}
      </p>
      <div class="pr-cards">
        {cards.map((c) => {
          const i = available(c.c)
          const isTax = c.c.startsWith('tax')
          return (
            <button key={c.c} type="button" class={`pr-card ${isTax && repeat ? 'risky' : ''}`} disabled={i < 0} onClick={() => i >= 0 && act(options[i]!)}>
              <span class="pr-card-head"><span class="pr-card-title"><span class="pr-ico" aria-hidden="true">{c.icon}</span>{c.title}</span></span>
              <span class="pr-card-line">{c.body}</span>
              {isTax && repeat ? <span class="pr-card-note bad">You already taxed {plural(taxes, 'time')} this turn: this adds 1 unrest to {regionName(region)} ({rg.unrest} → {rg.unrest + 1}).</span> : null}
              {i < 0 ? <span class="pr-card-note bad">{c.unavailable}</span> : <span class="pr-card-foot">{c.foot}</span>}
            </button>
          )
        })}
      </div>
      {repeat ? <Callout tone="warn">The first tax of the turn is free of unrest; every further tax adds an unrest cube. Ships and regiments never do.</Callout> : null}
    </div>
  )
}
registerView('pres_admin_choose', (p) => ({ node: <><PeopleTargets {...p} /><AdminChoose {...p} /></>, handled: where(p.options, (a) => a.type === 'admin_choice') }))
