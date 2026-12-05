// Company health + scoreboard blocks of the agent view (web/src/agents/company_health.ts): the numbers are the engine's own, nothing leaks.
import '../../engine/src/engine.js'
import { describe, expect, it } from 'vitest'
import { chooseAction, makeRng } from '../../engine/src/bot.js'
import { BLACKMAIL, EVENT_TILE_IDS, FAILURE_CARDS, LAWS, OFFICE_DEFS, PRESTIGE, STANDING } from '../../engine/src/data/index.js'
import { Game } from '../../engine/src/game.js'
import { cloneJson } from '../../engine/src/clone.js'
import { apply, isOver, legalActions, legalSideActions, newGame, run } from '../../engine/src/engine.js'
import { companyExpenses } from '../../engine/src/phases/revenue.js'
import { canSeeBlackmail } from '../../engine/src/phases/cards_state.js'
import { powerAward } from '../../engine/src/phases/final.js'
import type { Action, GameConfig, GameState, PlayerId } from '../../engine/src/types.js'
import { companyAndScoreText, companyHealth, exposures, failureDeltas, pastRevenues, resetLooks, revenueOutcome, scoreboard, stageOf } from '../src/agents/company_health.js'
import { agentObservation, tokenEstimate } from '../src/agents/view.js'
import { describeDecision } from '../src/agents/view_text.js'

const SCEN = ['1710', '1758', '1813', 'long_1710'] as const
const cfgFor = (i: number, crown = false): GameConfig =>
  crown ? { scenario: SCEN[i % 4]!, players: 3, seed: 7000 + i, crown: true, difficulty: 'normal' } : { scenario: SCEN[i % 4]!, players: 3 + (i % 4), seed: 5000 + i }

/** the answer that changes nothing in a Revenue phase: pass the fraud offer, take the loans, pay no dividends, no reroll / cancel */
function neutral(s: GameState, rng: () => number): Action {
  const o = legalActions(s)
  const pick = (f: (a: Action) => boolean) => o.find(f)
  return (
    pick((a) => a.type === 'pass_fraud') ??
    pick((a) => a.type === 'take_loans') ??
    pick((a) => a.type === 'pay_dividends' && Number(a.count) === 0) ??
    pick((a) => String(a.type).startsWith('pass_')) ??
    pick((a) => a.type === 'cancel_blackmail' && a.cancel === false) ??
    o[Math.floor(rng() * o.length)]!
  )
}

interface RevenueRun {
  standing: number
  debt: number
  loans: number
  failed: boolean
  /** Balance seen by Check Expectations (null when the Company failed before it) */
  balanceAfter: number | null
}
/** Play the rest of Revenue with "nothing else changes" answers and read the outcome from the Revenue-phase log (the Events phase may run on afterwards). */
function runRevenue(s0: GameState, seed: number): RevenueRun {
  let s = s0
  const rng = makeRng(seed)
  for (let i = 0; i < 40; i++) {
    if (s.phase !== 'revenue' || s.step === 'dividends' || s.step === 'done' || !s.pending) break
    s = apply(s, neutral(s, rng)).state
  }
  const mine = s.log.slice(s0.log.length).filter((e) => e.phase === 'revenue')
  let standing = s0.company.standing
  let loans = 0
  let balanceAfter: number | null = null
  let failed = false
  for (const e of mine) {
    let m = /^Standing (\d+)→(\d+)/.exec(e.text)
    if (m) standing = Number(m[2])
    m = /^The Company takes (\d+) emergency loan/.exec(e.text)
    if (m) loans += Number(m[1])
    m = /Balance £(\d+)/.exec(e.text)
    if (m && /^(Check Expectations|Expectations of)/.test(e.text)) balanceAfter = Number(m[1])
    if (e.text.startsWith('THE COMPANY HAS FAILED')) failed = true
  }
  return { standing, debt: Math.min(8, s0.company.debt + loans), loans, failed, balanceAfter }
}

describe('company health: the projection equals the engine\'s own Revenue (100 random games)', () => {
  it('at the start of every Revenue (Balance final), Standing, Debt, loans, Balance and failure equal the engine\'s outcome', () => {
    let atRevenue = 0
    let shaken = 0
    let withLoans = 0
    let withCalico = 0
    let royal = 0
    let failures = 0
    let fraudHolders = 0
    for (let g = 0; g < 100; g++) {
      const cfg = cfgFor(g)
      let s = newGame(cfg)
      const rng = makeRng(cfg.seed * 7 + 1)
      const seenRev = new Set<number>()
      for (let i = 0; i < 12000 && !isOver(s); i++) {
        const o = legalActions(s)
        if (!o.length) break
        const probe = (st: GameState, label: string) => {
          const seat = (st.pending?.player ?? 0) as PlayerId
          const h = companyHealth(st, seat)
          const nr = h.nextRevenue as Record<string, unknown>
          expect(nr, `${label} has a nextRevenue`).toBeTruthy()
          const ro = revenueOutcome(st, st.company.balance)
          const a = runRevenue(cloneJson(st), cfg.seed + i)
          expect(a.standing, `standing ${label}`).toBe(ro.standingAfter)
          expect(a.debt, `debt ${label}`).toBe(ro.debtAfter)
          expect(a.failed, `failed ${label}`).toBe(ro.fails)
          expect(a.loans, `loans ${label}`).toBe(ro.loans)
          if (a.balanceAfter !== null) expect(a.balanceAfter, `balance ${label}`).toBe(ro.balanceAfter)
          // the headline numbers of the block agree with the arithmetic
          expect((nr.expenses as { total: number }).total, label).toBe(companyExpenses(st).total)
          expect(nr.standingAfter, label).toBe(ro.standingAfter)
          expect(nr.loans ?? 0, label).toBe(ro.loans)
          if (ro.fails) expect(h.level, label).toBe('failing')
          if (ro.loans) withLoans++
          if (ro.calico) withCalico++
          if (ro.royalProtection) royal++
          if (ro.fails) failures++
          if (st.players.some((p) => p.blackmail.some((b) => b.id === 'bm_company_fraud'))) fraudHolders++
        }
        if (s.phase === 'revenue' && s.step === 'start' && !seenRev.has(s.turn)) {
          seenRev.add(s.turn)
          atRevenue++
          probe(s, `game ${g} turn ${s.turn} revenue ${cfg.scenario}`)
          // the same Revenue with the tracks, the Balance and the laws shaken up (every branch of the arithmetic: loans, Calico, Royal Protection, failure)
          for (let k = 0; k < 5; k++) {
            const t = cloneJson(s)
            t.company.balance = Math.floor(rng() * (k < 3 ? 25 : 60))
            t.company.standing = 1 + Math.floor(rng() * 7)
            t.company.debt = Math.floor(rng() * 9)
            t.company.passedLaws = t.company.passedLaws.filter((l) => !['law_calico_acts', 'law_royal_protection', 'law_company_aids_government', 'law_sepoy_recruitment'].includes(l))
            for (const l of ['law_calico_acts', 'law_royal_protection', 'law_company_aids_government', 'law_sepoy_recruitment']) if (rng() < 0.3) t.company.passedLaws.push(l)
            probe(t, `game ${g} turn ${s.turn} shaken ${k} balance ${t.company.balance} standing ${t.company.standing} debt ${t.company.debt} laws ${t.company.passedLaws.join(',')}`)
            shaken++
          }
        }
        try {
          s = apply(s, chooseAction(s, o, rng)).state
        } catch {
          s = apply(s, o[Math.floor(rng() * o.length)]!).state
        }
      }
    }
    console.log(`revenue replay: ${atRevenue} Revenue starts, ${shaken} shaken variants, ${withLoans} with loans, ${withCalico} with Calico Acts, ${royal} with Royal Protection, ${failures} failures, ${fraudHolders} with a Fraud card in play`)
    expect(atRevenue).toBeGreaterThan(100)
    expect(shaken).toBeGreaterThan(500)
    expect(withLoans).toBeGreaterThan(10)
  }, 600_000)

  it('Calico Acts, deregulation, Aids to Government and Royal Protection follow the engine\'s order', () => {
    const base = newGame({ scenario: '1758', players: 4, seed: 91 })
    const mk = (laws: string[], balance: number, standing: number, debt: number): GameState => {
      const s = cloneJson(base)
      s.company.passedLaws = laws
      s.company.balance = balance
      s.company.standing = standing
      s.company.debt = debt
      s.phase = 'revenue'
      s.step = 'start'
      s.pending = null
      return s
    }
    const ex = (s: GameState) => companyExpenses(s).total
    // Calico: floor(balance / 7) is taken first
    const a = mk(['law_calico_acts'], 40, 5, 2)
    expect(revenueOutcome(a, 40).calico).toBe(5)
    // loans: ceil(shortfall / 5); 3+ loans cost 2 Standing, then Expectations are missed too
    const b = mk([], 0, 5, 2)
    const ob = revenueOutcome(b, 0)
    expect(ob.loans).toBe(Math.ceil(ex(b) / 5))
    expect(ob.standingAfterLoans).toBe(5 - (ob.loans >= 3 ? 2 : 1))
    expect(ob.standingAfter).toBe(ob.standingAfterLoans - 1)
    expect(ob.balanceAfter).toBe(0)
    // Standing 1 + one loan = failure
    const c = mk([], 0, 1, 0)
    c.armies.bombay.pieces = []
    expect(revenueOutcome(c, ex(c) - 1).fails).toBe(true)
    // Aids to Government doubles the Debt interest
    const d = mk(['law_company_aids_government'], 50, 5, 3)
    expect(companyExpenses(d).debt).toBe(6)
    expect(revenueOutcome(d, 50).expenses.debt).toBe(6)
    // Royal Protection (Chairman seated): the alternative is reported
    const e = mk(['law_royal_protection'], 0, 4, 1)
    expect(revenueOutcome(e, 0).royalProtection).toEqual({ standingAfter: 3, fails: false })
  })
})

describe('company health: the block reads the situation', () => {
  const rev = (patch: (s: GameState) => void, seed = 12): GameState => {
    const s = cloneJson(newGame({ scenario: '1758', players: 4, seed }))
    s.regions[s.elephant.region].controlled = false
    if (s.elephant.facing) s.regions[s.elephant.facing].controlled = false
    s.phase = 'revenue'
    s.step = 'start'
    s.pending = null
    patch(s)
    return s
  }
  it('failing / danger / watch / safe', () => {
    const failing = rev((s) => {
      s.company.standing = 2
      s.company.balance = 0
    })
    const hf = companyHealth(failing, 0)
    expect(hf.level).toBe('failing')
    expect(hf.headline).toMatch(/FAILS/)
    expect(hf.standing.stepsToFailure).toBe(2)
    const safe = rev((s) => {
      s.company.standing = 6
      s.company.debt = 0
      s.company.balance = 99
    })
    expect(companyHealth(safe, 0).level).toBe('safe')
    const watch = rev((s) => {
      s.company.passedLaws = s.company.passedLaws.filter((l) => l !== 'law_calico_acts')
      s.company.standing = 4
      s.company.debt = 1
      s.company.balance = companyExpenses(s).total + 10
    })
    expect(companyHealth(watch, 0).level).toBe('watch')
    const danger = rev((s) => {
      s.company.standing = 3
      s.company.balance = 0
    })
    expect(['danger', 'failing']).toContain(companyHealth(danger, 0).level)
  })
  it('stage and the allocation: before the Chairman allocates, the Balance leaves and the block says what must be earned', () => {
    const s = cloneJson(newGame({ scenario: '1758', players: 4, seed: 3 }))
    s.phase = 'family'
    s.step = 'start'
    s.company.balance = 7
    s.company.standing = 4
    expect(stageOf(s)).toBe('before_allocation')
    const h = companyHealth(s, 0)
    const exp = companyExpenses(s).total
    expect(h.nextRevenue.mustEarn).toEqual({ noLoans: exp, keepStanding: exp + STANDING.expectations[4]! })
    s.phase = 'bonuses'
    expect(stageOf(s)).toBe('after_allocation')
    expect(companyHealth(s, 0).nextRevenue.balanceAtRevenue).toBe(7)
  })
  it('exposure: the failure-card deltas equal the engine\'s final scoring for every card', () => {
    let checked = 0
    const cards = new Set<string>()
    for (const [i, scen] of ['1710', '1758', '1710', '1758'].entries()) {
      let s = newGame({ scenario: scen as '1710', players: 4, seed: 300 + i })
      const rng = makeRng(17 + i)
      for (let k = 0; k < 6000 && !isOver(s) && !(s.turn >= 4 && s.phase === 'family'); k++) {
        const o = legalActions(s)
        if (!o.length) break
        s = apply(s, chooseAction(s, o, rng)).state
      }
      if (isOver(s) || s.companyFailed) continue
      const deltas = failureDeltas(s)
      for (let seed = 0; seed < 40; seed++) {
        const t = cloneJson(s)
        t.companyFailed = true
        t.rng.s = (t.rng.s + seed * 7919) >>> 0
        t.pending = null
        const before = t.players.map((p) => p.vp)
        const g = new Game(t)
        g.goto('final', 'start')
        run(g)
        const m = /Company failure card: (.+?) /.exec(t.log.map((e) => e.text).find((x) => x.startsWith('Company failure card')) ?? '')
        const card = FAILURE_CARDS.find((c) => t.log.some((e) => e.text.startsWith(`Company failure card: ${c.name}`) || (c.id === 'court_of_directors_blameless' && e.text.startsWith('Court of Directors Blameless!:'))))
        expect(card, `a failure card was drawn ${m?.[0]}`).toBeTruthy()
        cards.add(card!.id)
        // power award is not part of the failure items: take it out
        const pa = powerAward(s, s.turn)
        t.players.forEach((p, idx) => {
          const got = p.vp - before[idx]! - (pa.get(p.id) ?? 0)
          // other fixed items of final scoring (firms, retirements) do not exist in a non-deregulated failed game
          expect(got, `player ${idx} card ${card!.id} (${scen})`).toBe(deltas[card!.id]![idx])
          checked++
        })
      }
    }
    console.log(`failure deltas: ${checked} player results checked, cards seen ${[...cards].join(',')}`)
    expect(cards.size).toBeGreaterThanOrEqual(5)
  }, 120_000)
})

describe('trend from the log', () => {
  it('reads Balance, expenses, loans and Standing moves of past Revenues', () => {
    let s = newGame({ scenario: '1710', players: 4, seed: 41 })
    const rng = makeRng(8)
    for (let i = 0; i < 2500 && !isOver(s) && s.turn < 4; i++) {
      const o = legalActions(s)
      if (!o.length) break
      s = apply(s, chooseAction(s, o, rng)).state
    }
    const rows = pastRevenues(s)
    expect(rows.length).toBeGreaterThanOrEqual(1)
    for (const r of rows) {
      expect(r.expenses).toBeGreaterThan(0)
      expect(r.balance).toBeGreaterThanOrEqual(0)
    }
    const h = companyHealth(s, 0)
    if (s.phase !== 'final' && s.phase !== 'over') expect(Array.isArray(h.trend)).toBe(true)
  })
})

// ───────────────────────────── no leaks ─────────────────────────────
// (a compact copy of the forbidden-set harness of agents_view.test.ts)
const nameOfBm = (id: string): string => BLACKMAIL[id]!.name
function forbiddenFor(s: GameState, seat: PlayerId): { strings: Set<string>; soft: Set<string>; rng: string; orders: string[][] } {
  const strings = new Set<string>()
  const pub = new Set<string>()
  for (const id of s.company.passedLaws) pub.add(LAWS[id]!.name)
  for (const id of s.parliament.lawDiscard) pub.add(LAWS[id]!.name)
  if (s.parliament.current) pub.add(LAWS[s.parliament.current.lawId]!.name)
  const pd = s.pending
  if (pd?.kind === 'parl_law') for (const id of pd.data.revealed as string[]) pub.add(LAWS[id]!.name)
  if (pd?.kind === 'parl_old_ideas') for (const id of pd.data.candidates as string[]) pub.add(LAWS[id]!.name)
  for (const e of s.log) for (const l of Object.values(LAWS)) if (e.text.includes(l.name)) pub.add(l.name)
  for (const id of s.parliament.lawDeck) if (!pub.has(LAWS[id]!.name)) strings.add(LAWS[id]!.name)
  const hidden: string[] = []
  for (const id of s.prestigeDeck) if (BLACKMAIL[id]) hidden.push(id)
  for (const id of s.londonDisplay) if (BLACKMAIL[id] && !canSeeBlackmail(s, seat, id)) hidden.push(id)
  for (const p of s.players) for (const b of p.blackmail) if (!b.faceUp && !canSeeBlackmail(s, seat, b.id)) hidden.push(b.id)
  for (const id of hidden) {
    strings.add(nameOfBm(id))
    strings.add(id)
  }
  for (const id of EVENT_TILE_IDS) strings.add(id)
  for (const k of ['"rng"', '"ext"', '"aiDeck"', '"lawDeck"', '"stack"', '"memo"', '"held"', 'blackmailPool']) strings.add(k)
  for (const p of s.players) for (const b of p.blackmail) if (canSeeBlackmail(s, seat, b.id)) (strings.delete(nameOfBm(b.id)), strings.delete(b.id))
  for (const n of pub) strings.delete(n)
  for (const o of Object.values(OFFICE_DEFS)) strings.delete(o.name) // a law may share its name with an office
  // names that other cards' printed texts mention ("Reduced to 1 vote each if Masses Demand Franchise! passes") are only checked in their quoted form
  const soft = new Set<string>()
  for (const n of [...strings]) if (!n.startsWith('bm_') && !Object.values(BLACKMAIL).some((b) => b.name === n) && PRINTED.some((x) => x.includes(n))) (strings.delete(n), soft.add(n))
  return { soft, strings, rng: String(s.rng.s), orders: [s.parliament.lawDeck.map((id) => LAWS[id]!.name), s.events.stack, s.prestigeDeck] }
}
const PRINTED = [...Object.values(BLACKMAIL).map((b) => b.text), ...Object.values(PRESTIGE).map((p) => p.text), ...Object.values(LAWS).map((l) => l.text)].filter((t) => t.length > 12)
function assertClean(label: string, text0: string, f: ReturnType<typeof forbiddenFor>): void {
  // printed card texts mention other cards by name: not the deck leaking
  const text = PRINTED.reduce((t, p) => (t.includes(p) ? t.split(p).join('') : t), text0)
  for (const bad of f.strings) {
    const probe = text.split(`${bad} law`).join('').split(`${bad} Law`).join('')
    if (probe.includes(bad)) throw new Error(`LEAK (${label}): "${bad}" in ...${probe.slice(Math.max(0, probe.indexOf(bad) - 150), probe.indexOf(bad) + 80)}...`)
  }
  for (const n of f.soft) if (text.includes(`"${n}"`) || text.includes(`${n} (support`)) throw new Error(`LEAK (${label}): hidden card "${n}" named`)
  if (f.rng.length >= 7 && text.includes(f.rng)) throw new Error(`LEAK (${label}): rng`)
  for (const order of f.orders) {
    for (let i = 0; i + 2 < order.length; i++) {
      const trio = [order[i]!, order[i + 1]!, order[i + 2]!]
      if (new Set(trio).size < 3 || trio.some((x) => x.length < 4)) continue
      const a = text.indexOf(trio[0]!)
      if (a >= 0) {
        const b = text.indexOf(trio[1]!, a)
        const c = text.indexOf(trio[2]!, b)
        if (b >= 0 && c >= 0 && b - a < 200 && c - b < 200) throw new Error(`LEAK (${label}): a deck order`)
      }
    }
  }
}

describe('company health and scoreboard: no information leak, hidden variables do not change them', () => {
  it('the blocks pass the forbidden-string detector for every seat over bot games (all scenarios, Crown too)', () => {
    let views = 0
    for (let g = 0; g < 16; g++) {
      const cfg = cfgFor(g, g % 4 === 3)
      let s = newGame(cfg)
      const rng = makeRng(cfg.seed + 2)
      for (let i = 0; i < 3000 && !isOver(s); i++) {
        const o = legalActions(s)
        if (!o.length) break
        if (i % 17 === 0) {
          for (const p of s.players) {
            if (p.isCrown) continue
            const f = forbiddenFor(s, p.id)
            const text = JSON.stringify([companyHealth(s, p.id), scoreboard(s, p.id)]) + companyAndScoreText(s, p.id)
            assertClean(`seat ${p.id} game ${g} turn ${s.turn} ${s.phase}`, text, f)
            const dt = describeDecision(s, p.id, o, legalSideActions(s))
            assertClean(`decision seat ${p.id} game ${g}`, dt.text, f)
            views++
          }
        }
        s = apply(s, chooseAction(s, o, rng)).state
      }
    }
    console.log(`company blocks: ${views} seat views clean`)
    expect(views).toBeGreaterThan(200)
  }, 300_000)

  it('rng, deck orders and other seats\' blackmail identities do not change the blocks', () => {
    let compared = 0
    for (let g = 0; g < 6; g++) {
      const cfg = cfgFor(g)
      let s = newGame(cfg)
      const rng = makeRng(cfg.seed + 9)
      for (let i = 0; i < 2500 && !isOver(s); i++) {
        const o = legalActions(s)
        if (!o.length) break
        if (i % 40 === 0) {
          const t = cloneJson(s)
          t.rng.s = (t.rng.s ^ 0x5bd1e995) >>> 0
          t.parliament.lawDeck = [...t.parliament.lawDeck].reverse()
          t.events.stack = [...t.events.stack].reverse()
          t.prestigeDeck = [...t.prestigeDeck].reverse()
          for (const p of s.players) {
            expect(companyAndScoreText(t, p.id)).toBe(companyAndScoreText(s, p.id))
            expect(JSON.stringify(companyHealth(t, p.id))).toBe(JSON.stringify(companyHealth(s, p.id)))
            compared++
          }
        }
        s = apply(s, chooseAction(s, o, rng)).state
      }
    }
    expect(compared).toBeGreaterThan(50)
  }, 200_000)
})

describe('what a seat sees: the observation carries the Company and every family', () => {
  it('company, players, offices, armies, ships, health and scoreboard blocks are all there', () => {
    resetLooks()
    let s = newGame({ scenario: '1758', players: 4, seed: 61 })
    const rng = makeRng(2)
    for (let i = 0; i < 6000 && !isOver(s) && !(s.turn >= 4 && s.phase === 'hiring'); i++) {
      const o = legalActions(s)
      if (!o.length) break
      s = apply(s, chooseAction(s, o, rng)).state
    }
    const obs = agentObservation(s, 1)
    for (const k of ['balance', 'debtSpace', 'standingSpace', 'expectationAtRevenue', 'shareValueVp', 'totalShares']) expect(obs.company, k).toHaveProperty(k)
    expect(obs.game).toHaveProperty('turn')
    expect(obs.game).toHaveProperty('phase')
    for (const p of obs.players) for (const k of ['cash', 'vp', 'shares', 'power']) expect(p, k).toHaveProperty(k)
    expect(obs.offices.length).toBeGreaterThan(5)
    expect(obs.offices.some((o: { treasury?: number }) => o.treasury !== undefined)).toBe(true)
    expect(obs.armies).toHaveProperty('bombay')
    expect(obs.ships).toHaveProperty('zones')
    expect(obs.companyHealth.standing.expectationNow).toBe(obs.company.expectationAtRevenue)
    expect(obs.companyHealth.you).toHaveProperty('expectedSwingIfItFailsNowVp')
    expect(obs.scoreboard.rows.length).toBe(4)
    const row = obs.scoreboard.rows[0]
    for (const k of ['vp', 'cash', 'shares', 'ent', 'power', 'ifCompanyFails']) expect(row, k).toHaveProperty(k)
    const dt = describeDecision(s, s.pending?.player ?? 0, legalActions(s), legalSideActions(s))
    expect(dt.text.indexOf('COMPANY HEALTH')).toBeGreaterThan(-1)
    expect(dt.text.indexOf('COMPANY HEALTH')).toBeLessThan(dt.text.indexOf('YOUR DECISION') >= 0 ? dt.text.indexOf('YOUR DECISION') : 1e9)
    expect(dt.text).toContain('SCOREBOARD')
    expect(describeDecision(s, 0, legalActions(s), legalSideActions(s), { health: false }).text).not.toContain('COMPANY HEALTH')
  })

  it('VP movement since the last look is reported from an earlier look of the same seat', () => {
    resetLooks()
    let s = newGame({ scenario: '1710', players: 4, seed: 77 })
    const rng = makeRng(5)
    let sawMove = false
    for (let i = 0; i < 2500 && !isOver(s); i++) {
      const o = legalActions(s)
      if (!o.length) break
      if (i % 25 === 0) {
        const b = scoreboard(s, 0)
        if (b.rows.some((r: { moved?: number }) => r.moved)) sawMove = true
        // a second look at the same moment says the same
        expect(JSON.stringify(scoreboard(s, 0))).toBe(JSON.stringify(b))
      }
      s = apply(s, chooseAction(s, o, rng)).state
    }
    expect(sawMove).toBe(true)
  })

  it('size: the health block stays near 350 tokens and the scoreboard near 250', () => {
    const hs: number[] = []
    const bs: number[] = []
    for (let g = 0; g < 8; g++) {
      const cfg = cfgFor(g)
      let s = newGame(cfg)
      const rng = makeRng(cfg.seed)
      for (let i = 0; i < 3000 && !isOver(s); i++) {
        const o = legalActions(s)
        if (!o.length) break
        if (i % 30 === 0) {
          const ex = exposures(s)
          hs.push(tokenEstimate(JSON.stringify(companyHealth(s, 0, ex))))
          bs.push(tokenEstimate(JSON.stringify(scoreboard(s, 0, ex))) * (4 / s.players.length))
        }
        s = apply(s, chooseAction(s, o, rng)).state
      }
    }
    const q = (a: number[], p: number) => [...a].sort((x, y) => x - y)[Math.floor(a.length * p)]!
    console.log(`health tokens p50 ${q(hs, 0.5)} p90 ${q(hs, 0.9)} max ${q(hs, 1 - 1e-9)}; scoreboard per 4 seats p50 ${q(bs, 0.5)} p90 ${q(bs, 0.9)}`)
    expect(q(hs, 0.9)).toBeLessThan(520)
    expect(q(bs, 0.9)).toBeLessThan(400)
  }, 200_000)
})
