// Chairman: Seek Debt (<=3 free, more with Court consent) and allocate the Company Balance (rules p18).
//
// Decision flow (all to the Chairman unless noted):
//   ops_chairman_action  -> {type:'seek_debt'} | {type:'allocate', office, amount} | {type:'done'}
//   ops_chairman_consent -> asked of each other shareholder (clockwise) for an EXTRA advance: {type:'consent'} | {type:'refuse'}
// 'done' is only legal once the Company Balance is fully allocated (or no treasury can receive money).
// Debt and allocation may be interleaved in any order.
import { DEBT } from '../data/index.js'
import { assert } from '../game.js'
import { advanceDebt, sharesOf, totalShares } from '../mech/basic.js'
import type { Game } from '../game.js'
import type { OpUnit } from '../protocol.js'
import type { Action, OfficeId, PlayerId } from '../types.js'
import { amounts, otherPlayersOrder, sub, treasuryOffices } from './ops_helpers.js'
import { effect, moneyBeat, officeAnchor, officeLabel, payout, playerName } from './ops_beats.js'

/** Debt track + the £5 it brings, as one 'debt' beat (kind from revenue: before/after/delta/reason). */
function debtBeat(g: Game, before: number, balanceBefore: number, reason: string, text: string, actor: PlayerId | null): void {
  const c = g.s.company
  moneyBeat(g, 'debt', [{ from: 'debt', to: 'balance', amount: c.balance - balanceBefore, reason }], text, { before, after: c.debt, delta: c.debt - before, balanceBefore, balanceAfter: c.balance, reason }, actor)
}

const FREE_ADVANCES = 3

interface Consent {
  queue: PlayerId[]
  yes: number
  no: number
  asked: PlayerId | null
}
interface Sub {
  advances: number
  denied: boolean
  finished?: boolean
  consent?: Consent
}

const chairman = (g: Game) => g.s.offices.chairman.holder

function canSeek(g: Game): boolean {
  const c = sub<Sub>(g)
  if (g.s.company.debt >= DEBT.max) return false
  if (c.advances < FREE_ADVANCES) return true
  return !c.denied
}
function canFinish(g: Game): boolean {
  return g.s.company.balance === 0 || treasuryOffices(g.s).length === 0
}

function resolveConsent(g: Game): boolean {
  // returns true when the consent procedure has produced a result (granted/denied)
  const s = g.s
  const c = sub<Sub>(g)
  const k = c.consent!
  const total = totalShares(s)
  if (k.yes * 2 > total) {
    const dBefore = s.company.debt
    const bBefore = s.company.balance
    advanceDebt(g, 1)
    c.advances++
    delete c.consent
    g.log(`Court consents: Company Debt advances to ${s.company.debt} (+£5 Balance)`)
    debtBeat(g, dBefore, bBefore, 'court_consent', `The Court consents: Company Debt advances to ${s.company.debt} and the Company Balance gains £${s.company.balance - bBefore}`, chairman(g))
    return true
  }
  const remaining = k.queue.reduce((n, p) => n + sharesOf(s, p), 0)
  if ((k.yes + remaining) * 2 <= total) {
    c.denied = true
    delete c.consent
    g.log('The Court refuses further Debt')
    effect(g, 'debt_refused', 'The Court refuses to let the Chairman take on any more Debt this turn', { player: chairman(g) }, chairman(g))
    return true
  }
  return false
}

const unit: OpUnit = {
  id: 'chairman',
  advance(g) {
    const s = g.s
    const who = chairman(g)
    if (who === null) return true
    const c = sub<Sub>(g)
    if (c.advances === undefined) {
      c.advances = 0
      c.denied = false
    }
    if (c.finished) return true
    if (c.consent) {
      if (!resolveConsent(g)) {
        const next = c.consent!.queue[0]!
        c.consent!.asked = next
        g.pend('ops_chairman_consent', next, `Player ${next}: consent to the Chairman advancing Company Debt again?`, {
          chairman: who,
          shares: sharesOf(s, next),
          debt: s.company.debt,
        })
        return false
      }
    }
    if (canFinish(g) && !canSeek(g)) return true
    g.pend('ops_chairman_action', who, `Chairman: seek debt and/or allocate the Company Balance (£${s.company.balance})`, {
      balance: s.company.balance,
      debt: s.company.debt,
      freeAdvancesLeft: Math.max(0, FREE_ADVANCES - c.advances),
    })
    return false
  },
  handlers: {
    ops_chairman_action: {
      options(g, p) {
        const s = g.s
        const who = p.player!
        const out: Action[] = []
        if (canSeek(g)) out.push({ type: 'seek_debt', player: who })
        if (s.company.balance > 0) {
          for (const office of treasuryOffices(s)) for (const amount of amounts(s.company.balance)) out.push({ type: 'allocate', player: who, office, amount })
        }
        if (canFinish(g)) out.push({ type: 'done', player: who })
        return out
      },
      apply(g, p, a) {
        const s = g.s
        const who = p.player!
        const c = sub<Sub>(g)
        switch (a.type) {
          case 'seek_debt': {
            assert(s.company.debt < DEBT.max, 'Debt is already at the end of the track')
            if (c.advances < FREE_ADVANCES) {
              const dBefore = s.company.debt
              const bBefore = s.company.balance
              advanceDebt(g, 1)
              c.advances++
              g.log(`Chairman advances Company Debt to ${s.company.debt} (+£5 Balance)`)
              debtBeat(g, dBefore, bBefore, 'chairman_advance', `${playerName(s, who)}, the Chairman, advances Company Debt to ${s.company.debt}: the Company Balance gains £${s.company.balance - bBefore}`, who)
              return
            }
            assert(!c.denied, 'The Court has refused further Debt this turn')
            const queue = otherPlayersOrder(g, who).filter((q) => sharesOf(s, q) > 0)
            c.consent = { queue, yes: sharesOf(s, who), no: 0, asked: null }
            return // advance() resolves/asks
          }
          case 'allocate': {
            const office = a.office as OfficeId
            const amount = a.amount as number
            assert(treasuryOffices(s).includes(office), `${office} cannot receive funds`)
            assert(Number.isInteger(amount) && amount >= 1 && amount <= s.company.balance, 'bad amount')
            s.company.balance -= amount
            s.offices[office].treasury += amount
            g.log(`Chairman allocates £${amount} to ${office}`)
            payout(g, 'balance', officeAnchor(office), amount, 'allocation', `${playerName(s, who)}, the Chairman, allocates £${amount} of the Company Balance to the ${officeLabel(office)}'s treasury`, { office }, who)
            return
          }
          case 'done':
            assert(canFinish(g), 'the whole Company Balance must be allocated first')
            c.finished = true
            return
          default:
            assert(false, `unknown action ${a.type}`)
        }
      },
    },
    ops_chairman_consent: {
      options(g, p) {
        return [
          { type: 'consent', player: p.player! },
          { type: 'refuse', player: p.player! },
        ]
      },
      apply(g, p, a) {
        const c = sub<Sub>(g)
        const k = c.consent
        assert(k && k.queue[0] === p.player, 'no consent requested from you')
        k.queue.shift()
        const n = sharesOf(g.s, p.player!)
        if (a.type === 'consent') k.yes += n
        else {
          assert(a.type === 'refuse', 'consent or refuse')
          k.no += n
        }
        g.log(`Player ${p.player} ${a.type === 'consent' ? 'consents' : 'refuses'} (${n} share${n === 1 ? '' : 's'})`)
        effect(g, 'consent_vote', `${playerName(g.s, p.player!)} ${a.type === 'consent' ? 'consents to' : 'refuses'} more Debt (${n} share${n === 1 ? '' : 's'})`, { player: p.player, consent: a.type === 'consent', shares: n }, p.player!)
      },
    },
  },
}
export default unit
