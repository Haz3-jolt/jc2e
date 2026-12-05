// The AI deck: climate, flipping, charts, Presidency / direction / region / splay tie-breaks (rules p44-45, Crown Handbook p4-5 and p15).
import { AI_CARDS, AI_CARD_IDS, type AiCardDef, type AiMeasure, type Slot } from '../data/crown_ai.js'
import { STANDING } from '../data/index.js'
import { Game } from '../game.js'
import { totalShares } from '../mech/basic.js'
import { allShipsCount, shipsInZoneWithChina } from '../mech/world.js'
import type { Climate, GameState, Presidency, RegionId } from '../types.js'
import { PRESIDENCIES, REGIONS, SEA_ZONES } from '../types.js'
import { crownOf } from './state.js'
import { CLIMATES } from '../data/crown.js'

// ───────────────────────────── the cards ─────────────────────────────
/** The faceup (current) AI card. */
export const aiCard = (s: GameState): AiCardDef => AI_CARDS[crownOf(s).aiCurrent]!
/** The card on top of the facedown AI deck (only its BACK is ever used). Null only if the deck is empty (never after setup). */
export const deckTop = (s: GameState): AiCardDef | null => {
  const id = crownOf(s).aiDeck[0]
  return id === undefined ? null : AI_CARDS[id]!
}

/** Shuffle a fresh AI deck and reveal the top card (setup, rules p44). Does not set the climate. */
export function initAiDeck(g: Game): void {
  const c = crownOf(g.s)
  c.aiDeck = g.shuffle([...AI_CARD_IDS])
  c.aiDiscard = []
  c.aiCurrent = c.aiDeck.shift()!
}

/**
 * Turn the next AI card faceup (the old one goes to the discard). When the deck runs out the discard (without the new current card) is
 * reshuffled into a new facedown deck at once, so the top of the deck is always defined.
 */
export function flipAiCard(g: Game): AiCardDef {
  const c = crownOf(g.s)
  c.aiDiscard.push(c.aiCurrent)
  c.aiCurrent = c.aiDeck.shift()!
  if (c.aiDeck.length === 0) {
    c.aiDeck = g.shuffle(c.aiDiscard.splice(0))
  }
  return AI_CARDS[c.aiCurrent]!
}

// ───────────────────────────── tie-break readers ─────────────────────────────
/** Presidency priority (p45): black arrow, then white arrow, then the remaining one; read off the back of the deck's top card. */
export function presidencyPriority(s: GameState): [Presidency, Presidency, Presidency] {
  const front = aiCard(s)
  const back = deckTop(s)?.back.presidencies ?? (['bengal', 'madras', 'bombay'] as [Presidency, Presidency, Presidency])
  const first = back[front.arrowFirst]
  const second = back[front.arrowSecond]
  const third = PRESIDENCIES.find((p) => p !== first && p !== second)!
  return [first, second, third]
}
/** Clockwise / counter-clockwise as pointed at by the finger of the faceup card on the circles of the deck top's back. */
export function crownDirection(s: GameState): 'cw' | 'ccw' {
  const front = aiCard(s)
  const back = deckTop(s)?.back
  if (!back) return 'cw'
  return front.finger === 'upper' ? back.upper : back.lower
}
/** Region priority list (leftmost = first) of the faceup card. */
export const regionPriority = (s: GameState): RegionId[] => aiCard(s).regions
/** Shaded London Season / Law-deck slot: 0 left, 1 middle, 2 right. */
export const shadedSlot = (s: GameState): Slot => aiCard(s).shaded

/**
 * "Select the card in the position of the shaded card; if that card is not available, the next card to the right, wrapping around to the left."
 * `available[i]` says whether slot i (0..2 left to right) holds a selectable card. Returns the slot index or -1.
 */
export function pickInSplay(s: GameState, available: readonly boolean[]): number {
  const start = shadedSlot(s)
  const n = Math.max(3, available.length)
  for (let i = 0; i < n; i++) {
    const idx = (start + i) % n
    if (available[idx]) return idx
  }
  return -1
}

// ───────────────────────────── climate ─────────────────────────────
/** The number the current card's chart is looking at. */
export function measure(s: GameState, m: AiMeasure): number {
  switch (m) {
    case 'expectations': return STANDING.expectations[s.company.standing] ?? 0
    case 'regions_presidencies': return new Set(REGIONS.filter((r) => s.regions[r].controlled && s.regions[r].presidency).map((r) => s.regions[r].presidency)).size
    case 'debt': return s.company.debt
    case 'seas_2_ships': return SEA_ZONES.filter((z) => shipsInZoneWithChina(s, z) >= 2).length
    case 'company_shares': return totalShares(s)
    case 'crown_treasury': return s.players[crownOf(s).seat]!.cash
    case 'crown_writers_2': return PRESIDENCIES.filter((p) => crownWriters(s, p) >= 2).length
    case 'crown_commanders': return PRESIDENCIES.filter((p) => s.armies[p].commander === crownOf(s).seat).length
    case 'fitted_ships': return allShipsCount(s)
  }
}
/** Crown writers associated with a Presidency: in its writer box plus those sitting on its orders. */
export function crownWriters(s: GameState, p: Presidency): number {
  const seat = crownOf(s).seat
  let n = s.writers[p].filter((x) => x === seat).length
  for (const o of Object.values(s.orders)) if (o.writer && o.writer.player === seat && o.writer.presidency === p) n++
  return n
}
/** Climate the chart of `card` (default: the faceup card) gives for the current game state. */
export function chartClimate(s: GameState, card: AiCardDef = aiCard(s)): Climate {
  const v = measure(s, card.measure)
  for (const row of card.chart) {
    if (row.dereg !== undefined && row.dereg !== s.company.deregulated) continue
    if (v >= row.min && v <= row.max) return row.climate
  }
  // deregulation-only rows: a measure above every row of the active variant keeps the last matching variant-less row
  const last = card.chart.filter((r) => r.dereg === undefined).sort((a, b) => b.max - a.max)[0]
  return (last ? last.climate : crownOf(s).climate) as Climate
}
export function setClimate(g: Game, climate: Climate, why: string): void {
  const c = crownOf(g.s)
  if (c.climate !== climate) g.log(`Crown climate ${CLIMATES[c.climate]} → ${CLIMATES[climate]} (${why})`)
  c.climate = climate
}
/** "Set Climate" (handbook p4-5): read the chart of the faceup card against the game state. */
export function setClimateFromChart(g: Game, why = 'chart'): Climate {
  const cl = chartClimate(g.s)
  setClimate(g, cl, `AI card ${crownOf(g.s).aiCurrent} ${why}`)
  return cl
}
/**
 * Chairman's "Set Climate": flip a new AI card and set the climate from its chart. Call it right after the Chairman has finished acting
 * (player Chairman) or before the Crown acts (Crown Chairman). Nothing may change the game state in between (rules p45).
 */
export function flipAndSetClimate(g: Game): Climate {
  const card = flipAiCard(g)
  g.log(`New AI card ${card.id}: ${card.title}`)
  return setClimateFromChart(g, 'flip')
}
export function shiftClimate(g: Game, delta: number): void {
  const c = crownOf(g.s)
  const to = Math.max(0, Math.min(4, c.climate + delta)) as Climate
  setClimate(g, to, 'shift')
}
/**
 * Climate Shift (handbook p15), after a law is chosen and before voting: roll 6 dice (1-2 success, 3-4 failure, 5-6 catastrophic failure).
 * successes >= Standing: one right; successes > Standing: once more right; failures+catastrophes <= Standing: one left; < Standing: once more left.
 */
export function climateShift(g: Game): { rolls: number[]; successes: number; failures: number } {
  const standing = g.s.company.standing
  const rolls = g.rollDice(6)
  const successes = rolls.filter((r) => r <= 2).length
  const failures = rolls.length - successes
  g.log(`Climate Shift: [${rolls.join(',')}] ${successes} success(es), ${failures} failure(s) vs Standing ${standing}`)
  if (successes >= standing) shiftClimate(g, 1)
  if (successes > standing) shiftClimate(g, 1)
  if (failures <= standing) shiftClimate(g, -1)
  if (failures < standing) shiftClimate(g, -1)
  return { rolls, successes, failures }
}
