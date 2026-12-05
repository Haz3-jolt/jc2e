// Crown Handbook p3 "Firms Phase": never forms a firm, consents, acquiring ships favors, investing in a firm.
//
//  * The Crown never creates a private firm (it is never offered one: its only Firm Investments decision is the final investment turn below).
//  * Consent: it always consents to dissolution and merging; every other proposal that needs its consent (fit a Crown ship, buy back a Crown ship, a hostile
//    takeover, a dividend that forgoes its payment, an emergency investment by it) is refused unless a favor was bought.
//  * Investing: only once all players have finished investing (family order has passed round), if the Crown holds the majority of Company shares, in the lion /
//    bear / peacock climates it seeks ONE investment in a firm (free choice of the soloist / Button holder among the firms it may invest in); in bull / stag it
//    invests only in the firm of a player who bought the -2 favor. It invests with a Company share (unless the Company is weak), else with a workshop, and never
//    in a firm where that would give it the majority of the firm's shares. The soloist may deny the investment in a firm for X cubes (X = value of the firm).
import { Game, assert } from '../game.js'
import { sharesOf, totalShares } from '../mech/basic.js'
import { phaseProposals } from '../phases/firms.js'
import { MAX_FIRM_SHARES, firmOf, firmValueSpace, sharesIn } from '../phases/firms_core.js'
import type { Action, FirmState, GameState, PlayerId } from '../types.js'
import { LION } from '../data/crown.js'
import { openFavorWindow, registerFavors, setMod, type FavorCtx } from './favors.js'
import { freeChoice, registerCrownPolicy, type CrownCtx } from './registry.js'
import { buttonHolder, crownOf } from './state.js'

interface FirmsMemo {
  turn: number
  /** a Crown investment decision was offered since the humans last all finished */
  offered: boolean
  /** the Crown's own sought investment was made this turn */
  sought: boolean
  /** managers of firms in which a player bought "will invest in your firm" (consumed one per Crown investment) */
  forced: PlayerId[]
  formCount: number
}
function memo(s: GameState): FirmsMemo {
  const e = (crownOf(s).memo.early ??= {}) as { firms?: FirmsMemo }
  let m = e.firms
  if (!m) m = e.firms = { turn: -1, offered: false, sought: false, forced: [], formCount: 0 }
  if (m.turn !== s.turn) {
    m.turn = s.turn
    m.offered = false
    m.sought = false
    m.forced = []
  }
  return m
}

// ───────────────────────────── eligibility ─────────────────────────────
export const crownHasMajority = (s: GameState): boolean => sharesOf(s, crownOf(s).seat) * 2 > totalShares(s)
/** Investing would give the Crown the majority of the firm's shares ("the Crown will never invest if it gives them the majority of shares in that firm"). */
export function givesCrownMajority(s: GameState, f: FirmState): boolean {
  const own = sharesIn(f, crownOf(s).seat)
  const grows = f.shares.length < MAX_FIRM_SHARES ? 1 : 0
  return (own + grows) * 2 > f.shares.length + grows
}
/** Crown 'invest' options (from the handler's proposal list) into firms it may invest in, in manager order, share variant first. */
export function crownInvestOptions(g: Game): Action[] {
  const s = g.s
  const seat = crownOf(s).seat
  const out = phaseProposals(g, seat).filter((a) => a.type === 'invest' && !givesCrownMajority(s, firmOf(s, Number(a.firm))!))
  return out.sort((a, b) => Number(a.firm) - Number(b.firm) || (a.via === 'share' ? -1 : 1) - (b.via === 'share' ? -1 : 1))
}
const investTargets = (g: Game): PlayerId[] => [...new Set(crownInvestOptions(g).map((a) => Number(a.firm)))]

// ───────────────────────────── phase hooks (called from phases/firms.ts) ─────────────────────────────
/**
 * End of the Firm Investments step (every player has passed in a row): the Crown's own turn. Returns true when it pended a Crown decision (the caller
 * must return). It is offered once, and again for every "invest in your firm" favor still waiting.
 */
export function crownFirmsTurn(g: Game): boolean {
  const s = g.s
  if (!s.crown) return false
  const m = memo(s)
  if (m.offered && m.forced.length === 0) return false
  if (!crownHasMajority(s) || investTargets(g).length === 0) return false
  m.offered = true
  g.pend('firms_action', crownOf(s).seat, 'Crown: Firm Investments', { crownFinal: true })
  return true
}
/** The Crown's firms_action was applied (invest or pass): book-keeping for forced / sought investments. */
export function crownFirmsApplied(g: Game, a: Action): void {
  const m = memo(g.s)
  if (a.type === 'invest') {
    const i = m.forced.indexOf(Number(a.firm))
    if (i >= 0) m.forced.splice(i, 1)
    else m.sought = true
  } else {
    m.forced = []
    m.sought = true
  }
}
/** A human just formed a private firm: mandatory -3 favor (as many cubes as they have). */
export function crownFirmFormed(g: Game, who: PlayerId): void {
  if (!g.s.crown || g.s.players[who]!.isCrown) return
  const m = memo(g.s)
  m.formCount++
  openFavorWindow(g, 'firm_formed', { key: `firm_formed_${m.formCount}`, data: { who } })
}

// ───────────────────────────── policies ─────────────────────────────
registerCrownPolicy('firms_action', (c: CrownCtx) => {
  if (!(c.pending.data as { crownFinal?: boolean }).crownFinal) return undefined
  const s = c.s
  const m = memo(s)
  const pass = c.options.find((o) => o.type === 'pass')
  const denied = ((c.mods.deny ?? []) as number[]).map(Number)
  const invests = c.options.filter((o) => o.type === 'invest' && !givesCrownMajority(s, firmOf(s, Number(o.firm))!))
  const via = (firm: number): Action | undefined => {
    const f = invests.filter((o) => Number(o.firm) === firm)
    return f.find((o) => o.via === 'share') ?? f[0]
  }
  if (m.forced.length) return via(m.forced[0]!) ?? pass
  if (crownOf(s).climate >= LION && !m.sought) {
    const firms = [...new Set(invests.map((o) => Number(o.firm)))].filter((f) => !denied.includes(f))
    return freeChoice(firms.map((f) => via(f)!), 'The Crown seeks one investment in a firm: choose the firm') ?? pass
  }
  return pass
})

const refuse = (c: CrownCtx) => c.options.find((o) => o.type === 'refuse')
registerCrownPolicy('firms_consent', (c) => {
  const p = (c.pending.data as { proposal: Action }).proposal
  const consent = c.options.find((o) => o.type === 'consent')
  if (p.type === 'dissolve' || p.type === 'merge' || p.type === 'emergency_merge') return consent
  return c.mods.consent ? consent : refuse(c)
})

// ───────────────────────────── favors ─────────────────────────────
const proposalOf = (c: FavorCtx): Action | undefined => c.data.proposal as Action | undefined
const crownClimate = (c: FavorCtx): number => crownOf(c.g.s).climate
registerFavors([
  {
    id: 'crown_private_firm', text: 'You formed a private firm: pay the Crown 3 promise cubes (as many as you have)', cost: -3, windows: ['firm_formed'], mandatory: true,
    available: (c, p) => c.data.who === p,
    apply() {},
  },
  {
    id: 'crown_consent_fit', text: 'Consent to fit a Crown ship', cost: -2, windows: ['firms_consent'],
    available: (c, p) => proposalOf(c)?.type === 'fit_ship' && proposalOf(c)!.player === p,
    apply: (c) => setMod(c, 'consent', true),
  },
  {
    id: 'crown_consent_buyback', text: 'Consent to buy back a Crown-owned ship from the Company', cost: -2, windows: ['firms_consent'],
    available: (c, p) => proposalOf(c)?.type === 'buyback' && proposalOf(c)!.player === p,
    apply: (c) => setMod(c, 'consent', true),
  },
  {
    id: 'crown_consent_takeover', text: 'The Crown consents to your hostile takeover (X = Crown shares in the firm)', only: 'two', windows: ['firms_consent'], cost: -1,
    available: (c, p) => proposalOf(c)?.type === 'takeover' && proposalOf(c)!.player === p && buttonHolder(c.g.s) === p,
    cubes: (c) => -sharesIn(firmOf(c.g.s, Number(proposalOf(c)!.firm))!, crownOf(c.g.s).seat),
    apply: (c) => setMod(c, 'consent', true),
  },
  {
    id: 'crown_invest_your_firm', text: 'The Crown will invest in your firm for one investment (bull / stag)', cost: -2, windows: ['firms_action'],
    available: (c, p) => crownClimate(c) < LION && !!c.data.crownFinal && investTargets(c.g).includes(p) && !memo(c.g.s).forced.includes(p),
    apply(c, p) {
      assert(firmOf(c.g.s, p), 'you manage no firm')
      memo(c.g.s).forced.push(p)
    },
  },
  {
    id: 'crown_deny_investment', text: "[solo] Deny the Crown's investment in a firm (X = value of the firm)", only: 'solo', cost: -1, windows: ['firms_action'],
    available: (c) => crownClimate(c) >= LION && !!c.data.crownFinal,
    params: (c) => investTargets(c.g).filter((m) => !((c.mods.deny ?? []) as number[]).includes(m)).map((firm) => ({ firm })),
    cubes: (c, _p, params) => -firmValueSpace(firmOf(c.g.s, Number(params.firm))!),
    apply: (c, _p, params) => setMod(c, 'deny', [...((c.mods.deny ?? []) as number[]), Number(params.firm)]),
  },
])
