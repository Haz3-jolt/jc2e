// Events in India (rules p28-33): shared mechanics: cascade bookkeeping, storms, empires/flags, the Elephant, Region Loss.
import { EVENT_TILES, HOME_REGION, LIMITS, OFFICE_DEFS, REGION_DEFS, type Shape } from '../data/index.js'
import { STORM_DIE } from '../data/ext_storm.js'
import type { Game } from '../game.js'
import { cap, playerName, regionName } from '../beats.js'
import { adjustStanding, vacate } from '../mech/basic.js'
import { noteGovernorLost } from './contracts.js'
import {
  addEventInfo,
  addTowerLevel,
  capitalOf,
  cascade,
  closeOrderById,
  closeOrdersBatch,
  empireMembers,
  isDominated,
  openOrdersIn,
  removeTowerLevel,
  towerSupply,
} from '../mech/world.js'
import type { BeatKind } from '../beats.js'
import type { GameState, OfficeId, PlayerId, Presidency, RegionId, SeaZone } from '../types.js'
import { REGIONS } from '../types.js'

export { STORM_DIE }

export const rname = (r: RegionId): string => REGION_DEFS[r].name

/** Events beat (no-op unless beats are on): adds the tile counter (eventNo / eventTotal) to `data`. Guard expensive arguments with g.beatsOn. */
export function ebeat(g: Game, kind: BeatKind, data: Record<string, unknown>, text: string, actor?: PlayerId | null): void {
  if (!g.beatsOn) return
  addEventInfo(g, data)
  g.beat(kind, data, text, actor)
}

// ───────────────────────────── cascade bookkeeping (each region cascades at most once per tile) ─────────────────────────────
/** Run `f` with the per-tile "already cascaded" set. Persisted in the events ctx while the Events phase is running. */
export function withCascade<T>(g: Game, f: (set: Set<RegionId>) => T): T {
  const ctx = g.s.phase === 'events' ? g.s.ctx : null
  const set = new Set<RegionId>(ctx && Array.isArray(ctx.cascaded) ? (ctx.cascaded as RegionId[]) : [])
  const r = f(set)
  if (ctx) ctx.cascaded = [...set]
  return r
}
/** Close the northernmost open order of `region` (Cascade when none are open). */
export function turmoilIn(g: Game, region: RegionId): void {
  g.log(`Turmoil in ${rname(region)}`)
  const why = { cause: 'turmoil' }
  const nBeats = g.beats.length
  withCascade(g, (set) => {
    const open = openOrdersIn(g.s, region)
    if (open.length > 0) closeOrderById(g, open[0]!, why)
    else cascade(g, region, set, why)
  })
  if (g.beatsOn && g.beats.length === nBeats) ebeat(g, 'note', { topic: 'turmoil_nothing', region }, `Turmoil in ${rname(region)}, but there is nothing left to close.`)
}
/** Close every open order in a region; Cascade if all of them were already closed. `cause` is only for the cinema (CloseCause). */
export function closeAllOpenIn(g: Game, region: RegionId, cause = 'region_loss'): void {
  const why = { cause }
  withCascade(g, (set) => {
    const open = openOrdersIn(g.s, region)
    if (open.length === 0) cascade(g, region, set, why)
    else closeOrdersBatch(g, open, why)
  })
}

// ───────────────────────────── storms ─────────────────────────────
/** Sea zone a ship counts in for storms (null = unaffected). */
export function stormZoneOf(s: GameState, loc: string): SeaZone | null {
  if (loc === 'W' || loc === 'S' || loc === 'E') return loc
  if (loc === 'china') return 'E' // China-office ships count as East Indian
  if (loc.startsWith('firm:')) {
    const f = s.players[Number(loc.slice(5))]?.firm
    return f && f.strategy && f.strategy.kind === 'sail' ? f.strategy.zone : null // Hobnob / no strategy: unaffected
  }
  return null
}
const ZONE_NAME: Record<SeaZone, string> = { W: 'western', S: 'southern', E: 'eastern' }
/** Beat for a storm die that was just rolled. */
export function stormBeat(g: Game, face: { face: number; zones: SeaZone[]; events: number }, purpose: 'events' | 'foreign_invasion'): void {
  if (!g.beatsOn) return
  const where = face.zones.length ? `storms in the ${face.zones.map((z) => ZONE_NAME[z]).join(', ')} sea${face.zones.length > 1 ? 's' : ''}` : 'no storms'
  const text =
    purpose === 'events'
      ? `Storm die shows ${where}: ${face.events} event${face.events === 1 ? '' : 's'} in India.`
      : face.zones.length
        ? `Foreign Invasion: the storm die shows ${where}, so ${face.zones.map((z) => HOME_NAME[z]).join(', ')} ${face.zones.length > 1 ? 'are' : 'is'} invaded.`
        : 'Foreign Invasion: the storm die shows no storm, so the invasion hits the region of the tile.'
  ebeat(g, 'storm', { purpose, die: face.face + 1, face: face.face, zones: [...face.zones], events: face.events }, text)
}
const HOME_NAME: Record<SeaZone, string> = { W: 'Bombay', S: 'Madras', E: 'Bengal' }
export function resolveStorms(g: Game, zones: SeaZone[]): void {
  const s = g.s
  const names = Object.keys(s.ships).sort()
  for (const zone of zones) {
    for (const name of names) {
      const sh = s.ships[name]!
      if (stormZoneOf(s, sh.location) !== zone) continue
      const d = g.d6()
      let result: 'unharmed' | 'fatigued' | 'sunk'
      if (d <= 2) {
        result = 'unharmed'
        g.log(`Storm (${zone}): ${name} rolls ${d}: unharmed`)
      } else if (d <= 4 && !sh.fatigued) {
        sh.fatigued = true
        result = 'fatigued'
        g.log(`Storm (${zone}): ${name} rolls ${d}: fatigued`)
      } else {
        sh.location = 'yard'
        sh.fatigued = false
        result = 'sunk'
        g.log(`Storm (${zone}): ${name} rolls ${d}: sunk, back to its shipyard`)
      }
      if (g.beatsOn) {
        const owner = s.enterprises[`ship:${name}`]?.owner ?? null
        const sea = ZONE_NAME[zone]
        const text =
          result === 'unharmed'
            ? `The storm in the ${sea} sea: ${name} rolls ${d} and rides it out unharmed.`
            : result === 'fatigued'
              ? `The storm in the ${sea} sea: ${name} rolls ${d} and is battered (fatigued).`
              : `The storm in the ${sea} sea: ${name} rolls ${d} and is lost; it returns to its shipyard.`
        ebeat(g, 'storm_ship', { ship: name, owner, zone, die: d, result, player: owner }, text, owner)
      }
    }
  }
}
/** Home regions linked to storm zones (Bombay=W, Madras=S, Bengal=E). */
export function regionsForZones(zones: SeaZone[]): RegionId[] {
  const pres: Record<SeaZone, Presidency> = { W: 'bombay', S: 'madras', E: 'bengal' }
  return zones.map((z) => HOME_REGION[pres[z]])
}
export function rollStormFace(g: Game, forcedFace?: number): { face: number; zones: SeaZone[]; events: number } {
  const face = forcedFace ?? g.d6() - 1
  const f = STORM_DIE[face]!
  return { face, zones: [...f.zones], events: f.events }
}

// ───────────────────────────── towers, flags & empires ─────────────────────────────
/** Set a region's tower level as far as the supply allows. */
export function setTower(g: Game, r: RegionId, n: number, cause = 'other'): void {
  const reg = g.s.regions[r]
  const before = reg.tower
  if (n > reg.tower) addTowerLevel(g, r, Math.min(n - reg.tower, towerSupply(g.s)))
  else removeTowerLevel(g, r, reg.tower - n)
  towerBeat(g, r, before, cause, n - before)
}
/** Beat for a tower change that just happened (before = level before). Silent when nothing changed and nothing was wanted. */
export function towerBeat(g: Game, r: RegionId, before: number, cause: string, wanted = 0): void {
  if (!g.beatsOn) return
  const after = g.s.regions[r].tower
  if (after === before && !(wanted > 0)) return
  const delta = after - before
  const name = rname(r)
  const text =
    delta > 0
      ? `${name} gains ${delta === 1 ? 'a tower level' : delta + ' tower levels'} (now ${after}).`
      : delta < 0
        ? `${name} loses ${delta === -1 ? 'a tower level' : -delta + ' tower levels'} (now ${after}).`
        : `${name} should gain a tower level, but none are left in the supply.`
  ebeat(g, 'tower', { region: r, delta, before, level: after, cause, ...(after - before < wanted ? { supplyLimited: true } : {}) }, text)
}
/** Add (delta > 0) or remove (delta < 0) tower levels, with a beat. */
export function changeTower(g: Game, r: RegionId, delta: number, cause: string): void {
  const before = g.s.regions[r].tower
  if (delta > 0) addTowerLevel(g, r, delta)
  else removeTowerLevel(g, r, -delta)
  towerBeat(g, r, before, cause, delta)
}
export function freeFlagColor(s: GameState): number | null {
  const used = new Set<number>()
  for (const r of REGIONS) if (s.regions[r].flag) used.add(s.regions[r].flag!.color)
  for (let c = 0; c < LIMITS.flags; c++) if (!used.has(c)) return c
  return null
}
/** Empire Decline: a capital flag with no dominated region left returns to the supply. Dominated flags of a missing/changed capital are dropped. */
export function tidyEmpires(g: Game): void {
  const s = g.s
  for (const r of REGIONS) {
    const f = s.regions[r].flag
    if (f && f.kind === 'dominated') {
      const cap = s.regions[f.capital]
      if (!cap.flag || cap.flag.kind !== 'capital' || cap.controlled) {
        s.regions[r].flag = null
        if (g.beatsOn) ebeat(g, 'region_change', { region: r, what: 'flag_removed', capital: f.capital }, `${rname(r)} is no longer part of the empire of ${rname(f.capital)}.`)
      }
    }
  }
  for (const r of REGIONS) {
    const f = s.regions[r].flag
    if (f && f.kind === 'capital' && empireMembers(s, r).length === 1) {
      s.regions[r].flag = null
      g.log(`${rname(r)}'s empire has declined: flag returned`)
      ebeat(g, 'region_change', { region: r, what: 'empire_declined' }, `${rname(r)} has no subject regions left: its empire declines and the flag is returned.`)
    }
  }
}
/** Remove the flag of region r. If it was a capital all flags of that colour return to the supply (Shattered Empire). */
export function stripFlag(g: Game, r: RegionId, quiet = false): void {
  const s = g.s
  const f = s.regions[r].flag
  if (!f) return
  if (f.kind === 'capital') {
    for (const m of REGIONS) {
      const mf = s.regions[m].flag
      if (mf && mf.kind === 'dominated' && mf.capital === r) s.regions[m].flag = null
    }
    g.log(`The empire of ${rname(r)} shatters`)
  }
  s.regions[r].flag = null
  if (!quiet) {
    if (f.kind === 'capital') ebeat(g, 'region_change', { region: r, what: 'empire_shattered' }, `The empire of ${rname(r)} shatters: all its subject regions are free again.`)
    else ebeat(g, 'region_change', { region: r, what: 'flag_removed', capital: f.capital }, `${rname(r)} is free of the empire of ${rname(f.capital)}.`)
  }
}
/** Successful Invasion: `attacker` (sovereign) takes `defender` (rules p32). */
export function conquer(g: Game, attacker: RegionId, defender: RegionId): void {
  const s = g.s
  stripFlag(g, defender, true)
  const a = s.regions[attacker]
  let newEmpire = false
  if (!a.flag) {
    const c = freeFlagColor(s)
    if (c !== null) {
      a.flag = { kind: 'capital', color: c }
      newEmpire = true
      g.log(`A new empire is born with ${rname(attacker)} as capital`)
    } else g.log('No flag left: no new empire can be formed')
  }
  if (a.flag && a.flag.kind === 'capital') s.regions[defender].flag = { kind: 'dominated', capital: attacker, color: a.flag.color }
  if (g.beatsOn) {
    const taken = !!(a.flag && a.flag.kind === 'capital')
    ebeat(
      g,
      'region_change',
      { region: defender, what: 'conquered', capital: attacker, newEmpire, taken },
      taken
        ? `${rname(attacker)} conquers ${rname(defender)}${newEmpire ? ` and founds a new empire with ${rname(attacker)} as its capital` : ', which joins its empire'}.`
        : `${rname(attacker)} defeats ${rname(defender)}, but no empire flag is left to mark the conquest.`,
    )
  }
  tidyEmpires(g)
}

// ───────────────────────────── the Elephant ─────────────────────────────
function rotateFrom(list: RegionId[], start: RegionId): RegionId[] {
  const i = list.indexOf(start)
  return i < 0 ? [...list] : [...list.slice(i), ...list.slice(0, i)]
}
function dominatedBy(s: GameState, r: RegionId, cap: RegionId): boolean {
  const f = s.regions[r].flag
  return !s.regions[r].controlled && !!f && f.kind === 'dominated' && f.capital === cap
}
/** First step on the shortest path (through the same empire) from dominated region d to its capital. */
function stepTowardCapital(s: GameState, d: RegionId): RegionId {
  const cap = capitalOf(s, d)
  const nb = REGION_DEFS[d].neighborsClockwise
  if (nb.includes(cap)) return cap
  const seen = new Set<RegionId>([d])
  let frontier: { r: RegionId; first: RegionId }[] = nb.filter((n) => n === cap || dominatedBy(s, n, cap)).map((n) => ({ r: n, first: n }))
  frontier.forEach((f) => seen.add(f.r))
  while (frontier.length) {
    const next: { r: RegionId; first: RegionId }[] = []
    for (const f of frontier) {
      if (f.r === cap) return f.first
      for (const n of REGION_DEFS[f.r].neighborsClockwise) {
        if (seen.has(n) || !(n === cap || dominatedBy(s, n, cap))) continue
        seen.add(n)
        next.push({ r: n, first: f.first })
      }
    }
    frontier = next
  }
  return nb[0]!
}
/** Position the Elephant in `region` per the March procedure (rules p30). */
export function placeElephant(g: Game, region: RegionId, shape: Shape | null, why = 'march'): void {
  const s = g.s
  const reg = s.regions[region]
  const from = { region: s.elephant.region, facing: s.elephant.facing }
  const lead = why === 'imperial_ambitions' ? 'Imperial Ambitions: the Elephant marches to' : why === 'normalize' ? 'The Elephant is repositioned in' : 'The Elephant marches to'
  const moved = (mood: string, text: string): void => {
    if (!g.beatsOn) return
    const to = { region: s.elephant.region, facing: s.elephant.facing }
    if (why === 'normalize' && from.region === to.region && from.facing === to.facing) return // silent correction
    ebeat(g, 'elephant', { from, to, why, mood }, text)
  }
  if (reg.controlled) {
    s.elephant = { region, facing: null }
    g.log(`The Elephant stands in the centre of ${rname(region)} (looming Rebellion)`)
    moved('rebellion_fully', `${lead} the centre of ${rname(region)}, a Company region: a Rebellion looms there.`)
    return
  }
  if (isDominated(s, region)) {
    const facing = stepTowardCapital(s, region)
    s.elephant = { region, facing }
    g.log(`The Elephant stands in ${rname(region)} facing ${rname(facing)} (looming Rebellion)`)
    moved('rebellion', `${lead} ${rname(region)}, facing its overlord ${rname(facing)}: a Rebellion looms.`)
    return
  }
  const nb = REGION_DEFS[region].neighborsClockwise
  const start = (shape && REGION_DEFS[region].borderByShape[shape]) || nb[0]!
  const pick = rotateFrom(nb, start).find((n) => !dominatedBy(s, n, region))
  if (pick) {
    s.elephant = { region, facing: pick }
    g.log(`The Elephant stands in ${rname(region)} facing ${rname(pick)} (looming Invasion)`)
    moved('invasion', `${lead} ${rname(region)}, facing ${rname(pick)}: ${rname(region)} threatens to invade ${rname(pick)}.`)
  } else {
    // Fully formed empire: every neighbour is dominated; the Elephant points at the capital from the shape border.
    s.elephant = { region: start, facing: region }
    g.log(`The Elephant stands in ${rname(start)} facing its capital ${rname(region)} (fully formed empire)`)
    moved('fully_formed_empire', `${lead} ${rname(start)}, facing its capital ${rname(region)}: the empire is fully formed, so a Rebellion looms.`)
  }
}
/** Region pictured on the top tile of the stack (reshuffling the discards if the stack is empty). */
export function topStackRegion(g: Game, fallback: RegionId): RegionId {
  const e = g.s.events
  if (e.stack.length === 0 && e.discard.length > 0) {
    e.stack = g.shuffle(e.discard.splice(0))
    g.log('The Events stack is empty: the discards are reshuffled')
  }
  const top = e.stack[0]
  return top ? EVENT_TILES[top]!.region : fallback
}
/**
 * Elephant's March (rules p30): move to the region on top of the draw stack (or `to` for Imperial Ambitions),
 * using the shape printed on `tile` (a tile id, or {shape}).
 */
export function marchElephant(g: Game, tile?: string | { shape: Shape | null } | null, to?: RegionId): void {
  const shape = typeof tile === 'string' ? (EVENT_TILES[tile]?.shape ?? null) : (tile?.shape ?? null)
  const dest = to ?? topStackRegion(g, g.s.elephant.region)
  g.log(to ? `Imperial Ambitions: the Elephant marches to ${rname(dest)}` : `The Elephant marches to ${rname(dest)}`)
  placeElephant(g, dest, shape, to ? 'imperial_ambitions' : 'march')
}
/** Make the Elephant's position consistent with the current political state (regions may have changed since it was placed). */
export function normalizeElephant(g: Game, shape: Shape | null): void {
  const s = g.s
  const e = s.elephant
  const reg = s.regions[e.region]
  // dominated flags pointing at a controlled / non-capital region are void
  tidyEmpires(g)
  if (reg.controlled) {
    if (e.facing !== null) s.elephant = { region: e.region, facing: null }
    return
  }
  if (isDominated(s, e.region)) {
    if (e.facing === null || !REGION_DEFS[e.region].neighborsClockwise.includes(e.facing)) placeElephant(g, e.region, shape, 'normalize')
    return
  }
  // sovereign: must face a neighbour that is not part of its own empire
  if (e.facing === null || !REGION_DEFS[e.region].neighborsClockwise.includes(e.facing) || dominatedBy(s, e.facing, e.region)) {
    placeElephant(g, e.region, shape, 'normalize')
  }
}

// ───────────────────────────── Region Loss (rules p29) ─────────────────────────────
export interface LoseOpts {
  /** true when triggered by a successful Invasion Crisis (flags / empire creation by `by`). */
  invasionCrisis: boolean
  by?: RegionId
  /** tower levels of the restored dome (default 1; Foreign Invasion: half the roll rounded down). */
  tower?: number
}
export function loseRegionImpl(g: Game, region: RegionId, opts: LoseOpts): void {
  const s = g.s
  const reg = s.regions[region]
  if (!reg.controlled) return
  const pres: Presidency = reg.presidency ?? REGION_DEFS[region].homePresidency ?? 'bengal'
  g.log(`REGION LOSS: ${rname(region)} falls`)
  ebeat(g, 'region_loss', { region, presidency: pres }, `${rname(region)} falls! The Company loses control of it.`)
  const standingBefore = s.company.standing
  // 1. Tarnish the Commander's Name
  const army = s.armies[pres]
  if (army.commander !== null) {
    const c = s.players[army.commander]!
    const lost = Math.ceil(c.trophies / 2)
    c.trophies -= lost
    g.log(`Commander of ${pres} (player ${army.commander}) loses ${lost} trophies and returns to supply`)
    const cmd = army.commander
    army.commander = null
    ebeat(g, 'note', { topic: 'commander_tarnished', player: cmd, presidency: pres, trophiesLost: lost }, `${playerName(s, cmd)}, Commander of the ${cap(pres)} Army, loses ${lost} ${lost === 1 ? 'trophy' : 'trophies'} and the command.`, cmd)
  }
  // 2. Officer Rout
  for (const p of [...army.pieces]) {
    if (p.kind !== 'officer') continue
    const d = g.d6()
    g.log(`Officer rout: player ${p.owner}'s officer rolls ${d}${d === 6 ? ' and is removed' : ''}`)
    if (d === 6) army.pieces.splice(army.pieces.indexOf(p), 1)
    if (g.beatsOn) {
      ebeat(g, 'event_dice', { purpose: 'officer_rout', dice: [d], result: d === 6 ? 'removed' : 'survives', region, player: p.owner }, `Officer rout: ${playerName(s, p.owner)}'s officer rolls ${d}${d === 6 ? ' and is cut down' : ' and escapes'}.`, p.owner)
    }
  }
  // 3. Governor Elimination
  const gov = `governor_${region}` as OfficeId
  if (OFFICE_DEFS[gov] && s.offices[gov].inPlay) {
    const holder = s.offices[gov].holder
    if (holder !== null) {
      vacate(g, gov, 'supply')
      const ev = (s.ext.events ??= {})
      ;(ev.lostGovernors ??= []).push({ turn: s.turn, player: holder, region })
      noteGovernorLost(g, holder) // 'British Despots of India' failure card (econ)
    }
    s.offices[gov].inPlay = false
    s.offices[gov].fatigue = 0
    if (holder !== null) ebeat(g, 'governor_lost', { region, player: holder }, `${playerName(s, holder)}, Governor of ${rname(region)}, is eliminated.`, holder)
  }
  // 4. Restore Local Authority
  reg.controlled = false
  reg.presidency = null
  reg.unrest = 0
  reg.buildingShip = false
  reg.loot = 'spent'
  reg.flag = null
  reg.tower = 0
  ebeat(g, 'region_change', { region, what: 'company_lost', capital: null, cause: 'region_loss' }, `${rname(region)} is a sovereign realm again, with its old dome restored.`)
  setTower(g, region, opts.tower ?? 1, 'region_loss')
  if (opts.invasionCrisis && opts.by && s.regions[opts.by] && !s.regions[opts.by].controlled) conquer(g, opts.by, region)
  closeAllOpenIn(g, region, 'region_loss')
  // 5. Company Humiliation
  s.company.regionsLostThisTurn += 1
  adjustStanding(g, -s.company.regionsLostThisTurn, `region ${rname(region)} lost`)
  if (g.beatsOn) {
    const after = s.company.standing
    ebeat(g, 'standing', { before: standingBefore, after, delta: after - standingBefore, reason: `${rname(region)} was lost` }, `Company Humiliation: the Company's Standing drops from ${standingBefore} to ${after}.`)
  }
}

/** Who makes the Army decisions for a Presidency: its Commander, else Military Affairs, else the Chairman. */
export function actorFor(s: GameState, pres: Presidency): PlayerId {
  return s.armies[pres].commander ?? s.offices.military_affairs.holder ?? s.chairman ?? s.formerChairman ?? 0
}
