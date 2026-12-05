// Commander: local alliances and the Deploy action (rules p22-23).
import { ALLIANCE_BY_ID, HOME_REGION, REGION_DEFS } from '../data/index.js'
import { Game, assert, illegal } from '../game.js'
import { addBalance, gain, rollCheck, type CheckOutcome } from '../mech/basic.js'
import { offerReroll, takeRerollOutcome } from '../phases/contracts.js'
import { empireStrength, neighbors, openAllOrders } from '../mech/world.js'
import type { PendingHandler } from '../protocol.js'
import type { Action, ArmyPiece, PlayerId, Presidency, RegionId } from '../types.js'
import { REGIONS } from '../types.js'
import { getSub, otherHomeRegions, presidentHolder, presidentOffice, type CmdState, type Sub } from './pres_common.js'
import { formGovernorship, removeFlags } from './region_control.js'
import { crownPresHook } from '../crown/pres_hooks.js'
import { diceWord, effect, moneyBeat, officeAnchor, officeLabel, payout, pieceInfo, piecesLabel, playerName, presName, regionName, trophyWord } from './ops_beats.js'

// ───────────────────────────── queries ─────────────────────────────
export const pieceDice = (pc: ArmyPiece): number => (pc.kind === 'alliance' ? ALLIANCE_BY_ID[pc.id]!.strength : 1)
/** Region strength a Deploy must overcome: tower levels of the whole empire; Company-controlled regions have 0. */
export function deployStrength(g: Game, r: RegionId): number {
  return g.s.regions[r].controlled ? 0 : empireStrength(g.s, r)
}
/** Dice available from ready (non-exhausted) army pieces. */
export function readyDice(g: Game, pres: Presidency): number {
  return g.s.armies[pres].pieces.reduce((n, pc) => n + (pc.exhausted ? 0 : pieceDice(pc)), 0)
}
/** Regions this Presidency's Commander may Deploy to (rules p22), ignoring whether pieces are available. */
export function deployTargets(g: Game, pres: Presidency): RegionId[] {
  const s = g.s
  // A region is associated with a Presidency only once it is Company-controlled by it: until then the home region is a target but opens no neighbours.
  const assoc = REGIONS.filter((r) => s.regions[r].controlled && s.regions[r].presidency === pres)
  const set = new Set<RegionId>([HOME_REGION[pres], ...assoc])
  for (const a of assoc) for (const n of neighbors(a)) set.add(n)
  return REGIONS.filter((r) => {
    if (!set.has(r)) return false
    if (otherHomeRegions(pres).includes(r)) return false
    const rg = s.regions[r]
    if (rg.controlled) {
      if (rg.presidency !== pres) return false
      return rg.unrest > 0 || REGION_DEFS[r].orders.some((o) => s.orders[o]!.closed)
    }
    return true
  })
}
export function feasibleTargets(g: Game, pres: Presidency): RegionId[] {
  const dice = readyDice(g, pres)
  return deployTargets(g, pres).filter((r) => dice - deployStrength(g, r) >= 1)
}
export function unpurchasedAlliances(g: Game, pres: Presidency): string[] {
  return g.s.armies[pres].pieces.filter((pc) => pc.kind === 'alliance' && pc.exhausted).map((pc) => (pc as { id: string }).id)
}
function fundableAlliances(g: Game, pres: Presidency, cmd: CmdState): string[] {
  const holder = presidentHolder(g.s, pres)
  if (holder === null) return []
  const tr = g.s.offices[presidentOffice(pres)].treasury
  return unpurchasedAlliances(g, pres).filter((id) => ALLIANCE_BY_ID[id]!.cost <= tr && !cmd.denied.includes(id))
}
/** Does the Commander have anything useful to do right now? */
export function commanderCanAct(g: Game, pres: Presidency): boolean {
  const army = g.s.armies[pres]
  if (army.commander === null) return false
  const cmd = getSub(g).cmd ?? { stage: 'alliance', denied: [], proposed: null, target: null }
  return fundableAlliances(g, pres, cmd).length > 0 || feasibleTargets(g, pres).length > 0
}

// ───────────────────────────── loot ─────────────────────────────
/** Distribute `cash` of loot (rules p23). `officers[p]` = surviving officers of p; `others` = regiments + alliances used. */
export function divideLoot(cash: number, commander: PlayerId, seating: PlayerId[], officers: Record<number, number>, others: number): { pay: Record<number, number>; bank: number } {
  const pay: Record<number, number> = {}
  let bank = 0
  let left = cash
  const give = (p: PlayerId, n: number) => {
    const k = Math.min(n, left)
    if (k > 0) pay[p] = (pay[p] ?? 0) + k
    left -= k
  }
  while (left > 0) {
    for (const p of seating) {
      if (left <= 0) break
      give(p, (p === commander ? 1 : 0) + (officers[p] ?? 0))
    }
    if (left > 0 && others > 0) {
      const k = Math.min(others, left)
      bank += k
      left -= k
    }
  }
  return { pay, bank }
}

// ───────────────────────────── resolution ─────────────────────────────
/** Exhaust the chosen pieces and roll the Deploy check. The consequences are applied by finishDeploy (after a possible
 *  Diplomatic Connection window, see advanceCommander). */
function startDeploy(g: Game, pres: Presidency, cmd: CmdState, region: RegionId, idx: number[]): void {
  const s = g.s
  const army = s.armies[pres]
  const commander = army.commander!
  assert(Array.isArray(idx) && idx.length > 0 && new Set(idx).size === idx.length, 'choose pieces to exhaust')
  for (const i of idx) assert(Number.isInteger(i) && army.pieces[i] && !army.pieces[i]!.exhausted, `piece ${i} is not ready`)
  const chosen = idx.map((i) => army.pieces[i]!)
  const strength = deployStrength(g, region)
  const dice = chosen.reduce((n, pc) => n + pieceDice(pc), 0)
  assert(dice - strength >= 1, `${dice} dice cannot overcome strength ${strength}`)
  for (const pc of chosen) pc.exhausted = true
  cmd.deploys = (cmd.deploys ?? 0) + 1
  g.log(`Commander (player ${commander}) of ${pres} deploys to ${region}: ${dice} dice − strength ${strength}`)
  const net = dice - strength
  if (g.beatsOn) {
    const who = playerName(s, commander)
    g.beat(
      'deploy_start',
      { player: commander, presidency: pres, region, pieces: idx.map((i) => pieceInfo(g, army.pieces[i]!, i)), grossDice: dice, strength, pool: net },
      `${who}, Commander of ${presName(pres)}, sends ${piecesLabel(g, chosen)} against ${regionName(region)}: ${diceWord(dice)}${strength > 0 ? ` minus ${strength} for the region's strength = ${net}` : ''}`,
      commander,
    )
  }
  const r = rollCheck(g, net)
  deployRollBeat(g, pres, commander, region, net, strength, r, false)
  cmd.dep = { region, pieces: [...idx], dice: net, result: r.result, offered: false }
}

function deployRollBeat(g: Game, pres: Presidency, commander: PlayerId, region: RegionId, pool: number, strength: number, r: CheckOutcome, reroll: boolean): void {
  if (!g.beatsOn) return
  const verdict = r.result === 'success' ? `success, ${regionName(region)} is subdued` : r.result === 'failure' ? 'failure, the army gains nothing' : 'a catastrophic failure, the Commander is removed'
  g.beat(
    'deploy_roll',
    { player: commander, presidency: pres, region, dice: r.rolls, pool, strength, ...(reroll ? { reroll: true } : {}), success: r.result === 'success', result: r.result },
    reroll ? `A connection forces the Commander to roll again with ${diceWord(pool)}: ${verdict}` : `${playerName(g.s, commander)} rolls ${diceWord(pool)} against ${regionName(region)}: ${verdict}`,
    commander,
  )
}
function finishDeploy(g: Game, pres: Presidency, cmd: CmdState): void {
  const s = g.s
  const army = s.armies[pres]
  const commander = army.commander!
  const dep = cmd.dep!
  const region = dep.region
  const chosen = dep.pieces.map((i) => army.pieces[i]!)
  let result = dep.result
  const out = takeRerollOutcome(g, 'deploy', commander)
  if (out?.forced) {
    g.log(`The Commander is forced to reroll the Deploy check with ${out.dice} dice`)
    const r2 = rollCheck(g, out.dice)
    result = r2.result
    deployRollBeat(g, pres, commander, region, out.dice, 0, r2, true)
  }
  cmd.dep = null
  const r = { result }

  // Check for losses: one die per exhausted officer, each 6 removes that officer.
  const lost: ArmyPiece[] = []
  for (const pc of chosen) {
    if (pc.kind !== 'officer') continue
    const d = g.d6()
    if (d === 6) {
      lost.push(pc)
      g.log(`Player ${pc.owner} loses an officer (rolled 6)`)
      army.pieces = army.pieces.filter((x) => x !== pc) // (removed here rather than after the loop so the cinema shows it go; same result)
    }
    if (g.beatsOn)
      g.beat(
        'deploy_loss',
        { player: pc.owner, presidency: pres, region, face: d, lost: d === 6 },
        d === 6 ? `${playerName(s, pc.owner)}'s officer rolls a 6 and is lost in the campaign` : `${playerName(s, pc.owner)}'s officer rolls a ${d} and comes through safely`,
        pc.owner,
      )
  }
  army.pieces = army.pieces.filter((pc) => !lost.includes(pc))
  const survivors = chosen.filter((pc) => !lost.includes(pc))

  if (r.result === 'catastrophe') {
    const pl = s.players[commander]!
    const back = Math.ceil(pl.trophies / 2)
    pl.trophies -= back
    army.commander = null
    g.log(`Catastrophic failure: Commander returns ${back} trophy(ies) and is removed`)
    effect(g, 'commander_removed', `${playerName(s, commander)} is removed as Commander of ${presName(pres)}${back > 0 ? ` and gives back ${trophyWord(back)}` : ''}`, { player: commander, presidency: pres, region, trophiesReturned: back, trophies: pl.trophies }, commander)
    return
  }
  if (r.result === 'failure') {
    effect(g, 'deploy_failed', `The Deploy against ${regionName(region)} fails; the committed pieces stay exhausted`, { player: commander, presidency: pres, region }, commander)
    return
  }

  const rg = s.regions[region]
  const wasControlled = rg.controlled
  crownPresHook(g, 'deploy_success', { player: commander, pres, region, wasControlled, usedCrownOfficer: chosen.some((pc) => pc.kind === 'officer' && pc.owner === s.crown?.seat) })
  // 1. Divide Loot
  const officers: Record<number, number> = {}
  for (const pc of survivors) if (pc.kind === 'officer') officers[pc.owner] = (officers[pc.owner] ?? 0) + 1
  const nOff = Object.values(officers).reduce((a, b) => a + b, 0)
  const others = survivors.filter((pc) => pc.kind !== 'officer').length
  const base = rg.tower * 4 + (rg.loot === 'loot' ? REGION_DEFS[region].lootValue : 0)
  if (s.company.passedLaws.includes('law_treasure_reform')) {
    addBalance(g, base)
    g.log(`Treasure Reform: £${base} of loot goes to the Company Balance`)
    payout(g, `region:${region}`, 'balance', base, 'loot', `Treasure Reform: the £${base} of loot from ${regionName(region)} goes into the Company Balance`, { region, presidency: pres }, commander)
  } else {
    const cash = Math.max(base, nOff + 1)
    const { pay, bank } = divideLoot(cash, commander, g.clockwise(commander), officers, others)
    for (const [p, n] of Object.entries(pay)) gain(g, Number(p), n)
    g.log(`Loot £${cash} from ${region}: ${Object.entries(pay).map(([p, n]) => `player ${p} £${n}`).join(', ')}; £${bank} to the bank`)
    if (g.beatsOn) {
      const entries = Object.entries(pay).map(([p, n]) => ({ player: Number(p), amount: n }))
      const split = entries.map((e) => `${playerName(s, e.player)} £${e.amount}`).join(', ')
      moneyBeat(
        g,
        'payout',
        [...entries.map((e) => ({ from: `region:${region}`, to: `player:${e.player}`, amount: e.amount, reason: 'loot' })), { from: `region:${region}`, to: 'bank', amount: bank, reason: 'loot_to_bank' }],
        `Loot from ${regionName(region)}: £${cash} is divided${split ? ` (${split})` : ''}${bank > 0 ? `; £${bank} goes to the regiments and alliances, i.e. back to the bank` : ''}`,
        { region, presidency: pres, total: cash, split: entries },
        commander,
      )
    }
  }
  // 2. Trophies, remove tower + dome (+ flags)
  const tower = rg.tower
  if (rg.tower > 0) {
    s.players[commander]!.trophies += rg.tower
    g.log(`Commander takes ${rg.tower} trophy(ies)`)
  }
  rg.tower = 0
  if (tower > 0)
    effect(g, 'tower_removed', `${playerName(s, commander)} takes ${trophyWord(tower)} and the ${tower === 1 ? 'tower' : `${tower} tower levels`} of ${regionName(region)} come${tower === 1 ? 's' : ''} down`, { player: commander, region, presidency: pres, towers: tower, trophies: s.players[commander]!.trophies }, commander)
  const flagBefore = rg.flag
  removeFlags(g, region)
  if (flagBefore) effect(g, 'flags_removed', `${regionName(region)} loses its flag${flagBefore.kind === 'capital' ? ' and its empire falls apart' : ''}`, { region, presidency: pres, flag: flagBefore }, commander)
  // 3. Impose Order
  const closedBefore = REGION_DEFS[region].orders.filter((id) => s.orders[id]!.closed)
  const unrestBefore = rg.unrest
  openAllOrders(g, region)
  rg.unrest = 0
  if (closedBefore.length > 0 || unrestBefore > 0)
    effect(g, 'order_imposed', `Order is imposed in ${regionName(region)}${closedBefore.length ? `: ${closedBefore.length} closed order${closedBefore.length === 1 ? '' : 's'} reopen${closedBefore.length === 1 ? 's' : ''}` : ''}${unrestBefore ? `, ${unrestBefore} unrest removed` : ''}`, { region, presidency: pres, opened: closedBefore, unrestRemoved: unrestBefore }, commander)
  // 4. Form Governorship
  if (!wasControlled) {
    formGovernorship(g, region, pres)
    effect(g, 'region_controlled', `${regionName(region)} becomes a Company-controlled region of the ${presName(pres)} Presidency`, { region, presidency: pres, player: commander }, commander)
  } else g.log(`${region}: order imposed`)
  // Elephant redirect
  if (!wasControlled && s.elephant.region === region && s.elephant.facing !== null) {
    s.elephant.facing = null
    g.log('The Elephant now intends to rebel against the Company')
  }
}

// ───────────────────────────── advance ─────────────────────────────
/** Advance the Commander's position; returns true when finished. */
export function advanceCommander(g: Game, sub: Sub): boolean {
  const pres = sub.pres!
  const army = g.s.armies[pres]
  sub.cmd ??= { stage: 'alliance', denied: [], proposed: null, target: null }
  const cmd = sub.cmd
  for (;;) {
    if (army.commander === null || cmd.stage === 'done') return true
    const me = army.commander
    if (cmd.dep) {
      const dep = cmd.dep
      if (!dep.offered) {
        dep.offered = true
        if (offerReroll(g, 'deploy', me, dep.dice)) return false // Diplomatic Connection window
      }
      finishDeploy(g, pres, cmd)
      continue
    }
    if (cmd.stage === 'alliance') {
      const fund = fundableAlliances(g, pres, cmd)
      if (fund.length === 0) {
        cmd.stage = 'deploy'
        continue
      }
      g.pend('pres_alliance', me, `Commander of ${pres}: purchase a local alliance (paid by the President)?`, { pres, options: fund })
      return false
    }
    if (cmd.target === null) {
      const targets = feasibleTargets(g, pres)
      if (targets.length === 0) return true
      g.pend('pres_deploy', me, `Commander of ${pres}: Deploy to which region?`, { pres, targets })
      return false
    }
    g.pend('pres_deploy_pieces', me, `Commander of ${pres}: choose pieces to exhaust against ${cmd.target}`, { pres, target: cmd.target })
    return false
  }
}

/** Representative piece sets (indices into the army) for attacking `region`. */
export function pieceSets(g: Game, pres: Presidency, region: RegionId): number[][] {
  const pieces = g.s.armies[pres].pieces
  const strength = deployStrength(g, region)
  const rank = (pc: ArmyPiece) => (pc.kind === 'regiment' ? 0 : pc.kind === 'alliance' ? 1 : 2)
  const ready = pieces.map((pc, i) => ({ pc, i })).filter((x) => !x.pc.exhausted).sort((a, b) => rank(a.pc) - rank(b.pc) || a.i - b.i)
  const out: number[][] = []
  const seen = new Set<string>()
  const add = (xs: { pc: ArmyPiece; i: number }[]) => {
    const d = xs.reduce((n, x) => n + pieceDice(x.pc), 0)
    if (xs.length === 0 || d - strength < 1) return
    const key = xs.map((x) => x.i).sort((a, b) => a - b).join(',')
    if (seen.has(key)) return
    seen.add(key)
    out.push(xs.map((x) => x.i).sort((a, b) => a - b))
  }
  for (const margin of [1, 2, 3, 5]) {
    const pre: typeof ready = []
    let d = 0
    for (const x of ready) {
      if (d - strength >= margin) break
      pre.push(x)
      d += pieceDice(x.pc)
    }
    add(pre)
  }
  add(ready)
  add(ready.filter((x) => x.pc.kind !== 'officer'))
  // smallest officer-free-first set that includes every alliance and regiment, then officers one by one
  return out
}

// ───────────────────────────── handlers ─────────────────────────────
export const deployHandlers: Record<string, PendingHandler> = {
  pres_alliance: {
    options(g, p) {
      const sub = getSub(g)
      const out: Action[] = fundableAlliances(g, sub.pres!, sub.cmd!).map((id) => ({ type: 'alliance_buy', player: p.player!, id }))
      out.push({ type: 'alliance_done', player: p.player! })
      return out
    },
    apply(g, p, a) {
      const sub = getSub(g)
      const cmd = sub.cmd!
      const pres = sub.pres!
      if (a.type === 'alliance_done') {
        cmd.stage = 'deploy'
        return
      }
      assert(a.type === 'alliance_buy', 'buy an alliance or finish')
      assert(fundableAlliances(g, pres, cmd).includes(a.id), 'that alliance cannot be purchased now')
      cmd.asked = (cmd.asked ?? 0) + 1
      const president = presidentHolder(g.s, pres)!
      if (president === p.player) return buyAlliance(g, pres, a.id)
      cmd.proposed = a.id
      g.pend('pres_alliance_consent', president, `The Commander asks you to fund ${ALLIANCE_BY_ID[a.id]!.name} (£${ALLIANCE_BY_ID[a.id]!.cost})`, { pres, id: a.id, commander: p.player })
    },
  },
  pres_alliance_consent: {
    options(_g, p) {
      return [
        { type: 'alliance_consent', player: p.player!, approve: true },
        { type: 'alliance_consent', player: p.player!, approve: false },
      ]
    },
    apply(g, _p, a) {
      const sub = getSub(g)
      const cmd = sub.cmd!
      assert(a.type === 'alliance_consent' && cmd.proposed, 'consent or refuse')
      const id = cmd.proposed!
      cmd.proposed = null
      if (a.approve) {
        buyAlliance(g, sub.pres!, id)
        crownPresHook(g, 'alliance_consent', { player: _p.player, pres: sub.pres })
      } else {
        cmd.denied.push(id)
        g.log(`The President refuses to fund ${ALLIANCE_BY_ID[id]!.name}`)
        effect(g, 'alliance_refused', `The President of ${presName(sub.pres!)} refuses to pay for ${ALLIANCE_BY_ID[id]!.name}`, { presidency: sub.pres, alliance: id, name: ALLIANCE_BY_ID[id]!.name, player: _p.player }, _p.player)
      }
    },
  },
  pres_deploy: {
    options(g, p) {
      const sub = getSub(g)
      const out: Action[] = feasibleTargets(g, sub.pres!).map((region) => ({ type: 'deploy_target', player: p.player!, region }))
      out.push({ type: 'deploy_stop', player: p.player! })
      return out
    },
    apply(g, _p, a) {
      const sub = getSub(g)
      if (a.type === 'deploy_stop') {
        sub.cmd!.stage = 'done'
        sub.cmd!.target = null
        return
      }
      assert(a.type === 'deploy_target', 'choose a target or stop')
      assert(feasibleTargets(g, sub.pres!).includes(a.region), 'that region cannot be deployed to')
      sub.cmd!.target = a.region
    },
  },
  pres_deploy_pieces: {
    options(g, p) {
      const sub = getSub(g)
      const out: Action[] = pieceSets(g, sub.pres!, sub.cmd!.target!).map((pieces) => ({ type: 'deploy_pieces', player: p.player!, pieces }))
      out.push({ type: 'deploy_back', player: p.player! })
      return out
    },
    apply(g, _p, a) {
      const sub = getSub(g)
      const cmd = sub.cmd!
      if (a.type === 'deploy_back') {
        cmd.target = null
        return
      }
      assert(a.type === 'deploy_pieces', 'choose pieces or go back')
      const region = cmd.target!
      cmd.target = null
      startDeploy(g, sub.pres!, cmd, region, a.pieces)
    },
  },
}
export function buyAlliance(g: Game, pres: Presidency, id: string): void {
  const def = ALLIANCE_BY_ID[id]!
  const off = g.s.offices[presidentOffice(pres)]
  if (off.treasury < def.cost) illegal('the President cannot afford it')
  off.treasury -= def.cost
  const pc = g.s.armies[pres].pieces.find((x) => x.kind === 'alliance' && x.id === id && x.exhausted)!
  pc.exhausted = false
  g.log(`${def.name} purchased for £${def.cost} from the President's treasury`)
  payout(
    g,
    officeAnchor(presidentOffice(pres)),
    'bank',
    def.cost,
    'alliance',
    `${def.name} joins the Army of ${presName(pres)} (strength ${def.strength}) for £${def.cost} from the ${officeLabel(presidentOffice(pres))}'s treasury`,
    { presidency: pres, purchase: { what: 'alliance', alliance: id, name: def.name, strength: def.strength } },
    g.s.armies[pres].commander,
  )
}
