# flow_pace: Flow by default, Wait instead of Confirm, notes only when it concerns you (task flow_pace)

User: "feels tedious, too many confirmation prompts ... doesnt give the same feel as over the board". Audit: NOTES/flow_audit.md (Pace Confirm was 34% of the ~80 gate clicks per round). A real table has no confirmations: things happen at the speed of play and you say "wait" when you want to talk.

## What it does
* **Pace = Flow | Step.** The default for a game with agents is **Flow**: the game keeps moving by itself; nothing asks "Confirm". The old mode is **Step** (Playback popover, row "Pace"); the old remembered `auto` means Flow now (`jc2e.pace.v1` is read as `flow`). Step is unchanged (stop before every bot / agent action, Confirm, Skip to my turn).
* **Wait** (top bar, left of Playback; key **W**, and **Space** when nothing owns it: not in a field, on a button or link, in a dialog / modal, nor while the cinema plays). `aria-pressed`, label "Wait" / "Waiting — Resume". It freezes the table at once: model calls already in flight finish, but their ACTIONS are held (the runner parks between a finished decision and its apply, `paceHoldPoint`); no new decision starts. While frozen the person can talk, whisper, make offers, play cards: windows for what they say still run (verified with a real agent: Larkins answered a whisper in 4 s while nothing moved). A one-line "who is held" sits next to the button (kind of decision only, never the choice; hidden on phones). Undo keeps Wait on (it is the person's own switch); leaving the game, game over or Step puts it down. Wait exists only in Flow and in a game with agents.
* **Notes** (the auto-opened negotiation window): only at moments that concern the person, a calm line in the top bar's playback group (no new floating cluster): family piece, "who is about to do what" / what happened, why it concerns you (hidden below 1180 px, in the tooltip), a countdown ring and **Go on**. It holds the next action of the others, runs out by itself (8 s at Normal; Slow 10, Fast 5, Instant 3), is extended by typing in any field (`input` listener) or by a line you send (`sayAtTable`), by a new concern while open (never beyond 30 s in all); Wait freezes it, "Go on" ends it; it ends by itself when it becomes your turn. One note at a time; one note per episode (`key`).
* **Table talk does not hold the table in Flow.** `Negotiation.windowCapMs` (6 s Normal, 4 Fast, 2.5 Instant, 6 Slow): the decider is held for the agents' own windows at most that long; late answers still arrive as chat (not dropped: the 25 s window timebox is unchanged). Not capped when Wait is on / a note held the table (everything is long answered), in Step, and headless.
* **Speeds** (Slow / Normal / Fast / Instant = `botDelayMs` 1100 / 450 / 150 / 0) are the minimum gap between two moves of the others; they also scale the note and the table-talk cap.

## "Concerns the human", precisely (`agents/pace_concern.ts`, pure, tested)
`decisionConcern(state, decider, humans)` before an agent / bot seat decides (first match, strongest first; never the person's own decision, never a Crown seat):
1. **asks_you**: the pending data names the person in a role (candidate, hirer, commander, proposer, chairman, target ...; lists that name every seat as a mere possibility are ignored: `coalitionTargets`, `cards`, `queue` ...). Key: this decision; a consent that is asked again and again, and the voters of one hiring vote, are one episode (this phase).
2. **treasury**: `ops_chairman_action` / `ops_chairman_consent` and the person holds an office other than Chairman (one note per Chairman split, not per allocation).
3. **vote**: `hiring_vote` and the person holds a Company share.
4. **shares**: `econ_dividends` / `econ_royal_protection` and the person holds shares.
5. **office**: any `parl_*` decision and the person is Prime Minister or Opposition Leader.
6. **region**: a `pres_*` decision of a Presidency whose President / Governor office the person holds.
`moveConcern(prev, next, actor, humans)` after a move: an office, the Chairman / PM seat, shares or 3+ pounds taken from the person, the Company in trouble or a region lost while they hold shares or an office (gains never). `messageConcern(msg, humans, isPerson)`: an agent's offer (`offer-note`) or private whisper to the person (public talk, lines between others, the person's own lines: no). Offers / whispers open a note only if the person is not the one to decide (the game waits for them anyway) and only in Flow with a UI (`interactive`); headless runs never open one.

## Files (mine)
| file | what |
|---|---|
| `src/agents/pace.ts` | `PaceMode = 'flow' \| 'step'`, `paceUi` (+ `waiting`, `note`, `parked`), `FLOW` timing, `setWaiting` / `toggleWait`, `paceHoldPoint`, `paceGate` (Step stop, or the Flow hook), `paceOnChat`, `extendNote` / `endNote`, `flowWindowCapMs`, `paceWaiting`, Step unchanged |
| `src/agents/pace_concern.ts` | the pure rules above |
| `src/agents/stub/pace.ts` | player-only stand-in (only `paceUi` idle, `paceWaiting`): `lib/autoadvance.ts` (flow_friction) reads `paceUi.get().waiting` |
| `src/components/PaceBar.tsx` | `PlaybackBar` (Wait, popover, note / frozen line / Step stop), `waitKeyApplies`, `PaceSwitch` / `Stop` (old card, Flow \| Step) |
| `src/styles/pace.css` | tokens only; ring, note, frozen line, Wait; wide / tablet / phone |
| shared, small hooks | `windows.ts` (`PaceGateInfo.prev/actor`, `Negotiation.windowCapMs`, the capped await in `gate`), `driver_session.ts` (hold point between decision and apply, `paceOnChat` from `onChat`, `extendNote` in `sayAtTable`, safety timer honours holds), `SpectateDock.tsx` (`PlaybackMenu` prop `lead`; Speed tooltip) |
| tests | `test/pace_flow.test.tsx` (25), `test/pace.test.tsx` (Step + setting, 19), `test/table_layout.test.tsx` (the playback-group case) |

For the cinema / auto-advance: `paceWaiting()` / `paceUi.get().waiting` is the global Wait; the cinema keeps Space for itself while it plays (W still freezes the table).

## Verified
* `npx vitest run test/pace_flow.test.tsx test/pace.test.tsx test/table_layout.test.tsx`: pure rules over the real fixtures; whole fake games through the real session path (a person + 2 agents + a bot plays to the end with no stop / confirm; notes over a whole game are few, about the person, no private text); Wait holds the in-flight call's action and the very seat moves first on Resume; talk during Wait; Undo during Wait; notes (whisper opens, extend, max, Go on, Wait takes over, no note for public talk / Step / headless / the person's turn); slow table talk is capped in Flow and still lands; bar render; keys. Full suite once at the end: 3393 pass; the 2 failures are not mine (`agents_runtime` thinkingFor, fixed elsewhere or in flight; `player_only_build` was missing a stub for `agents/pace.ts`, added).
* REAL models in the browser (dev server 5173, 1710, you + 3 Sonnet agents, Haiku windows, Normal, cinema Off to isolate pace, one tab): 4 rounds of play, ~$2.3, nobody stopped: zero Confirm / gate clicks (a probe counted `.pb-confirm`, cinema buttons: 0), a real autopilot only made my own decisions. Wait by mouse: frozen "Larkins (agent) is about to lease, fit or buy ships", 12 s with no agent action; I whispered to Larkins while frozen and the real reply arrived (nothing moved); **W** resumed and Larkins moved first. **Space** toggles both ways; no page scroll. Notes appeared by themselves 8 times in turns 1-3 (consent to a hire / Debt advance I asked for, a Presidency I hold, a hiring vote I was a candidate in), each ran out by itself; a faked typing event kept one open (screenshots 800 px and 1440 px: ring, piece, head, why, Go on). Step in the popover shows the stop and Confirm (Wait hidden), back to Flow releases it. Phone 375 px: Wait fits, no sideways scroll.
* Tuned from what I saw: the same consent asked again in a phase and every voter of one hiring vote are one note; `parl_vote` data lists every seat as a coalition target (no longer "names you"); upkeep is not a share decision.

## Gaps
* Agents' decisions still wait for their own table-talk polls (up to the cap): the poll and the Sonnet decision are serial (audit: overlap them, start the decision during the poll, hold only the APPLY). Not done here (runtime / poll code).
* Mechanical agent moves (`done`, `skip`, `pres_pick`) still cost a model call (audit item).
* The Wait button is not on the Setup screen / Menu; Pace and Wait are Flow | Step-only controls of the table. `scripts/pace_real.ts` still describes the Step default.
* The cinema does not honour Wait yet (it is the cinema engineer's; `paceWaiting()` is exported).
* A note shows after the first stop only: a Chairman whose six allocations are one note, so later ones go by without one (by design).
