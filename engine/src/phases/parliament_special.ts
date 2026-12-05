// The special Deregulation session of Parliament (rules p36): 1758 and Long 1710 scenarios only, at the start of a turn before the London Season.
// Steps: start → [call] → vote_init → vote → resolve.   Pending kind: parl_special_call (plus the shared voting kinds).
import { DEBT, SCENARIOS, STANDING } from '../data/index.js'
import { Game, assert } from '../game.js'
import type { PendingHandler, PhaseModule } from '../protocol.js'
import { finishPhase } from './flow.js'
import { applyDeregulation } from './laws.js'
import { act, inEffect } from './parliament_util.js'
import { voteAdvance, voteCleanup, voteInit } from './parliament_vote.js'

/** Standing/Debt lined or starred (rules p36). */
export function deregulationStatus(g: Game): { available: boolean; mustCall: boolean; lined: number } {
  const s = g.s
  if (!SCENARIOS[s.config.scenario].deregulationVote || s.company.deregulated || s.companyFailed) return { available: false, mustCall: false, lined: 0 }
  const standingLined = STANDING.lined.includes(s.company.standing)
  const debtLined = DEBT.lined.includes(s.company.debt)
  const lined = (standingLined ? 1 : 0) + (debtLined ? 1 : 0)
  const mustCall = s.company.standing === STANDING.star || s.company.debt === DEBT.star
  return { available: lined > 0, mustCall, lined }
}

function startVote(g: Game): void {
  const s = g.s
  const st = deregulationStatus(g)
  const support = (st.lined >= 2 ? 6 : 2) + (inEffect(s, 'law_writer_privileges') ? 5 : 0)
  s.parliament.current = { lawId: 'law_deregulation', policyIndex: -1, support, votes: {} }
  g.log(`Special session of Parliament: the vote to Deregulate (initial support ${support})`)
  voteInit(g, true, null)
  g.step('vote')
}

export const specialSession: PhaseModule = {
  phase: 'special_session',
  advance(g) {
    const s = g.s
    const pm = s.parliament.pm
    switch (s.step) {
      case 'start': {
        const st = deregulationStatus(g)
        if (!st.available) return finishPhase(g)
        if (st.mustCall) {
          g.log('Standing or Debt is on a star space: the Prime Minister must call a special session')
          return startVote(g)
        }
        g.pend('parl_special_call', pm, `Player ${pm} (Prime Minister): call a special session of Parliament to vote on Deregulation?`, { lined: st.lined })
        return
      }
      case 'call':
        return startVote(g)
      case 'vote':
        if (voteAdvance(g)) g.step('resolve')
        return
      case 'resolve': {
        const cur = s.parliament.current!
        const pm0 = s.parliament.pm
        if (cur.support >= 0) {
          g.log(`The vote to Deregulate PASSES (support ${cur.support})`)
          applyDeregulation(g)
          s.players[pm0]!.lawTokens++
          g.log(`Player ${pm0} takes a passed law token`)
        } else {
          g.log(`The vote to Deregulate FAILS (support ${cur.support}); the Prime Minister remains in power`)
          if (s.company.shareValue < 3) {
            s.company.shareValue++
            g.log(`Company shares are now worth ±${s.company.shareValue} VP`)
          }
        }
        voteCleanup(g)
        s.parliament.current = null
        s.parliament.oppositionLeader = null
        return finishPhase(g)
      }
      default:
        throw new Error('special_session: bad step ' + s.step)
    }
  },
  handlers: {},
}

export const specialHandlers: Record<string, PendingHandler> = {
  parl_special_call: {
    options: (_g, pd) => [act('parl_special_call', pd.player!, { call: true }), act('parl_special_call', pd.player!, { call: false })],
    apply(g, _pd, a) {
      assert(a.type === 'parl_special_call', 'expected parl_special_call')
      if (a.call) g.step('call')
      else {
        g.log('The Prime Minister declines to call a special session')
        finishPhase(g)
      }
    },
  },
}
