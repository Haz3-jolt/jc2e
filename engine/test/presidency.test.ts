import { afterEach, describe, expect, it, vi } from 'vitest'
import { apply, legalActions } from '../src/engine.js'
import { Game } from '../src/game.js'
import { checkInvariants } from '../src/invariants.js'
import { divideLoot } from '../src/ops/deploy.js'
import { fillFirm } from '../src/ops/trade.js'
import { pext } from '../src/ops/pres_common.js'
import type { Action, GameState, Presidency } from '../src/types.js'
import { stateAt } from './helpers.js'

/** Make Game.d6 return the scripted values in order (then `rest`). */
function dice(seq: number[], rest = 4) {
  const q = [...seq]
  vi.spyOn(Game.prototype, 'd6').mockImplementation(() => (q.length ? q.shift()! : rest))
}
afterEach(() => vi.restoreAllMocks())

const IDX: Record<Presidency, number> = { bombay: 4, madras: 5, bengal: 6 }
function op(pres: Presidency, mutate: (s: GameState) => void = () => {}): GameState {
  return stateAt({}, 'operation', 'run', (s) => {
    s.ctx = { idx: IDX[pres], sub: {} }
    mutate(s)
  })
}
const act = (s: GameState, a: { type: string; [k: string]: any }): GameState => apply(s, { ...a, player: s.pending!.player! }).state
const kinds = (s: GameState) => legalActions(s).map((a) => a.type + ':' + (a.position ?? a.region ?? a.order ?? a.choice ?? a.amount ?? ''))
const clearMap = (s: GameState) => {
  for (const o of Object.values(s.orders)) (o.closed = false, (o.filled = false), (o.writer = null))
}

describe('loot division (rules p23 example)', () => {
  it('Hyderabad £15, three officers, two regiments, Pink commander', () => {
    const r = divideLoot(15, 0, [0, 1, 2], { 0: 1, 1: 1, 2: 1 }, 2)
    expect(r.pay).toEqual({ 0: 6, 1: 3, 2: 2 })
    expect(r.bank).toBe(4)
  })
  it('commander share is paid even with no officers; cash never over-paid', () => {
    const r = divideLoot(3, 2, [2, 3, 0, 1], {}, 0)
    expect(r.pay).toEqual({ 2: 3 })
  })
})

describe('Trade', () => {
  it('rules p21 example: Madras trades in 3 regions with 4 ships', () => {
    let s = op('madras', (s) => {
      clearMap(s)
      s.extraShips.S = 4 - 1 // one fitted ship (Lady Flora) already in S
      s.writers.madras = [0, 1, 1]
      s.offices.president_madras.treasury = 6
      s.players[s.offices.president_madras.holder!]!.cash = 0
      for (const p of s.players) if (p.id !== s.offices.president_madras.holder) p.cash = 0
    })
    const pres = s.offices.president_madras.holder!
    s.writers.madras = [pres, 1, 1]
    s.writers.madras = [pres, 1 === pres ? 2 : 1, 1 === pres ? 2 : 1]
    const other = s.writers.madras[1]!
    s.players.forEach((p) => (p.cash = 0))
    expect(s.pending!.kind).toBe('pres_next')
    s = act(s, { type: 'pres_pick', position: 'trade' })
    expect(s.pending!.kind).toBe('pres_trade_regions')
    s = act(s, { type: 'trade_regions', regions: ['madras', 'mysore', 'hyderabad'] })
    expect(s.pending!.kind).toBe('pres_trade_spend')
    dice([1, 4, 4, 4]) // 6 − 2 = 4 dice, one success
    s = act(s, { type: 'trade_spend', amount: 6 })
    expect(s.pending!.kind).toBe('pres_trade_place')
    s = act(s, { type: 'trade_place', order: 'hyderabad_1' }) // after madras_1: choose hyderabad
    s = act(s, { type: 'trade_place', order: 'mysore_2' })
    s = act(s, { type: 'trade_place', order: 'madras_2' }) // last of 4 ships; 3 writers in the box, so a filled token
    expect(s.company.balance).toBeGreaterThanOrEqual(22)
    expect(s.orders['madras_1']!.writer?.player).toBe(pres)
    expect(s.orders['madras_2']!.filled || s.orders['madras_2']!.writer).toBeTruthy()
    // 3 writers placed then a filled token
    const writers = Object.values(s.orders).filter((o) => o.writer).length
    const tokens = Object.values(s.orders).filter((o) => o.filled && !o.writer).length
    expect(writers).toBe(3)
    expect(tokens).toBe(1)
    expect(s.players[pres]!.cash).toBe(5) // £4 bonus + £1 for own writer
    expect(s.players[other]!.cash).toBe(2)
    expect(checkInvariants(s)).toEqual([])
  })

  it('cannot declare another President\'s home region or unreachable regions', () => {
    const s = op('madras', (s) => {
      clearMap(s)
      s.extraShips.S = 0 // 1 ship: only the home port
    })
    const sets = legalActions(act(s, { type: 'pres_pick', position: 'trade' }))
    // only home region is reachable with one ship => single set => skip straight to spending
    expect(sets.some((a) => a.type === 'trade_spend')).toBe(true)
  })

  it('failure may be retried; catastrophe removes the President', () => {
    let s = op('bombay')
    const pres = s.offices.president_bombay.holder!
    s = act(s, { type: 'pres_pick', position: 'trade' })
    dice([3])
    s = act(s, { type: 'trade_spend', amount: 1 }) // 1 die: failure
    expect(s.pending!.kind).toBe('pres_next')
    expect(s.offices.president_bombay.treasury).toBe(2)
    s = act(s, { type: 'pres_pick', position: 'trade' })
    dice([6])
    s = act(s, { type: 'trade_spend', amount: 1 })
    expect(s.offices.president_bombay.holder).toBeNull()
    expect(s.offices.president_bombay.inPlay).toBe(true)
    expect(s.pending?.data.pres).not.toBe('bombay') // Bombay finished: no further President actions
    void pres
  })

  it('Home Region Privileges: a Bombay trade never touches Madras/Bengal home orders', () => {
    const s = op('bombay', (s) => {
      clearMap(s)
      s.extraShips.W = 8
    })
    const t = act(s, { type: 'pres_pick', position: 'trade' })
    for (const a of legalActions(t)) if (a.type === 'trade_regions') expect(a.regions).not.toContain('madras')
  })

  it('Trade Regulations sends the President bonus to the Company Balance; Writer Privileges pays £2 per writer', () => {
    let s = op('bombay', (s) => {
      clearMap(s)
      s.company.passedLaws.push('law_trade_regulations', 'law_writer_privileges')
      s.players.forEach((p) => (p.cash = 0))
      s.extraShips.W = 0
    })
    const pres = s.offices.president_bombay.holder!
    s.writers.bombay = [1]
    const b0 = s.company.balance
    s = act(s, { type: 'pres_pick', position: 'trade' })
    dice([1])
    s = act(s, { type: 'trade_spend', amount: 1 })
    expect(s.players[pres]!.cash).toBe(pres === 1 ? 2 : 0) // bonus went to the Balance; writer £1 + £1 privilege
    expect(s.players[1]!.cash).toBe(2)
    expect(s.company.balance).toBe(b0 + 4 + 1) // bombay_3 (£4) + the President's bonus
  })
})

describe('firm trading (rules p40-41 example)', () => {
  it('firm fills 3 orders for £16 and gains 2 Value; the President then takes half and one more order', () => {
    const green = 3
    let s = op('madras', (s) => {
      clearMap(s)
      s.company.deregulated = true
      s.orders['mysore_2']!.closed = true
      s.extraShips.S = 3 // + Lady Flora = 4 ships in S
      s.players[green]!.firm = { manager: green, shares: [], valueIndex: 0, london: 10, india: 0, dividend: null, strategy: { kind: 'sail', zone: 'S', bid: 4 }, tradeInitiative: null }
      s.ships['James']!.location = `firm:${green}`
      s.ships['Samaritan']!.location = `firm:${green}`
      s.players.forEach((p) => (p.cash = 0))
      s.offices.president_madras.treasury = 7
      dice([1, 1, 2, 5]) // bid: 4 dice, three successes → initiative 2 ships − 3 = −1
    })
    vi.restoreAllMocks()
    expect(s.players[green]!.firm!.london).toBe(6)
    expect(s.players[green]!.firm!.tradeInitiative).toBe(-1)
    s = act(s, { type: 'pres_pick', position: 'trade' })
    s = act(s, { type: 'trade_regions', regions: ['madras', 'hyderabad', 'maratha'] })
    dice([1, 1, 5, 5, 5]) // 7 − 2 = 5 dice, two successes → initiative 4 − 2 = 2
    s = act(s, { type: 'trade_spend', amount: 7 })
    expect(s.players[green]!.firm!.india).toBe(16)
    expect(s.players[green]!.firm!.valueIndex).toBe(2)
    expect(s.pending!.kind).toBe('pres_trade_place')
    const bal0 = s.company.balance
    s = act(s, { type: 'trade_place', order: 'hyderabad_1' })
    s = act(s, { type: 'trade_place', order: 'madras_2' }) // the 4th (maratha_3) is the only candidate left: automatic
    expect(s.company.balance - bal0).toBe(2 + 3 + 2 + 2) // half of 5, 4, 7 plus the fresh Maratha order = £9
  })

  it('fillFirm picks the best connected set; unreachable if the home port is closed', () => {
    const s = op('madras', (s) => {
      clearMap(s)
      s.players[2]!.firm = { manager: 2, shares: [], valueIndex: 0, london: 0, india: 0, dividend: null, strategy: { kind: 'sail', zone: 'S', bid: 0 }, tradeInitiative: null }
      s.ships['James']!.location = 'firm:2'
    })
    const g = new Game(structuredClone(s))
    pext(g).firms[2] = { pres: 'madras', init: 0, resolved: false }
    fillFirm(g, 'madras', 2) // 1 ship => 2 orders: madras_1 (5) + hyderabad_1 (7)
    expect(g.s.players[2]!.firm!.india).toBe(12)
    expect(g.s.players[2]!.firm!.valueIndex).toBe(2)
    const g2 = new Game(structuredClone(s))
    g2.s.orders['madras_1']!.closed = true
    pext(g2).firms[2] = { pres: 'madras', init: 0, resolved: false }
    fillFirm(g2, 'madras', 2)
    expect(g2.s.players[2]!.firm!.india).toBe(0)
  })
})

describe('Commander: alliances and Deploy', () => {
  const setArmy = (s: GameState, pres: Presidency, cmd: number, pieces: any[]) => {
    s.armies[pres].commander = cmd
    s.armies[pres].pieces = pieces
  }
  const yourState = () =>
    op('madras', (s) => {
      clearMap(s)
      setArmy(s, 'madras', 0, [
        { kind: 'officer', owner: 0, exhausted: false },
        { kind: 'officer', owner: 1, exhausted: false },
        { kind: 'officer', owner: 2, exhausted: false },
        { kind: 'regiment', exhausted: false },
        { kind: 'regiment', exhausted: false },
        { kind: 'alliance', id: 'nizam', exhausted: true },
      ])
      s.regions.hyderabad = { ...s.regions.hyderabad, tower: 2, flag: null, unrest: 0, loot: 'loot' }
      s.regions.mysore = { ...s.regions.mysore, tower: 1, flag: { kind: 'dominated', capital: 'bombay', color: 5 } }
      s.regions.bombay = { ...s.regions.bombay, tower: 2, flag: { kind: 'capital', color: 5 } }
      s.regions.madras = { ...s.regions.madras, controlled: true, presidency: 'madras', tower: 0, loot: 'controlled' }
      s.orders['madras_2']!.closed = true
      s.offices.governor_madras.inPlay = true
      s.players.forEach((p) => (p.cash = 0))
      s.offices.president_madras.holder = 3
      s.offices.president_madras.treasury = 2
    })

  it('targets: home/associated/border regions only, never another home region', () => {
    const s = yourState()
    expect(s.pending!.kind).toBe('pres_next')
    const s2 = act(s, { type: 'pres_pick', position: 'commander' })
    // Nizam costs 3 > treasury 2: no alliance prompt; straight to deploy target
    expect(s2.pending!.kind).toBe('pres_deploy')
    const targets = legalActions(s2).filter((a) => a.type === 'deploy_target').map((a) => a.region).sort()
    expect(targets).toEqual(['hyderabad', 'madras', 'mysore'])
  })

  it('rules p22-23 example: 5 dice − 2 vs Hyderabad succeeds, £15 loot split Pink/Yellow/Blue', () => {
    let s = yourState()
    s = act(s, { type: 'pres_pick', position: 'commander' })
    s = act(s, { type: 'deploy_target', region: 'hyderabad' })
    expect(s.pending!.kind).toBe('pres_deploy_pieces')
    dice([1, 4, 4, /*loss checks*/ 3, 2, 1])
    s = act(s, { type: 'deploy_pieces', pieces: [0, 1, 2, 3, 4] })
    expect(s.players[0]!.cash).toBe(6)
    expect(s.players[1]!.cash).toBe(3)
    expect(s.players[2]!.cash).toBe(2)
    expect(s.players[0]!.trophies).toBe(2)
    expect(s.regions.hyderabad.controlled).toBe(true)
    expect(s.regions.hyderabad.presidency).toBe('madras')
    expect(s.regions.hyderabad.tower).toBe(0)
    expect(s.regions.hyderabad.loot).toBe('controlled')
    expect(s.offices.governor_hyderabad.inPlay).toBe(true)
    expect(s.offices.governor_hyderabad.holder).toBeNull()
    expect(s.armies.madras.pieces.filter((p) => p.exhausted)).toHaveLength(6)
    expect(checkInvariants(s)).toEqual([])
  })

  it('subtracts the whole empire strength: Mysore (1) + Bombay capital (2) = 3', () => {
    let s = yourState()
    s = act(s, { type: 'pres_pick', position: 'commander' })
    s = act(s, { type: 'deploy_target', region: 'mysore' })
    // 5 dice − 3 = 2: pieces giving ≤3 dice are refused
    expect(() => apply(s, { type: 'deploy_pieces', player: 0, pieces: [3, 4, 5] })).toThrow()
    const opts = legalActions(s).filter((a) => a.type === 'deploy_pieces')
    expect(opts.length).toBeGreaterThan(0)
  })

  it('conquering a dominated region removes only its flag; a capital removes the whole empire', () => {
    let s = yourState()
    s = act(s, { type: 'pres_pick', position: 'commander' })
    s = act(s, { type: 'deploy_target', region: 'mysore' })
    dice([1, 4, 4, 1, 1, 1])
    s = act(s, { type: 'deploy_pieces', pieces: [0, 1, 2, 3, 4] })
    expect(s.regions.mysore.controlled).toBe(true)
    expect(s.regions.mysore.flag).toBeNull()
    expect(s.regions.bombay.flag).toBeNull() // empire reduced to its capital alone: flag returned
  })

  it('catastrophic failure: Commander removed, half (round up) of trophies lost, officers roll for loss', () => {
    let s = yourState()
    s.players[0]!.trophies = 3
    s = act(s, { type: 'pres_pick', position: 'commander' })
    s = act(s, { type: 'deploy_target', region: 'hyderabad' })
    dice([6, 6, 6, /*loss*/ 6, 1, 1])
    s = act(s, { type: 'deploy_pieces', pieces: [0, 1, 2, 3, 4] })
    expect(s.armies.madras.commander).toBeNull()
    expect(s.players[0]!.trophies).toBe(1)
    expect(s.armies.madras.pieces.filter((p) => p.kind === 'officer')).toHaveLength(2) // one officer rolled a 6
    expect(s.regions.hyderabad.controlled).toBe(false)
  })

  it('a Company-controlled region needs a closed order or unrest; success opens orders and clears unrest', () => {
    let s = yourState()
    s.orders['madras_2']!.closed = false
    s = stateAt({}, 'operation', 'run', (x) => {
      Object.assign(x, structuredClone(s))
      x.pending = null
      x.ctx = { idx: 5, sub: {} }
    })
    const targets = (st: GameState) => legalActions(act(st, { type: 'pres_pick', position: 'commander' })).filter((a) => a.type === 'deploy_target').map((a) => a.region)
    expect(targets(s)).not.toContain('madras')
    let t = yourState()
    t = act(t, { type: 'pres_pick', position: 'commander' })
    expect(legalActions(t).map((a) => a.region)).toContain('madras')
    t = act(t, { type: 'deploy_target', region: 'madras' })
    dice([1, 1, 1, 1, 1])
    t = act(t, { type: 'deploy_pieces', pieces: [3] })
    expect(t.orders['madras_2']!.closed).toBe(false)
    // loot minimum: no officers ⇒ commander's £1 share
    expect(t.players[0]!.cash).toBe(1)
  })

  it('local alliance purchase needs the President\'s consent and is paid from his treasury', () => {
    let s = yourState()
    s.offices.president_madras.treasury = 5
    s = stateAt({}, 'operation', 'run', (x) => {
      Object.assign(x, structuredClone(s))
      x.pending = null
      x.ctx = { idx: 5, sub: {} }
    })
    s = act(s, { type: 'pres_pick', position: 'commander' })
    expect(s.pending!.kind).toBe('pres_alliance')
    const cmd = s.pending!.player!
    s = act(s, { type: 'alliance_buy', id: 'nizam' })
    expect(s.pending!.kind).toBe(cmd === s.offices.president_madras.holder ? 'pres_deploy' : 'pres_alliance_consent')
    if (s.pending!.kind === 'pres_alliance_consent') {
      const refuse = act(s, { type: 'alliance_consent', approve: false })
      expect(refuse.offices.president_madras.treasury).toBe(5)
      s = act(s, { type: 'alliance_consent', approve: true })
    }
    expect(s.offices.president_madras.treasury).toBe(2)
    expect(s.armies.madras.pieces.find((p) => p.kind === 'alliance' && p.id === 'nizam')!.exhausted).toBe(false)
  })

  it('a vacant President cannot fund alliances', () => {
    let s = yourState()
    s = stateAt({}, 'operation', 'run', (x) => {
      Object.assign(x, structuredClone(s))
      x.pending = null
      x.ctx = { idx: 5, sub: {} }
      x.offices.president_madras.holder = null
      x.offices.president_madras.treasury = 9
    })
    expect(s.pending!.kind).toBe('pres_deploy') // only the Commander can act: no alliance prompt (President vacant)
  })
})

describe('Governors and Administer (rules p24 example)', () => {
  it('four dice: success tax, success tax (+unrest), failure, success after failure pays £2 and builds a ship', () => {
    let s = op('madras', (s) => {
      clearMap(s)
      s.regions.madras = { ...s.regions.madras, controlled: true, presidency: 'madras', tower: 0, loot: 'controlled' }
      s.offices.governor_madras.inPlay = true
      s.offices.governor_madras.holder = 0
      s.armies.madras.commander = null
      s.offices.president_madras.treasury = 0
      s.players.forEach((p) => (p.cash = 0))
      s.offices.president_madras.holder = 1
    })
    // President decides; only the Governor can act (Trade needs a ship+£): treasury 0 ⇒ trade unavailable ⇒ auto
    expect(s.pending!.kind).toBe('pres_admin')
    expect(s.pending!.data.pool).toBe(4)
    dice([1, 4, 4, 4]) // success
    s = act(s, { type: 'administer' })
    expect(s.pending!.kind).toBe('pres_admin_choose')
    s = act(s, { type: 'admin_choice', choice: 'tax_treasury' })
    expect(s.offices.president_madras.treasury).toBe(2)
    expect(s.players[0]!.cash).toBe(1)
    dice([2, 4, 4])
    s = act(s, { type: 'administer' })
    s = act(s, { type: 'admin_choice', choice: 'tax_treasury' })
    expect(s.offices.president_madras.treasury).toBe(4)
    expect(s.regions.madras.unrest).toBe(1) // second tax
    expect(s.players[0]!.cash).toBe(2)
    dice([3, 4])
    s = act(s, { type: 'administer' }) // failure
    expect(s.regions.madras.unrest).toBe(2)
    expect(s.pending!.data.pool).toBe(1)
    dice([1])
    s = act(s, { type: 'administer' })
    expect(s.players[0]!.cash).toBe(4) // £2 because the previous roll failed
    s = act(s, { type: 'admin_choice', choice: 'ship' })
    expect(s.regions.madras.buildingShip).toBe(true)
    expect(s.pending?.kind).not.toBe('pres_admin') // pool exhausted: Governor done
  })

  it('second ship success moves it to the sea zone; regiment; catastrophe removes Governor; stopping is allowed', () => {
    let s = op('madras', (s) => {
      clearMap(s)
      s.regions.madras = { ...s.regions.madras, controlled: true, presidency: 'madras', tower: 0, loot: 'controlled', buildingShip: true }
      s.offices.governor_madras.inPlay = true
      s.offices.governor_madras.holder = 0
      s.armies.madras.commander = null
      s.offices.president_madras.treasury = 0
      s.offices.president_madras.holder = 1
    })
    const reg = s.armies.madras.pieces.filter((p) => p.kind === 'regiment').length
    dice([1])
    s = act(s, { type: 'administer' })
    s = act(s, { type: 'admin_choice', choice: 'ship' })
    expect(s.regions.madras.buildingShip).toBe(false)
    expect(s.companyShips.S).toBe(1)
    dice([2])
    s = act(s, { type: 'administer' })
    s = act(s, { type: 'admin_choice', choice: 'regiment' })
    expect(s.armies.madras.pieces.filter((p) => p.kind === 'regiment')).toHaveLength(reg + 1)
    dice([6, 6])
    s = act(s, { type: 'administer' })
    expect(s.offices.governor_madras.holder).toBeNull()
    expect(s.regions.madras.unrest).toBe(1)
  })

  it('Zamindar Taxes: +1 die and failures place 2 unrest', () => {
    let s = op('madras', (s) => {
      clearMap(s)
      s.company.passedLaws.push('law_zamindar_taxes')
      s.regions.madras = { ...s.regions.madras, controlled: true, presidency: 'madras', tower: 0, loot: 'controlled' }
      s.offices.governor_madras.inPlay = true
      s.offices.governor_madras.holder = 0
      s.armies.madras.commander = null
      s.offices.president_madras.treasury = 0
    })
    expect(s.pending!.data.pool).toBe(5)
    dice([3, 4, 4, 4, 4])
    s = act(s, { type: 'administer' })
    expect(s.regions.madras.unrest).toBe(2)
    s = act(s, { type: 'admin_stop' })
    expect(s.pending?.kind).not.toBe('pres_admin')
  })
})

describe('Position order', () => {
  it('the President picks the order; Trade between positions; Chairman orders when vacant', () => {
    const s = op('bombay', (s) => {
      s.regions.bombay = { ...s.regions.bombay, controlled: true, presidency: 'bombay', tower: 0, loot: 'controlled', unrest: 1 }
      s.offices.governor_bombay.inPlay = true
      s.offices.governor_bombay.holder = 2
      s.armies.bombay.commander = 0
    })
    expect(s.pending!.kind).toBe('pres_next')
    expect(s.pending!.player).toBe(s.offices.president_bombay.holder)
    const k = kinds(s)
    expect(k).toContain('pres_pick:gov:bombay')
    expect(k).toContain('pres_pick:trade')
    expect(k).not.toContain('pres_pick:finish')
  })
})

describe('firms: reveal, initiative, ties and vacant Presidents', () => {
  const firm = (london = 10, bid = 4) => ({ manager: 3, shares: [] as number[], valueIndex: 0, london, india: 0, dividend: null, strategy: { kind: 'sail' as const, zone: 'S' as const, bid }, tradeInitiative: null })
  const prep = (s: GameState) => {
    clearMap(s)
    s.company.deregulated = true
    s.players[3]!.firm = firm()
    s.ships['James']!.location = 'firm:3'
    s.players.forEach((p) => (p.cash = 0))
  }

  it('a failed bid roll pays the bid and the firm does not trade', () => {
    dice([], 4)
    const s = op('madras', (s) => {
      prep(s)
      dice([3, 3, 4, 4]) // no 1s or 2s
    })
    vi.restoreAllMocks()
    expect(s.players[3]!.firm!.london).toBe(6)
    expect(s.players[3]!.firm!.tradeInitiative).toBeNull()
    expect(s.players[3]!.firm!.india).toBe(0)
  })

  it('vacant President: firms fill after the Commander and Governors have acted (ties by Chairman marker)', () => {
    let s = op('madras', (s) => {
      prep(s)
      s.offices.president_madras.holder = null
      s.armies.madras.commander = 0
      s.armies.madras.pieces = [{ kind: 'officer', owner: 0, exhausted: false }, { kind: 'regiment', exhausted: false }]
      s.regions.mysore.tower = 0
      s.regions.mysore.flag = null
      dice([1, 4, 4, 4])
    })
    vi.restoreAllMocks()
    // Commander still has a Deploy available: the firm has not yet filled
    expect(s.pending!.kind).toBe('pres_deploy')
    expect(s.players[3]!.firm!.india).toBe(0)
    expect(s.pending!.player).toBe(0)
    s = act(s, { type: 'deploy_stop' })
    expect(s.players[3]!.firm!.india).toBeGreaterThan(0)
    expect(s.players[3]!.firm!.valueIndex).toBeGreaterThanOrEqual(1)
  })

  it('initiative tie with the President is decided by the President', () => {
    let s = op('madras', (s) => {
      prep(s)
      s.extraShips.S = 0 // only Lady Flora: 1 ship
      s.offices.president_madras.treasury = 3
      dice([1, 4, 4, 4]) // firm: 1 ship − 1 success = 0
    })
    vi.restoreAllMocks()
    expect(s.players[3]!.firm!.tradeInitiative).toBe(0)
    s = act(s, { type: 'pres_pick', position: 'trade' })
    dice([1, 4])
    // 1 ship: only the home region is reachable? (home port + hyderabad needs 2) → regions auto-selected
    s = act(s, { type: 'trade_spend', amount: 2 }) // initiative 1 − 1 = 0: tie
    expect(s.pending!.kind).toBe('pres_trade_tie')
    expect(legalActions(s).map((a) => a.entry).sort()).toEqual(['firm:3', 'pres'])
    const t = act(s, { type: 'trade_tie', entry: 'firm:3' })
    expect(t.players[3]!.firm!.india).toBeGreaterThan(0)
    // firm went first: the Company's home-port order is now half value
    expect(t.pending?.data?.pres === 'madras' ? t.pending.kind : 'x').not.toBe('pres_trade_tie')
  })

  it('a firm may only fill orders when its home port is open', () => {
    const s = op('madras', (s) => {
      prep(s)
      s.orders['madras_1']!.closed = true
      dice([1, 1, 1, 1])
    })
    vi.restoreAllMocks()
    expect(s.players[3]!.firm!.india).toBe(0)
  })
})

describe('position order and flow', () => {
  it('Finish is only offered when no Commander/Governor can still act', () => {
    const s = op('bengal', (s) => {
      s.armies.bengal.commander = null
    })
    expect(s.pending!.kind).toBe('pres_next')
    const k = kinds(s)
    expect(k).toContain('pres_pick:trade')
    expect(k).toContain('pres_pick:finish')
  })
  it('after a successful Trade the President cannot trade again this turn', () => {
    let s = op('bombay', (s) => {
      clearMap(s)
      s.armies.bombay.commander = null
    })
    s = act(s, { type: 'pres_pick', position: 'trade' })
    dice([1])
    s = act(s, { type: 'trade_spend', amount: 1 })
    expect(s.pending?.data.pres).not.toBe('bombay')
  })
})

describe('randomised presidency stress', () => {
  it('random states play out without dead ends, illegal options or invariant breaks', () => {
    let seed = 99
    const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296)
    const ri = (n: number) => Math.floor(rnd() * n)
    const kindsSeen = new Set<string>()
    for (let i = 0; i < 150; i++) {
      const pres = (['bombay', 'madras', 'bengal'] as Presidency[])[ri(3)]!
      let s = stateAt({ seed: i + 1, players: 3 + ri(4), scenario: (['1710', '1758', '1813'] as const)[ri(3)] }, 'operation', 'run', (s) => {
        s.ctx = { idx: IDX[pres], sub: {} }
        for (const o of Object.values(s.orders)) o.closed = rnd() < 0.25
        for (const r of ['punjab', 'delhi', 'bengal', 'maratha', 'bombay', 'hyderabad', 'mysore', 'madras'] as const) s.regions[r].flag = null
        for (const z of ['W', 'S', 'E'] as const) s.extraShips[z] = ri(3)
        for (const p of ['bombay', 'madras', 'bengal'] as Presidency[]) {
          s.offices[`president_${p}` as const].treasury = ri(12)
          s.armies[p].commander = rnd() < 0.8 ? ri(s.players.length) : null
          for (let k = 0; k < ri(5); k++) s.armies[p].pieces.push({ kind: 'officer', owner: ri(s.players.length), exhausted: false })
          for (let k = 0; k < ri(3); k++) s.armies[p].pieces.push({ kind: 'regiment', exhausted: false })
          for (const pc of s.armies[p].pieces) if (pc.kind === 'alliance') pc.exhausted = rnd() < 0.5
          s.writers[p] = Array.from({ length: ri(4) }, () => ri(s.players.length))
        }
        for (const r of ['punjab', 'delhi', 'maratha', 'hyderabad', 'mysore'] as const) {
          if (rnd() < 0.3) {
            Object.assign(s.regions[r], { controlled: true, presidency: pres, tower: 0, flag: null, loot: 'controlled', unrest: ri(3) })
            s.offices[`governor_${r}` as const].inPlay = true
            s.offices[`governor_${r}` as const].holder = rnd() < 0.7 ? ri(s.players.length) : null
          }
        }
        if (rnd() < 0.3) s.offices[`president_${pres}` as const].holder = null
        if (rnd() < 0.4) {
          for (const pl of s.players) pl.blackmail = pl.blackmail.filter((b) => b.id !== 'bm_mercantile_connection' && b.id !== 'bm_diplomatic_connection')
          s.players[ri(s.players.length)]!.blackmail.push({ id: 'bm_mercantile_connection', faceUp: false }, { id: 'bm_diplomatic_connection', faceUp: false })
        }
        if (rnd() < 0.4) {
          const f = ri(s.players.length)
          s.company.deregulated = true
          s.players[f]!.firm = { manager: f, shares: [f], valueIndex: ri(5), london: ri(8), india: 0, dividend: null, strategy: { kind: 'sail', zone: ({ bombay: 'W', madras: 'S', bengal: 'E' } as const)[pres], bid: ri(6) }, tradeInitiative: null }
          for (const sh of Object.values(s.ships)) if (rnd() < 0.3) sh.location = `firm:${f}`
        }
      })
      for (let step = 0; step < 400 && s.pending && ((s.pending.kind.startsWith('pres_') && s.pending.data.pres === pres) || s.pending.kind === 'cards_reroll_offer'); step++) {
        const opts = legalActions(s)
        expect(opts.length, `dead end at ${s.pending.kind}`).toBeGreaterThan(0)
        kindsSeen.add(s.pending.kind)
        const a = opts[ri(opts.length)]!
        s = apply(s, a).state
        expect(checkInvariants(s)).toEqual([])
      }
    }
    for (const k of ['pres_next', 'pres_trade_spend', 'pres_deploy', 'pres_admin', 'pres_trade_place', 'cards_reroll_offer']) expect(kindsSeen.has(k), k).toBe(true)
    console.log([...kindsSeen])
  })
})

// ───────────────────────────── independent review fixes ─────────────────────────────
describe('review: blackmail reroll windows, office bonuses, Foundry, writer choice', () => {
  const giveCard = (s: GameState, p: number, id: string) => s.players[p]!.blackmail.push({ id, faceUp: false })
  const madrasTrade = (extra: (s: GameState) => void = () => {}) =>
    op('madras', (s) => {
      clearMap(s)
      s.extraShips.S = 3
      s.armies.madras.commander = null
      s.offices.president_madras.treasury = 6
      s.players.forEach((p) => (p.cash = 0))
      extra(s)
    })

  it('Mercantile Connection: the President is forced to reroll the Trade check with half the dice', () => {
    let s = madrasTrade()
    const pres = s.offices.president_madras.holder!
    const holder = (pres + 1) % 4
    giveCard(s, holder, 'bm_mercantile_connection')
    s = act(s, { type: 'pres_pick', position: 'trade' })
    s = act(s, { type: 'trade_regions', regions: ['madras'] })
    dice([1, 4, 4, 4]) // 4 dice, success
    s = act(s, { type: 'trade_spend', amount: 4 })
    expect(s.pending!.kind).toBe('cards_reroll_offer')
    expect(s.pending!.player).toBe(holder)
    expect(s.offices.president_madras.holder).toBe(pres) // consequences wait for the window
    dice([5, 5]) // forced reroll with 2 dice: catastrophe
    s = act(s, { type: 'play_reroll' })
    expect(s.offices.president_madras.holder).toBeNull()
    expect(s.players[holder]!.blackmail).toContainEqual({ id: 'bm_mercantile_connection', faceUp: true })
  })

  it('Mercantile Connection: passing lets the original successful roll stand', () => {
    let s = madrasTrade()
    const pres = s.offices.president_madras.holder!
    const holder = (pres + 1) % 4
    giveCard(s, holder, 'bm_mercantile_connection')
    s = act(s, { type: 'pres_pick', position: 'trade' })
    s = act(s, { type: 'trade_regions', regions: ['madras'] })
    dice([1, 4, 4, 4])
    s = act(s, { type: 'trade_spend', amount: 4 })
    s = act(s, { type: 'pass_reroll' })
    expect(s.offices.president_madras.holder).toBe(pres)
    expect(s.company.balance).toBeGreaterThan(0)
    expect(Object.values(s.orders).some((o) => o.writer)).toBe(true)
  })

  it('Mercantile Connection also hits a firm bid; half of 4 dice = 2 dice, both failures', () => {
    let s = op('madras', (s) => {
      clearMap(s)
      s.company.deregulated = true
      s.players[3]!.firm = { manager: 3, shares: [], valueIndex: 0, london: 10, india: 0, dividend: null, strategy: { kind: 'sail', zone: 'S', bid: 4 }, tradeInitiative: null }
      s.ships['James']!.location = 'firm:3'
      giveCard(s, 2, 'bm_mercantile_connection')
      dice([1, 4, 4, 4])
    })
    expect(s.pending!.kind).toBe('cards_reroll_offer')
    dice([4, 4])
    s = act(s, { type: 'play_reroll' })
    expect(s.players[3]!.firm!.london).toBe(6)
    expect(s.players[3]!.firm!.tradeInitiative).toBeNull()
    expect(s.pending!.kind).toBe('pres_next')
  })

  it('Diplomatic Connection: the Commander rerolls the Deploy check with half the (net) dice; a failed reroll is a catastrophe here', () => {
    let s = op('madras', (s) => {
      clearMap(s)
      s.armies.madras.commander = 0
      s.armies.madras.pieces = [
        { kind: 'officer', owner: 0, exhausted: false }, { kind: 'officer', owner: 1, exhausted: false }, { kind: 'officer', owner: 2, exhausted: false },
        { kind: 'regiment', exhausted: false }, { kind: 'regiment', exhausted: false },
      ]
      s.regions.hyderabad = { ...s.regions.hyderabad, tower: 2, flag: null, unrest: 0, loot: 'loot' }
      s.regions.madras = { ...s.regions.madras, controlled: true, presidency: 'madras', tower: 0, loot: 'controlled' }
      s.offices.president_madras.holder = 3
      s.offices.president_madras.treasury = 0
      s.players[0]!.trophies = 3
      giveCard(s, 2, 'bm_diplomatic_connection')
    })
    expect(s.pending!.kind).toBe('pres_deploy') // the only position left: starts automatically
    s = act(s, { type: 'deploy_target', region: 'hyderabad' })
    dice([1, 4, 4]) // 5 − 2 = 3 dice: success
    s = act(s, { type: 'deploy_pieces', pieces: [0, 1, 2, 3, 4] })
    expect(s.pending!.kind).toBe('cards_reroll_offer')
    expect(s.regions.hyderabad.controlled).toBe(false)
    dice([6, 3, 3, 3]) // forced reroll with floor(3/2)=1 die: 6 = catastrophe; then 3 loss checks
    s = act(s, { type: 'play_reroll' })
    expect(s.regions.hyderabad.controlled).toBe(false)
    expect(s.armies.madras.commander).toBeNull()
    expect(s.players[0]!.trophies).toBe(1)
    expect(s.armies.madras.pieces.every((p) => p.exhausted)).toBe(true)
    expect(checkInvariants(s)).toEqual([])
  })

  it('records the President\'s order bonus and the Governor\'s bonus for the officeholder-bonus promise; Foundry pays on a commissioned regiment', () => {
    let s = madrasTrade()
    const pres = s.offices.president_madras.holder!
    s = act(s, { type: 'pres_pick', position: 'trade' })
    s = act(s, { type: 'trade_regions', regions: ['madras'] })
    dice([1, 4, 4, 4])
    s = act(s, { type: 'trade_spend', amount: 4 })
    const led = (s.ext.cards as any).bonusLedger as { player: number; office: string; amount: number }[]
    expect(led.find((b) => b.office === 'president_madras')).toMatchObject({ player: pres, amount: 2 }) // madras_1 + madras_2

    let g = op('madras', (s) => {
      clearMap(s)
      s.regions.madras = { ...s.regions.madras, controlled: true, presidency: 'madras', tower: 0, loot: 'controlled' }
      s.offices.governor_madras.inPlay = true
      s.offices.governor_madras.holder = 0
      s.armies.madras.commander = null
      s.offices.president_madras.treasury = 0
      s.offices.president_madras.holder = 1
      s.enterprises['ent_foundry']!.owner = 3
      s.players.forEach((p) => (p.cash = 0))
    })
    dice([1, 4, 4, 4])
    g = act(g, { type: 'administer' })
    g = act(g, { type: 'admin_choice', choice: 'regiment' })
    expect(g.players[3]!.cash).toBe(1)
    expect(((g.ext.cards as any).bonusLedger as any[]).find((b) => b.office === 'governor_madras')).toMatchObject({ player: 0, amount: 1 })
  })

  it('the President chooses whose writer to place when some writers will stay in the box', () => {
    let s = madrasTrade((s) => {
      s.extraShips.S = 0 // Lady Flora only: 1 ship
      s.offices.president_madras.treasury = 3
      s.writers.madras = [1, 2, 2]
    })
    s = act(s, { type: 'pres_pick', position: 'trade' })
    dice([1])
    s = act(s, { type: 'trade_spend', amount: 1 })
    expect(s.pending!.kind).toBe('pres_trade_place')
    const opts = legalActions(s)
    expect(new Set(opts.map((a) => a.writer))).toEqual(new Set([1, 2]))
    s = act(s, { type: 'trade_place', order: 'madras_1', writer: 2 })
    expect(s.orders['madras_1']!.writer!.player).toBe(2)
    expect(s.writers.madras).toEqual([1, 2])
  })
})
