# Card art extraction (task: cards)

Source: print-and-play PDFs in `assests/Cards` (CC BY-NC-SA 4.0, personal non-commercial).
Scripts (re-runnable, deterministic): `web/scripts/assets/cards_common.py` (helpers), `cards_bridge.py`, `cards_mini.py`, `cards_manifest.py` (merge -> `web/assets/manifest.cards.json`; part files `manifest.cards_{bridge,mini}.part.json`).
Run: `/private/tmp/claude-501/jc2e/venv/bin/python -I -W ignore <script>` (bridge/mini ~3 min each: WebP method 6).

## Method
- Card rects = the thin grey (0.58,0.59,0.60 / 0.5pt) print-guide rectangles (Bridge 3x3 grid 161.6x252.3pt, MiniEuro 4x4 grid 124.7x189.9pt). Page rendered at 300 dpi, cell cropped 0.35pt inside the guide, downscaled to 520px wide, rounded alpha corners (8pt radius). No cyan lines exist in the card PDFs.
- Backs: double-sided layout = same page and row, mirrored column (Bridge 2-c, Mini 3-c).
- Identification: Bridge fronts are a fixed sequence (printed card numbers 1-82, pocket guide, AI 1-10, commander card) matching the engine id order; every cell's printed text was checked against the engine name (0 mismatches). Mini cards identified by printed text (ship name, family + promise sentence, 'EARLY COMPANY/UNDER SIEGE/POST MONOPOLY' sequence, firm family + W/S/E/HOBNOB). Setup ids = order on sheet (12 base then 6 'Extra' per scenario, asserted vs the Extra marker).
- Orientation: shipyard/luxury/workshop/promise cards (fronts and backs) and office backs are printed sideways; rotated upright (landscape output). Everything else is portrait.
- All crops reviewed on contact sheets in /private/tmp/claude-501/jc2e/contact/cards/.

## Key map (files in web/assets/cards/, manifest.cards.json)
Fronts: `<blackmail id>` (bm_*), `<spouse/ent id>` (spouse_*, ent_*, three separate ent_rotten_borough_N), `<law id>` (law_*), `office_<OFFICE_DEFS id>` (office_chairman ... office_superintendent_china, office_governor_general, office_governor_<region>), `scenario_1710|1758|1813`, `failure_<id>` (6 incl. british_despots_of_india), `ai_01..10`, `ref_pocket_guide`, `ref_commander_actions`, `ship_<slug>` (22), `luxury` and `workshop` (shared by all 16/20 copies), `promise_<family>_<kind>` (6 families x 5 PROMISE_KINDS), `setup_<SETUP_CARDS id>` (54), `firm_<family>_<w|s|e|hobnob>` (24).
Families (named from the card text; engine has no family names): hastings (blue), benyon (pink), paxton (white), larkins (yellow), walsh (green), sykes (purple).
Backs: `back_blackmail`, `back_prestige`, `back_law`, `back_deregulation` (Debtor's Prison), `back_office_<id>` (17), `back_scenario_<1710|1758|1813>` (Situation in India), `back_failure`, `back_ai_01..10`, `back_ref_pocket_guide` (Steps of Region Loss), `back_ref_commander_actions` (Dividing Loot), `back_ship_<slug>` (22), `back_luxury`, `back_workshop_invested`, `back_promise_<family>_<kind>` (30, Timing and Clarifications), `back_setup_<scenario>` (3), `back_firm_<family>` (6).
Manifest: top-level `cards` {key: file,w,h,kind,side,source,alt,...}; `by_engine_id` {blackmail, prestige, law, office, scenario, failure, ai, ref, ship (name), setup, promise ("family:kind"), firm ("family:strategy"), back_of (front key -> back key), shared}; `groups`.

## Gaps / notes
- Back of the 20 prestige / 10 blackmail / 25 law cards are identical per type (one file each). Office backs carry hiring order numbers. Failure backs identical.
- AI back strips differ per card (presidency order) and are keyed per ai id.
- Pocket guide / Commander card fronts are reference cards, not engine objects.
- Total ~17 MB, 326 files.
