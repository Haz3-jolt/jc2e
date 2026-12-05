// Prompt knowledge for LLM agents: every numeric claim in the rules digest is cross-checked against the engine's data, every decision kind
// the engine can ask has a playbook entry, the text stays inside its token budget, and the state-JSON section matches the real observation.
import { describe, expect, it } from 'vitest'
import {
  ALLIANCES, BLACKMAIL, DEBT, DIAL, EVENT_TILES, FAILURE_CARDS, HOME_PORT, LAWS, OFFICE_DEFS, ORDER_DEFS, POWER_AWARD, PRESTIGE, PRIZES, REGION_DEFS,
  SCENARIOS, STANDING, STOCK_PRICES,
} from '../../engine/src/data/index.js'
import { STORM_DIE } from '../../engine/src/data/ext_storm.js'
import { newGame } from '../../engine/src/engine.js'
import { MODULES } from '../../engine/src/phases/index.js'
import { targetItems } from '../../engine/src/phases/parliament_util.js'
import { agentObservation } from '../src/agents/view.js'
import {
  ANSWER_CONTRACT, DECIDE_TOOL_NAME, KIND_GROUPS, KIND_PLAYBOOK, KINDS_PLAYBOOK, PHASES_PLAYBOOK, PLAYBOOK, PROMPT_VERSION, RULES_DIGEST,
  STRATEGY_PLAYBOOK, approxTokens, decideToolSchema, kindPlaybook, systemKnowledge,
} from '../src/agents/prompts/index.js'

const R = RULES_DIGEST
const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1)
const REGIONS_IN_TEXT = Object.values(REGION_DEFS)

describe('agent prompts: structure and budget', () => {
  it('exports non-empty static strings', () => {
    for (const t of [RULES_DIGEST, STRATEGY_PLAYBOOK, PHASES_PLAYBOOK, KINDS_PLAYBOOK, PLAYBOOK, ANSWER_CONTRACT]) expect(t.length).toBeGreaterThan(1000)
    expect(PROMPT_VERSION).toMatch(/^jc2e-/)
    expect(DECIDE_TOOL_NAME).toBe('decide')
  })
  it('stays inside the 12k-24k token budget', () => {
    const n = approxTokens(systemKnowledge())
    expect(n).toBeGreaterThan(12000)
    expect(n).toBeLessThan(24000)
  })
  it('has no characters that would break a template string or confuse the model', () => {
    for (const t of [RULES_DIGEST, STRATEGY_PLAYBOOK, PHASES_PLAYBOOK, KINDS_PLAYBOOK, ANSWER_CONTRACT]) {
      expect(t).not.toMatch(/[`\\]/)
      expect(t).not.toMatch(/\$\{/)
      expect(t).not.toMatch(/[—–]/) // no em/en dashes in prompt text
    }
  })
  it('the decide schema adds note and say to the view schema', () => {
    const s = decideToolSchema({ type: 'object', properties: { choice: { type: 'integer' }, amount: { type: 'integer' } }, required: ['choice'], additionalProperties: false }) as {
      properties: Record<string, unknown>
      required: string[]
    }
    expect(Object.keys(s.properties).sort()).toEqual(['amount', 'choice', 'note', 'say'])
    expect(s.required).toEqual(['choice'])
    expect(Object.keys((decideToolSchema() as { properties: object }).properties).sort()).toEqual(['choice', 'note', 'say'])
  })
})

describe('agent prompts: decision kind coverage', () => {
  const engineKinds = new Set<string>()
  for (const m of MODULES) for (const k of Object.keys(m.handlers)) engineKinds.add(k)
  it('has a playbook entry for every pending kind the engine registers', () => {
    const missing = [...engineKinds].filter((k) => !KIND_PLAYBOOK[k])
    expect(missing).toEqual([])
  })
  it('has no entry for a kind the engine does not know', () => {
    const extra = Object.keys(KIND_PLAYBOOK).filter((k) => !engineKinds.has(k))
    expect(extra).toEqual([])
  })
  it('lists every kind exactly once and kindPlaybook finds it', () => {
    const all = KIND_GROUPS.flatMap((g) => g.entries.map(([k]) => k))
    expect(new Set(all).size).toBe(all.length)
    expect(kindPlaybook('parl_vote')).toMatch(/^parl_vote: /)
    expect(kindPlaybook('no_such_kind')).toBeUndefined()
    for (const k of all) expect(KINDS_PLAYBOOK).toContain('- ' + k + ': ')
  })
})

describe('agent prompts: numbers in the rules digest match the engine data', () => {
  it('prize table', () => {
    for (const p of PRIZES) expect(R).toContain(`P${p.index + 1} £${p.cost}/${p.vp}/${p.upkeep}/${p.windows}`)
  })
  it('stock exchange prices, expectations, debt and standing', () => {
    expect(R).toContain('£' + STOCK_PRICES.join(', £'))
    expect(R).toContain('expect £' + STANDING.expectations.slice(1).join(', '))
    expect(DEBT.max).toBe(8)
    expect(R).toContain('Debt 5-8')
    expect(STANDING.lined).toEqual([1, 2, 3])
    expect(STANDING.star).toBe(1)
    expect(DEBT.star).toBe(8)
  })
  it('power award table', () => {
    for (const [turn, a] of [[8, '8/4'], [7, '8/4'], [5, '5/2'], [4, '5/2'], [2, '3/1']] as const) {
      const w = POWER_AWARD(turn)
      expect(`${w.first}/${w.second}`).toBe(a)
    }
    expect(R).toContain('8/4 VP if the game ended on turn 7-8, 5/2 on turn 4-6, 3/1 on turn 1-3')
  })
  it('scenarios', () => {
    expect(R).toContain(`1710 (turns ${SCENARIOS['1710'].startTurn}-${SCENARIOS['1710'].finalTurn}`)
    expect(R).toContain(`1758 (turns ${SCENARIOS['1758'].startTurn}-${SCENARIOS['1758'].finalTurn}, Standing index ${SCENARIOS['1758'].standing}, Debt ${SCENARIOS['1758'].debt}`)
    expect(R).toContain(`1813 (turns ${SCENARIOS['1813'].startTurn}-${SCENARIOS['1813'].finalTurn}`)
    expect(R).toContain(`Long 1710 (turns ${SCENARIOS.long_1710.startTurn}-${SCENARIOS.long_1710.finalTurn}`)
    expect(R).toContain(`Start index 4 (£${STANDING.expectations[SCENARIOS['1710'].standing]}) in 1710/Long/1813, 5 (£${STANDING.expectations[SCENARIOS['1758'].standing]}) in 1758`)
    expect(SCENARIOS['1813'].standing).toBe(4)
    expect(SCENARIOS.long_1710.standing).toBe(4)
  })
  it('policy dial and its start spaces', () => {
    const names = DIAL.map((d) => `${d.index} ${cap(d.consequence)}${d.windowTax ? '+Window' : ''} ${d.target === 'company_share' ? 'Company-share' : cap(d.target)}`)
    expect(R).toContain('Dial indexes clockwise: ' + names.join(', '))
    const mark = (m: string) => DIAL.find((d) => d.scenarioMark === m)!.index
    expect(R).toContain(`Start: ${mark('1710')} (1710), ${mark('1758')} (1758), ${mark('1813')} (1813)`)
  })
  it('regions: orders, exports, loot', () => {
    for (const r of REGIONS_IN_TEXT) {
      const orders = r.orders.map((id) => `${ORDER_DEFS[id]!.homePort ? 'HP' : ''}${ORDER_DEFS[id]!.value}`).join(', ')
      expect(R, r.name).toContain(`${r.name} (${r.homePresidency ? 'home; ' : ''}${orders}; ${r.exportIcons}; ${r.lootValue})`)
    }
  })
  it('loot list in the Commander paragraph', () => {
    const order = ['punjab', 'delhi', 'bengal', 'bombay', 'maratha', 'hyderabad', 'mysore', 'madras'] as const
    expect(R).toContain('(' + order.map((id) => `${REGION_DEFS[id].name} ${REGION_DEFS[id].lootValue}`).join(', ') + ')')
  })
  it('export icons and home ports', () => {
    const icons = Object.values(REGION_DEFS).filter((r) => r.exportIcons > 0).map((r) => `${r.name} ${r.exportIcons}`)
    for (const i of icons) expect(R).toContain(i)
    expect(Object.keys(HOME_PORT).sort()).toEqual(['bengal', 'bombay', 'madras'])
  })
  it('alliances', () => {
    for (const a of ALLIANCES) {
      const army = cap(a.army)
      expect(R, a.name).toMatch(new RegExp(`${a.name.replace(/^The /, '')} ${army} (str )?${a.strength} £${a.cost}`))
    }
  })
  it('governor dice and chairman attrition', () => {
    const regions = ['bombay', 'madras', 'bengal', 'punjab', 'delhi', 'maratha', 'hyderabad', 'mysore'] as const
    const txt = regions.map((r) => `${cap(r)} ${OFFICE_DEFS[`governor_${r}` as keyof typeof OFFICE_DEFS].initialDice}`).join(', ')
    expect(R).toContain(txt)
    expect(OFFICE_DEFS.chairman.attrition).toBe(1)
  })
  it('storm die and event tiles', () => {
    const f = STORM_DIE.map((x) => `${x.zones.join('')}:${x.events}`).sort()
    expect(f).toEqual(['E:2', 'S:3', 'W:2', 'WSE:1', ':4', ':4'].sort())
    expect(R).toContain('W (2 events), S (3), E (2), all three zones (1), two blanks (4 events each)')
    const tiles = Object.values(EVENT_TILES)
    const n = (t: string) => tiles.filter((x) => x.type === t).length
    expect(tiles.length).toBe(20)
    expect([n('crisis'), n('leader'), n('turmoil'), n('windfall'), n('peace'), n('shuffle'), n('foreign_invasion')]).toEqual([6, 4, 4, 2, 2, 1, 1])
    const mods = (t: string) => tiles.filter((x) => x.type === t).map((x) => x.modifier as number).sort((a, b) => a - b)
    const sg = (m: number) => (m > 0 ? '+' : '') + m
    expect(R).toContain('Crisis x6 (modifiers ' + mods('crisis').map(sg).join(', ') + ')')
    expect(R).toContain('Leader x4 (' + mods('leader').map(sg).join(', ') + ':')
  })
  it('laws: every name, starting support and policy icon', () => {
    for (const l of Object.values(LAWS)) {
      expect(R, l.name).toContain(l.name)
      if (l.dilemma || l.support === null || l.id === 'law_deregulation') continue
      const icon = l.target ? l.target.replace('company_share', 'Company share') : String(l.label).toUpperCase()
      const sup = l.support > 0 ? '+' + l.support : String(l.support)
      expect(R, l.name).toContain(`${l.name} (${sup}; ${icon})`)
    }
    expect(Object.keys(LAWS).length).toBe(26)
  })
  it('prestige cards: spouses (VP/discount), power, votes, names', () => {
    for (const p of Object.values(PRESTIGE)) {
      expect(R, p.name).toContain(p.name)
      if (p.kind === 'spouse') expect(R, p.name).toContain(`${p.name} ${p.vp}/${p.discount}`)
    }
    expect(PRESTIGE.spouse_becky_sharp!.power).toBe(2)
    expect(PRESTIGE.ent_scottish_castle!.power).toBe(3)
    expect(R).toContain('Becky Sharp 2')
    expect(R).toContain('Scottish Castle 3')
    for (const id of ['ent_labour_newspaper', 'ent_social_magazine']) expect(PRESTIGE[id]!.votes).toBe(4)
    expect(PRESTIGE.ent_rotten_borough_1!.votes).toBe(3)
  })
  it('blackmail cards and their power icons', () => {
    for (const b of Object.values(BLACKMAIL)) {
      const name = b.name.replace(/^The /, '')
      expect(R, b.name).toContain(`${name} (${b.power};`)
    }
  })
  it('failure cards', () => {
    for (const f of FAILURE_CARDS) expect(R, f.name).toContain(f.name.replace(/!$/, ''))
    expect(FAILURE_CARDS.length).toBe(6)
  })
})

describe('agent prompts: the state-JSON section matches the real observation', () => {
  it('names the sections agentObservation emits', () => {
    const s = newGame({ scenario: '1813', players: 4, seed: 7 })
    const obs = agentObservation(s, 0)
    const documented = [
      'game', 'companyHealth', 'scoreboard', 'you', 'waiting', 'company', 'parliament', 'powerTrack', 'offices', 'armies', 'writersInPresidencyBoxes', 'regions', 'elephant', 'indiaEventStack', 'ships',
      'courtOfDirectors', 'prizes', 'pensionersWaiting', 'londonDisplay', 'promiseCardsInPlay', 'firms', 'players', 'derived',
    ]
    const sec = R.slice(R.indexOf('## 14.'))
    for (const k of documented) expect(sec, k).toContain(k)
    // everything the builder emits at the top level is covered by the digest, except pure bookkeeping
    const ignorable = new Set(['vacantOffices', 'prestigeDeck', 'crown'])
    const undocumented = Object.keys(obs).filter((k) => !documented.includes(k) && !ignorable.has(k))
    expect(undocumented).toEqual([])
    const company = Object.keys(obs.company as object)
    for (const k of ['balance', 'debtSpace', 'standingSpace', 'expectationAtRevenue', 'shareValueVp', 'totalShares', 'passedLaws']) expect(company).toContain(k)
    const derived = Object.keys(obs.derived as object)
    for (const k of ['companyExpensesAtRevenue', 'balanceAfterExpenses', 'emergencyLoansIfNoMoreIncome', 'powerAwardIfScoredNow', 'projectedFinalVp', 'yourPower', 'yourVotesAvailable']) {
      expect(derived).toContain(k)
    }
    const player = Object.keys((obs.players as Record<string, unknown>[])[0]!)
    for (const k of ['seat', 'name', 'cash', 'vp', 'shares', 'power', 'votesFromEnterprises']) expect(player).toContain(k)
  })
})

describe('agent prompts: engine readings that the digest states explicitly (audit)', () => {
  it('Company share value starts at 2 in 1813 and 1 elsewhere', () => {
    expect(SCENARIOS['1813'].shareValue).toBe(2)
    expect(SCENARIOS['1710'].shareValue).toBe(1)
    expect(R).toContain('shareValue starts at 1 (2 in 1813)')
  })
  it('an invested workshop is still a manufacturing enterprise for policies, as the digest says', () => {
    const s = newGame({ scenario: '1813', players: 4, seed: 3 })
    const w = Object.values(s.enterprises).find((e) => e.kind === 'workshop')!
    w.owner = 0
    w.invested = true
    expect(targetItems(s, 0, 'manufacturing')).toEqual([w.id])
    expect(R).toContain('An invested workshop (put into a firm) is still a manufacturing enterprise')
  })
  it('the failure flow and scenario start states are described', () => {
    expect(R).toContain('NO Upkeep is paid')
    for (const id of ['1710', '1758', '1813'] as const) expect(SCENARIOS[id].treasury).toBeGreaterThan(0)
    expect(SCENARIOS['1758'].debt).toBe(3)
    expect(R).toContain('Balance £5, £3 in every office treasury')
    expect(R).toContain('£4 per treasury, Debt 3')
  })
})
