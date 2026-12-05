// The relations ledger (agents/relations.ts, agents/grudge.ts): events read from real engine moves, the promise ledger and offers, bounded size, privacy,
// persona weights and text, undo, and the memory helpers (what an agent said that commits it goes into its own notebook). No model calls.
import { describe, expect, it } from 'vitest'
import { apply, isOver, legalActions, legalSideActions, newGame } from '../../engine/src/engine.js'
import { chooseAction, makeRng } from '../../engine/src/bot.js'
import type { Action, GameState } from '../../engine/src/types.js'
import { captureReasons, commits, createRelationsHub, grudgePersonaText, paybackBudgetVP, rememberSaid, weightsFor } from '../src/agents/grudge.js'
import { newPromise, sweep } from '../src/agents/ledger.js'
import { memoryPrompt, sanitizeMemory } from '../src/agents/memory.js'
import { makePersona } from '../src/agents/persona.js'
import {
  REL_LIMITS, addEvent, emptyRelations, otherSeats, readMove, relationsDebrief, relationsPrompt, rewind, sanitizeRelations, standingOf, type MoveLike, type Relations,
} from '../src/agents/relations.js'
import { GRUDGE_GUIDANCE, approxTokens, systemKnowledge } from '../src/agents/prompts/index.js'
import { createAgentDriver } from '../src/agents/runtime.js'
import { createFakeClient, NO_FAULTS } from '../src/agents/fake_model.js'
import { newMemory } from '../src/agents/types.js'
import type { LlmRequest } from '../src/agents/types.js'

// ── real moves out of real bot games ──
function findMove(kind: string, pick: (a: Action, before: GameState) => boolean = () => true): MoveLike {
  for (let seed = 1; seed < 40; seed++) {
    let s = newGame({ scenario: '1710', players: 4, seed } as never)
    const rng = makeRng(seed)
    for (let n = 0; n < 6000 && !isOver(s); n++) {
      const opts = legalActions(s)
      if (!opts.length) break
      const a = s.pending?.kind === kind ? opts.filter((o) => pick(o, s)) : []
      const chosen = a.length ? a[Math.floor(rng() * a.length)]! : chooseAction(s, opts, rng)
      const r = apply(s, chosen)
      if (a.length && s.pending?.kind === kind) return { action: chosen, before: s, after: r.state, log: r.log }
      s = r.state
    }
  }
  throw new Error('no such move found: ' + kind)
}
const to = (m: ReturnType<typeof readMove>, seat: number) => m.drafts.filter((d) => d.seat === seat && d.dir === 'to_me')
const by = (m: ReturnType<typeof readMove>, seat: number) => m.drafts.filter((d) => d.seat === seat && d.dir === 'by_me')

describe('events from applied moves', () => {
  it('a refused nepotism consent is a serious grievance for the hirer and a note of what the refuser did', () => {
    const mv = findMove('hiring_consent', (a) => a.consent === false)
    const hirer = (mv.before.pending!.data as { hirer: number }).hirer
    const actor = mv.action.player
    const r = readMove(mv)
    const g = to(r, hirer)
    expect(g).toHaveLength(1)
    expect(g[0]).toMatchObject({ kind: 'refused_consent', other: actor, sev: 3, val: -1 })
    expect(g[0]!.text).toMatch(/REFUSED their consent/)
    expect(by(r, actor)[0]).toMatchObject({ kind: 'refused_consent', other: hirer, dir: 'by_me' })
    // nobody else gets an event out of it
    expect(r.drafts.every((d) => d.seat === hirer || d.seat === actor)).toBe(true)
  })

  it('a given consent is goodwill (positive)', () => {
    const mv = findMove('hiring_consent', (a) => a.consent === true)
    const hirer = (mv.before.pending!.data as { hirer: number }).hirer
    const r = readMove(mv)
    expect(to(r, hirer)[0]).toMatchObject({ kind: 'gave_consent', val: 1, other: mv.action.player })
  })

  it('a vote against the Prime Minister\'s law is a grievance for the PM; a vote for it is goodwill', () => {
    const against = findMove('parl_vote', (a, s) => a.side === 'against' && Number(a.cash) > 0 && a.player !== s.parliament.pm)
    const pm = against.before.parliament.pm!
    expect(to(readMove(against), pm)[0]).toMatchObject({ kind: 'voted_against', val: -1, other: against.action.player })
    const pro = findMove('parl_vote', (a, s) => a.side === 'for' && Number(a.cash) > 0 && a.player !== s.parliament.pm)
    expect(to(readMove(pro), pro.before.parliament.pm!)[0]).toMatchObject({ kind: 'voted_with', val: 1 })
    // an abstention says nothing
    const none = findMove('parl_vote', (a) => a.side === 'none')
    expect(readMove(none).drafts).toHaveLength(0)
  })

  it('impeaching an officeholder is a severe wrong for the holder', () => {
    const mv = findMove('parl_impeach_pick', (a, s) => s.offices[a.office as keyof GameState['offices']]!.holder !== a.player)
    const holder = mv.before.offices[mv.action.office as keyof GameState['offices']]!.holder!
    const r = readMove(mv)
    expect(to(r, holder)[0]).toMatchObject({ kind: 'impeached', sev: 3, other: mv.action.player })
  })

  it('hiring someone else\'s candidate is a favour; hiring your own passes the others over', () => {
    const other = findMove('hiring_pick', (a) => (a.candidate as { owner: number }).owner !== a.player)
    const owner = (other.action.candidate as { owner: number }).owner
    expect(to(readMove(other), owner)[0]).toMatchObject({ kind: 'hired_you', val: 1 })
    const own = findMove('hiring_pick', (a, s) => (a.candidate as { owner: number }).owner === a.player && ((s.pending!.data as { candidates: { owner: number }[] }).candidates).some((c) => c.owner !== a.player))
    const r = readMove(own)
    expect(r.drafts.some((d) => d.kind === 'passed_over' && d.dir === 'to_me')).toBe(true)
  })

  it('the Chairman election: backing a candidate is goodwill for them and a wrong for the rival already ahead', () => {
    const mv = findMove('hiring_vote', (a, s) => typeof a.candidate === 'number' && a.candidate !== a.player && Object.values((s.pending!.data as { tally: Record<string, number> }).tally).some((v) => v > 0) && Object.entries((s.pending!.data as { tally: Record<string, number> }).tally).some(([k, v]) => v > 0 && Number(k) !== a.candidate && Number(k) !== a.player))
    const r = readMove(mv)
    expect(to(r, Number(mv.action.candidate)).some((d) => d.kind === 'backed_you')).toBe(true)
    expect(r.drafts.some((d) => d.kind === 'backed_rival' && d.val === -1 && d.dir === 'to_me')).toBe(true)
  })

  it('a gift is a favour, but a swap (two transfers going opposite ways) is not a gift', () => {
    const s0 = newGame({ scenario: '1710', players: 4, seed: 3 } as never)
    const xfer = (s: GameState, from: number, to_: number, amount: number): MoveLike => {
      const a = legalSideActions(s).find((x) => x.type === 'xfer_cash' && x.from === from && x.to === to_ && x.amount === amount)!
      return { action: a, before: s, after: apply(s, a).state }
    }
    const gift = xfer(s0, 0, 1, 3)
    const mm = { xfers: [] }
    const r = readMove(gift, mm)
    expect(to(r, 1)[0]).toMatchObject({ kind: 'gift', other: 0, val: 1, sev: 2 })
    expect(r.drafts.find((d) => d.seat === 1)!.cash).toBe(3)
    // and a swap: 0 -> 1 £1, then 1 -> 0 £1 at once
    const m1 = xfer(s0, 0, 1, 1)
    const mmS = { xfers: [] }
    expect(readMove(m1, mmS).drafts.length).toBe(2)
    const m2 = xfer(m1.after, 1, 0, 1)
    const r2 = readMove(m2, mmS)
    expect(r2.drafts).toHaveLength(0)
    expect(r2.retract).toEqual([{ from: 0, to: 1, ac: m1.after.actionCount }])
  })
})

// ── the hub: idempotent, private, undo-safe ──
function hubFor(seats: number[]) {
  const ledgers = new Map<number, Relations>(seats.map((s) => [s, emptyRelations()]))
  const hub = createRelationsHub({ seats: () => seats, rel: (s) => ledgers.get(s)! })
  return { hub, ledgers }
}

describe('the hub', () => {
  it('records for agent seats only, once per move, and keeps each seat\'s ledger its own', () => {
    const mv = findMove('hiring_consent', (a) => a.consent === false)
    const hirer = (mv.before.pending!.data as { hirer: number }).hirer
    const actor = mv.action.player
    const others = [0, 1, 2, 3].filter((x) => x !== hirer && x !== actor)
    const { hub, ledgers } = hubFor([hirer, others[0]!])
    hub.observeMove(mv)
    hub.observeMove(mv) // the session feed AND the table's host report the same move
    expect(ledgers.get(hirer)!.events).toHaveLength(1)
    expect(ledgers.get(hirer)!.events[0]).toMatchObject({ kind: 'refused_consent', other: actor, dir: 'to_me' })
    expect(ledgers.get(others[0]!)!.events).toHaveLength(0) // a bystander learns nothing into its ledger
    // the refuser is not a tracked seat: nothing recorded for it
    expect(ledgers.has(actor)).toBe(hirer === actor)
  })

  it('£1 steps of one gift are one gift, and a swap leaves no gift behind', () => {
    const s0 = newGame({ scenario: '1710', players: 4, seed: 3 } as never)
    const step = (s: GameState, from: number, to_: number, amount: number): MoveLike => {
      const a = legalSideActions(s).find((x) => x.type === 'xfer_cash' && x.from === from && x.to === to_ && x.amount === amount)!
      return { action: a, before: s, after: apply(s, a).state }
    }
    const { hub, ledgers } = hubFor([0, 1])
    const a = step(s0, 0, 1, 1)
    const b = step(a.after, 0, 1, 1)
    const c = step(b.after, 0, 1, 1)
    for (const m of [a, b, c]) hub.observeMove(m)
    expect(ledgers.get(1)!.events).toHaveLength(1)
    expect(ledgers.get(1)!.events[0]).toMatchObject({ kind: 'gift', cash: 3, sev: 2 })
    expect(ledgers.get(1)!.events[0]!.text).toContain('£3')
    // a swap: 1 -> 0 £1 and 0 -> 1 an enterprise in a row
    const { hub: h2, ledgers: l2 } = hubFor([0, 1])
    const x = step(s0, 0, 1, 3)
    h2.observeMove(x)
    expect(l2.get(1)!.events).toHaveLength(1)
    const back = step(x.after, 1, 0, 1)
    h2.observeMove(back)
    expect(l2.get(1)!.events).toHaveLength(0)
    expect(l2.get(0)!.events).toHaveLength(0)
  })

  it('an undone future is forgotten (sync) and a replayed move is read afresh', () => {
    const mv = findMove('hiring_consent', (a) => a.consent === false)
    const hirer = (mv.before.pending!.data as { hirer: number }).hirer
    const { hub, ledgers } = hubFor([hirer])
    hub.observeMove(mv)
    expect(ledgers.get(hirer)!.events).toHaveLength(1)
    hub.sync(mv.before) // the world is back before the move
    expect(ledgers.get(hirer)!.events).toHaveLength(0)
    // the move happens again (an undo, then the same decision): it is read again, not skipped as "seen"
    const consent = legalActions(mv.before).find((a) => a.type === 'hiring_consent' && a.consent === true)!
    const again: MoveLike = { action: consent, before: mv.before, after: apply(mv.before, consent).state }
    hub.observeMove(again)
    expect(ledgers.get(hirer)!.events.map((e) => e.kind)).toEqual(['gave_consent'])
  })

  it('promises: broken is a grievance (severe when it was money or an item), kept is goodwill; a loan has its own kinds; moot is nothing', () => {
    const s = newGame({ scenario: '1710', players: 4, seed: 3 } as never)
    const { hub, ledgers } = hubFor([1, 2])
    const p = (status: string, text: string, terms: object) => ({ from: 2, to: 1, status, text, terms, turn: 2, note: 'checked' }) as never
    hub.promise(p('broken', 'I will vote for your law', { kind: 'vote', side: 'for', byTurn: 2 }), s)
    hub.promise(p('broken', 'I will repay the loan next turn', { kind: 'give_cash', n: 6, byTurn: 3 }), s)
    hub.promise(p('kept', 'I will give you £2', { kind: 'give_cash', n: 2, byTurn: 3 }), s)
    hub.promise(p('moot', 'whatever', { kind: 'word', byTurn: 99 }), s)
    const ev = ledgers.get(1)!.events
    expect(ev.map((e) => [e.kind, e.sev, e.val])).toEqual([['promise_broken', 3, -1], ['loan_stiffed', 4, -1], ['promise_kept', 2, 1]])
    expect(ledgers.get(2)!.events.every((e) => e.dir === 'by_me')).toBe(true)
    // a promise to the whole table is not a debt to anybody in particular
    hub.promise({ from: 2, to: 'all', status: 'broken', text: 'x', terms: { kind: 'word', byTurn: 9 }, turn: 1 } as never, s)
    expect(ledgers.get(1)!.events).toHaveLength(3)
  })

  it('offers: a decline is a small grievance (more for a swap or a sweetener), a pass is only a fact, an accept is goodwill', () => {
    const s = newGame({ scenario: '1710', players: 4, seed: 3 } as never)
    const { hub, ledgers } = hubFor([0, 1])
    hub.offer({ id: 1, turn: 1, from: 0, to: 1, paid: [] }, 'decline', s)
    hub.offer({ id: 2, turn: 1, from: 0, to: 1, paid: ['£2'] }, 'decline', s)
    hub.offer({ id: 3, turn: 1, from: 0, to: 1, paid: [] }, 'pass', s)
    hub.offer({ id: 4, turn: 1, from: 0, to: 1, paid: [] }, 'accept', s)
    expect(ledgers.get(0)!.events.map((e) => [e.kind, e.sev, e.val])).toEqual([['declined_offer', 1, -1], ['declined_offer', 2, -1], ['passed_offer', 1, 0], ['accepted_offer', 1, 1]])
    expect(ledgers.get(1)!.events.every((e) => e.dir === 'by_me')).toBe(true)
  })
})

// ── bounds and text ──
const NAMES = ['Hastings', 'Benyon', 'Walsh', 'Larkins']
const stateOf = (turn = 4): GameState => ({ ...(newGame({ scenario: '1710', players: 4, seed: 3 } as never)), turn }) as GameState
function stateNamed(turn = 4): GameState {
  const s = stateOf(turn)
  s.players.forEach((p, i) => { p.name = NAMES[i]! })
  return s
}
const ev = (rel: Relations, o: Partial<Parameters<typeof addEvent>[1]> & { other: number; kind: never; sev: 1 | 2 | 3 | 4 | 5; val: -1 | 0 | 1; text: string }) =>
  addEvent(rel, { ac: 0, turn: 1, dir: 'to_me', ...o } as never)

describe('the ledger text', () => {
  it('names the grievance, who did it, when, the net standing, and says nothing when nothing happened', () => {
    const s = stateNamed()
    const empty = relationsPrompt(emptyRelations(), s, 0)
    expect(empty).toContain('YOUR RELATIONS LEDGER')
    expect(empty).toMatch(/Nothing yet/)
    const rel = emptyRelations()
    ev(rel, { other: 2, kind: 'refused_consent' as never, sev: 3, val: -1, text: 'Walsh REFUSED their consent when you proposed your own family member as Director of Trade', turn: 2 })
    ev(rel, { other: 2, kind: 'refused_consent' as never, sev: 3, val: -1, text: 'Walsh REFUSED their consent again', turn: 3 })
    ev(rel, { other: 2, kind: 'promise_kept' as never, sev: 2, val: 1, text: 'Walsh KEPT a promise to you', turn: 3 })
    ev(rel, { other: 1, kind: 'gift' as never, sev: 2, val: 1, text: 'Benyon gave you £3', turn: 3 })
    const t = relationsPrompt(rel, s, 0)
    expect(t).toMatch(/- Walsh \(seat 2\): (DISTRUST|HOSTILE|wary)/)
    expect(t).toContain('refused you consent x2 (T2, T3)')
    expect(t).toContain('kept a promise to you')
    expect(t).toMatch(/- Benyon \(seat 1\): (some goodwill|goodwill|neutral)/)
    expect(t).toContain('Walsh REFUSED their consent again')
    expect(t).toContain('[-3]')
    // sorted: the hostile seat before the friendly one
    expect(t.indexOf('Walsh (seat 2)')).toBeLessThan(t.indexOf('Benyon (seat 1)'))
  })

  it('stays bounded: 400 events fold into tallies, severe wrongs are never dropped, the prompt stays under about 900 tokens', () => {
    const rel = emptyRelations()
    const s = stateNamed(9)
    ev(rel, { other: 3, kind: 'blackmailed' as never, sev: 4, val: -1, text: 'Larkins played a Scandal on your office of Director of Trade, forcing you out', turn: 1 })
    for (let i = 0; i < 400; i++) ev(rel, { other: 1 + (i % 3), kind: (['gift', 'voted_with', 'refused_consent', 'declined_offer'] as const)[i % 4] as never, sev: 1, val: i % 4 === 2 || i % 4 === 3 ? -1 : 1, text: `event number ${i} with some words in it ${'x'.repeat(i % 50)}`, turn: 2 + (i % 7) })
    expect(rel.events.length).toBeLessThanOrEqual(REL_LIMITS.events)
    expect(rel.events.some((e) => e.kind === ('blackmailed' as never))).toBe(true)
    expect(Object.keys(rel.old).length).toBeGreaterThan(0)
    const t = relationsPrompt(rel, s, 0)
    expect(t.length).toBeLessThanOrEqual(REL_LIMITS.promptChars + 400)
    expect(approxTokens(t)).toBeLessThan(950)
    expect(t).toContain('played a Scandal') // the severe one survives
    // folding kept the counts
    const st = standingOf(rel, 1, 9)
    expect(Object.values(st.counts).reduce((a, b) => a + b, 0)).toBeGreaterThan(40)
  })

  it('a ledger survives a save: sanitize keeps good events and drops malformed ones, never throws', () => {
    const rel = emptyRelations()
    ev(rel, { other: 2, kind: 'refused_consent' as never, sev: 3, val: -1, text: 'x', turn: 2 })
    const back = sanitizeRelations(JSON.parse(JSON.stringify(rel)))!
    expect(back.events).toHaveLength(1)
    expect(sanitizeRelations('garbage')).toBeUndefined()
    const dirty = sanitizeRelations({ events: [null, 3, { kind: 'nonsense', other: 1, text: 'a' }, { kind: 'gift', other: 'x', text: 'b' }, { kind: 'gift', other: 1, text: 'ok', sev: 99, val: 7, turn: 2, dir: 'by_me' }], old: { x: 1, '2': { by: { 'to_me:gift': 3, 'to_me:nonsense': 9 }, score: 4 } }, reasons: [1, { text: 'why', turn: 2 }] })!
    expect(dirty.events).toHaveLength(1)
    expect(dirty.events[0]).toMatchObject({ sev: 5, val: 0, dir: 'by_me' })
    expect(dirty.old['2']!.by).toEqual({ 'to_me:gift': 3 })
    expect(dirty.reasons).toHaveLength(1)
    // inside a whole agent memory
    const mem = sanitizeMemory({ notebook: 'PLAN: x', relations: JSON.parse(JSON.stringify(rel)) })
    expect(mem.relations!.events).toHaveLength(1)
    expect(sanitizeMemory({ relations: 5 }).relations).toBeUndefined()
  })

  it('rewind drops the events of an undone future', () => {
    const rel = emptyRelations()
    ev(rel, { other: 2, kind: 'gift' as never, sev: 1, val: 1, text: 'a', ac: 5 })
    ev(rel, { other: 2, kind: 'gift' as never, sev: 1, val: 1, text: 'b', ac: 9 })
    expect(rewind(rel, 6)).toBe(true)
    expect(rel.events.map((e) => e.text)).toEqual(['a'])
  })

  it('the debrief lists every seat, the events in full and the private reasons', () => {
    const s = stateNamed(6)
    const rel = emptyRelations()
    ev(rel, { other: 2, kind: 'refused_consent' as never, sev: 3, val: -1, text: 'Walsh REFUSED their consent', turn: 3 })
    captureReasons(rel, 4, 'GRUDGE: Walsh refused me at T3 so I vote against his law even though it costs me 1 VP.', s, 0)
    const d = relationsDebrief(rel, s, 0)
    expect(d.lines[0]).toContain('Walsh (seat 2)')
    expect(d.events[0]).toContain('REFUSED their consent')
    expect(d.reasons[0]).toMatch(/^T4 Walsh: GRUDGE: Walsh refused me/)
  })
})

// ── persona ──
const persona = (archetype: string, seat = 1) => makePersona(11, seat, { archetype, difficulty: 'standard', seats: 4 })

describe('persona weights and guidance', () => {
  it('the same events weigh differently for a vengeful seat and a forgiving one, and a severe wrong never fully fades', () => {
    const rel = emptyRelations()
    ev(rel, { other: 2, kind: 'refused_consent' as never, sev: 3, val: -1, text: 'x', turn: 1 })
    ev(rel, { other: 2, kind: 'blackmailed' as never, sev: 4, val: -1, text: 'y', turn: 1 })
    const vengeful = weightsFor(persona('grudge_holder').traits)
    const forgiving = weightsFor(persona('naive_idealist').traits)
    const a = standingOf(rel, 2, 9, vengeful)
    const b = standingOf(rel, 2, 9, forgiving)
    expect(a.net).toBeLessThan(b.net)
    expect(a.net).toBeLessThan(-3.5)
    expect(a.word).toMatch(/DISTRUST|HOSTILE/)
    expect(standingOf(rel, 2, 60, vengeful).net).toBeLessThan(-1) // the severe wrong has not faded away
    expect(standingOf(rel, 2, 60, forgiving).net).toBeGreaterThan(a.net)
  })

  it('every persona is told to win, and the band decides vengeance, pragmatism or forgetting', () => {
    const v = grudgePersonaText(persona('grudge_holder'))
    const acc = grudgePersonaText(persona('cautious_accountant'))
    const liar = grudgePersonaText(persona('charming_liar'))
    const naive = grudgePersonaText(persona('naive_idealist'))
    for (const t of [v, acc, liar, naive]) expect(t).toMatch(/WIN/)
    expect(v).toMatch(/vengeful/i)
    expect(v).toMatch(/real costs/i)
    expect(v).not.toMatch(/\{B\}/)
    expect(acc).toMatch(/do not do drama/i)
    expect(acc).not.toMatch(/real costs/i)
    expect(liar).toMatch(/FAKE forgiveness/)
    expect(naive).toMatch(/forgive/i)
    expect(paybackBudgetVP(persona('grudge_holder').traits)).toBeGreaterThanOrEqual(1.5)
    expect(paybackBudgetVP(persona('cautious_accountant').traits)).toBeLessThanOrEqual(0.3)
    expect(paybackBudgetVP(persona('naive_idealist').traits)).toBe(0)
    // a middling grudge is the pragmatic wording: price betrayal as risk, payment up front
    const pragmatic = [...Array(20).keys()].map((i) => persona('empire_builder', i)).find((p) => p.traits.grudge >= 0.4 && p.traits.grudge < 0.6)
    expect(pragmatic).toBeTruthy()
    expect(grudgePersonaText(pragmatic!)).toMatch(/pragmatist[\s\S]*up front/)
  })

  it('the static guidance says: win, a grievance is information, weigh against the present, goodwill is not blind trust, write GRUDGE: / FORGAVE:', () => {
    expect(systemKnowledge()).toContain(GRUDGE_GUIDANCE)
    expect(GRUDGE_GUIDANCE).toMatch(/WIN by the game's scoring/)
    expect(GRUDGE_GUIDANCE).toMatch(/INFORMATION/)
    expect(GRUDGE_GUIDANCE).toMatch(/not an order/)
    expect(GRUDGE_GUIDANCE).toMatch(/payment up front/)
    expect(GRUDGE_GUIDANCE).toMatch(/benefit of the doubt, not blind trust/)
    expect(GRUDGE_GUIDANCE).toMatch(/GRUDGE:/)
    expect(GRUDGE_GUIDANCE).toMatch(/FORGAVE:/)
    expect(GRUDGE_GUIDANCE).not.toMatch(/[`\\]|\$\{|[—–]/)
  })
})

// ── memory helpers ──
describe('what an agent said is remembered by the system', () => {
  it('detects commitments, flagged or not, and ordinary chatter is not recorded', () => {
    expect(commits('I will vote for your law next turn')).toBe(true)
    expect(commits("You have my word, I'll consent")).toBe(true)
    expect(commits('Count on me.')).toBe(true)
    expect(commits('Lovely weather in Bengal today')).toBe(false)
    expect(commits('What do you want for the shipyard?')).toBe(false)
    const s = stateNamed(3)
    const mem = newMemory()
    const n = rememberSaid(mem, s, 3, [
      { to: 1, text: 'I will back your Chairman bid', kind: 'chat' },
      { to: 'all', text: 'Fine weather', kind: 'chat' },
      { to: 2, text: 'Sure, anything', kind: 'chat', promise: true },
    ])
    expect(n).toBe(2)
    expect(mem.notebook).toContain('T3: SAID to Benyon (a commitment): "I will back your Chairman bid"')
    expect(mem.notebook).toContain('SAID to Walsh (a promise): "Sure, anything"')
    expect(mem.notebook).not.toContain('Fine weather')
    // only the flagged one is a ledger line; the notebook has both
    expect(mem.ledger!.map((l) => l.text)).toEqual(['told Walsh: Sure, anything'])
    expect(memoryPrompt(mem)).toContain('SAID to Benyon')
  })

  it('captures private reasons about punishing and forgiving (and only those)', () => {
    const s = stateNamed(5)
    const rel = emptyRelations()
    expect(captureReasons(rel, 5, 'GRUDGE: Benyon refused me twice; I price his word at zero and ask cash first.\nPLAN: win by shares', s, 0)).toBe(1)
    expect(captureReasons(rel, 5, 'Walsh broke his promise last turn, so I will pay back at the vote.', s, 0)).toBe(1)
    expect(captureReasons(rel, 5, 'Buy the shipyard, cash is fine.', s, 0)).toBe(0)
    expect(rel.reasons.map((r) => r.other)).toEqual([1, 2])
    expect(captureReasons(rel, 5, 'GRUDGE: Benyon refused me twice; I price his word at zero and ask cash first.', s, 0)).toBe(0) // not twice
  })
})

// ── the promise ledger at game end ──
describe('promises still open when the game ends are moot', () => {
  it('words, and promises whose deadline the game ended before, become moot; a passed deadline is still broken', () => {
    const s = stateOf(3)
    const over = { ...s, phase: 'over' } as GameState
    const word = newPromise(1, 2, 0, 1, 2, 'I will always be your friend')
    const cash = newPromise(2, 3, 0, 1, 2, 'I will give you £3 next turn')
    const late = newPromise(3, 1, 0, 1, 2, 'I will give you £3 by next turn')
    expect(word.terms.kind).toBe('word')
    expect(cash.terms.byTurn).toBe(4)
    const r = sweep([word, cash, late], over)
    expect(r.entries.map((p) => p.status)).toEqual(['moot', 'moot', 'broken'])
    expect(r.entries[0]!.note).toMatch(/game ended/)
    expect(r.changed).toHaveLength(3)
    // while the game runs a word stays open
    expect(sweep([word], { ...s, turn: 99 } as GameState).entries[0]!.status).toBe('open')
  })
})

// ── prompts: the ledger is in EVERY decision and window prompt of the seat, and only of that seat ──
describe('the prompts', () => {
  function driverWith(): { drv: ReturnType<typeof createAgentDriver>; reqs: { seat: number; req: LlmRequest }[] } {
    const reqs: { seat: number; req: LlmRequest }[] = []
    const seats = [1, 2].map((seat) => ({ seat, persona: persona(seat === 1 ? 'grudge_holder' : 'cautious_accountant', seat), model: 'claude-haiku-5-5' as const }))
    const drv = createAgentDriver({ seats, client: createFakeClient({ seed: 1, ...NO_FAULTS, passRate: 1 }), fakeHints: true, onRequest: (seat, req) => reqs.push({ seat, req }), retryBaseMs: 0 })
    return { drv, reqs }
  }
  it('seat 1 carries the grievance in its decision and its window prompts; seat 2 and its own persona text never see it', async () => {
    const mv = findMove('hiring_consent', (a) => a.consent === false)
    // make seats 1 and 2 the actor and the hirer of a refusal, with names
    const { drv, reqs } = driverWith()
    const st = mv.before
    const hirer = (st.pending!.data as { hirer: number }).hirer
    const actor = mv.action.player
    const names = ['Hastings', 'Benyon', 'Walsh', 'Larkins']
    // feed the ledger of the seat that is among our agents
    const target = [1, 2].includes(hirer) ? hirer : 1
    const mem1 = drv.memory(target)
    mem1.relations = emptyRelations()
    ev(mem1.relations, { other: 3, kind: 'refused_consent' as never, sev: 3, val: -1, text: `${names[3]} REFUSED their consent when you proposed your own family member as Director of Trade`, turn: 2 })
    const state = { ...st, players: st.players.map((p, i) => ({ ...p, name: names[i]! })) } as GameState
    const sys = drv.systemFor(target, state)
    expect(sys).toHaveLength(3)
    expect(sys[2]!.text).toContain('YOUR RELATIONS LEDGER')
    expect(sys[2]!.text).toContain('Larkins REFUSED their consent')
    expect(sys[0]!.cache && sys[1]!.cache).toBe(true)
    expect(sys[2]!.cache).toBeUndefined()
    // the cached blocks (static + persona) never contain a ledger line
    expect(sys[0]!.text + sys[1]!.text).not.toContain('REFUSED their consent when you')
    const other = target === 1 ? 2 : 1
    const sysOther = drv.systemFor(other, state)
    expect(sysOther.map((b) => b.text).join('\n')).not.toContain('Larkins REFUSED')
    expect(sysOther[2]!.text).toMatch(/Nothing yet/)
    // a real request: a window for the target seat
    await drv.window(state, target, { kind: 'phase_start', id: 'p1', reason: 'A new phase begins.' }, { applySide: () => null, side: [], chat: [], actionCount: 0 })
    const w = reqs.find((r) => r.seat === target && r.req.label?.startsWith('window'))!
    expect(w.req.system[2]!.text).toContain('Larkins REFUSED their consent')
    expect(reqs.filter((r) => r.seat !== target).every((r) => !JSON.stringify(r.req.system).includes('Larkins REFUSED'))).toBe(true)
    void actor
  })
})
