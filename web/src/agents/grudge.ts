// GRUDGES: the persona-aware half of the relations ledger (relations.ts holds the data). Three jobs:
//   1. WEIGHTS and TEXT: how long a seat remembers, how much a wrong or a favour counts for its temperament (`weightsFor`), and the persona paragraph that tells
//      the model what it does with a grievance (`grudgePersonaText`): vengeful pays real costs, pragmatic prices betrayal as risk, a charming liar fakes
//      forgiveness, an accountant forgets fast. The objective never changes: win by the game's scoring (the static GRUDGE_GUIDANCE in prompts/index.ts).
//   2. FEEDING the ledger (`RelationsHub`): applied engine moves, the promise ledger (kept / broken), offers (accepted / declined / countered / passed on),
//      per agent seat, idempotent (the session's move feed and the agent table's host both report the same move) and undo-safe (`sync`).
//   3. MEMORY helpers that do not depend on the model remembering: what a seat SAID that commits it goes into its own notebook (`rememberSaid`), and the
//      private reasons it wrote for punishing or forgiving are kept for the post-game debrief (`captureReasons`).
// Everything is PRIVATE to the seat it belongs to; only public facts (the log, votes, transfers, promise outcomes) ever enter a ledger.
import type { Action, GameState, PlayerId } from '../../../engine/src/types.js'
import { applyNote, addLedger } from './memory.js'
import { GRUDGE_ARCHETYPE, GRUDGE_BANDS, GRUDGE_RIDERS } from './persona_text.js'
import { bandOf, grudgeTurns } from './persona.js'
import type { Persona, Traits } from './persona.js'
import { addEvent, addReason, emptyRelations, readMove, newMoveMemory, rewind } from './relations.js'
import type { MoveLike, RelDraft, RelKind, RelWeights, Relations } from './relations.js'
import type { PromiseEntry } from './ledger.js'
import type { AgentMemory, Utterance } from './types.js'
import type { TableHost } from './orchestrate.js'
import { safeName } from './view_text.js'

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x))
const round1 = (x: number): number => Math.round(x * 10) / 10

// ───────────────────────────── 1. persona weights and text ─────────────────────────────
/** VP of its own expected score a seat will spend on payback (0 = none). */
export function paybackBudgetVP(t: Traits): number {
  if (t.grudge >= 0.8) return round1(1.5 + 1.5 * clamp01((t.grudge - 0.8) / 0.2) * clamp01(0.4 + t.patience))
  if (t.grudge >= 0.6) return round1(0.6 + 1.2 * (t.grudge - 0.6) / 0.2)
  if (t.grudge >= 0.4) return 0.3
  return 0
}

/** How the ledger weighs events for this temperament: memory length, how hard wrongs and favours count, how slowly severe wrongs fade. */
export function weightsFor(t: Traits): RelWeights {
  return {
    half: Math.max(1, grudgeTurns(t)),
    severeSlow: 2 + 3 * t.grudge,
    floor: round1(0.15 + 0.6 * t.grudge * t.grudge) || 0.15,
    neg: 0.75 + 0.5 * t.paranoia + 0.5 * t.grudge,
    pos: 0.55 + 0.7 * t.trustingness + 0.3 * t.loyalty,
  }
}

/** The persona paragraph on grievances and forgiveness (private; goes after the persona block in the same cached system block). */
export function grudgePersonaText(p: Persona): string {
  const t = p.traits
  const b = bandOf(t.grudge)
  const L: string[] = []
  L.push('### Grievances and forgiveness (private; your RELATIONS LEDGER is in your memory block)')
  L.push(GRUDGE_BANDS[b].replace('{B}', String(paybackBudgetVP(t) || 0.5)))
  const arch = GRUDGE_ARCHETYPE[p.archetypeId]
  if (arch) L.push(arch)
  if (t.trustingness <= 0.3) L.push(GRUDGE_RIDERS.trustingLow)
  else if (t.trustingness >= 0.7) L.push(GRUDGE_RIDERS.trustingHigh)
  if (t.paranoia >= 0.7) L.push(GRUDGE_RIDERS.paranoiaHigh)
  if (t.loyalty >= 0.75) L.push(GRUDGE_RIDERS.loyaltyHigh)
  else if (t.loyalty <= 0.25) L.push(GRUDGE_RIDERS.loyaltyLow)
  if (t.patience >= 0.75) L.push(GRUDGE_RIDERS.patienceHigh)
  else if (t.patience <= 0.25) L.push(GRUDGE_RIDERS.patienceLow)
  L.push(`Whatever your temperament, you play to WIN: weigh any revenge or forgiveness against the VP it costs or gains you today.`)
  return L.join('\n')
}

// ───────────────────────────── 2. the hub that feeds the ledgers ─────────────────────────────
export interface HubAccess {
  /** the agent seats (only they keep a ledger) */
  seats(): PlayerId[]
  /** the seat's ledger (created on first use) */
  rel(seat: PlayerId): Relations
}
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)

const LOAN_WORDS = /\b(repay|repaid|loan|lend|lent|iou|owe|owed|pay you back|pay me back|paying back|back to you|return the)\b/i

export interface OfferLike {
  id: number
  turn: number
  from: PlayerId
  to: PlayerId
  paid: string[]
  swap?: unknown
}
export type OfferVerdictLike = 'accept' | 'decline' | 'counter' | 'pass'

export class RelationsHub {
  private mm = newMoveMemory()
  private seen: string[] = []
  private lastAc = 0
  constructor(private access: HubAccess) {}

  private tracked(seat: number): boolean {
    return this.access.seats().includes(seat)
  }
  private put(d: RelDraft, ac: number, turn: number): void {
    if (!this.tracked(d.seat)) return
    const rel = this.access.rel(d.seat)
    // £1 steps of one gift are one gift
    if (d.kind === 'gift' && d.cash) {
      const last = rel.events[rel.events.length - 1]
      if (last && last.kind === 'gift' && last.other === d.other && last.dir === d.dir && last.turn === turn && last.cash && ac - last.ac <= 1) {
        last.cash += d.cash
        last.ac = ac
        last.sev = last.cash >= 5 ? 3 : last.cash >= 2 ? 2 : 1
        last.text = last.text.replace(/£\d+/, `£${last.cash}`)
        return
      }
    }
    const ev = addEvent(rel, { ac, turn, other: d.other, dir: d.dir, kind: d.kind, sev: d.sev, val: d.val, text: d.text, ...(d.cash ? { cash: d.cash } : {}) })
    void ev
  }

  /** One applied engine action (a human's, a bot's, an agent's: all of them). Idempotent: the same move reported twice is read once. */
  observeMove(ev: MoveLike): void {
    const ac = num(ev.after?.actionCount)
    const sig = `${ac}|${ev.action.type}|${ev.action.player}|${JSON.stringify(ev.action).length}`
    if (this.seen.includes(sig)) return
    this.seen.push(sig)
    if (this.seen.length > 80) this.seen.shift()
    // an action that is not newer than the last one means the world was rewound (undo) and replayed: forget the undone future first
    if (ac <= this.lastAc) for (const s of this.access.seats()) rewind(this.access.rel(s), ac - 1)
    this.lastAc = ac
    const log = ev.log ?? ev.after.log.slice(ev.before.log.length)
    const r = readMove({ ...ev, log }, this.mm)
    for (const x of r.retract) this.retractGift(x.from, x.to, x.ac)
    for (const d of r.drafts) this.put(d, ac, ev.before.turn)
  }

  private retractGift(from: PlayerId, to: PlayerId, ac: number): void {
    const drop = (seat: PlayerId, other: PlayerId, dir: 'to_me' | 'by_me'): void => {
      if (!this.tracked(seat)) return
      const rel = this.access.rel(seat)
      for (let i = rel.events.length - 1; i >= 0; i--) {
        const e = rel.events[i]!
        if (e.kind === 'gift' && e.other === other && e.dir === dir && e.ac >= ac) { rel.events.splice(i, 1); return }
      }
    }
    drop(to, from, 'to_me')
    drop(from, to, 'by_me')
  }

  /** The world was rewound to this action count (undo): forget events from the undone future (call before building a prompt). */
  sync(state: GameState): void {
    const ac = num(state.actionCount)
    for (const s of this.access.seats()) rewind(this.access.rel(s), ac)
  }

  /** A promise changed status (the chat layer's ledger). Kept and broken matter; a withdrawn one is a small wrong; a moot one is nothing. */
  promise(p: Pick<PromiseEntry, 'from' | 'to' | 'status' | 'text' | 'terms' | 'turn' | 'note'>, state: GameState): void {
    if (typeof p.to !== 'number' || p.to === p.from) return
    const ok = state.players[p.to] && !state.players[p.to]!.isCrown && state.players[p.from] && !state.players[p.from]!.isCrown
    if (!ok) return
    const N = (x: number): string => safeName(state.players[x]?.name, `Player ${x}`)
    const loan = LOAN_WORDS.test(p.text) && (p.terms.kind === 'give_cash' || p.terms.kind === 'word' || p.terms.kind === 'give_item')
    const big = (p.terms.kind === 'give_cash' && (p.terms.n ?? 0) >= 5) || p.terms.kind === 'give_item'
    const words = `'${p.text.length > 90 ? p.text.slice(0, 89) + '…' : p.text}'`
    const note = p.note ? ` (${p.note})` : ''
    let kind: RelKind
    let sev: 1 | 2 | 3 | 4 | 5
    let val: -1 | 1
    let to: string
    let by: string
    if (p.status === 'broken') {
      kind = loan ? 'loan_stiffed' : 'promise_broken'
      sev = big ? 4 : 3
      val = -1
      to = `${N(p.from)} BROKE a promise to you: ${words}${note}`
      by = `you broke your promise to ${N(p.to)}: ${words}${note}`
    } else if (p.status === 'kept') {
      kind = loan ? 'loan_repaid' : 'promise_kept'
      sev = big ? 3 : 2
      val = 1
      to = `${N(p.from)} KEPT a promise to you: ${words}${note}`
      by = `you kept your promise to ${N(p.to)}: ${words}${note}`
    } else if (p.status === 'withdrawn') {
      kind = 'promise_withdrawn'
      sev = 1
      val = -1
      to = `${N(p.from)} withdrew a promise to you: ${words}`
      by = `you withdrew your promise to ${N(p.to)}: ${words}`
    } else return
    const ac = num(state.actionCount)
    this.put({ seat: p.to, other: p.from, dir: 'to_me', kind, sev, val, text: to }, ac, state.turn)
    this.put({ seat: p.from, other: p.to, dir: 'by_me', kind, sev, val, text: by }, ac, state.turn)
  }

  /** An offer was answered (or passed on). `o.from` made it, `o.to` answered. */
  offer(o: OfferLike, verdict: OfferVerdictLike, state: GameState): void {
    const N = (x: number): string => safeName(state.players[x]?.name, `Player ${x}`)
    const ac = num(state.actionCount)
    const worth = o.paid.length > 0 || !!o.swap ? 2 : 1
    const spec: Record<OfferVerdictLike, { kind: RelKind; sev: 1 | 2 | 3 | 4 | 5; val: -1 | 0 | 1; to: string; by: string }> = {
      decline: { kind: 'declined_offer', sev: worth, val: -1, to: `${N(o.to)} DECLINED your offer #${o.id}`, by: `you declined ${N(o.from)}'s offer #${o.id}` },
      counter: { kind: 'countered_offer', sev: 1, val: 0, to: `${N(o.to)} answered your offer #${o.id} with a counter`, by: `you countered ${N(o.from)}'s offer #${o.id}` },
      pass: { kind: 'passed_offer', sev: 1, val: 0, to: `${N(o.to)} passed on your offer #${o.id} without an answer`, by: `you passed on ${N(o.from)}'s offer #${o.id}` },
      accept: { kind: 'accepted_offer', sev: worth, val: 1, to: `${N(o.to)} ACCEPTED your offer #${o.id}`, by: `you accepted ${N(o.from)}'s offer #${o.id}` },
    }
    const x = spec[verdict]
    this.put({ seat: o.from, other: o.to, dir: 'to_me', kind: x.kind, sev: x.sev, val: x.val, text: x.to }, ac, state.turn)
    this.put({ seat: o.to, other: o.from, dir: 'by_me', kind: x.kind, sev: x.sev, val: x.val, text: x.by }, ac, state.turn)
  }
}

export function createRelationsHub(access: HubAccess): RelationsHub {
  return new RelationsHub(access)
}

const ORIG = Symbol.for('jc2e.observedHost')
/** Make a TableHost report every applied move to the hub (the headless table; in the UI the session's move feed reports the same moves: idempotent). Mutates the host in place (identity kept). */
export function observeHost(host: TableHost, hub: () => RelationsHub): TableHost {
  const h = host as TableHost & { [ORIG]?: { side: TableHost['applySide']; main: TableHost['applyMain'] } }
  const orig = (h[ORIG] ??= { side: host.applySide.bind(host), main: host.applyMain.bind(host) })
  const wrap = (apply: (seat: PlayerId, a: Action) => boolean) => (seat: PlayerId, a: Action): boolean => {
    let before: GameState | null = null
    try {
      before = host.state()
    } catch {
      before = null
    }
    const ok = apply(seat, a)
    if (ok && before) {
      try {
        const after = host.state()
        if (after !== before) hub().observeMove({ action: a, before, after })
      } catch {
        /* the ledger never breaks a move */
      }
    }
    return ok
  }
  host.applySide = wrap(orig.side)
  host.applyMain = wrap(orig.main)
  return host
}

// ───────────────────────────── 3. memory helpers ─────────────────────────────
const COMMIT = /\b(i will|i'll|i shall|i promise|i swear|you have my word|my word|count on me|you can count|rely on me|i am going to|i'm going to|i guarantee|i pledge|i commit|i undertake|i give you my|i'll back|i will back|consider it done|you shall have|i will not|i won't|i'll not|never will i)\b/i

/** Does this line commit its speaker to something later (a promise, a threat, a guarantee)? */
export const commits = (text: string): boolean => COMMIT.test(text)

/**
 * What a seat SAID that commits it goes into its own notebook (and its deal ledger), flagged by the model or not, so a lie is remembered even when the model
 * writes no note. Bounded: at most 3 lines per call, each short.
 */
export function rememberSaid(mem: AgentMemory, state: GameState, turn: number, say: readonly Utterance[]): number {
  let n = 0
  for (const u of say) {
    if (n >= 3) break
    if (!u.promise && !commits(u.text)) continue
    const to = u.to === 'all' ? 'the table' : safeName(state.players[u.to]?.name, `seat ${u.to}`)
    const text = u.text.length > 150 ? u.text.slice(0, 149) + '…' : u.text
    applyNote(mem, `SAID to ${to}${u.promise ? ' (a promise)' : ' (a commitment)'}: "${text}"`, turn)
    if (u.promise) addLedger(mem, { turn, kind: 'promise', text: `told ${to}: ${text}` })
    n++
  }
  return n
}

const REASON_LINE = /^\s*(GRUDGE|FORGAVE|FORGIVE|FORGIVEN|FORGIVING|PUNISH|PUNISHED|REVENGE|PAYBACK|RETALIATE|IGNORED|TRUST)\b\s*[:\-]?\s*(.*)$/i
const REASON_WORDS = /\b(grudge|forgiv|forgave|revenge|payback|punish|retaliat|betray|wronged|crossed me|owes me|broke (?:his|her|their|a) (?:promise|word))\b/i

/** Keep the private reasons of a note / private_reason that is about punishing or forgiving (the debrief shows them; nobody sees them in play). */
export function captureReasons(rel: Relations, turn: number, text: string, state: GameState, self: PlayerId): number {
  if (!text) return 0
  const names = state.players.map((p) => ({ id: p.id, name: safeName(p.name, '').toLowerCase() })).filter((x) => x.name && x.id !== self && !state.players[x.id]?.isCrown)
  const who = (s: string): PlayerId | null => {
    const l = s.toLowerCase()
    for (const n of names) if (l.includes(n.name) || new RegExp(`\\b(?:seat|player)\\s*${n.id}\\b`, 'i').test(s)) return n.id
    return null
  }
  let n = 0
  for (const raw of text.split(/\n|(?<=[.!?])\s+(?=[A-Z])/)) {
    const m = REASON_LINE.exec(raw)
    const body = m ? `${m[1]!.toUpperCase()}: ${m[2]}` : REASON_WORDS.test(raw) ? raw : ''
    if (!body.trim()) continue
    const before = rel.reasons.length
    addReason(rel, turn, who(raw), body.trim())
    if (rel.reasons.length !== before) n++
  }
  return n
}

export { emptyRelations }
