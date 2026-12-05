# Table visual review (task: review:visual)

Method: own browser tab, 1500x900 and phone, light + dark, tiled the whole board with `__table.focusRect`, on a bot-played 4-seat 1758 game (turn 5 shipping decision, then final state turn 7) and fixtures `ops_shipping_action-1`, `firms_emergency-1`, `events_defend-1`, `parl_mo_appoint-3`, `ops_chairman_action-1`, `family_action-1`. A DOM check (img width < 1px, pieces outside the 2353x1191 board, pieces < 9pt) was clean after the fixes; console had no errors; stage DOM ~640-710 nodes, ~120-140 positioned pieces.

## Fixed (styles/table.css, append-only)
1. **Every real token on the map was 0px wide** (loot, control, Closed/filled order tokens, all ships, half-built ship; coin piles in some layers): layer roots are 0x0 absolute boxes, so a shrink-to-fit piece box saw 0 available width and the global `.art { max-width: 100% }` (ui.css) collapsed the `<img>`. Fix: `.table-stage .art { max-width: none }`.
2. **Towers, domes, flags (all ink-only STL pieces) were cream-on-cream in dark mode**: `--pc-ink` follows the page theme but the printed board is paper in both themes. Fix: `.table-stage` forces the light-scope piece variables.

## Remaining (not fixed)
- Office treasury coin piles and the holder piece sit on the card portrait (hide the face on Shipping / Presidency cards); fatigue cubes can touch card text on narrow cards.
- Hotspot labels are fixed 20pt text, so when the camera frames a small area (e.g. offices) they are huge and cover card titles.
- Phone: board is letterboxed in a tall panel (lots of empty space above/below at fit); Follow decision is disabled when a decision names no anchors (family_action first state).
- Closed order tokens fully cover the printed value on the oval (intended), loot value then only readable on the loot token.
- Autosave (localStorage) is shared between all tabs of the dev origin, so a reload (without `&new`) resumes whichever tab saved last.
