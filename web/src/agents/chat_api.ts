// The minimal chat / offer interface the negotiation windows (windows.ts) talk to. The chat_deals engineer's chat.ts implements (or adapts to) this;
// until it exists `memoryChat` (in-memory) and `tableChat` (over the core AgentTable's chat) are complete implementations.
//
//   addMessage   put a line into the table talk (public: to 'all', or a whisper to one seat)
//   proposeOffer a structured side action (a deal or card play from the numbered DEALS list of a window) made by `from`: executed through the game host.
//                An implementation with a consent step (a human must accept) may return { executed:false } and execute later.
//   messages     the whole chat log, oldest first, ids increasing (the agents' prompts show each seat the lines it has not seen and may read)
//   subscribe    optional: called for EVERY new message (the negotiation turns a human's line into an 'addressed' window for the agents it names)
import type { Action, GameState, PlayerId } from '../../../engine/src/types.js'
import type { AgentTable } from './orchestrate.js'
import type { ChatMessage } from './types.js'

export interface ChatPost {
  from: PlayerId | 'system'
  to: 'all' | PlayerId
  text: string
  kind?: 'chat' | 'offer-note'
}
export interface OfferIn {
  from: PlayerId
  /** the counterparty when the deal names one (a seat), else 'all' */
  to: 'all' | PlayerId
  action: Action
  /** the words that accompany the offer (posted as an 'offer-note' line when given) */
  text?: string
}
export interface OfferOutcome {
  /** the offer was accepted by the system (executed, or recorded and waiting for consent) */
  ok: boolean
  /** the engine action has been applied */
  executed: boolean
  id?: number | string
  error?: string
}
export interface ChatApi {
  addMessage(m: ChatPost): ChatMessage
  proposeOffer(o: OfferIn): OfferOutcome | Promise<OfferOutcome>
  messages(): readonly ChatMessage[]
  subscribe?(fn: (m: ChatMessage) => void): () => void
}

/** What the in-memory implementations need from the game. */
export interface ChatHost {
  state(): GameState
  /** apply a deal / card play made by `seat`; false when the engine refuses it */
  applySide(seat: PlayerId, a: Action): boolean
}

/**
 * One safe line of table talk. The agents' prompts print every line inside double quotes and use angle brackets for their own tags, so a line must not be able
 * to leave the quote, open a tag or pose as a role. (The chat_deals chat.ts does the same and more; this is the floor for the in-memory implementations.)
 */
export function sanitizeLine(text: unknown, max = 400): string {
  const s = String(text ?? '')
    .normalize('NFKC')
    .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, ' ')
    .replace(/["\u201c\u201d`]/g, "'")
    .replace(/[<{[]/g, '(')
    .replace(/[>}\]]/g, ')')
    .replace(/\s+/g, ' ')
    .trim()
  return s.length > max ? s.slice(0, max - 1).trimEnd() + '\u2026' : s
}
const norm = (s: string): string => sanitizeLine(s)

/** Complete in-memory chat over a host (tests, headless play, or until chat.ts lands). */
export function memoryChat(host: ChatHost): ChatApi & { readonly log: ChatMessage[] } {
  const log: ChatMessage[] = []
  const subs = new Set<(m: ChatMessage) => void>()
  let nextId = 1
  return {
    log,
    addMessage(p) {
      const st = host.state()
      const m: ChatMessage = { id: nextId++, turn: st.turn, from: p.from, to: p.to, text: norm(p.text), atAction: st.actionCount ?? 0, kind: p.kind ?? 'chat' }
      log.push(m)
      for (const f of [...subs]) f(m)
      return m
    },
    proposeOffer(o) {
      let ok = false
      try {
        ok = host.applySide(o.from, o.action)
      } catch {
        ok = false
      }
      if (ok && o.text) this.addMessage({ from: o.from, to: o.to, text: o.text, kind: 'offer-note' })
      return ok ? { ok: true, executed: true } : { ok: false, executed: false, error: 'the engine refused the deal' }
    },
    messages: () => log,
    subscribe(fn) {
      subs.add(fn)
      return () => subs.delete(fn)
    },
  }
}

/** The core AgentTable's own chat as a ChatApi (messages go to `table.chat`, offers execute through the table's host). */
export function tableChat(table: AgentTable): ChatApi {
  const subs = new Set<(m: ChatMessage) => void>()
  return {
    addMessage(p) {
      const m = table.post(p.from, p.to, sanitizeLine(p.text), p.kind ?? 'chat')
      for (const f of [...subs]) f(m)
      return m
    },
    proposeOffer(o) {
      let ok = false
      try {
        ok = table.host.applySide(o.from, o.action)
      } catch {
        ok = false
      }
      if (ok && o.text) this.addMessage({ from: o.from, to: o.to, text: o.text, kind: 'offer-note' })
      return ok ? { ok: true, executed: true } : { ok: false, executed: false, error: 'the engine refused the deal' }
    },
    messages: () => table.chat,
    subscribe(fn) {
      subs.add(fn)
      return () => subs.delete(fn)
    },
  }
}
