// Crown as Governor (Crown Handbook p10): Administer (required dice, result by climate) and Trade in China (p13, Crown as Superintendent).
import type { FavorCtx } from './favors.js'
import { registerFavors, setMod } from './favors.js'
import { registerCrownPolicy } from './registry.js'
import type { GameState, Presidency } from '../types.js'
import { addAdj, adjOf, adminRequiredDice, chinaRequiredDice, clampDice, climateOf, crownIsPresident } from './pres_util.js'

// ───────────────────────────── Administer ─────────────────────────────
const adminKey = (region: string): string => `admin:${region}`
export const adminDice = (s: GameState, region: string): number => clampDice(adminRequiredDice(s) + adjOf(s, adminKey(region)))

/** "Crown will repeat the Administer action as many times as possible, decreasing the dice pool after each roll, as long as they can roll at least the required number of dice." */
registerCrownPolicy('pres_admin', (c) => {
  const { region, pool } = c.pending.data as { region: string; pool: number }
  const stop = c.options.find((a) => a.type === 'admin_stop')
  if (c.mods.stop) return stop
  return pool >= adminDice(c.s, region) ? c.options.find((a) => a.type === 'administer') : stop
})

type AdminResult = 'tax' | 'ship' | 'regiment'
/** Handbook p10: bull/stag Tax, lion Build Company Ship, bear/peacock Commission Regiment; an impossible result becomes Tax (always possible). */
export function adminDefaultResult(s: GameState, choices: string[]): AdminResult {
  const cl = climateOf(s)
  const want: AdminResult = cl <= 1 ? 'tax' : cl === 2 ? 'ship' : 'regiment'
  return want === 'tax' || choices.includes(want) ? want : 'tax'
}
/** Tax goes to the Crown Presidency (its President's treasury) first, otherwise the remainder goes to the Company Balance. */
const choiceOf = (s: GameState, pres: Presidency, r: AdminResult): string => (r === 'tax' ? (crownIsPresident(s, pres) ? 'tax_treasury' : 'tax_balance') : r)
registerCrownPolicy('pres_admin_choose', (c) => {
  const choices = c.pending.data.choices as string[]
  const pres = c.pending.data.pres as Presidency
  const forced = c.mods.result as AdminResult | undefined
  const r = forced && (forced === 'tax' || choices.includes(forced)) ? forced : adminDefaultResult(c.s, choices)
  const want = choiceOf(c.s, pres, r)
  return c.options.find((a) => a.type === 'admin_choice' && a.choice === want)
})

const regionOf = (c: FavorCtx): string => c.pending!.data.region as string
registerFavors([
  {
    id: 'gov_administer_dice_adjust', text: 'Increase or decrease the dice the Crown Governor requires to Administer by 1', cost: -1, windows: ['pres_admin'],
    params: (c) => [{ delta: 1 }, ...(adminDice(c.g.s, regionOf(c)) > 1 ? [{ delta: -1 }] : [])],
    apply: (c, _p, params) => addAdj(c.g, adminKey(regionOf(c)), params.delta as number),
  },
  {
    id: 'gov_no_administer', text: 'The Crown Governor takes no Administer actions', cost: -3, windows: ['pres_admin'], repeatable: false,
    apply: (c) => setMod(c, 'stop', true),
  },
  {
    id: 'gov_different_administer_result', text: 'Choose a different result for the Crown Governor\'s successful Administer', cost: -2, windows: ['pres_admin_choose'], repeatable: false,
    params(c) {
      const choices = c.pending!.data.choices as string[]
      const def = adminDefaultResult(c.g.s, choices)
      return (['tax', 'ship', 'regiment'] as AdminResult[]).filter((r) => r !== def && (r === 'tax' || choices.includes(r))).map((result) => ({ result }))
    },
    apply: (c, _p, params) => setMod(c, 'result', params.result),
  },
])

// ───────────────────────────── Trade in China ─────────────────────────────
export const chinaDice = (s: GameState): number => clampDice(chinaRequiredDice(s) + adjOf(s, 'china'))
/** "The Crown will roll as many dice as possible (all the ships there), so long as they can roll the required number of dice." */
registerCrownPolicy('ops_china_action', (c) => {
  const ships = c.pending.data.ships as number
  return ships >= chinaDice(c.s) ? c.options.find((a) => a.type === 'trade') : c.options.find((a) => a.type === 'pass')
})
registerFavors([
  {
    id: 'china_dice_adjust', text: 'Increase or decrease the dice the Crown Superintendent requires for Trade in China by 1', cost: -1, windows: ['ops_china_action'],
    params: (c) => [{ delta: 1 }, ...(chinaDice(c.g.s) > 1 ? [{ delta: -1 }] : [])],
    apply: (c, _p, params) => addAdj(c.g, 'china', params.delta as number),
  },
])
