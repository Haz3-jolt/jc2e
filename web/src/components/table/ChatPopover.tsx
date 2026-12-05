// The table talk as a small MESSENGER POPOVER (Jakob: chat is a bottom-right popover with an unread badge), closed by default, opened from the Chat button in the bottom
// strip (or key C). It never covers the dock, the family strip or the zoom buttons (chat_state.placePopover, measured from their rects), and agent speech never pops
// over the map: it shows as a one-line <SayPreview/> next to the speaker's chip and in here.
// Exports: <ChatButton/> (bottom strip), <ChatPopover/> (mounted once in TableShell), <SayPreview seat/> (next to each family chip).
// Content: threads (Everyone + one whisper thread per family), offers as cards (Accept / Decline / Counter), the promise ledger, a composer with @mention.
// Data and rules are unchanged: agents/chat.ts, agents/react.ts (say, answerOffer ...). Words bind nobody; only what the engine moved is real.
import { Fragment } from 'preact'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import type { GameState, PlayerId } from '../../../../engine/src/types.js'
import { chatLog } from '../../agents/chat.js'
import { agentUi } from '../../agents/driver_session.js'
import { canReadPromise, inferTerms, isCheckable, termsText } from '../../agents/ledger.js'
import { isAgent, say, speakerSeat, startChatKeeper } from '../../agents/react.js'
import { familyOfPlayer } from '../../lib/families.js'
import { playerName } from '../../lib/format.js'
import { useStore } from '../../lib/store.js'
import { session } from '../../session.js'
import { Note } from '../TradeComposer.js'
import { Avatar, Message, OfferCard, Offers, Promises } from './ChatPanel.js'
import { canReadOffer } from '../../agents/chat.js'
import {
  POP_H, POP_W, SAY_MS, allSee, chatPop, closeChat, dmKey, markRead, openChat, placePopover, setMinimised, setTab, setThread, threadKey, threadSeat, toggleChat,
  totalUnread, unreadByThread, visibleEntries, watchChat, type PopTab, type Placement, type Rect, type ThreadKey,
} from './chat_state.js'
import { shortcutApplies } from './hud_state.js'
import '../../styles/table_chat.css'

// ───────────────────────────── data ─────────────────────────────
function useChatData() {
  const sess = useStore(session, (x) => x)
  const log = useStore(chatLog, (x) => x)
  const read = useStore(chatPop, (x) => x.read)
  const me = speakerSeat(sess)
  const entries = visibleEntries(sess, log)
  const by = unreadByThread(entries, me, read)
  return { sess, s: sess.state, log, me, entries, by, total: totalUnread(by) }
}

/** The Chat button's node (this file's <ChatButton/>, or the strip's own `.chat-btn`), so that the popover can open above it and give focus back to it. */
let buttonEl: HTMLElement | null = null
const chatBtn = (): HTMLElement | null => (buttonEl && buttonEl.isConnected ? buttonEl : typeof document !== 'undefined' ? document.querySelector<HTMLElement>('.chat-btn, .chb') : null)

function ChatIcon(p: { size?: number }) {
  const n = p.size ?? 18
  return (
    <svg class="chb-i" viewBox="0 0 24 24" width={n} height={n} aria-hidden="true" focusable="false">
      <path d="M4.5 4.5h15a1.5 1.5 0 0 1 1.5 1.5v9.5a1.5 1.5 0 0 1-1.5 1.5H11l-4.6 3.6V17H4.5A1.5 1.5 0 0 1 3 15.5V6a1.5 1.5 0 0 1 1.5-1.5z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" />
      <path d="M7.5 9.5h9M7.5 12.5h5.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
    </svg>
  )
}

// ───────────────────────────── the button (bottom strip) ─────────────────────────────
/** The Chat button of the bottom strip: a message icon, the label, and the unread count (Zeigarnik: an unread thing is a badge, never a popup). Key C toggles the popover. */
export function ChatButton(p: { class?: string }) {
  const open = useStore(chatPop, (x) => x.open)
  const d = useChatData()
  useEffect(() => watchChat(), [])
  useEffect(() => startChatKeeper(), [])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!shortcutApplies(e, 'c')) return
      e.preventDefault()
      toggleChat()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const offers = d.me === null ? 0 : d.log.offers.filter((o) => o.status === 'open' && o.to === d.me).length
  const n = d.total
  return (
    <>
      <button type="button" ref={(el) => { if (el) buttonEl = el }} class={`chb${open ? ' on' : ''}${n > 0 ? ' has' : ''}${p.class ? ` ${p.class}` : ''}`} aria-haspopup="dialog" aria-expanded={open} aria-controls="chat-popover" aria-keyshortcuts="C"
        title="Table talk: whisper, make deals, see the promises (C)" onClick={toggleChat}>
        <ChatIcon />
        <span class="chb-l">Chat</span>
        {n > 0 ? <span class="chb-n" aria-label={`${n} unread`}>{n > 9 ? '9+' : n}</span> : null}
        {offers > 0 && n === 0 ? <span class="chb-n offer" aria-label={`${offers} offers waiting`}>{offers}</span> : null}
      </button>
      <span class="chb-sr" role="status" aria-live="polite">{n > 0 ? `${n} unread ${n === 1 ? 'message' : 'messages'}` : ''}</span>
    </>
  )
}

// ───────────────────────────── the "last said" preview ─────────────────────────────
/** One truncated line of what this family last said (a public line, or a whisper to you), shown beside its chip for ~6 s, then it fades. Click: opens that thread. */
export function SayPreview(p: { seat: PlayerId; class?: string }) {
  const said = useStore(chatPop, (x) => x.said[p.seat])
  const looking = useStore(chatPop, (x) => x.open && !x.min && x.tab === 'talk' && !!x.said[p.seat] && x.thread === x.said[p.seat]!.thread)
  const s = useStore(session, (x) => x.state)
  const [, tick] = useState(0)
  useEffect(() => watchChat(), [])
  useEffect(() => {
    if (!said) return
    const age = Date.now() - said.at
    if (age >= SAY_MS) return
    const t1 = setTimeout(() => tick((n) => n + 1), Math.max(0, SAY_MS - 600 - age))
    const t2 = setTimeout(() => tick((n) => n + 1), Math.max(0, SAY_MS - age) + 20)
    return () => { clearTimeout(t1); clearTimeout(t2) }
  }, [said?.id])
  if (!said || !s || looking) return null
  const age = Date.now() - said.at
  if (age >= SAY_MS) return null
  const who = playerName(s, p.seat)
  return (
    <button type="button" class={`sayp${age >= SAY_MS - 600 ? ' fade' : ''}${said.dm ? ' dm' : ''}${p.class ? ` ${p.class}` : ''}`} style={{ '--fam': familyOfPlayer(s, p.seat).colour }} data-seat={p.seat}
      title={`${who}${said.dm ? ' (whisper to you)' : ''}: ${said.text}`} aria-label={`${who} ${said.dm ? 'whispered' : 'said'}: ${said.text}. Open the chat.`} onClick={() => openChat(said.thread)}>
      {said.dm ? <i class="sayp-w">whisper</i> : null}
      <span class="sayp-t">{said.text}</span>
    </button>
  )
}

// ───────────────────────────── placement ─────────────────────────────
function rectOf(el: Element | null | undefined): Rect | null {
  if (!el) return null
  const r = el.getBoundingClientRect()
  return r.width > 0 && r.height > 0 ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom } : null
}
function firstRect(sel: string, ok: (r: Rect) => boolean = () => true): Rect | null {
  let best: Rect | null = null
  for (const el of Array.from(document.querySelectorAll(sel))) {
    const r = rectOf(el)
    if (r && ok(r) && (!best || r.left < best.left)) best = r
  }
  return best
}
/** The union of every matching element (the zoom corner is two boxes: + / - and Fit). */
function unionRect(sel: string): Rect | null {
  let u: Rect | null = null
  for (const el of Array.from(document.querySelectorAll(sel))) {
    const r = rectOf(el)
    if (r) u = u ? { left: Math.min(u.left, r.left), top: Math.min(u.top, r.top), right: Math.max(u.right, r.right), bottom: Math.max(u.bottom, r.bottom) } : r
  }
  return u
}
const DOCK_SEL = '[data-hud="dock"], #dock-panel, .dock-handle'
const STRIP_SEL = '[data-hud="strip"], .matchips'
const ZOOM_SEL = '[data-hud="zoom"]'
const TOP_SEL = '[data-hud="top"], .tshell .topbar'
const watched = (): Element[] => Array.from(document.querySelectorAll(`${DOCK_SEL}, ${STRIP_SEL}, ${ZOOM_SEL}, ${TOP_SEL}`))

function measureBox(min: boolean): Placement {
  const vw = window.innerWidth
  const vh = window.innerHeight
  const top = rectOf(document.querySelector(TOP_SEL))
  return placePopover({
    vw, vh, min,
    topLimit: top ? Math.round(top.bottom) + 6 : 50,
    strip: firstRect(STRIP_SEL, (r) => r.top > vh * 0.5),
    dock: firstRect(DOCK_SEL, (r) => r.left < vw - 2 && r.right > 2 && r.bottom > 0 && r.top < vh),
    zoom: unionRect(ZOOM_SEL),
    anchor: rectOf(chatBtn()),
  })
}
const same = (a: Placement, b: Placement): boolean => a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height && a.sheet === b.sheet

/** Keeps the popover's box in step with the dock, the strip and the window (ResizeObserver on each, plus a slow poll for what only moves). */
function usePlacement(min: boolean): Placement {
  const [box, setBox] = useState<Placement>(() => (typeof window === 'undefined' ? { left: 0, top: 0, width: POP_W, height: POP_H, sheet: false } : measureBox(min)))
  useLayoutEffect(() => {
    const upd = () => setBox((b) => { const n = measureBox(min); return same(b, n) ? b : n })
    upd()
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(upd)
    const seen = new Set<Element>()
    const watch = () => { if (!ro) return; for (const el of watched()) if (!seen.has(el)) { seen.add(el); ro.observe(el) } }
    watch()
    window.addEventListener('resize', upd)
    const id = setInterval(() => { watch(); upd() }, 400)
    return () => { ro?.disconnect(); window.removeEventListener('resize', upd); clearInterval(id) }
  }, [min])
  return box
}

// ───────────────────────────── the pieces ─────────────────────────────
function ThreadBar(p: { s: GameState; me: PlayerId | null; thread: ThreadKey; by: Record<string, number>; pairs: ThreadKey[] }) {
  const others = p.s.players.filter((x) => x.id !== p.me && !x.isCrown)
  const badge = (k: string) => (p.by[k] ? <span class="chp-n" aria-label={`${p.by[k]} unread`}>{p.by[k]! > 9 ? '9+' : p.by[k]}</span> : null)
  return (
    <div class="chp-threads" role="group" aria-label="Who you are talking with">
      <button type="button" class={`chp-th${p.thread === 'public' ? ' on' : ''}`} aria-pressed={p.thread === 'public'} onClick={() => setThread('public')}>
        <span class="chp-th-t">Everyone</span>{badge('public')}
      </button>
      {p.me !== null
        ? others.map((o) => {
          const k = dmKey(o.id)
          return (
            <button key={o.id} type="button" class={`chp-th${p.thread === k ? ' on' : ''}`} aria-pressed={p.thread === k} style={{ '--pc': familyOfPlayer(p.s, o.id).colour }} title={`Whisper with ${o.name}${isAgent(o.id) ? ' (AI)' : ''}`} onClick={() => setThread(k)}>
              <Avatar s={p.s} seat={o.id} size={20} /><span class="chp-th-t">{o.name}</span>{badge(k)}
            </button>
          )
        })
        : p.pairs.map((k) => {
          const m = /^dm:(\d+)-(\d+)$/.exec(k)
          const label = m ? `${playerName(p.s, Number(m[1]))} and ${playerName(p.s, Number(m[2]))}` : k
          return <button key={k} type="button" class={`chp-th${p.thread === k ? ' on' : ''}`} aria-pressed={p.thread === k} onClick={() => setThread(k)}><span class="chp-th-t">{label}</span></button>
        })}
    </div>
  )
}

function Typing(p: { s: GameState; thread: ThreadKey }) {
  const thinking = useStore(agentUi, (x) => x.thinking)
  const only = threadSeat(p.thread)
  const who = only !== null ? thinking.filter((t) => t === only) : thinking
  return (
    <div class="chp-typing" role="status" aria-live="polite">
      {who.length ? <><i class="ag-dot on" aria-hidden="true" /> {who.map((t) => playerName(p.s, t)).join(', ')} {who.length === 1 ? 'is' : 'are'} thinking…</> : null}
    </div>
  )
}

function Log(p: { s: GameState; me: PlayerId | null; thread: ThreadKey }) {
  const sess = useStore(session, (x) => x)
  const log = useStore(chatLog, (x) => x)
  const ref = useRef<HTMLOListElement>(null)
  const stick = useRef(true)
  const all = allSee(sess)
  const entries = visibleEntries(sess, log).filter((e) => threadKey(e, p.me) === p.thread).slice(-150)
  const last = entries[entries.length - 1]?.id ?? 0
  useLayoutEffect(() => { stick.current = true }, [p.thread])
  useLayoutEffect(() => {
    const el = ref.current
    if (el && stick.current) el.scrollTop = el.scrollHeight
  }, [last, entries.length, p.thread])
  void all
  const dm = p.thread !== 'public'
  const who = threadSeat(p.thread)
  return (
    <ol class="ch-log chp-log" ref={ref} tabIndex={0} aria-label={dm ? `Whispers${who !== null ? ` with ${playerName(p.s, who)}` : ''}` : 'Table talk so far'} data-dm={dm ? '' : undefined}
      onScroll={(e) => { const el = e.currentTarget as HTMLElement; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60 }}>
      {entries.length === 0 ? <li class="ch-empty">{dm ? `Nothing whispered to ${who !== null ? playerName(p.s, who) : 'them'} yet. Only the two of you see this thread.` : 'Nobody has spoken yet. Say something, or whisper to one family.'}</li> : null}
      {entries.map((e) => (
        e.kind === 'offer' && e.offer !== undefined && log.offers.some((o) => o.id === e.offer) ? (
          <Fragment key={e.id}>
            <Message s={p.s} e={e} me={p.me} offers={[]} promises={log.promises} />
            <OfferCard s={p.s} o={log.offers.find((o) => o.id === e.offer)!} me={p.me} compact />
          </Fragment>
        ) : <Message key={e.id} s={p.s} e={e} me={p.me} offers={log.offers} promises={log.promises} />
      ))}
    </ol>
  )
}

function Composer(p: { s: GameState; me: PlayerId; thread: ThreadKey }) {
  const promise = useStore(chatPop, (x) => x.promise)
  const focusTick = useStore(chatPop, (x) => x.focusTick)
  const [text, setText] = useState('')
  const [pick, setPick] = useState(0)
  const [hideMentions, setHideMentions] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const others = p.s.players.filter((x) => x.id !== p.me && !x.isCrown)
  const toSeat = threadSeat(p.thread)
  const to: 'all' | PlayerId = toSeat !== null && others.some((o) => o.id === toSeat) ? toSeat : 'all'
  const first = useRef(true)
  // a popover restored open after a reload does not grab the focus; one the reader opens (or whose thread they pick) does
  useEffect(() => {
    if (first.current) { first.current = false; if (focusTick === 0) return }
    input.current?.focus()
  }, [focusTick, p.thread])
  const m = /(?:^|\s)@([^\s@]*)$/.exec(text)
  const cands = m && !hideMentions ? others.filter((o) => o.name.toLowerCase().replace(/\s+/g, '').startsWith(m[1]!.toLowerCase())).slice(0, 5) : []
  const choose = (name: string) => { setText(text.replace(/@([^\s@]*)$/, `@${name} `)); setPick(0); setHideMentions(false); input.current?.focus() }
  const terms = promise && text.trim() ? inferTerms(text, p.s.turn, to) : null
  const send = (e: Event) => {
    e.preventDefault()
    const t = text.trim()
    if (!t) return
    setText('')
    setHideMentions(false)
    void say(p.me, to, t, promise ? { promise: true } : {})
  }
  const onKey = (e: KeyboardEvent) => {
    if (!cands.length) return
    if (e.key === 'ArrowDown') { e.preventDefault(); setPick((pick + 1) % cands.length) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setPick((pick + cands.length - 1) % cands.length) }
    else if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); choose(cands[pick]!.name) }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setHideMentions(true) }
  }
  return (
    <form class="chp-compose" onSubmit={send} aria-label="Say something at the table">
      {cands.length ? (
        <ul class="chp-mentions" role="listbox" aria-label="Families you can mention">
          {cands.map((o, i) => (
            <li key={o.id} role="option" aria-selected={i === pick}>
              <button type="button" tabIndex={-1} class={i === pick ? 'on' : ''} onMouseDown={(e) => e.preventDefault()} onClick={() => choose(o.name)}><Avatar s={p.s} seat={o.id} size={18} /> {o.name}</button>
            </li>
          ))}
        </ul>
      ) : null}
      <div class="chp-row">
        <input ref={input} type="text" maxLength={280} value={text} autocomplete="off" placeholder={to === 'all' ? 'Say it to the table… (@ to name a family)' : 'A private word…'} aria-label="Your words" role="combobox" aria-expanded={cands.length > 0}
          onInput={(e) => { setText((e.currentTarget as HTMLInputElement).value); setPick(0); setHideMentions(false) }} onKeyDown={onKey} />
        <button type="submit" class="chp-send" disabled={!text.trim()}>Send</button>
      </div>
      <div class="chp-row sub">
        <label class="chp-to">To
          <select value={String(to)} aria-label="To" onChange={(e) => { const v = (e.currentTarget as HTMLSelectElement).value; setThread(v === 'all' ? 'public' : dmKey(Number(v))) }}>
            <option value="all">Everyone</option>
            {others.map((o) => <option key={o.id} value={o.id}>{o.name}{isAgent(o.id) ? ' (AI)' : ''}, privately</option>)}
          </select>
        </label>
        <label class="ch-check" title="A promise goes into the public ledger (a whispered one: only you two see it). It binds nobody; the app only notes whether you kept it.">
          <input type="checkbox" checked={promise} onChange={(e) => chatPop.set({ promise: (e.currentTarget as HTMLInputElement).checked })} /> A promise
        </label>
        {terms ? <span class="ch-hint" title={isCheckable(terms) ? `Checked by the app: ${termsText(terms)}` : 'Not machine-checkable'}>{isCheckable(terms) ? `Checked: ${termsText(terms)}` : 'You mark it yourself'}</span> : null}
      </div>
    </form>
  )
}

// ───────────────────────────── the popover ─────────────────────────────
function Inner() {
  const st = useStore(chatPop, (x) => x)
  const d = useChatData()
  const box = usePlacement(st.min)
  const root = useRef<HTMLElement>(null)
  const { s, me } = d
  useEffect(() => { markRead() }, [st.open, st.min, st.tab, st.thread, d.entries.length])
  useEffect(() => {
    // opened with nothing to focus (a spectator, another tab): the dialog itself takes focus
    if (st.focusTick > 0 && root.current && !root.current.contains(document.activeElement)) root.current.focus({ preventScroll: true })
  }, [st.focusTick])
  if (!s) return null
  const all = allSee(d.sess)
  const nOffers = d.log.offers.filter((o) => o.status === 'open' && canReadOffer(o, me, all)).length
  const nMine = d.me === null ? 0 : d.log.offers.filter((o) => o.status === 'open' && o.to === d.me).length
  const nProm = d.log.promises.filter((x) => x.status === 'open' && canReadPromise(x, me, all)).length
  const pairs = [...new Set(d.entries.map((e) => threadKey(e, me)).filter((k) => /^dm:\d+-\d+$/.test(k)))] as ThreadKey[]
  const thread: ThreadKey = me !== null && /^dm:\d+-\d+$/.test(st.thread) ? 'public' : st.thread
  const closeAndReturn = () => { closeChat(); chatBtn()?.focus() }
  const style = { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` }
  const tabBtn = (id: PopTab, label: string, n: number, hot = false) => (
    <button type="button" role="tab" id={`chp-tab-${id}`} aria-selected={st.tab === id} aria-controls="chp-body" class={st.tab === id ? 'on' : ''} onClick={() => setTab(id)}>
      {label}{n > 0 ? <span class={`chp-n${hot ? ' hot' : ''}`} aria-label={`${n}`}>{n > 9 ? '9+' : n}</span> : null}
    </button>
  )
  const node = (
    <section ref={root} id="chat-popover" class={`chp desk${st.min ? ' min' : ''}${box.sheet ? ' sheet' : ''}`} data-hud="chat" role="dialog" aria-label="Table talk" aria-modal="false" tabIndex={-1} style={style}
      onKeyDown={(e) => { if (e.key === 'Escape' && !e.defaultPrevented) { e.stopPropagation(); closeAndReturn() } }}>
      <header class="chp-h">
        <b class="chp-title">Table talk</b>
        {me !== null ? <span class="chp-as" style={{ '--pc': familyOfPlayer(s, me).colour }}>as {playerName(s, me)}</span> : null}
        {st.min && d.total > 0 ? <span class="chp-n" aria-label={`${d.total} unread`}>{d.total > 9 ? '9+' : d.total}</span> : null}
        <span class="grow" />
        <button type="button" class="chp-x" aria-label={st.min ? 'Expand the chat' : 'Minimise the chat'} aria-expanded={!st.min} title={st.min ? 'Expand' : 'Minimise'} onClick={() => setMinimised(!st.min)}>
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d={st.min ? 'M3 10l5-5 5 5' : 'M3 6l5 5 5-5'} fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" /></svg>
        </button>
        <button type="button" class="chp-x" aria-label="Close the chat" title="Close (Esc)" onClick={closeAndReturn}>
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M3.5 3.5l9 9M12.5 3.5l-9 9" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" /></svg>
        </button>
      </header>
      {st.min ? null : (
        <>
          <div class="chp-tabs" role="tablist" aria-label="Table talk section">
            {tabBtn('talk', 'Talk', d.total)}
            {tabBtn('offers', 'Offers', nOffers, nMine > 0)}
            {tabBtn('promises', 'Promises', nProm)}
          </div>
          <div class="chp-body" id="chp-body" role="tabpanel" aria-labelledby={`chp-tab-${st.tab}`}>
            {st.tab === 'talk' ? (
              <>
                <ThreadBar s={s} me={me} thread={thread} by={d.by} pairs={pairs} />
                <Log s={s} me={me} thread={thread} />
                <Typing s={s} thread={thread} />
                {me !== null ? <Composer s={s} me={me} thread={thread} /> : <div class="chp-note"><Note>Nobody at this device is a player right now, so there is nobody to write as.</Note></div>}
              </>
            ) : st.tab === 'offers' ? (
              <div class="chp-scroll"><Offers s={s} me={me} sess={d.sess} /></div>
            ) : (
              <div class="chp-scroll"><Promises s={s} me={me} sess={d.sess} /></div>
            )}
          </div>
        </>
      )}
    </section>
  )
  return node
}

/** Mount once (TableShell). Renders nothing while the chat is closed. */
export function ChatPopover() {
  const open = useStore(chatPop, (x) => x.open)
  useEffect(() => watchChat(), [])
  return open ? <Inner /> : null
}
