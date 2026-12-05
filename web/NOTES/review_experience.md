# QA of the new experience (task: review:experience)

Played on the default screen (TableShell) in the Browser pane, one own tab: 1710 4p (human + 3 bots, seed 21), 1758 hot-seat (2 humans + 2 bots), Crown solo 1710 and a 1813 two-human Crown game; 1500x900, 1920x1080, 820x1180, 390x844; light and dark. Human decisions were driven by clicking board hotspots (writer boxes, debt / allocation rings, army moves with source then destination, dividend track, vote track, trade) and the dock. Four whole games were also bot-played through the live UI (1710 std, 1758 hot-seat, Crown solo, 1813 two + Crown): no console error, no stuck state, every game reaches Game over.

## Fixed here (small, local)
1. Camera race: a Follow glide queued behind the previous one fired AFTER a human decision had framed its hotspots (2 of 3 "Move regiment" rings were off-screen until "Follow decision" was pressed). `SpectateDock.followCamera` now re-checks `humanDecisionPending()` when the timer fires.
2. Floating chips / ticker / control row sat on top of decision hotspots (and their labels) and ate clicks: they now fade (`.under`, 16% opacity, clicks pass through) while they overlap a `.t-hot` / label (`useClearOfHotspots`, 250 ms poll). `SpectateDock.tsx`, `table_spectate.css`.
3. Hotspot labels had `pointer-events: none`, so clicking the words ("Move regiment", "Borrow +£5") did nothing and on a phone the ring is only ~14 px wide: the label is now part of the button (`table.css`, last rule).
4. Game over in the dock: the podium's family banner (110-150 px) left the name 34 px ("Th...", "Hast..."): `.dock .go-row` columns (`table_dock.css`).
5. "Explain this" was never fed: `Dock.tsx` now passes the spectate feed's last non-local move (`GuideWithMove`).

## Open, prioritised
P1
- none found: no crash, no stuck state, undo (also across the hot-seat shield), reload resume (per tab), Setup, `/?classic`, hot-seat Shield and mini-bar seat switch all work.
P2
- The first-game Guide is Full and eats about half the 900 px panel: the actual buttons ("Done transferring", "Roll", ...) sit below the fold (y 1033 of 900 at 1500x900) with no on-board equivalent. Idea: a sticky footer in the dock for the primary action, or Brief by default in the dock.
- Two narrations of a bot move: toasts (top-left, up to 3 + "Recent") and the spectate ticker (bottom-left). Together they cover ~20% of the board at 1500x900 and in a Crown game (3 toasts + ticker). Idea: on wide screens keep only dice / result toasts, or hide toasts while the ticker shows the same move.
- Phones: the spectate control row (Follow / Free / Normal / Pause / Replay) plus Fit / Follow decision / zoom take two bands of ~45 px of a ~455 px board area; hotspot rings are ~14 px (labels are now tappable). Idea: collapse the controls into one icon button on <= 600 px.
- Decision frames that are a single small thing (the balance track) zoom to 4.3x and lose the board around them. A minimum frame (1300 x 760 board points) was tried and reverted: bottom-of-board tracks then end up under the control row. Needs a top/bottom aware free area before it can be done.
P3
- Family chips sit at the top edge of the free area, over the board's top row (Bombay army hotspot, "1 -> F" badges): faded now, but a real top pad in `dockPads` would be cleaner (`freeArea` is top-left anchored, so it needs an offset).
- Hot-seat: the other human does not see what the previous human did (their move is "local" at the time it is made); only the toasts show it.
- Elephant / "In port" box etc. were not re-inspected (visual_fixes owns them).
- `window.__spectate`, `__tbl`, `__table` debug handles are left in on purpose.
- botUntil() sets bot pace to Instant as a side effect (scripted checks only).
