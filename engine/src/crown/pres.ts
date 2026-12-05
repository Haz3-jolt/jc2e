// Crown Presidency Operations (Crown Handbook p10-13): operation order, Governors, Commanders, Presidents (Trade), Superintendent of Trade in China,
// plus the rewards a human earns for serving the Crown here. Entry point imported by src/crown/policies/index.ts; the details live in pres_*.ts.
import type { Game } from '../game.js'
import { openFavorWindow, registerFavors, setMod, takeMods, type FavorCtx } from './favors.js'
import { registerCrownPolicy, type CrownCtx } from './registry.js'
import { crownIsPresident, readMemo, climateOf, writeMemo, addAdj } from './pres_util.js'
import { getSub, presidentHolder } from '../ops/pres_common.js'
import { presHooks, type PresHookEvent } from './pres_hooks.js'
import { humanSeats } from './state.js'
import type { Action, GameState, PlayerId, Presidency } from '../types.js'
import { CROWN_POLICY } from './registry.js'
import { tradeDice, tradePlan } from './pres_trade.js'
import './pres_admin.js'
import './pres_deploy.js'

// ───────────────────────────── order of operations (p10) ─────────────────────────────
/** "Crown Presidents make Governors act first in order of formation, then Commander, then attempt Trade" (Trade only when the required dice can be rolled). */
function defaultPosition(g: Game, data: { pres: Presidency; positions: string[]; trade: boolean }): string {
  const gov = data.positions.find((p) => p.startsWith('gov:'))
  if (gov) return gov
  if (data.positions.includes('commander')) return 'commander'
  if (data.trade && tradePlan(g, data.pres)) return 'trade'
  return 'finish'
}
registerCrownPolicy('pres_next', (c) => {
  const data = c.pending.data as { pres: Presidency; positions: string[]; trade: boolean }
  const forced = c.mods.next as string | undefined
  const pos = forced && c.options.some((a) => a.position === forced) ? forced : defaultPosition(c.g, data)
  return c.options.find((a) => a.type === 'pres_pick' && a.position === pos)
})

const nextData = (c: FavorCtx): { pres: Presidency; positions: string[]; trade: boolean } => c.pending!.data as never
registerFavors([
  {
    id: 'pres_change_order', text: 'Make a single change in the order of the Crown President\'s Presidency operations', cost: -1, windows: ['pres_next'],
    available: (c) => crownIsPresident(c.g.s, nextData(c).pres),
    params(c) {
      const d = nextData(c)
      const def = c.mods.next ?? defaultPosition(c.g, d)
      const out = d.positions.filter((p) => p !== def)
      if (d.trade && def !== 'trade' && tradePlan(c.g, d.pres)) out.push('trade')
      return out.map((position) => ({ position }))
    },
    apply: (c, _p, params) => setMod(c, 'next', params.position),
  },
  {
    id: 'pres_trade_dice_adjust', text: 'Increase or decrease the dice the Crown President requires to Trade by 1', cost: -1, windows: ['pres_next'],
    available: (c) => crownIsPresident(c.g.s, nextData(c).pres) && nextData(c).trade,
    params: (c) => [{ delta: 1 }, ...(tradeDice(c.g.s, nextData(c).pres) > 1 ? [{ delta: -1 }] : [])],
    apply: (c, _p, params) => addAdj(c.g, `trade:${nextData(c).pres}`, params.delta as number),
  },
  {
    id: 'pres_crown_places_your_writer', text: 'The Crown places your writer instead of another', cost: -1, windows: ['pres_trade_place'], repeatable: false,
    available(c, player) {
      const sub = getSub(c.g)
      const owners = [...new Set(c.g.s.writers[sub.pres!])]
      return owners.length >= 2 && owners.includes(player) && c.mods.writer === undefined
    },
    apply: (c, player) => setMod(c, 'writer', player),
  },
])

// ───────────────────────────── rewards for serving the Crown (blue favors, gained automatically) ─────────────────────────────
const REWARD = 'pres_reward'
const ev = (c: FavorCtx, event: PresHookEvent, player: PlayerId): boolean => c.data.event === event && c.data.player === player
const hasCrownWriter = (s: GameState, pres: Presidency): boolean =>
  s.writers[pres].includes(s.crown!.seat) || Object.values(s.orders).some((o) => o.writer?.player === s.crown!.seat && o.writer.presidency === pres)
registerFavors([
  { id: 'gov_tax_to_crown_presidency', text: 'Add money from a Tax Administer action to a Crown Presidency', cost: 1, windows: [REWARD], mandatory: true, available: (c, p) => ev(c, 'gov_tax', p), apply() {} },
  { id: 'gov_move_company_ship_to_crown_sea', text: 'Move a Company ship into the sea zone associated with a Crown Presidency', cost: 1, windows: [REWARD], mandatory: true, available: (c, p) => ev(c, 'gov_ship', p), apply() {} },
  { id: 'gov_commission_regiment_crown_army', text: 'Commission Regiment into an Army associated with a Crown Presidency', cost: 1, windows: [REWARD], mandatory: true, available: (c, p) => ev(c, 'gov_regiment', p), apply() {} },
  {
    id: 'cmd_deploy_non_company_crown_officers', text: 'Successfully Deploy in a non-Company region using one or more Crown officers', cost: 1, windows: [REWARD], mandatory: true,
    available: (c, p) => ev(c, 'deploy_success', p) && c.data.wasControlled === false && c.data.usedCrownOfficer === true && climateOf(c.g.s) >= 2, apply() {},
  },
  {
    id: 'cmd_deploy_company_region_crown_writer', text: 'Successfully Deploy in a Company-controlled region of a Crown Presidency with a Crown writer', cost: 1, windows: [REWARD], mandatory: true,
    available: (c, p) => ev(c, 'deploy_success', p) && c.data.wasControlled === true && climateOf(c.g.s) <= 2 && crownIsPresident(c.g.s, c.data.pres as Presidency) && hasCrownWriter(c.g.s, c.data.pres as Presidency),
    apply() {},
  },
  { id: 'cmd_give_consent_unpaid', text: 'Consent to the Crown purchasing Local Alliances in your Presidency (without having paid promises)', cost: 1, windows: [REWARD], mandatory: true, available: (c, p) => ev(c, 'alliance_consent', p), apply() {} },
  { id: 'pres_place_crown_writers', text: 'Place X Crown writers when filling orders', cost: 1, windows: [REWARD], mandatory: true, cubes: (c) => c.data.n as number, available: (c, p) => ev(c, 'crown_writers', p), apply() {} },
])
const nextSeq = (g: Game): number => (writeMemo(g).seq = (writeMemo(g).seq ?? 0) + 1)
presHooks.fn = (g: Game, event: PresHookEvent, data: Record<string, unknown>): void => {
  const s = g.s
  const player = data.player as PlayerId | null
  const pres = data.pres as Presidency
  if (player === null || player === undefined || !humanSeats(s).includes(player)) return
  let key: string | null = null
  switch (event) {
    case 'gov_tax':
    case 'gov_regiment':
      if (crownIsPresident(s, pres)) key = `${event}:${pres}` // once per turn per Presidency
      break
    case 'gov_ship':
      if (crownIsPresident(s, pres)) key = `${event}:${pres}:${nextSeq(g)}`
      break
    case 'deploy_success':
      key = `${event}:${pres}:${nextSeq(g)}`
      break
    case 'alliance_consent': {
      const cmd = getSub(g).cmd
      if (s.armies[pres].commander === s.crown!.seat && presidentHolder(s, pres) === player && !(readMemo(s).paidAlliance[pres] ?? []).includes(player)) key = `${event}:${pres}:${cmd?.asked ?? 0}`
      break
    }
    case 'crown_writers':
      key = `${event}:${pres}`
      break
    default:
      break
  }
  if (key === null) return
  openFavorWindow(g, REWARD, { key, data: { event, ...data } })
  takeMods(g, REWARD)
}

// ───────────────────────────── blackmail: the Crown never plays its facedown cards ─────────────────────────────
// (Handbook p2: "Any Crown blackmail cards are kept facedown": it passes on every offer to play one.)
const never = (type: string, extra: Record<string, unknown> = {}) => (c: CrownCtx): Action => c.options.find((a) => a.type === type) ?? { type, player: c.seat, ...extra }
registerCrownPolicy('cards_reroll_offer', never('pass_reroll'))
if (!CROWN_POLICY.cards_fraud_offer) registerCrownPolicy('cards_fraud_offer', never('pass_fraud'))
if (!CROWN_POLICY.cards_cancel_offer) registerCrownPolicy('cards_cancel_offer', never('cancel_blackmail', { cancel: false }))
