// Guide text for the LATE decisions of a turn: Revenue (dividends, Royal Protection), Events in India (defending the Army),
// Parliament (laws, policy dial, voting, taxes, war, Board of Control, Military Oversight), Upkeep and Final Scoring.
// Everything here is read from the real state and the engine's data tables; the rule wording follows docs/text/John_Company_Rules.txt
// (page markers in that file: Revenue p27, Events p28-33, Parliament p34-36, Upkeep p36, Final Scoring p9) and the phase modules
// engine/src/phases/{revenue,upkeep,final,events_attack,events_core,parliament*,laws}.ts.
import { ALLIANCE_BY_ID, DIAL, LAWS, PRESTIGE, PRIZES, SCENARIOS, STANDING, DEBT } from '../../../../engine/src/data/index.js'
import { sharesOf, totalShares } from '../../../../engine/src/mech/basic.js'
import { enterprisesOf, windowsWithPrizes } from '../../../../engine/src/mech/scoring.js'
import type { ArmyPiece, GameState, OfficeId, PlayerId, Presidency, RegionId } from '../../../../engine/src/types.js'
import { PRESIDENCIES } from '../../../../engine/src/types.js'
import { cap, officeName, playerName, regionName } from '../format.js'
import type { GuideEntry, GuideText } from './types.js'
import { polished } from './polish.js'

// ───────────────────────────── small helpers ─────────────────────────────
const gbp = (n: number): string => `£${n}`
const num = (v: unknown, d = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : d)
const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`
const list = (xs: string[]): string => (xs.length <= 1 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`)
const nm = (s: GameState, p: PlayerId | null | undefined): string => playerName(s, p)
const isCrownSeat = (s: GameState, p: PlayerId | null | undefined): boolean => !!s.crown && p === s.crown.seat
const hasLaw = (s: GameState, id: string): boolean => s.company.passedLaws.includes(id)
const who = (s: GameState, p: PlayerId | null | undefined, role: string): string =>
  p === null || p === undefined ? role : isCrownSeat(s, p) ? `${role} (${nm(s, p)}, played by the automaton)` : `${role} (${nm(s, p)})`
const you = (s: GameState, p: PlayerId | null | undefined): string => nm(s, p) // third person: the guide is read by every seat
const expectation = (s: GameState): number => STANDING.expectations[s.company.standing] ?? 0
const standingLine = (s: GameState): string => `Standing ${s.company.standing} of ${STANDING.max}`
const failWarn = (s: GameState, drop: number): string =>
  s.company.standing - drop <= STANDING.failure ? ' That would push Standing off the end of the track: the Company fails and the game goes straight to Final Scoring.' : ''
const clip = (t: string, n: number): string => {
  const one = t.replace(/\s+/g, ' ').trim()
  if (one.length <= n) return one
  const cut = one.slice(0, n)
  const dot = cut.lastIndexOf('. ')
  return dot > n * 0.5 ? cut.slice(0, dot + 1) : `${cut.replace(/\s+\S*$/, '')}...`
}
const lawName = (id: string): string => LAWS[id]?.name ?? cap(id)
const lawLine = (id: string): string => {
  const l = LAWS[id]
  if (!l) return cap(id)
  const sup = l.support === null || typeof l.support !== 'number' ? '' : `starts at ${l.support >= 0 ? '+' : ''}${l.support} support`
  const tag = [l.dilemma ? 'a dilemma' : '', sup].filter(Boolean).join(', ')
  return `${l.name}${tag ? ` (${tag})` : ''}: ${clip(l.text, 240).replace(/(?<!\.\.)\.$/, '')}`
}
const POWER_WORD: Record<string, string> = { social: 'Social', company_share: 'Company Share', shipping: 'Shipping', manufacturing: 'Manufacturing' }
const TARGET_WORD: Record<string, string> = {
  social: 'social enterprises', shipping: 'shipping enterprises', manufacturing: 'manufacturing enterprises', company_share: 'Company shares',
}
const ZONE_WORD: Record<string, string> = { W: 'West Indian', S: 'South Indian', E: 'East Indian' }

/** ["a","b","a"] -> "a (x2) and b" */
const tally = (xs: string[]): string => {
  const m = new Map<string, number>()
  for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1)
  return list([...m].map(([k, n]) => (n > 1 ? `${k} (x${n})` : k)))
}

/** A readable name for an enterprise card id, or a tax-item token ("share:court", "prize:2"). */
function itemName(s: GameState, id: string): string {
  if (id === 'share:court') return 'a Company share from the Court'
  if (id === 'share:chairman') return 'the Chairman\'s own Company share'
  if (id.startsWith('prize:')) return `a family member on Prize ${Number(id.slice(6)) + 1}`
  if (PRESTIGE[id]) return PRESTIGE[id]!.name
  const e = s.enterprises[id]
  if (!e) return cap(id)
  if (e.kind === 'shipyard') return e.ship ? `the ${e.ship} shipyard` : 'a shipyard'
  if (e.kind === 'workshop') return 'a workshop'
  if (e.kind === 'luxury') return 'a luxury'
  return cap(e.kind)
}

/** Items of `target` a family owns (mirrors parliament_util.targetItems). */
function owned(s: GameState, p: PlayerId, target: string): number {
  if (target === 'company_share') return s.court.filter((x) => x === p).length + (s.chairmanShare && s.chairman === p ? 1 : 0)
  return enterprisesOf(s, p).filter((e) => e.type === target).length
}

/** The Company's expenses for the Revenue phase (mirrors revenue.companyExpenses; the phase modules are not importable from the web). */
function expensesNow(s: GameState): { debt: number; armies: number; ships: number; total: number } {
  const debt = s.company.debt * (hasLaw(s, 'law_company_aids_government') ? 2 : 1)
  const sepoy = hasLaw(s, 'law_sepoy_recruitment')
  let armies = 0
  for (const a of PRESIDENCIES) for (const pc of s.armies[a].pieces) if (pc.kind === 'officer' || (pc.kind === 'regiment' && !sepoy)) armies++
  let ships = 0
  for (const sh of Object.values(s.ships)) if (sh.location === 'W' || sh.location === 'S' || sh.location === 'E') ships++
  for (const z of ['W', 'S', 'E'] as const) ships += s.companyShips[z] + s.extraShips[z]
  return { debt, armies, ships, total: debt + armies + ships }
}

/** What a dial space does to the families right now, with the real numbers. */
function spaceEffect(s: GameState, idx: number, extraWindow = false): string {
  const d = DIAL[idx]
  if (!d) return 'nothing'
  const tw = TARGET_WORD[d.target] ?? d.target
  if (d.consequence === 'power') {
    const pos = s.power.tokens.indexOf(d.target)
    return pos > 0
      ? `Power: the ${POWER_WORD[d.target]} marker moves up one place on the Power track, swapping with the marker above it`
      : `Power: the ${POWER_WORD[d.target]} marker is already on top of the Power track, so the Prime Minister swaps any two of the other markers instead`
  }
  const rows = s.players.map((p) => ({ id: p.id, n: owned(s, p.id, d.target), cash: p.cash })).filter((r) => r.n > 0)
  if (d.consequence === 'bonus') {
    return rows.length
      ? `Bonus: every family takes £1 for each of its ${tw} (${rows.map((r) => `${nm(s, r.id)} ${gbp(r.n)}`).join(', ')})`
      : `Bonus on ${tw}, but nobody owns any, so nobody is paid`
  }
  let t = rows.length
    ? `Tax: every family pays £1 for each of its ${tw} (${rows.map((r) => `${nm(s, r.id)} ${gbp(r.n)}`).join(', ')})`
    : `Tax on ${tw}, but nobody owns any, so nobody pays`
  const broke = rows.filter((r) => r.cash < r.n)
  if (broke.length) t += `; ${list(broke.map((r) => nm(s, r.id)))} cannot cover it and would have to hand ${broke.length === 1 ? 'an item' : 'items'} back`
  const windows = (d.windowTax && !hasLaw(s, 'law_window_tax_repeal')) || extraWindow
  if (windows) {
    const w = s.players.map((p) => ({ id: p.id, w: windowsWithPrizes(s, p.id) })).filter((r) => r.w > 0)
    t += `. Window tax as well: every family pays £1 for each window icon on its enterprises and on family members living on prizes (${w.length ? w.map((r) => `${nm(s, r.id)} ${gbp(r.w)}`).join(', ') : 'nobody has any'})`
  }
  return t
}

const dialName = (idx: number): string => {
  const d = DIAL[idx]
  if (!d) return 'nothing'
  const word = d.consequence === 'tax' ? 'Tax' : d.consequence === 'bonus' ? 'Bonus' : 'Power'
  return `${word}${d.windowTax ? ' and window tax' : ''} on ${TARGET_WORD[d.target] ?? d.target}`
}

/** "Hastings" -> role text for the person who stands in for a Commander. */
function armyActor(s: GameState, pres: Presidency, p: PlayerId | null): string {
  if (s.armies[pres].commander === p) return `The Commander of the Army of ${cap(pres)}`
  if (s.offices.military_affairs.holder === p) return `Military Affairs, standing in for the vacant Commander of ${cap(pres)}`
  return `The Chairman, standing in for the vacant Commander of ${cap(pres)}`
}

const pieceStrength = (pc: ArmyPiece): number => (pc.kind === 'alliance' ? (ALLIANCE_BY_ID[pc.id]?.strength ?? 1) : 1)
function armySummary(s: GameState, pres: Presidency): { ready: number; text: string } {
  const pcs = s.armies[pres].pieces.filter((x) => !x.exhausted)
  const officers = pcs.filter((x) => x.kind === 'officer').length
  const regs = pcs.filter((x) => x.kind === 'regiment').length
  const allies = pcs.filter((x) => x.kind === 'alliance').map((x) => (x.kind === 'alliance' ? `${ALLIANCE_BY_ID[x.id]?.name ?? cap(x.id)} (${pieceStrength(x)})` : ''))
  const bits = [officers ? plural(officers, 'officer') : '', regs ? plural(regs, 'regiment') : '', ...allies].filter(Boolean)
  return { ready: pcs.reduce((n, x) => n + pieceStrength(x), 0), text: bits.length ? list(bits) : 'nothing' }
}

/** Who votes first: the Crown when it sits at the table (regular vote), else the Prime Minister. */
const firstVoter = (s: GameState): PlayerId => (s.crown ? s.crown.seat : s.parliament.pm)

const voteCtx = (s: GameState): { order?: PlayerId[]; idx?: number; round?: number; special?: boolean } | undefined =>
  (s.ctx as { vote?: { order?: PlayerId[]; idx?: number; round?: number; special?: boolean } }).vote

// ───────────────────────────── entries ─────────────────────────────
export const ENTRIES: GuideEntry[] = polished([
  // ───── Revenue ─────
  {
    kinds: ['econ_dividends'],
    focus: () => ['tracks.balance', 'tracks.standing', 'court'],
    text(s, p): GuideText {
      const cost = num(p.data.cost, totalShares(s))
      const max = num(p.data.max)
      const exp = expectation(s)
      const mine = p.player === null ? 0 : sharesOf(s, p.player)
      const need = cost > 0 ? Math.floor(exp / cost) + 1 : 0
      const e = expensesNow(s)
      const enth =
        s.company.standing >= STANDING.max
          ? 'Standing is already at the top of its track, so more cash paid out cannot raise it further.'
          : need <= max
            ? `Paying ${plural(need, 'dividend')} (${gbp(need * cost)}) would beat the Expectation of ${gbp(exp)} and lift Standing one space (Public Enthusiasm).`
            : `Even the largest payout (${gbp(max * cost)}) cannot beat the Expectation of ${gbp(exp)}, so Standing will not rise this turn.`
      return {
        who: who(s, p.player, 'The Chairman'),
        what: `Choose how many dividends the Company pays, from none up to ${max}. One dividend costs the Company ${gbp(cost)} out of the Balance (£1 for each of the ${cost} Company shares, the Chairman's own share included) and pays each shareholder £1 per share they hold. The Balance is ${gbp(s.company.balance)}; ${you(s, p.player)}'s family holds ${plural(mine, 'share')}, so every dividend puts ${gbp(mine)} in its pocket.`,
        why: `A dividend turns the Company's money into families' money, which is the main way shareholders get paid (rulebook p27). This turn's bills and Expectations check are already settled, so what is left is the Chairman's to give out. Anything that stays in the Balance is not a safe reserve: next turn the Chairman must hand all of it to the offices' treasuries, where it is spent on trade dice and ships. ${enth}`,
        tip: `Next turn's bills (about ${gbp(e.total)} at today's debt, army and fleet: ${gbp(e.debt)} debt, ${gbp(e.armies)} soldiers, ${gbp(e.ships)} ships) will have to be met from the trade income of that turn. If it falls short, the Company takes emergency loans and Standing drops, so a Balance you leave behind only helps by paying for trade. The Chairman is not forced to pay anything, but the other shareholders will want to be paid.`,
        next: 'Revenue ends and the Events in India phase begins: the storm die is rolled and event tiles strike the subcontinent, followed by Parliament.',
      }
    },
  },
  {
    kinds: ['econ_royal_protection'],
    focus: () => ['tracks.balance', 'tracks.debt', 'tracks.standing'],
    text(s, p): GuideText {
      const loans = num(p.data.loans)
      const shortfall = num(p.data.shortfall)
      const drop = loans >= 3 ? 2 : 1
      const newDebt = Math.min(DEBT.max, s.company.debt + loans)
      const total = s.company.balance + shortfall
      const lowStanding = s.company.standing - 1 <= STANDING.failure
      return {
        who: who(s, p.player, 'The Chairman'),
        what: `The Company owes ${gbp(total)} in expenses but its Balance is ${gbp(s.company.balance)}, which leaves ${gbp(shortfall)} unpaid. That means ${plural(loans, 'emergency loan')} (each loan adds £5 to the Balance and pushes the Debt marker one space right, from ${s.company.debt} to ${newDebt}). You may instead discard the Royal Protection law to dodge the loans completely.`,
        why: `Taking the loans raises Debt (every Debt space is £1 more in expenses every turn from now on) and the Public Embarrassment penalty lowers Standing by ${drop} (${plural(loans, 'loan')}; three or more cost two spaces). Afterwards the Balance is set to £0, so the Company will also miss its Expectation of ${gbp(expectation(s))} and lose one more Standing space.${failWarn(s, drop + 1)} Discarding Royal Protection (rulebook p27 plus the law card) cancels the loans and the unpaid expenses, so only the missed Expectation costs a Standing space${lowStanding ? ' (and with Standing this low even that would end the game)' : ''}, but the law is gone for good.`,
        tip: 'Royal Protection is a one-use shield. If the Company is in deep trouble or Standing is close to the Failure space, using it is usually right; if the shortfall is small, keeping the law for a worse turn can be worth a loan.',
        next: 'Either way the Balance is now zero, so Expectations are checked against an empty Balance (Standing drops one more space), no dividends can be paid, and the Events in India phase follows.',
      }
    },
  },

  // ───── Upkeep and Final Scoring ─────
  {
    kinds: ['econ_upkeep'],
    focus: () => ['prizes'],
    text(s, p): GuideText {
      const owed = num(p.data.owed)
      const cash = num(p.data.cash)
      const have = Array.isArray(p.data.have) ? (p.data.have as number[]) : []
      const rows = have
        .map((n, i) => (n > 0 ? `${plural(n, 'family member')} on Prize ${i + 1} (upkeep £${PRIZES[i]!.upkeep} each, ${PRIZES[i]!.vp} VP each)` : ''))
        .filter(Boolean)
      const last = s.turn >= s.finalTurn
      return {
        who: who(s, p.player, 'A family paying upkeep'),
        what: `${you(s, p.player)}'s family owes ${gbp(owed)} upkeep for its members on prizes: ${list(rows)}. It has only ${gbp(cash)}. Choose which members stay; you must keep as many as the cash can pay for, and the rest leave their prize.`,
        why: `Every family member living on a prize costs its upkeep each turn. Each one you cannot pay for goes back to your supply and you lose that prize's Victory Points (rulebook p36). Members whose upkeep is free are never at risk.`,
        tip: `Cash can change hands at any time, so ask another family for a loan or a gift before you commit: ${gbp(Math.max(0, owed - cash))} more would save every member. Prefer to keep the members on the prizes worth the most VP per pound of upkeep.`,
        next: last
          ? 'After the remaining families pay, this is the final turn, so Refresh is skipped and Final Scoring begins.'
          : 'The remaining families pay (in turn order from the Prime Minister), then Refresh readies the board (writers go home, exhausted soldiers wake) and the next turn begins (a Deregulation vote may come first, then the London Season).',
      }
    },
  },
  {
    kinds: ['econ_retire'],
    focus: () => ['prizes', 'pensioners'],
    text(s, p): GuideText {
      const n = num(p.data.pensioners)
      const cash = p.player === null ? 0 : (s.players[p.player]?.cash ?? 0)
      const afford = PRIZES.filter((z) => z.cost <= cash)
      const best = afford[afford.length - 1]
      return {
        who: who(s, p.player, 'A retiring family'),
        what: `Final Scoring: every office has just rolled one last time for retirement, and ${you(s, p.player)}'s family now has ${plural(n, 'pensioner')} (family members who have left office). Each one can retire to a prize by paying its cost, or the family can decline and keep the cash. ${you(s, p.player)} holds ${gbp(cash)}${best ? `, enough for Prize ${best.index + 1} (£${best.cost}, ${best.vp} VP) at full price` : ', not enough for any prize at full price'}; spouse discounts can bring the price down.`,
        why: 'Final Scoring (rulebook p9): money is worth nothing once the game ends, so unspent cash is wasted, while a prize converts it into Victory Points. Unlike the London Season, no prestige cards are gained. The player with the most Victory Points wins; ties go to whoever has the most window icons, then Prime Minister order.',
        tip: `Spend what you have, because nothing carries over. The higher prizes give the most Victory Points per pound (Prize 4 is £${PRIZES[3]!.cost} for ${PRIZES[3]!.vp} VP, Prize 5 is £${PRIZES[4]!.cost} for ${PRIZES[4]!.vp} VP), but each pensioner can retire only once, so with several pensioners plan which prize each one takes. Trading and promises are over now.`,
        next: 'Once every family has decided, the remaining pensioners are discarded and the final ranking by Victory Points is announced.',
      }
    },
  },

  // ───── Events in India ─────
  {
    kinds: ['events_defend'],
    focus: (s, p) => {
      const pres = p.data.presidency as Presidency
      const attacks = (p.data.attacks as { region: RegionId }[] | undefined) ?? []
      return [`armies.${pres}`, ...attacks.map((a) => `map.domes.${a.region}`), ...attacks.map((a) => `map.unrest.${a.region}`)]
    },
    text(s, p): GuideText {
      const pres = p.data.presidency as Presidency
      const attacks = (p.data.attacks as { region: RegionId; kind: string; by?: RegionId; strength: number; primary: boolean }[] | undefined) ?? []
      const sum = armySummary(s, pres)
      const describe = (a: (typeof attacks)[number]): string => {
        const unrest = s.regions[a.region]?.unrest ?? 0
        const kind =
          a.kind === 'invasion' ? `an invasion from ${a.by ? regionName(a.by) : 'a neighbouring empire'}`
            : a.kind === 'foreign' ? 'a foreign invasion'
              : a.kind === 'rebellion' ? 'a rebellion'
                : 'a further rebellion fed by unrest'
        return `${kind} against ${regionName(a.region)} (strength ${a.strength}${unrest > 0 ? `, which counts ${plural(unrest, 'unrest cube')}` : ''})`
      }
      const need = attacks.length ? Math.min(...attacks.map((a) => a.strength)) : 0
      const hopeless = attacks.length > 0 && sum.ready < need
      const invading = attacks.some((a) => a.kind === 'invasion' && a.primary)
      const lostSoFar = s.company.regionsLostThisTurn
      const loss = lostSoFar + 1
      const remaining = num((s.ctx as { remaining?: number }).remaining)
      return {
        who: who(s, p.player, armyActor(s, pres, p.player)),
        what: `The Army of ${cap(pres)} is under attack: ${list(attacks.map(describe))}. Choose which ready pieces to exhaust (turn tired) to answer ${attacks.length > 1 ? 'one of the attacks' : 'it'}; their strengths must add up to at least the attack. The Army has ${sum.text} ready, strength ${sum.ready} in all.${hopeless ? ' That is less than the attack needs, so every ready piece is exhausted and the region will probably fall.' : ''}`,
        why: `If the exhausted pieces match the attack, it fails: the unrest is cleared${invading ? ', the invader loses a tower level' : ''} and the Commander earns a trophy (rulebook p33). If not, the Company loses the region (p29): the Commander is dismissed and loses half their trophies, every officer in the Army rolls and is lost on a 6, the Governor there is removed, local rulers take over, and Standing drops by ${loss} (more for each further region lost this turn).${failWarn(s, loss)}`,
        tip: 'You may not exhaust more than you need. Exhausted pieces stay tired until Refresh, so what you spend here is not there for the next attack on the same Army; with several attacks, answer the ones you can win and note that a lost region costs more Standing each time.',
        next: remaining > 0
          ? `Any other attacks on the Company are resolved, then ${plural(remaining, 'more event tile')} strike India and finally Parliament Meets.`
          : 'Any other attacks on the Company are resolved, then the Events phase ends and Parliament Meets (or Final Scoring if the Company has failed).',
      }
    },
  },

  // ───── Parliament: choosing a law ─────
  {
    kinds: ['parl_law'],
    focus: () => ['tracks.votes'],
    text(s, p): GuideText {
      const revealed = (p.data.revealed as string[] | undefined) ?? []
      const canDraw = !!p.data.canDraw
      return {
        who: who(s, p.player, 'The Prime Minister'),
        what: `Pick the law Parliament will vote on. Revealed so far: ${revealed.map(lawLine).join(' | ')}.${canDraw ? ` You may instead draw another law (${revealed.length} of 3 revealed) and choose from all of them.` : ' No more can be drawn, so you must choose one of these.'}`,
        why: 'The Prime Minister chooses what Parliament debates, and the law stays in effect for the rest of the game if it passes (rulebook p34). The vote starts at the law\'s printed support: it passes if the support is 0 or higher once voting ends and fails at -1 or lower. The Prime Minister also gains a passed-law token (worth +1 Power) when it passes.',
        tip: `Look at the starting support: a law that starts well below 0 needs lots of votes for it, which costs you money. ${canDraw ? 'Drawing again is a gamble: a dilemma (a law marked Dilemma, with a harmful "if failed" result) must be taken the moment it appears, and the laws you did not pick are discarded.' : ''}`.trim(),
        next: 'You will then turn the policy dial (the tax, bonus or power effect that goes with the law), then everyone votes.',
      }
    },
  },
  {
    kinds: ['parl_old_ideas'],
    focus: () => ['tracks.votes'],
    text(s, p): GuideText {
      const pool = (p.data.candidates as string[] | undefined) ?? []
      return {
        who: who(s, p.player, 'The Prime Minister'),
        what: `Old Ideas Made New! lets you take any one law from the discard pile and put it to a vote instead. Choose from: ${pool.map(lawLine).join(' | ')}.`,
        why: 'This dilemma card revives an old law, even another dilemma. After the vote, all discards, the laws drawn this turn and Old Ideas itself are shuffled back into the deck (law card text), so nothing is lost for good.',
        tip: 'Pick a law you want in force or one the table cannot afford to fail. Laws that failed earlier come back with a fresh vote, so a law that was once voted down may pass with different cash on the table.',
        next: 'You then turn the policy dial for that law, and everyone votes.',
      }
    },
  },
  {
    kinds: ['parl_impeach_pick'],
    focus: () => ['tracks.votes'],
    text(s, p): GuideText {
      const offices = (p.data.offices as OfficeId[] | undefined) ?? []
      const cands = offices.map((o) => `${officeName(o)} (${nm(s, s.offices[o].holder)})`)
      return {
        who: who(s, p.player, 'The Prime Minister'),
        what: `Public Demands Impeachment! needs a target before the vote: pick one officeholder to be impeached. Choose from ${list(cands)}.`,
        why: 'If the law passes, the chosen officeholder is removed: their family member returns to supply and the office goes to the Vacant Offices box to be filled at the next Hiring phase. If it fails, the Company\'s Standing drops one space, which can even end the game (law card text).',
        tip: 'Pick someone whose removal helps you and hurts your rivals, but remember that every family loses if the vote fails, because Standing falls. The target can fight back by voting against it.',
        next: 'You will turn the policy dial next, then everyone votes on the impeachment.',
      }
    },
  },

  // ───── Parliament: the policy dial ─────
  {
    kinds: ['parl_policy'],
    focus: () => ['tracks.powerTree'],
    text(s, p): GuideText {
      const cw = num(p.data.cw)
      const ccw = num(p.data.ccw)
      const law = s.parliament.current?.lawId
      return {
        who: who(s, p.player, 'The Prime Minister'),
        what: `Turn the policy dial for ${law ? lawName(law) : 'this law'}. Clockwise it lands on ${dialName(cw)}; counter-clockwise it lands on ${dialName(ccw)}. If the law passes, that space is carried out for all families: clockwise, ${spaceEffect(s, cw)}. Counter-clockwise, ${spaceEffect(s, ccw)}.`,
        why: 'Every law is paired with a policy that hits all families at once (rulebook p34): Tax makes each family pay £1 per item of that kind it owns (and hand items back if it cannot), Bonus pays £1 per item, and Power moves that kind of enterprise up the Power track, which decides how much Power each of them is worth at the end. The dial stops at the first space matching the law\'s icon in the direction you pick.',
        tip: 'Check who owns most of the target kind: Tax hurts them and Bonus pays them. A policy only happens if the law passes. If it fails, the Opposition Leader becomes Prime Minister and moves the dial one space from here instead.',
        next: `Voting begins with ${nm(s, firstVoter(s))}${s.enterprises['ent_tax_collectors']?.owner != null ? ' (first the owner of the Tax Collectors may add a window tax to a Tax policy)' : ''}.`,
      }
    },
  },
  {
    kinds: ['parl_taxcoll'],
    focus: () => ['prizes'],
    text(s, p): GuideText {
      const idx = num(p.data.policyIndex, s.parliament.current?.policyIndex ?? 0)
      const pm = s.parliament.pm
      const w = s.players.map((x) => ({ id: x.id, w: windowsWithPrizes(s, x.id) })).filter((r) => r.w > 0)
      return {
        who: who(s, p.player, 'The owner of the Tax Collectors'),
        what: `The proposed policy is ${dialName(idx)}. As owner of the Tax Collectors you may add a window tax to it: if the law passes, every family also pays £1 for each window icon on its enterprises and on family members living on prizes (${w.length ? w.map((r) => `${nm(s, r.id)} ${gbp(r.w)}`).join(', ') : 'nobody has any yet'}).`,
        why: `The Tax Collectors card lets its owner make a plain Tax policy hurt more. ${p.player === pm ? 'You are the Prime Minister, so no one else needs to agree.' : `The Prime Minister (${nm(s, pm)}) must consent first.`} Anyone who cannot pay hands back the enterprise or the prize member that carries the windows.`,
        tip: `Add it only if you pay little yourself (you have ${plural(p.player === null ? 0 : windowsWithPrizes(s, p.player), 'window icon')}) while rivals with prize members and luxuries pay a lot. The window tax only applies if the law passes.`,
        next: `Voting on the law begins with ${nm(s, firstVoter(s))}.`,
      }
    },
  },
  {
    kinds: ['parl_taxcoll_consent'],
    focus: () => ['prizes'],
    text(s, p): GuideText {
      const w = s.players.map((x) => ({ id: x.id, w: windowsWithPrizes(s, x.id) })).filter((r) => r.w > 0)
      return {
        who: who(s, p.player, 'The Prime Minister'),
        what: `The owner of the Tax Collectors wants to add a window tax to your policy. If you consent and the law passes, every family pays £1 per window icon (${w.length ? w.map((r) => `${nm(s, r.id)} ${gbp(r.w)}`).join(', ') : 'nobody has any yet'}).`,
        why: 'Adding a window tax to a Tax policy needs the Prime Minister\'s consent unless the Prime Minister owns the card (Tax Collectors card text). Anyone who cannot pay loses the enterprise or prize member carrying the windows, so it can cost you too.',
        tip: `Compare what your own family would pay (${p.player === null ? 0 : windowsWithPrizes(s, p.player)} window icons) with what your rivals pay, and see what you can get in return for agreeing.`,
        next: `Voting on the law begins with ${nm(s, firstVoter(s))}.`,
      }
    },
  },

  // ───── Parliament: voting ─────
  {
    kinds: ['parl_vote'],
    focus: () => ['tracks.votes', 'votePass', 'voteFail'],
    text(s, p): GuideText {
      const lawId = typeof p.data.law === 'string' ? p.data.law : (s.parliament.current?.lawId ?? '')
      const support = num(p.data.support, s.parliament.current?.support ?? 0)
      const cost = num(p.data.cost, 1)
      const cash = num(p.data.cash)
      const cards = (p.data.cards as { id: string; votes: number }[] | undefined) ?? []
      const sides = (p.data.sides as string[] | undefined) ?? ['for', 'against']
      const lead = (p.data.oppositionLeader ?? s.parliament.oppositionLeader) as number | null
      const pm = s.parliament.pm
      const v = voteCtx(s)
      const special = !!v?.special
      const isPm = p.player === pm
      const cashVotes = Math.floor(cash / cost)
      const cardVotes = cards.reduce((n, c) => n + c.votes, 0)
      const coal = ((p.data.coalitionTargets as number[] | undefined) ?? []).length > 0 && sides.includes('against')
      const nextVoter = v?.order && v.idx !== undefined ? v.order[v.idx + 1] : undefined
      const status =
        support >= 0
          ? `As things stand it passes; it takes ${plural(support + 1, 'net vote')} against to push support to -1 and sink it.`
          : `As things stand it fails; it takes ${plural(-support, 'net vote')} for to bring it back to 0 and save it.`
      const role = isPm ? 'The Prime Minister' : lead === p.player ? 'The Opposition Leader' : 'A voter'
      return {
        who: who(s, p.player, role),
        what: `Vote on ${lawName(lawId)} (support now ${support >= 0 ? '+' : ''}${support}; round ${num(p.data.round, 1)}). Each ${gbp(cost)} you spend is one vote, so ${gbp(cash)} buys up to ${plural(cashVotes, 'vote')}${cards.length ? `, and your enterprise cards are worth ${plural(cardVotes, 'more vote')} (${list(cards.map((c) => `${itemName(s, c.id)} for ${c.votes}`))})` : ''}. You may vote ${sides.length === 1 ? `only ${sides[0]} the law${isPm && !special ? ' (the Prime Minister cannot vote against their own law)' : sides[0] === 'against' ? ' (you have already joined the Opposition)' : ''}` : 'for or against the law'}, or cast no votes at all. ${status}`,
        why: special
          ? 'This is the special session on Deregulation (rulebook p36): if it passes, Company Debt is halved, Standing jumps to the S space, the Company loses its trade monopoly and families may start private firms. If it fails, the value of Company shares grows and the Prime Minister stays.'
          : `Voting decides whether the law and its policy take effect (rulebook p35-36). Anyone who votes against joins the Opposition and can never vote for it again; whoever casts the most votes against is the Opposition Leader${lead !== null ? ` (now ${nm(s, lead)})` : ''} and becomes Prime Minister if the law fails. Money spent on votes is paid to the bank for good, while cards are only turned sideways until the vote ends.`,
        tip: `${coal ? 'You can also cast opposition votes on behalf of another family with its consent (a coalition), which counts toward the Opposition Leader. ' : ''}Do not overspend: only the final tally matters, and later voters can always answer. Cards cost nothing and only turn sideways until the vote ends, so use them before spending cash.`,
        next: nextVoter !== undefined ? `${nm(s, nextVoter)} votes next in clockwise order.` : 'After this vote, the Prime Minister decides whether to start another voting round or to resolve the vote.',
      }
    },
  },
  {
    kinds: ['parl_coalition'],
    focus: () => ['tracks.votes'],
    text(s, p): GuideText {
      const voter = num(p.data.voter)
      return {
        who: who(s, p.player, 'A family asked to join a coalition'),
        what: `${nm(s, voter)} wants to cast votes against the law in your name. If you consent, those votes count as yours and you join the Opposition; if you refuse, they cannot vote for you.`,
        why: 'A coalition lets families pool their votes against a law (rulebook p35). The votes are added to the total of the family named, which decides who becomes Opposition Leader, the player who takes over as Prime Minister if the law fails. The family joining must be, or become, part of the Opposition, so it can never vote for the law later.',
        tip: `Consent only if you want the law to fail, or if you want the credit: with these votes ${you(s, p.player)} may become the Opposition Leader.`,
        next: 'Voting continues with the next family in clockwise order.',
      }
    },
  },
  {
    kinds: ['parl_continue'],
    focus: () => ['tracks.votes', 'votePass', 'voteFail'],
    text(s, p): GuideText {
      const support = num(p.data.support, s.parliament.current?.support ?? 0)
      const lawId = s.parliament.current?.lawId ?? ''
      const round = voteCtx(s)?.round ?? 1
      const lead = s.parliament.oppositionLeader
      return {
        who: who(s, p.player, 'The Prime Minister'),
        what: `Everyone has voted this round (round ${round}). Support for ${lawName(lawId)} stands at ${support >= 0 ? '+' : ''}${support}, so it ${support >= 0 ? 'would pass' : 'would fail'} if you stop now. Start another round of voting, or resolve the vote.`,
        why: `A vote passes if support is 0 or more when voting stops, otherwise it fails (rulebook p35-36). Only the Prime Minister can call another round, and a round in which nobody casts a vote ends the vote by itself. If the law fails, ${lead !== null ? `${nm(s, lead)} (the Opposition Leader)` : 'nobody voted against it, so the Prime Minister stays and no policy is enacted'}${lead !== null ? ' takes the Prime Minister dial and enacts the policy instead' : ''}.`,
        tip: support >= 0 ? 'If you are happy with the margin, stop now before the opposition spends more. If it is thin, another round gives rivals the chance to pile on.' : 'If you want this law to pass you need another round, and every vote for it will cost money.',
        next: support >= 0
          ? 'If you resolve now: the policy takes effect, then the law\'s own effect, and the phase moves on to Upkeep.'
          : 'If you resolve now the law fails, any "if failed" penalty applies, and the Opposition Leader takes over the Prime Minister dial.',
      }
    },
  },
  {
    kinds: ['parl_fail_policy'],
    focus: () => ['tracks.powerTree'],
    text(s, p): GuideText {
      const cw = num(p.data.cw)
      const ccw = num(p.data.ccw)
      const tc = !!p.data.taxCollectors
      return {
        who: who(s, p.player, 'The new Prime Minister'),
        what: `The law failed and ${you(s, p.player)}, who led the opposition, now holds the Prime Minister dial. Move the policy to a neighbouring space and enact it at once: clockwise, ${spaceEffect(s, cw)}. Counter-clockwise, ${spaceEffect(s, ccw)}.${tc ? ' As owner of the Tax Collectors you may also add a window tax to a Tax policy.' : ''}`,
        why: 'When a law fails the Opposition Leader is rewarded with the Prime Minister dial (rulebook p36). The failed law is discarded, and the policy is enacted anyway, but from a space of your choosing next to the one picked before the vote. Prime Minister is worth +2 Power at the end of the game.',
        tip: 'Pick the neighbouring space that taxes your rivals most, or pays you a bonus. You pay too, so check your own holdings in the numbers above.',
        next: 'The policy is carried out, then any "if failed" effect of the law, and the game goes on to Upkeep.',
      }
    },
  },

  // ───── Parliament: policy consequences ─────
  {
    kinds: ['parl_tax_return'],
    focus: () => ['court'],
    text(s, p): GuideText {
      const owedAmt = num(p.data.owed)
      const cash = num(p.data.cash)
      const items = tally(((p.data.items as string[] | undefined) ?? []).map((i) => itemName(s, i)))
      const give = Math.max(0, owedAmt - cash)
      return {
        who: who(s, p.player, 'A taxpayer'),
        what: `The tax comes to ${gbp(owedAmt)} (£1 for each taxed item you own) but ${you(s, p.player)} has only ${gbp(cash)}. All the cash is taken and ${plural(give, 'item')} must go back to the supply. Choose what to return from: ${items}.`,
        why: 'Parliament\'s Tax policy (rulebook p34) charges £1 for each item of the targeted kind. What cannot be paid for is returned to the supply, and its Victory Points and Power are lost, even if it is the Chairman\'s own Company share.',
        tip: 'Keep the items that earn the most (votes, Power, income). Other families can still lend you cash before you decide, which would save the item.',
        next: 'The next family taxed pays in turn order from the Prime Minister, then the law\'s own effect (if any) is carried out.',
      }
    },
  },
  {
    kinds: ['parl_window_return'],
    focus: () => ['prizes'],
    text(s, p): GuideText {
      const owedAmt = num(p.data.owed)
      const cash = num(p.data.cash)
      const items = tally(((p.data.items as { item: string; w: number }[] | undefined) ?? []).map((i) => `${itemName(s, i.item)} (${plural(i.w, 'window')})`))
      return {
        who: who(s, p.player, 'A taxpayer'),
        what: `The window tax is ${gbp(owedAmt)} (£1 per window icon on your enterprises and on your family members living on prizes) but ${you(s, p.player)} has only ${gbp(cash)}. Choose what to return to the supply from: ${items}.`,
        why: 'A window tax (rulebook p34) is charged on every window icon you own. Anything you cannot pay for is returned, whether an enterprise or a family member on a prize (who then loses their VP). You may only return what you could not afford to keep.',
        tip: 'Return the item that costs you least: a luxury is cheap to lose, a family member on a high prize is expensive. A quick loan from another family could save the lot.',
        next: 'Remaining families pay in turn order, then the law\'s own effect is carried out.',
      }
    },
  },
  {
    kinds: ['parl_power_swap'],
    focus: () => ['tracks.powerTree'],
    text(s, p): GuideText {
      const t = (p.data.tokens as string[] | undefined) ?? s.power.tokens
      return {
        who: who(s, p.player, 'The Prime Minister'),
        what: `${POWER_WORD[t[0] ?? ''] ?? 'The target'} is already top of the Power track, so you swap any two of the other three markers instead. They sit: second ${POWER_WORD[t[1] ?? '']}, bottom left ${POWER_WORD[t[2] ?? '']}, bottom right ${POWER_WORD[t[3] ?? '']}.`,
        why: 'The Power track decides how much Power each kind of enterprise and Company share is worth at the end (2, 1, 0, 0 from the top). Power wins the Power Award in Final Scoring (rulebook p9), so moving a marker up helps whoever owns the most of that kind.',
        tip: 'Look at which families own the most of each kind. Lift a kind you own many of and drop one your rivals hold.',
        next: 'The policy is finished; the law\'s own effect (if any) follows, then Upkeep.',
      }
    },
  },

  // ───── Parliament: immediate law effects ─────
  {
    kinds: ['parl_war_ship'],
    focus: () => ['seaZones'],
    text(s, p): GuideText {
      const left = num(p.data.left)
      const cands = ((p.data.candidates as string[] | undefined) ?? []).map((c) => {
        if (c.startsWith('ship:')) return c.slice(5)
        if (c === 'company:china') return 'the Company ship in China'
        return `a Company ship in the ${ZONE_WORD[c.slice(8)] ?? c.slice(8)} zone`
      })
      return {
        who: who(s, p.player, 'The Prime Minister'),
        what: `War Against France! passed. Choose a ship to return (${left} left to return). Ships in play: ${list(cands)}.`,
        why: 'The war costs the fleet: three ships that are not extras go back to their shipyard (private ships) or to the supply (Company ships), as the law card says. The Prime Minister decides who loses.',
        tip: 'Ships returned to a shipyard are not destroyed; they can be put to sea again later. Company ships and private ships both count, so weigh whose trade you hurt.',
        next: 'After the ships, the Prime Minister picks three officers or regiments to return.',
      }
    },
  },
  {
    kinds: ['parl_war_army'],
    focus: () => PRESIDENCIES.map((a) => `armies.${a}`),
    text(s, p): GuideText {
      const left = num(p.data.left)
      const cands = ((p.data.candidates as string[] | undefined) ?? []).map((c) => {
        const [kind, army, owner] = c.split(':')
        return kind === 'regiment' ? `a regiment of ${cap(army ?? '')}` : `${nm(s, Number(owner))}'s officer in ${cap(army ?? '')}`
      })
      return {
        who: who(s, p.player, 'The Prime Minister'),
        what: `War Against France! passed. Choose an officer or regiment to return (${left} left to return). Available: ${tally(cands)}.`,
        why: 'The war also costs soldiers: three officers or regiments return to their supplies (law card). A regiment is the Company\'s; an officer is a family member who goes back to that family.',
        tip: 'Fewer regiments mean smaller Company expenses but a weaker defence against rebellion. Pull officers from a family you want to hurt.',
        next: 'Once all picks are made, the phase moves on to Upkeep.',
      }
    },
  },

  // ───── Parliament: Board of Control and Military Oversight ─────
  {
    kinds: ['parl_boc'],
    focus: (s, p) => [`offices.${String(p.data.office)}`],
    text(s, p): GuideText {
      const office = p.data.office as OfficeId
      const holder = p.data.holder as number
      return {
        who: who(s, p.player, 'The Prime Minister'),
        what: `The Board of Control law is in force: now that the ${officeName(office)} has finished acting, you may remove ${nm(s, holder)} from that office, or leave it alone.`,
        why: 'Once per turn, after any office but the Chairman has acted, the Prime Minister may remove its holder (law card). Their family member goes back to supply and the office joins the Vacant Offices box to be hired again at the next Hiring phase.',
        tip: 'The office has already acted this turn, so removing its holder costs the Company nothing right now. You can do this only once per turn, so save it for a holder you really want out.',
        next: 'The Company Operation goes on with the next office.',
      }
    },
  },
  {
    kinds: ['parl_mo_demote'],
    focus: () => PRESIDENCIES.map((a) => `armies.${a}.commander`),
    text(s, p): GuideText {
      const armies = (p.data.armies as Presidency[] | undefined) ?? []
      const names = armies.map((a) => `${cap(a)} (${nm(s, s.armies[a].commander)})`)
      return {
        who: who(s, p.player, 'The Prime Minister'),
        what: `Military Oversight is in force and Military Affairs has just acted. You may demote one Commander to an ordinary officer and then appoint a Commander from the officers in that Army. Commanders now: ${list(names)}. Or decline.`,
        why: 'Military Oversight (law card) lets the Prime Minister shake up the Army leadership once per turn. A Commander earns trophies when an Army wins and gains Power; the demoted player stays in the Army as an officer. Appointing your own officer needs the consent of the other officer owners (the nepotism rule, rulebook p14).',
        tip: 'You may decline. A demoted Commander becomes an ordinary officer in the same Army, so you can still re-appoint them if no one better stands in the Army.',
        next: 'If you demote someone you appoint the replacement next; otherwise the Company Operation continues with the Presidencies.',
      }
    },
  },
  {
    kinds: ['parl_mo_appoint'],
    focus: (s, p) => [`armies.${String(p.data.army)}.commander`],
    text(s, p): GuideText {
      const army = String(p.data.army)
      const cands = ((p.data.candidates as number[] | undefined) ?? []).map((c) => nm(s, c))
      return {
        who: who(s, p.player, 'The Prime Minister'),
        what: `Appoint the new Commander of the Army of ${cap(army)} from its officers. Candidates: ${list(cands)}. The chosen officer is promoted to Commander.`,
        why: 'Under Military Oversight (law card) the Prime Minister names the new Commander. If you pick your own family\'s officer, every other family with an officer in that Army must consent (nepotism, rulebook p14); a refusal sends you back to choose again.',
        tip: 'The Commander gains trophies from won defences and loses half of them when a region falls, so the post is a mixed blessing. Choose a rival if you doubt the Army will hold.',
        next: 'If you picked your own officer the other families are asked to consent; then the Company Operation continues.',
      }
    },
  },
  {
    kinds: ['parl_mo_consent'],
    focus: () => PRESIDENCIES.map((a) => `armies.${a}.commander`),
    text(s, p): GuideText {
      const cand = num(p.data.candidate, s.parliament.pm)
      return {
        who: who(s, p.player, 'An officer owner asked to consent'),
        what: `The Prime Minister (${nm(s, cand)}) wants to appoint their own officer as Commander of an Army where ${you(s, p.player)} also has an officer. Consent or refuse.`,
        why: 'Appointing your own family member is nepotism, and under the hiring rules (rulebook p14) the other candidates must consent. If anyone refuses, the Prime Minister must choose someone else.',
        tip: 'Consent only if you get something in return or if you do not mind the Prime Minister gaining the post.',
        next: 'If everyone consents the officer becomes Commander; otherwise the Prime Minister chooses another officer.',
      }
    },
  },

  // ───── Special session ─────
  {
    kinds: ['parl_special_call'],
    focus: () => ['tracks.standing', 'tracks.debt'],
    text(s, p): GuideText {
      const lined = num(p.data.lined, 1)
      const standingLined = STANDING.lined.includes(s.company.standing)
      const debtLined = DEBT.lined.includes(s.company.debt)
      const trouble = standingLined && debtLined ? `Standing (${s.company.standing} of ${STANDING.max}) and Debt (${s.company.debt} of ${DEBT.max}) are both on warning spaces` : standingLined ? `Standing (${s.company.standing} of ${STANDING.max}) is on a warning space` : `Debt (${s.company.debt} of ${DEBT.max}) is on a warning space`
      const sup = (lined >= 2 ? 6 : 2) + (hasLaw(s, 'law_writer_privileges') ? 5 : 0)
      const half = Math.floor(s.company.debt / 2)
      return {
        who: who(s, p.player, 'The Prime Minister'),
        what: `${trouble} (the lined spaces on the board), so you may call a special session of Parliament now, before the London Season, to vote on Deregulation. The vote would start at +${sup} support and no policy dial is turned. You may decline.`,
        why: `Deregulation (rulebook p36-37) ends the Company's trade monopoly and lets families start private firms that trade on their own. If the vote passes, the Company's Debt is halved${half > 0 ? ` (${s.company.debt} becomes ${s.company.debt - half})` : ''}, Standing jumps to the special S space and the Prime Minister takes a passed-law token (worth +1 Power). It fails only if support ends at -1 or lower; then Company shares become worth one more victory point each way (at most 3) and the Prime Minister stays in power.`,
        tip: 'Everyone can spend money and cards on the vote, and the Prime Minister may even vote against their own motion. Calling it helps when the Company is weak (it halves the Debt and resets Standing to the S space) but private firms change the whole game. If you decline now, a marker on a starred space would force the call at the start of a later turn.',
        next: `If you call it, everyone votes on Deregulation. Either way, play then moves on to ${s.turn === SCENARIOS[s.config.scenario].startTurn ? 'the Family phase' : 'the London Season'}.`,
      }
    },
  },
])
