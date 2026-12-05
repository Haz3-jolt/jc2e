# art_views_art — real art in the decision screens

Scope: `src/views/early*`, `ops*`, `pres*` (not the piece tokens of `pres_army`), `firms*`, `crown*`, `late*` (not the piece tokens of `late_defend`), `parl_vote`, `parl_misc`, `parl_shared`, plus the new files below. Test: `test/views_art.test.tsx` (every asset a rendered decision points at exists on disk; headline screens really show their art; every fixture still renders with an EMPTY manifest).

## New shared kit (use it, do not re-draw)
* `components/ArtKit.tsx` + `styles/artkit.css`
  * `openZoom(items)` — the one lightbox (also used by `ArtZoom.tsx`); Esc / click closes, arrows page a set.
  * `CardFace` — a real card (via the cards agent's `CardThumb`, so the viewer/thumbnails come free). `onSelect` makes it a selectable button and adds a small "View card" link; `viewLink={false}` hides it. Ids with `/` ('cards/back_ai_03') fall back to a plain image + lightbox.
  * `Coins` / `Price` — an amount as real overlapping coins (greedy 10/5/2/1) + the figure; `coinsFor()` is the pure breakdown.
  * `Medal` (printed icon in a double ring on parchment), `PieceDisc` (icon on a parchment disc ringed in the family colour — the writer/officer/commander pieces), `OrderDisc` (the printed order oval with £ value, dashed + ½ when halved, anchor for a home port), `Cartouche` (board/phase_* ribbon badge), `OfficeHead` (office card + figures: head of every Company Operation screen), `Figure`/`.ak-figs` (small-caps label over a serif numeral, replaces dashboard stat tiles), `Rule` (small-caps heading with a hairline), `Plate` (parchment that stays light in dark mode), `Tok` (manifest image at a pixel width with the true aspect ratio => no layout shift).
* `views/art_ids.ts` — engine id -> art name: `officeIcon`, `pieceIcon`, `zoneIcon` (storm_w/s/e), `shipToken`, `shipCard`, `officeCard`.
* `styles/views_art.css` — printed-ledger overrides for the views (scoped by the root classes `.ak .pr .fcc .pv .late`): hairline rows instead of boxed cards, 2px radii, small caps, no gradients/glow/pills. `artkit.css` also gives every `img.icon` a parchment plate in dark mode (the icons are black engravings).
* Dark mode rule: art always sits on parchment. `--plate*` tokens are NOT redefined for dark; `.ak-plate` re-declares ink/accent tokens so text on it stays dark.

## Per screen
* **family_action**: the six printed action roundels (`families/act_*` via `ActionRoundel`, cut from the family board by the families agent), coins for each cost, marker rule as a quiet note, Presidency picker with crown medallions + writer discs in family colours, Stock Exchange = the real *Court of Directors* oval art (`board/court_of_directors` cropped with CSS) with a hot-spot over every free oval and a family disc on taken ones; the "give up a piece" prompt shows the real prize paintings.
* **london_prestige**: real spouse / enterprise / blackmail faces; face-down = real back until Peek; Becky Sharp = real prestige back. Warnings stay as text.
* **hiring_***: the office being filled as its real card beside the explanation; candidates as family-coloured discs with the printed writer / officer / officer-in-training / commander / office icon; election rows use the heart-shield (Company share) disc.
* **setup_draft / crown_setup_keep**: the real setup cards (`cards/setup_*`), 2 across, select + confirm; magnifier link opens the viewer.
* **ops_chairman**: real Chairman card, coins for Balance/expenses/each treasury, the printed Debt strip (`TrackStrip`) with a ghost marker at "if you borrow"; office medallions in the allocation. **ops_shipping**: Manager card, ship tokens in every sea zone, real shipyard cards for ships waiting on a yard, `tokens/ship_extra|company` for lease/buy, storm-zone icons on the zone buttons. **ops_director/gg/china**: the office card, `SpendPicker` shows the amount as coins, closed orders as `tokens/order_closed` grouped under the region's ganjifa painting, GG benefits as tokens (Company ship, regiment, £2 coin), regions with painting + unrest cubes. **ops_military**: the real Army box banner (cropped), commander/officer discs, regiment tokens, alliance tokens (dimmed when not bought).
* **pres_***: order ovals (`OrderDisc`) everywhere an order is named, region paintings on trade/deploy/governor choices, Presidency cartouche on `pres_next`, printed dice (`Marks.Die`) for dice counts, coins, reward art (Company ship, regiment, £2 coin) in `pres_admin_choose`, loot token + painting on deploy targets. Cards became hairline rows.
* **firms_***: the firm's value track is the family's own Firm Charter strip (`mats/family_<f>_charter`, spaces measured on the print: 10 boxes from x=448 at 67.3px pitch) with a marker disc; ship tokens, coins, the four real Firm Strategy cards (`firm_<family>_<w|s|e|hobnob>`) as the choice.
* **econ_***: coins, the printed Standing strip with a ghost marker where it is heading, prize paintings in upkeep. **events_defend**: region painting in the attack header (tokens are the map agent's).
* **crown_favor / crown_choose**: the printed Crown cube and climate hexagons; link to the printed favors table (`mats/crown_board`); the current AI card as a real card. `CrownPanel` (components) now shows the real AI card next to its chart reading (and the real back of the next card only in spectator mode).
* **parl_vote / parl_misc**: enterprise cards that carry votes, items to return (card faces, prize paintings, share medallions), War-against-France ship/regiment/officer tokens; `LawCard` shows the real law card (`CardThumb`) beside its text; printed policy icons instead of emoji.

## Caveats / decisions
* Emoji decoration removed from my views. `CLIMATE_ICON`/`climateLabel` (unused) deleted from `crown_util.ts`.
* Class-name hygiene: the military roster classes are `mil-*` (the board agent owns `.army*`); order/zone/token helpers use `ops-*`, `zone-*`, `tok-*`.
* `CardFace` can only size cards in px (CardThumb is px based); the layouts are flex-wrap rows so 2 setup cards still fit a 360px column.
* The Court of Directors crop (`COURT_CROP_H`) and the charter crop (`CH` in `firms_parts.tsx`) are measured on the print; if the art is re-cut, re-measure.
* `pres_army.tsx` / `late_defend.tsx` were touched only to add the region painting / loot token (no token code).
* Not done: the family-board "Chances of success" table is not reproduced (OddsBar already says it); no opportunity-marker art exists (glass beads), so the marker is typographic.
