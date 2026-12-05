# Table motion (task: animation)

Goal: every change on the table is a glide / fade / flight of a real piece, 150-650 ms, compositor only (`translate` / `scale` / `rotate` / `opacity` through the Web Animations API, the centring `transform` of a piece is never touched), never blocking input, off under `prefers-reduced-motion` and at the Instant pace.

## Files
- `components/table/motion.ts` — tokens (EASE, DUR), the global speed (`speedForDelay`, `setSpeed`, `effectiveSpeed`, `ms()`), the "table has settled" gate (`arm` / `disarm` / `canAnimate`) and a per-commit budget (`takeBudget`, 48): a redraw of everything (new game, undo, load) snaps instead of animating 700 nodes. Primitives `playEnter / playMove / playExit`, landing pads (`reserveLanding`), pure helpers `hopPath`, `arcPoints`, `bezier`, `tumbleFaces`, `flightCoins`, `assignKeys`.
- `components/table/MotionKit.tsx` (not `Motion.tsx`: macOS is case-insensitive and `Motion.js` resolved to `motion.ts`) — `<Presence>`, `<Fade>`, `useStableKeys`, `useHop`, `<MotionHost>` (mounted by SpectateLayer).
- `components/table/motion_plan.ts` — pure: after an action (before / after state + engine log) which coins fly and which dice tumble.
- `components/table/camera_tween.ts` — the camera tween (see below). `view.ts` got `smooth`, `Table.tsx` three small edits (ref on the stage, `useCameraTween`, `stopCamera` on pointerdown / wheel).
- `styles/table_motion.css` — the CSS tokens and every panel / ring transition on the same clock.
- `kit.tsx` — `At`, `Box`, `Ink` now animate themselves (props below).

## Speed
`MotionHost` maps the bot pace (`session.botDelayMs`: Slow 1100 / Normal 450 / Fast 150 / Instant 0) to a multiplier (1.56 / 1 / 0.58 / 0) and writes `--t-speed` on the stage and on `:root` (the dock and mats are outside the stage). Every CSS duration is `calc(var(--t-md) * var(--t-speed, 1))`, every JS duration goes through `ms()`. `prefers-reduced-motion` forces `--t-speed: 0 !important` and `.mo-root` (flights, dice) is hidden. Tokens: `--t-xs/sm/md/lg` (140/220/380/560 ms), `--t-ease`, `--t-ease-in-out`, `--t-ease-in`, `--t-ease-pop`.

## Pieces (kit.tsx), for every layer author
`At` / `Box` / `Ink` take optional motion props, everything else is automatic:
- a changed `p` glides (FLIP: the box is already at the new place, the visual offset runs to 0 on the compositor; a move interrupted mid-way continues from where the piece is on screen);
- a mounted piece fades / scales in after the table has settled (`from={pt}`: it travels from there, e.g. a card from the deck); hotspot rings (`t-hot-at`) fade only;
- `via={[pt, ...]}` waypoints for a changed `p` (pawns hop space by space; `useHop(track, index)` computes them);
- `pclass="member:2"`: when a piece of that class disappears in one layer and appears in another in the same commit, the new one glides from the old one's place (pensioner -> prize, officer in training -> army);
- `exit`, set only by `<Presence>`; `still` = never animate.
- **Stable keys**: key a piece by physical identity, never by slot. `useStableKeys(items, group, slot, ns)` gives keys where a piece that stays in its slot keeps its key, one that changes slot takes a same-`group` piece's key (it glides), the rest are new. Done for armies, prizes, family pieces of the Court (stock / court / pensioners / prison), London display cards (keyed by card id). **Offices and Map layers (other owner): `coinPile` keys by `value-j` (fine), writers `w-${pres}-${owner}-${n}` and officers in training are per box, so a writer moving from a Presidency box to an order on the map pops: wrap the list in `<Presence>`, use `useStableKeys` with group `writer:${owner}` over both lists, and give the `At` `pclass={'writer:'+owner}`; vacant / office cards are already keyed by office id.**
- Wrap a list in `<Presence exitTo={(key) => point}>` to keep leaving `At` / `Box` / `Ink` children mounted for the exit (fade + shrink, or fly to `exitTo`).

## Flights and dice (MotionKit.tsx, motion_plan.ts)
Every applied action (`moveFeed`) is turned into 0-5 coins and 0-3 dice groups, whatever seat played it (your own moves too):
- treasury up + Balance down = coins arc from the Balance pawn to the treasury stack (allocation); treasury down = to the place of the move (or fade upward when it has none) or back to the pawn; Balance income = from the place of the move; dividends = pawn to the Stock Exchange / Court. Coins are real `Coin` pieces of the real denominations (largest first, at most 5), staggered 70 ms, 0.64 s arcs. A landing pad is reserved so the coin that appears on the pile waits for the flying one.
- dice: every engine log line with `data.rolls` (trade / deploy / reroll checks) and the storm die lines tumble on the place of the move: `Die` faces cycle 9 frames from a deterministic generator (`tumbleFaces`: same move, same tumble, never Math.random), spin, land on the logged faces, the lowest die (the deciding one) glows, fade after 1.5 s.
- Nothing waits on any of it; all `pointer-events: none`.

## Camera
Before: only `auto` moves had a CSS transition on the stage (and it interpolated `translate()` and `scale()` separately, so a zoom drifted); Fit, Follow decision, +/- jumped. Now: `tableView.smooth` (set by `setView` unless it is a drag / wheel / pinch: `panBy`, `zoomAt(..., smooth = false)`). `camera_tween.ts` animates the stage transform with WAAPI along an ease-out path in (centre, log zoom) space (16 samples, compositor, 300-760 ms x speed), from where the stage IS on screen (read back from the running animation). A pointer down or a zoom / pan wheel calls `stopCamera`: the tween is cancelled and the shown camera becomes the camera, so nothing jumps. The `.glide` CSS transition is disabled.

## Panels
`table_motion.css` overrides `.dock.panel / .min / .sheet` and the camera buttons with the tokens. A new sliding thing (the player mat pushed down / pulled up) should use `.t-panel` (+ `.away` for the resting position) or write `transition: transform calc(var(--t-md) * var(--t-speed, 1)) var(--t-ease)` itself; animate `transform` / `opacity` only.

## Known gaps
- Offices / map layers still key by slot in places (see above); until they opt in, their pieces fade in / out and glide inside one box only.
- Exits are not animated for the ghost pieces (they are a live preview) and the map layer's pieces.
- The spectator's travelling clone (`spec-fly`) stays as a faint afterimage next to the gliding piece.
- No DOM test environment in vitest (node): the runtime behaviour was checked in the browser (see the task report).
