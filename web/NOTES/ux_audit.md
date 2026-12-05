# ux_audit: an independent audit of the table's HUD, and what it fixed

Task: after the `chrome_layout` and `chat_popover` builders were done, audit the default (table) screen against the zones in `ux_layout.md` with a script that does not trust the app's own `__hudAudit()`, play a real game, fix every violation, show before / after.

## The audit (`web/scripts/ux_audit.js`, `web/scripts/ux_audit_states.js`)
Browser-side, no dependencies; load them into the page (the dev server serves `web/`):

```js
eval(await fetch('/scripts/ux_audit.js').then(r => r.text()))          // installs window.__uxAudit
eval(await fetch('/scripts/ux_audit_states.js').then(r => r.text()))   // installs window.__uxStates
__uxAudit()                    // full report; __uxAudit({brief:1}) = verdict lines only
await __uxStates(['decision','mat','chat','chatmat','menu','playback'])  // every state x light + dark, folded problem list
```
`__uxAudit` finds chrome by `data-hud`, by class (`.topbar .dock .mini .chp .pbm-pop .menu-pop .spec-tick .table-ctl .table-cam .matpanel .tshell-pill .toasts .ag-top ...`) and by computed position (any untagged `position: fixed` element), merges clusters by zone, and reports:

| check | what it flags |
|---|---|
| (a) | two DIFFERENT clusters overlapping; a popover covering a cluster (a menu / playback dropdown over the board is a transient note, not a problem); two controls overlapping each other inside one cluster (clipped to their scroll box, so a chip scrolled under the Chat button is not a false alarm) |
| (b) | a cluster partly outside the viewport; the page scrolling sideways |
| (c) | persistent HUD inside the board's centre (30-70 % x) and lower-middle (30-85 % y) band of the area the dock leaves free; an open popover over it is reported as a note with the % |
| (d) | any button / link / input / select / tab under 32 px (checkbox: its label), any unnamed control |
| (e) | simultaneously visible floating clusters against the budget (top bar, strip, dock, board corner, ticker + at most ONE popover); untagged strays; two popovers at once |
| modal | a full-window modal (hot-seat Shield, dialogs) hides the chrome: only the modal's card and controls are audited |

`__uxStates` drives the real controls (chip click = pin the mat, Chat button, Menu, Playback), waits until the HUD stops moving (a hidden browser pane throttles animations; it also dispatches `resize`, because an emulated viewport change does not always fire it) and audits in both themes.

Exemptions, by design: hotspot labels on the board; the mat's cards and pieces (printed artwork at the board's scale, previewed on hover); inline glossary terms; a full-height result sheet covers the board on purpose (its (c) is skipped and noted).

## How it was run
Real game on `/?new`: 1710, you (Hastings) + 3 Sonnet 5.5 agents (Benyon, Walsh, Larkins), Pace = Step; about 35 real Sonnet calls of mine (three rounds of Confirm, two table whispers, game starts; other engineers share the proxy, so its server total moves faster). Fixtures were used where a state cannot be reached cheaply: `family_action-1.json` (hot-seat, 3 humans: the Shield, a mat auto-raised on a phone), and a free bot-only game fast-forwarded with `__jc.botUntil` to "game over".

Matrix: 1280x720, 1500x900, 1920x1080, 2560x1440, tablet 820x1180, phone 390x844 (mobile UA, reloaded), light + dark each; states: idle board / Step bar open (Benyon about to act, Confirm shown), a pending human decision with hotspots (Manager of Shipping, Chairman) and with the mat auto-raised (family action), a mat pinned, chat popover open (with the unread badge and the strip's "last said" line before it), an agent speaking (a whisper to Benyon / Walsh, preview line visible), Menu open, Playback popover open, chat + mat both asked for, game over (result sheet), hot-seat Shield (all six sizes).

## Before: what the audit found (builders' output, 1500 / 1280 / 820 / 390)
Screenshots: `NOTES/ux_audit/before_*.png`; the fixed versions: `after_*.png`.

## Results: violations and fixes
| # | violation found | where | fix | UX law | files |
|---|---|---|---|---|---|
| 1 | chat popover AND a pinned / auto-raised mat open at once, overlapping 350x320 px (the mat is up to 1400 px wide); two big popovers = nothing is the one thing | every desktop size, tablet, phone | new `popover_rule.ts`: the popover asked for last stays, the other goes back to its button (chat keeps its unread badge, a mat its chip; opening the chat dismisses an auto-raise for this decision, like the mat's Close); a hovered peek does not count | Von Restorff, Selective attention, Hick | `popover_rule.ts` (new), `TableShell.tsx`, `MatDock.tsx` (exports `decisionKey`) |
| 2 | at 1280x720 the raised mat (1121 px) covered 270x350 px of the decision dock and the zoom corner; the 0.45 floor on the mat's scale made it climb over the panel | 1280x720 (and <= 1300) | floor 0.45 -> 0.40: the mat stays beside the panel at 1280 (k 0.45, 844 px); it still overlays the panel only below that | Common region, Proximity, Fitts (decision buttons stay reachable) | `MatDock.tsx` `fitMat` |
| 3 | tablet / phone: the raised mat (a 656 x 1042 card / 378 x 695) sat on top of the decision sheet (495 px of 543 covered) and on the zoom column | 820x1180, 390x844 | the mat stops at the top of the sheet (`maxHeight` uses `dockPads().b`), the sheet folds to its headline (peek) while a mat is up and returns to its size after (unless you moved it); the zoom column and ticker hide while a mat covers the board | Common region, Selective attention, Tesler | `MatDock.tsx`, `popover_rule.ts`, `table_hud.css` |
| 4 | phone chat sheet (390 x 675) covered the whole decision sheet | 390x844 | the chat sheet stops above the sheet's top edge; the sheet folds to peek while the chat is up (the headline "Your decision" stays visible) | Common region, Zeigarnik (the unfinished decision stays in view) | `chat_state.ts` `placePopover`, `popover_rule.ts` |
| 5 | phone top bar: the Confirm button (113 px) sat on top of Undo (18 x 34 px overlap); the bar ran 30 px out of room | 390x844, Step stop | phone tightening: smaller seg / Confirm padding, the bar's middle clips instead of pushing, 36 px Undo / Menu | Fitts (Confirm is big and clear of small targets), Proximity, Prägnanz | `table_hud.css` |
| 6 | phone strip: the Larkins chip ran under the Chat button, no hint that the row scrolls (known gap of the builders) | 390x844 | the chip row is clipped to its own box with a 20 px edge fade | Law of Common Region, Zeigarnik (more = visible cue) | `table_hud.css` |
| 7 | narrow sheet: the grip button and the Parliament arrow button overlapped (36 x 36 px) | 390 / 820 | the grip is `calc(100% - 56px)` wide, the arrow sits beside it | Fitts (no two targets on the same pixels) | `table_hud.css` |
| 8 | the full-height result sheet (game over, `winH - 64`) covered the chip strip (26 px) and the zoom column | 390x844 | full sheet = `winH - 100` (below the 44 px bar + 46 px strip); zoom and ticker hide under a full sheet | Common region, Proximity | `dock_state.ts`, `table_hud.css` |
| 9 | 21-30 px high targets: the Guide's `Off` / `Brief` / "Why, tip, next" / "This phase" / "This turn" / "Explain this", the decision's small chips (`Enlist`), the mat's `Pin` / `Close`, the chat's thread chips / `To` / "A promise", the strip's last-said preview (28 px), 12 Menu controls (Theme, Pause, speed, "Opponent speed", "Show everyone's hidden cards"...) | every size | one rule: a 32 px floor (36 px on touch) for every control in the table's chrome (`[data-hud]` and the menu), and labelled checkboxes get a 32 px label; the preview is 32 px | Fitts | `table_hud.css`, `Header.tsx` (menu tagged `data-hud="menu-pop"` so it is audited) |
| 10 | the audit's own gaps closed while auditing: dropdowns inside the top bar were counted as part of it; scrolled-out chips counted as overlapping; the Shield had no check | tooling | popovers / dropdowns are separate clusters; targets are clipped to their scroll box; full-window modals are audited on their own card | n/a | `ux_audit.js` |

Not violations (reported as notes by the audit, by design): a pinned family mat covers 50-100 % of the board's centre band (you asked for it; it is the decision's own surface when it auto-raises), the chat covers 43 % of the band at 1280x720 (360 x 266, above the strip, left of the dock), the Menu / Playback dropdown covers the dock or chip strip while open.

## After
All six sizes x light / dark x the states above report `ok=true` with no problem line (`__uxStates` output kept in this conversation; `after_*.png` for the key ones). Floating clusters: 4 at rest (top bar, strip, dock-or-handle, zoom) + the ticker while it shows + at most one popover = 6 at the very most. Hot-seat Shield audited at all six sizes, clean.

## Laws of UX, where the fixes sit
Fitts (9, 5, 7), Von Restorff + Selective attention (1: one popover, one thing), Hick (1), Common region + Proximity (2, 3, 4, 7, 8), Zeigarnik (4, 6), Tesler (3: the sheet and the mat arrange themselves), Prägnanz (5). Jakob is unchanged (chat bottom-right, zoom at the board's corner, transient toasts).

## Tests
`test/ux_audit.test.tsx` (12): one-popover rule both ways, a hover does not count, sheet folds / restores / is not forced back, phone placement above the sheet, full-sheet height, 1280 mat beside the panel, the audit script parses and installs `__uxAudit`. Existing `table_layout`, `table_mats`, `table_chat_popover`, `table_dock` unchanged and green.

## Left / gaps
* At <= 1100 px wide (no real window is that small on desktop, a half-screen browser is) the mat can still cover part of the panel (k would fall under 0.40).
* A pinned or auto-raised mat covers the board's centre; it is a user-chosen overlay, so it is a note, not a failure. The camera does not shift the board out from under it.
* The ticker can still cover a corner of the board for ~6 s.
* The popover rule closes the chat when a decision auto-raises a mat: a half-typed line is lost (the composer's draft lives in the component). The unread badge and the lines stay.
* Screenshots are 800 px wide downscales from the Browser pane (the pane is smaller than the emulated window); read them for layout, not for type size.
