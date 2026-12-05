// Shared state + small helpers for the cards module (negotiation, promises, blackmail, prestige).
// Everything persistent lives in s.ext.cards (plain JSON).
import { BLACKMAIL } from '../data/index.js'
import type { Game } from '../game.js'
import type { GameState, Pending, PlayerId } from '../types.js'

export interface CardsState {
  /** blackmail id -> players who may see it face-down (owner consent, 'peek_blackmail'). */
  peek: Record<string, PlayerId[]>
  /** Pending decisions displaced by an interrupt (side-action card play); restored by resumeStash(). */
  stash: Pending[]
  /** Letters of Introduction played: player -> where it applies. */
  letters: Record<number, { phase: 'london' | 'final'; turn: number }>
  /** Hiring Preference being enforced while the hiring handler runs. */
  hirePref: { player: PlayerId; office: string } | null
  /** "Consent for nepotism" promises used: the hirer ignores `guarantor`'s refusal when hiring `office` this turn. */
  nepo: { guarantor: PlayerId; hirer: PlayerId; office: string; turn: number }[]
  /** Personal bonuses (cash) officeholders earned this Company Operation phase (for the officeholder_bonus promise). */
  bonusLedger: { turn: number; player: PlayerId; office: string; amount: number }[]
  /** enterprise id -> turn on which it was transferred away by a Lady Newcome holder (cannot vote that turn). */
  noVote: Record<string, number>
  /** "Cannot activate twice": enterprise id -> {turn, kind} activations recorded by other modules. */
  activated: Record<string, { turn: number; kind: string }[]>
  /** Stock Broker permissions: owner-granted for the turn. */
  broker: { turn: number; players: PlayerId[]; owner?: PlayerId } | null
  /** Open reroll window (Mercantile/Diplomatic Connection). */
  reroll: RerollState | null
  /** A played-and-resolved log (card id, player, turn) for UIs/tests. */
  played: { turn: number; player: PlayerId; id: string }[]
}
export interface RerollState {
  kind: 'trade' | 'deploy'
  actor: PlayerId
  dice: number
  queue: PlayerId[]
  forced: boolean
  open: boolean
}

export function cs(g: Game | GameState): CardsState {
  const s = 's' in g ? (g as Game).s : (g as GameState)
  let c = s.ext.cards as CardsState | undefined
  if (!c) {
    c = { peek: {}, stash: [], letters: {}, hirePref: null, nepo: [], bonusLedger: [], noVote: {}, activated: {}, broker: null, reroll: null, played: [] }
    s.ext.cards = c
  }
  return c
}

/** Spouse text effects never apply to the Crown automaton (Crown Handbook p2: it ignores them but keeps retirement discounts and VP). */
export const has = (s: GameState, p: PlayerId, spouse: string): boolean => !s.players[p]!.isCrown && s.players[p]!.spouses.includes(spouse)
export const ownsPrestige = (s: GameState, p: PlayerId, id: string): boolean => s.enterprises[id]?.owner === p

/** Face-down blackmail card ids held by p. */
export function faceDown(s: GameState, p: PlayerId): string[] {
  return s.players[p]!.blackmail.filter((b) => !b.faceUp).map((b) => b.id)
}
export function holdsFaceDown(s: GameState, p: PlayerId, id: string): boolean {
  return s.players[p]!.blackmail.some((b) => b.id === id && !b.faceUp)
}
export function cardName(id: string): string {
  return BLACKMAIL[id]?.name ?? id
}

/** Can `viewer` see the face of blackmail card `id` (owner, played face-up, or peek consent)? */
export function canSeeBlackmail(s: GameState, viewer: PlayerId, id: string): boolean {
  // London Season Display: the player choosing a card (or a holder of their "take my card" promise) may peek (rules p12)
  if (s.londonDisplay.includes(id)) {
    const pd = s.pending
    if (pd && pd.kind === 'london_prestige') {
      return pd.player === viewer || s.promises.some((c) => c.kind === 'take_london_card' && c.guarantor === pd.player && c.holder === viewer)
    }
    return false
  }
  for (const p of s.players) {
    const b = p.blackmail.find((x) => x.id === id)
    if (!b) continue
    return b.faceUp || p.id === viewer || (cs(s).peek[id] ?? []).includes(viewer)
  }
  return false
}

// ── interrupts ──
/** Ask `player` for a decision even if another decision is pending: the old pending is stashed and restored by resumeStash(). */
export function interrupt(g: Game, kind: string, player: PlayerId | null, prompt: string, data: Record<string, unknown> = {}): void {
  const st = cs(g)
  if (g.s.pending) {
    st.stash.push(g.s.pending)
    g.s.pending = null
  }
  g.pend(kind, player, prompt, data)
}
/** Call at the end of every cards_* pending handler: if nothing else is pending, restore the displaced decision. */
export function resumeStash(g: Game): void {
  const st = cs(g)
  if (!g.s.pending && st.stash.length) g.s.pending = st.stash.pop()!
}
