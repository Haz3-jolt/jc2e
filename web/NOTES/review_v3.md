# QA of mats + ships + motion (task: review:v3)

Played on the default table screen in the Browser pane: 1710 4p (1 human + 3 bots) at 1500x900 and phone 390 (dark), Crown solo on phone and desktop (light), fixtures hiring_pick-1, ops_shipping_action-3, parl_tax_return-1. Mat hover / pin / switch, family_action and shipyard buys by clicking the mat, a writer placed on the board, london_retire by clicking a prize, hiring_pick by clicking a candidate box, ship cards, sea list, phone bottom sheet. Frames over ~20000 samples at Normal pace: p95 9.2 ms, max 26 ms (one 1 s gap is the hidden pane throttling rAF), no long tasks, no console errors, 2 animations left running after game over (nothing stuck).

## Fixed
1. Mat ring labels ("Shipyard . £2", "Workshop . £5") had `pointer-events: none`: clicking the words did nothing (only the 42 px ring answered). `styles/table_mats.css`.
2. Phone: the toast column and its "Recent" button sat at the top on the chip strip, hiding the third and fourth family chips and the raised mat's Close button. Toasts now start below the strip and step aside while a mat is up. `table_mats.css`.
3. Phone: a pinned mat stayed up (covering the whole map) when the next step of the decision (where the writer goes, which share) was on the board. A pinned mat now lets go when the decision moves to board-only rings on a narrow screen. `MatDock.tsx` (`useAutoRaise(narrow)`).
4. Dock bar button still said "Families" and scrolled to the tray that now holds only Parliament: now "Parliament". `Dock.tsx`.

## Remaining
- P2 phone: ships are ~18 px at the phone's start zoom (9 px at Fit), so tapping one needs a zoom first; the sea-zone list is the only larger target.
- P2 Hotspots.tsx still rings ship slots at 40 pt (ships_vacant gap).
- P3 switching the pinned mat remounts the body: the panel flashes dark for ~0.3 s while its entrance animation starts (in a hidden pane it looks black).
- P3 `.mat-hot` keeps its pulse under prefers-reduced-motion (deliberate attention cue, but still motion). Reduced-motion itself could not be emulated here; CSS and the unit test cover it.
- P3 the mats' own slide and pop timings do not follow the bot pace (--t-speed); only reduced-motion turns them off.
- P3 `/?fixture=` + dock open at 1500x900 leaves the board width-limited with an empty band below it (about 290 px).
- agents_runtime_games.test.ts (4 failures) and a TS7006 in agents_runtime.test.ts line 265 belong to the agents work, not the table.
