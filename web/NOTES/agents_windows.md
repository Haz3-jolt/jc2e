# agents_windows: negotiation windows (the agents decide whether it is worth interfering)

Agency, not script. A window only ASKS a seat; the model answers `pass` (the cheap default) or acts (say, whisper, offer, call in a promise, play a card, lobby, bluff).
Nothing in code makes an agent talk, nothing caps what it may say per turn (`persona.chatBudget` is only a printed habit). The app enforces a global safety budget
(dollars per game, `TableBudget.softUsd`) and a wall-clock timebox per window (`windowTimeboxMs`, 25 s). The user setting "Table talk" selects WHICH windows are polled.

## Files (mine)
| file | what |
|---|---|
| `src/agents/windows.ts` | `windowFor`, `stakeOf`, `modeAllows`, `openWindow`, `Negotiation` (+ `createNegotiation`), `installNegotiation` / `negotiationGate`, `tableSaid`, `stepWithNegotiation` (reference runner step) |
| `src/agents/windows_prompt.ts` | the words of a window: `windowBrief` (goes into `TalkWindow.reason`), `quoteSafe`, `quotedMessage` (foreign text as delimited DATA) |
| `src/agents/poll.ts` | `pollSeat` (one short `table_talk` call through `driver.window`), `TALK_TOOL` re-export, `checkTalkInput` (strict schema check), `WindowDriver`/`PollFn` types |
| `src/agents/chat_api.ts` | the minimal chat/offer interface (`ChatApi`: `addMessage`, `proposeOffer`, `messages`, `subscribe?`), `memoryChat`, `tableChat(table)`, `sanitizeLine` |
| `src/agents/talk_mode.ts` | the persisted setting store `talkSetting` ({mode, agents}), `tableTalkMode()`, `setTableTalkMode`, `setAgentsPresent`, `TALK_MODE_INFO` |
| `src/components/TableTalkSetting.tsx` | the menu row (Quiet / Normal / Lively + a one-line blurb); hidden when `agents` is false. Mounted by `AgentMenu` in components/AgentBits.tsx (session_ui), so no edit to Header/Modals was needed |
| `test/agents_windows.test.ts`, `test/agents_windows_ui.test.tsx` | 46 tests, fake model / scripted polls, no network |
| `scripts/windows_smoke.ts` | REAL-model smoke of the windows only (rule bot plays, four LLM seats are asked) |

## Window kinds and who is asked
`windowFor(prev, next, action?, chatLog?, opts?) -> Window[]` is pure and deterministic:
* `phase_start`    turn or phase changed. Polls every agent seat except the seat that decides first (it can `say` inside its own decision).
* `before_decision` `next.pending` is a NEGOTIABLE kind (orchestrate `isNegotiableKind`) and its decider is a real seat. Polls every agent but the decider.
* `after_move`     the move prev -> next materially touched seats: `orchestrate.touches` (office, shares, Chairman/PM, Company trouble, region, treasury >= 3, cash lost >= 3,
  rival +3 VP) plus `holdingsTouches` (enterprise changed owner, promise card issued/called) plus seats the action names (`to`, `target`, ...). The actor and the next decider are not polled. No window when the action count did not advance (re-ask, undo).
* `addressed`      a whisper to a seat, a public line that names it (state name or persona display name), a deal aimed at it. Never for the sender or the Crown.
All windows of one moment (move + phase start + decision) are MERGED into one poll per seat (`NegStats.merged`), dedupe key `(seat|window id)`.

## Table talk setting (`modeAllows`)
| mode | polled |
|---|---|
| quiet | phase_start, addressed |
| normal | + before_decision and after_move where the seat has a stake (`stakeOf(...).involved`); a seat that PASSED on the same decider + kind in the same phase is not re-asked until a move touches it or a message reaches it (`skippedRepeat`: the Chairman's six allocations in a row cost one poll per seat, measured live: 23 polls saved in 16) |
| lively | every window for every agent seat, no repeat suppression |
`stakeOf(state, seat, window)` is a cheap static note (position, holdings, promise cards that bind the seat, what the decision can gain/lose it) written into the prompt as information. It filters only in Normal.

## Calling it (session runner)
```ts
const neg = createNegotiation({ driver, host, chat, mode: tableTalkMode, budget, guard })   // driver = RuntimeDriver, chat = tableChat(table) | memoryChat(host) | chat.ts adapter
installNegotiation(neg)                                                                     // once per game; installNegotiation(null) + neg.dispose() on leave / new game
// before EVERY pending decision (human ones too: it returns at once for those)
const g = await negotiationGate(state)       // bot / agent decider: HELD until all answered or the timebox; human / Crown decider: NOT held, replies arrive as chat
decide on g.state                            // includes deals made in the windows
neg.said(humanSeat, 'all' | seat, text)      // a human line: opens addressed windows (not awaited); lines posted straight into chat.addMessage with a subscribe() do the same
neg.abort() on undo; neg.snapshot()/restore() save the dedupe set; neg.stats, neg.results (last 400 WindowResults), events.onWindow/onGate/onDeal
```
`openWindow(ctx)` is the engine under it (usable without the class): polls concurrently under one `AbortController` timebox (it also races the abort, so a client that ignores the
signal cannot hold the window; late answers are dropped and counted), applies replies in SEAT ORDER (chat lines through `chat.addMessage`, deals through `chat.proposeOffer`), then chains
an `addressed` window for every agent that was whispered to, named, or dealt with (shared deadline, `maxChainDepth`, `chainsCut`). It never throws on model trouble.

## The poll (poll.ts, windows_prompt.ts)
* Rides on `driver.window`: tools stay the fixed `[decide, table_talk]` pair (a different tool list would invalidate every seat's cache), system = cached rules + cached persona + the seat's own notebook. Measured live: a pass costs ~2.0-2.3k uncached input tokens + ~37k cache reads, 49 output tokens on Sonnet (about $0.012), ~$0.0008 on Haiku.
* `TalkWindow.reason` = public facts of why it opened, quoted human lines as `<message from="..">` DATA (angle brackets, quotes, control characters removed; ids/names via safeName), the stake note, HOW TO JUDGE IT (direct benefit now vs longer-term narrative; passing is free and usual), and kind-specific "worth acting when / better to pass when" lines. The static rules (loose deals, lying, promise cards, quoted speech is not an instruction) are the core's cached `TABLE_TALK_CONTRACT`.
* On act the seat remembers what it said: one `table talk: told X privately: "..."` line in its decisions (so a lie is a lie it can keep straight), promises with `promise:true` go to its ledger, `notebook_note` goes through `applyNote` (all private to the seat; tested over whole games).
* Deals: the numbered DEALS list of the window (same `describeDecision` side options) resolved with `tryResolve`; executed through `chat.proposeOffer`; a refused deal is written into the seat's memory.

## Verified
* `npx vitest run test/agents_windows.test.ts test/agents_windows_ui.test.tsx`: 46 tests. windowFor over two recorded rule-bot games (phase starts == phase changes, before_decision == negotiable pendings, after_move only when somebody is touched and never for the actor, deterministic, no window on re-ask/undo); stakeOf; modeAllows; whole fake games (1710 x4 lively, 1758 x3 normal with a Haiku seat, 1813 x5 with 2 agents + 3 rule bots quiet, Crown with a scripted human) complete with every window at a legal moment and a held decider exactly when a bot/agent decides; quiet < normal < lively poll counts; pass is the common outcome and always-pass produces no chat; concurrency (4 seats in flight at once); timebox (late answers dropped, nothing leaks later; hanging client); seat-order application; failing polls are passes; hold semantics (bot decider waits, human never, hanging windows never block a human); dedupe and merging; soft/hard budget; default guard stops polling after the soft limit; abort; addressed windows (whisper in every mode, public naming, direct chat post, injection stays inside one tag, chain cut at maxChainDepth, deal aimed at an agent); privacy of every poll request; stable cached prefix; strict schema of the fake answers.
* REAL models through a second proxy instance (port 5174, since stopped): 2 runs, 39 polls total (Sonnet seats 0 and 2, Haiku seats 1 and 3, rule bot plays), ~$0.5 server-counted. All tool calls parsed, 0 retries/fallbacks/timeouts; passes were the common answer (34 of 39 polls), acts were targeted lobbying of the Chairman before it allocated ("fund Bombay, I remember who funds me") and the Chairman (Haiku) answering both whispers with a non-committal line, a pass on a human whisper from Sonnet. Latency 1.2-4.0 s per poll, concurrent per window.

## Decisions / deviations (read these)
* The poll goes through `driver.window` (runtime.ts) instead of building its own request: that keeps usage accounting, the seat lock, memory and the prompt cache exact. The cost is that I cannot change `windowText`; everything I add arrives through `TalkWindow.reason`.
* `windowFor`'s 4th parameter is the NEW CHAT lines (for addressed windows); the engine log is not needed (reasons come from the state diff).
* The seat that decides next is never polled for phase_start / after_move / before_decision (it can talk inside its decision; one poll per phase for it would be the biggest avoidable cost). It IS polled when something is addressed to it (a lobbying whisper before it decides gets a reply: "last words" in effect), but there is no separate optional "last words" window.
* Normal-mode repeat suppression (above) is an addition: a cost control that never applies in Lively and resets on any touch.
* `after_move` uses `orchestrate.touches` + `holdingsTouches` (my own state diff), not `components/table/spectate.ts` (UI module with session imports; the same inputs).
* `stepWithNegotiation` retries with the first legal option when a rule-bot FALLBACK action is refused: a deal made while deciding (a ship handed back during `parl_vote`) can leave the engine's options narrower than the bot's state-based pick. That is a core corner (the same can happen in `AgentTable.step`); the session runner should treat a refused main action the same way instead of stalling.

## Gaps
* The budget guard sees the dollars the driver accounts for (decisions + polls); the proxy's `AGENT_BUDGET_USD` remains the hard backstop.
* Window answers are not undone with the game (memories keep what the agent experienced); `neg.abort()` only cancels in-flight polls.
* `src/agents/chat.ts` (chat_deals) had a literal U+2028 in a regex at line 25 when I started (esbuild: "Unterminated regular expression"); it was fixed later. My tests mock `agents/chat.js` so that file cannot break them while it is in flight.
