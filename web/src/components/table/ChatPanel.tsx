// The Chat panel (table talk, offers, the promise ledger). It is the CONTENT of the old dock tab; the table screen now shows it in the floating popover (ChatPopover.tsx), which reuses the
// pieces exported here (Message, OfferCard, Promises, Avatar). Before: the Chat tab of the dock: table talk (public lines, private DMs, offers), the offers, and the PROMISE LEDGER. Plus the Trade tab's "Make an offer" form (AskOffer).
// Data: agents/chat.ts (log, saved with the game), agents/ledger.ts (promises), agents/react.ts (saying, offers, binding to the agent table).
// Real family pieces are the avatars. Words bind nobody; only the transfers the engine moved are real (shown as table notices).
import { useEffect, useRef, useState } from 'preact/hooks'
import type { GameState, PlayerId } from '../../../../engine/src/types.js'
import { chatLog, canRead, canReadOffer, type ChatEntry, type Offer, type OfferStatus } from '../../agents/chat.js'
import { agentUi } from '../../agents/driver_session.js'
import { canReadPromise, inferTerms, isCheckable, reputation, termsText, type PromiseEntry, type PromiseStatus } from '../../agents/ledger.js'
import { answerOffer, isAgent, makeOffer, markPromise, say, speakerSeat, startChatKeeper, withdrawOffer } from '../../agents/react.js'
import { familyOfPlayer } from '../../lib/families.js'
import { playerColor, playerName } from '../../lib/format.js'
import { createStore, useStore } from '../../lib/store.js'
import { emptyBundle, type Bundle } from '../../lib/trade.js'
import type { Draft } from '../../lib/tradeUi.js'
import { humanSeats, session, type Session } from '../../session.js'
import { FamilyHeadFor } from '../FamilyArt.js'
import { Note } from '../TradeComposer.js'
import { FamilyPiece } from '../TablePieces.js'
import { Money, Section, Segmented, ValueSlider } from '../ui.js'
import '../../styles/table_chat.css'

// ───────────────────────────── viewer-local state (not saved) ─────────────────────────────
export type ChatSub = 'talk' | 'offers' | 'promises'
export const chatUi = createStore<{ sub: ChatSub; to: 'all' | PlayerId; lastRead: number; promise: boolean }>({ sub: 'talk', to: 'all', lastRead: 0, promise: false })

export const allSee = (sess: Session): boolean => sess.revealAll || humanSeats(sess).length === 0
export const nameOf = (s: GameState, id: PlayerId | 'system'): string => (id === 'system' ? 'Table' : playerName(s, id))

/** Unread lines from other people (not notices, not your own) since you last looked at the tab. */
export function unreadCount(sess: Session, lastRead: number): number {
  const me = speakerSeat(sess)
  const all = allSee(sess)
  return chatLog.get().entries.filter((e) => e.id > lastRead && e.kind !== 'notice' && e.from !== me && canRead(e, me, all)).length
}
export function ChatBadge() {
  const sess = useStore(session, (x) => x)
  const log = useStore(chatLog, (x) => x.entries)
  const last = useStore(chatUi, (x) => x.lastRead)
  void log
  const n = unreadCount(sess, last)
  return n > 0 ? <span class="tr-badge ch-badge" aria-label={`${n} unread`}>{n > 9 ? '9+' : n}</span> : null
}
/** Mounted once in the Dock: keeps the log up to date (transfer notices, promise checks) whichever tab is showing, and follows the live agent table. */
export function ChatKeeper() {
  useEffect(() => startChatKeeper(), [])
  return null
}

// ───────────────────────────── pieces ─────────────────────────────
export function Avatar(p: { s: GameState; seat: PlayerId | 'system'; size?: number }) {
  if (p.seat === 'system') return <span class="ch-av sys" aria-hidden="true">T</span>
  const fam = familyOfPlayer(p.s, p.seat)
  return <span class="ch-av" aria-hidden="true"><FamilyPiece family={fam.id} size={p.size ?? 30} design={p.seat} /></span>
}

const OFFER_LABEL: Record<OfferStatus, string> = { open: 'waiting for an answer', accepted: 'accepted', declined: 'declined', countered: 'countered', passed: 'passed on (no answer)', withdrawn: 'withdrawn', expired: 'lapsed with the turn', failed: 'could not be carried out' }
const PROMISE_LABEL: Record<PromiseStatus, string> = { open: 'open', kept: 'kept', broken: 'broken', withdrawn: 'withdrawn', moot: 'moot' }

function PromiseChip(p: { promise: PromiseEntry | undefined }) {
  const x = p.promise
  if (!x) return null
  return (
    <span class={`ch-chip prom ${x.status}`} title={`${termsText(x.terms)}${x.note ? `. ${x.note}` : ''}`}>
      promise, {PROMISE_LABEL[x.status]}
    </span>
  )
}
function OfferChip(p: { offer: Offer | undefined }) {
  const o = p.offer
  if (!o) return null
  return <span class={`ch-chip offer ${o.status}`}>offer #{o.id}, {OFFER_LABEL[o.status]}</span>
}

export function Message(p: { s: GameState; e: ChatEntry; me: PlayerId | null; offers: Offer[]; promises: PromiseEntry[] }) {
  const { s, e } = p
  if (e.kind === 'notice') return <li class="ch-notice" data-kind="notice">{e.text}</li>
  const mine = e.from === p.me
  const dm = e.to !== 'all'
  const col = e.from === 'system' ? undefined : playerColor(s, e.from)
  const offer = e.offer !== undefined ? p.offers.find((o) => o.id === e.offer) : undefined
  const prom = e.promise !== undefined ? p.promises.find((x) => x.id === e.promise) : undefined
  return (
    <li class={`ch-msg ${mine ? 'mine' : ''} ${dm ? 'dm' : ''} ${e.kind === 'offer' ? 'offer' : ''}`} data-kind={e.kind} style={col ? { '--pc': col } : undefined}>
      <Avatar s={s} seat={e.from} />
      <div class="ch-body">
        <div class="ch-head">
          <b class="ch-who">{mine ? 'You' : nameOf(s, e.from)}</b>
          {dm ? <span class="ch-to">whispers to {e.to === p.me ? 'you' : nameOf(s, e.to as PlayerId)}</span> : null}
          <span class="ch-turn">T{e.turn}</span>
        </div>
        <p class="ch-text">{e.text}</p>
        {offer || prom ? <div class="ch-chips"><OfferChip offer={offer} /><PromiseChip promise={prom} /></div> : null}
      </div>
    </li>
  )
}

// ───────────────────────────── the talk ─────────────────────────────
function Compose(p: { s: GameState; me: PlayerId }) {
  const ui = useStore(chatUi, (x) => x)
  const sess = useStore(session, (x) => x)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const others = p.s.players.filter((x) => x.id !== p.me && !x.isCrown)
  const to = ui.to !== 'all' && !others.some((o) => o.id === ui.to) ? 'all' : ui.to
  const terms = ui.promise && text.trim() ? inferTerms(text, p.s.turn, to) : null
  const send = async (e: Event) => {
    e.preventDefault()
    if (!text.trim() || busy) return
    setBusy(true)
    const t = text
    setText('')
    try {
      await say(p.me, to, t, ui.promise ? { promise: true } : {})
    } finally {
      setBusy(false)
    }
  }
  void sess
  return (
    <form class="ch-compose" onSubmit={send} aria-label="Say something at the table">
      <div class="ch-row">
        <label class="ch-lbl">To
          <select value={String(to)} onChange={(e) => { const v = (e.currentTarget as HTMLSelectElement).value; chatUi.set({ to: v === 'all' ? 'all' : Number(v) }) }}>
            <option value="all">Everyone</option>
            {others.map((o) => <option key={o.id} value={o.id}>Whisper to {o.name}{isAgent(o.id) ? ' (AI)' : ''}</option>)}
          </select>
        </label>
        <label class="ch-check" title="A promise goes into the public ledger (a whispered one: only you two see it). It binds nobody; the app only notes whether you kept it.">
          <input type="checkbox" checked={ui.promise} onChange={(e) => chatUi.set({ promise: (e.currentTarget as HTMLInputElement).checked })} /> This is a promise
        </label>
      </div>
      {terms ? <div class="ch-hint">{isCheckable(terms) ? `The app will check it: ${termsText(terms)}.` : 'Not machine-checkable: you mark it kept or broken yourself in the Promises list.'}</div> : null}
      <div class="ch-row">
        <input type="text" maxLength={280} value={text} placeholder={to === 'all' ? 'Say it to the table…' : 'A private word…'} aria-label="Your words" onInput={(e) => setText((e.currentTarget as HTMLInputElement).value)} />
        <button type="submit" class="btn primary" disabled={!text.trim() || busy}>Say</button>
      </div>
      <div class="ch-hint">Words bind nobody. Only what the engine moved (a gift, a swap, a card) is real.</div>
    </form>
  )
}

function Talk(p: { s: GameState; me: PlayerId | null; sess: Session }) {
  const log = useStore(chatLog, (x) => x)
  const thinking = useStore(agentUi, (x) => x.thinking)
  const ref = useRef<HTMLOListElement>(null)
  const all = allSee(p.sess)
  const entries = log.entries.filter((e) => canRead(e, p.me, all)).slice(-120)
  useEffect(() => {
    if (ref.current) ref.current.scrollTop = ref.current.scrollHeight
    const top = entries[entries.length - 1]?.id ?? 0
    if (top > chatUi.get().lastRead) chatUi.set({ lastRead: top })
  }, [entries.length])
  return (
    <>
      <ol class="ch-log" ref={ref} tabIndex={0} aria-label="Table talk so far" aria-live="polite">
        {entries.length === 0 ? <li class="ch-empty">Nobody has spoken yet. Say something, whisper to one family, or make an offer from the Trade tab.</li> : null}
        {entries.map((e) => <Message key={e.id} s={p.s} e={e} me={p.me} offers={log.offers} promises={log.promises} />)}
      </ol>
      {thinking.length ? <div class="ch-thinking" role="status">{thinking.map((t) => playerName(p.s, t)).join(', ')} {thinking.length === 1 ? 'is' : 'are'} thinking…</div> : null}
      {p.me !== null ? <Compose s={p.s} me={p.me} /> : <Note>Nobody at this device is a player right now, so there is nobody to write as.</Note>}
    </>
  )
}

// ───────────────────────────── offers ─────────────────────────────
export function OfferCard(p: { s: GameState; o: Offer; me: PlayerId | null; compact?: boolean }) {
  const { s, o } = p
  const mineOpen = o.status === 'open' && p.me === o.from
  const forMe = o.status === 'open' && p.me === o.to && !isAgent(o.to)
  const [msg, setMsg] = useState('')
  const [counter, setCounter] = useState<string | null>(null)
  const counterIn = useRef<HTMLInputElement>(null)
  useEffect(() => { if (counter !== null) counterIn.current?.focus() }, [counter === null])
  return (
    <li class={`ch-offer ${o.status}${p.compact ? ' compact' : ''}`} data-status={o.status}>
      <div class="ch-offer-head">
        <span class="ch-av-row"><Avatar s={s} seat={o.from} size={24} /><span aria-hidden="true">→</span><Avatar s={s} seat={o.to} size={24} /></span>
        <b>{nameOf(s, o.from)} to {nameOf(s, o.to)}</b>
        <span class={`ch-chip offer ${o.status}`}>#{o.id}, {OFFER_LABEL[o.status]}</span>
      </div>
      {o.swap ? <p class="ch-offer-line"><b>Swap</b> (happens only if accepted): {o.swapText}</p> : null}
      {o.ask ? <p class="ch-offer-line"><b>Asks</b> {o.ask}{o.at ? <span class="ch-turn">, at {o.at.kind.replace(/_/g, ' ')}</span> : null}</p> : null}
      {o.paid.length ? <p class="ch-offer-line real"><b>Handed over now</b> (binding): {o.paid.join(', ')}</p> : null}
      {o.later ? <p class="ch-offer-line talk"><b>Later</b> (words only): {o.later}</p> : null}
      {o.reply ? <p class="ch-offer-line"><b>Answer</b> “{o.reply}”</p> : null}
      {forMe || mineOpen ? (
        <div class="tr-actions">
          {forMe ? <button type="button" class="btn primary tiny" onClick={() => { const r = answerOffer(o.id, 'accept', p.me!); setMsg(r.ok ? '' : r.error ?? '') }}>Accept</button> : null}
          {forMe ? <button type="button" class="btn tiny" onClick={() => answerOffer(o.id, 'decline', p.me!)}>Decline</button> : null}
          {forMe ? <button type="button" class="btn ghost tiny" aria-expanded={counter !== null} onClick={() => setCounter(counter === null ? '' : null)}>Counter</button> : null}
          {mineOpen ? <button type="button" class="btn ghost tiny" onClick={() => withdrawOffer(o.id, p.me!)}>Withdraw</button> : null}
        </div>
      ) : null}
      {forMe && counter !== null ? (
        <form class="ch-counter" onSubmit={(e) => { e.preventDefault(); if (!counter.trim()) return; const words = counter.trim(); const r = answerOffer(o.id, 'counter', p.me!, words); if (!r.ok) { setMsg(r.error ?? ''); return } void say(p.me!, o.from, `My counter to offer #${o.id}: ${words}`); setCounter(null) }}>
          <input ref={counterIn} type="text" maxLength={160} value={counter} placeholder="Your counter-offer, in words…" aria-label="Your counter-offer" onInput={(e) => setCounter((e.currentTarget as HTMLInputElement).value)} />
          <button type="submit" class="btn primary tiny" disabled={!counter.trim()}>Send counter</button>
        </form>
      ) : null}
      {msg ? <Note tone="bad">{msg}</Note> : null}
    </li>
  )
}
export function Offers(p: { s: GameState; me: PlayerId | null; sess: Session }) {
  const offers = useStore(chatLog, (x) => x.offers)
  const all = allSee(p.sess)
  const mine = offers.filter((o) => canReadOffer(o, p.me, all)).slice().reverse()
  return mine.length ? <ul class="ch-offers" aria-label="Offers">{mine.map((o) => <OfferCard key={o.id} s={p.s} o={o} me={p.me} />)}</ul> : <p class="muted small">No offers yet. Make one from the Trade tab (Make an offer): the sweetener you hand over is real, the rest is talk.</p>
}

// ───────────────────────────── the promise ledger ─────────────────────────────
function PromiseRow(p: { s: GameState; x: PromiseEntry; me: PlayerId | null }) {
  const { s, x } = p
  const own = p.me === x.from && x.status === 'open'
  return (
    <li class={`ch-prom ${x.status}`} data-status={x.status}>
      <div class="ch-prom-head">
        <Avatar s={s} seat={x.from} size={24} />
        <b>{x.from === p.me ? 'You' : nameOf(s, x.from)}</b> promised <b>{x.to === 'all' ? 'the table' : x.to === p.me ? 'you' : nameOf(s, x.to)}</b>
        {x.private ? <span class="ch-turn">, private</span> : null}
        <span class="ch-turn">, turn {x.turn}</span>
        <span class={`ch-chip prom ${x.status}`}>{PROMISE_LABEL[x.status]}{x.by ? ` (${x.by === 'auto' ? 'checked' : 'by author'})` : ''}</span>
      </div>
      <p class="ch-text">“{x.text}”</p>
      <p class="ch-hint">{isCheckable(x.terms) ? `The app checks: ${termsText(x.terms)}.` : 'A word: not checkable, only its author marks it.'}{x.note ? ` ${x.note}.` : ''}</p>
      {own ? (
        <div class="tr-actions">
          <button type="button" class="btn tiny" onClick={() => markPromise(x.id, 'kept', p.me!)}>Mark kept</button>
          <button type="button" class="btn tiny" onClick={() => markPromise(x.id, 'broken', p.me!)}>Admit broken</button>
          <button type="button" class="btn ghost tiny" onClick={() => markPromise(x.id, 'withdrawn', p.me!)}>Withdraw</button>
        </div>
      ) : null}
    </li>
  )
}
export function Promises(p: { s: GameState; me: PlayerId | null; sess: Session }) {
  const all = useStore(chatLog, (x) => x.promises)
  const see = allSee(p.sess)
  const vis = all.filter((x) => canReadPromise(x, p.me, see))
  const seats = [...new Set(vis.map((x) => x.from))].sort((a, b) => a - b)
  return (
    <>
      <p class="muted small">Public record of who promised what. It enforces nothing: only transfers the engine made are binding. A few kinds (a sum of cash, handing an item over, a vote, a consent) are checked by the app; the rest is marked by whoever made the promise. A whispered promise shows to its two parties only.</p>
      {seats.length ? (
        <div class="ch-rep" aria-label="Record of each family">
          {seats.map((id) => {
            const r = reputation(vis, id, p.me, see)
            return <span key={id} class="ch-rep-item" style={{ '--pc': playerColor(p.s, id) }}><Avatar s={p.s} seat={id} size={22} /><b>{id === p.me ? 'You' : nameOf(p.s, id)}</b> kept {r.kept}, broken {r.broken}, open {r.open}</span>
          })}
        </div>
      ) : null}
      {vis.length ? <ul class="ch-proms" aria-label="Promises">{vis.slice().reverse().map((x) => <PromiseRow key={x.id} s={p.s} x={x} me={p.me} />)}</ul> : <p class="muted small">Nothing has been promised yet. Tick “This is a promise” when you write, or let an offer carry one.</p>}
    </>
  )
}

// ───────────────────────────── the tab ─────────────────────────────
export function ChatPanel() {
  const sess = useStore(session, (x) => x)
  const ui = useStore(chatUi, (x) => x)
  const log = useStore(chatLog, (x) => x)
  const s = sess.state
  if (!s) return null
  const me = speakerSeat(sess)
  const all = allSee(sess)
  const nOffers = log.offers.filter((o) => o.status === 'open' && canReadOffer(o, me, all)).length
  const nProm = log.promises.filter((x) => x.status === 'open' && canReadPromise(x, me, all)).length
  return (
    <section class="panel chat" aria-label="Table talk">
      <h2>Table talk</h2>
      {me !== null ? (
        <div class="ch-as" style={{ '--pc': playerColor(s, me) }}>
          <FamilyHeadFor s={s} id={me} />
          <span class="ch-as-tx">Speaking as <b>{playerName(s, me)}</b></span>
        </div>
      ) : null}
      <Segmented<ChatSub> label="Table talk section" value={ui.sub} onChange={(v) => chatUi.set({ sub: v })}
        options={[{ value: 'talk', label: 'Talk' }, { value: 'offers', label: <>Offers{nOffers ? ` (${nOffers})` : ''}</> }, { value: 'promises', label: <>Promises{nProm ? ` (${nProm})` : ''}</> }]} />
      {ui.sub === 'talk' ? <Talk s={s} me={me} sess={sess} /> : ui.sub === 'offers' ? <Offers s={s} me={me} sess={sess} /> : <Promises s={s} me={me} sess={sess} />}
    </section>
  )
}

// ───────────────────────────── "Make an offer" (Trade tab) ─────────────────────────────
const PRESETS: { id: string; label: string; ask: string; at?: string }[] = [
  { id: 'nepotism', label: 'Consent to my nepotism', ask: 'consent to my nepotism', at: 'hiring_consent' },
  { id: 'debt', label: 'Consent to the extra Debt advance', ask: 'consent to the extra Debt advance', at: 'ops_chairman_consent' },
  { id: 'vote', label: 'Vote for my law', ask: 'vote for my law', at: 'parl_vote' },
  { id: 'free', label: 'Something else (type it)', ask: '' },
]

/**
 * First-class conditional offer: "I give you £2 now if you consent to my nepotism at this decision, and I vote for your law later". The immediate leg is a real transfer
 * (the composer's own engine-enforced path), the wording is table talk, the later leg is non-binding talk (optionally a ledger promise).
 */
export function AskOffer(p: { me: PlayerId; draft: Draft }) {
  const sess = useStore(session, (x) => x)
  const s = sess.state
  const [to, setTo] = useState<PlayerId | null>(null)
  const [preset, setPreset] = useState('free')
  const [ask, setAsk] = useState('')
  const [cash, setCash] = useState(0)
  const [useTable, setUseTable] = useState(false)
  const [later, setLater] = useState('')
  const [promise, setPromise] = useState(true)
  const [aim, setAim] = useState(true)
  const [msg, setMsg] = useState<{ tone: 'good' | 'bad'; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  if (!s) return null
  const targets = s.players.filter((x) => x.id !== p.me && !x.isCrown)
  const target = to !== null && targets.some((t) => t.id === to) ? to : (p.draft.other !== null && targets.some((t) => t.id === p.draft.other) ? p.draft.other : (targets[0]?.id ?? null))
  if (target === null) return null
  const kind = sess.seatKinds[target]
  const reads = kind === 'human' || kind === 'agent'
  const maxCash = s.players[p.me]!.cash
  const pd = s.pending
  const aimable = pd && pd.player === target ? pd.kind : null
  const tableGive = p.draft.other === target ? p.draft.give : null
  const hasTable = !!tableGive && (tableGive.cash > 0 || tableGive.shares > 0 || tableGive.enterprises.length + tableGive.promises.length + tableGive.blackmail.length + tableGive.firmShares.length > 0)
  const pre = PRESETS.find((x) => x.id === preset)
  const pay: Bundle = useTable && tableGive ? { ...tableGive, cash: tableGive.cash + cash } : { ...emptyBundle(), cash }
  const at = aim && aimable ? { kind: aimable, decider: target } : pre?.at ? { kind: pre.at, decider: target } : undefined
  const terms = promise && later.trim() ? inferTerms(later, s.turn, target) : null
  const go = async () => {
    setBusy(true)
    try {
      const r = await makeOffer({ from: p.me, to: target, ask: ask || pre?.ask || '', pay, later, promise: promise && later.trim() ? true : undefined, ...(at ? { at } : {}) })
      if (r.ok) {
        setMsg({ tone: 'good', text: kind === 'agent' ? `Offer sent to ${playerName(s, target)}. They answer when they choose (see the Chat button, or key C).` : 'Offer sent.' })
        setCash(0)
        setLater('')
        setAsk('')
      } else setMsg({ tone: 'bad', text: r.error })
    } finally {
      setBusy(false)
    }
  }
  return (
    <div class="ch-ask">
      <p class="small muted">Ask for something at a decision, with a sweetener you hand over <b>now</b> (binding) and, if you like, a later leg that is only talk.</p>
      <div class="tr-people compact" role="radiogroup" aria-label="Make an offer to">
        {targets.map((t) => (
          <button key={t.id} type="button" role="radio" aria-checked={t.id === target} class={`tr-person ${t.id === target ? 'on' : ''}`} style={{ '--pc': playerColor(s, t.id) }} onClick={() => setTo(t.id)}>
            <FamilyHeadFor s={s} id={t.id} /><b>{t.name}{sess.seatKinds[t.id] === 'agent' ? ' (AI)' : ''}</b>
          </button>
        ))}
      </div>
      {!reads ? <Note tone="warn">{playerName(s, target)} is a rule bot: it does not read table talk. A sweetener would simply be a gift.</Note> : null}
      <label class="ch-lbl">In exchange for
        <select value={preset} onChange={(e) => { const v = (e.currentTarget as HTMLSelectElement).value; setPreset(v); const pr = PRESETS.find((x) => x.id === v); if (pr && pr.ask) setAsk(pr.ask) }}>
          {PRESETS.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
        </select>
      </label>
      <input type="text" class="ch-ask-text" maxLength={160} value={ask} placeholder="What you ask for…" aria-label="What you ask for" onInput={(e) => setAsk((e.currentTarget as HTMLInputElement).value)} />
      {aimable ? <label class="ch-check"><input type="checkbox" checked={aim} onChange={(e) => setAim((e.currentTarget as HTMLInputElement).checked)} /> Aim it at their pending decision ({aimable.replace(/_/g, ' ')})</label> : <div class="ch-hint">{pre?.at ? `Aimed at their ${pre.at.replace(/_/g, ' ')} decision when it comes.` : 'Not aimed at a particular decision.'}</div>}
      {maxCash > 0 ? <ValueSlider values={Array.from({ length: maxCash + 1 }, (_, i) => i)} value={Math.min(cash, maxCash)} onChange={setCash} format={(v) => (v === 0 ? 'no cash' : `£${v} now`)} label="Cash you hand over now" /> : <div class="ch-hint">You have no cash to hand over.</div>}
      {hasTable ? <label class="ch-check"><input type="checkbox" checked={useTable} onChange={(e) => setUseTable((e.currentTarget as HTMLInputElement).checked)} /> Also hand over what I put on the table above</label> : null}
      <input type="text" class="ch-ask-text" maxLength={160} value={later} placeholder="Later (talk only), e.g. I will vote for your law next turn" aria-label="What you promise for later" onInput={(e) => setLater((e.currentTarget as HTMLInputElement).value)} />
      {later.trim() ? <label class="ch-check"><input type="checkbox" checked={promise} onChange={(e) => setPromise((e.currentTarget as HTMLInputElement).checked)} /> This later leg is a promise (goes into the ledger)</label> : null}
      {terms ? <div class="ch-hint">{isCheckable(terms) ? `The app will check it: ${termsText(terms)}.` : 'Not machine-checkable: you mark it yourself.'}</div> : null}
      <div class="small ch-summary">
        {pay.cash > 0 || hasTable && useTable ? <>Handed over now (real): <Money n={pay.cash} />{useTable && hasTable ? ' + the pieces on the table' : ''}. </> : 'Nothing handed over now. '}
        Everything else is words.
      </div>
      {msg ? <Note tone={msg.tone}>{msg.text}</Note> : null}
      <div class="tr-actions">
        <button type="button" class="btn primary" disabled={busy || (!ask.trim() && !pre?.ask) || (!reads && pay.cash === 0 && !(useTable && hasTable))} onClick={go}>Make the offer to {playerName(s, target)}</button>
      </div>
    </div>
  )
}
export function AskOfferSection(p: { me: PlayerId; draft: Draft }) {
  return <Section title="Make an offer (ask for something at a decision)"><AskOffer me={p.me} draft={p.draft} /></Section>
}
