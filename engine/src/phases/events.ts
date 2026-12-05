// VII. Events in India (rules p28-33): storm die, storms, then one event per the number on the die.
import { EVENT_TILES, ORDER_DEFS, ORDER_NEIGHBORS, REGION_DEFS, type EventTileDef } from '../data/index.js'
import type { Game } from '../game.js'
import { gain } from '../mech/basic.js'
import {
  addTowerLevel,
  capitalOf,
  isDominated,
  isSovereign,
  empireStrength,
  openAllOrders,
  openOrderById,
  towerOf,
} from '../mech/world.js'
import { playerName } from '../beats.js'
import type { PhaseModule } from '../protocol.js'
import type { RegionId } from '../types.js'
import { advanceAttacks, attackHandlers, attackStrength, evctx, resolveAttackOnCompanyAuto, type Attack, type EvCtx } from './events_attack.js'
import {
  changeTower,
  closeAllOpenIn,
  conquer,
  ebeat,
  marchElephant,
  normalizeElephant,
  regionsForZones,
  resolveStorms,
  rname,
  rollStormFace,
  setTower,
  stormBeat,
  stripFlag,
  tidyEmpires,
  topStackRegion,
  turmoilIn,
} from './events_core.js'
import { finishPhase } from './flow.js'

export { marchElephant, loseRegionImpl as loseRegionEvents } from './events_core.js'
export { resolveAttackOnCompany, resolveAttackOnCompanyAuto } from './events_attack.js'
export { turmoilIn as resolveTurmoil } from './events_core.js'

// ───────────────────────────── individual events ─────────────────────────────
function windfall(g: Game, loc: RegionId, amount: number): void {
  const s = g.s
  const regs = [loc, ...REGION_DEFS[loc].neighborsClockwise]
  const got: Record<number, number> = {}
  const paidOrders: Record<number, string[]> = {}
  for (const r of regs) {
    for (const id of REGION_DEFS[r].orders) {
      const w = s.orders[id]!.writer
      if (w) {
        got[w.player] = (got[w.player] ?? 0) + amount
        ;(paidOrders[w.player] ??= []).push(id)
      }
    }
  }
  for (const [p, n] of Object.entries(got)) {
    gain(g, Number(p), n)
    g.log(`Windfall around ${rname(loc)}: player ${p} takes £${n}`)
    if (g.beatsOn) {
      const ids = paidOrders[Number(p)]!
      ebeat(g, 'windfall', { region: loc, regions: regs, perOrder: amount, player: Number(p), orders: ids, total: n, flows: ids.map((id) => ({ from: `order:${id}`, to: `player:${p}`, amount: amount, reason: 'windfall' })) }, `Windfall around ${rname(loc)}: ${playerName(s, Number(p))} has ${ids.length} writer${ids.length === 1 ? '' : 's'} there and collects £${n} (£${amount} each).`)
    }
  }
  if (Object.keys(got).length === 0) {
    g.log(`Windfall around ${rname(loc)}: no writers`)
    ebeat(g, 'windfall', { region: loc, regions: regs, perOrder: amount, player: null, orders: [], total: 0 }, `Windfall around ${rname(loc)}: no writers are there, so nobody is paid.`)
  }
}

/** Rebellion of a dominated region against its capital (no Company involved). Returns true when it succeeded. */
function rebellion(g: Game, t: RegionId, mod: number): boolean {
  const s = g.s
  const cap = capitalOf(s, t)
  const att = towerOf(s, t) + mod
  const def = towerOf(s, cap)
  g.log(`Rebellion of ${rname(t)} against ${rname(cap)}: ${att} vs ${def}`)
  if (g.beatsOn) {
    ebeat(
      g,
      'rebellion',
      { kind: 'dominated', region: t, capital: cap, modifier: mod, attack: att, defense: def, success: att > def },
      `${rname(t)} rebels against its overlord ${rname(cap)}: rebel strength ${att} against ${def}. ${att > def ? 'The rebellion succeeds!' : 'The rebellion fails.'}`,
    )
  }
  if (att > def) {
    s.regions[t].flag = null
    g.log(`${rname(t)} is sovereign again`)
    ebeat(g, 'region_change', { region: t, what: 'sovereign_again', capital: cap }, `${rname(t)} is sovereign again.`)
    closeAllOpenIn(g, t, 'rebellion_fell')
    tidyEmpires(g)
    return true
  }
  changeTower(g, cap, -1, 'rebellion_failed')
  g.log(`The rebellion fails: ${rname(cap)} loses a tower level`)
  return false
}

function peace(g: Game, tile: EventTileDef): void {
  const s = g.s
  normalizeElephant(g, tile.shape)
  const e = s.elephant
  const opened: string[] = []
  const noteOpen = (id: string): void => {
    if (s.orders[id]!.closed && !opened.includes(id)) opened.push(id)
  }
  if (e.facing === null) {
    g.log(`Peace within ${rname(e.region)}: all orders open, unrest removed`)
    for (const id of REGION_DEFS[e.region].orders) noteOpen(id)
    openAllOrders(g, e.region)
    const unrest = s.regions[e.region].unrest
    s.regions[e.region].unrest = 0
    ebeat(
      g,
      'peace',
      { region: e.region, facing: null, opened, unrestRemoved: unrest },
      `Peace within ${rname(e.region)}: ${opened.length ? `${opened.length} closed order${opened.length === 1 ? '' : 's'} reopen` : 'all orders were already open'}${unrest ? ` and ${unrest} unrest cube${unrest === 1 ? ' is' : 's are'} removed` : ''}.`,
    )
    return
  }
  // connected orders across the border the Elephant stands on
  for (const id of REGION_DEFS[e.region].orders) {
    for (const n of ORDER_NEIGHBORS[id]!) {
      if (ORDER_DEFS[n]!.region === e.facing) {
        noteOpen(id)
        noteOpen(n)
        openOrderById(g, id)
        openOrderById(g, n)
      }
    }
  }
  ebeat(
    g,
    'peace',
    { region: e.region, facing: e.facing, opened, unrestRemoved: 0 },
    `Peace between ${rname(e.region)} and ${rname(e.facing)}: ${opened.length ? `${opened.length} order${opened.length === 1 ? '' : 's'} along their border reopen` : 'the orders along their border were already open'}.`,
  )
  for (const r of [e.region, e.facing]) {
    if (!s.regions[r].controlled) {
      changeTower(g, r, 1, 'peace')
      g.log(`Peace: ${rname(r)} gains a tower level`)
    }
  }
}

function crisis(g: Game, tile: EventTileDef, c: EvCtx): void {
  const s = g.s
  const mod = tile.modifier ?? 0
  normalizeElephant(g, tile.shape)
  const e = s.elephant
  const t = e.region
  c.post.march = true
  c.post.shape = tile.shape
  if (s.regions[t].controlled) {
    g.log(`Crisis ${fmt(mod)}: Rebellion looms in Company-controlled ${rname(t)}`)
    const att: Attack = { region: t, base: mod, kind: 'rebellion', primary: true }
    c.units.push(att)
    ebeat(g, 'rebellion', { kind: 'company', region: t, modifier: mod, attack: attackStrength(s, att), source: 'crisis' }, `Crisis ${fmt(mod)}: a Rebellion breaks out in Company-controlled ${rname(t)} with strength ${attackStrength(s, att)} (the unrest there counts).`)
    return
  }
  if (isDominated(s, t)) {
    rebellion(g, t, mod)
    return
  }
  const h = e.facing!
  const atk = empireStrength(s, t) + mod
  if (s.regions[h].controlled) {
    g.log(`Crisis ${fmt(mod)}: ${rname(t)} invades Company-controlled ${rname(h)}`)
    const att: Attack = { region: h, base: atk, kind: 'invasion', by: t, primary: true }
    c.units.push(att)
    ebeat(g, 'invasion', { from: t, to: h, modifier: mod, attack: attackStrength(s, att), companyTarget: true }, `Crisis ${fmt(mod)}: ${rname(t)} invades Company-controlled ${rname(h)} with strength ${attackStrength(s, att)} (including the unrest there).`)
    return
  }
  const def = empireStrength(s, h)
  g.log(`Crisis ${fmt(mod)}: ${rname(t)} invades ${rname(h)}: ${atk} vs ${def}`)
  ebeat(g, 'invasion', { from: t, to: h, modifier: mod, attack: atk, defense: def, companyTarget: false, success: atk > def }, `Crisis ${fmt(mod)}: ${rname(t)} invades ${rname(h)}: strength ${atk} against ${def}. ${atk > def ? `${rname(t)} wins!` : `The invasion fails.`}`)
  if (atk > def) {
    conquer(g, t, h)
    c.post.to = t // Imperial Ambitions
  } else {
    changeTower(g, t, -1, 'invasion_failed')
    g.log(`The invasion fails: ${rname(t)} loses a tower level`)
  }
}
const fmt = (n: number) => (n >= 0 ? `+${n}` : `${n}`)

function leader(g: Game, tile: EventTileDef, loc: RegionId, c: EvCtx): void {
  const s = g.s
  const mod = tile.modifier ?? 0
  if (isSovereign(s, loc)) {
    const before = s.regions[loc].tower
    addTowerLevel(g, loc, 1)
    g.log(`Leader: sovereign ${rname(loc)} gains a tower level`)
    const after = s.regions[loc].tower
    ebeat(g, 'leader', { region: loc, modifier: tile.modifier, outcome: 'tower', tower: { before, after } }, after > before ? `A great leader rises in sovereign ${rname(loc)}: it gains a tower level (now ${after}).` : `A great leader rises in ${rname(loc)}, but no tower levels are left in the supply.`)
    return
  }
  if (s.regions[loc].controlled) {
    g.log(`Leader ${fmt(mod)}: Rebellion in Company-controlled ${rname(loc)}`)
    const fully = s.elephant.region === loc && s.elephant.facing === null
    const att: Attack = { region: loc, base: mod, kind: 'rebellion', primary: true }
    if (fully) att.redirect = tile.shape ?? 'circle'
    c.units.push(att)
    ebeat(g, 'rebellion', { kind: 'company', region: loc, modifier: mod, attack: attackStrength(s, att), source: 'leader' }, `Leader ${fmt(mod)}: a Rebellion breaks out in Company-controlled ${rname(loc)} with strength ${attackStrength(s, att)} (the unrest there counts).`)
    return
  }
  g.log(`Leader ${fmt(mod)}: Rebellion in ${rname(loc)}`)
  rebellion(g, loc, mod)
}

function foreignInvasion(g: Game, loc: RegionId, c: EvCtx, forceFace?: number): void {
  const s = g.s
  const face = rollStormFace(g, forceFace)
  const regs = face.zones.length ? regionsForZones(face.zones) : [loc]
  g.log(`Foreign Invasion: storm die shows ${face.zones.length ? face.zones.join('') : 'no storm'}: ${regs.map(rname).join(', ')}`)
  stormBeat(g, face, 'foreign_invasion')
  for (const r of regs) {
    const roll = g.d6()
    g.log(`Foreign Invasion of ${rname(r)}: strength ${roll}`)
    if (s.regions[r].controlled) {
      const att: Attack = { region: r, base: roll, kind: 'foreign', tower: Math.floor(roll / 2), primary: true }
      c.units.push(att)
      ebeat(g, 'foreign_invasion', { region: r, roll, companyTarget: true, tower: att.tower, attack: attackStrength(s, att) }, `Foreign invaders land in Company-controlled ${rname(r)}: they rolled ${roll}, strength ${attackStrength(s, att)} with the unrest there.`)
      if (s.elephant.region === r && s.elephant.facing === null) {
        c.post.march = true
        c.post.shape = 'circle'
      }
      continue
    }
    const def = empireStrength(s, r)
    ebeat(g, 'foreign_invasion', { region: r, roll, defense: def, companyTarget: false, success: roll > def, tower: Math.floor(roll / 2) }, `Foreign invaders attack ${rname(r)}: they rolled ${roll} against ${def}. ${roll > def ? `${rname(r)} falls to the invaders!` : `${rname(r)} holds.`}`)
    if (roll > def) {
      g.log(`${rname(r)} falls to the invaders (${roll} vs ${def})`)
      closeAllOpenIn(g, r, 'foreign_invasion')
      stripFlag(g, r)
      setTower(g, r, Math.floor(roll / 2), 'foreign_invasion')
      tidyEmpires(g)
    } else g.log(`${rname(r)} holds against the invaders (${roll} vs ${def})`)
  }
}

/** Foreign Invasion outside the Events phase with an automatic defense (e.g. failed War Against France).
 *  Rolls the storm die; no storm ⇒ no invasion. Returns the regions invaded. */
export function foreignInvasionByStormAuto(g: Game): RegionId[] {
  const face = rollStormFace(g)
  const regs = regionsForZones(face.zones)
  stormBeat(g, face, 'foreign_invasion')
  for (const r of regs) {
    const roll = g.d6()
    g.log(`Foreign Invasion of ${rname(r)}: strength ${roll}`)
    if (g.s.regions[r].controlled) {
      ebeat(g, 'foreign_invasion', { region: r, roll, companyTarget: true, tower: Math.floor(roll / 2) }, `Foreign invaders land in Company-controlled ${rname(r)} with strength ${roll}.`)
      resolveAttackOnCompanyAuto(g, { region: r, base: roll, kind: 'foreign', tower: Math.floor(roll / 2), primary: true })
    } else {
      const def = empireStrength(g.s, r)
      ebeat(g, 'foreign_invasion', { region: r, roll, defense: def, companyTarget: false, success: roll > def, tower: Math.floor(roll / 2) }, `Foreign invaders attack ${rname(r)}: they rolled ${roll} against ${def}. ${roll > def ? `${rname(r)} falls!` : `${rname(r)} holds.`}`)
      if (roll > def) {
        closeAllOpenIn(g, r, 'foreign_invasion')
        stripFlag(g, r)
        setTower(g, r, Math.floor(roll / 2), 'foreign_invasion')
        tidyEmpires(g)
      }
    }
  }
  return regs
}

function shuffleTile(g: Game, tile: EventTileDef): void {
  const e = g.s.events
  const marchFirst = e.stack.length > 0
  if (marchFirst) marchElephant(g, tile)
  e.stack.push(tile.id)
  g.shuffle(e.stack)
  if (e.discard.length) {
    const placed = e.discard.length
    e.stack = [...g.shuffle(e.discard.splice(0)), ...e.stack]
    g.log('Shuffle: the discards are placed on top of the draw stack')
    ebeat(g, 'shuffle', { stackCount: e.stack.length, discardsPlacedOnTop: placed }, `The Shuffle tile is mixed into the draw stack, and the ${placed} discarded tiles are placed on top of it.`)
  } else ebeat(g, 'shuffle', { stackCount: e.stack.length, discardsPlacedOnTop: 0 }, 'The Shuffle tile is mixed into the draw stack.')
  if (!marchFirst) marchElephant(g, tile) // empty draw stack: the March comes last
}

/** Flip the next tile and resolve its immediate (non-decision) effects; queues attacks on the Company. */
const TILE_NAME: Record<string, string> = { turmoil: 'Turmoil', windfall: 'Windfall', leader: 'Leader', peace: 'Peace', crisis: 'Crisis', foreign_invasion: 'Foreign Invasion', shuffle: 'Shuffle' }

function flipAndResolve(g: Game, c: EvCtx): void {
  const s = g.s
  if (s.events.stack.length === 0 && s.events.discard.length > 0) {
    s.events.stack = g.shuffle(s.events.discard.splice(0))
    g.log('The Events stack is empty: the discards are reshuffled')
  }
  const discardBefore = s.events.discard.length
  const tileId = s.events.stack.shift()!
  const tile = EVENT_TILES[tileId]!
  c.cascaded = []
  c.post = { march: false, shape: tile.shape }
  const drawBeat = (loc: RegionId | null, reshuffled: boolean): void => {
    if (!g.beatsOn) return
    const no = (c.total ?? c.remaining) - c.remaining
    const name = TILE_NAME[tile.type]
    const text =
      tile.type === 'shuffle'
        ? `Event ${no}: the Shuffle tile is drawn.`
        : `Event ${no}: ${name}${tile.modifier !== null ? ' ' + fmt(tile.modifier) : ''} in ${rname(loc!)}.`
    ebeat(
      g,
      'event_draw',
      {
        tileId: tile.id,
        tileType: tile.type,
        modifier: tile.modifier,
        windfall: tile.windfall,
        shape: tile.shape,
        region: loc,
        backRegion: tile.region,
        stackCount: s.events.stack.length,
        discardCount: s.events.discard.length,
        reshuffled,
      },
      text,
    )
  }
  if (tile.type === 'shuffle') {
    c.tile = { id: tile.id, loc: null }
    g.log('Event: Shuffle')
    drawBeat(null, discardBefore > 0 && s.events.discard.length === 0)
    shuffleTile(g, tile)
    return
  }
  const loc = topStackRegion(g, tile.region)
  c.tile = { id: tile.id, loc }
  g.log(`Event: ${tile.type}${tile.modifier !== null ? ' ' + fmt(tile.modifier) : ''} in ${rname(loc)}`)
  drawBeat(loc, discardBefore > 0 && s.events.discard.length === 0)
  switch (tile.type) {
    case 'turmoil':
      turmoilIn(g, loc)
      break
    case 'windfall':
      windfall(g, loc, tile.windfall ?? 1)
      break
    case 'leader':
      leader(g, tile, loc, c)
      break
    case 'peace':
      peace(g, tile)
      c.post.march = true
      break
    case 'crisis':
      crisis(g, tile, c)
      break
    case 'foreign_invasion':
      foreignInvasion(g, loc, c)
      break
    default:
      throw new Error('events: unknown tile type ' + tile.type)
  }
}

const module: PhaseModule = {
  phase: 'events',
  advance(g) {
    const s = g.s
    switch (s.step) {
      case 'start': {
        const ev = (s.ext.events ??= {})
        const forced = ev.forcedFace as number | undefined // test hook
        delete ev.forcedFace
        const forcedEv = ev.forcedEvents as number | undefined // test hook
        delete ev.forcedEvents
        const face = rollStormFace(g, forced)
        if (forcedEv !== undefined) face.events = forcedEv
        g.log(`Storm die: ${face.zones.length ? 'storms in ' + face.zones.join(', ') : 'no storms'}; ${face.events} event${face.events === 1 ? '' : 's'} in India`)
        stormBeat(g, face, 'events')
        resolveStorms(g, face.zones)
        const ctx: EvCtx = { remaining: face.events, total: face.events, cascaded: [], tile: null, units: [], cur: null, post: { march: false, shape: null } }
        g.step('flip', ctx as unknown as Record<string, unknown>)
        return
      }
      case 'flip': {
        const c = evctx(g)
        if (c.remaining <= 0) {
          finishPhase(g)
          return
        }
        c.remaining--
        flipAndResolve(g, c)
        g.step('attacks')
        return
      }
      case 'attacks': {
        if (!advanceAttacks(g)) return
        g.step('finish')
        return
      }
      case 'finish': {
        const c = evctx(g)
        const shape = c.post.shape
        if (c.post.march) marchElephant(g, { shape }, c.post.to)
        else if (s.elephant.facing === null && !s.regions[s.elephant.region].controlled) {
          // the Elephant stood fully within a region that was lost meanwhile
          marchElephant(g, { shape: shape ?? 'circle' })
        }
        if (c.tile && EVENT_TILES[c.tile.id]!.type !== 'shuffle') s.events.discard.push(c.tile.id)
        c.tile = null
        c.post = { march: false, shape: null }
        g.step('flip')
        return
      }
      default:
        throw new Error('events: bad step ' + s.step)
    }
  },
  handlers: { ...attackHandlers },
}
export default module
