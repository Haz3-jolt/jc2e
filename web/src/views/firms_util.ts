// Pure helpers for the firms views (no JSX): funding, value track, proposals explained in words. Tested in test/fcc.test.ts.
import { ORDER_DEFS, HOME_PORT, ZONE_PRESIDENCY } from '../../../engine/src/data/index.js'
import { availablePieces, companyIsWeak, matureTradableShares } from '../../../engine/src/mech/basic.js'
import {
  MAX_FIRM_SHARES, VALUE_HALVES, firmExpenses, firmOf, firmShipNames, fx, holdersOf, mergePlan, sharesIn, shipCost, workshopsOf,
} from '../../../engine/src/phases/firms_core.js'
import type { Action, FirmState, GameState, PlayerId, SeaZone } from '../../../engine/src/types.js'
import { cap, playerName } from '../lib/format.js'

export { MAX_FIRM_SHARES, VALUE_HALVES, firmExpenses, firmOf, firmShipNames, holdersOf, sharesIn, shipCost }

/** Value-track space → victory points per firm share, in halves ("½"). */
export function halvesLabel(h: number): string {
  const sign = h < 0 ? '−' : ''
  const a = Math.abs(h)
  const whole = Math.floor(a / 2)
  const half = a % 2 === 1
  if (a === 0) return '0'
  return `${sign}${whole > 0 ? whole : ''}${half ? '½' : ''}`
}
export const vpPerShare = (f: FirmState): string => halvesLabel(VALUE_HALVES[f.valueIndex] ?? 0)

export const ZONES: Record<SeaZone, { sea: string; presidency: string; short: string }> = {
  W: { sea: 'Arabian Sea', presidency: 'Bombay', short: 'West' },
  S: { sea: 'Southern Indian Ocean', presidency: 'Madras', short: 'South' },
  E: { sea: 'Bay of Bengal', presidency: 'Bengal', short: 'East' },
}
export function zoneInfo(s: GameState, z: SeaZone): { homePort: string; portClosed: boolean } {
  const id = HOME_PORT[ZONE_PRESIDENCY[z]]
  const def = ORDER_DEFS[id]
  return { homePort: def ? `${cap(def.region)} £${def.value}` : id, portClosed: !!s.orders[id]?.closed }
}

export interface Funding {
  weak: boolean
  matureShares: number
  immatureShares: number
  workshops: number
  pieces: number
}
export function fundingOf(s: GameState, p: PlayerId): Funding {
  return {
    weak: companyIsWeak(s),
    matureShares: matureTradableShares(s, p),
    immatureShares: s.immatureShares.filter((x) => x === p).length,
    workshops: workshopsOf(s, p).length,
    pieces: availablePieces(s, p),
  }
}

export const firmName = (s: GameState, manager: PlayerId): string => `${playerName(s, manager)}'s firm`
export const shipLabel = (name: string): string => name.replace(/^ship:/, '')
export const strategyRevealed = (s: GameState, manager: PlayerId): boolean => !!fx(s).revealed[manager]

export function strategyText(f: FirmState): string {
  if (!f.strategy) return 'not chosen yet'
  if (f.strategy.kind === 'hobnob') return 'Hobnob (no trading)'
  return `Sail the ${ZONES[f.strategy.zone].sea} with £${f.strategy.bid}`
}

export function expensesOf(s: GameState, f: FirmState): { ships: number; shares: number; total: number; funds: number } {
  const e = firmExpenses(s, f)
  return { ...e, funds: f.london + f.india }
}

/** VP each owner loses when a firm's shares go to Debtor's Prison (−1 each). */
export function prisonLoss(f: FirmState): { owner: PlayerId; n: number }[] {
  return holdersOf(f).map((owner) => ({ owner, n: sharesIn(f, owner) }))
}

export interface MergePreview {
  shares: number
  excess: number
  london: number
  india: number
  ships: number
  valueIndex: number
  primary: PlayerId
  drops: PlayerId[]
}
export function mergePreview(s: GameState, a: Action): MergePreview | null {
  const plan = mergePlan(s, a)
  if (typeof plan === 'string') return null
  const all = [plan.primary, ...plan.secondary]
  const fs = all.map((m) => firmOf(s, m)!).filter(Boolean)
  const shares = fs.reduce((n, f) => n + f.shares.length, 0) - plan.drops.length
  return {
    shares, excess: plan.excess, drops: plan.drops, primary: plan.primary,
    london: fs.reduce((n, f) => n + f.london, 0), india: fs.reduce((n, f) => n + f.india, 0),
    ships: all.reduce((n, m) => n + firmShipNames(s, m).length, 0), valueIndex: firmOf(s, plan.primary)!.valueIndex,
  }
}

export interface ProposalText {
  title: string
  lines: string[]
  tone: 'info' | 'warn' | 'bad' | 'good'
  /** what consenting costs or risks the person being asked */
  yours: string[]
}
const money = (n: number) => `£${n}`
/** A consent request from the firms module in plain words, from the point of view of `me`. */
export function describeProposal(s: GameState, a: Action, me: PlayerId): ProposalText {
  const who = playerName(s, a.player)
  const nm = (p: unknown) => playerName(s, Number(p))
  switch (a.type) {
    case 'invest': {
      const f = firmOf(s, Number(a.firm))
      return {
        title: `${who} wants to invest in ${a.firm === me ? 'your firm' : firmName(s, Number(a.firm))}`,
        tone: 'good',
        lines: [`${money(5)} from the bank goes into the firm's London treasury.`, `${who} gets one new firm share${f && f.shares.length >= MAX_FIRM_SHARES ? ' (the firm is full: no share is created)' : ''}.`],
        yours: ['More cash for ships and expenses, but one more share to pay expenses and dividends on.'],
      }
    }
    case 'emergency_invest': {
      if (Number(a.investor) === me) {
        const fm = firmOf(s, Number(a.manager))
        const pay = a.via === 'workshop' ? 'flip one of your workshops to its invested side' : 'return one of your Company shares to your supply'
        return {
          title: `${nm(a.manager)}'s firm cannot pay its expenses and asks you for an emergency investment`,
          tone: 'warn',
          lines: [
            `You pay by choosing to ${pay} (not with cash). The bank then adds ${money(5)} to cover the firm's expenses; any cash left over is lost.`,
            `The firm's Value falls one space for each emergency investment${fm ? ` (now space ${fm.valueIndex + 1})` : ''}.`,
          ],
          yours: [`You receive a new firm share (unless the firm already has 10)${fm ? ` worth ${vpPerShare(fm)} VP now, less after the Value falls` : ''}. If you refuse, the firm may be dissolved and its shareholders lose VP.`],
        }
      }
      return {
        title: `${nm(a.investor)} would make an emergency investment in ${a.manager === me ? 'your firm' : firmName(s, Number(a.manager))}`,
        tone: 'warn',
        lines: [`${money(5)} from the bank covers expenses; any cash left over is lost.`, `The firm's Value falls one space for each emergency investment.`],
        yours: ['A new firm share is created for the investor (unless the firm already has 10).'],
      }
    }
    case 'fit_ship': {
      const y = s.enterprises[String(a.yard)]
      return {
        title: `${who}'s firm wants to fit ${shipLabel(String(y?.ship ?? a.yard))} from your shipyard`,
        tone: 'info',
        lines: [`The firm pays ${money(shipCost(s))} from its London treasury to the bank.`, 'The ship sails for the firm, not the Company.'],
        yours: ['You keep the shipyard. You still get its usual benefits.'],
      }
    }
    case 'buyback': {
      const sh = s.ships[String(a.ship)]
      return {
        title: `${who}'s firm wants to buy back your Company ship ${shipLabel(String(a.ship))}`,
        tone: 'info',
        lines: [`It pays ${money(sh?.fatigued ? 2 : 3)} from its London treasury into the Shipping office's treasury.`, 'The ship leaves the Company and sails for the firm.'],
        yours: ['The Company loses a ship; your shipyard is unchanged.'],
      }
    }
    case 'takeover': {
      const c = fx(s).consent
      return {
        title: `${who} wants a hostile takeover of ${a.firm === me ? 'your firm' : firmName(s, Number(a.firm))}`,
        tone: 'bad',
        lines: [
          'It needs the consent of players holding more than half of the shares; the taker counts their own.',
          'The new manager takes over every ship, share and treasury; the strategy resets.',
          ...(c && c.mode === 'majority' ? [`Shares in favour so far: ${c.base + c.yes.reduce((n, p) => n + (c.weights[p] ?? 0), 0)} of ${c.total} (needs ${Math.floor(c.total / 2) + 1}).`] : []),
        ],
        yours: [a.firm === me ? 'You stop being the firm manager and lose the manager\'s extra dividend share.' : 'Your shares stay, but under a different manager.'],
      }
    }
    case 'merge':
    case 'emergency_merge': {
      const mgrs: number[] = a.type === 'merge' ? (a.firms as number[]) : [Number(a.manager), Number(a.partner)]
      const act = a.type === 'merge' ? a : { ...a, firms: mgrs }
      const pv = mergePreview(s, { ...act, type: 'merge' })
      return {
        title: `${who} proposes merging ${mgrs.map((m) => firmName(s, m)).join(' and ')}`,
        tone: 'warn',
        lines: [
          pv ? `The merged firm (run by ${nm(pv.primary)}) would have ${pv.shares} shares, ${money(pv.london + pv.india)} in treasuries and ${pv.ships} ship${pv.ships === 1 ? '' : 's'}.` : 'The firms combine their shares, treasuries and ships.',
          ...(pv && pv.drops.length ? [`${pv.excess} excess share${pv.excess === 1 ? '' : 's'} go back to ${pv.drops.map(nm).join(', ')}.`] : []),
          ...(a.type === 'emergency_merge' ? [`Emergency merger: ${firmName(s, Number(a.manager))} cannot pay its expenses, so the merged firm pays them (${firmName(s, Number(a.partner))} must first be able to pay its own).`] : []),
          'Every shareholder of every firm involved must consent.',
        ],
        yours: [
          'Your shares carry over to the surviving firm.',
          ...(pv && mgrs.includes(me) && pv.primary !== me ? [`You stop being a firm manager: your firm is folded into ${nm(pv.primary)}'s.`] : []),
        ],
      }
    }
    case 'dissolve': {
      const f = firmOf(s, Number(a.firm))
      const mine = f ? sharesIn(f, me) : 0
      return {
        title: `${who} proposes dissolving ${a.firm === me ? 'your firm' : firmName(s, Number(a.firm))}`,
        tone: 'bad',
        lines: ["Every share goes to Debtor's Prison, and each costs its owner 1 VP.", 'Ships return to their shipyards; the firm\'s cash is lost.', 'All shareholders must consent.'],
        yours: mine > 0 ? [`You hold ${mine} share${mine === 1 ? '' : 's'} there: that is −${mine} VP for you.`] : [],
      }
    }
    case 'dividend': {
      const forgo = (a.forgo ?? {}) as Record<string, number>
      const mine = forgo[String(me)] ?? 0
      return {
        title: `${nm(a.manager)} asks you to skip some of your dividend`,
        tone: 'warn',
        lines: [`The firm wants to pay ${a.count} dividend${a.count === 1 ? '' : 's'}; some shares would forgo payment so the India treasury can be paid out in full.`],
        yours: [mine > 0 ? `You would forgo £${mine} of dividends in total.` : 'You would receive your normal dividend.'],
      }
    }
  }
  return { title: cap(a.type), lines: [], tone: 'info', yours: [] }
}
