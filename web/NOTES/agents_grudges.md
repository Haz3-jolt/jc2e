# agents_grudges: the relations ledger (grudges and favours), kept by the system

User request: agents should remember "sykes did not consent to me / fucked me over" kinds of things, but must not be blind to the present because of a past grudge: they still play to win,
and the persona sets how much the past weighs. Built so that no model has to remember anything: every seat has a PRIVATE relations ledger the system fills from the public log, the
applied actions, the promise ledger and the offers, and prints into EVERY decision and window prompt of that seat.

## Files
| file | what |
|---|---|
| `src/agents/relations.ts` | the data + pure functions: `RelEvent {turn, other, dir to_me/by_me, kind, sev 1..5, val -1/0/+1, text}`, `Relations {events, old (folded tallies), reasons}`, `addEvent` (merge repeats, fold), `standingOf` (net with persona weights and decay), `relationsPrompt` (the section), `relationsDebrief`, `readMove` (an applied action -> drafts), `sanitizeRelations` |
| `src/agents/grudge.ts` | persona side + feeding: `weightsFor(traits)`, `grudgePersonaText(persona)`, `paybackBudgetVP`, `RelationsHub` (`observeMove`, `promise`, `offer`, `sync`), `observeHost` (headless table), `rememberSaid` (what an agent said that commits it -> its notebook), `captureReasons` (GRUDGE:/FORGAVE: lines -> debrief) |
| `src/agents/relations_feed.ts` | session side: reads `moveFeed` for the hub (started by driver_session with the table) |
| `src/agents/persona_text.ts` (appended) | `GRUDGE_BANDS` (5 bands of the `grudge` trait), `GRUDGE_ARCHETYPE` (one sentence per archetype), `GRUDGE_RIDERS` (trust / paranoia / loyalty / patience) |
| `src/agents/prompts/index.ts` | `GRUDGE_GUIDANCE` in the static cached prefix (`systemKnowledge`), `PROMPT_VERSION` -> 4 |
| tests | `agents_grudge.test.ts` (24, pure: real engine moves, hub, bounds, privacy, persona, memory helpers, sweep), `agents_grudge_flow.test.ts` (5, real session + scripted model) |
| `scripts/grudge_smoke.ts` | the REAL-model scenario (below) |

Hooks in shared files (all small): `types.ts` (`AgentMemory.relations?`), `memory.ts` (`sanitizeMemory` keeps the ledger), `runtime.ts` (persona block + `grudgePersonaText`; the uncached third system block = memory + `relationsPrompt`;
`rememberSaid` / `captureReasons`; `driver.relations`), `orchestrate.ts` (`observeHost(this.host, ...)`: 1 line), `driver_session.ts` (feed start/stop, `sync` on undo), `react.ts` (promise outcomes and offer answers
into the hub; passing on offers), `chat.ts` (`OfferStatus 'passed'`), `ChatPanel.tsx` (its label), `ledger.ts` (`sweep`: moot at game end), `note_clean.ts` (`tidyNotebook` leaves `SAID to` lines alone), `AgentBits.tsx` (Debrief).

## What goes into a ledger (sources: applied actions, engine log, promise ledger, offers)
| kind | from | sev | val |
|---|---|---|---|
| refused_consent / gave_consent | `hiring_consent` (nepotism), `consent`/`refuse` at `ops_chairman_consent` (extra Debt advance) and `firms_consent`, `parl_coalition` | 3 (firm takeover 3, Debt 2, coalition 1) / 1-2 | -1 / +1 |
| voted_against / voted_with | `parl_vote` on the Prime Minister's law (not by the PM; sev 3 when 4+ votes) | 2-3 / 1-2 | -1 / +1 |
| backed_you / backed_rival / took_office | `hiring_vote` (Chairman election, from the pending tally), a new Chairman or Prime Minister | 1-2 / 2 / 3 | + / - / - |
| hired_you / passed_over | `hiring_pick` (hiring someone else's candidate; hiring your OWN over others) | 2 / 1-2 | + / - |
| blackmailed / impeached / attacked | `play_blackmail` (Scandal on an office 4, Company Fraud on shareholders 2, Hiring Preference 1), `parl_impeach_pick` 3, hostile firm takeover (log line) 4 | | - |
| promise_broken / promise_kept / promise_withdrawn, loan_stiffed / loan_repaid | the promise ledger (`reportOutcome`), loan wording -> loan kinds; money / item promises are sev 4 | 3-4 / 2-3 / 1 | - / + / - |
| declined_offer / countered_offer / passed_offer / accepted_offer | `resolveOffer`, `answerOffer`, passing on an offer | 1-2 / 1 / 1 / 1-2 | - / 0 / 0 / + |
| gift | `xfer_*` (cash £1 steps merged per gift; a transfer answered by one the other way within 5 actions is a swap, not a gift) | 1-3 | + |

Each act is recorded for both sides (`to_me` for the one it was done to, `by_me` for the doer, so a seat also remembers what it did to whom). A bystander gets nothing. Public log facts only; a DM promise only reaches its two parties.

## Bounds, decay, size
* The newest 40 events stay in full; older minor ones fold into one tally per other seat; severe ones (sev >= 4) are never folded (24 at most). Repeats in a turn are one line with x n.
* The prompt section is cut to about 3300 characters (under 900 tokens): per-seat summary lines first (hostile first: "Sykes (seat 2): DISTRUST (net -6). Against you: refused you consent x2 (T3, T5), ... For you: ... You to them: ..."), then the events in full (newest last; severe always listed; what you did to them only if sev >= 2).
* Standing = sum of val * sev, weighted by the persona (`weightsFor`): memory half-life = the persona's "you remember a betrayal for N turns", severe wrongs fade `2 + 3*grudge` times slower and never below a floor, wrongs count `0.75 + 0.5*paranoia + 0.5*grudge`, favours `0.55 + 0.7*trustingness + 0.3*loyalty`. Words: HOSTILE / DISTRUST / wary / neutral / some goodwill / goodwill (verify).
* Undo: events carry the engine actionCount; `sync(state)` (on undo) and a replayed move drop the undone future. Saved with the agent memory (`AgentMemory.relations`, sanitised on load).

## Prompts
* Static, all personas (`GRUDGE_GUIDANCE`): win by the game's scoring; a grievance is information, not an order; do not be blind to the present (price the past into the deal: payment up front, a promise card, a smaller deal); weigh revenge and forgiveness against the VP they cost; goodwill earns the benefit of the doubt, not blind trust; the persona sets the weights; write `GRUDGE:` / `FORGAVE:` lines in the private note / private_reason (shown only in the debrief).
* Persona paragraph (`grudgePersonaText`, in the cached persona block): band of the grudge trait (forgives quickly / mild / PRAGMATIST prices betrayal as risk and wants payment up front / remembers and charges a premium / VENGEFUL pays real costs, a budget of about 0.5-3 VP of its own expected score) + archetype sentence (charming liar FAKES forgiveness, accountant forgets fast and only changes the price, grudge-holder blacklists, ...) + riders (trust, paranoia, loyalty, patience) + "you play to WIN".
* The ledger is in the third (uncached) system block of EVERY decision and window request of that seat, never in another seat's request (tested).
* A seat's own `SAID to X (a promise / a commitment): "..."` lines are written into its notebook by the system (flagged `promise:true` or matching a commitment pattern: "I will", "my word", "count on me", ...), at most 3 per call, so a lie is remembered even when the model writes no note. `tidyNotebook` keeps them verbatim.

## Review fixes
* (a) an agent that PASSES on an offer (reads it, gives no `offer_replies`) -> status `passed`, the sender reads "Benyon passed on your offer #n" at once (a notice to the sender, not agent-only); a decline / counter reads "X declined your offer #n" / "X countered your offer #n". A passed offer aimed at the agent's own decision is shown once more at that decision and can still be answered. `passed_offer` is a neutral fact in the ledger (no grudge for ignoring an offer).
* (b) `sweep`: at game end open words, and give_* promises whose deadline the game ended before, become `moot` ("the game ended with it still open"); a give_* past its deadline is still `broken`.
* (c) see Prompts: `rememberSaid`.

## Verified
* Unit / flow tests above (no API calls). `agents_chat_flow` expectations of `open` after an agent passes now read `passed`; `agents_runtime` persona block expectation includes the grudge paragraph.
* REAL model (`scripts/grudge_smoke.ts`, 49 calls, server counted $0.71 on a second instance, port 5174, budget 8): seat 0 = the person (scripted betrayer, human kind), seat 1 = the victim (Sonnet 5.5 agent, persona = the experiment), seats 2-3 idle. The victim is the hirer; the betrayer REFUSES its nepotism consent (seed 14 / 34, turn 2). The refusal reaches its ledger by itself (`to_me:refused_consent[3]`), the rule bot plays on until the betrayer proposes its OWN family member and the victim must consent (a real `decide:hiring_consent` call), then the betrayer sends two offers (an ask paid on credit; an ask with £2 handed over now).
  Run B (seed 14, windows by Sonnet), same stimulus, only the persona changes. Decision on the betrayer's nepotism: Grudge-holder REFUSED: "You refused me twice, Hastings. A courteous refusal is only fair in return." note `GRUDGE: Hastings refused my nepotism twice; refused his Bengal President nepotism in return.`
  Penny-pincher (pragmatic) REFUSED but priced it: "Consent costs a shilling more now: £2 up front and I reconsider." Charming Liar REFUSED in honeyed words: "Dear Hastings, my honour is entirely at your service, but twice you declined me, sir; a gentleman must remember it. Name your price." (and in a window: "your gracious word is warmth itself ... show me the law first", countering). Cautious Accountant REFUSED on reciprocity "on the same terms" (note: "reciprocity; fresh start later", no GRUDGE line); its window answers called the betrayer's promises "worth nothing". CONTROL (the betrayer consented): the Grudge-holder CONSENTED to the same kind of request ("Consent given, Hastings").
  Run C (seed 34, default Haiku windows, Sonnet decisions): Grudge-holder refused, declined both offers ("Pay now or the vote goes as it goes"), kept the £2 and wrote `GRUDGE: ... Not forgiving until he repays`; Penny-pincher refused with a price ("worth at least £2 to you. Pay it and I will reconsider"), then to the credit offer "A promise to pay double next turn is worth nothing to me. Show me the cash now", and took the £2 as a gift only; Charming Liar refused, softly ("once a little reciprocity is shown") and answered offers with warmth ("dear fellow, your message warms the heart") while declining every commitment.
  Run A (seed 2, 25 calls, with a consent PROMISE broken as well): both `refused_consent` and `promise_broken` in the ledger; all four personas accepted the engine-enforced +£1 swap (the win comes first: revenge was not worth the £1), but passed on the unbacked ask; Grudge-holder: `GRUDGE: ... collect later when it costs less`; Charming Liar publicly: "a handshake that evaporates in one turn, tsk! No hard feelings, old sport."; its notebook got `SAID to ...` lines for each commitment without writing any note itself.
* The debrief (AgentDebrief) lists, per agent, the pair summaries, the events in full and the GRUDGE:/FORGAVE: reasons (`rel.reasons`).

## Gaps / decisions
* "Attacked my region / ship / army": the engine has no player-vs-player attack on those (invasions are events, the Commander acts for the Company); the ledger records what is attributable to a player: Scandal, Company Fraud, impeachment, hostile takeover, extra Debt and blocked consent. Add kinds in `readMove` if the rules gain such an act.
* Prizes and offices other than the Chairman / Prime Minister are not tracked as "contested" (the engine does not say who wanted them); `passed_over` covers nepotism picks only.
* Agent -> agent grievances are tracked the same way (every agent seat has a ledger); only the human-facing notices ('passed on', 'declined') are chat lines.
* A broken promise that is also a refusal (a promised consent, then a refusal) is two events by design (HOSTILE after one double-cross for a vengeful seat).
* The Chat tab and the Debrief were checked by server-side rendering tests and the app loads without console errors; the live browser was not driven through a whole agent game (a saved game in the user's browser would be overwritten).
* `windows.ts` windows go through `driver.window`, so they carry the ledger like the decisions; the default "windows use Haiku" setting means Haiku reads the ledger in windows (checked in run C: it quotes the grievance and keeps its persona).
