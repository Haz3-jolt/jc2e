// VIII. Parliament Meets (rules p34-36) and the special Deregulation session (p36).
//
// Steps (s.step) of the 'parliament' phase, scratch data in s.ctx:
//   start → draw → chosen → [old_ideas] → impeach → policy → taxcoll → vote_init → vote → resolve
//   → pass: cons → fx → finalize        fail: f_discard → f_fx → f_pm → cons → finalize
// Pending kinds: parl_law (select/draw), parl_old_ideas, parl_impeach_pick, parl_policy, parl_taxcoll, parl_taxcoll_consent,
//   parl_vote, parl_coalition, parl_continue, parl_fail_policy, parl_tax_return, parl_window_return, parl_power_swap,
//   parl_war_ship, parl_war_army, parl_special_call, and (from Company Operation windows) parl_boc, parl_mo_*.
import { DIAL, LAWS } from '../data/index.js'
import { Game, assert } from '../game.js'
import type { PendingHandler, PhaseModule } from '../protocol.js'
import type { Action, OfficeId } from '../types.js'
import { crownClimateShiftOnLaw } from '../crown/late_hooks.js'
import { finishPhase } from './flow.js'
import { lawFailedAdvance, lawHandlers, lawPassedAdvance, placeLaw } from './laws.js'
import { contractHandlers } from './parliament_contracts.js'
import { consAdvance, consStart, policyHandlers } from './parliament_policy.js'
import { specialHandlers, specialSession } from './parliament_special.js'
import { act, DIAL_SIZE, inEffect, pctx, rotateTo } from './parliament_util.js'
import { voteAdvance, voteCleanup, voteHandlers, voteInit } from './parliament_vote.js'

export { specialSession }
export { discardPassedLaw, lawInEffect } from './laws.js'

const OLD_IDEAS = 'law_old_ideas_made_new'

// ───────────────────────────── drawing ─────────────────────────────
/** Draw the top law (reshuffling the discard when the deck is empty). Old Ideas with an empty discard pile is ignored: shuffled back, draw again. */
function drawOne(g: Game): string | null {
  const pl = g.s.parliament
  for (let guard = 0; guard < 80; guard++) {
    if (pl.lawDeck.length === 0) {
      if (pl.lawDiscard.length === 0) return null
      pl.lawDeck = g.shuffle([...pl.lawDiscard])
      pl.lawDiscard = []
      g.log('The law discard pile is shuffled into a new deck')
    }
    const id = pl.lawDeck.shift()!
    if (id === OLD_IDEAS && pl.lawDiscard.length === 0 && pl.lawDeck.length > 0) {
      g.log('Old Ideas Made New! is ignored (no discards): shuffled back into the deck')
      pl.lawDeck.push(id)
      g.shuffle(pl.lawDeck)
      continue
    }
    return id
  }
  return null
}
const canDraw = (g: Game): boolean => g.s.parliament.lawDeck.length + g.s.parliament.lawDiscard.length > 0

function choose(g: Game, id: string): void {
  const c = pctx(g)
  const drawn = c.drawn as string[]
  c.law = id
  c.rejected = drawn.filter((x) => x !== id)
  c.drawn = []
  g.log(`The Prime Minister brings ${LAWS[id]!.name} before Parliament`)
  g.step('chosen')
}

function setPolicy(g: Game, index: number, extraWindow = false): void {
  g.s.parliament.dial = index
  g.s.parliament.current!.policyIndex = index
  pctx(g).extraWindow = extraWindow
  g.log(`Policy dial: ${DIAL[index]!.consequence}${DIAL[index]!.windowTax ? ' & window tax' : ''} on ${DIAL[index]!.target.replace('_', ' ')}`)
}

function taxCollectorsOwner(g: Game): number | null {
  return g.s.enterprises['ent_tax_collectors']?.owner ?? null
}
/** Could the Tax Collectors add a window tax to dial space `index`? */
function windowAddable(g: Game, index: number): boolean {
  const d = DIAL[index]!
  return d.consequence === 'tax' && (!d.windowTax || inEffect(g.s, 'law_window_tax_repeal'))
}

// ───────────────────────────── phase ─────────────────────────────
function advance(g: Game): void {
  const s = g.s
  const c = pctx(g)
  const pm = s.parliament.pm
  switch (s.step) {
    case 'start': {
      s.parliament.current = null
      s.parliament.oppositionLeader = null
      g.step('draw', { drawn: [], rejected: [], oldIdeas: false })
      return
    }
    case 'draw': {
      const drawn = c.drawn as string[]
      if (drawn.length === 0) {
        const id = drawOne(g)
        if (id === null) {
          g.log('The law deck is exhausted: Parliament does not meet')
          return finishPhase(g)
        }
        drawn.push(id)
        g.log(`Law revealed: ${LAWS[id]!.name}${LAWS[id]!.dilemma ? ' (dilemma)' : ''}`)
      }
      const last = drawn[drawn.length - 1]!
      if (LAWS[last]!.dilemma) {
        g.log('A dilemma must be selected')
        return choose(g, last)
      }
      const more = drawn.length < 3 && canDraw(g)
      if (!more && drawn.length === 1) return choose(g, last)
      g.pend('parl_law', pm, `Player ${pm} (Prime Minister): select a law${more ? ' or draw another' : ''}`, { revealed: [...drawn], canDraw: more })
      return
    }
    case 'chosen':
      return g.step(c.law === OLD_IDEAS ? 'old_ideas' : 'impeach')
    case 'old_ideas': {
      const pool = [...new Set(s.parliament.lawDiscard)].sort()
      if (pool.length === 0) {
        // cannot happen (an empty discard pile makes the card ignored when drawn); stay safe anyway
        g.log('Old Ideas Made New!: no discards, nothing to revive')
        s.parliament.lawDiscard.push(OLD_IDEAS)
        c.oldIdeas = false
        return g.step('finalize')
      }
      g.pend('parl_old_ideas', pm, `Player ${pm}: Old Ideas Made New!: select a law from the discard pile`, { candidates: pool })
      return
    }
    case 'impeach': {
      if (c.law === 'law_public_demands_impeachment') {
        const offices = (Object.keys(s.offices) as OfficeId[]).filter((o) => s.offices[o].holder !== null)
        if (offices.length === 0) {
          c.impeach = null
        } else if (c.impeach === undefined) {
          g.pend('parl_impeach_pick', pm, `Player ${pm}: Public Demands Impeachment!: pick an officeholder`, { offices })
          return
        }
      }
      s.parliament.current = { lawId: c.law as string, policyIndex: -1, support: LAWS[c.law as string]!.support ?? 0, votes: {} }
      return g.step('policy')
    }
    case 'policy': {
      const lawId = c.law as string
      const cw = rotateTo(lawId, s.parliament.dial, 1)
      const ccw = rotateTo(lawId, s.parliament.dial, -1)
      if (cw === null || ccw === null) {
        g.log('This law carries no policy icon: no policy is selected')
        return g.step('taxcoll')
      }
      if (cw === ccw) {
        setPolicy(g, cw)
        return g.step('taxcoll')
      }
      g.pend('parl_policy', pm, `Player ${pm}: rotate the policy dial clockwise (space ${cw}) or counter-clockwise (space ${ccw})`, { cw, ccw })
      return
    }
    case 'taxcoll': {
      const idx = s.parliament.current!.policyIndex
      const owner = taxCollectorsOwner(g)
      if (idx < 0 || owner === null || !windowAddable(g, idx) || c.tcAsked) return g.step('vote_init')
      c.tcAsked = true
      g.pend('parl_taxcoll', owner, `Player ${owner}: use Tax Collectors to add a window tax to the proposed policy?`, { policyIndex: idx })
      return
    }
    case 'vote_init': {
      crownClimateShiftOnLaw(g) // Crown Handbook p15: Climate Shift after the law is chosen and before voting begins
      const idx = s.parliament.current!.policyIndex
      voteInit(g, false, idx >= 0 ? DIAL[idx]!.target : null)
      return g.step('vote')
    }
    case 'vote': {
      if (voteAdvance(g)) g.step('resolve')
      return
    }
    case 'resolve': {
      const cur = s.parliament.current!
      const law = LAWS[cur.lawId]!
      if (cur.support >= 0) {
        g.log(`Vote resolved: ${law.name} PASSES (support ${cur.support})`)
        placeLaw(g, cur.lawId)
        s.players[pm]!.lawTokens++
        g.log(`Player ${pm} takes a passed law token`)
        c.outcome = 'pass'
        return g.step('cons')
      }
      g.log(`Vote resolved: ${law.name} FAILS (support ${cur.support})`)
      c.outcome = 'fail'
      return g.step('f_discard')
    }
    case 'cons': {
      const idx = s.parliament.current!.policyIndex
      if (idx >= 0 && !c.cons) consStart(g, idx, !!c.extraWindow)
      if (idx >= 0 && !consAdvance(g)) return
      delete c.cons
      return g.step(c.outcome === 'pass' ? 'fx' : 'finalize')
    }
    case 'fx': {
      const done = lawPassedAdvance(g, s.parliament.current!.lawId)
      if (done || !s.pending) {
        delete c.fx
        g.step('finalize')
      }
      return
    }
    case 'f_discard':
      s.parliament.lawDiscard.push(s.parliament.current!.lawId)
      return g.step('f_fx')
    case 'f_fx':
      lawFailedAdvance(g, s.parliament.current!.lawId)
      return g.step('f_pm')
    case 'f_pm': {
      const ol = s.parliament.oppositionLeader
      if (ol === null) {
        g.log('Nobody voted against the law: the Prime Minister stays and no policy is enacted')
        return g.step('finalize')
      }
      s.parliament.pm = ol
      s.parliament.oppositionLeader = null
      g.log(`Player ${ol} (Opposition Leader) becomes Prime Minister`)
      if (s.parliament.current!.policyIndex < 0) return g.step('finalize')
      const from = s.parliament.current!.policyIndex
      g.pend('parl_fail_policy', ol, `Player ${ol} (new Prime Minister): move the policy to an adjacent space and enact it`, {
        cw: (from + 1) % DIAL_SIZE,
        ccw: (from + DIAL_SIZE - 1) % DIAL_SIZE,
        taxCollectors: taxCollectorsOwner(g) === ol,
      })
      return
    }
    case 'finalize': {
      voteCleanup(g)
      const pl = s.parliament
      const rejected = (c.rejected as string[]) ?? []
      if (c.oldIdeas) {
        pl.lawDeck = g.shuffle([...pl.lawDeck, ...pl.lawDiscard, ...rejected, OLD_IDEAS])
        pl.lawDiscard = []
        g.log('Old Ideas Made New!: all discards, this turn\'s drawn laws and this law are shuffled into the deck')
      } else pl.lawDiscard.push(...rejected)
      pl.current = null
      pl.oppositionLeader = null
      return finishPhase(g)
    }
    default:
      throw new Error('parliament: bad step ' + s.step)
  }
}

const handlers: Record<string, PendingHandler> = {
  parl_law: {
    options(g, pd) {
      const out: Action[] = (pd.data.revealed as string[]).map((law) => act('parl_select', pd.player!, { law }))
      if (pd.data.canDraw) out.push(act('parl_draw', pd.player!))
      return out
    },
    apply(g, pd, a) {
      const drawn = pctx(g).drawn as string[]
      if (a.type === 'parl_draw') {
        assert(drawn.length < 3 && canDraw(g), 'you cannot draw another law')
        const id = drawOne(g)
        assert(id !== null, 'no law to draw')
        drawn.push(id)
        g.log(`Law revealed: ${LAWS[id]!.name}${LAWS[id]!.dilemma ? ' (dilemma)' : ''}`)
        return
      }
      assert(a.type === 'parl_select', 'select a law or draw')
      assert(drawn.includes(a.law), 'that law was not revealed')
      choose(g, a.law)
    },
  },
  parl_old_ideas: {
    options: (_g, pd) => (pd.data.candidates as string[]).map((law) => act('parl_old_ideas', pd.player!, { law })),
    apply(g, _pd, a) {
      assert(a.type === 'parl_old_ideas', 'expected parl_old_ideas')
      const pl = g.s.parliament
      const i = pl.lawDiscard.indexOf(a.law)
      assert(i >= 0, 'that law is not in the discard pile')
      pl.lawDiscard.splice(i, 1)
      const c = pctx(g)
      c.law = a.law
      c.oldIdeas = true
      g.log(`Old Ideas Made New!: ${LAWS[a.law]!.name} is revived from the discard pile`)
      g.step('impeach')
    },
  },
  parl_impeach_pick: {
    options: (_g, pd) => (pd.data.offices as string[]).map((office) => act('parl_impeach_pick', pd.player!, { office })),
    apply(g, pd, a) {
      assert(a.type === 'parl_impeach_pick', 'expected parl_impeach_pick')
      assert((pd.data.offices as string[]).includes(a.office), 'that office is not held')
      pctx(g).impeach = a.office
      g.log(`The Prime Minister targets ${a.office}`)
    },
  },
  parl_policy: {
    options: (_g, pd) => [act('parl_policy', pd.player!, { dir: 'cw' }), act('parl_policy', pd.player!, { dir: 'ccw' })],
    apply(g, pd, a) {
      assert(a.type === 'parl_policy' && (a.dir === 'cw' || a.dir === 'ccw'), 'choose cw or ccw')
      setPolicy(g, (a.dir === 'cw' ? pd.data.cw : pd.data.ccw) as number)
      g.step('taxcoll')
    },
  },
  parl_taxcoll: {
    // The Tax Collectors card can be traded while this is pending: the question belongs to its CURRENT owner.
    options: (g, pd) => (taxCollectorsOwner(g) === pd.player ? [act('parl_taxcoll', pd.player!, { add: true }), act('parl_taxcoll', pd.player!, { add: false })] : []),
    replan(g, pd) {
      if (taxCollectorsOwner(g) === pd.player) return false
      pctx(g).tcAsked = false // advance() asks the new owner (or nobody, if the card was returned)
      return true
    },
    apply(g, pd, a) {
      assert(a.type === 'parl_taxcoll', 'expected parl_taxcoll')
      assert(taxCollectorsOwner(g) === pd.player, 'you no longer own the Tax Collectors')
      if (!a.add) return
      const pm = g.s.parliament.pm
      if (pd.player === pm) {
        pctx(g).extraWindow = true
        g.log('Tax Collectors add a window tax to the policy')
        return
      }
      g.pend('parl_taxcoll_consent', pm, `Player ${pm} (Prime Minister): consent to the Tax Collectors adding a window tax?`, {})
    },
  },
  parl_taxcoll_consent: {
    options: (g, pd) => (taxCollectorsOwner(g) !== null ? [act('parl_taxcoll_consent', pd.player!, { consent: true }), act('parl_taxcoll_consent', pd.player!, { consent: false })] : []),
    replan: (g) => taxCollectorsOwner(g) === null, // the card went back to the supply: nothing to consent to
    apply(g, _pd, a) {
      assert(a.type === 'parl_taxcoll_consent', 'expected parl_taxcoll_consent')
      assert(taxCollectorsOwner(g) !== null, 'the Tax Collectors are no longer in play')
      if (a.consent) {
        pctx(g).extraWindow = true
        g.log('Tax Collectors add a window tax to the policy')
      }
    },
  },
  parl_fail_policy: {
    options(g, pd) {
      const out: Action[] = []
      const who = pd.player!
      for (const dir of ['cw', 'ccw'] as const) {
        const idx = (dir === 'cw' ? pd.data.cw : pd.data.ccw) as number
        out.push(act('parl_fail_policy', who, { dir, window: false }))
        if (pd.data.taxCollectors && windowAddable(g, idx)) out.push(act('parl_fail_policy', who, { dir, window: true }))
      }
      return out
    },
    apply(g, pd, a) {
      assert(a.type === 'parl_fail_policy' && (a.dir === 'cw' || a.dir === 'ccw'), 'choose cw or ccw')
      const idx = (a.dir === 'cw' ? pd.data.cw : pd.data.ccw) as number
      if (a.window) assert(pd.data.taxCollectors && windowAddable(g, idx), 'you cannot add a window tax')
      setPolicy(g, idx, !!a.window)
      g.step('cons')
    },
  },
}

export const parliament: PhaseModule = {
  phase: 'parliament',
  advance,
  handlers: { ...handlers, ...voteHandlers, ...policyHandlers, ...lawHandlers, ...contractHandlers, ...specialHandlers },
}
