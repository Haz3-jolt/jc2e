// Promise cards (rules p8 + the TIMING AND CLARIFICATIONS on the card backs).
// A called promise is fulfilled by the guarantor "if able" and the card returns to its guarantor (assumption, see NOTES).
import { Game, assert, illegal } from '../game.js'
import type { PendingHandler, SideHandler } from '../protocol.js'
import type { Action, PlayerId, PromiseCard } from '../types.js'
import { MODULES } from './index.js'
import { takePrestige } from './london.js'
import { cannotTakeCard } from './hooks.js'
import { cs, interrupt, resumeStash } from './cards_state.js'

const hireOffice = (g: Game): string | null => ((g.s.ext.hiring as { cur?: { office?: string } } | undefined)?.cur?.office as string | undefined) ?? null

// ───────────────────────────── helpers for other modules ─────────────────────────────
/** Players whose enterprise votes `voter` may cast through "Vote with my enterprises" promise cards they hold (the Parliament module
 *  lets the holder rotate the guarantor's cards while voting; holding the card is the "call"; Lady Newcome's promise no longer exists). */
export function promiseVoteSources(g: Game, voter: PlayerId): PlayerId[] {
  const out: PlayerId[] = []
  for (const c of g.s.promises) if (c.kind === 'vote_with_enterprises' && c.holder === voter && c.guarantor !== voter && !out.includes(c.guarantor)) out.push(c.guarantor)
  return out.sort((a, b) => a - b)
}
/** Nepotism (rules p14): `consenter`'s consent is waived for `hirer` (Consent-for-nepotism promise played, or Hiring Preference active). */
export function nepotismWaived(g: Game, hirer: PlayerId, _candidateOwner: PlayerId, consenter: PlayerId): boolean {
  const st = cs(g)
  if (st.hirePref) return true
  const office = hireOffice(g)
  return st.nepo.some((n) => n.turn === g.s.turn && n.hirer === hirer && n.guarantor === consenter && (office === null || n.office === office))
}
/** Record that an officeholder personally earned `amount` from acting this Company Operation phase (ops modules call this). */
export function noteOfficeBonus(g: Game, player: PlayerId, office: string, amount: number): void {
  if (amount <= 0) return
  const st = cs(g)
  const e = st.bonusLedger.find((b) => b.turn === g.s.turn && b.player === player && b.office === office)
  if (e) e.amount += amount
  else st.bonusLedger.push({ turn: g.s.turn, player, office, amount })
}
/** A removed (catastrophically failed) officeholder's bonus cannot be claimed. */
export function dropOfficeBonus(g: Game, player: PlayerId, office: string): void {
  const st = cs(g)
  st.bonusLedger = st.bonusLedger.filter((b) => !(b.turn === g.s.turn && b.player === player && b.office === office))
}

function bonusEntries(g: Game, guarantor: PlayerId, office?: string) {
  return cs(g).bonusLedger.filter((b) => b.turn === g.s.turn && b.player === guarantor && (office === undefined || b.office === office))
}
function giveBack(c: PromiseCard): void {
  c.holder = c.guarantor
}

/** Display position named by a call: `card` (a display card id, stable when several calls are resolved in a row) or `index`. */
function displayIndex(g: Game, a: Action): number {
  return typeof a.card === 'string' ? g.s.londonDisplay.indexOf(a.card) : Number(a.index)
}

/** Reason a call is not possible now, or null. */
function callProblem(g: Game, c: PromiseCard, a: Action): string | null {
  const s = g.s
  const gp = s.players[c.guarantor]!
  if (s.phase === 'final' || s.phase === 'over') return 'promise cards cannot be called in during Final Scoring'
  switch (c.kind) {
    case 'take_2_or_less':
      return gp.cash > 0 ? null : 'the guarantor has no cash'
    case 'take_london_card': {
      const pd = s.pending
      if (!pd || pd.kind !== 'london_prestige' || pd.player !== c.guarantor) return 'use at the start of the guarantor\'s turn in the Prestige Cards step'
      const i = displayIndex(g, a)
      if (!(Number.isInteger(i) && i >= 0 && i < s.londonDisplay.length)) return 'choose a card in the display'
      return cannotTakeCard(g, c.holder, s.londonDisplay[i]!)
    }
    case 'officeholder_bonus':
      if (s.phase !== 'operation') return 'use during the Company Operation phase'
      return bonusEntries(g, c.guarantor, a.office as string | undefined).length ? null : 'the guarantor has no officeholder bonus to take'
    case 'vote_with_enterprises':
      return 'holding this card is enough: cast its guarantor\'s enterprise votes when you vote in Parliament (rotated cards cannot vote twice)'
    case 'consent_nepotism': {
      const pd = s.pending
      if (!pd || (pd.kind !== 'hiring_pick' && pd.kind !== 'hiring_consent')) return 'play while an office is being hired'
      const hirer = pd.kind === 'hiring_pick' ? pd.player : (pd.data.hirer as PlayerId)
      if (hirer !== c.holder) return 'only the hiring player can use this'
      if (c.guarantor === hirer) return 'you cannot use your own consent'
      return null
    }
  }
}

function applyCall(g: Game, c: PromiseCard, a: Action): void {
  const s = g.s
  const holder = c.holder
  switch (c.kind) {
    case 'take_2_or_less': {
      const asked = a.amount === undefined ? 2 : Number(a.amount)
      assert(Number.isInteger(asked) && asked >= 1 && asked <= 2, 'amount must be 1 or 2')
      const amt = Math.min(asked, s.players[c.guarantor]!.cash)
      s.players[c.guarantor]!.cash -= amt
      s.players[holder]!.cash += amt
      g.log(`Player ${holder} calls in a promise: takes £${amt} from player ${c.guarantor}`)
      break
    }
    case 'take_london_card': {
      const i = displayIndex(g, a)
      const id = s.londonDisplay.splice(i, 1)[0]!
      g.log(`Player ${holder} calls in a promise: takes a card from the London Season Display on player ${c.guarantor}'s turn`)
      if (s.pending && s.pending.kind === 'london_prestige') {
        if (s.londonDisplay.length === 0) s.pending = null
        else s.pending.data = { ...s.pending.data, display: [...s.londonDisplay] }
      }
      giveBack(c)
      takePrestige(g, holder, id)
      return
    }
    case 'officeholder_bonus': {
      const entries = bonusEntries(g, c.guarantor, a.office as string | undefined)
      const total = entries.reduce((n, e) => n + e.amount, 0)
      const amt = Math.min(total, s.players[c.guarantor]!.cash)
      s.players[c.guarantor]!.cash -= amt
      s.players[holder]!.cash += amt
      const st = cs(g)
      st.bonusLedger = st.bonusLedger.filter((b) => !entries.includes(b))
      g.log(`Player ${holder} calls in a promise: takes player ${c.guarantor}'s officeholder bonus (£${amt})`)
      break
    }
    case 'consent_nepotism': {
      const pd = s.pending!
      const office = String(pd.data.office ?? hireOffice(g) ?? '')
      cs(g).nepo.push({ guarantor: c.guarantor, hirer: holder, office, turn: s.turn })
      g.log(`Player ${holder} calls in a promise: player ${c.guarantor}'s consent to nepotism is waived`)
      giveBack(c)
      if (pd.kind === 'hiring_consent' && pd.player === c.guarantor) {
        // the guarantor is being asked right now: answer on their behalf
        const h = MODULES.map((m) => m.handlers['hiring_consent']).find(Boolean)!
        s.pending = null
        h.apply(g, pd, { type: 'hiring_consent', player: c.guarantor, consent: true })
      }
      return
    }
  }
  giveBack(c)
}

export const callPromise: SideHandler = {
  options(g) {
    const out: Action[] = []
    for (const c of g.s.promises) {
      if (c.holder === c.guarantor) continue
      const base = { type: 'call_promise', player: c.holder, id: c.id }
      if (c.kind === 'take_london_card') {
        g.s.londonDisplay.forEach((_, index) => {
          if (callProblem(g, c, { ...base, index }) === null) out.push({ ...base, index })
        })
      } else if (c.kind === 'take_2_or_less') {
        if (callProblem(g, c, base) === null) out.push({ ...base, amount: 2 })
      } else if (callProblem(g, c, base) === null) out.push(base)
    }
    return out
  },
  apply(g, a) {
    const c = g.s.promises.find((x) => x.id === a.id)
    assert(c, 'no such promise card')
    assert(c.holder === a.player, 'you do not hold that promise card')
    assert(c.holder !== c.guarantor, 'you cannot call in your own promise')
    const why = callProblem(g, c, a)
    if (why) illegal(why)
    applyCall(g, c, a)
  },
}

// ───────────────────────────── simultaneous calls (rules p8) ─────────────────────────────
// "If multiple players call in a promise at the same time, the player who guaranteed them chooses which to fulfill if they cannot fulfill all."
// `call_promises {player, calls:[{id, player, amount?, index?|card?, office?}...]}` submits several calls at once. Calls on guarantors who can
// honour all of them are fulfilled at once; otherwise the guarantor gets a `cards_promise_choose` decision (one `choose_promise {id}` at a time).
function requestedCash(g: Game, c: PromiseCard, a: Action): number {
  if (c.kind === 'take_2_or_less') return a.amount === undefined ? 2 : Number(a.amount)
  if (c.kind === 'officeholder_bonus') return bonusEntries(g, c.guarantor, a.office as string | undefined).reduce((n, e) => n + e.amount, 0)
  return 0
}
/** True when the guarantor cannot fulfil every call in `calls` (all on the same guarantor). */
function cannotFulfilAll(g: Game, calls: Action[]): boolean {
  if (calls.length < 2) return false
  const cards = calls.map((a) => g.s.promises.find((x) => x.id === a.id)!)
  const cash = g.s.players[cards[0]!.guarantor]!.cash
  if (cards.reduce((n, c, i) => n + requestedCash(g, c, calls[i]!), 0) > cash) return true
  const lon = calls.filter((_, i) => cards[i]!.kind === 'take_london_card')
  const wanted = lon.map((a) => displayCard(g, a))
  return lon.length > g.s.londonDisplay.length || new Set(wanted).size < wanted.length
}
const displayCard = (g: Game, a: Action): string | undefined => (typeof a.card === 'string' ? a.card : g.s.londonDisplay[Number(a.index)])

function resolveCalls(g: Game, queue: Action[]): void {
  let q = [...queue]
  while (q.length) {
    const gu = g.s.promises.find((x) => x.id === q[0]!.id)!.guarantor
    const group = q.filter((a) => g.s.promises.find((x) => x.id === a.id)!.guarantor === gu)
    q = q.filter((a) => !group.includes(a))
    const live = group.filter((a) => {
      const c = g.s.promises.find((x) => x.id === a.id)!
      return c.holder === a.player && callProblem(g, c, a) === null
    })
    if (cannotFulfilAll(g, live)) {
      interrupt(g, 'cards_promise_choose', gu, `Player ${gu}: several players call in your promises at once and you cannot fulfil them all; choose which to fulfil first`, { calls: live, rest: q })
      return
    }
    for (const a of live) {
      const c = g.s.promises.find((x) => x.id === a.id)!
      if (c.holder === a.player && callProblem(g, c, a) === null) applyCall(g, c, a)
    }
  }
}

export const callPromises: SideHandler = {
  apply(g, a) {
    const calls = a.calls as Action[]
    assert(Array.isArray(calls) && calls.length >= 1, 'calls must list the promise cards called in')
    assert(new Set(calls.map((x) => x.id)).size === calls.length, 'a promise card can be called once')
    assert(calls.some((x) => x.player === a.player), 'the submitting player must be one of the callers')
    const norm: Action[] = []
    for (const x of calls) {
      const c = g.s.promises.find((p) => p.id === x.id)
      assert(c, 'no such promise card')
      assert(c.holder === x.player, 'caller does not hold that promise card')
      assert(c.holder !== c.guarantor, 'you cannot call in your own promise')
      const why = callProblem(g, c, x)
      if (why) illegal(why)
      norm.push(c.kind === 'take_london_card' ? { ...x, card: displayCard(g, x) } : { ...x })
    }
    resolveCalls(g, norm)
  },
}

export const promiseHandlers: Record<string, PendingHandler> = {
  cards_promise_choose: {
    options(_g, p) {
      return (p.data.calls as Action[]).map((c) => ({ type: 'choose_promise', player: p.player!, id: c.id }))
    },
    apply(g, p, a) {
      const calls = p.data.calls as Action[]
      assert(a.type === 'choose_promise', 'expected choose_promise')
      const chosen = calls.find((c) => c.id === a.id)
      assert(chosen, 'choose one of the promises called in')
      resumeStash(g) // the displaced decision (London prestige step, hiring...) is current again while the promise is honoured
      const c = g.s.promises.find((x) => x.id === chosen.id)!
      const why = c.holder === chosen.player ? callProblem(g, c, chosen) : 'no longer held'
      if (why) illegal(why)
      applyCall(g, c, chosen)
      resolveCalls(g, [...calls.filter((x) => x !== chosen && x.id !== chosen.id), ...(p.data.rest as Action[])])
      resumeStash(g)
    },
  },
}
