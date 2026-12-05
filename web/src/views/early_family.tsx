// family_action: the six family actions as a printed list (the board's own action icons, coins for costs, why-disabled),
// the marker rule, the free extra writer, the Court of Directors (Stock Exchange) picker and the choose-a-prize-to-give-up prompt.
// Only SELECTS among the engine's options.
import { Fragment } from 'preact'
import { useState } from 'preact/hooks'
import { PRIZES, STOCK_PRICES } from '../../../engine/src/data/index.js'
import { Game } from '../../../engine/src/game.js'
import { supply, vacantOffices } from '../../../engine/src/mech/basic.js'
import { currentExtraAction, viability, workshopPrice } from '../../../engine/src/phases/family.js'
import { seekSharePrice } from '../../../engine/src/phases/hooks.js'
import type { Action, FamilyAction, GameState, Presidency } from '../../../engine/src/types.js'
import { PRESIDENCIES } from '../../../engine/src/types.js'
import { Art, Coin } from '../components/Art.js'
import { Coins, Figure, Medal, PieceDisc, Price, Rule } from '../components/ArtKit.js'
import { ActionRoundel } from '../components/FamilyArt.js'
import { Segmented } from '../components/ui.js'
import { asset } from '../lib/assets.js'
import { regionName } from '../lib/format.js'
import { Who, allIdx, plural } from './early_common.js'
import { LAWS } from '../../../engine/src/data/index.js'
import { registerView, where } from './registry.js'
import type { DecisionProps } from './registry.js'
import { add, newPlan, prizeAnchor, specOf, stockAnchor, writersBoxAnchor } from './people_targets.js'
import { useTableTargets, type TableSpec } from './table_targets.js'
import { familyMatSpec, mergeSpec } from './mat_targets.js'

const ORDER: FamilyAction[] = ['enlist_writer', 'enlist_officer', 'seek_share', 'purchase_shipyard', 'purchase_workshop', 'purchase_luxury']
/** icon = the printed icon on the Family board's action row (icons/icon_<name>) */
const META: Record<FamilyAction, { icon: string; title: string; params: boolean }> = {
  enlist_writer: { icon: 'writer', title: 'Enlist a writer', params: true },
  enlist_officer: { icon: 'officer', title: 'Enlist an officer', params: false },
  seek_share: { icon: 'company_share', title: 'Seek a Company share', params: true },
  purchase_shipyard: { icon: 'shipping', title: 'Buy a shipyard', params: false },
  purchase_workshop: { icon: 'manufacturing', title: 'Buy a workshop', params: false },
  purchase_luxury: { icon: 'social', title: 'Buy a luxury', params: false },
}
const pk = (a: Action): Presidency[] => (a.presidencies as Presidency[] | undefined) ?? []
export interface WriterSel { two: boolean; a: Presidency; b: Presidency; step: 0 | 1 }

export function FamilyView(p: DecisionProps) {
  const { state, pending, options, act } = p
  const me = pending.player!
  const pl = state.players[me]!
  const data = pending.data as { stage?: string; action?: FamilyAction }
  const stage = data.stage ?? 'main'
  const viaExtra = stage === 'extra'
  const g = new Game(state) // read-only helper: engine predicates (viability, prices) want a Game
  const [sel, setSel] = useState<FamilyAction | null>(null)
  const [choice, setChoice] = useState<number[] | null>(null)
  const actions = data.action ? [data.action] : ORDER
  const idxOf = (a: FamilyAction) => where(options, (o) => o.type === 'family_action' && o.action === a)
  const passIdx = where(options, (o) => o.type === 'pass')
  const vacancies = vacantOffices(state).length
  const extra = currentExtraAction(state)
  /** act on a set of options that differ only in which prize gives up a piece */
  const go = (idxs: number[]) => {
    if (idxs.length === 1) act(options[idxs[0]!]!)
    else if (idxs.length > 1) setChoice(idxs)
  }

  const supplyN = Math.max(0, supply(state, me))
  const marker = pl.opportunityRemoved ? null : pl.opportunity

  // ── the board answers the question: Presidency writer boxes, Stock Exchange ovals, prizes (see NOTES/table_decisions_people.md) ──
  const [wr, setWr] = useState<WriterSel>({ two: false, a: 'bombay', b: 'bombay', step: 0 })
  // ... and your own mat answers "which action": a ring on each printed roundel (the dock raises the mat by itself; see NOTES/table_mats.md)
  const matLabel = (a: FamilyAction): string => {
    const price = a === 'purchase_shipyard' ? 2 : a === 'purchase_luxury' ? 4 : a === 'purchase_workshop' ? workshopPrice(g, me, pl.opportunity, viaExtra) : 0
    return `${META[a].title}${price ? `, £${price}` : ''}${stage === 'main' && marker === a ? ' (twice)' : ''}`
  }
  useTableTargets(mergeSpec(
    familyBoardSpec({ state, me, g, options, sel, choice, wr, setWr, go }),
    familyMatSpec({ actions, options, sel, choice, params: (a) => META[a].params, label: matLabel, setSel, go }),
  ))

  return (
    <div class="ev ak">
      <div class="ak-figs">
        <Figure label="Your cash"><Coins n={pl.cash} size={18} /></Figure>
        <Figure label="Pieces in supply" tone={supplyN === 0 ? 'warn' : undefined}>{supplyN}</Figure>
        <Figure label="Vacant offices">{vacancies}</Figure>
        <Figure label="Your marker">{pl.opportunityRemoved ? 'removed' : marker ? META[marker].title.replace(/^(Enlist|Buy|Seek) (a |an )?/, '') : 'not placed'}</Figure>
      </div>

      {stage === 'main' && marker ? (
        <p class="ev-line">Your marker is on <b>{META[marker].title}</b>. Choose it again and you take it <b>twice</b>; any other action moves the marker.</p>
      ) : null}
      {stage === 'main' && !marker && !pl.opportunityRemoved ? <p class="ev-line">Your marker is not placed yet. It goes to the action you choose.</p> : null}
      {stage === 'repeat' ? (
        <p class="ev-line">Your marker was already here, so you take this action a second time.</p>
      ) : null}
      {stage === 'extra' ? (
        <div class="ev-line"><div>An extra action{extra ? <> from {LAWS[extra.law]?.name ?? 'a passed law'}</> : null}, if you like. Your marker stays where it is.</div></div>
      ) : null}
      {vacancies >= 4 && stage !== 'extra' && actions.includes('enlist_writer') && idxOf('enlist_writer').some((i) => pk(options[i]!).length === 2) ? (
        <p class="ev-line">{vacancies} offices are vacant, so a writer enlisted now brings a second one free.</p>
      ) : null}

      {/* side by side (owner, round 13: "do side by side instead of one long ass list ... too much text which can be shown on hover"): each action is
          its roundel, name and price; what it brings opens on hover or focus; the place to put a writer or a share opens under the row */}
      <div class="ev-tiles" role="group" aria-label="Family actions">
        {actions.map((a) => {
          const idxs = idxOf(a)
          const why = idxs.length ? null : (viability(g, me, a, viaExtra) ?? 'Not available right now')
          return <ActionRow key={a} a={a} state={state} me={me} g={g} viaExtra={viaExtra} why={why} idxs={idxs} marker={stage === 'main' ? marker : null} sel={sel === a} onSelect={() => setSel(sel === a ? null : a)} go={go} />
        })}
      </div>
      {sel === 'enlist_writer' && actions.includes(sel) ? <WriterPanel state={state} me={me} options={options} idxs={idxOf(sel)} go={go} vacancies={vacancies} wr={wr} setWr={setWr} /> : null}
      {sel === 'seek_share' && actions.includes(sel) ? <SharePanel state={state} me={me} g={g} options={options} idxs={idxOf(sel)} go={go} /> : null}

      {choice ? (
        <div class="ev-panel" role="group" aria-label="Choose which prize gives up a piece">
          <Rule>You have no family piece left to place</Rule>
          <p class="ev-lead">The rules make you take one off a prize. That family member goes back to your supply and you lose that prize’s victory points. Choose which one.</p>
          <div class="ev-prizes">
            {choice.map((i) => {
              const fp = options[i]!.fromPrize
              const prize = PRIZES[Number(Array.isArray(fp) ? fp[0] : fp)]
              if (!prize) return null
              return (
                <button key={i} type="button" class="ev-prizepick" onClick={() => act(options[i]!)} aria-label={`Take a piece off prize ${prize.index + 1} and lose ${prize.vp} victory points`}>
                  <Art k={`board/prize_${prize.index + 1}`} width="100%" alt={`Prize ${prize.index + 1}`} fallback={<span class="ev-card-t">Prize {prize.index + 1}</span>} />
                  <span class="ev-prizepick-l"><span>Prize {prize.index + 1}, upkeep £{prize.upkeep}/turn</span><b class="bad">−{prize.vp} VP</b></span>
                </button>
              )
            })}
          </div>
          <div class="ev-actions"><button class="btn" type="button" onClick={() => setChoice(null)}>Back</button></div>
        </div>
      ) : null}

      {passIdx.length ? (
        <div class="ev-actions">
          <button class="btn" type="button" onClick={() => act(options[passIdx[0]!]!)}>Skip the extra action</button>
        </div>
      ) : null}
    </div>
  )
}

/** The family decision on the printed board: a ring on each Presidency's writers box (enlist a writer), each free Stock Exchange oval (seek a share), or each prize (give up a piece). Pure: tested in test/table_decisions_people.test.tsx. */
export function familyBoardSpec(i: { state: GameState; me: number; g: Game; options: Action[]; sel: FamilyAction | null; choice: number[] | null; wr: WriterSel; setWr: (w: WriterSel) => void; go: (idxs: number[]) => void }): TableSpec | null {
  const { state, me, g, options, sel, choice, wr, setWr, go } = i
  const idxOf = (a: FamilyAction) => where(options, (o) => o.type === 'family_action' && o.action === a)
  const writerIdx = idxOf('enlist_writer')
  const findW = (list: Presidency[]) => writerIdx.filter((k) => JSON.stringify(pk(options[k]!)) === JSON.stringify(list))
  const boardClick = (name: string) => {
    const pr = PRESIDENCIES.find((x) => writersBoxAnchor(x) === name)
    if (pr) {
      if (!wr.two) go(findW([pr]))
      else if (wr.step === 0) setWr({ ...wr, a: pr, step: 1 })
      else { setWr({ ...wr, b: pr, step: 0 }); go(findW([wr.a, pr])) }
      return
    }
    const slot = STOCK_PRICES.findIndex((_, k) => stockAnchor(k) === name)
    if (slot >= 0) go(idxOf('seek_share').filter((k) => Number(options[k]!.slot) === slot))
  }
  const boardPlan = newPlan()
  const local: Record<string, { label?: string; onPick: () => void }> = {}
  const localAt = (anchor: string, idxs: number[], label: string) => {
    if (idxs.length === 1) add(boardPlan, anchor, idxs[0]!, label)
    else if (idxs.length > 1) local[anchor] = { label, onPick: () => boardClick(anchor) }
  }
  if (choice) {
    for (const k of choice) {
      const fp = options[k]!.fromPrize
      const prize = PRIZES[Number(Array.isArray(fp) ? fp[0] : fp)]
      if (prize) add(boardPlan, prizeAnchor(prize.index), k, `Lose ${prize.vp} VP`)
    }
  } else if (sel === 'enlist_writer') {
    for (const pr of PRESIDENCIES) {
      if (!wr.two) localAt(writersBoxAnchor(pr), findW([pr]), `Writer: ${regionName(pr)}`)
      else if (writerIdx.some((k) => pk(options[k]!).includes(pr))) local[writersBoxAnchor(pr)] = { label: `${wr.step === 0 ? 'First' : 'Bonus'} writer: ${regionName(pr)}`, onPick: () => boardClick(writersBoxAnchor(pr)) }
    }
  } else if (sel === 'seek_share') {
    STOCK_PRICES.forEach((base, k) => {
      if (state.stock[k] !== null) return
      localAt(stockAnchor(k), idxOf('seek_share').filter((j) => Number(options[j]!.slot) === k), `£${seekSharePrice(g, me, k, base)}`)
    })
  }
  return specOf(boardPlan, local)
}

function ActionRow(p: { a: FamilyAction; state: GameState; me: number; g: Game; viaExtra: boolean; why: string | null; idxs: number[]; marker: FamilyAction | null; sel: boolean; onSelect: () => void; go: (i: number[]) => void }) {
  const { a, state, me, g, why, idxs } = p
  const m = META[a]
  const off = idxs.length === 0
  const pl = state.players[me]!
  let price = 0
  let range: [number, number] | null = null
  let gets: string[] = []
  switch (a) {
    case 'enlist_writer':
      gets = ['A writer waits in a Presidency of your choice', 'Earns you £1 each time that Presidency’s President places it on an order', 'A candidate for President and Governor jobs']
      break
    case 'enlist_officer':
      gets = ['An officer-in-training for the armies', 'Can become a Commander, Governor or Military Affairs']
      break
    case 'seek_share':
      range = [Math.min(...STOCK_PRICES), Math.max(...STOCK_PRICES)]
      gets = ['A family piece on the Stock Exchange', 'Becomes a Company share when the Company borrows', 'Shares pay dividends and score VP if the Company thrives']
      break
    case 'purchase_shipyard':
      price = 2
      gets = ['A shipping enterprise', '£1 per turn once its ship is fitted', '1 vote in Parliament']
      break
    case 'purchase_workshop': {
      price = workshopPrice(g, me, pl.opportunity, p.viaExtra)
      gets = ['A manufacturing enterprise', '£1 bonus every turn', '2 votes in Parliament', price < 5 ? 'Industry Subsidy applies: cheaper this time' : 'Worth 1 VP if the Company fails']
      break
    }
    case 'purchase_luxury':
      price = 4
      gets = ['+2 VP right away (while you hold it)', 'A social enterprise', 'Carries a window tax icon']
      break
  }
  const need = range ? range[0] : price
  const reason = need > 0 && pl.cash < need ? `You need £${need - pl.cash} more (you have £${pl.cash})` : (why ?? '')
  const label = m.params ? (p.sel ? 'Put it away' : 'Choose where') : price > 0 ? `Buy for £${price}` : 'Enlist'
  const tip = `ev-more-${a}`
  return (
    <div class={`ev-tile ${off ? 'off' : ''} ${p.sel ? 'on' : ''} ${p.marker === a ? 'me' : ''}`}>
      <button class="ev-tile-b" type="button" disabled={off} aria-label={`${label} (${m.title})`} aria-describedby={off ? undefined : tip} aria-expanded={m.params ? p.sel : undefined} onClick={() => (m.params ? p.onSelect() : p.go(idxs))}>
        <ActionRoundel action={a} size={76} title={m.title} />
        <span class="ev-tile-t">{m.title}</span>
        <span class="ev-tile-p">{range ? <>£{range[0]} to £{range[1]}</> : price > 0 ? <>£{price}</> : <>Free</>}{p.marker === a ? <i>, twice</i> : null}</span>
        {off ? <span class="ev-reason">{reason}</span> : <span class="ev-tile-go">{label}</span>}
      </button>
      {off ? null : <ul class="ev-tile-more" id={tip} role="tooltip">{gets.map((t) => <li key={t}>{t}</li>)}</ul>}
    </div>
  )
}

const PRES_ICON: Record<Presidency, string> = { bombay: 'crown_bombay', madras: 'crown_madras', bengal: 'crown_bengal' }

function WriterPanel(p: { state: GameState; me: number; options: Action[]; idxs: number[]; go: (i: number[]) => void; vacancies: number; wr: WriterSel; setWr: (w: WriterSel) => void }) {
  const { state, options, idxs } = p
  const hasDouble = idxs.some((i) => pk(options[i]!).length === 2)
  const { two, a, b } = p.wr
  const setTwo = (v: boolean) => p.setWr({ ...p.wr, two: v, step: 0 })
  const setA = (v: Presidency) => p.setWr({ ...p.wr, a: v, step: 0 })
  const setB = (v: Presidency) => p.setWr({ ...p.wr, b: v, step: 0 })
  const find = (list: Presidency[]) => idxs.filter((i) => JSON.stringify(pk(options[i]!)) === JSON.stringify(list))
  const tile = (pr: Presidency, onClick: () => void, on?: boolean) => {
    const pres = state.offices[`president_${pr}` as keyof typeof state.offices]
    return (
      <button key={pr} type="button" class={`ev-pres-t ${on ? 'on' : ''}`} onClick={onClick} aria-pressed={on}>
        <Medal icon={PRES_ICON[pr]} size={46} />
        <span class="ev-pres-b">
          <span class="ev-card-t">{regionName(pr)}</span>
          <span class="ev-note">President: {pres?.holder != null ? <Who state={state} id={pres.holder} /> : <i>vacant</i>}</span>
          <span class="ev-note ev-pres-w">Writers waiting: {state.writers[pr].length ? state.writers[pr].map((o, i) => <PieceDisc key={i} state={state} owner={o} icon="writer" size={22} title={`${state.players[o]?.name ?? 'Player'}’s writer`} />) : 'none'}</span>
        </span>
      </button>
    )
  }
  return (
    <div class="ev-panel" role="group" aria-label="Where to enlist your writer">
      <Rule>Which Presidency?</Rule>
      <p class="ev-lead">A writer waits in that Presidency’s box. Whenever its President trades and places your writer on an order you take £1, and writers are who the Company promotes to President or Governor of that region.</p>
      {hasDouble ? <Segmented label="Writers to enlist" value={two ? 2 : 1} onChange={(v) => setTwo(v === 2)} options={[{ value: 1, label: '1 writer' }, { value: 2, label: '2 writers (free bonus)' }]} /> : null}
      {!two ? (
        <div class="ev-pres">{PRESIDENCIES.map((pr) => tile(pr, () => p.go(find([pr]))))}</div>
      ) : (
        <>
          <div class="ev-group-title">First writer</div>
          <div class="ev-pres">{PRESIDENCIES.map((pr) => tile(pr, () => setA(pr), a === pr))}</div>
          <div class="ev-group-title">Bonus writer</div>
          <div class="ev-pres">{PRESIDENCIES.map((pr) => tile(pr, () => setB(pr), b === pr))}</div>
          <div class="ev-actions">
            <button class="btn primary" type="button" disabled={find([a, b]).length === 0} onClick={() => p.go(find([a, b]))}>Enlist both, {regionName(a)} and {regionName(b)}</button>
          </div>
        </>
      )}
    </div>
  )
}

/** The Stock Exchange: the real printed Court of Directors ovals, with the family pieces on them and a hot-spot over each free one. */
const COURT_CROP_H = 492
function SharePanel(p: { state: GameState; me: number; g: Game; options: Action[]; idxs: number[]; go: (i: number[]) => void }) {
  const { state, me, g, options, idxs } = p
  const debt = state.company.debt
  const occupied = (i: number) => state.stock[i] !== null
  const canBuy = (i: number) => idxs.filter((k) => Number(options[k]!.slot) === i)
  const court = asset('board/court_of_directors')
  const centres = (court?.centers ?? {}) as Record<string, [number, number]>
  const slot = (i: number) => {
    const base = STOCK_PRICES[i]!
    const price = seekSharePrice(g, me, i, base)
    const ok = canBuy(i)
    const rank = state.stock.slice(i + 1).filter((x) => x !== null).length
    const conv = debt > rank
    return { i, base, price, ok, rank, conv }
  }
  return (
    <div class="ev-panel" role="group" aria-label="Stock Exchange">
      <Rule>Pick a Stock Exchange space</Rule>
      <p class="ev-lead">
        Your piece goes on an empty space and you pay its price. When everyone has acted, the Company issues one new share per point of Company Debt (now {debt}), converting the <b>rightmost</b> pieces first. Cheap spaces on the left usually wait longer.
      </p>
      {court ? (
        <div class="ev-court" style={{ aspectRatio: `${court.w} / ${COURT_CROP_H}` }}>
          <Art k="board/court_of_directors" width="100%" class="ev-court-img" loading="eager" alt="The Court of Directors: five Stock Exchange spaces" />
          {STOCK_PRICES.map((_, i) => {
            const c = centres[`stock_${i}`]
            if (!c) return null
            const s = slot(i)
            const owner = state.stock[i] ?? null
            const pos = { left: `${(c[0] / court.w) * 100}%`, top: `${(c[1] / COURT_CROP_H) * 100}%` }
            return (
              <Fragment key={i}>
                <button type="button" class={`ev-spot ${owner !== null ? 'taken' : ''}`} style={pos} disabled={s.ok.length === 0} onClick={() => p.go(s.ok)}
                  aria-label={owner !== null ? `Space £${s.base}: taken by ${state.players[owner]?.name ?? 'a player'}` : `Space £${s.base}: pay £${s.price}${s.conv ? ', becomes a share now' : ''}`}>
                  {owner !== null ? <PieceDisc state={state} owner={owner} icon="company_share" size={40} title={`${state.players[owner]?.name ?? 'Player'}’s piece`} /> : null}
                </button>
                <span class="ev-spot-l" style={{ left: pos.left, top: `${((c[1] + 84) / COURT_CROP_H) * 100}%` }}>
                  {owner !== null ? <Who state={state} id={owner} you={me} /> : s.ok.length ? <>{s.price !== s.base ? <b>pay £{s.price}</b> : null}<small>{s.conv ? '→ share now' : 'waits'}</small></> : <span class="ev-reason">need £{s.price - state.players[me]!.cash} more</span>}
                </span>
              </Fragment>
            )
          })}
        </div>
      ) : (
        <div class="ev-stock">
          {STOCK_PRICES.map((_, i) => {
            const s = slot(i)
            return (
              <button key={i} type="button" class={`ev-slot ${occupied(i) ? 'taken' : ''}`} disabled={s.ok.length === 0} onClick={() => p.go(s.ok)} aria-label={occupied(i) ? `Space £${s.base}: taken` : `Space £${s.base}: pay £${s.price}`}>
                <span class="price">£{s.price}{s.price !== s.base ? <small class="muted"> (was £{s.base})</small> : null}</span>
                {occupied(i) ? <Who state={state} id={state.stock[i]!} you={me} /> : state.players[me]!.cash < s.price ? <span class="ev-reason">need £{s.price - state.players[me]!.cash} more</span> : <span class="ev-tag">free space</span>}
                {!occupied(i) && s.ok.length ? <span class="ev-note">{s.conv ? '→ share now' : `waits (${plural(s.rank, 'piece')} ahead)`}</span> : null}
              </button>
            )
          })}
        </div>
      )}
      <p class="ev-note">“→ share now” means that, as things stand, your piece would be converted this turn. Shares also give you a say in who becomes Chairman.</p>
    </div>
  )
}

registerView('family_action', (p) => {
  if ((p.pending.data as { stage?: string }).stage === 'crown') return { node: null, handled: [] }
  return { node: <FamilyView {...p} />, handled: allIdx(p.options.length) }
})
