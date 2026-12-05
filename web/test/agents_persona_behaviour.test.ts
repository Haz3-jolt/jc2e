// Behavioural personas: tabletop player TYPES defined by decision policies, plain table talk, varied tables.
import { describe, expect, it } from 'vitest'
import {
  ARCHETYPES, ARCHETYPE_IDS, archetypeById, archetypeLineup, dialsOf, makePersona, makeTable, nameForSeat, opponentProfile,
  personaPrompt, personaReveal, situationRules, typeRules, bandOf, type ArchetypeGroup, type Persona,
} from '../src/agents/persona'
import { ARCHETYPE_TEXT, GRUDGE_ARCHETYPE, SITUATIONS, TELLS } from '../src/agents/persona_text'

const SEEDS = Array.from({ length: 1000 }, (_, i) => i * 7919 + 13)
const groupOf = (id: string): ArchetypeGroup => archetypeById(id)!.group
const forced = (id: string, seed: number, seats = 4): Persona => makePersona(seed, 0, { archetype: id, seats })

// costume prose that must never appear in anything an agent is told (the table-talk contract names none of these words)
const COSTUME = /\b(sir|madam|ma'am|milord|milady|my lord|good sir|forsooth|prithee|hark|verily|wherefore|thee|thou|thy|ye olde|dear sir|your servant|humble servant|esteemed|georgian|courtly|courtliness|ornate|flowery|pompous|doth|hath|methinks|egad|gentleman|gentlemen|gentle ?folk|damsel)\b/i
const TITLES = /^(sir|lady|lord|mr|mrs|miss|dr|captain|colonel)\b/i

describe('roster: recognisable tabletop player types', () => {
  const wanted: Record<string, string> = {
    optimiser: 'optimiser', 'min-maxer': 'optimiser', 'engine builder': 'engine_builder', turtle: 'cautious_accountant', warmonger: 'empire_builder',
    kingmaker: 'kingmaker', bluffer: 'bluffer', 'rules lawyer': 'rules_lawyer', 'leader hunter': 'leader_hunter', opportunist: 'opportunist',
    'social player': 'social_player', newbie: 'naive_idealist', 'chaos agent': 'chaos_agent', sandbagger: 'sandbagger', greedy: 'greedy',
    ruthless: 'ruthless', pushover: 'pushover', 'free rider': 'free_rider', hedger: 'hedger', 'company man': 'loyal_company_man',
    'pragmatic realist': 'pragmatic_realist', gambler: 'reckless_gambler', paranoid: 'paranoid_recluse', 'honest broker': 'honest_broker',
    'charming liar': 'charming_liar', gaslighter: 'gaslighter', blackmailer: 'blackmailer', backstabber: 'backstabber',
  }
  it('has every required type, reachable by plain name', () => {
    for (const [name, id] of Object.entries(wanted)) expect(archetypeById(name)?.id, name).toBe(id)
    expect(ARCHETYPES.length).toBeGreaterThanOrEqual(25)
  })
  it('every type has 3-6 if-then style decision rules, a blurb, a plain tell and plain goals', () => {
    for (const a of ARCHETYPES) {
      const t = ARCHETYPE_TEXT[a.id]!
      expect(t.rules.length, a.id).toBeGreaterThanOrEqual(3)
      expect(t.rules.length, a.id).toBeLessThanOrEqual(6)
      for (const r of t.rules) { expect(r.length, a.id).toBeGreaterThan(40); expect(r.length, a.id).toBeLessThan(260) }
      expect(typeRules(forced(a.id, 1))).toEqual(t.rules)
    }
  })
  it('tells are one plain clause', () => {
    for (const [k, v] of Object.entries(TELLS)) {
      expect(v.length, k).toBeLessThan(90)
      expect(v, k).not.toMatch(/;/)
      expect(v, k).not.toMatch(COSTUME)
    }
  })
  it('old ids and nicknames still resolve to the current types', () => {
    expect(archetypeById('social_climber')!.id).toBe('social_player')
    expect(archetypeById('penny_pincher')!.id).toBe('greedy')
    expect(archetypeById('blunt_bully')!.id).toBe('ruthless')
    expect(archetypeById('long_con_artist')!.id).toBe('sandbagger')
    expect(archetypeById('fair_weather_friend')!.id).toBe('opportunist')
    expect(makePersona(3, 1, { archetype: 'penny_pincher' }).archetypeId).toBe('greedy')
  })
})

describe('no costume prose', () => {
  it('nothing in the persona text tables reads as costume drama', () => {
    for (const [id, t] of Object.entries(ARCHETYPE_TEXT)) {
      for (const s of [t.blurb, t.profile, ...t.rules, ...t.goals]) expect(s, id).not.toMatch(COSTUME)
    }
    for (const sit of SITUATIONS) for (const b of sit.bands) expect(b, sit.key).not.toMatch(COSTUME)
    for (const [id, s] of Object.entries(GRUDGE_ARCHETYPE)) expect(s, id).not.toMatch(COSTUME)
  })
  it('generated prompts, reveals and profiles never contain costume words (1000 seeds x 4 seats)', () => {
    for (const seed of SEEDS) for (const p of makeTable(seed, 4, { difficulty: seed % 3 === 0 ? 'novice' : seed % 3 === 1 ? 'standard' : 'sharp' })) {
      expect(personaPrompt(p), `${seed}/${p.archetypeId}`).not.toMatch(COSTUME)
      expect(personaReveal(p).join('\n')).not.toMatch(COSTUME)
      expect(opponentProfile(p)).not.toMatch(COSTUME)
    }
  })
  it('names are one plain family name, never a title', () => {
    for (const seed of SEEDS.slice(0, 200)) for (let s = 0; s < 6; s++) {
      const n = nameForSeat(seed, s)
      expect(n).toMatch(/^[A-Z][a-z]{3,}$/)
      expect(n).not.toMatch(TITLES)
    }
  })
  it('the table-talk contract is in every prompt: short, plain, numbers, no stage directions', () => {
    for (const a of ARCHETYPES) {
      const s = personaPrompt(forced(a.id, 5))
      expect(s).toMatch(/competitive board-gamer at a real table/)
      expect(s).toMatch(/1-2 short plain sentences/)
      expect(s).toMatch(/plain modern English/)
      expect(s).toMatch(/stage directions/)
      expect(s).toMatch(/concrete asks and offers with numbers/)
      expect(s).toMatch(/not in vocabulary/)
      expect(s).toMatch(/Manner: /)
      expect(s).not.toMatch(/Voice:|in character/)
    }
  })
})

describe('what you do in these situations', () => {
  const MUST = ['Consent requests', 'Offers', 'Votes', 'treasury', 'Hiring', 'Blackmail', 'Company in trouble', 'Threatened', 'Asked for money', 'Rival', 'Endgame', 'Debt and gambles']
  it('every prompt has a concrete rule for each situation', () => {
    for (const a of ARCHETYPES) for (const seed of [1, 2, 3]) {
      const s = personaPrompt(forced(a.id, seed))
      expect(s).toContain('### What you do in these situations')
      const block = s.split('### What you do in these situations')[1]!.split('###')[0]!
      for (const m of MUST) expect(block, `${a.id}: ${m}`).toContain(m)
      expect(block.split('\n- ').length - 1).toBeGreaterThanOrEqual(12)
    }
  })
  it('the same persona gets the same rules (deterministic) and the rules follow the traits', () => {
    const p = makePersona(7, 2, { archetype: 'greedy' })
    expect(situationRules(p)).toEqual(situationRules(makePersona(7, 2, { archetype: 'greedy' })))
    const soft = { ...p, traits: { ...p.traits, greed: 0.05, aggression: 0.05, trustingness: 0.95, flexibilityOnEarlyDeals: 0.95 } }
    expect(situationRules(soft)[0]).not.toBe(situationRules(p)[0])
    expect(situationRules(soft)[0]).toMatch(/^Consent requests.*Say yes/)
  })

  const many = (id: string, n = 40) => Array.from({ length: n }, (_, i) => forced(id, 100 + i * 31))
  const line = (p: Persona, key: string) => situationRules(p).find((r) => r.startsWith(SITUATIONS.find((s) => s.key === key)!.label))!

  it('GREEDY charges for every consent, drains treasuries it controls and bleeds the Company', () => {
    for (const p of many('greedy')) {
      const d = dialsOf(p.traits)
      expect(d.hard, 'hard').toBeGreaterThanOrEqual(0.6)
      expect(d.drain, 'drain').toBeGreaterThanOrEqual(0.6)
      expect(line(p, 'consent')).toMatch(/Never free|Refuse unless/)
      expect(line(p, 'treasury')).toMatch(/Starve rivals|Drain it/)
      expect(line(p, 'company')).toMatch(/^Company in trouble: (Treat it as a wreck|Hedge)/)
      expect(line(p, 'offers')).toMatch(/Accept only|Lowball/)
    }
  })
  it('RUTHLESS extorts, refuses unless paid, escalates when threatened and goes after the leader', () => {
    for (const p of many('ruthless')) {
      const d = dialsOf(p.traits)
      expect(d.hard).toBeGreaterThanOrEqual(0.75)
      expect(d.menace).toBeGreaterThanOrEqual(0.7)
      expect(line(p, 'consent')).toMatch(/Refuse unless/)
      expect(line(p, 'votes')).toMatch(/hurt the (VP )?leader/)
      expect(line(p, 'threat')).toMatch(/Escalate|counter-threat/)
      expect(line(p, 'blackmail')).toMatch(/Seek cards|Hoard cards/)
      expect(p.traits.honesty).toBeLessThan(0.35)
    }
  })
  it('PUSHOVER says yes, accepts lopsided deals, folds under pressure and forgives fast', () => {
    for (const p of many('pushover')) {
      const d = dialsOf(p.traits)
      expect(d.hard).toBeLessThan(0.2)
      expect(d.nerve).toBeLessThan(0.3)
      expect(line(p, 'consent')).toMatch(/Say yes/)
      expect(line(p, 'offers')).toMatch(/Accept (almost any|anything roughly)/)
      expect(line(p, 'threat')).toMatch(/Give in early|Concede/)
      expect(line(p, 'money')).toMatch(/Hand over|Lend or give/)
      expect(p.traits.grudge).toBeLessThan(0.25)
      expect(p.traits.trustingness).toBeGreaterThan(0.75)
    }
  })
  it('HEDGER keeps Company exposure low and keeps independent assets; COMPANY MAN props the Company; FREE RIDER lets others pay', () => {
    for (const p of many('hedger')) {
      expect(p.traits.companyLoyalty).toBeLessThan(0.6)
      expect(p.traits.risk).toBeLessThan(0.35)
      expect(line(p, 'company')).toMatch(/^Company in trouble: (Hedge|Be a realist|Treat)/)
    }
    expect(typeRules(forced('hedger', 1)).join(' ')).toMatch(/independent assets/)
    for (const p of many('loyal_company_man')) expect(line(p, 'company')).toMatch(/Back the Company|Keep it alive/)
    expect(typeRules(forced('free_rider', 1)).join(' ')).toMatch(/Never fund/)
  })
  it('OPTIMISER prices in VP per pound; TURTLE avoids risk; GAMBLER and CHAOS love it; SANDBAGGER waits for the last two turns', () => {
    expect(typeRules(forced('optimiser', 1)).join(' ')).toMatch(/VP per £/)
    for (const p of many('optimiser', 10)) expect(line(p, 'end')).toMatch(/Stay patient|Play for the last turn|Three turns/)
    for (const p of many('cautious_accountant', 10)) expect(line(p, 'risk')).toMatch(/^Debt and gambles: (Avoid borrowing|Prefer safe)/)
    for (const p of many('reckless_gambler', 10)) expect(line(p, 'risk')).toMatch(/Love long odds|Accept favourable/)
    for (const p of many('chaos_agent', 10)) expect(line(p, 'risk')).toMatch(/Love long odds/)
    for (const p of many('sandbagger', 10)) expect(line(p, 'end')).toMatch(/Play for the last turn|Stay patient/)
    expect(typeRules(forced('sandbagger', 1)).join(' ')).toMatch(/last two turns/)
  })
  it('types differ in what they DO: pairwise, at least 3 situation rules differ among the core exploit/soft/skill types', () => {
    const ids = ['greedy', 'ruthless', 'pushover', 'naive_idealist', 'social_player', 'optimiser', 'hedger', 'loyal_company_man', 'free_rider', 'reckless_gambler', 'leader_hunter']
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
      const a = situationRules(forced(ids[i]!, 21)), b = situationRules(forced(ids[j]!, 21))
      const diff = a.filter((x, k) => x !== b[k]).length
      expect(diff, `${ids[i]} vs ${ids[j]}`).toBeGreaterThanOrEqual(3)
      expect(typeRules(forced(ids[i]!, 1)).join(), `${ids[i]} vs ${ids[j]}`).not.toBe(typeRules(forced(ids[j]!, 1)).join())
    }
  })
  it('traits still jitter the bands inside one type', () => {
    const bands = new Set(many('optimiser', 60).map((p) => bandOf(dialsOf(p.traits).hard)))
    expect(bands.size).toBeGreaterThanOrEqual(2)
  })
})

describe('table composition', () => {
  it('with 4+ seats every table has an exploitative type, a soft type and a competent optimiser type (1000 seeds each)', () => {
    for (const seats of [4, 5, 6]) for (const seed of SEEDS) {
      const l = archetypeLineup(seed, seats).slice(0, seats).map(groupOf)
      expect(l, `${seed}/${seats}`).toContain('exploit')
      expect(l).toContain('soft')
      expect(l).toContain('skill')
    }
  })
  it('with 3 seats there is an exploitative and a soft type', () => {
    for (const seed of SEEDS.slice(0, 300)) {
      const l = archetypeLineup(seed, 3).slice(0, 3).map(groupOf)
      expect(l).toContain('exploit')
      expect(l).toContain('soft')
    }
  })
  it('the actual personas are clearly exploitative / clearly soft: hard dial is high for the exploiter and low for the soft one', () => {
    for (const seed of SEEDS) {
      const t = makeTable(seed, 4)
      const ex = t.filter((p) => groupOf(p.archetypeId) === 'exploit')
      const so = t.filter((p) => groupOf(p.archetypeId) === 'soft')
      const sk = t.filter((p) => groupOf(p.archetypeId) === 'skill')
      expect(ex.length).toBeGreaterThanOrEqual(1)
      expect(so.length).toBeGreaterThanOrEqual(1)
      expect(sk.length).toBeGreaterThanOrEqual(1)
      expect(Math.max(...ex.map((p) => dialsOf(p.traits).hard + (1 - p.traits.honesty) * 0.5)), `${seed} exploiter`).toBeGreaterThan(0.5)
      expect(Math.min(...so.map((p) => dialsOf(p.traits).hard)), `${seed} soft`).toBeLessThan(0.4)
    }
  })
  it('it is not always the same ones, and the mix varies (more or fewer exploiters / soft players, some with neither doubled)', () => {
    const exSeen = new Set<string>(), soSeen = new Set<string>(), skSeen = new Set<string>(), combos = new Set<string>()
    let maxEx = 0, allExploit = 0
    for (const seed of SEEDS) {
      const t = makeTable(seed, 4).map((p) => p.archetypeId)
      const g = t.map(groupOf)
      for (const id of t) {
        if (groupOf(id) === 'exploit') exSeen.add(id)
        if (groupOf(id) === 'soft') soSeen.add(id)
        if (groupOf(id) === 'skill') skSeen.add(id)
      }
      const ne = g.filter((x) => x === 'exploit').length, ns = g.filter((x) => x === 'soft').length
      combos.add(`${ne}/${ns}`)
      maxEx = Math.max(maxEx, ne)
      if (ne >= 3) allExploit++
    }
    expect(exSeen.size).toBe(6)
    expect(soSeen.size).toBe(3)
    expect(skSeen.size).toBe(4)
    expect(combos.size).toBeGreaterThanOrEqual(3) // 4 seats: E,S,skill are fixed, so only the 4th seat varies
    expect(maxEx).toBeGreaterThanOrEqual(2) // a second exploiter does occur
    expect(allExploit / SEEDS.length).toBeLessThan(0.1) // but a table is almost never mostly predators
  })
  it('six-seat tables vary more widely', () => {
    const combos = new Set<string>()
    for (const seed of SEEDS) {
      const g = makeTable(seed, 6).map((p) => groupOf(p.archetypeId))
      combos.add(`${g.filter((x) => x === 'exploit').length}/${g.filter((x) => x === 'soft').length}/${g.filter((x) => x === 'skill').length}`)
    }
    expect(combos.size).toBeGreaterThanOrEqual(6)
  })
  it('all tabletop types turn up at tables of 4 and 6', () => {
    for (const seats of [4, 6]) {
      const seen = new Set<string>()
      for (const seed of SEEDS) for (const p of makeTable(seed, seats)) seen.add(p.archetypeId)
      expect(seen.size).toBe(ARCHETYPE_IDS.length)
    }
  })
  it('lineup is deterministic and a permutation', () => {
    expect(archetypeLineup(99, 5)).toEqual(archetypeLineup(99, 5))
    expect([...archetypeLineup(99, 5)].sort()).toEqual([...ARCHETYPE_IDS].sort())
    expect(archetypeLineup(99, 5).slice(0, 5).length).toBe(5)
  })
})
