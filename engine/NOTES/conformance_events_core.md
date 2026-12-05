# Conformance audit: events_core (rules p28-30)

Tests: `test/conformance/events_core.test.ts` (ids EC-xx). Sources: Rules p28-30 (text + page images), Wood Manifest p4 (die net, rendered),
p31-33 only where they define the Cascade/Elephant interplay. Result legend: PASS / FIXED / AMBIGUOUS / MISSING / N/A.
Outcome of the audit: **no engine deviations found; no engine code changed.**

## The Storm Die
| id | clause | result |
|---|---|---|
| EC-01 | die faces: 2 with E storm, 1 with three storms, 3 with S storm, 2 with W storm, 4, 4 (die net image) | PASS |
| EC-02 | any rolled value gives one of those faces (zones rolled + number of tiles flipped observed via the real phase) | PASS |
| EC-03 | the storm die is rolled first, at the start of the phase, before ships and tiles | PASS |
| EC-04 | one zone rolled: a die for each ship in that sea zone only (other zones, shipyards untouched) | PASS |
| EC-05 | S and E faces likewise | PASS |
| EC-06 | three-storm face checks all three sea zones | PASS |
| EC-07 | 1-2 nothing (fatigue stays); 3-4 fatigue; fatigued + 3-4 sunk; 5-6 sunk; sunk ship returns to its yard unfatigued | PASS |
| EC-08 | Company and Extra ships never roll | PASS |
| EC-09 | blank (4) faces: no storms | PASS |
| EC-10 | storms are resolved before the events | PASS |
| EC-11 | a ship rolls once per storm check (ships are in one zone) | PASS |
| (p26/p41) | China-office ships count as East; firm ships use the strategy's zone, Hobnob immune | PASS (existing test/events.test.ts; China office holds only Company ships, which never roll) |

## Events in India
| id | clause | result |
|---|---|---|
| EC-12 | number of events = number on the face (2,3,2,1,4,4); phase then ends | PASS |
| EC-13 | each event flips one tile from the top of the draw stack, in order, to the discards | PASS |
| EC-14 | location = region pictured on the back of the new top tile (p28 Turmoil/Maratha example) | PASS |
| EC-15 | Turmoil closes only the northernmost open order (all 8 regions, then second-northernmost) | PASS |
| - | Shuffle / Windfall / Leader / Peace / Crisis / Foreign Invasion effects | N/A here (p31-33, other slice; existing events.test.ts) |
| - | stack empty when a location is needed: rulebook silent; engine reshuffles the discards (NOTES/events.md) | AMBIGUOUS, kept |

## Writer Loss
| id | clause | result |
|---|---|---|
| EC-16 | writer on a closed order returns to its owner's supply | PASS |
| EC-17 | filled-order token is flipped (closed token) instead | PASS |
| EC-18 | same through Cascade closures | PASS |
| EC-41 | same through Region Loss closure | PASS |

## Cascade
| id | clause | result |
|---|---|---|
| EC-19 | no Cascade while any order in the region is open | PASS |
| EC-20 | all closed: close all open orders connected (dotted links) to the region's orders | PASS |
| EC-21 | connected order already closed: close the northernmost open order of its region instead | PASS |
| EC-22 | every order of that region closed: additional Cascade (from that region) | PASS |
| EC-23 | each region Cascades at most once per tile (fully closed board terminates, one log line per region) | PASS |
| EC-24 | a region may be flooded by several Cascades yet overflows once: 20000 random boards x regions compared with an independent reference implementation of the rules text | PASS |
| EC-25 | the once-per-tile memory resets for the next tile | PASS |
| EC-27 | unconnected regions are never touched | PASS |
| - | Reading chosen: "connected order already closed" is judged per connected order in link order (engine) vs. a snapshot before closing (reference). Equivalent on this map in all 20000 sampled boards (only Bengal->Maratha has two links into one region). Dotted links inside one region are irrelevant (all its orders are closed when it cascades). | AMBIGUOUS, no behavioural difference |

## Region Loss (p29)
| id | clause | result |
|---|---|---|
| EC-28 | printed worked example reproduced: attack 3+2+3 = 8 vs Army 6, whole Army exhausted, trophies 3->1, Pink's die 1 stays / Yellow's 6 leaves, Governor + office returned, token back loot-down, orders closed, dome 1, Standing -1, new empire Maratha, Elephant to Maratha; step order in the log | PASS |
| EC-29 | threshold: 7 loses, exactly 8 holds, bigger Army: Commander chooses | PASS |
| EC-30 | example note: further attacks on other Company regions with unrest | PASS |
| EC-31 | step 1: half the Commander family's trophies rounded up (0..5 -> 0,1,1,2,2,3) | PASS |
| EC-32 | only that Commander's family loses trophies | PASS |
| EC-33 | Commander piece returns to supply | PASS |
| EC-34 | vacant Commander: nothing to tarnish | PASS |
| EC-35 | step 2: a die per officer (any family, ready or exhausted), removed on 6 only; regiments/alliances do not roll | PASS |
| EC-36 | step 3: office back to unused, holder to supply, fatigue cleared | PASS |
| EC-37 | no Governor (Governor General in play): nothing eliminated | PASS |
| EC-38 | step 4: overlay, unrest, partly built Company ship removed; dome with 1 tower level | PASS |
| EC-39 | control token back loot-side down, no longer tied to the Presidency | PASS |
| EC-40 | flag of the invader placed for a successful Invasion Crisis | PASS |
| EC-41 | Invasion Crisis: every open order in the region closed | PASS |
| EC-42 | ... Cascade if all already closed | PASS |
| EC-43 | Rebellion loss (Leader): orders closed by default, no flag, no Imperial Ambitions | PASS |
| EC-44 | step 5: Standing -1, -2, -3 for the 1st, 2nd, 3rd region lost this turn | PASS |
| EC-45 | Company failure: rest of Events finishes, then Final Scoring | PASS |
| EC-63 | the counter restarts each turn | PASS |
| - | Foreign Invasion dome level (floor(roll/2)) is p33, other slice | N/A |

## Elephant's March (p30)
| id | clause | result |
|---|---|---|
| EC-46 | Company-controlled: centre of the region | PASS |
| EC-47 | dominated: on the border facing its sovereign (any shape). Non-adjacent capital (cannot occur: conquest is across a border): engine faces the first step of the shortest path | AMBIGUOUS, kept |
| EC-48 | sovereign: border of the tile's shape, facing across (p30 example Mysore circle -> Bombay; triangle, square) | PASS |
| EC-49 | all 8 regions x 3 shapes face a neighbour | PASS |
| EC-50 | capital of an empire is sovereign (uses the shape border) | PASS |
| EC-51 | facing a region dominated by the acting region: first clockwise region where this is not true (incl. wrap-around, two skips) | PASS |
| EC-52 | only the acting region's own dominated regions are skipped (others' empires, Company regions are valid) | PASS |
| EC-53 | fully formed empire: Elephant on the shape border, pointing at the capital | PASS |
| EC-57 | p30 worked example end to end: Crisis +3, top of stack Mysore, Elephant points across the circle into Bombay | PASS |
| EC-58 | shape used is the resolved tile's | PASS |
| EC-59 | March destination is the top-of-stack region regardless of where the Crisis happened | PASS |
| EC-60 | Imperial Ambitions: successful Invasion Crisis moves the Elephant to the capital, ignoring the top of stack | PASS |
| EC-61 | ... with neighbours already dominated skipped | PASS |
| EC-62 | failed Invasion: no Imperial Ambitions | PASS |
| - | physical Elephant/flag/token pieces, UI | N/A |
