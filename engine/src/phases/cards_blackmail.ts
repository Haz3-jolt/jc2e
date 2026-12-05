// Blackmail cards (rules p12 + card text): timing windows, effects, "Man on the Inside" cancellation, reroll windows.
import { BLACKMAIL, ORDER_DEFS, REGION_DEFS } from '../data/index.js'
import { Game, assert, illegal } from '../game.js'
import { gain, holderOf, officesHeldBy, officeName, vacate } from '../mech/basic.js'
import { POWER_ADJACENT, powerPositionsAdjacent } from '../mech/scoring.js'
import { capitalOf, isDominated, isOpen, neighbors } from '../mech/world.js'
import type { PendingHandler } from '../protocol.js'
import type { Action, ElephantState, GameState, OfficeId, Pending, PlayerId, RegionId } from '../types.js'
import { REGIONS } from '../types.js'
import { flowFields, playerAnchor, playerName, pound } from './beats_econ.js'
import { MODULES } from './index.js'
import { scandalOffices } from './cards_prestige.js'
import { cardName, cs, faceDown, holdsFaceDown, interrupt, resumeStash } from './cards_state.js'

export const MAN = 'bm_man_on_the_inside'
export type Origin = { kind: 'side' | 'take' } | { kind: 'reroll' } | { kind: 'fraud'; queue: PlayerId[] }

const PHASES = ['setup', 'special_session', 'london', 'family', 'firms', 'hiring', 'operation', 'bonuses', 'revenue', 'events', 'parliament', 'upkeep', 'final', 'over']
const phaseIdx = (s: GameState) => PHASES.indexOf(s.phase)

// ───────────────────────────── legal Elephant positions ─────────────────────────────
/** Every legal Elephant position (rules p7, p30): center when Company-controlled, facing the sovereign when dominated,
 *  otherwise facing any neighbouring region that is not already dominated by the acting region. */
export function elephantPositions(s: GameState): ElephantState[] {
  const out: ElephantState[] = []
  for (const r of REGIONS) {
    if (s.regions[r].controlled) out.push({ region: r, facing: null })
    else if (isDominated(s, r)) {
      // facing its sovereign (rules p30): the capital itself when adjacent, otherwise the next region on a shortest path through its empire
      const cap = capitalOf(s, r)
      const inEmpire = (n: RegionId) => n === cap || (isDominated(s, n) && capitalOf(s, n) === cap)
      const dist = new Map<RegionId, number>([[cap, 0]])
      for (let frontier: RegionId[] = [cap]; frontier.length; ) {
        const next: RegionId[] = []
        for (const f of frontier) for (const n of neighbors(f)) if (!dist.has(n) && inEmpire(n) && !s.regions[n].controlled) (dist.set(n, dist.get(f)! + 1), next.push(n))
        frontier = next
      }
      const mine = dist.get(r) ?? 99
      const hops = neighbors(r).filter((n) => dist.has(n) && dist.get(n)! === mine - 1)
      for (const n of hops.length ? hops : [cap]) out.push({ region: r, facing: n })
    }
    else {
      const ns = neighbors(r).filter((n) => !(isDominated(s, n) && capitalOf(s, n) === r))
      for (const n of ns) out.push({ region: r, facing: n })
    }
  }
  return out
}
/** Highest £ value among open (not closed) orders in a region. */
export function highestOpenOrder(s: GameState, r: RegionId): number {
  let best = 0
  for (const id of REGION_DEFS[r].orders) if (isOpen(s, id)) best = Math.max(best, ORDER_DEFS[id]!.value)
  return best
}

// ───────────────────────────── validation ─────────────────────────────
/** Why card `id` cannot be played by `player` with `args` right now (null = legal). */
export function checkPlay(g: Game, player: PlayerId, id: string, args: Record<string, unknown>, origin: Origin['kind'] = 'side'): string | null {
  const s = g.s
  if (s.phase === 'over') return 'the game is over'
  if (!BLACKMAIL[id]) return 'not a blackmail card'
  if (s.phase === 'final' && id !== 'bm_letters_of_introduction') return 'the game is over: only Letters of Introduction may be played in Final Scoring'
  if (!holdsFaceDown(s, player, id)) return 'you do not hold that card face down'
  const ph = s.phase
  switch (id) {
    case 'bm_prime_ministers_ear': {
      const early = ph === 'special_session' || ph === 'london' || (ph === 'family' && s.step === 'turn' && (s.ctx as { idx?: number }).idx === 0 && (s.ctx as { stage?: string }).stage === 'main')
      if (!early) return 'play before the Family phase'
      const pair = earPair(args)
      return pair ? null : 'choose two adjacent Power track positions (a, b): 0-1, 1-2, 1-3 or 2-3 (or index 0..3 into that list)'
    }
    case 'bm_company_fraud':
      if (ph !== 'revenue' || s.step !== 'start') return 'play at the start of the Revenue phase'
      return officesHeldBy(s, player).length > 0 ? null : 'you have no officeholders'
    case 'bm_letters_of_introduction':
      if (ph === 'final') return null
      if (ph === 'london' && s.step === 'retire' && s.pensioners.includes(player)) return null
      return 'play when retiring'
    case 'bm_scandal_leadenhall_street':
    case 'bm_scandal_in_india': {
      if (origin !== 'take' && !(ph === 'events' || ph === 'parliament' || ph === 'upkeep')) return 'play when taken from the display or after the Revenue phase'
      const office = args.office as OfficeId
      return scandalOffices(s, id).includes(office) ? null : 'that office cannot be targeted'
    }
    case 'bm_hiring_preference': {
      const pd = s.pending
      if (!pd || !isHirePending(pd.kind)) return 'play while an office is being hired'
      if (pd.data.office === 'chairman') return 'not usable in the Chairman election'
      return hiringCandidateFor(g, pd, player, args) ? null : 'you are not a candidate'
    }
    case 'bm_envoy_to_the_mughals': {
      if (phaseIdx(s) >= PHASES.indexOf('events')) return 'play before the Events in India phase'
      const r = args.region as RegionId
      const f = (args.facing ?? null) as RegionId | null
      return elephantPositions(s).some((e) => e.region === r && e.facing === f) ? null : 'not a legal Elephant position'
    }
    case 'bm_mercantile_connection':
    case 'bm_diplomatic_connection':
      return origin === 'reroll' ? null : 'played in answer to a check (when the reroll window is offered)'
    case MAN:
      return 'play it in answer to another blackmail card'
  }
  return 'unknown card'
}

const isHirePending = (k: string) => k === 'hiring_pick' || k === 'hiring_consent'
/** Candidates of the hire in progress (also while a nepotism consent is pending). */
function hiringCandidates(g: Game, pd: Pending): { owner: PlayerId }[] {
  if (pd.kind === 'hiring_pick') return (pd.data.candidates as { owner: PlayerId }[] | undefined) ?? []
  const h = MODULES.map((m) => m.handlers['hiring_pick']).find(Boolean)
  if (!h) return []
  return h.options(g, { ...pd, kind: 'hiring_pick', player: pd.data.hirer as PlayerId }).map((a) => a.candidate as { owner: PlayerId })
}
function hiringCandidateFor(g: Game, pd: Pending, player: PlayerId, args: Record<string, unknown>): unknown | null {
  const cands = hiringCandidates(g, pd)
  const mine = cands.filter((c) => c.owner === player)
  if (mine.length === 0) return null
  if (args.candidate === undefined || args.candidate === null) return mine[0]!
  return mine.find((c) => JSON.stringify(c) === JSON.stringify(args.candidate)) ?? null
}

/** The two adjacent Power track positions named by the play arguments ({a,b} or an index into POWER_ADJACENT), else null. */
function earPair(args: Record<string, unknown>): [number, number] | null {
  if (args.a !== undefined || args.b !== undefined) {
    const a = Number(args.a), b = Number(args.b)
    return Number.isInteger(a) && Number.isInteger(b) && powerPositionsAdjacent(a, b) ? [a, b] : null
  }
  const e = POWER_ADJACENT[Number(args.index)]
  return Number.isInteger(Number(args.index)) && e ? [e[0], e[1]] : null
}

/** Concrete legal argument sets for `id` (for UIs / options()). */
export function playOptions(g: Game, player: PlayerId, id: string): Record<string, unknown>[] {
  const s = g.s
  const out: Record<string, unknown>[] = []
  const tryAdd = (args: Record<string, unknown>) => {
    if (checkPlay(g, player, id, args) === null) out.push(args)
  }
  switch (id) {
    case 'bm_prime_ministers_ear':
      for (const [a, b] of POWER_ADJACENT) tryAdd({ a, b })
      break
    case 'bm_company_fraud':
    case 'bm_letters_of_introduction':
      tryAdd({})
      break
    case 'bm_scandal_leadenhall_street':
    case 'bm_scandal_in_india':
      for (const office of scandalOffices(s, id)) tryAdd({ office })
      break
    case 'bm_hiring_preference': {
      if (s.pending && isHirePending(s.pending.kind)) for (const c of hiringCandidates(g, s.pending).filter((c) => c.owner === player)) tryAdd({ candidate: c })
      break
    }
    case 'bm_envoy_to_the_mughals':
      if (phaseIdx(s) < PHASES.indexOf('events')) for (const e of elephantPositions(s)) tryAdd({ region: e.region, facing: e.facing })
      break
  }
  return out
}

// ───────────────────────────── playing a card ─────────────────────────────
/** Play a face-down card: validates, opens the Man on the Inside window if any other player could cancel, else resolves it. */
export function playBlackmail(g: Game, player: PlayerId, id: string, args: Record<string, unknown>, origin: Origin): void {
  const why = checkPlay(g, player, id, args, origin.kind)
  if (why) illegal(why)
  const pl = g.s.players[player]!
  const i = pl.blackmail.findIndex((b) => b.id === id && !b.faceUp)
  pl.blackmail.splice(i, 1)
  g.log(`Player ${player} plays ${cardName(id)}`, { player, card: id })
  const cancellers = g.clockwise(player).slice(1).filter((p) => holdsFaceDown(g.s, p, MAN))
  const canCancel = !(id === 'bm_letters_of_introduction' && g.s.phase === 'final')
  if (canCancel && cancellers.length) {
    interrupt(g, 'cards_cancel_offer', cancellers[0]!, `Player ${cancellers[0]}: cancel ${cardName(id)} played by player ${player} with Man on the Inside?`, { player, id, args, queue: cancellers, origin })
    return
  }
  finishPlay(g, player, id, args, origin)
}

function finishPlay(g: Game, player: PlayerId, id: string, args: Record<string, unknown>, origin: Origin): void {
  g.s.players[player]!.blackmail.push({ id, faceUp: true })
  cs(g).played.push({ turn: g.s.turn, player, id })
  applyEffect(g, player, id, args)
  continueOrigin(g, origin)
}

function applyEffect(g: Game, player: PlayerId, id: string, args: Record<string, unknown>): void {
  const s = g.s
  switch (id) {
    case 'bm_prime_ministers_ear': {
      const [i, j] = earPair(args)!
      const t = s.power.tokens
      ;[t[i], t[j]] = [t[j]!, t[i]!]
      g.log(`The Power track markers at positions ${i + 1} and ${j + 1} swap: ${t.join(', ')}`)
      return
    }
    case 'bm_company_fraud': {
      const n = officesHeldBy(s, player).length
      const rolls = g.rollDice(n)
      const hi = rolls.length ? Math.max(...rolls) : 0
      const amt = Math.min(s.company.balance, 2 * hi)
      const balanceBefore = s.company.balance
      s.company.balance -= amt
      gain(g, player, amt)
      g.log(`Company Fraud: rolls [${rolls.join(',')}]: Company Balance −£${amt}, player ${player} takes £${amt}`)
      if (g.beatsOn)
        g.beat(
          'money',
          { from: 'balance', to: playerAnchor(player), amount: amt, reason: 'company_fraud', balanceBefore, balanceAfter: s.company.balance, dice: rolls, ...flowFields(amt > 0 ? [{ from: 'balance', to: playerAnchor(player), amount: amt, reason: 'company_fraud' }] : []) },
          `${playerName(s, player)} plays Company Fraud: ${rolls.length ? `rolls ${rolls.join(', ')}` : 'holds no office, so rolls nothing'} and skims ${pound(amt)} out of the Company Balance.`,
          player,
        )
      return
    }
    case 'bm_letters_of_introduction':
      cs(g).letters[player] = { phase: s.phase === 'final' ? 'final' : 'london', turn: s.turn }
      g.log(`Player ${player} gains retirement discounts equal to the other players' spouses`)
      return
    case 'bm_scandal_leadenhall_street':
    case 'bm_scandal_in_india': {
      const office = args.office as OfficeId
      if (holderOf(s, office) === null) {
        g.log('The scandal finds nobody in that office')
        return
      }
      g.log(`Scandal! The ${officeName(office)} is forced to vacate without retirement`)
      vacate(g, office, 'supply')
      return
    }
    case 'bm_hiring_preference':
      applyHiringPreference(g, player, args)
      return
    case 'bm_envoy_to_the_mughals': {
      s.elephant = { region: args.region as RegionId, facing: (args.facing ?? null) as RegionId | null }
      const amt = highestOpenOrder(s, s.elephant.region)
      gain(g, player, amt)
      g.log(`Envoy to the Mughals: the Elephant moves to ${s.elephant.region}${s.elephant.facing ? ` facing ${s.elephant.facing}` : ''}; player ${player} takes £${amt}`)
      return
    }
    case 'bm_mercantile_connection':
    case 'bm_diplomatic_connection': {
      const r = cs(g).reroll
      if (r) r.forced = true
      g.log(`${cardName(id)}: the roll must be rerolled with half as many dice`)
      return
    }
  }
}

function applyHiringPreference(g: Game, player: PlayerId, args: Record<string, unknown>): void {
  const st = cs(g)
  let pd = g.s.pending && isHirePending(g.s.pending.kind) ? g.s.pending : null
  if (pd) g.s.pending = null
  else {
    const k = [...st.stash].reverse().findIndex((p) => isHirePending(p.kind))
    if (k >= 0) pd = st.stash.splice(st.stash.length - 1 - k, 1)[0]!
  }
  if (!pd) {
    g.log('Hiring Preference: no hire is under way')
    return
  }
  const orig = pd
  const cand = hiringCandidateFor(g, orig, player, args)
  if (!cand) {
    g.s.pending = orig
    g.log('Hiring Preference: you are no longer a candidate')
    return
  }
  if (pd.kind === 'hiring_consent') pd = { ...pd, kind: 'hiring_pick', player: pd.data.hirer as PlayerId } // the hirer's proposal is overridden
  const handler = MODULES.map((m) => m.handlers['hiring_pick']).find(Boolean)!
  st.hirePref = { player, office: String(pd.data.office ?? '') }
  g.log(`Hiring Preference: player ${pd.player} must choose player ${player}`)
  try {
    handler.apply(g, pd, { type: 'hiring_pick', player: pd.player!, candidate: cand })
  } finally {
    st.hirePref = null
  }
}

function continueOrigin(g: Game, origin: Origin): void {
  if (origin.kind === 'reroll') rerollNext(g)
  else if (origin.kind === 'fraud') fraudNext(g, origin.queue)
}

// ───────────────────────────── reroll window (Mercantile / Diplomatic Connection) ─────────────────────────────
/**
 * Called by a module right after a check that a blackmail card could force to be rerolled.
 *   kind 'trade'  : a President's / firm's Trade roll (Mercantile Connection)
 *   kind 'deploy' : a Commander's Deploy roll (Diplomatic Connection)
 * `dice` = number of dice that were rolled. Returns true when a decision was made pending (the caller must return and wait;
 * it is re-entered after the offer is resolved and then calls takeRerollOutcome()). Returns false when nobody holds the card.
 */
export function offerReroll(g: Game, kind: 'trade' | 'deploy', actor: PlayerId, dice: number): boolean {
  const card = kind === 'trade' ? 'bm_mercantile_connection' : 'bm_diplomatic_connection'
  const holders = g.clockwise(actor).filter((p) => holdsFaceDown(g.s, p, card))
  if (holders.length === 0) return false
  cs(g).reroll = { kind, actor, dice, queue: holders, forced: false, open: true }
  rerollNext(g)
  return true
}
/** After offerReroll() returned true and the offer was resolved: {forced, dice} (dice = half, rounded down; 0 = treat as failure). Null if no window. */
export function takeRerollOutcome(g: Game, kind: 'trade' | 'deploy', actor: PlayerId): { forced: boolean; dice: number } | null {
  const st = cs(g)
  const r = st.reroll
  if (!r || r.open || r.kind !== kind || r.actor !== actor) return null
  st.reroll = null
  return { forced: r.forced, dice: Math.floor(r.dice / 2) }
}
export function rerollWindowOpen(g: Game): boolean {
  return !!cs(g).reroll?.open
}
function rerollNext(g: Game): void {
  const r = cs(g).reroll
  if (!r || !r.open) return
  if (r.forced || r.queue.length === 0) {
    r.open = false
    return
  }
  const next = r.queue.shift()!
  const card = r.kind === 'trade' ? 'bm_mercantile_connection' : 'bm_diplomatic_connection'
  if (!holdsFaceDown(g.s, next, card)) return rerollNext(g)
  g.pend('cards_reroll_offer', next, `Player ${next}: play ${cardName(card)} to force player ${r.actor} to reroll with ${Math.floor(r.dice / 2)} dice?`, { kind: r.kind, actor: r.actor, dice: r.dice, card })
}

// ───────────────────────────── Company Fraud window (start of Revenue) ─────────────────────────────
/** Called when the Revenue phase begins: holders of Company Fraud may play it before anything else happens. */
export function cardsRevenueWindow(g: Game): void {
  const first = g.s.chairman ?? g.s.formerChairman ?? g.s.parliament.pm
  const holders = g.clockwise(first).filter((p) => holdsFaceDown(g.s, p, 'bm_company_fraud') && officesHeldBy(g.s, p).length > 0)
  fraudNext(g, holders)
}
function fraudNext(g: Game, queue: PlayerId[]): void {
  const q = [...queue]
  while (q.length && !(holdsFaceDown(g.s, q[0]!, 'bm_company_fraud') && officesHeldBy(g.s, q[0]!).length > 0)) q.shift()
  if (q.length === 0) return
  const p = q.shift()!
  g.pend('cards_fraud_offer', p, `Player ${p}: play Company Fraud at the start of the Revenue phase?`, { queue: q })
}

// ───────────────────────────── pending handlers ─────────────────────────────
export const blackmailHandlers: Record<string, PendingHandler> = {
  cards_cancel_offer: {
    options(g, p) {
      const out: Action[] = [{ type: 'cancel_blackmail', player: p.player!, cancel: false }]
      if (holdsFaceDown(g.s, p.player!, MAN)) out.unshift({ type: 'cancel_blackmail', player: p.player!, cancel: true })
      return out
    },
    apply(g, p, a) {
      const d = p.data as { player: PlayerId; id: string; args: Record<string, unknown>; queue: PlayerId[]; origin: Origin }
      assert(a.type === 'cancel_blackmail' && typeof a.cancel === 'boolean', 'expected cancel_blackmail true/false')
      const who = p.player!
      if (a.cancel) {
        assert(holdsFaceDown(g.s, who, MAN), 'you do not hold Man on the Inside')
        const pl = g.s.players[who]!
        pl.blackmail.splice(pl.blackmail.findIndex((b) => b.id === MAN && !b.faceUp), 1)
        pl.blackmail.push({ id: MAN, faceUp: true }, { id: d.id, faceUp: true })
        g.log(`Player ${who} cancels ${cardName(d.id)} with Man on the Inside and takes it face up`)
        continueOrigin(g, d.origin)
      } else {
        const rest = d.queue.slice(1).filter((x) => holdsFaceDown(g.s, x, MAN))
        if (rest.length) {
          g.pend('cards_cancel_offer', rest[0]!, `Player ${rest[0]}: cancel ${cardName(d.id)} played by player ${d.player} with Man on the Inside?`, { ...d, queue: rest })
          return
        }
        finishPlay(g, d.player, d.id, d.args, d.origin)
      }
      resumeStash(g)
    },
  },
  cards_reroll_offer: {
    options(g, p) {
      const who = p.player!
      const out: Action[] = [{ type: 'pass_reroll', player: who }]
      if (holdsFaceDown(g.s, who, (p.data as { card: string }).card)) out.push({ type: 'play_reroll', player: who })
      return out
    },
    apply(g, p, a) {
      const who = p.player!
      if (a.type === 'pass_reroll') {
        rerollNext(g)
        return
      }
      assert(a.type === 'play_reroll', 'expected play_reroll or pass_reroll')
      playBlackmail(g, who, (p.data as { card: string }).card, {}, { kind: 'reroll' })
    },
  },
  cards_fraud_offer: {
    options(g, p) {
      const who = p.player!
      const out: Action[] = [{ type: 'pass_fraud', player: who }]
      if (holdsFaceDown(g.s, who, 'bm_company_fraud')) out.push({ type: 'play_fraud', player: who })
      return out
    },
    apply(g, p, a) {
      const who = p.player!
      const queue = (p.data as { queue: PlayerId[] }).queue
      if (a.type === 'pass_fraud') {
        fraudNext(g, queue)
        return
      }
      assert(a.type === 'play_fraud', 'expected play_fraud or pass_fraud')
      playBlackmail(g, who, 'bm_company_fraud', {}, { kind: 'fraud', queue })
    },
  },
}
void faceDown
