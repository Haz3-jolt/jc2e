// The Trade tab: a trade composer (bots answer at once, hot-seat humans accept/decline/counter), quick gift/loan, the promise-card
// and blackmail panels, and an "Advanced" fallback listing every side action the engine offers. See also TradeComposer.tsx,
// TradeCards.tsx, TradeOffer.tsx and lib/trade.ts, lib/botTrade.ts, lib/tradeUi.ts.
import { useEffect, useState } from 'preact/hooks'
import type { PlayerId } from '../../../engine/src/types.js'
import { playerColor, playerName } from '../lib/format.js'
import { useStore } from '../lib/store.js'
import { emptyBundle } from '../lib/trade.js'
import { addIou, canUndoLast, clearIou, commitDeal, freshDraft, syncGame, tradeUi, undoLast, type Sub } from '../lib/tradeUi.js'
import { act, humanSeats, session, type Session } from '../session.js'
import { OptionGroups } from '../views/generic.js'
import { BlackmailPanel, PerkPanel, PromisePanel } from './TradeCards.js'
import { OfferOverlay } from './TradeOffer.js'
import { TradeComposer } from './TradeComposer.js'
import { AskOfferSection } from './table/ChatPanel.js'
import { CoinStacks } from './TradePieces.js'
import { FamilyHeadFor } from './FamilyArt.js'
import { Note } from './TradeComposer.js'
import { Money, Segmented, Section, ValueSlider } from './ui.js'
import '../styles/trade.css'

/** Who is negotiating on this device right now (the viewer), or null when nobody is entitled to (all-bot games). */
export const actingAs = (sess: Session): PlayerId | null => {
  if (sess.viewer !== null && sess.viewer !== undefined && sess.state?.players[sess.viewer]) return sess.viewer
  const humans = humanSeats(sess)
  return humans.length === 1 ? humans[0]! : null
}

/** How many promise calls / blackmail plays / offers are waiting for the person at the device (for the tab badge). */
export function tradeBadgeCount(sess: Session): number {
  const me = actingAs(sess)
  if (me === null || !sess.state) return 0
  const calls = new Set(sess.side.filter((a) => a.type === 'call_promise' && a.player === me).map((a) => String(a.id)))
  const plays = new Set(sess.side.filter((a) => a.type === 'play_blackmail' && a.player === me).map((a) => String(a.id)))
  return calls.size + plays.size
}
export function TradeBadge() {
  const n = useStore(session, tradeBadgeCount)
  return n > 0 ? <span class="tr-badge" aria-label={`${n} available`}>{n}</span> : null
}

// ───────────────────────────── quick gift / loan ─────────────────────────────
function QuickGift(p: { me: PlayerId }) {
  const sess = useStore(session, (x) => x)
  const s = sess.state!
  const cash = s.players[p.me]!.cash
  const targets = s.players.filter((x) => x.id !== p.me && !x.isCrown)
  const [to, setTo] = useState<PlayerId | null>(null)
  const [n, setN] = useState(1)
  const [msg, setMsg] = useState('')
  const target = to !== null && targets.some((t) => t.id === to) ? to : (targets[0]?.id ?? null)
  const amount = Math.max(1, Math.min(n, Math.max(1, cash)))
  if (target === null) return <div class="muted small">There is nobody to give to: the Crown never takes gifts or loans. With it, only favors (the Crown tab) move cubes, cash and enterprises.</div>
  if (cash <= 0) return <div class="muted small">You have no cash to give or lend.</div>
  const go = (loan: boolean) => {
    const r = commitDeal({ from: p.me, to: target, give: { ...emptyBundle(), cash: amount }, get: emptyBundle() }, `${playerName(s, p.me)} ${loan ? 'lent' : 'gave'} £${amount} to ${playerName(s, target)}`)
    if (r.ok) {
      if (loan) addIou(p.me, target, amount)
      setMsg(`${loan ? 'Lent' : 'Gave'} £${amount} to ${playerName(s, target)}.`)
    } else setMsg(r.error)
  }
  return (
    <div class="tr-quick">
      <div class="tr-people compact" role="radiogroup" aria-label="Send cash to">
        {targets.map((t) => (
          <button key={t.id} type="button" role="radio" aria-checked={t.id === target} class={`tr-person ${t.id === target ? 'on' : ''}`} style={{ '--pc': playerColor(s, t.id) }} onClick={() => setTo(t.id)}>
            <FamilyHeadFor s={s} id={t.id} /><b>{t.name}</b>
          </button>
        ))}
      </div>
      <ValueSlider values={Array.from({ length: cash }, (_, i) => i + 1)} value={amount} onChange={setN} format={(v) => `£${v}`} label="Amount" />
      <div class="tr-quick-coins"><CoinStacks amount={amount} side="quick" label={`£${amount}`} size={30} /></div>
      <div class="tr-actions">
        <button type="button" class="btn primary" onClick={() => go(false)}>Gift £{amount}</button>
        <button type="button" class="btn" onClick={() => go(true)} title="Hands over the cash and notes an IOU as a reminder. Repayment is on trust: the rules do not enforce it.">Lend £{amount}</button>
      </div>
      {msg ? <div class="small tr-sub" aria-live="polite">{msg}</div> : null}
    </div>
  )
}

function Ious(p: { me: PlayerId }) {
  const sess = useStore(session, (x) => x)
  const ious = useStore(tradeUi, (x) => x.ious)
  const s = sess.state!
  const mine = ious.filter((i) => i.creditor === p.me || i.debtor === p.me)
  if (!mine.length) return null
  return (
    <Section title="IOUs (on trust)">
      <ul class="tr-ious">
        {mine.map((i) => {
          const owe = i.debtor === p.me
          const can = owe && s.players[p.me]!.cash >= i.amount
          return (
            <li key={i.id}>
              <span>{owe ? `You owe ${playerName(s, i.creditor)}` : `${playerName(s, i.debtor)} owes you`} <b>£{i.amount}</b></span>
              {owe ? <button type="button" class="btn tiny primary" disabled={!can} onClick={() => { if (commitDeal({ from: p.me, to: i.creditor, give: { ...emptyBundle(), cash: i.amount }, get: emptyBundle() }, `${playerName(s, p.me)} repaid £${i.amount}`).ok) clearIou(i.id) }}>Repay</button> : null}
              <button type="button" class="btn tiny ghost" onClick={() => clearIou(i.id)}>{owe ? 'Forget' : 'Mark repaid'}</button>
            </li>
          )
        })}
      </ul>
    </Section>
  )
}

// ───────────────────────────── the panel ─────────────────────────────
export function Negotiation(p: { wide?: boolean } = {}) {
  const sess = useStore(session, (x) => x)
  const ui = useStore(tradeUi, (x) => x)
  const [adv, setAdv] = useState(false)
  const s = sess.state
  useEffect(() => {
    if (s) syncGame(sess)
  })
  if (!s) return null
  const me = actingAs(sess)
  const closed = s.phase === 'final' || s.phase === 'over'
  const draft = ui.draft.me === me ? ui.draft : freshDraft(me)
  const nCalls = me === null ? 0 : new Set(sess.side.filter((a) => a.type === 'call_promise' && a.player === me).map((a) => String(a.id))).size
  const nBm = me === null ? 0 : s.players[me]!.blackmail.filter((b) => !b.faceUp).length
  const nProm = me === null ? 0 : s.promises.filter((c) => c.holder === me && c.guarantor !== me).length
  const setSub = (sub: Sub) => tradeUi.set({ sub })

  return (
    <section class={`panel trade${p.wide ? ' wide' : ''}`} aria-label="Trade and cards">
      <h2>Trade &amp; cards</h2>
      {closed ? <Note>The game is over: no more negotiating, calling promises or playing blackmail.</Note> : null}
      {me === null ? (
        <Note>Nobody at this device is a player right now, so there is nothing to negotiate. Every side action the engine offers is listed under Advanced.</Note>
      ) : (
        <>
          <div class="tr-as" style={{ '--pc': playerColor(s, me) }}>
            <FamilyHeadFor s={s} id={me} />
            <span class="tr-as-tx">Negotiating as <b>{playerName(s, me)}</b><span class="muted">, <Money n={s.players[me]!.cash} /></span></span>
          </div>
          <Segmented<Sub>
            label="Trade section"
            value={ui.sub}
            onChange={setSub}
            options={[
              { value: 'trade', label: 'Trade' },
              { value: 'promises', label: <>Promises{nProm ? ` (${nProm})` : ''}{nCalls ? <span class="tr-dot" aria-label="can be called now" /> : null}</> },
              { value: 'blackmail', label: <>Blackmail{nBm ? ` (${nBm})` : ''}</> },
            ]}
          />
          {ui.last && canUndoLast(sess) ? (
            <div class="tr-undo"><span class="small">{ui.last.text}</span><button type="button" class="btn tiny" onClick={undoLast}>Undo this deal</button></div>
          ) : null}
          {ui.sub === 'trade' && !closed ? (
            <>
              <TradeComposer
                me={me}
                draft={draft}
                onDraft={(d) => tradeUi.set({ draft: d })}
                onProposeHuman={(deal) => tradeUi.set({ offer: { deal, step: 'handover' }, draft: { ...draft, give: emptyBundle(), get: emptyBundle() } })}
              />
              <Section title="Quick gift or loan"><QuickGift me={me} /></Section>
              <AskOfferSection me={me} draft={draft} />
              <Ious me={me} />
              <PerkPanel me={me} />
            </>
          ) : null}
          {ui.sub === 'promises' ? <PromisePanel me={me} /> : null}
          {ui.sub === 'blackmail' ? <BlackmailPanel me={me} /> : null}
        </>
      )}
      <details class="tr-adv" open={adv} onToggle={(e) => setAdv((e.currentTarget as HTMLDetailsElement).open)}>
        <summary>Advanced: every side action the engine offers ({sess.side.length})</summary>
        {adv ? (
          <>
            <p class="small muted">Raw list, including transfers between other families. Prefer the trade composer above.</p>
            <OptionGroups state={s} options={sess.side} indexes={sess.side.map((_, i) => i)} act={act} />
          </>
        ) : null}
      </details>
      <OfferOverlay />
    </section>
  )
}

