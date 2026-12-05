// The Guide: plain-language help for the decision now pending. guideFor(state) merges the four content files (g_early, g_operation, g_late,
// g_other) into one lookup by pending kind, adds the phase roadmap, and falls back to the engine's own prompt for any kind nobody wrote.
// engine.js first: the engine modules import each other in a cycle that only resolves when it is the entry point.
import '../../../../engine/src/engine.js'
import type { GameState, Pending, PlayerId } from '../../../../engine/src/types.js'
import { createStore } from '../store.js'
import { humanize, playerName } from '../format.js'
import { SCENARIOS } from '../../../../engine/src/data/index.js'
import { PHASE_INFO } from '../phaseInfo.js'
import { session } from '../../session.js'
import { ENTRIES as EARLY, PHASES } from './g_early.js'
import { ENTRIES as LATE } from './g_late.js'
import { ENTRIES as OPERATION } from './g_operation.js'
import { ALT_ENTRIES as OTHER_ALT, ENTRIES as OTHER } from './g_other.js'
import type { GuideEntry, GuideText, PhaseGuide } from './types.js'

export type { GuideEntry, GuideText, PhaseGuide } from './types.js'
export { PHASES }

/** Every entry in priority order (the first to claim a kind wins; parl_special_call is claimed by both g_late and g_early, and g_late is its owner): the four groups' own ENTRIES first, then wording a group kept as an alternative (used only for kinds nobody else covers). */
export const ALL_ENTRIES: GuideEntry[] = [...OPERATION, ...LATE, ...EARLY, ...OTHER, ...OTHER_ALT]

const BY_KIND = new Map<string, GuideEntry>()
for (const e of ALL_ENTRIES) for (const k of e.kinds) if (!BY_KIND.has(k)) BY_KIND.set(k, e)
export const entryFor = (kind: string): GuideEntry | undefined => BY_KIND.get(kind)
export const guideKinds = (): string[] => [...BY_KIND.keys()]

// ───────────────────────────── preferences (persisted, every access guarded) ─────────────────────────────
export type GuideLevel = 'brief' | 'full'
/** `level: 'auto'` (nothing chosen yet): Brief for a returning player, Full for someone in their first game. */
export interface GuidePrefs { on: boolean; collapsed: boolean; level: GuideLevel | 'auto' }
const KEY = 'jc2e.guide.v1'
const SEEN_KEY = 'jc2e.guide.games.v1'
const DEFAULTS: GuidePrefs = { on: true, collapsed: false, level: 'auto' }
function loadPrefs(): GuidePrefs {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return { ...DEFAULTS }
    const v = JSON.parse(raw) as Partial<GuidePrefs> & { levelChosen?: boolean }
    // older saves wrote the default 'full' for everybody: only an explicit choice (levelChosen) survives
    const chosen = v.levelChosen === true && (v.level === 'brief' || v.level === 'full')
    return { on: v.on !== false, collapsed: v.collapsed === true, level: chosen ? (v.level as GuideLevel) : 'auto' }
  } catch {
    return { ...DEFAULTS }
  }
}
export const guidePrefs = createStore<GuidePrefs>(loadPrefs())
export function setGuidePrefs(patch: Partial<GuidePrefs>): void {
  guidePrefs.set(patch)
  try {
    const p = guidePrefs.get()
    localStorage.setItem(KEY, JSON.stringify({ ...p, levelChosen: p.level !== 'auto' }))
  } catch {
    /* private mode or no DOM: the choice simply is not remembered */
  }
}

/** Games this browser has already shown the Guide in (most recent last, at most 8 keys). The Guide counts the current game once. */
function seenGames(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(SEEN_KEY) ?? '[]') as unknown
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}
/** Record that the Guide was shown in the game `key` (seed of its setup); returns true when an EARLIER game had been recorded: a returning player. */
export function noteGuideGame(key: string): boolean {
  const seen = seenGames()
  const returning = seen.some((k) => k !== key)
  if (!seen.includes(key)) {
    try {
      localStorage.setItem(SEEN_KEY, JSON.stringify([...seen, key].slice(-8)))
    } catch {
      /* not remembered: the next visit is a first game again */
    }
  }
  return returning
}
/** Brief or Full for the card: an explicit choice wins, else Brief for everybody (flow_friction.md: one line and a "More" button, also in a first game; the first step's full text is one press away). `returning` is kept for callers / tests. */
export const effectiveLevel = (p: GuidePrefs, _returning: boolean): GuideLevel => (p.level === 'auto' ? 'brief' : p.level)

// ───────────────────────────── phases and the roadmap ─────────────────────────────
const PHASE_BY_ID = new Map(PHASES.map((p) => [p.phase, p]))
export function phaseGuide(phase: string): PhaseGuide {
  const hit = PHASE_BY_ID.get(phase)
  if (hit) return hit
  const info = (PHASE_INFO as Record<string, { title: string; blurb: string }>)[phase]
  return { phase, title: info?.title ?? 'The game', summary: info?.blurb ?? 'The game goes on.', steps: [] }
}

export interface RoadItem { id: string; label: string; badge: string; state: 'done' | 'now' | 'next' | 'skipped'; summary: string }
export const ROAD: { id: string; label: string; phases: string[]; guide: string }[] = [
  { id: 'london', label: 'London Season', phases: ['special_session', 'london'], guide: 'london' },
  { id: 'family', label: 'Family', phases: ['family'], guide: 'family' },
  { id: 'firms', label: 'Firms', phases: ['firms'], guide: 'firms' },
  { id: 'hiring', label: 'Hiring', phases: ['hiring'], guide: 'hiring' },
  { id: 'operation', label: 'Operation', phases: ['operation'], guide: 'operation' },
  { id: 'bonuses', label: 'Bonuses', phases: ['bonuses'], guide: 'bonuses' },
  { id: 'revenue', label: 'Revenue', phases: ['revenue'], guide: 'revenue' },
  { id: 'events', label: 'India', phases: ['events'], guide: 'events' },
  { id: 'parliament', label: 'Parliament', phases: ['parliament'], guide: 'parliament' },
  { id: 'upkeep', label: 'Upkeep', phases: ['upkeep'], guide: 'upkeep' },
]
/** The scenario's first turn has no London Season (engine/src/phases/flow.ts: setup and the special session go straight to Family). */
export const londonSkipped = (s: GameState): boolean => s.turn === SCENARIOS[s.config.scenario]?.startTurn && s.phase !== 'special_session' && s.phase !== 'london'
/** The turn's phases in order with the current one marked. Firms only appear once the Company has been deregulated (or while they run). A London Season that the first turn skips is marked 'skipped', never 'done'. */
export function roadmap(s: GameState): RoadItem[] {
  const cur = ROAD.findIndex((r) => r.phases.includes(s.phase))
  const past = s.phase === 'final' || s.phase === 'over'
  const skipLondon = londonSkipped(s)
  return ROAD.flatMap<RoadItem>((r, i) => {
    if (r.id === 'firms' && !s.company.deregulated && s.phase !== 'firms') return []
    const g = phaseGuide(r.guide)
    if (r.id === 'london' && skipLondon) return [{ id: r.id, label: r.label, badge: g.badge ?? '', state: 'skipped' as const, summary: 'Skipped: the first turn of a game has no London Season.' }]
    const state: RoadItem['state'] = past ? 'done' : cur < 0 ? 'next' : i < cur ? 'done' : i === cur ? 'now' : 'next'
    return [{ id: r.id, label: r.label, badge: g.badge ?? '', state, summary: g.summary }]
  })
}

/** Company Operation's sub-steps, in the engine's order (engine/src/phases/operation.ts ORDER; `ctx.idx` is the office now acting). */
const OP_STEPS: { id: string; label: string; badge: string }[] = [
  { id: 'chairman', label: 'Chairman', badge: 'board/phase_chairman' },
  { id: 'director', label: 'Director of Trade', badge: 'board/phase_director_of_trade' },
  { id: 'shipping', label: 'Shipping', badge: 'board/phase_manager_of_shipping' },
  { id: 'military', label: 'Military', badge: 'board/phase_military_affairs' },
  { id: 'bombay', label: 'Bombay', badge: 'board/phase_crown_bombay' },
  { id: 'madras', label: 'Madras', badge: 'board/phase_crown_madras' },
  { id: 'bengal', label: 'Bengal', badge: 'board/phase_crown_bengal' },
  { id: 'china', label: 'China', badge: 'board/phase_china' },
]
export interface OpItem { id: string; label: string; badge: string; state: 'done' | 'now' | 'next' }
/** Operation sub-steps (empty outside the Operation phase). China is left out until it is open. */
export function operationRoad(s: GameState): OpItem[] {
  if (s.phase !== 'operation') return []
  const idx = typeof s.ctx.idx === 'number' ? (s.ctx.idx as number) : 0
  return OP_STEPS.flatMap((o, i) => {
    if (o.id === 'china' && !s.company.chinaOpen && idx < i) return []
    return [{ ...o, state: (i < idx ? 'done' : i === idx ? 'now' : 'next') as OpItem['state'] }]
  })
}

// ───────────────────────────── the guide for the pending decision ─────────────────────────────
export interface GuideView {
  phase: PhaseGuide
  text: GuideText | null
  focus: string[]
  /** the acting seat is a bot (the player watches and learns) */
  bot: boolean
  /** the acting seat is the Crown automaton, or the decision belongs to the Crown's favor machinery */
  crown: boolean
  kind: string | null
  /** acting player id, when there is one */
  player: PlayerId | null
  /** no entry exists for this kind: the text is built from the engine's prompt */
  generic: boolean
}

/** What a kind nobody wrote an entry for says: the engine's own prompt, in plain words. */
export function fallbackText(s: GameState, p: Pending): GuideText {
  const who = p.player === null || p.player === undefined ? 'The game' : playerName(s, p.player)
  return {
    who: `${who} to decide`,
    what: humanize(p.prompt) || 'A choice is waiting.',
    why: 'The rules need this choice before play can go on; every option shown is legal.',
  }
}

export function guideFor(s: GameState, seatKinds: readonly string[] = session.get().seatKinds): GuideView {
  const phase = phaseGuide(s.phase)
  const p = s.pending
  if (!p) return { phase, text: null, focus: [], bot: false, crown: false, kind: null, player: null, generic: false }
  const seat = p.player === null || p.player === undefined ? null : p.player
  const isCrownSeat = seat !== null && (!!s.players[seat]?.isCrown || seatKinds[seat] === 'crown')
  const bot = seat !== null && (seatKinds[seat] === 'bot' || seatKinds[seat] === 'agent')
  const e = entryFor(p.kind)
  let text: GuideText
  let focus: string[] = []
  let generic = false
  if (e) {
    try {
      text = e.text(s, p)
    } catch (err) {
      console.warn(`guide text for ${p.kind} failed`, err)
      text = fallbackText(s, p)
      generic = true
    }
    try {
      focus = e.focus?.(s, p) ?? []
    } catch {
      focus = []
    }
  } else {
    text = fallbackText(s, p)
    generic = true
  }
  return { phase, text, focus, bot, crown: isCrownSeat || p.kind.startsWith('crown_'), kind: p.kind, player: seat, generic }
}
