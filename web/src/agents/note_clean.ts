// Note hygiene for the agents' private notebooks (applied by runtime.ts BEFORE memory.applyNote stores a note).
// Real-model review: Haiku notes restated numbers the board already shows ("bought luxury (VP 2, cash 4)", "P0 projected leader (7 VP)"), which go stale within a turn,
// repeated the same advice every call ("Keep cash for T2 retirements") and started with their own turn prefix, so the stored line read "T2: T2: ...".
// Pure text functions, no game or model knowledge: deterministic, bounded, never throw.
//   cleanNote(raw, notebook)  -> the note without repeated turn prefixes, stat parentheticals, board restatements and clauses the notebook already says ('' = nothing new)
//   tidyNotebook(notebook)    -> the same repairs applied to an already stored notebook (loaded saves): collapses "T2: T2:" and drops repeated clauses

const PLAN_RE = /^\s*(?:PLAN|STRATEGY)\s*[:\-—]\s*/i
const TURN_PREFIX = /^\s*(?:(?:T|Turn\s*)\d+\s*[:\-—]\s*)+/i
const MULTI_PREFIX = /^((?:T\d+:\s*){2,})/

/** a number with the thing it counts: "cash 4", "VP 2", "£5", "7 VP" */
const STAT = String.raw`(?:(?:cash|vp|vps|balance|debt|standing|treasury|power|shares?|votes?|projected)\s*[:=]?\s*[£$]?-?\d+(?:\.\d+)?(?:\s*vp)?|[£$]?-?\d+(?:\.\d+)?\s*(?:vp|vps|power)\b)`
/** words that may sit inside a parenthesis of pure statistics: "(leader projected 7)", "(cash 4, VP 2)", "(after luxury)" */
const STAT_WORDS = new Set(['cash', 'vp', 'vps', 'balance', 'debt', 'standing', 'treasury', 'power', 'share', 'shares', 'vote', 'votes', 'projected', 'projection', 'leader', 'leading', 'lead', 'leads', 'now', 'after', 'before', 'left', 'and', 'at', 'is', 'total'])
function stripStatParens(c: string): string {
  return c.replace(/\s*\(([^()]*)\)/g, (m, inner: string) => {
    if (!/\d/.test(inner)) return /^\s*(?:after|before)\s+\w+\s*$/i.test(inner) ? '' : m
    const rest = inner.toLowerCase().replace(/[£$+\-]?\d+(?:\.\d+)?/g, ' ').split(/[^a-z]+/).filter((w) => w && !STAT_WORDS.has(w))
    return rest.length ? m : ''
  })
}
/** a trailing statistic in a list ("bought luxury, cash £4, VP 2"): only after a comma or semicolon, so "converts with Debt 3" keeps its reason */
const STAT_TAIL = new RegExp(String.raw`\s*[,;]\s*(?:now|is|at|=|:)?\s*${STAT}(?=\s*(?:[,;.]|$))`, 'gi')
/** a clause that only says where the board stands ("Player 1 leads VP", "P0 projected leader", "Cash 7 after luxury") */
const RESTATEMENT = /\b(?:leads?|leader|leading|ahead|trails?|behind|projected|projection|top of)\b|^\s*(?:cash|vp|balance|debt|standing|treasury)\b/i
/** words that make a clause a stance or a commitment, never a restatement */
/** a short statement of what the seat itself just did: the decision log already holds it */
const OWN_ACTION = /^(?:bought|buy|purchased|enlisted|took|taken|allocated|cast|voted|passed|chose|picked|fitted|leased|paid)\b/i
const STANCE = /\b(?:owe[sd]?|promis\w*|told|tell|bluff\w*|lie[sd]?|lying|deal\w*|offer\w*|agree\w*|asked|ask|ally|allies|betray\w*|grudge\w*|will|intend\w*|plan\w*|refus\w*|declin\w*|accept\w*|trust\w*|friendly|watch\w*|threat\w*|blackmail\w*|secret\w*|repay\w*|loan\w*|backed|support\w*|hostile|enem\w*|revenge|punish\w*|target\w*|avoid|never|always|must|should)\b/i

const STOP = new Set(['the', 'a', 'an', 'to', 'for', 'of', 'and', 'in', 'on', 'at', 'with', 'is', 'are', 'by', 'it', 'as', 'be', 'this', 'that', 't'])
function words(s: string): string[] {
  return s.toLowerCase().replace(/[£$]?\d+(?:\.\d+)?/g, ' ').split(/[^a-z]+/).filter((w) => w && !STOP.has(w))
}
/** two clauses say the same thing when their word sets overlap by 75% or more (numbers ignored) */
function similar(a: string[], b: string[]): boolean {
  if (!a.length || !b.length) return false
  const sa = new Set(a)
  const sb = new Set(b)
  let inter = 0
  for (const w of sa) if (sb.has(w)) inter++
  const union = sa.size + sb.size - inter
  return union > 0 && inter / union >= 0.75
}
const cap = (c: string): string => c.charAt(0).toUpperCase() + c.slice(1)
const clauses = (s: string): string[] => s.split(/(?<=[.;!?])\s+|\n+/).map((c) => c.trim().replace(/[.;]+$/, '').trim()).filter(Boolean)

function stripStats(c: string): string {
  const outside = stripStatParens(c).replace(/\([^()]*\)|[^()]+/g, (seg) => (seg.startsWith('(') ? seg : seg.replace(STAT_TAIL, '')))
  return outside.replace(/\s{2,}/g, ' ').replace(/\s+([,;.])/g, '$1').replace(/[,;]\s*$/, '').trim()
}

/** Everything the notebook already says, as word sets (one per clause, turn prefixes removed). */
function known(notebook: string): string[][] {
  const out: string[][] = []
  for (const line of notebook.split('\n')) {
    const body = line.replace(PLAN_RE, '').replace(TURN_PREFIX, '')
    for (const c of clauses(body)) {
      const w = words(c)
      if (w.length) out.push(w)
    }
  }
  return out
}

/** Does this text carry a stance, plan or commitment (what a note is for), rather than only narrating a routine move? */
const COMMITMENT = /\b(?:owe[sd]?|promis\w*|told|bluff\w*|lie[sd]?|lying|deal\w*|offer\w*|agree\w*|betray\w*|grudge\w*|refus\w*|declin\w*|accept\w*|threat\w*|blackmail\w*|secret\w*|repay\w*|loan\w*|revenge|punish\w*|ally|allies|trust\w*|deceiv\w*|friend\w*|hostile|enem\w*|wants?|suspect\w*|rival\w*)\b/i
export const substantive = (text: string): boolean => PLAN_RE.test(text) || COMMITMENT.test(text)

/** `opts.routineOk` false (a table window that ended in a pass): keep the note only when it carries a stance, plan or commitment. */
export function cleanNote(raw: string, notebook = '', opts: { routineOk?: boolean } = {}): string {
  try {
    const text = raw.trim()
    if (!text) return ''
    if (opts.routineOk === false && !substantive(text)) return ''
    const isPlan = PLAN_RE.test(text)
    const body = text.replace(PLAN_RE, '')
    if (isPlan) {
      // a plan replaces the old plan: repair prefixes and stats, drop repeated clauses inside it, never drop it for being "known"
      const lines = body.split('\n')
      const first = lines[0] ?? ''
      const seen: string[][] = []
      const kept: string[] = []
      for (const c of clauses(stripStats(first.replace(TURN_PREFIX, '')))) {
        const w = words(c)
        if (!w.length || seen.some((s) => similar(s, w))) continue
        if (RESTATEMENT.test(c) && !STANCE.test(c) && w.length <= 9) continue // "Cash 7 after luxury" inside a plan is as stale as anywhere
        seen.push(w)
        kept.push(c)
      }
      const rest = lines.slice(1).map((l) => l.replace(MULTI_PREFIX, (m) => m.trim().split(/\s+/)[0] + ' ')).filter((l) => l.trim())
      const planText = kept.join('. ')
      return planText ? ['PLAN: ' + planText, ...rest].join('\n') : ''
    }
    const mem = known(notebook)
    const seen: string[][] = []
    const kept: string[] = []
    for (const line of body.split('\n')) {
      for (const raw1 of clauses(line.replace(TURN_PREFIX, ''))) {
        const c = stripStats(raw1)
        if (!c) continue
        const w = words(c)
        if (w.length < 2) continue // nothing left but a number or a word
        if (RESTATEMENT.test(c) && !STANCE.test(c) && w.length <= 9) continue // the board says it, and it goes stale
        if (OWN_ACTION.test(c) && !STANCE.test(c) && w.length <= 6) continue // the decision log says it
        if (seen.some((s) => similar(s, w)) || mem.some((m) => similar(m, w))) continue
        seen.push(w)
        kept.push(c)
      }
    }
    return kept.length ? kept.map(cap).join('. ') + '.' : ''
  } catch {
    return raw.trim()
  }
}

/** Repairs for a stored notebook: "T2: T2: x" -> "T2: x", and a dated line that repeats an earlier line is dropped. The PLAN line is kept as it is. */
export function tidyNotebook(notebook: string): string {
  try {
    const out: string[] = []
    const seen: string[][] = []
    for (const line of notebook.split('\n')) {
      if (!line.trim()) continue
      if (/^PLAN:/i.test(line)) { out.push(line); continue }
      if (/^T\d+: SAID to /.test(line)) { out.push(line); continue } // what the seat said that commits it (grudge.ts rememberSaid): kept verbatim, never merged with a similar line
      const fixed = line.replace(MULTI_PREFIX, (m) => m.trim().split(/\s+/)[0] + ' ')
      const body = fixed.replace(TURN_PREFIX, '')
      const kept: string[] = []
      for (const c of clauses(body)) {
        const w = words(c)
        if (!w.length) continue
        if (seen.some((s) => similar(s, w))) continue
        seen.push(w)
        kept.push(c)
      }
      if (!kept.length) continue
      const prefix = /^\s*(T\d+):/i.exec(fixed)?.[1]
      out.push((prefix ? prefix + ': ' : '') + kept.join('. ') + '.')
    }
    return out.join('\n')
  } catch {
    return notebook
  }
}
