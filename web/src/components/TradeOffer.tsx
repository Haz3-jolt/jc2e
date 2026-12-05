// Hot-seat negotiation: a proposal from one human to another is answered on the same device. The overlay never reveals the deal
// until the recipient has taken the device ("I am X"), shows the deal from the recipient's point of view, and lets them accept,
// decline or counter. The game's own viewer/shield state is left alone (the deal contains no hidden information).
import { useEffect, useRef, useState } from 'preact/hooks'
import { playerColor, playerName } from '../lib/format.js'
import { useStore } from '../lib/store.js'
import { type Deal, bundleText, effectOf, mirrorDeal, planDeal } from '../lib/trade.js'
import { type Draft, commitDeal, tradeUi } from '../lib/tradeUi.js'
import { claimViewer, humanSeats, session } from '../session.js'
import { FamilyHeadFor } from './FamilyArt.js'
import { BundleList, EffectChips, Note, TradeComposer } from './TradeComposer.js'
import '../styles/trade.css'

export function OfferOverlay() {
  const sess = useStore(session, (x) => x)
  const offer = useStore(tradeUi, (x) => x.offer)
  const s = sess.state
  const ref = useRef<HTMLDivElement>(null)
  const [counter, setCounter] = useState<Draft | null>(null)
  const step = offer?.step
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('button.primary, button')?.focus()
  }, [step, offer?.deal.from, offer?.deal.to])
  if (!offer || !s) return null
  const { deal } = offer
  const setOffer = (patch: Partial<typeof offer>) => tradeUi.set({ offer: { ...offer, ...patch } })
  const close = () => {
    setCounter(null)
    tradeUi.set({ offer: null })
    // The overlay always ends by handing the device back to whoever sent the last proposal (after a counter-offer that is NOT the
    // person who opened the negotiation): they, not the earlier viewer, may now look at the game; the shield takes over from there.
    if (humanSeats(session.get()).includes(deal.from)) claimViewer(deal.from)
  }
  const from = playerName(s, deal.from)
  const to = playerName(s, deal.to)
  const plan = planDeal(s, deal)
  const accept = () => {
    const r = commitDeal(deal, `${from} and ${to} made a deal: ${from} gave ${bundleText(s, deal.give, deal.from, null, true)}, ${to} gave ${bundleText(s, deal.get, deal.to, null, true)}`)
    setOffer(r.ok ? { step: 'done', message: 'The deal is done.' } : { step: 'failed', message: r.error })
  }
  const startCounter = () => {
    const m = mirrorDeal(deal)
    setCounter({ me: m.from, other: m.to, give: m.give, get: m.get })
    setOffer({ step: 'counter' })
  }
  const sendCounter = (d: Deal) => {
    setCounter(null)
    tradeUi.set({ offer: { deal: d, step: 'handover' } })
  }
  const color = playerColor(s, step === 'handover' ? deal.to : deal.to)

  return (
    <div class="tr-overlay" role="dialog" aria-modal="true" aria-label="Offer" ref={ref}>
      <div class="tr-overlay-card" style={{ '--pc': color }}>
        {step === 'handover' ? (
          <>
            <span class="tr-overlay-strip"><FamilyHeadFor s={s} id={deal.to} /></span>
            <div class="tr-kicker">Offer for {to}</div>
            <h2>Pass the device to {to}</h2>
            <p class="muted">{from} has made you a proposal. Make sure nobody else is looking, then take the device.</p>
            <button type="button" class="btn primary big" onClick={() => setOffer({ step: 'review' })}>I am {to}</button>
            <button type="button" class="btn ghost" onClick={close}>Withdraw the offer</button>
          </>
        ) : null}

        {step === 'review' ? (
          <>
            <span class="tr-overlay-strip"><FamilyHeadFor s={s} id={deal.from} /></span>
            <div class="tr-kicker">Proposal from {from}</div>
            <h2>{to}, will you deal?</h2>
            <div class="tr-offer-cols">
              <div><div class="tr-ledger-title">You would receive</div><BundleList state={s} bundle={deal.give} owner={deal.from} as={deal.to} empty="Nothing: a request." /></div>
              <div><div class="tr-ledger-title">You would give</div><BundleList state={s} bundle={deal.get} owner={deal.to} as={deal.to} empty="Nothing: a gift." /></div>
            </div>
            {plan.ok ? <EffectChips who="For you" effect={effectOf(plan.before, plan.after, deal.to)} /> : <Note tone="bad">{plan.error}</Note>}
            <div class="tr-actions">
              <button type="button" class="btn primary" disabled={!plan.ok} onClick={accept}>Accept</button>
              <button type="button" class="btn" onClick={startCounter}>Counter-offer…</button>
              <button type="button" class="btn ghost" onClick={() => setOffer({ step: 'declined', message: `${to} declined.` })}>Decline</button>
            </div>
          </>
        ) : null}

        {step === 'counter' && counter ? (
          <>
            <div class="tr-kicker">Counter-offer to {from}</div>
            <TradeComposer me={deal.to} draft={counter} onDraft={setCounter} lockOther onProposeHuman={sendCounter} humanLabel={`Send counter to ${from}`} />
            <button type="button" class="btn ghost" onClick={() => setOffer({ step: 'review' })}>Back to the proposal</button>
          </>
        ) : null}

        {step === 'done' || step === 'declined' || step === 'failed' ? (
          <>
            <div class="tr-kicker">{step === 'done' ? 'Deal done' : step === 'declined' ? 'Declined' : 'Could not complete'}</div>
            <h2>{offer.message}</h2>
            {step === 'done' ? <p class="muted">{from} gave {bundleText(s, deal.give, deal.from, null, true)}; {to} gave {bundleText(s, deal.get, deal.to, null, true)}.</p> : null}
            <p class="muted">Pass the device back to {from}.</p>
            <button type="button" class="btn primary big" onClick={close}>Back to the game</button>
          </>
        ) : null}
      </div>
    </div>
  )
}
