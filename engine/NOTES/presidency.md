# Presidency module notes (ops/presidency.ts, trade.ts, deploy.ts, administer.ts, region_control.ts, pres_common.ts)

## Pending kinds
`pres_next` (President, or Chairman if the office is vacant: pick Commander / Governor / Trade / finish), `pres_trade_regions`, `pres_trade_spend`,
`pres_trade_tie`, `pres_trade_place`, `pres_alliance` (Commander), `pres_alliance_consent` (President), `pres_deploy` (target), `pres_deploy_pieces`,
`pres_admin` (roll or stop), `pres_admin_choose`. Positions that have nothing legal to do (no fundable alliance and no feasible Deploy target) are skipped
silently; a single remaining position with no Trade available is started automatically. "Finish" is offered only when no Commander/Governor can act.

## State
`ctx.sub` holds per-unit scratch. `ext.presidency` = `{turn, fills, firms, govOrder}`: per-turn record of who filled each order (Company/firms, needed for the
half-value rule), each firm's revealed bid result (`init`, `resolved`), and the Governors' order of formation. It resets itself when `s.turn` changes.
`FirmState.tradeInitiative` is set at bid time (null = failed/no trade); `firm.london -= bid` happens at reveal (the firms module must NOT also deduct it when the
strategy is chosen; if it does, the bid will be charged twice). Value marker advances floor(£added/6) per trade.

## Assumptions / ambiguities
* Home region counts as "a region associated with the Presidency" for Deploy targeting even while not Company-controlled (otherwise a fresh Presidency could only attack its home).
* The "small number" on orders (rules p7, deregulation) is not used: both the Company and firms earn the large value (p41 worked example agrees).
* Firms may not fill orders in another President's home region (Home Region Privileges is applied to firms too). Firms choose their orders automatically: the
  exhaustive best-value connected set of up to ships+1 orders from the strategy's home port (the manager is not asked).
* Ties in initiative: if the President trades successfully, all unresolved firms for that Presidency plus the President are queued by initiative; a tie group is
  resolved by a `pres_trade_tie` decision of the President. When the President does not trade (vacant/failed/declined/catastrophe), firms fill after all positions
  acted, ties by Chairman marker clockwise (automatic). A firm that rolled but has not filled when the President trades fills at its initiative position.
* Which writer (owner) is placed: the first in the Presidency's writer box unless the `trade_place` action carries `writer: <player>` (accepted, not enumerated in options()).
  A filled-order token is used when the box is empty. The "Presidency divider" of the Association of Writers is not modelled (writers carry `{player, presidency}`).
* Trade availability: requires a President, ≥1 ship in the sea zone, open fillable home port, and treasury ≥ dice cost; region sets are enumerated exhaustively
  (≤32). A declared region must contain an order reachable (through declared regions) within `ships` writers. Dice ≥1 is required (no hopeless zero-dice trades).
* Writer/President payments: President £1 per order filled (to Balance under Trade Regulations); each writer £1 (+£1 Writer Privileges; Balance under Writer Graft Reform).
  The Chairman acting for a vacant President never takes the President bonus (there is no Trade).
* Deploy needs net dice ≥1 (no dead actions). Loss check removes an exhausted officer of the owner who rolled the 6 (the participating one). A Commander is only
  asked to Deploy when feasible. Loot minimum (officers survived + 1) applies also to Company-controlled targets. Treasure Reform: the base loot (no minimum, no
  payouts) goes to the Company Balance. Alliance purchase is proposed by the Commander and consented by the President; a refusal blocks that alliance for the turn.
  When the Commander and the President are the same player consent is automatic.
* Catastrophic Deploy: half (round up) of the Commander's trophies returned, `armies[pres].commander = null` (Commander returned to supply).
* Administer: first roll has no "previous roll" so pays £1; Zamindar Taxes gives +1 die and 2 unrest on a failed roll; a catastrophe adds unrest and then vacates the Governor to supply.
  Tax to the President's treasury goes to the office treasury even when the President is vacant. Company ship pool uses the shared 14-token pool (incl. China ships, partly-built ships).
* Governors only exist while no Governor General is in play (offices not inPlay are skipped).

## Not implemented / for other modules
* (Superseded by the Review below: the Mercantile/Diplomatic Connection windows, officeholder-bonus ledger and Foundry hooks of the cards module are now called from here.)
* The Refresh step (upkeep/econ) must clear `orders[*].filled`, writers on orders (return to the Presidency's box), and exhausted flags.
* Region Loss (events) should clear `buildingShip`/Governor as per p29; invariants added: closed order holds no writer/filled token; controlled region has a Presidency.
* Fuzz: other modules' failures seen transiently (cards: `Cannot read properties of undefined (reading 'cards')` in hiring_pick / cards_fraud_offer) are not from pres_ kinds.

## Review (independent rules audit, pp20-24, 29/33 context, 40-41, 6-7)
Audited line by line against the rulebook lists (Trade steps/sidebars, Commander/alliances/Deploy/loot/trophies/governorship, Administer, firm bids/initiative/half value, vacant President) and the printed
examples (p21, p22-23, p24, p41). Numbers, dice, orders of operation and the worked examples were already correct; the deviations found were integration gaps with the cards module's
contracts (`phases/contracts.ts`), one who-decides gap and one cleanup nit. Fixed:
1. **Mercantile Connection ignored** (blackmail: "force a President or firm to reroll any Trade roll with half as many dice"). The President's Trade check (`pres_trade_spend`) now stops in a new `resolve`
   stage: `offerReroll(g,'trade',President,dice)` is called, the roll's consequences (catastrophe/failure/success, initiative) are applied only after the window closes, and a forced reroll
   (`takeRerollOutcome`) replaces the original result. Firm bid rolls are now resumable (`sub.fb`, `startFirmBids`/`advanceFirmBids`) and offer the same window per firm (actor = firm manager, dice = the bid).
2. **Diplomatic Connection ignored** (Deploy reroll with half dice). `resolveDeploy` was split into `startDeploy` (exhaust pieces, roll the check, store `cmd.dep`) and `finishDeploy` (after the window:
   forced reroll, loss checks, then loot/catastrophe). Dice offered = dice after the strength penalty; zero dice = failure (rollCheck(0)).
3. **Officeholder-bonus promise ledger never fed** (`noteOfficeBonus`/`dropOfficeBonus`): the President's £1-per-order bonus (not when Trade Regulations sends it to the Balance) and each successful
   Governor payout are recorded; a catastrophic failure drops the bonus.
4. **Foundry** (prestige enterprise: "a regiment is added to an Army -> £1") was not triggered by Administer's Commission Regiment: `onRegimentAdded` is now called.
5. **Who places which writer**: the President now chooses whose writer to place (`trade_place` accepts and options() enumerates `writer`) whenever some writers will stay in the box (more writers than
   ships left to place); when every box writer will be placed anyway the default (box order) is used and a single candidate is still auto-placed. Previously the first writer in the box was always used.
6. Elephant Redirect on Deploy is only performed for a region that was actually invaded (not Company-controlled beforehand).
Tests added (test/presidency.test.ts, "review:"): Mercantile on President (forced catastrophe; pass keeps the roll) and on a firm; Diplomatic Connection; bonus ledger + Foundry; writer choice; the random
stress test now also deals the reroll cards and walks through `cards_reroll_offer`.
Checked and left as is (assumptions): firms are also barred from other Presidents' home regions (rule text says "President"); firms choose their orders automatically (best-value connected set);
small order values are not used (p41 example uses the large values); Shipbuilders applies only to the Manager of Shipping, so Governors building ships do not trigger it; Treasure Reform sends the base loot
(no loot minimum) to the Balance; Governor loss check removes the exhausted officer that rolled the 6.
Not modelled: Presidency dividers (Association of Writers) - the writer's `presidency` field keeps affiliation for Refresh.
