# Cinema: the replay of what the last move did (task: cinema_ui)

> **Update (cinema_flow):** the replay is now Auto by default (advances by itself, Hold / Space / Esc, Operation results do not block); Click-through below is the old behaviour. See `cinema_flow.md`.

"Events in India should not resolve instantly": the engine hands over the moments of an apply (`apply(state, action, { beats: true })` -> `result.beats`, see `engine/NOTES/beats.md`,
`beats_revenue.md`, `beats_ops.md`), and the table replays them one click at a time over the real board: the event tile is drawn from the pile and lies over the map until read, then the event
resolves with the real pieces hopping / dropping / flying, Revenue pays its bill line by line, London / Bonuses / Upkeep / Operation dice tumble. UI-only: the real state has already advanced.

## What the player sees
* Bottom-centre bar (`data-hud="cinema"`, moves to the top when the beat happens down there, e.g. the Balance track): progress ("Events in India · event 2 of 4 · step 4/11"), a narration line (the engine's own plain-English text,
  `Player N` -> name, ids -> printed names), **Skip event** (jump to the end of the current event / line; again = the next one) / **Skip all** / **Play on** (auto-plays to the end of the current event / line) / **Next** (Space, Enter, ->),
  **Full | Brief** (Brief = per event: the storm, each tile's draw and its last moment; per revenue line; London / Bonuses / Upkeep / Operation results). **Hold Space** plays on (not through the event card).
* Event card: the tile lifts off the printed marker of the Events pile (the painted back near the region), grows over the map (dim backdrop, a dialog), flips to its printed face and says in plain words what it is,
  where it strikes and what it will do. Continue (Space) shrinks it to a corner thumbnail (click = read again) while the following moments resolve on the board. One card per `event_draw`.
* The board: layers draw the beat's snapshot (below), so existing motion does the work (pawn hops along the Balance / Debt / Standing tracks, pieces glide, a Closed token fades in). On top, `CinemaFx` (board points): rings round what
  the beat is about, an arrow for a cascade hop / the Elephant / an invasion / a writer placed, a Closed token **dropping** onto its order, **coins** flying along the beat's `data.flows` (Balance pawn -> Debt track / army boxes / sea trays /
  the Court, a family's purse = a point just past the bottom edge above its chip, the bank = up and away), the real **dice** tumbling onto `data` faces (storm die, ship storm rolls, officer rout, attrition, trade / deploy / administer / loss), badges ("-£4", "8 vs 5", "Total 3: fatigue").
* Revenue ledger (in the bar): Balance now ("from £33") + one chip per line as it happens (Calico, Debt interest, each Army, each sea, loans, expectations met / missed, dividends); a firm's own bill is a grey chip, never in the Balance.
* The camera frames each beat's places (`camera.ts beatFrame`, min 640 x 380 board points) with `focusRect`; at the end it goes back to what the pending decision is about (or the whole board). A hand-placed camera is left alone for 5 s in Play on.
* While it plays: the decision dock is folded / the phone sheet drops to its headline (`useDockAway`), raised mats are hidden, the board's own buttons are asleep, the move-feed ticker is quiet (the cinema narrates instead), the chat popover is closed.

## How it hangs together
| file | what |
|---|---|
| `components/table/cinema/cinema_state.ts` | the store (`cinema`: mode, active, beats, all, idx, before, cardOpen, auto, seq, jumped), pure helpers (`briefFilter`, `segKey/segRange`, `progressOf`, `viewOf`, `drawBeatOf`), moves (`nextBeat`, `skipEvent`, `skipAll`, `setAuto`, `reopenCard`, `endCinema`), the hook registered with the session (`setCinemaHook`), `playerMounted` |
| `cinema/narrate.ts` | pure: `narration`, `headline`, `diceOf`, `tileCard` (event card text), `ledgerLine`, `ledgerUpTo` |
| `cinema/camera.ts` | pure: `beatFocus(beat, prev)` -> frame rect, rings, dice place; `anchorPoint('balance' / 'debt' / 'office:x' / 'order:x' ...)`, `beatFrame` |
| `cinema/fx_plan.ts` | pure: `planFx(beat, prev, key, env)` -> coins (from `data.flows`, else the old special cases, else `planMotion` of the two snapshots), dice, rings, arrows, drops, badges |
| `cinema/CinemaFx.tsx`, `EventCard.tsx`, `Ledger.tsx`, `Cinema.tsx`, `CinemaSetting.tsx`, `cinema_dev.ts` | the pieces; `Cinema` = bar + keys + camera + autoplay + dock-away, mounted by `TableShell` |
| `styles/table_cinema.css` | all the CSS (tokens, `--t-speed`, reduced motion) |
| `test/table_cinema.test.tsx` | 27 tests on beats recorded from real rule-bot games (Brief, segments, narration has no ids, every frame / ring / flight finite, ledger, event card for all 20 tiles, state moves, the session hook, rendering) |
| `scripts/cinema_fixture.ts`, `fixtures/cinema/{events,revenue,london,operation}.json` | recorded `{before, beats}`; `__cinema.fixture('/fixtures/cinema/events.json')` plays one |

Hooks in shared files (all small, append-only): `session.ts` (`CinemaHook`, `setCinemaHook`, `cinemaBusy`; `act()` asks for beats when the hook `wants` them, offers them to the hook BEFORE `session.set` so the first render already shows beat 0, and skips `pushMove` for a played move;
the bot runner / `stepBot` stand still while `cinemaBusy()`), `agents/driver_session.ts` (the agent runner loop returns while `cinemaBusy()`; `endCinema` pokes the session so both runners look again), `kit.tsx` (`useGameView()`; `useTable()` returns the snapshot, no options, no targets while it plays;
every layer already uses `useTable`), `TableShell.tsx` (`<Cinema/>`), `Header.tsx` (the Replay Full | Brief | Off row in the folded "Pace and AI players"), `hud_audit.ts` / `scripts/ux_audit.js` (`cinema*` zones count as transient, like popovers).

* **Who asks for beats**: only `act()`, only while a person is at the table (`seatKinds` has a human), a `<Cinema/>` is mounted (the classic dashboard has none) and the setting is not Off. Headless games, tests, undo / load replays never carry beats. Reload, undo, load, new game and leaving end it (`onSessionReset`).
* Setting: `jc2e.cinema.v1` = full | brief | off (default full), Menu -> Pace and AI players -> Replay, and the Full | Brief switch in the bar (re-filters the rest of the replay).
* Motion: speed `--t-speed` / `ms()`; Instant pace and prefers-reduced-motion: no flights, no tumbling, no flip, instant snapshots, still click-through. `Skip event` shows the end state without flights.
* Dev: `window.__cinema` = `{store, simulate(kinds), play(rec), advance(kinds), fixture(url), autopilot({human, everyMs}), next, skipEvent, skipAll, mode}`; `advance(['event_draw'])` plays the live game forward with the rule bot (no cinema) up to the apply that makes such a beat and plays that one for real.

## Verified
Browser pane (1400x860 dark + light, 1100x680, 390x844 phone): events (storm die, draw card -> thumbnail, closed orders with the Closed token drop, cascade arrow, peace, elephant), Revenue with the real engine beats (ledger, coins, pawn hops, ring on the army boxes), a London attrition roll
and a trade roll (dice + badge), Instant pace (no flights, card already flipped), hold-Space autoplay (stops at the end of the event, stops on release), `__hudAudit()` and `__uxAudit` clean at 1400x860 and 1100x680 and on the phone.
**Real agents** (human + Haiku + Haiku + Sonnet, table talk Quiet, Auto pace): fast-forwarded with the rule bot to the Revenue apply, un-paused: the agent runner waited through the 12-beat Revenue replay, Walsh (agent) then decided the dividends (1 real call),
the 10-beat Events replay played, then the agents carried on in Parliament; about 7 calls through `/api/llm`, no stall, no error.

## Known gaps
* The family chips (cash), the Tray and the open mats read the LIVE state, so a family's purse already shows the end of the Revenue / Bonuses while the coins are still flying to its chip.
* The hot-seat Shield (another person's turn next) covers the bar like everything else: pass the device and the replay is still there.
* An agent's own move that starts a replay has no ticker line (the cinema narrates it instead).
* The bar can still hide a thing the beat is about when both the top and the bottom slot would (it picks the slot that hides less); a very small window may need the camera's Fit.
* Brief re-filtering after another apply is appended while it plays is approximate (rare: only programmatic callers can apply during a replay).
* `Skip event` at the card of a tile jumps to the end of that tile and does not show the card.
