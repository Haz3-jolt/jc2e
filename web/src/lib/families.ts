// The six printed families (plus the Crown) as a first-class identity: name, ink colour, art keys, and the seat -> family mapping.
// The engine knows players only by id and name; a seat's family is recorded in the setup (SeatConfig.family) and, failing that, recovered from
// the seat name (so a loaded save or a fixture still gets sensible identities), and finally assigned by id so every seat is unique.
import type { GameState, PlayerId } from '../../../engine/src/types.js'
import { session } from '../session.js'
import { assetPath } from './assets.js'

export type FamilyId = 'hastings' | 'benyon' | 'paxton' | 'larkins' | 'walsh' | 'sykes'
export interface Family {
  id: FamilyId | 'crown'
  name: string
  /** saturated ink colour sampled from the printed board's border / corner ornaments (the manifest colours are pastel tints) */
  colour: string
  /** the real board art: manifest keys */
  boardKey: string
  charterKey: string
  /** small crops made by scripts/assets/families.py (not in the manifest): name+flourish strip (600x163), whole board (640 wide) */
  head: string
  thumb: string
  /** the colour of the pieces in the box (the physical wooden pieces) */
  pieces: string
  isCrown?: boolean
}
const F = (id: FamilyId, name: string, colour: string, pieces: string): Family => ({
  id, name, colour, boardKey: `mats/family_${id}_board`, charterKey: `mats/family_${id}_charter`,
  head: `families/${id}_head.webp`, thumb: `families/${id}_thumb.webp`, pieces,
})
export const FAMILIES: Family[] = [
  F('hastings', 'Hastings', '#11758c', 'blue'),
  F('benyon', 'Benyon', '#ab2a50', 'pink'),
  F('paxton', 'Paxton', '#3b4142', 'white'),
  F('larkins', 'Larkins', '#9a6a12', 'yellow'),
  F('walsh', 'Walsh', '#3a6b34', 'green'),
  F('sykes', 'Sykes', '#6b184b', 'purple'),
]
export const CROWN_FAMILY: Family = {
  id: 'crown', name: 'The Crown', colour: '#2f3d73', boardKey: 'mats/crown_board', charterKey: 'mats/crown_board',
  head: 'families/crown_head.webp', thumb: 'families/crown_head.webp', pieces: 'red', isCrown: true,
}
export const FAMILY_IDS = FAMILIES.map((f) => f.id as FamilyId)
export const isFamilyId = (v: unknown): v is FamilyId => typeof v === 'string' && FAMILY_IDS.includes(v as FamilyId)
export const familyById = (id: string | null | undefined): Family | undefined => (id === 'crown' ? CROWN_FAMILY : FAMILIES.find((f) => f.id === id))
/** Family whose name appears as a word in `name` ("Hastings", "the Benyons", "Sykes family"), else undefined. */
export function familyFromName(name: string): Family | undefined {
  const n = name.toLowerCase()
  return FAMILIES.find((f) => new RegExp(`\\b${f.id}s?\\b`).test(n))
}
export const familyUrl = (file: string): string => assetPath(file)

/** The next family not in `taken` (canonical order), used for defaults. */
export function nextFreeFamily(taken: readonly (string | undefined)[]): FamilyId {
  return (FAMILY_IDS.find((f) => !taken.includes(f)) ?? FAMILY_IDS[0]) as FamilyId
}

// ── seat -> family ──
let cache: { players: GameState['players']; setup: unknown; out: Family[] } | null = null
/** Every player's family, unique per seat, by player id. */
export function assignFamilies(state: GameState): Family[] {
  const setup = session.get().setup
  if (cache && cache.players === state.players && cache.setup === setup) return cache.out
  const out: (Family | null)[] = state.players.map(() => null)
  const used = new Set<string>()
  const take = (i: number, f: Family | undefined): void => {
    if (f && !used.has(f.id)) {
      out[i] = f
      used.add(f.id)
    }
  }
  state.players.forEach((p, i) => {
    if (p.isCrown) {
      out[i] = CROWN_FAMILY
      return
    }
    const seat = setup?.seats[i]
    if (seat && seat.name === p.name && isFamilyId(seat.family)) take(i, familyById(seat.family))
  })
  state.players.forEach((p, i) => {
    if (!out[i]) take(i, familyFromName(p.name))
  })
  state.players.forEach((_, i) => {
    if (!out[i]) take(i, FAMILIES.find((f) => !used.has(f.id)))
  })
  const res = out.map((f, i) => f ?? FAMILIES[i % FAMILIES.length]!)
  cache = { players: state.players, setup, out: res }
  return res
}
export function familyOfPlayer(state: GameState | null, id: PlayerId): Family {
  const p = state?.players[id]
  if (!state || !p) return FAMILIES[((id % FAMILIES.length) + FAMILIES.length) % FAMILIES.length] as Family
  return assignFamilies(state)[id] ?? (FAMILIES[id % FAMILIES.length] as Family)
}

/** Printed family-action roundels (cut from the family board), keyed by engine FamilyAction. */
export const ACTION_ICON_FILE: Record<string, string> = {
  enlist_writer: 'families/act_enlist_writer.webp', enlist_officer: 'families/act_enlist_officer.webp', seek_share: 'families/act_seek_share.webp',
  purchase_shipyard: 'families/act_purchase_shipyard.webp', purchase_workshop: 'families/act_purchase_workshop.webp', purchase_luxury: 'families/act_purchase_luxury.webp',
}

/** Break cash into real coins (largest first): [{value, n}]. */
export function coinsFor(cash: number): { value: 10 | 5 | 2 | 1; n: number }[] {
  const out: { value: 10 | 5 | 2 | 1; n: number }[] = []
  let left = Math.max(0, Math.floor(cash))
  for (const v of [10, 5, 2, 1] as const) {
    const n = Math.floor(left / v)
    if (n) out.push({ value: v, n })
    left -= n * v
  }
  return out
}
