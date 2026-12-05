# Armies and Prizes layers (task: armies_prizes)

Files: `components/table/layers/ArmiesLayer.tsx`, `PrizesLayer.tsx`, pure placement in `armies_slots.ts` / `prizes_slots.ts`, `styles/table_armies.css`, `test/table_armies_prizes.test.tsx`.

## On the board
- Commander: family piece (FamilyPiece, owner's family; Crown = red) in the tricorn oval of the Army box.
- Ready (top half, `armies.<pres>.ready.N`, reading order): officers (family pieces by owner), regiments (`tokens/regiment`), BOUGHT local alliances (`tokens/alliance_<id>`, engine `exhausted:false`).
- Exhausted (striped half, `armies.<pres>.exhausted.N`): tired officers and regiments.
- Not-yet-bought alliances (engine `exhausted:true`, which also covers a spent one; the engine cannot tell them apart) lie on the printed hexagon: 1 centred, 2 side by side, 3 as a triangle (laid out by how many are there, in printed order); they glide to the ready half when bought.
- More pieces than slots of a half: the extra pieces pile on its last slot with a small `×n` count printed (Ink).
- Prizes: each family member in `state.prizes[i]` stands on `prizes.<i>.slots.<k>` (arrival order, 6 slots; extras pile on the 6th with a `×n`). Cost / upkeep / VP / window tax are printed on the paintings, nothing is added for them. Trophies have no printed place on the board (left to the mats).
- Each piece has a stable key (`bombay:o2:0`, `bombay:r:3`, `al:sikhs`, `pz2:1:0`: kind + owner + ordinal, ready ones first) so pieces glide when they tire, are bought or move.
- Tooltips (title) name owner / alliance strength and cost / prize cost, VP, upkeep. Pieces carry no text labels.

## Hotspots
No hotspot code of my own: views put anchors into `useBoardTargets({ anchors })` and `Hotspots.tsx` draws them. Helpers for views (exported from `armies_slots.ts` / `prizes_slots.ts`):
`armyPieceAnchor(state, pres, pieceIndex)` (anchor of the piece at that index of `state.armies[pres].pieces`, e.g. for `{pieces:[1,4]}` options), `armyRectAnchor(pres)` = `armies.<pres>.rect`, `armyCommanderAnchor(pres)`, `prizeRectAnchor(i)` = `prizes.<i>.rect`, or `prizes.<i>.slots.<k>` for one piece.

## Gaps
- Browser pane had no free tab (`tabs_create` refused), so no live screenshots. Checked instead with a PIL composite: real table image + the exact slot positions from `armyPlacement` / `prizePlacement`, real token art and oval stand-ins for family pieces (crops looked right: pieces sit in the printed boxes, the hexagon holds 1/2/3 tokens, prizes on the lawn). tsc + vitest pass.
- Hotspots.tsx draws point anchors as 58 px dots, larger than the 34 pt slot pitch: pieces in neighbouring slots get overlapping rings. Prefer `rect` anchors or fewer targets, or make Hotspots draw a smaller dot for `armies.*` anchors.
- Writers / officers in training (offices layer) and the Company armies' deploy targets on the map are not here.
