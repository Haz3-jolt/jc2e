// element -> topic: data-rule first, then words and classes, then where on the printed board, then the open decision and the phase.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { renderToString } from 'preact-render-to-string'
import { allAnchors, REGION_IDS, ORDER_POS, DOME_POS } from '../src/boardLayout.js'
import type { GameState } from '../../engine/src/types.js'
import { CLASS_RULES, LABEL_RULES, WORD_RULES, anchorAt, regionAt, resolveTopics, topicsOfAnchor, topicsOfBoardPoint, topicsOfNode, topicsOfRegion, topicOfPhaseName, type RNode } from '../src/rules/resolve.js'
import { GLOSSARY_TOPIC, PHASE_SPACE_TOPIC, hasTopic, pendingTopic, phaseTopic } from '../src/rules/topics.js'
import { ruleAttr, ruleOfCard } from '../src/rules/rule_attr.js'
import { RulesBody, chipIds, placePopover } from '../src/rules/RulesPopover.js'
import { topicById } from '../src/rules/topics.js'

const root = resolve(__dirname, '..')
const fixture = (name: string): GameState => (JSON.parse(readFileSync(resolve(root, 'fixtures', name), 'utf8')) as { state: GameState }).state
const node = (o: Partial<RNode>): RNode => ({ cls: [], ...o })

describe('the topic tables only name topics that exist', () => {
  const all = (xs: readonly (readonly [unknown, string | readonly string[]])[]): string[] => xs.flatMap(([, o]) => (typeof o === 'string' ? [o] : [...o]))
  it('word, class and label rules', () => {
    for (const id of [...all(WORD_RULES), ...all(CLASS_RULES), ...all(LABEL_RULES)]) expect(hasTopic(id), id).toBe(true)
  })
  it('phase spaces, glossary, cards', () => {
    for (const id of Object.values(PHASE_SPACE_TOPIC)) expect(hasTopic(id), id).toBe(true)
    for (const id of Object.values(GLOSSARY_TOPIC)) expect(hasTopic(id), id).toBe(true)
    for (const c of ['spouse_x', 'chairman', 'president_madras', 'governor_gb', 'ship:Neptune', 'ws:3', 'lx:2', 'promise_hastings_x', 'firm_hastings_w']) expect(hasTopic(ruleOfCard(c)), c).toBe(true)
  })
})

describe('resolving one element', () => {
  it('data-rule wins over everything else', () => {
    expect(topicsOfNode(node({ rule: 'track.debt', title: 'Company Balance £4' }))[0]).toBe('track.debt')
    expect(ruleAttr('order.closed')).toEqual({ 'data-rule': 'order.closed' })
    expect(topicsOfNode(node({ rule: 'no.such.topic', title: 'Company Balance £4' }))[0]).toBe('track.balance') // an unknown id falls through
  })
  it('the words pieces say about themselves', () => {
    const t = (title: string): string => topicsOfNode(node({ title }))[0]!
    expect(t('Company Debt £4')).toBe('track.debt')
    expect(t('Company Balance £12')).toBe('track.balance')
    expect(t('Standing: the Company is expected to pay £4 in dividends')).toBe('track.standing')
    expect(t('Turn 3 of 5')).toBe('track.turn')
    expect(t('Punjab order worth £7 (£3 for a small one): closed')).toBe('order.closed')
    expect(t('Delhi order worth £5 (£2 for a small one): open')).toBe('order.basics')
    expect(t("Player 2's writer (Bengal)")).toBe('trade.fill')
    expect(t('Indefatigable, family ship of Player 1: in the Eastern Sea')).toBe('ships.player')
    expect(t('Rajput Prince: strength 3, costs £5 (not bought)')).toBe('army.alliance')
    expect(t('Regiment in the Army of Madras')).toBe('army.regiments_alliances')
    expect(t('Madras: 2 unrest cubes')).toBe('pieces.cubes')
    expect(t('Hastings is Commander of the Army of Madras')).toBe('army.commander')
    expect(t('The Elephant stands on the border of Maratha, facing Delhi')).toBe('elephant.basics')
    expect(t('Director of Trade treasury: £2')).toBe('money.cash_flow')
    expect(t('Director of Trade, held by Player 2 (treasury £0).')).toBe('office.director_of_trade')
    expect(t("Debtors' Prison")).toBe('firm.debtors_prison')
    expect(t('Madras: Company-controlled (Madras Presidency)')).toBe('deploy.governorship')
    expect(t('Hastings victory point marker')).toBe('track.vp')
  })
  it('class names and printed labels (tray, mats, guide)', () => {
    expect(topicsOfNode(node({ cls: ['dw-seg'], title: 'Power on Company Shares' }))[0]).toBe('policy.select')
    expect(topicsOfNode(node({ cls: ['gd-ph'], title: 'London Season: Officeholders may retire and win victory points' }))[0]).toBe('phase.london')
    expect(topicsOfNode(node({ cls: ['mat-slot-box'], text: 'Shipyards' }))[0]).toBe('action.purchase_shipyard')
    expect(topicsOfNode(node({ cls: ['mat-ink-t'], text: 'Treasury £0' }))[0]).toBe('money.cash_flow')
    expect(topicsOfNode(node({ cls: ['matpanel'] }))[0]).toBe('family.pieces')
    expect(topicOfPhaseName('Upkeep and Refresh')).toBe('upkeep.pay')
    expect(topicsOfNode(node({ title: 'The game board' }))).toEqual([])
    expect(topicsOfNode(node({ alt: 'The John Company game board' }))).toEqual([])
  })
})

describe('where on the printed board', () => {
  it('every named anchor of boardLayout resolves to a topic', () => {
    for (const a of allAnchors()) expect(topicsOfAnchor(a.name).length, a.name).toBeGreaterThan(0)
  })
  it('a point on each anchor finds its anchor and a topic (map spots are handled by region outlines and piece titles)', () => {
    let hits = 0
    for (const a of allAnchors()) {
      if (a.name.startsWith('map.')) continue
      const cx = a.kind === 'rect' ? a.x + a.w / 2 : a.x
      const cy = a.kind === 'rect' ? a.y + a.h / 2 : a.y
      const found = anchorAt(cx, cy)
      expect(found, a.name).not.toBeNull()
      expect(topicsOfBoardPoint(null, cx, cy).length, a.name).toBeGreaterThan(0)
      hits++
    }
    expect(hits).toBeGreaterThan(300)
  })
  it('specific places', () => {
    const at = (name: string): string[] => { const a = allAnchors().find((x) => x.name === name)!; return topicsOfBoardPoint(null, a.kind === 'rect' ? a.x + 2 : a.x, a.kind === 'rect' ? a.y + 2 : a.y) }
    expect(at('tracks.debt.3')[0]).toBe('track.debt')
    expect(at('tracks.balance.12')[0]).toBe('track.balance')
    expect(at('tracks.standing.2')[0]).toBe('track.standing')
    expect(topicsOfAnchor('armies.bombay.ready.2')[0]).toBe('army.box')
    expect(topicsOfAnchor('armies.madras.exhausted.1')[0]).toBe('army.exhaust')
    expect(topicsOfAnchor('armies.bengal.commander')[0]).toBe('army.commander')
    expect(topicsOfAnchor('offices.president_madras.treasury.spot')[0]).toBe('money.cash_flow')
    expect(topicsOfAnchor('offices.president_madras.card')[0]).toBe('office.president')
    expect(topicsOfAnchor('offices.chairman.fatigue.1')[0]).toBe('attrition')
    expect(topicsOfAnchor('phase.events_in_india')[0]).toBe('phase.events')
    expect(topicsOfAnchor('seaZones.W.ships.1')[0]).toBe('sea.zones')
    expect(topicsOfAnchor('prizes.upkeep.2')[0]).toBe('upkeep.pay')
    expect(topicsOfAnchor('court.stock.center.2')[0]).toBe('action.seek_share')
    expect(topicsOfAnchor('pensioners.slots.3')[0]).toBe('pensioners.return')
  })
  it('a region by its state', () => {
    const s = fixture('pres_trade_place-1.json')
    for (const r of REGION_IDS) {
      const [bx, by] = DOME_POS[r]
      const found = regionAt(bx, by + 60)
      if (found) expect(topicsOfRegion(s, found).length).toBeGreaterThan(0)
      expect(topicsOfRegion(s, r).every(hasTopic), r).toBe(true)
    }
    expect(Object.keys(ORDER_POS).length).toBeGreaterThan(10)
    expect(topicsOfRegion(null, 'madras')[0]).toBe('map.regions')
  })
})

describe('the whole answer', () => {
  it('chain first, then position, then the decision, then the phase', () => {
    const s = fixture('pres_trade_place-1.json')
    expect(resolveTopics({ chain: [node({ title: 'Company Debt £4' }), node({})] }, s)[0]).toBe('track.debt')
    const dbt = allAnchors().find((a) => a.name === 'tracks.debt.4')!
    expect(resolveTopics({ chain: [node({})], inStage: true, board: { x: dbt.x, y: dbt.y } }, s)[0]).toBe('track.debt')
    expect(resolveTopics({ chain: [node({})], inDecision: true }, s)[0]).toBe('action.trade') // a trade decision is open
    const none = resolveTopics({ chain: [node({})] }, s)
    expect(none.length).toBeGreaterThan(0)
    expect(resolveTopics({ chain: [] }, null)).toEqual(['sequence'])
  })
  it('every kind of decision has a rule, and every fixture state has a phase topic', () => {
    const idx = JSON.parse(readFileSync(resolve(root, 'fixtures/index.json'), 'utf8')) as Record<string, string[]>
    for (const kind of Object.keys(idx)) {
      const t = pendingTopic(kind)
      if (t) expect(hasTopic(t), kind).toBe(true)
      const s = fixture(idx[kind]![0]!)
      expect(hasTopic(phaseTopic(s)), kind).toBe(true)
      expect(resolveTopics({ chain: [node({})], inDecision: true }, s).every(hasTopic), kind).toBe(true)
    }
    for (const k of ['pres_trade_place', 'ops_chairman_action', 'parl_vote', 'london_retire', 'hiring_pick', 'events_defend', 'econ_dividends']) expect(pendingTopic(k), k).not.toBeNull()
  })
})

describe('the popover content', () => {
  it('shows the summary, the verbatim excerpt, the page, the PDF link, related chips and the credit', () => {
    const t = topicById('track.debt')!
    const html = renderToString(<RulesBody topic={t} chips={chipIds(['track.debt', 'revenue.expenses'], t)} canBack={false} />)
    expect(html).toContain(t.title)
    expect(html).toContain(t.summary)
    expect(html).toContain(t.excerpt.split(' ').slice(0, 6).join(' '))
    expect(html).toContain(`Open rulebook at page ${t.page}`)
    expect(html).toContain(`href="/assets/rules/John_Company_Rules.pdf#page=${t.page}"`)
    expect(html).toContain('target="_blank"')
    expect(html).toContain('Related')
    expect(html).toContain('CC BY-NC-SA 4.0')
    expect(html).not.toContain('Back</button>')
    expect(renderToString(<RulesBody topic={t} chips={[]} canBack />)).toContain('Back</button>')
  })
  it('chips: the thing\'s other topics first, then related ones, no duplicates, none is the topic itself', () => {
    const t = topicById('track.debt')!
    const c = chipIds(['track.debt', 'revenue.expenses', 'nope'], t)
    expect(c[0]).toBe('revenue.expenses')
    expect(new Set(c).size).toBe(c.length)
    expect(c).not.toContain('track.debt')
    expect(c.length).toBeLessThanOrEqual(8)
  })
  it('placement stays inside the window and flips beside the pointer', () => {
    const win = { w: 1000, h: 700 }
    const size = { w: 400, h: 300 }
    expect(placePopover({ x: 100, y: 100 }, size, win)).toEqual({ left: 114, top: 114 })
    expect(placePopover({ x: 900, y: 100 }, size, win).left).toBe(900 - 14 - 400)
    expect(placePopover({ x: 100, y: 650 }, size, win).top).toBe(650 - 14 - 300)
    const p = placePopover({ x: 990, y: 695 }, size, win)
    expect(p.left).toBeGreaterThanOrEqual(8); expect(p.top).toBeGreaterThanOrEqual(8)
    expect(p.left + size.w).toBeLessThanOrEqual(992); expect(p.top + size.h).toBeLessThanOrEqual(692)
  })
})

describe('the popover store', () => {
  it('opens only for known topics, follows chips, goes back and closes', async () => {
    const { openRules, gotoTopic, backTopic, closeRules, rulesPop } = await import('../src/rules/rules_hook.js')
    openRules(['nope'], { x: 1, y: 2 })
    expect(rulesPop.get().open).toBe(false)
    openRules(['track.debt', 'revenue.expenses'], { x: 10, y: 20 })
    expect(rulesPop.get()).toMatchObject({ open: true, x: 10, y: 20 })
    expect(rulesPop.get().ids[0]).toBe('track.debt')
    gotoTopic('revenue.expenses')
    expect(rulesPop.get().ids[0]).toBe('revenue.expenses')
    expect(rulesPop.get().trail).toEqual(['track.debt'])
    backTopic()
    expect(rulesPop.get().ids[0]).toBe('track.debt')
    expect(rulesPop.get().trail).toEqual([])
    closeRules()
    expect(rulesPop.get().open).toBe(false)
  })
})
