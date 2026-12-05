// Military Affairs: army transfers, assign officers-in-training, appoint Commanders (rules p19).
//
// Stages (state in ctx.sub): transfer (0-2 times) -> assign (one decision per officer-in-training) -> commanders (per Army).
// Decisions (all to the Military Affairs officeholder):
//   ops_military_transfer  {type:'transfer', from, to, kind:'officer'|'regiment', owner?} | {type:'skip'}
//   ops_military_assign    {type:'assign', army}              (for the first officer-in-training; `owner` is in pending data)
//   ops_military_commander {type:'appoint', army, who}        (who = chosen player; only when several players tie for the most pieces)
// Moved pieces and newly assigned officers are placed in the top half (exhausted=false). Alliances cannot be transferred.
// Counting: a player's "total pieces" in an Army = their officers in the box + 1 if they are its Commander. Regiments
// and alliances belong to nobody. Nepotism does not apply.
import { assert } from '../game.js'
import type { Game } from '../game.js'
import type { OpUnit } from '../protocol.js'
import type { Action, GameState, PlayerId, Presidency } from '../types.js'
import { PRESIDENCIES } from '../types.js'
import { sub } from './ops_helpers.js'
import { effect, playerName, presName } from './ops_beats.js'

interface Sub {
  stage: 'transfer' | 'assign' | 'commander'
  transfers: number
  armyIdx: number
}

const holder = (g: Game) => g.s.offices.military_affairs.holder

export function totalPieces(s: GameState, a: Presidency, q: PlayerId): number {
  const army = s.armies[a]
  return army.pieces.filter((p) => p.kind === 'officer' && p.owner === q).length + (army.commander === q ? 1 : 0)
}
/** Players eligible to become Commander of `a` (empty when no change is due). */
export function commanderCandidates(s: GameState, a: Presidency): PlayerId[] {
  const army = s.armies[a]
  const counts = s.players.map((pl) => ({ id: pl.id, n: totalPieces(s, a, pl.id), box: army.pieces.filter((p) => p.kind === 'officer' && p.owner === pl.id).length }))
  const eligible = counts.filter((c) => c.box > 0)
  if (eligible.length === 0) return []
  const best = Math.max(...eligible.map((c) => c.n))
  if (army.commander !== null) {
    const cur = totalPieces(s, a, army.commander)
    if (best <= cur) return []
  }
  return eligible.filter((c) => c.n === best).map((c) => c.id)
}

function transferOptions(g: Game, who: PlayerId): Action[] {
  const s = g.s
  const out: Action[] = []
  for (const from of PRESIDENCIES) {
    const seen = new Set<string>()
    for (const pc of s.armies[from].pieces) {
      if (pc.kind === 'alliance') continue
      const key = pc.kind === 'officer' ? `officer:${pc.owner}` : 'regiment'
      if (seen.has(key)) continue
      seen.add(key)
      for (const to of PRESIDENCIES) {
        if (to === from) continue
        out.push(pc.kind === 'officer' ? { type: 'transfer', player: who, from, to, kind: 'officer', owner: pc.owner } : { type: 'transfer', player: who, from, to, kind: 'regiment' })
      }
    }
  }
  return out
}

function appoint(g: Game, army: Presidency, q: PlayerId): void {
  const a = g.s.armies[army]
  const i = a.pieces.findIndex((p) => p.kind === 'officer' && p.owner === q)
  assert(i >= 0, `player ${q} has no officer in the Army of ${army}`)
  a.pieces.splice(i, 1)
  if (a.commander !== null) a.pieces.push({ kind: 'officer', owner: a.commander, exhausted: false })
  g.log(`Player ${q} becomes Commander of the Army of ${army}${a.commander !== null ? ` (replacing player ${a.commander})` : ''}`)
  const old = a.commander
  a.commander = q
  effect(
    g,
    'commander_appointed',
    `${playerName(g.s, q)} becomes Commander of the Army of ${presName(army)}${old !== null ? `, replacing ${playerName(g.s, old)}, who returns to the ranks as an officer` : ''}`,
    { player: q, presidency: army, replaced: old },
    q,
  )
}

const unit: OpUnit = {
  id: 'military',
  advance(g) {
    const s = g.s
    const who = holder(g)
    if (who === null) return true
    const c = sub<Sub>(g)
    if (!c.stage) {
      c.stage = 'transfer'
      c.transfers = 0
      c.armyIdx = 0
    }
    if (c.stage === 'transfer') {
      if (c.transfers < 2 && transferOptions(g, who).length > 0) {
        g.pend('ops_military_transfer', who, `Military Affairs: transfer an officer or regiment between Armies (${c.transfers}/2 used), or stop`, { used: c.transfers })
        return false
      }
      c.stage = 'assign'
    }
    if (c.stage === 'assign') {
      if (s.officersInTraining.length > 0) {
        const owner = s.officersInTraining[0]!
        g.pend('ops_military_assign', who, `Military Affairs: assign player ${owner}'s officer-in-training to an Army`, { owner })
        return false
      }
      c.stage = 'commander'
    }
    while (c.armyIdx < PRESIDENCIES.length) {
      const army = PRESIDENCIES[c.armyIdx]!
      const cands = commanderCandidates(s, army)
      if (cands.length === 0) {
        c.armyIdx++
        continue
      }
      if (cands.length === 1) {
        appoint(g, army, cands[0]!)
        c.armyIdx++
        continue
      }
      g.pend('ops_military_commander', who, `Military Affairs: choose the Commander of the Army of ${army}`, { army, candidates: cands })
      return false
    }
    return true
  },
  handlers: {
    ops_military_transfer: {
      options(g, p) {
        return [...transferOptions(g, p.player!), { type: 'skip', player: p.player! }]
      },
      apply(g, p_, a) {
        const c = sub<Sub>(g)
        if (a.type === 'skip') {
          c.transfers = 2
          return
        }
        assert(a.type === 'transfer', 'expected transfer or skip')
        assert(PRESIDENCIES.includes(a.from) && PRESIDENCIES.includes(a.to) && a.from !== a.to, 'bad armies')
        const from = g.s.armies[a.from as Presidency]
        const i = from.pieces.findIndex((p) => (a.kind === 'regiment' ? p.kind === 'regiment' : p.kind === 'officer' && p.owner === a.owner))
        assert(i >= 0, 'no such piece in that Army')
        const [pc] = from.pieces.splice(i, 1)
        pc!.exhausted = false
        g.s.armies[a.to as Presidency].pieces.push(pc!)
        c.transfers++
        g.log(`Military Affairs moves ${a.kind === 'regiment' ? 'a regiment' : `player ${a.owner}'s officer`} from ${a.from} to ${a.to}`)
        effect(
          g,
          'army_transfer',
          `Military Affairs moves ${a.kind === 'regiment' ? 'a regiment' : `${playerName(g.s, a.owner)}'s officer`} from the Army of ${presName(a.from)} to the Army of ${presName(a.to)}`,
          { player: a.kind === 'officer' ? a.owner : null, kind: a.kind, from: a.from, to: a.to },
          p_.player ?? null,
        )
      },
    },
    ops_military_assign: {
      options(g, p) {
        return PRESIDENCIES.map((army) => ({ type: 'assign', player: p.player!, army }))
      },
      apply(g, _p, a) {
        assert(PRESIDENCIES.includes(a.army), 'bad army')
        const owner = g.s.officersInTraining.shift()
        assert(owner !== undefined, 'no officer in training')
        g.s.armies[a.army as Presidency].pieces.push({ kind: 'officer', owner, exhausted: false })
        g.log(`Player ${owner}'s officer joins the Army of ${a.army}`)
        effect(g, 'officer_assigned', `${playerName(g.s, owner)}'s officer in training joins the Army of ${presName(a.army)}`, { player: owner, presidency: a.army }, owner)
      },
    },
    ops_military_commander: {
      options(g, p) {
        const army = (p.data as { army: Presidency }).army
        return commanderCandidates(g.s, army).map((q) => ({ type: 'appoint', player: p.player!, army, who: q }))
      },
      apply(g, p, a) {
        const army = (p.data as { army: Presidency }).army
        assert(a.type === 'appoint' && a.army === army, 'appoint a commander for ' + army)
        assert(commanderCandidates(g.s, army).includes(a.who), 'that player is not eligible')
        appoint(g, army, a.who)
        sub<Sub>(g).armyIdx++
      },
    },
  },
}
export default unit
