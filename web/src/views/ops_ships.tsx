// Manager of Shipping: fit ships waiting on shipyards, lease extra ships, buy Company ships.
// Real art: the shipyard cards for ships on their yards, the printed ship tokens in each sea zone, storm-zone icons on the zone buttons.
import type { ComponentChildren } from 'preact'
import { useState } from 'preact/hooks'
import { ZONE_PRESIDENCY } from '../../../engine/src/data/index.js'
import { unfittedPlayerShips } from '../../../engine/src/mech/world.js'
import type { Action, GameState, SeaZone } from '../../../engine/src/types.js'
import { Art } from '../components/Art.js'
import { CardFace, Coins, Figure, Medal, OfficeHead, Rule, Tok } from '../components/ArtKit.js'
import { Callout } from '../components/ui.js'
import { shippingSpec, useTableTargets } from './table_targets.js'
import { shipCard, shipToken, zoneIcon } from './art_ids.js'
import { registerView, where } from './registry.js'
import { Who, presName, zoneName, zoneWithPres } from './ops_common.js'

const MUST_END = 2
const COSTS = { lease: 2, buy: 5 }

function shipsIn(s: GameState, z: string): { player: string[]; extra: number; company: number } {
  if (z === 'china') return { player: [], extra: 0, company: s.offices.superintendent_china.ships }
  return {
    player: Object.entries(s.ships).filter(([, v]) => v.location === z).map(([n]) => n),
    extra: s.extraShips[z as SeaZone],
    company: s.companyShips[z as SeaZone],
  }
}
const countIn = (s: GameState, z: string): number => {
  const x = shipsIn(s, z)
  return x.player.length + x.extra + x.company
}

/** The real tokens sitting in one sea zone. */
export function ZoneShips(p: { s: GameState; z: string; size?: number }) {
  const x = shipsIn(p.s, p.z)
  const size = p.size ?? 30
  return (
    <span class="zone-ships">
      {x.player.map((n) => <Art key={n} k={shipToken(n, p.s.ships[n]?.fatigued)} width={size} alt={`${n}${p.s.ships[n]?.fatigued ? ' (tired)' : ''}`} fallback={<span class="small">{n}</span>} loading="eager" />)}
      {Array.from({ length: x.company }, (_, i) => <Tok key={`c${i}`} k="tokens/ship_company" width={size} alt="Company ship" loading="eager" />)}
      {Array.from({ length: x.extra }, (_, i) => <Tok key={`e${i}`} k="tokens/ship_extra" width={size} alt="Leased ship" loading="eager" />)}
      {countIn(p.s, p.z) === 0 ? <span class="small muted">no ships</span> : null}
    </span>
  )
}

function ShipTile(t: { on: boolean; ok: boolean; onPick: () => void; art: ComponentChildren; title: ComponentChildren; price: number; sub: ComponentChildren; reason: string }) {
  return (
    <div class={`ops-tile ${t.on ? 'on' : ''} ${!t.ok ? 'off' : ''}`}>
      <div class="ops-tile-art" onClick={() => t.ok && t.onPick()}>{t.art}</div>
      <button type="button" class="ops-tile-b" disabled={!t.ok} aria-pressed={t.on} onClick={t.onPick}>
        <span class="ops-tile-h"><span class="ops-tile-t">{t.title}</span><Coins n={t.price} size={16} /></span>
        <span class="small muted">{t.sub}</span>
        {!t.ok ? <span class="ev-reason">{t.reason}</span> : null}
      </button>
    </div>
  )
}

function ShippingAction(p: { s: GameState; options: Action[]; treasury: number; act: (a: Action) => boolean }) {
  const { s, options, treasury, act } = p
  const waiting = unfittedPlayerShips(s)
  const fitCost = s.company.passedLaws.includes('law_ship_subsidy') ? 2 : 3
  const [pick, setPick] = useState<string>('')
  const kinds = [...waiting.map((w) => `fit:${w}`), 'lease', 'buy']
  const avail = (k: string) => options.some((a) => (k.startsWith('fit:') ? a.type === 'fit' && a.ship === k.slice(4) : a.type === k))
  const cur = avail(pick) ? pick : (kinds.find(avail) ?? '')
  const zoneOpts = options.map((a, i) => ({ a, i })).filter(({ a }) => (cur.startsWith('fit:') ? a.type === 'fit' && a.ship === cur.slice(4) : a.type === cur))
  const doneIdx = options.findIndex((a) => a.type === 'done')
  const over = Math.max(0, treasury - MUST_END)
  const places = ['W', 'S', 'E', ...(s.offices.superintendent_china.inPlay ? ['china'] : [])]
  const buyWhy = treasury < COSTS.buy ? `Needs £${COSTS.buy}` : waiting.length ? 'Fit the ships waiting on shipyards first' : 'No ship tokens left'
  const leaseWhy = treasury < COSTS.lease ? `Needs £${COSTS.lease}` : 'No ship tokens left'
  const cost = cur.startsWith('fit:') ? fitCost : cur === 'lease' ? COSTS.lease : COSTS.buy
  // the sea zones on the printed board are the targets; the treasury coins about to be spent are lifted off the Shipping box
  useTableTargets(cur ? shippingSpec(zoneOpts.map(({ a, i }) => ({ zone: a.zone as string, idx: i })), cost) : null)

  const tile = (t: { k: string; art: ComponentChildren; title: ComponentChildren; price: number; sub: ComponentChildren; reason: string }) => (
    <ShipTile key={t.k} {...t} on={cur === t.k} ok={avail(t.k)} onPick={() => setPick(t.k)} />
  )

  return (
    <div class="ops-view ak">
      <OfficeHead office="manager_of_shipping" title="Manager of Shipping">
        <div class="ak-figs">
          <Figure label="Treasury" tone={over > 0 ? 'warn' : 'good'}><Coins n={treasury} size={20} /></Figure>
          <Figure label="Must end at">£{MUST_END} or less</Figure>
        </div>
        <span class="ev-note">{over > 0 ? `Spend £${over} more before you finish.` : 'You are at or under the limit.'}</span>
      </OfficeHead>

      <div class="zone-strip">
        {places.map((z) => {
          const x = shipsIn(s, z)
          return (
            <div class="zone-card" key={z}>
              <div class="zone-card-h">
                <Medal icon={zoneIcon(z)} size={34} title={z === 'china' ? 'China' : zoneName(z)} />
                <span><b>{z === 'china' ? 'China' : zoneName(z)}</b><span class="small muted"> {z === 'china' ? 'Superintendent' : presName(ZONE_PRESIDENCY[z as SeaZone])}</span></span>
                <span class="zone-n">{countIn(s, z)}</span>
              </div>
              <ZoneShips s={s} z={z} />
              <span class="small muted">{[x.player.length ? `${x.player.length} family` : '', x.company ? `${x.company} Company` : '', x.extra ? `${x.extra} leased` : ''].filter(Boolean).join(', ')}</span>
            </div>
          )
        })}
      </div>
      <div class="small muted">Each ship in a sea zone lets that Presidency fill one more order when it trades, and costs the Company £1 in expenses. Family ships can be lost in storms; Company and leased ships cannot.</div>

      <Rule>What to do with the treasury</Rule>
      <div class="ops-tiles">
        {waiting.map((w) => {
          const k = `fit:${w}`
          const owner = s.enterprises[`ship:${w}`]?.owner
          return tile({
            k, price: fitCost, reason: `Needs £${fitCost}`,
            art: <CardFace id={shipCard(w)} width={90} label={`${w} shipyard`} fallback={<Tok k={shipToken(w, s.ships[w]?.fatigued)} width={56} alt={w} />} />,
            title: <>Fit <b>{w}</b></>,
            sub: <>Waiting on {owner !== null && owner !== undefined ? <Who s={s} id={owner} poss /> : 'a'} shipyard{s.ships[w]?.fatigued ? ' (tired)' : ''}. No consent needed; it then sails for its owner.</>,
          })
        })}
        {tile({ k: 'lease', price: COSTS.lease, reason: leaseWhy, art: <Tok k="tokens/ship_extra" width={58} alt="Leased ship" fallback={null} />, title: 'Lease an extra ship', sub: 'A short-term ship in any zone, returned to the supply at Refresh.' })}
        {tile({ k: 'buy', price: COSTS.buy, reason: buyWhy, art: <Tok k="tokens/ship_company" width={58} alt="Company ship" fallback={null} />, title: 'Buy a Company ship', sub: 'Permanent, storm-proof. Only once no family ship is waiting on a shipyard.' })}
      </div>

      {cur ? (
        <>
          <Rule right={<>£{cost} from the treasury → £{treasury - cost}</>}>Place it in which zone?</Rule>
          <div class="ops-zonebtns">
            {zoneOpts.map(({ a, i }) => (
              <button key={i} class="ops-zonebtn" onClick={() => act(options[i]!)}>
                <Medal icon={zoneIcon(a.zone as string)} size={36} />
                <span class="ops-zonebtn-t"><b>{a.zone === 'china' ? 'China' : zoneWithPres(a.zone)}</b><span class="small muted">{countIn(s, a.zone)} → {countIn(s, a.zone) + 1} ships</span></span>
              </button>
            ))}
          </div>
        </>
      ) : (
        <Callout tone="info" icon="shipping">Nothing more can be afforded.</Callout>
      )}

      <div class="ops-actions">
        {doneIdx >= 0 ? (
          <button class="btn" onClick={() => act(options[doneIdx]!)}>Finish shipping (keep £{treasury})</button>
        ) : (
          <span class="small muted">Spend £{over} more to finish: the treasury must be at most £{MUST_END}.</span>
        )}
      </div>
    </div>
  )
}

registerView('ops_shipping_action', ({ state, pending, options, act }) => ({
  node: <ShippingAction s={state} options={options} treasury={(pending.data as { treasury: number }).treasury} act={act} />,
  handled: where(options, (a) => a.type === 'lease' || a.type === 'fit' || a.type === 'buy' || a.type === 'done'),
}))
