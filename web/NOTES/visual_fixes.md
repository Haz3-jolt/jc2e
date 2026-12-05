# Table visual fixes (task: visual_fixes)

Files: `components/table/Hotspots.tsx`, `layers/hot_labels.ts` (new), `layers/offices_geom.ts`, `layers/map_logic.ts`, `layers/map_orders.tsx`, `layers/map_sea.tsx`, `layers/map_regions.tsx`, `layers/MapLayer.tsx`, `layers/TracksLayer.tsx`, `kit.tsx`, `styles/table.css`, `styles/table_map.css`, `test/table_visual_fixes.test.tsx` (+ edits in `table_map` / `table_offices` tests), `session.ts` (autosave, minimal).

## What changed (all checked in the browser, zoomed in, at 800x600 1:1 and at 1500 / 1920 / 820 / 390, light and dark)
1. **Offices**: the office card is now a header strip (title banner, 108x30; Military 92x28) at the top of its printed box, so it never covers the ghost coin stack / quill hand / fort. Treasury coins sit on the printed coin spot (`offices.*.treasury.spot`, unchanged), the holder stands bottom-left of the box (`holderSpot`, left of the coin art, below the banner), fatigue cubes lie in a row along the bottom edge (`boxFatigueSpots`). Governor cards, China overlay, Chairman tile unchanged. The hotspot / acting ring still frames the whole printed box.
2. **Hotspot labels**: font size = 13.5 CSS px / camera scale (`LABEL_PX`, `scaleOf(view)`), so they are the same size at any zoom; ring stroke scales too. `hot_labels.ts` (`placeLabels`, pure) picks a side per label (inside a big rect, else above / below / right / left; right-edge rings go left) so that no two labels and no label and another ring overlap on screen and it prefers to stay inside the camera window; a crowd with no free side keeps the label for hover / keyboard focus (class `at-hidden`; the aria-label always says it).
3. **Closed / Filled order tokens**: a 28 pt chip on the upper-right rim of the oval (half size), not covering the big printed value or the small export value; writers sit a little lower-left. (`CHIP_*` in map_logic.ts, shared with the elephant clearance.)
4. **Map pieces looked at zoomed**: towers / domes / capital flag / unrest cubes / loot tokens sit on their octagons and are fine; the Elephant was 86 pt and covered the printed crate and the Closed token: now 70 pt and `clearElephant` nudges it (ring search, keep-out list `keepOuts()`: domes, crates, loot, flag, governor, order ovals + chips) off whatever is printed there (worst remaining overlap 12 pt, Bombay -> Mysore); the dominated flag of Punjab no longer stands on the Army boxes (`flagSlot`, x >= 1356).
5. **Tracks**: pawns 60 pt (Standing, Debt, phase; track pitch 61) and 54 pt (Balance, Turn, Votes; pitch 54); family VP discs 44 pt, fan pitch 15. A pawn is now one track space tall.
6. **Ships in port + next event**: `PortPieces` (map_sea.tsx): ships whose location is `yard` or `firm:<owner>` lie as real ship tokens (family firm cube on the corner) in a small ruled "In port" box on the empty sea south of the W tray (our own placement, like the Debtors' Prison; 7x3 slots then `+n`). `NextEventPiece`: the painted back of the top Events tile (`tiles/tile_<id>_paint`, round, 38 pt) lies on clear land of the region the next event strikes (`NEXT_EVENT_SPOT`, found by a clearance search: off domes, crates, ovals, the unrest block, the printed name, the Elephant spot). Title: "The next event strikes <region>".
7. **China ships**: `seaPlan` already drops `kind: 'china'` tokens (so they were not on the E tray) and OfficesLayer draws them once on the China lane; now covered by a test (3 China ships: 3 tokens on the lane, 0 on E, E total excludes them).
8. **Autosave per tab** (session.ts): each tab writes `jc2e.save.v1.<tab id>` (id in sessionStorage) and also the shared last-game key `jc2e.save.v1`. `loadSavedGame(auto = booting)`: the automatic resume main.tsx does at page load (first microtask) reads only the tab's own save; the Setup "Continue saved game" button (later calls) loads the last game saved by any tab. `discardSavedGame` removes both. exportSave / importSave untouched. A fresh tab never auto-resumes another tab's game.

## Perf sanity (1500x900, 1758 game, bot plays 100 moves, one move per timer tick)
Median 7 ms per move including the render, p95 29 ms, max 66 ms; 689 DOM mutations in total (~7 per move); stage nodes 604 -> 708 (1272 in the page). No console errors.

## Dev handles
`window.__tbl = { session, ui }` (kit.tsx): the stores, for scripted checks (edit the state in place, then `__tbl.session.set({ state: { ...state } })` to re-render).

## Known gaps
- A hotspot label may still be cut by the camera edge when its ring is half off screen and every free side is taken (phone); hover shows it, the aria-label is always there.
- The "In port" box and the next-event tile are our own placements (the printed board has neither); In port shows 21 ships then `+n`.
- Elephant on the Bombay -> Mysore border ends ~70 pt off the line (the border is crowded with the Bombay crate and the Mysore dome).
- Office cards show the title strip only (the card portrait is the holder's family piece);
