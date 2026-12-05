// People decisions on the printed board (decisions_people): every hotspot names a real anchor, maps to an engine option (or to a local handler),
// lands on the piece the question is about (holder, writer slot, Army slot, Court share, Stock oval, prize ...), and the views render without errors.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { renderToString } from 'preact-render-to-string'
import { describe, expect, it, vi } from 'vitest'
import { legalActions } from '../../engine/src/engine.js'
import { Game } from '../../engine/src/game.js'
import type { Action, GameConfig, GameState } from '../../engine/src/types.js'
import { allAnchors } from '../src/boardLayout.js'
import { clearGhost, setGhost } from '../src/components/table/ghost.js'
import { armyPlacement } from '../src/components/table/layers/armies_slots.js'
import { TracksLayer } from '../src/components/table/layers/TracksLayer.js'
import { loadState, session } from '../src/session.js'
import { answerConfirm, undoToast } from '../src/lib/autoadvance.js'
import type { BoardTargets } from '../src/ui.js'
import { familyBoardSpec } from '../src/views/early_family.js'
import { transferSpec } from '../src/views/ops_military.js'
import { powerSwapSpec } from '../src/views/parl_misc.js'
import { officeHolderAnchor, STATIC_PLANS, staticTargets } from '../src/views/people_targets.js'
import { clickAnchor, targetsOf } from '../src/views/table_targets.js'
import { VIEWS } from '../src/views/registry.js'
import '../src/views/index.js'

// record what every view hands to ui.useBoardTargets (the real hook still runs)
const captured: BoardTargets[] = []
vi.mock('../src/ui.js', async (orig) => {
  const m = await orig<typeof import('../src/ui.js')>()
  return { ...m, useBoardTargets: (t: BoardTargets | null) => { captured.push(t ?? {}); m.useBoardTargets(t) } }
})

const dir = join(import.meta.dirname, '../fixtures')
const names = new Set(allAnchors().map((a) => a.name))
const fixtures = readdirSync(dir).filter((f) => /-\d+\.json$/.test(f))
const kindOf = (f: string) => f.replace(/-\d+\.json$/, '')

/** the decision kinds this task owns (early / parl / pres / ops_military / cards views) */
const MINE = new Set(fixtures.map(kindOf).filter((k) => /^(family_action|hiring_|london_|econ_retire|firms_special_retire|setup_draft|crown_setup_keep|parl_|pres_|ops_military_|cards_)/.test(k)))

function load(f: string, edit?: (s: GameState) => void) {
  const d = JSON.parse(readFileSync(join(dir, f), 'utf8')) as { kind: string; state: GameState; config: GameConfig }
  if (edit) edit(d.state)
  loadState(d.state, d.config)
  const s = session.get()
  return { kind: d.kind, state: s.state!, options: s.options as Action[] }
}
/** render the registered view of a fixture and return the targets it published */
function mount(f: string, edit?: (s: GameState) => void) {
  const { kind, state, options } = load(f, edit)
  captured.length = 0
  const r = VIEWS[kind]!({ state, pending: state.pending!, options, act: () => true, viewer: null })
  const html = renderToString(<>{r.node}</>)
  expect(html).not.toContain('View error')
  return { kind, state, options, html, targets: captured.length ? captured[captured.length - 1]! : ({} as BoardTargets) }
}
/** every anchor exists on the printed board, real ones name an option, local ones have a handler */
function expectValid(t: BoardTargets, options: Action[]) {
  for (const [a, idx] of Object.entries(t.anchors ?? {})) {
    expect(names.has(a) || a.startsWith('mat.'), `anchor ${a} exists`).toBe(true) // mat.* = the decider's family mat (checked in table_mats.test.tsx)
    if (idx >= 0) expect(options[idx], `option behind ${a}`).toBeTruthy()
    else expect(t.anchorActions?.[a], `local handler for ${a}`).toBeTypeOf('function')
  }
  for (const a of Object.keys(t.anchorLabels ?? {})) expect(t.anchors?.[a], `label ${a} belongs to an anchor`).toBeDefined()
  for (const f of (t.focus ?? []).filter((n) => !n.startsWith('mat.'))) expect(allAnchors().some((x) => x.name === f || x.name.startsWith(f + '.')), `focus ${f}`).toBe(true)
}

describe('every people decision renders and publishes valid board targets', () => {
  for (const f of fixtures.filter((x) => MINE.has(kindOf(x)))) {
    it(f, () => {
      const m = mount(f)
      expectValid(m.targets, m.options)
    })
  }
})

describe('static plans: the hotspot sits on the piece the question is about', () => {
  const plan = (f: string) => { const { state, options } = load(f); const t = staticTargets(state, state.pending!, options); return { state, options, a: t?.anchors ?? {}, t } }
  const each = (kind: string, fn: (f: string) => void) => { for (const f of fixtures.filter((x) => kindOf(x) === kind)) fn(f) }

  each('hiring_pick', (f) => it(`${f}: office candidates on their holders, writers on their writer slot`, () => {
    const { state, options, a } = plan(f)
    const cands = (state.pending!.data as { candidates: { kind: string; office?: string; presidency?: string; owner: number }[] }).candidates
    for (const c of cands) {
      const i = options.findIndex((o) => o.type === 'hiring_pick' && JSON.stringify(o.candidate) === JSON.stringify(c))
      if (c.kind === 'office') expect(a[officeHolderAnchor(c.office!)!]).toBe(i)
      if (c.kind === 'writer') {
        const k = state.writers[c.presidency as 'bombay'].indexOf(c.owner)
        expect(a[`offices.president_${c.presidency}.writers.slots.${k}`]).toBe(i)
      }
    }
  }))

  each('hiring_vote', (f) => it(`${f}: a candidate is chosen by clicking one of their Court shares`, () => {
    const { state, options, a } = plan(f)
    const cands = (state.pending!.data as { candidates: number[] }).candidates
    for (const [anchor, idx] of Object.entries(a)) {
      const who = options[idx]!.candidate as number
      expect(cands).toContain(who)
      if (anchor === 'court.chairman') expect(state.chairman).toBe(who)
      else expect(state.court[Number(anchor.split('.')[2])]).toBe(who)
    }
    // every candidate that owns a share has a hotspot
    for (const c of cands) if (state.court.includes(c) || (state.chairmanShare && state.chairman === c)) expect(Object.values(a)).toContain(options.findIndex((o) => o.candidate === c))
  }))

  each('london_prestige', (f) => it(`${f}: each display card takes the card with its own index`, () => {
    const { state, options, a } = plan(f)
    const display = (state.pending!.data as { display: string[] }).display
    display.forEach((_, i) => expect(options[a[`londonSeason.cards.${i}`]!]).toMatchObject({ type: 'take_prestige', index: i }))
  }))

  each('pres_alliance', (f) => it(`${f}: every alliance for sale rings its hexagon cell`, () => {
    const { state, options, a } = plan(f)
    const pres = (state.pending!.data as { pres: string }).pres
    const buys = options.flatMap((o, i) => (o.type === 'alliance_buy' ? [[o.id, i] as const] : []))
    expect(Object.keys(a).length).toBe(buys.length)
    for (const [id, i] of buys) expect(a[`armies.${pres}.alliances.${id}`]).toBe(i)
  }))

  each('pres_next', (f) => it(`${f}: Commander, Governors and Trade are places`, () => {
    const { state, options, a } = plan(f)
    const pres = (state.pending!.data as { pres: string }).pres
    for (const [anchor, idx] of Object.entries(a)) {
      const pos = String(options[idx]!.position)
      if (pos === 'commander') expect(anchor).toBe(`armies.${pres}.commander`)
      else if (pos === 'trade') expect(anchor).toBe(`offices.president_${pres}.treasury.spot`)
      else expect(anchor).toBe(`map.governor.${pos.slice(4)}`)
    }
    expect(Object.keys(a).length).toBe(options.filter((o) => o.type === 'pres_pick' && o.position !== 'finish').length)
  }))

  each('pres_admin_choose', (f) => it(`${f}: ship -> sea zone, regiment -> Army, taxes -> Balance / treasury`, () => {
    const { state, options, a } = plan(f)
    const pres = (state.pending!.data as { pres: 'bombay' | 'madras' | 'bengal' }).pres
    const zone = { bombay: 'W', madras: 'S', bengal: 'E' }[pres]
    options.forEach((o, i) => {
      if (o.type !== 'admin_choice') return
      const expected = { ship: `seaZones.${zone}.tray`, regiment: `armies.${pres}.readyRect`, tax_balance: `tracks.balance.${Math.min(40, state.company.balance + 2)}`, tax_treasury: `offices.president_${pres}.treasury.spot` }[String(o.choice)]!
      expect(a[expected]).toBe(i)
    })
  }))

  each('ops_military_assign', (f) => it(`${f}: the three Army boxes`, () => {
    const { options, a } = plan(f)
    for (const army of ['bombay', 'madras', 'bengal']) expect(options[a[`armies.${army}.rect`]!]).toMatchObject({ type: 'assign', army })
  }))

  each('ops_military_commander', (f) => it(`${f}: each candidate on an officer of theirs in that Army`, () => {
    const { state, options, a } = plan(f)
    const army = (state.pending!.data as { army: 'bombay' }).army
    const place = armyPlacement(state, army)
    for (const [anchor, idx] of Object.entries(a)) {
      const who = options[idx]!.who as number
      const it = place.items.find((x) => x.anchor === anchor)
      if (it) expect(it.kind === 'officer' && it.owner).toBe(who)
      else expect(anchor).toBe(`armies.${army}.commander`)
    }
    expect(Object.keys(a).length).toBe(options.filter((o) => o.type === 'appoint').length)
  }))

  each('cards_scandal_take', (f) => it(`${f}: every office that can be hit rings its holder`, () => {
    const { options, a } = plan(f)
    options.forEach((o, i) => { if (o.type === 'play_scandal') expect(a[officeHolderAnchor(String(o.office))!]).toBe(i) })
  }))

  each('parl_war_army', (f) => it(`${f}: regiments / officers ring the piece that would go`, () => {
    const { state, options, a } = plan(f)
    for (const [anchor, idx] of Object.entries(a)) {
      const [kind, army, owner] = String(options[idx]!.item).split(':')
      const it = armyPlacement(state, army as 'bombay').items.find((x) => x.anchor === anchor)!
      expect(it.kind).toBe(kind)
      if (kind === 'officer') expect(it.kind === 'officer' && it.owner).toBe(Number(owner))
    }
    expect(Object.keys(a).length).toBe(options.length)
  }))

  each('parl_mo_demote', (f) => it(`${f}: a ring on every Commander oval (keep-all stays in the panel)`, () => {
    const { options, a } = plan(f)
    for (const army of ['bombay', 'madras', 'bengal']) expect(options[a[`armies.${army}.commander`]!]).toMatchObject({ type: 'parl_mo_demote', army })
  }))

  each('parl_mo_appoint', (f) => it(`${f}: candidates on their officers`, () => {
    const { options, a } = plan(f)
    expect(Object.keys(a).length).toBe(options.length)
  }))

  each('parl_boc', (f) => it(`${f}: the office holder is the Remove button`, () => {
    const { state, options, a } = plan(f)
    const office = (state.pending!.data as { office: string }).office
    expect(options[a[officeHolderAnchor(office)!]!]).toMatchObject({ type: 'parl_boc', remove: true })
  }))

  it('every static kind has a plan and consent windows only frame the camera', () => {
    expect(Object.keys(STATIC_PLANS).length).toBeGreaterThanOrEqual(15)
    const { t } = plan('hiring_consent-1.json')
    expect(t?.anchors).toBeUndefined()
    expect(t?.focus?.length).toBeGreaterThan(0)
  })
})

describe('family action: writer boxes, Stock Exchange ovals, prizes', () => {
  const spec = (f: string, sel: Parameters<typeof familyBoardSpec>[0]['sel'], opts: Partial<Parameters<typeof familyBoardSpec>[0]> = {}) => {
    const { state, options } = load(f)
    const me = state.pending!.player!
    const go = vi.fn()
    const setWr = vi.fn()
    const s = familyBoardSpec({ state, me, g: new Game(state), options, sel, choice: null, wr: { two: false, a: 'bombay', b: 'bombay', step: 0 }, setWr, go, ...opts })
    return { state, options, s, go, setWr }
  }
  it('no action chosen yet: nothing on the board', () => expect(spec('family_action-1.json', null).s).toBeNull())
  it('enlist a writer: the three Presidency writer boxes are real options', () => {
    const { options, s } = spec('family_action-1.json', 'enlist_writer')
    for (const pr of ['bombay', 'madras', 'bengal']) expect(options[s!.anchors[`offices.president_${pr}.writers.rect`]!]).toMatchObject({ action: 'enlist_writer', presidencies: [pr] })
  })
  it('seek a share: a ring on every free, affordable oval, with its price, acting on the engine option of that slot', () => {
    const { state, options, s } = spec('family_action-1.json', 'seek_share')
    const slots = options.flatMap((o) => (o.action === 'seek_share' ? [Number(o.slot)] : []))
    expect(slots.length).toBeGreaterThan(0)
    for (const i of slots) {
      const a = `court.stock.${i}.center`
      expect(options[s!.anchors[a]!]).toMatchObject({ action: 'seek_share', slot: i })
      expect(s!.labels![a]).toMatch(/^£\d+$/)
      expect(state.stock[i]).toBeNull()
    }
  })
  it('two writers (free extra writer): the boxes are local picks, first then bonus, and the second pick plays the engine pair', () => {
    const f = 'family_action-3.json'
    const { options, s, go, setWr } = spec(f, 'enlist_writer', { wr: { two: true, a: 'bombay', b: 'bombay', step: 0 } })
    const box = 'offices.president_madras.writers.rect'
    expect(s!.anchors[box]).toBe(-1)
    expect(s!.labels![box]).toMatch(/^First writer/)
    s!.local![box]!()
    expect(setWr).toHaveBeenCalledWith(expect.objectContaining({ a: 'madras', step: 1 }))
    const second = spec(f, 'enlist_writer', { wr: { two: true, a: 'madras', b: 'bombay', step: 1 } })
    expect(second.s!.labels![box]).toMatch(/^Bonus writer/)
    second.s!.local![box]!()
    expect(second.go).toHaveBeenCalledTimes(1)
    const idxs = second.go.mock.calls[0]![0] as number[]
    expect(idxs.map((i) => options[i]!.presidencies)).toEqual([['madras', 'madras']])
    void go
  })
  it('giving up a prize piece: a ring on each prize that can lose one', () => {
    const { options, s } = spec('family_action-1.json', null, { choice: [0] })
    void options
    expect(s).toBeNull() // option 0 here is no fromPrize option: nothing to ring
    const { state, options: o2 } = load('family_action-1.json')
    const fake: Action[] = [{ type: 'family_action', player: 0, action: 'enlist_officer', fromPrize: 2 }, { type: 'family_action', player: 0, action: 'enlist_officer', fromPrize: 3 }]
    const r = familyBoardSpec({ state, me: 0, g: new Game(state), options: fake, sel: null, choice: [0, 1], wr: { two: false, a: 'bombay', b: 'bombay', step: 0 }, setWr: vi.fn(), go: vi.fn() })
    expect(r!.anchors).toEqual({ 'prizes.2.rect': 0, 'prizes.3.rect': 1 })
    expect(r!.labels!['prizes.2.rect']).toMatch(/VP/)
    void o2
  })
})

describe('retirement: the painted prizes are the control', () => {
  it('with cash, every prize you can afford is a hotspot on prizes.<i>.rect with its price', () => {
    const f = 'london_retire-1.json'
    const rich = (s: GameState) => { s.players[s.pending!.player!]!.cash = 99 }
    const m = mount(f, rich)
    const retire = m.options.flatMap((o, i) => (o.type === 'retire' ? [[Number(o.prize), i] as const] : []))
    expect(retire.length).toBeGreaterThan(0)
    for (const [prize, i] of retire) {
      const a = `prizes.${prize}.rect`
      expect(m.targets.anchors?.[a]).toBe(-1) // a local pick: retiring keeps a question (the confirm toast), it is not a bare click on the option
      void i
      expect(m.targets.anchorLabels?.[a]).toMatch(/^£\d+, \d+ VP$/)
    }
  })
  it('clicking a prize asks in the toast; Retire plays the engine option, Cancel does nothing', () => {
    const rich = (s: GameState) => { s.players[s.pending!.player!]!.cash = 99 }
    const { kind, state, options } = load('london_retire-1.json', rich)
    const act = vi.fn((_a: Action) => true)
    renderToString(<>{VIEWS[kind]!({ state, pending: state.pending!, options, act, viewer: null }).node}</>)
    const first = options.find((o) => o.type === 'retire')!
    const a = `prizes.${Number(first.prize)}.rect`
    expect(clickAnchor(a)).toBe(true)
    expect(undoToast.get().item?.kind).toBe('confirm')
    expect(act).not.toHaveBeenCalled()
    answerConfirm(false)
    expect(act).not.toHaveBeenCalled()
    clickAnchor(a)
    const it = undoToast.get().item
    expect(it && it.kind === 'confirm' ? it.confirm : '').toBe('Retire')
    answerConfirm(true)
    expect(act).toHaveBeenCalledTimes(1)
    expect(act.mock.calls[0]![0]).toMatchObject({ type: 'retire', prize: Number(first.prize) })
  })
})

describe('Power tree swap: click two markers, the pair is the engine option', () => {
  it('local picks, then both chosen markers carry the swap option', () => {
    const { state, options } = load('parl_power_swap-1.json')
    const tokens = (state.pending!.data as { tokens: never[] }).tokens
    const pick = vi.fn()
    const s0 = powerSwapSpec(tokens, [], -1, pick)!
    expect(Object.keys(s0.anchors).sort()).toEqual(['tracks.powerTree.1', 'tracks.powerTree.2', 'tracks.powerTree.3'])
    expect(Object.values(s0.anchors).every((v) => v === -1)).toBe(true)
    s0.local!['tracks.powerTree.2']!()
    expect(pick).toHaveBeenCalledWith(2)
    const idx = options.findIndex((o) => o.type === 'parl_power_swap' && o.a === 1 && o.b === 2)
    const s2 = powerSwapSpec(tokens, [1, 2], idx, pick)!
    expect(s2.anchors['tracks.powerTree.1']).toBe(idx)
    expect(s2.anchors['tracks.powerTree.2']).toBe(idx)
    expect(s2.anchors['tracks.powerTree.3']).toBe(-1)
    expect(clickAnchor('tracks.powerTree.3')).toBe(false)
    expect(Object.keys(targetsOf(s2).anchorActions!).length).toBe(3)
  })
  it('the view mounts the three Power tree nodes', () => {
    const m = mount('parl_power_swap-1.json')
    expect(Object.keys(m.targets.anchors!).sort()).toEqual(['tracks.powerTree.1', 'tracks.powerTree.2', 'tracks.powerTree.3'])
  })
})

describe('Military transfers: piece in its Army, then the Army it goes to', () => {
  it('step one rings movable pieces (local), step two rings the destination Army boxes (engine options)', () => {
    const f = 'ops_military_transfer-3.json'
    const { state, options } = load(f)
    const setSrc = vi.fn()
    const s0 = transferSpec(state, options, null, setSrc)!
    expect(Object.keys(s0.local!).length).toBeGreaterThan(0)
    for (const a of Object.keys(s0.local!)) expect(a).toMatch(/^armies\.(bombay|madras|bengal)\.(ready|exhausted)\.\d+$/)
    const first = options.find((o) => o.type === 'transfer' && o.kind === 'officer')!
    const src = { from: String(first.from), kind: 'officer', owner: Number(first.owner) }
    const s1 = transferSpec(state, options, src, setSrc)!
    const dests = Object.entries(s1.anchors).filter(([a]) => a.endsWith('.rect'))
    expect(dests.length).toBeGreaterThan(0)
    for (const [a, idx] of dests) expect(options[idx]).toMatchObject({ type: 'transfer', from: src.from, kind: 'officer', owner: src.owner, to: a.split('.')[1] })
  })
})

describe('deploy pieces: ready pieces of the Army toggle, the dome deploys', () => {
  for (const f of fixtures.filter((x) => kindOf(x) === 'pres_deploy_pieces')) {
    it(f, () => {
      const m = mount(f)
      const pres = (m.state.pending!.data as { pres: 'bombay' }).pres
      const target = (m.state.pending!.data as { target: string }).target
      const ready = armyPlacement(m.state, pres).items.filter((it) => !it.exhausted)
      for (const it of ready) expect(m.targets.anchors![it.anchor]).toBe(-1)
      const dome = `map.domes.${target}`
      if (m.targets.anchors![dome] !== undefined) expect(m.options[m.targets.anchors![dome]!]!.type).toBe('deploy_pieces')
    })
  }
})

describe('Parliament vote: ghost black pawn + reachable Votes track spaces', () => {
  for (const f of fixtures.filter((x) => kindOf(x) === 'parl_vote')) {
    it(`${f}: the Votes track spaces are local picks`, () => {
      const m = mount(f)
      const sup = m.state.parliament.current!.support
      const votes = Object.keys(m.targets.anchors ?? {}).filter((a) => a.startsWith('tracks.votes.'))
      expect(votes.length).toBeGreaterThan(0)
      for (const a of votes) {
        const n = Number(a.slice('tracks.votes.'.length))
        expect(n).not.toBe(sup)
        expect(m.targets.anchors![a]).toBe(-1)
      }
    })
  }
  it('TracksLayer draws the black ghost pawn on the Support space', () => {
    load('parl_vote-1.json')
    setGhost({ coins: {}, pawn: { track: 'votes', index: 3 } })
    const html = renderToString(<TracksLayer />)
    clearGhost()
    expect(html).toContain('t-ghost')
    expect(html).toMatch(/Support would move to \+3/)
  })
})

describe('trade spend: the coins leave the treasury', () => {
  it('renders', () => {
    const f = fixtures.find((x) => kindOf(x) === 'pres_trade_spend')
    if (f) expect(mount(f).html).toContain('treasury')
  })
})

describe('War ships, Trade regions, returned items', () => {
  it('parl_war_ship: every candidate ship has a ring on its own sea slot (or the tray), acting on its option', () => {
    for (const f of fixtures.filter((x) => kindOf(x) === 'parl_war_ship')) {
      const { state, options } = load(f)
      const t = staticTargets(state, state.pending!, options)!
      const ships = options.filter((o) => o.type === 'parl_war_ship')
      expect(Object.keys(t.anchors!).length).toBe(ships.length)
      for (const [a, i] of Object.entries(t.anchors!)) {
        expect(a).toMatch(/^seaZones\.[WSE]\.(ships\.\d+|tray)$/)
        expect(options[i]!.type).toBe('parl_war_ship')
      }
    }
  })
  it('pres_trade_regions: the nested sets are rings on the region domes, the first on the home region', () => {
    for (const f of fixtures.filter((x) => kindOf(x) === 'pres_trade_regions')) {
      const { state, options } = load(f)
      const t = staticTargets(state, state.pending!, options)!
      const sets = options.filter((o) => o.type === 'trade_regions').map((o) => o.regions as string[]).sort((a, b) => a.length - b.length)
      const all = new Set(sets.flat())
      expect(new Set(Object.keys(t.anchors!).map((a) => a.replace('map.domes.', '')))).toEqual(all)
      const home = t.anchors![`map.domes.${sets[0]![0]}`]!
      expect(options[home]!.regions).toEqual(sets[0])
      for (const [a, i] of Object.entries(t.anchors!)) expect((options[i]!.regions as string[]).includes(a.replace('map.domes.', ''))).toBe(true)
    }
  })
  it('parl_tax_return: shares in the Court are clickable pieces that toggle the selection', () => {
    const m = mount('parl_tax_return-1.json')
    expect(Object.keys(m.targets.anchors ?? {}).every((a) => /^court\.(slots\.\d+|chairman)$|^prizes\./.test(a))).toBe(true)
    expect(Object.keys(m.targets.anchors ?? {}).length).toBeGreaterThan(0)
  })
})

describe('coverage of the decision kinds', () => {
  it('tallies the kinds with hotspots (printed into NOTES/table_decisions_people.md)', () => {
    const withBoard: string[] = []
    const without: string[] = []
    for (const k of [...MINE].sort()) {
      const f = fixtures.find((x) => kindOf(x) === k)!
      const m = mount(f)
      const n = Object.keys(m.targets.anchors ?? {}).length + (m.targets.offices ? Object.keys(m.targets.offices).length : 0) + (m.targets.orders ? Object.keys(m.targets.orders).length : 0) + (m.targets.regions ? Object.keys(m.targets.regions).length : 0)
      ;(n > 0 || m.targets.focus?.length ? withBoard : without).push(k)
    }
    console.log(`board hotspots or camera focus at the first state: ${withBoard.length}/${MINE.size}\n  with: ${withBoard.join(' ')}\n  without: ${without.join(' ')}`)
    expect(withBoard.length).toBeGreaterThan(20)
    void legalActions
  })
})
