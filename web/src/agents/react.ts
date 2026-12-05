// Wires the TABLE TALK layer (chat.ts log + ledger.ts promises) to the live session and to the agent table (orchestrate.ts). Nothing here decides for an agent:
// an agent is only ASKED (an 'addressed' window, the model chooses pass / speak / answer an offer / hand something over) and the budget is the app's safety budget.
//
//   const stop = bindChat({ table, agentSeats: [1, 2] })     // once per game, after createAgentTable (also starts the keeper)
//   await say(0, 2, 'consent to my nepotism, I give you £2 now')       // human chat: DM to an agent opens its window
//   await makeOffer({ from: 0, to: 2, ask: 'consent to my nepotism', pay: { ...emptyBundle(), cash: 2 }, later: 'I vote for your law' })
//   markPromise(id, 'kept')                                  // the author's own marking; auto checks run by themselves
//   stop()
//
// How the seam works (no edits to orchestrate.ts / runtime.ts):
//  * `table.post` is wrapped: EVERY line (human, agent, system) is sanitised, mirrored into the chat log, and may carry extras (an offer, a promise).
//  * `table.driver.decide / window / react` are wrapped: the promise:true flags the model set are remembered (the table posts the line a moment later), and BEFORE an
//    agent looks, it is shown the public promise ledger and the offers still standing for it (system lines in its TABLE TALK, posted only when they changed).
//  * An agent answers an offer with the STRUCTURED field `offer_replies` [{offer, verdict: accept|decline|counter, text?}] of its table_talk / decide tool (a real
//    model once wrote "ACCEPT #2 is not needed ..." as prose; words in a sentence never count). The wrapper below executes it when the call returns, unless the
//    window was aborted (timebox, undo). Accepting an ATOMIC SWAP makes the engine move both sides' legs together (planDeal, all-or-nothing); accepting a plain
//    ask is only words (and enters the ledger as the agent's promise). Binding things are only ever engine transfers.
import type { Action, GameState, PlayerId } from '../../../engine/src/types.js'
import { bundleIsEmpty, bundleText, planDeal, type Bundle, type Deal } from '../lib/trade.js'
import { commitActions, tradeUi } from '../lib/tradeUi.js'
import { moveFeed, saveGameNow, session, humanSeats, type Session } from '../session.js'
import { agentSeatIds, getAgentTable } from './driver_session.js'
import { currentNegotiation } from './windows.js'
import {
  addEntry, addOffer, agentSeats, canRead, chatLog, getOffer, isAgentSeat as isStoredAgent, nextPromiseId, patchEntry, patchOffer, resetChat, sanitizeChatText, setPromises,
  type ChatEntry, type Offer,
} from './chat.js'
import { inferTerms, ledgerLines, markPromise as markEntry, newPromise, observeMove, sweep, termsText, cleanTerms, type PromiseEntry, type PromiseStatus, type PromiseTerms } from './ledger.js'
import type { AgentTable } from './orchestrate.js'
import type { ChatMessage, OfferReply, TalkWindow, Utterance } from './types.js'
import { safeName } from './view_text.js'

// ───────────────────────────── small helpers ─────────────────────────────
const cur = (): GameState | null => session.get().state
/** an LLM seat: the session says so (kind 'agent'), or bindChat was told */
export const isAgent = (seat: PlayerId | null | undefined): boolean => seat !== null && seat !== undefined && (session.get().seatKinds[seat] === 'agent' || isStoredAgent(seat))
const nameOf = (s: GameState | null, seat: number): string => (s?.players[seat] ? safeName(s.players[seat]!.name, `Player ${seat}`) : `seat ${seat}`)
const isPlayer = (s: GameState | null, seat: unknown): seat is PlayerId => typeof seat === 'number' && !!s?.players[seat] && !s.players[seat]!.isCrown
const clip = (s: string, n: number): string => (s.length <= n ? s : s.slice(0, Math.max(0, n - 1)).trimEnd() + '…')
const humanize = (kind: string): string => kind.replace(/_/g, ' ')

/** Who is speaking on this device: the viewer, or the only human. Null when nobody at the device is a player. */
export function speakerSeat(sess: Session): PlayerId | null {
  if (sess.viewer !== null && sess.viewer !== undefined && sess.state?.players[sess.viewer] && !sess.state.players[sess.viewer]!.isCrown) return sess.viewer
  const humans = humanSeats(sess)
  return humans.length === 1 ? humans[0]! : null
}

// ───────────────────────────── answers ─────────────────────────────
export type OfferVerdict = 'accept' | 'decline' | 'counter'

// ───────────────────────────── module state ─────────────────────────────
interface Extras {
  from: PlayerId | 'system'
  to: 'all' | PlayerId
  text: string
  promise?: boolean | PromiseTerms
  offer?: number
  kind?: ChatEntry['kind']
  agentOnly?: boolean
}
interface Bound {
  table: AgentTable | null
  origPost: AgentTable['post'] | null
  origDecide: AgentTable['driver']['decide'] | null
  origWindow: AgentTable['driver']['window'] | null
  origReact: AgentTable['driver']['react'] | null
  extras: Extras[]
  last: ChatEntry | null
  /** what each agent was last told about the ledger / standing offers (post only on change) */
  told: Map<number, string>
  pending: Set<Promise<unknown>>
  /** bound by an explicit bindChat({table}) call: ensureBound leaves it alone */
  manual: boolean
}
const bound: Bound = { manual: false, table: null, origPost: null, origDecide: null, origWindow: null, origReact: null, extras: [], last: null, told: new Map(), pending: new Set() }

const track = <T>(p: Promise<T>): void => {
  bound.pending.add(p)
  void p.finally(() => bound.pending.delete(p)).catch(() => undefined)
}
/** Wait for the windows this layer opened (and the table's own). For tests and for "undo / leave". */
export async function chatIdle(): Promise<void> {
  for (let i = 0; i < 6; i++) {
    while (bound.pending.size) await Promise.allSettled([...bound.pending])
    if (bound.table) await bound.table.idle()
    await currentNegotiation()?.idle() // the windows a person's line opened (windows.ts)
    if (!bound.pending.size) break
  }
}

// ───────────────────────────── ledger plumbing ─────────────────────────────
const promises = (): PromiseEntry[] => chatLog.get().promises

function noticeLocal(text: string, opts: { to?: 'all' | PlayerId; parties?: PlayerId[]; promise?: number; offer?: number; xfer?: ChatEntry['xfer'] } = {}): ChatEntry {
  const s = cur()
  return addEntry({ turn: s?.turn ?? 0, atAction: s?.actionCount ?? 0, from: 'system', to: opts.to ?? 'all', text, kind: 'notice', ...(opts.parties ? { parties: opts.parties } : {}), ...(opts.promise !== undefined ? { promise: opts.promise } : {}), ...(opts.offer !== undefined ? { offer: opts.offer } : {}), ...(opts.xfer ? { xfer: opts.xfer } : {}) })
}

/** Append a promise; if the game is already over (or its deadline passed) it is settled at once. */
function addPromise(p: PromiseEntry): void {
  const st = cur()
  const all = [...promises(), p]
  const r = st ? sweep(all, st) : { entries: all, changed: [] as PromiseEntry[] }
  setPromises(r.entries)
  for (const c of r.changed) reportOutcome(c)
}

function createPromise(entry: { turn: number; atAction: number; from: PlayerId; to: 'all' | PlayerId; text: string }, how: boolean | PromiseTerms): PromiseEntry {
  const terms = typeof how === 'object' ? cleanTerms(how, entry.turn) : null
  const p = newPromise(nextPromiseId(), entry.turn, entry.atAction, entry.from, entry.to, entry.text, terms ?? undefined)
  addPromise(p)
  return promises().find((x) => x.id === p.id) ?? p
}

function reportOutcome(p: PromiseEntry): void {
  const s = cur()
  const who = nameOf(s, p.from)
  const to = p.to === 'all' ? 'the table' : nameOf(s, p.to)
  const verb = p.status === 'kept' ? 'KEPT' : p.status === 'broken' ? 'BROKE' : p.status === 'withdrawn' ? 'WITHDREW' : 'let lapse'
  const text = `${who} ${verb} a promise to ${to}: ${clip(p.text, 120)}${p.note ? ` (${p.note})` : ''}`
  noticeLocal(text, { to: 'all', promise: p.id, ...(p.private ? { parties: p.to === 'all' ? [p.from] : [p.from, p.to] } : {}) })
  // the grievance / favour is kept in the agents' relations ledgers by the system (grudge.ts), whether or not the model would remember it
  if (s) try { bound.table?.driver.relations.promise(p, s) } catch { /* the ledger is best effort */ }
  // the promisee (an agent) is asked whether to react to a betrayal; whether to say anything is its own call
  if (p.status === 'broken' && bound.table && typeof p.to === 'number' && isAgent(p.to) && p.from !== p.to) {
    openAddressed(p.to, p.from, `promise:${p.id}`, `${nameOf(s, p.from)} promised you: '${clip(p.text, 140)}' and did not keep it (${p.note ?? 'the check failed'}). You may answer it, punish it, or let it pass.`)
  }
  if (bound.table && typeof p.to === 'number' && isAgent(p.to) && (p.status === 'kept' || p.status === 'broken')) {
    try {
      bound.table.driver.record(p.to, `${nameOf(s, p.from)} ${p.status === 'kept' ? 'KEPT' : 'BROKE'} their promise to you: ${clip(p.text, 100)}${p.note ? ` (${p.note})` : ''}`, p.status === 'broken' ? 'betrayal' : 'note')
    } catch {
      /* memory is best effort */
    }
  }
}

const XFER_TEXT = (s: GameState, a: Action): string => {
  switch (a.type) {
    case 'xfer_enterprise': return s.enterprises[String(a.id)] ? `the ${s.enterprises[String(a.id)]!.kind === 'prestige' ? String(a.id) : s.enterprises[String(a.id)]!.kind}` : 'an enterprise'
    case 'xfer_share': return 'a Company share'
    case 'xfer_firm_share': return `a share in ${nameOf(s, Number(a.firm))}'s firm`
    case 'xfer_promise': return 'a promise card'
    case 'xfer_blackmail': return 'a face-down blackmail card'
    default: return 'something'
  }
}

let lastSeq = -1
/** One applied action: show the transfer, judge the promises, expire the offers. Idempotent per move-feed event. */
export function observe(ev: { action: Action; before: GameState; after: GameState }): void {
  const a = ev.action
  if (typeof a.type === 'string' && a.type.startsWith('xfer_') && typeof a.from === 'number' && typeof a.to === 'number') {
    const s = ev.after
    if (a.type === 'xfer_cash') {
      const n = Math.max(0, Number(a.amount) || 0)
      const entries = chatLog.get().entries
      const last = entries[entries.length - 1]
      if (last && last.kind === 'notice' && last.xfer && last.xfer.from === a.from && last.xfer.to === a.to && last.xfer.cash !== undefined && last.atAction >= (ev.after.actionCount ?? 0) - 1) {
        const total = last.xfer.cash + n
        patchEntry(last.id, { text: sanitizeChatText(`${nameOf(s, a.from)} gave £${total} to ${nameOf(s, a.to)}`), xfer: { ...last.xfer, cash: total }, atAction: ev.after.actionCount ?? 0 })
      } else noticeLocal(`${nameOf(s, a.from)} gave £${n} to ${nameOf(s, a.to)}`, { xfer: { from: a.from, to: a.to, cash: n } })
    } else noticeLocal(`${nameOf(s, a.from)} handed ${XFER_TEXT(s, a)} to ${nameOf(s, a.to)}`, { xfer: { from: a.from, to: a.to } })
  }
  if (promises().length) {
    const r1 = observeMove(promises(), ev)
    const r2 = sweep(r1.entries, ev.after)
    if (r2.entries !== promises()) setPromises(r2.entries)
    for (const p of [...r1.changed, ...r2.changed]) reportOutcome(p)
  }
  // offers die with their turn
  for (const o of chatLog.get().offers) if (o.status === 'open' && ev.after.turn > o.turn) patchOffer(o.id, { status: 'expired', resolvedTurn: ev.after.turn })
}

// ───────────────────────────── standing things an agent is shown before it looks ─────────────────────────────
function chunk(lines: string[], max = 360): string[] {
  const out: string[] = []
  let curr = ''
  for (const l of lines) {
    const line = clip(l, max)
    if (curr && curr.length + line.length + 1 > max) { out.push(curr); curr = line } else curr = curr ? `${curr} ${line}` : line
  }
  if (curr) out.push(curr)
  return out
}
/** A system line for one agent only (agent-only: the Chat tab does not show it). Returns the table message; `sink` (the chat array a call was handed) gets it too. */
function toAgent(seat: PlayerId, text: string, sink?: ChatMessage[]): void {
  const t = bound.table
  if (!t || !bound.origPost) return
  // the wrapper is bypassed on purpose (origPost): these lines are for the model only and are not mirrored into the Chat tab
  const m = bound.origPost.call(t, 'system', seat, sanitizeChatText(text, 390), 'chat')
  // windows.ts hands the runtime a SNAPSHOT of the chat taken before the call: put the line into that array as well, or the agent would only read it next time
  if (sink && sink !== t.chat) sink.push(m)
}

/** Open an 'addressed' window for an agent about something the table itself knows (a broken promise). Goes through windows.ts when it is running, else the table. */
function openAddressed(seat: PlayerId, from: PlayerId, id: string, text: string): void {
  const st = cur()
  if (!st || !bound.table) return
  const neg = currentNegotiation() as unknown as { run?: (w: unknown[], s: GameState) => Promise<unknown> } | null
  if (neg && typeof neg.run === 'function') {
    track(Promise.resolve(neg.run([{ kind: 'addressed', id, seat, from: 'system', text, private: true }], st)).catch(() => null))
    return
  }
  const win: TalkWindow = { kind: 'addressed', id, from, reason: text }
  track(bound.table.openWindows(new Map([[seat, win]])).catch(() => []))
}

function openOffersFor(seat: PlayerId): Offer[] {
  return chatLog.get().offers.filter((o) => o.to === seat && o.status === 'open')
}
/** Offers an agent passed on earlier whose decision is the one in front of it NOW: shown once more (and still answerable) at that moment. */
function passedOffersAimedAt(seat: PlayerId, kind: string): Offer[] {
  return chatLog.get().offers.filter((o) => o.to === seat && o.status === 'passed' && o.at?.kind === kind)
}
/** Before an agent decides or is polled: tell it, once per change, the public ledger and the offers still standing for it. */
function briefAgent(seat: PlayerId, state: GameState, sink?: ChatMessage[], deciding = false): void {
  if (!bound.table) return
  const kind = state.pending?.kind ?? ''
  // 1. the public promise record: said again only when it changed for this seat
  const led = ledgerLines(promises(), state, seat, 8)
  const ledKey = led.join('\n')
  const ledNew = !!ledKey && bound.told.get(1000 + seat) !== ledKey
  // 2. the offers still standing for it: a window repeats nothing it already said; a DECISION of its own gets them again (once per decision), the moment they matter
  const offerLines: string[] = []
  for (const o of deciding ? [...openOffersFor(seat), ...passedOffersAimedAt(seat, kind)] : openOffersFor(seat)) {
    if (!deciding && bound.told.get(2000 + o.id) === 'notified') continue // its notice is in the table talk already
    offerLines.push(`STANDING OFFER #${o.id} from ${nameOf(state, o.from)} (T${o.turn}): ${o.swap ? `a SWAP (${clip(o.swapText ?? '', 160)}) that happens only if you answer accept` : `asks '${clip(o.ask, 120)}'${o.paid.length ? `; already handed to you for good: ${o.paid.join(', ')}` : ''}${o.later ? `; promised later (talk only): '${clip(o.later, 80)}'` : ''}`}${o.at && o.at.kind === kind ? ' - THE DECISION IT WAS ABOUT IS THE ONE IN FRONT OF YOU NOW.' : ''}`)
  }
  const offerKey = offerLines.join('\n') + '|' + (deciding ? `decide:${state.pending?.id ?? 0}` : kind)
  const slot = deciding ? -1 - seat : seat
  const offerNew = offerLines.length > 0 && bound.told.get(slot) !== offerKey
  if (!ledNew && !offerNew) return
  const lines: string[] = []
  if (ledNew) {
    lines.push('PROMISE LEDGER (public record; words bind nobody, you may lie unless a card binds you, but others remember):', ...led)
    bound.told.set(1000 + seat, ledKey)
  }
  if (offerNew) {
    lines.push(...offerLines, 'Answer a standing offer with the offer_replies field (offer n, verdict accept / decline / counter); leaving it out is also an answer.')
    bound.told.set(slot, offerKey)
  }
  for (const c of chunk(lines)) toAgent(seat, c, sink)
}

// ───────────────────────────── the post wrapper (mirror + extras + tags) ─────────────────────────────
function takeExtras(from: PlayerId | 'system', to: 'all' | PlayerId, text: string): Extras | null {
  const i = bound.extras.findIndex((x) => x.from === from && x.to === to && x.text === text)
  return i < 0 ? null : bound.extras.splice(i, 1)[0]!
}

/** The answer to an offer is a grievance or a favour for the agents' relations ledgers (grudge.ts); never throws. */
function noteOffer(o: Offer, verdict: OfferVerdict | 'pass', s: GameState): void {
  try {
    bound.table?.driver.relations.offer(o, verdict, s)
  } catch {
    /* the ledger is best effort */
  }
}

/**
 * An agent looked at an offer made to it and gave no answer: the sender is told at once ("X passed on your offer #n") and the offer's status becomes 'passed'
 * (it is not nagged again). Only when the agent really read it in this call: its seen-chat pointer moved over the offer's line, or the decision the offer was
 * aimed at is the one it just made.
 */
function passOnOffers(seat: PlayerId, seenBefore: number, answered: OfferReply[] | undefined, skipped: string | undefined, atKind?: string): void {
  if (!bound.table || skipped) return
  const seenAfter = bound.table.driver.memory(seat).lastSeenChatId
  const s = cur()
  if (!s) return
  for (const o of openOffersFor(seat)) {
    if (answered?.some((r) => r.offer === o.id)) continue
    const msg = chatLog.get().entries.find((e) => e.offer === o.id && e.kind === 'offer')?.msg
    const readNow = msg !== undefined && seenBefore < msg && msg <= seenAfter
    const aimed = !!atKind && o.at?.kind === atKind
    if (!readNow && !aimed) continue
    patchOffer(o.id, { status: 'passed', resolvedTurn: s.turn, reply: '' })
    noticeLocal(`${nameOf(s, seat)} passed on your offer #${o.id}`, { to: o.from, offer: o.id })
    noteOffer(o, 'pass', s)
  }
}

/** Say the agent's words to the offer's sender (linked to the offer). */
function speakForOffer(agent: PlayerId, o: Offer, words: string): void {
  const clean = sanitizeChatText(words)
  if (!clean || !bound.table) return
  bound.extras.push({ from: agent, to: o.from, text: clean, offer: o.id })
  bound.table.post(agent, o.from, clean, 'chat')
}

/**
 * An agent's structured answer to an offer made to it. Only the addressee can answer, only while the offer is open. Returns true when it was applied.
 * accept + swap: the engine carries out both legs together or none; accept + ask: the agent's word (a ledger promise); decline / counter: nothing moves.
 */
export function resolveOffer(agent: PlayerId, rp: OfferReply): boolean {
  const o = getOffer(rp.offer)
  const s = cur()
  if (!o || (o.status !== 'open' && o.status !== 'passed') || o.to !== agent || !s) return false // 'passed': it passed on it earlier and answers at its own decision
  const turn = s.turn
  const words = sanitizeChatText(rp.text ?? '')
  const who = nameOf(s, agent)
  if (rp.verdict === 'decline' || rp.verdict === 'counter') {
    patchOffer(o.id, { status: rp.verdict === 'decline' ? 'declined' : 'countered', resolvedTurn: turn, reply: words })
    // the sender reads it at once: "X declined your offer #n" / "X countered your offer #n" (words, when there are any, follow as a line of talk)
    noticeLocal(`${who} ${rp.verdict === 'decline' ? 'declined' : 'countered'} your offer #${o.id}${words ? '' : ' (no words with it)'}`, { to: o.from, offer: o.id })
    noteOffer(o, rp.verdict, s)
    speakForOffer(agent, o, words)
    return true
  }
  if (o.swap) {
    const plan = planDeal(s, o.swap)
    const r = plan.ok ? commitActions(plan.actions, `Swap ${o.id}: ${o.swapText ?? ''}`) : { ok: false as const, error: plan.error }
    tradeUi.set({ last: null })
    if (!r.ok) {
      patchOffer(o.id, { status: 'failed', resolvedTurn: turn, reply: r.error })
      noticeLocal(`Offer ${o.id} could not be carried out: ${r.error}`, { offer: o.id, parties: [o.from, o.to] })
      bound.table?.driver.record(agent, `you accepted swap offer ${o.id} but the engine could not carry it out: ${r.error}`)
      speakForOffer(agent, o, words)
      return true
    }
    patchOffer(o.id, { status: 'accepted', resolvedTurn: turn, reply: words })
    noticeLocal(`Swap ${o.id} done (the engine moved both sides): ${o.swapText ?? ''}`, { offer: o.id, parties: [o.from, o.to] })
    noteOffer(o, 'accept', cur() ?? s)
    bound.table?.driver.record(agent, `DEAL: swap ${o.id} with ${nameOf(s, o.from)} executed (${clip(o.swapText ?? '', 120)})`, 'deal')
    speakForOffer(agent, o, words)
    return true
  }
  // a plain ask: words only; the agent has now promised it
  const p = newPromise(nextPromiseId(), turn, s.actionCount ?? 0, agent, o.from, `agreed to: ${o.ask}`, askTermsOf(o, turn))
  addPromise(p)
  patchOffer(o.id, { status: 'accepted', resolvedTurn: turn, reply: words, promise: p.id })
  noticeLocal(`${who} accepted offer ${o.id} (a word, not a transfer)`, { offer: o.id, parties: [o.from, o.to] })
  noteOffer(o, 'accept', s)
  bound.table?.driver.record(agent, `you ACCEPTED offer ${o.id} from ${nameOf(s, o.from)}: ${clip(o.ask, 100)} (words only; keeping it is your choice)`, 'promise')
  speakForOffer(agent, o, words)
  return true
}

/** The replies a call returned, applied unless the call was aborted (a late or cancelled answer is dropped, like its words). */
export function applyReplies(seat: PlayerId, replies: OfferReply[] | undefined, signal: AbortSignal | undefined): void {
  if (!replies?.length || signal?.aborted) return
  for (const rp of replies) {
    try {
      resolveOffer(seat, rp)
    } catch {
      /* an answer that cannot be applied is dropped; the offer stays open */
    }
  }
}

/** Terms of the promise an agent makes by accepting an ask: what the ask says, aimed at the decision it names. */
function askTermsOf(o: Offer, turn: number): PromiseTerms {
  const t = inferTerms(o.ask, turn, o.from)
  if (t.kind !== 'word') return t
  if (o.at?.kind === 'hiring_consent' || o.at?.kind === 'ops_chairman_consent') return { kind: 'consent', consent: !/\b(refuse|withhold|block|veto|deny)\b/i.test(o.ask), byTurn: turn }
  return t
}

function ingest(m: ChatMessage, x: Extras | null): ChatEntry {
  const s = cur()
  const e = addEntry({
    turn: m.turn, atAction: m.atAction, from: m.from, to: m.to, text: m.text, kind: x?.kind ?? (m.from === 'system' ? 'notice' : 'chat'), msg: m.id,
    ...(x?.offer !== undefined ? { offer: x.offer } : {}), ...(x?.agentOnly || (m.from === 'system' && !x) ? { agentOnly: true } : {}),
  })
  if (x?.promise && typeof m.from === 'number' && s) {
    const p = createPromise({ turn: m.turn, atAction: m.atAction, from: m.from, to: m.to, text: m.text }, x.promise)
    patchEntry(e.id, { promise: p.id })
    return { ...e, promise: p.id }
  }
  return e
}

function wrapTable(table: AgentTable): void {
  const origPost = table.post
  bound.origPost = origPost
  table.post = function (this: AgentTable, from: PlayerId | 'system', to: 'all' | PlayerId, text: string, kind: 'chat' | 'offer-note' = 'chat'): ChatMessage {
    const clean = sanitizeChatText(text)
    // the agent table drops nothing: an empty line is never posted
    if (!clean && typeof from === 'number') return { id: -1, turn: cur()?.turn ?? 0, from, to, text: '', atAction: cur()?.actionCount ?? 0, kind }
    const x = takeExtras(from, to, clean)
    const m = origPost.call(this, from, to, clean, kind)
    bound.last = ingest(m, x)
    return m
  }

  const drv = table.driver
  bound.origDecide = drv.decide
  bound.origWindow = drv.window
  bound.origReact = drv.react
  const remember = (seat: PlayerId, say: Utterance[] | undefined): void => {
    for (const u of say ?? []) if (u.promise) bound.extras.push({ from: seat, to: u.to, text: sanitizeChatText(u.text), promise: true })
    if (bound.extras.length > 80) bound.extras.splice(0, bound.extras.length - 80)
  }
  const seenOf = (seat: PlayerId): number => {
    try {
      return drv.memory(seat).lastSeenChatId
    } catch {
      return 0
    }
  }
  drv.decide = async (state, seat, options, side, helpers) => {
    briefAgent(seat, state, helpers.chat, true)
    const seen = seenOf(seat)
    const res = await bound.origDecide!.call(drv, state, seat, options, side, helpers)
    remember(seat, res.say)
    applyReplies(seat, res.offerReplies, helpers.signal)
    if (!helpers.signal?.aborted && !res.fallback && !res.forced) passOnOffers(seat, seen, res.offerReplies, undefined, state.pending?.kind)
    return res
  }
  drv.window = async (state, seat, win, helpers) => {
    briefAgent(seat, state, helpers.chat)
    const seen = seenOf(seat)
    const res = await bound.origWindow!.call(drv, state, seat, win, helpers)
    remember(seat, res.say)
    applyReplies(seat, res.offerReplies, helpers.signal)
    if (!helpers.signal?.aborted) passOnOffers(seat, seen, res.offerReplies, res.skipped)
    return res
  }
  drv.react = async (state, seat, incoming, helpers) => {
    briefAgent(seat, state, helpers.chat)
    const seen = seenOf(seat)
    const res = await bound.origReact!.call(drv, state, seat, incoming, helpers)
    remember(seat, res.say)
    applyReplies(seat, res.offerReplies, helpers.signal)
    if (!helpers.signal?.aborted) passOnOffers(seat, seen, res.offerReplies, res.skipped)
    return res
  }
}

// ───────────────────────────── the keeper (moves -> notices, ledger) ─────────────────────────────
let keeperUsers = 0
let keeperStop: (() => void) | null = null
/** Watch the game's moves: transfer notices, promise auto-checks, offer expiry. Reference counted; the Dock's <ChatKeeper/> and bindChat both start it. Returns the stop function. */
export function startChatKeeper(): () => void {
  keeperUsers++
  if (!keeperStop) {
    lastSeq = moveFeed.get().seq
    const unsubSession = session.subscribe(ensureBound)
    ensureBound()
    // the talk changes between two moves: the autosave (written on every move) must follow, or a reload would lose the last words
    let saveTimer: ReturnType<typeof setTimeout> | null = null
    const unsubChat = chatLog.subscribe(() => {
      if (saveTimer) return
      saveTimer = setTimeout(() => {
        saveTimer = null
        try {
          saveGameNow()
        } catch {
          /* storage trouble never stops the talk */
        }
      }, 400)
    })
    const unsubFeed = moveFeed.subscribe(() => {
      const f = moveFeed.get()
      for (const e of f.events) {
        if (e.id <= lastSeq) continue
        try {
          observe({ action: e.action, before: e.before, after: e.after })
        } catch {
          /* the chat layer never breaks the game */
        }
      }
      lastSeq = f.seq
    })
    keeperStop = () => {
      unsubChat()
      if (saveTimer) clearTimeout(saveTimer)
      unsubSession()
      unsubFeed()
    }
  }
  let done = false
  return () => {
    if (done) return
    done = true
    keeperUsers = Math.max(0, keeperUsers - 1)
    if (!keeperUsers && keeperStop) {
      keeperStop()
      keeperStop = null
    }
  }
}

// ───────────────────────────── binding ─────────────────────────────
export interface BindOptions {
  /** the agent table of this game (null / omitted: chat among humans only) */
  table?: AgentTable | null
  /** the LLM seats (default: the table's agent seats) */
  agentSeats?: readonly PlayerId[]
  /** start with an empty log (a new game); false keeps a log loaded from a save */
  fresh?: boolean
}
/**
 * Bind the chat layer to a game. Idempotent per table. Returns the unbind function (call it on undo / new game / leave; it restores the table's own methods).
 * With a loaded save the log is kept and the agents are re-shown what they have not seen: their chat array is seeded from the visible log when it is empty.
 */
export function bindChat(o: BindOptions = {}): () => void {
  if (o.fresh) resetChat()
  attachTable(o.table ?? null, o.agentSeats)
  bound.manual = !!o.table
  const stopKeeper = startChatKeeper()
  return () => {
    stopKeeper()
    unbindTable()
    bound.manual = false
    agentSeats.set({ seats: [] })
  }
}
function attachTable(table: AgentTable | null, seats?: readonly PlayerId[]): void {
  unbindTable()
  agentSeats.set({ seats: [...(seats ?? table?.agentSeats ?? [])] })
  bound.told = new Map()
  bound.extras = []
  bound.last = null
  if (!table) return
  bound.table = table
  wrapTable(table)
  // a resumed game: the agents' own chat array may be empty while the saved log is not
  if (!table.chat.length) {
    let top = 0
    for (const e of chatLog.get().entries) {
      if (e.msg === undefined || e.agentOnly) continue
      table.chat.push({ id: e.msg, turn: e.turn, from: e.from, to: e.to, text: e.text, atAction: e.atAction, kind: 'chat' })
      top = Math.max(top, e.msg)
    }
    // the table numbers its next line from a private counter: move it past the seeded ones
    const priv = table as unknown as { nextId: number }
    if (top >= priv.nextId) priv.nextId = top + 1
  }
}
/**
 * Follow the live agent table of the session (driver_session.ts rebuilds it whenever a game starts or loads): wrap a new one, let go of a disposed one.
 * Cheap (one comparison); called by every public function here and by the keeper on each session change, so the UI needs no explicit bindChat call.
 */
export function ensureBound(): void {
  if (bound.manual) return
  let t: AgentTable | null = null
  try {
    t = getAgentTable()
  } catch {
    t = null
  }
  if (t === bound.table) return
  attachTable(t, t ? agentSeatIds() : [])
}
function unbindTable(): void {
  const t = bound.table
  if (t) {
    if (bound.origPost) t.post = bound.origPost
    if (bound.origDecide) t.driver.decide = bound.origDecide
    if (bound.origWindow) t.driver.window = bound.origWindow
    if (bound.origReact) t.driver.react = bound.origReact
  }
  bound.table = null
  bound.origPost = bound.origDecide = bound.origWindow = bound.origReact = null
  bound.pending.clear()
}

// ───────────────────────────── saying things ─────────────────────────────
export interface SayOptions {
  /** this line promises something: true = infer machine-checkable terms from the words, or structured terms */
  promise?: boolean | PromiseTerms
}
/**
 * A human speaks. `to` = 'all' or a seat (a DM). The line is sanitised, logged, and, when it is aimed at an agent (a DM, or a public line naming it), that agent's
 * window opens (it may pass). Returns the stored entry, or null when the words were empty.
 */
export async function say(from: PlayerId, to: 'all' | PlayerId, text: string, o: SayOptions = {}): Promise<ChatEntry | null> {
  ensureBound()
  const s = cur()
  const clean = sanitizeChatText(text)
  if (!clean || !isPlayer(s, from) || (to !== 'all' && (!isPlayer(s, to) || to === from))) return null
  if (o.promise) bound.extras.push({ from, to, text: clean, promise: o.promise })
  if (bound.table) {
    bound.last = null
    await bound.table.said(from, to, clean)
    return bound.last
  }
  const e = addEntry({ turn: s!.turn, atAction: s!.actionCount ?? 0, from, to, text: clean, kind: 'chat' })
  takeExtras(from, to, clean)
  if (o.promise) {
    const p = createPromise({ turn: s!.turn, atAction: s!.actionCount ?? 0, from, to, text: clean }, o.promise)
    patchEntry(e.id, { promise: p.id })
    return { ...e, promise: p.id }
  }
  return e
}

/** The author's own marking of a promise (kept / broken / withdrawn). Only the author, only while open. */
export function markPromise(id: number, status: PromiseStatus, by: PlayerId): boolean {
  const s = cur()
  const r = markEntry(promises(), id, status, by, s?.turn ?? 0)
  if (!r.changed) return false
  setPromises(r.entries)
  reportOutcome(r.changed)
  return true
}

// ───────────────────────────── offers ─────────────────────────────
export interface OfferArgs {
  from: PlayerId
  to: PlayerId
  /** what is asked in return, in words ("consent to my nepotism") */
  ask?: string
  /** the sender's whole sentence; default: composed from the parts */
  text?: string
  /** immediate legs handed over NOW (binding, executed by the engine before the message is sent; all or nothing) */
  pay?: Bundle
  /** legs promised for later (words only) */
  later?: string
  /** the sender promises the `later` leg: a ledger entry (true = infer checkable terms from `later`) */
  promise?: boolean | PromiseTerms
  /** the decision the ask is aimed at */
  at?: { kind: string; decider: PlayerId | null }
  /** an atomic swap that executes only if `to` accepts (instead of `pay`) */
  swap?: Deal
  /** said at the table instead of a DM */
  publicly?: boolean
}
export type OfferResult = { ok: true; offer: Offer; entry: ChatEntry | null } | { ok: false; error: string }

function offerSentence(s: GameState, o: OfferArgs, paid: string, swapText: string): string {
  if (o.text && sanitizeChatText(o.text)) return sanitizeChatText(o.text)
  const parts: string[] = []
  if (o.swap) parts.push(`Swap proposed: ${swapText}`)
  if (o.ask?.trim()) parts.push(`I ask: ${o.ask.trim()}`)
  if (paid) parts.push(`Handed over now: ${paid}`)
  if (o.later?.trim()) parts.push(`Later: ${o.later.trim()}`)
  return parts.join('. ') + '.'
}

function agentNotice(s: GameState, o: Offer): string[] {
  const from = nameOf(s, o.from)
  const how = `Answer with the offer_replies field of your tool: offer ${o.id}, verdict accept, decline or counter (your words go in its text field). Leaving it out is also an answer.`
  if (o.swap) {
    const sw = o.swap
    const gives = bundleText(s, sw.give, sw.from, o.to)
    const gets = bundleText(s, sw.get, sw.to, o.to)
    return chunk([
      `OFFER #${o.id} from ${from} (T${o.turn}): a SWAP that happens only if you answer accept.`,
      `${from} would give: ${gives}. You would give: ${gets}.`,
      'If you accept, the engine moves both sides together, final. Nothing moves otherwise.',
      how,
    ])
  }
  return chunk([
    `OFFER #${o.id} from ${from} (T${o.turn}). They ask: '${o.ask}'.${o.at ? ` Aimed at the decision ${humanize(o.at.kind)}${o.at.decider !== null ? ` of ${o.at.decider === o.to ? 'yours' : nameOf(s, o.at.decider)}` : ''}.` : ''}`,
    o.paid.length ? `Already handed to you, binding and final: ${o.paid.join(', ')}.` : 'Nothing was handed over with it.',
    o.later ? `Promised for later, talk only (they may lie): '${o.later}'.` : '',
    `Accepting an ask only means your word: you decide later, with your persona, whether to keep it. ${how}`,
  ].filter(Boolean))
}

/**
 * Make an offer: immediate legs are handed over first (binding, all or nothing, through the engine's own transfers), then ONE message carries the wording, the offer
 * record and (for an agent addressee) the notice with the reply protocol, and the agent's window opens. A swap is NOT executed: it waits for the answer.
 */
export async function makeOffer(a: OfferArgs): Promise<OfferResult> {
  ensureBound()
  const s0 = cur()
  if (!s0) return { ok: false, error: 'No game in progress.' }
  if (!isPlayer(s0, a.from) || !isPlayer(s0, a.to) || a.from === a.to) return { ok: false, error: 'Choose another family to make the offer to (the Crown never negotiates).' }
  if (s0.phase === 'final' || s0.phase === 'over') return { ok: false, error: 'The game is over: no more negotiating.' }
  const ask = sanitizeChatText(a.ask ?? '', 200)
  const later = sanitizeChatText(a.later ?? '', 200)
  const hasPay = !!a.pay && !bundleIsEmpty(a.pay)
  if (!ask && !a.swap && !hasPay) return { ok: false, error: 'Say what you ask for, or what you offer.' }
  if (a.swap && hasPay) return { ok: false, error: 'A swap and a gift are separate offers.' }
  if (a.swap && (a.swap.from !== a.from || a.swap.to !== a.to)) return { ok: false, error: 'The swap must be between you and the family you are offering to.' }
  let paid = ''
  if (a.swap) {
    const plan = planDeal(s0, a.swap)
    if (!plan.ok) return { ok: false, error: plan.error }
  }
  if (hasPay) {
    const plan = planDeal(s0, { from: a.from, to: a.to, give: a.pay!, get: { cash: 0, enterprises: [], shares: 0, promises: [], blackmail: [], firmShares: [] } })
    if (!plan.ok) return { ok: false, error: plan.error }
    paid = bundleText(s0, a.pay!, a.from, a.from, true)
    const r = commitActions(plan.actions, `Offer to ${nameOf(s0, a.to)}: handed over ${paid}`)
    tradeUi.set({ last: null })
    if (!r.ok) return { ok: false, error: r.error }
  }
  const s = cur() ?? s0
  const swapText = a.swap ? `${nameOf(s, a.from)} gives ${bundleText(s, a.swap.give, a.swap.from, a.from, true)}; ${nameOf(s, a.to)} gives ${bundleText(s, a.swap.get, a.swap.to, a.from, true)}` : undefined
  const offer = addOffer({
    turn: s.turn, atAction: s.actionCount ?? 0, from: a.from, to: a.to, ask, text: '', paid: paid ? [paid] : [], later,
    ...(a.at ? { at: a.at } : {}), ...(a.swap ? { swap: a.swap, swapText } : {}), status: 'open',
  })
  const sentence = offerSentence(s, { ...a, ask, later }, paid, swapText ?? '')
  patchOffer(offer.id, { text: sentence })
  const to: 'all' | PlayerId = a.publicly ? 'all' : a.to
  const x: Extras = { from: a.from, to, text: sentence, offer: offer.id, kind: 'offer' }
  const later_ = later && a.promise ? { text: later, how: a.promise } : null
  bound.extras.push(x)
  bound.last = null
  let entry: ChatEntry | null
  if (bound.table && isAgent(a.to)) {
    // the notice (terms + how to answer) goes first so it is in the agent's TABLE TALK when its window opens; the sentence then goes through the table's own
    // speech path (`said`: windows.ts opens an addressed window for the agent, the human is never blocked)
    const fresh = getOffer(offer.id)!
    for (const c of agentNotice(s, fresh)) toAgent(a.to, c)
    bound.told.set(2000 + offer.id, 'notified')
    await bound.table.said(a.from, to, sentence)
    entry = bound.last
  } else {
    if (bound.table) {
      bound.table.post(a.from, to, sentence, 'chat')
      entry = bound.last
    } else {
      takeExtras(a.from, to, sentence)
      entry = addEntry({ turn: s.turn, atAction: s.actionCount ?? 0, from: a.from, to, text: sentence, kind: 'offer', offer: offer.id })
    }
  }
  if (later_) {
    const p = createPromise({ turn: s.turn, atAction: s.actionCount ?? 0, from: a.from, to: a.to, text: later_.text }, later_.how)
    patchOffer(offer.id, { promise: p.id })
  }
  return { ok: true, offer: getOffer(offer.id)!, entry }
}

/** The sender takes an open offer back. */
export function withdrawOffer(id: number, by: PlayerId): boolean {
  const o = getOffer(id)
  if (!o || o.status !== 'open' || o.from !== by) return false
  patchOffer(id, { status: 'withdrawn', resolvedTurn: cur()?.turn ?? 0 })
  return true
}

/** A human answers an offer addressed to them (hot seat): accept executes a swap's legs together. */
export function answerOffer(id: number, verdict: OfferVerdict, by: PlayerId, words = ''): { ok: boolean; error?: string } {
  const o = getOffer(id)
  const s = cur()
  if (!o || !s || o.status !== 'open' || o.to !== by) return { ok: false, error: 'That offer is not open to you.' }
  const text = sanitizeChatText(words)
  if (verdict === 'accept' && o.swap) {
    const plan = planDeal(s, o.swap)
    if (!plan.ok) { patchOffer(id, { status: 'failed', reply: plan.error }); return { ok: false, error: plan.error } }
    const r = commitActions(plan.actions, `Swap ${o.id}: ${o.swapText ?? ''}`)
    tradeUi.set({ last: null })
    if (!r.ok) { patchOffer(id, { status: 'failed', reply: r.error }); return { ok: false, error: r.error } }
    noticeLocal(`Swap ${o.id} done: ${o.swapText ?? ''}`, { offer: id, parties: [o.from, o.to] })
  } else if (verdict === 'accept') {
    const p = newPromise(nextPromiseId(), s.turn, s.actionCount ?? 0, by, o.from, `agreed to: ${o.ask}`, askTermsOf(o, s.turn))
    addPromise(p)
  }
  patchOffer(id, { status: verdict === 'accept' ? 'accepted' : verdict === 'decline' ? 'declined' : 'countered', resolvedTurn: s.turn, reply: text })
  noteOffer(o, verdict, s)
  return { ok: true }
}

/** Entries (Chat tab) readable by the current viewer; helper for the panel and the badge. */
export function readableEntries(sess: Session): ChatEntry[] {
  const all = sess.revealAll || humanSeats(sess).length === 0
  const me = speakerSeat(sess)
  return chatLog.get().entries.filter((e) => canRead(e, me, all))
}
export { termsText }
