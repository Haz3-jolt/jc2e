# flow_audit: how many clicks does the table ask for that a real board would not? (task: click_audit)

User: "feels tedious, too many confirmation prompts ... doesnt give the same feel as over the board". This note measures it. No product code was changed.

## Method
* Default screen (TableShell, 1440x900), 1710 Early Company, you (Hastings) + 3 Sonnet agents (Haiku windows, Normal talk, Standard), REAL models through the proxy (own server, PORT=5186, `[llm]` log: 335 calls in all = 119 Sonnet decisions + 216 Haiku window polls, 0 failed, $3.36; every agent stayed well under 150 calls).
* Two real games, 2 full rounds each (Family > ... > Parliament; round 2 includes London + Hiring):
  (a) Pace = Step (the shipped default), (b) Pace = Auto (remembered choice `jc2e.pace.v1=auto`, so no stop is ever shown).
* Instrument: `web/scripts/flow_audit_probe.js` (paste in the console). Capture-phase listeners log every click / key with the pending decision at that moment; a `session` subscriber logs every applied action with its actor; a 100 ms sampler logs the table's blocker state (Table-open stop, cinema bar / event card, whose decision). Gates were pressed by an autopilot within ~120 ms, so every wait below is a FLOOR: a person adds 1-1.5 s of reaction per gate. Decisions were clicked through the real UI (dock buttons, board hotspots); a "lazy player" took the primary button where the choice did not matter (the clicks per decision are real, the choices are not smart).
* A "round" = one game turn (Family to Parliament inclusive; round 1 has no London). Click = one press that the person had to make; Space/Enter counts the same as a click.
* Classification: G = gate (the board game has no such thing); R = real decision; F = forced / "nothing to do" step; S = first half of a select-then-confirm.

## Result: clicks per round (Step default)

| round | pace Confirm | cinema Next | cinema Done | event-card Continue | cinema Skip | = gates | decision clicks (R + F + S) |
|---|---|---|---|---|---|---|---|
| Step round 1 | 29 | 31 | 12 | 4 | 1 | **77** | 5 (3 R, 1 F, 1 S) |
| Step round 2 | 28 | 38 | 15 | 1 | 0 | **82** | 9 (5 R, 3 F, 1 S) |
| Auto round 1 | 0 | 24 | 12 | 4 | 1 | **41** | 8 (5 R, 2 F, 1 S) |
| Auto round 2 | 0 | 36 | 19 | 2 | 0 | **57** | 9 (7 R, 2 F, 0 S) |

**Current total: about 80 gate clicks per round in Step (the default; 79.5 + 3 forced/select), about 49 in Auto, for about 5 real decision clicks per round.** In Step 94% of everything the person presses is a gate; even in Auto it is 91%. Per agent action: 1 Confirm + 1.9 cinema clicks.
In Step there are 14.5 separate cinema replays per round (the `Done` count, 13-19), each 3.4 beats on average.

## Ranked table (clicks per round, Step run; Auto in the next column)

| # | cause | Step | Auto | share (Step) | where in code | proposed fix (design principle) |
|---|---|---|---|---|---|---|
| 1 | **Pace Confirm**: a "Table open" stop before EVERY bot / agent action and phase start (58 stops in 2 rounds, one per agent action; 27 of them in Operation) | 28.5 | 0 | 34.5% | `agents/pace.ts` (`paceGate` L122, `confirmPace` L160, `effectiveMode` L75: Step is the default with an agent seat), `agents/windows.ts` (`Negotiation.pace` hook in `gate()`), `agents/driver_session.ts` L249 / L375, `components/PaceBar.tsx` (`pb-confirm` L195, `pace-go` L127) | P1 + P2: default = Flow (runs on at a readable pace, today's Auto cadence); Wait/Hold (key W / Space) freezes; auto-open a short countdown banner only when the move concerns you (offer, consent/vote, your office/shares/treasury, Chairman split with your treasury, hiring vote). No Confirm button on routine moves. Step stays as an option for people who want it |
| 2 | **Cinema, Operation**: every Chairman allocation, envoy, order, each trade fill / spend / place, each Deploy and its result, each Army assign is its OWN one-beat replay ending in `Done` (21.5 clicks in Step, 13.5 in Auto; 40% of cinema clicks) | 21.5 | 13.5 | 26.1% | `cinema/cinema_state.ts` `wants()` L220 (every apply with a person at the table asks for beats), `startCinema` L161, `nextBeat`; `cinema/Cinema.tsx` `Controls` (Next/Done), `session.ts` `cinemaBusy` (runner waits for the click) | P4: Operation results are non-blocking: a ~1 s toast + animated coin / dice on the board, never a button; chain consecutive Operation beats into one queue; only the dice you rolled yourself play full |
| 3 | **Cinema, Events in India + Parliament** (event card Continue 2.75, storm / tile beats, law resolution, `parl_continue`, discarded Royal Protection, policy fail) | 13 | 19.5 | 15.8% | same + `cinema/EventCard.tsx` `onContinue` (`cin-go`), `Cinema.tsx` `useAutoplay` (only runs when you pressed "Play on") | P4: these stay blocking but auto-advance: beats at 1.2 s / 0.5 s / 0 (Full / Fast / Instant); event card auto-dismisses after a reading time scaled to its text; Hold/Space pauses, click/Space = next, Esc = skip all |
| 4 | **Cinema, Revenue** (10 beats: Calico, interest, armies, seas, loans, expectations, dividends) | 10 | 8 | 12.1% | same (`narrate.ts` ledger lines) | P4: auto-play the ledger at 1.2 s per line (about 12 s), no click; "Skip revenue" stays |
| 5 | **Cinema, London** (retire / prestige / attrition dice) | 5.5 | 7 | 6.7% | same | P4: auto-play; your own retire choice stays a real decision |
| 6 | **Forced / "nothing to do" decision steps**: "Enlist" a second time (one option, "marker already there", engine `phases/family.ts` L224, Guide `g_early.ts` L359), "No more alliances - on to Deploy", "Finish - no (more) Deploys", "Don't retire", "Continue" | 2.0 | 2.0 | 2.4% | `views/pres_army.tsx` L92, L190; `views/early_london.tsx` L113; `views/early_family.tsx`; `session.ts` options | P5: auto-skip when `options.length === 1` or the only option is a no-op ("done"); fold the alliance + deploy steps into one "Deploy / Alliances" view whose default is "finish" after a 6 s timer when nothing is affordable |
| 7 | **Select-then-confirm on the board**: vote side hotspot (Support/Oppose) then "Oppose with 1 vote (pay £1)"; deploy target card then "Deploy to Mysore"; "Choose where..." (writer) then the presidency, then confirm | 1.0 | 0.5 | 1.2% | `views/parl_vote.tsx` L233 (`pv-go`), `views/pres_army.tsx` (target then pieces), `table/Hotspots.tsx` (`t.choose` only selects), `views/early_family.tsx` | P3 + P6: one click commits with a 6 s toast Undo (hotspot = vote with the default 1 vote); drag coins / family pieces onto the target for amounts; irreversible moves (retire to a prize, dissolve a firm) keep their confirm |
| 8 | Cinema, Family / Hiring / other | 1.0 | 1.0 | 1.2% | same | P4 |
| | **Total gate + forced + select** | **82.5** | **51.5** | 100% | | |

By click type inside the cinema (4 rounds): Next 32/round, Done 14.5/round (one per replay), Continue 2.75/round, Skip 0.5/round. Every one of them advances to something the engine has already decided: the state is already final while the replay plays.

Not counted as clicks but part of the tedium (seen in both runs):
* **Guide card** above every decision: full text at a person's first game (a paragraph above the options; buttons Off / Brief / More), brief afterwards; still a restatement of the board plus the engine prompt (`components/Guide.tsx` L187 `effectiveLevel`). Fix: one line by default, expandable (P5).
* **Mat auto-raise**: at the Family action the family mat rises over the lower half of the board ("Hastings family . YOUR MAT . TO ACT", `Pin` / `Close`) while the dock shows the same buttons a second time (`table/mat_state.ts`, `MatDock.tsx` L268). Two places to click, a Close to dismiss it. Fix: pick one surface (the board / mat) for the choice and leave the dock to the log (P5).
* **Decision tab flip**: after a bot move the dock sits on "Log & trade" and flips to "Decision" about 1-1.5 s after your decision appears (seen at your parl_vote, your family action): you cannot click for that moment (`dock_state.ts` `foldPlan` L83, `autoFold`). Fix: switch in the same render as the pending (P5).
* The hot-seat Shield / handover is not part of this setup (one person): 0 clicks.
* The Dock folds / unfolds on every bot-person boundary (cosmetic jump, no click).

## Time to the next decision (wall clock, between your decisions; autopilot reaction 120 ms, so gate time is the floor)

* Stretches between two human decisions: Step 10 stretches, 341 s in all (38 s of it was me setting up the probe), about 30 s each, 17 gate clicks in each on average; Auto 12 stretches, 290 s, about 24 s each, 9 gate clicks each.
* Split of the non-human time in Step (323 s, 2.1 rounds): **agent thinking 74%** (the window poll "Asking the table" plus the decision: 58 agent actions, Confirm-to-applied median 4.0 s, mean 4.1 s, p90 6.9 s, max 12.1 s), **cinema playing + waiting on its button 14%** (46 s, autopilot speed), **Table-open stop waiting on Confirm 12%** (38 s, autopilot speed). Auto: agent thinking + animation 95% (274 s, 62 actions, 4.4 s each), cinema bar 5% (15 s).
* At human reaction speed (about 1.2 s per press, an estimate) the 80 Step gates add about 95 s per round on top of about 120 s of agent thinking; the 50 Auto gates about 60 s. Gates would then be 45% (Step) / 33% (Auto) of the waiting time, and they are all "do nothing" work.
* Agent latency is serial with the replay: the runner returns while `cinemaBusy()` (`driver_session.ts`), so the next agent starts thinking only after you pressed the last `Done`. Replays (about 14.5 x 3.4 beats x 1.2 s = 60 s per round at Full) and agent thinking (about 30 actions x 4.3 s = 130 s) could overlap: start the decision call during the replay and hold only its APPLY until the replay ends.
* Mechanical agent moves cost a full LLM call: `done` 4.0 s, `skip` 2.3 s, `pres_pick` 4.0 s, `parl_continue` 2.1 s, `parl_draw` 3.0 s, `parl_select` 1.7 s (about 8 per round, about 25 s). Resolve moves with one option or a rule-fixed default without a model call (one forced move already did: `skip_retirement` 2 ms).
* The Haiku window polls (216 vs 119 decisions, mean 2.1 s) run before each stop and are hidden behind the stop today; in Flow they must not delay the move (poll in parallel, use the answer only if it arrives in time, as the Wait banner does).

## Target

| metric (per round) | now Step | now Auto | target |
|---|---|---|---|
| gate clicks (Confirm + cinema + dismissals) | 80 | 49 | **<= 1** (Wait / Resume and Esc are the person's own interventions, not gates; counts as 0 when it is optional) |
| forced / no-op steps | 2 | 2 | 0 |
| select-then-confirm half steps | 1 | 0.5 | 0 |
| decision clicks that are real | 5 | 5 | 5 (unchanged: the game itself) |
| clicks per real decision | 1.2 + 15 gates | 1.2 + 9 gates | 1 (one click or one drag, toast Undo) |
| blocking cinema replays | 14.5 | 14.5 | 3 (Events in India, Revenue, Attrition / London: auto-advancing, no button) |
| agent actions that wait for a model for nothing | about 8 | about 8 | 0 |

Acceptance: re-run `scripts/flow_audit_probe.js` (add the Wait / banner selectors to `__gate` when they exist) on a 1710 game with 3 Sonnet agents, 2 rounds, Flow default, and the sum of G1..G5 must be <= 2 for the two rounds; no stretch between two decisions may contain a press that the autopilot made (the autopilot should find nothing to press).

## Order of attack (biggest first)
1. Flow default (kills row 1, 34%) together with the Wait control and the auto-opened addressed-window banner; keep Step as an explicit option.
2. Cinema auto-advance and the non-blocking Operation results (rows 2-5 and 8, 63% of all clicks); then the overlap of replay and agent thinking.
3. Forced-step skipping + no-LLM mechanical agent moves (rows 6, and -25 s per round).
4. One-click commits with Undo toast, drag and drop (row 7), Guide to one line, single choice surface, tab flip.

## Caveats
* One person, 3 Sonnet agents, one seed each; rounds differ in how much the agents do (Revenue 4-12 clicks, Parliament 9-27), so each row is a range; the totals are consistent (77-82 Step, 41-57 Auto).
* Round 1 starts at Family (no London), round 2 includes London and Hiring; round 3 was not completed (London only).
* Autopilot gate presses are 120 ms; the "human reaction" figures above are an estimate, not measured.
* The two games used different seeds and agent personas (random), so Step vs Auto cinema counts differ by what happened, not by Pace.
* My own clicks were mostly JS `el.click()` or ref clicks from the browser tool, not pointer gestures; they dispatch the same `click` handlers. 7 clicks of the probe's first lazy-player version (it toggled "Choose where..." / "Close" in the Auto run's round 1) were removed from the counts.
* Drag-and-drop does not exist yet (nothing to measure).
