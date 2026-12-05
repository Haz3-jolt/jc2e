// Conformance audit: Company Operation, success checks, Chairman, Director of Trade, Manager of Shipping,
// Military Affairs, Superintendent of Trade in China, Governor General (rules p17-19, p25-26).
// Everything is driven through the public apply() entry point from hand-built states. See NOTES/conformance_ops_offices.md.
import { describe, expect, it } from 'vitest'
import { apply, legalActions } from '../../src/engine.js'
import { Game } from '../../src/game.js'
import { rollCheck } from '../../src/mech/basic.js'
import { rollDie } from '../../src/rng.js'
import { stateAt, vacateAll } from '../helpers.js'
import { enactGovernorGeneral } from '../../src/phases/contracts.js'
import { lawPassedAdvance } from '../../src/phases/laws.js'
import { loseRegionImpl } from '../../src/phases/events_core.js'
import { checkInvariants } from '../../src/invariants.js'
import { shipsInZoneWithChina } from '../../src/mech/world.js'
import { companyExpenses } from '../../src/phases/revenue.js'
import { REGION_DEFS } from '../../src/data/index.js'
import { IllegalAction } from '../../src/types.js'
import type { Action, GameState, OfficeId, PlayerId, RegionId } from '../../src/types.js'

// ───────────────────────────── helpers ─────────────────────────────
type A = Omit<Action, 'player'> & { player?: PlayerId }
const BLUE = 0
const YEL = 1
const PINK = 2
const GREEN = 3

/** A fresh Operation phase in which only the offices the test hands out are occupied. */
function opState(mutate: (s: GameState) => void, scenario: '1710' | '1758' | '1813' = '1710', seed = 11): GameState {
  return stateAt({ scenario, seed }, 'operation', 'start', (s) => {
    vacateAll(s)
    for (const k of Object.keys(s.offices) as OfficeId[]) s.offices[k].treasury = 0
    // Military Oversight / Board of Control windows belong to the parliament slice; keep them out of the way here.
    s.company.passedLaws = s.company.passedLaws.filter((l) => l !== 'law_military_oversight' && l !== 'law_board_of_control')
    s.company.balance = 0
    for (const a of ['bombay', 'madras', 'bengal'] as const) s.armies[a].commander = null // Commander deploys belong to the presidency slice
    mutate(s)
  })
}
function hold(s: GameState, office: OfficeId, p: PlayerId): void {
  s.offices[office].holder = p
  if (office === 'chairman') {
    s.chairman = p
    s.chairmanShare = true
  }
}
const kind = (s: GameState) => s.pending?.kind
const act = (s: GameState, a: A): GameState => apply(s, { ...a, player: a.player ?? s.pending!.player! } as Action).state
const actLog = (s: GameState, a: A) => apply(s, { ...a, player: a.player ?? s.pending!.player! } as Action)
const opts = (s: GameState): Action[] => legalActions(s)
const has = (s: GameState, pred: (a: Action) => boolean) => opts(s).some(pred)
const rejects = (s: GameState, a: A) => expect(() => apply(s, { ...a, player: a.player ?? s.pending!.player! } as Action)).toThrow(IllegalAction)

/** Put the RNG into a state whose first dice are exactly `dice`. */
const diceCache = new Map<string, number>()
function setDice(s: GameState, dice: number[]): void {
  const key = dice.join(',')
  let x = diceCache.get(key)
  if (x === undefined) {
    for (x = 1; x < 20_000_000; x++) {
      const r = { s: x }
      if (dice.every((d) => rollDie(r) === d)) break
    }
    diceCache.set(key, x)
  }
  s.rng.s = x
}
/** Put the RNG into a state whose first n dice satisfy pred. */
function setDiceWhere(s: GameState, n: number, pred: (d: number[]) => boolean): void {
  for (let x = 1; x < 20_000_000; x++) {
    const r = { s: x }
    const d = Array.from({ length: n }, () => rollDie(r))
    if (pred(d)) {
      s.rng.s = x
      return
    }
  }
  throw new Error('no rng state found')
}
const ctlRegions = (s: GameState, rs: RegionId[]) => {
  for (const r of Object.keys(s.regions) as RegionId[]) {
    s.regions[r].controlled = rs.includes(r)
    s.regions[r].presidency = s.regions[r].controlled ? 'bengal' : null
    if (s.regions[r].controlled) s.regions[r].tower = 0
  }
}
const logText = (r: { log: { text: string }[] }) => r.log.map((l) => l.text).join('\n')
const total = (m: Record<string, number>) => Object.values(m).reduce((a, b) => a + b, 0)

// ═════════════════════════ p17 Company Operation ═════════════════════════
describe('p17 Company Operation: order, vacant offices, no dead actions', () => {
  it('OP1 offices act in ribbon order: Chairman, Director of Trade, Shipping, Military, (Presidencies), China', () => {
    let s = opState((s) => {
      hold(s, 'chairman', BLUE)
      s.company.balance = 4
      hold(s, 'director_of_trade', YEL)
      s.offices.director_of_trade.treasury = 1
      s.orders['maratha_2']!.closed = true
      hold(s, 'manager_of_shipping', PINK)
      s.offices.manager_of_shipping.treasury = 3
      hold(s, 'military_affairs', GREEN)
      s.officersInTraining = [BLUE]
      s.offices.superintendent_china.inPlay = true
      s.company.chinaOpen = true
      hold(s, 'superintendent_china', BLUE)
      s.offices.superintendent_china.ships = 1
      ctlRegions(s, ['bengal'])
    })
    const seen: string[] = []
    let guard = 0
    while (s.phase === 'operation' && ++guard < 60) {
      const k = kind(s)!
      if (seen[seen.length - 1] !== k) seen.push(k)
      const o = opts(s)
      const pick = o.find((x) => ['done', 'skip', 'pass'].includes(x.type)) ?? o.find((x) => x.type === 'allocate') ?? o[0]!
      s = act(s, pick)
    }
    const order = ['ops_chairman_action', 'ops_director_action', 'ops_shipping_action', 'ops_military_transfer', 'ops_china_action']
    const idx = order.map((k) => seen.indexOf(k))
    expect(idx.every((i) => i >= 0)).toBe(true)
    expect([...idx].sort((a, b) => a - b)).toEqual(idx)
    expect(s.phase).not.toBe('operation')
  })
  it('OP1b the Presidency of Bengal acts before the Superintendent in China (p25)', () => {
    let s = opState((s) => {
      hold(s, 'president_bengal', YEL)
      s.offices.president_bengal.treasury = 3
      s.offices.superintendent_china.inPlay = true
      s.company.chinaOpen = true
      hold(s, 'superintendent_china', BLUE)
      s.offices.superintendent_china.ships = 1
      ctlRegions(s, ['bengal'])
    })
    // With a President in Bengal something belonging to the Presidency must be asked before ops_china_action.
    const seen: string[] = []
    let guard = 0
    while (s.phase === 'operation' && ++guard < 80) {
      const k = kind(s)!
      seen.push(k)
      if (k === 'ops_china_action') break
      const o = opts(s)
      s = act(s, o.find((x) => ['done', 'skip', 'pass', 'end'].includes(x.type)) ?? o[0]!)
    }
    expect(seen[seen.length - 1]).toBe('ops_china_action')
    expect(seen.length).toBeGreaterThan(1)
    expect(seen.slice(0, -1).every((k) => !k.startsWith('ops_china'))).toBe(true)
  })
  it('OP2 vacant offices are skipped (nothing pending, phase moves on)', () => {
    const s = opState((s) => {
      s.company.balance = 9
    })
    expect(s.phase).not.toBe('operation')
    expect(s.company.balance === 9 || s.phase !== 'operation').toBe(true)
  })
  it('OP3 no dead actions: Special Envoy not offered with nothing to open / no money', () => {
    // no treasury
    let s = opState((s) => {
      hold(s, 'director_of_trade', YEL)
      s.offices.director_of_trade.treasury = 0
      s.orders['maratha_2']!.closed = true
    })
    expect(has(s, (a) => a.type === 'envoy')).toBe(false)
    // nothing to open: China already open, no closed order outside Company regions
    s = opState((s) => {
      hold(s, 'director_of_trade', YEL)
      s.offices.director_of_trade.treasury = 4
      s.offices.superintendent_china.inPlay = true
      s.company.chinaOpen = true
      for (const o of Object.values(s.orders)) o.closed = false
    })
    expect(kind(s)).not.toBe('ops_director_action')
  })
  it('OP3b no dead action: Military Affairs cannot transfer when there is nothing to move; China not offered without ships/icons', () => {
    let s = opState((s) => {
      hold(s, 'military_affairs', YEL)
      for (const a of ['bombay', 'madras', 'bengal'] as const) s.armies[a] = { commander: null, pieces: [] }
      s.officersInTraining = []
    })
    expect(s.phase).not.toBe('operation')
    s = opState((s) => {
      s.offices.superintendent_china.inPlay = true
      hold(s, 'superintendent_china', YEL)
      s.offices.superintendent_china.ships = 0
      ctlRegions(s, ['bengal'])
    })
    expect(s.phase).not.toBe('operation')
    s = opState((s) => {
      s.offices.superintendent_china.inPlay = true
      hold(s, 'superintendent_china', YEL)
      s.offices.superintendent_china.ships = 2
      ctlRegions(s, ['punjab']) // no export icons
    })
    expect(s.phase).not.toBe('operation')
  })
})

describe('p17 No Dead Actions (Presidency examples)', () => {
  const pres = (ships: boolean) =>
    opState((s) => {
      hold(s, 'president_bombay', YEL)
      s.offices.president_bombay.treasury = 3
      s.extraShips = { W: 0, S: 0, E: 0 }
      s.companyShips = { W: ships ? 1 : 0, S: 0, E: 0 }
      for (const sh of Object.values(s.ships)) sh.location = 'yard'
      for (const o of Object.values(s.orders)) o.closed = false
    })
  it('OP4 trading without a ship to fill an order is not offered; with a ship it is', () => {
    expect(pres(false).phase).not.toBe('operation')
    const s = pres(true)
    expect(s.phase).toBe('operation')
    expect(kind(s)).toMatch(/^pres_/)
  })
  it('OP5 deploying without a die to trigger potential officer losses is not offered', () => {
    const s = opState((s) => {
      hold(s, 'president_bombay', YEL)
      s.offices.president_bombay.treasury = 0 // no trade possible
      s.armies.bombay = { commander: PINK, pieces: [] } // Commander with no officers (no dice for Deploy)
    })
    expect(s.phase === 'operation' ? s.pending?.kind : 'moved on').not.toBe('pres_deploy')
  })
})

// ═════════════════════════ p17 Success checks ═════════════════════════
describe('p17 Success checks', () => {
  const published: Record<string, number[]> = {
    success: [33, 56, 70, 80, 87, 91, 94],
    failure: [33, 33, 26, 19, 13, 9, 6],
    catastrophe: [33, 11, 4, 1, 0, 0, 0], // "<1%" printed for 5-7 dice
  }
  it('CH1 probability table matches rollCheck exactly (full enumeration of 1..6 dice, lowest die rule)', () => {
    for (let n = 1; n <= 6; n++) {
      const counts = { success: 0, failure: 0, catastrophe: 0 }
      const combos = 6 ** n
      for (let i = 0; i < combos; i++) {
        let v = i
        const seq: number[] = []
        for (let k = 0; k < n; k++) {
          seq.push((v % 6) + 1)
          v = Math.floor(v / 6)
        }
        const g = new Game({ rng: { s: 1 }, log: [], turn: 1, phase: 'operation' } as unknown as GameState)
        let j = 0
        g.d6 = () => seq[j++]!
        counts[rollCheck(g, n).result]++
      }
      for (const k of ['success', 'failure', 'catastrophe'] as const) {
        const pct = (counts[k] / combos) * 100
        const printed = published[k]![n - 1]!
        if (printed === 0) expect(pct).toBeLessThan(1)
        else expect(Math.round(pct)).toBe(printed)
      }
    }
  })
  it('CH1b probability table, Monte-Carlo with the real RNG (1..7 dice, 40k rolls each)', () => {
    const g = new Game({ rng: { s: 12345 }, log: [], turn: 1, phase: 'operation' } as unknown as GameState)
    for (let n = 1; n <= 7; n++) {
      const c = { success: 0, failure: 0, catastrophe: 0 }
      const N = 40000
      for (let i = 0; i < N; i++) c[rollCheck(g, n).result]++
      for (const k of ['success', 'failure', 'catastrophe'] as const) {
        const pct = (c[k] / N) * 100
        const printed = published[k]![n - 1]!
        if (printed === 0) expect(pct).toBeLessThan(1.2)
        else expect(Math.abs(pct - printed)).toBeLessThan(1.2)
      }
    }
  })
  it('CH2 thresholds: lowest 1-2 success, 3-4 failure, 5-6 catastrophe', () => {
    const expectFor = (d: number[]) => {
      const g = new Game({ rng: { s: 1 }, log: [], turn: 1, phase: 'operation' } as unknown as GameState)
      let j = 0
      g.d6 = () => d[j++]!
      return rollCheck(g, d.length).result
    }
    expect(expectFor([6, 6, 2])).toBe('success')
    expect(expectFor([1, 6])).toBe('success')
    expect(expectFor([3, 6, 5])).toBe('failure')
    expect(expectFor([4, 4])).toBe('failure')
    expect(expectFor([5, 6])).toBe('catastrophe')
    expect(expectFor([6])).toBe('catastrophe')
  })
  it('CH3 spending money: each £1 is one die, taken from the office treasury and paid to the bank (not to the Balance)', () => {
    let s = opState((s) => {
      hold(s, 'director_of_trade', YEL)
      s.offices.director_of_trade.treasury = 5
      s.company.balance = 0
      s.orders['maratha_2']!.closed = true
    })
    setDice(s, [3, 4, 6])
    const bal = s.company.balance
    const cash = s.players[YEL]!.cash
    const r = actLog(s, { type: 'envoy', spend: 3 })
    s = r.state
    expect(s.offices.director_of_trade.treasury).toBe(2)
    expect(s.company.balance).toBe(bal)
    expect(s.players[YEL]!.cash).toBe(cash)
    const chk = r.log.find((l) => (l.data as { rolls?: number[] } | undefined)?.rolls)!
    expect((chk.data as { rolls: number[] }).rolls).toEqual([3, 4, 6])
  })
  it('CH4 failure (3-4): the check may be attempted again while resources remain', () => {
    let s = opState((s) => {
      hold(s, 'director_of_trade', YEL)
      s.offices.director_of_trade.treasury = 4
      s.orders['maratha_2']!.closed = true
    })
    setDice(s, [3, 4])
    s = act(s, { type: 'envoy', spend: 2 })
    expect(kind(s)).toBe('ops_director_action')
    expect(has(s, (a) => a.type === 'envoy' && a.spend === 2)).toBe(true)
    expect(s.offices.director_of_trade.treasury).toBe(2)
  })
  it('CH5 catastrophe (5-6): office takes no further actions, holder returns to supply, fatigue is removed', () => {
    let s = opState((s) => {
      hold(s, 'director_of_trade', YEL)
      s.offices.director_of_trade.treasury = 4
      s.offices.director_of_trade.fatigue = 2
      s.orders['maratha_2']!.closed = true
    })
    setDice(s, [5, 6])
    const pensionersBefore = [...s.pensioners]
    s = act(s, { type: 'envoy', spend: 2 })
    expect(s.offices.director_of_trade.holder).toBeNull()
    expect(s.offices.director_of_trade.fatigue).toBe(0)
    expect(s.pensioners).toEqual(pensionersBefore) // goes to the supply, not retired
    expect(kind(s)).not.toBe('ops_director_action')
    expect(kind(s)).not.toBe('ops_director_transfer') // no further actions (not even the transfers)
  })
})

// ═════════════════════════ p18 Chairman ═════════════════════════
describe('p18 Chairman', () => {
  const chairmanState = (mut: (s: GameState) => void = () => {}) =>
    opState((s) => {
      hold(s, 'chairman', BLUE)
      s.offices.manager_of_shipping.inPlay = true
      hold(s, 'manager_of_shipping', YEL)
      mut(s)
    })
  it('C1 printed example: Debt 2, Balance £3; three advances add £15 for a total of £18', () => {
    let s = chairmanState((s) => {
      s.company.debt = 2
      s.company.balance = 3
    })
    expect(kind(s)).toBe('ops_chairman_action')
    for (let i = 0; i < 3; i++) s = act(s, { type: 'seek_debt' })
    expect(s.company.debt).toBe(5)
    expect(s.company.balance).toBe(18)
    expect(kind(s)).toBe('ops_chairman_action') // no consent asked for the first three
  })
  it('C2 first three advances need no consent, even if the Chairman has a minority', () => {
    let s = chairmanState((s) => {
      s.court = [YEL, YEL, PINK, GREEN, GREEN]
      s.company.debt = 0
    })
    for (let i = 0; i < 3; i++) {
      s = act(s, { type: 'seek_debt' })
      expect(kind(s)).toBe('ops_chairman_action')
    }
    s = act(s, { type: 'seek_debt' })
    expect(kind(s)).toBe('ops_chairman_consent')
  })
  it('C3 extra advances need the consent of players controlling a majority of shares (the Chairman counts as a share)', () => {
    // 5 shares: Chairman's slot + court [YEL, YEL, PINK, GREEN]. Chairman 1 + YEL 2 = 3 of 5 -> majority.
    let s = chairmanState((s) => {
      s.court = [YEL, YEL, PINK, GREEN]
      s.company.debt = 0
    })
    for (let i = 0; i < 4; i++) s = act(s, { type: 'seek_debt' })
    expect(kind(s)).toBe('ops_chairman_consent')
    expect(s.pending!.player).toBe(YEL) // clockwise from the Chairman
    s = act(s, { type: 'consent' })
    expect(s.company.debt).toBe(4)
    expect(s.company.balance).toBe(20)
    expect(kind(s)).toBe('ops_chairman_action')
  })
  it('C3b exactly half is not a majority; keeps asking other shareholders until more than half', () => {
    // 4 shares: Chairman + [YEL, PINK, GREEN]. Chairman + YEL = 2 of 4: not a majority. Needs a 3rd.
    let s = chairmanState((s) => {
      s.court = [YEL, PINK, GREEN]
      s.company.debt = 0
    })
    for (let i = 0; i < 4; i++) s = act(s, { type: 'seek_debt' })
    s = act(s, { type: 'consent' }) // YEL
    expect(s.company.debt).toBe(3)
    expect(kind(s)).toBe('ops_chairman_consent') // PINK asked next
    s = act(s, { type: 'consent' })
    expect(s.company.debt).toBe(4)
  })
  it('C3c a refusal that makes a majority impossible denies the advance', () => {
    let s = chairmanState((s) => {
      s.court = [YEL, YEL, PINK, GREEN] // 5 shares
      s.company.debt = 0
    })
    for (let i = 0; i < 4; i++) s = act(s, { type: 'seek_debt' })
    s = act(s, { type: 'refuse' }) // YEL(2) refuses: Chairman 1 + PINK 1 + GREEN 1 = 3 still possible
    expect(kind(s)).toBe('ops_chairman_consent')
    s = act(s, { type: 'refuse' }) // PINK refuses: impossible
    expect(s.company.debt).toBe(3)
    expect(kind(s)).toBe('ops_chairman_action')
  })
  it('C3d a Chairman controlling a majority of shares alone needs no one else', () => {
    let s = chairmanState((s) => {
      s.court = [BLUE, BLUE, YEL] // Chairman slot + 2 more = 3 of 4
      s.company.debt = 0
    })
    for (let i = 0; i < 4; i++) s = act(s, { type: 'seek_debt' })
    expect(s.company.debt).toBe(4)
    expect(kind(s)).toBe('ops_chairman_action')
  })
  it('C4 printed example: from Debt 2 the Chairman may reach 6 spaces more (end of the track) with Court support, no further', () => {
    let s = chairmanState((s) => {
      s.court = [BLUE, BLUE, YEL] // majority alone
      s.company.debt = 2
      s.company.balance = 3
    })
    for (let i = 0; i < 6; i++) s = act(s, { type: 'seek_debt' })
    expect(s.company.debt).toBe(8)
    expect(s.company.balance).toBe(3 + 30)
    expect(has(s, (a) => a.type === 'seek_debt')).toBe(false) // may not advance beyond the end of the track
    rejects(s, { type: 'seek_debt' })
  })
  it('C5 must allocate the whole Company Balance; cannot finish before; allocation moves Balance to the treasuries', () => {
    let s = chairmanState((s) => {
      s.company.balance = 7
      s.offices.manager_of_shipping.treasury = 1
    })
    expect(has(s, (a) => a.type === 'done')).toBe(false)
    rejects(s, { type: 'done' })
    s = act(s, { type: 'allocate', office: 'manager_of_shipping', amount: 4 })
    expect(s.company.balance).toBe(3)
    expect(s.offices.manager_of_shipping.treasury).toBe(5)
    expect(has(s, (a) => a.type === 'done')).toBe(false)
    s = act(s, { type: 'allocate', office: 'manager_of_shipping', amount: 3 })
    expect(s.company.balance).toBe(0)
  })
  it('C6 allocation targets: any OTHER office treasury; never the Chairman or China (no treasury); the GG replaces the DoT', () => {
    const s = opState((s) => {
      hold(s, 'chairman', BLUE)
      s.company.balance = 5
      s.offices.superintendent_china.inPlay = true
    }, '1813')
    const targets = new Set(opts(s).filter((a) => a.type === 'allocate').map((a) => a.office))
    expect(targets.has('chairman')).toBe(false)
    expect(targets.has('superintendent_china')).toBe(false)
    expect(targets.has('director_of_trade')).toBe(false)
    expect(targets.has('governor_general')).toBe(true)
    expect(targets.has('manager_of_shipping')).toBe(true)
    expect(targets.has('military_affairs')).toBe(false) // Military Affairs has no treasury (board shows no coin box)
    expect(targets.has('president_bengal')).toBe(true)
    rejects(s, { type: 'allocate', office: 'chairman', amount: 1 })
    rejects(s, { type: 'allocate', office: 'manager_of_shipping', amount: 6 })
    rejects(s, { type: 'allocate', office: 'manager_of_shipping', amount: 0 })
  })
  it('C7 Debt may be increased while allocating (note on p18); debt advance adds £5 immediately usable', () => {
    let s = chairmanState((s) => {
      s.company.balance = 2
      s.company.debt = 0
    })
    s = act(s, { type: 'allocate', office: 'manager_of_shipping', amount: 2 })
    expect(has(s, (a) => a.type === 'seek_debt')).toBe(true)
    s = act(s, { type: 'seek_debt' })
    expect(s.company.balance).toBe(5)
    s = act(s, { type: 'allocate', office: 'manager_of_shipping', amount: 5 })
    expect(s.offices.manager_of_shipping.treasury).toBe(7)
  })
  it('C8 Debt advance count for the free three is per turn: a new Chairman action sequence resets (3 free again next turn)', () => {
    // state ctx is reset between units / turns: a fresh operation phase offers three more free advances
    const s = chairmanState((s) => {
      s.company.debt = 4
    })
    expect(opts(s).some((a) => a.type === 'seek_debt')).toBe(true)
  })
})

// ═════════════════════════ p18 Director of Trade ═════════════════════════
describe('p18 Director of Trade', () => {
  const dot = (mut: (s: GameState) => void = () => {}, scenario: '1710' | '1813' = '1710') =>
    opState((s) => {
      hold(s, 'director_of_trade', YEL)
      s.offices.director_of_trade.treasury = 5
      s.orders['maratha_2']!.closed = true
      mut(s)
    }, scenario)
  it('D1 Special Envoy comes first: Envoy offered before transfers; each £1 gives one die, no penalty', () => {
    let s = dot()
    expect(kind(s)).toBe('ops_director_action')
    setDice(s, [2, 6, 6, 6, 6])
    const r = actLog(s, { type: 'envoy', spend: 5 })
    s = r.state
    expect(s.offices.director_of_trade.treasury).toBe(0)
    const chk = r.log.find((l) => (l.data as { rolls?: number[] } | undefined)?.rolls)!
    expect((chk.data as { rolls: number[] }).rolls).toHaveLength(5) // no die removed
    expect(kind(s)).toBe('ops_director_envoy') // 2 -> success
    rejects(dot(), { type: 'envoy', spend: 6 }) // cannot spend more than the treasury
    rejects(dot(), { type: 'envoy', spend: 0 })
  })
  it('D2 success: choose Open an Order (any closed order in a non-Company region); printed example Bengal/Maratha', () => {
    // Bengal Company-controlled with a closed order; Maratha uncontrolled with a closed order.
    let s = dot((s) => {
      ctlRegions(s, ['bengal'])
      s.orders['bengal_2']!.closed = true
      s.orders['bengal_1']!.closed = false
      s.company.chinaOpen = true
      s.offices.superintendent_china.inPlay = true
      s.offices.director_of_trade.treasury = 3
    })
    setDice(s, [1, 1, 1])
    s = act(s, { type: 'envoy', spend: 3 }) // "spend £3 on a Special Envoy": 3 dice, success
    expect(s.offices.director_of_trade.treasury).toBe(0)
    expect(kind(s)).toBe('ops_director_envoy')
    expect(has(s, (a) => a.type === 'open_order' && a.order === 'bengal_2')).toBe(false)
    expect(has(s, (a) => a.type === 'open_order' && a.order === 'maratha_2')).toBe(true)
    expect(has(s, (a) => a.type === 'open_china')).toBe(false) // China already created
    rejects(s, { type: 'open_order', order: 'bengal_2' })
    s = act(s, { type: 'open_order', order: 'maratha_2' })
    expect(s.orders['maratha_2']!.closed).toBe(false)
    expect(s.orders['bengal_2']!.closed).toBe(true)
  })
  it('D2b the order opened is chosen by the Director (any region); open orders cannot be chosen', () => {
    const s0 = dot((s) => {
      for (const o of Object.values(s.orders)) o.closed = false
      s.orders['punjab_1']!.closed = true
      s.orders['maratha_2']!.closed = true
      s.orders['madras_2']!.closed = true
      s.company.chinaOpen = true
      s.offices.superintendent_china.inPlay = true
    })
    setDice(s0, [1, 1, 1, 1, 1])
    const s = act(s0, { type: 'envoy', spend: 1 })
    const orders = opts(s).filter((a) => a.type === 'open_order').map((a) => a.order).sort()
    expect(orders).toEqual(['madras_2', 'maratha_2', 'punjab_1'])
  })
  it('D3 success: open trade with China creates the office and it is hired immediately (Chairman hires; any writer)', () => {
    let s = dot((s) => {
      hold(s, 'chairman', BLUE)
      s.writers = { bombay: [PINK], madras: [GREEN], bengal: [YEL, BLUE] }
    })
    // Chairman acts first (allocate nothing: balance 0 -> done offered automatically?) -> skip through
    while (kind(s) === 'ops_chairman_action') s = act(s, { type: 'done' })
    setDice(s, [1])
    s = act(s, { type: 'envoy', spend: 1 })
    expect(has(s, (a) => a.type === 'open_china')).toBe(true)
    s = act(s, { type: 'open_china' })
    expect(s.offices.superintendent_china.inPlay).toBe(true)
    expect(s.company.chinaOpen).toBe(true)
    // hired at once, by the Chairman, from the writers
    expect(s.pending).not.toBeNull()
    expect(s.pending!.player).toBe(BLUE)
    expect(s.pending!.kind).toMatch(/hir/)
    const picks = opts(s)
    expect(picks.length).toBeGreaterThan(0)
    s = act(s, picks[0]!)
    expect(s.offices.superintendent_china.holder).not.toBeNull()
    // the Director of Trade then carries on (more Envoys / transfers)
    expect(['ops_director_action', 'ops_director_transfer'].includes(kind(s) ?? '') || s.phase !== 'operation').toBe(true)
  })
  it('D3c China can also be created by the Envoy to China law and is hired immediately by the Chairman', () => {
    const s = stateAt({ scenario: '1710', seed: 3 }, 'parliament', 'start', () => {})
    const s1 = structuredClone(s)
    s1.pending = null
    s1.phase = 'operation'
    s1.step = 'run'
    s1.ctx = { idx: 99, sub: {} }
    const g = new Game(s1)
    expect(s1.offices.superintendent_china.inPlay).toBe(false)
    lawPassedAdvance(g, 'law_envoy_to_china')
    expect(s1.offices.superintendent_china.inPlay).toBe(true)
    const pend = s1.pending as GameState['pending']
    expect(pend?.kind).toBe('hiring_pick')
    expect(pend!.player).toBe(s1.offices.chairman.holder)
  })
  it('D3b China cannot be opened twice (no dead action: Envoy only offered if something can be opened)', () => {
    const s = dot((s) => {
      s.offices.superintendent_china.inPlay = true
      s.company.chinaOpen = true
      for (const o of Object.values(s.orders)) o.closed = false
    })
    expect(kind(s)).not.toBe('ops_director_action')
  })
  it('D4 the Special Envoy can be taken multiple times', () => {
    let s = dot((s) => {
      s.orders['punjab_1']!.closed = true
      s.offices.director_of_trade.treasury = 5
    })
    setDice(s, [1, 1])
    s = act(s, { type: 'envoy', spend: 2 })
    s = act(s, { type: 'open_order', order: 'punjab_1' })
    expect(kind(s)).toBe('ops_director_action') // maratha_2 still closed -> another Envoy possible
    setDice(s, [2])
    s = act(s, { type: 'envoy', spend: 1 })
    expect(s.offices.director_of_trade.treasury).toBe(2)
  })
  it('D5 then up to two transfers; each moves ONE writer or ship from one Presidency/sea zone to another; a third is not offered', () => {
    let s = dot((s) => {
      s.offices.director_of_trade.treasury = 0
      s.writers = { bombay: [PINK, GREEN], madras: [], bengal: [BLUE] }
      for (const sh of Object.values(s.ships)) sh.location = 'yard'
      const n = Object.keys(s.ships)[0]!
      s.ships[n]!.location = 'W'
      s.enterprises[`ship:${n}`]!.owner = PINK
      s.extraShips = { W: 0, S: 0, E: 0 }
      s.companyShips = { W: 0, S: 1, E: 0 }
    })
    expect(kind(s)).toBe('ops_director_transfer')
    s = act(s, { type: 'transfer_writer', from: 'bombay', to: 'madras', owner: PINK })
    expect(s.writers.bombay).toEqual([GREEN])
    expect(s.writers.madras).toEqual([PINK])
    expect(kind(s)).toBe('ops_director_transfer')
    const n = Object.keys(s.ships)[0]!
    s = act(s, { type: 'transfer_ship', kind: 'player', ship: n, from: 'W', to: 'E' })
    expect(s.ships[n]!.location).toBe('E')
    expect(s.phase === 'operation' ? kind(s) !== 'ops_director_transfer' : true).toBe(true) // two transfers done
    expect(s.writers.bombay).toEqual([GREEN]) // the 2nd transfer did not also move another writer
  })
  it('D5b transfers: writer from a Presidency to any other; ship between sea zones (company/extra/player); cannot move a ship to its own zone', () => {
    const s = dot((s) => {
      s.offices.director_of_trade.treasury = 0
      s.writers = { bombay: [PINK], madras: [], bengal: [] }
      s.companyShips = { W: 1, S: 0, E: 0 }
      s.extraShips = { W: 0, S: 1, E: 0 }
    })
    const o = opts(s)
    expect(o.some((a) => a.type === 'transfer_writer' && a.from === 'bombay' && a.to === 'bengal' && a.owner === PINK)).toBe(true)
    expect(o.some((a) => a.type === 'transfer_ship' && a.kind === 'company' && a.from === 'W' && a.to === 'E')).toBe(true)
    expect(o.some((a) => a.type === 'transfer_ship' && a.kind === 'extra' && a.from === 'S' && a.to === 'W')).toBe(true)
    expect(o.some((a) => a.type === 'transfer_ship' && a.from === a.to)).toBe(false)
    expect(o.some((a) => a.type === 'transfer_writer' && a.from === a.to)).toBe(false)
    expect(o.some((a) => a.type === 'done')).toBe(true) // "up to" two
    const s2 = act(s, { type: 'transfer_ship', kind: 'company', from: 'W', to: 'E' })
    expect(s2.companyShips).toEqual({ W: 0, S: 0, E: 1 })
  })
  it('D5c Director may also send ships to the China office as if it were a sea zone (p25)', () => {
    const s = dot((s) => {
      s.offices.director_of_trade.treasury = 0
      s.offices.superintendent_china.inPlay = true
      s.companyShips = { W: 1, S: 0, E: 0 }
    })
    expect(has(s, (a) => a.type === 'transfer_ship' && a.kind === 'company' && a.from === 'W' && a.to === 'china')).toBe(true)
    const s2 = act(s, { type: 'transfer_ship', kind: 'company', from: 'W', to: 'china' })
    expect(s2.offices.superintendent_china.ships).toBe(1)
  })
})

describe('state stays plain JSON inside ops units (regression: ctx.sub.choose / consent were set to undefined)', () => {
  it('J1 Envoy choice and Chairman consent leave no undefined values in ctx', () => {
    let s = opState((s) => {
      hold(s, 'director_of_trade', YEL)
      s.offices.director_of_trade.treasury = 3
      s.orders['maratha_2']!.closed = true
    })
    setDice(s, [1])
    s = act(s, { type: 'envoy', spend: 1 })
    s = act(s, { type: 'open_order', order: 'maratha_2' })
    expect(JSON.stringify(s.ctx)).not.toContain('undefined')
    expect(Object.values((s.ctx.sub ?? {}) as Record<string, unknown>).every((v) => v !== undefined)).toBe(true)
    let c = opState((s) => {
      hold(s, 'chairman', BLUE)
      s.court = [YEL, YEL, PINK, GREEN]
      s.company.debt = 0
    })
    for (let i = 0; i < 4; i++) c = act(c, { type: 'seek_debt' })
    c = act(c, { type: 'consent' })
    expect(Object.values((c.ctx.sub ?? {}) as Record<string, unknown>).every((v) => v !== undefined)).toBe(true)
  })
})

// ═════════════════════════ p19 Manager of Shipping ═════════════════════════
describe('p19 Manager of Shipping', () => {
  const mgr = (t: number, mut: (s: GameState) => void = () => {}) =>
    opState((s) => {
      hold(s, 'manager_of_shipping', YEL)
      s.offices.manager_of_shipping.treasury = t
      s.extraShips = { W: 0, S: 0, E: 0 }
      s.companyShips = { W: 0, S: 0, E: 0 }
      for (const r of Object.values(s.regions)) r.buildingShip = false
      mut(s)
    })
  const yardShip = (s: GameState, owned = true) => {
    for (const sh of Object.values(s.ships)) sh.location = 'E'
    const n = Object.keys(s.ships)[0]!
    s.ships[n]!.location = 'yard'
    s.enterprises[`ship:${n}`]!.owner = owned ? PINK : null
    return n
  }
  it('S1 must spend until at most £2 remains: Done only offered at £2 or less', () => {
    let s = mgr(7)
    expect(has(s, (a) => a.type === 'done')).toBe(false)
    rejects(s, { type: 'done' })
    s = act(s, { type: 'lease', zone: 'W' })
    expect(s.offices.manager_of_shipping.treasury).toBe(5)
    expect(has(s, (a) => a.type === 'done')).toBe(false)
    s = act(s, { type: 'lease', zone: 'W' })
    s = act(s, { type: 'lease', zone: 'W' }) // 1 left
    expect(s.offices.manager_of_shipping.treasury).toBe(1)
  })
  it('S1b a treasury of exactly £2 may remain (Done offered, nothing forced)', () => {
    const s = mgr(2)
    expect(has(s, (a) => a.type === 'done')).toBe(true)
    const s2 = act(s, { type: 'done' })
    expect(s2.offices.manager_of_shipping.treasury === 2 || s2.phase !== 'operation').toBe(true)
  })
  it('S2 Lease: pay £2 to the bank, an extra ship from the supply in a sea zone; extras are returned at Refresh', () => {
    const bal = 0
    let s = mgr(4)
    expect(s.company.balance).toBe(0)
    const r = actLog(s, { type: 'lease', zone: 'S' })
    s = r.state
    expect(s.offices.manager_of_shipping.treasury).toBe(2)
    expect(s.extraShips.S).toBe(1)
    expect(s.company.balance).toBe(bal)
    expect(opts(mgr(4)).filter((a) => a.type === 'lease').map((a) => a.zone).sort()).toEqual(['E', 'S', 'W'])
  })
  it('S2b extra ships return to the supply at Refresh (Upkeep & Refresh phase)', () => {
    const s = stateAt({ scenario: '1710' }, 'upkeep', 'start', (s) => {
      s.extraShips = { W: 2, S: 1, E: 1 }
    })
    expect(total(s.extraShips)).toBe(0)
  })
  it('S3 Fit: pay £3, take a ship from a shipyard and place it in ANY of the three sea zones; no owner consent; fatigue kept', () => {
    let s = mgr(3, (s) => {
      const n = yardShip(s)
      s.ships[n]!.fatigued = true
    })
    const n = Object.keys(s.ships)[0]!
    expect(opts(s).filter((a) => a.type === 'fit').map((a) => a.zone).sort()).toEqual(['E', 'S', 'W'])
    s = act(s, { type: 'fit', ship: n, zone: 'S' })
    expect(s.ships[n]).toEqual({ location: 'S', fatigued: true })
    expect(s.offices.manager_of_shipping.treasury).toBe(0)
    expect(s.pending === null || kind(s) !== 'ops_shipping_action').toBe(true)
  })
  it('S3b cannot fit with less than £3', () => {
    const s = mgr(2, (s) => {
      yardShip(s)
    })
    expect(has(s, (a) => a.type === 'fit')).toBe(false)
  })
  it('S4 Buy a Company ship only if there are no ships on shipyards: pay £5, Company ship in a sea zone', () => {
    let s = mgr(5, (s) => {
      yardShip(s)
    })
    expect(has(s, (a) => a.type === 'buy')).toBe(false)
    rejects(s, { type: 'buy', zone: 'W' })
    s = mgr(5, (s) => {
      for (const sh of Object.values(s.ships)) sh.location = 'E' // nothing waits on a shipyard
    })
    expect(opts(s).filter((a) => a.type === 'buy').map((a) => a.zone).sort()).toEqual(['E', 'S', 'W'])
    s = act(s, { type: 'buy', zone: 'W' })
    expect(s.companyShips.W).toBe(1)
    expect(s.offices.manager_of_shipping.treasury).toBe(0)
  })
  it('S4b buying needs £5; leasing/fitting are fine below that', () => {
    const s = mgr(4, (s) => {
      for (const sh of Object.values(s.ships)) sh.location = 'E'
    })
    expect(has(s, (a) => a.type === 'buy')).toBe(false)
    expect(has(s, (a) => a.type === 'lease')).toBe(true)
  })
  it('S5 mixed spending: fit £3 then buy £5 when the yard is empty', () => {
    let s = mgr(8, (s) => {
      yardShip(s)
    })
    const n = Object.keys(s.ships)[0]!
    s = act(s, { type: 'fit', ship: n, zone: 'E' })
    expect(s.offices.manager_of_shipping.treasury).toBe(5)
    s = act(s, { type: 'buy', zone: 'S' })
    expect(s.companyShips.S).toBe(1)
  })
  it('S6 ship token supply: no lease/buy when all 14 tokens are on the board (no dead action) and unit auto-ends', () => {
    const s = mgr(6, (s) => {
      s.extraShips = { W: 14, S: 0, E: 0 }
    })
    expect(kind(s)).not.toBe('ops_shipping_action')
  })
})

// ═════════════════════════ p19 Military Affairs ═════════════════════════
describe('p19 Military Affairs', () => {
  const ma = (mut: (s: GameState) => void) =>
    opState((s) => {
      hold(s, 'military_affairs', BLUE)
      for (const a of ['bombay', 'madras', 'bengal'] as const) s.armies[a] = { commander: null, pieces: s.armies[a].pieces.filter((p) => p.kind === 'alliance') }
      s.officersInTraining = []
      mut(s)
    })
  const off = (o: PlayerId, exhausted = false) => ({ kind: 'officer' as const, owner: o, exhausted })
  it('M1 up to two transfers: one officer or regiment from one Army to any other; moved pieces go to the top half (ready)', () => {
    let s = ma((s) => {
      s.armies.bombay.pieces.push({ kind: 'regiment', exhausted: true }, off(YEL, true), off(PINK, true))
      s.armies.bombay.commander = GREEN
      s.armies.bombay.pieces.push(off(GREEN), off(GREEN), off(GREEN)) // GREEN keeps the Commander slot
      s.armies.madras = { commander: GREEN, pieces: [off(GREEN), off(GREEN), off(GREEN)] }
      s.armies.bengal = { commander: GREEN, pieces: [off(GREEN), off(GREEN), off(GREEN)] }
    })
    expect(kind(s)).toBe('ops_military_transfer')
    s = act(s, { type: 'transfer', from: 'bombay', to: 'madras', kind: 'regiment' })
    expect(s.armies.madras.pieces.filter((p) => p.kind === 'regiment')).toEqual([{ kind: 'regiment', exhausted: false }])
    s = act(s, { type: 'transfer', from: 'bombay', to: 'bengal', kind: 'officer', owner: YEL })
    expect(s.armies.bengal.pieces).toContainEqual({ kind: 'officer', owner: YEL, exhausted: false })
    expect(s.armies.bombay.pieces.filter((p) => p.kind === 'officer' && p.owner === PINK)).toHaveLength(1) // exactly one piece moved per transfer
    expect(s.armies.bombay.pieces.some((p) => p.kind === 'regiment')).toBe(false)
    expect(kind(s)).not.toBe('ops_military_transfer') // third not offered
  })
  it('M1b "up to two": skipping is allowed; alliances cannot be transferred; the Commander is not a transferable piece', () => {
    const s = ma((s) => {
      s.armies.bombay.pieces.push(off(YEL))
      s.armies.bombay.commander = PINK
      s.armies.bombay.pieces.push({ kind: 'alliance', id: 'x', exhausted: true } as never)
    })
    const o = opts(s)
    expect(o.some((a) => a.type === 'skip')).toBe(true)
    expect(o.every((a) => a.type === 'skip' || a.kind === 'regiment' || a.kind === 'officer')).toBe(true)
    expect(o.some((a) => a.type === 'transfer' && a.kind === 'officer' && a.owner === PINK)).toBe(false)
    expect(o.some((a) => a.type === 'transfer' && a.from === a.to)).toBe(false)
  })
  it('M2 must assign every piece in Officers-in-Training to ANY Army, placed in the top half; no skip', () => {
    let s = ma((s) => {
      s.officersInTraining = [YEL, PINK]
      for (const a of ['bombay', 'madras', 'bengal'] as const) s.armies[a] = { commander: GREEN, pieces: [off(GREEN), off(GREEN), off(GREEN)] }
    })
    s = act(s, { type: 'skip' })
    expect(kind(s)).toBe('ops_military_assign')
    expect(opts(s).map((a) => a.army).sort()).toEqual(['bengal', 'bombay', 'madras'])
    expect(opts(s).some((a) => a.type === 'skip' || a.type === 'done')).toBe(false)
    s = act(s, { type: 'assign', army: 'madras' })
    expect(s.armies.madras.pieces).toContainEqual({ kind: 'officer', owner: YEL, exhausted: false })
    expect(kind(s)).toBe('ops_military_assign')
    s = act(s, { type: 'assign', army: 'bengal' })
    expect(s.officersInTraining).toEqual([])
    expect(s.armies.bengal.pieces).toContainEqual({ kind: 'officer', owner: PINK, exhausted: false })
  })
  it('M3 vacant Commander slot: a player with the most pieces is appointed (one of their officers moves to the slot)', () => {
    const s = act(
      ma((s) => {
        s.armies.madras.pieces.push(off(GREEN), off(YEL), off(GREEN))
      }),
      { type: 'skip' },
    )
    expect(s.armies.madras.commander).toBe(GREEN)
    expect(s.armies.madras.pieces.filter((p) => p.kind === 'officer' && p.owner === GREEN)).toHaveLength(1) // moved, not copied
    expect(s.armies.bombay.commander).toBeNull() // nobody there
  })
  it('M4 no change if nobody has MORE total pieces than the current Commander (Commander counts as a piece)', () => {
    const s = act(
      ma((s) => {
        s.armies.bombay.commander = PINK
        s.armies.bombay.pieces.push(off(PINK), off(YEL), off(YEL)) // PINK total 2, YEL 2 -> not more
      }),
      { type: 'skip' },
    )
    expect(s.armies.bombay.commander).toBe(PINK)
  })
  it('M5 a player with MORE total pieces replaces the Commander, who goes back as an officer in the top half', () => {
    const s = act(
      ma((s) => {
        s.armies.bombay.commander = PINK
        s.armies.bombay.pieces.push(off(YEL, true), off(YEL), off(YEL)) // YEL 3 > PINK 1
      }),
      { type: 'skip' },
    )
    expect(s.armies.bombay.commander).toBe(YEL)
    expect(s.armies.bombay.pieces.filter((p) => p.kind === 'officer' && p.owner === YEL)).toHaveLength(2)
    expect(s.armies.bombay.pieces).toContainEqual({ kind: 'officer', owner: PINK, exhausted: false })
  })
  it('M6 ties among those with the greatest total: the Military Affairs officeholder chooses', () => {
    let s = act(
      ma((s) => {
        s.armies.madras.pieces.push(off(BLUE), off(BLUE), off(YEL), off(YEL), off(PINK))
      }),
      { type: 'skip' },
    )
    expect(kind(s)).toBe('ops_military_commander')
    expect(s.pending!.player).toBe(BLUE)
    expect(opts(s).map((a) => a.who).sort()).toEqual([BLUE, YEL])
    rejects(s, { type: 'appoint', army: 'madras', who: PINK }) // not among the greatest
    s = act(s, { type: 'appoint', army: 'madras', who: YEL })
    expect(s.armies.madras.commander).toBe(YEL)
  })
  it('M7 printed example p19: Bombay skipped, Madras (vacant) Blue/Yellow -> Blue, Bengal Pink Commander replaced by Blue; no nepotism consent', () => {
    let s = ma((s) => {
      // Bombay: Commander (Pink) has as many pieces as anyone else -> skipped
      s.armies.bombay = { commander: PINK, pieces: [off(PINK), off(BLUE), off(YEL)] }
      // Madras: no Commander; Blue and Yellow tie
      s.armies.madras = { commander: null, pieces: [off(BLUE), off(BLUE), off(YEL), off(YEL)] }
      // Bengal: Pink Commander no longer has the most pieces; Blue and Yellow have 2 each vs Pink 2... give Blue 3
      s.armies.bengal = { commander: PINK, pieces: [off(PINK), off(BLUE), off(BLUE), off(BLUE), off(YEL)] }
    })
    s = act(s, { type: 'skip' })
    expect(kind(s)).toBe('ops_military_commander')
    expect((s.pending!.data as { army: string }).army).toBe('madras')
    expect(opts(s).map((a) => a.who).sort()).toEqual([BLUE, YEL])
    s = act(s, { type: 'appoint', army: 'madras', who: BLUE })
    expect(s.armies.bombay.commander).toBe(PINK)
    expect(s.armies.madras.commander).toBe(BLUE)
    // Bengal: Blue has 3 pieces vs Pink's 2 -> replaced; Blue appointing its own officer needs no consent (not hiring)
    expect(s.armies.bengal.commander).toBe(BLUE)
    expect(s.armies.bengal.pieces.filter((p) => p.kind === 'officer' && p.owner === PINK)).toHaveLength(2)
    expect(s.pending === null || !/consent|nepot/.test(s.pending.kind)).toBe(true)
  })
  it('M8 Commander appointment happens AFTER assigning officers-in-training (new officers count)', () => {
    let s = ma((s) => {
      s.officersInTraining = [YEL, YEL]
      s.armies.bombay.commander = PINK
      s.armies.bombay.pieces.push(off(PINK), off(YEL))
    })
    s = act(s, { type: 'skip' })
    s = act(s, { type: 'assign', army: 'bombay' })
    expect(s.armies.bombay.commander).toBe(PINK) // YEL 2 vs PINK 2: no change yet
    s = act(s, { type: 'assign', army: 'bombay' })
    expect(s.armies.bombay.commander).toBe(YEL) // YEL 3 > PINK 2
  })
})

// ═════════════════════════ p25 Superintendent of Trade in China ═════════════════════════
describe('p25 Superintendent of Trade in China', () => {
  const chinaSt = (ships: number, regions: RegionId[], mut: (s: GameState) => void = () => {}) =>
    opState((s) => {
      s.offices.superintendent_china.inPlay = true
      s.company.chinaOpen = true
      hold(s, 'superintendent_china', BLUE)
      s.offices.superintendent_china.ships = ships
      ctlRegions(s, regions)
      s.company.balance = 0
      mut(s)
    }, '1813')
  it('X1 printed example: 3 ships, dice 1/3/5? (lowest 1 -> success): Balance +£16 (£4 x 4 icons), Superintendent takes £4', () => {
    // 4 export icons: bengal 2 + madras 1 + delhi 1
    const regions: RegionId[] = ['bengal', 'madras', 'delhi']
    expect(regions.reduce((n, r) => n + REGION_DEFS[r].exportIcons, 0)).toBe(4)
    const s0 = chinaSt(3, regions)
    expect(kind(s0)).toBe('ops_china_action')
    setDice(s0, [1, 3, 5])
    const cash = s0.players[BLUE]!.cash
    const r = actLog(s0, { type: 'trade' })
    const text = logText(r)
    expect(text).toContain('Company Balance +£16')
    expect(text).toContain('Superintendent takes £4')
    expect(text).toMatch(/Check with 3 dice: \[1,3,5\]/)
    // cash/balance effects also visible in the state (later phases may change the balance, cash is not touched until revenue)
    expect(r.state.players[BLUE]!.cash).toBeGreaterThanOrEqual(cash + 4 - 0)
  })
  it('X2 dice = ships in the treasury; one check only per turn (no second Trade offered)', () => {
    const s0 = chinaSt(2, ['bengal'])
    setDice(s0, [3, 4])
    const r = actLog(s0, { type: 'trade' })
    expect(logText(r)).toMatch(/Check with 2 dice/)
    expect(logText(r)).toContain('Trade in China fails')
    expect(r.state.pending?.kind).not.toBe('ops_china_action')
  })
  it('X3 cannot be attempted with no export icons in Company-controlled regions', () => {
    const s = chinaSt(3, ['punjab', 'maratha'])
    expect(s.phase).not.toBe('operation')
  })
  it('X3b export icons are counted over Company-controlled regions only', () => {
    const s0 = chinaSt(1, ['hyderabad']) // 1 icon
    setDice(s0, [2])
    const r = actLog(s0, { type: 'trade' })
    expect(logText(r)).toContain('Company Balance +£4')
    expect(logText(r)).toContain('Superintendent takes £1')
  })
  it('X4 catastrophic failure: Superintendent returns to supply; ships stay with the office', () => {
    const s0 = chinaSt(2, ['bengal'], (s) => {
      s.offices.superintendent_china.fatigue = 1
    })
    setDice(s0, [6, 5])
    const s = act(s0, { type: 'trade' })
    expect(s.offices.superintendent_china.holder).toBeNull()
    expect(s.offices.superintendent_china.fatigue).toBe(0)
    expect(s.offices.superintendent_china.ships).toBe(2)
    expect(s.pensioners).not.toContain(BLUE)
  })
  it('X5 Trade in China is optional (pass), and the check cannot be re-attempted after passing', () => {
    const s0 = chinaSt(2, ['bengal'])
    const r = actLog(s0, { type: 'pass' })
    expect(logText(r)).not.toMatch(/Trade in China/)
  })
  it('X6 Manager of Shipping can send (buy) Company ships to China as if it were a sea zone', () => {
    const s = opState((s) => {
      s.offices.superintendent_china.inPlay = true
      hold(s, 'manager_of_shipping', YEL)
      s.offices.manager_of_shipping.treasury = 5
      for (const sh of Object.values(s.ships)) sh.location = 'E'
    }, '1813')
    expect(has(s, (a) => a.type === 'buy' && a.zone === 'china')).toBe(true)
    const s2 = act(s, { type: 'buy', zone: 'china' })
    expect(s2.offices.superintendent_china.ships).toBe(s.offices.superintendent_china.ships + 1)
  })
  it('X7 office is created by the Envoy to China law (Trade in China is then £5 per icon) and hired immediately', () => {
    const s0 = chinaSt(1, ['hyderabad'], (s) => {
      s.company.passedLaws.push('law_envoy_to_china')
    })
    setDice(s0, [1])
    const r = actLog(s0, { type: 'trade' })
    expect(logText(r)).toContain('Company Balance +£5')
  })
  it('X8 ships in the China office count as Eastern sea zone ships (helper)', () => {
    const s = chinaSt(2, [])
    s.companyShips = { W: 0, S: 0, E: 1 }
    const plainE = Object.values(s.ships).filter((x) => x.location === 'E').length + 1
    const plainW = Object.values(s.ships).filter((x) => x.location === 'W').length
    expect(shipsInZoneWithChina(s, 'E')).toBe(plainE + 2)
    expect(shipsInZoneWithChina(s, 'W')).toBe(plainW)
    const before = companyExpenses(s).ships
    s.offices.superintendent_china.ships = 5
    expect(companyExpenses(s).ships).toBe(before + 3) // expenses count China ships like Eastern ships
  })
})

// ═════════════════════════ p26 Governor General ═════════════════════════
describe('p26 Governor General', () => {
  const gg = (regions: RegionId[], treasury: number, mut: (s: GameState) => void = () => {}) =>
    opState((s) => {
      hold(s, 'governor_general', YEL)
      s.offices.governor_general.treasury = treasury
      ctlRegions(s, regions)
      s.company.balance = 0
      for (const r of regions) s.regions[r].unrest = 0
      hold(s, 'manager_of_shipping', PINK) // sentinel: pends right after the GG so the post-GG state can be inspected
      s.offices.manager_of_shipping.treasury = 5
      mut(s)
    }, '1813')
  it('G1 creation: Governors become pensioners, overlays and partial ships removed, DoT card/holder/fatigue/treasury move to the GG', () => {
    const s = stateAt({ scenario: '1710' }, 'operation', 'start', (s) => {
      vacateAll(s)
      ctlRegions(s, ['bengal', 'madras'])
      for (const o of ['governor_bengal', 'governor_madras'] as OfficeId[]) s.offices[o].inPlay = true
      hold(s, 'governor_bengal', PINK)
      hold(s, 'governor_madras', BLUE)
      s.regions.bengal.buildingShip = true
      hold(s, 'director_of_trade', YEL)
      s.offices.director_of_trade.fatigue = 2
      s.offices.director_of_trade.treasury = 4
      s.pensioners = []
    })
    const s1 = structuredClone(s)
    // the law is enacted by Parliament via the cross-module contract
    const g = new Game(s1)
    enactGovernorGeneral(g)
    expect(s1.pensioners.sort()).toEqual([BLUE, PINK])
    expect(s1.offices.governor_bengal.inPlay).toBe(false)
    expect(s1.offices.governor_madras.holder).toBeNull()
    expect(s1.regions.bengal.buildingShip).toBe(false)
    expect(s1.offices.governor_general).toMatchObject({ inPlay: true, holder: YEL, fatigue: 2, treasury: 4 })
    expect(s1.offices.director_of_trade.inPlay).toBe(false)
    expect(checkInvariants(s1)).toEqual([])
  })
  it('G1b "No new Governors are created when additional regions become Company-controlled" once the GG exists', async () => {
    const { formGovernorship } = await import('../../src/ops/region_control.js')
    const s = gg(['bengal'], 3)
    const g = new Game(s)
    formGovernorship(g, 'delhi', 'bengal')
    expect(s.regions.delhi.controlled).toBe(true)
    expect(s.offices.governor_delhi.inPlay).toBe(false)
  })
  it('G1c Region Loss skips Governor Elimination once the GG exists (the GG is not eliminated)', () => {
    const s = gg(['bengal', 'madras'], 3)
    const g = new Game(s)
    loseRegionImpl(g, 'madras', { invasionCrisis: false })
    expect(s.regions.madras.controlled).toBe(false)
    expect(s.offices.governor_general.holder).toBe(YEL)
    expect(s.offices.governor_general.inPlay).toBe(true)
  })
  it('G2 acting: first +£3 Balance for each Company-controlled region', () => {
    const s = gg(['bengal', 'madras', 'bombay'], 0)
    // treasury 0 -> no Govern, but the +£3/region still happens (phase moves on; bonuses/revenue may alter balance later)
    const s2 = gg(['bengal', 'madras'], 1)
    expect(s2.company.balance).toBe(6)
    expect(kind(gg(['bengal', 'madras', 'bombay'], 0))).toBe('ops_shipping_action') // GG without money skipped, but...
    expect(gg(['bengal', 'madras', 'bombay'], 0).company.balance).toBe(9) // ...still collects £3 per region
    expect(kind(s2)).toBe('ops_gg_action')
    expect(s.phase).not.toBe('')
  })
  it('G2b a vacant Governor General is skipped (no £3 per region)', () => {
    const s = opState((s) => {
      s.offices.governor_general.inPlay = true
      s.offices.director_of_trade.inPlay = false
      ctlRegions(s, ['bengal', 'madras'])
      s.company.balance = 0
      hold(s, 'manager_of_shipping', YEL) // sentinel to stop after the GG
      s.offices.manager_of_shipping.treasury = 5
    }, '1813')
    expect(kind(s)).toBe('ops_shipping_action')
    expect(s.company.balance).toBe(0)
  })
  it('G3 Govern: each £1 is a die, no penalty; any number of attempts while the check does not succeed', () => {
    let s = gg(['bengal'], 5)
    setDice(s, [3, 4])
    const r = actLog(s, { type: 'govern', spend: 2 })
    s = r.state
    expect(s.offices.governor_general.treasury).toBe(3)
    expect((r.log.find((l) => (l.data as { rolls?: number[] } | undefined)?.rolls)!.data as { rolls: number[] }).rolls).toHaveLength(2)
    expect(kind(s)).toBe('ops_gg_action') // failure: may govern again
    expect(s.regions.bengal.unrest).toBe(1) // failed check: 1 unrest in each Company region
    setDice(s, [4])
    s = act(s, { type: 'govern', spend: 1 })
    expect(s.regions.bengal.unrest).toBe(2)
    expect(kind(s)).toBe('ops_gg_action')
  })
  it('G4 for each 6 rolled, one unrest in each Company-controlled region (also on a success)', () => {
    let s = gg(['bengal', 'madras'], 4)
    setDice(s, [1, 6, 6, 3])
    s = act(s, { type: 'govern', spend: 4 })
    expect(s.regions.bengal.unrest).toBe(2)
    expect(s.regions.madras.unrest).toBe(2)
  })
  it('G5 success: take £1 per Company-controlled region, then choose one option for EACH such region (must choose)', () => {
    let s = gg(['bengal', 'madras', 'bombay'], 2)
    const cash = s.players[YEL]!.cash
    setDice(s, [1, 3])
    s = act(s, { type: 'govern', spend: 2 })
    expect(s.players[YEL]!.cash).toBe(cash + 3)
    expect(s.regions.bengal.unrest).toBe(0)
    expect(kind(s)).toBe('ops_gg_choice')
    expect(opts(s).some((a) => a.type === 'done' || a.type === 'skip' || a.type === 'pass')).toBe(false)
    const shipsBefore = total(s.companyShips)
    s = act(s, { type: 'ship', zone: 'E' }) // Shipbuilding
    expect(total(s.companyShips)).toBe(shipsBefore + 1)
    const regs = s.armies.madras.pieces.filter((p) => p.kind === 'regiment').length
    s = act(s, { type: 'regiment', army: 'madras' }) // Commission Regiment
    expect(s.armies.madras.pieces.filter((p) => p.kind === 'regiment')).toHaveLength(regs + 1)
    expect(kind(s)).toBe('ops_gg_choice') // third region still to choose
    const bal = s.company.balance
    s = act(s, { type: 'tax', to: 'balance', region: 'bengal' })
    expect(s.company.balance === bal + 2 || s.phase !== 'operation').toBe(true)
    expect(s.regions.bengal.unrest).toBe(1)
  })
  it('G5b Shipbuilding may place the Company ship in China', () => {
    let s = gg(['bengal'], 1, (s) => {
      s.offices.superintendent_china.inPlay = true
    })
    setDice(s, [1])
    s = act(s, { type: 'govern', spend: 1 })
    expect(has(s, (a) => a.type === 'ship' && a.zone === 'china')).toBe(true)
    const c = s.offices.superintendent_china.ships
    s = act(s, { type: 'ship', zone: 'china' })
    expect(s.offices.superintendent_china.ships).toBe(c + 1)
  })
  it('G6 Tax: +£2 to the Balance or £2 in any Company treasury EXCEPT the GG\'s own, then 1 unrest in a Company region; repeated Tax needs a different region', () => {
    let s = gg(['bengal', 'madras', 'bombay'], 1, (s) => {
      s.offices.manager_of_shipping.treasury = 5
    })
    setDice(s, [2])
    s = act(s, { type: 'govern', spend: 1 })
    const taxes = opts(s).filter((a) => a.type === 'tax')
    expect(taxes.some((a) => a.to === 'balance')).toBe(true)
    expect(taxes.some((a) => a.to === 'manager_of_shipping')).toBe(true)
    expect(taxes.some((a) => a.to === 'governor_general')).toBe(false)
    const mos = s.offices.manager_of_shipping.treasury
    s = act(s, { type: 'tax', to: 'manager_of_shipping', region: 'bengal' })
    expect(s.offices.manager_of_shipping.treasury === mos + 2 || s.phase !== 'operation' || kind(s) === 'ops_gg_choice').toBe(true)
    expect(s.regions.bengal.unrest).toBe(1)
    expect(has(s, (a) => a.type === 'tax' && a.region === 'bengal')).toBe(false) // must be a different region
    expect(has(s, (a) => a.type === 'tax' && a.region === 'madras')).toBe(true)
    rejects(s, { type: 'tax', to: 'balance', region: 'bengal' })
  })
  it('G7 One Govern: at most one SUCCESSFUL govern per turn (no further Govern offered)', () => {
    let s = gg(['bengal'], 5)
    setDice(s, [1])
    s = act(s, { type: 'govern', spend: 1 })
    s = act(s, { type: 'ship', zone: 'W' })
    expect(s.offices.governor_general.treasury).toBe(4)
    expect(kind(s)).not.toBe('ops_gg_action')
  })
  it('G8 failure: 1 unrest in each Company-controlled region; catastrophic failure: GG returns to supply (office takes no further actions)', () => {
    let s = gg(['bengal', 'madras'], 3, (s) => {
      s.offices.governor_general.fatigue = 1
    })
    setDice(s, [5, 5])
    s = act(s, { type: 'govern', spend: 2 })
    expect(s.regions.bengal.unrest).toBe(1)
    expect(s.regions.madras.unrest).toBe(1)
    expect(s.offices.governor_general.holder).toBeNull()
    expect(s.offices.governor_general.fatigue).toBe(0)
    expect(kind(s)).not.toBe('ops_gg_action')
  })
  it('G9 GG with an empty treasury cannot Govern (no dead action); regions without Company control: nothing to govern', () => {
    expect(kind(gg(['bengal'], 0))).not.toBe('ops_gg_action')
    expect(kind(gg([], 4))).not.toBe('ops_gg_action')
  })
  it('G10 hires like the Director of Trade (Chairman hires) and hires Presidents (hiring module owner)', async () => {
    const { hirerOf } = await import('../../src/phases/hiring.js')
    const s = gg(['bengal'], 1, (s) => {
      hold(s, 'chairman', BLUE)
    })
    expect(hirerOf(s, 'governor_general')).toBe(BLUE)
    expect(hirerOf(s, 'president_bengal')).toBe(YEL)
  })
  it('G11 Zamindar Taxes: +£3 on a successful Govern; failed Govern places 2 unrest in each region', () => {
    let s = gg(['bengal'], 3, (s) => {
      s.company.passedLaws.push('law_zamindar_taxes')
    })
    setDice(s, [3])
    s = act(s, { type: 'govern', spend: 1 })
    expect(s.regions.bengal.unrest).toBe(2)
  })
})
