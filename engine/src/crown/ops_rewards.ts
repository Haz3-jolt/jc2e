// Company Operation hooks of the Crown: Set Climate (Chairman), the favors a HUMAN earns by serving the Crown in an office (blue "+N" boxes of handbook
// p4, 6, 7, 8, 9), the Crown Military Affairs' officer order, and the bookkeeping of the Crown's transfers.
//
// The ops-core units are not Crown-aware, so this file DECORATES them once at load time (idempotent): `advance` of the chairman / director / shipping / military
// units and the `apply` of the pending handlers listed below get a small wrapper that runs after the original code. Nothing here runs in a game without a Crown.
// Rewards follow the Presidency Operations pattern (pres.ts): mandatory "+N" favors of the named window OPS_REWARD, opened with the event's data.
import { OP_UNITS } from '../ops/index.js'
import { HOME_REGION, ORDER_DEFS, PRESIDENCY_ZONE } from '../data/index.js'
import type { Game } from '../game.js'
import type { PendingHandler } from '../protocol.js'
import type { Action, GameState, OfficeId, PlayerId, Presidency } from '../types.js'
import { PRESIDENCIES } from '../types.js'
import { climateRow } from '../data/crown.js'
import { flipAndSetClimate } from './cards.js'
import { openFavorWindow, registerFavors, takeMods, type FavorCtx } from './favors.js'
import { recordDotMove } from './ops_director.js'
import { recordMilMove } from './ops_military.js'
import { allWritersOf, climateOf, crownHoldsOffice, crownWritersOf, favorCubes, isCrown, isCrownPresidency, isHuman, shipsOf } from './ops_common.js'
import { humanSeats } from './state.js'

export const OPS_REWARD = 'ops_reward'

// ───────────────────────────── the rewards ─────────────────────────────
const ev = (c: FavorCtx, event: string, player: PlayerId): boolean => c.data.event === event && c.data.player === player
const crownZone = (s: GameState, zone: string): boolean => PRESIDENCIES.some((p) => isCrownPresidency(s, p) && PRESIDENCY_ZONE[p] === zone)
/** "no Presidency has 2 or more ships or writers than any other Presidency" */
export function presidenciesBalanced(s: GameState): boolean {
  for (const f of [(p: Presidency) => shipsOf(s, p), (p: Presidency) => allWritersOf(s, p)]) {
    const v = PRESIDENCIES.map(f)
    if (Math.max(...v) - Math.min(...v) >= 2) return false
  }
  return true
}
const minAllocation = (s: GameState): number => climateRow<Record<string, number>>('chairman_allocate_balance_player_chairman', climateOf(s))['minimum_allocation_gbp_to_a_crown_office_for_+1']!

registerFavors([
  // Chairman (p4): "Allocate £3/£4/£5 to a Crown office" +1
  {
    id: 'rw_chairman_allocate_crown_office', text: 'Allocate the printed amount to a Crown office', cost: 1, windows: [OPS_REWARD], mandatory: true,
    available: (c, p) => ev(c, 'allocate', p) && crownHoldsOffice(c.g.s, c.data.office as OfficeId) && Number(c.data.amount) >= minAllocation(c.g.s),
    apply() {},
  },
  // Director of Trade (p6): Special Envoy
  {
    id: 'rw_dot_open_order_crown_home', text: 'Open an order in the home region of a Crown Presidency that has at least one Crown writer', cost: 1, windows: [OPS_REWARD], mandatory: true,
    available(c, p) {
      const s = c.g.s
      if (!ev(c, 'open_order', p) || favorCubes('player_dot_special_envoy', 'open_order_in_home_region_of_crown_presidency_with_crown_writer_cubes', s) === null) return false
      const region = ORDER_DEFS[String(c.data.order)]?.region
      return PRESIDENCIES.some((q) => HOME_REGION[q] === region && isCrownPresidency(s, q) && crownWritersOf(s, q) >= 1)
    },
    cubes: (c) => favorCubes('player_dot_special_envoy', 'open_order_in_home_region_of_crown_presidency_with_crown_writer_cubes', c.g.s) ?? 0,
    apply() {},
  },
  {
    id: 'rw_dot_balanced', text: 'After the office has acted, no Presidency has 2 or more ships or writers than any other Presidency', cost: 1, windows: [OPS_REWARD], mandatory: true,
    available: (c, p) => ev(c, 'dot_done', p) && favorCubes('player_dot_special_envoy', 'no_presidency_has_2_or_more_ships_or_writers_than_any_other_after_office_acted_cubes', c.g.s) !== null && presidenciesBalanced(c.g.s),
    cubes: (c) => favorCubes('player_dot_special_envoy', 'no_presidency_has_2_or_more_ships_or_writers_than_any_other_after_office_acted_cubes', c.g.s) ?? 0,
    apply() {},
  },
  // Governor General (p7)
  {
    id: 'rw_gg_money_to_crown_office', text: 'Add money to a Crown office\'s treasury', cost: 1, windows: [OPS_REWARD], mandatory: true,
    available: (c, p) => ev(c, 'gg_tax', p) && crownHoldsOffice(c.g.s, c.data.to as OfficeId), apply() {},
  },
  {
    id: 'rw_gg_regiment_crown_army', text: 'Place a regiment into an Army associated with a Crown Presidency', cost: 1, windows: [OPS_REWARD], mandatory: true,
    available: (c, p) => ev(c, 'gg_regiment', p) && isCrownPresidency(c.g.s, c.data.army as Presidency), apply() {},
  },
  {
    id: 'rw_gg_ship_crown_sea', text: 'Place a Company ship into a sea zone associated with a Crown Presidency', cost: 1, windows: [OPS_REWARD], mandatory: true,
    available: (c, p) => ev(c, 'gg_ship', p) && crownZone(c.g.s, String(c.data.zone)), apply() {},
  },
  // Manager of Shipping (p8)
  {
    id: 'rw_ms_fit_crown_ship', text: 'Fit a Crown ship', cost: 1, windows: [OPS_REWARD], mandatory: true,
    available: (c, p) => ev(c, 'fit', p) && c.g.s.enterprises[`ship:${c.data.ship}`]?.owner === c.g.s.crown!.seat, apply() {},
  },
  {
    id: 'rw_ms_place_crown_zone', text: 'Place a ship in a Crown Presidency or Crown Superintendent of China', cost: 1, windows: [OPS_REWARD], mandatory: true,
    available: (c, p) => (ev(c, 'fit', p) || ev(c, 'lease', p) || ev(c, 'buy', p)) && (crownZone(c.g.s, String(c.data.zone)) || (c.data.zone === 'china' && crownHoldsOffice(c.g.s, 'superintendent_china'))),
    apply() {},
  },
  // Military Affairs (p9): "Assign the Crown as Commander of an Army when able. This always applies, even if you have no choice."
  {
    id: 'rw_mil_crown_commander', text: 'Assign the Crown as Commander of an Army', cost: 1, windows: [OPS_REWARD], mandatory: true,
    available: (c, p) => ev(c, 'crown_commander', p), apply() {},
  },
])
let seq = 0
function reward(g: Game, event: string, data: Record<string, unknown>): void {
  const s = g.s
  const player = data.player as PlayerId
  if (!s.crown || !isHuman(s, player) || !humanSeats(s).includes(player)) return
  const m = s.crown.memo
  m.opsSeq = (m.opsSeq ?? 0) + 1
  openFavorWindow(g, OPS_REWARD, { key: `${event}:${m.opsSeq}`, data: { event, ...data } })
  takeMods(g, OPS_REWARD)
  void seq
}

// ───────────────────────────── decorating the ops-core units ─────────────────────────────
type After = (g: Game, p: { player: PlayerId | null }, a: Action) => void
function decorateHandler(kind: string, after: After): void {
  for (const u of Object.values(OP_UNITS)) {
    const h = u.handlers[kind] as (PendingHandler & { __crownAfter?: boolean }) | undefined
    if (!h) continue
    if (h.__crownAfter) return
    h.__crownAfter = true
    const orig = h.apply.bind(h)
    h.apply = (g, p, a) => {
      orig(g, p, a)
      if (g.s.crown) after(g, p, a)
    }
    return
  }
  throw new Error(`no ops handler ${kind}`)
}
type Advance = (g: Game) => boolean
function decorateAdvance(id: string, wrap: (orig: Advance) => Advance): void {
  const u = OP_UNITS[id] as { advance: Advance; __crownWrapped?: boolean }
  if (u.__crownWrapped) return
  u.__crownWrapped = true
  u.advance = wrap(u.advance.bind(u))
}

// Chairman: "Set Climate" — the Crown Chairman flips a new AI card before it acts; a player Chairman, after he has finished acting (p4-5).
decorateAdvance('chairman', (orig) => (g) => {
  const s = g.s
  const flip = (): void => {
    if (s.crown!.memo.climateTurn === s.turn) return
    s.crown!.memo.climateTurn = s.turn
    flipAndSetClimate(g)
  }
  const holder = s.offices.chairman.holder
  if (!s.crown || holder === null) return orig(g)
  if (isCrown(s, holder)) flip()
  const done = orig(g)
  if (done && !s.pending && !isCrown(s, holder)) flip()
  return done
})
decorateHandler('ops_chairman_action', (g, _p, a) => {
  if (a.type === 'allocate') reward(g, 'allocate', { player: a.player, office: a.office, amount: a.amount })
})

// Director of Trade / Governor General
decorateAdvance('director', (orig) => (g) => {
  const s = g.s
  const done = orig(g)
  const sub = s.ctx.sub as { crownDone?: boolean }
  if (s.crown && done && !s.pending && !sub.crownDone && !s.offices.governor_general.inPlay) {
    sub.crownDone = true
    const who = s.offices.director_of_trade.holder
    if (who !== null) reward(g, 'dot_done', { player: who })
  }
  return done
})
decorateHandler('ops_director_envoy', (g, _p, a) => {
  if (a.type === 'open_order') reward(g, 'open_order', { player: a.player, order: a.order })
})
decorateHandler('ops_director_transfer', (g, _p, a) => {
  if ((a.type === 'transfer_writer' || a.type === 'transfer_ship') && isCrown(g.s, a.player)) recordDotMove(g, a)
})
decorateHandler('ops_gg_choice', (g, _p, a) => {
  if (a.type === 'tax' && a.to !== 'balance') reward(g, 'gg_tax', { player: a.player, to: a.to })
  else if (a.type === 'regiment') reward(g, 'gg_regiment', { player: a.player, army: a.army })
  else if (a.type === 'ship') reward(g, 'gg_ship', { player: a.player, zone: a.zone })
})

// Manager of Shipping
decorateHandler('ops_shipping_action', (g, _p, a) => {
  if (a.type === 'fit' || a.type === 'lease' || a.type === 'buy') reward(g, a.type, { player: a.player, zone: a.zone, ...(a.type === 'fit' ? { ship: a.ship } : {}) })
})

// Military Affairs
decorateAdvance('military', (orig) => (g) => {
  const s = g.s
  const sub = s.ctx.sub as { crownSnap?: Record<string, PlayerId | null> }
  if (!s.crown) return orig(g)
  if (isCrown(s, s.offices.military_affairs.holder)) {
    // "The Crown will assign player officers first and then Crown officers" (stable partition of the queue)
    const seat = s.crown.seat
    s.officersInTraining = [...s.officersInTraining.filter((o) => o !== seat), ...s.officersInTraining.filter((o) => o === seat)]
  }
  if (!sub.crownSnap) sub.crownSnap = Object.fromEntries(PRESIDENCIES.map((p) => [p, s.armies[p].commander]))
  const done = orig(g)
  const who = s.offices.military_affairs.holder
  for (const p of PRESIDENCIES) {
    const now = s.armies[p].commander
    if (now === s.crown.seat && sub.crownSnap[p] !== now && who !== null) reward(g, 'crown_commander', { player: who, army: p })
    sub.crownSnap[p] = now
  }
  return done
})
decorateHandler('ops_military_transfer', (g, _p, a) => {
  if (a.type === 'transfer' && isCrown(g.s, a.player)) recordMilMove(g, a)
})
