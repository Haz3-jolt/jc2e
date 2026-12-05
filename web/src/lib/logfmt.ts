// Pure helpers for presenting the engine's text log: classification, rich tokens, dice parsing, toast summaries.
import { ORDER_DEFS, OFFICE_DEFS } from '../../../engine/src/data/index.js'
import type { GameLogEntry, GameState, Phase } from '../../../engine/src/types.js'
import { WINDOWS } from '../views/crown_util.js'
import { fixPlurals, orderLabel, officeName, playerName, PROMISE_WORDS, regionName } from './format.js'
export { fixPlurals }

export type LogKind = 'dice' | 'money' | 'trade' | 'event' | 'war' | 'law' | 'retire' | 'hiring' | 'standing' | 'turn' | 'other'

// `icon` is only a plain-text fallback: the printed marks (real coin, dice, trophy, anchor, quill, crown ...) are drawn by components/Marks.tsx.
export const KIND_META: Record<LogKind, { icon: string; label: string }> = {
  dice: { icon: '•', label: 'Dice' },
  money: { icon: '•', label: 'Money' },
  trade: { icon: '•', label: 'Trade' },
  event: { icon: '•', label: 'Events' },
  war: { icon: '•', label: 'Wars' },
  law: { icon: '•', label: 'Laws' },
  retire: { icon: '•', label: 'Retirement' },
  hiring: { icon: '•', label: 'Hiring' },
  standing: { icon: '•', label: 'Standing' },
  turn: { icon: '•', label: 'Turn' },
  other: { icon: '•', label: 'Other' },
}

export const PHASE_LABEL: Record<Phase, string> = {
  setup: 'Setup', special_session: 'Special Session', london: 'London Season', family: 'Family', firms: 'Firms', hiring: 'Hiring',
  operation: 'Company Operation', bonuses: 'Bonuses', revenue: 'Revenue', events: 'India', parliament: 'Parliament', upkeep: 'Upkeep',
  final: 'Final Scoring', over: 'Game over',
}

export const isTurnMarker = (text: string): boolean => /^──/.test(text)

export function classify(e: Pick<GameLogEntry, 'text' | 'phase'>): LogKind {
  const t = e.text
  if (isTurnMarker(t)) return 'turn'
  if (/^Check with \d+ dice/.test(t)) return 'dice'
  if (/^Standing |Expectations|Company (fails|failed)|FINAL SCORING/.test(t)) return 'standing'
  if (/invade|invasion|Rebellion|rebellion|Elephant|Crisis|armies|Army|regiment|\bwar\b/i.test(t)) return 'war'
  if (e.phase === 'events' || /^Event:|Storm|Turmoil|Windfall|Peace|Leader|Cascade/.test(t)) return 'event'
  if (e.phase === 'parliament' || /\b(law|Law|Policy|Prime Minister|Opposition)\b/.test(t)) return 'law'
  if (e.phase === 'hiring' || /\bhired\b|Chairman election|consent/.test(t)) return 'hiring'
  if (/retire|Attrition|prize|pensioner|vacated|Power Award|Final scores/.test(t)) return 'retire'
  if (/[Tt]rade|trades|fills|order|ship|Shipyard|shipyard/.test(t)) return 'trade'
  if (/£|Balance|dividend|pays|allocates|bonus|upkeep|[Ll]oan/.test(t)) return 'money'
  return 'other'
}

export interface DiceInfo { n: number; rolls: number[]; result: string }
export function parseDice(text: string, data?: Record<string, unknown>): DiceInfo | null {
  const m = /^Check with (\d+) dice: \[([\d,\s]*)\] → (\w+)/.exec(text)
  if (m) return { n: Number(m[1]), rolls: (m[2] ?? '').split(',').map((x) => Number(x.trim())).filter((x) => x > 0), result: m[3]! }
  if (data && Array.isArray(data.rolls)) return { n: data.rolls.length, rolls: data.rolls as number[], result: String(data.result ?? '') }
  return null
}

export type Part =
  | { t: 'text'; s: string }
  | { t: 'player'; s: string; id: number }
  | { t: 'place'; s: string }
  | { t: 'office'; s: string }
  | { t: 'money'; s: string }

const REGION_WORDS = 'punjab|delhi|bengal|maratha|bombay|hyderabad|mysore|madras'
const SETUP_ID = /^(?:\d{4}|long_1710)_(base|extra)_(\d+)$/
const TOKEN = new RegExp(`((?:\\d{4}|long_1710)_(?:base|extra)_\\d+|[Pp]layer \\d+|\\bP\\d+\\b|£\\d+|\\b[a-z]+(?:_[a-z]+)+\\b|\\b[a-z]+_\\d+\\b|\\b(?:${REGION_WORDS})\\b)`, 'g')

/** Split a log line into text and highlighted tokens, replacing "Player 2" by the family name and raw ids by labels. */
export function richParts(s: GameState | null, text: string): Part[] {
  text = fixPlurals(text).replace(/^(Company expenses £\d+ \([^)]*\)); Balance £(\d+)$/, '$1, paid from a Balance of £$2').replace(/^Crown decides ([a-z]+(?:_[a-z]+)*)$/, (_, k: string) => `The Crown decides: ${(WINDOWS[k]?.title ?? k.replace(/_/g, ' ')).toLowerCase()}`)
  text = text.replace(/\b(take_2_or_less|take_london_card|officeholder_bonus|vote_with_enterprises|consent_nepotism)\b/g, (id) => PROMISE_WORDS[id]!)
  const out: Part[] = []
  for (const piece of text.split(TOKEN)) {
    if (!piece) continue
    let m: RegExpExecArray | null
    if ((m = /^(?:[Pp]layer |P)(\d+)$/.exec(piece))) out.push({ t: 'player', s: playerName(s, Number(m[1])), id: Number(m[1]) })
    else if ((m = SETUP_ID.exec(piece))) out.push({ t: 'text', s: `starting position ${Number(m[2])}${m[1] === 'extra' ? ' (extra)' : ''}` })
    else if (/^£\d+$/.test(piece)) out.push({ t: 'money', s: piece })
    else if (ORDER_DEFS[piece]) out.push({ t: 'place', s: orderLabel(piece) })
    else if (OFFICE_DEFS[piece as keyof typeof OFFICE_DEFS]) out.push({ t: 'office', s: officeName(piece) })
    else if (new RegExp(`^(${REGION_WORDS})$`).test(piece)) out.push({ t: 'place', s: regionName(piece) })
    else out.push({ t: 'text', s: piece })
  }
  // "You's officer" -> "Your officer"
  for (let i = 0; i + 1 < out.length; i++) {
    const a = out[i]!, b = out[i + 1]!
    if (a.t === 'player' && a.s === 'You' && b.t === 'text' && b.s.startsWith("'s")) {
      a.s = 'Your'
      b.s = b.s.slice(2)
    }
  }
  return out
}
/** Plain text with names substituted (for aria labels, toasts, search). */
export const plainText = (s: GameState | null, text: string): string => richParts(s, text).map((p) => p.s).join('')

/** Players mentioned by an entry (by "Player N" text or data fields). */
export function playersIn(e: GameLogEntry): number[] {
  const ids = new Set<number>()
  for (const m of e.text.matchAll(/(?:[Pp]layer |\bP)(\d+)\b/g)) ids.add(Number(m[1]))
  const d = e.data
  if (d) for (const k of ['p', 'who', 'player', 'owner']) if (typeof d[k] === 'number') ids.add(d[k] as number)
  return [...ids]
}

export interface LogGroup { key: string; turn: number; phase: Phase; entries: { e: GameLogEntry; i: number }[] }
/** Consecutive entries with the same turn+phase form a group. Turn markers are dropped. */
export function groupLog(log: readonly GameLogEntry[], keep: (e: GameLogEntry, i: number) => boolean = () => true): LogGroup[] {
  const groups: LogGroup[] = []
  log.forEach((e, i) => {
    if (isTurnMarker(e.text) || !keep(e, i)) return
    let g = groups[groups.length - 1]
    if (!g || g.turn !== e.turn || g.phase !== e.phase) {
      g = { key: `${e.turn}:${e.phase}:${i}`, turn: e.turn, phase: e.phase, entries: [] }
      groups.push(g)
    }
    g.entries.push({ e, i })
  })
  return groups
}

// ── toast summaries ──
export type ToastTone = 'good' | 'bad' | 'info' | 'warn'
export interface ToastItem { text: string; kind: LogKind; tone: ToastTone; dice?: DiceInfo }

const NOISE = /^(Policy dial|Refresh:|Final turn:|A dilemma|Law revealed|Player \d+ casts|The Prime Minister (brings|targets)|Storm die|Power:|Policy:|.* is ignored|Shuffle:|No votes|.*stays vacant|.*proposes|.*consents|\s*$)/
const SKIP_ALWAYS = /^(The Elephant (marches|stands)|Turmoil in|Imperial Ambitions)/
// Patterns that deserve a toast, in decreasing importance.
const IMPORTANT: RegExp[] = [
  /FINAL SCORING|Final scores|Company (fails|failed)|Power Award/,
  /^Standing \d/, /^Event:/, /PASSES|FAILS|is passed/, /Trade (succeeds|fails)|Trade fills|cannot Trade/, /fills \d+ order/,
  /dividend|Expectations|Company expenses|takes £/, /retires to prize|retires|becomes Chairman|hired:/,
  /Storm \(|sunk|invades|invasion|rebellion|Rebellion|Crisis|Peace:|Leader:/, /Special Envoy|opens order|buys|enlists|seeks a share|gains a Company share|takes /,
  /advances Company Debt|allocates/, /^Crown climate|promise cube/,
]
const rank = (text: string): number => {
  const i = IMPORTANT.findIndex((r) => r.test(text))
  return i < 0 ? 99 : i
}
function toneOf(text: string): ToastTone {
  if (/fails|FAILS|sunk|lost|catastroph|below|Turmoil|retires:|did not meet|invades|failed/i.test(text)) return 'bad'
  if (/succeeds|PASSES|met with|Public Enthusiasm|\+£|fills|gains|survived/i.test(text)) return 'good'
  if (/fatigue|warn/i.test(text)) return 'warn'
  return 'info'
}

/** Condense the log lines of ONE action into at most `max` short notices; dice lines attach to the next outcome. */
export function summarizeLog(s: GameState | null, log: readonly GameLogEntry[], opts: { botActor?: string; max?: number } = {}): ToastItem[] {
  const max = opts.max ?? 3
  const cands: { text: string; raw?: string; kind: LogKind; r: number; order: number; dice?: DiceInfo }[] = []
  let dice: DiceInfo | undefined
  log.forEach((e, order) => {
    if (isTurnMarker(e.text)) {
      cands.push({ text: e.text.replace(/─/g, '').trim(), kind: 'turn', r: -1, order })
      return
    }
    const d = parseDice(e.text, e.data)
    if (d) {
      dice = d
      return
    }
    if (NOISE.test(e.text) || SKIP_ALWAYS.test(e.text)) return
    const r = rank(e.text)
    const c = { text: plainText(s, e.text), raw: e.text, kind: classify(e), r, order, dice }
    if (r < 99) dice = undefined
    cands.push(c)
  })
  let chosen = cands.filter((c) => c.r < 99)
  if (!chosen.length && opts.botActor) chosen = cands.filter((c) => /[Pp]layer \d+/.test(c.raw ?? '')).slice(0, 1)
  if (!chosen.length && dice) return [{ text: `Check with ${dice.n} ${dice.n === 1 ? 'die' : 'dice'}: ${dice.result}`, kind: 'dice', tone: dice.result === 'success' ? 'good' : 'bad', dice }]
  chosen = [...chosen].sort((a, b) => a.r - b.r || a.order - b.order).slice(0, max).sort((a, b) => a.order - b.order)
  return chosen.map((c) => ({
    text: c.text, kind: c.kind, tone: c.kind === 'turn' ? 'info' : toneOf(c.text), dice: c.dice,
  }))
}
