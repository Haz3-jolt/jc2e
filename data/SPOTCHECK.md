# Manual spot-check of data/verified (done against rendered source images)

Checked by hand, independent of the extract/verify agents:

| Data | Result |
|---|---|
| map.json: 17 order values, small values, home ports | match |
| map.json: all 20 dotted order links | match |
| map.json: region adjacency + clockwise neighbour order (all 8) | match |
| map.json: all 22 border shape markers (circle/triangle/square, side-of-border owner) | match |
| map.json: export crates (D1 B2 H1 M1) and 8 Company icons | match |
| scenarios.json: 8 regions x 3 scenarios (tower, flag, closed orders, Elephant, overlay) at 520 dpi | match, except 1813 below |
| scenarios.json 1813 | FIXED: Governor General IS in play at start (card puts GG overlay over Director of Trade; 1813 setup cards include a Governor General office). No governor overlays; Company regions are shown by printed Company icons. |
| tracks_and_dial.json policy dial (14 spaces + 1710/1758/1813 marks) | match |
| crown: p2 family action chart, deregulate spend, p7 transfer priorities + Govern dice, p10 Administer dice/result, p12 Deploy tables, p13 Trade/China dice, p14 dividend leave table + treasury votes, p16 voting plan (25 laws x 5 climates) | all match |

Not checked by hand: setup_cards.json, events.json (verifier cross-checked against the Pocket Guide counts),
law_prestige_cards.json, offices_failure.json, remaining Crown pages (3-6, 8-9, 11, 15).

## Loot token values (resolved)
Found on the punchboard (£ side of the control tokens, sheets 1-5): Punjab 6, Delhi 8, Bengal 6, Bombay 4, Maratha 3, Mysore 5, Madras 5, Hyderabad 7. Hyderabad 7 / Mysore 5 agree with the rules' p22 example. Stored in map.json and exposed as per-region config in the engine.
