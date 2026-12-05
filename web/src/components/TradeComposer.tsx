// The trade composer, drawn as a negotiating table: pick a counterparty (their family board heading), then move things between each
// family's holdings (the shelf) and the offer table ("You give" / "<name> gives") by click, keyboard or drag. Cards are the real card
// faces (face-down blackmail shows its real back), cash is real coins, shares are the printed Company-share icon. A bot answers at
// once in a speech line; a hot-seat human gets an accept / decline / counter step. Nothing here constructs an action: a deal becomes the
// engine's own xfer_* side actions (lib/trade.ts planDeal) and is applied all-or-nothing (lib/tradeUi.ts).
import { useRef, useState } from 'preact/hooks'
import type { GameState, PlayerId } from '../../../engine/src/types.js'
import { evaluateDeal, type Line } from '../lib/botTrade.js'
import { playerColor, playerName } from '../lib/format.js'
import { useStore } from '../lib/store.js'
import { familyOfPlayer } from '../lib/families.js'
import { botSpeech, BLACKMAIL_BACK, blackmailFaceKey, enterpriseCardKey, promiseCardKey } from '../lib/tradeArt.js'
import {
  type Bundle, type Deal, type Effect, type Giveable, NOT_TRADEABLE, bundleCount, bundleIsEmpty, bundleText, blackmailInfo, effectLines, effectOf, emptyBundle,
  entInfo, giveable, planDeal, promiseEffect, promiseLabel, pruneBundle, PROMISE_TITLES,
} from '../lib/trade.js'
import { type Draft, commitDeal } from '../lib/tradeUi.js'
import { session } from '../session.js'
import { Art } from './Art.js'
import { FamilyHeadFor } from './FamilyArt.js'
import { CoinPicker, CoinStacks, Piece, ShareStack, readDrag } from './TradePieces.js'
import { Money, Section } from './ui.js'
import '../styles/trade.css'

export const seatKind = (s: ReturnType<typeof session.get>, p: PlayerId): 'human' | 'bot' | 'agent' | 'crown' => s.seatKinds[p] ?? 'bot'

/** A plain printed note (no emoji): the trade tab's replacement for a coloured callout. */
export const Note = (p: { tone?: 'good' | 'bad' | 'warn'; children: preact.ComponentChildren }) => <div class={`tr-note ${p.tone ?? ''}`} role={p.tone === 'bad' || p.tone === 'warn' ? 'alert' : undefined}>{p.children}</div>

const removeOne = (xs: number[], x: number): number[] => {
  const i = xs.indexOf(x)
  return i < 0 ? xs : [...xs.slice(0, i), ...xs.slice(i + 1)]
}

// ───────────────────────────── one family's side of the table ─────────────────────────────
interface PieceDef {
  id: string
  placed: boolean
  ok: boolean
  reason?: string
  art: string
  alt: string
  caption: string
  tip?: string
  stamp?: string
  fallback?: preact.ComponentChildren
  toggle: () => void
}
interface SideModel {
  g: Giveable
  b: Bundle
  pieces: PieceDef[]
  nothing: boolean
  setCash: (n: number) => void
  setShares: (n: number) => void
  /** move whatever a drag carried onto the table (`on`) or back to the shelf */
  drop: (what: string, on: boolean) => void
}
/** Everything `owner` could hand to `to`, as pieces that are either on the shelf or placed on the table. */
function sideModel(s: GameState, side: ReturnType<typeof session.get>['side'], owner: PlayerId, to: PlayerId, b: Bundle, onChange: (b: Bundle) => void, as: PlayerId | null, revealAll: boolean): SideModel {
  const g = giveable(s, side, owner, to)
  const set = (patch: Partial<Bundle>) => onChange({ ...b, ...patch })
  const toggle = (xs: string[], x: string): string[] => (xs.includes(x) ? xs.filter((y) => y !== x) : [...xs, x])
  const pieces: PieceDef[] = []
  for (const { item: e, ok, reason } of g.enterprises) {
    const i = entInfo(s, e)
    const bits = [i.votes ? `${i.votes} vote${i.votes > 1 ? 's' : ''}` : '', i.vp ? `${i.vp} VP` : '', i.income ? `£${i.income}/turn` : '', i.power ? `power ${i.power}` : ''].filter(Boolean).join(', ')
    pieces.push({ id: `ent:${e.id}`, placed: b.enterprises.includes(e.id), ok, reason, art: enterpriseCardKey(e), alt: i.name, caption: i.name, tip: `${i.name}${bits ? `: ${bits}` : ''}`, toggle: () => set({ enterprises: toggle(b.enterprises, e.id) }) })
  }
  g.firmShares.forEach(({ item: m, ok, reason }, i) => {
    const nth = g.firmShares.slice(0, i).filter((x) => x.item === m).length + 1
    const on = b.firmShares.filter((x) => x === m).length >= nth
    pieces.push({
      id: `fs:${m}:${nth}`, placed: on, ok, reason, art: 'firms/share', alt: `A share in ${playerName(s, m)}'s firm`, caption: `Share in ${playerName(s, m)}'s firm`,
      fallback: <span class="tp-tag">{familyOfPlayer(s, m).name} firm</span>, toggle: () => set({ firmShares: on ? removeOne(b.firmShares, m) : [...b.firmShares, m] }),
    })
  })
  for (const { item: c, ok } of g.promises) {
    pieces.push({
      id: `pr:${c.id}`, placed: b.promises.includes(c.id), ok, art: promiseCardKey(s, c.guarantor, c.kind), alt: `${PROMISE_TITLES[c.kind]}, guaranteed by ${playerName(s, c.guarantor)}`,
      caption: c.guarantor === owner ? PROMISE_TITLES[c.kind] : promiseLabel(s, c), tip: promiseEffect(s, c), toggle: () => set({ promises: toggle(b.promises, c.id) }),
    })
  }
  g.blackmail.forEach(({ item, ok, reason }, i) => {
    const info = blackmailInfo(s, as, owner, item.id, revealAll)
    pieces.push({
      id: `bm:${item.id}`, placed: b.blackmail.includes(item.id), ok, reason, art: info.known ? blackmailFaceKey(item.id) : BLACKMAIL_BACK,
      alt: info.known ? info.name : 'A face-down blackmail card', caption: info.known ? info.name : `Blackmail ${String.fromCharCode(65 + i)}`,
      tip: info.known ? `${info.name}, power ${info.power}` : 'Face-down: identity hidden', stamp: info.known && owner !== as ? 'seen' : undefined,
      toggle: () => set({ blackmail: toggle(b.blackmail, item.id) }),
    })
  })
  const setCash = (n: number) => set({ cash: Math.max(0, Math.min(g.cash, n)) })
  const setShares = (n: number) => set({ shares: Math.max(0, Math.min(g.shares, n)) })
  const drop = (what: string, on: boolean) => {
    if (what.startsWith('coin:')) {
      const v = Number(what.slice(5))
      setCash(b.cash + (on ? v : -v))
    } else if (what === 'share') {
      if (!g.sharesReason) setShares(b.shares + (on ? 1 : -1))
    } else {
      const piece = pieces.find((x) => x.id === what)
      if (piece && piece.ok && piece.placed !== on) piece.toggle()
    }
  }
  const nothing = g.cash === 0 && g.shares === 0 && pieces.length === 0
  return { g, b, pieces, nothing, setCash, setShares, drop }
}

const dropProps = (m: SideModel, on: boolean, side: string) => ({
  onDragOver: (e: DragEvent) => {
    e.preventDefault()
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'move'
  },
  onDrop: (e: DragEvent) => {
    const d = readDrag(e)
    if (!d || d.side !== side) return
    e.preventDefault()
    m.drop(d.what, on)
  },
})

/** What is on the table for one side: the offer itself. */
function TableSide(p: { m: SideModel; title: string; side: string; mine: boolean; pcol: string }) {
  const { m } = p
  const placed = m.pieces.filter((x) => x.placed)
  const count = bundleCount(m.b)
  return (
    <section class={`tr-col ${p.mine ? 'mine' : 'theirs'}`} style={{ '--pc': p.pcol }} aria-label={p.title}>
      <h3 class="tr-col-h">{p.title}</h3>
      <div class="tr-table" {...dropProps(m, true, p.side)} data-empty={count === 0}>
        {count === 0 ? <span class="tr-hint">Nothing yet. Press, or drag, something from the holdings to put it here.</span> : null}
        {m.b.cash > 0 ? (
          <span class="tr-cashtray">
            <CoinStacks amount={m.b.cash} side={p.side} label={`£${m.b.cash} on the table`} onPick={(v) => m.setCash(m.b.cash - v)} />
            <b class="tr-cashtotal"><Money n={m.b.cash} bare /></b>
          </span>
        ) : null}
        {m.b.shares > 0 ? <ShareStack n={m.b.shares} side={p.side} label="Company shares on the table" onPick={() => m.setShares(m.b.shares - 1)} /> : null}
        {placed.map((x) => <Piece key={x.id} {...x} side={p.side} what={x.id} placed onToggle={x.toggle} big />)}
      </div>
    </section>
  )
}

/** What a family holds that could be offered. */
function Shelf(p: { m: SideModel; side: string; owner: PlayerId; state: GameState; self: boolean }) {
  const { m, state: s } = p
  const left = m.g.cash - m.b.cash
  const free = m.pieces.filter((x) => !x.placed)
  const sharesLeft = m.g.shares - m.b.shares
  return (
    <section class={`tr-shelf ${p.self ? 'mine' : 'theirs'}`} style={{ '--pc': playerColor(s, p.owner) }} aria-label={`${playerName(s, p.owner)}'s holdings`} {...dropProps(m, false, p.side)}>
      <header class="tr-shelf-h">
        <span class="tr-shelf-t">{p.self ? 'Your holdings' : `${playerName(s, p.owner)}'s holdings`}</span>
        <span class="tr-purse-t">Purse <Money n={m.g.cash} /></span>
      </header>
      {m.nothing ? <div class="muted small">{p.self ? 'You have' : `${playerName(s, p.owner)} has`} nothing to trade.</div> : null}
      <div class="tr-shelf-row">
        {m.g.cash > 0 ? (
          <span class="tr-purse">
            <CoinPicker left={left} side={p.side} onAdd={(v) => m.setCash(m.b.cash + v)} />
            <span class="tr-purse-btns">
              {left > 0 ? <button type="button" class="tr-lnk" onClick={() => m.setCash(m.g.cash)}>All £{m.g.cash}</button> : null}
              {m.b.cash > 0 ? <button type="button" class="tr-lnk" onClick={() => m.setCash(0)}>Clear</button> : null}
            </span>
          </span>
        ) : null}
        {sharesLeft > 0 || (m.g.shares > 0 && m.g.sharesReason) ? (
          <ShareStack n={m.g.sharesReason ? m.g.shares : sharesLeft} side={p.side} label="Company shares: press to put one in the offer" blocked={m.g.sharesReason} onPick={() => m.setShares(m.b.shares + 1)} />
        ) : null}
        {free.map((x) => <Piece key={x.id} {...x} side={p.side} what={x.id} onToggle={x.toggle} />)}
      </div>
    </section>
  )
}

// ───────────────────────────── summaries ─────────────────────────────
/** What a bundle contains, drawn with the same art (used in offers and summaries); nothing in it is clickable except the enlarge mark. */
export function BundleList(p: { state: GameState; bundle: Bundle; owner: PlayerId; as: PlayerId | null; revealAll?: boolean; empty?: string }) {
  const { state: s, bundle: b } = p
  const noop = () => undefined
  const rows: preact.ComponentChildren[] = []
  if (b.cash) rows.push(<span key="cash" class="tr-cashtray"><CoinStacks amount={b.cash} side="view" label={`£${b.cash}`} /><b class="tr-cashtotal"><Money n={b.cash} bare /></b></span>)
  if (b.shares) rows.push(<ShareStack key="sh" n={b.shares} side="view" label="Company shares" />)
  for (const id of b.enterprises) {
    const e = s.enterprises[id]
    if (e) {
      const i = entInfo(s, e)
      rows.push(<Piece key={id} art={enterpriseCardKey(e)} alt={i.name} caption={i.name} tip={i.text} placed side="view" what={id} onToggle={noop} readOnly />)
    }
  }
  b.firmShares.forEach((m, k) => rows.push(<Piece key={`f${m}${k}`} art="firms/share" alt={`A share in ${playerName(s, m)}'s firm`} caption={`Share in ${playerName(s, m)}'s firm`} fallback={<span class="tp-tag">{familyOfPlayer(s, m).name} firm</span>} placed side="view" what={`f${m}`} onToggle={noop} readOnly />))
  for (const id of b.promises) {
    const c = s.promises.find((x) => x.id === id)
    if (c) rows.push(<Piece key={id} art={promiseCardKey(s, c.guarantor, c.kind)} alt={promiseLabel(s, c)} caption={promiseLabel(s, c)} tip={promiseEffect(s, c)} placed side="view" what={id} onToggle={noop} readOnly />)
  }
  for (const id of b.blackmail) {
    const i = blackmailInfo(s, p.as, p.owner, id, p.revealAll)
    rows.push(<Piece key={id} art={i.known ? blackmailFaceKey(id) : BLACKMAIL_BACK} alt={i.name} caption={i.name} tip={i.known ? `power ${i.power}` : 'identity hidden'} placed side="view" what={id} onToggle={noop} readOnly />)
  }
  if (!rows.length) return <div class="muted small">{p.empty ?? 'Nothing'}</div>
  return <div class="tr-bundle">{rows}</div>
}

const FX_ICON: Record<string, { key: string; w: number }> = {
  Cash: { key: 'coins/coin_1_front', w: 14 }, VP: { key: 'icons/icon_vp_space', w: 14 }, Votes: { key: 'icons/icon_vote', w: 13 }, Shares: { key: 'icons/icon_company_share', w: 9 },
}
export function EffectChips(p: { effect: Effect; who: string }) {
  const rows = effectLines(p.effect)
  return (
    <div class="tr-effect">
      <span class="tr-effect-who">{p.who}</span>
      {rows.length ? rows.map((r) => {
        const ic = FX_ICON[r.label]
        return (
          <span key={r.label} class={`tr-fx ${r.n > 0 ? 'up' : 'down'}`} title={r.label}>
            {ic ? <span class="tr-fx-ic"><Art k={ic.key} alt="" width={ic.w} loading="lazy" /></span> : null}
            {r.text}
          </span>
        )
      }) : <span class="muted small">no change in cash, VP, votes or power</span>}
    </div>
  )
}

function Ledger(p: { lines: Line[]; total: number; title: string }) {
  return (
    <div class="tr-ledger-col">
      <div class="tr-ledger-title">{p.title}</div>
      {p.lines.length ? p.lines.map((l, i) => <div key={i} class="tr-ledger-row"><span>{l.label}<span class="tr-sub">{l.why}</span></span><b>£{Math.round(l.value * 10) / 10}</b></div>) : <div class="muted small">nothing</div>}
      <div class="tr-ledger-row total"><span>Total</span><b>£{Math.round(p.total * 10) / 10}</b></div>
    </div>
  )
}

// ───────────────────────────── the composer ─────────────────────────────
export function TradeComposer(p: {
  me: PlayerId
  draft: Draft
  onDraft: (d: Draft) => void
  /** counter-offers: the counterparty is fixed */
  lockOther?: boolean
  /** sending to a human: hands the deal to the host (hot-seat answer step) */
  onProposeHuman: (deal: Deal) => void
  humanLabel?: string
}) {
  const sess = useStore(session, (x) => x)
  const [msg, setMsg] = useState<{ tone: 'good' | 'bad'; text: string } | null>(null)
  const [why, setWhy] = useState(false)
  const dealBtn = useRef<HTMLButtonElement>(null)
  const s = sess.state
  if (!s) return null
  const { draft: d, me } = p
  const others = s.players.filter((x) => x.id !== me)
  const other = d.other
  const kind = other === null ? null : seatKind(sess, other)
  const set = (patch: Partial<Draft>) => {
    setMsg(null)
    p.onDraft({ ...d, ...patch })
  }
  const deal: Deal | null = other !== null ? { from: me, to: other, give: pruneBundle(s, d.give, me), get: pruneBundle(s, d.get, other) } : null
  const plan = deal ? planDeal(s, deal) : null
  const verdict = deal && kind === 'bot' && plan?.ok ? evaluateDeal(s, deal) : null
  const empty = !deal || (bundleIsEmpty(deal.give) && bundleIsEmpty(deal.get))
  const summary = deal ? `${bundleText(s, deal.give, me, me, sess.revealAll)} for ${bundleText(s, deal.get, deal.to, me, sess.revealAll)}` : ''

  const send = () => {
    if (!deal || !plan?.ok) return
    if (kind === 'human') return p.onProposeHuman(deal)
    if (kind === 'agent' && !bundleIsEmpty(deal.get)) {
      // an AI player is never forced into an exchange: the swap waits for its ACCEPT (agents/react.ts makeOffer); a gift needs no consent
      const swap = deal
      void import('../agents/react.js').then((m) => m.makeOffer({ from: me, to: swap.to, swap })).then((r) => setMsg(r.ok ? { tone: 'good', text: `Offer sent to ${playerName(s, swap.to)}. The swap happens only if they accept.` } : { tone: 'bad', text: r.error }))
      return
    }
    const text = `With ${playerName(s, deal.to)}: gave ${bundleText(s, deal.give, me, me, true)}${bundleIsEmpty(deal.get) ? '' : `, received ${bundleText(s, deal.get, deal.to, me, true)}`}`
    const r = commitDeal(deal, text)
    if (r.ok) {
      setMsg({ tone: 'good', text: 'Deal done.' })
      p.onDraft({ ...d, give: emptyBundle(), get: emptyBundle() })
    } else setMsg({ tone: 'bad', text: r.error })
  }
  const sweeten = () => {
    if (!verdict || !deal) return
    p.onDraft({ ...d, give: { ...d.give, cash: Math.min(s.players[me]!.cash, deal.give.cash + verdict.shortfall) } })
    // the "Add £N" button disappears once the offer is good enough: keep keyboard focus on the way forward
    setTimeout(() => dealBtn.current?.focus(), 80)
  }
  const canSweeten = !!verdict && !verdict.accept && deal !== null && deal.give.cash + verdict.shortfall <= s.players[me]!.cash
  const myEffect = plan?.ok ? effectOf(plan.before, plan.after, me) : null
  const theirEffect = plan?.ok && other !== null ? effectOf(plan.before, plan.after, other) : null
  const swap = () => other !== null && set({ give: d.get, get: d.give })
  const gift = !!deal && bundleIsEmpty(deal.get) && !bundleIsEmpty(deal.give)

  const myModel = other !== null ? sideModel(s, sess.side, me, other, d.give, (b) => set({ give: b }), me, sess.revealAll) : null
  const theirModel = other !== null ? sideModel(s, sess.side, other, me, d.get, (b) => set({ get: b }), me, sess.revealAll) : null

  return (
    <div class="tr-composer">
      {!p.lockOther ? (
        <Section title="Trade with">
          <div class="tr-people" role="radiogroup" aria-label="Trade with">
            {others.map((o) => {
              const k = seatKind(sess, o.id)
              const crown = k === 'crown'
              return (
                <button key={o.id} type="button" role="radio" aria-checked={other === o.id} class={`tr-person ${other === o.id ? 'on' : ''}`} style={{ '--pc': playerColor(s, o.id) }} disabled={crown} title={crown ? 'The Crown never negotiates' : undefined}
                  onClick={() => set({ other: o.id, give: pruneBundle(s, d.give, me), get: emptyBundle() })}>
                  <FamilyHeadFor s={s} id={o.id} />
                  <span class="tr-person-line"><b>{o.name}</b><span class="tr-person-sub">{crown ? 'never trades' : <><Money n={o.cash} />, {o.vp} VP{k === 'bot' ? ', bot' : k === 'agent' ? ', AI' : ''}</>}</span></span>
                </button>
              )
            })}
          </div>
          {others.some((o) => seatKind(sess, o.id) === 'crown') ? <div class="small muted tr-crown">The Crown is the game's automaton: it takes part in no negotiations, so it can neither give nor receive anything.</div> : null}
        </Section>
      ) : null}

      {other === null || !myModel || !theirModel ? <Note>Choose who to deal with. Everything you offer and ask for is shown with what it does for each side.</Note> : (
        <>
          <div class="tr-offer" role="group" aria-label="The offer on the table">
            <TableSide m={myModel} side="mine" mine title="You give" pcol={playerColor(s, me)} />
            <TableSide m={theirModel} side="theirs" mine={false} title={`${playerName(s, other)} gives`} pcol={playerColor(s, other)} />
            <button type="button" class="tr-swap" title="Swap what each side gives" onClick={swap}>Swap sides</button>
          </div>

          <Shelf m={myModel} side="mine" owner={me} state={s} self />
          <Shelf m={theirModel} side="theirs" owner={other} state={s} self={false} />

          {plan && !plan.ok && !empty ? <Note tone="warn">{plan.error}</Note> : null}
          {plan?.ok ? (
            <div class="tr-effects" aria-label="What this deal does">
              <EffectChips who="You" effect={myEffect!} />
              <EffectChips who={playerName(s, other)} effect={theirEffect!} />
            </div>
          ) : null}

          {kind === 'bot' && verdict && deal ? (
            <figure class={`tr-speech ${verdict.accept ? 'yes' : 'no'}`}>
              <div class="tr-speech-who"><FamilyHeadFor s={s} id={other} /></div>
              <div class="tr-speech-tx">
                <blockquote>“{botSpeech(verdict, gift)}”</blockquote>
                <figcaption>{playerName(s, other) === familyOfPlayer(s, other).name ? playerName(s, other) : `${playerName(s, other)}, ${familyOfPlayer(s, other).name}`}</figcaption>
              </div>
              <div class="tr-verdict-actions">
                {canSweeten ? <button type="button" class="btn" onClick={sweeten}>Add £{verdict.shortfall}</button> : null}
                <button type="button" class="btn ghost tiny" aria-expanded={why} onClick={() => setWhy(!why)}>{why ? 'Hide' : 'How'} {playerName(s, other)} values this</button>
              </div>
              {why ? (
                <div class="tr-ledger">
                  <Ledger title={`${playerName(s, other)} receives`} lines={verdict.receives.lines} total={verdict.receives.total} />
                  <Ledger title={`${playerName(s, other)} gives up`} lines={verdict.gives.lines} total={verdict.gives.total} />
                  <div class="tr-sub tr-ledger-note">Cash counts 1:1, a VP is worth about £2, a vote £0.5. A bot wants to come out at least £1 ahead.</div>
                </div>
              ) : null}
            </figure>
          ) : null}

          {kind === 'human' && !empty ? <div class="tr-sub">{playerName(s, other)} will be asked to accept, decline or counter on this device.</div> : null}
          {msg ? <Note tone={msg.tone}>{msg.text}</Note> : null}
          <div class="tr-actions">
            <button type="button" class="btn primary" ref={dealBtn} disabled={empty || !plan?.ok || (kind === 'bot' && !verdict?.accept)} onClick={send}>
              {kind === 'human' ? (p.humanLabel ?? `Offer to ${playerName(s, other)}`) : kind === 'agent' && !bundleIsEmpty(deal!.get) ? `Offer to ${playerName(s, other)}` : bundleIsEmpty(deal!.get) ? `Give to ${playerName(s, other)}` : 'Make the deal'}
            </button>
            <button type="button" class="btn ghost" disabled={empty && !d.give.cash} onClick={() => p.onDraft({ ...d, give: emptyBundle(), get: emptyBundle() })}>Clear</button>
            <span class="grow" />
          </div>
          <div class="sr-only" aria-live="polite" role="status">{!empty && plan?.ok ? `${summary}. ${verdict ? verdict.message : ''}` : ''}</div>
        </>
      )}
      <details class="tr-rules">
        <summary>What can and cannot be traded</summary>
        <p class="small muted">You can trade cash, any enterprise, Company and firm shares, promise cards and <em>face-down</em> blackmail. {NOT_TRADEABLE} Transfers are binding as soon as they are made; a promise of later payment is not.</p>
      </details>
    </div>
  )
}
