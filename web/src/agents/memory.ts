// What an agent seat remembers between calls (AgentMemory in types.ts): a bounded private notebook, a per-turn recap, the last decisions in words,
// a ledger of promises and deals. Plain JSON, deterministic text (no timestamps) so the prompt prefix stays byte-stable between notes.
// PRIVATE to the seat: memoryPrompt(mem) is the only thing that puts it into a prompt, and only into that seat's own request.
import { newMemory, zeroUsage } from './types.js'
import type { AgentMemory, LedgerEntry, LlmClient, UsageTotals } from './types.js'
import { usageTotals } from './llm_client.js'
import { sanitizeRelations } from './relations.js'

export const MEMORY_LIMITS = {
  /** one `note` the model may write */
  noteChars: 1500,
  /** the whole notebook text */
  notebookChars: 3600,
  /** the PLAN part of the notebook */
  planChars: 1500,
  /** recap lines kept verbatim before the oldest half is summarised */
  recapSummarizeAt: 22,
  recapLineChars: 240,
  summaryChars: 700,
  lastDecisions: 8,
  decisionChars: 140,
  ledger: 24,
  ledgerChars: 160,
} as const

const clip = (s: string, n: number): string => (s.length <= n ? s : s.slice(0, Math.max(0, n - 1)).trimEnd() + '…')
const oneLine = (s: string): string => s.replace(/\s+/g, ' ').trim()

// ───────────────────────────── notebook ─────────────────────────────
const PLAN_RE = /^\s*(?:PLAN|STRATEGY)\s*[:\-—]\s*/i
const PLAN_MARK = 'PLAN: '

interface Parts { plan: string; log: string[] }
function parse(nb: string): Parts {
  const lines = nb.split('\n').filter((l) => l.trim() !== '')
  let plan = ''
  const log: string[] = []
  for (const l of lines) {
    if (l.startsWith(PLAN_MARK) && !plan) plan = l.slice(PLAN_MARK.length)
    else log.push(l)
  }
  return { plan, log }
}
function render(p: Parts): string {
  return [p.plan ? PLAN_MARK + p.plan : '', ...p.log].filter(Boolean).join('\n')
}

/**
 * Store a `note` the model wrote. "PLAN: ..." REPLACES the standing plan; anything else is appended as a dated line ("T3: ..."). The notebook is kept under
 * MEMORY_LIMITS.notebookChars by dropping the oldest dated lines. Returns the stored text (empty when the note was blank).
 */
export function applyNote(mem: AgentMemory, note: unknown, turn: number): string {
  if (typeof note !== 'string') return ''
  const raw = note.trim().slice(0, MEMORY_LIMITS.noteChars)
  if (!raw) return ''
  const p = parse(mem.notebook)
  if (PLAN_RE.test(raw)) {
    // a PLAN note may be followed by dated lines on following lines: first line(s) up to a blank-separated "T<n>:" line are the plan
    const body = raw.replace(PLAN_RE, '')
    const split = body.split(/\n(?=T\d+:)/)
    p.plan = clip(oneLine(split[0]!), MEMORY_LIMITS.planChars)
    for (const extra of split.slice(1)) p.log.push(clip(oneLine(extra), MEMORY_LIMITS.noteChars))
  } else {
    p.log.push(`T${turn}: ${clip(oneLine(raw), MEMORY_LIMITS.noteChars)}`)
  }
  let text = render(p)
  while (text.length > MEMORY_LIMITS.notebookChars && p.log.length > 1) {
    p.log.shift()
    text = render(p)
  }
  if (text.length > MEMORY_LIMITS.notebookChars) text = clip(text, MEMORY_LIMITS.notebookChars)
  mem.notebook = text
  return raw
}

// ───────────────────────────── decisions, recap, ledger ─────────────────────────────
export function recordDecision(mem: AgentMemory, turn: number, text: string): void {
  mem.lastTurn = turn
  mem.lastDecisions.push(clip(oneLine(text), MEMORY_LIMITS.decisionChars))
  while (mem.lastDecisions.length > MEMORY_LIMITS.lastDecisions) mem.lastDecisions.shift()
}

/** A new turn began: fold the finished turn's decisions into one recap line and reset the per-turn counters. Returns true when it rolled. */
export function rollTurn(mem: AgentMemory, turn: number): boolean {
  if (turn === mem.lastTurn) return false
  if (mem.lastTurn > 0 && mem.lastDecisions.length) {
    mem.recap.push(clip(`T${mem.lastTurn}: ${mem.lastDecisions.map((d) => d.replace(/\s*\(.*$/, '')).join('; ')}`, MEMORY_LIMITS.recapLineChars))
  }
  mem.lastDecisions = []
  mem.chatBudgetUsed = 0
  mem.lastTurn = turn
  return true
}

export function addLedger(mem: AgentMemory, e: LedgerEntry): void {
  const l = (mem.ledger ??= [])
  l.push({ ...e, text: clip(oneLine(e.text), MEMORY_LIMITS.ledgerChars) })
  while (l.length > MEMORY_LIMITS.ledger) l.shift()
}

/** The recap grew past the limit: summarise the oldest half with one cheap call (falls back to a deterministic cut when the call fails). */
export function needsSummary(mem: AgentMemory): boolean {
  return mem.recap.length > MEMORY_LIMITS.recapSummarizeAt
}
export async function summarizeRecap(mem: AgentMemory, client: LlmClient, signal?: AbortSignal): Promise<UsageTotals> {
  let used = zeroUsage()
  const n = Math.floor(mem.recap.length / 2)
  if (n < 2) return used
  const old = mem.recap.slice(0, n)
  let text = ''
  try {
    const r = await client.call(
      {
        model: 'claude-haiku-5-5',
        system: [{ text: 'You compress a board-game player\'s private turn log. Keep names, numbers, promises kept or broken, alliances and grudges. Plain text, one paragraph, no preamble.' }],
        messages: [{ role: 'user', content: `Compress these lines to at most ${MEMORY_LIMITS.summaryChars} characters:\n${old.join('\n')}` }],
        tools: [],
        max_tokens: 500,
        label: 'summary',
      },
      { signal },
    )
    used = usageTotals('claude-haiku-5-5', r.usage)
    text = r.content.map((b) => (b.type === 'text' ? b.text : '')).join(' ')
  } catch (e) {
    if ((e as { name?: string }).name === 'AbortError') throw e
  }
  text = oneLine(text)
  if (!text) text = old.map((l) => l.replace(/^T(\d+): /, 'T$1 ')).join(' | ')
  mem.recap = [`EARLIER (T${old[0]!.match(/^T(\d+)/)?.[1] ?? '?'}-${old[old.length - 1]!.match(/^T(\d+)/)?.[1] ?? '?'}): ${clip(text, MEMORY_LIMITS.summaryChars)}`, ...mem.recap.slice(n)]
  return used
}

// ───────────────────────────── prompt text ─────────────────────────────
/** The private-memory section of the system prompt (the last, uncached block). Empty memory still prints headings so the structure is stable. */
export function memoryPrompt(mem: AgentMemory): string {
  const p = parse(mem.notebook)
  const L: string[] = []
  L.push('## YOUR PRIVATE MEMORY (nobody else can see this; update it through the `note` field)')
  L.push('Standing plan: ' + (p.plan || '(none yet: write one with a note that starts with "PLAN:")'))
  L.push('Notebook:')
  if (p.log.length) for (const l of p.log) L.push('- ' + l)
  else L.push('- (empty)')
  L.push('Earlier turns:')
  if (mem.recap.length) for (const l of mem.recap) L.push('- ' + l)
  else L.push('- (nothing yet)')
  const led = mem.ledger ?? []
  L.push('What you have said and done with other seats (words bind nobody; transfers are final):')
  if (led.length) for (const e of led) L.push(`- T${e.turn} ${e.kind}: ${e.text}`)
  else L.push('- (nothing yet)')
  return L.join('\n')
}

/** Validate and normalise memories read from a save (anything malformed is replaced by an empty field; never throws). */
export function sanitizeMemory(m: unknown): AgentMemory {
  const out = newMemory()
  if (!m || typeof m !== 'object') return out
  const o = m as Record<string, unknown>
  const str = (v: unknown): string => (typeof v === 'string' ? v : '')
  const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
  const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
  out.notebook = clip(str(o.notebook), MEMORY_LIMITS.notebookChars)
  out.recap = strs(o.recap).slice(-60)
  out.lastDecisions = strs(o.lastDecisions).slice(-MEMORY_LIMITS.lastDecisions)
  out.ledger = Array.isArray(o.ledger)
    ? (o.ledger as unknown[])
        .filter((e): e is LedgerEntry => !!e && typeof e === 'object' && typeof (e as LedgerEntry).text === 'string')
        .map((e) => ({ turn: num(e.turn), kind: (['deal', 'promise', 'betrayal', 'note'] as const).includes(e.kind) ? e.kind : 'note', text: clip(e.text, MEMORY_LIMITS.ledgerChars) }))
        .slice(-MEMORY_LIMITS.ledger)
    : []
  out.lastSeenLogIndex = num(o.lastSeenLogIndex)
  out.lastSeenChatId = num(o.lastSeenChatId)
  out.lastTurn = num(o.lastTurn)
  out.chatBudgetUsed = num(o.chatBudgetUsed)
  out.calls = num(o.calls)
  const u = (o.usage ?? {}) as Record<string, unknown>
  out.usage = { inTok: num(u.inTok), outTok: num(u.outTok), cacheRead: num(u.cacheRead), cacheWrite: num(u.cacheWrite), usd: num(u.usd) }
  const rel = sanitizeRelations(o.relations)
  if (rel) out.relations = rel
  return out
}
