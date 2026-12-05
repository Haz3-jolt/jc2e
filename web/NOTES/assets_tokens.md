# Token / coin / tile / mat art (task: tokens)

Source: `assests/Punchboard/*Punchboard (Fronts|Backs).pdf`, `*Ganjifa Tiles (Fronts|Backs).pdf` (CC BY-NC-SA 4.0, personal use).
Scripts (re-runnable, deterministic): `web/scripts/assets/extract_tokens.py`, `extract_ganjifa.py` (shared helpers in `tokens_common.py`).
Run with `/private/tmp/claude-501/jc2e/venv/bin/python -I -W ignore <script>`.
Output: `web/assets/{tokens,coins,mats,tiles}/*.webp` (about 7 MB), manifest `web/assets/manifest.tokens.json` (both scripts merge into it).

## Method
Cyan (0,174,239) closed vector paths are the die-cuts. Each is flattened to a polygon, used as an anti-aliased alpha mask
(eroded by half the line width + 0.6pt so no cyan remains; a second pass repaints stray neighbour cut-lines in the edge band)
and the page rendered at 300 dpi is cropped to it. Back sheets are mirrored left<->right: back pieces are paired with front pieces by
mirrored centroid (exact to 1e-4pt, asserted). Text orientation is read from `get_text('dict')` line directions: ships printed upside-down
and the 90 deg-rotated family boards are normalised upright. The magenta rivet marks on the PM dial/arm are painted out.
Verified visually with contact sheets (`/private/tmp/claude-501/jc2e/contact/tk_*.png`).

## Manifest
Keys are the file path without extension (same convention as `board/...`, `cards/...`), e.g. `tokens/ship_atlas_fresh`.
Every entry has `file,w,h,kind,side,source,alt,id` (+ extras). `_aliases` maps the bare id (`ship_atlas_fresh`, `control_bengal`,
`tile_punjab_crisis_event`...) to the manifest key; `_groups` lists structured groups (`ships_player`, `regions`, `families`, `coins`, `event_tiles`, `region_paintings`).
`side` is front/back of the PDF (Fronts vs Backs); where the two PDF sides are visually identical only one image is stored.

| Keys | What |
|---|---|
| `ship_<slug>_fresh` / `_fatigued` (22) | blue fresh / amber fatigued (marked F) player ships; slugs from engine SHIP_NAMES (`constant_friend`, `obra_dinn`...) |
| `ship_company`, `ship_extra` | red Company ship / reverse side black Extra (leased) ship (14 physical tokens, 1 image each) |
| `alliance_<id>` (+`_back`) | 7 hex tokens: rajput_prince sikhs nizam arcot awadh jagat_seths orissa (back is near-identical art) |
| `control_<region>` | 8 red-rimmed oval region control tokens with emblem (both faces same art; `_back` also stored) |
| `loot_<region>` / `loot_<region>_emblem` | 8 rounded loot tokens: `loot_*` = the printed £ value face (PDF front), `_emblem` = emblem face (PDF back). Values match engine `loot_value` (asserted) |
| `trophy` / `passed_law` | one double-sided hex token (18 physical) |
| `regiment`, `regiment_back` | regiment tile (20 physical) |
| `divider` | writer divider (6 physical; both faces identical) |
| `power_shipping/manufacturing/social/company_share` (+`_back`) | the 4 Power-track markers (anchor/cog/top hat/heart-shield) |
| `company_share_vp_front/_back` | Company share VP token (+2/-2 and +3/-3) |
| `order_filled`, `order_closed` | Filled (PDF front) / Closed (PDF back) order tokens |
| `coin_<1,2,5,10>_front` / `_back`; alias `coin_<v>` = value face | copper £1, silver £2, gold £5 (William IIII), £10 (George II). `_front` = effigy, `_back` = big denomination |
| `pm_dial_wheel`, `pm_dial_arm` (+`_back`) | PM dial wheel (900px, hub at 0.5,0.5) and arm; arm entry has `pivot` (fractions of w,h) and `wheel_diameter_ratio` (arm height / wheel diameter) so the UI can rotate the arm about the pivot at the wheel centre |
| `office_chairman`, `office_opposition_leader`, `office_governor_general`, `office_superintendent_china` | office overlay tiles (520px wide; China has a `_back`) |
| `family_<name>_board` / `_charter` | 6 family boards (family-actions side / Firm Charter side), 1400px wide, upright. Entry `colour` = family accent colour sampled from the print (Paxton has no colour accent: neutral `#3c3c3c`); `_groups.families` |
| `crown_board`, `crown_board_back` | Crown board with the favors (back = caricature) |
| `tile_<engine id>_event` / `_paint` (20 each) | ganjifa event faces (Backs PDF) and painted region faces (Fronts PDF), 420px. Pairing: events.json `back_sheet_position`, front by mirrored geometry, cross-checked by recognising the painting against reference region paintings and checking the face text word (RESOLVE/TURMOIL/...) |
| `region_<region>_paint` (8) | one ganjifa painting per region |

Counts cross-checked with the rulebook: 14 Company/Extra ships, 20 regiments, 6 dividers, 22 player ships.

## Known gaps / decisions
- "Region control/loot token": the print has two distinct pieces per region - the oval control token and the rectangular loot token (£ face / emblem face). Both are delivered; the harness-requested `loot_<region>` = £ face.
- Opportunity markers are glass beads (Wood Manifest), not printed: no art. Action icons exist only inside the family board images.
- Elephant, domes, towers (STL) and metal flags (Flags.pdf, Wood Manifest.pdf) are reference drawings only: skipped.
- Duplicate physical copies (coins, regiments, hexes) are stored once.
- Colour of family from wood manifest Pantone list was not used; sampled print accent colours are pastel versions.
- Coin art, PM arm are alpha-cut; boards/overlays have rounded alpha corners from the die-cut.
- Verifier fix: `control_maratha` (crossed sabres, orange) and `control_mysore` (two-headed bird, beige) had been swapped; corrected in `OVAL_P7`. See `assets_tokens_verify.md`.
