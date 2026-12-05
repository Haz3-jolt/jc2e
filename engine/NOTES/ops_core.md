# ops_core notes (Chairman, Director of Trade / Governor General, Manager of Shipping, Military Affairs, China)

Pending kinds: `ops_chairman_action`, `ops_chairman_consent`, `ops_director_action`, `ops_director_envoy`, `ops_director_transfer`,
`ops_gg_action`, `ops_gg_choice`, `ops_shipping_action`, `ops_military_transfer`, `ops_military_assign`, `ops_military_commander`, `ops_china_action`.
Action shapes are documented in the header comment of each `src/ops/*.ts` file. Shared helpers: `src/ops/ops_helpers.ts`.

## Assumptions
* Chairman: `done` only when Balance is 0 (or no office can receive cash). Debt and allocation interleave freely. 3 free advances per turn;
  each extra advance asks the other shareholders clockwise (Chairman's own shares count as consenting) until >half of all shares consent
  (granted) or consent becomes impossible (denied). After a denial no further advance is offered this turn. Allocation targets: offices in play with a
  treasury (incl. vacant ones, GG instead of DoT when the GG exists); China has no treasury.
* Ships: the 14 double-sided tokens are one pool (extra + Company + China-office ships + partly built ships (`buildingShip`)); new invariant checks <= 14.
  Company ships may be bought/built into China only after the office exists. China-office ship count is a plain number, so only **Company** ships may be
  moved to/from China by Director transfers (player ships and extra ships cannot; extra ships would otherwise never return at Refresh).
* Manager of Shipping may keep spending below £2 (rule only says "at most £2 remaining"); auto-finishes if above £2 but nothing is possible.
  "Buy Company ship" is illegal while any *owned* shipyard still holds its unfitted ship.
* Director transfers: writer = pick owner + from/to Presidency box (not writers on orders); ship = `kind` player/extra/company + from/to sea zone.
* Governor General: does NOT take Special Envoy or transfers (the rules only give it Govern; ambiguity). Unrest from 6s is placed before
  the outcome is applied; catastrophic failure also places the "did not succeed" unrest, then the GG leaves. GG choices are made one per controlled region
  as separate decisions; Tax requires a different region each time (always satisfiable). `Shipbuilding`/`Regiment` are not offered when the token/regiment supply is empty.
  GG in play but vacant: the unit is skipped (no +£3).
* Military Affairs: a player's "total pieces" in an Army = their officers in the box + 1 if Commander. Regiments/alliances belong to nobody. A transferred
  piece becomes ready (exhausted=false); alliances cannot be transferred. When several players tie for most pieces the officeholder chooses; a single candidate is appointed automatically.
* China: trade is optional (`pass`); the check can be attempted once per turn; dice = ships in the office.
* `createChinaOffice` is now idempotent and logs. China hiring uses `beginHire` (hiring module); if that leaves the office vacant the China unit is skipped.

## Open questions / not done
* If Parliament's Envoy-to-China law or `enactGovernorGeneral` do not move the DoT treasury into `offices.governor_general`, the GG will start with 0 (parliament module responsibility).
* A refused Debt consent cannot be retried the same turn (to avoid infinite loops); real tables could renegotiate.

## Review
Independent audit against rules p6-7, p15-19, p25-26, the Player Aid and the law/card texts. Core numbers, order of operations and the printed examples were
correct (debt +£5 x3 free then Court majority; Envoy dice/no penalty; two transfers; £2/£3/£5 shipping and "at most £2"; Military transfers/assign/commander
with ties; China once, £4/icon + £1/icon; GG +£3/region, Govern, one success, per-region choices, distinct unrest for Tax). Deviations found and fixed:
* Ship Subsidy law ignored: Manager of Shipping now fits for £2 when `law_ship_subsidy` has passed.
* Envoy to China law ignored: Trade in China is £5 (not £4) per export icon once `law_envoy_to_china` has passed.
* Zamindar Taxes ignored for the Governor General: +£3 on a successful Govern; a failed Govern places 2 unrest per Company region.
* Shipbuilders (£1 per extra/Company ship bought) and Foundry (£1 per regiment added) hooks were never called: now called on lease/buy and on GG regiment commissioning.
* Board of Control and Military Oversight windows (parliament_contracts) were never called by anyone. CROSS-MODULE one-block change in `phases/operation.ts`:
  after each unit finishes (flag `ctx.unitDone`, so the unit is not re-advanced) it calls `boardOfControlWindow(office)` and, after Military Affairs, `militaryOversightWindow`.
  Offices mapped: director -> GG or DoT, shipping, military, presidency:X -> president_X, china. (Governors/Commanders are not separate windows.)
Tests added (6) in test/ops_core.test.ts. Still open: `shipsInZoneWithChina` should be used by storms/expenses/events/laws (other modules); onRegimentAdded is also unused by Army Spending/Sepoy (law module).
