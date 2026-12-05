# Table: offices layer (task table_offices)

Files: `src/components/table/layers/OfficesLayer.tsx` (renderer + hotspots + acting ring), `layers/offices_geom.ts` (pure state -> placements, `officePlan(s)`), `src/styles/table_offices.css`, `test/table_offices.test.tsx`.

## What is on the board (all pieces, no panels)
- Ribbon boxes (Director of Trade / Governor General, Manager of Shipping, Military Affairs, three Presidencies): the real office card art (`cards/office_<id>`, header crop: title + portrait, as the card lies tucked under the ribbon) fills the printed box. Presidency cards take the left part only (its Writers box is printed on the right). Shown only when the office is in play and held.
- Holder: `FamilyPiece` (family from `assignFamilies`) on `offices.<box>.holder`. Fatigue: orange `Cube`s along the bottom edge of the card (moved off the title text; `fatigueSpots`). Chairman: tile `mats/office_chairman` in the Court's lower area, holder on `offices.chairman.holder`, fatigue on the printed `offices.chairman.fatigue` row.
- Treasury: real coins (`coins/coin_<v>_back|front`), greedy change-making (`coinsFor`), one shingled column per denomination centred on `offices.<box>.treasury.spot`; more than 5 of one kind collapse into 5 coins plus a printed `×n` (Ink). Shown for director/GG, manager of shipping, presidencies, also when the office is vacant (coins lie on the bare printed coin art).
- Presidency writers: family pieces in `offices.president_<p>.writers.slots`; officers in training in `offices.military_affairs.officersInTraining.slots` (beyond the last slot they stack with a small offset).
- Governor General: card in the Director box + the `mats/office_governor_general` banner on the red ribbon over the Director of Trade lettering. Director of Trade is hidden when GG is in play.
- Superintendent of Trade in China: overlay `mats/office_superintendent_china` at `boardLayout.china.office` (scaled to 54 wide), holder on it, cubes, and `offices.superintendent_china.ships` Company ship tokens at `china.ships` (stack up beyond 3).
- Governors (inPlay + held): small card header crop (58x35) under the region dome at `GOVERNOR_POS`, holder piece and cubes on it. MapLayer must not draw governors too.
- Vacant offices (inPlay, no holder, incl. the Chairman): card BACKS (hiring order, chosen by, candidates) in the Vacant Offices box, two columns, rows overlapping so each header shows, in hiring order (next to hire top left).
- Acting office (`CompanyPanel.actingOffice`): soft brass outline around its printed box / marker (`.of-acting`).

## Hotspots
- `ui.boardTargets.offices` (office id -> option index): a ring (`t-hot rect`) on the office's printed box (Chairman tile, China overlay, Governor card), or on its card back when it is vacant. If the decision names no `focus`/`anchors`, the layer frames the targeted rects itself (`focusRect`, auto).
- Exports from `OfficesLayer.tsx` for decision views: `treasuryAnchors(officeOrBoxId) -> { spot, rect } | null` (anchor names `offices.<box>.treasury.spot|rect`, GG maps to the director box), `officeBoxAnchor(id)` (`offices.<box>.card`), `officePlan`, `officeRect`.

## Verification / gaps
- The shared Browser pane had no free tab (tab cap), and headless Firefox is blocked by the sandbox, so there is NO live browser check. Instead: vitest (all 200 fixtures render, anchors/sums asserted) and a PIL composite of the plan over the real table image + real card/coin/token art (ribbon, court, China, vacant box looked right; family pieces/cubes only approximated there). Please look at it in the browser: coin pile over the card portrait, holder over the card medallion, light/dark.
- China ships are also counted in sea zone E by `mapState.zoneShips` ('cn' tokens): if MapLayer draws them in the E tray they appear twice.
- Governor cards are tiny at fit zoom (readable when zoomed); the Chairman has no card, only the printed marker tile.
- Family piece portrait design is `designIndex(owner*3 + n)` per role, stable but not matched to other layers' pieces.
