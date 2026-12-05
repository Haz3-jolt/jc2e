// "Does this moment concern the person?" as a PURE function (no store, no clock, no model): the table opens a short, calm negotiation window (a banner with a
// countdown ring, agents/pace.ts) ONLY at these moments; everything else flows on by itself. Inputs are the public state and the kind of the pending decision.
// Nothing here reads a seat's memory, reasoning or choice: the decision has not been made yet.
//
//   decisionConcern(state, decider, humans)        before an agent / bot seat decides: does its decision touch a person's office / treasury / shares / region, or ask them?
//   moveConcern(prev, next, actor, humans)         after a move: did it take something from a person (office, Chairman / PM, shares, cash, Company in trouble, a region)?
//   messageConcern(msg, humans, seatKinds)         a line from an agent: an offer or a whisper aimed at a person
//
// Each returns a Concern or null. `key` dedupes: the same episode (the Chairman's six allocations in a row, every voter of one election) opens ONE window.
import { sharesOf } from '../../../engine/src/mech/basic.js'
import type { GameState, OfficeId, Pending, PlayerId } from '../../../engine/src/types.js'
import type { ChatMessage } from './types.js'

export type ConcernKind =
  | 'asks_you' // the decision names you (a hire, a request for consent / an alliance you asked for, a transfer, a target)
  | 'treasury' // the Chairman is about to split the Balance and you hold an office with a treasury
  | 'office' // another seat decides for the office your own office depends on (Parliament, Presidency, Governor-General ...)
  | 'shares' // you hold Company shares and the decision pays or protects them
  | 'vote' // a hiring vote you are in (you hold a share)
  | 'region' // the Presidency you hold an office in is acting
  | 'lost' // a move took an office, the Chairman / PM seat, shares or cash from you, or put the Company in trouble
  | 'offer' // an agent made you an offer
  | 'whisper' // an agent whispered to you

export interface Concern {
  kind: ConcernKind
  /** the person it concerns */
  human: PlayerId
  /** one plain sentence for the banner, public facts only ("it touches your office treasury") */
  why: string
  /** the episode: one window per key */
  key: string
}

const OFFICE_NAME: Partial<Record<OfficeId, string>> = {
  director_of_trade: 'Director of Trade', manager_of_shipping: 'Manager of Shipping', military_affairs: 'Military Affairs', superintendent_china: 'Superintendent of China',
  governor_general: 'Governor-General', president_bombay: 'President of Bombay', president_madras: 'President of Madras', president_bengal: 'President of Bengal',
  governor_bombay: 'Governor of Bombay', governor_madras: 'Governor of Madras', governor_bengal: 'Governor of Bengal', chairman: 'Chairman',
}
const officesOf = (s: GameState, seat: PlayerId): OfficeId[] => (Object.keys(s.offices) as OfficeId[]).filter((o) => s.offices[o].inPlay !== false && s.offices[o].holder === seat)
const isPerson = (s: GameState, seat: PlayerId | null | undefined): seat is PlayerId => seat !== null && seat !== undefined && !!s.players[seat] && !s.players[seat]!.isCrown

/** Keys of a pending decision's data that name a seat in a role (a candidate, a hirer, the commander who asks, the proposer of a firm deal, a target ...). */
const ROLE_KEY = /(player|seat|from|to|holder|candidate|target|guarantor|owner|president|chairman|seeker|nominee|manager|family|hirer|commander|proposer|requester|buyer|seller|partner)s?$/i
/** Lists that name every seat as a mere possibility (who a coalition could be offered to, whose ship card could vote, a queue of consenters): that is not "this decision names you". */
const NOT_A_NAME = new Set(['coalitionTargets', 'cards', 'queue', 'actors', 'done', 'passed', 'have'])
function dataNames(data: unknown, seat: PlayerId, depth = 0): boolean {
  if (depth > 4 || data === null || typeof data !== 'object') return false
  for (const [k, v] of Object.entries(data as Record<string, unknown>)) {
    if (NOT_A_NAME.has(k)) continue
    if (typeof v === 'number' && v === seat && ROLE_KEY.test(k)) return true
    if (Array.isArray(v) && v.length < 12 && v.some((x) => (typeof x === 'number' && x === seat && ROLE_KEY.test(k)) || (x && typeof x === 'object' && dataNames(x, seat, depth + 1)))) return true
    if (v && typeof v === 'object' && !Array.isArray(v) && dataNames(v, seat, depth + 1)) return true
  }
  return false
}
const stage = (s: GameState): string => `${s.turn}|${s.phase}`

/**
 * Before `decider` (an agent or rule-bot seat) decides `state.pending`: does it concern one of the `humans`? The first match wins, strongest first:
 *  1. the decision names you (asks you: consent, a hire, an alliance or a firm deal you proposed, a transfer to you)       key: this decision (a repeated consent: this phase and seat)
 *  2. the Chairman splits the Balance (or asks consent to Debt) and you hold an office with a treasury                      key: this phase
 *  3. a hiring vote and you hold a share (you are one of the voters)                                                       key: this phase
 *  4. dividends / royal protection of the Company and you hold shares                                                       key: this phase
 *  5. Parliament acts and you are the Prime Minister or the Opposition Leader                                              key: this phase (one note per Parliament, not one per vote / tax / dial: flow_verify saw three 8 s notes in one Parliament)
 *  6. a Presidency acts and you hold its President / Governor office                                                       key: this phase + presidency
 * A person's OWN decision is never a concern (the game waits for them anyway), and neither is a Crown seat.
 */
export function decisionConcern(state: GameState, decider: PlayerId, humans: readonly PlayerId[]): Concern | null {
  const pd: Pending | null = state.pending
  if (!pd) return null
  const kind = pd.kind
  const st = stage(state)
  for (const h of humans) {
    if (h === decider || !isPerson(state, h)) continue
    const mine = officesOf(state, h)
    const shares = sharesOf(state, h)
    if (dataNames(pd.data, h)) {
      const ask = /_consent$/.test(kind) ? 'This decision answers a request of yours' : kind === 'hiring_vote' ? 'You are a candidate in this vote' : /^hiring_/.test(kind) ? 'You are one of those it can choose' : 'This decision names you'
      // a request that is asked again and again (the Chairman's Debt advances, the consents to a hire) and the voters of one election are ONE episode; any other decision is its own
      return { kind: 'asks_you', human: h, why: ask, key: /_consent$|^hiring_vote$/.test(kind) ? `d:${st}:${kind}` : `d:${pd.id}` }
    }
    if (/^ops_chairman_(action|consent)$/.test(kind) && mine.some((o) => o !== 'chairman')) {
      return { kind: 'treasury', human: h, why: 'The Chairman is splitting the Balance and you hold an office with a treasury', key: `t:${st}:${decider}` }
    }
    if (kind === 'hiring_vote' && shares > 0) return { kind: 'vote', human: h, why: 'A hiring vote you are one of the voters in', key: `v:${st}:${kind}` }
    if (/^econ_(dividends|royal_protection)$/.test(kind) && shares > 0) return { kind: 'shares', human: h, why: kind === 'econ_dividends' ? 'It decides what your Company shares are paid' : 'It decides how the Company is protected, and you hold its shares', key: `s:${st}:${kind}` }
    if (/^parl_/.test(kind) && (state.parliament.pm === h || state.parliament.oppositionLeader === h)) {
      return { kind: 'office', human: h, why: state.parliament.pm === h ? 'Parliament is deciding and you are Prime Minister' : 'Parliament is deciding and you are the Opposition Leader', key: `p:${st}` }
    }
    const pres = (pd.data as { pres?: unknown }).pres
    if (/^pres_/.test(kind) && typeof pres === 'string') {
      const held = mine.find((o) => o === (`president_${pres}` as OfficeId) || o === (`governor_${pres}` as OfficeId))
      if (held) return { kind: 'region', human: h, why: `The ${pres[0]!.toUpperCase()}${pres.slice(1)} Presidency is acting and you are ${OFFICE_NAME[held] ?? 'its officer'}`, key: `r:${st}:${pres}` }
    }
  }
  return null
}

/**
 * After a move (prev -> next by `actor`): did it take something from a person? Gains are good news and need no window.
 *  - an office they held is no longer theirs; they are no longer Chairman / Prime Minister
 *  - their Company shares went down
 *  - they lost 3 pounds or more of cash
 *  - the Company is in trouble (Standing -2, Debt +2, failure) and they hold shares or an office
 *  - a region left Company control and they hold shares or an office
 */
export function moveConcern(prev: GameState | null, next: GameState, actor: PlayerId | null, humans: readonly PlayerId[]): Concern | null {
  if (!prev || (next.actionCount ?? 0) <= (prev.actionCount ?? 0)) return null
  const key = `m:${next.actionCount ?? 0}`
  for (const h of humans) {
    if (h === actor || !isPerson(next, h)) continue
    const lost = officesOf(prev, h).filter((o) => next.offices[o]?.holder !== h)
    if (lost.length) return { kind: 'lost', human: h, why: `You lost the office of ${OFFICE_NAME[lost[0]!] ?? lost[0]!}`, key }
    if (prev.chairman === h && next.chairman !== h) return { kind: 'lost', human: h, why: 'You are no longer Chairman', key }
    if (prev.parliament.pm === h && next.parliament.pm !== h) return { kind: 'lost', human: h, why: 'You are no longer Prime Minister', key }
    const sa = sharesOf(prev, h)
    const sb = sharesOf(next, h)
    if (sb < sa) return { kind: 'lost', human: h, why: `Your Company shares went ${sa} to ${sb}`, key }
    const c0 = prev.players[h]?.cash ?? 0
    const c1 = next.players[h]?.cash ?? 0
    if (c0 - c1 >= 3) return { kind: 'lost', human: h, why: `You lost £${c0 - c1}`, key }
    const stake = sb > 0 || officesOf(next, h).length > 0
    const trouble = next.company.standing - prev.company.standing <= -2 || next.company.debt - prev.company.debt >= 2 || (next.companyFailed && !prev.companyFailed)
    if (stake && trouble) return { kind: 'lost', human: h, why: 'The Company is in trouble', key }
    if (stake) {
      for (const r of Object.keys(next.regions) as (keyof GameState['regions'])[]) {
        if (prev.regions[r]?.controlled && !next.regions[r]?.controlled) return { kind: 'lost', human: h, why: `${String(r)} left Company control`, key }
      }
    }
  }
  return null
}

/** A new table-talk line from an AGENT or bot to a person: an offer, or a whisper. (Public talk, lines between agents and a person's own lines never open a window.) */
export function messageConcern(m: Pick<ChatMessage, 'id' | 'from' | 'to' | 'kind'>, humans: readonly PlayerId[], isPersonSeat: (seat: PlayerId) => boolean): Concern | null {
  if (m.from === 'system' || typeof m.to !== 'number') return null
  if (!humans.includes(m.to) || isPersonSeat(m.from)) return null
  return m.kind === 'offer-note'
    ? { kind: 'offer', human: m.to, why: 'You were made an offer', key: `o:${m.id}` }
    : { kind: 'whisper', human: m.to, why: 'You were whispered to', key: `w:${m.id}` }
}
