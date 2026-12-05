// Crown Presidency Operations (task crown_pres): Handbook p10-13 tables, favors and hooks, through apply() on constructed states.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { apply, legalActions, newGame } from '../src/engine.js'
import { Game } from '../src/game.js'
import { run } from '../src/engine.js'
import { checkInvariants } from '../src/invariants.js'
import type { Action, Climate, GameConfig, GameState, Presidency } from '../src/types.js'

afterEach(() => vi.restoreAllMocks())
function dice(seq: number[], rest = 4) {
  const q = [...seq]
  vi.spyOn(Game.prototype, 'd6').mockImplementation(() => (q.length ? q.shift()! : rest))
}
function crownGame(cfg: Partial<GameConfig> = {}): GameState {
  let s = newGame({ scenario: '1710', players: 2, seed: 1, crown: true, ...cfg })
  while (s.phase === 'setup') s = apply(s, legalActions(s)[0]!).state
  return s
}
const IDX: Record<Presidency | 'china', number> = { bombay: 4, madras: 5, bengal: 6, china: 7 }
/** Operation phase at the given Presidency's unit with the Crown (seat s.crown.seat) as President (and optionally Commander/Governors). */
function op(pres: Presidency | 'china', mutate: (s: GameState, crown: number, human: number) => void = () => {}, cfg: Partial<GameConfig> = {}): GameState {
  const s = crownGame(cfg)
  const crown = s.crown!.seat
  const human = s.crown!.humans[0]!
  s.pending = null
  s.phase = 'operation'
  s.step = 'run'
  s.ctx = { idx: IDX[pres], sub: {} }
  mutate(s, crown, human)
  if (pres === 'madras') {
    // sentinel: the next unit (Bengal) has a human President who can Trade, so the engine stops at his decision right after the Madras unit
    s.offices.president_bengal.holder = human
    s.offices.president_bengal.treasury = 5
    s.extraShips.E = Math.max(1, s.extraShips.E)
  }
  const g = new Game(s)
  run(g)
  return s
}
const climate = (s: GameState, c: Climate): void => void (s.crown!.climate = c)
const clearMap = (s: GameState): void => {
  for (const o of Object.values(s.orders)) (o.closed = false, (o.filled = false), (o.writer = null))
}

describe('smoke', () => {
  it('builds an operation state with the Crown as President', () => {
    const s = op('madras', (s, crown) => {
      s.offices.president_madras.holder = crown
    })
    expect(s.crown!.fallbacks).toEqual({})
  })
})


import { shipsInZone } from '../src/mech/world.js'
import { OFFICE_DEFS } from '../src/data/index.js'
import { FAVORS } from '../src/crown/index.js'
import type { OfficeId, RegionId } from '../src/types.js'

/** Resolve favor windows (pass) and blackmail reroll offers (decline) until some other decision is pending. */
function settle(s: GameState, answers: (s: GameState) => Action | null = () => null): GameState {
  for (let i = 0; i < 200; i++) {
    const p = s.pending
    if (!p) return s
    const custom = answers(s)
    if (custom) {
      s = apply(s, custom).state
      continue
    }
    if (p.kind === 'crown_favor') {
      const d = p.data as { actors: number[]; passed: number[] }
      s = apply(s, { type: 'crown_favor_pass', player: d.actors.find((a) => !d.passed.includes(a))! }).state
    } else if (p.kind === 'cards_reroll_offer') s = apply(s, { type: 'pass_reroll', player: p.player! }).state
    else return s
  }
  throw new Error('settle: too many steps')
}
const act = (s: GameState, a: { type: string; [k: string]: unknown }): GameState => apply(s, { ...a, player: s.pending!.player! }).state
const setShips = (s: GameState, zone: 'W' | 'S' | 'E', n: number): void => {
  s.companyShips[zone] = 0
  s.extraShips[zone] = 0
  for (const sh of Object.values(s.ships)) if (sh.location === zone) sh.location = 'yard'
  s.extraShips[zone] = n
  expect(shipsInZone(s, zone)).toBe(n)
}
const gov = (s: GameState, region: RegionId, pres: Presidency, holder: number | null): void => {
  s.regions[region].controlled = true
  s.regions[region].presidency = pres
  const o = s.offices[`governor_${region}` as OfficeId]
  o.inPlay = true
  o.holder = holder
}
const treasuryOf = (s: GameState, pres: Presidency): number => s.offices[`president_${pres}` as OfficeId].treasury
const fav = (s: GameState, favor: string, params?: Record<string, unknown>, player = 0): GameState => apply(s, { type: 'crown_favor', player, favor, ...(params ? { params } : {}) }).state
void OFFICE_DEFS
void FAVORS
void checkInvariants

describe('Crown President: Trade (handbook p13)', () => {
  const madrasTrade = (cl: Climate, T: number, ships = 4, extra: (s: GameState, crown: number) => void = () => {}): GameState =>
    op('madras', (s, crown) => {
      clearMap(s)
      s.offices.president_madras.holder = crown
      s.offices.president_madras.treasury = T
      for (const o of ['president_bombay', 'president_bengal'] as OfficeId[]) s.offices[o].holder = null
      s.writers.madras = []
      setShips(s, 'S', ships)
      climate(s, cl)
      extra(s, crown)
    })
  const spent = (s: GameState, T: number): number => T - treasuryOf(s, 'madras')
  it.each([
    [0, 2], [1, 3], [2, 4], [3, 5], [4, 6],
  ] as [Climate, number][])('climate %i: rolls the table number of dice (+£3 additional funds), in the three-region highest value route', (cl, req) => {
    dice([1])
    const s = settle(madrasTrade(cl, 20))
    expect(s.crown!.fallbacks).toEqual({})
    expect(spent(s, 20)).toBe(2 + req + 3) // region penalty 2 + required dice + additional funds
    expect(s.orders.madras_1!.filled || s.orders.madras_1!.writer !== null).toBe(true)
  })
})

// ───────────────────────────── policy-level harness: the Crown policy evaluated at a pending decision of the humans' state ─────────────────────────────
import { OP_UNITS } from '../src/ops/index.js'
import { CROWN_POLICY } from '../src/crown/index.js'
import type { CrownCtx } from '../src/crown/index.js'
import { regionPriority } from '../src/crown/cards.js'
const HANDLERS = Object.assign({}, ...Object.values(OP_UNITS).map((u) => u.handlers))
/** Evaluate CROWN_POLICY[kind] on a copy of the state whose pending decision (addressed to a human) has the Crown's role. */
function policyAt(s: GameState, mods: Record<string, unknown> = {}): Action | { ask: Action[] } | undefined {
  const g = new Game(structuredClone(s))
  const p = g.s.pending!
  const options = HANDLERS[p.kind]!.options(g, p) as Action[]
  const ctx: CrownCtx = { g, s: g.s, pending: p, options, seat: g.s.crown!.seat, mods }
  return CROWN_POLICY[p.kind]!(ctx)
}
const piece = {
  reg: () => ({ kind: 'regiment', exhausted: false }) as const,
  off: (owner: number) => ({ kind: 'officer', owner, exhausted: false }) as const,
  la: (id: string, exhausted = false) => ({ kind: 'alliance', id, exhausted }) as const,
}
/** Madras Army commanded by the human (pending pres_deploy / pres_alliance), human President (so the unit starts with pres_next), pieces as given. */
function madrasCmd(pieces: GameState['armies']['madras']['pieces'], cl: Climate, mutate: (s: GameState, crown: number, human: number) => void = () => {}): GameState {
  let s = op('madras', (s, crown, human) => {
    clearMap(s)
    for (const o of ['president_bombay', 'president_bengal', 'president_madras'] as OfficeId[]) s.offices[o].holder = human
    s.offices.president_madras.treasury = 0
    s.armies.madras = { commander: human, pieces: withAlliances(pieces) }
    climate(s, cl)
    mutate(s, crown, human)
  })
  s = settle(s)
  if (s.pending?.kind === 'pres_next') s = act(s, { type: 'pres_pick', position: 'commander' })
  return s
}
const withAlliances = (pieces: GameState['armies']['madras']['pieces']): never => {
  const out = structuredClone(pieces) as GameState['armies']['madras']['pieces']
  for (const id of ['nizam', 'arcot']) if (!out.some((p) => p.kind === 'alliance' && p.id === id)) out.push({ kind: 'alliance', id, exhausted: true })
  return out as never
}
const idxOf = (a: Action | { ask: Action[] } | undefined): number[] => (a as Action).pieces as number[]

describe('Crown Commander: Deploy (handbook p12)', () => {
  const ready = [piece.off(1), piece.off(0), piece.reg(), piece.reg(), piece.reg(), piece.reg(), piece.reg(), piece.reg(), piece.reg(), piece.reg()] as never
  it.each([
    [0, 7], [1, 6], [2, 5], [3, 4], [4, 3],
  ] as [Climate, number][])('climate %i: non-Company home region needs table dice + region strength (%i pieces)', (cl, n) => {
    const s = madrasCmd(ready, cl)
    expect(s.pending!.kind).toBe('pres_deploy')
    const a = policyAt(s) as Action
    expect(a).toMatchObject({ type: 'deploy_target', region: 'madras' }) // home region if not Company-controlled (strength 1 = 1 tower)
    const s2 = act(s, { type: 'deploy_target', region: 'madras' })
    const b = policyAt(s2) as Action
    expect(b.type).toBe('deploy_pieces')
    expect(idxOf(b)).toHaveLength(n)
  })
  it('exhausts Local Alliances first, then Crown officers, then player officers, then regiments, matching the exact number', () => {
    const pcs = [piece.reg(), piece.off(0), piece.off(1), piece.la('nizam'), piece.reg(), piece.reg()] as never
    let s = madrasCmd(pcs, 2) // lion: 4 dice + strength 1 = 5
    s = act(s, { type: 'deploy_target', region: 'madras' })
    expect(idxOf(policyAt(s))).toEqual([0, 1, 2, 3]) // LA (3), Crown officer (2), player officer (1), then the first regiment (0)
    // 5 = LA(2) + crown officer(1) + player officer(1) + one regiment: pieces 3 (LA), 2 (crown), 1 (player), 0 (first regiment)
    let t = madrasCmd(pcs, 3) // bear: 3 + 1 = 4 = LA + crown officer + player officer
    t = act(t, { type: 'deploy_target', region: 'madras' })
    expect(idxOf(policyAt(t))).toEqual([1, 2, 3])
    let u = madrasCmd([piece.la('nizam'), piece.off(1), piece.reg(), piece.reg()] as never, 4) // peacock: 2 + 1 = 3 dice = LA + crown officer
    u = act(u, { type: 'deploy_target', region: 'madras' })
    expect(idxOf(policyAt(u))).toEqual([0, 1])
    let v = madrasCmd([piece.la('nizam'), piece.off(1), piece.reg(), piece.reg()] as never, 4, (s) => (s.regions.madras.tower = 0)) // need 2 + 0: the LA alone
    v = act(v, { type: 'deploy_target', region: 'madras' })
    expect(idxOf(policyAt(v))).toEqual([0])
    let w = madrasCmd([piece.la('nizam'), piece.off(1), piece.reg(), piece.reg()] as never, 3, (s) => (s.regions.madras.tower = 0)) // bear: 3 dice: LA 2 + crown officer
    w = act(w, { type: 'deploy_target', region: 'madras' })
    expect(idxOf(policyAt(w))).toEqual([0, 1])
  })
  it('skips an Alliance that would overshoot the exact number (3 dice needed: officer + 2 regiments, not the 2-strength LA first)', () => {
    let s = madrasCmd([piece.la('nizam'), piece.reg(), piece.reg(), piece.reg()] as never, 4, (s) => (s.regions.madras.tower = 0))
    s = act(s, { type: 'deploy_target', region: 'madras' }) // peacock non-Company: 2 dice, strength 0: the LA alone
    expect(idxOf(policyAt(s))).toEqual([0])
    let t = madrasCmd([piece.la('nizam'), piece.reg(), piece.reg(), piece.reg()] as never, 1, (s) => ((s.regions.madras.tower = 0), (s.regions.madras.controlled = true), (s.regions.madras.presidency = 'madras'), (s.orders.madras_2!.closed = true)))
    // stag, Company-controlled home region: 3 dice = LA 2 + 1 regiment
    t = act(t, { type: 'deploy_target', region: 'madras' })
    expect(idxOf(policyAt(t))).toEqual([0, 1])
  })
  it('does not Deploy when the required number of dice cannot be reached', () => {
    const s = madrasCmd([piece.reg(), piece.reg(), piece.reg()] as never, 0) // bull needs 6 + 1
    expect(policyAt(s)).toMatchObject({ type: 'deploy_stop' })
  })
})

import { deployNet, targetCategories } from '../src/crown/pres_deploy.js'
const ctl = (s: GameState, r: RegionId, closed: string[] = [], pres: Presidency = 'madras'): void => {
  s.regions[r].controlled = true
  s.regions[r].presidency = pres
  s.regions[r].tower = 0
  for (const o of closed) s.orders[o]!.closed = true
}
describe('Crown Commander: Deploy target regions and dice table (handbook p12)', () => {
  const nine = Array.from({ length: 9 }, () => piece.reg()) as never
  const firstOf = (s: GameState, rs: RegionId[]): RegionId => regionPriority(s).find((r) => rs.includes(r))!
  it('required dice table: non-Company 6 5 4 3 2, Company-controlled 2 3 4 5 6 (net of the region strength)', () => {
    for (const cl of [0, 1, 2, 3, 4] as Climate[]) {
      const s = madrasCmd(nine, cl, (s) => ctl(s, 'madras', ['madras_2']))
      const g = new Game(s)
      expect(deployNet(g, 'madras', 'madras', 0)).toBe([2, 3, 4, 5, 6][cl])
      expect(deployNet(g, 'madras', 'hyderabad', 0)).toBe([6, 5, 4, 3, 2][cl])
    }
  })
  it('bull/stag: home region with closed orders first (Company-controlled), exhausting exactly the table dice', () => {
    for (const cl of [0, 1] as Climate[]) {
      const s = madrasCmd(nine, cl, (s) => ctl(s, 'madras', ['madras_2']))
      expect(policyAt(s)).toMatchObject({ type: 'deploy_target', region: 'madras' })
      const t = act(s, { type: 'deploy_target', region: 'madras' })
      expect(idxOf(policyAt(t))).toHaveLength([2, 3][cl]!)
    }
  })
  it('bull/stag priority: 2) other Company-controlled regions of the Presidency with closed orders, 3) home region if not Company-controlled, 4) non-Company regions adjacent to Company-controlled regions', () => {
    // 2) home region controlled but no closed orders; Hyderabad is controlled with a closed order, Mysore is not
    let s = madrasCmd(nine, 0, (s) => (ctl(s, 'madras'), ctl(s, 'hyderabad', ['hyderabad_1'])))
    expect(targetCategories(new Game(s), 'madras')[1]).toEqual(['hyderabad'])
    expect(policyAt(s)).toMatchObject({ region: 'hyderabad' })
    // 3) home region not controlled: ahead of anything adjacent
    s = madrasCmd(nine, 1, () => {})
    expect(policyAt(s)).toMatchObject({ region: 'madras' })
    // 4) home controlled without closed orders, nothing else: an uncontrolled region adjacent to a Company-controlled one (Hyderabad or Mysore: AI card priority)
    s = madrasCmd(nine, 0, (s) => ctl(s, 'madras'))
    expect((policyAt(s) as Action).region).toBe(firstOf(s, ['hyderabad', 'mysore']))
  })
  it('lion/bear/peacock priority: 1) home region if not Company-controlled, 2) non-Company regions adjacent to Company-controlled regions of the Presidency, 3) Company-controlled regions with closed orders', () => {
    for (const cl of [2, 3, 4] as Climate[]) {
      let s = madrasCmd(nine, cl, () => {})
      expect(policyAt(s)).toMatchObject({ region: 'madras' })
      s = madrasCmd(nine, cl, (s) => ctl(s, 'madras', ['madras_2']))
      expect((policyAt(s) as Action).region).toBe(firstOf(s, ['hyderabad', 'mysore']))
    }
    // 3) only a Company-controlled region with closed orders is left: every neighbour is controlled and every region adjacent to them is out of reach
    const s = madrasCmd([...Array(9)].map(piece.reg) as never, 2, (s) => {
      ctl(s, 'madras', ['madras_2'])
      for (const r of ['hyderabad', 'mysore'] as RegionId[]) ctl(s, r)
      for (const r of ['punjab', 'delhi', 'bengal', 'maratha', 'bombay'] as RegionId[]) s.regions[r].tower = 9 // unreachable strength
    })
    expect(policyAt(s)).toMatchObject({ region: 'madras' })
  })
  it('Deploy again?: bull/stag/lion no, bear/peacock yes (while a target can be matched); favors flip it', () => {
    for (const cl of [0, 1, 2, 3, 4] as Climate[]) {
      const s = madrasCmd(nine, cl, () => {})
      const sub = s.ctx.sub as { cmd: { deploys?: number } }
      sub.cmd.deploys = 1
      const a = policyAt(s) as Action
      expect(a.type).toBe(cl >= 3 ? 'deploy_target' : 'deploy_stop')
      const b = policyAt(s, { again: cl < 3 }) as Action
      expect(b.type).toBe(cl >= 3 ? 'deploy_stop' : 'deploy_target')
    }
  })
})
describe('Crown Commander: Local Alliances (handbook p11)', () => {
  const regs = (n: number) => Array.from({ length: n }, () => piece.reg())
  const ally = (cl: Climate, n: number, T: number, mutate: (s: GameState) => void = () => {}): GameState =>
    madrasCmd([...regs(n), piece.la('nizam', true), piece.la('arcot', true)] as never, cl, (s) => ((s.offices.president_madras.treasury = T), mutate(s)))
  const buy = (a: Action | { ask: Action[] } | undefined): string | undefined => ((a as Action)?.type === 'alliance_buy' ? ((a as Action).id as string) : undefined)
  it('bull / stag: never purchases', () => {
    for (const cl of [0, 1] as Climate[]) expect(buy(policyAt(ally(cl, 5, 10)))).toBeUndefined()
  })
  it('lion: Army strength 3+ -> the cheapest affordable Local Alliance (Army strength 2: none)', () => {
    expect(buy(policyAt(ally(2, 3, 10)))).toBe('nizam')
    expect(buy(policyAt(ally(2, 2, 10)))).toBeUndefined()
    expect(buy(policyAt(ally(2, 3, 3)))).toBe('nizam')
    expect(buy(policyAt(ally(2, 3, 2)))).toBeUndefined() // nothing affordable: the decision does not even arise
  })
  it('bear / peacock: Army strength 2+ -> the most expensive affordable Local Alliance', () => {
    for (const cl of [3, 4] as Climate[]) {
      expect(buy(policyAt(ally(cl, 2, 10)))).toBe('arcot')
      expect(buy(policyAt(ally(cl, 2, 3)))).toBe('nizam') // only Nizam (3) is affordable
      expect(buy(policyAt(ally(cl, 1, 10)))).toBeUndefined()
    }
  })
  it('favors: more / less expensive, no purchase when the Crown has the Presidency, one attempt per turn', () => {
    expect(buy(policyAt(ally(2, 3, 10), { step: 1 }))).toBe('arcot') // lion: a more expensive one
    expect(buy(policyAt(ally(3, 3, 10), { step: 1 }))).toBe('nizam') // bear: a less expensive one
    expect(buy(policyAt(ally(3, 3, 10), { noPurchase: true }))).toBeUndefined()
    const s = ally(3, 3, 10)
    ;(s.ctx.sub as { cmd: { asked?: number } }).cmd.asked = 1
    expect(buy(policyAt(s))).toBeUndefined()
  })
})

const cubes = (s: GameState, p = 0): number => s.crown!.cubes.humans[p] ?? 0
const logs = (s: GameState): string[] => s.log.map((l) => l.text)
/** Crown is President AND Commander of Madras with the given pieces. */
function crownCmd(pieces: GameState['armies']['madras']['pieces'], cl: Climate, mutate: (s: GameState, crown: number, human: number) => void = () => {}): GameState {
  return op('madras', (s, crown, human) => {
    clearMap(s)
    for (const o of ['president_bombay', 'president_bengal'] as OfficeId[]) s.offices[o].holder = human
    s.offices.president_madras.holder = crown
    s.offices.president_madras.treasury = 0
    s.armies.madras = { commander: crown, pieces: withAlliances(pieces) }
    climate(s, cl)
    mutate(s, crown, human)
  })
}
describe('Crown Commander end to end', () => {
  const nine = Array.from({ length: 9 }, () => piece.reg()) as never
  it('bear: deploys at the home region with the exact dice, then again (while it can)', () => {
    dice([1])
    const s = settle(crownCmd(nine, 3))
    expect(s.crown!.fallbacks).toEqual({})
    const l = logs(s).filter((x) => x.includes('deploys to'))
    expect(l[0]).toContain('deploys to madras: 4 dice − strength 1') // 3 dice (non-Company, bear) + 1 strength
    expect(l.length).toBeGreaterThanOrEqual(1)
    expect(checkInvariants(s, true)).toEqual([])
  })
  it('bull: one Deploy only', () => {
    dice([1])
    const s = settle(crownCmd(Array.from({ length: 20 }, () => piece.reg()) as never, 0))
    expect(logs(s).filter((x) => x.includes('deploys to'))).toHaveLength(1)
    expect(s.crown!.fallbacks).toEqual({})
  })
  it('favor -1 changes the required dice by one; favor -2 chooses the region; favor -1 "again" makes a lion deploy twice', () => {
    dice([1])
    let s = crownCmd(Array.from({ length: 20 }, () => piece.reg()) as never, 2) // lion: 4 dice + 1
    const cube0 = cubes(s)
    expect(s.pending!.kind).toBe('crown_favor')
    expect(legalActions(s).some((a) => a.favor === 'dep_dice_adjust')).toBe(true)
    s = fav(s, 'dep_dice_adjust', { delta: -1 })
    expect(cubes(s)).toBe(cube0 - 1)
    s = settle(s, (x) => (x.pending!.kind === 'crown_favor' && legalActions(x).some((a) => a.favor === 'dep_again') && cubes(x) === cube0 - 1 ? ({ type: 'crown_favor', player: 0, favor: 'dep_again' }) : null))
    const l = logs(s).filter((x) => x.includes('deploys to'))
    expect(l[0]).toContain('4 dice − strength 1') // 3 dice + 1
    expect(l).toHaveLength(2) // the favored second Deploy
    expect(cubes(s)).toBe(cube0 - 1 - 1)
  })
  it('favor -2 chooses another valid region', () => {
    dice([1])
    // Madras is held, so its neighbours Hyderabad and Mysore are open
    let s = crownCmd(Array.from({ length: 20 }, () => piece.reg()) as never, 2, (st) => {
      st.regions.madras = { ...st.regions.madras, controlled: true, presidency: 'madras', tower: 0, loot: 'controlled' }
    })
    const offers = legalActions(s).filter((a) => a.favor === 'dep_choose_region').map((a) => (a.params as { region: string }).region)
    expect(offers).toHaveLength(1)
    expect(['hyderabad', 'mysore']).toContain(offers[0])
    s = fav(s, 'dep_choose_region', { region: offers[0]! })
    s = settle(s)
    expect(logs(s).find((x) => x.includes('deploys to'))).toContain(`deploys to ${offers[0]}`)
  })
  it('favor -X exchanges X value of exhausted pieces for pieces that were not', () => {
    dice([1])
    const pcs = [piece.off(0), piece.off(1), ...Array.from({ length: 8 }, () => piece.reg())] as never
    let s = crownCmd(pcs, 0) // bull: 6 dice + strength 1 = 7 pieces: both officers and 5 regiments
    s = settle(s, (x) => (x.pending!.kind === 'crown_favor' && x.pending!.data.window === 'pres_deploy' ? { type: 'crown_favor_pass', player: 0 } : null))
    expect(logs(s).some((l) => l.includes('deploys to'))).toBe(true)
    // redo, buying the exchange (player officer out, a regiment in) when the pieces window opens
    dice([1])
    s = crownCmd(pcs, 0)
    const c0 = cubes(s)
    s = settle(s, (x) => {
      if (x.pending!.kind !== 'crown_favor' || x.pending!.data.window !== 'pres_deploy_pieces') return null
      const offer = legalActions(x).find((a) => a.favor === 'dep_exchange_pieces' && JSON.stringify(a.params) === JSON.stringify({ out: [0], in: [7], x: 1 }))
      expect(offer).toBeTruthy()
      return (x.pending!.data.done as string[]).length || cubes(x) < c0 ? null : offer!
    })
    const army = s.armies.madras.pieces
    expect(army[0]!.exhausted).toBe(false) // the player officer was swapped out
    expect(army[7]!.exhausted).toBe(true) // for a regiment
    expect(army[1]!.exhausted).toBe(true) // the Crown officer stays
    expect(cubes(s)).toBe(c0 - 1)
  })
})
describe('Crown President consent to a player Commander', () => {
  const regs = Array.from({ length: 3 }, () => piece.reg())
  const consent = (cl: Climate, withFavor: boolean): GameState => {
    let s = op('madras', (s, crown, human) => {
      clearMap(s)
      for (const o of ['president_bombay', 'president_bengal'] as OfficeId[]) s.offices[o].holder = human
      s.offices.president_madras.holder = crown
      s.offices.president_madras.treasury = 10
      s.armies.madras = { commander: human, pieces: [...regs, piece.la('nizam', true)] as never }
      climate(s, cl)
    })
    return settle(s, (x) => {
      if (x.pending!.kind === 'pres_alliance') return { type: 'alliance_buy', player: 0, id: 'nizam' }
      if (withFavor && x.pending!.kind === 'crown_favor' && x.pending!.data.window === 'pres_alliance_consent' && !(x.pending!.data.done as string[]).includes('cmd_consent_local_alliance'))
        return { type: 'crown_favor', player: 0, favor: 'cmd_consent_local_alliance' }
      return null
    })
  }
  const bought = (s: GameState): boolean => s.armies.madras.pieces.some((p) => p.kind === 'alliance' && p.id === 'nizam' && !p.exhausted) || logs(s).some((l) => l.includes('purchased'))
  it('bull/stag: refused unless the player pays 2 cubes; lion 1; bear/peacock free', () => {
    for (const [cl, cost] of [[0, 2], [1, 2], [2, 1], [3, 0], [4, 0]] as [Climate, number][]) {
      const no = consent(cl, false)
      expect(logs(no).some((l) => l.includes('purchased for'))).toBe(cost === 0)
      expect(logs(no).some((l) => l.includes('refuses to fund'))).toBe(cost > 0)
      if (cost > 0) {
        const c0 = 6
        const yes = consent(cl, true)
        expect(logs(yes).some((l) => l.includes('purchased for'))).toBe(true)
        expect(cubes(yes)).toBe(c0 - cost)
      }
    }
    void bought
  })
})

describe('Crown as Governor: Administer (handbook p10)', () => {
  const govState = (cl: Climate, presHolder: 'crown' | 'human', mutate: (s: GameState) => void = () => {}): GameState =>
    op('madras', (s, crown, human) => {
      clearMap(s)
      for (const o of ['president_bombay', 'president_bengal'] as OfficeId[]) s.offices[o].holder = null
      s.offices.president_madras.holder = presHolder === 'crown' ? crown : human
      s.offices.president_madras.treasury = 0
      s.armies.madras.commander = null
      setShips(s, 'S', 0) // no ships: no Trade
      gov(s, 'madras', 'madras', crown)
      s.regions.madras.unrest = 0
      climate(s, cl)
      mutate(s)
    })
  it.each([
    [0, 2], [1, 3], [2, 3], [3, 3], [4, 4],
  ] as [Climate, number][])('climate %i: Administers while the pool still holds the required dice (pool of 4 -> %i rolls)', (cl, rolls) => {
    dice([], 3) // every roll fails
    const s = settle(govState(cl, 'crown'))
    expect(s.crown!.fallbacks).toEqual({})
    expect(s.regions.madras.unrest).toBe(rolls)
  })
  it('bull/stag: successful Administer = Tax to the Crown Presidency, else the Company Balance; lion: ship; bear/peacock: regiment', () => {
    dice([], 1) // every roll succeeds
    const bal0 = govState(0, 'crown').company.balance
    let s = settle(govState(0, 'crown'))
    expect(treasuryOf(s, 'madras')).toBe(4) // two successes (pool 4, requires 3): £2 each into the Crown President's treasury
    expect(s.company.balance).toBe(bal0)
    s = settle(govState(1, 'human'))
    expect(treasuryOf(s, 'madras')).toBe(0)
    expect(s.company.balance).toBe(bal0 + 6) // three successes, £2 each to the Company Balance
    s = settle(govState(2, 'crown'))
    expect(s.companyShips.S).toBe(1) // 3 successes: laid down, sailed, laid down again
    expect(s.regions.madras.buildingShip).toBe(true)
    const regs0 = govState(3, 'crown').armies.madras.pieces.filter((p) => p.kind === 'regiment').length
    s = settle(govState(3, 'crown'))
    expect(s.armies.madras.pieces.filter((p) => p.kind === 'regiment')).toHaveLength(regs0 + 3)
    s = settle(govState(4, 'crown'))
    expect(s.armies.madras.pieces.filter((p) => p.kind === 'regiment')).toHaveLength(regs0 + 4)
    expect(s.crown!.fallbacks).toEqual({})
  })
  it('favors: -1 adjusts the required dice, -3 no Administer, -2 a different result', () => {
    dice([], 3)
    let s = govState(0, 'crown') // bull: requires 3, pool 4
    expect(legalActions(s).filter((a) => a.favor === 'gov_administer_dice_adjust')).toHaveLength(2)
    const c0 = cubes(s)
    s = fav(s, 'gov_administer_dice_adjust', { delta: 1 }) // requires 4: a single roll
    expect(cubes(s)).toBe(c0 - 1)
    s = settle(s)
    expect(s.regions.madras.unrest).toBe(1)
    s = govState(1, 'crown')
    s = fav(s, 'gov_administer_dice_adjust', { delta: -1 }) // stag: requires 1: 4 rolls
    s = settle(s)
    expect(s.regions.madras.unrest).toBe(4)
    s = fav(govState(4, 'crown'), 'gov_no_administer')
    expect(cubes(s)).toBe(c0 - 3)
    s = settle(s)
    expect(s.regions.madras.unrest).toBe(0)
    // peacock already requires 1 die: no way to decrease
    expect(legalActions(govState(4, 'crown')).filter((a) => a.favor === 'gov_administer_dice_adjust').map((a) => a.params)).toEqual([{ delta: 1 }])
    // different result: bull would Tax, the player wants a regiment instead
    dice([], 1)
    const regs0 = govState(0, 'crown').armies.madras.pieces.filter((p) => p.kind === 'regiment').length
    s = govState(0, 'crown')
    s = settle(s, (x) => {
      if (x.pending!.kind === 'crown_favor' && x.pending!.data.window === 'pres_admin_choose' && !(x.pending!.data.done as string[]).length)
        return { type: 'crown_favor', player: 0, favor: 'gov_different_administer_result', params: { result: 'regiment' } }
      return null
    })
    expect(s.armies.madras.pieces.filter((p) => p.kind === 'regiment').length).toBeGreaterThan(regs0)
    expect(cubes(s)).toBeLessThanOrEqual(c0 - 2)
  })
})

describe('Crown President: Trade details (handbook p13)', () => {
  const madrasTrade = (cl: Climate, T: number, ships = 4, extra: (s: GameState, crown: number, human: number) => void = () => {}): GameState =>
    op('madras', (s, crown, human) => {
      clearMap(s)
      s.offices.president_madras.holder = crown
      s.offices.president_madras.treasury = T
      for (const o of ['president_bombay'] as OfficeId[]) s.offices[o].holder = null
      s.writers.madras = []
      s.armies.madras.commander = null
      setShips(s, 'S', ships)
      climate(s, cl)
      extra(s, crown, human)
    })
  it('trades in fewer regions when that is the only way to reach the required dice', () => {
    dice([1])
    const s = settle(madrasTrade(4, 7)) // peacock: 6 dice; three regions would leave only 5
    expect(logs(s)).toContain('President of madras trades in madras, mysore: spends £7 for 6 dice')
    expect(s.crown!.fallbacks).toEqual({})
  })
  it('goes for the highest value route: with two ships Madras + Hyderabad (12) beats Madras alone (9)', () => {
    dice([1])
    const s = settle(madrasTrade(0, 20, 2))
    expect(logs(s)).toContain('President of madras trades in madras, hyderabad: spends £6 for 5 dice') // 1 penalty + 2 dice + £3
    expect(s.orders.hyderabad_1!.filled).toBe(true)
  })
  it('does not trade when the required dice cannot be rolled', () => {
    const s = settle(madrasTrade(4, 2))
    expect(logs(s).some((l) => l.includes('trades in'))).toBe(false)
    expect(treasuryOf(s, 'madras')).toBe(2)
    expect(s.crown!.fallbacks).toEqual({})
  })
  it('additional funds: at most £3, only what is left in the treasury', () => {
    dice([1])
    const s = settle(madrasTrade(0, 5)) // bull: 2 dice + 2 penalty = 4; £1 left
    expect(logs(s)).toContain('President of madras trades in madras, hyderabad, mysore: spends £5 for 3 dice')
  })
  it('favor -1: increase or decrease the required dice', () => {
    dice([1])
    let s = madrasTrade(0, 20)
    const c0 = cubes(s)
    expect(legalActions(s).filter((a) => a.favor === 'pres_trade_dice_adjust').map((a) => a.params)).toEqual([{ delta: 1 }, { delta: -1 }])
    s = fav(s, 'pres_trade_dice_adjust', { delta: 1 })
    expect(cubes(s)).toBe(c0 - 1)
    s = settle(s)
    expect(logs(s)).toContain('President of madras trades in madras, hyderabad, mysore: spends £8 for 6 dice') // 2 + 3 + 3
    dice([1])
    s = settle(fav(madrasTrade(0, 20), 'pres_trade_dice_adjust', { delta: -1 }))
    expect(logs(s)).toContain('President of madras trades in madras, hyderabad, mysore: spends £6 for 4 dice')
    // the number of dice never drops below one
    expect(legalActions(madrasTrade(0, 20, 4, (s) => ((s.crown!.memo.pres = { turn: s.turn, adj: { 'trade:madras': -1 }, paidAlliance: {} })))).filter((a) => a.favor === 'pres_trade_dice_adjust').map((a) => a.params)).toEqual([{ delta: 1 }])
  })
  it('places its own writers first (best order first); favor -1 places the player\'s writer instead', () => {
    dice([1])
    const own = settle(madrasTrade(0, 20, 4, (s, crown, human) => (s.writers.madras = [human, crown])))
    expect(own.orders.madras_1!.writer).toEqual({ player: 1, presidency: 'madras' })
    expect(own.orders.hyderabad_1!.writer).toEqual({ player: 0, presidency: 'madras' })
    expect(own.crown!.fallbacks).toEqual({})
    dice([1])
    let s = madrasTrade(0, 20, 4, (s, crown, human) => (s.writers.madras = [human, crown]))
    const c0 = cubes(s)
    s = settle(s, (x) => (x.pending!.kind === 'crown_favor' && x.pending!.data.window === 'pres_trade_place' && !(x.pending!.data.done as string[]).length && cubes(x) === c0 ? { type: 'crown_favor', player: 0, favor: 'pres_crown_places_your_writer' } : null))
    expect(s.orders.madras_1!.writer).toEqual({ player: 0, presidency: 'madras' })
    expect(s.orders.hyderabad_1!.writer).toEqual({ player: 1, presidency: 'madras' })
    expect(cubes(s)).toBe(c0 - 1)
  })
  it('initiative ties: no Crown preference in the Handbook, so a free choice of the soloist / Button holder', () => {
    const s = madrasTrade(0, 20)
    const mk = (tied: string[]) => {
      const g = new Game(structuredClone(s))
      return CROWN_POLICY.pres_trade_tie!({ g, s: g.s, pending: { id: 1, kind: 'pres_trade_tie', player: 1, prompt: '', data: { tied } } as never, options: [], seat: 1, mods: {} })
    }
    expect(mk(['firm:0', 'pres'])).toHaveProperty('ask') // no Crown preference in the Handbook: free choice
    expect(mk(['firm:0', 'firm:1'])).toHaveProperty('ask')
    expect(mk(['firm:0'])).toMatchObject({ entry: 'firm:0' })
  })
})

describe('Presidency Operations order (handbook p10)', () => {
  const crew = (cl: Climate = 0): GameState =>
    op('madras', (s, crown, human) => {
      clearMap(s)
      s.offices.president_madras.holder = crown
      s.offices.president_madras.treasury = 10
      s.armies.madras = { commander: human, pieces: withAlliances([piece.reg(), piece.reg(), piece.reg(), piece.reg(), piece.reg(), piece.reg(), piece.reg()] as never) }
      gov(s, 'madras', 'madras', human)
      gov(s, 'mysore', 'madras', human)
      s.regions.madras.tower = 0
      setShips(s, 'S', 3)
      climate(s, cl)
    })
  /** The sequence of human decisions and Crown trade decisions until the Madras unit ends. */
  function trace(s: GameState, answers: (s: GameState) => Action | null = () => null): string[] {
    const out: string[] = []
    for (let i = 0; i < 80 && s.pending; i++) {
      const k = s.pending.kind
      if (k === 'pres_next' && s.pending.player === 0) break // sentinel (Bengal)
      const c = answers(s)
      if (c) s = apply(s, c).state
      else if (k === 'crown_favor' || k === 'cards_reroll_offer') s = settle(s)
      else {
        out.push(k)
        const a = { pres_admin: { type: 'admin_stop' }, pres_alliance: { type: 'alliance_done' }, pres_deploy: { type: 'deploy_stop' } }[k as 'pres_admin']
        s = apply(s, { ...a, player: s.pending.player! }).state
      }
      const t = logs(s).findLastIndex((l) => l.includes('Crown decides pres_trade_spend'))
      if (t >= 0 && !out.includes('trade')) out.push('trade')
    }
    return out
  }
  it('Governors first (in order of formation), then the Commander, then Trade', () => {
    const t = trace(crew())
    expect(t[0]).toBe('pres_admin')
    expect(t.indexOf('pres_deploy')).toBeGreaterThan(t.lastIndexOf('pres_admin'))
    expect(t.indexOf('trade')).toBeGreaterThan(t.indexOf('pres_deploy'))
  })
  it('favor -1 makes a single change: the Commander (or Trade) acts before the Governors', () => {
    let s = crew()
    expect(legalActions(s).filter((a) => a.favor === 'pres_change_order').map((a) => a.params)).toEqual([{ position: 'commander' }, { position: 'gov:madras' }, { position: 'trade' }]) // the default is the first Governor (gov:mysore)
    const c0 = cubes(s)
    s = fav(s, 'pres_change_order', { position: 'commander' })
    expect(cubes(s)).toBe(c0 - 1)
    const t = trace(s)
    expect(t[0]).not.toBe('pres_admin')
    expect(t.indexOf('pres_deploy')).toBeLessThan(t.indexOf('pres_admin'))
  })
})

describe('Crown as Superintendent: Trade in China (handbook p13)', () => {
  const china = (cl: Climate, ships: number): GameState =>
    op('china', (s, crown, human) => {
      clearMap(s)
      for (const o of ['president_bombay', 'president_bengal', 'president_madras'] as OfficeId[]) s.offices[o].holder = human
      s.offices.superintendent_china.inPlay = true
      s.offices.superintendent_china.holder = crown
      s.offices.superintendent_china.ships = ships
      s.regions.madras.controlled = true
      s.regions.madras.presidency = 'madras'
      climate(s, cl)
    })
  const traded = (s: GameState): boolean => logs(s).some((l) => l.startsWith('Trade in China'))
  it('rolls all its ships when it can roll the required number: bull 1, stag/lion 2, bear/peacock 3', () => {
    for (const ships of [1, 2, 3]) {
      for (const cl of [0, 1, 2, 3, 4] as Climate[]) {
        dice([1])
        const s = settle(china(cl, ships))
        expect(traded(s), `climate ${cl} ships ${ships}`).toBe(ships >= [1, 2, 2, 3, 3][cl]!)
        expect(s.crown!.fallbacks).toEqual({})
      }
    }
  })
  it('favor -1: increase or decrease the required dice by one', () => {
    dice([1])
    let s = china(1, 2) // stag requires 2
    const c0 = cubes(s)
    expect(legalActions(s).filter((a) => a.favor === 'china_dice_adjust').map((a) => a.params)).toEqual([{ delta: 1 }, { delta: -1 }])
    s = settle(fav(s, 'china_dice_adjust', { delta: 1 }))
    expect(traded(s)).toBe(false)
    expect(cubes(s)).toBe(c0 - 1)
    dice([1])
    s = settle(fav(china(3, 2), 'china_dice_adjust', { delta: -1 })) // bear requires 3 -> 2
    expect(traded(s)).toBe(true)
    expect(legalActions(china(0, 1)).filter((a) => a.favor === 'china_dice_adjust').map((a) => a.params)).toEqual([{ delta: 1 }]) // never below 1
  })
})

describe('Rewards for serving the Crown (blue favors, handbook p10-13)', () => {
  /** Human Governor of Madras, Crown President of Madras (or human). */
  const humanGov = (presHolder: 'crown' | 'human'): GameState =>
    op('madras', (s, crown, human) => {
      clearMap(s)
      for (const o of ['president_bombay', 'president_bengal'] as OfficeId[]) s.offices[o].holder = null
      s.offices.president_madras.holder = presHolder === 'crown' ? crown : human
      s.offices.president_madras.treasury = 0
      s.armies.madras.commander = null
      setShips(s, 'S', 0)
      gov(s, 'madras', 'madras', human)
      s.regions.madras.unrest = 0
    })
  const adm = (s: GameState, rolls: number, choice: string): GameState => {
    dice([], 1)
    for (let i = 0; i < rolls; i++) {
      s = settle(s)
      s = act(s, { type: 'administer' })
      s = settle(s)
      if (s.pending?.kind === 'pres_admin_choose') s = act(s, { type: 'admin_choice', choice })
    }
    return settle(s)
  }
  it('Governor: tax into a Crown Presidency +1 (once per turn per Presidency)', () => {
    let s = humanGov('crown')
    const c0 = cubes(s)
    s = adm(s, 2, 'tax_treasury')
    expect(treasuryOf(s, 'madras')).toBe(4)
    expect(cubes(s)).toBe(c0 + 1)
    s = adm(humanGov('human'), 1, 'tax_treasury') // a player's Presidency: nothing
    expect(cubes(s)).toBe(c0)
    s = adm(humanGov('crown'), 1, 'tax_balance') // the Company Balance: nothing
    expect(cubes(s)).toBe(c0)
  })
  it('Governor: sailing a Company ship into a Crown Presidency\'s sea zone +1; commissioning a regiment +1 (once per turn per Presidency)', () => {
    let s = adm(humanGov('crown'), 2, 'ship') // laid down, then sailed
    expect(s.companyShips.S).toBe(1)
    const c0 = cubes(humanGov('crown'))
    expect(cubes(s)).toBe(c0 + 1)
    s = adm(humanGov('crown'), 3, 'regiment')
    expect(cubes(s)).toBe(c0 + 1)
    s = adm(humanGov('human'), 2, 'ship')
    expect(cubes(s)).toBe(c0)
  })
  it('gains only what the Crown holds', () => {
    const s0 = humanGov('crown')
    s0.crown!.cubes.humans[0] = s0.crown!.cubes.humans[0]! + s0.crown!.cubes.crown
    s0.crown!.cubes.crown = 0
    const s = adm(s0, 1, 'tax_treasury')
    expect(cubes(s)).toBe(12)
    expect(s.crown!.cubes.crown).toBe(0)
  })
  it('Commander: Deploy in a non-Company region with Crown officers +1 (lion, bear, peacock)', () => {
    for (const cl of [0, 1, 2, 3, 4] as Climate[]) {
      dice([1])
      let s = op('madras', (s, crown, human) => {
        clearMap(s)
        for (const o of ['president_bombay', 'president_bengal', 'president_madras'] as OfficeId[]) s.offices[o].holder = crown
        s.armies.madras = { commander: human, pieces: withAlliances([piece.off(1), piece.reg(), piece.reg()] as never) }
        s.offices.president_madras.treasury = 0
        s.regions.madras.tower = 0
        climate(s, cl)
        setShips(s, 'S', 0)
      })
      const c0 = cubes(s)
      s = settle(s, (x) => (x.pending!.kind === 'pres_alliance' ? { type: 'alliance_done', player: 0 } : x.pending!.kind === 'pres_deploy' ? { type: 'deploy_target', player: 0, region: 'madras' } : x.pending!.kind === 'pres_deploy_pieces' ? { type: 'deploy_pieces', player: 0, pieces: [0, 1, 2] } : null))
      expect(logs(s).some((l) => l.includes('deploys to madras')), `climate ${cl}`).toBe(true)
      expect(cubes(s), `climate ${cl}`).toBe(cl >= 2 ? c0 + 1 : c0)
    }
  })
  it('Commander: Deploy in a Company-controlled region of a Crown Presidency with a Crown writer +1 (bull, stag, lion)', () => {
    for (const withWriter of [true, false]) {
      for (const cl of [0, 1, 2, 3, 4] as Climate[]) {
        dice([1])
        let s = op('madras', (s, crown, human) => {
          clearMap(s)
          for (const o of ['president_bombay', 'president_bengal', 'president_madras'] as OfficeId[]) s.offices[o].holder = crown
          s.armies.madras = { commander: human, pieces: withAlliances([piece.off(0), piece.reg(), piece.reg()] as never) }
          s.offices.president_madras.treasury = 0
          s.regions.madras.controlled = true
          s.regions.madras.presidency = 'madras'
          s.regions.madras.tower = 0
          s.orders.madras_2!.closed = true
          s.writers.madras = withWriter ? [crown] : [human]
          climate(s, cl)
          setShips(s, 'S', 0)
        })
        const c0 = cubes(s)
        s = settle(s, (x) => (x.pending!.kind === 'pres_alliance' ? { type: 'alliance_done', player: 0 } : x.pending!.kind === 'pres_deploy' ? { type: 'deploy_target', player: 0, region: 'madras' } : x.pending!.kind === 'pres_deploy_pieces' ? { type: 'deploy_pieces', player: 0, pieces: [0, 1, 2] } : null))
        expect(logs(s).some((l) => l.includes('deploys to madras'))).toBe(true)
        expect(cubes(s), `climate ${cl} writer ${withWriter}`).toBe(withWriter && cl <= 2 ? c0 + 1 : c0)
      }
    }
  })
  it('President: +X for placing X Crown writers when filling orders', () => {
    dice([1])
    let s = op('madras', (s, crown, human) => {
      clearMap(s)
      for (const o of ['president_bombay', 'president_bengal'] as OfficeId[]) s.offices[o].holder = null
      s.offices.president_madras.holder = human
      s.offices.president_madras.treasury = 5
      s.armies.madras.commander = null
      s.writers.madras = [crown, human, crown]
      setShips(s, 'S', 2)
    })
    const c0 = cubes(s)
    s = settle(s)
    s = act(s, { type: 'pres_pick', position: 'trade' })
    s = act(s, { type: 'trade_regions', regions: ['madras'] })
    s = settle(act(s, { type: 'trade_spend', amount: 1 }))
    expect(s.pending!.kind).toBe('pres_trade_place')
    s = settle(act(s, { type: 'trade_place', order: 'madras_1', writer: 1 }))
    expect(s.pending!.kind).toBe('pres_trade_place')
    s = settle(act(s, { type: 'trade_place', order: 'madras_2', writer: 1 }))
    expect(cubes(s)).toBe(c0 + 2)
  })
})
describe('Crown Commander favors with a player President', () => {
  const lionCmd = (cl: Climate, treasury = 10): GameState =>
    op('madras', (s, crown, human) => {
      clearMap(s)
      for (const o of ['president_bombay', 'president_bengal'] as OfficeId[]) s.offices[o].holder = null
      s.offices.president_madras.holder = human
      s.offices.president_madras.treasury = treasury
      s.armies.madras = { commander: crown, pieces: withAlliances([piece.reg(), piece.reg(), piece.reg()] as never) }
      climate(s, cl)
      setShips(s, 'S', 0)
    })
  const kinds = (s: GameState) => s.pending?.kind
  /** the human President answers pres_next with the Commander, then consents / refuses to what the Crown asks. */
  const play = (s: GameState, favorAnswers: (x: GameState) => Action | null = () => null, consent = true): GameState =>
    settle(s, (x) => {
      const f = favorAnswers(x)
      if (f) return f
      if (kinds(x) === 'pres_next') return { type: 'pres_pick', player: 0, position: 'commander' }
      if (kinds(x) === 'pres_alliance_consent') return { type: 'alliance_consent', player: 0, approve: consent }
      if (kinds(x) === 'pres_deploy' || kinds(x) === 'pres_deploy_pieces') return null
      return null
    })
  const bought = (s: GameState): string[] => logs(s).filter((l) => l.includes('purchased for'))
  it('+1 for consenting to the Crown purchasing a Local Alliance in your Presidency (no promises paid)', () => {
    let s = lionCmd(2)
    const c0 = cubes(s)
    s = play(s)
    expect(bought(s)).toHaveLength(1)
    expect(bought(s)[0]).toContain('Nizam')
    expect(cubes(s)).toBe(c0 + 1)
    // paying to make it buy a more expensive one: the consent is then not rewarded
    s = lionCmd(2)
    s = play(s, (x) => (x.pending?.kind === 'crown_favor' && x.pending.data.window === 'pres_alliance' && cubes(x) === c0 ? { type: 'crown_favor', player: 0, favor: 'cmd_more_or_less_expensive' } : null))
    expect(bought(s)[0]).toContain('Arcot')
    expect(cubes(s)).toBe(c0 - 1)
    // refusing is free of reward
    s = play(lionCmd(2), () => null, false)
    expect(bought(s)).toHaveLength(0)
    expect(cubes(s)).toBe(c0)
  })
  it('bear: the most expensive affordable, and a less expensive one for -1', () => {
    let s = play(lionCmd(3))
    expect(bought(s)[0]).toContain('Arcot')
    s = play(lionCmd(3), (x) => (x.pending?.kind === 'crown_favor' && x.pending.data.window === 'pres_alliance' && cubes(x) === 6 ? { type: 'crown_favor', player: 0, favor: 'cmd_more_or_less_expensive' } : null))
    expect(bought(s)[0]).toContain('Nizam')
  })
  it('additional Local Alliance of your choice (-2 bull/stag/lion, -1 bear/peacock), the player President funds it', () => {
    for (const [cl, cost] of [[0, 2], [1, 2], [2, 2], [3, 1], [4, 1]] as [Climate, number][]) {
      let s = lionCmd(cl)
      const c0 = cubes(s)
      const offers = legalActions(s)
      s = settle(s, (x) => (x.pending?.kind === 'crown_favor' && x.pending.data.window === 'pres_alliance' && cubes(x) === c0 ? { type: 'crown_favor', player: 0, favor: 'cmd_additional_local_alliance', params: { id: 'arcot' } } : null))
      void offers
      expect(logs(s).some((l) => l.includes('Arcot purchased for £4'))).toBe(true)
      expect(cubes(s) <= c0 - cost).toBe(true)
      expect(treasuryOf(s, 'madras') <= 6).toBe(true)
    }
  })
  it('no purchase when the Crown has the Presidency (-1 lion, -2 bear/peacock)', () => {
    for (const [cl, cost] of [[2, 1], [3, 2], [4, 2]] as [Climate, number][]) {
      const mk = (): GameState =>
        op('madras', (s, crown) => {
          clearMap(s)
          for (const o of ['president_bombay', 'president_bengal'] as OfficeId[]) s.offices[o].holder = null
          s.offices.president_madras.holder = crown
          s.offices.president_madras.treasury = 10
          s.armies.madras = { commander: crown, pieces: withAlliances([piece.reg(), piece.reg(), piece.reg()] as never) }
          climate(s, cl)
          setShips(s, 'S', 0)
        })
      dice([1])
      const s0 = settle(mk())
      expect(bought(s0).length, `climate ${cl} default`).toBe(1)
      let s = mk()
      const c0 = cubes(s)
      expect(legalActions(s).some((a) => a.favor === 'cmd_crown_presidency_no_purchase')).toBe(true)
      s = fav(s, 'cmd_crown_presidency_no_purchase')
      expect(cubes(s)).toBe(c0 - cost)
      dice([1])
      s = settle(s)
      expect(bought(s), `climate ${cl}`).toHaveLength(0)
    }
    // bull / stag: the favor does not exist
    const b = op('madras', (s, crown) => {
      clearMap(s)
      s.offices.president_madras.holder = crown
      s.offices.president_madras.treasury = 10
      s.armies.madras = { commander: crown, pieces: withAlliances([piece.reg(), piece.reg(), piece.reg()] as never) }
      climate(s, 0)
    })
    expect(legalActions(b).some((a) => a.favor === 'cmd_crown_presidency_no_purchase')).toBe(false)
  })
})

describe('reviewer checklist: promise-cube prices and caps (handbook p11-12)', () => {
  it('Deploy again?: -2 bull/stag (takes it again), -1 lion (takes it again), -1 bear/peacock (does not take it again)', () => {
    for (const [cl, cost] of [[0, 2], [1, 2], [2, 1], [3, 1], [4, 1]] as [Climate, number][]) {
      dice([1])
      const s0 = crownCmd(Array.from({ length: 30 }, () => piece.reg()) as never, cl)
      let paid: number | null = null
      const start = cubes(s0)
      const s = settle(s0, (x) => {
        if (paid === null && x.pending!.kind === 'crown_favor' && x.pending!.data.window === 'pres_deploy' && legalActions(x).some((a) => a.favor === 'dep_again')) {
          const before = cubes(x)
          const y = fav(x, 'dep_again')
          paid = before - cubes(y)
          return { type: 'crown_favor', player: 0, favor: 'dep_again' }
        }
        return null
      })
      expect(paid, `climate ${cl}`).toBe(cost)
      const deploys = logs(s).filter((l) => l.includes('deploys to')).length
      expect(deploys, `climate ${cl}`).toBe(cl >= 3 ? 1 : 2) // bull/stag/lion: favor adds a second Deploy; bear/peacock: favor cancels the default second one
      expect(cubes(s)).toBeLessThanOrEqual(start - cost)
    }
  })
  it('more / less expensive: not offered once the Crown already buys the dearest (lion) / cheapest (bear) level', () => {
    const s0 = (cl: Climate): GameState =>
      op('madras', (s, crown, human) => {
        clearMap(s)
        for (const o of ['president_bombay', 'president_bengal'] as OfficeId[]) s.offices[o].holder = null
        s.offices.president_madras.holder = human
        s.offices.president_madras.treasury = 10
        s.armies.madras = { commander: crown, pieces: withAlliances([piece.reg(), piece.reg(), piece.reg()] as never) }
        climate(s, cl)
        setShips(s, 'S', 0)
      })
    const toWindow = (s: GameState): GameState => {
      for (let i = 0; i < 20; i++) {
        const p = s.pending!
        if (p.kind === 'crown_favor' && p.data.window === 'pres_alliance') return s
        s = p.kind === 'pres_next' ? act(s, { type: 'pres_pick', position: 'commander' }) : settle(s, () => null)
      }
      throw new Error('no alliance window')
    }
    for (const cl of [2, 3] as Climate[]) {
      let s = toWindow(s0(cl))
      expect(s.pending!.kind).toBe('crown_favor')
      const c0 = cubes(s)
      expect(legalActions(s).some((a) => a.favor === 'cmd_more_or_less_expensive'), `climate ${cl}`).toBe(true)
      s = fav(s, 'cmd_more_or_less_expensive')
      expect(cubes(s)).toBe(c0 - 1)
      expect(legalActions(s).some((a) => a.favor === 'cmd_more_or_less_expensive'), `climate ${cl} capped`).toBe(false) // only two cost levels (3 and 4)
    }
    for (const cl of [0, 1] as Climate[]) {
      const s = act(settle(s0(cl)), { type: 'pres_pick', position: 'commander' })
      expect(legalActions(s).some((a) => a.favor === 'cmd_more_or_less_expensive')).toBe(false)
    }
  })
})

describe('the Crown never plays blackmail (handbook p2)', () => {
  it('declines every offer to play a blackmail card', () => {
    const s = crownGame()
    const g = new Game(s)
    const ctx = (kind: string, options: Action[]): CrownCtx => ({ g, s, pending: { id: 1, kind, player: s.crown!.seat, prompt: '', data: {} } as never, options, seat: s.crown!.seat, mods: {} })
    expect(CROWN_POLICY.cards_reroll_offer!(ctx('cards_reroll_offer', [{ type: 'pass_reroll', player: 1 }, { type: 'play_reroll', player: 1 }]))).toMatchObject({ type: 'pass_reroll' })
    expect(CROWN_POLICY.cards_fraud_offer!(ctx('cards_fraud_offer', [{ type: 'pass_fraud', player: 1 }, { type: 'play_fraud', player: 1 }]))).toMatchObject({ type: 'pass_fraud' })
    expect(CROWN_POLICY.cards_cancel_offer!(ctx('cards_cancel_offer', [{ type: 'cancel_blackmail', player: 1, cancel: true }, { type: 'cancel_blackmail', player: 1, cancel: false }]))).toMatchObject({ cancel: false })
  })
})

describe('two-player: Button decisions in the Presidency Operations', () => {
  it('without Crown writers in the box, the Crown places the writer of the player holding the Button, who then passes it (each writer placed)', () => {
    dice([1])
    const s = settle(
      op(
        'madras',
        (s, crown) => {
          clearMap(s)
          s.offices.president_madras.holder = crown
          s.offices.president_madras.treasury = 20
          s.armies.madras.commander = null
          s.writers.madras = [0, 1]
          for (const o of ['president_bombay'] as OfficeId[]) s.offices[o].holder = null
          setShips(s, 'S', 4)
          climate(s, 0)
          s.crown!.button = 1
        },
        { players: 3 },
      ),
    )
    expect(s.crown!.mode).toBe('two')
    expect(s.pending?.kind).not.toBe('crown_choose') // no free choice: "they will select the player holding the Player Button"
    expect(s.orders.madras_1!.writer!.player).toBe(1) // the first writer is the Button holder's
    expect(s.orders.hyderabad_1?.writer?.player ?? s.orders.madras_2?.writer?.player).toBe(0) // the Button passed: the second one is the other player's
    expect(s.crown!.fallbacks).toEqual({})
  })
  it('a player favor (-1) overrides the Button and does not pass it', () => {
    dice([1])
    let s = op(
      'madras',
      (s, crown) => {
        clearMap(s)
        s.offices.president_madras.holder = crown
        s.offices.president_madras.treasury = 20
        s.armies.madras.commander = null
        s.writers.madras = [0, 1]
        s.offices.president_bombay.holder = null
        setShips(s, 'S', 1)
        climate(s, 0)
        s.crown!.button = 1
      },
      { players: 3 },
    )
    s = settle(s, (x) => (x.pending!.kind === 'crown_favor' && x.pending!.data.window === 'pres_trade_place' && !(x.pending!.data.done as string[]).length && legalActions(x).some((a) => a.favor === 'pres_crown_places_your_writer' && a.player === 0) ? { type: 'crown_favor', player: 0, favor: 'pres_crown_places_your_writer' } : null))
    expect(s.orders.madras_1!.writer!.player).toBe(0)
    expect(s.crown!.button).toBe(1)
  })
})

describe('full Crown games: no Presidency decision falls back to the generic default', () => {
  it.each([2, 3])('%i seats, random human play (favors included)', (players) => {
    const fb: Record<string, number> = {}
    for (let seed = 1; seed <= 6; seed++) {
      let s = newGame({ scenario: (['1710', '1758', '1813'] as const)[seed % 3]!, players, seed, crown: true, difficulty: 'normal' })
      let r = seed * 7919
      const rnd = () => ((r = (Math.imul(r, 1664525) + 1013904223) >>> 0) / 4294967296)
      for (let i = 0; i < 20000 && s.phase !== 'over'; i++) {
        const o = legalActions(s)
        if (!o.length) break
        const pref = o.filter((a) => a.type === 'crown_favor' && /^(pres_|gov_|cmd_|dep_|china_)/.test(a.favor))
        s = apply(s, pref.length && rnd() < 0.5 ? pref[Math.floor(rnd() * pref.length)]! : o[Math.floor(rnd() * o.length)]!).state
        if (i % 50 === 0) expect(checkInvariants(s, true)).toEqual([])
      }
      for (const [k, n] of Object.entries(s.crown!.fallbacks)) fb[k] = (fb[k] ?? 0) + n
    }
    const mine = Object.keys(fb).filter((k) => /^(pres_|ops_china|cards_reroll)/.test(k))
    expect(mine).toEqual([])
  })
})
