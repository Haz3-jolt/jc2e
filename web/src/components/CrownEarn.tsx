// "Earn promise cubes here": the blue (+N) favors a human earns automatically by serving the Crown in an office (Crown Handbook p4-9, 11-13).
// They are never offered as a choice, so without a hint a player only learns about them from the "Favors earned" log line afterwards.
// The wording and the amounts come from the engine's own favor registry (climate-dependent amounts included).
import { climateRow } from '../../../engine/src/data/crown.js'
import { FAVORS } from '../../../engine/src/crown/favors.js'
import type { GameState, PlayerId } from '../../../engine/src/types.js'
import { favorCtx } from '../views/crown_util.js'
import '../styles/views_fcc.css'

interface Reward { id: string; /** friendlier wording than the registry's, when the registry's is cryptic */ text?: (s: GameState) => string; applies?: (climate: number) => boolean; note?: string }

const LION_UP = (c: number) => c >= 2
const UP_TO_LION = (c: number) => c <= 2

const REWARDS: Record<string, Reward[]> = {
  ops_chairman_action: [{ id: 'rw_chairman_allocate_crown_office', text: (s) => `Allocate £${minAllocation(s)} or more to a single office that the Crown holds` }],
  ops_director_action: [{ id: 'rw_dot_open_order_crown_home' }, { id: 'rw_dot_balanced' }],
  ops_director_envoy: [{ id: 'rw_dot_open_order_crown_home' }],
  ops_director_transfer: [{ id: 'rw_dot_balanced' }],
  ops_gg_action: [{ id: 'rw_gg_money_to_crown_office' }, { id: 'rw_gg_regiment_crown_army' }, { id: 'rw_gg_ship_crown_sea' }],
  ops_gg_choice: [{ id: 'rw_gg_money_to_crown_office' }, { id: 'rw_gg_regiment_crown_army' }, { id: 'rw_gg_ship_crown_sea' }],
  ops_shipping_action: [{ id: 'rw_ms_fit_crown_ship' }, { id: 'rw_ms_place_crown_zone' }],
  ops_military_assign: [{ id: 'rw_mil_crown_commander' }],
  ops_military_commander: [{ id: 'rw_mil_crown_commander' }],
  ops_military_transfer: [{ id: 'rw_mil_crown_commander' }],
  pres_admin: [{ id: 'gov_tax_to_crown_presidency', note: 'once per turn per Presidency' }, { id: 'gov_move_company_ship_to_crown_sea' }, { id: 'gov_commission_regiment_crown_army', note: 'once per turn per Presidency' }],
  pres_admin_choose: [{ id: 'gov_tax_to_crown_presidency' }, { id: 'gov_move_company_ship_to_crown_sea' }, { id: 'gov_commission_regiment_crown_army' }],
  pres_deploy: [
    { id: 'cmd_deploy_non_company_crown_officers', applies: LION_UP, note: 'Lion, Bear and Peacock climates only' },
    { id: 'cmd_deploy_company_region_crown_writer', applies: UP_TO_LION, note: 'Bull, Stag and Lion climates only' },
  ],
  pres_deploy_pieces: [
    { id: 'cmd_deploy_non_company_crown_officers', applies: LION_UP, note: 'Lion, Bear and Peacock climates only' },
    { id: 'cmd_deploy_company_region_crown_writer', applies: UP_TO_LION, note: 'Bull, Stag and Lion climates only' },
  ],
  pres_alliance_consent: [{ id: 'cmd_give_consent_unpaid', note: 'when the Crown asks to buy an alliance in your Presidency and you did not ask it to pay' }],
  pres_trade_place: [{ id: 'pres_place_crown_writers', text: () => 'Place Crown writers on the orders you fill (+1 cube for each)' }],
}

function minAllocation(s: GameState): number {
  try {
    return climateRow<Record<string, number>>('chairman_allocate_balance_player_chairman', s.crown!.climate)['minimum_allocation_gbp_to_a_crown_office_for_+1'] ?? 3
  } catch {
    return 3
  }
}

/** The earnable rewards that apply to this decision in the current climate: [{text, n, note}]. */
export function earnableRewards(s: GameState, kind: string, player: PlayerId | null): { text: string; n: number; note?: string }[] {
  const cr = s.crown
  if (!cr || player === null || !cr.humans.includes(player)) return []
  const out: { text: string; n: number; note?: string }[] = []
  for (const r of REWARDS[kind] ?? []) {
    const f = FAVORS[r.id]
    if (!f) continue
    if (r.applies && !r.applies(cr.climate)) continue
    let n = f.cost
    if (f.cubes && r.id !== 'pres_place_crown_writers') {
      try {
        n = f.cubes(favorCtx(s, 'ops_reward', {}, null), player, {})
      } catch {
        n = f.cost
      }
    }
    if (!Number.isFinite(n) || n <= 0) continue
    out.push({ text: r.text ? r.text(s) : f.text, n, note: r.note })
  }
  return out
}

export function CrownEarn(p: { state: GameState; kind: string; player: PlayerId | null }) {
  const list = earnableRewards(p.state, p.kind, p.player)
  const crownCubes = p.state.crown?.cubes.crown ?? 0
  if (!list.length) return null
  return (
    <div class="crown-earn" role="note">
      <b class="caps">Serve the Crown, earn promise cubes</b>
      <ul>
        {list.map((r) => (
          <li key={r.text}>
            <span class="n">+{r.n}</span> {r.text}
            {r.note ? <span class="muted"> ({r.note})</span> : null}
          </li>
        ))}
      </ul>
      <span class="small muted">Paid automatically, out of the Crown's {crownCubes} cube{crownCubes === 1 ? '' : 's'}; it cannot pay more than it holds.</span>
    </div>
  )
}
