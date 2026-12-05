# flow_friction: forgiving instead of confirming, nothing to decide = no click (task: decision_friction)

Feedback (flow_audit.md): "too many confirmation prompts ... not the same feel as over the board". This task is design principles (3) and (5): one-click commits with an Undo toast, auto-skipped forced steps, a one-line Guide. (Flow / Wait / cinema auto-play are other tasks.)

## What changed
| Where | What |
|---|---|
| `lib/autoadvance.ts` (new) | (1) `loneOption` / `startAutoAdvance` / `useAutoAdvance`: a person's decision with exactly ONE legal option is taken by the table after a 500 ms visible beat (280 ms for the next step of a chain). Waits while the cinema plays, the bots are paused, or a blocker is set (`addAutoAdvanceBlocker`, for the Wait control). `crown_favor` is never skipped. Preference `jc2e.autoadvance.v1` (`setAutoAdvance`). (2) The undo-toast store: `watchSession`, `undoFromToast`, `askConfirm` / `answerConfirm`, `commitNote(label)`. |
| `session.ts` (additive) | `actAuto(a)` / `isAutoStep(i)`: steps the table took itself are marked; `undo()` and `undoOwner()` step over them back to the player's own move (otherwise Undo would stop on the forced step, which re-advances by itself). Cleared on start / load / leave. |
| `components/UndoToast.tsx`, `styles/undo_toast.css` (new) | `[data-hud="undo"]`, in the ticker's slot just under the ticker line (classic screen: bottom-left). "<what you did>  Undo (Z) x" with a bar that drains over 6 s (pauses under the pointer / focus). Key Z undoes, Esc dismisses. After an Undo (the toast's, the bar's, the panel's) it says "Undone: <what>" for 2.6 s. Mounted in `TableShell` (inside the stage) and `Shell`. |
| `components/Decision.tsx` | mounts `useAutoAdvance`; the card of a lone-option decision shows a 0.5 s bar (`.auto-step`) while the table is about to take it. |
| `Guide.tsx`, `lib/guide/index.ts` | `effectiveLevel('auto')` = Brief for everybody (also a first game); More shows the full step. The Brief line drops the "what" sentence when it restates the decision card's prompt (`restates`); in the dock (compact) Brief also drops the road of phases (More brings it back). |
| `views/ops_chairman.tsx` | click a treasury = +£1; the coin that places the LAST pound of the Balance pays out and finishes by itself (`placeCoin`, `allocationNote`), the panel "+" does the same; sliders keep the "Pay out £N and finish" button / the Balance pawn. One toast "Paid out £5: Trade £1, ..." and ONE Undo for the whole split (batch). |
| `views/table_targets.ts`, `late_econ.tsx` | dividends: a click on the Balance track pays that many at once (was: select, click again). Royal Protection: each of the two Debt-track spaces commits its own outcome. |
| `views/parl_vote.tsx` | the Votes track IS the vote: the space N places right / left of the pawn = "Support / Oppose with N votes (£N)"; ONE click casts it. Spending all your cash (>= £3) asks first. The panel keeps its composer (enterprise cards, coalition credit) and its button. |
| `views/early_london.tsx` | retiring onto a prize (board ring or prize box) keeps a confirmation, but as the toast's question ("Retire onto Prize 3? £12 now · 8 VP · upkeep £2 a turn  [Retire] [Cancel]"), not a modal; it drops by itself after 15 s, on a new decision, on Esc / N, Y confirms. |

## Which confirmations are left, and why
Retire to a prize (money gone, upkeep forever), spend ALL your cash on a vote, the firm "Propose dissolution" / takeover / merger panels (`firms_action.tsx`, unchanged: they are proposals to other seats). Everything else is one click + Undo.

## Undo semantics
`session.undo()` replays the game without the last human move (and everything after it, bots' and agents' moves included: the history is one line; the agent table cancels in-flight calls and rebuilds). The toast verifies `actions[i0]` is still the move it shows; a batch (Chairman split) is one undo; a move of the table's own (lone option) is never "the move". Only the toast's latest move is undoable by it (a new move replaces it), the panel's Undo goes further back as before.

## Verified
* `test/flow_friction.test.tsx` (17): lone option rules, the beat (not instant), pauses / blocker / off, auto steps skipped by Undo, toast opens for human moves only, Undo takes back exactly the move and a whole batch, "Undone", stale confirmations, one-click vote and the all-cash question, chairman auto-pay, Guide defaults. Updated: `table_decisions_company` (dividends / royal: one click), `table_decisions_people` (retire asks in the toast), `guide_polish` (Brief default).
* Real browser (dev server, a live game with Sonnet agents): family action click -> "Hastings enlists an officer  Undo Z" in the HUD; Chairman: 5 clicks on treasuries paid out and finished at the 5th, toast "Paid out £5: ...", key Z returned to the same Chairman decision with the £5 back (6 engine actions, one undo); `__hudAudit()` found only the 28 px dismiss button (now 32 px). Fixture `parl_vote-1`: "Support · 2 votes · £2" on the track cast the vote in one click.
* Full suite: all green except `agents_runtime` (reasoning effort, not this task) and `pace_flow` timing under full-suite load (passes alone).

## Gaps
* Lone-option decisions are rare in the engine's own bot games (4 random full games: none); the audit's forced steps appear in real play with specific cash / board states (fixtures: econ_upkeep "confirm your upkeep", london_retire "Don't retire", parl_tax_return / parl_window_return, cards_force_trade). Verified by fixture + unit test, not seen live.
* Drag and drop (principle 6), the Wait banner and cinema auto-play belong to other tasks; Wait (`paceUi.waiting`) freezes the auto steps; `addAutoAdvanceBlocker` is the hook for any other hold.
* Select-then-act that remain by nature (two parameters): family action then target, Military transfer (piece then Army), Governor General tax (destination then region), spend amounts (click cycles the coins, then the button). Deploy: target, then pieces (the engine's offered force is preselected; the dome click deploys).
* Undo via the toast also drops the agents' moves made since (shared history).
