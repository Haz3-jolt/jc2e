# Board, icons and reference art (task: board)

Re-run (idempotent): from `web/scripts/assets/` with `/private/tmp/claude-501/jc2e/venv/bin/python -I -W ignore`:
`board_sections.py` (crops + track centres) then `board_icons.py` (icons, badges, covers, reference pages). `board_common.py` holds helpers; `contact_sheet.py <name> <manifest> [key-prefix...]` makes verification sheets (PNG in /private/tmp/claude-501/jc2e/contact/).
Output: `web/assets/board/*.webp`, `web/assets/icons/*.webp`, manifest `web/assets/manifest.board.json` (96 entries + `_groups` and `_notes`). About 4.2 MB total.

The board PDF is ONE 9812x4970 CMYK raster (no vector sections), so all sections are crops of a 300 dpi render (1 pt = 4.1667 px) in board points (2353x1191). Prize/track/box rectangles were found by eye and snapped to the printed border lines (`snap_rect`); track space centres are refined by centroid of the printed ring and checked on an overlay (`contact/board_overlay.png`).

## Manifest keys
Each entry: file, w, h, kind, source, alt, px_per_pt, rect_pt, and for tracks `centers` (pixel coords inside THAT output image, same scale as w/h).
- board/prize_1..5 (rounded alpha corners, 520 px wide): prizes in order top to bottom = engine prize_1..5.
- board/track_standing: centers "0".."7" (0 = F failure, 1 star+lined, 2-3 lined, 4 = S special, expectations 4..16 for 1..7) = engine STANDING index.
- board/track_debt: centers "0".."8" (5-8 lined, 8 starred).
- board/track_balance: centers "0".."40" (2400 px wide). board/track_vp: "0".."20". board/track_vp_neg: "-1","-2","-3".
- board/track_votes: centers "-10".."10"; +10 is the space next to the Pass box, -10 next to Fail (printed 10..0..10). Includes pass_box/fail_box points. Not centroid-refined (coast art biases it), computed from 49.2 pt pitch and checked on the overlay.
- board/power_tree: centers social, company_share, shipping, manufacturing (exact from PDF vector node rects) + badge_2, badge_1; engine POWER_VALUES order.
- board/end_game_scoring, board/track_turn (centers "1".."8"; start_marks 1710@turn1, 1758@3, 1813@5; end_marks after turn 5/7/8).
- board/army_bombay|madras|bengal, board/london_season, board/court_of_directors (centers stock_0..4 = STOCK_PRICES 2,3,3,4,5 left to right), board/pensioners, board/vacant_offices.
- board/office_<id> boxes above the ribbon: director_of_trade (also Governor General), manager_of_shipping, military_affairs, president_bombay|madras|bengal. The Chairman box is the Court of Directors.
- board/phase_<office> cartouches (alpha ovals): chairman, director_of_trade, manager_of_shipping, military_affairs, crown_bombay|madras|bengal. board/phase_<name> scalloped badges: london_season, family, firms, hiring, upkeep_refresh, parliament_meets, events_in_india, revenue, bonuses, china.
- icons/icon_chairman (gavel), icon_director_of_trade (bust), icon_manager_of_shipping (ship), icon_military_affairs (cannon), icon_crown(_bombay|_madras|_bengal), icon_writer (quill hand), icon_officer (musket), icon_officer_in_training (fort+musket), icon_commander (tricorn), icon_social (top hat), icon_shipping (anchor), icon_manufacturing (cog), icon_company_share (heart shield), icon_eic_seal (red octagon seal), icon_window_tax, icon_vote (ballot box), icon_export (tea chest), icon_die_1/3/5 (red dice), icon_trophy (orange hex token, levelled), icon_unrest_cube, icon_policy_tax|bonus|power (banners; power = the POWER banner), icon_vp_neg1..3, icon_vp_space (VP track ornament, number 0), storm_w|s|e (letter + cloud + lightning), icon_dome_tower, icon_closed_order, icon_elephant_arrow, icon_empire_flags, icon_governor_overlay (Situation-in-India legend glyphs).
- board/eic_watermark, board/cover_ornament (maroon flourish), board/cover (rules p1), board/solo_cover (Crown handbook), board/player_aid_front/back, board/letter_player_front, board/letter_board_guide (page 2 rotated upright), board/situation_legend, board/board_overview (reference).
- manifest `_groups` lists keys by family; `_notes` repeats the engine mapping.

## Known gaps / notes
- Track strips are wider than the 1400 px guideline where needed (balance 2400, votes 2000 tall) so spaces stay about 45 px.
- No separate blank "victory point" or "power" glyph is printed anywhere; icon_vp_space (numbered ornament) and icon_policy_power (banner) are the closest real art. Positive VP diamonds only exist inside prize painting corners (see board/prize_*).
- No regiment glyph on the board; regiment/local-alliance art is a punchboard token (tokens task). Trophy was cut from the Letter p2 vector hexagon (alpha is exact).
- The six region value ovals / EIC octagons on the map belong to the map task (assets/map.jpg); only one seal was extracted.
- Divided board variant (8 letter pages, same artwork) not extracted separately: sections come from the single sheet.
- Ribbon cartouches keep the printed offset outer ring (left side thicker) as on the board.
- icon_company_share keeps two faint hairline stray strokes from the page.
- Elephant/crisis art on the player aid back is only available inside board/player_aid_back.
