// Sentence-level conformance audit: rules pp22-24 (Commanders: alliances & Deploy; Governors: Administer).
// Checklist ids (C1.., G1..) refer to NOTES/conformance_presidency_military.md.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { apply, legalActions } from '../../src/engine.js'
import { Game } from '../../src/game.js'
import { OFFICE_DEFS, PRESIDENCY_ZONE, REGION_DEFS } from '../../src/data/index.js'
import { supply } from '../../src/mech/basic.js'
import { divideLoot } from '../../src/ops/deploy.js'
import type { GameState, Presidency, RegionId } from '../../src/types.js'
import { stateAt } from '../helpers.js'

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
const clearMap = (s: GameState) => {
  for (const o of Object.values(s.orders)) (o.closed = false, (o.filled = false), (o.writer = null))
}
const targets = (s: GameState) => legalActions(s).filter((a) => a.type === 'deploy_target').map((a) => a.region as RegionId).sort()
const officer = (owner: number, exhausted = false) => ({ kind: 'officer' as const, owner, exhausted })
const reg = (exhausted = false) => ({ kind: 'regiment' as const, exhausted })
const orders = (r: RegionId) => REGION_DEFS[r].orders

/** Madras Commander = player 0 (Pink); President = player 3 with treasury 2; the p22 example map. */
function madras(mutate: (s: GameState) => void = () => {}, pieces: any[] | null = null): GameState {
  return op('madras', (s) => {
    clearMap(s)
    s.armies.madras.commander = 0
    s.armies.madras.pieces = pieces ?? [officer(0), officer(1), officer(2), reg(), reg()]
    s.regions.hyderabad = { ...s.regions.hyderabad, tower: 2, flag: null, unrest: 0, loot: 'loot', controlled: false, presidency: null }
    s.regions.mysore = { ...s.regions.mysore, tower: 1, flag: { kind: 'dominated', capital: 'bombay', color: 5 }, unrest: 0, loot: 'loot', controlled: false, presidency: null }
    s.regions.bombay = { ...s.regions.bombay, tower: 2, flag: { kind: 'capital', color: 5 } }
    s.regions.madras = { ...s.regions.madras, controlled: true, presidency: 'madras', tower: 0, loot: 'controlled', unrest: 0 }
    s.orders[orders('madras')[0]!]!.closed = true
    s.offices.governor_madras.inPlay = true
    s.offices.governor_madras.holder = null
    s.offices.president_madras.holder = 3
    s.offices.president_madras.treasury = 2
    s.players.forEach((p) => (p.cash = 0))
    mutate(s)
  })
}
const pickCmd = (s: GameState) => (s.pending!.kind === 'pres_next' ? act(s, { type: 'pres_pick', position: 'commander' }) : s)
function deploy(s: GameState, region: RegionId, pieces: number[], seq: number[], rest = 4): GameState {
  s = pickCmd(s)
  if (s.pending!.kind === 'pres_alliance') s = act(s, { type: 'alliance_done' })
  s = act(s, { type: 'deploy_target', region })
  dice(seq, rest)
  s = act(s, { type: 'deploy_pieces', pieces })
  vi.restoreAllMocks()
  return s
}

describe('C: local alliances', () => {
  const withNizam = (cmdIsPresident = false) =>
    madras((s) => {
      s.armies.madras.pieces = [officer(0), reg(), { kind: 'alliance', id: 'nizam', exhausted: true }]
      s.offices.president_madras.treasury = 5
      if (cmdIsPresident) s.offices.president_madras.holder = 0
    })
  it('C1 Commander is offered alliances first; cost is paid from the President\'s treasury and the piece becomes ready', () => {
    let s = pickCmd(withNizam())
    expect(s.pending!.kind).toBe('pres_alliance')
    expect(legalActions(s).some((a) => a.type === 'alliance_buy' && a.id === 'nizam')).toBe(true)
    const cash0 = s.players[0]!.cash
    s = act(s, { type: 'alliance_buy', id: 'nizam' })
    expect(s.pending!.kind).toBe('pres_alliance_consent')
    expect(s.pending!.player).toBe(3)
    s = act(s, { type: 'alliance_consent', approve: true })
    expect(s.offices.president_madras.treasury).toBe(2) // Nizam costs £3
    expect(s.players[0]!.cash).toBe(cash0) // Commander pays nothing
    expect(s.armies.madras.pieces.find((p) => p.kind === 'alliance')!.exhausted).toBe(false)
    expect(s.pending!.kind).toBe('pres_deploy') // nothing else to buy: Deploy follows the purchase
  })
  it('C2 an alliance costing more than the President\'s treasury cannot be requested', () => {
    const s = pickCmd(withNizam().offices.president_madras.treasury === 5 ? madras((x) => {
      x.armies.madras.pieces = [officer(0), reg(), { kind: 'alliance', id: 'nizam', exhausted: true }]
      x.offices.president_madras.treasury = 2
    }) : madras())
    expect(s.pending!.kind).toBe('pres_deploy')
  })
  it('C3 refusal by the President: no payment, alliance stays unusable and is not re-offered', () => {
    let s = pickCmd(withNizam())
    s = act(s, { type: 'alliance_buy', id: 'nizam' })
    s = act(s, { type: 'alliance_consent', approve: false })
    expect(s.offices.president_madras.treasury).toBe(5)
    expect(s.armies.madras.pieces.find((p) => p.kind === 'alliance')!.exhausted).toBe(true)
    expect(s.pending!.kind).not.toBe('pres_alliance')
  })
  it('C4 when the Commander is the President no separate consent is requested', () => {
    let s = pickCmd(withNizam(true))
    s = act(s, { type: 'alliance_buy', id: 'nizam' })
    expect(s.pending!.kind).toBe('pres_deploy')
    expect(s.offices.president_madras.treasury).toBe(2)
  })
  it('C5 several alliances may be purchased, each paid from the treasury', () => {
    let s = pickCmd(
      madras((x) => {
        x.armies.madras.pieces = [officer(0), { kind: 'alliance', id: 'nizam', exhausted: true }, { kind: 'alliance', id: 'arcot', exhausted: true }]
        x.offices.president_madras.treasury = 7
        x.offices.president_madras.holder = 0
      }),
    )
    s = act(s, { type: 'alliance_buy', id: 'nizam' })
    s = act(s, { type: 'alliance_buy', id: 'arcot' })
    expect(s.offices.president_madras.treasury).toBe(0) // 3 + 4
    expect(s.armies.madras.pieces.filter((p) => p.kind === 'alliance' && !p.exhausted)).toHaveLength(2)
  })
  it('C6 an alliance gives its strength in dice, is exhausted by the Deploy (single use) and its £ goes to the bank when dividing loot', () => {
    let s = pickCmd(withNizam(true))
    s = act(s, { type: 'alliance_buy', id: 'nizam' })
    s = act(s, { type: 'deploy_target', region: 'hyderabad' })
    // officer(1) + Nizam(2) = 3 dice − strength 2 = 1 die
    dice([1])
    s = act(s, { type: 'deploy_pieces', pieces: [0, 2] })
    // loot £15; rounds of (Commander+officer = 2) + 1 bank for the alliance (regiment idx1 not used)
    expect(s.players[0]!.cash).toBe(10)
    expect(s.armies.madras.pieces.find((p) => p.kind === 'alliance')!.exhausted).toBe(true)
    expect(s.armies.madras.pieces.find((p) => p.kind === 'regiment')!.exhausted).toBe(false)
  })
  it('C7 an exhausted (unpurchased) alliance cannot be used in a Deploy and an unused purchased one stays ready', () => {
    let s = pickCmd(withNizam(true))
    s = act(s, { type: 'alliance_done' })
    s = act(s, { type: 'deploy_target', region: 'madras' })
    expect(() => apply(s, { type: 'deploy_pieces', player: 0, pieces: [2] })).toThrow()
    dice([1])
    s = act(s, { type: 'deploy_pieces', pieces: [1] }) // the regiment only
    expect(s.armies.madras.pieces.find((p) => p.kind === 'alliance')!.exhausted).toBe(true) // never purchased
  })
})

describe('C: Deploy — target selection (step 1)', () => {
  it('C8 p22 example: Madras Commander may choose Madras (closed order), Hyderabad, Mysore only', () => {
    const s = pickCmd(madras())
    expect(targets(s)).toEqual(['hyderabad', 'madras', 'mysore'])
  })
  it('C9 a Company-controlled region needs at least one closed order or unrest', () => {
    expect(targets(pickCmd(madras((s) => clearMap(s))))).toEqual(['hyderabad', 'mysore'])
    expect(targets(pickCmd(madras((s) => (clearMap(s), (s.regions.madras.unrest = 1)))))).toContain('madras')
    expect(targets(pickCmd(madras((s) => (clearMap(s), (s.orders[orders('madras')[0]!]!.closed = true)))))).toContain('madras')
  })
  it('C9b until the home region is Company-controlled it opens no neighbours: it is the only target', () => {
    const t = targets(pickCmd(madras((s) => (s.regions.madras = { ...s.regions.madras, controlled: false, presidency: null, tower: 1, loot: 'loot' }))))
    expect(t).toEqual(['madras'])
  })
  it('C10 another President\'s home region is never a target, even when adjacent and not Company-controlled', () => {
    const t = targets(pickCmd(madras()))
    expect(t).not.toContain('bombay')
    expect(t).not.toContain('bengal')
  })
  it('C11 a Company-controlled region associated with another Presidency is not a target (even when adjacent)', () => {
    const t = targets(
      pickCmd(
        madras((s) => {
          s.regions.hyderabad = { ...s.regions.hyderabad, controlled: true, presidency: 'bombay', tower: 0, loot: 'controlled', unrest: 2 }
          s.offices.governor_hyderabad.inPlay = true
        }),
      ),
    )
    expect(t).not.toContain('hyderabad')
    expect(t).toContain('mysore')
  })
  it('C12 regions bordering an associated (Company-controlled) region become targets; non-bordering ones do not', () => {
    // Bengal home border: delhi, maratha. Maratha is not adjacent to Madras's home.
    const t = targets(pickCmd(madras()))
    expect(t).not.toContain('maratha')
    const t2 = targets(
      pickCmd(
        madras((s) => {
          s.regions.hyderabad = { ...s.regions.hyderabad, controlled: true, presidency: 'madras', tower: 0, loot: 'controlled', unrest: 0 }
          s.offices.governor_hyderabad.inPlay = true
          s.regions.maratha = { ...s.regions.maratha, tower: 1, controlled: false, presidency: null, flag: null }
          s.regions.mysore.tower = 1
        }),
      ),
    )
    expect(t2).toContain('maratha') // borders Hyderabad, now associated with Madras
    expect(t2).toContain('mysore')
  })
  it('C13 no Deploy on a Company-controlled region with neither closed order nor unrest ("no dead actions")', () => {
    const s = pickCmd(madras((x) => clearMap(x)))
    expect(() => apply(s, { type: 'deploy_target', player: 0, region: 'madras' })).toThrow()
  })
})

describe('C: Deploy — the check (step 2)', () => {
  it('C14 one die per exhausted officer/regiment; strength of the region is subtracted (Hyderabad: 5 − 2 = 3 dice)', () => {
    let s = pickCmd(madras())
    s = act(s, { type: 'deploy_target', region: 'hyderabad' })
    const spy = vi.spyOn(Game.prototype, 'rollDice')
    dice([1, 4, 4])
    s = act(s, { type: 'deploy_pieces', pieces: [0, 1, 2, 3, 4] })
    expect(spy.mock.calls[0]![0]).toBe(3)
  })
  it('C15 empire: Mysore (1) + Bombay capital (2) = strength 3; 3 dice cannot Deploy, 4 dice leave 1', () => {
    let s = pickCmd(madras())
    s = act(s, { type: 'deploy_target', region: 'mysore' })
    expect(() => apply(s, { type: 'deploy_pieces', player: 0, pieces: [0, 1, 2] })).toThrow()
    const spy = vi.spyOn(Game.prototype, 'rollDice')
    dice([1])
    s = act(s, { type: 'deploy_pieces', pieces: [0, 1, 2, 3] })
    expect(spy.mock.calls[0]![0]).toBe(1)
  })
  it('C16 Company-controlled regions have strength 0 (even with a tower/empire)', () => {
    let s = pickCmd(madras())
    s = act(s, { type: 'deploy_target', region: 'madras' })
    const spy = vi.spyOn(Game.prototype, 'rollDice')
    dice([1])
    s = act(s, { type: 'deploy_pieces', pieces: [3] })
    expect(spy.mock.calls[0]![0]).toBe(1)
  })
  it('C17 an empire member that is Company-controlled contributes nothing to the empire strength', () => {
    let s = pickCmd(madras((x) => (x.regions.bombay.controlled = true)))
    s = act(s, { type: 'deploy_target', region: 'mysore' })
    const spy = vi.spyOn(Game.prototype, 'rollDice')
    dice([1])
    s = act(s, { type: 'deploy_pieces', pieces: [0, 1] })
    expect(spy.mock.calls[0]![0]).toBe(1) // 2 dice − 1 (Mysore only)
  })
  it('C18 exhausting moves pieces to the exhausted half; they cannot be used again', () => {
    let s = madras(undefined, [reg(), reg(), reg(), reg(), reg(), reg()])
    s = pickCmd(s)
    s = act(s, { type: 'deploy_target', region: 'hyderabad' })
    dice([3])
    s = act(s, { type: 'deploy_pieces', pieces: [0, 1, 2] }) // failure
    vi.restoreAllMocks()
    expect(s.armies.madras.pieces.map((p) => p.exhausted)).toEqual([true, true, true, false, false, false])
    expect(s.pending!.kind).toBe('pres_deploy') // failed: may try again
    s = act(s, { type: 'deploy_target', region: 'hyderabad' })
    expect(() => apply(s, { type: 'deploy_pieces', player: 0, pieces: [0, 3, 4] })).toThrow()
  })
  it('C19 an unsuccessful (non-catastrophic) check may be attempted again; success then allows more Deploys', () => {
    let s = madras(undefined, Array.from({ length: 9 }, () => reg()))
    s = pickCmd(s)
    s = act(s, { type: 'deploy_target', region: 'hyderabad' })
    dice([3, 4, 4])
    s = act(s, { type: 'deploy_pieces', pieces: [0, 1, 2, 3, 4] }) // 5-2=3 dice, fail
    vi.restoreAllMocks()
    expect(s.regions.hyderabad.controlled).toBe(false)
    expect(s.pending!.kind).toBe('pres_deploy')
    s = act(s, { type: 'deploy_target', region: 'hyderabad' })
    dice([1])
    s = act(s, { type: 'deploy_pieces', pieces: [5, 6, 7] })
    vi.restoreAllMocks()
    expect(s.regions.hyderabad.controlled).toBe(true)
  })
  it('C20 Deploy may be taken as many times as wished; deploy_stop ends it', () => {
    let s = madras(undefined, Array.from({ length: 8 }, () => reg()))
    s = pickCmd(s)
    s = act(s, { type: 'deploy_target', region: 'madras' })
    dice([1])
    s = act(s, { type: 'deploy_pieces', pieces: [0] })
    vi.restoreAllMocks()
    expect(s.pending!.kind).toBe('pres_deploy')
    expect(legalActions(s).some((a) => a.type === 'deploy_stop')).toBe(true)
    // Madras is now fully ordered: only Hyderabad / Mysore remain
    expect(targets(s)).toEqual(['hyderabad', 'mysore'])
  })
  it('C21 a check with no remaining dice after the penalty is refused (no dead action)', () => {
    let s = pickCmd(madras(undefined, [reg(), reg()]))
    expect(targets(s)).toEqual(['madras']) // 2 dice cannot beat Hyderabad (2) nor Mysore (3)
  })
})

describe('C: Deploy — check for losses (step 3)', () => {
  it('C22 each officer exhausted rolls a die, each 6 returns that player\'s officer; regiments never roll', () => {
    let s = madras()
    const spy0 = supply(s, 0)
    s = deploy(s, 'hyderabad', [0, 1, 2, 3, 4], [1, 4, 4, /*loss*/ 6, 4, 6])
    const offs = s.armies.madras.pieces.filter((p) => p.kind === 'officer')
    expect(offs.map((p: any) => p.owner)).toEqual([1])
    expect(s.armies.madras.pieces.filter((p) => p.kind === 'regiment')).toHaveLength(2)
    expect(supply(s, 0)).toBe(spy0 + 1) // officer back in the supply
  })
  it('C23 exactly one die per exhausted OFFICER (3 officers + 2 regiments = 3 loss dice)', () => {
    let s = pickCmd(madras())
    s = act(s, { type: 'deploy_target', region: 'hyderabad' })
    const spy = vi.spyOn(Game.prototype, 'd6')
    dice([1, 4, 4])
    s = act(s, { type: 'deploy_pieces', pieces: [0, 1, 2, 3, 4] })
    const mock = vi.mocked(Game.prototype.d6)
    expect(mock.mock.calls.length).toBe(3 + 3)
    void spy
  })
  it('C24 officers not exhausted in this action are not rolled for', () => {
    let s = pickCmd(madras(undefined, [officer(0), officer(1), reg(), reg(), reg(), reg()]))
    s = act(s, { type: 'deploy_target', region: 'hyderabad' })
    dice([1, 4, 4])
    s = act(s, { type: 'deploy_pieces', pieces: [2, 3, 4, 5] }) // 4 regiments
    expect(vi.mocked(Game.prototype.d6).mock.calls.length).toBe(2) // only the check dice
    expect(s.armies.madras.pieces.filter((p) => p.kind === 'officer')).toHaveLength(2)
  })
  it('C25 losses are checked after a failed check too, and before loot', () => {
    let s = deploy(madras(), 'hyderabad', [0, 1, 2, 3, 4], [3, 4, 4, 6, 6, 6])
    expect(s.armies.madras.pieces.filter((p) => p.kind === 'officer')).toHaveLength(0)
    expect(s.regions.hyderabad.controlled).toBe(false)
    expect(s.players.every((p) => p.cash === 0)).toBe(true)
  })
})

describe('C: Divide Loot (step 1 of success)', () => {
  it('C26 p23 worked example (function): Hyderabad £15, 3 officers, 2 regiments, Pink/Yellow/Blue', () => {
    const r = divideLoot(15, 0, [0, 1, 2, 3], { 0: 1, 1: 1, 2: 1 }, 2)
    expect(r.pay).toEqual({ 0: 6, 1: 3, 2: 3 === 3 ? 2 : 0 })
    expect(r.bank).toBe(4)
  })
  it('C27 p22+p23 worked example through the engine: success with 5−2 dice, no sixes; Pink £6, Yellow £3, Blue £2, bank £4', () => {
    const s = deploy(madras(), 'hyderabad', [0, 1, 2, 3, 4], [1, 4, 4, 3, 2, 1])
    expect([0, 1, 2, 3].map((p) => s.players[p]!.cash)).toEqual([6, 3, 2, 0])
    expect(s.regions.hyderabad.controlled).toBe(true)
  })
  it('C28 loot = £4 per tower level + loot token (faceup); face-down (spent) token adds nothing', () => {
    // Hyderabad: 2 towers (8) + 7 = 15; Mysore 1 tower (4) + 5 = 9 (p22 example)
    let s = deploy(madras((x) => (x.regions.bombay.controlled = true)), 'mysore', [0, 1, 2, 3, 4], [1, 4, 4, 1, 1, 1])
    // 3 officers survive: rounds of 2+1+1+2(bank)... total paid to players = 9 − bank
    const paid = [0, 1, 2, 3].reduce((n, p) => n + s.players[p]!.cash, 0)
    expect(paid).toBe(7) // £9: round 1 pays 4 and banks 2, round 2 pays Pink 2 + Yellow 1
    s = deploy(madras((x) => (x.regions.hyderabad.loot = 'spent')), 'hyderabad', [0, 1, 2, 3, 4], [1, 4, 4, 1, 1, 1])
    const paid2 = [0, 1, 2, 3].reduce((n, p) => n + s.players[p]!.cash, 0)
    // £8 loot: round1 4 players-cash + 2 bank = 6 → remaining 2: Pink 2
    expect(paid2).toBe(4 + 2)
    expect(s.players[0]!.cash).toBe(2 + 2)
  })
  it('C29 loot minimum: at least (surviving officers used + 1) is paid, topped up from the bank', () => {
    // Madras (Company-controlled, tower 0, no loot): base £0. 2 officers + commander => £3
    let s = madras(undefined, [officer(0), officer(1), reg()])
    s = deploy(s, 'madras', [0, 1, 2], [1, 4, 4, 1, 1])
    expect([0, 1, 2, 3].map((p) => s.players[p]!.cash)).toEqual([2, 1, 0, 0])
  })
  it('C30 loot minimum counts only SURVIVING officers', () => {
    let s = madras(undefined, [officer(0), officer(1), reg()])
    s = deploy(s, 'madras', [0, 1, 2], [1, 4, 4, 6, 1]) // Pink\'s officer lost: minimum = 1 officer + 1 = 2
    expect([0, 1, 2, 3].map((p) => s.players[p]!.cash)).toEqual([1, 1, 0, 0])
  })
  it('C31 payment is clockwise from the Commander (Commander Blue, seats Blue, Green, Pink, Yellow)', () => {
    let s = madras((x) => {
      x.armies.madras.commander = 2
      x.armies.madras.pieces = [officer(2), officer(3), officer(0), reg()]
    })
    s = deploy(s, 'hyderabad', [0, 1, 2, 3], [1, 4], 4)
    // dice 4−2=2. £15: per round Blue 2, Green 1, Pink 1, bank 1 → 3 rounds
    expect([0, 1, 2, 3].map((p) => s.players[p]!.cash)).toEqual([3, 0, 6, 3])
  })
  it('C32 the Commander is paid his £1 share even without officers; cash never over-paid; loot partly unpaid players get nothing', () => {
    const r = divideLoot(3, 2, [2, 3, 0, 1], {}, 0)
    expect(r.pay).toEqual({ 2: 3 })
    const r2 = divideLoot(5, 1, [1, 2, 3, 0], { 2: 2, 0: 1 }, 1)
    // round1: P1 1, P2 2, P3 -, P0 1 → 4, bank 1 → 5
    expect(r2.pay).toEqual({ 1: 1, 2: 2, 0: 1 })
    expect(r2.bank).toBe(1)
  })
  it('C33 regiments and alliances pay £1 each to the bank after each round (not when cash runs out mid-round)', () => {
    const r = divideLoot(6, 0, [0, 1], { 1: 1 }, 3)
    // round1: 0→1, 1→1 (2), bank 3 (5), round2: 0→1 (6) done
    expect(r).toEqual({ pay: { 0: 2, 1: 1 }, bank: 3 })
  })
})

describe('C: Take Trophies, Impose Order, Form Governorship, Elephant redirect', () => {
  it('C34 one trophy per tower level; tower removed; trophies go to the Commander', () => {
    const s = deploy(madras(), 'hyderabad', [0, 1, 2, 3, 4], [1, 4, 4, 1, 1, 1])
    expect(s.players[0]!.trophies).toBe(2)
    expect(s.players[1]!.trophies).toBe(0)
    expect(s.regions.hyderabad.tower).toBe(0)
  })
  it('C35 dome removed: the region is Company-controlled (no dome) after the Deploy', () => {
    const s = deploy(madras(), 'hyderabad', [0, 1, 2, 3, 4], [1, 4, 4, 1, 1, 1])
    expect(s.regions.hyderabad.controlled).toBe(true)
  })
  it('C36 conquering a CAPITAL removes all matching flags (whole empire)', () => {
    const s = deploy(
      madras((x) => {
        x.regions.hyderabad = { ...x.regions.hyderabad, tower: 2, flag: { kind: 'capital', color: 3 } }
        x.regions.mysore = { ...x.regions.mysore, tower: 1, flag: { kind: 'dominated', capital: 'hyderabad', color: 3 } }
        x.regions.bombay.flag = null
        x.regions.bombay.tower = 0
      }, Array.from({ length: 6 }, () => reg())),
      'hyderabad',
      [0, 1, 2, 3, 4, 5],
      [1, 4, 4],
    )
    expect(s.regions.hyderabad.controlled).toBe(true)
    expect(s.regions.mysore.flag).toBeNull()
    expect(s.regions.hyderabad.flag).toBeNull()
    expect(s.regions.mysore.tower).toBe(1) // dominated region itself keeps its tower
    expect(s.players[0]!.trophies).toBe(2) // only the targeted region's tower
  })
  it('C37 conquering a dominated region removes only its own flag; empire reduced to its capital alone disbands', () => {
    const s = deploy(
      madras((x) => {
        x.regions.hyderabad = { ...x.regions.hyderabad, tower: 2, flag: { kind: 'capital', color: 3 } }
        x.regions.mysore = { ...x.regions.mysore, tower: 1, flag: { kind: 'dominated', capital: 'hyderabad', color: 3 } }
        x.regions.bombay.flag = null
        x.regions.bombay.tower = 0
      }, Array.from({ length: 6 }, () => reg())),
      'mysore',
      [0, 1, 2, 3, 4, 5],
      [1, 4, 4],
    )
    expect(s.regions.mysore.controlled).toBe(true)
    expect(s.regions.mysore.flag).toBeNull()
    expect(s.regions.hyderabad.flag).toBeNull() // Empire Decline (p7)
    expect(s.regions.hyderabad.tower).toBe(2)
  })
  it('C38 conquering a dominated region of a bigger empire leaves the rest of the empire intact', () => {
    const s = deploy(
      madras((x) => {
        x.regions.hyderabad = { ...x.regions.hyderabad, tower: 1, flag: { kind: 'capital', color: 3 } }
        x.regions.mysore = { ...x.regions.mysore, tower: 1, flag: { kind: 'dominated', capital: 'hyderabad', color: 3 } }
        x.regions.maratha = { ...x.regions.maratha, tower: 1, flag: { kind: 'dominated', capital: 'hyderabad', color: 3 } }
        x.regions.bombay.flag = null
        x.regions.bombay.tower = 0
      }, Array.from({ length: 6 }, () => reg())),
      'mysore',
      [0, 1, 2, 3, 4, 5],
      [1, 4, 4],
    )
    expect(s.regions.mysore.flag).toBeNull()
    expect(s.regions.hyderabad.flag).toEqual({ kind: 'capital', color: 3 })
    expect(s.regions.maratha.flag).toEqual({ kind: 'dominated', capital: 'hyderabad', color: 3 })
  })
  it('C39 Impose Order: all of the region\'s orders open and all its unrest is removed; other regions untouched', () => {
    const h = orders('hyderabad')
    const s = deploy(
      madras((x) => {
        for (const o of h) x.orders[o]!.closed = true
        x.regions.hyderabad.unrest = 3
        x.regions.mysore.unrest = 1
      }),
      'hyderabad',
      [0, 1, 2, 3, 4],
      [1, 4, 4],
    )
    for (const o of h) expect(s.orders[o]!.closed).toBe(false)
    expect(s.regions.hyderabad.unrest).toBe(0)
    expect(s.regions.mysore.unrest).toBe(1)
    expect(s.orders[orders('madras')[0]!]!.closed).toBe(true)
  })
  it('C40 Impose Order also applies to an already Company-controlled target (opens orders, clears unrest, no loot token change)', () => {
    const s = deploy(madras((x) => (x.regions.madras.unrest = 2)), 'madras', [3], [1])
    expect(s.regions.madras.unrest).toBe(0)
    expect(s.orders[orders('madras')[0]!]!.closed).toBe(false)
    expect(s.regions.madras.loot).toBe('controlled')
  })
  it('C41 Form Governorship: region controlled by the Deploying President\'s Presidency, token above the box, Governor card in Vacant Offices', () => {
    let s0 = madras()
    expect(s0.offices.governor_hyderabad.inPlay).toBe(false)
    const s = deploy(s0, 'hyderabad', [0, 1, 2, 3, 4], [1, 4, 4])
    expect(s.regions.hyderabad.presidency).toBe('madras')
    expect(s.regions.hyderabad.loot).toBe('controlled')
    expect(s.offices.governor_hyderabad.inPlay).toBe(true)
    expect(s.offices.governor_hyderabad.holder).toBeNull()
  })
  it('C42 Governorship is formed for the Presidency of the Commander (Mysore from Bombay Army)', () => {
    let s = op('bombay', (x) => {
      clearMap(x)
      x.armies.bombay.commander = 0
      x.armies.bombay.pieces = Array.from({ length: 5 }, () => reg())
      x.regions.mysore = { ...x.regions.mysore, tower: 1, flag: null, unrest: 0, controlled: false, presidency: null, loot: 'loot' }
      x.offices.president_bombay.holder = 3
      x.offices.president_bombay.treasury = 0
      x.regions.bombay = { ...x.regions.bombay, tower: 0, flag: null, controlled: true, presidency: 'bombay', loot: 'controlled', unrest: 0 }
      x.offices.governor_bombay.inPlay = true
      x.offices.governor_bombay.holder = null
    })
    s = deploy(s, 'mysore', [0, 1, 2], [1], 4)
    expect(s.regions.mysore.presidency).toBe('bombay')
  })
  it('C43 Elephant Redirect: an Elephant in the invaded region facing another region is placed in its centre', () => {
    const s = deploy(madras((x) => (x.elephant = { region: 'hyderabad', facing: 'maratha' })), 'hyderabad', [0, 1, 2, 3, 4], [1, 4, 4])
    expect(s.elephant).toEqual({ region: 'hyderabad', facing: null })
  })
  it('C44 Elephant elsewhere (or merely pointing at the invaded region) is not moved', () => {
    const a = deploy(madras((x) => (x.elephant = { region: 'maratha', facing: 'hyderabad' })), 'hyderabad', [0, 1, 2, 3, 4], [1, 4, 4])
    expect(a.elephant).toEqual({ region: 'maratha', facing: 'hyderabad' })
    const b = deploy(madras((x) => (x.elephant = { region: 'bombay', facing: 'mysore' })), 'hyderabad', [0, 1, 2, 3, 4], [1, 4, 4])
    expect(b.elephant).toEqual({ region: 'bombay', facing: 'mysore' })
  })
})

describe('C: failure and catastrophic failure', () => {
  it('C45 a plain failure changes nothing on the map and pays nothing; pieces stay exhausted', () => {
    const s = deploy(madras(), 'hyderabad', [0, 1, 2, 3, 4], [3, 4, 4, 1, 1, 1])
    expect(s.regions.hyderabad.tower).toBe(2)
    expect(s.regions.hyderabad.controlled).toBe(false)
    expect(s.players.every((p) => p.cash === 0 && p.trophies === 0)).toBe(true)
    expect(s.armies.madras.pieces.every((p) => p.exhausted)).toBe(true)
  })
  it('C46 catastrophic failure: half (rounded up) of the Commander\'s trophies are returned, Commander returned to supply', () => {
    for (const [have, left] of [[3, 1], [4, 2], [1, 0], [0, 0], [5, 2]] as const) {
      let s = madras((x) => (x.players[0]!.trophies = have))
      const sup = supply(s, 0)
      s = deploy(s, 'hyderabad', [0, 1, 2, 3, 4], [6, 6, 6, 1, 1, 1])
      expect(s.players[0]!.trophies, `have ${have}`).toBe(left)
      expect(s.armies.madras.commander).toBeNull()
      expect(supply(s, 0)).toBe(sup + 1)
      expect(s.regions.hyderabad.controlled).toBe(false)
    }
  })
  it('C47 after catastrophe the Commander takes no further Deploy', () => {
    const s = deploy(madras(undefined, Array.from({ length: 9 }, () => reg())), 'hyderabad', [0, 1, 2, 3, 4], [6, 6, 6])
    expect(s.pending?.kind).not.toBe('pres_deploy')
    expect(s.armies.madras.commander).toBeNull()
  })
  it('C48 only the Commander\'s trophies are halved; other players keep theirs', () => {
    const s = deploy(madras((x) => ((x.players[0]!.trophies = 2), (x.players[1]!.trophies = 3))), 'hyderabad', [0, 1, 2, 3, 4], [6, 6, 6])
    expect(s.players[0]!.trophies).toBe(1)
    expect(s.players[1]!.trophies).toBe(3)
  })
  it('C49 officers that rolled 6 on a catastrophic Deploy are still lost', () => {
    const s = deploy(madras(), 'hyderabad', [0, 1, 2, 3, 4], [6, 6, 6, 6, 1, 1])
    expect(s.armies.madras.pieces.filter((p) => p.kind === 'officer')).toHaveLength(2)
  })
})

// ───────────────────────────────── Governors ─────────────────────────────────
function gov(region: RegionId, pres: Presidency, mutate: (s: GameState) => void = () => {}): GameState {
  return op(pres, (s) => {
    clearMap(s)
    s.armies[pres].commander = null
    s.regions[region] = { ...s.regions[region], controlled: true, presidency: pres, tower: 0, loot: 'controlled', unrest: 0, buildingShip: false }
    s.offices[`governor_${region}` as keyof typeof s.offices]!.inPlay = true
    s.offices[`governor_${region}` as keyof typeof s.offices]!.holder = 0
    s.offices[`president_${pres}` as keyof typeof s.offices]!.holder = 1
    s.offices[`president_${pres}` as keyof typeof s.offices]!.treasury = 0 // no Trade
    s.players.forEach((p) => (p.cash = 0))
    mutate(s)
  })
}
const adm = (s: GameState, seq: number[], choice?: string, rest = 4): GameState => {
  dice(seq, rest)
  s = act(s, { type: 'administer' })
  vi.restoreAllMocks()
  if (choice) s = act(s, { type: 'admin_choice', choice })
  return s
}

describe('G: Governors / Administer (p24)', () => {
  it('G1 initial dice pool is the number on the office card, per region', () => {
    const card: Record<string, number> = { bombay: 3, madras: 4, bengal: 4, punjab: 3, delhi: 4, maratha: 3, hyderabad: 3, mysore: 3 }
    for (const r of Object.keys(card) as RegionId[]) {
      expect(OFFICE_DEFS[`governor_${r}` as keyof typeof OFFICE_DEFS].initialDice).toBe(card[r])
      const s = gov(r, 'bengal')
      expect(s.pending!.kind).toBe('pres_admin')
      expect(s.pending!.data.pool, r).toBe(card[r])
    }
  })
  it('G2 the check uses all dice remaining in the pool, with no penalty', () => {
    const s = gov('madras', 'madras')
    const spy = vi.spyOn(Game.prototype, 'rollDice')
    dice([1])
    act(s, { type: 'administer' })
    expect(spy.mock.calls[0]![0]).toBe(4)
  })
  it('G3 success: £1 to the Governor, then a choice among ship / regiment / tax', () => {
    let s = adm(gov('madras', 'madras'), [1])
    expect(s.players[0]!.cash).toBe(1)
    expect(s.pending!.kind).toBe('pres_admin_choose')
    const ch = legalActions(s).map((a) => a.choice).sort()
    expect(ch).toEqual(['regiment', 'ship', 'tax_balance', 'tax_treasury'])
  })
  it('G4 the lowest die decides: 1-2 success, 3-4 failure, 5-6 catastrophe', () => {
    expect(adm(gov('madras', 'madras'), [2, 6, 6, 6]).pending!.kind).toBe('pres_admin_choose')
    const f = adm(gov('madras', 'madras'), [3, 6, 6, 6])
    expect(f.pending!.kind).toBe('pres_admin')
    const c = adm(gov('madras', 'madras'), [5, 6, 6, 6])
    expect(c.offices.governor_madras.holder).toBeNull()
  })
  it('G5 success after a roll that was not a success pays £2 instead of £1; success after success pays £1; the first roll pays £1', () => {
    let s = gov('madras', 'madras')
    s = adm(s, [3], undefined) // failure
    s = adm(s, [1], 'regiment') // £2
    expect(s.players[0]!.cash).toBe(2)
    s = adm(s, [1], 'regiment') // after success: £1
    expect(s.players[0]!.cash).toBe(3)
    s = adm(s, [3]) // pool 4 used up → finished
    expect(s.pending?.kind).not.toBe('pres_admin')
  })
  it('G6 the £2 bonus also applies after a failed roll even with several failures in a row (still £2, not more)', () => {
    let s = gov('madras', 'madras')
    s = adm(s, [3])
    s = adm(s, [4])
    s = adm(s, [1], 'regiment')
    expect(s.players[0]!.cash).toBe(2)
  })
  it('G7 failure: one unrest added to the region; pool reduced by 1', () => {
    let s = adm(gov('madras', 'madras'), [3])
    expect(s.regions.madras.unrest).toBe(1)
    expect(s.pending!.data.pool).toBe(3)
  })
  it('G8 success also lowers the pool by 1 "regardless of its result"', () => {
    const s = adm(gov('madras', 'madras'), [1], 'regiment')
    expect(s.pending!.data.pool).toBe(3)
    expect(s.regions.madras.unrest).toBe(0)
  })
  it('G9 Build Company Ship: first success places a ship in the region (partly built)', () => {
    const s = adm(gov('madras', 'madras'), [1], 'ship')
    expect(s.regions.madras.buildingShip).toBe(true)
    expect(s.companyShips.S).toBe(0)
  })
  it('G10 Build Company Ship: second success moves it to the sea zone of the President (W/S/E)', () => {
    for (const [r, pres] of [['bombay', 'bombay'], ['madras', 'madras'], ['bengal', 'bengal'], ['mysore', 'madras']] as const) {
      let s = gov(r, pres, (x) => (x.regions[r].buildingShip = true))
      const z = PRESIDENCY_ZONE[pres]
      const before = s.companyShips[z]
      s = adm(s, [1], 'ship')
      expect(s.regions[r].buildingShip, r).toBe(false)
      expect(s.companyShips[z], r).toBe(before + 1)
    }
  })
  it('G11 Commission Regiment: a regiment from the supply is placed in the Army of the Governor\'s President', () => {
    for (const [r, pres] of [['mysore', 'madras'], ['punjab', 'bombay']] as const) {
      let s = gov(r, pres)
      const n = s.armies[pres].pieces.filter((p) => p.kind === 'regiment').length
      s = adm(s, [1], 'regiment')
      expect(s.armies[pres].pieces.filter((p) => p.kind === 'regiment')).toHaveLength(n + 1)
      expect(s.armies[pres].pieces[s.armies[pres].pieces.length - 1]!.exhausted).toBe(false)
    }
  })
  it('G12 Tax: £2 from the bank into the Company Balance or the President\'s treasury (not split)', () => {
    const s0 = gov('madras', 'madras')
    const bal = s0.company.balance
    const a = adm(s0, [1], 'tax_balance')
    expect(a.company.balance).toBe(bal + 2)
    expect(a.offices.president_madras.treasury).toBe(0)
    const b = adm(s0, [1], 'tax_treasury')
    expect(b.offices.president_madras.treasury).toBe(2)
    expect(b.company.balance).toBe(bal)
    expect(legalActions(adm(s0, [1])).map((x) => x.choice)).not.toContain('tax_split')
  })
  it('G13 the first Tax adds no unrest; each later Tax this turn adds one unrest (balance or treasury alike)', () => {
    let s = gov('delhi', 'bengal')
    s = adm(s, [1], 'tax_balance')
    expect(s.regions.delhi.unrest).toBe(0)
    s = adm(s, [1], 'tax_treasury')
    expect(s.regions.delhi.unrest).toBe(1)
    s = adm(s, [1], 'tax_balance')
    expect(s.regions.delhi.unrest).toBe(2)
  })
  it('G14 non-Tax successes do not count as taxes; a Tax after a ship/regiment is still the "first"', () => {
    let s = gov('delhi', 'bengal')
    s = adm(s, [1], 'regiment')
    s = adm(s, [1], 'tax_balance')
    expect(s.regions.delhi.unrest).toBe(0)
  })
  it('G15 catastrophic failure: unrest added (did not succeed), Governor returned to supply, office vacant, no further actions', () => {
    let s = gov('madras', 'madras')
    const sup = supply(s, 0)
    s = adm(s, [5, 6, 6, 6])
    expect(s.regions.madras.unrest).toBe(1)
    expect(s.offices.governor_madras.holder).toBeNull()
    expect(supply(s, 0)).toBe(sup + 1)
    expect(s.regions.madras.controlled).toBe(true)
    expect(s.pending?.kind).not.toBe('pres_admin')
    expect(s.offices.governor_madras.inPlay).toBe(true)
  })
  it('G16 the Governor may stop at any time; running out of dice ends the sequence', () => {
    let s = gov('bombay', 'bombay')
    expect(legalActions(s).map((a) => a.type).sort()).toEqual(['admin_stop', 'administer'])
    s = act(s, { type: 'admin_stop' })
    expect(s.pending?.kind).not.toBe('pres_admin')
    let t = gov('bombay', 'bombay') // 3 dice
    t = adm(t, [3]); t = adm(t, [3]); t = adm(t, [3])
    expect(t.pending?.kind).not.toBe('pres_admin')
    expect(t.regions.bombay.unrest).toBe(3)
  })
  it('G17 p24 worked example: 4 dice; tax, tax(+unrest), failure(+unrest), success after failure = £2; total bonus £4; ship placed in region', () => {
    let s = gov('madras', 'madras')
    s = adm(s, [1], 'tax_treasury')
    expect(s.pending!.data.pool).toBe(3)
    s = adm(s, [2], 'tax_treasury')
    expect(s.offices.president_madras.treasury).toBe(4)
    expect(s.regions.madras.unrest).toBe(1)
    expect(s.pending!.data.pool).toBe(2)
    s = adm(s, [3, 4])
    expect(s.regions.madras.unrest).toBe(2)
    expect(s.pending!.data.pool).toBe(1)
    s = adm(s, [1], 'ship')
    expect(s.players[0]!.cash).toBe(4)
    expect(s.regions.madras.buildingShip).toBe(true)
    expect(s.pending?.kind).not.toBe('pres_admin')
  })
  it('G18 Ship option is not offered when the 14-token ship pool is exhausted (unless a ship is already being built); regiments are never blocked by the supply (proxies, p6)', () => {
    let s = gov('madras', 'madras', (x) => (x.extraShips.W = 14 - x.companyShips.W - x.companyShips.S - x.companyShips.E - x.extraShips.S - x.extraShips.E - x.offices.superintendent_china.ships))
    s = adm(s, [1])
    expect(legalActions(s).map((a) => a.choice)).not.toContain('ship')
    const t = adm(
      gov('madras', 'madras', (x) => {
        x.extraShips.W = 13 - x.companyShips.W - x.companyShips.S - x.companyShips.E - x.extraShips.S - x.extraShips.E - x.offices.superintendent_china.ships
        x.regions.madras.buildingShip = true
      }),
      [1],
    )
    expect(legalActions(t).map((a) => a.choice)).toContain('ship')
    const u = adm(
      gov('madras', 'madras', (x) => {
        x.armies.bombay.pieces = Array.from({ length: 20 }, () => reg())
        x.armies.madras.pieces = []
        x.armies.bengal.pieces = []
      }),
      [1],
    )
    // rules p6: proxies are used when regiments run out, so the option is still offered
    expect(legalActions(u).map((a) => a.choice)).toContain('regiment')
  })
  it('G19 Governors are created through Deploy: a vacant Governor office does not Administer; a held one does', () => {
    const s = gov('madras', 'madras', (x) => (x.offices.governor_madras.holder = null))
    expect(s.pending?.kind).not.toBe('pres_admin')
  })
})

describe('C/G: printed values', () => {
  it('C50 alliance strengths and costs match the board (Awadh 2/£4, Rajput Prince 3/£5, Sikhs 2/£3, Jagat Seths 2/£4, Nizam 2/£3, Orissa 1/£2, Arcot 2/£4)', async () => {
    const { ALLIANCE_BY_ID } = await import('../../src/data/index.js')
    const want: Record<string, [number, number]> = { awadh: [2, 4], rajput_prince: [3, 5], sikhs: [2, 3], jagat_seths: [2, 4], nizam: [2, 3], orissa: [1, 2], arcot: [2, 4] }
    for (const [id, [str, cost]] of Object.entries(want)) expect([ALLIANCE_BY_ID[id]!.strength, ALLIANCE_BY_ID[id]!.cost], id).toEqual([str, cost])
  })
  it('C51 loot values printed on the map: Mysore £5 and Hyderabad £7 (p22 example)', () => {
    expect(REGION_DEFS.mysore.lootValue).toBe(5)
    expect(REGION_DEFS.hyderabad.lootValue).toBe(7)
  })
  it('C52 a Deploy that ends with every piece exhausted leaves a consistent state (no dead pending)', () => {
    const s = deploy(madras(), 'hyderabad', [0, 1, 2, 3, 4], [1, 4, 4])
    expect(s.pending === null || legalActions(s).length > 0).toBe(true)
  })
})
