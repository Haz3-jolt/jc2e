# Independent verification of the cards extraction

Verified all 326 files in `web/assets/cards/` (manifest `web/assets/manifest.cards.json`).

## How
- `scripts/assets/verify_cards_sheets.py` builds contact sheets from the OUTPUT webp files (annotated with manifest key) into `/private/tmp/claude-501/jc2e/contact/verify_cards_*.png`. All 26 sheets were inspected, plus a full-resolution spot check.
- `scripts/assets/verify_cards_sources.py` re-renders each manifest `source` rect fresh from the PDF (applying the stated rotation) and compares it to the output (blurred diff); 0 of 326 mismatches, so every `source` string is honest.
- Printed text on every card was compared with the engine data: law/bm/spouse/ent card titles and order, office dice pools (governor order), failure card names, AI numbers 1-10 and their back strips (mirrored-column pairing checked against the PDF page), all 54 setup cards against `setup_cards.json` items (cash amounts, offices, ships), 22 ship names, 5 promise kinds x 6 families (front text + clarification back + colour), 24 firm cards, 17 office backs (hiring numbers match `OFFICE_DEFS.order`).
- Programmatic checks: every manifest path exists, w/h match the files, no orphan files, alpha corners transparent and edge midpoints opaque, no dark/grey guide-line ring on any edge (edge-vs-inner colour test), no duplicate files, sizes 14-151 KB (17.2 MB total), every non-empty cell of the 4 PDFs is either extracted or an identical duplicate (luxury x16, workshop x20, backs), every engine id (PRESTIGE, BLACKMAIL, LAWS, OFFICE_DEFS, SETUP_CARDS, SHIP_NAMES, FAILURE_CARDS, PROMISE_KINDS, scenarios) resolves to a file.

## Visual findings
No wrong labels, no mirrored/rotated crops, no neighbour bleed, no cut lines / crop marks / sheet captions, no clipped edges found. (No cyan cut lines exist in the card PDFs; grey print-guide rectangles were cropped inside.)

## Fixed (manifest only; images unchanged, bridge/mini scripts did not need re-running)
1. `by_engine_id.shared` contained a prose `note` string that is not a file key -> moved to `groups.note`; `cards_manifest.py` now asserts every by_engine_id value is a manifest key.
2. `by_engine_id.back_of` lacked `luxury` and `workshop` -> added (`back_luxury`, `back_workshop_invested`).
3. Engine data JSON uses office id `superintendent_trade_china` while the engine code uses `superintendent_china` -> alias added to `by_engine_id.office`.

## Notes / remaining gaps
- Shipyard card "backs" (`back_ship_*`) are the same shipyard face (double-sided print), so they duplicate the fronts; harmless, 22 extra files.
- ALLIANCES and EVENT_TILES are not on the card PDFs; alliance tokens exist in `assets/tokens/` (manifest.tokens.json), event tiles in `assets/tiles/` (other tasks, not re-verified here).
- Luxury/workshop: one file shared by all copies; the three Rotten Boroughs have individual files.
- Setup cards are 517x789 (slightly different aspect than Bridge 520x813 cards) because they come from the Mini grid.
- Nothing missing for cards.
