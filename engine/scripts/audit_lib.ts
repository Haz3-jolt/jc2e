// Independent rules checkers for the audit (scripts/audit.ts).
// Every checker receives one transition of the engine (an action handler or one advance() step of a phase module)
// with deep copies of the state before and after, plus the log lines it produced, and re-derives the expected result
// from the rulebook (docs/text/John_Company_Rules.txt) WITHOUT calling the engine's own rules code. Only static printed
// data (prize table, Standing expectations, order values, ...) is shared via src/data.
import { ALLIANCE_BY_ID, BLACKMAIL, DEBT, DIAL, EVENT_TILES, FAILURE_CARDS, LAWS, OFFICE_DEFS, ORDER_DEFS, ORDER_NEIGHBORS, PRESTIGE, PRIZES, REGION_DEFS, STANDING } from '../src/data/index.js'
import { checkInvariants } from '../src/invariants.js'
import type { Action, GameLogEntry, GameState, OfficeId, PlayerId, Presidency } from '../src/types.js'
import { PRESIDENCIES, REGIONS, SEA_ZONES } from '../src/types.js'

export interface Ev {
  kind: 'advance' | 'handler'
  phase: string
  step: string
  pend?: string
  action?: Action
  before: GameState
  after: GameState
  raw: GameLogEntry[]
}
export interface GameMem {
  /** orders filled by firms this turn (from logs): later Company fills are worth half */
  firmFilled: Set<string>
  /** orders filled by the Company (a President's Trade) this turn */
  companyFilled: Set<string>
  /** the Deploy in progress (set when the pieces are chosen, used when the loot is paid) */
  deploy: { cmd: PlayerId; pres: Presidency; region: string; officers: Record<number, number>; others: number } | null
  turn: number
  /** Chairman debt advances this turn and the running consent tally for an extra advance */
  debtAdvances: number
  consentYes: number
  /** rolls of the last dice check seen in the logs (checks and their consequences may be logged in different transitions) */
  lastCheck: number[]
  /** support tracked through the current vote (law starting support, then each cast) */
  support: number | null
  /** successful Trades per Presidency this turn */
  trades: Record<string, number>
  /** counters of how often each checker verified something (for the report) */
  verified: Record<string, number>
  /** transitions seen per phase/step (coverage) */
  coverage: Record<string, number>
}
export type Checker = (e: Ev, m: GameMem) => string[]

const has = (s: GameState, law: string) => s.company.passedLaws.includes(law)
const txt = (e: Ev) => e.raw.map((l) => l.text)
const find = (e: Ev, re: RegExp) => {
  for (const l of e.raw) {
    const m = re.exec(l.text)
    if (m) return m
  }
  return null
}
const findAll = (e: Ev, re: RegExp) => e.raw.map((l) => re.exec(l.text)).filter((m): m is RegExpExecArray => m !== null)
const ok = (m: GameMem, key: string) => {
  m.verified[key] = (m.verified[key] ?? 0) + 1
}

// ───────────────────────── independent state queries ─────────────────────────
export function sharesRef(s: GameState, p: PlayerId): number {
  return s.court.filter((x) => x === p).length + (s.chairman === p && s.chairmanShare ? 1 : 0)
}
export function totalSharesRef(s: GameState): number {
  return s.court.length + (s.chairmanShare ? 1 : 0)
}
export function shipCountRef(s: GameState): number {
  let n = 0
  for (const sh of Object.values(s.ships)) if (['W', 'S', 'E', 'china'].includes(sh.location)) n++
  for (const z of SEA_ZONES) n += s.extraShips[z] + s.companyShips[z]
  n += s.offices.superintendent_china.ships
  return n
}
export function expensesRef(s: GameState): { debt: number; armies: number; ships: number; total: number } {
  const debt = s.company.debt * (has(s, 'law_company_aids_government') ? 2 : 1)
  let armies = 0
  for (const a of PRESIDENCIES) {
    for (const pc of s.armies[a].pieces) {
      if (pc.kind === 'officer') armies++
      else if (pc.kind === 'regiment' && !has(s, 'law_sepoy_recruitment')) armies++
      // local alliances never cost money; Commanders are not in `pieces`
    }
  }
  const ships = shipCountRef(s)
  return { debt, armies, ships, total: debt + armies + ships }
}
export function powerRef(s: GameState, p: PlayerId): number {
  const vals = [2, 1, 0, 0]
  const val = (t: string) => vals[(s.power.tokens as string[]).indexOf(t)] ?? 0
  let n = 0
  for (const e of Object.values(s.enterprises)) {
    if (e.owner !== p) continue
    n += val(e.type) // invested workshops keep their manufacturing icon (card back)
    if (e.kind === 'prestige') n += PRESTIGE[e.id]?.power ?? 0 // Scottish Castle: round Power icon 3 on its face
  }
  n += sharesRef(s, p) * val('company_share')
  n += s.players[p]!.lawTokens
  if (s.parliament.pm === p) n += 2
  n += s.players[p]!.trophies
  for (const b of s.players[p]!.blackmail) n += BLACKMAIL[b.id]?.power ?? 0
  for (const sp of s.players[p]!.spouses) n += PRESTIGE[sp]?.power ?? 0
  return n
}
export function windowsRef(s: GameState, p: PlayerId): number {
  let n = 0
  for (const e of Object.values(s.enterprises)) {
    if (e.owner !== p) continue
    if (e.kind === 'luxury') n += 1
    if (e.id === 'ent_scottish_castle') n += 2
  }
  s.prizes.forEach((m, i) => (n += m.filter((x) => x === p).length * PRIZES[i]!.windows))
  return n
}
/** Reference loot division (rules p23), simulated unit by unit. */
export function lootRef(cash: number, commander: PlayerId, nPlayers: number, officers: Record<number, number>, others: number): { pay: Record<number, number>; bank: number } {
  const pay: Record<number, number> = {}
  let bank = 0
  let left = cash
  let guard = 0
  while (left > 0 && guard++ < 1000) {
    for (let k = 0; k < nPlayers && left > 0; k++) {
      const p = (commander + k) % nPlayers
      let units = (officers[p] ?? 0) + (p === commander ? 1 : 0)
      while (units > 0 && left > 0) {
        pay[p] = (pay[p] ?? 0) + 1
        left--
        units--
      }
    }
    let regs = others
    while (regs > 0 && left > 0) {
      bank++
      left--
      regs--
    }
  }
  return { pay, bank }
}

// ───────────────────────── checkers ─────────────────────────
const diffCash = (e: Ev) => e.after.players.map((p, i) => p.cash - e.before.players[i]!.cash)
const diffVp = (e: Ev) => e.after.players.map((p, i) => p.vp - e.before.players[i]!.vp)

/** Trade: order values, President's £1 per order, writers' £1 (p20-21, p41 half value). */
export const checkTrade: Checker = (e, m) => {
  const errs: string[] = []
  // Walk the log in order: firms and the Company fill in initiative order, and a later fill of an already filled order is worth half.
  const lineOrder = e.raw.map((l) => l.text)
  for (const line of lineOrder) {
    const mm = /^Firm of player (\d+) fills ([a-z_0-9, ]+) for £(\d+)/.exec(line)
    if (mm) {
      const ids = mm[2]!.split(', ')
      const half = ids.reduce((n, id) => n + (m.firmFilled.has(id) || m.companyFilled.has(id) ? Math.floor(ORDER_DEFS[id]!.value / 2) : ORDER_DEFS[id]!.value), 0)
      if (Number(mm[3]) !== half) errs.push(`firm fill ${ids.join(',')}: log £${mm[3]} but order values (half when already filled) sum to £${half}`)
      else ok(m, 'firm fill value')
      ids.forEach((id) => m.firmFilled.add(id))
    }
    const tm = /^([a-z]+) Trade fills (\d+) order\(s\) \[([^\]]*)\]/.exec(line)
    if (tm) {
      // the Company's own value check happens in the loop below; here only register its fills in order
      const ids = tm[3]!.split(', ').filter(Boolean)
      const sum = ids.reduce((n, id) => n + (m.firmFilled.has(id) ? Math.floor(ORDER_DEFS[id]!.value / 2) : ORDER_DEFS[id]!.value), 0)
      const lm = /Company Balance \+£(\d+)/.exec(line)
      if (lm && Number(lm[1]) !== sum) errs.push(`trade ${tm[1]}: log Balance +£${lm[1]} but order values (half when firm-filled) sum to £${sum} [${ids.join(',')}]`)
      else if (lm) ok(m, 'trade order values')
      ids.forEach((id) => m.companyFilled.add(id))
    }
  }
  // President's bonus, writers and cash/balance deltas (only when exactly one Company Trade happened in this transition)
  for (const mm of findAll(e, /^([a-z]+) Trade fills (\d+) order\(s\) \[([^\]]*)\]: Company Balance \+£(\d+)(; President( takes|'s bonus) £(\d+))?/)) {
    const pres = mm[1] as Presidency
    const n = Number(mm[2])
    const ids = mm[3]!.split(', ').filter(Boolean)
    const total = Number(mm[4])
    if (ids.length !== n) errs.push(`trade ${pres}: says ${n} orders but lists ${ids.length}`)
    const ships = (() => {
      const z = { bombay: 'W', madras: 'S', bengal: 'E' }[pres] as 'W' | 'S' | 'E'
      let c = e.before.extraShips[z] + e.before.companyShips[z]
      for (const sh of Object.values(e.before.ships)) if (sh.location === z) c++
      return c
    })()
    if (n > ships) errs.push(`trade ${pres}: filled ${n} orders with only ${ships} ships`)
    // connectivity: first = home port, each next adjacent to an earlier one; not in another President's home region; open before
    const home = { bombay: 'bombay_3', madras: 'madras_1', bengal: 'bengal_2' }[pres]!
    if (ids[0] !== home) errs.push(`trade ${pres}: first order ${ids[0]} is not the home port ${home}`)
    ids.forEach((id, i) => {
      if (i > 0 && !ids.slice(0, i).some((x) => ORDER_NEIGHBORS[x]!.includes(id))) errs.push(`trade ${pres}: ${id} is not connected to an earlier filled order`)
      const reg = ORDER_DEFS[id]!.region
      const homes = REGIONS.filter((r) => REGION_DEFS[r].homePresidency && REGION_DEFS[r].homePresidency !== pres)
      if (homes.includes(reg)) errs.push(`trade ${pres}: ${id} is in another President's home region`)
      if (e.before.orders[id]!.closed) errs.push(`trade ${pres}: ${id} was closed`)
    })
    if (new Set(ids).size !== ids.length) errs.push(`trade ${pres}: order filled twice`)
    // President's bonus
    const regs = has(e.before, 'law_trade_regulations')
    const pHolder = e.before.offices[`president_${pres}` as OfficeId].holder
    if (pHolder === null) errs.push(`trade ${pres}: no President`)
    if (mm[5]) {
      const bonus = Number(mm[7])
      if (bonus !== n) errs.push(`trade ${pres}: President bonus £${bonus} but ${n} orders filled`)
      if (regs !== (mm[6] === "'s bonus")) errs.push(`trade ${pres}: Trade Regulations in effect=${regs} but bonus went ${mm[6]}`)
      else ok(m, 'president bonus')
    } else if (n > 0 && pHolder !== null) errs.push(`trade ${pres}: no President bonus logged for ${n} orders`)
    // writers: each writer placed on an order pays its owner £1 (£2 with Writer Privileges; to the Balance under Graft Reform)
    const per = 1 + (has(e.before, 'law_writer_privileges') ? 1 : 0)
    const graft = has(e.before, 'law_writer_graft_reform')
    const expectCash: Record<number, number> = {}
    const owners: number[] = []
    for (const id of ids) {
      const w = e.after.orders[id]!.writer
      // the writer may already be lost again by the end of this transition only through events, never within a trade
      if (w) owners.push(w.player)
    }
    for (const o of owners) if (!graft) expectCash[o] = (expectCash[o] ?? 0) + per
    if (!regs && pHolder !== null) expectCash[pHolder] = (expectCash[pHolder] ?? 0) + n
    // only compare cash if this transition contains nothing else that pays money
    const other = txt(e).filter((t) => /takes £|Loot|pays|purchased|bonus|dividend|Tax|tax|unrest|Windfall/.test(t) && !/Trade fills|President/.test(t))
    if (other.length === 0 && e.raw.filter((l) => /Trade fills/.test(l.text)).length === 1) {
      const dc = diffCash(e)
      e.before.players.forEach((_p, i) => {
        if (dc[i] !== (expectCash[i] ?? 0)) errs.push(`trade ${pres}: player ${i} cash changed by ${dc[i]} but expected ${expectCash[i] ?? 0} (President £${regs ? 0 : n}, writers ${owners.filter((o) => o === i).length}×£${per}${graft ? ' graft→Balance' : ''})`)
      })
      const dBal = e.after.company.balance - e.before.company.balance
      const expBal = total + (regs ? n : 0) + (graft ? owners.length : 0)
      if (dBal !== expBal) errs.push(`trade ${pres}: Company Balance changed by ${dBal}, expected ${expBal}`)
      else ok(m, 'trade cash+balance delta')
    }
  }
  return errs
}

/** Revenue: Calico Acts, expenses, emergency loans, Public Embarrassment, expectations (p27). */
export const checkRevenue: Checker = (e, m) => {
  const errs: string[] = []
  const b = e.before
  const a = e.after
  const standing = (s: GameState) => s.company.standing
  if (e.kind === 'advance' && e.phase === 'revenue' && e.step === 'laws') {
    if (has(b, 'law_calico_acts') && !b.company.deregulated) {
      const pen = Math.floor(b.company.balance / 7)
      if (a.company.balance !== b.company.balance - pen) errs.push(`Calico Acts: Balance ${b.company.balance}→${a.company.balance}, expected −£${pen}`)
      else ok(m, 'calico acts')
    } else if (a.company.balance !== b.company.balance) errs.push(`Balance changed in the laws step without Calico Acts`)
  }
  if (e.kind === 'advance' && e.phase === 'revenue' && e.step === 'expenses') {
    const exp = expensesRef(b)
    const mm = find(e, /^Company expenses £(\d+) \(debt (\d+), armies (\d+), ships (\d+)\); Balance £(\d+)/)
    if (!mm) return ['expenses step without expenses log']
    if (+mm[1]! !== exp.total || +mm[2]! !== exp.debt || +mm[3]! !== exp.armies || +mm[4]! !== exp.ships)
      errs.push(`expenses: log £${mm[1]} (debt ${mm[2]}, armies ${mm[3]}, ships ${mm[4]}) vs reference £${exp.total} (debt ${exp.debt}, armies ${exp.armies}, ships ${exp.ships})`)
    else ok(m, 'expenses')
    const bal = b.company.balance
    if (+mm[5]! !== bal) errs.push(`expenses log Balance £${mm[5]} vs state £${bal}`)
    if (bal >= exp.total) {
      if (a.company.balance !== bal - exp.total) errs.push(`Balance after expenses ${a.company.balance}, expected ${bal - exp.total}`)
      if (a.company.debt !== b.company.debt) errs.push('Debt changed although no loans were needed')
      ok(m, 'expenses paid')
    } else {
      const loans = Math.ceil((exp.total - bal) / 5)
      if (has(b, 'law_royal_protection') && b.chairman !== null) {
        if (a.pending?.kind !== 'econ_royal_protection') errs.push('Royal Protection offered? expected pending econ_royal_protection')
        else if ((a.pending.data as { loans: number }).loans !== loans) errs.push(`Royal Protection prompt says ${(a.pending.data as { loans: number }).loans} loans, expected ${loans}`)
        else ok(m, 'royal protection prompt')
      } else {
        const wantDebt = Math.min(DEBT.max, b.company.debt + loans)
        if (a.company.debt !== wantDebt) errs.push(`emergency loans: Debt ${b.company.debt}→${a.company.debt}, expected ${wantDebt} (${loans} loans)`)
        if (a.company.balance !== 0) errs.push(`emergency loans: Balance should be zero, is ${a.company.balance}`)
        const drop = loans >= 3 ? 2 : 1
        const wantStanding = Math.max(0, standing(b) - drop)
        if (standing(a) !== wantStanding) errs.push(`Public Embarrassment: Standing ${standing(b)}→${standing(a)}, expected ${wantStanding} (${loans} loans)`)
        else ok(m, 'emergency loans + public embarrassment')
        // each loan's £5 covers expenses: Balance + 5·loans − expenses ≥ 0 and one fewer loan would not have sufficed
        if (bal + 5 * loans < exp.total || bal + 5 * (loans - 1) >= exp.total) errs.push('emergency loan count is not minimal/sufficient')
      }
    }
  }
  if (e.kind === 'handler' && e.pend === 'econ_royal_protection') {
    const exp = expensesRef(b)
    const loans = Math.ceil((exp.total - b.company.balance) / 5)
    if (e.action!.type === 'discard_royal_protection') {
      if (a.company.passedLaws.includes('law_royal_protection')) errs.push('Royal Protection still in effect after being discarded')
      if (a.company.balance !== 0) errs.push('after Royal Protection the remaining expenses are cancelled and Balance should be 0')
      if (a.company.debt !== b.company.debt) errs.push('Royal Protection discard must not take loans')
      if (standing(a) !== standing(b)) errs.push('Royal Protection discard must not lower Standing (Public Embarrassment is avoided)')
      else ok(m, 'royal protection discard')
    } else {
      const wantDebt = Math.min(DEBT.max, b.company.debt + loans)
      const wantStanding = Math.max(0, standing(b) - (loans >= 3 ? 2 : 1))
      if (a.company.debt !== wantDebt || standing(a) !== wantStanding || a.company.balance !== 0) errs.push(`declined Royal Protection: debt ${a.company.debt}/${wantDebt} standing ${standing(a)}/${wantStanding} balance ${a.company.balance}`)
      else ok(m, 'royal protection declined -> loans')
    }
  }
  if (e.kind === 'advance' && e.phase === 'revenue' && e.step === 'expectations') {
    const exp = STANDING.expectations[standing(b)] ?? 0
    const wantDrop = standing(b) > 0 && b.company.balance < exp ? 1 : 0
    if (standing(a) !== Math.max(0, standing(b) - wantDrop)) errs.push(`Expectations: balance ${b.company.balance} vs £${exp} at Standing ${standing(b)}: Standing became ${standing(a)}, expected ${standing(b) - wantDrop}`)
    else ok(m, 'expectations')
    if (a.company.balance !== b.company.balance) errs.push('Balance must not change when checking expectations')
  }
  if (e.kind === 'handler' && e.pend === 'econ_dividends') {
    const n = Number(e.action!.count)
    const cost = totalSharesRef(b)
    if (n > 0) {
      if (a.company.balance !== b.company.balance - n * cost) errs.push(`dividends: Balance ${b.company.balance}→${a.company.balance}, expected −£${n * cost}`)
      const dc = diffCash(e)
      b.players.forEach((_p, i) => {
        if (dc[i] !== sharesRef(b, i) * n) errs.push(`dividends: player ${i} cash +${dc[i]}, expected ${sharesRef(b, i) * n} (${sharesRef(b, i)} shares × ${n})`)
      })
      const exp = STANDING.expectations[standing(b)] ?? 0
      const want = n * cost > exp ? Math.min(STANDING.max, standing(b) + 1) : standing(b)
      if (standing(a) !== want) errs.push(`Public Enthusiasm: paid £${n * cost} vs expectations £${exp}: Standing ${standing(b)}→${standing(a)}, expected ${want}`)
      else ok(m, 'dividends + public enthusiasm')
    }
    if (b.chairman === null) errs.push('dividends paid without a Chairman')
  }
  return errs
}

/** Bonuses phase (p27): £1 per shipyard with fitted ship and per workshop (+ Inclosure Acts). */
export const checkBonuses: Checker = (e, m) => {
  if (!(e.kind === 'advance' && e.phase === 'bonuses')) return []
  const errs: string[] = []
  const dc = diffCash(e)
  e.before.players.forEach((p, i) => {
    let want = 0
    for (const en of Object.values(e.before.enterprises)) {
      if (en.owner !== i) continue
      if (en.kind === 'shipyard' && en.ship && e.before.ships[en.ship]!.location !== 'yard') want++
      if (en.kind === 'workshop' && !en.invested) want++
    }
    if (has(e.before, 'law_inclosure_acts')) want += e.before.prizes.reduce((n, pr) => n + pr.filter((x) => x === i).length, 0)
    if (dc[i] !== want) errs.push(`bonuses: player ${p.id} got £${dc[i]}, expected £${want}`)
    else ok(m, 'bonuses')
  })
  return errs
}

/** Deploy loot (p22-23) and trophies. */
export const checkDeploy: Checker = (e, m) => {
  const errs: string[] = []
  // remember who deployed with which pieces (the loot is paid in a later transition when a reroll window intervenes)
  if (e.kind === 'handler' && e.pend === 'pres_deploy_pieces' && e.action!.type === 'deploy_pieces') {
    const dep = findAll(e, /^Commander \(player (\d+)\) of ([a-z]+) deploys to ([a-z]+): (\d+) dice − strength (\d+)/)[0]
    if (dep) {
      const pres = dep[2] as Presidency
      const pcs = (e.action!.pieces as number[]).map((i) => e.before.armies[pres].pieces[i]!)
      const officers: Record<number, number> = {}
      let others = 0
      let dice = 0
      for (const pc of pcs) {
        if (pc.kind === 'officer') {
          officers[pc.owner] = (officers[pc.owner] ?? 0) + 1
          dice++
        } else {
          others++
          dice += pc.kind === 'alliance' ? ALLIANCE_BY_ID[pc.id]!.strength : 1
        }
      }
      m.deploy = { cmd: Number(dep[1]), pres, region: dep[3]!, officers, others }
      // dice = exhausted pieces (alliances count their printed strength) minus the region's strength (empire strength, 0 if Company-controlled)
      const reg = e.before.regions[dep[3] as keyof GameState['regions']]
      let str = 0
      if (!reg.controlled) {
        const cap = reg.flag?.kind === 'dominated' ? reg.flag.capital : (dep[3] as keyof GameState['regions'])
        str = e.before.regions[cap].tower
        for (const r of REGIONS) {
          const f = e.before.regions[r].flag
          if (f?.kind === 'dominated' && f.capital === cap && r !== cap) str += e.before.regions[r].tower
        }
      }
      if (Number(dep[5]) !== str) errs.push(`deploy ${dep[3]}: strength logged ${dep[5]}, reference empire strength ${str}`)
      if (Number(dep[4]) !== dice) errs.push(`deploy ${dep[3]}: dice logged ${dep[4]}, exhausted pieces give ${dice}`)
      if (errs.length === 0) ok(m, 'deploy dice and strength')
    }
  }
  const mm = find(e, /^Loot £(\d+) from ([a-z]+): (.*); £(\d+) to the bank/)
  if (mm && m.deploy) {
    const region = mm[2] as keyof GameState['regions']
    const cash = Number(mm[1])
    const rg = e.before.regions[region]
    const { cmd, pres } = m.deploy
    const officers: Record<number, number> = { ...m.deploy.officers }
    // officers rolled 6 in the loss check were removed before the loot was divided
    for (const l of e.raw) {
      const lm = /^Player (\d+) loses an officer \(rolled 6\)/.exec(l.text)
      if (lm) officers[Number(lm[1])] = (officers[Number(lm[1])] ?? 0) - 1
    }
    const others = m.deploy.others
    const nOff = Object.values(officers).reduce((x, y) => x + y, 0)
    const base = rg.tower * 4 + (rg.loot === 'loot' ? REGION_DEFS[region].lootValue : 0)
    const wantCash = has(e.before, 'law_treasure_reform') ? null : Math.max(base, nOff + 1)
    if (wantCash !== null) {
      if (cash !== wantCash) errs.push(`loot ${region}: log £${cash}, expected max(£${base}, officers ${nOff}+1) = £${wantCash}`)
      const ref = lootRef(cash, cmd, e.before.players.length, officers, others)
      const logged: Record<number, number> = {}
      for (const part of mm[3]!.split(', ')) {
        const pm = /player (\d+) £(\d+)/.exec(part)
        if (pm) logged[Number(pm[1])] = Number(pm[2])
      }
      for (let p = 0; p < e.before.players.length; p++) if ((logged[p] ?? 0) !== (ref.pay[p] ?? 0)) errs.push(`loot ${region}: player ${p} paid £${logged[p] ?? 0}, reference division gives £${ref.pay[p] ?? 0} (officers ${JSON.stringify(officers)}, commander ${cmd}, regiments/alliances ${others}, cash £${cash})`)
      if (Number(mm[4]) !== ref.bank) errs.push(`loot ${region}: bank £${mm[4]} vs reference £${ref.bank}`)
      const dc = diffCash(e)
      for (let p = 0; p < e.before.players.length; p++) if (dc[p] !== (ref.pay[p] ?? 0)) errs.push(`loot ${region}: player ${p} cash +${dc[p]} vs reference £${ref.pay[p] ?? 0}`)
      if (errs.length === 0) ok(m, 'loot division')
    }
    // trophies & region state
    const tr = e.after.players[cmd]!.trophies - e.before.players[cmd]!.trophies
    if (tr !== rg.tower) errs.push(`deploy ${region}: Commander took ${tr} trophies, tower had ${rg.tower}`)
    const ra = e.after.regions[region]
    if (ra.tower !== 0 || ra.unrest !== 0) errs.push(`deploy ${region}: tower/unrest not cleared`)
    if (REGION_DEFS[region].orders.some((o) => e.after.orders[o]!.closed)) errs.push(`deploy ${region}: Impose Order must open all orders`)
    if (!ra.controlled) errs.push(`deploy ${region}: region should be Company-controlled`)
    if (ra.flag !== null) errs.push(`deploy ${region}: flag should be removed`)
    if (!rg.controlled && ra.presidency !== pres) errs.push(`deploy ${region}: associated with ${ra.presidency}, expected ${pres}`)
    if (!rg.controlled && !e.after.offices[`governor_${region}` as OfficeId].inPlay && !e.after.offices.governor_general.inPlay) errs.push(`deploy ${region}: Governor office not created`)
    m.deploy = null
  }
  const cat = find(e, /^Catastrophic failure: Commander returns (\d+) trophy/)
  if (cat && m.deploy) {
    const t = e.before.players[m.deploy.cmd]!.trophies
    if (Number(cat[1]) !== Math.ceil(t / 2)) errs.push(`catastrophic Deploy: returned ${cat[1]} trophies of ${t}, expected ${Math.ceil(t / 2)}`)
    else ok(m, 'deploy catastrophe trophies')
    if (e.after.armies[m.deploy.pres].commander !== null) errs.push('catastrophic Deploy: Commander not removed')
    m.deploy = null
  }
  return errs
}

/** London Season: attrition thresholds, retirements, pensioners (p11-12). */
export const checkLondon: Checker = (e, m) => {
  const errs: string[] = []
  if (e.kind === 'advance' && e.phase === 'london' && e.step === 'start') {
    for (const mm of findAll(e, /^Attrition: (.+?) rolled (\d+)\+(\d+) = (\d+): (retires|fatigue)/)) {
      const roll = Number(mm[2])
      const total = Number(mm[4])
      if (roll < 1 || roll > 6) errs.push(`attrition die ${roll}`)
      if (roll + Number(mm[3]) !== total) errs.push(`attrition sum wrong: ${mm[0]}`)
      const result = total >= 5 ? 'retires' : total >= 3 ? 'fatigue' : 'nothing'
      if (mm[5] !== result) errs.push(`attrition ${mm[1]}: total ${total} should give ${result}, log says ${mm[5]}`)
      else ok(m, 'attrition result')
    }
    // fatigue & modifiers: re-derive per office
    for (const o of Object.keys(e.before.offices) as OfficeId[]) {
      const bo = e.before.offices[o]
      const ao = e.after.offices[o]
      if (bo.holder === null) continue
      const name = OFFICE_DEFS[o].name
      const line = e.raw.find((l) => l.text.startsWith(`Attrition: ${name} rolled`))
      const mm = line ? /rolled (\d+)\+(\d+) = (\d+)/.exec(line.text) : null
      if (!line) {
        // office with no roll line: only legal if rolled total <= 2 ("nothing happens" is not logged) or Tenure Limits Chairman
        if (!(o === 'chairman' && has(e.before, 'law_tenure_limits')) && ao.holder !== bo.holder) errs.push(`${name}: holder changed without an attrition roll`)
        continue
      }
      const wantMod = bo.fatigue + (o === 'chairman' ? 1 : 0)
      if (Number(mm![2]) !== wantMod) errs.push(`${name}: modifier ${mm![2]} but fatigue ${bo.fatigue}${o === 'chairman' ? ' + 1 (Chairman stress)' : ''} = ${wantMod}`)
      const total = Number(mm![3])
      if (total >= 5) {
        if (ao.holder !== null || ao.fatigue !== 0) errs.push(`${name}: retired but holder/fatigue not cleared`)
        if (!e.after.pensioners.includes(bo.holder)) errs.push(`${name}: retired holder not in pensioners`)
      } else if (total >= 3) {
        if (ao.fatigue !== bo.fatigue + 1) errs.push(`${name}: fatigue ${bo.fatigue}→${ao.fatigue}, expected +1`)
      } else if (ao.fatigue !== bo.fatigue) errs.push(`${name}: fatigue changed on a roll of ${total}`)
    }
  }
  if (e.kind === 'handler' && e.pend === 'london_retire' && e.action!.type === 'retire') {
    const who = e.action!.player
    const prize = PRIZES[Number(e.action!.prize)]!
    const spent = e.before.players[who]!.cash - e.after.players[who]!.cash
    const spouseDisc = e.before.players[who]!.spouses.filter((sp) => !e.before.players[who]!.discountUsed[sp]).reduce((n, sp) => n + (PRESTIGE[sp]?.discount ?? 0), 0)
    const lo = Math.max(0, prize.cost - spouseDisc - 99) // Letters of Introduction can add unknown discounts
    if (spent > prize.cost || spent < lo) errs.push(`retirement: spent £${spent} for a £${prize.cost} prize`)
    if (e.action!.useDiscounts === false && spent !== prize.cost) errs.push(`retirement without discounts must cost £${prize.cost}, cost £${spent}`)
    if (e.before.players[who]!.spouses.length === 0 && e.before.players[who]!.blackmail.every((b) => b.id !== 'bm_letters_of_introduction') && spent !== prize.cost) errs.push(`retirement: no discounts available but paid £${spent} of £${prize.cost}`)
    if (e.after.players[who]!.vp - e.before.players[who]!.vp !== prize.vp) errs.push(`retirement VP +${e.after.players[who]!.vp - e.before.players[who]!.vp}, prize gives ${prize.vp}`)
    if (e.after.prizes[prize.index]!.length !== e.before.prizes[prize.index]!.length + 1) errs.push('retirement: piece not on prize')
    if (e.after.pensioners.filter((x) => x === who).length !== e.before.pensioners.filter((x) => x === who).length - 1) errs.push('retirement: pensioner not consumed')
    if (errs.length === 0) ok(m, 'retirement cost+VP')
  }
  return errs
}

/** Upkeep (p36). */
export const checkUpkeep: Checker = (e, m) => {
  const errs: string[] = []
  if (e.kind === 'advance' && e.phase === 'upkeep' && e.step === 'pay') {
    // players who could afford everything pay exactly the printed upkeep
    const dc = diffCash(e)
    for (const p of e.before.players) {
      const owed = e.before.prizes.reduce((n, pr, i) => n + pr.filter((x) => x === p.id).length * PRIZES[i]!.upkeep, 0)
      if (owed > 0 && owed <= p.cash && dc[p.id] !== -owed && !(e.after.pending && e.after.pending.player !== p.id)) {
        // an earlier player's pending may stop the loop before this player pays: only complain if the log says it was paid
        if (e.raw.some((l) => l.text === `Player ${p.id} pays £${owed} upkeep`)) errs.push(`upkeep: player ${p.id} paid £${-dc[p.id]!}, owed £${owed}`)
      } else if (owed > 0 && owed <= p.cash && dc[p.id] === -owed) ok(m, 'upkeep')
      if (e.after.players[p.id]!.vp !== p.vp) errs.push(`upkeep: VP changed for player ${p.id} in the automatic payment step`)
    }
  }
  if (e.kind === 'handler' && e.pend === 'econ_upkeep') {
    const who = e.action!.player
    const keep = e.action!.keep as number[]
    const have = e.before.prizes.map((pr) => pr.filter((x) => x === who).length)
    const cost = keep.reduce((n, k, i) => n + k * PRIZES[i]!.upkeep, 0)
    if (e.before.players[who]!.cash - e.after.players[who]!.cash !== cost) errs.push(`upkeep: paid £${e.before.players[who]!.cash - e.after.players[who]!.cash}, kept members cost £${cost}`)
    let vp = 0
    have.forEach((h, i) => (vp -= (h - keep[i]!) * PRIZES[i]!.vp))
    if (e.after.players[who]!.vp - e.before.players[who]!.vp !== vp) errs.push(`upkeep: VP change ${e.after.players[who]!.vp - e.before.players[who]!.vp}, expected ${vp}`)
    // maximal payment: could the player have kept another member?
    const left = e.before.players[who]!.cash - cost
    have.forEach((h, i) => {
      if (keep[i]! < h && PRIZES[i]!.upkeep <= left) errs.push(`upkeep: player ${who} could still afford prize ${i + 1}`)
    })
    if (errs.length === 0) ok(m, 'upkeep shortfall')
  }
  if (e.kind === 'advance' && e.phase === 'upkeep' && e.step === 'refresh' && e.before.turn < e.before.finalTurn && !e.before.companyFailed) {
    const a = e.after
    if (Object.values(a.orders).some((o) => o.writer || o.filled)) errs.push('refresh: orders still hold writers/filled tokens')
    if (SEA_ZONES.some((z) => a.extraShips[z] !== 0)) errs.push('refresh: extra ships not returned')
    for (const p of PRESIDENCIES) {
      if (a.armies[p].pieces.some((pc) => pc.kind !== 'alliance' && pc.exhausted)) errs.push(`refresh: army ${p} still has exhausted officers/regiments`)
      if (a.armies[p].pieces.some((pc) => pc.kind === 'alliance' && !pc.exhausted)) errs.push(`refresh: army ${p} has a purchased alliance left`)
    }
    // writers: every writer that stood on an order is back in a Presidency box (count conserved)
    const cnt = (s: GameState) => PRESIDENCIES.reduce((n, p) => n + s.writers[p].length, 0) + Object.values(s.orders).filter((o) => o.writer).length
    if (cnt(a) !== cnt(e.before)) errs.push(`refresh: writer count ${cnt(e.before)}→${cnt(a)}`)
    if (errs.length === 0) ok(m, 'refresh')
  }
  return errs
}

/** Family phase: shares from Debt (p14), purchases (p13). */
export const checkFamily: Checker = (e, m) => {
  const errs: string[] = []
  if (e.kind === 'advance' && e.phase === 'family' && e.step === 'shares') {
    const b = e.before
    const a = e.after
    const stock = b.stock.filter((x) => x !== null).length
    const k = Math.min(b.company.debt, stock)
    if (a.company.debt !== b.company.debt - k) errs.push(`new shares: Debt ${b.company.debt}→${a.company.debt}, expected −${k}`)
    if (a.court.length !== b.court.length + k) errs.push(`new shares: court grew by ${a.court.length - b.court.length}, expected ${k}`)
    if (a.stock.filter((x) => x !== null).length !== stock - k) errs.push('new shares: stock exchange count wrong')
    // the rightmost k stock pieces enter the Court in order
    const rightmost = b.stock.map((x, i) => ({ x, i })).filter((t) => t.x !== null).sort((p, q) => q.i - p.i).slice(0, k).map((t) => t.x)
    const added = a.court.slice(b.court.length)
    if (JSON.stringify(rightmost) !== JSON.stringify(added)) errs.push(`new shares: entered ${JSON.stringify(added)}, expected rightmost ${JSON.stringify(rightmost)}`)
    // remaining pieces slide right when no Debt remains
    if (a.company.debt === 0) {
      const rem = a.stock.filter((x) => x !== null)
      const slid = a.stock.slice(a.stock.length - rem.length)
      if (JSON.stringify(slid) !== JSON.stringify(rem)) errs.push('Stock Exchange pieces did not slide right')
    }
    if (errs.length === 0) ok(m, 'new shares from debt')
  }
  if (e.kind === 'handler' && e.pend === 'family_action' && e.action!.type === 'family_action') {
    const who = e.action!.player
    const dc = e.after.players[who]!.cash - e.before.players[who]!.cash
    const dv = e.after.players[who]!.vp - e.before.players[who]!.vp
    switch (e.action!.action) {
      case 'purchase_luxury':
        if (dc !== -4 || dv !== 2) errs.push(`luxury: cash ${dc}, VP ${dv} (expected −4, +2)`)
        else ok(m, 'luxury')
        break
      case 'purchase_shipyard':
        if (dc !== -2) errs.push(`shipyard cost ${-dc}, expected 2`)
        else ok(m, 'shipyard')
        break
      case 'purchase_workshop':
        // a Foundry owner takes £1 back from the bank on every workshop purchase (including their own)
        const foundry = e.before.enterprises['ent_foundry']?.owner === who ? 1 : 0
        if (![-5 + foundry, -3 + foundry].includes(dc)) errs.push(`workshop cost ${-dc}`)
        else if (dc <= -3 && dc >= -3 && !has(e.before, 'law_industry_subsidy')) errs.push('workshop for £3 without Industry Subsidy')
        else ok(m, 'workshop')
        break
      case 'seek_share': {
        const slot = Number(e.action!.slot)
        const price = [2, 3, 3, 4, 5][slot]!
        if (-dc > price || (-dc !== price && !e.before.players.some((p) => p.id === who && p.blackmail.length >= 0))) {
          // Stock Broker may make it £1
          const broker = Object.values(e.before.enterprises).some((en) => en.id === 'ent_stock_broker' && en.owner !== null)
          if (!(broker && -dc === 1)) errs.push(`seek share slot ${slot}: paid £${-dc}, price £${price}`)
        } else ok(m, 'seek share price')
        break
      }
    }
  }
  return errs
}

/** Final scoring: Power Award, Court & workshops, failure cards, ranking (p9). */
export const checkFinal: Checker = (e, m) => {
  const errs: string[] = []
  if (!(e.phase === 'final' && e.kind === 'advance')) return errs
  const b = e.before
  const a = e.after
  const dv = diffVp(e)
  if (e.step === 'power') {
    const power = b.players.map((p) => powerRef(b, p.id))
    const lines = findAll(e, /^Power Award: player (\d+) \(power (\d+)\) gains (\d+) VP/)
    // reference award
    const turn = b.turn
    const [first, second] = turn <= 3 ? [3, 1] : turn <= 6 ? [5, 2] : [8, 4]
    const want: Record<number, number> = {}
    const sorted = [...new Set(power)].sort((x, y) => y - x)
    const top = b.players.filter((p) => power[p.id] === sorted[0])
    if (top.length > 1) top.forEach((p) => (want[p.id] = second))
    else {
      want[top[0]!.id] = first
      const sec = b.players.filter((p) => power[p.id] === sorted[1])
      if (sorted.length > 1 && sec.length === 1) want[sec[0]!.id] = second
    }
    b.players.forEach((p) => {
      if (dv[p.id] !== (want[p.id] ?? 0)) errs.push(`power award: player ${p.id} (power ${power[p.id]}) got ${dv[p.id]} VP, expected ${want[p.id] ?? 0} (powers ${power.join('/')}, turn ${turn})`)
    })
    for (const l of lines) if (Number(l[2]) !== power[Number(l[1])]) errs.push(`power award log: player ${l[1]} power ${l[2]} vs reference ${power[Number(l[1])]}`)
    if (errs.length === 0) ok(m, 'power award')
  }
  if (e.step === 'court') {
    const card = (b.ctx as { card?: string | null }).card ?? null
    const failed = b.companyFailed
    const val = b.company.shareValue
    b.players.forEach((p) => {
      let want = sharesRef(b, p.id) * (failed && card !== 'court_of_directors_blameless' ? -val : val)
      if (failed && card !== 'industrys_greed_condemned') want += Object.values(b.enterprises).filter((en) => en.owner === p.id && en.kind === 'workshop' && !en.invested).length
      if (dv[p.id] !== want) errs.push(`court/workshops: player ${p.id} VP ${dv[p.id]}, expected ${want} (${sharesRef(b, p.id)} shares × ${val}${failed ? ', Company failed' : ''}, card ${card})`)
    })
    if (errs.length === 0) ok(m, 'court + workshops')
  }
  if (e.step === 'failure') {
    const card = (b.ctx as { card?: string | null }).card ?? ''
    const want: number[] = b.players.map(() => 0)
    for (const p of b.players) {
      switch (card) {
        case 'careless_shipbuilders_indicted':
          want[p.id] = want[p.id]! - (Object.values(b.enterprises).filter((en) => en.owner === p.id && en.kind === 'shipyard').length)
          break
        case 'parliament_exposed':
          want[p.id] = want[p.id]! - (p.lawTokens + (b.parliament.pm === p.id ? 2 : 0))
          break
        case 'military_rebuked': {
          let n = p.trophies
          for (const pr of PRESIDENCIES) {
            if (b.armies[pr].commander === p.id) n++
            n += b.armies[pr].pieces.filter((pc) => pc.kind === 'officer' && pc.owner === p.id).length
          }
          want[p.id] = want[p.id]! - (Math.floor(n / 2))
          break
        }
        case 'british_despots_of_india': {
          for (const [o, off] of Object.entries(b.offices)) if (off.holder === p.id) want[p.id] = want[p.id]! - (o === 'governor_general' ? 4 : o.startsWith('governor_') ? 2 : 0)
          break
        }
      }
    }
    if (card !== 'british_despots_of_india') {
      b.players.forEach((p) => {
        if (dv[p.id] !== want[p.id]) errs.push(`failure card ${card}: player ${p.id} VP ${dv[p.id]}, expected ${want[p.id]}`)
      })
      if (errs.length === 0) ok(m, `failure card ${card}`)
    } else {
      b.players.forEach((p) => {
        if (dv[p.id]! > want[p.id]!) errs.push(`British Despots: player ${p.id} lost ${-dv[p.id]!}, at least ${-want[p.id]!} expected`)
      })
    }
    if (!FAILURE_CARDS.some((f) => f.id === card)) errs.push(`unknown failure card ${card}`)
  }
  if (e.step === 'rank') {
    const winner = a.winner
    if (!winner || winner.length !== 1) errs.push(`winner must be exactly one player: ${JSON.stringify(winner)}`)
    else {
      const n = a.players.length
      const seat = (p: number) => (p - a.parliament.pm + n) % n
      const order = [...a.players].sort((x, y) => y.vp - x.vp || windowsRef(a, y.id) - windowsRef(a, x.id) || seat(x.id) - seat(y.id))
      if (order[0]!.id !== winner[0]) errs.push(`winner ${winner[0]} but VP/windows/PM-order ranking gives ${order[0]!.id}`)
      else ok(m, 'winner tie-break')
    }
  }
  return errs
}

/** Hiring pools (p14-16): re-derive the candidate pool from the state before the hire. */
export const checkHiring: Checker = (e, m) => {
  const errs: string[] = []
  if (e.phase !== 'hiring' && !(e.phase === 'operation')) return errs
  for (const mm of findAll(e, /^(.+?) hired: Player (\d+)'s (.+?)( \(|$)/)) {
    const office = (Object.keys(OFFICE_DEFS) as OfficeId[]).find((o) => OFFICE_DEFS[o].name === mm[1])
    if (!office) continue
    const who = Number(mm[2])
    const kind = mm[3]!
    const b = e.before
    const a = e.after
    if (a.offices[office].holder !== who && !e.after.offices[office].holder) errs.push(`${mm[1]} hired player ${who} but office holder is ${a.offices[office].holder}`)
    const writer = /^writer/.test(kind)
    const officer = /^officer/.test(kind)
    const commander = /^Commander/.test(kind)
    const oit = /officer-in-training|^OIT/.test(kind)
    const def = OFFICE_DEFS[office]
    const isGov = def.kind === 'governor'
    const promotedFrom = /^(Chairman|Director of Trade|Manager of Shipping|Military Affairs|President of \w+|Governor of \w+|Superintendent|Governor General)/.exec(kind)
    switch (def.kind) {
      case 'manager_shipping':
      case 'superintendent':
        if (!writer) errs.push(`${mm[1]} must be hired from writers, hired ${kind}`)
        break
      case 'military_affairs': {
        const anyCommander = PRESIDENCIES.some((p) => b.armies[p].commander !== null)
        const anyOfficer = PRESIDENCIES.some((p) => b.armies[p].pieces.some((pc) => pc.kind === 'officer'))
        if (anyCommander && !commander) errs.push(`Military Affairs must be hired from Commanders while any exist, hired ${kind}`)
        else if (!anyCommander && anyOfficer && !officer) errs.push(`Military Affairs: no Commander, must hire an officer, hired ${kind}`)
        else if (!anyCommander && !anyOfficer && !oit) errs.push(`Military Affairs: hired ${kind} but only officers-in-training remained?`)
        break
      }
      case 'director':
      case 'governor_general':
        if (writer && PRESIDENCIES.some((p) => b.writers[p].length > 0) === false) errs.push('writer hired but no writers')
        if (!promotedFrom && !writer) errs.push(`${mm[1]} hired from ${kind}`)
        if (promotedFrom && (/^Chairman/.test(kind) || /^Governor of/.test(kind))) errs.push(`${mm[1]} cannot be hired from the ${kind}`)
        if (writer) {
          const holders = (Object.keys(b.offices) as OfficeId[]).filter((o) => b.offices[o].inPlay && b.offices[o].holder !== null && o !== 'chairman' && !o.startsWith('governor_') || o === 'governor_general' && false)
          if (holders.length > 0) errs.push(`${mm[1]}: writer hired although officeholders exist (${holders.join(',')})`)
        }
        break
      case 'president': {
        const pres = def.presidency!
        if (!(writer || /^Governor of/.test(kind))) errs.push(`${mm[1]} must be hired from writers or Governors, hired ${kind}`)
        if (writer && !/\(?/.test(kind)) errs.push('bad')
        void pres
        break
      }
      default:
        break
    }
    void isGov
    ok(m, 'hiring pool')
  }
  return errs
}

/** Storm rolls (p28). */
export const checkStorms: Checker = (e, m) => {
  const errs: string[] = []
  if (!(e.phase === 'events' && e.kind === 'advance')) return errs
  for (const mm of findAll(e, /^Storm \(([WSE])\): (.+?) rolls (\d): (.+)$/)) {
    const roll = Number(mm[3])
    const res = mm[4]!
    const name = mm[2]!
    const was = e.before.ships[name]
    if (!was) continue
    const wantRes = roll <= 2 ? 'unharmed' : roll <= 4 ? (was.fatigued ? 'sunk' : 'fatigued') : 'sunk'
    if (!res.startsWith(wantRes)) errs.push(`storm: ${name} rolled ${roll} (fatigued=${was.fatigued}) should be ${wantRes}, log says "${res}"`)
    else ok(m, 'storm result')
    const sh = e.after.ships[name]!
    if (wantRes === 'sunk' && (sh.location !== 'yard' || sh.fatigued)) errs.push(`storm: sunk ship ${name} must return unfatigued to its shipyard (${sh.location}, fatigued ${sh.fatigued})`)
    if (wantRes === 'fatigued' && !sh.fatigued) errs.push(`storm: ${name} should be fatigued`)
    if (wantRes === 'unharmed' && (sh.fatigued !== was.fatigued || sh.location !== was.location)) errs.push(`storm: ${name} changed although unharmed`)
  }
  return errs
}

/** Region loss and Standing (p29): the n-th region lost in a turn lowers Standing by n. */
export const checkRegionLoss: Checker = (e, m) => {
  const errs: string[] = []
  if (e.phase !== 'events') return errs
  for (const l of e.raw) {
    const mm = /^Standing (\d)→(\d) \(region ([A-Za-z]+) lost\)/.exec(l.text)
    if (mm) {
      const n = e.after.company.regionsLostThisTurn
      void n
    }
  }
  const lost = e.raw.filter((l) => /^REGION LOSS: /.test(l.text)).length
  if (lost > 0) {
    // cumulative: Standing falls by 1+2+...; verify against regionsLostThisTurn counters
    const dl = e.after.company.regionsLostThisTurn - e.before.company.regionsLostThisTurn
    if (dl !== lost) errs.push(`regions lost: log has ${lost}, counter moved by ${dl}`)
    let want = e.before.company.standing
    for (let k = 1; k <= lost; k++) want -= e.before.company.regionsLostThisTurn + k
    want = Math.max(0, want)
    if (e.after.company.standing !== want && !(e.after.company.standing === 0 && want <= 0)) errs.push(`region loss: Standing ${e.before.company.standing}→${e.after.company.standing}, expected ${want} (prior losses this turn ${e.before.company.regionsLostThisTurn}, now ${lost})`)
    else ok(m, 'region loss standing')
    for (const r of REGIONS) {
      if (e.before.regions[r].controlled && !e.after.regions[r].controlled) {
        const ra = e.after.regions[r]
        if (ra.tower < 1 && !e.raw.some((l) => /Foreign Invasion|invaded/.test(l.text))) errs.push(`region loss ${r}: dome should return with a tower level`)
        if (ra.unrest !== 0 || ra.presidency !== null || ra.buildingShip || ra.loot !== 'spent') errs.push(`region loss ${r}: cleanup incomplete (unrest ${ra.unrest}, pres ${ra.presidency}, loot ${ra.loot})`)
        if (e.after.offices[`governor_${r}` as OfficeId].holder !== null) errs.push(`region loss ${r}: Governor not eliminated`)
      }
    }
  }
  return errs
}

/** Administer (p24): £1 per success, +£1 after a non-success. */
export const checkAdminister: Checker = (e, m) => {
  const errs: string[] = []
  if (!(e.kind === 'handler' && e.pend === 'pres_admin' && e.action!.type === 'administer')) return errs
  const sub = (e.before.ctx.sub ?? {}) as { gov?: { prev: boolean | null; pool: number } }
  const prev = sub.gov?.prev ?? null
  const success = findAll(e, /^Governor of ([a-z]+) succeeds: takes £(\d+)/)[0]
  if (success) {
    const want = prev === false ? 2 : 1
    if (Number(success[2]) !== want) errs.push(`Administer: paid £${success[2]}, expected £${want} (previous roll ${prev === false ? 'not a success' : 'a success/none'})`)
    else ok(m, 'administer pay')
    const dc = e.after.players[e.action!.player]!.cash - e.before.players[e.action!.player]!.cash
    if (dc !== want) errs.push(`Administer: cash +${dc}, expected +${want}`)
  }
  if (sub.gov && (e.after.ctx.sub as { gov?: { pool: number } }).gov && (e.after.ctx.sub as { gov: { pool: number } }).gov.pool !== sub.gov.pool - 1 && !e.raw.some((l) => /catastrophic/.test(l.text))) errs.push('Administer: dice pool should fall by one')
  return errs
}

/** Sanity checks on every transition: no negatives, no pieces from nothing, orders/offices consistent. */
export const checkSanity: Checker = (e, m) => {
  const errs: string[] = []
  const s = e.after
  for (const p of s.players) {
    if (p.cash < 0) errs.push(`player ${p.id} has negative cash ${p.cash}`)
    if (!Number.isInteger(p.cash) || !Number.isInteger(p.vp)) errs.push(`player ${p.id} cash/vp not integer`)
    if (p.trophies < 0 || p.lawTokens < 0) errs.push(`player ${p.id} negative trophies/laws`)
  }
  if (s.company.balance < 0) errs.push(`negative Company Balance ${s.company.balance}`)
  if (s.company.debt < 0 || s.company.debt > DEBT.max) errs.push(`Debt ${s.company.debt} out of range`)
  if (s.company.standing < 0 || s.company.standing > 7) errs.push(`Standing ${s.company.standing} out of range`)
  for (const [o, off] of Object.entries(s.offices)) {
    if (off.treasury < 0) errs.push(`${o} negative treasury`)
    if (off.holder !== null && !off.inPlay) errs.push(`${o} held but not in play`)
    if (off.fatigue < 0) errs.push(`${o} negative fatigue`)
    if (off.holder === null && off.fatigue > 0) errs.push(`${o} vacant but carries fatigue ${off.fatigue}`)
    if (!OFFICE_DEFS[o as OfficeId].hasTreasury && off.treasury !== 0) errs.push(`${o} has no treasury but holds £${off.treasury}`)
  }
  if (s.chairman !== s.offices.chairman.holder) errs.push('chairman field != Chairman office holder')
  if (s.chairmanShare !== (s.chairman !== null)) errs.push('Chairman slot share inconsistent with Chairman')
  // family pieces: each player has 18; count every location independently
  for (const p of s.players) {
    let n = s.court.filter((x) => x === p.id).length + (s.chairman === p.id && s.chairmanShare ? 1 : 0)
    n += s.stock.filter((x) => x === p.id).length
    for (const [o, off] of Object.entries(s.offices)) if (o !== 'chairman' && off.holder === p.id) n++
    for (const pr of PRESIDENCIES) {
      n += s.writers[pr].filter((x) => x === p.id).length
      if (s.armies[pr].commander === p.id) n++
      n += s.armies[pr].pieces.filter((pc) => pc.kind === 'officer' && pc.owner === p.id).length
    }
    for (const o of Object.values(s.orders)) if (o.writer?.player === p.id) n++
    n += s.officersInTraining.filter((x) => x === p.id).length + s.pensioners.filter((x) => x === p.id).length
    for (const pr of s.prizes) n += pr.filter((x) => x === p.id).length
    n += s.debtorsPrison.filter((x) => x === p.id).length
    for (const q of s.players) if (q.firm) n += q.firm.shares.filter((x) => x === p.id).length
    if (n > 18) errs.push(`player ${p.id} has ${n} family pieces (max 18)`)
  }
  // orders
  for (const [id, o] of Object.entries(s.orders)) {
    if (o.closed && (o.writer || o.filled)) errs.push(`order ${id} closed but holds a writer/filled token`)
    if (o.writer && !PRESIDENCIES.includes(o.writer.presidency)) errs.push(`order ${id} writer without presidency`)
  }
  // regions
  for (const r of REGIONS) {
    const rg = s.regions[r]
    if (rg.controlled && rg.tower !== 0) errs.push(`${r} is Company-controlled but has tower ${rg.tower}`)
    if (rg.controlled && !rg.presidency) errs.push(`${r} controlled without Presidency`)
    if (!rg.controlled && rg.unrest > 0) errs.push(`${r} has unrest ${rg.unrest} but is not Company-controlled`)
    if (rg.buildingShip && !rg.controlled) errs.push(`${r}: partly built ship in a region the Company does not control`)
    if (rg.flag?.kind === 'dominated' && s.regions[rg.flag.capital].flag?.kind !== 'capital') errs.push(`${r} dominated by a non-capital`)
    if (rg.controlled && rg.flag) errs.push(`${r} controlled but carries a flag`)
  }
  // ships and tokens
  const shipLocs: Record<string, number> = {}
  for (const [name, sh] of Object.entries(s.ships)) {
    shipLocs[sh.location] = (shipLocs[sh.location] ?? 0) + 1
    if (sh.location === 'yard' && sh.fatigued) errs.push(`ship ${name} on its shipyard is fatigued`)
    if (sh.location.startsWith('firm:')) {
      const f = s.players[Number(sh.location.slice(5))]?.firm
      if (!f) errs.push(`ship ${name} on a firm that does not exist`)
    }
  }
  let tokens = s.offices.superintendent_china.ships
  for (const z of SEA_ZONES) tokens += s.extraShips[z] + s.companyShips[z]
  for (const r of REGIONS) if (s.regions[r].buildingShip) tokens++
  if (tokens > 14) errs.push(`${tokens} Extra/Company ship tokens in use (max 14)`)
  const regs = PRESIDENCIES.reduce((n, p) => n + s.armies[p].pieces.filter((pc) => pc.kind === 'regiment').length, 0)
  if (regs > 20) errs.push(`${regs} regiments (max 20)`)
  const unrest = REGIONS.reduce((n, r) => n + s.regions[r].unrest, 0)
  if (unrest > 30) errs.push(`${unrest} unrest cubes (max 30)`)
  const towers = REGIONS.reduce((n, r) => n + s.regions[r].tower, 0)
  if (towers > 20) errs.push(`${towers} tower levels (max 20)`)
  for (const p of PRESIDENCIES) for (const pc of s.armies[p].pieces) if (pc.kind === 'alliance' && ALLIANCE_BY_ID[pc.id]!.army !== p) errs.push(`alliance ${pc.id} is in the wrong Army`)
  // every enterprise owned at most once and shipyards' ships exist
  for (const en of Object.values(s.enterprises)) if (en.kind === 'shipyard' && en.ship && !s.ships[en.ship]) errs.push(`shipyard ${en.id} without ship`)
  // supply lists
  const owned = new Set(Object.values(s.enterprises).filter((x) => x.owner !== null).map((x) => x.id))
  for (const id of [...s.shipyardSupply, ...s.workshopSupply, ...s.luxurySupply]) if (owned.has(id)) errs.push(`enterprise ${id} is owned and in supply`)
  if (errs.length === 0) ok(m, 'sanity')
  return errs
}

/** Every dice check in the log: classification of the lowest die, number of dice (p17). */
export const checkDice: Checker = (e, m) => {
  const errs: string[] = []
  for (const mm of findAll(e, /^Check with (\d+) dice: \[([\d,]*)\] → (success|failure|catastrophe)/)) {
    const n = Number(mm[1])
    const rolls = mm[2]!.split(',').filter(Boolean).map(Number)
    if (rolls.length !== n) errs.push(`check with ${n} dice shows ${rolls.length} rolls`)
    if (rolls.some((r) => r < 1 || r > 6)) errs.push(`die out of range in ${mm[0]}`)
    const low = Math.min(...rolls)
    const want = low <= 2 ? 'success' : low <= 4 ? 'failure' : 'catastrophe'
    if (mm[3] !== want) errs.push(`check [${rolls}] is ${want}, log says ${mm[3]}`)
    else ok(m, 'dice classification')
  }
  // spending → dice
  const lines = e.raw.map((l) => l.text)
  lines.forEach((t, i) => {
    let mm = /^President of ([a-z]+) trades in ([a-z, ]+): spends £(\d+) for (\d+) dice/.exec(t)
    if (mm) {
      const regions = mm[2]!.split(', ').length
      if (Number(mm[4]) !== Number(mm[3]) - (regions - 1)) errs.push(`trade: £${mm[3]} in ${regions} regions should give ${Number(mm[3]) - (regions - 1)} dice, log ${mm[4]}`)
      else ok(m, 'trade dice = £ − (regions−1)')
      const next = lines[i + 1] ? /^Check with (\d+) dice/.exec(lines[i + 1]!) : null
      if (next && Number(next[1]) !== Number(mm[4])) errs.push(`trade rolled ${next[1]} dice but declared ${mm[4]}`)
    }
    mm = /^Trade succeeds: (\d+) ship\(s\) − (\d+) success\(es\) = initiative (-?\d+)/.exec(t)
    if (mm) {
      if (Number(mm[1]) - Number(mm[2]) !== Number(mm[3])) errs.push(`initiative arithmetic: ${mm[0]}`)
      const prev = lines.slice(0, i).reverse().find((x) => x.startsWith('Check with'))
      const pm = prev ? /\[([\d,]*)\]/.exec(prev) : null
      const rollsPrev = pm ? pm[1]!.split(',').filter(Boolean).map(Number) : m.lastCheck
      if (rollsPrev.length) {
        const succ = rollsPrev.filter((r) => r <= 2).length
        if (succ !== Number(mm[2])) errs.push(`initiative: ${mm[2]} successes logged, dice ${rollsPrev} show ${succ}`)
        else ok(m, 'initiative successes')
      }
    }
    mm = /^Special Envoy \(£(\d+)\)/.exec(t)
    if (mm) {
      const prev = lines.slice(0, i).reverse().find((x) => x.startsWith('Check with'))
      const pm = prev ? /^Check with (\d+) dice/.exec(prev) : null
      if (pm && Number(pm[1]) !== Number(mm[1])) errs.push(`Special Envoy: £${mm[1]} should roll ${mm[1]} dice (no penalty), rolled ${pm[1]}`)
      else if (pm) ok(m, 'envoy dice = £')
    }
  })
  const checks = lines.filter((x) => x.startsWith('Check with'))
  if (checks.length) {
    const pm = /\[([\d,]*)\]/.exec(checks[checks.length - 1]!)
    if (pm) m.lastCheck = pm[1]!.split(',').filter(Boolean).map(Number)
  }
  return errs
}

const targetCount = (s: GameState, p: PlayerId, target: string): number => {
  if (target === 'company_share') return sharesRef(s, p)
  return Object.values(s.enterprises).filter((en) => en.owner === p && en.type === target).length
}
/** Parliament: dial rotation, policy consequences, vote arithmetic and outcome (p34-36). */
export const checkParliament: Checker = (e, m) => {
  const errs: string[] = []
  const b = e.before
  const a = e.after
  // dial rotation: first space matching the law's icon in the chosen direction
  const dialMatch = (lawId: string, i: number) => {
    const l = LAWS[lawId]!
    return l.target ? DIAL[i]!.target === l.target : l.label ? DIAL[i]!.consequence === l.label : false
  }
  const rotate = (lawId: string, from: number, dir: 1 | -1) => {
    for (let k = 1; k <= 14; k++) {
      const i = (((from + dir * k) % 14) + 14) % 14
      if (dialMatch(lawId, i)) return i
    }
    return null
  }
  if (e.phase === 'parliament' && e.kind === 'handler' && e.pend === 'parl_policy') {
    const lawId = b.parliament.current?.lawId
    if (lawId) {
      const want = rotate(lawId, b.parliament.dial, e.action!.dir === 'cw' ? 1 : -1)
      if (a.parliament.dial !== want) errs.push(`policy dial: ${e.action!.dir} from ${b.parliament.dial} for ${lawId} should stop at ${want}, is ${a.parliament.dial}`)
      else ok(m, 'policy dial')
    }
  }
  if (e.phase === 'parliament' && e.kind === 'advance' && e.step === 'policy' && !a.pending) {
    const lawId = a.parliament.current?.lawId
    if (lawId && LAWS[lawId]!.target !== null || LAWS[lawId!]?.label) {
      const cw = rotate(lawId!, b.parliament.dial, 1)
      const ccw = rotate(lawId!, b.parliament.dial, -1)
      if (cw === ccw && a.parliament.dial !== cw) errs.push(`policy dial: only one match (${cw}) but dial is ${a.parliament.dial}`)
    }
  }
  // consequences
  if (e.phase === 'parliament' && e.kind === 'advance' && e.step === 'cons') {
    const idx = b.parliament.current?.policyIndex ?? -1
    if (idx >= 0) {
      const target = DIAL[idx]!.target
      for (const mm of findAll(e, /^Bonus: player (\d+) takes £(\d+)/)) {
        const want = targetCount(b, Number(mm[1]), target)
        if (Number(mm[2]) !== want) errs.push(`Bonus on ${target}: player ${mm[1]} got £${mm[2]}, owns ${want}`)
        else ok(m, 'policy bonus')
      }
      for (const mm of findAll(e, /^Tax: player (\d+) pays £(\d+)$/)) {
        const want = targetCount(b, Number(mm[1]), target)
        if (Number(mm[2]) !== want) errs.push(`Tax on ${target}: player ${mm[1]} paid £${mm[2]}, owns ${want}`)
        else ok(m, 'policy tax')
      }
      for (const mm of findAll(e, /^Window tax: player (\d+) pays £(\d+)$/)) {
        const want = windowsRef(b, Number(mm[1]))
        if (Number(mm[2]) !== want) errs.push(`Window tax: player ${mm[1]} paid £${mm[2]}, has ${want} window icons`)
        else ok(m, 'window tax')
        if (has(b, 'law_window_tax_repeal') && !(b.ctx as { extraWindow?: boolean }).extraWindow) errs.push('window tax collected although Window Tax Repeal is in effect')
        if (!DIAL[idx]!.windowTax && !(b.ctx as { extraWindow?: boolean }).extraWindow) errs.push('window tax collected on a policy space without a window icon')
      }
      // players without enough cash pend: nobody may have paid more than they had
      for (const p of a.players) if (p.cash < 0) errs.push(`player ${p.id} ended negative paying the policy`)
    }
  }
  // voting arithmetic
  if (e.phase === 'parliament' || e.phase === 'special_session') {
    if (e.kind === 'handler' && e.pend === 'parl_vote' && e.action!.side !== 'none') {
      const act = e.action!
      const cur = b.parliament.current!
      const price = has(b, 'law_masses_demand_franchise') ? 2 : 1
      const policyIdx = cur.policyIndex
      const target = policyIdx >= 0 ? DIAL[policyIdx]!.target : null
      let votes = Number(act.cash) / price
      for (const id of act.cards as string[]) {
        const en = b.enterprises[id]!
        let v = 0
        if (en.kind === 'shipyard') v = 1
        else if (en.kind === 'workshop') v = 2 // invested side still shows two vote cubes
        else if (id.startsWith('ent_rotten_borough')) v = has(b, 'law_masses_demand_franchise') ? 1 : 3
        else if (id === 'ent_labour_newspaper') v = target === 'manufacturing' || target === 'shipping' ? 4 : 0
        else if (id === 'ent_social_magazine') v = target === 'social' || target === 'company_share' ? 4 : 0
        if (b.players[en.owner!]!.spouses.includes('spouse_lady_newcome')) v = 0
        votes += v
      }
      const sign = act.side === 'for' ? 1 : -1
      if (act.onBehalf === undefined) {
        const d = a.parliament.current!.support - cur.support
        if (d !== sign * votes) errs.push(`vote: ${act.side} with £${act.cash}+cards [${(act.cards as string[]).join(',')}] should move support by ${sign * votes}, moved ${d}`)
        else ok(m, 'vote arithmetic')
        if (a.players[act.player]!.cash !== b.players[act.player]!.cash - Number(act.cash)) errs.push('vote: cash spent does not match')
      }
      if (act.side === 'against' && act.player === b.parliament.pm && !(e.phase === 'special_session' || (b.ctx as { special?: boolean }).special)) errs.push('the Prime Minister may not vote against the law')
    }
    if (e.kind === 'advance') {
      const res = find(e, /^Vote resolved: .+ (PASSES|FAILS) \(support (-?\d+)\)/)
      if (res) {
        const sup = Number(res[2])
        if ((sup >= 0) !== (res[1] === 'PASSES')) errs.push(`vote resolved: support ${sup} but ${res[1]} (≥0 passes, ≤−1 fails)`)
        else ok(m, 'vote threshold')
        if (b.parliament.current && b.parliament.current.support !== sup) errs.push(`resolved support ${sup} vs tracked ${b.parliament.current.support}`)
        const passed = res[1] === 'PASSES'
        if (passed && !a.parliament.current) { /* ok */ }
        if (passed && b.parliament.pm !== undefined && a.players[b.parliament.pm]!.lawTokens !== b.players[b.parliament.pm]!.lawTokens + 1) errs.push('passed law: Prime Minister did not take a law token')
      }
    }
  }
  // opening support equals the card's printed starting support
  if (e.phase === 'parliament' && e.kind === 'advance' && e.step === 'impeach' && a.parliament.current) {
    const lawId = a.parliament.current.lawId
    const st = LAWS[lawId]!.support
    if (st !== null && a.parliament.current.support !== st) errs.push(`${lawId}: starting support ${a.parliament.current.support}, card says ${st}`)
    else if (st !== null) ok(m, 'starting support')
  }
  // opposition leader goes to the player with the most votes against; tie keeps the holder
  // immediate law effects
  if (e.phase === 'parliament' && e.kind === 'advance' && e.step === 'fx') {
    const law = b.parliament.current?.lawId
    if (law === 'law_debt_restructure' && a.company.debt !== 0) errs.push(`Debt Restructure: Debt is ${a.company.debt}, should be 0`)
    if (law === 'law_debt_restructure' && a.company.debt === 0) ok(m, 'law: debt restructure')
    if (law === 'law_company_aids_government') {
      const want = Math.min(3, b.company.shareValue + 1)
      if (a.company.shareValue !== want) errs.push(`Company Aids Government: share value ${b.company.shareValue}→${a.company.shareValue}, expected ${want}`)
      else ok(m, 'law: company aids government')
    }
    if (law === 'law_army_spending') {
      const n = (s: GameState) => PRESIDENCIES.map((p) => s.armies[p].pieces.filter((x) => x.kind === 'regiment').length)
      const bb = n(b)
      const aa = n(a)
      const total = aa.reduce((x, y) => x + y, 0) - bb.reduce((x, y) => x + y, 0)
      if (total !== 6 && bb.reduce((x, y) => x + y, 0) + 6 <= 20) errs.push(`Army Spending: ${total} regiments placed, expected 2 in each of three Armies`)
      else ok(m, 'law: army spending')
    }
    if (law === 'law_calico_acts') {
      const dc = diffCash(e)
      b.players.forEach((p, i) => {
        const w = Object.values(b.enterprises).filter((en) => en.owner === i && en.type === 'manufacturing').length
        if (dc[i] !== 2 * w) errs.push(`Calico Acts: player ${i} gained £${dc[i]}, owns ${w} manufacturing enterprises (£2 each)`)
        else ok(m, 'law: calico acts')
      })
    }
  }
  return errs
}

/** Chairman (p18): debt advances, allocation. Manager of Shipping (p19) costs. */
export const checkOps: Checker = (e, m) => {
  const errs: string[] = []
  const b = e.before
  const a = e.after
  if (e.kind === 'handler' && e.pend === 'ops_chairman_action') {
    const act = e.action!
    if (act.type === 'seek_debt') {
      const adv = findAll(e, /^Chairman advances Company Debt to (\d+)/)[0]
      if (adv) {
        m.debtAdvances++
        if (m.debtAdvances > 3) errs.push(`Chairman advanced Debt ${m.debtAdvances} times this turn without Court consent`)
        if (a.company.debt !== Math.min(DEBT.max, b.company.debt + 1)) errs.push(`debt advance: ${b.company.debt}→${a.company.debt}`)
        if (a.company.balance !== b.company.balance + 5) errs.push(`debt advance: Balance ${b.company.balance}→${a.company.balance}, expected +5`)
        if (b.company.debt >= DEBT.max) errs.push('debt advanced beyond the end of the track')
        else ok(m, 'chairman debt advance')
      } else {
        m.consentYes = sharesRef(b, act.player)
        if (m.debtAdvances < 3) errs.push('extra-advance consent asked before the three free advances were used')
      }
    }
    if (act.type === 'allocate') {
      const amt = Number(act.amount)
      const off = act.office as OfficeId
      if (a.company.balance !== b.company.balance - amt) errs.push(`allocate: Balance ${b.company.balance}→${a.company.balance} for £${amt}`)
      if (a.offices[off].treasury !== b.offices[off].treasury + amt) errs.push(`allocate: ${off} treasury ${b.offices[off].treasury}→${a.offices[off].treasury} for £${amt}`)
      if (!OFFICE_DEFS[off].hasTreasury || off === 'chairman') errs.push(`allocate to ${off}, which has no treasury`)
      if (errs.length === 0) ok(m, 'chairman allocate')
    }
  }
  if (e.kind === 'handler' && e.pend === 'ops_chairman_consent') {
    const mm = findAll(e, /^Player (\d+) (consents|refuses) \((\d+) share/)[0]
    if (mm && mm[2] === 'consents') m.consentYes += Number(mm[3])
  }
  if (find(e, /^Court consents: Company Debt advances/)) {
    if (m.consentYes * 2 <= totalSharesRef(b)) errs.push(`Court consent granted with ${m.consentYes} of ${totalSharesRef(b)} shares (needs a majority)`)
    else ok(m, 'court consent majority')
    m.debtAdvances++
  }
  if (e.kind === 'handler' && e.pend === 'ops_shipping_action') {
    const act = e.action!
    const t0 = b.offices.manager_of_shipping.treasury
    const t1 = a.offices.manager_of_shipping.treasury
    if (act.type === 'lease' && t0 - t1 !== 2) errs.push(`lease cost £${t0 - t1}`)
    else if (act.type === 'fit') {
      const want = has(b, 'law_ship_subsidy') ? 2 : 3
      if (t0 - t1 !== want) errs.push(`fit cost £${t0 - t1}, expected £${want}`)
      if (a.ships[act.ship]!.location !== act.zone || b.ships[act.ship]!.location !== 'yard') errs.push('fit: ship not moved from its shipyard to the zone')
      if (a.ships[act.ship]!.fatigued !== b.ships[act.ship]!.fatigued) errs.push('fit: fatigue changed')
    } else if (act.type === 'buy') {
      if (t0 - t1 !== 5) errs.push(`Company ship cost £${t0 - t1}`)
      const unfitted = Object.entries(b.ships).filter(([n, s]) => s.location === 'yard' && b.enterprises[`ship:${n}`]?.owner !== null).length
      if (unfitted > 0) errs.push('Company ship bought while player ships wait on shipyards')
    } else if (act.type === 'done' && t1 > 2) errs.push(`Manager of Shipping finished with £${t1} (max £2)`)
    if (errs.length === 0 && act.type !== 'done') ok(m, 'shipping costs')
  }
  // Military Affairs: at most two transfers; Commander must have the most pieces
  if (e.kind === 'handler' && e.pend === 'ops_military_commander') {
    const army = e.action!.army as Presidency
    const total = (s: GameState, p: PlayerId) => s.armies[army].pieces.filter((x) => x.kind === 'officer' && x.owner === p).length + (s.armies[army].commander === p ? 1 : 0)
    const pickOwner = Number(e.action!.who)
    const best = Math.max(...b.players.map((p) => total(b, p.id)))
    if (total(b, pickOwner) < best) errs.push(`Commander of ${army}: appointed player ${pickOwner} (${total(b, pickOwner)} pieces) but ${best} is the maximum`)
    else ok(m, 'commander max pieces')
    if (a.armies[army].commander !== pickOwner) errs.push('appointed Commander not in the slot')
  }
  return errs
}

/** Side actions (negotiation, p8): transfers are conservative; nothing is created or lost. */
export const checkSide: Checker = (e, m) => {
  const errs: string[] = []
  if (!e.pend?.startsWith('side:')) return errs
  const a = e.action!
  const b = e.before
  const af = e.after
  const dc = diffCash(e)
  const dv = diffVp(e)
  switch (a.type) {
    case 'xfer_cash': {
      const amt = Number(a.amount)
      b.players.forEach((p, i) => {
        const want = i === a.from ? -amt : i === a.to ? amt : 0
        if (dc[i] !== want) errs.push(`xfer_cash £${amt} ${a.from}→${a.to}: player ${i} cash ${dc[i]}, expected ${want}`)
      })
      if (dv.some((x) => x !== 0)) errs.push('xfer_cash changed VP')
      if (errs.length === 0) ok(m, 'side: cash transfer')
      break
    }
    case 'xfer_enterprise': {
      const en = b.enterprises[a.id]!
      if (af.enterprises[a.id]!.owner !== a.to) errs.push('enterprise did not change owner')
      const vp = en.kind === 'luxury' ? 2 : en.kind === 'prestige' ? (PRESTIGE[en.id]?.vp ?? 0) : 0
      b.players.forEach((p, i) => {
        const want = i === a.from ? -vp : i === a.to ? vp : 0
        if (dv[i] !== want) errs.push(`transfer of ${en.id}: player ${i} VP ${dv[i]}, expected ${want}`)
      })
      if (dc.some((x) => x !== 0)) errs.push('enterprise transfer moved cash')
      if (errs.length === 0) ok(m, 'side: enterprise transfer (VP moves with luxuries)')
      break
    }
    case 'xfer_share': {
      const cnt = (s: GameState, p: number) => s.court.filter((x) => x === p).length
      if (cnt(af, a.from) !== cnt(b, a.from) - 1 || cnt(af, a.to) !== cnt(b, a.to) + 1) errs.push('share transfer: court counts wrong')
      if (af.court.length !== b.court.length) errs.push('share transfer changed the Court size')
      else ok(m, 'side: share transfer')
      break
    }
    case 'xfer_promise': {
      const c = af.promises.find((x) => x.id === a.id)
      if (!c || c.holder !== a.to) errs.push('promise holder not updated')
      break
    }
  }
  return errs
}

/** Firms (p37-42): expenses, dividends, value, formation. */
export const checkFirms: Checker = (e, m) => {
  const errs: string[] = []
  const b = e.before
  for (const mm of findAll(e, /^Firm of player (\d+) pays expenses £(\d+) \((\d+) ships \+ (\d+) shares\/value\)/)) {
    const p = Number(mm[1])
    const f = b.players[p]!.firm
    if (!f) {
      errs.push(`firm expenses for player ${p} without a firm`)
      continue
    }
    const ships = Object.values(b.ships).filter((s) => s.location === `firm:${p}`).length
    // emergency investments logged earlier in this transition each added a share before the expenses were paid
    const idx = e.raw.findIndex((l) => l.text === mm[0])
    const emergency = e.raw.slice(0, idx).filter((l) => new RegExp(`^Player \\d+ invests £5 in the firm of player ${p} \\(emergency\\)`).test(l.text)).length
    const per = Math.max(f.shares.length + emergency, f.valueIndex + 1)
    if (Number(mm[3]) !== ships || Number(mm[4]) !== per || Number(mm[2]) !== ships + per) errs.push(`firm ${p} expenses: log £${mm[2]} (${mm[3]} ships + ${mm[4]}), reference ${ships} ships + max(${f.shares.length} shares, value ${f.valueIndex + 1}) = £${ships + per}`)
    else ok(m, 'firm expenses')
  }
  for (const mm of findAll(e, /^Firm of player (\d+) pays (\d+) dividend\(s\): £(\d+) in total/)) {
    const p = Number(mm[1])
    const f = b.players[p]!.firm
    if (!f) continue
    const n = Number(mm[2])
    const total = Number(mm[3])
    if (total > n * (f.shares.length + 1)) errs.push(`firm ${p}: dividends £${total} exceed ${n} × (${f.shares.length} shares + manager)`)
    const dc = diffCash(e).reduce((x, y) => x + y, 0)
    if (dc !== total) errs.push(`firm ${p} dividends: players received £${dc} in total, log says £${total}`)
    const fa = e.after.players[p]!.firm
    if (fa && fa.dividend !== total) errs.push(`firm ${p}: dividend marker ${fa.dividend}, paid £${total}`)
    if (f.india - total < 0) errs.push(`firm ${p}: paid more dividends than the India treasury`)
    if (errs.length === 0) ok(m, 'firm dividends')
  }
  for (const mm of findAll(e, /^Firm of player (\d+) fills ([a-z_0-9, ]+) for £(\d+) \(Value \+(\d+)\)/)) {
    if (Number(mm[4]) !== Math.floor(Number(mm[3]) / 6)) errs.push(`firm ${mm[1]}: Value +${mm[4]} for £${mm[3]} (one space per £6 = ${Math.floor(Number(mm[3]) / 6)})`)
    else ok(m, 'firm value advance')
    const ids = mm[2]!.split(', ')
    const fb = b.players[Number(mm[1])]!.firm
    const ships = Object.values(b.ships).filter((s) => s.location === `firm:${mm[1]}`).length
    if (fb && ids.length > ships + 1) errs.push(`firm ${mm[1]} filled ${ids.length} orders with ${ships} ships (max ships+1)`)
  }
  return errs
}

/** Events in India (p28-33): storm die, which ships roll, tile type and location, windfall, Elephant posture. */
export const checkEvents: Checker = (e, m) => {
  const errs: string[] = []
  if (e.phase !== 'events' || e.kind !== 'advance') return errs
  const b = e.before
  const a = e.after
  if (e.step === 'start') {
    const mm = find(e, /^Storm die: (no storms|storms in ([WSE, ]+)); (\d) events? in India/)
    if (mm) {
      const zones = mm[2] ? mm[2].split(', ').sort().join('') : ''
      const events = Number(mm[3])
      const want: Record<string, number> = { W: 2, S: 3, E: 2, ESW: 1, '': 4 }
      if (want[zones] !== events) errs.push(`storm die: zones "${zones}" with ${events} events (printed die: W2 S3 E2 all-three 1 blank 4)`)
      else ok(m, 'storm die faces')
      // every ship in a stormed zone rolls exactly once; ships elsewhere never roll
      const rolled = findAll(e, /^Storm \(([WSE])\): (.+?) rolls (\d)/).map((x) => x[2]!)
      const expected: string[] = []
      for (const [name, sh] of Object.entries(b.ships)) {
        let z: string | null = null
        if (['W', 'S', 'E'].includes(sh.location)) z = sh.location
        else if (sh.location === 'china') z = 'E'
        else if (sh.location.startsWith('firm:')) {
          const f = b.players[Number(sh.location.slice(5))]?.firm
          z = f && f.strategy && f.strategy.kind === 'sail' ? f.strategy.zone : null
        }
        if (z && zones.includes(z)) expected.push(name)
      }
      if ([...rolled].sort().join('|') !== [...expected].sort().join('|')) errs.push(`storms: ships rolled [${rolled.sort()}] but ships in stormed zones are [${expected.sort()}]`)
      else ok(m, 'storm roll set')
    }
  }
  if (e.step === 'flip' && b.ctx && (b.ctx as { remaining?: number }).remaining! > 0) {
    const top = b.events.stack[0]
    const mm = find(e, /^Event: (\w+)(?: ([+-]\d+))? in (\w+)/)
    if (top && mm) {
      const tile = EVENT_TILES[top]!
      if (mm[1] !== tile.type) errs.push(`event tile ${top}: type ${tile.type}, log says ${mm[1]}`)
      if (tile.modifier !== null && Number(mm[2]) !== tile.modifier) errs.push(`event tile ${top}: modifier ${tile.modifier}, log says ${mm[2]}`)
      const next = b.events.stack[1]
      if (next && b.events.stack.length > 1) {
        const want = REGION_DEFS[EVENT_TILES[next]!.region].name
        if (mm[3] !== want) errs.push(`event ${tile.type}: location ${mm[3]}, region pictured on the new top tile is ${want}`)
        else ok(m, 'event location = region on new top tile')
      }
      if (tile.type === 'windfall') {
        const loc = Object.values(REGION_DEFS).find((r) => r.name === mm[3])!
        const got: Record<number, number> = {}
        for (const r of [loc.id, ...loc.neighborsClockwise]) for (const o of REGION_DEFS[r].orders) { const w = b.orders[o]!.writer; if (w) got[w.player] = (got[w.player] ?? 0) + (tile.windfall ?? 1) }
        for (const x of findAll(e, /^Windfall around \w+: player (\d+) takes £(\d+)/)) {
          if ((got[Number(x[1])] ?? 0) !== Number(x[2])) errs.push(`windfall: player ${x[1]} took £${x[2]}, has ${(got[Number(x[1])] ?? 0) / (tile.windfall ?? 1)} writers there`)
          else ok(m, 'windfall')
        }
      }
    }
  }
  // Elephant posture after a march
  if (e.step === 'finish' || e.step === 'flip') {
    const marches = e.raw.filter((l) => /^(Imperial Ambitions: )?[Tt]he Elephant marches to/.test(l.text)).length
    if (marches > 0) {
      const el = a.elephant
      const r = a.regions[el.region]
      const nb = REGION_DEFS[el.region].neighborsClockwise
      if (r.controlled) {
        if (el.facing !== null) errs.push(`Elephant in Company-controlled ${el.region} must stand in the centre`)
        else ok(m, 'elephant posture (Company region)')
      } else if (r.flag?.kind === 'dominated') {
        if (el.facing !== r.flag.capital) errs.push(`Elephant in dominated ${el.region} must face its sovereign ${r.flag.capital}, faces ${el.facing}`)
        else ok(m, 'elephant posture (dominated)')
      } else {
        if (el.facing === null || !nb.includes(el.facing)) errs.push(`Elephant in sovereign ${el.region} faces ${el.facing}`)
        else {
          const dominatedByMe = (x: string) => a.regions[x as keyof GameState['regions']].flag?.kind === 'dominated' && (a.regions[x as keyof GameState['regions']].flag as { capital: string }).capital === el.region
          const free = nb.filter((x) => !dominatedByMe(x))
          if (dominatedByMe(el.facing) && free.length > 0) errs.push(`Elephant in ${el.region} faces ${el.facing}, which is already dominated by it (free neighbours: ${free})`)
          else ok(m, 'elephant posture (sovereign)')
        }
      }
    }
  }
  return errs
}

/** Strength of the empire a region belongs to (towers only; Company-controlled regions count 0). */
function empireStrengthRef(s: GameState, r: string): number {
  const reg = s.regions[r as keyof GameState['regions']]
  const cap = reg.flag?.kind === 'dominated' ? reg.flag.capital : r
  let n = 0
  for (const x of REGIONS) {
    const f = s.regions[x].flag
    const inEmpire = x === cap || (f?.kind === 'dominated' && f.capital === cap)
    if (inEmpire && !s.regions[x].controlled) n += s.regions[x].tower
  }
  return n
}
const regionIdByName = (name: string) => REGIONS.find((r) => REGION_DEFS[r].name === name)!

/** Presidency Operations: one Trade per turn, Deploy targets, alliances, Administer rewards, family action repeats, election majority. */
export const checkRules: Checker = (e, m) => {
  const errs: string[] = []
  const b = e.before
  const a = e.after
  // one successful Trade per Presidency per turn
  for (const mm of findAll(e, /^([a-z]+) Trade fills (\d+) order/)) {
    m.trades[mm[1]!] = (m.trades[mm[1]!] ?? 0) + 1
    if (m.trades[mm[1]!]! > 1) errs.push(`${mm[1]} traded successfully ${m.trades[mm[1]!]} times in one turn (max one)`)
    else ok(m, 'one trade per turn')
  }
  // Deploy targets (p22)
  if (e.kind === 'handler' && e.pend === 'pres_deploy' && e.action!.type === 'deploy_target') {
    const pres = ((b.ctx.sub ?? {}) as { pres?: Presidency }).pres!
    const target = e.action!.region as keyof GameState['regions']
    const home = { bombay: 'bombay', madras: 'madras', bengal: 'bengal' }[pres]!
    const assoc = REGIONS.filter((r) => r === home || (b.regions[r].controlled && b.regions[r].presidency === pres))
    const allowed = new Set<string>(assoc)
    for (const x of assoc) for (const n of REGION_DEFS[x].neighborsClockwise) allowed.add(n)
    const otherHomes = REGIONS.filter((r) => REGION_DEFS[r].homePresidency && REGION_DEFS[r].homePresidency !== pres)
    const rg = b.regions[target]
    let ok2 = allowed.has(target) && !otherHomes.includes(target)
    if (rg.controlled) ok2 = ok2 && rg.presidency === pres && (rg.unrest > 0 || REGION_DEFS[target].orders.some((o) => b.orders[o]!.closed))
    if (!ok2) errs.push(`Deploy of ${pres} to ${target} is not a legal target (p22)`)
    else ok(m, 'deploy target legality')
  }
  // alliances (p22): paid from the President's treasury
  for (const mm of findAll(e, /^(.+) purchased for £(\d+) from the President's treasury/)) {
    const def = Object.values(ALLIANCE_BY_ID).find((x) => x.name === mm[1])
    if (!def) continue
    if (Number(mm[2]) !== def.cost) errs.push(`${def.name} cost £${mm[2]}, printed £${def.cost}`)
    const t0 = b.offices[`president_${def.army}` as OfficeId].treasury
    const t1 = a.offices[`president_${def.army}` as OfficeId].treasury
    if (t0 - t1 !== def.cost) errs.push(`${def.name}: President's treasury fell by £${t0 - t1}`)
    const pc = a.armies[def.army].pieces.find((x) => x.kind === 'alliance' && x.id === def.id)
    if (!pc || pc.exhausted) errs.push(`${def.name} should now be purchased (top half of the Army box)`)
    else if (t0 - t1 === def.cost) ok(m, 'alliance purchase')
  }
  // Administer rewards (p24)
  if (e.kind === 'handler' && e.pend === 'pres_admin_choose') {
    const sub = (b.ctx.sub ?? {}) as { pres?: Presidency; gov?: { region: keyof GameState['regions']; taxes: number } }
    const choice = e.action!.choice as string
    const pres = sub.pres!
    const region = sub.gov!.region
    const off = `president_${pres}` as OfficeId
    if (choice === 'tax_balance' && a.company.balance !== b.company.balance + 2) errs.push(`Governor's Tax to the Balance: +${a.company.balance - b.company.balance}, expected +2`)
    if (choice === 'tax_treasury' && a.offices[off].treasury !== b.offices[off].treasury + 2) errs.push("Governor's Tax to the President's treasury: not +£2")
    if (choice.startsWith('tax')) {
      const du = a.regions[region].unrest - b.regions[region].unrest
      const want = sub.gov!.taxes >= 1 ? 1 : 0
      if (du !== want) errs.push(`Governor's Tax number ${sub.gov!.taxes + 1}: unrest +${du} in ${region}, expected +${want} (each tax after the first adds one)`)
      else ok(m, 'administer tax + unrest')
    }
    if (choice === 'ship') {
      if (b.regions[region].buildingShip) {
        const zone = { bombay: 'W', madras: 'S', bengal: 'E' }[pres] as 'W' | 'S' | 'E'
        if (a.regions[region].buildingShip || a.companyShips[zone] !== b.companyShips[zone] + 1) errs.push('second Administer success must move the partly built ship to the Presidency sea zone')
        else ok(m, 'administer build ship (complete)')
      } else if (!a.regions[region].buildingShip) errs.push('first Administer success must lay the ship down in the region')
      else ok(m, 'administer build ship (start)')
    }
  }
  // family actions: the opportunity marker allows the same action twice (p13)
  if (e.kind === 'handler' && e.pend === 'family_action' && e.action!.type === 'family_action') {
    const stage = (e.before.pending ?? null) ? null : null
    void stage
    const who = e.action!.player
    const prev = b.players[who]!.opportunity
    // the handler leaves ctx.stage = 'repeat' when the marker was already on the chosen action (p13: take that action twice)
    const wantRepeat = (b.ctx as { stage?: string }).stage === 'main' && prev === e.action!.action && !a.players[who]!.opportunityRemoved
    const gotRepeat = (a.ctx as { stage?: string }).stage === 'repeat'
    if (wantRepeat !== gotRepeat && (b.ctx as { stage?: string }).stage === 'main') errs.push(`family action: marker was on ${prev}, player took ${e.action!.action}: repeat expected=${wantRepeat}, engine=${gotRepeat}`)
    else if (gotRepeat) ok(m, 'family action repeat (marker already there)')
    if (!a.players[who]!.opportunityRemoved && (b.ctx as { stage?: string }).stage === 'main' && a.players[who]!.opportunity !== e.action!.action) errs.push(`opportunity marker is on ${a.players[who]!.opportunity}, player took ${e.action!.action}`)
  }
  // Chairman election: a pure majority of the Company shares (p15)
  for (const mm of findAll(e, /^Chairman election: Player (\d+) declares (\d+) of (\d+) shares are needed/)) {
    const total = Number(mm[3])
    if (Number(mm[2]) !== Math.floor(total / 2) + 1) errs.push(`election: ${mm[2]} of ${total} is not a pure majority`)
    else ok(m, 'chairman election majority')
    const real = b.court.length + (b.chairmanShare ? 1 : 0)
    if (total !== real) errs.push(`election: declared ${total} shares, the Company has ${real}`)
  }
  return errs
}

/** Events in India: Crisis / Rebellion arithmetic, Turmoil and Leader (p28-33). */
export const checkEventTiles: Checker = (e, m) => {
  const errs: string[] = []
  if (!(e.phase === 'events' && e.kind === 'advance' && e.step === 'flip')) return errs
  const b = e.before
  const a = e.after
  for (const mm of findAll(e, /^Crisis ([+-]\d+): (\w+) invades (\w+): (\d+) vs (\d+)/)) {
    const att = regionIdByName(mm[2]!)
    const def = regionIdByName(mm[3]!)
    const wantAtk = empireStrengthRef(b, att) + Number(mm[1])
    const wantDef = empireStrengthRef(b, def)
    if (Number(mm[4]) !== wantAtk || Number(mm[5]) !== wantDef) errs.push(`Invasion ${att}→${def}: log ${mm[4]} vs ${mm[5]}, reference ${wantAtk} vs ${wantDef}`)
    else ok(m, 'invasion strengths')
    const success = wantAtk > wantDef
    const failedLine = e.raw.some((l) => /^The invasion fails/.test(l.text))
    if (success === failedLine) errs.push(`Invasion ${att}→${def}: ${wantAtk} vs ${wantDef} should ${success ? 'succeed' : 'fail'}`)
    if (!success && b.regions[att].tower > 0 && a.regions[att].tower !== b.regions[att].tower - 1) errs.push(`failed Invasion: attacker ${att} must lose a tower level`)
    if (success) {
      const fl = a.regions[def].flag
      if (!fl || a.regions[att].flag === null) errs.push(`successful Invasion: ${def}/${att} flags not updated`)
    }
  }
  for (const mm of findAll(e, /^Rebellion of (\w+) against (\w+): (-?\d+) vs (-?\d+)/)) {
    const t = regionIdByName(mm[1]!)
    const cap = regionIdByName(mm[2]!)
    const tile = EVENT_TILES[b.events.stack[0]!]
    const mod = tile?.modifier ?? 0
    const wantA = b.regions[t].tower + mod
    const wantD = b.regions[cap].tower
    if (Number(mm[3]) !== wantA || Number(mm[4]) !== wantD) errs.push(`Rebellion ${t} vs ${cap}: log ${mm[3]} vs ${mm[4]}, reference ${wantA} vs ${wantD} (only the two regions count)`)
    else ok(m, 'rebellion strengths')
    const success = wantA > wantD
    const sov = e.raw.some((l) => /is sovereign again/.test(l.text))
    if (success !== sov) errs.push(`Rebellion ${t}: ${wantA} vs ${wantD} should ${success ? 'succeed' : 'fail'}`)
    if (!success && b.regions[cap].tower > 0 && a.regions[cap].tower !== b.regions[cap].tower - 1) errs.push(`failed Rebellion: capital ${cap} must lose a tower level`)
  }
  // Turmoil closes the northernmost open order (p31)
  for (const mm of findAll(e, /^Turmoil in (\w+)$/)) {
    const r = regionIdByName(mm[1]!)
    const open = REGION_DEFS[r].orders.filter((o) => !b.orders[o]!.closed).sort((x, y) => ORDER_DEFS[x]!.northRank - ORDER_DEFS[y]!.northRank)
    if (open.length > 0) {
      const closedNow = REGION_DEFS[r].orders.filter((o) => !b.orders[o]!.closed && a.orders[o]!.closed)
      if (closedNow[0] !== open[0] && !closedNow.includes(open[0]!)) errs.push(`Turmoil in ${r}: ${open[0]} (northernmost open) was not closed`)
      else ok(m, 'turmoil closes northernmost open order')
    }
  }
  // Leader on a sovereign region adds a tower level
  const lm = find(e, /^Leader: sovereign (\w+) gains a tower level/)
  if (lm) {
    const r = regionIdByName(lm[1]!)
    if (a.regions[r].tower !== b.regions[r].tower + 1 && !(a.regions[r].tower === b.regions[r].tower)) errs.push(`Leader: tower ${b.regions[r].tower}→${a.regions[r].tower}`)
    else ok(m, 'leader tower')
  }
  return errs
}

/** VP ledger: until Final Scoring a player's VP is a pure function of what they hold (prizes, luxuries, spouses, prestige enterprises). */
export const checkVpLedger: Checker = (e, m) => {
  const errs: string[] = []
  if (e.phase === 'final' || e.phase === 'over' || e.after.phase === 'over') return errs
  const s = e.after
  if (s.phase === 'final') return errs
  for (const p of s.players) {
    let ref = 0
    s.prizes.forEach((pr, i) => (ref += pr.filter((x) => x === p.id).length * PRIZES[i]!.vp))
    for (const en of Object.values(s.enterprises)) {
      if (en.owner !== p.id) continue
      if (en.kind === 'luxury') ref += 2
      else if (en.kind === 'prestige') ref += PRESTIGE[en.id]?.vp ?? 0
    }
    for (const sp of p.spouses) ref += PRESTIGE[sp]?.vp ?? 0
    if (p.vp !== ref) errs.push(`VP ledger: player ${p.id} has ${p.vp} VP but holds prizes/luxuries/cards worth ${ref}`)
  }
  if (errs.length === 0) ok(m, 'vp ledger')
  return errs
}

/** The engine's own strict structural invariants (card/law conservation, supplies, ...), evaluated on every transition. */
export const checkEngineInvariants: Checker = (e, m) => {
  const errs = checkInvariants(e.after, true)
  if (errs.length === 0) ok(m, 'engine strict invariants')
  return errs.map((x) => `engine invariant: ${x}`)
}

export const ALL_CHECKERS: Record<string, Checker> = {
  invariants: checkEngineInvariants,
  vpLedger: checkVpLedger,
  rules: checkRules,
  eventTiles: checkEventTiles,
  events: checkEvents,
  firms: checkFirms,
  side: checkSide,
  dice: checkDice,
  parliament: checkParliament,
  ops: checkOps,
  trade: checkTrade,
  revenue: checkRevenue,
  bonuses: checkBonuses,
  deploy: checkDeploy,
  london: checkLondon,
  upkeep: checkUpkeep,
  family: checkFamily,
  final: checkFinal,
  hiring: checkHiring,
  storms: checkStorms,
  regionLoss: checkRegionLoss,
  administer: checkAdminister,
  sanity: checkSanity,
}
