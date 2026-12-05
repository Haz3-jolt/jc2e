// crown_ops REVIEW (independent reviewer): oracle implementations written from the handbook pages 4-9 (page images) and literal table cells read from the images,
// compared with the builder's policies on randomised states, plus behaviour tests found during the audit. Harness copied from crown_ops.test.ts.
import { describe, expect, it } from 'vitest'
import { apply, legalActions, newGame } from '../src/engine.js'
import { Game } from '../src/game.js'
import { OP_UNITS } from '../src/ops/index.js'
import { crownHandlers } from '../src/crown/handlers.js'
import { crownTable, CLIMATES } from '../src/data/crown.js'
import { resolveCrownPending, totalCubes } from '../src/crown/index.js'
import { TRANSFER_LISTS, allocPlan, solveTransferItem, assignTarget, debtAdvancements, peekNext, placementZone, selectPresidencies, tradeRouteLength } from '../src/crown/ops.js'
import type { Action, Climate, GameState, OfficeId, PlayerId, Presidency } from '../src/types.js'
import { vacateAll } from './helpers.js'
import { ORDER_DEFS, ORDER_NEIGHBORS, HOME_PORT, HOME_REGION, PRESIDENCY_ZONE } from '../src/data/index.js'
import { presidencyPriority } from '../src/crown/cards.js'
import { favorCubes } from '../src/crown/ops_common.js'
import { FAVORS } from '../src/crown/favors.js'
import '../src/crown/ops.js'
import { REGIONS } from '../src/types.js'

const BULL = 0, STAG = 1, LION = 2, BEAR = 3, PEACOCK = 4
const PRES: Presidency[] = ['bombay', 'madras', 'bengal']
const CROWN = 1 // solo: seat 0 = the soloist, seat 1 = the Crown

// ───────────────────────────── harness ─────────────────────────────
const handlerMap = (): Record<string, { options: (g: Game, p: never) => Action[]; apply: (g: Game, p: never, a: Action) => void }> => {
  const m: Record<string, never> = {}
  for (const u of Object.values(OP_UNITS)) Object.assign(m, u.handlers)
  Object.assign(m, crownHandlers)
  return m as never
}
const HANDLERS = handlerMap()
const handlerFor = (kind: string) => {
  const h = HANDLERS[kind]
  if (!h) throw new Error(`no handler for ${kind}`)
  return h as never
}

/** Crown game after setup, rewritten into a clean Operation phase: every office vacant, empty world, AI card 1 over a deck whose back reads Bengal, Madras, Bombay. */
function ops(cfg: { players?: number; climate?: Climate; seed?: number; difficulty?: 'easy' | 'normal' | 'hard' | 'expert' } = {}): GameState {
  let s = newGame({ scenario: '1710', players: cfg.players ?? 2, seed: cfg.seed ?? 3, crown: true, difficulty: cfg.difficulty ?? 'normal' })
  while (s.phase === 'setup') s = apply(s, legalActions(s)[0]!).state
  s = structuredClone(s)
  s.phase = 'operation'
  s.step = 'run'
  s.ctx = { idx: 0, sub: {} }
  s.pending = null
  vacateAll(s)
  for (const o of Object.values(s.offices)) o.treasury = 0
  for (const sh of Object.values(s.ships)) (sh.location = 'yard'), (sh.fatigued = false)
  s.extraShips = { W: 0, S: 0, E: 0 }
  s.companyShips = { W: 0, S: 0, E: 0 }
  s.offices.superintendent_china.ships = 0
  for (const e of Object.values(s.enterprises)) if (e.kind === 'shipyard') e.owner = null
  for (const p of PRES) {
    s.armies[p] = { commander: null, pieces: [] }
    s.writers[p] = []
  }
  for (const o of Object.values(s.orders)) (o.closed = false), (o.writer = null), (o.filled = false)
  s.officersInTraining = []
  s.court = []
  s.company.balance = 0
  s.company.debt = 0
  const c = s.crown!
  c.climate = (cfg.climate ?? BULL) as Climate
  c.aiCurrent = 1
  c.aiDeck = [8, 2, 3, 4, 5, 6, 7, 9, 10]
  c.aiDiscard = []
  c.memo.climateTurn = s.turn // no Set Climate flip unless a test wants it
  return s
}
const setPres = (s: GameState, who: Record<Presidency, PlayerId | null>): void => {
  for (const p of PRES) s.offices[`president_${p}` as OfficeId].holder = who[p]
}
const crownOffice = (s: GameState, o: OfficeId): void => void (s.offices[o].holder = CROWN)
const treasuries = (s: GameState): Record<string, number> => Object.fromEntries(Object.entries(s.offices).filter(([, o]) => o.treasury > 0).map(([k, o]) => [k, o.treasury]))

interface DriveOpts {
  /** favors the humans buy when a window offers them: [favor id, params?] (each used at most once, in the first window that offers it) */
  buy?: [string, Record<string, unknown>?][]
  /** answer to crown_choose (index) */
  choose?: number
}
/** Run one OpUnit like operation.ts does: the Crown's decisions are resolved by the engine hook, favor windows by `buy` (else everybody passes). Returns 'done' or 'human' (a human decision is pending). */
function drive(g: Game, unit: string, o: DriveOpts = {}): 'done' | 'human' {
  const s = g.s
  const buy = [...(o.buy ?? [])]
  for (let i = 0; i < 400; i++) {
    const p = s.pending
    if (p) {
      if (p.player === s.crown!.seat) {
        resolveCrownPending(g, handlerFor)
        continue
      }
      if (p.kind === 'crown_favor') {
        const opts = crownHandlers.crown_favor!.options(g, p)
        const idx = buy.findIndex(([f, prm]) => opts.some((a) => a.type === 'crown_favor' && a.favor === f && (!prm || JSON.stringify(a.params) === JSON.stringify(prm))))
        s.pending = null
        if (idx >= 0) {
          const [f, prm] = buy.splice(idx, 1)[0]!
          const a = opts.find((x) => x.type === 'crown_favor' && x.favor === f && (!prm || JSON.stringify(x.params) === JSON.stringify(prm)))!
          crownHandlers.crown_favor!.apply(g, p, a)
        } else crownHandlers.crown_favor!.apply(g, p, opts.find((a) => a.type === 'crown_favor_pass' && !(p.data.passed as number[]).includes(a.player))!)
        continue
      }
      if (p.kind === 'crown_choose') {
        const opts = crownHandlers.crown_choose!.options(g, p)
        s.pending = null
        crownHandlers.crown_choose!.apply(g, p, opts[o.choose ?? 0]!)
        continue
      }
      return 'human'
    }
    if (OP_UNITS[unit]!.advance(g)) return 'done'
  }
  throw new Error('unit does not settle')
}
/** Answer a pending human decision of an ops unit, then keep driving. */
function answer(g: Game, unit: string, a: Omit<Action, 'player'>, o: DriveOpts = {}): 'done' | 'human' {
  const p = g.s.pending!
  g.s.pending = null
  ;(handlerFor(p.kind) as { apply: (g: Game, p: unknown, a: Action) => void }).apply(g, p, { ...a, player: p.player! } as Action)
  return drive(g, unit, o)
}
/** Run a unit to its end (the Crown being the only decision maker) and return the state. */
function run1(s: GameState, unit: string, o: DriveOpts = {}): GameState {
  const g = new Game(s)
  expect(drive(g, unit, o)).toBe('done')
  expect(totalCubes(s)).toBe(12)
  return s
}
const decisions = (s: GameState): string[] => s.log.filter((l) => l.text.startsWith('Crown decides')).map((l) => l.text.replace('Crown decides ', ''))
const fallbacks = (s: GameState): Record<string, number> => s.crown!.fallbacks


// ═════════════════════════════ ORACLES (written from the handbook pages, not from the builder's code) ═════════════════════════════
const P3: Presidency[] = ['bombay', 'madras', 'bengal']
const seatOf = (s: GameState): PlayerId => s.crown!.seat
const holderOf = (s: GameState, p: Presidency): PlayerId | null => s.offices[`president_${p}` as OfficeId].holder
const oCrownPres = (s: GameState): Presidency[] => P3.filter((p) => holderOf(s, p) === seatOf(s))
const oOpenPort = (s: GameState, p: Presidency): boolean => !s.orders[HOME_PORT[p]]!.closed
const oShips = (s: GameState, p: Presidency): number => {
  const z = PRESIDENCY_ZONE[p]
  return Object.values(s.ships).filter((x) => x.location === z).length + s.extraShips[z] + s.companyShips[z] + (z === 'E' ? s.offices.superintendent_china.ships : 0)
}
const oWriters = (s: GameState, p: Presidency, pred: (o: PlayerId) => boolean): number =>
  s.writers[p].filter(pred).length + Object.values(s.orders).filter((o) => o.writer && o.writer.presidency === p && pred(o.writer.player)).length
const oCrownW = (s: GameState, p: Presidency): number => oWriters(s, p, (o) => o === seatOf(s))
const oAllW = (s: GameState, p: Presidency): number => oWriters(s, p, () => true)
const boxOf = (s: GameState, p: Presidency, q: PlayerId): number => s.armies[p].pieces.filter((x) => x.kind === 'officer' && x.owner === q).length
function oMaj(s: GameState, p: Presidency, add?: PlayerId): boolean {
  const seat = seatOf(s)
  const c = boxOf(s, p, seat) + (add === seat ? 1 : 0)
  const others = s.crown!.humans.map((h) => boxOf(s, p, h) + (add === h ? 1 : 0))
  return c >= 1 && others.every((o) => c > o)
}
const oGov = (s: GameState, p: Presidency): boolean =>
  REGIONS.some((r) => s.regions[r].controlled && s.regions[r].presidency === p && !!s.offices[`governor_${r}` as OfficeId]?.inPlay && s.offices[`governor_${r}` as OfficeId]!.holder === seatOf(s))
const oCmd = (s: GameState, p: Presidency): boolean => s.armies[p].commander === seatOf(s)
function oRoute(s: GameState, p: Presidency): number {
  const ok = (id: string): boolean => !s.orders[id]!.closed && s.orders[id]!.writer === null && !P3.some((q) => q !== p && HOME_REGION[q] === ORDER_DEFS[id]!.region)
  if (!ok(HOME_PORT[p])) return 0
  const seen = new Set([HOME_PORT[p]])
  const q = [HOME_PORT[p]]
  while (q.length) for (const nb of ORDER_NEIGHBORS[q.shift()!]!) if (!seen.has(nb) && ok(nb)) (seen.add(nb), q.push(nb))
  return seen.size
}
const prio = (s: GameState): Presidency[] => [...presidencyPriority(s)]
const first = (s: GameState, c: Presidency[]): Presidency => prio(s).find((p) => c.includes(p))!
const maxSet = (ps: Presidency[], f: (p: Presidency) => number, minOne = false): Presidency[] => {
  const m = Math.max(...ps.map(f))
  return minOne && m < 1 ? [] : ps.filter((p) => f(p) === m)
}
const dotOf = (s: GameState): OfficeId => (s.offices.governor_general.inPlay ? 'governor_general' : 'director_of_trade')
const crownGG = (s: GameState): boolean => s.offices.governor_general.inPlay && s.offices.governor_general.holder === seatOf(s)

function oDebt(s: GameState): number {
  switch (s.crown!.climate) {
    case BULL:
    case STAG:
      return P3.filter((p) => oOpenPort(s, p)).length
    case LION:
      return P3.filter((p) => oShips(s, p) < 2).length
    case BEAR:
      return P3.filter((p) => oCmd(s, p) || oMaj(s, p)).length
    default:
      return 0
  }
}
/** the printed priority lists (p5) -> [office, amount][] (remainder entry not included) */
function oAlloc(s: GameState): [OfficeId, number][] {
  const out: [OfficeId, number][] = []
  const pr = prio(s)
  const each = (pred: (p: Presidency) => boolean, amt: number): void => pr.filter(pred).forEach((p) => out.push([`president_${p}` as OfficeId, amt]))
  const crownP = oCrownPres(s)
  switch (s.crown!.climate) {
    case BULL:
      each((p) => oOpenPort(s, p), 4)
      out.push([dotOf(s), 5])
      break
    case STAG:
      each((p) => crownP.includes(p) && oOpenPort(s, p), 4)
      each((p) => oCrownW(s, p) >= 1, 1)
      out.push([dotOf(s), 3])
      break
    case LION: {
      const n = P3.filter((p) => oShips(s, p) < 2).length
      if (n) out.push(['manager_of_shipping', 5 * n])
      const top = maxSet(crownP, (p) => oShips(s, p), true)
      if (top.length) out.push([`president_${first(s, top)}` as OfficeId, 4])
      out.push([dotOf(s), 3])
      each((p) => oCrownW(s, p) >= 1, 1)
      break
    }
    case BEAR:
      each((p) => oMaj(s, p), 4)
      each((p) => oGov(s, p), 2)
      if (crownGG(s)) out.push(['governor_general', 4])
      each((p) => oCrownW(s, p) >= 1, 2)
      break
    default:
      each((p) => oCmd(s, p) || oMaj(s, p), 5)
      each((p) => oGov(s, p), 2)
      if (crownGG(s)) out.push(['governor_general', 5])
  }
  return out
}
function oPlace(s: GameState, china: boolean): string {
  const all = P3
  const cl = s.crown!.climate
  let c: Presidency[]
  if (cl === PEACOCK && china && s.offices.superintendent_china.inPlay) return 'china'
  if (cl === BULL) {
    c = maxSet(all, (p) => oRoute(s, p))
    const cr = c.filter((p) => oCrownPres(s).includes(p))
    if (cr.length) c = cr
  } else if (cl === STAG) c = maxSet(maxSet(all, (p) => oRoute(s, p)), (p) => oCrownW(s, p))
  else if (cl === LION) c = oCrownPres(s).length ? oCrownPres(s) : maxSet(all, (p) => oAllW(s, p))
  else c = maxSet(all, (p) => oCrownW(s, p))
  return PRESIDENCY_ZONE[first(s, c)]
}
function oAssign(s: GameState, owner: PlayerId): Presidency {
  const seat = seatOf(s)
  const mine = owner === seat
  const mostShips = (c: Presidency[]): Presidency[] => maxSet(c, (p) => oShips(s, p), true)
  const steps: Record<string, (c: Presidency[]) => Presidency[]> = {
    crownPres: (c) => c.filter((p) => oCrownPres(s).includes(p)),
    mostShips,
    gov: (c) => c.filter((p) => oGov(s, p)),
    newMaj: (c) => c.filter((p) => mine && !oMaj(s, p) && oMaj(s, p, seat)),
    equal: (c) =>
      c.filter((p) => {
        if (!mine) return false
        const top = Math.max(...s.crown!.humans.map((h) => boxOf(s, p, h)))
        const cr = boxOf(s, p, seat)
        return top > cr && cr + 1 === top
      }),
    keep: (c) => c.filter((p) => oMaj(s, p) && oMaj(s, p, owner)),
    cmd: (c) => c.filter((p) => oCmd(s, p)),
  }
  const list = s.crown!.climate <= LION ? ['crownPres', 'mostShips', 'gov', 'newMaj', 'equal', 'keep', 'cmd'] : ['newMaj', 'equal', 'keep', 'gov', 'cmd', 'crownPres', 'mostShips']
  let c: Presidency[] = [...P3]
  for (const k of list) {
    const r = steps[k]!(c)
    if (r.length) c = r
  }
  return first(s, c)
}

function randomize(s: GameState, rnd: () => number): void {
  const pick = <T>(a: T[]): T => a[Math.floor(rnd() * a.length)]!
  const humans = s.crown!.humans
  const seat = seatOf(s)
  for (const p of P3) s.offices[`president_${p}` as OfficeId].holder = pick([seat, seat, ...humans])
  for (const r of REGIONS) {
    const g = s.offices[`governor_${r}` as OfficeId]
    if (!g) continue
    const on = rnd() < 0.4
    s.regions[r].controlled = on
    if (on) s.regions[r].presidency = pick(P3)
    g.inPlay = on
    g.holder = on ? pick([seat, ...humans]) : null
  }
  s.offices.governor_general.inPlay = rnd() < 0.4
  s.offices.governor_general.holder = s.offices.governor_general.inPlay ? pick([seat, ...humans]) : null
  s.offices.superintendent_china.inPlay = rnd() < 0.5
  s.offices.superintendent_china.ships = s.offices.superintendent_china.inPlay ? Math.floor(rnd() * 3) : 0
  for (const p of P3) {
    const box: Presidency = p
    s.armies[box].commander = rnd() < 0.5 ? pick([seat, ...humans]) : null
    const n = Math.floor(rnd() * 5)
    s.armies[box].pieces = Array.from({ length: n }, () => (rnd() < 0.2 ? { kind: 'regiment' as const, exhausted: false } : { kind: 'officer' as const, owner: pick([seat, ...humans]), exhausted: false }))
    s.writers[p] = Array.from({ length: Math.floor(rnd() * 3) }, () => pick([seat, ...humans]))
  }
  for (const id of Object.keys(s.orders)) {
    s.orders[id]!.closed = rnd() < 0.45
    s.orders[id]!.writer = null
  }
  for (const id of Object.keys(s.orders)) if (!s.orders[id]!.closed && rnd() < 0.12) s.orders[id]!.writer = { player: pick([seat, ...humans]), presidency: pick(P3) }
  for (const z of ['W', 'S', 'E'] as const) {
    s.extraShips[z] = Math.floor(rnd() * 2)
    s.companyShips[z] = Math.floor(rnd() * 2)
  }
  for (const sh of Object.values(s.ships)) sh.location = rnd() < 0.3 ? pick(['W', 'S', 'E'] as const) : 'yard'
  const c = s.crown!
  const deck = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].sort(() => rnd() - 0.5)
  c.aiCurrent = deck.pop()!
  c.aiDeck = deck
}
const lcg = (seed: number) => {
  let x = seed >>> 0
  return () => ((x = (Math.imul(x, 1664525) + 1013904223) >>> 0) / 4294967296)
}

describe('REVIEW: oracles written from the handbook vs the builder\'s priority lists on random states', () => {
  for (const players of [2, 3]) {
    for (const climate of [BULL, STAG, LION, BEAR, PEACOCK] as Climate[]) {
      it(`${players === 2 ? 'solo' : 'two-player'}, climate ${climate}: Seek Debt count, Allocate Company Balance plan, Placing Ships, Assign Officers`, () => {
        const rnd = lcg(1000 * players + climate)
        for (let i = 0; i < 150; i++) {
          const s = ops({ climate, players, seed: 3 + (i % 5) })
          randomize(s, rnd)
          const tag = `state ${i}`
          expect(debtAdvancements(s), tag).toBe(oDebt(s))
          const plan = allocPlan(s)
          const finite = plan.filter((e) => Number.isFinite(e.amount)).map((e) => [e.office, e.amount])
          // the oracle's offices that cannot receive money (not in play) are dropped by the builder: filter the oracle the same way
          const want = oAlloc(s).filter(([o]) => s.offices[o].inPlay)
          expect(finite, tag).toEqual(want)
          expect(plan[plan.length - 1]!.office, tag).toBe('manager_of_shipping') // the remainder
          expect(placementZone(s, true), tag).toBe(oPlace(s, true))
          expect(placementZone(s, false), tag).toBe(oPlace(s, false))
          for (const owner of [seatOf(s), ...s.crown!.humans]) expect(assignTarget(s, owner), `${tag} owner ${owner}`).toBe(oAssign(s, owner))
          for (const p of P3) expect(tradeRouteLength(s, p), `${tag} route ${p}`).toBe(oRoute(s, p))
        }
      })
    }
  }
})

// ═════════════════════════════ Director of Trade: Transfer Priority List oracle (p6-7) ═════════════════════════════
type Sel = { k: 'route' | 'ships' | 'crownW' | 'playerW'; ext: 'min' | 'max' } | { own: 'player' | 'crown' } | 'china'
type Line = { piece: 'crownW' | 'playerW' | 'ship'; from: Sel; to: Sel }
const mn = (k: 'route' | 'ships' | 'crownW' | 'playerW'): Sel => ({ k, ext: 'min' })
const mx = (k: 'route' | 'ships' | 'crownW' | 'playerW'): Sel => ({ k, ext: 'max' })
const PL: Sel = { own: 'player' }
const CR: Sel = { own: 'crown' }
/** the printed lists of handbook p7 (image crown_p7.png, re-read), line by line */
const LISTS: Line[][] = [
  [{ piece: 'crownW', from: mn('route'), to: mx('route') }, { piece: 'ship', from: mn('route'), to: mx('route') }, { piece: 'playerW', from: mx('route'), to: mn('route') }],
  [{ piece: 'ship', from: mn('route'), to: mx('route') }, { piece: 'crownW', from: mn('ships'), to: mx('ships') }, { piece: 'playerW', from: mx('route'), to: mn('route') }],
  [
    { piece: 'ship', from: mn('crownW'), to: mx('crownW') },
    { piece: 'crownW', from: mn('ships'), to: mx('ships') },
    { piece: 'ship', from: mn('crownW'), to: 'china' },
    { piece: 'ship', from: mx('playerW'), to: mn('playerW') },
  ],
  [{ piece: 'ship', from: PL, to: CR }, { piece: 'crownW', from: mn('ships'), to: mx('ships') }, { piece: 'crownW', from: PL, to: CR }],
  [
    { piece: 'crownW', from: PL, to: CR },
    { piece: 'ship', from: mn('crownW'), to: mx('crownW') },
    { piece: 'ship', from: mn('crownW'), to: mx('crownW') },
    { piece: 'playerW', from: PL, to: CR },
  ],
]
interface Sig {
  writers: Record<string, number[]>
  ships: Record<string, string[]>
  china: number
}
const sigOf = (s: GameState): Sig => {
  const seat = seatOf(s)
  const ships: Record<string, string[]> = { W: [], S: [], E: [] }
  for (const [n, sh] of Object.entries(s.ships)) if (sh.location !== 'yard') ships[sh.location]!.push(`${s.enterprises[`ship:${n}`]!.owner === seat ? 'crown' : 'human'}${sh.fatigued ? '-fat' : ''}`)
  for (const z of ['W', 'S', 'E'] as const) {
    for (let i = 0; i < s.extraShips[z]; i++) ships[z]!.push('extra')
    for (let i = 0; i < s.companyShips[z]; i++) ships[z]!.push('company')
    ships[z]!.sort()
  }
  return { writers: Object.fromEntries(P3.map((p) => [p, [...s.writers[p]].sort()])), ships, china: s.offices.superintendent_china.ships }
}
function oTransfers(s0: GameState, climate: Climate): Sig {
  const s = structuredClone(s0)
  const seat = seatOf(s)
  const hum = s.crown!.humans[0]!
  const measure = (k: string, p: Presidency): number => (k === 'route' ? oRoute(s, p) : k === 'ships' ? oShips(s, p) : k === 'crownW' ? oCrownW(s, p) : oWriters(s, p, (o) => o !== seat))
  const sel = (x: Sel): Presidency[] => {
    if (x === 'china') return []
    if ('own' in x) return P3.filter((p) => (holderOf(s, p) === seat) === (x.own === 'crown') && holderOf(s, p) !== null)
    return x.ext === 'min' ? maxSet(P3, (p) => -measure(x.k, p)) : maxSet(P3, (p) => measure(x.k, p), true)
  }
  let done = 0
  for (const line of LISTS[climate]!) {
    if (done >= 2) break
    const fromSet = sel(line.from)
    const toSet = line.to === 'china' ? [] : sel(line.to)
    const z = (p: Presidency) => PRESIDENCY_ZONE[p]
    const shipPieces = (p: Presidency): string[] => {
      const out: string[] = []
      if (s.companyShips[z(p)] > 0) out.push('company')
      if (s.extraShips[z(p)] > 0) out.push('extra')
      for (const [n, sh] of Object.entries(s.ships)) if (sh.location === z(p)) out.push(`ship:${n}`)
      return out
    }
    const has = (p: Presidency, toChina: boolean): boolean => {
      if (line.piece === 'ship') return toChina ? s.companyShips[z(p)] > 0 : shipPieces(p).length > 0
      const o = line.piece === 'crownW' ? seat : hum
      return s.writers[p].includes(o)
    }
    let src: Presidency | undefined
    let dst: Presidency | undefined
    if (line.to === 'china') {
      const f = fromSet.filter((p) => has(p, true))
      if (!f.length || !s.offices.superintendent_china.inPlay) continue
      src = first(s, f)
    } else {
      const f = fromSet.filter((p) => has(p, false) && toSet.some((t) => t !== p))
      if (!f.length) continue
      src = first(s, f)
      dst = first(s, toSet.filter((t) => t !== src))
    }
    // execute
    if (line.piece === 'ship') {
      const zs = z(src)
      let mode: string
      let name = ''
      if (s.companyShips[zs] > 0) mode = 'company'
      else if (line.to === 'china') throw new Error('unreachable')
      else if (s.extraShips[zs] > 0) mode = 'extra'
      else {
        const cands = Object.entries(s.ships).filter(([, sh]) => sh.location === zs)
        const rank = ([n, sh]: [string, { fatigued: boolean }]): number => (sh.fatigued ? 2 : 0) + (s.enterprises[`ship:${n}`]!.owner === seat ? 0 : 1)
        cands.sort((a, b) => rank(a) - rank(b))
        mode = 'player'
        name = cands[0]![0]
      }
      if (mode === 'company') {
        s.companyShips[zs]--
        if (line.to === 'china') s.offices.superintendent_china.ships++
        else s.companyShips[z(dst!)]++
      } else if (mode === 'extra') (s.extraShips[zs]--, s.extraShips[z(dst!)]++)
      else s.ships[name]!.location = z(dst!)
    } else {
      const o = line.piece === 'crownW' ? seat : hum
      s.writers[src].splice(s.writers[src].indexOf(o), 1)
      s.writers[dst!].push(o)
    }
    done++
  }
  return sigOf(s)
}

describe('REVIEW: Director of Trade transfers: two transfers from the printed list, oracle vs the real unit on random states', () => {
  for (const climate of [BULL, STAG, LION, BEAR, PEACOCK] as Climate[]) {
    it(`climate ${climate}`, () => {
      const rnd = lcg(77 + climate)
      let moved = 0
      for (let i = 0; i < 250; i++) {
        const s = ops({ climate, players: 2, seed: 3 + (i % 5) })
        randomize(s, rnd)
        for (const [n, sh] of Object.entries(s.ships)) {
          s.enterprises[`ship:${n}`]!.owner = rnd() < 0.5 ? seatOf(s) : 0
          sh.fatigued = rnd() < 0.3
        }
        s.offices.governor_general.inPlay = false
        s.offices.governor_general.holder = null
        s.offices.director_of_trade.holder = seatOf(s)
        s.offices.director_of_trade.treasury = 0
        const want = oTransfers(s, climate)
        const before = JSON.stringify(sigOf(s))
        const g = new Game(s)
        expect(drive(g, 'director')).toBe('done')
        expect(sigOf(s), `state ${i}`).toEqual(want)
        expect(s.crown!.fallbacks).toEqual({})
        if (JSON.stringify(sigOf(s)) !== before) moved++
      }
      expect(moved).toBeGreaterThan(20) // the oracle really exercises transfers
    })
  }
})

// ═════════════════════════════ Military Affairs oracle (p9) ═════════════════════════════
type Piece = { kind: 'officer' | 'regiment'; owner?: PlayerId }
function oMilitary(s0: GameState): Record<Presidency, { commander: PlayerId | null; pieces: string[] }> {
  const s = structuredClone(s0)
  const seat = seatOf(s)
  const hum = s.crown!.humans[0]!
  const cl = s.crown!.climate
  const key = (x: Piece): string => (x.kind === 'regiment' ? 'R' : `O${x.owner}`)
  const A = (p: Presidency) => s.armies[p]
  const playerPres = P3.filter((p) => holderOf(s, p) !== null && holderOf(s, p) !== seat)
  const crownP = oCrownPres(s)
  const sets = (): { from: Presidency[]; to: Presidency[] } =>
    cl <= STAG
      ? { from: playerPres, to: crownP }
      : cl === LION
        ? { from: maxSet(P3, (p) => -oShips(s, p)), to: maxSet(P3, (p) => oShips(s, p), true) }
        : { from: P3.filter((p) => A(p).commander !== null && A(p).commander !== seat), to: P3.filter((p) => oCmd(s, p)) }
  const moves: [string, Presidency, Presidency][] = []
  for (let n = 0; n < 2; n++) {
    const { from, to } = sets()
    let did = false
    for (const kind of ['R', `O${seat}`, `O${hum}`]) {
      const ok = (f: Presidency, t: Presidency): boolean => f !== t && A(f).pieces.some((x) => key(x as Piece) === kind) && !moves.some((m) => m[0] === kind && m[1] === t && m[2] === f)
      const fs = from.filter((f) => to.some((t) => ok(f, t)))
      if (!fs.length) continue
      const f = first(s, fs)
      const t = first(s, to.filter((t2) => ok(f, t2)))
      const i = A(f).pieces.findIndex((x) => key(x as Piece) === kind)
      A(t).pieces.push(A(f).pieces.splice(i, 1)[0]!)
      moves.push([kind, f, t])
      did = true
      break
    }
    if (!did) break
  }
  // assign: player officers first, then the Crown's
  const queue = [...s.officersInTraining.filter((o) => o !== seat), ...s.officersInTraining.filter((o) => o === seat)]
  for (const owner of queue) {
    const target = oAssignOn(s, owner)
    A(target).pieces.push({ kind: 'officer', owner, exhausted: false })
  }
  // commanders (rules p19): more total pieces than the Commander, or vacant; the Crown picks its own officer
  for (const p of P3) {
    const tot = (q: PlayerId): number => boxOf(s, p, q) + (A(p).commander === q ? 1 : 0)
    const elig = [seat, hum].filter((q) => boxOf(s, p, q) > 0)
    if (!elig.length) continue
    const best = Math.max(...elig.map(tot))
    if (A(p).commander !== null && best <= tot(A(p).commander!)) continue
    const c = elig.filter((q) => tot(q) === best)
    const pickd = c.includes(seat) ? seat : c[0]!
    const i = A(p).pieces.findIndex((x) => x.kind === 'officer' && x.owner === pickd)
    A(p).pieces.splice(i, 1)
    if (A(p).commander !== null) A(p).pieces.push({ kind: 'officer', owner: A(p).commander!, exhausted: false })
    A(p).commander = pickd
  }
  return Object.fromEntries(P3.map((p) => [p, { commander: A(p).commander, pieces: A(p).pieces.map((x) => key(x as Piece)).sort() }])) as never
}
const oAssignOn = (s: GameState, owner: PlayerId): Presidency => oAssign(s, owner)

describe('REVIEW: Military Affairs: transfers, assignment of officers-in-training (players first) and commanders, oracle vs the real unit', () => {
  for (const climate of [BULL, STAG, LION, BEAR, PEACOCK] as Climate[]) {
    it(`climate ${climate}`, () => {
      const rnd = lcg(5000 + climate)
      let changed = 0
      for (let i = 0; i < 250; i++) {
        const s = ops({ climate, players: 2, seed: 3 + (i % 5) })
        randomize(s, rnd)
        s.offices.military_affairs.holder = seatOf(s)
        s.officersInTraining = Array.from({ length: Math.floor(rnd() * 4) }, () => (rnd() < 0.5 ? seatOf(s) : 0))
        const want = oMilitary(s)
        const before = JSON.stringify(s.armies)
        const g = new Game(s)
        expect(drive(g, 'military')).toBe('done')
        const got = Object.fromEntries(
          P3.map((p) => [p, { commander: s.armies[p].commander, pieces: s.armies[p].pieces.map((x) => (x.kind === 'regiment' ? 'R' : x.kind === 'officer' ? `O${x.owner}` : 'A')).sort() }]),
        )
        expect(got, `state ${i}`).toEqual(want)
        expect(s.crown!.fallbacks).toEqual({})
        if (JSON.stringify(s.armies) !== before) changed++
      }
      expect(changed).toBeGreaterThan(100)
    })
  }
})


// ═════════════════════════════ literal cells, read from the page images (crown_p4..p9.png at 110 and 220 dpi) ═════════════════════════════
const CL = [BULL, STAG, LION, BEAR, PEACOCK] as Climate[]
describe('REVIEW: every printed cube number of handbook p4-9, per climate (bull, stag, lion, bear, peacock), as read from the images', () => {
  const cost = (id: string, climate: Climate, params: Record<string, unknown> = {}): number => {
    const s = ops({ climate })
    const f = FAVORS[id]!
    const g = new Game(s)
    const c = { g, window: f.windows[0]!, pending: null, data: {}, mods: {} }
    return f.cubes ? f.cubes(c, 0, params) : f.cost
  }
  it('Chairman (p4): consent for the first extra advance -1 -2 -3 -4 -6; any further -1; allocate £3/£4/£4/£4/£5 for +1', () => {
    expect(CL.map((c) => cost('ch_consent_first', c))).toEqual([-1, -2, -3, -4, -6])
    expect(cost('ch_consent_more', BULL)).toBe(-1)
    for (const c of CL) expect(cost('rw_chairman_allocate_crown_office', c)).toBe(1)
    expect(CL.map((c) => Number(crownTable('chairman_allocate_balance_player_chairman').rows[c]['minimum_allocation_gbp_to_a_crown_office_for_+1']))).toEqual([3, 4, 4, 4, 5])
  })
  it('Chairman as the Crown (p5): additional advancement -1 -1 -2 -2 -3; one less -2 -2 -2 -1 none; £3-or-less request -1', () => {
    expect(CL.map((c) => cost('ch_debt_more', c))).toEqual([-1, -1, -2, -2, -3])
    expect(CL.map((c) => favorCubes('crown_chairman_debt_favors', 'request_one_less_advancement_cubes', ops({ climate: c })))).toEqual([-2, -2, -2, -1, null])
    expect(cost('ch_alloc_request', BULL)).toBe(-1)
  })
  it('Director of Trade (p6): +1 +1 +1 none none (both charts); force spend -2 -2 -1 -1 -1; target -1; China -3; prevent -1; choose -2', () => {
    for (const col of ['open_order_in_home_region_of_crown_presidency_with_crown_writer_cubes', 'no_presidency_has_2_or_more_ships_or_writers_than_any_other_after_office_acted_cubes'])
      expect(CL.map((c) => favorCubes('player_dot_special_envoy', col, ops({ climate: c })))).toEqual([1, 1, 1, null, null])
    expect(CL.map((c) => cost('dot_envoy_spend', c))).toEqual([-2, -2, -1, -1, -1])
    expect([cost('dot_target_order', BULL), cost('dot_open_china', BULL), cost('dot_prevent_transfer', BULL), cost('dot_choose_transfer', BULL)]).toEqual([-1, -3, -1, -2])
  })
  it('Governor General (p7): +1 +1 +1; dice favor -1; result favor -2', () => {
    for (const id of ['rw_gg_money_to_crown_office', 'rw_gg_regiment_crown_army', 'rw_gg_ship_crown_sea']) expect(cost(id, BULL)).toBe(1)
    expect([cost('gg_dice', BULL), cost('gg_result', BULL)]).toEqual([-1, -2])
    expect(CL.map((c) => climateRowOf('governor_general_govern_dice', c).required_dice)).toEqual([5, 3, 3, 3, 2])
    expect(CL.map((c) => String(climateRowOf('governor_general_govern_result', c).result).split(' ')[0])).toEqual(['Tax', 'Tax', 'Build', 'Commission', 'Commission'])
  })
  it('Manager of Shipping (p8): +1 +1; fit specific -1; buy favor -1 -2 -3 -1 -2; another -1 -1 none -2 -2; leave £2 -1; zone -1', () => {
    expect([cost('rw_ms_fit_crown_ship', BULL), cost('rw_ms_place_crown_zone', BULL), cost('ship_fit_owner_pays', BULL), cost('ship_leave_two', BULL), cost('ship_zone', BULL)]).toEqual([1, 1, -1, -1, -1])
    expect(CL.map((c) => cost('ship_buy_opposite', c))).toEqual([-1, -2, -3, -1, -2])
    expect(CL.map((c) => ops({ climate: c })).map((s) => crownTable('buying_company_ships').rows[s.crown!.climate].buys_another_company_ship_favor_cubes)).toEqual([-1, -1, null, -2, -2])
    expect(([BULL, STAG, BEAR, PEACOCK] as Climate[]).map((c) => FAVORS.ship_buy_another!.cubes!({ g: new Game(ops({ climate: c })), window: 'ops_shipping_action', pending: null, data: {}, mods: {} }, 0, {}))).toEqual([-1, -1, -2, -2])
  })
  it('Military Affairs (p9): +1 Crown Commander; transfer -1; prevent -1; assign -1', () => {
    expect([cost('rw_mil_crown_commander', BULL), cost('mil_transfer_choice', BULL), cost('mil_prevent_transfer', BULL), cost('mil_assign_choice', BULL)]).toEqual([1, -1, -1, -1])
  })
})
const climateRowOf = (table: string, climate: Climate): Record<string, unknown> => crownTable(table).rows[climate]

// ═════════════════════════════ Special Envoy has no target (found in review) ═════════════════════════════
describe('REVIEW: Special Envoy: the Crown never opens China by itself', () => {
  const envoy = (treasury: number, f: (s: GameState) => void, o: DriveOpts = {}): GameState => {
    const s = ops({ climate: BULL })
    crownOffice(s, 'director_of_trade')
    s.offices.director_of_trade.treasury = treasury
    f(s)
    const g = new Game(s)
    g.d6 = () => 1
    drive(g, 'director', o)
    return s
  }
  it('no closed order outside the Company-controlled regions and China still closed: the Crown does not spend its £3 (opening China costs a -3 favor)', () => {
    const s = envoy(9, () => {})
    expect(s.offices.director_of_trade.treasury).toBe(9)
    expect(s.company.chinaOpen).toBe(false)
    expect(s.offices.superintendent_china.inPlay).toBe(false)
    // a closed order in a region the Company controls is no target either
    const t = envoy(9, (st) => {
      st.orders['bombay_2']!.closed = true
      st.regions.bombay.controlled = true
      st.regions.bombay.presidency = 'bombay'
    })
    expect(t.offices.director_of_trade.treasury).toBe(9)
    expect(t.orders['bombay_2']!.closed).toBe(true)
  })
  it('with a target it still spends exactly £3 per action while £3+ remains', () => {
    const s = envoy(7, (st) => (st.orders['punjab_1']!.closed = true))
    expect(s.offices.director_of_trade.treasury).toBe(4) // one closed order only: after it is open there is no target and the Crown stops
    expect(s.orders['punjab_1']!.closed).toBe(false)
  })
  it('a player who forces an amount (-2 in bull) still gets the action even without a target', () => {
    const s = ops({ climate: BULL })
    crownOffice(s, 'director_of_trade')
    s.offices.director_of_trade.treasury = 9
    const g = new Game(s)
    g.d6 = () => 6 // the check fails: no China hire is started
    drive(g, 'director', { buy: [['dot_envoy_spend', { spend: 2 }]] })
    expect(s.offices.director_of_trade.treasury).toBe(7)
  })
})
