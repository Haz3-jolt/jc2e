# cinema_flow: the replay goes on by itself (task: cinema_flow, principle 4 of the "feels tedious" redesign)

Complaint: "too many confirmation prompts ... doesn't give the same feel as over the board". The audit (`flow_audit.md`) put the cinema at about 50 of the ~80 gate clicks per round:
every allocation / trade fill in Operation was its own one-beat replay ending in `Done`, every Events / Revenue / London beat needed `Next`, the event card needed `Continue`.
Rule now: **the table keeps moving at a readable pace; the person holds it, not the other way round.**

## Replay modes: Auto (default) | Click-through | Off
`cinema.play` = `auto | click` (`jc2e.cinema.play.v1`), `cinema.mode` = `full | brief | off` (`jc2e.cinema.v1`, unchanged). Menu -> Pace and AI players -> **Replay: Auto | Click | Off** (+ Detail Full | Brief), and an `Auto | Click` + `Full | Brief` switch on the bar.
Off = `mode off` (the remembered detail comes back with the next Auto / Click). **Click-through is exactly the old behaviour** (every beat blocks, Next / Play on / Done, Space, hold-Space).

## What blocks, what does not (`cinema_flow.ts isBlockingBeat`)
* **Blocking but self-advancing** (the table is the replay, agents wait, it ends by itself): Events in India (storm, tiles, Elephant, invasions...), Revenue lines (expense, calico, expectations, loan, dividend and the Revenue-phase money / standing / debt), London attrition rolls, Bonuses, Upkeep / Refresh.
* **Non-blocking** (everything else: Operation rolls, fills, payouts, effects, a Chairman's debt, a retirement / prestige pick, stray notes): `startCinema` returns **false**, the cinema does not take the move. The table keeps showing the LIVE state, the runners do not wait, the player can already act, the move feed carries on
  (ticker line, camera follow, the table's own coin flights and dice, the agents hearing of the move), and `ambient.ts` lays the engine's **extras** over the live board: rings, arrows (writer placed, army marching), the order value, "Success / 8 vs 5" badges.
  Coins and dice are NOT drawn by it (the move feed's motion already does). Consecutive moves **merge**: items on screen keep playing (same ids), new ones join, all go away about 1.5 beats after the last (`ambientTtl`), badges on one spot stack, at most the last 6 beats of one move.
  No button, no toast to dismiss, `pointer-events: none`.
* A move whose beats START non-blocking and then run into Bonuses / Revenue / Events (the last trade of Operation): the leading results go to ambient, the replay starts at the first blocking beat (its `before` = the snapshot of the beat before it).

## Cadence (`cinema_flow.ts`, pure, tested)
* Moment dwell = `1200 ms * speed^1.5` (speed = motion.ts `effectiveSpeed`: Normal about 1.2 s, Fast about 0.5 s, Slow about 2.3 s), per-kind weight (dice / verdicts x1.2, bookkeeping x0.7), +70 ms per word over 16.
* **Event card**: words / 4 per second, min 2.5 s, max 7 s (+ the flip time), then it shrinks to the corner thumbnail by itself.
* The speed Instant (bot delay 0) in Auto: no cinema at all (`wants()` false, the move feed narrates). **Reduced motion keeps a still replay**: fixed 0.9 s moments, no flights, the card is still read.
* The clock is `createCountdown` (pure): `sync(key, dur, running)`; Hold = not running (the time left is kept), a hidden tab also stops it. A **progress ring** (SVG, CSS animation, paused with the clock) sits on `Next` and on the card's `Continue`.

## Controls in Auto
Hold / Resume (**H** or **W**) freezes the countdown; **Space**, **->**, a **click on the board** (not a drag, not a button) = next moment now (at the card: close it); **Esc** = skip all; Skip event; Next (ring). Held Space does nothing special in Auto.
The event card has Continue (ring) + Hold, and a click on its backdrop continues. Another piece can freeze the cinema too: `holdCinema(true|false)` (also `__cinema.hold()`).
A hold from the global Wait is NOT wired (it is another engineer's store): call `holdCinema(true)` from there when it freezes the table, `holdCinema(false)` on resume.

## Files
`cinema/cinema_flow.ts` (new: blocking rule, cadence, countdown), `cinema/ambient.ts` (new: non-blocking extras store), `cinema/cinema_state.ts` (`play`, `held`, `setCinemaPlay`, `holdCinema`, split in `startCinema`, `wants()`), `cinema/Cinema.tsx` (keys, click-to-advance, countdown hook, ring, `AmbientLayer`),
`cinema/EventCard.tsx` (ring, Hold, backdrop click), `cinema/CinemaSetting.tsx`, `cinema/cinema_dev.ts` (`hold`, `playMode`, `autopilot({press:false})`), `styles/table_cinema.css`, `test/table_cinema_flow.test.tsx` (new, 22), `test/table_cinema.test.tsx` (state / render tests now run Click-through).
`session.ts` was NOT touched: the hook already lets `push` return false (the move is then pushed to the feed as before).

## Verified
* Unit (22 + 27): classification on real beats from 3 rule-bot games, cadence bounds for every real beat and tile, countdown with Hold / Resume, a whole events replay driven by the countdown, ambient merge / stacking / expiry, mixed split, Click-through unchanged, menu and bar rendering.
* Browser (dev server, real game: person + 3 agents): Events replay auto-advanced (storm 1.3 s, card read 6.3 s, then 1.2 s per beat), H froze it (ring paused, no advance in 3.5 s), Space went on, click on the board / card backdrop went on, Esc ended it; Operation result on the live board (green rings + "£6" badge, ticker line, decision dock live, nothing waiting); phone 375x812 bar (kbd hints hidden on phones); `__hudAudit` clean.
* **Real models** (person = rule-bot autopilot that never clicks, 3 real agents, Auto): from Operation of turn 2 the agents played on their own, the 23-beat Operation/Revenue replay ran 35 s and ended by itself, the agent then decided the dividends (real call), the 14-beat Events replay ran 33 s and ended by itself, Parliament continued: **0 clicks / keys for the whole stretch**, no stall. (That run still had the leading Operation beats inside the Revenue replay; the split above came after it and was checked on a live game with the rule bot.)

## Gaps
* A blocking move still skips `pushMove` (as before), so the ticker and the table's own flights do not narrate it and the agents' move feed misses it (pre-existing; the Operation results are no longer affected).
* The Events replay in Full is long (about 33 s for 3-4 tiles: card reading + about 10 beats each). Brief (or Esc) shortens it; I kept Full as the default detail.
* Ambient rings pulse until they expire (no fade-out); the coins of an Operation payout start from the table's own motion, which does not know the engine's flows (Balance -> army boxes etc.).
* Space does not "hold" (it advances); the global W / Space Wait is another engineer's control and is not wired to `holdCinema`.
