# People decisions on the board (task: decisions_people)

Principle: a choice that is about a piece, a place or a person on the printed board is made by clicking that place on the board (a ring = hotspot). The decision panel keeps the prompt, the consequences and the old buttons (keyboard / phone). A hotspot never builds an action: it maps to the index of an ENGINE option, or runs a local handler that only changes the view's own selection (the commit is then an existing option).

## Files
| File | What |
|---|---|
| `src/views/people_targets.ts` | pure builders: (state, pending, options) -> hotspots. Anchor helpers (`officeHolderAnchor`, `writerAnchor`, `officerAnchor`, `regimentAnchor`, `shareAnchors`, `shipAnchor`, `returnAnchors`, `stockAnchor`, `prizeAnchor`, `powerAnchor`, `trackVotesAnchor`...), `STATIC_PLANS` (kinds whose targets need no local state), `specOf` (plan + local picks -> `TableSpec` for `useTableTargets`) |
| `src/views/people_targets_ui.tsx` | `<PeopleTargets/>` (mount in a view: publishes the static plan while mounted), `useGhostPreview(g)` |
| views edited (small, local) | `early_family.tsx` (`familyBoardSpec`), `early_hiring.tsx`, `early_london.tsx`, `parl_vote.tsx`, `parl_law.tsx`, `parl_misc.tsx` (`powerSwapSpec`, war ships / army, return picker), `pres_army.tsx`, `pres_gov.tsx`, `pres_trade.tsx`, `ops_military.tsx` (`transferSpec`), `cards_offers.tsx` |
| shared, append-only | `components/table/Hotspots.tsx` (label placement classes `below` / `left`, smaller ring `sm` for crowded slot rows), `styles/table.css` (see Fixes) |
| `test/table_decisions_people.test.tsx` | 202 tests: every view of every owned fixture renders, every anchor exists on the board and names an option (or has a local handler), per-decision placement tests |

## What is on the board per decision
| Decision | Rings (anchor) | Notes |
|---|---|---|
| `family_action` (enlist writer) | the three Presidency writers boxes `offices.president_<p>.writers.rect` | 2-writer bonus: first click = first writer, second click = bonus writer (local picks, then the engine pair) |
| `family_action` (seek share) | each free, affordable Stock Exchange oval `court.stock.<i>.center`, labelled with its price | click = the engine option of that slot |
| `family_action` (no piece left) | each prize that can give up a piece `prizes.<i>.rect`, "Lose N VP" | |
| `london_retire`, `econ_retire`, `firms_special_retire` | each prize you can afford `prizes.<i>.rect`, "£cost · N VP" | the discount toggle stays in the panel (picks the option with / without discounts) |
| `london_prestige` | the 1..3 cards of the London Season display `londonSeason.cards.<i>` ("Take") | discard stays in the panel |
| `hiring_pick` | office candidate: the office's holder spot (`offices.<id>.holder`, Governors `map.governor.<r>`, Governor General on the Director of Trade's box, China `china.holder`); writer: its slot in the Presidency writers box; officer: its Army slot (ready / exhausted exactly as ArmiesLayer draws it); officer in training: its slot in Military Affairs; Commander: the commander oval. Label = the owner's name | |
| `hiring_vote`, `hiring_fallback` | the candidate's Company shares (family pieces) in the Court: `court.slots.<k>`, `court.chairman` | |
| `hiring_consent`, `pres_alliance_consent`, `parl_mo_consent` | no placement; the camera frames the office / Army the question is about | consent buttons stay in the panel |
| `parl_vote` | Votes track spaces `tracks.votes.<n>` reachable with extra paid votes ("3 votes · £3") + a GHOST black pawn on the Support space the choice would give | local picks; the vote itself (support / oppose / abstain) stays in the panel |
| `parl_power_swap` | the Power tree markers `tracks.powerTree.<n>`: click two, the pair is the engine option; both carry the swap once chosen | |
| `parl_impeach_pick`, `cards_scandal_take` | the office cards (old-style `offices` target on the OfficesLayer, and the holder spot) | |
| `parl_boc` | the holder of the office on trial ("Remove") | |
| `parl_war_army` | the exact regiment / officer slot in its Army box | |
| `parl_war_ship` | the exact ship slot on its sea tray `seaZones.<z>.ships.<k>` (or the tray when the ship is in the overflow) | |
| `parl_mo_demote`, `parl_mo_appoint` | the commander oval; the officer's slot (Commander) | |
| `parl_tax_return`, `parl_window_return` | Company shares in the Court, the Chairman's share and family members on prizes: click = return it / keep it (local toggle; the "Return ..." button commits) | enterprises (ships, workshops, luxuries) lie on family mats, which the table does not draw, so they stay panel-only |
| `pres_next` | the Commander oval ("Commander acts"), the Presidency treasury ("Trade"), each Governor's spot ("Governor of X") | |
| `pres_alliance` | the printed alliance hexagon of each purchasable alliance `armies.<p>.alliances.<id>` | |
| `pres_admin_choose` | ship: the sea tray; regiment: the Army's ready half; £2 to the Company: the Balance track space it would reach; £2 to the treasury: the treasury | |
| `pres_admin` | no placement; the camera frames the Governor's dome | |
| `pres_trade_regions` | the nested region sets: a ring on each region's dome, "Trade in X only" on the home region, "Trade out to Y" further out (acts on the smallest set containing that region) | |
| `pres_trade_place` | the order ovals (old-style `orders` target on the MapLayer) | |
| `pres_trade_spend` | the President's treasury box: click = take another coin; the coins lift off the stack (`spend` ghost) | shared with decisions_company |
| `pres_deploy`, `pres_deploy_pieces` | the target region (old-style `regions`) / dome; ready pieces of the Army toggle (local), the dome deploys | |
| `ops_military_assign` | each Army box `armies.<p>.rect` | |
| `ops_military_commander` | the officer's slot in the Army ("Commander") | |
| `ops_military_transfer` | step 1: the movable piece in its Army slot (local); step 2: the destination Army boxes (engine options) | |

## Fixes in shared files (append-only)
* `styles/table.css`: the generic `.dot` class (a 9px muted dot in another stylesheet) came later than `.t-hot` at equal specificity and painted every round hotspot a solid khaki disc, hiding the piece under it. `.t-hot.dot` / `.t-hot.rect` now set their own translucent fill.
* Hotspot labels: neighbouring hotspots alternate label above / below (`below`), hotspots on the right edge (Votes track) print the label to the left (`left`), rings on crowded slot rows (ships, Army slots, writers, Court, prizes) are 40 px instead of 58 (`sm`).

## Tally of the 47 owned decision kinds (first state of the fixtures)
With board hotspots or a camera frame (30): cards_scandal_take, firms_special_retire (when you can afford a prize), hiring_consent, hiring_fallback, hiring_pick, hiring_vote, london_prestige, ops_military_assign, ops_military_commander, ops_military_transfer, parl_boc, parl_impeach_pick, parl_mo_appoint, parl_mo_consent, parl_mo_demote, parl_power_swap, parl_tax_return, parl_vote, parl_war_army, parl_war_ship, pres_admin, pres_admin_choose, pres_alliance, pres_alliance_consent, pres_deploy, pres_deploy_pieces, pres_next, pres_trade_place, pres_trade_regions, pres_trade_spend.
Board hotspots once the player has chosen / has the means (2): family_action (writer boxes, ovals, prizes), london_retire / econ_retire (prizes).
Panel only, nothing on the printed board answers the question (15): parl_policy (the Policy dial and the law on the floor are in the Tray, not on the board), parl_law, parl_old_ideas (law cards are in the Tray / deck), parl_special_call, parl_continue, parl_coalition, parl_fail_policy (yes / no or money offers), parl_window_return (only when a share or prize piece is among the items), pres_trade_tie (initiative order), cards_cancel_offer, cards_force_trade, cards_fraud_offer, cards_reroll_offer (negotiation offers: trade panel), setup_draft, crown_setup_keep (setup choices of cards in hand).

## Gaps
* Law cards, the Policy dial and the PM's family piece live in the Tray (not on the printed board), so law passing / policy picks have no board anchor.
* Enterprises (shipyards, workshops, luxuries) are on the family mats, not on the printed board: window tax returns for them stay in the panel.
* The `parl_vote` ghost pawn needs the ghost store (`components/table/ghost.ts`, `track: 'votes'`), drawn by `TracksLayer`.
* Verified in the Browser pane (own tab, 1500x900 light + dark, phone 375): hiring_pick, hiring_vote, family_action (share ovals, writer boxes), london_prestige, parl_vote, parl_power_swap, parl_war_ship, parl_tax_return, pres_next, pres_trade_regions, ops_military_transfer. Not clicked end to end in the browser: the commits are covered by the tests (hotspot -> engine option).
* Full vitest: `test/mobile.test.tsx` and `test/log_header_help.test.tsx` fail to load at the moment (`registerFavors is not a function` in `engine/src/crown/early_hiring.ts`, someone's in-flight engine work), everything else passes.
