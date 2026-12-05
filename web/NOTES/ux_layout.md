# ux_layout: the table's HUD, reorganised (task chrome_layout)

Feedback: "ui is crowded and overlaps. reorganize, move chat out, make it less invasive, look up the laws of UX". The table screen had ~12 clusters floating over the board at once (Recent button over the pace toggle, two rows of family chips, engine-log toasts, Follow/Free + 4 speeds + Pause + Replay, Fit + Follow decision + zoom, Talk, a cost chip on top of "Follow decision", a huge speech bubble over the map, a dock cut off at the edge). Now: five zones, one z-index scale, nothing loud unless it needs the player.

## The zones (every cluster carries `data-hud="<zone>"`)
| zone | where | what | files |
|---|---|---|---|
| Z1 `topbar` | top, 44 px, the only top chrome | brand, `Turn n/N`, (Crown cubes), then the playback group `playback`: **[Step \| Auto]**, **[Playback v]** (popover `playback-pop`), and only while the table is open in Step: who is about to act (one line) + the big **Confirm** at the end; right: **Undo**, **Menu** (theme, help, pause live in the Menu / popover) | `Header.tsx` (compact), `PaceBar.tsx` `PlaybackBar`, `SpectateDock.tsx` `PlaybackMenu` |
| Z2 `strip` | bottom, 48 px, full width (narrow: the same strip along the TOP under the bar, chips only) | family chips (piece, name, purse, thinking dot; hover = mat, click = pin, double-click or F = find its pieces on the board), then ONE line of what was last said (speaker + truncated text, ~6 s, fades), then **Chat** (unread count) and **Parliament v** | `MiniBar.tsx`, `table_dock.css` (strip), `table_mats.css` (chips) |
| Z3 `dock` (+ `dock-handle`) | right panel (bottom sheet <= 900 px) | Guide + Decision, Log / Trade (/ Crown). No Chat tab. Collapses to a slim handle | `Dock.tsx`, `dock_state.ts`, `table_dock.css` |
| Z4 `zoom` | bottom-right corner of the part of the board the dock leaves free, one vertical column | `+`, `-`, `Fit` (the "Follow decision" button is the popover's "Frame decision") | `Table.tsx` buttons, restyled and tagged by `table_hud.css` / `TableShell.tsx` |
| Z5 `ticker` | under the top bar, top-left of the board | ONE transient line of what the other seats just did (6 s, fades, click = look again). A "find this family's pieces" caption takes its place | `SpectateDock.tsx` `Ticker` |
| popovers | only while open | `chat` (the messenger popover, chat task), `playback-pop`, `mat-pop` (the raised family mat) | |

Removed from the table screen: the engine-log toasts and the "Recent" button (`<Toasts quiet/>` still collects the history; classic keeps its toasts), the second chip row at the top (SpectateDock), the speed/pause/replay/follow row, the Talk button, the cost chip (cost is in the Menu), the big speech-bubble tooltip (`.ag-bubbles`, hidden by `table_hud.css`; agent speech is the strip line and the chat), the text "X is thinking" bar (kept for screen readers, the dot on the chip is the indicator).

## Laws of UX, applied
* **Hick / choice overload, Tesler**: speed, pause, step, replay, follow/free and frame-decision are ONE popover; the bar shows only the mode (Step | Auto) and the current speed or "Paused".
* **Miller / chunking**: top bar = 3 chunks (identity, playback, Undo/Menu); strip = 3 (families, last said, Chat/Parliament); the popover has 2 labelled groups (Speed, Camera) of <= 6 controls.
* **Proximity, common region, uniform connectedness**: related controls share one bounded bar or one bordered popover; unrelated clusters are in different zones with >= 12 px between them (audited).
* **Fitts**: Confirm is 40 px high x 112+ px wide, at the end of the playback group; primary targets >= 40 px (Confirm, chips, Chat), secondary >= 32 px (checked by `__hudAudit()`); the zoom buttons are 40 px (44 on touch) and no longer clustered with a row of small ones.
* **Von Restorff**: the accent colour is reserved for Confirm (and the decision in the dock); Step/Auto, speed and the zoom buttons are neutral ink on paper; "Paused" is an amber outline, the unread count a small accent dot.
* **Selective attention / cognitive load**: nothing animates unless it needs you (the stop slides in once; the ticker line and the "last said" line fade by themselves; the pulse is only on the chip of the seat to act and on a `call` chip).
* **Doherty**: the thinking dot stays on the family chip; a spinner "Asking the table..." shows while the windows are polled; the Confirm button shows "Closing..." while the last answers come in.
* **Zeigarnik**: unread chat = a count on the Chat button, never a popup; "N new" next to Confirm opens the chat.
* **Jakob**: chat is a bottom-right messenger popover with an unread badge and key C; zoom +/- sit at the board's corner; toasts are transient.
* **Serial position**: the primary action ends its bar (Confirm last; Chat/Parliament last in the strip).
* **Aesthetic-usability / Pragnanz**: one 44 px bar, one 48 px strip, 12 px gaps (`--hud-gap`), aligned right edges (dock, zoom, chat).
* Game-HUD guidance: the centre and lower-middle of the board stay clear (audited), at most one primary persistent cluster (top bar) plus one small secondary (strip), transient things fade, <= 900 px collapses to chips and a bottom sheet.

## One z-index scale (`styles/table_hud.css`)
`--z-board:1 --z-pieces:10 --z-hotspot:20 --z-hud:40 --z-dock:50 --z-popover:60 --z-modal:80`. The table's own stylesheets (`table_shell`, `table_dock`, `table_mats` chrome, `table_spectate` controls, `pace`, `table_hud`) use the tokens only; the numbers left are INSIDE the board / mat canvas (`.spec-root` 750, `.mat-*`) and are asserted by `test/table_layout.test.tsx`. The top bar is at `--z-popover` so its popovers pass over the dock; a mat the decision needs (`.hot`) is one above the chat popover; `.ag-top` (the agents' error banner, a portal) starts under our 44 px bar at `--z-modal`.

## Shared contracts (for the other tasks)
* `data-hud` on every cluster; `window.__hudAudit()` (`hud_audit.ts`) returns `{viewport, zones, problems, popovers}`: overlaps between zones, clusters outside the window, the board centre / lower-middle covered, sideways page scroll, controls < 32 px, unnamed buttons. `auditBoxes()` is the pure part (tested).
* `hud_state.ts`: `hud.chatOpen` (remembered in `localStorage`, closed by default), `toggleChat / openChat / closeChat / setChatOpen`, `shortcutApplies(event, key)` (a key that is not meant for a field being typed in). The chat task's `chat_state.ts` mirrors it. The "C" key is bound by the chat task's `ChatButton` (mounted in the strip), Escape by the popover; TableShell binds neither.
* `TableShell` sets `--hud-pad-r` / `--hud-pad-b` on the shell (what the dock and strip take) and the class `chat-open`; `:where()` defaults for `[data-hud="chat"]` in `table_hud.css` (zero specificity: the chat's own CSS wins). The chat button is `<ChatButton class="chat-btn"/>` in `MiniBar.tsx`; the strip's preview is `<SayPreview seat/>` inside `LastSaid`.
* `MatChips` (MatDock.tsx, small additive edit) takes `extra(id)` (rendered inside each chip: the thinking dot) and `onLocate(id)` (double-click / F). The narrow `.matstrip` in MatDock was dropped: MiniBar renders the narrow strip. `fitMat` leaves a 56 px column free for the zoom corner. The raised mat has `data-hud="mat-pop"`.
* `SpectateDock.tsx` exports `PlaybackMenu({open?, extra?})`, `Ticker`, `frameDecision()`; `focusFamily`, `focusMove`, `replayLast`, `stepMoves`, the store and the controller are unchanged. `TICKER_MS` is 6000 and the ticker keeps ONE line.
* `PaceBar.tsx`: `PlaybackBar` (top bar), `PaceBar` (the old card, still rendered by its tests), `openChatTab('chat')` opens the popover. `Toasts` takes `quiet`.
* `dock_state.ts`: `MINI_H` = 48. `Dock.tsx` falls back to Log when something sets `ui.tab = 'chat'` and opens the popover instead.

## Keyboard
Space / Enter = Confirm (Step, table open; not while typing or on a button); C = chat; Escape closes the Playback popover, the Menu, the chat (from inside it) and the raised mat; every control of the HUD has a 3 px accent focus ring and an accessible name; the playback popover takes focus on open and gives it back to its button.

## Verified (headless-browser pane, fake-model game with a person, 2 agents and a bot, `agentFake`; `__hudAudit()` after each)
1500x900 light + dark, 1920x1080, 2560x1440, 1280x720, 1000x760 dark, 900x700 (sheet), 390x844 and 360x640 (phone, popover open): no problems reported (no overlaps between clusters, nothing outside the window, no sideways scroll, no control under 32 px, no unnamed button). Popover-vs-cluster overlaps are listed separately by the audit and only occur while the raised mat covers part of the dock at <= 1300 px (existing "the mat may cover part of the panel" rule).
Tests: `test/table_layout.test.tsx` (zones, playback group, keys, zone geometry at 11 window sizes x dock open/collapsed, the audit, the z scale); updated `table_spectate`, `agents_chat_ui`.

## Gaps
* The family mat (a popover) still covers the lower part of the dock at <= 1300 px when there is no room beside it (existing rule); at wider windows it stops short of the zoom corner.
* The zoom corner is two boxes from `Table.tsx` (`.table-ctl`, `.table-cam`), tagged and restyled, not one element.
* The ticker is placed over the board's top-left; it fades and lets clicks through when it sits on a decision's ring, but it can cover a printed track for a few seconds.
* Chips scroll sideways when more than ~5 families fit nowhere (phones); there is no edge fade hint.
* Pixel checks were made with synthetic window sizes in the Browser pane (no real touch device).
