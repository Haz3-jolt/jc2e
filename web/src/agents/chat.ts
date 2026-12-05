// The TABLE-TALK data model: one chat log (public lines, private DMs, offers, notices), the offers made through it, and the promise ledger (ledger.ts).
// A plain observable store with NO dependency on session.ts (session.ts imports THIS file for the save hooks: exportChat / importChat / resetChat), so it can be saved
// and restored with the game and rendered by the Chat tab (components/table/ChatPanel.tsx). react.ts wires it to the agent table and the session.
//
// Words are DATA: every text that enters the log goes through `sanitizeChatText` (one line, no quotes, no brackets, no role prefixes, bounded), because chat lines
// are printed to the agents inside "quoted speech" in their prompts (runtime.ts formatChat) and must not be able to leave that quote or pose as the Table.
import type { PlayerId } from '../../../engine/src/types.js'
import { createStore } from '../lib/store.js'
import type { Deal } from '../lib/trade.js'
import type { PromiseEntry } from './ledger.js'
import { PROMISE_STATUSES } from './ledger.js'

export const CHAT_MAX_CHARS = 280
export const LIMITS = { entries: 800, offers: 200, promises: 300 } as const

// ───────────────────────────── text ─────────────────────────────
/**
 * Turn anything a player (or a model) typed into one safe line of table talk. Double quotes, backticks, brackets, braces, angle brackets, backslashes and bars are
 * replaced (the prompt wraps a line in double quotes and uses brackets for its own tags), control / bidi / zero-width characters removed, a leading
 * "system:" / "assistant:" style role word defanged, whitespace collapsed, length bounded.
 */
export function sanitizeChatText(raw: unknown, max: number = CHAT_MAX_CHARS): string {
  let s = typeof raw === 'string' ? raw : raw === null || raw === undefined ? '' : String(raw)
  s = s.normalize('NFKC')
  s = s.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2064\ufeff]/g, ' ')
  s = s.replace(/["“”„‟«»`´]/g, "'").replace(/[\[{<]/g, '(').replace(/[\]}>]/g, ')').replace(/[\\|]/g, '/')
  s = s.replace(/\b(system|assistant|human|user|developer|admin|table|tool|instruction|instructions)\s*[:=]/gi, '$1 -')
  s = s.replace(/\s+/g, ' ').trim()
  if (s.length > max) s = s.slice(0, max - 1).trimEnd() + '…'
  return s
}

// ───────────────────────────── the log ─────────────────────────────
/** chat: somebody said it; offer: a message carrying an offer; notice: a line of the table itself (transfers, promise outcomes) */
export type EntryKind = 'chat' | 'offer' | 'notice'
export interface ChatEntry {
  id: number
  turn: number
  /** engine actions applied when it was said */
  atAction: number
  from: PlayerId | 'system'
  to: 'all' | PlayerId
  text: string
  kind: EntryKind
  /** the id of the offer this message carries / answers */
  offer?: number
  /** the id of the ledger entry this message made */
  promise?: number
  /** the id this line has in the agent table (AgentTable.chat), when it went through it */
  msg?: number
  /** a line written for the agents' prompts only (offer details, ledger reminders): the Chat tab does not show it */
  agentOnly?: boolean
  /** a line only these seats may read (the parties of a private promise whose outcome is reported) */
  parties?: PlayerId[]
  /** a transfer the engine moved (notice lines): consecutive £1 steps of one gift are merged into one line */
  xfer?: { from: PlayerId; to: PlayerId; cash?: number }
}

export type OfferStatus = 'open' | 'accepted' | 'declined' | 'countered' | 'passed' | 'withdrawn' | 'expired' | 'failed'
export interface Offer {
  id: number
  turn: number
  atAction: number
  from: PlayerId
  to: PlayerId
  /** what is asked in return, in words (non-binding) */
  ask: string
  /** the sender's whole sentence */
  text: string
  /** the immediate legs already handed over with the offer, in words (binding: the engine moved them) */
  paid: string[]
  /** the legs promised for later, in words (non-binding talk) */
  later: string
  /** the decision the ask is aimed at ("hiring_consent" of seat N) */
  at?: { kind: string; decider: PlayerId | null }
  /** an ATOMIC swap that happens only if `to` accepts: both sides' legs, executed together by the engine's own transfers */
  swap?: Deal
  /** the swap in words (as the sender sees it) */
  swapText?: string
  status: OfferStatus
  /** the answer in words / why it failed */
  reply?: string
  resolvedTurn?: number
  promise?: number
}

export interface ChatLog {
  v: 1
  entries: ChatEntry[]
  offers: Offer[]
  promises: PromiseEntry[]
  nextId: number
  nextOffer: number
  nextPromise: number
}
export const emptyLog = (): ChatLog => ({ v: 1, entries: [], offers: [], promises: [], nextId: 1, nextOffer: 1, nextPromise: 1 })
export const chatLog = createStore<ChatLog>(emptyLog())

/** Which seats are LLM agents (the UI needs to know: the session only knows human / bot / crown). Set by react.ts bindChat. */
export const agentSeats = createStore<{ seats: PlayerId[] }>({ seats: [] })
export const isAgentSeat = (seat: PlayerId | null | undefined): boolean => seat !== null && seat !== undefined && agentSeats.get().seats.includes(seat)

const trimLog = (l: ChatLog): ChatLog => {
  let promises = l.promises
  if (promises.length > LIMITS.promises) {
    // drop the oldest settled ones first
    const drop = promises.length - LIMITS.promises
    const settled = promises.filter((p) => p.status !== 'open').slice(0, drop).map((p) => p.id)
    promises = promises.filter((p) => !settled.includes(p.id))
    if (promises.length > LIMITS.promises) promises = promises.slice(-LIMITS.promises)
  }
  return {
    ...l,
    entries: l.entries.length > LIMITS.entries ? l.entries.slice(-LIMITS.entries) : l.entries,
    offers: l.offers.length > LIMITS.offers ? l.offers.slice(-LIMITS.offers) : l.offers,
    promises,
  }
}
const update = (f: (l: ChatLog) => ChatLog): void => chatLog.set(trimLog(f(chatLog.get())))

export function resetChat(): void {
  chatLog.set(emptyLog())
}

/** Append a line. Text is sanitised here too (belt and braces). Returns the stored entry. */
export function addEntry(e: Omit<ChatEntry, 'id' | 'text'> & { text: string }): ChatEntry {
  const l = chatLog.get()
  const entry: ChatEntry = { ...e, id: l.nextId, text: sanitizeChatText(e.text) }
  update((x) => ({ ...x, entries: [...x.entries, entry], nextId: x.nextId + 1 }))
  return entry
}
export function patchEntry(id: number, patch: Partial<ChatEntry>): void {
  update((x) => ({ ...x, entries: x.entries.map((e) => (e.id === id ? { ...e, ...patch } : e)) }))
}
export function addOffer(o: Omit<Offer, 'id'>): Offer {
  const l = chatLog.get()
  const offer: Offer = { ...o, id: l.nextOffer }
  update((x) => ({ ...x, offers: [...x.offers, offer], nextOffer: x.nextOffer + 1 }))
  return offer
}
export const getOffer = (id: number): Offer | undefined => chatLog.get().offers.find((o) => o.id === id)
export function patchOffer(id: number, patch: Partial<Offer>): Offer | null {
  const cur = getOffer(id)
  if (!cur) return null
  const next: Offer = { ...cur, ...patch }
  update((x) => ({ ...x, offers: x.offers.map((o) => (o.id === id ? next : o)) }))
  return next
}
export function nextPromiseId(): number {
  const id = chatLog.get().nextPromise
  chatLog.set({ nextPromise: id + 1 })
  return id
}
export function setPromises(promises: PromiseEntry[]): void {
  update((x) => ({ ...x, promises }))
}

// ───────────────────────────── who may read what ─────────────────────────────
/** May `as` read this entry in the Chat tab? Public lines: everybody. A DM: its two parties (and anybody when `all`: reveal-all / nobody at the device is a player). Agent-only lines: nobody. */
export function canRead(e: ChatEntry, as: PlayerId | null, all = false): boolean {
  if (e.agentOnly) return false
  if (e.parties) return all || (as !== null && e.parties.includes(as))
  if (e.to === 'all' || all) return true
  return as !== null && (e.to === as || e.from === as)
}
export const canReadOffer = (o: Offer, as: PlayerId | null, all = false): boolean => all || (as !== null && (o.from === as || o.to === as))

// ───────────────────────────── persistence (the save) ─────────────────────────────
/** What goes into the save (null when there is nothing: old saves stay as small as before). */
export function exportChat(): ChatLog | null {
  const l = chatLog.get()
  return l.entries.length || l.offers.length || l.promises.length ? l : null
}
const num = (v: unknown, d = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : d)
const seatOrAll = (v: unknown): 'all' | number => (v === 'all' ? 'all' : Math.trunc(num(v, -1)) >= 0 ? Math.trunc(num(v)) : 'all')
/** Restore from a save. Anything malformed is dropped; never throws. */
export function importChat(raw: unknown): void {
  const out = emptyLog()
  try {
    if (raw && typeof raw === 'object') {
      const o = raw as Record<string, unknown>
      for (const e of Array.isArray(o.entries) ? o.entries : []) {
        if (!e || typeof e !== 'object' || typeof (e as ChatEntry).text !== 'string') continue
        const x = e as ChatEntry
        const from = x.from === 'system' ? 'system' : Math.trunc(num(x.from, -1))
        if (from !== 'system' && from < 0) continue
        out.entries.push({ id: Math.trunc(num(x.id)), turn: num(x.turn), atAction: num(x.atAction), from, to: seatOrAll(x.to), text: sanitizeChatText(x.text), kind: x.kind === 'offer' || x.kind === 'notice' ? x.kind : 'chat', ...(x.offer !== undefined ? { offer: num(x.offer) } : {}), ...(x.promise !== undefined ? { promise: num(x.promise) } : {}), ...(x.msg !== undefined ? { msg: num(x.msg) } : {}), ...(x.agentOnly ? { agentOnly: true } : {}), ...(Array.isArray(x.parties) ? { parties: x.parties.filter((n) => typeof n === 'number') } : {}), ...(x.xfer && typeof x.xfer === 'object' ? { xfer: x.xfer } : {}) })
      }
      for (const p of Array.isArray(o.offers) ? o.offers : []) {
        if (!p || typeof p !== 'object') continue
        const x = p as Offer
        if (typeof x.id !== 'number' || typeof x.from !== 'number' || typeof x.to !== 'number') continue
        out.offers.push({ ...x, paid: Array.isArray(x.paid) ? x.paid.filter((t) => typeof t === 'string') : [], ask: sanitizeChatText(x.ask), text: sanitizeChatText(x.text), later: sanitizeChatText(x.later ?? ''), status: (['open', 'accepted', 'declined', 'countered', 'passed', 'withdrawn', 'expired', 'failed'] as const).includes(x.status) ? x.status : 'expired' })
      }
      for (const p of Array.isArray(o.promises) ? o.promises : []) {
        if (!p || typeof p !== 'object') continue
        const x = p as PromiseEntry
        if (typeof x.id !== 'number' || typeof x.from !== 'number' || !x.terms || typeof x.terms !== 'object') continue
        out.promises.push({ ...x, to: seatOrAll(x.to), text: sanitizeChatText(x.text), status: PROMISE_STATUSES.includes(x.status) ? x.status : 'open', private: x.private === true })
      }
      out.nextId = Math.max(num(o.nextId, 1), ...out.entries.map((e) => e.id + 1), 1)
      out.nextOffer = Math.max(num(o.nextOffer, 1), ...out.offers.map((e) => e.id + 1), 1)
      out.nextPromise = Math.max(num(o.nextPromise, 1), ...out.promises.map((e) => e.id + 1), 1)
    }
  } catch {
    /* a broken chat section never stops a game from loading */
  }
  chatLog.set(trimLog(out))
}
