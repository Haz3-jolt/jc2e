// Trade (rules p20-21) and firm trading (rules p40-41): President's Trade action, firm bids/initiative and order filling.
import { HOME_PORT, HOME_REGION, ORDER_DEFS, ORDER_NEIGHBORS, PRESIDENCY_ZONE } from '../data/index.js'
import { Game, assert, illegal } from '../game.js'
import { addBalance, gain, rollCheck, vacate, type CheckOutcome } from '../mech/basic.js'
import { dropOfficeBonus, noteOfficeBonus, offerReroll, takeRerollOutcome } from '../phases/contracts.js'
import { shipsInZone } from '../mech/world.js'
import { revealFirmStrategy } from '../phases/firms_core.js'
import type { PendingHandler } from '../protocol.js'
import { crownPresHook } from '../crown/pres_hooks.js'
import { diceWord, effect, officeAnchor, orderLabel, orderRegion, payout, playerName, presName, regionName } from './ops_beats.js'
import type { Action, PlayerId, Presidency, RegionId } from '../types.js'
import { REGIONS } from '../types.js'
import {
  chairmanSeat, fillsOf, getSub, isPrevFilled, otherHomeRegions, presidentHolder, presidentOffice, pext,
  type FirmBidState, type Sub, type TradeRoll, type TradeState,
} from './pres_common.js'

// ───────────────────────────── queries ─────────────────────────────
export function firmShips(g: Game, p: PlayerId): number {
  return Object.values(g.s.ships).filter((sh) => sh.location === `firm:${p}`).length
}
/** Can the Company (a President) still fill this order this turn? */
export function companyFillable(g: Game, pres: Presidency, id: string): boolean {
  const o = g.s.orders[id]!
  if (o.closed || o.writer !== null) return false
  if (otherHomeRegions(pres).includes(ORDER_DEFS[id]!.region)) return false
  return !pext(g).fills[id]?.company
}
const halfIfFilled = (g: Game, id: string): number => {
  const v = ORDER_DEFS[id]!.value
  return isPrevFilled(g, id) ? Math.floor(v / 2) : v
}
/** Orders the Company could reach within `n` writers starting at the home port, restricted to regions `D`: order -> distance (home port = 0). */
export function reachable(g: Game, pres: Presidency, D: RegionId[], n: number): Map<string, number> {
  const dist = new Map<string, number>()
  const start = HOME_PORT[pres]
  const ok = (id: string) => D.includes(ORDER_DEFS[id]!.region) && companyFillable(g, pres, id)
  if (n < 1 || !ok(start)) return dist
  dist.set(start, 0)
  let frontier = [start]
  while (frontier.length) {
    const next: string[] = []
    for (const id of frontier) {
      const d = dist.get(id)!
      if (d + 1 >= n) continue
      for (const nb of ORDER_NEIGHBORS[id]!) if (!dist.has(nb) && ok(nb)) (dist.set(nb, d + 1), next.push(nb))
    }
    frontier = next
  }
  return dist
}
/** Every legal set of declared regions (always including the home region), affordable with the President's treasury. */
export function validRegionSets(g: Game, pres: Presidency): RegionId[][] {
  const s = g.s
  const n = shipsInZone(s, PRESIDENCY_ZONE[pres])
  const home = HOME_REGION[pres]
  const treasury = s.offices[presidentOffice(pres)].treasury
  const others = REGIONS.filter((r) => r !== home && !otherHomeRegions(pres).includes(r))
  const out: RegionId[][] = []
  for (let mask = 0; mask < 1 << others.length; mask++) {
    const D = [home, ...others.filter((_, i) => mask & (1 << i))]
    if (treasury < D.length) continue // needs (D.length-1) + 1 dice worth of £
    const dist = reachable(g, pres, D, n)
    if (!D.every((r) => [...dist.entries()].some(([id, d]) => ORDER_DEFS[id]!.region === r && d + 1 <= n))) continue
    out.push(D)
  }
  return out
}
/** Why the President cannot Trade now (for the log), or null when there is simply no President / Trade was already done or declined. */
export function tradeBlockReason(g: Game, pres: Presidency): string | null {
  const sub = getSub(g)
  if (presidentHolder(g.s, pres) === null || sub.traded || sub.dead || sub.declined) return null
  const port = HOME_PORT[pres]
  const o = g.s.orders[port]!
  const treasury = g.s.offices[presidentOffice(pres)].treasury
  if (o.closed) return `its home port order (${port}) is closed; a Special Envoy can reopen it`
  if (o.writer !== null || pext(g).fills[port]?.company) return `its home port order (${port}) is already filled`
  if (shipsInZone(g.s, PRESIDENCY_ZONE[pres]) < 1) return 'it has no ship in its sea zone'
  if (treasury < 1) return 'its treasury is empty'
  return 'no order can be reached with its ships and treasury'
}
export function tradeAvailable(g: Game, pres: Presidency): boolean {
  const sub = getSub(g)
  if (presidentHolder(g.s, pres) === null || sub.traded || sub.dead || sub.declined) return false
  return validRegionSets(g, pres).length > 0
}
const setKey = (D: RegionId[]) => [...D].sort().join(',')

// ───────────────────────────── firms ─────────────────────────────
/** Start of a Presidency's Operations: list the associated firms that must reveal their strategy, pay the bid and roll (rules p40). */
export function startFirmBids(g: Game, pres: Presidency): FirmBidState {
  const e = pext(g)
  const queue: PlayerId[] = []
  for (const pl of g.players) {
    const firm = pl.firm
    if (!firm || !firm.strategy || firm.strategy.kind !== 'sail') continue
    if (firm.strategy.zone !== PRESIDENCY_ZONE[pres] || e.firms[pl.id]) continue
    queue.push(pl.id)
  }
  return { queue, cur: null }
}
function firmRollBeat(g: Game, pres: Presidency, p: PlayerId, pool: number, ships: number, rc: CheckOutcome, reroll: boolean): void {
  if (!g.beatsOn) return
  const who = playerName(g.s, p)
  const init = rc.successes > 0 ? ships - rc.successes : null
  const verdict = rc.successes > 0 ? `${rc.successes} hit${rc.successes === 1 ? '' : 's'} against ${ships} ship${ships === 1 ? '' : 's'}: it will fill orders` : 'no hits: it fails to trade'
  g.beat(
    'trade_roll',
    {
      player: p,
      presidency: pres,
      action: 'firm_bid',
      ...(reroll ? { reroll: true } : {}),
      dice: rc.rolls,
      pool,
      spent: reroll ? 0 : pool,
      ships,
      successes: rc.successes,
      initiative: init,
      success: rc.successes > 0,
      result: rc.result,
      ...(reroll ? {} : { flows: [{ from: `firm:${p}`, to: 'bank', amount: pool, reason: 'firm_bid' }] }),
    },
    reroll ? `${who}'s firm rolls its ${presName(pres)} trade check again (${diceWord(pool)}): ${verdict}` : `${who}'s firm bids £${pool} to trade in ${presName(pres)} and rolls ${diceWord(pool)}: ${verdict}`,
    p,
  )
}
/** Roll the queued firm bids one by one; returns false when a Mercantile Connection window is pending (re-enter afterwards). */
export function advanceFirmBids(g: Game, pres: Presidency, fb: FirmBidState): boolean {
  const e = pext(g)
  for (;;) {
    if (!fb.cur) {
      const p = fb.queue.shift()
      if (p === undefined) return true
      const firm = g.s.players[p]!.firm!
      revealFirmStrategy(g, p) // strategy card is turned face up when the firm bids (rules p40)
      const paid = Math.min(firm.strategy!.kind === 'sail' ? firm.strategy!.bid : 0, firm.london)
      firm.london -= paid
      const ships = firmShips(g, p)
      if (ships === 0 || paid === 0) {
        firm.tradeInitiative = null
        e.firms[p] = { pres, init: null, resolved: true }
        g.log(`Firm of player ${p} bids £${paid} in ${pres} and fails to trade`)
        if (g.beatsOn) {
          const who = playerName(g.s, p)
          effect(
            g,
            'firm_no_trade',
            ships === 0 ? `${who}'s firm bids £${paid} for the ${presName(pres)} trade but has no ship in that sea, so it cannot trade` : `${who}'s firm has nothing to bid in ${presName(pres)} and does not trade`,
            { player: p, presidency: pres, bid: paid, ships, ...(paid > 0 ? { flows: [{ from: `firm:${p}`, to: 'bank', amount: paid, reason: 'firm_bid' }] } : {}) },
            p,
          )
        }
        continue
      }
      const rc = rollCheck(g, paid)
      fb.cur = { p, paid, ships, successes: rc.successes, offered: false }
      firmRollBeat(g, pres, p, paid, ships, rc, false)
    }
    const c = fb.cur
    if (!c.offered) {
      c.offered = true
      if (offerReroll(g, 'trade', c.p, c.paid)) return false // Mercantile Connection window
    }
    const out = takeRerollOutcome(g, 'trade', c.p)
    if (out?.forced) {
      g.log(`Firm of player ${c.p} is forced to reroll its Trade check with ${out.dice} dice`)
      const rc2 = rollCheck(g, out.dice)
      c.successes = rc2.successes
      firmRollBeat(g, pres, c.p, out.dice, c.ships, rc2, true)
    }
    const init = c.successes > 0 ? c.ships - c.successes : null
    const firm = g.s.players[c.p]!.firm!
    firm.tradeInitiative = init
    e.firms[c.p] = { pres, init, resolved: init === null }
    g.log(
      init === null
        ? `Firm of player ${c.p} bids £${c.paid} in ${pres} and fails to trade`
        : `Firm of player ${c.p} bids £${c.paid} in ${pres}: ${c.successes} success(es), ${c.ships} ship(s) → initiative ${init}`,
    )
    fb.cur = null
  }
}
/** The firm fills the most valuable connected set of up to (ships+1) orders from its home port (rules p40). */
export function fillFirm(g: Game, pres: Presidency, p: PlayerId): void {
  const e = pext(g)
  const fr = e.firms[p]!
  fr.resolved = true
  const firm = g.s.players[p]!.firm!
  const maxN = firmShips(g, p) + 1
  const eligible = (id: string) =>
    !g.s.orders[id]!.closed && !fillsOf(g, id).firms.includes(p) && !otherHomeRegions(pres).includes(ORDER_DEFS[id]!.region)
  const start = HOME_PORT[pres]
  let best: { sum: number; set: string[] } | null = null
  const seen = new Set<string>()
  let budget = 200000
  const rec = (set: string[]) => {
    if (budget-- <= 0) return
    const key = [...set].sort().join(',')
    if (seen.has(key)) return
    seen.add(key)
    const sum = set.reduce((n, id) => n + halfIfFilled(g, id), 0)
    if (!best || sum > best.sum || (sum === best.sum && (set.length > best.set.length || (set.length === best.set.length && key < [...best.set].sort().join(',')))))
      best = { sum, set }
    if (set.length >= maxN) return
    const cands = new Set<string>()
    for (const id of set) for (const nb of ORDER_NEIGHBORS[id]!) if (!set.includes(nb) && eligible(nb)) cands.add(nb)
    for (const c of [...cands].sort()) rec([...set, c])
  }
  if (eligible(start)) rec([start])
  const b = best as { sum: number; set: string[] } | null
  if (!b) {
    g.log(`Firm of player ${p} cannot fill any order`)
    effect(g, 'firm_no_trade', `${playerName(g.s, p)}'s firm finds no order it can fill in ${presName(pres)}`, { player: p, presidency: pres }, p)
    return
  }
  let total = 0
  const vals = b.set.map((id) => halfIfFilled(g, id))
  for (const v of vals) total += v
  const viBefore = firm.valueIndex
  b.set.forEach((id, k) => {
    fillsOf(g, id).firms.push(p)
    g.s.orders[id]!.filled = true
    firm.india += vals[k]!
    if (g.beatsOn) {
      const who = playerName(g.s, p)
      g.beat(
        'trade_fill',
        {
          player: p,
          presidency: pres,
          order: id,
          region: orderRegion(id),
          value: vals[k]!,
          halved: vals[k]! < ORDER_DEFS[id]!.value,
          token: 'filled',
          n: k + 1,
          of: b.set.length,
          by: 'firm',
          firm: p,
          flows: [{ from: `order:${id}`, to: `firm:${p}`, amount: vals[k]!, reason: 'firm_order' }],
        },
        `${who}'s firm fills ${orderLabel(id)} and earns £${vals[k]!}`,
        p,
      )
    }
  })
  const adv = Math.floor(total / 6)
  firm.valueIndex = Math.min(9, firm.valueIndex + adv)
  if (firm.valueIndex !== viBefore) effect(g, 'firm_value', `${playerName(g.s, p)}'s firm grows more valuable (value ${viBefore} to ${firm.valueIndex})`, { player: p, before: viBefore, after: firm.valueIndex }, p)
  g.log(`Firm of player ${p} fills ${b.set.join(', ')} for £${total} (Value +${adv})`, { orders: b.set, total })
}
/** Resolve every firm that has not yet filled (no successful Company Trade happened first). */
export function settleFirms(g: Game, pres: Presidency): void {
  const e = pext(g)
  const todo = Object.entries(e.firms)
    .filter(([, f]) => f.pres === pres && !f.resolved && f.init !== null)
    .map(([p]) => Number(p))
    .sort((a, b) => e.firms[a]!.init! - e.firms[b]!.init! || chairmanSeat(g, a) - chairmanSeat(g, b))
  for (const p of todo) fillFirm(g, pres, p)
}

// ───────────────────────────── the Trade action ─────────────────────────────
export function startTrade(g: Game, sub: Sub): void {
  sub.trade = { stage: 'regions', regions: [], initiative: 0, queue: [], placed: [], ships: 0, placing: false, owners: [], values: [] }
}
export function placementCandidates(g: Game, pres: Presidency, t: TradeState): string[] {
  const ok = (id: string) => t.regions.includes(ORDER_DEFS[id]!.region) && companyFillable(g, pres, id) && !t.placed.includes(id)
  if (t.placed.length === 0) return ok(HOME_PORT[pres]) ? [HOME_PORT[pres]] : []
  const c = new Set<string>()
  for (const id of t.placed) for (const nb of ORDER_NEIGHBORS[id]!) if (ok(nb)) c.add(nb)
  return [...c].sort()
}
/** Distinct owners of the writers in the Presidency's box (the President chooses whose writer to place); empty when the box is empty. */
export function writerChoices(g: Game, pres: Presidency, t: TradeState): PlayerId[] {
  const box = g.s.writers[pres]
  // a Crown President chooses whose writer goes on which order even when every writer will be placed ("the Crown always places its own writers first")
  const byCrown = g.s.crown !== undefined && presidentHolder(g.s, pres) === g.s.crown.seat
  // only a real choice when some writers will stay in the box (otherwise every writer is placed anyway)
  if (!byCrown && box.length <= t.ships - t.placed.length) return []
  return [...new Set(box)]
}
function placeWriter(g: Game, pres: Presidency, t: TradeState, id: string, owner?: PlayerId): void {
  const box = g.s.writers[pres]
  const value = halfIfFilled(g, id)
  let who: PlayerId | null = null
  if (box.length > 0) {
    const i = owner === undefined ? 0 : box.indexOf(owner)
    assert(i >= 0, `player ${owner} has no writer in the ${pres} box`)
    who = box.splice(i, 1)[0]!
    g.s.orders[id]!.writer = { player: who, presidency: pres }
  } else g.s.orders[id]!.filled = true
  fillsOf(g, id).company = true
  t.placed.push(id)
  t.owners.push(who)
  t.values.push(value)
  if (g.beatsOn) {
    const halved = value < ORDER_DEFS[id]!.value
    const where = orderLabel(id)
    g.beat(
      'trade_fill',
      { player: who, presidency: pres, order: id, region: orderRegion(id), value, halved, token: who === null ? 'filled' : 'writer', n: t.placed.length, of: t.ships, by: 'company' },
      who === null
        ? `The Company fills ${where} (no writer left, so a filled marker is used): worth £${value}${halved ? ' (halved, it was already filled)' : ''}`
        : `${playerName(g.s, who)}'s writer is placed on ${where}: worth £${value}${halved ? ' (halved, it was already filled)' : ''}`,
      who,
    )
  }
}
function finishPlacement(g: Game, pres: Presidency, t: TradeState): void {
  const s = g.s
  const laws = s.company.passedLaws
  const total = t.values.reduce((a, b) => a + b, 0)
  // (one addBalance per order instead of one for the sum, so each order's pay-in is its own moment for the cinema; same result)
  t.placed.forEach((id, k) => {
    const v = t.values[k]!
    addBalance(g, v)
    payout(g, `order:${id}`, 'balance', v, 'order_filled', `${orderLabel(id)} pays £${v} into the Company Balance`, { order: id, region: orderRegion(id), presidency: pres }, t.owners[k] ?? null)
  })
  const pres_ = presidentHolder(s, pres)
  const n = t.placed.length
  let msg = `${pres} Trade fills ${n} order(s) [${t.placed.join(', ')}]: Company Balance +£${total}`
  if (pres_ !== null && n > 0) {
    if (laws.includes('law_trade_regulations')) {
      addBalance(g, n)
      msg += `; President's bonus £${n} to the Company Balance`
      payout(g, 'bank', 'balance', n, 'president_bonus', `Trade Regulations: the President's £${n} for the ${n} order${n === 1 ? '' : 's'} filled goes to the Company Balance instead`, { presidency: pres }, pres_)
    } else {
      gain(g, pres_, n)
      noteOfficeBonus(g, pres_, presidentOffice(pres), n)
      msg += `; President takes £${n}`
      payout(g, 'bank', `player:${pres_}`, n, 'president_bonus', `${playerName(s, pres_)}, President of ${presName(pres)}, takes £${n} (£1 per order filled)`, { presidency: pres, player: pres_ }, pres_)
    }
  }
  const per = 1 + (laws.includes('law_writer_privileges') ? 1 : 0)
  for (const who of t.owners) {
    if (who === null) continue
    if (laws.includes('law_writer_graft_reform')) {
      addBalance(g, 1)
      payout(g, 'bank', 'balance', 1, 'writer_pay', `Writer Graft Reform: ${playerName(s, who)}'s writer's £1 goes to the Company Balance`, { presidency: pres, player: who }, who)
    } else {
      gain(g, who, per)
      payout(g, 'bank', `player:${who}`, per, 'writer_pay', `${playerName(s, who)}'s writer earns £${per}`, { presidency: pres, player: who }, who)
    }
  }
  g.log(msg)
  const crownWriters = t.owners.filter((w) => w !== null && w === s.crown?.seat).length
  if (crownWriters > 0 && pres_ !== null) crownPresHook(g, 'crown_writers', { player: pres_, pres, n: crownWriters })
  t.placing = false
}

/** Advance the Trade action; returns true when it is over (successfully or not). */
export function advanceTrade(g: Game, sub: Sub): boolean {
  const pres = sub.pres!
  const t = sub.trade!
  const president = presidentHolder(g.s, pres)!
  const e = pext(g)
  for (;;) {
    switch (t.stage) {
      case 'regions': {
        const sets = validRegionSets(g, pres)
        if (sets.length === 0) {
          sub.trade = null
          return true
        }
        if (sets.length === 1) {
          t.regions = sets[0]!
          t.stage = 'spend'
          continue
        }
        g.pend('pres_trade_regions', president, `Trade (${pres}): declare the regions you wish to trade in`, { pres })
        return false
      }
      case 'spend':
        g.pend('pres_trade_spend', president, `Trade (${pres}): how much of your treasury do you spend on dice?`, { pres, regions: t.regions })
        return false
      case 'resolve': {
        const roll = t.roll!
        if (!roll.offered) {
          roll.offered = true
          if (offerReroll(g, 'trade', president, roll.dice)) return false // Mercantile Connection window
        }
        const out = takeRerollOutcome(g, 'trade', president)
        let r: TradeRoll = roll
        if (out?.forced) {
          g.log(`The President of ${pres} is forced to reroll the Trade check with ${out.dice} dice`)
          const r2 = rollCheck(g, out.dice)
          r = { dice: out.dice, result: r2.result, successes: r2.successes, offered: true }
          presRollBeat(g, pres, president, t.regions, 0, 0, out.dice, r2, true)
        }
        t.roll = null
        if (r.result === 'catastrophe') {
          g.log(`Trade is a catastrophic failure: the President of ${pres} is removed`)
          dropOfficeBonus(g, president, presidentOffice(pres))
          vacate(g, presidentOffice(pres), 'supply')
          effect(g, 'office_lost', `${playerName(g.s, president)} is removed as President of ${presName(pres)} and the trade is lost`, { player: president, office: presidentOffice(pres), presidency: pres, cause: 'catastrophe' }, president)
          sub.dead = true
          sub.trade = null
          return true
        }
        if (r.result === 'failure') {
          g.log('Trade fails')
          sub.trade = null
          return true
        }
        sub.traded = true
        t.ships = shipsInZone(g.s, PRESIDENCY_ZONE[pres])
        t.initiative = t.ships - r.successes
        t.queue = ['pres', ...Object.entries(e.firms).filter(([, f]) => f.pres === pres && !f.resolved && f.init !== null).map(([x]) => `firm:${x}`)]
        g.log(`Trade succeeds: ${t.ships} ship(s) − ${r.successes} success(es) = initiative ${t.initiative}`)
        t.stage = 'queue'
        continue
      }
      case 'queue': {
        if (t.queue.length === 0) {
          sub.trade = null
          return true
        }
        const init = (en: string) => (en === 'pres' ? t.initiative : e.firms[Number(en.slice(5))]!.init!)
        const min = Math.min(...t.queue.map(init))
        const tied = t.queue.filter((en) => init(en) === min)
        let pick = tied[0]!
        if (tied.length > 1) {
          g.pend('pres_trade_tie', president, `Trade (${pres}): initiative tie at ${min}; choose who fills orders next`, { pres, tied })
          return false
        }
        t.queue = t.queue.filter((x) => x !== pick)
        if (pick === 'pres') {
          t.stage = 'place'
          t.placing = true
          t.placed = []
          t.owners = []
          t.values = []
        } else fillFirm(g, pres, Number(pick.slice(5)))
        continue
      }
      case 'place': {
        const cands = placementCandidates(g, pres, t)
        if (t.placed.length >= t.ships || cands.length === 0) {
          finishPlacement(g, pres, t)
          t.stage = 'queue'
          continue
        }
        if (cands.length === 1 && writerChoices(g, pres, t).length <= 1) {
          placeWriter(g, pres, t, cands[0]!)
          continue
        }
        g.pend('pres_trade_place', president, `Trade (${pres}): place writer ${t.placed.length + 1} of ${t.ships}`, { pres, candidates: cands })
        return false
      }
    }
  }
}

// ───────────────────────────── handlers ─────────────────────────────
/** The President's Trade check as a beat (spend is the £ taken from the treasury for it; 0 for a forced reroll). */
function presRollBeat(g: Game, pres: Presidency, president: PlayerId, regions: RegionId[], spent: number, penalty: number, pool: number, r: CheckOutcome, reroll: boolean): void {
  if (!g.beatsOn) return
  const ships = shipsInZone(g.s, PRESIDENCY_ZONE[pres])
  const init = r.result === 'success' ? ships - r.successes : null
  const who = playerName(g.s, president)
  const where = regions.map(regionName).join(', ')
  const verdict =
    r.result === 'success'
      ? `success: ${r.successes} hit${r.successes === 1 ? '' : 's'} against ${ships} ship${ships === 1 ? '' : 's'}, so the Company can fill up to ${ships} order${ships === 1 ? '' : 's'}`
      : r.result === 'failure'
        ? 'it fails and nothing is traded'
        : 'a catastrophic failure: the President is removed'
  const text = reroll
    ? `A connection forces ${who} to roll the Trade check again with ${diceWord(pool)}: ${verdict}`
    : `${who}, President of ${presName(pres)}, spends £${spent} to trade in ${where}${penalty > 0 ? ` (${diceWord(penalty)} lost to the extra-region penalty)` : ''} and rolls ${diceWord(pool)}: ${verdict}`
  g.beat(
    'trade_roll',
    {
      player: president,
      office: presidentOffice(pres),
      presidency: pres,
      regions,
      ...(reroll ? { reroll: true } : {}),
      dice: r.rolls,
      pool,
      spent,
      penalty,
      ships,
      successes: r.successes,
      initiative: init,
      success: r.result === 'success',
      result: r.result,
      ...(spent > 0 ? { flows: [{ from: officeAnchor(presidentOffice(pres)), to: 'bank', amount: spent, reason: 'trade_dice' }] } : {}),
    },
    text,
    president,
  )
}
function sample(lo: number, hi: number): number[] {
  if (hi - lo + 1 <= 30) return Array.from({ length: hi - lo + 1 }, (_, i) => lo + i)
  const set = new Set([lo, lo + 1, lo + 2, Math.floor((lo + hi) / 2), hi - 2, hi - 1, hi])
  return [...set].filter((x) => x >= lo && x <= hi).sort((a, b) => a - b)
}
function cur(g: Game, stage: TradeState['stage']): { sub: Sub; t: TradeState } {
  const sub = getSub(g)
  assert(sub.trade && sub.trade.stage === stage, 'no such Trade step is pending')
  return { sub, t: sub.trade! }
}
export const tradeHandlers: Record<string, PendingHandler> = {
  pres_trade_regions: {
    options(g, p) {
      const { sub } = cur(g, 'regions')
      const sets = validRegionSets(g, sub.pres!)
      const out: Action[] = sets.map((D) => ({ type: 'trade_regions', player: p.player!, regions: D }))
      out.push({ type: 'trade_cancel', player: p.player! })
      return out
    },
    apply(g, p, a) {
      const { sub, t } = cur(g, 'regions')
      if (a.type === 'trade_cancel') {
        sub.trade = null
        sub.active = null
        return
      }
      assert(a.type === 'trade_regions' && Array.isArray(a.regions), 'declare regions')
      const key = setKey(a.regions as RegionId[])
      const D = validRegionSets(g, sub.pres!).find((x) => setKey(x) === key)
      if (!D) illegal('that set of regions cannot be traded in (home region required; enough ships and open connections needed)')
      t.regions = D
      t.stage = 'spend'
    },
  },
  pres_trade_spend: {
    options(g, p) {
      const { sub, t } = cur(g, 'spend')
      const pen = t.regions.length - 1
      const tr = g.s.offices[presidentOffice(sub.pres!)].treasury
      const out: Action[] = sample(pen + 1, tr).map((amount) => ({ type: 'trade_spend', player: p.player!, amount }))
      out.push({ type: 'trade_cancel', player: p.player! })
      return out
    },
    apply(g, p, a) {
      const { sub, t } = cur(g, 'spend')
      const pres = sub.pres!
      if (a.type === 'trade_cancel') {
        sub.trade = null
        sub.active = null
        return
      }
      assert(a.type === 'trade_spend' && Number.isInteger(a.amount), 'say how much to spend')
      const amount = a.amount as number
      const pen = t.regions.length - 1
      const off = g.s.offices[presidentOffice(pres)]
      assert(amount >= pen + 1, `you need at least ${pen + 1} dice' worth of £ to cover the region penalty`)
      assert(amount <= off.treasury, 'the President cannot afford that')
      off.treasury -= amount
      const dice = amount - pen
      g.log(`President of ${pres} trades in ${t.regions.join(', ')}: spends £${amount} for ${dice} dice`)
      const r = rollCheck(g, dice)
      t.roll = { dice, result: r.result, successes: r.successes, offered: false }
      t.stage = 'resolve'
      presRollBeat(g, pres, p.player!, t.regions, amount, pen, dice, r, false)
    },
  },
  pres_trade_tie: {
    options(g, p) {
      cur(g, 'queue')
      return (p.data.tied as string[]).map((entry) => ({ type: 'trade_tie', player: p.player!, entry }))
    },
    apply(g, p, a) {
      const { t } = cur(g, 'queue')
      assert(a.type === 'trade_tie' && (p.data.tied as string[]).includes(a.entry), 'pick one of the tied entries')
      const pick = a.entry as string
      const pres = getSub(g).pres!
      t.queue = t.queue.filter((x) => x !== pick)
      if (pick === 'pres') {
        t.stage = 'place'
        t.placing = true
        t.placed = []
        t.owners = []
        t.values = []
      } else fillFirm(g, pres, Number(pick.slice(5)))
    },
  },
  pres_trade_place: {
    options(g, p) {
      const { sub, t } = cur(g, 'place')
      const cands = placementCandidates(g, sub.pres!, t)
      const owners = writerChoices(g, sub.pres!, t)
      if (owners.length <= 1) return cands.map((order) => ({ type: 'trade_place', player: p.player!, order }))
      return cands.flatMap((order) => owners.map((writer) => ({ type: 'trade_place', player: p.player!, order, writer })))
    },
    apply(g, p, a) {
      const { sub, t } = cur(g, 'place')
      assert(a.type === 'trade_place', 'place a writer')
      assert(placementCandidates(g, sub.pres!, t).includes(a.order), 'that order cannot take a writer now (must be open, empty, in a declared region and adjacent to a placed writer)')
      placeWriter(g, sub.pres!, t, a.order, a.writer)
    },
  },
}
