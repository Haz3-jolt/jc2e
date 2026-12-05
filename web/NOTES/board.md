# board (map, armies, region details)

Files: `components/Board.tsx` (map + orchestration), `BoardParts.tsx` (tooltips, region strip, map key, shared RegionFacts), `MapGlyphs.tsx` (SVG glyphs: tower stack, pennant, ships, elephant, loot coin),
`ArmiesPanel.tsx`, `RegionDetail.tsx` (`RegionModal`), `mapLayout.ts`, `lib/mapState.ts` (pure helpers, unit-tested), `styles/board.css`, `assets/map.jpg`, `test/board.test.tsx`.

## Art
`assets/map.jpg` = PDF page 1 crop x 1338..2265, y 0..935 pt rendered at 1.75x (1623x1637 px, ~630 KB JPEG). The phase ribbon that intruded into the East sea was painted out with a feathered
parchment overlay (row-wise sampled colour). `mapLayout.ts` is in board points (viewBox 927x935 = crop size), so overlay coordinates are crisp vector at any size.
Region outlines (`REGION_PATH`) were traced from the artwork by colour flood-fill + contour simplification (one-off script, not in the repo); they give hover/click/target highlighting and empire/Company washes.

## What the map shows
Orders (always-visible £ value; open / closed with strike / filled with seal; writer disc in family colour with initial, "Player N" names show the seat number; home-port anchor), domes (tower drawn as stacked levels
+ number badge; Company control = EIC seal in presidency colour + presidency tag + Governor chip, vacant shown dashed), empire pennants (star = capital, letter = capital a dominated region serves) with a coloured wash
over every member region and dotted links to the capital, unrest cubes, loot coin (loot / flipped / spent), half-built ship, "next event" pill (top event tile's region), Elephant (arrow from the acting region
to the faced region, or a ringed Elephant for looming rebellion) + a sentence under the map, sea trays with ship tokens (owner colour; fatigued = tilted with z; Company; leased dashed; China office), storm glow
on the sea zones that were hit this turn (read from the engine log: the state does not keep the storm die), collapsible "Map key", region strip (8 buttons, keyboard/touch access), ArmiesPanel.

## Interaction
`ui.boardTargets.orders/regions/zones` -> pulsing ring + halo, pointer, tabindex 0, Enter/Space, aria-label "... Choose this order"; click calls `act(options[idx])`. Hint banner overlays the top of the map (no layout shift).
Without a target: hover shows a tooltip (regions, orders, zones), click opens `ui.modal {kind:'region'}` -> `RegionModal`. Hover also sets `ui.hoverRegion` (the strip and map highlight each other).

## Decisions / gaps
- Class names inside the SVG are `ord-*` (not `o-closed` etc.) to avoid the old `.map .o-*` rules still in base.css; those old rules are now dead and can be deleted by the shell owner.
- Alliance pieces only carry `exhausted` (true = unbought OR spent), so the panel says "not ready" with the buy cost rather than guessing which.
- Loot token states are shown, but the engine has no separate "faceup bonus" modifier in state, so "Loot if taken" = £4 x tower + token value (rules p22 ignore the faceup modifier from cards).
- Ships in a firm or on a yard are not on the map (only sea zones and the China office), tray capacity is 10-12 tokens then "+n".
- Tokens are small on a 360px phone (map scales with width); the region strip, tooltips-free modal and armies panel carry the detail there.
- parl_vote tests in test/parl.test.tsx failed at the time of writing for an unrelated reason (raw law id in a prompt header from another view).
