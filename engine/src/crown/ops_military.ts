// Military Affairs (Crown Handbook p9): Army transfers, assigning Officers-in-Training, appointing Commanders, and the favors.
// Pending kinds: ops_military_transfer, ops_military_assign, ops_military_commander.
import { assert } from '../game.js'
import type { Game } from '../game.js'
import military from '../ops/military.js'
import type { Action, GameState, PlayerId, Presidency } from '../types.js'
import { PRESIDENCIES } from '../types.js'
import { tiePresidency } from './choose.js'
import { registerFavor, setMod } from './favors.js'
import { freeChoice, registerCrownPolicy } from './registry.js'
import {
  BEAR, BULL, LION, climateOf, createsCrownEquality, createsCrownMajority, crownIsCommander, fewestP, hasCrownGovernor, isCrownPresidency, isPlayerPresidency, keepsCrownMajority, mostP,
  playerIsCommander, shipsOf,
} from './ops_common.js'

type Sub = { transfers?: number }
const sub = (s: GameState): Sub => (s.ctx.sub ?? {}) as Sub

// ───────────────────────────── per-turn memo: the transfers made so far ("skipping any transfer that undoes a previous transfer from this turn") ─────────────────────────────
interface MilMemo {
  turn: number
  moves: { piece: string; from: string; to: string }[]
}
export function readMil(s: GameState): MilMemo {
  const m = s.crown?.memo.military as MilMemo | undefined
  return m && m.turn === s.turn ? m : { turn: s.turn, moves: [] }
}
const pieceKey = (a: Action): string => (a.kind === 'regiment' ? 'regiment' : `officer:${a.owner}`)
/** Recorded (by ops_rewards) after every transfer made while the Crown is Military Affairs. */
export function recordMilMove(g: Game, a: Action): void {
  const c = g.s.crown!
  let m = c.memo.military as MilMemo | undefined
  if (!m || m.turn !== g.s.turn) m = c.memo.military = { turn: g.s.turn, moves: [] }
  m.moves.push({ piece: pieceKey(a), from: a.from, to: a.to })
}

// ───────────────────────────── Transfers ─────────────────────────────
/** "Transfer Priority" (p9): the Armies a piece is taken from / sent to, per climate. */
export function transferSets(s: GameState): { from: Presidency[]; to: Presidency[] } {
  const all = [...PRESIDENCIES]
  switch (climateOf(s)) {
    case BULL:
    case 1: // stag: Player Presidency's Army to a Crown Presidency's Army
      return { from: all.filter((p) => isPlayerPresidency(s, p)), to: all.filter((p) => isCrownPresidency(s, p)) }
    case LION: // Army of the Presidency with the fewest ships to the Army of the Presidency with the most ships
      return { from: fewestP(s, (p) => shipsOf(s, p)), to: mostP(s, (p) => shipsOf(s, p)) }
    default: // bear, peacock: Army where a player is Commander to an Army where the Crown is Commander
      return { from: all.filter((p) => playerIsCommander(s, p)), to: all.filter((p) => crownIsCommander(s, p)) }
  }
}
/** One attempt of the Crown's transfer: regiments first, then Crown officers, then player officers. */
export function solveArmyTransfer(s: GameState, legal: Action[]): Action | ReturnType<typeof freeChoice> | null {
  const crown = s.crown!.seat
  const humans = s.crown!.humans
  const prev = readMil(s).moves
  const sets = transferSets(s)
  const kinds: ((a: Action) => boolean)[] = [
    (a) => a.kind === 'regiment',
    (a) => a.kind === 'officer' && a.owner === crown,
    (a) => a.kind === 'officer' && humans.includes(a.owner),
  ]
  for (const isKind of kinds) {
    let cands = legal.filter(
      (a) => a.type === 'transfer' && isKind(a) && sets.from.includes(a.from) && sets.to.includes(a.to) && a.from !== a.to && !prev.some((m) => m.piece === pieceKey(a) && m.from === a.to && m.to === a.from),
    )
    if (!cands.length) continue
    const from = tiePresidency(s, [...new Set(cands.map((a) => a.from as Presidency))])!
    cands = cands.filter((a) => a.from === from)
    const to = tiePresidency(s, [...new Set(cands.map((a) => a.to as Presidency))])!
    cands = cands.filter((a) => a.to === to)
    const byOwner = new Map<string, Action>() // two human officers of different players: free choice
    for (const a of cands) if (!byOwner.has(String(a.owner))) byOwner.set(String(a.owner), a)
    return freeChoice([...byOwner.values()])!
  }
  return null
}
registerCrownPolicy('ops_military_transfer', (c) => {
  const skip = c.options.find((o) => o.type === 'skip')
  if ((sub(c.s).transfers ?? 0) >= 2) return skip
  const r = solveArmyTransfer(c.s, c.options)
  if (!r) return skip // "skipping any transfer that cannot be completed"
  return 'ask' in (r as object) ? (r as ReturnType<typeof freeChoice>) : { ...(r as Action), player: c.seat }
})
registerFavor({
  id: 'mil_transfer_choice',
  text: 'Transfer 1 officer or regiment from a Presidency to another Presidency (counts as one of the Crown\'s two transfers)',
  cost: -1,
  windows: ['ops_military_transfer'],
  available: (c) => (sub(c.g.s).transfers ?? 0) < 2,
  params: (c) =>
    military.handlers.ops_military_transfer!.options(c.g, c.pending!)
      .filter((a) => a.type === 'transfer')
      .map((a) => {
        const { player: _p, ...rest } = a
        void _p
        return rest
      }),
  apply(c, _p, params) {
    assert(c.pending, 'no transfer is pending')
    military.handlers.ops_military_transfer!.apply(c.g, c.pending, { ...params, player: c.pending.player! } as Action)
  },
})
registerFavor({
  id: 'mil_prevent_transfer',
  text: 'Prevent any transfer from happening this round (counts as one of the Crown\'s two transfers)',
  cost: -1,
  windows: ['ops_military_transfer'],
  available: (c) => (sub(c.g.s).transfers ?? 0) < 2,
  apply(c) {
    sub(c.g.s).transfers = (sub(c.g.s).transfers ?? 0) + 1
    c.g.log('A transfer of the Crown Military Affairs is prevented')
  },
})

// ───────────────────────────── Assign Officers ─────────────────────────────
type Step = (s: GameState, cands: Presidency[], owner: PlayerId) => Presidency[]
const pred = (f: (s: GameState, p: Presidency, owner: PlayerId) => boolean): Step => (s, cands, owner) => cands.filter((p) => f(s, p, owner))
const crownPres: Step = pred((s, p) => isCrownPresidency(s, p))
const mostShips: Step = (s, cands) => mostP(s, (p) => shipsOf(s, p), cands)
const crownGov: Step = pred((s, p) => hasCrownGovernor(s, p))
const newMajority: Step = pred((s, p, o) => createsCrownMajority(s, p, o))
const equality: Step = pred((s, p, o) => createsCrownEquality(s, p, o))
const keepMajority: Step = pred((s, p, o) => keepsCrownMajority(s, p, o))
const crownCmd: Step = pred((s, p) => crownIsCommander(s, p))
/** The two priority lists of p9 (left: bull, stag, lion; right: bear, peacock). Each step that can be applied narrows the candidates. */
export const ASSIGN_LISTS: Step[][] = [
  [crownPres, mostShips, crownGov, newMajority, equality, keepMajority, crownCmd],
  [newMajority, equality, keepMajority, crownGov, crownCmd, crownPres, mostShips],
]
export function assignTarget(s: GameState, owner: PlayerId, forced?: Presidency): Presidency {
  if (forced) return forced
  const list = ASSIGN_LISTS[climateOf(s) >= BEAR ? 1 : 0]!
  let cands: Presidency[] = [...PRESIDENCIES]
  for (const step of list) {
    const r = step(s, cands, owner)
    if (r.length) cands = r
    if (cands.length === 1) break
  }
  return tiePresidency(s, cands)! // "break the tie with the black arrow, then the white arrow"
}
registerCrownPolicy('ops_military_assign', (c) => {
  const owner = (c.pending.data as { owner: PlayerId }).owner
  const army = assignTarget(c.s, owner, c.mods.army as Presidency | undefined)
  return { type: 'assign', player: c.seat, army }
})
registerFavor({
  id: 'mil_assign_choice',
  text: 'Assign 1 officer to a Presidency of your choice',
  cost: -1,
  windows: ['ops_military_assign'],
  params: () => PRESIDENCIES.map((army) => ({ army })),
  apply(c, _p, params) {
    assert(PRESIDENCIES.includes(params.army as Presidency), 'a Presidency')
    setMod(c, 'army', params.army)
  },
})

// ───────────────────────────── Commanders ─────────────────────────────
// "If there is more than one eligible officer to become a Commander, Crown will choose their own officer."
registerCrownPolicy('ops_military_commander', (c) => {
  const mine = c.options.find((o) => o.type === 'appoint' && o.who === c.seat)
  if (mine) return mine
  return freeChoice(c.options.filter((o) => o.type === 'appoint')) // two humans tie (two-player): the Button holder chooses
})
