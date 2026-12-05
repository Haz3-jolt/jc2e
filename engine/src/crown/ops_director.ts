// Director of Trade / Governor General (Crown Handbook p6-7).
// The Crown as Director of Trade: Special Envoy (exactly £3 per action, northernmost closed order of the first AI-card region) and Transfers (priority list
// per climate, two transfers) with their favors. The Crown as Governor General: Govern (required dice per climate) and the result of a success.
// Pending kinds: ops_director_action, ops_director_envoy, ops_director_transfer, ops_gg_action, ops_gg_choice.
import { ORDER_DEFS, PRESIDENCY_ZONE, presidentOf } from '../data/index.js'
import type { Game } from '../game.js'
import { assert } from '../game.js'
import director, { chinaCanOpen, openableOrders } from '../ops/director.js'
import { amounts, shipTokenSupply } from '../ops/ops_helpers.js'
import { regimentSupply } from '../mech/world.js'
import type { Action, GameState, OfficeId, PlayerId, Presidency, RegionId, SeaZone } from '../types.js'
import { PRESIDENCIES } from '../types.js'
import { climateRow } from '../data/crown.js'
import { regionPriority } from './cards.js'
import { tiePresidency, tieRegion } from './choose.js'
import { registerFavor, setMod } from './favors.js'
import { freeChoice, isAsk, registerCrownPolicy, type CrownAsk } from './registry.js'
import {
  allWritersOf, climateOf, crownPresidencies, crownWritersOf, fewestP, favorCubes, isCrownPresidency, isPlayerPresidency, mostP, playerWritersOf, shipsOf,
  tradeRouteLength,
} from './ops_common.js'

type Sub = { transfers?: number; choices?: number; taxed?: RegionId[]; governed?: boolean }
const sub = (s: GameState): Sub => (s.ctx.sub ?? {}) as Sub
const ZONE_PRES: Record<string, Presidency> = { W: 'bombay', S: 'madras', E: 'bengal' }
const zoneOf = (p: Presidency): SeaZone => PRESIDENCY_ZONE[p]

// ───────────────────────────── per-turn memo ─────────────────────────────
interface Move {
  piece: 'writer' | 'ship'
  from: string
  to: string
  /** writer owner / ship name / ship kind */
  who: string
}
interface DotMemo {
  turn: number
  /** next line of the Transfer Priority List to try ("skip any that cannot be performed, stop at the bottom of the list") */
  idx: number
  /** transfers performed this turn (for "players may not undo a previous transfer") */
  moves: Move[]
  /** a favor cancelled all further Special Envoy actions */
  skipEnvoy: boolean
  /** Governor General: result chosen by a favor for the successful Govern of this turn */
  override: 'tax' | 'ship' | 'regiment' | null
}
const freshDot = (turn: number): DotMemo => ({ turn, idx: 0, moves: [], skipEnvoy: false, override: null })
export function readDot(s: GameState): DotMemo {
  const m = s.crown?.memo.dot as DotMemo | undefined
  return m && m.turn === s.turn ? m : freshDot(s.turn)
}
function writeDot(g: Game): DotMemo {
  const c = g.s.crown!
  let m = c.memo.dot as DotMemo | undefined
  if (!m || m.turn !== g.s.turn) m = c.memo.dot = freshDot(g.s.turn)
  return m
}
const moveOf = (a: Action): Move =>
  a.type === 'transfer_writer'
    ? { piece: 'writer', from: a.from, to: a.to, who: String(a.owner) }
    : { piece: 'ship', from: a.from, to: a.to, who: a.kind === 'player' ? String(a.ship) : String(a.kind) }
/** Recorded by ops_rewards after every transfer the Crown Director of Trade performs (its own, or bought by a favor). */
export function recordDotMove(g: Game, a: Action): void {
  writeDot(g).moves.push(moveOf(a))
}
const undoes = (prev: Move[], m: Move): boolean => prev.some((p) => p.piece === m.piece && p.who === m.who && p.from === m.to && p.to === m.from)

// ───────────────────────────── Special Envoy (the Crown is Director of Trade, p6) ─────────────────────────────
const ENVOY_SPEND = 3
registerCrownPolicy('ops_director_action', (c) => {
  const { g, s } = c
  const who = c.seat
  const done = c.options.find((o) => o.type === 'done')
  const m = writeDot(g)
  if (m.skipEnvoy) return done
  const t = s.offices.director_of_trade.treasury
  const forced = c.mods.spend as number | undefined
  if (forced === 0) {
    m.skipEnvoy = true // "optionally skip additional Special Envoy actions"
    return done
  }
  const spend = forced ?? ENVOY_SPEND
  // "northernmost closed order in the first priority region ... not controlled by the Company": with no such order the Crown has no target (it never opens
  // China by itself: that costs a -3 favor), so it does not take the action unless a player explicitly forced an amount.
  if (forced === undefined && envoyTarget(g) === null) return done
  if (spend >= 1 && spend <= t) return { type: 'envoy', player: who, spend }
  return done // "They will skip if £3 is not available"
})
registerFavor({
  id: 'dot_envoy_spend',
  text: 'Force the Crown to spend more or less money on Special Envoy (any amount, zero skips further actions)',
  cost: -1,
  windows: ['ops_director_action'],
  params(c) {
    const t = c.g.s.offices.director_of_trade.treasury
    const dflt = t >= ENVOY_SPEND ? ENVOY_SPEND : 0
    return [0, ...amounts(t)].filter((v, i, a) => a.indexOf(v) === i && v !== dflt).map((spend) => ({ spend }))
  },
  cubes: (c) => favorCubes('crown_dot_special_envoy_rules', 'force_crown_to_spend_more_or_less_cubes', c.g.s) ?? -1,
  apply(c, _p, params) {
    const t = c.g.s.offices.director_of_trade.treasury
    const spend = Number(params.spend)
    assert(Number.isInteger(spend) && spend >= 0 && spend <= t, 'bad Special Envoy amount')
    setMod(c, 'spend', spend)
  },
})

/** The Crown's choice of order: the northernmost closed order of the first region (AI card priority) the Company does not control. */
export function envoyTarget(g: Game): string | null {
  const open = openableOrders(g)
  for (const r of regionPriority(g.s)) {
    const here = open.filter((id) => ORDER_DEFS[id]!.region === r)
    if (here.length) return here.sort((a, b) => ORDER_DEFS[a]!.northRank - ORDER_DEFS[b]!.northRank)[0]!
  }
  return null
}
registerCrownPolicy('ops_director_envoy', (c) => {
  const who = c.seat
  if (c.mods.china && chinaCanOpen(c.g)) return { type: 'open_china', player: who }
  const target = (c.mods.order as string | undefined) ?? envoyTarget(c.g)
  if (target) return { type: 'open_order', player: who, order: target }
  return c.options.find((o) => o.type === 'open_china')
})
registerFavor({
  id: 'dot_target_order',
  text: 'Target a specific order with the Special Envoy',
  cost: -1,
  windows: ['ops_director_envoy'],
  params: (c) => openableOrders(c.g).map((order) => ({ order })),
  apply(c, _p, params) {
    assert(openableOrders(c.g).includes(String(params.order)), 'that order cannot be opened')
    setMod(c, 'order', String(params.order))
  },
})
registerFavor({
  id: 'dot_open_china',
  text: 'Open trade with China',
  cost: -3,
  windows: ['ops_director_envoy'],
  available: (c) => chinaCanOpen(c.g),
  apply(c) {
    setMod(c, 'china', true)
  },
})

// ───────────────────────────── Transfers (p6-7) ─────────────────────────────
type Measure = 'route' | 'ships' | 'crownW' | 'playerW' | 'allW'
type Sel = { m: Measure; ext: 'min' | 'max' } | { owner: 'player' | 'crown' } | 'china'
interface Item {
  piece: 'crownWriter' | 'playerWriter' | 'ship'
  from: Sel
  to: Sel
  /** the printed text of the line (checked against the handbook table by the tests) */
  text: string
}
const shortest = (m: Measure): Sel => ({ m, ext: 'min' })
const longest = (m: Measure): Sel => ({ m, ext: 'max' })
/** Transfer Priority List per climate (handbook p7). */
export const TRANSFER_LISTS: Item[][] = [
  // bull
  [
    { piece: 'crownWriter', from: shortest('route'), to: longest('route'), text: 'A Crown writer from Presidency with shortest trade route to Presidency with longest.' },
    { piece: 'ship', from: shortest('route'), to: longest('route'), text: 'A ship from Presidency with shortest trade route to Presidency with longest.' },
    { piece: 'playerWriter', from: longest('route'), to: shortest('route'), text: 'A player writer from Presidency with longest trade route to Presidency with shortest.' },
  ],
  // stag
  [
    { piece: 'ship', from: shortest('route'), to: longest('route'), text: 'A ship from Presidency with shortest trade route to Presidency with longest.' },
    { piece: 'crownWriter', from: shortest('ships'), to: longest('ships'), text: 'A Crown writer from Presidency with fewest ships to Presidency with most ships.' },
    { piece: 'playerWriter', from: longest('route'), to: shortest('route'), text: 'A player writer from Presidency with longest trade route to Presidency with shortest.' },
  ],
  // lion
  [
    { piece: 'ship', from: shortest('crownW'), to: longest('crownW'), text: 'A ship from Presidency with fewest Crown writers to Presidency with most Crown writers.' },
    { piece: 'crownWriter', from: shortest('ships'), to: longest('ships'), text: 'A Crown writer from Presidency with fewest ships to Presidency with most.' },
    { piece: 'ship', from: shortest('crownW'), to: 'china', text: 'A ship from Presidency with fewest Crown writers to China.' },
    { piece: 'ship', from: longest('playerW'), to: shortest('playerW'), text: 'A ship from Presidency with most player writers to Presidency with the fewest player writers.' },
  ],
  // bear
  [
    { piece: 'ship', from: { owner: 'player' }, to: { owner: 'crown' }, text: 'A ship from player Presidency to Crown Presidency.' },
    { piece: 'crownWriter', from: shortest('ships'), to: longest('ships'), text: 'A Crown writer from Presidency with fewest ships to Presidency with most.' },
    { piece: 'crownWriter', from: { owner: 'player' }, to: { owner: 'crown' }, text: 'A Crown writer from player Presidency to Crown Presidency.' },
  ],
  // peacock (lines 2 and 3 are printed identically)
  [
    { piece: 'crownWriter', from: { owner: 'player' }, to: { owner: 'crown' }, text: 'A Crown writer from player Presidency to Crown Presidency.' },
    { piece: 'ship', from: shortest('crownW'), to: longest('crownW'), text: 'A ship from Presidency with fewest Crown writers to Presidency with most Crown writers.' },
    { piece: 'ship', from: shortest('crownW'), to: longest('crownW'), text: 'A ship from Presidency with fewest Crown writers to Presidency with most Crown writers.' },
    { piece: 'playerWriter', from: { owner: 'player' }, to: { owner: 'crown' }, text: 'A player writer from player Presidency to Crown Presidency.' },
  ],
]
const measureOf = (s: GameState, m: Measure, p: Presidency): number =>
  m === 'route' ? tradeRouteLength(s, p) : m === 'ships' ? shipsOf(s, p) : m === 'crownW' ? crownWritersOf(s, p) : m === 'playerW' ? playerWritersOf(s, p) : allWritersOf(s, p)
/** Presidencies a selector designates: "fewest/shortest" = tied for the minimum (zero included), "most/longest" = tied for the maximum (at least 1), over all three Presidencies. */
export function selectPresidencies(s: GameState, sel: Sel): Presidency[] {
  if (sel === 'china') return []
  if ('owner' in sel) return PRESIDENCIES.filter((p) => (sel.owner === 'crown' ? isCrownPresidency(s, p) : isPlayerPresidency(s, p)))
  return sel.ext === 'min' ? fewestP(s, (p) => measureOf(s, sel.m, p)) : mostP(s, (p) => measureOf(s, sel.m, p))
}
/** Rank of a ship for transfer: "Company ships, then non-fatigued ships, then Crown ships, then player ships" (lower = preferred; the example on p6 fixes the reading). */
function shipRank(s: GameState, a: Action): [number, number, number, number] {
  if (a.kind === 'company') return [0, 0, 0, 0]
  if (a.kind === 'extra') return [0, 0, 0, 1]
  const sh = s.ships[a.ship]!
  const owner = s.enterprises[`ship:${a.ship}`]?.owner
  return [1, sh.fatigued ? 1 : 0, owner === s.crown!.seat ? 0 : 1, 0]
}
const cmpRank = (x: number[], y: number[]): number => {
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i]! - y[i]!
  return 0
}

/** Solve one line of the list against the legal transfers: the action (or a free choice between equivalent actions), or null when it cannot be performed. */
export function solveTransferItem(s: GameState, item: Item, legal: Action[]): Action | CrownAsk | null {
  const crown = s.crown!.seat
  const humans = s.crown!.humans
  const fromSet = selectPresidencies(s, item.from)
  const toIsChina = item.to === 'china'
  const toSet = selectPresidencies(s, item.to)
  let cands: Action[]
  if (item.piece === 'ship') cands = legal.filter((a) => a.type === 'transfer_ship' && a.from !== 'china')
  else
    cands = legal.filter(
      (a) => a.type === 'transfer_writer' && (item.piece === 'crownWriter' ? a.owner === crown : humans.includes(a.owner)),
    )
  const fromP = (a: Action): Presidency | undefined => (item.piece === 'ship' ? ZONE_PRES[a.from] : (a.from as Presidency))
  const toP = (a: Action): Presidency | undefined => (item.piece === 'ship' ? (a.to === 'china' ? undefined : ZONE_PRES[a.to]) : (a.to as Presidency))
  cands = cands.filter((a) => {
    const f = fromP(a)
    if (!f || !fromSet.includes(f)) return false
    if (toIsChina) return a.to === 'china'
    const t = toP(a)
    return !!t && t !== f && toSet.includes(t)
  })
  if (!cands.length) return null
  // "use AI card's arrows to break ties, determining the location from which the transfer occurs first"
  const from = tiePresidency(s, [...new Set(cands.map((a) => fromP(a)!))])!
  cands = cands.filter((a) => fromP(a) === from)
  if (!toIsChina) {
    const to = tiePresidency(s, [...new Set(cands.map((a) => toP(a)!))])!
    cands = cands.filter((a) => toP(a) === to)
  }
  if (item.piece === 'ship') {
    let best = cands[0]!
    for (const a of cands) if (cmpRank(shipRank(s, a), shipRank(s, best)) < 0) best = a
    const bestRank = shipRank(s, best)
    cands = cands.filter((a) => cmpRank(shipRank(s, a), bestRank) === 0)
    // equally ranked ships of different owners (two-player): the Button holder / soloist chooses; the same owner's ships are interchangeable
    const byOwner = new Map<string, Action>()
    for (const a of cands) byOwner.set(a.kind === 'player' ? String(s.enterprises[`ship:${a.ship}`]?.owner) : a.kind, byOwner.get(a.kind === 'player' ? String(s.enterprises[`ship:${a.ship}`]?.owner) : a.kind) ?? a)
    return freeChoice([...byOwner.values()])!
  }
  // writers: several human owners (two-player) = free choice
  const byOwner = new Map<number, Action>()
  for (const a of cands) if (!byOwner.has(a.owner)) byOwner.set(a.owner, a)
  return freeChoice([...byOwner.values()])!
}
registerCrownPolicy('ops_director_transfer', (c) => {
  const { g, s } = c
  const m = writeDot(g)
  const done = c.options.find((o) => o.type === 'done')
  if ((sub(s).transfers ?? 0) >= 2) return done // favors used some of the two transfers
  const legal = c.options.filter((o) => o.type !== 'done')
  const list = TRANSFER_LISTS[climateOf(s)]!
  while (m.idx < list.length) {
    const item = list[m.idx++]!
    const r = solveTransferItem(s, item, legal)
    if (r) return isAsk(r) ? r : { ...r, player: c.seat }
  }
  return done
})
registerFavor({
  id: 'dot_prevent_transfer',
  text: 'Prevent a Director of Trade transfer (counts as one of the Crown\'s two)',
  cost: -1,
  windows: ['ops_director_transfer'],
  available: (c) => (sub(c.g.s).transfers ?? 0) < 2,
  apply(c) {
    sub(c.g.s).transfers = (sub(c.g.s).transfers ?? 0) + 1
    c.g.log('A transfer of the Crown Director of Trade is prevented')
  },
})
registerFavor({
  id: 'dot_choose_transfer',
  text: 'Transfer 1 writer/ship to a Presidency/sea zone of your choice (counts as one of the Crown\'s two)',
  cost: -2,
  windows: ['ops_director_transfer'],
  available: (c) => (sub(c.g.s).transfers ?? 0) < 2,
  params(c) {
    const prev = readDot(c.g.s).moves
    const legal = director.handlers.ops_director_transfer!.options(c.g, c.pending!)
    return legal
      .filter((a) => a.type !== 'done' && !undoes(prev, moveOf(a)))
      .map((a) => {
        const { player: _pl, ...rest } = a
        void _pl
        return rest
      })
  },
  apply(c, _p, params) {
    assert(c.pending, 'no transfer is pending')
    const a = { ...params, player: c.pending.player! } as Action
    director.handlers.ops_director_transfer!.apply(c.g, c.pending, a) // (the move is recorded by the handler decoration in ops_rewards)
  },
})

// ───────────────────────────── Governor General: Govern (p7) ─────────────────────────────
const requiredDice = (s: GameState): number => climateRow<{ required_dice: number }>('governor_general_govern_dice', climateOf(s)).required_dice
type GovResult = 'tax' | 'ship' | 'regiment'
const defaultResult = (s: GameState): GovResult => {
  const t = climateRow<{ result: string }>('governor_general_govern_result', climateOf(s)).result
  return t.startsWith('Tax') ? 'tax' : t.startsWith('Build') ? 'ship' : 'regiment'
}
registerCrownPolicy('ops_gg_action', (c) => {
  const s = c.s
  const need = Math.max(1, requiredDice(s) + (Number(c.mods.dice) || 0))
  if (s.offices.governor_general.treasury >= need) return { type: 'govern', player: c.seat, spend: need }
  return c.options.find((o) => o.type === 'done')
})
registerFavor({
  id: 'gg_dice',
  text: 'Increase or decrease the number of dice the Crown Governor General must roll by 1',
  cost: -1,
  windows: ['ops_gg_action'],
  params(c) {
    const s = c.g.s
    const base = requiredDice(s) + (Number(c.mods.dice) || 0)
    return [1, ...(base - 1 >= 1 ? [-1] : [])].map((delta) => ({ delta }))
  },
  apply(c, _p, params) {
    const d = Number(params.delta)
    assert(d === 1 || d === -1, 'delta is +1 or -1')
    setMod(c, 'dice', (Number(c.mods.dice) || 0) + d)
  },
})

/** Where the Crown puts a Tax (p7): "adding funds evenly among Crown Presidencies, then remainder to Company Balance" (each Tax choice is £2). */
export function taxTarget(s: GameState, doneBefore: number, total: number): OfficeId | 'balance' {
  const order = tieOrder(s, crownPresidencies(s))
  const k = order.length
  if (k === 0) return 'balance'
  const per = Math.floor(total / k)
  return doneBefore < per * k ? presidentOf(order[doneBefore % k]!) : 'balance'
}
const tieOrder = (s: GameState, ps: Presidency[]): Presidency[] => {
  const out: Presidency[] = []
  const rest = [...ps]
  while (rest.length) {
    const p = tiePresidency(s, rest)!
    out.push(p)
    rest.splice(rest.indexOf(p), 1)
  }
  return out
}
registerCrownPolicy('ops_gg_choice', (c) => {
  const { s, options } = c
  const who: PlayerId = c.seat
  const sb = sub(s)
  const left = sb.choices ?? 1
  const m = readDot(s)
  const want = (m.override ?? defaultResult(s)) as GovResult
  const order: GovResult[] = [want, ...(['tax', 'regiment', 'ship'] as GovResult[]).filter((r) => r !== want)]
  for (const r of order) {
    if (r === 'tax') {
      const taxed = sb.taxed ?? []
      const regions = options.filter((o) => o.type === 'tax')
      if (!regions.length) continue
      const to = taxTarget(s, taxed.length, taxed.length + left)
      const avail = [...new Set(regions.filter((o) => o.to === to).map((o) => o.region as RegionId))]
      const region = tieRegion(s, avail)
      if (region) return { type: 'tax', player: who, to, region }
    } else if (r === 'ship') {
      const zones = options.filter((o) => o.type === 'ship').map((o) => o.zone)
      const p = tiePresidency(s, PRESIDENCIES.filter((q) => zones.includes(zoneOf(q))))
      if (p) return { type: 'ship', player: who, zone: zoneOf(p) }
    } else {
      const armies = options.filter((o) => o.type === 'regiment').map((o) => o.army as Presidency)
      const p = tiePresidency(s, armies)
      if (p) return { type: 'regiment', player: who, army: p }
    }
  }
  return undefined
})
registerFavor({
  id: 'gg_result',
  text: 'Choose a different result for a successful Govern action',
  cost: -2,
  windows: ['ops_gg_choice'],
  params(c) {
    const s = c.g.s
    const cur = readDot(s).override ?? defaultResult(s)
    const out: GovResult[] = ['tax']
    if (shipTokenSupply(s) > 0) out.push('ship')
    if (regimentSupply(s) > 0) out.push('regiment')
    return out.filter((r) => r !== cur).map((result) => ({ result }))
  },
  apply(c, _p, params) {
    const r = String(params.result) as GovResult
    assert(['tax', 'ship', 'regiment'].includes(r), 'tax, ship or regiment')
    writeDot(c.g).override = r
  },
})
