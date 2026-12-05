# Map, Armies, region dialog: real tokens (task: map_tokens)

Files: `components/Board.tsx`, `BoardParts.tsx`, `MapGlyphs.tsx`, `ArmiesPanel.tsx`, `RegionDetail.tsx`, NEW `components/Pieces.tsx`, `mapLayout.ts` (+`LOOT_OFF`), `styles/board.css`,
`views/pres_army.tsx` / `late_defend.tsx` (piece buttons only), NEW `scripts/assets/make_thumbs.py`, NEW `test/board_art.test.tsx`. Supersedes the "What the map shows" list in `board.md`.

## What is real art now
| Thing | Art |
|---|---|
| open order | the printed oval on `map.jpg` (no overlay at all, only an invisible hit area) |
| closed / filled order | `tokens/order_closed`, `tokens/order_filled` laid over the printed oval |
| writer on an order | `PieceDisc` (parchment disc ringed in the family colour) with `icons/icon_writer`; home port = `icons/icon_shipping` on a ring in the Presidency colour |
| ships in the sea trays | `tokens/ship_<slug>_fresh|_fatigued` (a small family-colour pip marks the owner: the print has none), `tokens/ship_company`, `tokens/ship_extra`; China office ship = company token with a brass underline; half-built ship = faded company token |
| Company control | `icons/icon_eic_seal` in the octagon, ringed in the Presidency colour + 3-letter tab; `tokens/control_<region>` oval beside it while the loot token is "on a Presidency" |
| loot | `tokens/loot_<region>` (the £ face) while available, `tokens/control_<region>` when `loot==='controlled'`, faded `tokens/loot_<region>_emblem` (face down) when spent; on a small parchment plinth so they read on the coloured regions. Positions: `mapLayout.LOOT_OFF` (clear of the printed export crates and order ovals; unit-tested) |
| unrest | `icons/icon_unrest_cube` |
| storms | `icons/storm_w|s|e` on a parchment disc with an oxblood dashed ring (over the printed cloud) |
| next event | painted face of the top tile (`tiles/tile_<id>_paint`) beside the region's dome with a NEXT tab; same tile in the Events-stack widget under the map; last resolved tile = `tiles/tile_<id>_event` (click = full size in the shared lightbox) |
| region emblems | `tiles/region_<r>_paint` in the region strip, tooltips and the dialog heading (click = full size) |
| Armies | the engraved Army banner cropped from `board/army_<pres>`, `tokens/regiment` (+`_back` = exhausted), `tokens/alliance_<id>` (+`_back`, greyed = not bought / used), officers/writers/commander as `PieceDisc` (icons officer, writer, commander, officer_in_training), commander's `tokens/trophy` x n, coins via `Coins` |
| Deploy / defence piece buttons | `PieceToken` (regiment / alliance token / officer disc), alliance buy cards carry the alliance token |
| Map key | rebuilt from the same tokens on a parchment plate |
Pieces with no print art are single-colour ink engravings with hatching (`EngraveDefs` patterns): towers (stacked courses with crenellations + door), the Elephant (hatched, oxblood cloth), empire flags.
No emoji remain in these files (an automated test checks the rendered HTML).

## Notes / decisions
- `Pieces.tsx` exports the reusable bits: `Pic` (manifest image at a width, correct aspect, thumbnail for small tiles), `ZoomPic`, `RegimentToken`, `AllianceToken`, `TrophyToken`, `OfficerPiece`, `WriterPiece`, `PieceToken(s, piece)`, `RegionEmblem`.
- `MapGlyphs.SvgArt` places any manifest image in the map SVG (`<image>`); `LootToken`, `UnrestCube`, `TowerStack`, `ElephantIcon`, `Pennant` use it. Everything falls back to the old drawn glyphs when an asset is missing.
- Thumbnails: tile faces are 420 px/60 KB; the widgets show them at 24..72 px, so `scripts/assets/make_thumbs.py` writes 128 px copies to `assets/tiles/t/` (300 KB total, not in the manifest; `Pic`/`SvgArt` map `tiles/x` -> `tiles/t/x` for widths <= 70 and fall back to the full file on error, same convention as `cards/t/`). The full art is used for zoom.
- The Armies panel is container-query responsive: one card per row with banner on the left when the column is >= 540 px, stacked cards (banner on top) when narrower (phone). Alliance exhausted/ready is still only `exhausted` in the engine (unbought OR spent), so faded = "not ready".
- Dark mode: tooltips and the map key are parchment plates in both themes (art is light); the region dialog keeps its themed surface and black icons get the global parchment tile from base.css.
- Not done / limits: the Elephant and tower are drawn, not extracted (no print art). Opened orders show only the printed oval; filled/closed tokens hide the printed value (it is in the tooltip, aria-label and the region dialog). Passed-law tokens (`tokens/passed_law`) have no place on the map or Armies panel and are not used here.
- Unrelated failure seen while testing: `test/early.test.tsx` "blackmail stays face-down until peeked" (another engineer's views in flux).
