# The grand table: full-bleed board + floating dock (task: layout_grand)

User feedback that drove it: "doesnt feel as grand as the huge board out ... harder to see what everyone else is upto". Before: a ~550 px tall strip with two phase roadmaps (Header and Guide) above it and a tall guide card pushing the decision down.

`TableShell` is now the DEFAULT game screen (`main.tsx`): `/` renders it; the old dashboard screen is `/?classic` (`/?table` still works and means the same as `/`).

## Layout (`TableShell.tsx`, `styles/table_shell.css`, `styles/table_dock.css`)
- Slim top bar (`Header compact`: brand, turn, Crown cubes when there is a Crown, bots / undo / theme / help / menu). No Company pill (pawns on the board show Standing, Balance, Debt) and no phase ribbon (the printed phase track shows the phase). The old screen keeps both (`<Header />` without the prop).
- The stage (`.tshell-stage`) is the whole window width and the rest of its height. `Table` fills it (`.tshell .table-vp` height 100%, no aspect ratio), on a dark "table top" with a shadow under the board.
- The Tray is below the stage ("On the table"), reached by scrolling, a button or the mini-bar. The page scrolls, the dock / mini-bar are fixed or inside the stage.
- Phones / tablets (<= 900 px) get a bottom sheet; wider screens a right-hand panel.

## The dock (`Dock.tsx`, `dock_state.ts`)
- Contents: the Guide (`<Guide compact />`: the guide owner's one-line Brief or Full card, phase roadmaps hidden by CSS) above the Decision / GameOver. Behind the "Log & trade" button (a two-way switch in the dock bar): the Log / Trade / Crown tabs. Both halves stay MOUNTED (the decision view puts its hotspots on the board while mounted); the hidden one is `hidden`, a collapsed dock is `inert` + `visibility: hidden`.
- Wide: panel `clamp(340px, 26vw, 420px)` (320 px from 901 to 1200), collapses with `»` to a 40 px handle on the right edge that says "Your decision" (pulsing) when a human decision is pending. The choice is remembered (`localStorage jc2e.dock.v1`, try/catch).
- AUTO FOLD (wide only, `foldPlan`): while only bots decide the panel folds itself so the whole board is on show (with the spectator's follow camera and ticker, that is "what everyone else is up to"), and opens again at your next decision. A panel you collapsed yourself stays collapsed (the handle pulses); one you opened by hand during a bots' turn stays open (autoFold off). While the bots play the dock shows the Log instead of the decision.
- Narrow: bottom sheet, three sizes (peek 96 px / half 46% / full), drag handle (pointer drag snaps to the nearest size, a tap, Enter or Space folds / unfolds, Up / Down arrows step). The peek row shows who acts and the first sentence of the step, plus your purse; a round button beside it jumps to the Tray (and back). A decision answered on the panel (no board hotspots) unfolds a peeked sheet by itself; the end of the game opens it full. Opening the Tray folds the sheet to peek.
- `skip to the decision` opens a collapsed dock first.

## The camera accounts for the dock (`Table.tsx`, `dock_state.ts`)
- `dockPads()` = how many pixels of the table viewport the dock (right) and the mini-bar / sheet (bottom) cover. `Table` measures its camera viewport as the viewport MINUS those pads (`freeArea`), anchored at the top-left, so every `focusRect` / `fitAll` / Spectate frame / Guide frame anywhere frames inside the visible area without knowing about the dock (this replaces "add a right padding to focusRect"; `view.ts` is unchanged). The board image still spans the whole viewport, so the part under the dock is simply behind it.
- When the pads change (dock opens / folds / resizes, sheet size changes) `reframe()` keeps what the camera was showing: a decision frame is re-framed, Fit stays Fit, an auto camera fits the same board area into the new free space, a hand-placed camera keeps its centre. The stage glides (`.glide`, 0.5 s) only while `view.auto` is true, never during a drag or wheel.
- Zoom / Fit / Follow buttons and the spectator's controls sit in the free area (`--pad-r`, `--pad-b` set on `.table`).
- Phones: the camera starts framed on the map (right 40% of the board) when nothing else frames anything, and a frame is never shown smaller than 0.32 px per board point (`usePhoneFloor`): the Guide's, a decision's or the spectator's frames can be wider than a 390 px screen and would leave unreadable pieces. Fit (button) still shows everything.
- The board image carries the 1600 px render as a CSS background so the table is never an empty box while the 3400 px one downloads.

## The mini-bar (`MiniBar.tsx`) and Tray (`Tray.tsx`)
- Fixed band along the bottom of the window (wide screens): the viewer's family piece, purse in real coin art (`Purse`), their enterprise / spouse / blackmail cards as a real-card stack (`CardStack`, click opens the card viewer; another family's face-down blackmail never shows its identity), and "Parliament & families" (becomes "Back to the board" once the page is scrolled down). Whose purse: the viewer at the table, else the first human seat; no humans -> "Watching the bots play".
- On narrow screens the purse lives in the sheet's peek row.
- Tray itself unchanged apart from smaller dial / Opposition tile on narrow screens.

## Files
New: `table/Dock.tsx`, `table/dock_state.ts` (named so because `Dock.tsx` and `dock.ts` collide on case-insensitive disks), `table/MiniBar.tsx`, `table/shell_hooks.ts`, `styles/table_dock.css`, `test/table_dock.test.tsx`.
Changed: `table/TableShell.tsx` (rewritten), `table/Table.tsx` (camera measure / reframe / glide / pads / board backdrop), `Header.tsx` (`compact`), `Guide.tsx` (`compact` prop: the guide owner turned it into a style hook and added the Brief / Full button in the card body), `styles/table_shell.css`, `main.tsx` (default screen, `?classic`), `test/table_shell.test.tsx` untouched (still green).

## Verified (Browser pane, real bot-played games; light and dark)
1500x900, 1920x1080, 1366x768, 1024x768, 820x1180, 390x844. Fit with the panel open is 1094 px wide at 1500 (1484 at 1920); with the panel folded 1452 px; a decision frame fills the free area. Hot-seat Shield covers everything and the mini-bar follows the claimed seat. `/?classic` shows the old screen.

## Known gaps
- With the panel open the Fit overview is ~73% of the window width (the panel covers the map side of the board); the grand overview is the folded one, which is why the panel folds itself on bot turns.
- Sheet drag and keyboard stepping verified by clicks and DOM state, not with a real touch device.
- The Guide's Full level (a first game) is still a tall card inside the dock; the guide owner's Brief / Full switch controls it.
- Hidden `decision-slot` / `side-slot` halves stay mounted (needed for the hotspots); the Guide's road lists are rendered and hidden by CSS in the dock.
