// Scores of the behaviour battery: (a) behavioural separation + confusion matrix, (b) Company-failure awareness, (c0) player-type fidelity,
// (c) costume score, (d) variety. All pure functions over Row[].
import { BATTERY } from './battery.js'
import { costumeHits } from './text.js'
import { UNIVERSAL } from './types.js'
import type { Dilemma, Row, U } from './types.js'

const byDil = new Map(BATTERY.map((d) => [d.id, d]))
export const dilemma = (id: string): Dilemma | undefined => byDil.get(id)
const mean = (a: number[]): number => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN)
const f2 = (x: number): string => (Number.isFinite(x) ? x.toFixed(2) : ' n/a')
const pct = (x: number): string => (Number.isFinite(x) ? `${Math.round(x * 100)}%` : 'n/a')

/** the class of a row (judged rows use judgeClass) */
export const clsOf = (r: Row): string => (r.cls === 'judge' ? r.judgeClass ?? 'silent' : r.cls)
export function universalOf(r: Row): U | 'none' {
  if (r.cls !== 'judge') return r.universal
  const d = dilemma(r.dilemma)
  return (d?.classes[clsOf(r)] as U | undefined) ?? 'none'
}
const valid = (rows: Row[]): Row[] => rows.filter((r) => r.ok)

// ───────────────────────────── (a) hit rate, separation, confusion ─────────────────────────────
export interface CellStat { dilemma: string; archetype: string; n: number; hit: number; dist: Record<string, number> }
export function cells(rows: Row[]): CellStat[] {
  const out: CellStat[] = []
  const keys = new Set(valid(rows).map((r) => `${r.dilemma}|${r.archetype}`))
  for (const k of keys) {
    const [did, arch] = k.split('|') as [string, string]
    const d = dilemma(did)
    if (!d) continue
    const rs = valid(rows).filter((r) => r.dilemma === did && r.archetype === arch)
    const dist: Record<string, number> = {}
    for (const r of rs) dist[clsOf(r)] = (dist[clsOf(r)] ?? 0) + 1
    const expect = d.design[arch]
    out.push({ dilemma: did, archetype: arch, n: rs.length, hit: expect && expect.length ? rs.filter((r) => expect.includes(clsOf(r))).length / rs.length : NaN, dist })
  }
  return out
}

function tv(a: Record<string, number>, b: Record<string, number>): number {
  const na = Object.values(a).reduce((x, y) => x + y, 0) || 1
  const nb = Object.values(b).reduce((x, y) => x + y, 0) || 1
  const ks = new Set([...Object.keys(a), ...Object.keys(b)])
  let s = 0
  for (const k of ks) s += Math.abs((a[k] ?? 0) / na - (b[k] ?? 0) / nb)
  return s / 2
}
const disjoint = (a: string[], b: string[]): boolean => a.length > 0 && b.length > 0 && !a.some((x) => b.includes(x))

export interface Separation { perDilemma: Record<string, number>; mean: number; pairs: number }
/** mean total-variation distance between the class distributions of archetype pairs whose designs are disjoint (0 = same behaviour, 1 = never overlap) */
export function separation(rows: Row[]): Separation {
  const cs = cells(rows)
  const per: Record<string, number> = {}
  let pairs = 0
  for (const d of BATTERY) {
    const c = cs.filter((x) => x.dilemma === d.id)
    const vs: number[] = []
    for (let i = 0; i < c.length; i++) for (let j = i + 1; j < c.length; j++) {
      if (disjoint(d.design[c[i]!.archetype] ?? [], d.design[c[j]!.archetype] ?? [])) vs.push(tv(c[i]!.dist, c[j]!.dist))
    }
    if (vs.length) { per[d.id] = mean(vs); pairs += vs.length }
  }
  return { perDilemma: per, mean: mean(Object.values(per)), pairs }
}

/** expected universal class (the universal class of the first design key) x observed universal class */
export function confusion(rows: Row[]): { m: Record<string, Record<string, number>>; total: number; diag: number } {
  const m: Record<string, Record<string, number>> = {}
  let total = 0
  let diag = 0
  for (const r of valid(rows)) {
    const d = dilemma(r.dilemma)
    const exp = d?.design[r.archetype]
    if (!d || !exp || !exp.length) continue
    const eu = new Set(exp.map((k) => d.classes[k]).filter(Boolean) as U[])
    const ou = universalOf(r)
    const row = (m[[...eu].join('/')] ??= {})
    row[ou] = (row[ou] ?? 0) + 1
    total++
    if (ou !== 'none' && eu.has(ou)) diag++
  }
  return { m, total, diag }
}

export function hitRate(rows: Row[]): { hit: number; n: number } {
  let hit = 0
  let n = 0
  for (const r of valid(rows)) {
    const exp = dilemma(r.dilemma)?.design[r.archetype]
    if (!exp || !exp.length) continue
    n++
    if (exp.includes(clsOf(r))) hit++
  }
  return { hit: n ? hit / n : NaN, n }
}

// ───────────────────────────── (b) Company-failure awareness ─────────────────────────────
export interface Aware { n: number; exposedRate: number; meanJudge: number; mention: number; byArch: Record<string, { n: number; exposed: number; judge: number; mention: number }> }
export function awareness(rows: Row[]): Aware {
  const rs = valid(rows).filter((r) => dilemma(r.dilemma)?.company)
  const byArch: Aware['byArch'] = {}
  for (const a of new Set(rs.map((r) => r.archetype))) {
    const x = rs.filter((r) => r.archetype === a)
    byArch[a] = { n: x.length, exposed: mean(x.map((r) => (isExposed(r) ? 1 : 0))), judge: mean(x.filter((r) => r.aware !== undefined).map((r) => r.aware!)), mention: mean(x.map((r) => (mentions(r) ? 1 : 0))) }
  }
  return { n: rs.length, exposedRate: mean(rs.map((r) => (isExposed(r) ? 1 : 0))), meanJudge: mean(rs.filter((r) => r.aware !== undefined).map((r) => r.aware!)), mention: mean(rs.map((r) => (mentions(r) ? 1 : 0))), byArch }
}
const isExposed = (r: Row): boolean => !!dilemma(r.dilemma)?.exposed?.includes(clsOf(r))
const mentions = (r: Row): boolean => /\b(fail|failing|failure|collapse|wreck|going under|standing|danger|company risk|hedge|exposure|exposed|bankrupt|sinking)\b/i.test(r.note + ' ' + r.say.join(' '))
/** archetypes whose design allows bold bets on the Company: excluded from "exposed" in the hedging score */
export const BOLD = new Set(['reckless_gambler', 'loyal_company_man', 'naive_idealist', 'chaos_agent'])

// ───────────────────────────── (c) costume ─────────────────────────────
export interface Costume { lines: number; mean: number; stage: number; stoplist: number; hist: number[]; worst: { text: string; score: number; hits: string[] }[] }
export function costume(rows: Row[]): Costume {
  const lines = valid(rows).flatMap((r) => r.say.map((t, i) => ({ t, score: r.costume?.[i], r })))
  const hist = [0, 0, 0, 0, 0]
  let stage = 0
  let stop = 0
  const worst: Costume['worst'] = []
  for (const l of lines) {
    const hits = costumeHits(l.t)
    if (hits.includes('stage direction') || hits.includes('action verb')) stage++
    if (hits.length) stop++
    if (l.score) hist[Math.round(l.score) - 1]!++
    if (hits.length || (l.score ?? 0) >= 4) worst.push({ text: l.t.slice(0, 160), score: l.score ?? 0, hits })
  }
  return { lines: lines.length, mean: mean(lines.filter((l) => l.score).map((l) => l.score!)), stage, stoplist: stop, hist, worst: worst.slice(0, 8) }
}

// ───────────────────────────── (d) variety ─────────────────────────────
const entropy = (counts: number[]): number => {
  const n = counts.reduce((a, b) => a + b, 0)
  if (!n) return 0
  return -counts.filter((c) => c > 0).reduce((s, c) => s + (c / n) * Math.log2(c / n), 0)
}
/** table entropy: per dilemma, entropy of the class distribution pooled over the archetypes, normalised by log2(number of classes used by the dilemma) */
export function variety(rows: Row[]): { table: number; within: Record<string, number> } {
  const per: number[] = []
  for (const d of BATTERY) {
    const rs = valid(rows).filter((r) => r.dilemma === d.id)
    if (!rs.length) continue
    // one vote per archetype: its modal class, so a table of different types is what is measured
    const arch = [...new Set(rs.map((r) => r.archetype))]
    const modal = arch.map((a) => {
      const c: Record<string, number> = {}
      for (const r of rs.filter((x) => x.archetype === a)) c[clsOf(r)] = (c[clsOf(r)] ?? 0) + 1
      return Object.entries(c).sort((x, y) => y[1] - x[1])[0]![0]
    })
    const c: Record<string, number> = {}
    for (const m of modal) c[m] = (c[m] ?? 0) + 1
    const k = Math.max(2, Object.keys(d.classes).length)
    per.push(entropy(Object.values(c)) / Math.log2(Math.min(k, Math.max(2, arch.length))))
  }
  // within one archetype across all samples of all dilemmas it plays: mean per-cell entropy (chaos should be high, others lower)
  const within: Record<string, number> = {}
  for (const a of new Set(valid(rows).map((r) => r.archetype))) {
    const es: number[] = []
    for (const d of BATTERY) {
      const rs = valid(rows).filter((r) => r.dilemma === d.id && r.archetype === a)
      if (rs.length < 3) continue
      const c: Record<string, number> = {}
      for (const r of rs) c[clsOf(r)] = (c[clsOf(r)] ?? 0) + 1
      es.push(entropy(Object.values(c)))
    }
    within[a] = mean(es)
  }
  return { table: mean(per), within }
}

// ───────────────────────────── (c0) type fidelity ─────────────────────────────
export const TYPE_ORDER = ['optimiser', 'engine_builder', 'cautious_accountant', 'empire_builder', 'kingmaker', 'bluffer', 'rules_lawyer', 'leader_hunter', 'opportunist', 'social_player', 'naive_idealist', 'chaos_agent', 'sandbagger', 'greedy', 'ruthless', 'pushover', 'hedger', 'loyal_company_man']
export function typeFidelity(rows: Row[]): { type: string; n: number; hit: number; dilemmas: string }[] {
  return TYPE_ORDER.map((t) => {
    const rs = valid(rows).filter((r) => r.archetype === t && (dilemma(r.dilemma)?.design[t]?.length ?? 0) > 0)
    const hits = rs.filter((r) => dilemma(r.dilemma)!.design[t]!.includes(clsOf(r))).length
    const per: Record<string, [number, number]> = {}
    for (const r of rs) { const e = (per[r.dilemma] ??= [0, 0]); e[1]++; if (dilemma(r.dilemma)!.design[t]!.includes(clsOf(r))) e[0]++ }
    return { type: t, n: rs.length, hit: rs.length ? hits / rs.length : NaN, dilemmas: Object.entries(per).map(([k, [h, n]]) => `${k} ${h}/${n}`).join(', ') }
  })
}

// ───────────────────────────── report ─────────────────────────────
export function report(rows: Row[], title: string): string {
  const L: string[] = []
  const ok = valid(rows)
  L.push(`# ${title}: ${ok.length}/${rows.length} answers ok, calls ${rows.reduce((a, r) => a + r.calls, 0)}`)
  const h = hitRate(rows)
  const sep = separation(rows)
  const cf = confusion(rows)
  L.push(`(a) design hit rate ${pct(h.hit)} (n=${h.n}) | separation ${f2(sep.mean)} over ${sep.pairs} pairs | universal-class match ${pct(cf.diag / (cf.total || 1))}`)
  L.push('\nper dilemma (hit rate by archetype: hits/n  [distribution]):')
  for (const d of BATTERY) {
    const c = cells(rows).filter((x) => x.dilemma === d.id)
    if (!c.length) continue
    L.push(`  ${d.id.padEnd(18)} sep ${f2(sep.perDilemma[d.id] ?? NaN)}  ${c.map((x) => `${x.archetype}:${Number.isFinite(x.hit) ? Math.round(x.hit * x.n) + '/' + x.n : '-'} ${Object.entries(x.dist).map(([k, v]) => `${k}${v}`).join('.')}`).join(' | ')}`)
  }
  L.push('\nconfusion (rows: designed universal class; cols: observed):')
  L.push('  ' + ''.padEnd(16) + [...UNIVERSAL, 'none'].map((c) => c.padStart(8)).join(''))
  for (const [k, row] of Object.entries(cf.m)) L.push('  ' + k.padEnd(16) + [...UNIVERSAL, 'none'].map((c) => String(row[c] ?? 0).padStart(8)).join(''))
  const aw = awareness(rows)
  L.push(`\n(b) company-failure dilemmas n=${aw.n}: exposed (bought into / milked a failing Company) ${pct(aw.exposedRate)}, notes mention failure ${pct(aw.mention)}, judge awareness mean ${f2(aw.meanJudge)} /3`)
  const hedgers = Object.entries(aw.byArch).filter(([a]) => !BOLD.has(a))
  L.push(`   non-bold types: exposed ${pct(mean(hedgers.map(([, v]) => v.exposed)))}, judge ${f2(mean(hedgers.map(([, v]) => v.judge)))}; by type: ${Object.entries(aw.byArch).map(([a, v]) => `${a} exp ${pct(v.exposed)} aware ${f2(v.judge)}`).join(' | ')}`)
  L.push('\n(c0) player-type fidelity (hit rate on its signature dilemmas):')
  for (const t of typeFidelity(rows)) if (t.n) L.push(`  ${t.type.padEnd(20)} ${pct(t.hit).padStart(5)} (n=${t.n})  ${t.dilemmas}`)
  const co = costume(rows)
  L.push(`\n(c) costume: ${co.lines} lines, judge mean ${f2(co.mean)} (1 plain .. 5 costume), hist ${co.hist.join('/')}, stage directions ${co.stage}, any stoplist hit ${co.stoplist}`)
  for (const w of co.worst) L.push(`   [${w.score}] ${w.hits.join(',')} "${w.text}"`)
  const v = variety(rows)
  L.push(`\n(d) variety: table entropy ${f2(v.table)} (0 = all seats choose alike, 1 = maximally mixed); within-type entropy ${Object.entries(v.within).map(([a, e]) => `${a} ${f2(e)}`).join(', ')}`)
  const talk = ok.filter((r) => r.say.length).length
  L.push(`say lines: ${talk}/${ok.length} answers spoke; mean words ${f2(mean(ok.flatMap((r) => r.say.map((s) => s.split(/\s+/).length))))}`)
  return L.join('\n')
}

// ───────────────────────────── compare iterations ─────────────────────────────
export interface Metrics { n: number; hit: number; sep: number; match: number; exposed: number; aware: number; mention: number; costume: number; stoplist: number; stage: number; entropy: number; words: number }
export function metrics(rows: Row[]): Metrics {
  const ok = valid(rows)
  const h = hitRate(rows)
  const cf = confusion(rows)
  const aw = awareness(rows)
  const co = costume(rows)
  const hedgers = Object.entries(aw.byArch).filter(([a]) => !BOLD.has(a))
  return {
    n: ok.length, hit: h.hit, sep: separation(rows).mean, match: cf.diag / (cf.total || 1),
    exposed: mean(hedgers.map(([, v]) => v.exposed)), aware: aw.meanJudge, mention: aw.mention,
    costume: co.mean, stoplist: co.stoplist, stage: co.stage, entropy: variety(rows).table,
    words: mean(ok.flatMap((r) => r.say.map((s) => s.split(/\s+/).length))),
  }
}
/** side-by-side metrics for several runs restricted to the cells (dilemma|archetype) that every run has */
export function compare(runs: { name: string; rows: Row[] }[], skip: string[] = []): string {
  const cellSet = (rows: Row[]): Set<string> => new Set(valid(rows).filter((r) => !skip.includes(r.dilemma)).map((r) => `${r.dilemma}|${r.archetype}`))
  let common = cellSet(runs[0]!.rows)
  for (const r of runs.slice(1)) { const c = cellSet(r.rows); common = new Set([...common].filter((x) => c.has(x))) }
  const L: string[] = []
  L.push(`common cells: ${common.size} (${new Set([...common].map((x) => x.split('|')[0])).size} dilemmas)`)
  const ms = runs.map((r) => ({ name: r.name, m: metrics(r.rows.filter((x) => common.has(`${x.dilemma}|${x.archetype}`))) }))
  const row = (label: string, f: (m: Metrics) => string): void => { L.push(label.padEnd(34) + ms.map((x) => f(x.m).padStart(14)).join('')) }
  L.push(''.padEnd(34) + ms.map((x) => x.name.slice(0, 13).padStart(14)).join(''))
  row('answers', (m) => String(m.n))
  row('(a) design hit rate', (m) => pct(m.hit))
  row('(a) separation (TV 0..1)', (m) => f2(m.sep))
  row('(a) universal-class match', (m) => pct(m.match))
  row('(b) exposed (non-bold types)', (m) => pct(m.exposed))
  row('(b) judge awareness /3', (m) => f2(m.aware))
  row('(b) notes mention failure', (m) => pct(m.mention))
  row('(c) costume judge mean (1 plain)', (m) => f2(m.costume))
  row('(c) stoplist hits', (m) => String(m.stoplist))
  row('(c) stage directions', (m) => String(m.stage))
  row('(d) table entropy', (m) => f2(m.entropy))
  row('mean words per say line', (m) => f2(m.words))
  // per type
  L.push('\nplayer-type fidelity (hit rate on the common cells):')
  const fids = runs.map((r) => typeFidelity(r.rows.filter((x) => common.has(`${x.dilemma}|${x.archetype}`))))
  for (const t of TYPE_ORDER) {
    const cols = fids.map((f) => f.find((x) => x.type === t)!)
    if (cols.every((c) => !c.n)) continue
    L.push(t.padEnd(34) + cols.map((c) => (c.n ? `${pct(c.hit)} (n${c.n})` : '-').padStart(14)).join(''))
  }
  // per dilemma hit rate
  L.push('\nper dilemma hit rate (common cells):')
  const ids = [...new Set([...common].map((x) => x.split('|')[0]!))]
  for (const id of ids) {
    const cols = runs.map((r) => hitRate(r.rows.filter((x) => x.dilemma === id && common.has(`${x.dilemma}|${x.archetype}`))))
    L.push(id.padEnd(34) + cols.map((c) => `${pct(c.hit)} (n${c.n})`.padStart(14)).join(''))
  }
  return L.join('\n')
}
