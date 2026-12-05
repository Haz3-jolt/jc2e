// Independent review harness for beats (engine/NOTES/beats*.md).
// usage: tsx scripts/beats_review.ts [games=300] [seed0=1000] [-v]
// For every apply of N random games (all scenarios; normal / draft / Deregulation-from-the-start (firms) / Crown solo / Crown two-player):
//   1. parity: apply(s,a) and apply(s,a,{beats:true}) give the same state + log; the input state is not mutated; beat.data shares no object with the live state
//   2. text: no raw ids / NaN / undefined / [object / braces
//   3. money: every beat's `flows` equal the real change of the tracked pots between consecutive snapshots (reported per kind, Crown / firms / plain)
//   4. order: each beat's data agrees with ITS OWN snapshot (the mutation it announces has already happened) and differs from the previous one
//   5. coverage: which state paths each beat kind changes, and which paths change AFTER the last beat of an apply (= unnarrated mutations), by phase / action
import { chooseAction, makeRng } from '../src/bot.js'
import { apply, isOver, legalActions, legalSideActions, newGame } from '../src/engine.js'
import { ORDER_IDS, REGION_DEFS } from '../src/data/index.js'
import type { Beat } from '../src/beats.js'
import type { Action, GameConfig, GameState, ScenarioId } from '../src/types.js'

const argv = process.argv.slice(2)
const games = Number(argv.filter((a) => !a.startsWith('-'))[0] ?? 300)
const seed0 = Number(argv.filter((a) => !a.startsWith('-'))[1] ?? 1000)
const verbose = argv.includes('-v')
const SCOPE = new Set(['events', 'revenue', 'bonuses', 'upkeep', 'london', 'operation'])
const SCEN: ScenarioId[] = ['1710', '1758', '1813', 'long_1710']

// ───────────── helpers ─────────────
const J = (x: unknown): string => JSON.stringify(x)
const ledger = (s: GameState): Record<string, number> => {
  const L: Record<string, number> = { balance: s.company.balance }
  for (const p of s.players) {
    L[`player:${p.id}`] = p.cash
    if (p.firm) L[`firm:${p.id}`] = p.firm.london + p.firm.india
  }
  for (const [o, off] of Object.entries(s.offices)) L[`office:${o}`] = off.treasury
  return L
}
const flowsOf = (b: Beat): { from: string; to: string; amount: number }[] => (Array.isArray(b.data.flows) ? (b.data.flows as { from: string; to: string; amount: number }[]) : [])
function moneyDelta(prev: GameState, snap: GameState, flows: { from: string; to: string; amount: number }[]): string | null {
  const L0 = ledger(prev)
  const L1 = ledger(snap)
  const c: Record<string, number> = {}
  for (const f of flows) {
    if (f.to in L1) c[f.to] = (c[f.to] ?? 0) + f.amount
    if (f.from in L1) c[f.from] = (c[f.from] ?? 0) - f.amount
  }
  const bad: string[] = []
  for (const k of new Set([...Object.keys(L0), ...Object.keys(L1), ...Object.keys(c)])) {
    const real = (L1[k] ?? 0) - (L0[k] ?? 0)
    if (real !== (c[k] ?? 0)) bad.push(`${k}: real ${real} vs flows ${c[k] ?? 0}`)
  }
  return bad.length ? bad.join('; ') : null
}
const MAPS = new Set(['regions', 'orders', 'offices', 'ships', 'enterprises', 'armies', 'writers', 'power'])
const SKIP = new Set(['log', 'actionCount', 'rng', 'ctx', 'step', 'pending', 'nextPendingId', 'phase'])
const DEPTH = Number(process.env.DEPTH ?? 3)
function diffPaths(a: unknown, b: unknown, path: string[], out: Set<string>, depth = DEPTH): void {
  if (J(a) === J(b)) return
  if (path.length >= depth || typeof a !== 'object' || typeof b !== 'object' || a === null || b === null || Array.isArray(a) !== Array.isArray(b)) {
    out.add(path.join('.'))
    return
  }
  const keys = new Set([...Object.keys(a as object), ...Object.keys(b as object)])
  for (const k of keys) {
    if (path.length === 0 && SKIP.has(k)) continue
    const seg = path.length === 1 && MAPS.has(path[0]!) ? '*' : Array.isArray(a) ? '[]' : k
    const next = Array.isArray(a) ? path : [...path, seg]
    diffPaths((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], next, out, depth)
  }
}
const diffOf = (a: GameState, b: GameState): string[] => {
  const o = new Set<string>()
  diffPaths(a, b, [], o)
  return [...o].sort()
}

// raw-id detection
const RAW_IDS = new Set<string>([...Object.keys(REGION_DEFS), ...ORDER_IDS])
const LOWER_IDS = new Set<string>([...Object.keys(REGION_DEFS), 'bombay', 'madras', 'bengal'])
const RAW_RE: RegExp[] = [
  /\b[a-z]{2,}(?:_[a-z0-9]+)+\b/, //  snake_case ids
  /\b[a-z]+:\d+\b/, //                  ws:1, player:2
  /\b(?:office|player|region|order|firm):[\w]+/,
  /\bundefined\b|\bNaN\b|\[object|\bnull\b|[{}]|Infinity/,
  /£-|£\s*\)|£$|£ /, //                  malformed money
  /\b(?:true|false)\b/,
]
function textProblems(t: string): string[] {
  const out: string[] = []
  for (const re of RAW_RE) {
    const m = re.exec(t)
    if (m) out.push(m[0])
  }
  for (const w of t.split(/[^A-Za-z0-9_]+/)) if (w.length > 3 && RAW_IDS.has(w) && /[_0-9]/.test(w)) out.push(w)
  for (const w of t.split(/[^A-Za-z0-9_]+/)) if (w.length > 3 && LOWER_IDS.has(w)) out.push(`lowercase id ${w}`)
  return out
}

// object identity walk (does a beat's data alias the live state?)
function collectObjects(x: unknown, set: Set<object>): void {
  if (typeof x !== 'object' || x === null || set.has(x)) return
  set.add(x)
  for (const v of Object.values(x)) collectObjects(v, set)
}
function aliases(x: unknown, live: Set<object>, seen = new Set<object>()): boolean {
  if (typeof x !== 'object' || x === null || seen.has(x)) return false
  if (live.has(x)) return true
  seen.add(x)
  return Object.values(x).some((v) => aliases(v, live, seen))
}

// ───────────── accounting ─────────────
const problems: Record<string, { n: number; sample: string }> = {}
const note = (key: string, sample: string): void => {
  const p = (problems[key] ??= { n: 0, sample })
  p.n++
}
const kindCount: Record<string, number> = {}
const topicCount: Record<string, number> = {}
const perKindPaths: Record<string, Record<string, number>> = {}
const tailPaths: Record<string, Record<string, number>> = {}
const noBeatPhases: Record<string, number> = {}
let applies = 0
let appliesWithBeats = 0
let beatsTotal = 0

const bump = (m: Record<string, Record<string, number>>, k: string, paths: string[]): void => {
  const r = (m[k] ??= {})
  for (const p of paths) r[p] = (r[p] ?? 0) + 1
}

/** Check that a beat's data agrees with its own snapshot (the mutation is already in it) and with the previous one. */
function consistency(prev: GameState, b: Beat, tag: string): void {
  const s = b.state
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const S = s as any
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const P = prev as any
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const d = b.data as Record<string, any>
  const bad = (msg: string): void => note(`ORDER ${b.kind}: ${msg}`, `${tag} :: ${b.text}`)
  switch (b.kind) {
    case 'event_draw': {
      if (s.events.stack.includes(d.tileId)) bad('tile still on the stack in its own draw beat')
      if (s.events.discard.includes(d.tileId)) bad('tile already in the discard in its draw beat')
      break
    }
    case 'order_close':
      for (const o of d.orders ?? []) {
        if (!s.orders[o.id]?.closed) bad(`order ${o.id} not closed in snapshot`)
        if (prev.orders[o.id]?.closed && !prev.orders[o.id]?.filled) bad(`order ${o.id} was already closed before`)
        if (s.orders[o.id]?.writer) bad(`order ${o.id} still has a writer`)
      }
      break
    case 'tower':
      if (S.regions[d.region]?.tower !== d.level) bad(`snapshot tower ${S.regions[d.region]?.tower} != level ${d.level}`)
      if (P.regions[d.region]?.tower !== d.before) bad(`previous tower ${P.regions[d.region]?.tower} != before ${d.before}`)
      break
    case 'unrest':
      if (S.regions[d.region]?.unrest !== d.after) bad(`snapshot unrest ${S.regions[d.region]?.unrest} != after ${d.after}`)
      if (P.regions[d.region]?.unrest !== d.before) bad(`previous unrest ${P.regions[d.region]?.unrest} != before ${d.before}`)
      break
    case 'standing':
      if (s.company.standing !== d.after) bad(`snapshot standing ${s.company.standing} != after ${d.after}`)
      if (prev.company.standing !== d.before) bad(`previous standing ${prev.company.standing} != before ${d.before}`)
      break
    case 'debt':
      if (s.company.debt !== d.after) bad(`snapshot debt ${s.company.debt} != after ${d.after}`)
      if (prev.company.debt !== d.before) bad(`previous debt ${prev.company.debt} != before ${d.before}`)
      break
    case 'elephant':
      if (s.elephant.region !== d.to.region || s.elephant.facing !== d.to.facing) bad('elephant not at its destination in the snapshot')
      if (prev.elephant.region !== d.from.region || prev.elephant.facing !== d.from.facing) bad('elephant was not at `from` before')
      break
    case 'expense':
    case 'calico':
      if (typeof d.balanceAfter === 'number' && d.category !== 'other' && s.company.balance !== d.balanceAfter) bad(`snapshot balance ${s.company.balance} != balanceAfter ${d.balanceAfter}`)
      break
    case 'loan':
      if (s.company.debt !== d.debtAfter && !d.royalProtection) bad(`snapshot debt ${s.company.debt} != debtAfter ${d.debtAfter}`)
      break
    case 'trade_fill':
      if (d.by === 'company' && !(s.orders[d.order]?.writer || s.orders[d.order]?.filled)) bad('order has neither writer nor filled token in the snapshot')
      break
    case 'london_attrition_roll':
      if (d.retires && d.holder !== null && S.offices[d.office]?.holder === d.holder) bad('holder still in office after retiring')
      break
  }
  // a beat that announces a mutation must differ from the previous snapshot (announcement-only kinds are exempt)
  const ANNOUNCE = new Set(['storm', 'storm_ship', 'event_dice', 'cascade', 'rebellion', 'invasion', 'foreign_invasion', 'note', 'expectations', 'trade_roll', 'deploy_roll', 'administer_roll', 'deploy_start', 'deploy_loss', 'region_loss', 'leader', 'peace', 'refresh', 'prestige_pick', 'london_attrition_roll', 'windfall', 'defense', 'dividend', 'upkeep', 'shuffle', 'op_effect', 'standing', 'debt', 'money', 'payout', 'expense', 'bonus', 'retire', 'loan', 'calico'])
  if (!ANNOUNCE.has(b.kind) && J(prev) === J(s)) note(`ORDER ${b.kind}: snapshot identical to the previous one (mutation missing or emitted early)`, `${tag} :: ${b.text}`)
}

function playGame(gi: number): void {
  const seed = seed0 + gi
  const scenario = SCEN[gi % 4]!
  const kind = ['plain', 'draft', 'dereg', 'solo', 'two', 'plain', 'dereg', 'two'][gi % 8]!
  const cfg: GameConfig =
    kind === 'solo' ? { scenario, players: 2, seed, crown: true, difficulty: (['easy', 'normal', 'hard', 'expert'] as const)[gi % 4] }
    : kind === 'two' ? { scenario, players: 3, seed, crown: true }
    : kind === 'draft' ? { scenario, players: 3 + (gi % 4), seed, draftSetup: true }
    : { scenario, players: 3 + (gi % 4), seed }
  let s = newGame(cfg)
  if (kind === 'dereg') {
    s.company.deregulated = true
    s.company.passedLaws.push('law_deregulation')
  }
  const rng = makeRng(seed * 7919 + 13)
  const crown = !!cfg.crown
  const firms = kind === 'dereg'
  const tagBase = `${kind}/${scenario}/${cfg.players}p seed ${seed}`
  for (let step = 0; step < 6000 && !isOver(s); step++) {
    const opts = legalActions(s)
    if (!opts.length) { note('NO LEGAL ACTIONS', tagBase); break }
    let a: Action
    if (rng() < 0.04) {
      const so = legalSideActions(s)
      a = so.length ? so[Math.floor(rng() * so.length)]! : opts[0]!
    } else a = gi % 2 === 0 ? opts[Math.floor(rng() * opts.length)]! : rng() < 0.3 ? opts[Math.floor(rng() * opts.length)]! : chooseAction(s, opts, rng)
    const before = J(s)
    let plain
    try {
      plain = apply(s, a)
    } catch {
      a = opts[Math.floor(rng() * opts.length)]!
      plain = apply(s, a)
    }
    const wb = apply(s, a, { beats: true })
    applies++
    const tag = `${tagBase} step ${step} ${s.phase}/${s.pending?.kind ?? '-'} ${a.type}`
    // 1 parity
    if (J(s) !== before) note('PARITY input state mutated by apply', tag)
    if (J(plain.state) !== J(wb.state)) note('PARITY state differs with beats', tag)
    if (J(plain.log) !== J(wb.log)) note('PARITY log differs with beats', tag)
    if ('beats' in plain) note('PARITY beats present without the flag', tag)
    const bs = wb.beats
    if (!bs) { note('PARITY beats missing with the flag', tag); s = plain.state; continue }
    if (bs.length) appliesWithBeats++
    beatsTotal += bs.length
    if (process.env.DBG === `${seed}:${step}`) {
      console.log('DBG action', J(a), 'pre ledger', J(ledger(s)), 'pre log', s.log.length)
      let pv: GameState = s
      for (const b of bs) {
        console.log(`  #${b.i} [${b.phase}] ${b.kind} :: ${b.text}\n      data=${J({ ...b.data }).slice(0, 400)}\n      ledger Δ ${J(Object.fromEntries(Object.entries(ledger(b.state)).filter(([k, v]) => v !== ledger(pv)[k]).map(([k, v]) => [k, v - ledger(pv)[k]!])))} debt ${pv.company.debt}->${b.state.company.debt} standing ${pv.company.standing}->${b.state.company.standing} logΔ ${J(b.state.log.slice(pv.log.length).map((l) => l.text))}`)
        pv = b.state
      }
      console.log('  final ledger', J(ledger(wb.state)), 'new log', J(wb.state.log.slice(s.log.length).map((l) => l.text)))
    }
    const live = new Set<object>()
    collectObjects(wb.state, live)
    let prev: GameState = s
    const seenSnaps = new Set<object>()
    bs.forEach((b, k) => {
      kindCount[b.kind] = (kindCount[b.kind] ?? 0) + 1
      if (typeof b.data.topic === 'string') topicCount[`${b.kind}:${b.data.topic}`] = (topicCount[`${b.kind}:${b.data.topic}`] ?? 0) + 1
      if (b.i !== k) note('BEAT index not consecutive', tag)
      if (seenSnaps.has(b.state)) note('BEAT snapshot object reused', tag)
      seenSnaps.add(b.state)
      if (live.has(b.state)) note('BEAT snapshot aliases the live state', tag)
      if (aliases(b.data, live)) note(`ALIAS ${b.kind}: data shares an object with the live state (will mutate later)`, `${tag} :: ${b.text}`)
      // 2 text
      for (const p of textProblems(b.text)) note(`TEXT ${b.kind}: "${p}"`, `${tag} :: ${b.text}`)
      for (const m of b.text.matchAll(/(?<!Player )\b1 (dice|[a-z]{3,}s)\b|\b(?:[2-9]|1\d) (die|writer|order|regiment|officer|ship|loan|member|event|cube|tower|piece|alliance)\b/g)) if (!/^1 (class|Standing|business|chess)/.test(m[0])) note(`GRAMMAR ${b.kind}: "${m[0]}"`, `${tag} :: ${b.text}`)
      if (b.text.length < 4) note(`TEXT ${b.kind}: too short`, b.text)
      // 3 money
      const mm = moneyDelta(prev, b.state, flowsOf(b))
      if (mm) {
        const where = crown ? 'CROWN' : firms ? 'FIRMS' : 'PLAIN'
        note(`MONEY ${where} ${b.kind}${k === 0 ? ' (first beat of apply)' : ''}${b.data.action ? ' ' + String(b.data.action) : ''}`, `${tag} :: ${b.text} :: ${mm}${k === 0 ? ' :: PRE-BEAT LOG: ' + b.state.log.slice(s.log.length).map((l) => l.text).join(' | ').slice(0, 300) : ''}`)
      }
      // 4 order
      consistency(prev, b, tag)
      // 5 coverage
      if (k > 0) bump(perKindPaths, b.kind, diffOf(prev, b.state).filter((p) => !/^(crown|ext|promises)\b/.test(p)))
      prev = b.state
    })
    // tail: whatever changed after the last beat (or in an apply with no beat at all)
    // only when the apply ended in the same phase as its last beat (or as it began, when it had none): then the change happened inside that phase, after the last beat
    const lastPhase = bs.length ? bs[bs.length - 1]!.phase : s.phase
    const inScope = SCOPE.has(lastPhase) && wb.state.phase === lastPhase
    const tail = inScope ? diffOf(prev, wb.state).filter((p) => !/^(crown|ext|promises)\b|faceUp|tradeInitiative|spouse_/.test(p)) : []
    const key = `${lastPhase}${bs.length ? '' : ' [no beats]'} <- ${a.type}`
    if (tail.length) bump(tailPaths, key, tail)
    const mmTail = inScope ? moneyDelta(prev, wb.state, []) : null
    if (mmTail) note(`MONEY-TAIL ${crown ? 'CROWN' : firms ? 'FIRMS' : 'PLAIN'} ${lastPhase}${bs.length ? '' : ' [no beats]'} <- ${a.type}`, `${tag} :: ${mmTail}`)
    if (!bs.length) noBeatPhases[s.phase] = (noBeatPhases[s.phase] ?? 0) + 1
    s = plain.state
  }
}

const t0 = Date.now()
for (let gi = 0; gi < games; gi++) {
  try {
    playGame(gi)
  } catch (e) {
    note('CRASH', `game ${gi}: ${(e as Error).stack?.split('\n').slice(0, 4).join(' | ')}`)
  }
}
console.log(`games ${games}, applies ${applies}, with beats ${appliesWithBeats}, beats ${beatsTotal}, ${(Date.now() - t0) / 1000}s`)
console.log('kinds', J(Object.fromEntries(Object.entries(kindCount).sort())))
console.log('topics', J(Object.fromEntries(Object.entries(topicCount).sort())))
console.log('\n=== PROBLEMS ===')
for (const [k, v] of Object.entries(problems).sort()) console.log(`${String(v.n).padStart(6)}  ${k}\n        e.g. ${v.sample.slice(0, 420)}`)
if (!Object.keys(problems).length) console.log('none')
const show = (title: string, m: Record<string, Record<string, number>>, min = 1): void => {
  console.log(`\n=== ${title} ===`)
  for (const [k, paths] of Object.entries(m).sort()) console.log(`${k}: ${Object.entries(paths).filter(([, n]) => n >= min).sort((x, y) => y[1] - x[1]).map(([p, n]) => `${p}(${n})`).join(' ')}`)
}
show('STATE PATHS CHANGED BY EACH BEAT KIND', perKindPaths)
show('STATE PATHS CHANGED AFTER THE LAST BEAT (unnarrated), by pre-phase <- action', tailPaths)
if (verbose) console.log('no-beat applies by phase', J(noBeatPhases))
