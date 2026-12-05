# views_late

Files: `src/views/late.tsx` (registrations), `late_defend.tsx`, `late_econ.tsx`, `late_shared.tsx` (Recap, RevenuePreview, StandingTrack), `late_logic.ts` (pure helpers), `src/styles/views_late.css`, tests `test/late.test.tsx`, `test/late_play.test.tsx` (renders late decisions from real bot games).

## Built
- **events_defend**: attack header (strength breakdown: base + unrest x value), one-click "Defend with <cheapest set>" (regiments, then alliances, then officers), piece picker (toggle ready pieces; live strength meter; verdict text), alternative sufficient sets as chips, "if it holds / if it falls" consequences (trophies, officer rout, Governor, Standing drop incl. regions already lost, invader conquering, Elephant's March), Company-failure warning, Standing track. Several attacks on one Army are selectable; a selection only enables Confirm when it equals an engine option (region + piece set).
- **econ_dividends**: quick chips (none / Public Enthusiasm / max), slider over the engine's counts, who is paid, balance after, Standing preview (total > expectation).
- **econ_royal_protection**: expenses breakdown (RevenuePreview), shortfall, two cards (discard vs take loans) with Debt/Standing consequences, includes the follow-on missed Expectation.
- **econ_upkeep**: members on prizes, option cards sorted by VP lost (best preselected), cash left, VP loss.
- Every view starts with a collapsible "what happened" recap built from `state.log` for this turn/phase (falls back to `session.lastLog`), with "Player N" replaced by names.

## Decisions / gotchas
- Views never import engine *phase* modules (events_attack/revenue): they are circular with engine.ts and importing them from the UI broke handler registration in the browser bundle (MODULES had undefined entries). `unrestValue` and `companyExpenses` are mirrored in `late_logic.ts`.
- Views return a component element keyed by `pending.id` so local selection state resets between decisions.

## Known gaps
- Board click targets are not used for defence (clicking a region cannot choose a piece set); hovering an attack card sets `ui.hoverRegion`.
- The engine's own prompt text still says "Player 2" (shown in the decision header by Decision.tsx, not owned here).
- Light/dark was verified via tokens and a forced data-theme; OS-level colour-scheme emulation was not reliably applied by the pane.
