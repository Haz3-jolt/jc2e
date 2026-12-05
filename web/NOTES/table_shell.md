# Table shell + Tray (task: tray_shell)

`/?table` (with a game or `&fixture=`) now mounts `components/table/TableShell.tsx`; every other URL still mounts `Shell`.

## Files
- `components/table/TableShell.tsx`: header, Table, side column (Decision / GameOver, Log / Trade / Crown tabs exactly as in Shell.tsx), Tray, Toasts, Modals, Shield. Re-implements Shell's private hooks (skip link, `useTopbarHeight`, `useDecisionScroll`; the scroll targets are `.tshell-side` / `.decision-slot`) plus two narrow-screen helpers: a phone start camera (zoom 2 on the map when no decision frames anything) and a "Your decision" pill (shown <= 900 px while a human decision is pending and its panel is scrolled out of view).
- `components/table/Tray.tsx`: `Tray`, `Parliament`, `LawsInForce`, `SeatPiece`.
- `styles/table_shell.css`: layout + tray + camera buttons.
- `components/table/Table.tsx` (camera/UX only): `Fit` and `Follow decision` button row (`.table-cam`); `Fit` moved out of the zoom column. Follow frames the open decision's `focus` / hotspot anchors, disabled when it names none.
- `main.tsx`: only the `?table` line.

## Layout
- > 1300: board + tray left, decision column right (sticky, scrolls itself).
- 901-1300: board full width, then decision | log side by side, then the tray.
- <= 900: single column: board (<= 66svh; 601-900 `min(66svh, 68vw)`, <= 600 `min(66svh, 118vw)` so it is never a strip in a tall empty box), decision, tabs, tray.

## What the Tray shows (all pieces / real art, no text dashboard)
- Policy dial: the real wheel + arm (`DialWheel`), the PM's family piece resting at its corner with a printed-style "PM".
- Leader of the Opposition: the real printed lavender tile (`mats/office_opposition_leader`) with the leader's family piece on it; dimmed with no piece when nobody holds it.
- Law on the floor: the real card + law deck pile (real back, count). Support is NOT written here: it is the votes pawn on the board's votes track.
- Laws in force: one real card each, with a `tokens/passed_law` token on its corner (click opens the card viewer).
- Family mats: existing `PlayerMats` (all private-info rules live there), laid in an auto-fill grid.

## Gaps
- Family mats are still the existing text-heavy cards (not compacted further; a real-board family mat view is a later task).
- Deregulated flag, window-tax mark on the dial and the "extra window" are not shown in the tray.
- The sticky bottom-sheet decision was replaced by the "Your decision" pill (a sheet would cover the board the player is clicking on).
- Verified in headless Firefox (Marionette) because the Browser pane had no free tab slot: 1440, 1100, 820 (full page) and 390 (iframe), light and dark.
