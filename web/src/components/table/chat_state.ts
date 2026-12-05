// Viewer-local state of the chat POPOVER (nothing here is saved with the game): open / minimised, the open thread, per-thread "read up to" marks, the little
// "last said" previews next to the family chips, and where the popover sits so that it never covers the dock, the family strip or the zoom buttons.
// The data itself (lines, offers, promises) lives in agents/chat.ts; this file only reads it. No JSX here, so it is cheap to unit-test.
import type { PlayerId } from '../../../../engine/src/types.js'
import { addEntry, addOffer, canRead, chatLog, type ChatEntry, type ChatLog } from '../../agents/chat.js'
import { speakerSeat } from '../../agents/react.js'
import { createStore } from '../../lib/store.js'
import { humanSeats, session, type Session } from '../../session.js'
import { chatUi } from './ChatPanel.js'
import { hud, setChatOpen } from './hud_state.js'

// ───────────────────────────── threads ─────────────────────────────
/** 'public' = the whole table; 'dm:<seat>' = my whispers with that seat; 'dm:<a>-<b>' = a whisper between two other seats (only when everything is visible: spectating). */
export type ThreadKey = 'public' | `dm:${number}` | `dm:${number}-${number}`
export type PopTab = 'talk' | 'offers' | 'promises'

export const dmKey = (seat: PlayerId): ThreadKey => `dm:${seat}`
/** The seat a `dm:<seat>` thread talks to (null for public / a spectator's pair thread). */
export function threadSeat(k: ThreadKey): PlayerId | null {
  const m = /^dm:(\d+)$/.exec(k)
  return m ? Number(m[1]) : null
}

/** Which thread a line belongs to, for the reader `me` (null = nobody at the device is a player). */
export function threadKey(e: Pick<ChatEntry, 'from' | 'to' | 'parties'>, me: PlayerId | null): ThreadKey {
  if (e.parties && e.parties.length === 2 && me !== null && e.parties.includes(me)) {
    const other = e.parties.find((x) => x !== me)
    return other !== undefined ? dmKey(other) : 'public'
  }
  if (e.to === 'all' || e.from === 'system') return 'public'
  if (me !== null && (e.from === me || e.to === me)) return dmKey(e.from === me ? e.to : e.from)
  const a = Math.min(e.from, e.to)
  const b = Math.max(e.from, e.to)
  return `dm:${a}-${b}` as ThreadKey
}

export const allSee = (sess: Session): boolean => sess.revealAll || humanSeats(sess).length === 0

/** Lines the reader may see in the chat, oldest first (agent-only lines never). */
export function visibleEntries(sess: Session, log: ChatLog = chatLog.get()): ChatEntry[] {
  const me = speakerSeat(sess)
  const all = allSee(sess)
  return log.entries.filter((e) => canRead(e, me, all))
}

// ───────────────────────────── state ─────────────────────────────
export interface Said {
  /** the log id of the line */
  id: number
  seat: PlayerId
  text: string
  /** a whisper to me */
  dm: boolean
  thread: ThreadKey
  /** Date.now() when it arrived */
  at: number
}
export interface ChatPop {
  open: boolean
  min: boolean
  tab: PopTab
  thread: ThreadKey
  /** "promise" tick of the composer */
  promise: boolean
  /** per thread: the highest line id the reader has looked at */
  read: Record<string, number>
  /** the log's nextId when we last looked: a smaller one means a new game */
  seenNext: number
  /** highest line id already turned into a preview */
  seenId: number
  /** the newest thing each seat said (for the previews next to the chips) */
  said: Record<number, Said>
  /** bumps when something asks for the composer to be focused */
  focusTick: number
}

export const SAY_MS = 6000
export const POP_W = 360
export const POP_H = 440
export const POP_MIN_H = 44

// `open` mirrors hud.chatOpen (hud_state.ts: remembered across reloads, written by the Chat button and the key C), so any writer of either one works
export const chatPop = createStore<ChatPop>({ open: hud.get().chatOpen, min: false, tab: 'talk', thread: 'public', promise: false, read: {}, seenNext: 0, seenId: 0, said: {}, focusTick: 0 })

hud.subscribe(() => {
  const open = hud.get().chatOpen
  if (open !== chatPop.get().open) {
    chatPop.set((s) => ({ open, min: open ? s.min : false, focusTick: open ? s.focusTick + 1 : s.focusTick }))
    if (open) markRead()
  }
})

export function openChat(thread?: ThreadKey, tab: PopTab = 'talk'): void {
  chatPop.set((s) => ({ open: true, min: false, tab, thread: thread ?? s.thread, focusTick: s.focusTick + 1 }))
  setChatOpen(true)
  markRead()
}
export function closeChat(): void {
  chatPop.set({ open: false, min: false })
  setChatOpen(false)
}
export function toggleChat(): void {
  if (chatPop.get().open) closeChat()
  else openChat()
}
export function setMinimised(min: boolean): void {
  chatPop.set({ min })
  if (!min) markRead()
}
export function setThread(thread: ThreadKey): void {
  chatPop.set({ thread, tab: 'talk' })
  markRead()
}
export function setTab(tab: PopTab): void {
  chatPop.set({ tab })
  if (tab === 'talk') markRead()
}

// ───────────────────────────── unread ─────────────────────────────
/** Unread lines per thread: other people's lines (not table notices, not your own) newer than the thread's read mark. */
export function unreadByThread(entries: ChatEntry[], me: PlayerId | null, read: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = {}
  for (const e of entries) {
    if (e.kind === 'notice' || e.from === me) continue
    const k = threadKey(e, me)
    if (e.id > (read[k] ?? 0)) out[k] = (out[k] ?? 0) + 1
  }
  return out
}
export const totalUnread = (by: Record<string, number>): number => Object.values(by).reduce((a, b) => a + b, 0)

/** Offers waiting for an answer from the reader (the Zeigarnik badge on the Offers tab). */
export function offersForMe(log: ChatLog, me: PlayerId | null): number {
  return me === null ? 0 : log.offers.filter((o) => o.status === 'open' && o.to === me).length
}

/** The reader is looking at the open thread: everything in it is read. Does nothing while the popover is closed, minimised or on another tab. */
export function markRead(): void {
  const st = chatPop.get()
  if (!st.open || st.min || st.tab !== 'talk') return
  const sess = session.get()
  const me = speakerSeat(sess)
  let top = 0
  for (const e of visibleEntries(sess)) if (threadKey(e, me) === st.thread && e.id > top) top = e.id
  if (top > (st.read[st.thread] ?? 0)) chatPop.set({ read: { ...st.read, [st.thread]: top } })
  mirrorLastRead()
}

/** Keeps the older single "read up to" mark (ChatPanel's chatUi.lastRead, which the dock tab and any other badge still count from) in step with the per-thread marks:
 *  just below the oldest unread line, or past everything when nothing is unread. */
export function mirrorLastRead(): void {
  const sess = session.get()
  const me = speakerSeat(sess)
  const read = chatPop.get().read
  let oldest = Infinity
  let top = 0
  for (const e of visibleEntries(sess)) {
    top = Math.max(top, e.id)
    if (e.kind !== 'notice' && e.from !== me && e.id > (read[threadKey(e, me)] ?? 0)) oldest = Math.min(oldest, e.id)
  }
  const want = oldest === Infinity ? top : oldest - 1
  if (want !== chatUi.get().lastRead) chatUi.set({ lastRead: want })
}

// ───────────────────────────── watching the log ─────────────────────────────
let watchers = 0
let stopWatch: (() => void) | null = null

/** Look at the log once: detect a new game, keep the previews, mark what is being read. Exported for tests. */
let lastSetup: unknown = undefined
export function syncChat(now = Date.now()): void {
  const log = chatLog.get()
  const setup = session.get().setup
  const newGame = setup !== lastSetup
  lastSetup = setup
  if (newGame) chatPop.set({ read: {}, said: {}, seenId: 0, seenNext: 0, thread: 'public' })
  const st = chatPop.get()
  if (log.nextId < st.seenNext) {
    // a new game (or another save): start from nothing
    chatPop.set({ read: {}, said: {}, seenId: 0, seenNext: log.nextId, thread: 'public' })
  } else if (st.seenNext === 0 && log.entries.length) {
    // the first look at a game that already has history (a loaded save): the past is not "unread", and it is not a preview either
    const sess = session.get()
    const me = speakerSeat(sess)
    const read: Record<string, number> = {}
    let top = 0
    for (const e of visibleEntries(sess, log)) {
      const k = threadKey(e, me)
      read[k] = Math.max(read[k] ?? 0, e.id)
    }
    for (const e of log.entries) top = Math.max(top, e.id)
    chatPop.set({ read, seenId: top, seenNext: log.nextId })
  } else if (st.seenNext !== log.nextId) {
    chatPop.set({ seenNext: log.nextId })
  }
  // previews: new spoken lines from other seats
  const cur = chatPop.get()
  const sess = session.get()
  const me = speakerSeat(sess)
  const all = allSee(sess)
  let seenId = cur.seenId
  let said = cur.said
  for (const e of log.entries) {
    if (e.id <= cur.seenId) continue
    seenId = Math.max(seenId, e.id)
    if (e.kind === 'notice' || e.from === 'system' || e.from === me || !canRead(e, me, all)) continue
    said = { ...said, [e.from]: { id: e.id, seat: e.from, text: e.text, dm: e.to !== 'all', thread: threadKey(e, me), at: now } }
  }
  if (seenId !== cur.seenId || said !== cur.said) chatPop.set({ seenId, said })
  mirrorLastRead()
  markRead()
}

/** Start (reference counted) keeping the previews and read marks in step with the log. Returns the stop function. */
export function watchChat(): () => void {
  watchers++
  if (watchers === 1) {
    const a = chatLog.subscribe(() => syncChat())
    const b = session.subscribe(() => (session.get().setup !== lastSetup ? syncChat() : markRead()))
    stopWatch = () => { a(); b() }
    syncChat()
  }
  let done = false
  return () => {
    if (done) return
    done = true
    watchers--
    if (watchers === 0 && stopWatch) { stopWatch(); stopWatch = null }
  }
}

// ───────────────────────────── where the popover sits ─────────────────────────────
export interface Rect { left: number; top: number; right: number; bottom: number }
export interface Placement { left: number; top: number; width: number; height: number; sheet: boolean }
export interface PlaceIn {
  vw: number
  vh: number
  /** below this y the popover may live (the bottom of the top bar) */
  topLimit?: number
  /** the family strip (bottom row) */
  strip?: Rect | null
  /** the decision dock: a right-hand panel (tall, narrow) or a bottom sheet (wide) */
  dock?: Rect | null
  /** the zoom buttons in the board's corner */
  zoom?: Rect | null
  /** the Chat button: the popover opens above it when there is room */
  anchor?: Rect | null
  /** minimised: only the title bar */
  min?: boolean
}
export const SHEET_MAX_W = 640
const GAP = 8
const overlaps = (a: Rect, b: Rect): boolean => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top

/**
 * The popover's box. Wide screens: 360 x 440, its bottom edge just above the family strip, its right edge above the Chat button but never right of the dock or the zoom
 * buttons. Phones (<= 640 px): a full-width sheet from below the top bar to the bottom of the window.
 */
export function placePopover(i: PlaceIn): Placement {
  const top0 = i.topLimit ?? 48
  if (i.vw <= SHEET_MAX_W) {
    // a phone: the whole width, from below the bar down to the top of the decision sheet (folded to its headline while the chat is up: popover_rule.ts), never over it
    const dk = i.dock && i.dock.right - i.dock.left > i.vw * 0.6 && i.dock.top > i.vh * 0.4 ? i.dock : null
    const floor = dk ? Math.round(dk.top) - GAP : i.vh
    const top = Math.max(top0 + 4, Math.round(i.vh * 0.2))
    return { left: 0, top: i.min ? floor - POP_MIN_H : top, width: i.vw, height: i.min ? POP_MIN_H : Math.max(POP_MIN_H * 3, floor - top), sheet: true }
  }
  let bottom = i.vh - GAP
  let right = i.vw - GAP
  const strip = i.strip && i.strip.top > i.vh * 0.5 ? i.strip : null
  if (strip) bottom = Math.min(bottom, strip.top - GAP)
  const dock = i.dock ?? null
  if (dock) {
    if (dock.right - dock.left > i.vw * 0.6) bottom = Math.min(bottom, dock.top - GAP) // a bottom sheet
    else if (dock.left > i.vw * 0.3) right = Math.min(right, dock.left - GAP - 4) // a right-hand panel
  }
  if (i.anchor && i.anchor.right < right) right = Math.max(Math.min(right, i.anchor.right), POP_W + GAP)
  const width = Math.max(260, Math.min(POP_W, right - GAP))
  const height = i.min ? POP_MIN_H : Math.max(220, Math.min(POP_H, bottom - top0 - GAP))
  let box: Rect = { left: right - width, top: bottom - height, right, bottom }
  if (i.zoom && overlaps(box, i.zoom)) {
    right = Math.max(width + GAP, i.zoom.left - GAP)
    box = { left: right - width, top: bottom - height, right, bottom }
  }
  return { left: Math.max(GAP, box.left), top: Math.max(top0, box.top), width, height, sheet: false }
}

if (typeof window !== 'undefined') (window as unknown as Record<string, unknown>).__chat = { chatPop, chatLog, addEntry, addOffer, openChat, closeChat, setThread, syncChat }
