# Beats for Company Operations (engine_ops)

Opt-in narration of Operation results (see `beats.md` for the mechanism). Code: `src/ops/*.ts` (emit calls only, same order of effects, same RNG use), helpers in `src/ops/ops_beats.ts`,
types in `src/beats.ts` (`OpInfo`, `Flow`, `OpTopic`, `BeatDataMap`), tests in `test/beats_ops.test.ts`.

## Money: `flows`
Every beat that moves money carries `data.flows: { from, to, amount, reason }[]` (amount > 0 integer). The snapshot of that beat already has the money moved, and **the change of every
tracked pot between the previous snapshot and this one equals the sum of the flows** (tested over 100 random games, including "nothing moved without a flow" in non-Crown games).
Tracked pots: `balance` (Company Balance), `player:<id>` (family cash), `office:<officeId>` (its treasury), `firm:<id>` (firm London + India money). Everything else is a source/sink for animation only:
`bank`, `debt`, `region:<id>` (loot, taxes), `order:<id>` (an order space: where order values come from). `payout` beats also repeat flows[0] as `from/to/amount/reason`.
`balanceBefore/balanceAfter` are present whenever the Balance moves.

### Reasons (flow.reason)
`trade_dice` (President treasury -> bank, in the `trade_roll`), `order_filled` (order -> balance, one `payout` per order, in placement order), `president_bonus` (bank -> President, or -> balance under Trade Regulations),
`writer_pay` (bank -> writer owner, or -> balance under Writer Graft Reform), `firm_bid` (firm -> bank, in the firm's `trade_roll`), `firm_order` (order -> firm, in each firm `trade_fill`),
`allocation` (balance -> office treasury, Chairman), `chairman_advance` / `court_consent` (a `debt` beat: debt -> balance 5), `lease_ship` / `fit_ship` / `buy_ship` (Manager of Shipping treasury -> bank, with `data.purchase`),
`alliance` (President treasury -> bank, `data.purchase.alliance`), `loot` (region -> each player; leftover `loot_to_bank`; or `loot` region -> balance under Treasure Reform), `governor_pay` (£1/£2 bank -> Governor),
`governor_tax` (region -> balance or President treasury, £2), `special_envoy` / `govern` (treasury -> bank, in the roll), `govern_pay`, `governor_general_base` (£3 per region, bank -> balance), `governor_general_tax`,
`china_trade` (bank -> balance) + `china_pay` (bank -> Superintendent), `foundry` / `shipbuilders` (enterprise powers paying a player after a regiment / ship).

## Beats (what the cinema sees, in order)
* **Trade (President)**: `trade_roll` {presidency, regions, spent, penalty, pool, dice[faces], ships, successes, initiative, success, result, flows} (a forced Mercantile reroll is a second `trade_roll` with `reroll:true`; catastrophe adds `op_effect office_lost`)
  -> per writer placed `trade_fill` {order, region, player (owner|null), token 'writer'|'filled', value, halved, n, of, by:'company'} (no money yet)
  -> when placing ends: one `payout order_filled` per placed order (Balance climbs), then `president_bonus`, then one `writer_pay` per writer.
* **Firms**: `trade_roll` {action:'firm_bid', player, pool=bid, successes, initiative, flows}; no ship / no bid: `op_effect firm_no_trade`; fills: one `trade_fill` {by:'firm', firm, flows: order -> firm} per order, then `op_effect firm_value` if the firm's Value rose.
* **Deploy**: `deploy_start` {pieces[{index,kind,owner?,id?,name?,dice}], grossDice, strength, pool} (pieces already exhausted) -> `deploy_roll` {dice, pool, strength, result} (forced reroll: `reroll:true`)
  -> `deploy_loss` {player, face, lost} per committed officer (a 6 removes the officer in that very snapshot) -> failure: `op_effect deploy_failed`; catastrophe: `op_effect commander_removed` {trophiesReturned}
  -> success: `payout loot` (one beat, flows to each player + `loot_to_bank`), `op_effect tower_removed` {towers, trophies}, `flags_removed`, `order_imposed` {opened[], unrestRemoved}, `region_controlled`.
  Each of the last four only appears when it changed something.
* **Alliances**: `payout alliance` (purchase {alliance,name,strength}); a refusal is `op_effect alliance_refused`.
* **Administer**: `administer_roll` {region, pool (dice rolled), poolLeft, dice, result} -> success: `payout governor_pay` (£1, £2 after a failed try), then after the choice: `op_effect ship_progress` {stage:'laid_down'|'launched'} /
  `regiment_commissioned` (+ `payout foundry`) / `payout governor_tax` (+ `op_effect unrest` on a repeated tax). Failure: `op_effect unrest` {changes:[{region,before,after}]}; catastrophe: `office_lost`.
* **Special Envoy / Governor General**: `trade_roll` {action:'special_envoy'} / `administer_roll` {action:'govern', sixes} (+ `unrest` effects for sixes / failure), choices `order_opened`, `china_opened`, `ship_placed`, `regiment_commissioned`,
  taxes as `payout governor_general_tax` + `unrest`. Transfers: `writer_moved`, `ship_moved`.
* **Chairman**: `debt` {before, after, delta, reason, cash flows debt -> balance 5}, `payout allocation`, `op_effect consent_vote` / `debt_refused`.
* **Shipping / Military / China**: `payout lease_ship|fit_ship|buy_ship`; `op_effect army_transfer|officer_assigned|commander_appointed`; China: `trade_roll {action:'china_trade'}` then `payout china_trade` and `china_pay`.

`op_effect` topics (data always has `topic`; `player`/`region`/`presidency` where they apply): see `OpTopic` in `src/beats.ts`. `actor` is the player most concerned.
New kinds added to `BeatKind` (group `operation`): `trade_fill`, `deploy_start`, `deploy_loss`, `op_effect`. New anchor kind: `order:<id>`.

## Changes to engine code (outcome-neutral)
* `trade.ts finishPlacement`: `addBalance` per placed order instead of once for the sum (so every order is its own moment). `fillFirm`: fills / adds India money order by order. `deploy.ts finishDeploy`: a lost officer leaves
  the Army inside the loss loop (the end state is identical). Everything else is added `g.beat`/`effect` calls placed after the mutation they describe.
* Logs are unchanged (same lines, same order).

## Known gaps
* The Crown automaton's own ops moves (`src/crown/*`: Crown Chairman allocation, Crown favors, Crown pres hooks) are not narrated; reconciliation is therefore only enforced for non-Crown games.
* `noteOfficeBonus` / Board of Control windows, Mercantile/Diplomatic window decisions, Hiring of a Superintendent after `china_opened` produce no beats of their own.
* If a reroll window follows a roll, the first roll beat already states its result; the forced reroll arrives as a second beat flagged `reroll:true` (the UI should show the first as superseded).
