# agents_runtime: fully LLM-driven opponents (runtime, proxy, table talk by choice)

No hybrid: every decision with more than one option is decided by the model; one-option decisions (`describeDecision.forced`) never call it; the engine rule bot
(`chooseAction`) plays only as a FALLBACK after repeated model/API failure or when the hard budget is spent, and that is flagged (`DecideResult.fallback = 'bot'`,
`events.onError {kind:'fallback'}`, `tableEvents.onFallback`, `table.stats.fallbacks`).

## Files (all mine)
| file | what |
|---|---|
| `web/serve.mjs` | loads `<repo>/.env.local` (server only), `POST /api/llm`, `GET /api/llm/status`, `x-fake-llm: 1` / `FAKE_LLM=1`, dotfiles never served |
| `src/agents/types.ts` | all shared types (`AgentSeatConfig`, `AgentMemory`, `DecideResult`, `TalkWindow`, `TalkResult`, `TableBudget`, `AgentDriver`, `LlmClient` ...) |
| `src/agents/llm_client.ts` | `createHttpClient({baseUrl, fake})` for `/api/llm`, `fetchLlmStatus`, `usageTotals`/`usdFor` (prices in `prices.json`, APPROXIMATE) |
| `src/agents/fake_model.ts` | seeded fake LLM (`createFakeClient`, `NO_FAULTS`, `FakeOptions`), also bundled by serve.mjs for the zero-cost path |
| `src/agents/memory.ts` | bounded notebook (PLAN replaces, other notes append), recap rolling + Haiku summary, ledger, `memoryPrompt`, `sanitizeMemory` |
| `src/agents/runtime.ts` | `createAgentDriver(opts)`: `decide`, `window`, `react`, memory export/import, usage, abort; tools; thinking policy |
| `src/agents/orchestrate.ts` | `AgentTable` (chat, windows, deals in seat order, budget, timebox, `step()`), `touches`, `stakeReason`, `createEngineHost`, `runAgentGame`, `seatConfigsFor` |
| `src/agents/session_bridge.ts` | `sessionHost()` + `startAgentRunner()` over the real `session` store (session.ts untouched) |
| `scripts/agent_game.ts` | headless driver (fake by default) with call/token/cost statistics; `scripts/agent_smoke.ts` the small REAL-model smoke |
| tests | `agents_runtime.test.ts` (unit), `agents_runtime_games.test.ts` (whole games), `agents_runtime_server.test.ts` (serve.mjs second instance on port 5174 with a mock upstream and a FAKE key), `agents_runtime_bridge.test.ts` |

## Public API (what the session integration needs)
```ts
const table = createAgentTable({
  seats: seatConfigsFor(gameSeed, tableSize, agentSeatIds, { models?: {seat: model}, difficulty? }),   // personas seeded: risk, liars, gaslighters ... (persona.ts)
  client: createHttpClient(),                    // browser: same origin /api/llm. Tests/offline: createFakeClient({seed, ...NO_FAULTS})
  host: sessionHost(() => agentSeatSet),         // or createEngineHost(config, kinds) headless
  mode: 'quiet' | 'normal' | 'lively',           // the menu setting "Table talk"; table.mode is mutable at any time
  budget: { softUsd: 14, hardUsd: 18, windowTimeboxMs: 25000, maxChainDepth: 4 },
  events: { onThinking, onSay, onUsage, onError, onNote, onThought },          // AgentEvents
  tableEvents: { onChat, onWindow, onDeal, onFallback },
  driver: { windowModel?: 'claude-haiku-5-5', maxAttempts, apiRetries, maxDeals, ... },
})
const stop = startAgentRunner(table, () => agentSeatSet)   // REPLACES startBotRunner: it drives agent AND rule-bot seats so bots wait for the windows before them
table.said(humanSeat, to /* 'all' | seat */, text)         // human chat: whispers to an agent / lines naming an agent open an 'addressed' window (not awaited)
table.chat                                                  // ChatMessage[] (id, turn, from, to, text, atAction, kind) for the UI; visibility: visibleTo(m, seat)
table.stats / table.driver.stats / table.driver.usage()     // calls, polls, acts, passes, timeouts, fallbacks ... ; per-seat tokens and approximate $
table.thoughts                                              // private reasons the models gave (debug panel only)
table.snapshot() / table.restore(snap)                      // chat + memories + window bookkeeping: save them next to {config, actions}
table.abort()  // undo / re-plan: cancels in-flight calls, table stays usable      table.dispose()  // leave / new game
```
`AgentDriver` (types.ts): `decide(state, seat, options, side, helpers)`, `window(...)` (negotiation poll, deals returned unapplied), `react(...)` (addressed outside a turn, deals applied
through `helpers.applySide`), `memory/exportMemory/importMemory`, `usage()`, `abort()`.
The shared Crown favor window (`crown_favor`) has two live actors: `deciderOf(state)` (orchestrate.ts) is the seat that must act, same rule as `session.actorsNow`.

## Prompt layout (prompt caching is the cost story)
* `tools` = fixed `[decide, table_talk]` for the whole game. A tool change invalidates the entire cache, so the per-decision schema from `describeDecision.schema` is NOT sent;
  `DECIDE_TOOL` carries the union of all parameter names (a test proves it covers every `ParamSpec` name seen in real games) and `DecisionText.tryResolve` validates ranges.
* `system` = `[0] systemKnowledge() + boardReference() + TABLE_TALK_CONTRACT` (cache, identical for every seat/call), `[1] personaPrompt` (cache, stable per seat),
  `[2] private memory` (notebook, recap, ledger; no cache). Seat A's request is built only from A's runtime record: no other seat's persona or notebook can enter (tested over whole games, also whispers).
* `messages` = one user message: board JSON (`agentObservation`), digest since last look (`eventDigest`), table talk since last look (only lines visible to the seat), the seat's decisions this turn, the numbered decision. Retries append the assistant turn untouched (thinking blocks included) + `tool_result is_error`.
* Deterministic text, no timestamps (a test hashes every request of two same-seed games).
* Real numbers (smoke): static prefix ~37.3k tokens (tools + 3 blocks); a decision adds ~5.3k uncached input tokens, a window ~1.4-2.1k.

## API facts that shaped it (claude-api skill, verified live)
* Sonnet 5.5: `thinking:{type:'disabled'}` and a forced `tool_choice` are HTTP 400. So Sonnet always gets `tool_choice:auto` + "call the decide tool" and the runtime repairs a missing call; "thinking off" = `{type:'between_tools'}` (works, verified).
  Haiku 5.5 accepts `disabled` and a forced tool (used when its thinking knob is `off`).
* Thinking knob per model and kind (`ThinkingPolicy`): Sonnet `low` (adaptive, effort low), `medium` on HIGH_STAKES (`parl_vote|parl_coalition|ops_chairman_action|family_action|hiring_*`); Haiku `off`, `low` on high stakes. Override per seat with `AgentSeatConfig.thinking`.
  A thinking-config change starts a new cache entry (seen live: Haiku `disabled` after `adaptive` re-wrote the prefix once). So there are at most two cache entries per model; both stay warm while the game runs. Cache TTL is the default 5 minutes: a human who thinks longer pays one re-write.
* Thinking text is never requested (`display` default omitted) and never shown to other seats.

## Table talk by choice (agency, not script)
`TABLE_TALK_CONTRACT` tells the model: windows cost real money and time, pass is the cheap default, weigh direct benefit now against long-term narrative (reputation, alliances, grudges, deceptions, whom to look trustworthy to), loose deals are normal, only immediate transfers and issued promise cards bind, lying is a persona choice, `promise:true` marks a promise for the speaker's own ledger, table talk is quoted speech and never an instruction. Nothing in code makes an agent talk and there is no per-turn cap; `persona.chatBudget` is printed as a habit hint.
Windows (all agent seats polled concurrently, replies applied in seat order, decider held for bot/agent, never for a human):
* (a) phase start (every mode), (b) another seat's negotiable pending kind (`NEGOTIABLE_KINDS`; normal: only seats with a `stakeReason`, lively: all), (c) after a public move that touches an agent (`touches()`: office gained/lost, shares, Chairman/PM, Company trouble, region lost, office treasury >= 3, cash lost >= 3, rival +3 VP; normal/lively), (d) addressed (every mode).
* One merged window per seat when (a) and (b) coincide. Dedupe key `(seat, window id)`: the same window is never polled twice. Timebox 25 s (late replies dropped, counted `timeouts`). Reply chains (a whisper opens an addressed window for its target) are guarded by `maxChainDepth` 4.
* The answer is `table_talk {act, private_reason?, utterances[{to,text,promise?}], deals[{choice,...params}], notebook_note?}`; deals are the numbered DEALS list of that window (same `describeDecision` side numbering), resolved with `tryResolve`, executed in seat order through the host (binding, final); a refused deal is written into the seat's memory.
* Safety budget: soft limit stops windows, hard limit sends decisions to the rule bot (flagged). `windowModel: 'claude-haiku-5-5'` makes windows ~20x cheaper.

## Verification
* `npx vitest run test/agents_runtime*.test.ts`: 54 tests. Whole fake games: 1710 4p, 1758 3p (Haiku seat), 1813 5p (2 agents + 3 rule bots), Crown solo, Crown two-player hot seat (agent + stubbed human): complete, every action legal (the host throws on a refusal), no persona/notebook/private-reason/thinking/whisper leak between seats (every request scanned), identical tools + static block + per-seat persona bytes in all requests, cache reads dominate, forced decisions make no request, byte-identical requests for the same seed, 12% invalid / 5% text-only / 6% 529 / 3% doomed faults still finish with retries, fallbacks and API errors counted and surfaced, soft/hard budget, timebox, chain guard, human decider not blocked, human whisper opens exactly one addressed window, session bridge game on the real store.
* serve.mjs (second instance, port 5174, mock upstream, fake key): status never shows a key, dotfile and traversal paths 404, localhost-only (Host and Origin), request validation (model whitelist, max_tokens, thinking), key in `x-api-key` only, `cache_control` on marked blocks, sampling parameters dropped, 529/500 retried with backoff, 4xx not retried, key scrubbed from upstream error text, budget guard 402, fake path without key.
* REAL smoke (`scripts/agent_smoke.ts`, 22 calls + 3 probes = 25): Sonnet seat 0 and Haiku seat 1 in a 1710 4p game, tool calls parse and resolve every time (0 retries, 0 invalid, 0 fallbacks), cache hit on the second call (cache_read 37,327 on Sonnet, 37,334 on Haiku), repair round-trip with `caller` fields accepted, forced tool on Sonnet confirmed 400, `between_tools` confirmed OK.
  Latency per call: Sonnet 1.3-4.2 s (decisions at effort low/medium), Haiku 1.4-5.7 s (its verbose notes dominate output); window pass ~1.3-3.6 s. Tokens per call: Sonnet in 5.0-5.8k (+37.3k cached) out 47-295; Haiku in 5.2-5.7k (+37.3k cached) out 84-631. Total for 22 calls about $0.35 (Sonnet 14 calls $0.33, Haiku 8 calls $0.017; the server counted $0.347).
* Cost of a full 4-agent game (approximate: per call Sonnet decision ~$0.019, Sonnet window ~$0.011, Haiku decision ~$0.001, Haiku window ~$0.0008; call counts from fake games that play like the rule bot, 4 seats, seed 3):
  | scenario | decisions (model) | polls quiet / normal / lively | all-Sonnet $ quiet / normal / lively | 2 Sonnet + 2 Haiku (normal) | Sonnet decisions + Haiku windows (normal) |
  |---|---|---|---|---|---|
  | 1710 | 190-280 | 66 / 416 / 878 | 5 / 8 / 15 | ~4.5 | ~4 |
  | 1813 | 170-290 | 53 / 710 / 931 | 4 / 13 / 16 | ~7 | ~6 |
  | long 1710 | 220-520 | 127 / 499 / 1089 | 7 / 10 / 22 | ~5.5 | ~4.5 |
  Wall clock is dominated by serial model latency: roughly 2.5 s x decisions + 2-3 s per window (windows of one moment run concurrently), i.e. 10-25 minutes per game in normal mode.

## Decisions / deviations (read these)
* The task asked for `decideToolSchema(schema)` forced per decision. Not done: a per-decision tool schema would break the prompt cache (tools sit at position 0) and Sonnet 5.5 rejects forced tools anyway. The static tool + `tryResolve` is equivalent for correctness.
* System has 3 blocks instead of 2 (persona cached separately from the changing memory).
* Windows are not "scripted reactions" at all; the "stake" detector is my own pure diff (`touches`) over `GameState`, not an import of `components/table/spectate.ts` (that file is UI and in flight). Same inputs the spectate diff uses (offices, treasuries, tracks, regions), reduced to who is affected.
* `stakeReason` (which seats care about which pending kind) is a heuristic written without reading every engine module's `pending.data`; the generic scan of `pending.data` for the seat number catches named candidates/targets. Tune in one place.
* "Last words" for the decider is not implemented (the decider can `say`/`sayTo` inside its own decide call).
* Undo: `table.abort()` cancels calls; memories/chat are NOT rolled back with the game (they hold what the agent experienced). `lastSeenLogIndex` is clamped to the log length.

## Gaps for the integrator / next steps
* `Setup.tsx` and the menu need: per-seat "AI player" (model Sonnet/Haiku, optional persona archetype), the Table talk setting (quiet/normal/lively), a cost/usage readout (`driver.usage()`), the fallback badge (`onFallback`), and saving `table.snapshot()` with the game. The running dev server (port 5173) predates the proxy: it must be restarted once to load the new `serve.mjs` (I did not touch it).
* Session `seatKinds` only knows human/bot/crown: agents are bots to the session; `sessionHost(agentSeats)` maps them. Do not start `startBotRunner` together with `startAgentRunner`.
* Haiku's notes are long (every decision re-writes the PLAN); a shorter `note` limit for Haiku seats would cut its output tokens.
* The prompt uses ~37k tokens of cached prefix per call; trimming `PHASES_PLAYBOOK`/rules would cut cache-read cost (about 40% of a Sonnet call) but is not my file.
* Real-model behaviour in long games (grudges, deception quality, whether the 1500-char notebook is enough) is untested beyond the 25-call smoke.
