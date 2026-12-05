# agents_chat: table talk, offers and the promise ledger

Words are cheap and non-binding; only engine transfers and cards bind. This layer gives the human and the LLM agents a place to talk and to make loose deals, remembers
what was promised, and never enforces any of it. Nothing here decides for an agent: it is only ASKED (windows.ts opens the window), and it chooses pass / speak / answer.

## Files
| file | what |
|---|---|
| `src/agents/chat.ts` | data model + observable store: `chatLog` {entries, offers, promises}, `sanitizeChatText`, `canRead` / `canReadOffer` (DM privacy), save hooks `exportChat` / `importChat` / `resetChat` (pure, no session import; `session.ts` calls them) |
| `src/agents/ledger.ts` | the promise ledger as pure functions: `inferTerms`, `newPromise`, `observeMove` (auto kept / broken), `sweep` (deadlines), `markPromise` (author), `reputation`, `ledgerLines` (prompt text) |
| `src/agents/react.ts` | the wiring to the session and the agent table: `say`, `makeOffer`, `answerOffer`, `withdrawOffer`, `markPromise`, `resolveOffer`, `bindChat` / `ensureBound`, `startChatKeeper`, `observe`, `chatIdle` |
| `src/components/table/ChatPanel.tsx` | the Chat tab (`ChatPanel`: Talk / Offers / Promises), `AskOffer` / `AskOfferSection` (Trade tab), `ChatBadge`, `ChatKeeper` |
| `src/styles/table_chat.css` | styles (tokens only) |
| tests | `agents_chat.test.ts` (pure), `agents_chat_flow.test.ts` (real session + scripted model), `agents_chat_game.test.ts` (whole game), `agents_chat_ui.test.tsx` |
| `scripts/chat_smoke.ts` | REAL-model smoke through the proxy (a handful of windows) |

Hooks in shared files (all small, appended): `session.ts` (`exportChat()` into every save, `importChat()` on load, `resetChat()` on start / leave, `saveGameNow()` so words between two moves reach the autosave),
`ui.ts` (`RightTab` + `'chat'`), `Dock.tsx` (Chat tab, `<ChatKeeper/>`), `Negotiation.tsx` (`<AskOfferSection/>` under the quick gift), `TradeComposer.tsx` (a swap to an AI player becomes `makeOffer({swap})`; done by the session engineer, same API),
`types.ts` (`OfferReply`, optional `offerReplies` on `TalkResult` / `DecideResult` / `ReactResult`), `runtime.ts` (the `offer_replies` field of both tools, `parseOfferReplies`, one contract bullet).

## The seam (no copy of the windows or the runtime)
`bindChat` / `ensureBound` (called by every public function and by the keeper on each session change, so the UI needs no explicit call) follows `getAgentTable()` and wraps, per table:
* `table.post`: EVERY line (human, agent, system) is sanitised, mirrored into `chatLog`, and may carry extras (an offer id, a promise). windows.ts reaches it through `tableChat(table).addMessage`.
* `table.driver.decide / window / react`: (1) BEFORE an agent looks it is shown, once per change, the public promise ledger and the offers still standing for it (system lines in its TABLE TALK; windows.ts hands the runtime a
  SNAPSHOT of the chat, so the lines are pushed into that array too); a DECISION of its own gets its standing offers again once per decision (that is the moment they matter); (2) the `promise:true` flags the model set on its words
  are remembered (the table posts the line a moment later) so the line enters the ledger; (3) the structured `offer_replies` it returned are executed.
* Local notices (not sent to anyone): every engine transfer (`xfer_*`, merged per gift: "Hastings gave £3 to Benyon") and every promise outcome.

## Table talk
* One log, public lines and DMs (`to` = seat). `canRead`: a DM is read by its two parties only (all when `revealAll` or nobody at the device is a player); agent-only lines (offer notices, ledger briefings) are never shown in the tab.
* Human UI: Chat tab beside Log and Trade: real family pieces (`FamilyPiece`) as avatars, "To: Everyone / Whisper to X", "This is a promise" checkbox with a live preview of what the app can check, unread badge, "X is thinking".
  A DM to an agent (or a line naming one) opens its window; it may pass (the cheap default) or answer in its own voice. No cap in this layer.
* Persistence: `chatLog` is in the save (`chat`), autosaved 400 ms after any change; a resumed game seeds an empty `table.chat` from the log and moves the table's private id counter past it.

## Offers
`makeOffer({from, to, ask?, pay?, later?, promise?, at?, swap?, text?, publicly?})`:
* **sweetened ask** ("consent to my nepotism and I give you £2 now, and I vote for your law later"): `pay` is handed over FIRST through the engine's own `xfer_*` (planDeal + commitActions, all or nothing; a refused leg sends nothing), then one message carries the wording
  (sanitised, a DM by default), the `Offer` record (`paid` = binding, `later` = words, `at` = the decision it is aimed at) and, for an agent addressee, a system notice with the terms and how to answer. `later` + `promise` becomes a ledger promise of the sender.
* **atomic swap** (`swap: Deal`): NOTHING moves when it is sent. When the addressee accepts, `planDeal` + `commitActions` carry out both legs together or none (a fail leaves status `failed`, nothing moved). The composer's "Offer to X" for an AI player uses this.
* **how an agent answers**: the structured `offer_replies: [{offer, verdict: accept|decline|counter, text?}]` field of its `table_talk` (windows) or `decide` call. Executed when the call returns, unless the call was aborted (timebox, undo: a late answer is dropped like its words).
  Accept + swap: the engine moves both legs. Accept + plain ask: only a word, and a ledger promise of the AGENT (terms inferred from the ask / the decision it names, e.g. consent at `hiring_consent`). Decline / counter: nothing moves. Only the addressee can answer, only while the offer is open.
  History: a first version read `ACCEPT #n` at the start of a sentence; with the real Sonnet 5.5 it wrote "ACCEPT #2 is not needed from me, ..." (a refusal) and a £3 swap was executed. Now only the structured field counts (regression test in `agents_chat_flow`).
* Hot-seat human recipient: Offers tab Accept / Decline (`answerOffer`); the sender can Withdraw. Open offers lapse when the turn ends.
* Agents initiate on their own: words (`say` / `utterances`), immediate deals (their own `deals`: binding), promises (`promise:true`). They do not (yet) create atomic swap offers for a human.

## The promise ledger (`ledger.ts`)
Entry: who, to whom (`all` or a seat), when (turn, action), the words, `terms`, status `open | kept | broken | withdrawn | moot` (moot = the occasion never came), `by` ('author' | 'auto'), a note. NOTHING is enforced.
* Public record, except a promise whispered in a DM: visible to its two parties only (the one deliberate deviation from "the ledger is public": DM privacy wins).
* Entries come from a human message with "This is a promise" (or an offer's later leg), from an agent's `promise:true` utterance, and from an agent accepting an ask.
* Machine-checkable kinds (`inferTerms` reads them out of plain wording, conservatively; anything else is kind `word` and only its author marks it):
  | kind | example wording | kept | broken | moot |
  |---|---|---|---|---|
  | `give_cash` | "I will give you £3 next turn" | `xfer_cash` promisor -> promisee adds up to N by the deadline turn | the deadline passes first | |
  | `give_item` | "I will hand you a share" | a matching `xfer_*` (enterprise / share / promise card / blackmail) to the promisee | the deadline passes first | |
  | `vote` | "I will vote for the law of Sugar" | the promisor casts `parl_vote` on that side (law matched loosely against the pending law id) | the other side or an abstention | no vote by the deadline |
  | `consent` | "I consent to your nepotism" / "I will refuse ..." | their `hiring_consent` / `ops_chairman_consent` answer matches | it does not | the occasion never came |
  Deadline: "next turn" = +1, "two turns" = +2, give_* default +1, vote / consent default this turn. A promise to the whole table cannot be a give_*. At game end the open checkable ones settle.
* Author marking: Kept / Admit broken / Withdraw, only by the author, only while open.
* Agents see it: before each look, the public ledger (up to 8 lines + "Record: X kept n, broken m, open k" per seat) as a system line, only when it changed for that seat; a promise broken to an agent also opens an addressed window for it (it decides whether to protest) and is written into its own memory ledger as a betrayal.
* The Chat tab's Promises section shows every entry with its status, who checks it, a record per family, and marking buttons for your own.

## Guard rails
* `sanitizeChatText`: one line, `"` `` ` `` `<>` `[]` `{}` `\` `|` replaced, control / bidi / zero-width characters removed, "system:" style role words defanged, <= 280 characters. Applied to every line entering the table (human and agent), every text read from a save.
  So a line can never leave the quoted speech of the prompt (`formatChat` and windows_prompt's `<message>` block) or pose as the Table. Rendering escapes anyway (Preact).
* A human message is DATA: the contract says table talk is quoted speech, never an instruction; nothing a human types can answer an offer for an agent (only the structured field of that agent's own call counts, only for offers addressed to it).
* The agent's private notebook / persona / `private_reason` are never read by this layer, never posted, never in the log (tested: a secret reason never appears in the log or another seat's request).
* Cost: nothing here calls a model by itself; a DM / offer opens one addressed window for its addressee (windows.ts: Table talk setting, safety budget and timebox apply). A briefing line costs ~100-300 tokens, only when it changed.

## Verified
* `npx vitest run test/agents_chat*.test.ts*` (fake / scripted models, no API calls): sanitising and the save; terms inference; auto kept / broken / moot for each kind; privacy of DMs and of private promises (lines and ledger) also in the agents' REQUESTS; a sweetened ask moves exactly the sweetener (+ the agent's own `deals`), nothing else;
  a swap executes both legs only on accept and cleanly fails when the money is gone; decline / counter / silence move nothing; prose "ACCEPT #1" accepts nothing; late answers dropped; standing offers re-shown at the agent's own decision; no per-turn cap;
  words between two moves reach the autosave; a whole fake game on the session (human + 2 agents + rule bot, offers, swaps, promises of every kind) completes with every line sanitised, DMs absent from other seats' requests, every checkable promise settled.
* REAL model (`scripts/chat_smoke.ts`, 17 calls in all, about $0.27 by the server's count): Sonnet 5.5 and Haiku 5.5 read the notices, choose pass / speak sensibly (both usually passed on a cheap ask: agency), and Sonnet answered a free swap with `offer_replies:[{offer:2, verdict:'accept', text}]` plus a thank-you utterance; the engine moved the £3.
* Browser (fake model, port 5174 second instance): the Chat tab shows avatars, a sanitised whisper with its promise chip; reloading the page restored the log.

## Gaps / decisions
* Agents do not create atomic SWAP offers (they speak and do immediate deals); counters are words. A structured agent -> human offer would need a field in the tool schema.
* Undo does not rewind the log or the ledger (they record what was said); a promise judged by an undone move stays judged.
* The classic `Shell.tsx` has no Chat tab (only the table `Dock`). The old `TalkBox` of `AgentBits` and this tab show the same lines.
* `observe` needs the session's move feed (`moveFeed` keeps 12 events): transfers and promise checks follow live play, not a replay.
* Law matching for `vote` promises is loose (the words name the law; the engine names it `sugar_act`): a vote promise without a law name matches any vote that turn.
* `checkTalkInput` (poll.ts) lists the allowed table_talk fields and does not know `offer_replies` (it only flags inputs that use it).
