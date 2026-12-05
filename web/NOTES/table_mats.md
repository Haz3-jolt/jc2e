# The player-mat dock (task: mats_dock)

User feedback: "i also want player mat to be used to let them see it, not dashboard. selectable regions like the board. player dashboard should be shoved down, on hover pull up, and on click stay hovering above map. should show all offices here as well ... smooth animations for all things."

The family mats are no longer a dashboard in the Tray. They are the REAL printed family board / firm charter with the family's pieces laid on it, pulled up from a strip of chips along the bottom edge of the window.

## Files
New: `table/MatDock.tsx` (chips, raised panel, hover card, auto-raise, Escape), `table/mat_layout.ts` (coordinates + the pure `planMat`), `table/mat_pieces.tsx` (draws a plan, hotspot rings), `table/mat_state.ts` (store: hover / pinned / auto / face / drag), `views/mat_targets.ts` (pure spec builders for decisions answered on the mat), `styles/table_mats.css`, `test/table_mats.test.tsx` (229 tests).
Edited: `table/MiniBar.tsx` (now the chip strip + "Parliament"; `meSeat` / `handCards` / `MiniPurse` kept), `table/TableShell.tsx` (mounts `<MatDock narrow/>`), `table/Tray.tsx` (PlayerMats removed; PlayerMats.tsx itself is untouched for /?classic), views `early_family.tsx`, `parl_misc.tsx`, `cards_misc.tsx`, `firms_action.tsx` (each: a few lines that add `mat.*` anchors), tests `table_dock.test.tsx` and `table_shell.test.tsx` (one expectation each: the mini-bar text and "no Families panel in the Tray").

## What the mat is
`mat_layout.ts` defines a canvas of two parts.
* PRINTED FACE: `mats/family_<name>_board` (nameplate, the six printed action roundels, London Season rules, reminders) or, flipped (tab "Firm charter", only with a Deregulation firm), `family_<name>_charter` (Value track, Ships, Shares, India / London Treasury, Firm Strategy, family action row). All 12 rasters are 1400 x 577. Anchors on them were MEASURED in the browser on the real pixels: roundel rings by connected components of dark pixels (centres (92|338, 332|413|493), ring diameter 74; the six families agree within 3 px; `MEASURED_*` tables are copied into the test), the Value boxes by the pink rules (448.5 + 67.25 i), treasuries / arrow by ink bounding boxes. The Crown's board is a 1000 x 1630 portrait; its five climate circles come from `scripts/assets/families.py`.
* TABLEAU (640 x 577, drawn with faint dashed slot outlines because the print has no slots for these): office rail on the left, the purse (real coins, greedy change, 5 shingled per denomination then "×n"), VP marker (`n VP`), trophy / passed-law tokens, shipyard / workshop / luxury rows (real cards; shipyard ship token fresh / fatigued, dimmed with its zone letter when at sea; an invested workshop shows its real back), spouses, prestige enterprises, blackmail, and the family pieces still in the supply.
* Wide screens: tableau beside the face (2040 x 577). Phones (<= 900 px): tableau above a cropped face (nameplate + the six roundels, 560 px), the panel scrolls; the firm charter scrolls sideways.

Pieces on the mat: coins (`coins/`), enterprise / spouse / blackmail / office cards (`CardThumb`, so click = the existing CardViewer paging through the mat's cards), `FamilyPiece`, `Cube` (fatigue on office cards, firm value cube, Crown promise / climate cubes), `VpMarker`, `Bead` (the family's opportunity bead on its roundel; gone when the marker was removed), `tokens/trophy|passed_law|ship_*`. Hover (mouse) on a card shows it large (`Peek`) with its state note ("Fitted: S zone").

## The dock
* Strip (`MiniBar`, wide: fixed bottom, 60 px; narrow: `.matstrip` along the top): one chip per family, own family first: its wooden piece, name, small coin + purse. Underline in the family ink; brass dot = "to act"; pulsing red = the open decision has rings on this family's mat AND on the board (the mat is then not forced up).
* Hover a chip (mouse, 80 ms delay) or focus it: the mat slides up; leaving chip and mat lowers it after 260 ms. Click pins (header "Pinned", drag the header to move it, close button, Escape, or click another chip to switch). The player modal that other UI opens (`openModal({kind:'player'})`) now pins that family's mat instead.
* AUTO-RAISE: when every ring of the open human decision is a `mat.*` anchor, the decider's mat rises by itself with the hint, and lowers when the decision moves on (unless pinned). Closing it (Escape / Close) keeps it down for that decision (key = kind|player|actions.length).
* Mats are rendered only while raised (the panel unmounts after its 0.3 s slide down). Animations: slide / fade, chip lift, pieces pop in and glide (CSS left / top), card lift on hover, ring pulse; all off under reduced motion.
* Privacy: face-down blackmail of another family is a card back whose key, anchor, title and art carry no id (tested); the owner (`canSeePrivate`) or a `peek` entry sees the face; the firm strategy plaque says "Set (hidden)" until revealed. The hot-seat Shield (z 100) covers the dock.

## Selectable regions: `mat.<slot>` anchors
`matAnchor` in `mat_layout.ts`: `mat.action.<family_action>`, `mat.ent.<enterprise id>`, `mat.spouse.<id>`, `mat.bm.<id>`, `mat.office.<id>`, `mat.cash|tokens|supply`, `mat.firm.value|shares|ships|strategy`. A decision puts them in `ui.boardTargets.anchors` (value = option index, or -1 + `anchorActions` local handler) exactly like board anchors; `Hotspots.tsx` ignores unknown names, `MatCanvas` draws the ones that exist on the DECIDER's mat (other families' mats never show rings). `views/mat_targets.ts`: `matSpec`, `mergeSpec`, `familyMatSpec`, `cardOptionPicks`.
Wired decisions:
* `family_action`: a ring on each printed roundel you can take ("Shipyard · £2", "(twice)" on the marker's action). Enlist a writer / seek a share open the dock's panel as before (the mat lowers, the board's Presidency boxes / Stock Exchange ovals take over); the other four act at once (same as their dock buttons).
* `parl_tax_return` / `parl_window_return`: a ring on each enterprise card you may return (toggle; shares / prizes stay on the board, so the chip pulses instead of the mat forcing up when both exist).
* `cards_force_trade`: your forbidden shipyards / workshops / blackmail cards (click = discard).
* `firms_action`: shipyards of yours that can fit a ship (`fit_ship`, only when the yard is on the mat).

## Known gaps
* Blackmail PLAYS and trades (`session.side`, the Negotiation panel) are not on the mat; the mat only shows what you hold. `parl_vote` enterprise-card rotation, `parl_war_*`, `london_*` picks stay in their own panels / on the board.
* Pinned mats can be dragged but not resized. The mat is paper-coloured in both themes (printed art), the chrome follows the theme.
* Tableau slots are my own layout, not printed ones: 3 slots per row, more cards overlap (`rowPitch`). With 7+ offices the rail squeezes its pitch.
* Verified with real bot-played games in the Browser pane (1500 x 900, 1000 x 600, 800 x 900, 390 x 844; light and dark), see the task report. The tab stayed in the background, so the slide-in used `setTimeout`, not `requestAnimationFrame` (a hidden tab never runs it).
* `test/table_dock.test.tsx` / `test/table_shell.test.tsx` expectations about the mini-bar text and the Tray's "Families" were updated (they described the old dashboard).
