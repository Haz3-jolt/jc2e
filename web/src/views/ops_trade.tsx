// Director of Trade (Special Envoy, transfers), Governor General (Govern + benefits) and the Superintendent of Trade in China.
import { useState } from 'preact/hooks'
import { ORDER_DEFS, REGION_DEFS } from '../../../engine/src/data/index.js'
import { exportIcons } from '../../../engine/src/ops/ops_helpers.js'
import type { Action, GameState, OfficeId, Presidency, RegionId } from '../../../engine/src/types.js'
import { REGIONS } from '../../../engine/src/types.js'
import { Coin, Icon } from '../components/Art.js'
import { CardFace, Coins, Figure, Medal, OfficeHead, PieceDisc, Rule, Tok } from '../components/ArtKit.js'
import { Callout, OddsBar } from '../components/ui.js'
import { cap, officeName, playerName, regionName } from '../lib/format.js'
import { atLeastOneSix, checkOdds, pct } from '../lib/odds.js'
import { ui, useBoardTargets } from '../ui.js'
import { armySpec, shippingSpec, spendSpec, taxDestSpec, useTableTargets } from './table_targets.js'
import { registerView, where } from './registry.js'
import { shipToken, zoneIcon } from './art_ids.js'
import { ArmyBanner, SpendPicker, TransferPicker, Who, ZONE_LABEL, presName, zoneName, zoneWithPres, type MoveCol } from './ops_common.js'

const amountsOf = (options: Action[], type: string, key: string): { v: number; i: number }[] =>
  options.flatMap((a, i) => (a.type === type ? [{ v: a[key] as number, i }] : []))
const defaultSpend = (vs: number[]) => vs.find((v) => v >= 3) ?? vs[vs.length - 1] ?? 1

// ───────────────────────── Director: Special Envoy ─────────────────────────
function openableOrderCount(s: GameState): number {
  let n = 0
  for (const r of REGIONS) if (!s.regions[r].controlled) for (const id of REGION_DEFS[r].orders) if (s.orders[id]!.closed) n++
  return n
}

function EnvoyAction(p: { s: GameState; options: Action[]; treasury: number; act: (a: Action) => boolean }) {
  const { s, options, act } = p
  const list = amountsOf(options, 'envoy', 'spend')
  const vs = list.map((x) => x.v)
  const [spend, setSpend] = useState(defaultSpend(vs))
  const cur = vs.includes(spend) ? spend : defaultSpend(vs)
  const idx = list.find((x) => x.v === cur)?.i
  const done = options.findIndex((a) => a.type === 'done')
  const china = !s.company.chinaOpen && !s.offices.superintendent_china.inPlay
  const orders = openableOrderCount(s)
  const o = checkOdds(cur)
  // the Director of Trade's coins sit in his treasury box on the board: click it to take another coin; the lifted coins are the spend
  useTableTargets(spendSpec('director_of_trade', vs, cur, setSpend))
  return (
    <div class="ops-view ak">
      <OfficeHead office="director_of_trade" title="Director of Trade">
        <div class="ak-figs">
          <Figure label="Your treasury"><Coins n={p.treasury} size={20} /></Figure>
          <Figure label="Success" tone={o.success >= 0.6 ? 'good' : 'warn'}>{pct(o.success)}</Figure>
          <Figure label="Catastrophe" tone={o.catastrophe > 0.1 ? 'bad' : undefined}>{pct(o.catastrophe)}</Figure>
        </div>
        <span class="ev-note">{cur} {cur === 1 ? 'die' : 'dice'} for £{cur}; catastrophe loses the office.</span>
      </OfficeHead>
      <Rule>Special Envoy: how much to spend?</Rule>
      <SpendPicker amounts={vs} value={cur} onChange={setSpend} />
      <div class="small muted">Each £1 is one die; the lowest die decides (1–2 success, 3–4 nothing happens, 5–6 on every die is a catastrophe). The money is spent either way, and there is no other penalty. You can send more envoys afterwards.</div>
      <Rule>If it succeeds, you choose one</Rule>
      <ul class="ops-icons">
        {china ? <li><Icon name="export" size={26} /><span><b>Open trade with China</b>: the Chairman hires a Superintendent, who can trade for the Company (£4 per export icon in controlled regions, now {exportIcons(s)}).</span></li> : null}
        {orders > 0 ? <li><Tok k="tokens/order_closed" width={26} alt="" fallback={<Icon name="closed_order" size={26} />} loading="eager" /><span><b>Open a closed order</b> in a region the Company does not control ({orders} to choose from): more trade for the Presidencies to fill.</span></li> : null}
      </ul>
      <div class="ops-actions">
        <button class="btn primary big" disabled={idx === undefined} onClick={() => idx !== undefined && act(options[idx]!)}>Send envoy (£{cur})</button>
        {done >= 0 ? <button class="btn" onClick={() => act(options[done]!)}>Skip: no envoy</button> : null}
      </div>
    </div>
  )
}
registerView('ops_director_action', ({ state, pending, options, act }) => ({
  node: <EnvoyAction s={state} options={options} treasury={(pending.data as { treasury: number }).treasury} act={act} />,
  handled: where(options, (a) => a.type === 'envoy' || a.type === 'done'),
}))

// ───────────────────────── Director: envoy result ─────────────────────────
function EnvoyChoice(p: { s: GameState; options: Action[]; act: (a: Action) => boolean }) {
  const { s, options, act } = p
  const chinaIdx = options.findIndex((a) => a.type === 'open_china')
  const orderIdx: Record<string, number> = {}
  options.forEach((a, i) => { if (a.type === 'open_order') orderIdx[a.order as string] = i })
  const byRegion = new Map<RegionId, string[]>()
  for (const id of Object.keys(orderIdx)) {
    const r = ORDER_DEFS[id]!.region
    byRegion.set(r, [...(byRegion.get(r) ?? []), id])
  }
  useBoardTargets({ orders: orderIdx, hint: 'Click a closed order to open it' })
  return (
    <div class="ops-view ak">
      <Callout tone="good" icon="export">The envoy succeeded! Choose one reward.</Callout>
      {chinaIdx >= 0 ? (
        <div class="ops-reward">
          <CardFace id="superintendent_china" width={96} label="Superintendent of Trade in China" fallback={null} />
          <div class="ops-reward-b">
            <b>Open trade with China</b>
            <span class="small muted">{`Creates the Superintendent of Trade in China, hired right away by ${playerName(s, s.chairman)} (Chairman) from the writers. Company ships can then sail to China, and a successful Trade in China pays the Balance £4 for every export icon in Company-controlled regions (${exportIcons(s)} right now).`}</span>
            <div><button class="btn primary" onClick={() => act(options[chinaIdx]!)}>Open trade with China</button></div>
          </div>
        </div>
      ) : null}
      <Rule>…or open one closed order (not in Company regions)</Rule>
      <div class="ord-regions">
        {[...byRegion].map(([r, ids]) => (
          <div class="ord-region" key={r} onMouseEnter={() => ui.set({ hoverRegion: r })} onMouseLeave={() => ui.set({ hoverRegion: null })}>
            <Tok k={`tiles/region_${r}_paint`} width={54} alt={`${regionName(r)} painting`} class="ord-paint" fallback={null} />
            <div class="ord-region-b">
              <div class="ord-region-h"><b>{regionName(r)}</b><span class="small muted">{s.regions[r].unrest ? `unrest ${s.regions[r].unrest}, ` : ''}{ids.length} closed</span></div>
              <div class="ord-btns">
                {ids.map((id) => (
                  <button type="button" key={id} class="ord-btn" onClick={() => act(options[orderIdx[id]!]!)} aria-label={`Open the £${ORDER_DEFS[id]!.value} order in ${regionName(r)}`}>
                    <Tok k="tokens/order_closed" width={30} alt="" fallback={<Icon name="closed_order" size={28} />} loading="eager" />
                    <span>Open the <b>£{ORDER_DEFS[id]!.value}</b> order</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        ))}
      </div>
      <div class="small muted">An open order can be filled by a Presidency's Trade: its £ value goes to the Company Balance, plus £1 for the trader and each writer placed.</div>
    </div>
  )
}
registerView('ops_director_envoy', ({ state, options, act }) => ({
  node: <EnvoyChoice s={state} options={options} act={act} />,
  handled: where(options, (a) => a.type === 'open_china' || a.type === 'open_order'),
}))

// ───────────────────────── Director: transfers ─────────────────────────
registerView('ops_director_transfer', ({ state: s, pending, options, act }) => {
  const used = (pending.data as { used: number }).used
  const doneIdx = options.findIndex((a) => a.type === 'done')
  const wr = new Map<string, { col: string; owner: number; moves: { dest: string; idx: number }[] }>()
  const sh = new Map<string, { col: string; key: string; kind: string; ship?: string; moves: { dest: string; idx: number }[] }>()
  options.forEach((a, i) => {
    if (a.type === 'transfer_writer') {
      const k = `${a.from}|${a.owner}`
      if (!wr.has(k)) wr.set(k, { col: a.from, owner: a.owner, moves: [] })
      wr.get(k)!.moves.push({ dest: a.to, idx: i })
    } else if (a.type === 'transfer_ship') {
      const key = a.kind === 'player' ? `p:${a.ship}` : a.kind
      const k = `${a.from}|${key}`
      if (!sh.has(k)) sh.set(k, { col: a.from, key, kind: a.kind, ship: a.ship, moves: [] })
      sh.get(k)!.moves.push({ dest: a.to, idx: i })
    }
  })
  const pres: Presidency[] = ['bombay', 'madras', 'bengal']
  const writerCols: MoveCol[] = pres.map((pr) => {
    const counts = new Map<number, number>()
    for (const w of s.writers[pr]) counts.set(w, (counts.get(w) ?? 0) + 1)
    return {
      id: pr,
      title: presName(pr),
      sub: `${s.writers[pr].length} writer${s.writers[pr].length === 1 ? '' : 's'}`,
      pieces: [...counts].map(([owner, n]) => ({ key: String(owner), label: <><PieceDisc state={s} owner={owner} icon="writer" size={22} /><Who s={s} id={owner} n={n} /></>, moves: wr.get(`${pr}|${owner}`)?.moves ?? [] })),
    }
  })
  const places = ['W', 'S', 'E', ...(s.offices.superintendent_china.inPlay ? ['china'] : [])]
  const shipCols: MoveCol[] = places.map((z) => {
    const pieces = [...sh.values()].filter((x) => x.col === z)
    const mine = Object.entries(s.ships).filter(([, v]) => v.location === z)
    const all: MoveCol['pieces'] = []
    for (const [name, v] of mine) {
      const m = sh.get(`${z}|p:${name}`)
      all.push({ key: `p:${name}`, label: <><Tok k={shipToken(name, v.fatigued)} width={26} alt="" fallback={null} loading="eager" />{name}{v.fatigued ? <span class="muted small"> (tired)</span> : null}</>, moves: m?.moves ?? [] })
    }
    const ex = s.extraShips[z as 'W'] ?? 0
    if (z !== 'china' && ex > 0) all.push({ key: 'extra', label: <><Tok k="tokens/ship_extra" width={26} alt="" fallback={null} loading="eager" />Leased ×{ex}</>, moves: sh.get(`${z}|extra`)?.moves ?? [] })
    const co = z === 'china' ? s.offices.superintendent_china.ships : s.companyShips[z as 'W']
    if (co > 0) all.push({ key: 'company', label: <><Tok k="tokens/ship_company" width={26} alt="" fallback={null} loading="eager" />Company ×{co}</>, moves: sh.get(`${z}|company`)?.moves ?? [] })
    void pieces
    return { id: z, title: zoneWithPres(z), pieces: all, extra: <Medal icon={zoneIcon(z)} size={30} title={z === 'china' ? 'China' : zoneName(z)} /> }
  })
  const destName = (id: string) => (ZONE_LABEL[id] ? zoneName(id) : presName(id))
  return {
    node: (
      <div class="ops-view ak">
        <OfficeHead office="director_of_trade" title="Director of Trade"><div class="ak-figs"><Figure label="Transfers used">{used} / 2</Figure></div><span class="ev-note">At most two transfers.</span></OfficeHead>
        <div class="small muted">Writers in a Presidency are placed on orders when it trades; each ship in its sea zone (West = Bombay, South = Madras, East = Bengal) lets it fill one more order.</div>
        <TransferPicker groups={[{ title: 'Writers (in Presidencies)', cols: writerCols }, { title: 'Ships (in sea zones)', cols: shipCols }]} destName={destName} noun="writer or ship" onMove={(i) => act(options[i]!)} />
        {doneIdx >= 0 ? (
          <div class="ops-actions">
            <button class="btn primary" onClick={() => act(options[doneIdx]!)}>{used === 0 ? 'No transfers' : 'Done transferring'}</button>
          </div>
        ) : null}
      </div>
    ),
    handled: where(options, (a) => a.type === 'transfer_writer' || a.type === 'transfer_ship' || a.type === 'done'),
  }
})

// ───────────────────────── Governor General: Govern ─────────────────────────
const controlledRegions = (s: GameState): RegionId[] => REGIONS.filter((r) => s.regions[r].controlled)

function GovernAction(p: { s: GameState; options: Action[]; treasury: number; act: (a: Action) => boolean }) {
  const { s, options, act } = p
  const list = amountsOf(options, 'govern', 'spend')
  const vs = list.map((x) => x.v)
  const [spend, setSpend] = useState(defaultSpend(vs))
  const cur = vs.includes(spend) ? spend : defaultSpend(vs)
  const idx = list.find((x) => x.v === cur)?.i
  const done = options.findIndex((a) => a.type === 'done')
  const regs = controlledRegions(s)
  const zam = s.company.passedLaws.includes('law_zamindar_taxes')
  const o = checkOdds(cur)
  const six = atLeastOneSix(cur)
  const failU = zam ? 2 : 1
  useTableTargets(spendSpec('governor_general', vs, cur, setSpend))
  return (
    <div class="ops-view ak">
      <OfficeHead office="governor_general" title="Governor General">
        <div class="ak-figs">
          <Figure label="Your treasury"><Coins n={p.treasury} size={20} /></Figure>
          <Figure label="Success" tone={o.success >= 0.6 ? 'good' : 'warn'}>{pct(o.success)}</Figure>
          <Figure label="Any 6 rolled" tone={six > 0.4 ? 'bad' : 'warn'}>{pct(six)}</Figure>
        </div>
        <span class="ev-note">{cur} {cur === 1 ? 'die' : 'dice'}; a 6 means unrest in every region.</span>
      </OfficeHead>
      <Rule>Govern: how much to spend?</Rule>
      <SpendPicker amounts={vs} value={cur} onChange={setSpend} />
      <Rule right={<>{regs.length} Company region{regs.length === 1 ? '' : 's'}</>}>At stake</Rule>
      <div class="reg-paints">
        {regs.map((r) => <RegionTag key={r} s={s} r={r} />)}
      </div>
      <ul class="ops-list">
        <li class="good-li"><b>Success:</b> you take £{regs.length + (zam ? 3 : 0)} personally, then pick one benefit for each region (ship, regiment, or tax). Only one success per turn.</li>
        <li><b>Failure:</b> +{failU} unrest in each region. You may try again if you can pay for it.</li>
        <li class="bad-li"><b>Catastrophe:</b> as failure, and you lose the office.</li>
        <li><b>Every 6 rolled</b> adds one more unrest to each region, even when you succeed.</li>
      </ul>
      <div class="ops-actions">
        <button class="btn primary big" disabled={idx === undefined} onClick={() => idx !== undefined && act(options[idx]!)}>Govern (£{cur})</button>
        {done >= 0 ? <button class="btn" onClick={() => act(options[done]!)}>Stop governing</button> : null}
      </div>
    </div>
  )
}

/** A region as its real ganjifa painting, name and the unrest cubes on it. */
function RegionTag(p: { s: GameState; r: RegionId; next?: boolean }) {
  const u = p.s.regions[p.r].unrest
  return (
    <span class="reg-tag">
      <Tok k={`tiles/region_${p.r}_paint`} width={34} alt="" class="reg-tag-img" fallback={null} loading="eager" />
      <span class="reg-tag-t"><b>{regionName(p.r)}</b><span class="reg-cubes" title={`unrest ${u}`}>{Array.from({ length: Math.min(u, 6) }, (_, i) => <Icon key={i} name="unrest_cube" size={12} />)}{u === 0 ? <span class="small muted">calm</span> : null}</span></span>
    </span>
  )
}
registerView('ops_gg_action', ({ state, pending, options, act }) => ({
  node: <GovernAction s={state} options={options} treasury={(pending.data as { treasury: number }).treasury} act={act} />,
  handled: where(options, (a) => a.type === 'govern' || a.type === 'done'),
}))

// ───────────────────────── Governor General: benefit per region ─────────────────────────
type Cat = 'ship' | 'regiment' | 'tax'
function GovChoice(p: { s: GameState; options: Action[]; left: number; act: (a: Action) => boolean }) {
  const { s, options, act } = p
  const cats = (['ship', 'regiment', 'tax'] as Cat[]).filter((c) => options.some((a) => a.type === c))
  const [cat, setCat] = useState<Cat>(cats[0] ?? 'tax')
  const c = cats.includes(cat) ? cat : cats[0]!
  const [to, setTo] = useState<string>('balance')
  const taxOpts = options.map((a, i) => ({ a, i })).filter((x) => x.a.type === 'tax')
  const dests = [...new Set(taxOpts.map((x) => x.a.to as string))]
  const dest = dests.includes(to) ? to : dests[0]!
  const shipOpts = options.flatMap((a, i) => (a.type === 'ship' ? [{ zone: a.zone as string, idx: i }] : []))
  const armyOpts = options.flatMap((a, i) => (a.type === 'regiment' ? [{ army: a.army as string, idx: i }] : []))
  useTableTargets(
    c === 'ship'
      ? shippingSpec(shipOpts, null)
      : c === 'regiment'
        ? armySpec(armyOpts)
        : taxDestSpec(s, dests, dest, setTo, { regions: Object.fromEntries(taxOpts.filter((x) => x.a.to === dest).map((x) => [x.a.region as string, x.i])) }),
  )
  const catInfo: Record<Cat, { title: string; sub: string; art: preact.ComponentChildren }> = {
    ship: { title: 'Shipbuilding', sub: 'Place a Company ship in any sea zone (or China). Company ships cost £1 expenses a turn but never founder in storms.', art: <Tok k="tokens/ship_company" width={54} alt="" fallback={null} loading="eager" /> },
    regiment: { title: 'Commission a regiment', sub: 'Add a regiment to an Army (costs £1 expenses a turn; a bigger Army better defends the Company against attacks).', art: <Tok k="tokens/regiment" width={46} alt="" fallback={null} loading="eager" /> },
    tax: { title: 'Tax', sub: '£2 to the Balance or to another office\'s treasury, but +1 unrest in the region taxed (a different region each time).', art: <Coin value={2} size={44} /> },
  }
  return (
    <div class="ops-view ak">
      <OfficeHead office="governor_general" title="Governor General">
        <span class="ev-note"><b>{p.left}</b> choice{p.left === 1 ? '' : 's'} left (one per region, you must choose).</span>
      </OfficeHead>
      <div class="ops-cats">
        {cats.map((k) => (
          <button key={k} type="button" class={`ops-cat ${k === c ? 'on' : ''}`} aria-pressed={k === c} onClick={() => setCat(k)}>
            <span class="ops-cat-art">{catInfo[k].art}</span>
            <b>{catInfo[k].title}</b>
            <span class="small muted">{catInfo[k].sub}</span>
          </button>
        ))}
      </div>
      {c === 'ship' ? (
        <>
          <Rule>Place the ship in</Rule>
          <div class="ops-zonebtns">
            {options.flatMap((a, i) => (a.type === 'ship' ? [
              <button key={i} class="ops-zonebtn" onClick={() => act(a)}>
                <Medal icon={zoneIcon(a.zone)} size={36} />
                <span class="ops-zonebtn-t"><b>{a.zone === 'china' ? 'China' : zoneWithPres(a.zone)}</b></span>
              </button>] : []))}
          </div>
        </>
      ) : null}
      {c === 'regiment' ? (
        <>
          <Rule>Place the regiment in the Army of</Rule>
          <div class="ops-armies">
            {options.flatMap((a, i) => {
              if (a.type !== 'regiment') return []
              const army = s.armies[a.army as Presidency]
              const regs = army.pieces.filter((x) => x.kind === 'regiment').length
              return [
                <button key={i} class="ops-army" onClick={() => act(a)} aria-label={`Place the regiment in the Army of ${presName(a.army)}`}>
                  <ArmyBanner army={a.army as Presidency} />
                  <span class="ops-army-t"><b>{presName(a.army)}</b><span class="small muted">{regs} regiment{regs === 1 ? '' : 's'}, {army.pieces.filter((x) => x.kind === 'officer').length} officers</span></span>
                </button>,
              ]
            })}
          </div>
        </>
      ) : null}
      {c === 'tax' ? (
        <>
          <Rule>Send the £2 to</Rule>
          <div class="ops-btnrow">
            {dests.map((d) => (
              <button key={d} type="button" class={`btn ${d === dest ? 'primary' : ''}`} aria-pressed={d === dest} onClick={() => setTo(d)}>
                {d === 'balance' ? 'Company Balance' : officeName(d)}
                {d !== 'balance' ? <span class="small"> (£{s.offices[d as OfficeId].treasury})</span> : null}
              </button>
            ))}
          </div>
          <Rule right="+1 unrest">Tax which region?</Rule>
          <div class="ops-regbtns">
            {taxOpts.filter((x) => x.a.to === dest).map((x) => (
              <button key={x.i} class="ops-regbtn" onClick={() => act(x.a)} aria-label={`Tax ${regionName(x.a.region)}`}>
                <RegionTag s={s} r={x.a.region as RegionId} />
                <span class="small muted">unrest {s.regions[x.a.region as RegionId].unrest} → {s.regions[x.a.region as RegionId].unrest + 1}</span>
              </button>
            ))}
          </div>
        </>
      ) : null}
    </div>
  )
}
registerView('ops_gg_choice', ({ state, pending, options, act }) => ({
  node: <GovChoice s={state} options={options} left={(pending.data as { left: number }).left} act={act} />,
  handled: where(options, (a) => a.type === 'ship' || a.type === 'regiment' || a.type === 'tax'),
}))

// ───────────────────────── Superintendent: Trade in China ─────────────────────────
registerView('ops_china_action', ({ state: s, pending, options, act }) => {
  const d = pending.data as { ships: number; icons: number }
  const per = s.company.passedLaws.includes('law_envoy_to_china') ? 5 : 4
  const o = checkOdds(d.ships)
  const payout = per * d.icons
  const t = options.findIndex((a) => a.type === 'trade')
  const pass = options.findIndex((a) => a.type === 'pass')
  const regs = controlledRegions(s).filter((r) => REGION_DEFS[r].exportIcons > 0)
  return {
    node: (
      <div class="ops-view ak">
        <OfficeHead office="superintendent_china" title="Superintendent of Trade in China">
          <div class="ak-figs">
            <Figure label="Ships in China">{d.ships}</Figure>
            <Figure label="If it works" tone="good"><Coins n={payout} size={18} /></Figure>
            <Figure label="Your cut"><Coins n={d.icons} size={18} /></Figure>
          </div>
          <span class="ev-note">{d.ships} {d.ships === 1 ? 'die' : 'dice'}; £{per} × {d.icons} export icons.</span>
        </OfficeHead>
        <OddsBar dice={d.ships} label={`${d.ships} ${d.ships === 1 ? 'die' : 'dice'} (one per ship)`} />
        <div class="small">
          Expected: <b>£{(o.success * payout).toFixed(1)}</b> for the Company Balance and £{(o.success * d.icons).toFixed(1)} for you. Catastrophe ({pct(o.catastrophe)}) loses the office. <span class="muted">You get one attempt per turn.</span>
        </div>
        <Rule>Export icons in Company regions</Rule>
        <div class="reg-paints">
          {regs.map((r) => (
            <span class="reg-tag" key={r}>
              <Tok k={`tokens/control_${r}`} width={30} alt="" fallback={null} loading="eager" />
              <span class="reg-tag-t"><b>{regionName(r)}</b><span class="reg-cubes">{Array.from({ length: REGION_DEFS[r].exportIcons }, (_, i) => <Icon key={i} name="export" size={16} />)}</span></span>
            </span>
          ))}
        </div>
        <div class="ops-actions">
          <button class="btn primary big" onClick={() => t >= 0 && act(options[t]!)}>Trade in China ({d.ships} {d.ships === 1 ? 'die' : 'dice'})</button>
          {pass >= 0 ? <button class="btn" onClick={() => act(options[pass]!)}>Don't trade</button> : null}
        </div>
      </div>
    ),
    handled: where(options, (a) => a.type === 'trade' || a.type === 'pass'),
  }
})
void cap
