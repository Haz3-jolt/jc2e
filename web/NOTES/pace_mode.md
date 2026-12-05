# pace_mode: Auto | Step (the table opens before every bot / agent action)

> Superseded in part by NOTES/flow_pace.md: the default is now Flow (no stops), Wait replaces Confirm, Auto is Flow; Step stays as the optional mode described below.

User request: "let me hit play to go to the next action instead of agents picking and zooming fast, otherwise no negotiation: before they confirm their action all are allowed to negotiate, then I hit confirm".

## What it does
* **Pace = Auto | Step.** Default Step for a game with at least one agent seat AND a person (in a browser); Auto otherwise (no agents: Pace does not exist; headless runs and tests: Auto, because nobody could press Confirm). The explicit choice is remembered (`localStorage jc2e.pace.v1`) and wins over the default.
* **Step.** Before EVERY action of a rule-bot or agent seat the runner parks in a "Table open" stop (`PaceBar`). Also at phase starts whose first mover is a bot/agent (kicker "Phase begins: negotiate first", same stop: one stop per decision). A person's own decisions are never held.
* While stopped: the windows of that decision were opened as always (agents polled once); the person can chat, whisper, make offers, play cards, call promises. A line addressed to an agent (whisper, a public line that names it, a deal) opens an addressed window for it (windows.ts `heard`, unchanged), and the answer may chain to another agent; the stop stays open the whole time, and "N new messages" counts what reached the person since the stop opened (click: Chat tab).
* **Confirm** (button with an SVG arrow, label "Confirm"; Space / Enter when nothing owns the key) releases the held seat: the windows still in flight are awaited, then the seat decides (an agent reads what is unseen in the chat + its own memory of the exchange), the move applies, the camera follows (spectate, unchanged), and the game stops again at the next non-human action.
* **Skip to my turn**: Auto until a person has to decide, then Step is back. **Auto** (on the bar and in the always-visible switch top-left of the table) leaves Step and releases the stop.
* Pause / Resume remain: Pause during a stop keeps everything parked; Confirm while paused resumes (it is "go" for this move and unpauses). Undo / load / leave drop the stop (the old decision no longer exists) and the new situation stops by itself. Pace is NOT in the save; after a reload the pending seat stops again (a phase already under way is labelled "Table open", not "Phase begins").
* The windows' timebox does not close the table: the stop only ends on Confirm, and in Step the poll timebox is stretched to 90 s (`STEP_TIMEBOX_MS`) so slow answers are not dropped while the person talks.

## Files (mine)
| file | what |
|---|---|
| `src/agents/pace.ts` | `paceUi` store (choice, agents, human, interactive, skip, hold), `effectiveMode`, `setPaceMode`, `skipToMyTurn`, `paceGate` (the stop), `confirmPace`, `paceEnd`, `resetPace`, `holdWords` / `actionPhrase` / `PHRASE` (the words), `newMessagesSince` |
| `src/components/PaceBar.tsx` | `PaceBar` (switch + stop), `confirmKeyApplies`, `openChatTab` |
| `src/styles/pace.css` | tokens only, wide / tablet / phone |
| `test/pace.test.tsx` | 19 tests, fake model, whole session code path |
| `scripts/pace_real.ts` | REAL-model scripted run through the real session code path (proxy instance) |

Append-only hooks in shared files: `windows.ts` (`PaceGateInfo`, `PaceHook`, `Negotiation.pace`, `Negotiation.timeboxOverride`, the paced branch in `gate()`, 3 small edits), `driver_session.ts` (the runner: `paceStepping/paceEnd/paceHumanTurn`, no bot delay in Step, the gate wrapper rethrows AbortError and its 40 s safety timer never runs past a stop, `n.pace`/`n.timeboxOverride`, `setPaceGame`/`clearPaceGame`/`resetPace`), `components/table/SpectateDock.tsx` (`<PaceBar />` before `<AgentDock />`).

## The words (privacy)
"Hastings (agent) is about to allocate the Balance": the name, `(agent)` / `(bot)`, and a verb phrase from `PHRASE[pending.kind]` (else the engine prompt after "Name:"). Plus the Guide's role line (`guideFor(...).text.who`), the phase title and the printed phase badge (`guideFor(...).phase.badge`, manifest key `board/phase_*`), the family piece of the seat (`FamilyPiece`). It reads the pending decision's KIND and public state only: no memory, no reasoning, no option (the decision does not exist yet). A test renders the bar next to scripted `private_reason` text and checks it never appears.

## Verified
* `npx vitest run test/pace.test.tsx`: 19 tests. Setting (default / remembered / headless Auto), words, key rules, a 120-confirm game with a person + 2 agents + a rule bot (nothing moves while a stop is open, the first move after Confirm is the held seat's, bot moves = confirms, a second press is ignored), Auto never stops, Auto switch releases, Skip to my turn, Pause, Undo during a stop, reload during a stop, a line to an agent opens its window and the chain (1 whispers 2: 2 is polled) while the table stays open and nothing moves, N new messages, the held agent's decision request carries the exchange, slow answers survive the usual timebox in Step and are dropped in Auto, bar rendering (family piece, badge, SVG arrow, no emoji, nothing private), game without agents untouched.
* Existing: `agents_session`, `agents_windows`, `agents_windows_ui` still pass (Step default only applies in a browser).
* REAL models (`scripts/pace_real.ts`, second proxy instance on 5174, stopped afterwards): two runs through the real session (person scripted by the engine bot; seat 1 Sonnet, seat 2 Haiku, seat 3 rule bot; Normal talk), 37 + 36 real calls, about $0.30 server-counted in all. Each run: 17-18 stops across the Family phase, Company Operation, Revenue and the start of Parliament; the person whispered to the agent about to act at stop 1 (real reply from Haiku in its voice, 2.6 s, table stayed open) and spoke to the table at stop 3 (real reply from Benyon); nothing ever moved during a stop (asserted every time); after Confirm the seat acted in 1.7-6.5 s (rule bot 20 ms); the poll of the held seat quoted the person's words (2/2) and its decision request carried the exchange from its memory. Phase-start stops at Company Operation, Revenue and Parliament. No stall, no fallback.
* In the browser (dev server, free test model): bar at 800 px, 1440 px and 375 px; Space confirmed with nothing focused (no page scroll); the Chat tab opens from Talk; the line typed in the Chat tab reached the table while stopped.

## Decisions / deviations
* The stop sits in `Negotiation.gate` (after the windows are opened, before the decider is released) as a hook, so the windows machinery is the one place that knows "windows open, decider held". `gate` throws AbortError when the stop is cancelled; the runner treats that like an undo.
* Held kinds are `agent` and `bot` (including a fallback-bot seat). **Crown automaton moves cannot be held on their own**: the engine resolves them inside the move that triggers them (`engine.run` loops `resolveCrownPending`), so no Crown decision ever reaches the UI as a pending; the stop before the triggering move covers it and the spectate ticker labels the Crown's lines afterwards. `PaceHold.actor` and the words support `crown` if the engine ever pends one (no runner plays it today, so nothing would resolve it).
* A phase whose first mover is a person is not a stop (the person acts by clicking and can talk at once; agents were polled for the phase start in the background as always).
* In Step the "Bot speed" delay is skipped (Confirm is the pace); Pause/Resume and the other speed buttons are unchanged and still apply in Auto.
* Phone: the stop sits below the strip of family chips; the speech bubbles and the bottom-edge controls are hidden while it is open (the newest line shows inside the bar, Talk is in the bar).

## Gaps
* The Pace choice is not on the Setup screen or in the menu (`AgentSetup.tsx` / `AgentBits.tsx` are other engineers'); the switch on the table is always visible in a game with agents. `PaceSwitch` is a self-contained piece if someone wants a menu row.
* In Step the Dock (wide screens) still auto-folds while bots decide: Talk / "N new messages" open it on the Chat tab, but it is not opened by itself at a stop.
* A stop is per decision, so a Chairman's six allocations in a row are six stops (as asked: "the next action"); Skip to my turn / Auto are the ways to go faster.
