import { describe, expect, it } from 'vitest'
import {
  ARCHETYPES, ARCHETYPE_IDS, TRAIT_KEYS, archetypeById, archetypeLineup, archetypeTagline, bandOf, chatBudget,
  lieClassOf, lieThresholdVP, makePersona, makeTable, nameForSeat, opponentProfile, personaPrompt, personaReveal,
  type Persona,
} from '../src/agents/persona'
import { ARCHETYPE_TEXT, SITUATIONS, TELLS } from '../src/agents/persona_text'

const SEEDS = Array.from({ length: 1000 }, (_, i) => i * 7919 + 13)
const words = (s: string) => s.split(/\s+/).filter(Boolean).length

describe('archetype catalogue', () => {
  it('has at least 25 well-formed archetypes with text', () => {
    expect(ARCHETYPES.length).toBeGreaterThanOrEqual(25)
    expect(new Set(ARCHETYPE_IDS).size).toBe(ARCHETYPES.length)
    for (const a of ARCHETYPES) {
      for (const k of TRAIT_KEYS) {
        const [lo, hi] = a.traits[k]
        expect(lo, `${a.id}.${k}`).toBeGreaterThanOrEqual(0)
        expect(hi, `${a.id}.${k}`).toBeLessThanOrEqual(1)
        expect(lo, `${a.id}.${k}`).toBeLessThanOrEqual(hi)
      }
      const t = ARCHETYPE_TEXT[a.id]!
      expect(t, a.id).toBeTruthy()
      expect(t.tells.length).toBeGreaterThan(0)
      for (const v of t.tells) expect(TELLS[v], v).toBeTruthy()
      expect(t.goals.length).toBeGreaterThan(0)
      expect(t.rules.length, `${a.id} rules`).toBeGreaterThanOrEqual(3)
      expect(t.rules.length, `${a.id} rules`).toBeLessThanOrEqual(6)
      expect(t.blurb.length).toBeGreaterThan(30)
      // lie class matches the honesty centre
      const [lo, hi] = a.traits.honesty
      const c = (lo + hi) / 2
      if (a.lieClass === 'deceptive') expect(c).toBeLessThan(0.4)
      if (a.lieClass === 'honest') expect(c).toBeGreaterThan(0.6)
      if (a.lieClass === 'mixed') expect(c).toBeGreaterThanOrEqual(0.38)
    }
    // old ids, old names and plain nicknames all still resolve
    const named = ['Charming Liar', 'Honest Broker', 'Gambler', 'reckless_gambler', 'Turtle', 'cautious_accountant', 'Grudge-holder', 'Backstabber',
      'Warmonger', 'empire_builder', 'Parliament Schemer', 'Blackmailer', 'Gaslighter', 'Company Man', 'loyal_company_man', 'social_climber', 'penny_pincher',
      'Paranoid', 'paranoid_recluse', 'fair_weather_friend', 'blunt_bully', 'long_con_artist', 'naive_idealist', 'Newbie']
    for (const n of named) expect(archetypeById(n), n).toBeTruthy()
  })
  it('has five banded rules for every situation', () => {
    expect(SITUATIONS.length).toBeGreaterThanOrEqual(12)
    for (const s of SITUATIONS) {
      expect(s.bands, s.key).toHaveLength(5)
      for (const i of [0, 3, 4]) expect(s.bands[i]!.length, `${s.key}[${i}]`).toBeGreaterThan(20)
      if (s.key !== 'cash') for (const i of [1, 2]) expect(s.bands[i]!.length, `${s.key}[${i}]`).toBeGreaterThan(20)
    }
  })
  it('taglines work', () => {
    expect(archetypeTagline('backstabber')).toMatch(/\.$/)
    expect(archetypeTagline('backstabber')).not.toMatch(/\.\.$/)
  })
})

describe('determinism and jitter', () => {
  it('is deterministic from (seed, seat, opts)', () => {
    for (const seed of [0, 1, 42, 123456789, -5]) for (let seat = 0; seat < 6; seat++) {
      expect(makePersona(seed, seat)).toEqual(makePersona(seed, seat))
      expect(JSON.parse(JSON.stringify(makePersona(seed, seat)))).toEqual(makePersona(seed, seat))
      expect(personaPrompt(makePersona(seed, seat))).toBe(personaPrompt(makePersona(seed, seat)))
    }
  })
  it('keeps every trait inside the archetype range at standard difficulty', () => {
    for (const seed of SEEDS.slice(0, 300)) for (let seat = 0; seat < 6; seat++) {
      const p = makePersona(seed, seat)
      const spec = archetypeById(p.archetypeId)!
      for (const k of TRAIT_KEYS) {
        const [lo, hi] = spec.traits[k]
        expect(p.traits[k]).toBeGreaterThanOrEqual(lo - 0.006)
        expect(p.traits[k]).toBeLessThanOrEqual(hi + 0.006)
      }
    }
  })
  it('jitters: the same archetype differs between seeds', () => {
    const seen = new Set<string>()
    for (let seed = 0; seed < 100; seed++) {
      const p = makePersona(seed, 0, { archetype: 'charming_liar' })
      expect(p.archetype).toBe('Charming Liar')
      seen.add(JSON.stringify(p.traits))
    }
    expect(seen.size).toBeGreaterThan(95)
    // and across seats within one game
    const a = makePersona(5, 0, { archetype: 'charming_liar' }), b = makePersona(5, 1, { archetype: 'charming_liar' })
    expect(a.traits).not.toEqual(b.traits)
  })
  it('difficulty nudges skill traits only, within clamps; model defaults and overrides', () => {
    const std = makePersona(9, 2, { difficulty: 'standard' })
    const sharp = makePersona(9, 2, { difficulty: 'sharp' })
    const nov = makePersona(9, 2, { difficulty: 'novice' })
    expect(sharp.archetypeId).toBe(std.archetypeId)
    expect(sharp.traits.honesty).toBe(std.traits.honesty)
    expect(sharp.traits.patience).toBeGreaterThanOrEqual(std.traits.patience)
    expect(nov.traits.patience).toBeLessThanOrEqual(std.traits.patience)
    for (const p of [std, sharp, nov]) for (const k of TRAIT_KEYS) { expect(p.traits[k]).toBeGreaterThanOrEqual(0); expect(p.traits[k]).toBeLessThanOrEqual(1) }
    expect(std.model).toBe('claude-sonnet-5-5')
    expect(nov.model).toBe('claude-haiku-5-5')
    expect(makePersona(9, 2, { model: 'claude-haiku-5-5' }).model).toBe('claude-haiku-5-5')
    expect(makePersona(9, 2, { difficulty: 'novice', model: 'claude-sonnet-5-5' }).model).toBe('claude-sonnet-5-5')
  })
  it('rejects unknown archetypes', () => {
    expect(() => makePersona(1, 0, { archetype: 'nope' })).toThrow()
  })
})

describe('tables', () => {
  it('gives every seat a different archetype, name and id (1000 seeds, 6 seats)', () => {
    for (const seed of SEEDS) {
      const t = makeTable(seed, 6)
      expect(new Set(t.map((p) => p.archetypeId)).size).toBe(6)
      expect(new Set(t.map((p) => p.displayName)).size).toBe(6)
      expect(new Set(t.map((p) => p.id)).size).toBe(6)
    }
  })
  it('makePersona(seed, seat) agrees with the table, whatever the table size', () => {
    for (const seats of [2, 3, 4, 5, 6]) for (const seed of [3, 77, 901]) {
      const t = makeTable(seed, seats)
      expect(new Set(t.map((p) => p.archetypeId)).size).toBe(seats)
      for (let s = 0; s < seats; s++) expect(makePersona(seed, s, { seats })).toEqual(t[s])
    }
  })
  it('lineup is a permutation of all archetypes; names are distinct', () => {
    const l = archetypeLineup(4242)
    expect([...l].sort()).toEqual([...ARCHETYPE_IDS].sort())
    expect(new Set(Array.from({ length: 18 }, (_, s) => nameForSeat(1, s))).size).toBe(18)
    expect(nameForSeat(1, 0)).toMatch(/^[A-Z][a-z]+$/) // one plain family name
  })
  it('varies the liar/honest mix across games (6 seats)', () => {
    const counts = { deceptive: new Map<number, number>(), honest: new Map<number, number>() }
    let mixedTables = 0
    for (const seed of SEEDS) {
      const t = makeTable(seed, 6)
      const d = t.filter((p) => lieClassOf(p) === 'deceptive').length
      const h = t.filter((p) => lieClassOf(p) === 'honest').length
      counts.deceptive.set(d, (counts.deceptive.get(d) ?? 0) + 1)
      counts.honest.set(h, (counts.honest.get(h) ?? 0) + 1)
      if (d >= 1 && h >= 1) mixedTables++
    }
    expect(counts.deceptive.size).toBeGreaterThanOrEqual(3) // several different liar counts occur
    expect(counts.honest.size).toBeGreaterThanOrEqual(3)
    expect(mixedTables / SEEDS.length).toBeGreaterThan(0.7) // usually both kinds present
    expect(mixedTables / SEEDS.length).toBeLessThan(1) // but not always
  })
})

describe('distribution sanity over 1000 seeds', () => {
  const people: Persona[] = SEEDS.flatMap((seed) => makeTable(seed, 4))
  const hist = (k: 'risk' | 'honesty') => {
    const h = [0, 0, 0, 0, 0]
    for (const p of people) h[bandOf(p.traits[k])]!++
    return h
  }
  it('risk and honesty cover all five bands with no band hogging the mass', () => {
    for (const k of ['risk', 'honesty'] as const) {
      const h = hist(k)
      for (const n of h) { expect(n / people.length).toBeGreaterThan(0.01); expect(n / people.length).toBeLessThan(0.65) }
    }
  })
  it('means are near the middle and every archetype appears, none hogging the table', () => {
    for (const k of TRAIT_KEYS) {
      const m = people.reduce((s, p) => s + p.traits[k], 0) / people.length
      expect(m, k).toBeGreaterThan(0.2)
      expect(m, k).toBeLessThan(0.8)
    }
    const by = new Map<string, number>()
    for (const p of people) by.set(p.archetypeId, (by.get(p.archetypeId) ?? 0) + 1)
    expect(by.size).toBe(ARCHETYPES.length)
    // each table seats 4 of the 29 types; the guaranteed groups are drawn from small pools, so those appear more often, but no type is in half the games
    for (const n of by.values()) { expect(n / SEEDS.length).toBeGreaterThan(0.02); expect(n / SEEDS.length).toBeLessThan(0.5) }
  })
  it('most personas have a secret goal and tells vary', () => {
    const withGoal = people.filter((p) => p.secretGoal).length / people.length
    expect(withGoal).toBeGreaterThan(0.7)
    expect(withGoal).toBeLessThan(0.9)
    expect(new Set(people.map((p) => p.style)).size).toBeGreaterThanOrEqual(10)
  })
})

describe('personaPrompt', () => {
  it('stays within the length budget (about 800-1150 tokens) for every archetype and difficulty', () => {
    for (const seed of [1, 2, 3, 99]) for (const id of ARCHETYPE_IDS) for (const difficulty of ['novice', 'standard', 'sharp'] as const) {
      const prompt = personaPrompt(makePersona(seed, 0, { archetype: id, difficulty }))
      const w = words(prompt), c = prompt.length
      expect(w, `${id} words`).toBeGreaterThan(600)
      expect(w, `${id} words`).toBeLessThan(1000)
      expect(c, `${id} chars`).toBeGreaterThan(3600)
      expect(c, `${id} chars`).toBeLessThan(5300)
    }
  })
  it('contains the persona, rules, tell and fourth-wall guard and no unfilled placeholders', () => {
    for (const seed of [11, 12, 13]) for (let seat = 0; seat < 6; seat++) {
      const p = makePersona(seed, seat)
      const s = personaPrompt(p)
      expect(s).toContain(p.archetype)
      expect(s).toContain(p.displayName!)
      expect(s).toContain(p.style)
      expect(s).toMatch(/non-binding/)
      expect(s).toMatch(/fourth wall/)
      expect(s).toMatch(/most victory points/)
      expect(s).not.toMatch(/\{\w+\}|undefined|NaN/)
      if (p.secretGoal) expect(s).toContain(p.secretGoal)
      else expect(s).not.toMatch(/Private ambition/)
    }
  })
  it('turns trait numbers into concrete, differing instructions', () => {
    const liar = makePersona(1, 0, { archetype: 'charming_liar' }), saint = makePersona(1, 0, { archetype: 'honest_broker' })
    const a = personaPrompt(liar), b = personaPrompt(saint)
    expect(a).not.toBe(b)
    expect(a).toContain(`about ${lieThresholdVP(liar.traits.honesty)} VP`)
    expect(b).toContain(`${lieThresholdVP(saint.traits.honesty)} VP`)
    expect(lieThresholdVP(0.1)).toBeLessThan(lieThresholdVP(0.5))
    expect(lieThresholdVP(0.5)).toBeLessThan(lieThresholdVP(0.95))
    expect(makePersona(1, 0, { archetype: 'gaslighter' }) && personaPrompt(makePersona(1, 0, { archetype: 'gaslighter' }))).toMatch(/misremember/)
    expect(personaPrompt(makePersona(1, 0, { archetype: 'blackmailer' }))).toMatch(/blackmail card/i)
    expect(personaPrompt(makePersona(1, 0, { archetype: 'loyal_company_man' }))).toMatch(/Keep it alive|Back the Company/)
    expect(personaPrompt(makePersona(1, 0, { archetype: 'reckless_gambler' }))).toMatch(/long odds/)
    expect(personaPrompt(makePersona(1, 0, { archetype: 'paranoid_recluse' }))).toMatch(/who benefits/)
  })
  it('differs by difficulty and chat budget follows sociability', () => {
    const n = personaPrompt(makePersona(3, 1, { difficulty: 'novice' })), s = personaPrompt(makePersona(3, 1, { difficulty: 'sharp' }))
    expect(n).toMatch(/Skill: casual/)
    expect(s).toMatch(/Skill: expert/)
    expect(chatBudget(makePersona(3, 0, { archetype: 'paranoid_recluse' }).traits)).toBeLessThan(chatBudget(makePersona(3, 0, { archetype: 'charming_liar' }).traits))
  })
})

describe('debrief helpers', () => {
  it('reveal and profile mention archetype and secret goal and are plain text', () => {
    for (let seed = 0; seed < 50; seed++) {
      const p = makePersona(seed, seed % 6)
      const rev = personaReveal(p)
      expect(rev[0]).toContain(p.archetype)
      expect(rev.length).toBeGreaterThanOrEqual(3)
      const prof = opponentProfile(p)
      expect(prof).toContain(p.archetype)
      expect(prof).not.toMatch(/undefined|NaN|\{/)
      if (p.secretGoal) { expect(prof).toContain('Secretly'); expect(rev.join('\n')).toContain(p.secretGoal) }
      expect(prof.length).toBeLessThan(520)
    }
  })
})
