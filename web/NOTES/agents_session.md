# agents_session: the LLM agents inside the UI session

Agents are a third kind of seat. Everything agent-specific lives in `src/agents/driver_session.ts`; `session.ts` only has small hooks.

## Files
| file | what |
|---|---|
| `src/agents/driver_session.ts` | `startAgentSession()` (main.tsx, once), the runner, stores `agentUi`, save block, `retryAgent / useFallbackBot / returnToModel / pauseAgents`, `sayAtTable`, `explainAgentMove`, `agentSeatConfigs`, `setNegotiationGate` (override for tests) |
| `src/components/AgentBits.tsx` | `ThinkDot` (family chip), `AgentDock` (status line, speech bubbles, talk box, cost chip, banner layer), `AgentBanner`, `AgentMenu` (menu rows), `ApiStatus`, `AgentDebrief` |
| `src/components/AgentSetup.tsx` | `AgentSeatPicker` (model + persona per seat), `AgentSetupOptions` (skill, table talk, free test model, cost estimate, API status) |
| `src/styles/agents.css` | all of it, tokens only |
| `test/agents_session.test.tsx` | 19 tests, fake model only |

## Hooks added to shared files (all small, all marked)
* `session.ts`: `SeatKind` + `'agent'` (`SeatConfig.agent {model, archetype?}`, `NewGameSetup.agentDifficulty / agentFake`, `Session.seatKinds` has `'agent'`, `Session.agents` = loaded agent save); `onSessionReset(fn)` (called after start / load / undo / leave), `setAgentSaveProvider(fn)` (exportSave writes `agents`), `setBotsDriven(on)` (startBotRunner stands down while the agent runner plays the rule-bot seats too, so they wait for the table talk). `kindsFor` honours `agent` for seat 1 of a two-player Crown game. `loadState` / `leaveGame` clear `agents`.
* `main.tsx`: `startAgentSession()` after `startBotRunner()`. In games without agents it does nothing and the bot runner is untouched.
* `SpectateDock.tsx`: `<ThinkDot/>` in each chip, `<AgentDock/>` in the dock, `(AI player)` tag, Pause button also for agent-only tables. `spectate.ts`: `SeatClass` + `'agent'`, headline tag `(AI)`. `Header.tsx`: `<AgentMenu/>` in the menu (it embeds `TableTalkSetting`; do NOT add a second one), `hasBots` includes agents. `Dock.tsx`: Explain this uses `explainAgentMove`. `GameOver.tsx`: `<AgentDebrief/>`. `Setup.tsx`: third seat kind "Agent" (and Person / Agent for the second seat of a two-player Crown game), picker, options panel. `Decision.tsx`, `PlayerMats.tsx` (badge "AI"), `lib/guide/index.ts`, `TradeComposer.tsx`: treat `agent` like a non-human seat.
* `runtime.ts` (core file, one option): `DriverOptions.askBeforeFallback(seat, reason)`. When it returns true the driver throws `AgentStall` instead of handing the decision to the rule bot; the UI then shows the banner. Default (undefined) keeps the old behaviour (bot plays, flagged).

## How a game with agents runs
1. `startGame(setup)` / load / reload -> `onSessionReset` -> `build()`: personas from `agentSeatConfigs(setup, players)` (game seed drives `makePersona`; a seat may force an archetype; difficulty per game), `createAgentTable` (core), then the negotiation of `windows.ts` (`createNegotiation` + `installNegotiation`, chat = `tableChat(table)`, mode = `talk_mode.ts`). The table's own windows are switched off (`openWindows` no-op, `said` routed to the negotiation) so nothing is polled twice. `setBotsDriven(true)`.
2. Runner loop (one async loop, `kick` on every session change): decider = `deciderOf(state)`.
   * person / Crown: `negotiationGate(state)` once per decision (not held), stop.
   * agent or rule bot: pace (`botDelayMs` is a MINIMUM gap since the last move), `await negotiationGate(state)` (held until the windows before it close or the timebox), then agent: `driver.decide(...)` (deals through `applySide` = `act`), say lines posted through the negotiation chat; rule bot: `chooseAction`. The move goes through `act()`: an ordinary recorded action (undo / replay / save safe). A decision made on a stale pending (`pending.id` changed) is dropped.
   * Pause (`botsPaused`) stops the loop; Resume continues.
3. Undo: `session.undo()` -> reset hook -> `table.abort()` + `negotiation.abort()` (all in-flight calls get an AbortError, nothing is applied) -> stall cleared -> loop looks again. Load / new game rebuilds; leave tears down.
4. Errors: `AgentStall` (API down, repeated invalid answers, budget limit) or any other exception in a step puts `agentUi.stall` and STOPS the loop (never silent). The banner (rendered in a portal on `document.body`, so no mat or sheet covers it) offers Retry, Use fallback bot (the seat is played by the rule bot from then on, flagged on the chip and in the menu, "Return to model" undoes it), Pause. Fallbacks that happen anyway (`onError kind:'fallback'`) show as a dismissable note.
5. Save: `exportSave` writes `agents: {v:1, table: TableSnapshot (memories, chat), neg: polled windows, fallbackSeats}` (autosave, "Save to file" and the save file all use it); `importSave` / reload restores them, so the agents continue with the same notebooks, recaps, ledgers and chat. Personas are re-derived from the setup seed.

## Privacy
* Agent prompts are built by the core runtime from `agentObservation(seat)` only; this layer never adds anything to a request.
* Hot seat: the bubbles / log show public lines, and whispers only to the viewer who sent or received them (`visibleInUi`); a table without people sees everything, like hidden cards. A person's whisper to agent A is never in B's prompt (core test).
* Archetype names, traits, notebooks and ledgers appear nowhere during the game (a test renders the dock and menu and checks every archetype name and persona name is absent). Setup says only "Random (seeded, revealed after the game)" unless you pick an archetype yourself. `AgentDebrief` renders only when the game is over: persona (`opponentProfile`, `personaReveal`), model and cost, the final notebook, the recorded deals and promises, and the private whispers.
* "Explain this" for an agent move = what the move was plus the agent's own PUBLIC line about it, or "said nothing about it in public"; reasoning, notes and thoughts are never used.

## UI behaviour
* Setup: seat kind Person / Bot / Agent; Agent shows model (Sonnet 5.5, Haiku 5.5) and persona (Random or one of the archetypes); panel "AI players": skill (novice / standard / sharp), Table talk (shared setting), free test model (the proxy's in-process fake: no cost), rough cost estimate (approximate), API status (`/api/llm/status`: no key / not reachable are said in words).
* Table: a pulsing dot on the chip of a seat whose model call is in flight, a line "X, Y are thinking…", speech bubbles for public lines (11 s, family colour, dashed for whispers to you), "Talk" box (say to everyone or whisper; goes through `react.say` when the chat layer is present), cost chip (`$1.92`, turns amber / red near the safety budget).
* Menu: Table talk (Quiet / Normal / Lively, applies at once), cost line and per-seat cost, fallback seats, API status.

## Verified (fake model only, no API calls)
`npx vitest run test/agents_session.test.tsx` (19 tests): seat kinds (also Crown two-player), bot runner skips agents, seeded personas, whole game with person + 2 agents (one Haiku) + rule bot (windows ran, deciders held, person never), pause / resume, pace is a minimum, undo aborts the in-flight call and nothing slips in, API failure -> banner -> Retry / Pause / Use fallback bot / Return to model, the gate is awaited, save carries memory and reload continues with the same memory and chat, Setup / menu / bubbles / thinking dot / Explain / Debrief rendering and privacy, a whisper to an agent opens its window and gets answered, Crown two-player game with an agent. In a browser (second instance on its own port with the fake model): Setup with agent seats, game start, dots on chips, bubbles, menu, reload resumes the agents' memory, banner visible above the family mat on a phone viewport, Pause button works. tsc clean on the files involved (checked with a tsconfig limited to them: other engineers' files were mid-edit).

## Gaps / for the integrator
* The dev server on 5173 predates the proxy: restart it once. Real-model behaviour in the UI loop was not exercised here (core smoke covers the calls).
* A human proposing an exchange to an agent goes through `react.makeOffer({swap})` (the swap executes only on the agent's ACCEPT); gifts need no consent. If `react.ts` changes shape, `TradeComposer.send` is the only caller.
* Crown favor window with two live actors: the runner waits for `deciderOf` (first live actor). If the person is first and thinks, the agent waits; if the agent is first, the person can still act (their move makes a pending-id change and the agent's stale answer is dropped).
* The agent chat and the talk box duplicate the Chat tab of the chat engineer to some degree; the bubbles are the only live speech display. `sayAtTable` uses `react.say` when it loads.
* "Last words" of the decider is not implemented. Memory and chat are not rolled back by undo (they are what the agent experienced).
* `windows.ts` / `chat.ts` / `react.ts` were still changing while this was written; the runner relies on `createNegotiation`, `installNegotiation`, `negotiationGate`, `Negotiation.said / abort / dispose / snapshot / restore` and `tableChat`.
