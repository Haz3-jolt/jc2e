# playtest:browser-1710 (real models, real browser, Step pace)

Setup: 1710, Hastings (person) + 3 Sonnet agents, Haiku windows, Normal talk, Pace Step. Second server on :5181 (stopped). Server-counted spend about $1.90 (client meter said $1.88 for the first game; the second game on the phone width added ~$0.02), 300 calls, 0 errors / retries.

Played: turns 1, 2 and 3 up to Company Operation/Revenue (London, Family, Hiring with a Chairman election and nepotism consents, Company Operation, Revenue, Parliament); the Company failed in turn 3 Revenue (Standing collapsed), debrief read.

## Verified
* Step: every non-human action and phase start stopped; Confirm released exactly one action; Skip to my turn ran to my next decision then Step came back; Undo at a stop returned to my decision; reload mid-stop restored the same stop (chat, cost kept); Pause + Confirm resumes. Latency per Confirm: rule/Haiku moves 0.5-3 s, Sonnet decisions 2-4 s typical, 10-13 s tail twice (policy dial, vote).
* Negotiation: real transfer + promise leg offers accepted by agents and honoured (Walsh bought the shipyard, Benyon enlisted the officer and voted me Chairman with his 2 shares for £2, consented to nepotism). A lie to Benyon ("Walsh will take Bengal from you") became a grudge against Walsh in his notebook. Broke a promise to Larkins (Accountant): he priced it ("a broken word costs more than £1"), later REFUSED my nepotism consent citing it, and the debrief shows DISTRUST net -4.1 with the exact events. Still answered present questions on the merits (no blind grudge).
* Phone (375 px): Step bar, Confirm, Chat tab, sheet all usable.
* No console errors seen.

## Fixed
* `src/agents/line_dedupe.ts` + one line in `windows.ts`: an agent's public line that is a near-copy (word Jaccard >= 0.6) of its own last public lines of the same turn is dropped (Walsh, the Charming Liar, posted the same advice 2-3 times in a row from different windows). Test `test/line_dedupe.test.ts`.
* `components/PaceBar.tsx`: on a phone a full-height sheet left open after the person's own decision hid the Confirm bar; a new stop now brings a full sheet down to half.

## Remaining / observations
* An addressed agent that stays silent gives no sign at all (Larkins/Benyon silent after whispers): the UI cannot tell "thinking", "chose silence" and "failed". A small "read, said nothing" marker would help.
* Unaddressed public lines get no answer until the next window; naming a seat works.
* A declined offer still keeps the sweetener (Larkins kept my £1 and refused): matches "binding" but surprising; the offer form could warn.
* Walsh (Charming Liar) mostly echoes generic flattery and advises funding others over her own office; legal for the persona, but low value per token.
* The decision panel header says "Larkins (bot) is deciding… It plays itself" for an AGENT seat while the Step bar says "(agent)".
* Phase-start stop then decision stop on the same sentence ("Larkins is about to choose a law") appeared once (turn 1); not reproduced in turn 2.
* The Dock auto-folds at bot stops on wide screens (known): "N new messages" / Talk opens it.
* Client spend meter ~20% above the server's cache-aware count.
* Setup: changing two persona selects in the same tick (script) lost the first (stale parent state); a human cannot do this, not fixed.
