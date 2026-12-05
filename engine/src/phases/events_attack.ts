// Attacks against the Company (rules p33): strength, the Commander's defense decision, success/failure consequences.
import { ALLIANCE_BY_ID, type Shape } from '../data/index.js'
import type { Game } from '../game.js'
import { assert, illegal } from '../game.js'
import type { PendingHandler } from '../protocol.js'
import type { Action, ArmyPiece, GameState, Presidency, RegionId } from '../types.js'
import { PRESIDENCIES, REGIONS } from '../types.js'
import { cap, playerName } from '../beats.js'
import { actorFor, changeTower, ebeat, rname } from './events_core.js'
import { loseRegion } from './contracts.js'

export type AttackKind = 'invasion' | 'rebellion' | 'foreign' | 'unrest'
export interface Attack {
  /** Company-controlled region under attack. */
  region: RegionId
  /** strength before adding the region's unrest (tile modifier + attacker's empire, or the Foreign Invasion roll; 0 for unrest attacks). */
  base: number
  kind: AttackKind
  /** attacking (tail) region of an Invasion Crisis. */
  by?: RegionId
  /** Foreign Invasion: tower levels of the restored dome if the region falls. */
  tower?: number
  primary: boolean
  /** Leader Rebellion: if the region falls, perform an Elephant's March with this shape. */
  redirect?: Shape
}
export interface EvCtx {
  remaining: number
  /** how many tiles this Events phase draws (cinema counter only). */
  total?: number
  cascaded: RegionId[]
  tile: { id: string; loc: RegionId | null } | null
  /** primary attacks still to be resolved (each one followed by the secondary attacks it triggers). */
  units: Attack[]
  cur: null | { primary: Attack | null; sec: Attack[] | null; pr: RegionId }
  post: { march: boolean; to?: RegionId; shape: Shape | null }
}
export const evctx = (g: Game): EvCtx => g.s.ctx as unknown as EvCtx
/** Events ctx while the phase runs; a scratch object for callers outside the Events phase. */
function postOf(g: Game): EvCtx['post'] {
  const c = g.s.phase === 'events' ? (g.s.ctx as unknown as Partial<EvCtx>) : null
  return c && c.post ? c.post : { march: false, shape: null }
}

export function unrestValue(s: GameState): number {
  return s.company.passedLaws.includes('law_sepoy_recruitment') ? 2 : 1
}
export function attackStrength(s: GameState, a: Attack): number {
  return Math.max(0, a.base + s.regions[a.region].unrest * unrestValue(s))
}

// ───────────────────────────── choosing the pieces to exhaust ─────────────────────────────
interface Ready {
  idx: number
  cls: string
  v: number
}
export function pieceStrength(p: ArmyPiece): number {
  return p.kind === 'alliance' ? ALLIANCE_BY_ID[p.id]!.strength : 1
}
function readyPieces(s: GameState, pres: Presidency): Ready[] {
  const out: Ready[] = []
  s.armies[pres].pieces.forEach((p, idx) => {
    if (p.exhausted) return
    const cls = p.kind === 'officer' ? `officer:${p.owner}` : p.kind === 'regiment' ? 'regiment' : `alliance:${p.id}`
    out.push({ idx, cls, v: pieceStrength(p) })
  })
  return out
}
const SELECTION_CAP = 120
/** Every legal set of pieces (as index lists) the Commander may exhaust: minimal sets with strength >= need,
 *  or all ready pieces when the Army cannot reach `need` ("as many as possible"). */
export function selectionsFor(s: GameState, pres: Presidency, need: number): number[][] {
  const ready = readyPieces(s, pres)
  const total = ready.reduce((n, r) => n + r.v, 0)
  if (need <= 0) return [[]]
  if (total < need) return [ready.map((r) => r.idx)]
  const classes: Ready[][] = []
  for (const r of ready) {
    const c = classes.find((x) => x[0]!.cls === r.cls)
    if (c) c.push(r)
    else classes.push([r])
  }
  const out: number[][] = []
  const rec = (ci: number, chosen: number[], sum: number, minV: number): void => {
    if (out.length >= SELECTION_CAP) return
    if (sum - minV >= need) return // a chosen piece is already redundant: never minimal again
    if (ci === classes.length) {
      if (sum >= need) out.push([...chosen])
      return
    }
    const cls = classes[ci]!
    rec(ci + 1, chosen, sum, minV)
    let s2 = sum
    let m2 = minV
    const ch = [...chosen]
    for (const piece of cls) {
      s2 += piece.v
      m2 = Math.min(m2, piece.v)
      ch.push(piece.idx)
      if (s2 - m2 >= need) break
      rec(ci + 1, ch, s2, m2)
    }
  }
  rec(0, [], 0, Infinity)
  return out.length ? out : [ready.map((r) => r.idx)]
}
/** Greedy automatic choice (regiments, then alliances, then officers) for callers that do not pend a decision. */
export function autoSelection(s: GameState, pres: Presidency, need: number): number[] {
  const ready = readyPieces(s, pres)
  if (need <= 0) return []
  const rank = (r: Ready) => (r.cls === 'regiment' ? 0 : r.cls.startsWith('alliance') ? 1 : 2)
  const order = [...ready].sort((a, b) => rank(a) - rank(b) || a.v - b.v || a.idx - b.idx)
  const chosen: Ready[] = []
  let sum = 0
  for (const r of order) {
    if (sum >= need) break
    chosen.push(r)
    sum += r.v
  }
  for (const r of [...chosen].reverse()) if (sum - r.v >= need) {
    chosen.splice(chosen.indexOf(r), 1)
    sum -= r.v
  }
  return chosen.map((r) => r.idx)
}
function validateSelection(s: GameState, pres: Presidency, need: number, pieces: unknown): number[] {
  assert(Array.isArray(pieces) && pieces.every((x) => Number.isInteger(x)), 'pieces must be a list of Army piece indices')
  const idx = pieces as number[]
  assert(new Set(idx).size === idx.length, 'duplicate piece')
  const ready = readyPieces(s, pres)
  const byIdx = new Map(ready.map((r) => [r.idx, r]))
  let sum = 0
  for (const i of idx) {
    const r = byIdx.get(i)
    if (!r) illegal(`piece ${i} is not a ready piece of the Army of ${pres}`)
    sum += r.v
  }
  const total = ready.reduce((n, r) => n + r.v, 0)
  if (total < need) assert(idx.length === ready.length, 'the Army cannot meet the attack: exhaust every ready piece')
  else {
    assert(sum >= need, `exhausted strength ${sum} is below the attack strength ${need}`)
    for (const i of idx) assert(sum - byIdx.get(i)!.v < need, 'exhaust no more pieces than needed')
  }
  return idx
}

// ───────────────────────────── executing one defense ─────────────────────────────
/** Exhaust the chosen pieces and resolve the attack. Returns true when the region held. */
export function executeDefense(g: Game, att: Attack, pieces: number[]): boolean {
  const s = g.s
  const reg = s.regions[att.region]
  const pres: Presidency = reg.presidency ?? 'bengal'
  const army = s.armies[pres]
  const need = attackStrength(s, att)
  let got = 0
  const used: { kind: string; owner?: number; strength: number }[] = []
  for (const i of pieces) {
    const p = army.pieces[i]!
    p.exhausted = true
    got += pieceStrength(p)
    if (g.beatsOn) used.push({ kind: p.kind, ...(p.kind === 'officer' ? { owner: p.owner } : {}), strength: pieceStrength(p) })
  }
  const label = att.kind === 'unrest' ? 'Rebellion' : att.kind === 'foreign' ? 'Foreign Invasion' : att.kind === 'invasion' ? 'Invasion' : 'Rebellion'
  if (got >= need) {
    g.log(`${label} against ${rname(att.region)} (strength ${need}) repelled: Army of ${pres} exhausts ${got}`)
    if (army.commander !== null) s.players[army.commander]!.trophies += 1 // before the beat: its text says the Commander earns the trophy
    if (g.beatsOn) {
      const cmd = army.commander
      ebeat(
        g,
        'defense',
        { region: att.region, kind: att.kind, presidency: pres, strength: need, exhausted: got, pieces: used, repelled: true, commander: cmd },
        need > 0
          ? `The Army of ${cap(pres)} exhausts ${got} strength and repels the ${label.toLowerCase()} in ${rname(att.region)} (strength ${need}).${cmd !== null ? ` ${playerName(s, cmd)}, the Commander, earns a trophy.` : ''}`
          : `The ${label.toLowerCase()} in ${rname(att.region)} has no strength: nothing to defend.`,
        cmd,
      )
    }
    const unrestBefore = reg.unrest
    reg.unrest = 0
    if (g.beatsOn && unrestBefore > 0) ebeat(g, 'unrest', { region: att.region, delta: -unrestBefore, before: unrestBefore, after: 0, cause: 'repelled' }, `Unrest in ${rname(att.region)} is cleared.`)
    if (att.primary && att.kind === 'invasion' && att.by) {
      changeTower(g, att.by, -1, 'invasion_repelled')
      g.log(`${rname(att.by)} loses a tower level`)
    }
    return true
  }
  g.log(`${label} against ${rname(att.region)} (strength ${need}) succeeds: Army of ${pres} could only exhaust ${got}`)
  ebeat(
    g,
    'defense',
    { region: att.region, kind: att.kind, presidency: pres, strength: need, exhausted: got, pieces: used, repelled: false, commander: army.commander },
    `The Army of ${cap(pres)} can only muster ${got} against a strength of ${need}: the ${label.toLowerCase()} in ${rname(att.region)} succeeds.`,
    army.commander,
  )
  loseRegion(g, att.region, { invasionCrisis: att.kind === 'invasion', by: att.by, tower: att.tower })
  const post = postOf(g)
  if (att.kind === 'invasion' && att.by) post.to = att.by // Imperial Ambitions
  if (att.redirect) {
    post.march = true
    post.shape = att.redirect
  }
  return false
}

// ───────────────────────────── driving the attack queue ─────────────────────────────
function removeAttack(c: EvCtx, region: RegionId): void {
  if (!c.cur) return
  if (c.cur.primary && c.cur.primary.region === region) c.cur.primary = null
  else if (c.cur.sec) c.cur.sec = c.cur.sec.filter((a) => a.region !== region)
}
/** Resolve as much of `group` (attacks on regions of one Presidency) as needs no decision; pend the rest. Returns true when all done. */
function resolveGroup(g: Game, pres: Presidency, group: Attack[], remove: (a: Attack) => void): boolean {
  const s = g.s
  let rest = [...group]
  for (const a of rest) {
    if (attackStrength(s, a) <= 0) {
      executeDefense(g, a, [])
      remove(a)
    }
  }
  rest = rest.filter((a) => attackStrength(s, a) > 0)
  if (rest.length === 0) return true
  const ready = readyPieces(s, pres)
  if (ready.length === 0) {
    for (const a of rest) {
      executeDefense(g, a, [])
      remove(a)
    }
    return true
  }
  if (rest.length === 1) {
    const a = rest[0]!
    const sels = selectionsFor(s, pres, attackStrength(s, a))
    if (sels.length === 1) {
      executeDefense(g, a, sels[0]!)
      remove(a)
      return true
    }
  }
  const actor = actorFor(s, pres)
  g.pend('events_defend', actor, `Defend the Army of ${pres}: choose which Army pieces to exhaust`, {
    presidency: pres,
    attacks: rest.map((a) => ({ ...a, strength: attackStrength(s, a) })),
  })
  return false
}
/** Advance the queue of attacks on the Company. Returns true when nothing remains; false when a decision is pending. */
export function advanceAttacks(g: Game): boolean {
  const s = g.s
  const c = evctx(g)
  for (let guard = 0; guard < 200; guard++) {
    if (!c.cur) {
      const next = c.units.shift()
      if (!next) return true
      c.cur = { primary: next, sec: null, pr: next.region }
    }
    const cur = c.cur
    if (cur.primary) {
      const a = cur.primary
      const pres = s.regions[a.region].presidency ?? 'bengal'
      if (!resolveGroup(g, pres, [a], () => (cur.primary = null))) return false
      continue
    }
    if (cur.sec === null) {
      cur.sec = REGIONS.filter((r) => r !== cur.pr && s.regions[r].controlled && s.regions[r].unrest > 0).map((r) => ({
        region: r,
        base: 0,
        kind: 'unrest' as const,
        primary: false,
      }))
      if (cur.sec.length) {
        g.log(`Further Rebellions: ${cur.sec.map((a) => rname(a.region)).join(', ')}`)
        if (g.beatsOn) {
          const regs = cur.sec.map((a) => a.region)
          ebeat(g, 'rebellion', { kind: 'unrest', region: regs[0]!, regions: regs }, `Unrest boils over in ${regs.map(rname).join(', ')}: further Rebellions break out in the Company's regions.`)
        }
      }
    }
    if (cur.sec.length === 0) {
      c.cur = null
      continue
    }
    let progressed = false
    for (const pres of PRESIDENCIES) {
      const group = cur.sec.filter((a) => (s.regions[a.region].presidency ?? 'bengal') === pres)
      if (group.length === 0) continue
      if (!resolveGroup(g, pres, group, (a) => removeAttack(c, a.region))) return false
      progressed = true
    }
    if (!progressed) cur.sec = []
  }
  throw new Error('events: attack queue did not settle')
}

export const attackHandlers: Record<string, PendingHandler> = {
  events_defend: {
    options(g, p) {
      const s = g.s
      const pres = p.data.presidency as Presidency
      const attacks = p.data.attacks as (Attack & { strength: number })[]
      const out: Action[] = []
      for (const a of attacks) {
        for (const sel of selectionsFor(s, pres, attackStrength(s, a))) out.push({ type: 'events_defend', player: p.player!, region: a.region, pieces: sel })
      }
      return out
    },
    apply(g, p, a) {
      assert(a.type === 'events_defend', 'expected events_defend')
      const pres = p.data.presidency as Presidency
      const attacks = p.data.attacks as Attack[]
      const att = attacks.find((x) => x.region === a.region)
      if (!att) illegal(`no pending attack on ${String(a.region)}`)
      const need = attackStrength(g.s, att)
      const sel = validateSelection(g.s, pres, need, a.pieces)
      executeDefense(g, att, sel)
      removeAttack(evctx(g), att.region)
    },
  },
}

// ───────────────────────────── helpers for other modules (automatic defense) ─────────────────────────────
/** Resolve an attack on a Company region at once with a greedy defense (no decision). Used outside the Events phase
 *  (e.g. the failure of War Against France). Returns true when the region held. */
export function resolveAttackOnCompanyAuto(g: Game, att: Attack): boolean {
  const s = g.s
  const pres = s.regions[att.region].presidency ?? 'bengal'
  const held = executeDefense(g, att, autoSelection(s, pres, attackStrength(s, att)))
  for (const p of PRESIDENCIES) {
    for (const r of REGIONS) {
      if (r === att.region || !s.regions[r].controlled || s.regions[r].unrest <= 0 || (s.regions[r].presidency ?? 'bengal') !== p) continue
      const sec: Attack = { region: r, base: 0, kind: 'unrest', primary: false }
      executeDefense(g, sec, autoSelection(s, p, attackStrength(s, sec)))
    }
  }
  return held
}
/** Queue an attack on the Company to be resolved (with decisions) by the running Events phase. */
export function resolveAttackOnCompany(g: Game, att: Attack): void {
  assert(g.s.phase === 'events', 'resolveAttackOnCompany needs the Events phase; use resolveAttackOnCompanyAuto elsewhere')
  evctx(g).units.push(att)
}
