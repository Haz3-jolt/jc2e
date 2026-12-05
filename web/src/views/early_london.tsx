// London Season: retirement ladders (london_retire, econ_retire, firms_special_retire) and the Prestige card display (london_prestige).
import { useState } from 'preact/hooks'
import { BLACKMAIL, PRESTIGE, PRIZES } from '../../../engine/src/data/index.js'
import { Game } from '../../../engine/src/game.js'
import { allowedPrizes, cannotTakeCard } from '../../../engine/src/phases/hooks.js'
import { discountedCost } from '../../../engine/src/phases/london.js'
import { sharesOf, supply } from '../../../engine/src/mech/basic.js'
import type { GameState, PlayerId } from '../../../engine/src/types.js'
import { extraDiscounts } from '../../../engine/src/phases/hooks.js'
import { PrizeBoxes } from '../components/PrizeBoxes.js'
import { CardFace } from '../components/ArtKit.js'
import { Segmented } from '../components/ui.js'
import { useStore } from '../lib/store.js'
import { cap, playerName } from '../lib/format.js'
import { canSeePrivate, session } from '../session.js'
import { Fact, Who, allIdx, plural } from './early_common.js'
import { registerView, where } from './registry.js'
import { PeopleTargets } from './people_targets_ui.js'
import { newPlan, prizeAnchor, specOf } from './people_targets.js'
import { useTableTargets } from './table_targets.js'
import { askConfirm, commitNote } from '../lib/autoadvance.js'
import type { DecisionProps } from './registry.js'

// ───────────────────────────── retirement ─────────────────────────────
type Mode = 'london' | 'final' | 'special_london' | 'special_final'

/** Spouse retirement discounts still unused this London Season / Final Scoring (plus Letters of Introduction). */
function discountsOf(s: GameState, p: PlayerId): { id: string; amount: number; name: string }[] {
  const pl = s.players[p]!
  const own = pl.spouses.filter((id) => !pl.discountUsed[id] && (PRESTIGE[id]?.discount ?? 0) > 0).map((id) => ({ id, amount: PRESTIGE[id]!.discount, name: PRESTIGE[id]!.name }))
  const extra = extraDiscounts(s, p).filter((d) => !pl.discountUsed[d.id]).map((d) => ({ ...d, name: PRESTIGE[d.id]?.name ?? BLACKMAIL[d.id]?.name ?? 'Letters of Introduction' }))
  return [...own, ...extra].sort((a, b) => b.amount - a.amount)
}

function RetireView(p: DecisionProps & { mode: Mode }) {
  const { state, pending, options, act, mode } = p
  const me = pending.player!
  const pl = state.players[me]!
  const special = mode.startsWith('special')
  const final = mode === 'final' || mode === 'special_final'
  const data = pending.data as { pensioners?: number; cap?: number }
  const g = new Game(state)
  const allowed = allowedPrizes(g, me)
  const discounts = discountsOf(state, me)
  const [useDisc, setUseDisc] = useState(true)
  const retireType = special ? 'special_retire' : 'retire'
  const skipIdx = where(options, (o) => o.type === 'skip_retirement' || o.type === 'skip_special_retirement')
  const optFor = (prize: number) => {
    const mine = options.flatMap((o, i) => (o.type === retireType && o.prize === prize ? [i] : []))
    return mine.find((i) => options[i]!.useDiscounts === useDisc) ?? mine[0] ?? null
  }
  const costOf = (prize: number) => discountedCost(state, me, PRIZES[prize]!.cost, discounts.length > 0 && useDisc)
  const rows = PRIZES.map((pr) => {
    const o = optFor(pr.index)
    const { cost, used } = costOf(pr.index)
    let why = ''
    if (o === null) {
      if (!allowed.includes(pr.index)) why = 'Lord Highgate: you may only retire to the 8 or 12 VP prizes'
      else if (special && data.cap !== undefined && cost > data.cap) why = `Over the £${data.cap} limit for a special retirement`
      else if (pl.cash < cost) why = `Need £${cost - pl.cash} more`
      else why = 'Not available'
    }
    return { pr, o, cost, used, why }
  })
  const best = rows.filter((r) => r.o !== null).reduce<number>((m, r) => Math.max(m, r.pr.vp), -1)
  const canAny = rows.some((r) => r.o !== null)
  const bestIdx = best > 0 ? (rows.find((r) => r.o !== null && r.pr.vp === best)?.pr.index ?? null) : null
  const discTotal = discounts.reduce((n, d) => n + d.amount, 0)
  // the painted prizes on the board are the control: a ring on every prize you can retire onto, with its price
  // Retiring is the one move that keeps a question (flow_friction.md): it costs money for good and fixes upkeep every turn. The question sits in the undo toast's slot, not in a modal.
  const ask = (prize: number) => {
    const r = rows[prize]
    if (!r || r.o === null) return
    const o = options[r.o]!
    askConfirm({ label: `Retire onto Prize ${r.pr.index + 1}?`, detail: `£${r.cost} now, ${r.pr.vp} VP, upkeep £${r.pr.upkeep} a turn`, confirm: 'Retire', onConfirm: () => { commitNote(`Retired onto Prize ${r.pr.index + 1} (£${r.cost}, ${r.pr.vp} VP)`); act(o) } })
  }
  const retireLocal: Record<string, { label: string; onPick: () => void }> = {}
  for (const r of rows) if (r.o !== null) retireLocal[prizeAnchor(r.pr.index)] = { label: `£${r.cost}, ${r.pr.vp} VP`, onPick: () => ask(r.pr.index) }
  useTableTargets(specOf(newPlan(), retireLocal, { hint: 'Click the prize to retire onto' }))

  return (
    <div class="ev">
      <div class="ev-strip">
        <Fact label="Your cash">£{pl.cash}</Fact>
        {special ? <Fact label="Special retirement limit">£{data.cap ?? 0}</Fact> : <Fact label="Pensioners waiting">{data.pensioners ?? 0}</Fact>}
        {special ? <Fact label="Pieces in supply">{Math.max(0, supply(state, me))}</Fact> : null}
        {discounts.length ? <Fact label="Spouse discounts" tone="good">−£{discTotal}</Fact> : null}
      </div>
      <p class="ev-lead">
        {special
          ? `A firm you own a share in paid a good dividend, so you may take ONE extra retirement using a piece from your supply instead of a pensioner (total cost up to £${data.cap ?? 0}). The piece joins a prize and you gain its victory points now.`
          : final
            ? 'The Company survived, so your retired officeholders get a last chance to retire onto a prize for victory points. No prestige cards are taken now.'
            : 'Your retired officeholder is a pensioner. Pay for a prize and the pensioner moves onto it, scoring its victory points now. In return you pay upkeep for it every turn.'}
      </p>
      {discounts.length ? (
        <div class="ev-panel">
          <Segmented label="Spouse discounts" value={useDisc ? 'on' : 'off'} onChange={(v) => setUseDisc(v === 'on')} options={[{ value: 'on', label: `Use discounts −£${discTotal}` }, { value: 'off', label: 'Save them' }]} />
          <span class="ev-note">{discounts.map((d) => `${d.name} −£${d.amount}`).join(', ')}. Each discount works once per {final ? 'Final Scoring' : 'London Season'} and is spent only if it lowers the price.{!final && !special ? ' Money you spend here decides who picks first from the London Season Display.' : ''}</span>
        </div>
      ) : null}
      {!canAny ? <div class="ev-banner warn"><div>{special ? 'No prize fits your limit and budget.' : 'You cannot afford any prize right now.'} You can only decline.</div></div> : null}
      <PrizeBoxes
        s={state}
        onPick={(i) => ask(i)}
        disabled={Object.fromEntries(rows.map((r) => [r.pr.index, r.o === null ? r.why : undefined]))}
        costs={Object.fromEntries(rows.map((r) => [r.pr.index, r.cost]))}
        best={bestIdx}
      />
      {rows.some((r) => r.o !== null && r.used.length) ? (
        <ul class="ev-discnotes">
          {rows.filter((r) => r.o !== null && r.used.length).map((r) => (
            <li key={r.pr.index} class="ev-note">Prize {r.pr.index + 1}: <s>£{r.pr.cost}</s> £{r.cost}, using {r.used.map((id) => PRESTIGE[id]?.name ?? 'a discount').join(' + ')}</li>
          ))}
        </ul>
      ) : null}
      <p class="ev-note">{final ? 'The game ends after this retirement, so no upkeep or window tax is paid on these prizes; window icons only break ties in the final score.' : 'Upkeep and window tax are paid in later phases. If you cannot pay a prize’s upkeep the family member goes back to your supply and you lose that prize’s VP. A piece on a prize can also be taken off it if you ever run out of family pieces.'}{bestIdx !== null ? ' The brass outline marks the prize worth the most points you can afford.' : ''}</p>
      {skipIdx.length ? (
        <div class="ev-actions">
          <button class={`btn ${canAny ? '' : 'primary'}`} type="button" onClick={() => act(options[skipIdx[0]!]!)}>
            {special ? 'Decline the special retirement' : final ? 'Stop retiring' : 'Don’t retire' + (data.pensioners && data.pensioners > 1 ? ' (the rest wait)' : '')}
          </button>
          {!special && !final ? <span class="ev-note">Pensioners you don’t retire go back to your supply at the end of the Season, with no points.</span> : null}
        </div>
      ) : null}
    </div>
  )
}
registerView('london_retire', (p) => ({ node: <RetireView {...p} mode="london" />, handled: allIdx(p.options.length) }))
registerView('econ_retire', (p) => ({ node: <RetireView {...p} mode="final" />, handled: allIdx(p.options.length) }))
registerView('firms_special_retire', (p) => ({
  node: <RetireView {...p} mode={(p.pending.data as { mode?: string }).mode === 'final' ? 'special_final' : 'special_london'} />,
  handled: allIdx(p.options.length),
}))

// ───────────────────────────── prestige display ─────────────────────────────
/** What taking a spouse would force on this family right now. */
function spouseWarnings(s: GameState, me: PlayerId, id: string): string[] {
  const ents = Object.values(s.enterprises).filter((e) => e.owner === me)
  const n = (k: string) => ents.filter((e) => e.kind === k).length
  const pl = s.players[me]!
  const out: string[] = []
  switch (id) {
    case 'spouse_esther_summerson':
      if (pl.blackmail.length) out.push(`You hold ${plural(pl.blackmail.length, 'blackmail card')}: they must be traded or discarded.`)
      break
    case 'spouse_john_thorpe':
      if (n('workshop')) out.push(`You own ${plural(n('workshop'), 'workshop')}: trade or discard them.`)
      break
    case 'spouse_violet_effingham':
      if (n('shipyard')) out.push(`You own ${plural(n('shipyard'), 'shipyard')}: trade or return them.`)
      break
    case 'spouse_joseph_sedley':
      if (sharesOf(s, me)) out.push(`You hold ${plural(sharesOf(s, me), 'Company share')}${s.chairman === me ? ' and the Chairmanship (it becomes vacant)' : ''}: trade or lose them.`)
      break
    case 'spouse_lady_glencora':
      if (pl.opportunity) out.push('Your opportunity marker is removed from the game for good.')
      break
    case 'spouse_lady_newcome':
      if (ents.length) out.push('Your enterprises stop casting votes in Parliament.')
      break
  }
  return out
}

function PrestigeView(p: DecisionProps) {
  const { state, pending, options, act } = p
  const me = pending.player!
  const sess = useStore(session, (x) => x)
  const mayPeek = canSeePrivate(sess, me)
  const [peeked, setPeeked] = useState<string[]>([])
  const display = (pending.data as { display: string[] }).display
  const g = new Game(state)
  const idx = (type: string, i: number) => options.findIndex((o) => o.type === type && o.index === i)
  const deckIdx = where(options, (o) => o.type === 'take_deck_top')
  return (
    <div class="ev ak">
      <p class="ev-lead">You retired this season, so you must <b>take one card or discard one</b> from the display. Whatever is left is thrown away when everyone has chosen, and the display refills with fresh cards.</p>
      <div class="ak-faces">
        {display.map((id, i) => {
          const pd = PRESTIGE[id]
          const bm = BLACKMAIL[id]
          const take = idx('take_prestige', i)
          const disc = idx('discard_prestige', i)
          const why = take < 0 ? cannotTakeCard(g, me, id) : null
          const open = peeked.includes(id)
          const warn = pd?.kind === 'spouse' ? spouseWarnings(state, me, id) : []
          const faceKey = pd ? id : open && bm ? id : 'cards/back_blackmail'
          const title = pd ? pd.name : open && bm ? bm.name : 'Secret blackmail card'
          return (
            <div key={id} class="ev-pcard">
              <CardFace id={faceKey} width={170} label={title} caption={null}
                fallback={<FaceFallback title={title} text={pd ? pd.text : open && bm ? bm.text : 'A one-time trick. Face-down cards stay hidden from other players.'} kind={pd ? (pd.kind === 'spouse' ? 'Spouse' : `Enterprise, ${cap(pd.enterpriseType ?? '')}`) : 'Blackmail'} />} />
              <div class="ev-pcard-b">
                <b class="ev-pcard-t">{title}</b>
                {pd ? (
                  <span class="ev-sum">
                    {pd.vp ? <span class="ev-tg">+{pd.vp} VP</span> : null}
                    {pd.discount ? <span class="ev-tg">Retirement −£{pd.discount}</span> : null}
                    {pd.votes ? <span class="ev-tg">{pd.votes} vote{pd.votes > 1 ? 's' : ''}{/^If voting on /.test(pd.text) ? ` only on ${pd.text.replace(/^If voting on (an? )?/, '').replace(/:.*$/, '')}` : ''}</span> : null}
                    {pd.power ? <span class="ev-tg">Power {pd.power}</span> : null}
                    {pd.windows ? <span class="ev-tg">{pd.windows} window tax</span> : null}
                    <span class="ev-tg dim">{pd.kind === 'spouse' ? 'cannot be transferred' : 'can be traded'}</span>
                  </span>
                ) : open && bm ? (
                  <span class="ev-sum">{bm.power ? <span class="ev-tg">Power {bm.power}</span> : null}</span>
                ) : (
                  <>
                    <span class="ev-note">A one-time trick; worth Power at the end. Hidden from the other players.</span>
                    <button class="btn" type="button" disabled={!mayPeek} onClick={() => setPeeked([...peeked, id])}>Peek at this card</button>
                    {!mayPeek ? <span class="ev-note">Only {playerName(state, me)} may peek.</span> : null}
                  </>
                )}
                {warn.map((w) => <div key={w} class="ev-banner warn"><div>{w}</div></div>)}
                {why ? <span class="ev-reason">{why}</span> : null}
              </div>
              <span class="ev-card-f">
                <button class="btn primary" type="button" disabled={take < 0} onClick={() => take >= 0 && act(options[take]!)}>Take</button>
                <button class="btn" type="button" disabled={disc < 0} onClick={() => disc >= 0 && act(options[disc]!)} title="Throw it away so nobody gets it">Discard</button>
              </span>
            </div>
          )
        })}
        {deckIdx.length ? (
          <div class="ev-pcard">
            <CardFace id="cards/back_prestige" width={170} label="The top of the Prestige deck" fallback={<FaceFallback title="Top of the deck" kind="Becky Sharp" text="" />} />
            <div class="ev-pcard-b">
              <b class="ev-pcard-t">Top of the deck</b>
              <span class="ev-note">Becky Sharp: instead of the display you may take the unseen top card of the deck. If you are not allowed to hold it, it is discarded.</span>
            </div>
            <span class="ev-card-f"><button class="btn primary" type="button" onClick={() => act(options[deckIdx[0]!]!)}>Take the top card</button></span>
          </div>
        ) : null}
      </div>
    </div>
  )
}

/** Plain printed-style face used only when the card art is missing. */
function FaceFallback(p: { title: string; kind: string; text: string }) {
  return (
    <div class="ev-face">
      <div class="ev-face-k">{p.kind}</div>
      <div class="ev-face-t">{p.title}</div>
      {p.text ? <p class="ev-face-text">{p.text.replace(/\[(\d+) vote icons\]/, '$1 votes')}</p> : null}
    </div>
  )
}
registerView('london_prestige', (p) => ({ node: <><PeopleTargets {...p} /><PrestigeView {...p} /></>, handled: allIdx(p.options.length) }))
void Who
