// What a ship is and does, in words, for the ship card and the hover titles (pure: state in, facts out; unit-tested in test/table_ships.test.tsx).
// Rules used (rulebook "Ships", "Trade", "Manager of Shipping", "Bonuses", "Revenue", "The Storm Die"): a ship in a Presidency's sea zone lets its President fill one more
// order when Trading; every ship in the three sea zones costs the Company £1 a turn; storms hit only family ships; Extra ships return at Refresh.
import { PRESIDENCY_ZONE } from '../../../../engine/src/data/index.js'
import type { GameState, PlayerId, Presidency, SeaZone } from '../../../../engine/src/types.js'
import { SEA_ZONES } from '../../../../engine/src/types.js'
import { playerName } from '../../lib/format.js'
import { ZONE_NAME } from '../../mapLayout.js'
import { stormZones, type ShipToken } from '../../lib/mapState.js'

export type ShipKind = 'player' | 'company' | 'leased' | 'china'
export const slug = (n: string): string => n.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')

/** Stable id of one ship piece: a family ship by name, anonymous ones by kind, place and index. Used for the card, the highlights and DOM lookups. */
export const shipId = (t: { kind: ShipKind; name?: string; zone?: SeaZone | 'china'; i?: number }): string =>
  t.kind === 'player' ? `p:${t.name}` : t.kind === 'china' ? `cn:${t.i ?? 0}` : `${t.kind === 'company' ? 'c' : 'x'}:${t.zone}:${t.i ?? 0}`
/** The ship token art of a ship. */
export const shipArtKey = (t: { kind: ShipKind; name?: string; fatigued?: boolean }): string =>
  t.kind === 'player' ? `tokens/ship_${slug(t.name ?? '')}_${t.fatigued ? 'fatigued' : 'fresh'}` : t.kind === 'leased' ? 'tokens/ship_extra' : 'tokens/ship_company'

export const zoneName = (z: string): string => (z === 'china' ? 'China office' : ZONE_NAME[z] ?? z)
export const zonePresidency = (z: SeaZone): Presidency => (Object.keys(PRESIDENCY_ZONE) as Presidency[]).find((p) => PRESIDENCY_ZONE[p] === z)!
const cap1 = (x: string): string => x[0]!.toUpperCase() + x.slice(1)
const presName = (p: Presidency): string => cap1(p)

/** The storm die of this turn, read from the log (the engine keeps no face): `rolled` is false until the Events in India phase has rolled it. */
export function stormRoll(s: GameState): { rolled: boolean; zones: SeaZone[] } {
  for (let i = s.log.length - 1; i >= 0; i--) {
    const e = s.log[i]!
    if (e.turn < s.turn) break
    if (/^Storm die: /.test(e.text)) return { rolled: true, zones: stormZones(s) }
  }
  return { rolled: false, zones: [] }
}

export interface ShipFact { head: string; text: string }
export interface ShipFacts {
  id: string
  kind: ShipKind
  /** card title: the ship's name, or what kind of token it is */
  title: string
  kindLabel: string
  art: string
  fatigued: boolean | null
  where: 'sea' | 'yard' | 'firm' | 'china'
  /** the sea it counts in (a firm's ship: the sea its firm sails to); null when it counts nowhere */
  zone: SeaZone | null
  /** the printed family name behind the ship (shipyard owner), or null */
  owner: PlayerId | null
  /** card id of its shipyard (family ships only) */
  yard: string | null
  /** lines of the card, in reading order */
  facts: ShipFact[]
  /** one-line hover title */
  title1: string
}

export interface ShipSpec { kind: ShipKind; name?: string; zone?: SeaZone | 'china'; i?: number }
const asNum = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`

/** Everything the table can say about one ship. Returns null when no such ship is in play any more (it sank, was returned, the token went back to the supply). */
export function shipFacts(s: GameState, spec: ShipSpec): ShipFacts | null {
  const storm = stormRoll(s)
  const stormLine = (z: SeaZone | null, harmed: boolean): ShipFact => {
    if (!harmed) {
      const never = 'storms never harm Company or leased ships; only family ships roll for them.'
      return { head: 'Storms', text: z && storm.zones.includes(z) ? `A storm struck the ${zoneName(z)} this turn, but it did no harm here: ${never}` : cap1(never) }
    }
    if (!z) return { head: 'Storms', text: 'Not at sea, so storms cannot touch it.' }
    const hit = storm.zones.includes(z)
    const base = 'Storm die (Events in India): 1-2 unharmed, 3-4 fatigued (sunk if already fatigued), 5-6 sunk and sent back to its shipyard.'
    if (hit) return { head: 'Storms', text: `A storm struck the ${zoneName(z)} this turn. ${base}` }
    return { head: 'Storms', text: `${storm.rolled ? `No storm in the ${zoneName(z)} this turn.` : 'The storm die has not been rolled yet this turn.'} ${base}` }
  }
  const inZone = (z: SeaZone): ShipFact[] => {
    const p = zonePresidency(z)
    const pres = s.offices[`president_${p}`]
    const n = shipsHere(s, z)
    return [
      { head: 'Trade', text: `Each ship in the ${zoneName(z)} lets the ${presName(p)} President${pres.holder !== null ? ` (${playerName(s, pres.holder)})` : ''} fill one more order when Trading. ${asNum(n, 'ship sails', 'ships sail')} here now.` },
      { head: 'Expenses', text: 'Every ship in the three seas costs the Company £1 a turn in Revenue.' },
    ]
  }

  if (spec.kind === 'player') {
    const name = spec.name ?? ''
    const sh = s.ships[name]
    if (!sh) return null
    const yardEnt = s.enterprises[`ship:${name}`]
    const owner = yardEnt?.owner ?? null
    const loc = sh.location as string
    const where: ShipFacts['where'] = loc === 'yard' ? 'yard' : loc.startsWith('firm:') ? 'firm' : 'sea'
    let zone: SeaZone | null = null
    const facts: ShipFact[] = []
    facts.push({ head: 'Owner', text: owner === null ? 'Nobody yet: its shipyard has not been bought.' : `${playerName(s, owner)}’s family ship.` })
    facts.push({ head: 'Built at', text: `Shipyard ${name}${owner === null ? '' : `, owned by ${playerName(s, owner)}`}. Fitted, it earns its owner £1 in Bonuses, and its shipyard is worth a vote in Parliament.` })
    if (where === 'sea') {
      zone = loc as SeaZone
      facts.push({ head: 'Sailing', text: `In the ${zoneName(zone)}, the sea of the ${presName(zonePresidency(zone))} Presidency.` })
      facts.push(...inZone(zone))
      facts.push(stormLine(zone, true))
    } else if (where === 'yard') {
      facts.push({ head: 'In port', text: `Waiting at its shipyard (not fitted). The Manager of Shipping can fit it for £${s.company.passedLaws.includes('law_ship_subsidy') ? 2 : 3}, or a firm can fit it with the owner’s consent. Until then it counts in no sea and costs nothing.` })
    } else {
      const mgr = Number(loc.slice(5))
      const f = s.players[mgr]?.firm
      const sail = f?.strategy && f.strategy.kind === 'sail' ? f.strategy.zone : null
      zone = sail
      facts.push({ head: 'In port', text: `Fitted to ${playerName(s, mgr)}’s firm. ${sail ? `The firm sails to the ${zoneName(sail)} this turn, so the ship counts there for storms.` : 'The firm has no sailing strategy, so the ship is not at sea and storms cannot touch it.'} Each fitted ship is £1 a turn of the firm’s expenses.` })
      if (sail) facts.push(stormLine(sail, true))
    }
    if (sh.fatigued) facts.push({ head: 'Fatigued', text: 'It has been in a storm. It trades exactly as before, but the next storm that hits it sinks it back to its shipyard (where it is turned fresh again).' })
    const t1 = `${name}, ${owner === null ? 'family ship' : `family ship of ${playerName(s, owner)}`}${sh.fatigued ? ' (fatigued)' : ''}: ${where === 'sea' ? `in the ${zoneName(loc)}` : where === 'yard' ? 'waiting at its shipyard' : 'fitted to a firm'}`
    return { id: shipId({ kind: 'player', name }), kind: 'player', title: name, kindLabel: 'Family ship', art: shipArtKey({ kind: 'player', name, fatigued: sh.fatigued }), fatigued: sh.fatigued, where, zone, owner, yard: `ship:${name}`, facts, title1: t1 }
  }

  if (spec.kind === 'china') {
    const n = s.offices.superintendent_china.ships
    if ((spec.i ?? 0) >= n) return null
    const facts: ShipFact[] = [
      { head: 'Owner', text: 'The Company. It lies in the Superintendent of Trade in China’s treasury.' },
      { head: 'Trade in China', text: `The Superintendent rolls one die per ship here (${asNum(n, 'die', 'dice')} now), once a turn. If it succeeds the Balance rises £4 for every export icon in Company-controlled regions.` },
      { head: 'Counts as', text: 'In the East Indian Sea for expenses, events and laws; it sails for China, so storms never harm it.' },
      stormLine(null, false),
    ]
    return { id: shipId({ kind: 'china', i: spec.i }), kind: 'china', title: 'Company ship in China', kindLabel: 'Company ship', art: 'tokens/ship_company', fatigued: null, where: 'china', zone: 'E', owner: null, yard: null, facts, title1: `Company ship in the China office (${n} in all)` }
  }

  const z = spec.zone as SeaZone
  if (!(SEA_ZONES as readonly string[]).includes(z)) return null
  if ((spec.i ?? 0) >= (spec.kind === 'company' ? s.companyShips[z] : s.extraShips[z])) return null
  if (spec.kind === 'company') {
    const facts: ShipFact[] = [
      { head: 'Owner', text: 'The Company (red token). Bought for £5 by the Manager of Shipping, laid down by a Governor or President (two Administer successes), or placed by the Governor General.' },
      { head: 'Sailing', text: `In the ${zoneName(z)}, the sea of the ${presName(zonePresidency(z))} Presidency.` },
      ...inZone(z),
      stormLine(z, false),
      { head: 'Stays', text: 'It stays on the map until the Director of Trade or the Special Envoy moves it (also to the China office).' },
    ]
    return { id: shipId({ kind: 'company', zone: z, i: spec.i }), kind: 'company', title: 'Company ship', kindLabel: 'Company ship', art: 'tokens/ship_company', fatigued: null, where: 'sea', zone: z, owner: null, yard: null, facts, title1: `Company ship in the ${zoneName(z)}` }
  }
  const facts: ShipFact[] = [
    { head: 'Owner', text: 'Leased by the Company (grey token). The Manager of Shipping pays £2 to place it in a sea.' },
    { head: 'Sailing', text: `In the ${zoneName(z)}, the sea of the ${presName(zonePresidency(z))} Presidency.` },
    ...inZone(z),
    stormLine(z, false),
    { head: 'Lease', text: 'A short lease: it trades this turn only and goes back to the supply at the next Refresh.' },
  ]
  return { id: shipId({ kind: 'leased', zone: z, i: spec.i }), kind: 'leased', title: 'Leased ship', kindLabel: 'Leased ship', art: 'tokens/ship_extra', fatigued: null, where: 'sea', zone: z, owner: null, yard: null, facts, title1: `Leased extra ship in the ${zoneName(z)} (returns at Refresh)` }
}

/** Ships that count in a sea zone, China-office ships included for the East Indian Sea. */
export function shipsHere(s: GameState, z: SeaZone): number {
  let n = s.extraShips[z] + s.companyShips[z]
  for (const sh of Object.values(s.ships)) if (sh.location === z) n++
  if (z === 'E') n += s.offices.superintendent_china.ships
  return n
}

/** Parse a ship id back into a spec (inverse of shipId). */
export function specOf(id: string): ShipSpec | null {
  const [k, a, b] = id.split(':')
  if (k === 'p') return { kind: 'player', name: id.slice(2) }
  if (k === 'cn') return { kind: 'china', i: Number(a) }
  if (k === 'c' || k === 'x') return { kind: k === 'c' ? 'company' : 'leased', zone: a as SeaZone, i: Number(b) }
  return null
}

/** What a sea zone says when you click it: who it serves, what is in it, whether the storm came. */
export interface ZoneFacts {
  zone: SeaZone
  name: string
  presidency: Presidency
  president: PlayerId | null
  stormed: boolean
  stormRolled: boolean
  ships: ShipFacts[]
  text: string[]
}
export function zoneFacts(s: GameState, z: SeaZone, tokens: readonly ShipToken[]): ZoneFacts {
  const p = zonePresidency(z)
  const storm = stormRoll(s)
  const pres = s.offices[`president_${p}`]
  const n = shipsHere(s, z)
  const idx: Record<string, number> = { company: 0, leased: 0, china: 0 }
  const ships: ShipFacts[] = []
  for (const t of tokens) {
    const spec: ShipSpec = t.kind === 'player' ? { kind: 'player', name: t.name } : { kind: t.kind, zone: z, i: idx[t.kind]!++ }
    const f = shipFacts(s, spec)
    if (f) ships.push(f)
  }
  const text = [
    `The ${zoneName(z)} is the sea of the ${presName(p)} Presidency${pres.holder !== null ? ` (President: ${playerName(s, pres.holder)})` : ' (no President now)'}.`,
    n ? `${asNum(n, 'ship sails', 'ships sail')} here: when the President Trades, each one lets them fill one more order. Each also costs the Company £1 a turn.` : 'No ship sails here: the President cannot Trade until a ship is placed.',
    storm.zones.includes(z) ? 'A storm struck this sea this turn.' : storm.rolled ? 'No storm here this turn.' : 'The storm die has not been rolled this turn.',
  ]
  return { zone: z, name: zoneName(z), presidency: p, president: pres.holder, stormed: storm.zones.includes(z), stormRolled: storm.rolled, ships, text }
}

/** The ships the pending decision is about (its options name them): rung on the board so you can see which ships you may pick, fit, move or give up. */
export interface ShipCandidates { names: Set<string>; companyZones: Set<SeaZone> }
export function shipCandidates(options: readonly unknown[]): ShipCandidates {
  const out: ShipCandidates = { names: new Set(), companyZones: new Set() }
  for (const o of options) {
    const a = o as Record<string, unknown>
    switch (a.type) {
      case 'fit': case 'buyback': if (typeof a.ship === 'string') out.names.add(a.ship); break
      case 'fit_ship': if (typeof a.yard === 'string' && a.yard.startsWith('ship:')) out.names.add(a.yard.slice(5)); break
      case 'transfer_ship': if (a.kind === 'player' && typeof a.ship === 'string') out.names.add(a.ship); else if (a.kind === 'company' && typeof a.from === 'string') out.companyZones.add(a.from as SeaZone); break
      case 'parl_war_ship': {
        const item = String(a.item ?? '')
        if (item.startsWith('ship:')) out.names.add(item.slice(5)); else if (item.startsWith('company:')) out.companyZones.add(item.slice(8) as SeaZone)
        break
      }
    }
  }
  return out
}
