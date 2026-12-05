# Table map layer (task: table_map)

Files: `src/components/table/layers/MapLayer.tsx` (+ `map_regions.tsx`, `map_orders.tsx`, `map_sea.tsx`, `map_hot.tsx`, `map_logic.ts`), `src/styles/table_map.css`, `test/table_map.test.tsx`.

## On the board (every one is a piece at a `boardLayout` anchor)
- Region octagon (`DOME_POS`): `Dome` piece with `tower` levels (cap 6 + Ink number beyond), standing on its base, grows upward (kept inside the board edge). Capital: the starred flag stands on the dome. Dominated region: short `Flag` at `FLAG_POS`. Company-controlled region: nothing on the octagon (the printed Company seal shows).
- Unrest: orange `Cube` (kind unrest) on `UNREST_SPOTS[r]`, up to 8, then an Ink `+n`.
- `LOOT_POS`: loot token (`tokens/loot_<r>`), control token (`tokens/control_<r>`, state `controlled`: formGovernorship), spent loot (`tokens/loot_<r>_emblem`). Same semantics as mapState.
- Half-built Company ship (`buildingShip`): the `ship_company` token cut in half at `buildingSlot(r)` (per-region offsets in map_logic.ts).
- Orders (`ORDER_POS`): open = the printed oval; closed / filled = `tokens/order_closed|order_filled` at `ORDER_TOKEN_SIZE`; writer = `FamilyPiece` of the writer's family on the lower-left of the oval (title names player and Presidency).
- Sea: ships on `seaZones[z].ships` slots (`zoneShips`: named family ships fresh/fatigued with a small family firm cube, red Company ships, black leased Extra ships); overflow shows an Ink `+n` in the last slot. Storm die (`Die kind=storm`, zone letter) on the printed storm cloud for every zone in `stormZones(s)` (read from the log, as the old board did).
- Elephant: `Elephant` piece at `ELEPHANT_SPOT[region]` (rebellion looming), or on the region border toward the faced region (`elephantPlacement`: walks the line between the two spots to the outline), facing left/right.

## Not here (other layers)
Governors (card crop under the dome), the China lane (office overlay, its ships and holder) and `targets.offices` rings are drawn by `OfficesLayer`; armies/alliances by `ArmiesLayer`.

## Interaction
- Every region has an invisible polygon (`REGION_POLY`) with a `<title>` tooltip (what is there, in words) and focus ring; pieces have titles too. A click on a region or any of its pieces/orders opens `ui.openModal({kind:'region', id})` unless the decision names that region.
- Decision targets: `targets.regions` -> the region outline pulses (polygon, click = `act(options[idx])`); `targets.orders` -> ring at the oval; `targets.zones` -> ring on the tray (`china` -> `china.rect`). All keyboard-operable (buttons / role=button polygons).
- Camera: when targets name orders/regions/zones and no `focus`/`anchors`, the layer calls `focusRect` on their bounding box (the Table does this itself for `focus`/`anchors`).
- Pan/drag: Table suppresses the click when the pointer moved.

## Verification and gaps
- Verified with `test/table_map.test.tsx` (geometry + renderToString of all fixtures: anchors of cubes, stacks, loot, flags, orders, writers, ships, storm die, elephant, building ship, hotspots) and by compositing the real token art onto `board/table.webp` at the computed positions (placement and clearance of tokens vs printed ovals/crates checked in an offline overlay).
- NOT checked in a live browser: the shared Browser pane had no free tab (cap reached) and headless Firefox is blocked by the sandbox. Check visually: Dome/Flag/Cube/FamilyPiece pieces at fit zoom (tower stack height of 4-6 levels vs neighbouring ovals), writer piece overlap with the printed value, half-built ship slots.
- Gaps: the next-event region (back of the top event tile) is not shown on the map; ships in `yard` / `firm:<id>` locations are not on the map (they are on the shipyard cards); loot value of a region is on the loot token art itself; presidency of a controlled region is only in the tooltip.
