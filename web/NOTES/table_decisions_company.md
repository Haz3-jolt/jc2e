# Money decisions on the board (task: decisions_company)

Principle: the numbers live on the printed board (debt/balance/standing pawns, office treasuries, sea zones, Army boxes); the decision panel keeps the prompt text and the keyboard/mobile controls.
A decision view turns its engine options + its local selection into **hotspots** (rings on the board) and a **ghost** (translucent pieces showing the uncommitted result). It never builds an action: a hotspot either maps to the engine option index or runs a local handler that selects/changes the view's local state; the commit is always an existing engine option.

## Files
| File | What |
|---|---|
| `src/components/table/ghost.ts` | the ghost store (`tableGhost`, `setGhost`, `clearGhost`, `useGhost`) and the CONTRACT for layer owners (below) |
| `src/styles/table_ghost.css` | `.t-ghost`, `.t-ghost-coin`, `.t-lifted` styles for ghost pieces |
| `src/views/table_targets.ts` | anchor-name helpers (`treasuryRect/Spot`, `debtAnchor`, `balanceAnchor`, `zoneAnchor`...), `useTableTargets(spec)` and the pure per-decision builders (`chairmanSpec`, `consentSpec`, `dividendSpec`, `royalSpec`, `spendSpec`, `shippingSpec`, `armySpec`, `taxDestSpec`) |
| `src/views/table_board.tsx` | `<BoardSpec spec/>`: mounts a spec from views that are plain functions (consent) |
| `src/ui.ts` (append) | `BoardTargets.anchorActions`: anchor -> local click handler returning true when handled |
| `src/components/table/Hotspots.tsx` (1 line) | click calls `anchorActions[name]()` first; if it does not return true it acts on the anchor's option as before |
| `src/components/table/layers/TracksLayer.tsx` (append) | `GhostPawns`: ghost red pawns (`ghost.pawn` / `ghost.pawns`) |
| views edited | `ops_chairman.tsx`, `ops_ships.tsx`, `ops_trade.tsx`, `pres_trade.tsx`, `late_econ.tsx` (small, local) |
| `test/table_decisions_company.test.tsx` | 23 tests: anchors exist on the board, map to options or have handlers, clicks drive the local state, the Balance-pawn "pay out" plays the allocation through the engine, ghost pawns render |

## Ghost contract (for OfficesLayer / any layer) — `components/table/ghost.ts`
`useGhost()` returns `{ coins, spend?, pawn?, pawns? }` (all optional except `coins`), keyed by ANCHOR NAME from `boardLayout.allAnchors()`:
* `coins['offices.president_madras.treasury.spot'] = 2`: draw 2 translucent coins (`.t-ghost-coin`, opacity ~.6) on top of / beside the real coin stack, plus an Ink `+2`.
* `spend['offices.manager_of_shipping.treasury.spot'] = 3`: the top 3 coins of the real stack are about to leave (pres_trade_spend, envoy, govern, shipping): draw them lifted/faded (`.t-lifted`).
* `pawn` / `pawns`: ghost red pawns on `debt` / `balance` / `standing` track spaces — implemented in `TracksLayer.tsx`.
The store is cleared whenever a decision view unmounts.

## What is on the board per decision
| Decision | Hotspots (rings) | Ghost |
|---|---|---|
| `ops_chairman_action` | Debt track: the space ahead of the pawn = seek debt ("Borrow +£5" / "Ask the Court +£5"). Each office treasury box that can receive money: click = put a £1 coin in the plan (when the whole Balance is placed, click = take one back). Balance pawn (when the plan is complete): "Pay out £N and finish" (plays the allocations then `done`); with nothing to allocate, the Balance pawn = Finish | coins on each treasury, a ghost Balance pawn at the remainder |
| `ops_chairman_consent` | Debt track: space ahead = consent, pawn's own space = refuse | — |
| `econ_dividends` | one ring per offered dividend count on the Balance track (where the Balance pawn would land); first click selects (ghost), click on the selected one pays. The pawn's own space = no dividends | ghost Balance pawn (+ ghost Standing pawn when Public Enthusiasm) |
| `econ_royal_protection` | Debt track: pawn's space = discard Royal Protection, the space N ahead = take N loans (first click selects, second confirms) | ghost Balance pawn at 0, ghost Debt pawn and Standing pawn for the selected outcome |
| `ops_shipping_action` | the three sea-zone trays (and nothing else) for the selected ship purchase | cost lifted off the Shipping treasury |
| `ops_director_action`, `ops_gg_action` | the treasury box of the Director of Trade / Governor General (same printed box): click = take another coin (wraps) | the chosen amount lifted off the treasury |
| `pres_trade_spend` | the President's treasury box: click = take another coin | the chosen amount lifted off that President's treasury |
| `ops_gg_choice` | ship: sea zones; regiment: Army boxes; tax: the Balance pawn / each office treasury picks where the £2 goes, regions stay map targets (old-style `regions`) | ghost +£2 on the destination (ghost Balance pawn or ghost coins) |

The camera frames the relevant part via `focus` (Debt track + treasuries, the Balance track, the office card + treasury, the sea trays).

## Gaps
* `firms_dividend`, `firms_consent`, `firms_emergency`: firm treasuries (India / London) are on the family mats, which the table does not draw; there is nothing on the printed board to point at, so those views are unchanged.
* Ghost coins (`coins`, `spend`) are drawn by whoever owns `OfficesLayer`; until that layer reads `useGhost()` only the hotspots, the labels and the ghost pawns show (see the final report for the state at hand-over).
* Chairman allocation adds £1 per click (the panel slider remains for big amounts).
* Browser verification: see the report; the shared Browser pane had no free tab slot.
