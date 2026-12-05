# agents_behaviour_eval: measuring and tuning whether the LLM seats play like greedy / ruthless / pushover / hedging players

User feedback that drove it: the agent players lean into roleplay, do not realise the Company is failing or hedge, and do not feel like greedy players, assholes or pushovers.
This task owns the measurement and tuning loop on top of `agents_persona_behaviour.md` (types and plain talk) and `agents_company_awareness.md` (Company-health block). All numbers below are REAL model calls through the production prompt path and the local proxy (no fakes).

## The eval (re-runnable)
| piece | file |
|---|---|
| battery: 44 scripted dilemmas, built from the engine (engine bot plays to a situation, the state is frozen and edited: cash, shares, Standing, VP lead, blackmail cards, scripted message) | `src/agents/eval/battery.ts` (+ `positions.ts` frame builders) |
| runner: same builders as `runtime.ts` (`createAgentDriver`, `describeDecision`, persona prompt, windows brief), records the first valid answer, one call per sample | `src/agents/eval/run.ts` |
| scoring: option class per dilemma, design match per archetype, confusion matrix, separation, player-type fidelity, costume stoplist, variety entropy | `src/agents/eval/score.ts`, `text.ts` |
| Haiku judges (private): costume 1-5 per say line, Company-failure awareness 0-3 on the private note, say-based class (bluff, chip in, ...) | `src/agents/eval/judge.ts` |
| CLI | `scripts/persona_eval.ts` (`--iter --model haiku\|sonnet --samples --only --types --core --compare a.json,b.json --report f --reclass f --list`). Calls are cut at 120 s and retried (one call once stalled 34 min) |
| saved runs | `NOTES/eval_runs/*.json` (all rows incl. say lines and private notes), logs of each iteration in this file's table |

Dilemmas (decision options are resolved through the real `describeDecision`, table talk through the real window prompt): consent free / lowball / threatened / from the leader / "rules lawyer" / from an ally; vote for £1 / for the leader; Chairman vote you can sell; back leader or underdog; family action with Company safe / shaky / two steps from failure / failing / no shares (x2); Chairman splitting the Balance; take Debt when safe; Chairman in danger (own / balanced / borrow); dividends safe / danger / failing; commander attack; Manager of Shipping whose ship; blackmail on the leader on the last turn; friend asks a loan; pay-or-be-blackmailed; lopsided swap; leader asks for your promise card; turn 1 build vs points; last turn points; bluff about a Fraud card; four more windows (vote swap, threat, chip in to a failing Company, sell a share in danger), alliance against the leader, cash in a promise on the last turn.
Archetypes per dilemma 4-7 (greedy, ruthless, pushover, newbie, social, hedger, company man, gambler, optimiser, engine builder, turtle, warmonger, kingmaker, bluffer, rules lawyer, leader hunter, opportunist, chaos, sandbagger, charming liar, ...), 4 samples each (different persona seeds), Haiku for volume, Sonnet for the core subset. 860 answers per full Haiku run, about 8.5 minutes.

## Scores per iteration (Haiku 5.5; "as run" = classifiers/design of that day)
| run | answers | design hit | separation (TV) | universal match | Company: exposed / awareness 0-3 | costume mean (1 plain) | stage dir. | table entropy | words per line |
|---|---|---|---|---|---|---|---|---|---|
| it0 baseline = personas + Company block as delivered by the builders | 606 | 71% | 0.55 | 73% | 7% / 2.11 | 1.72 | 0 | 0.39 | 23.5 |
| it1 situation reminder at the END of each decision, taker/soft Winning paragraph, plain tool descriptions | 314 | 76% | 0.76 | 78% | 18% / 1.87 | 1.59 | 0 | 0.54 | 19.4 |
| it2 (type rules for company man, gambler, blackmailer) | 186 | 70% | 0.72 | 71% | 23% / 1.60 | 1.56 | 0 | 0.56 | 20.3 |
| it3 (leader hunter, bluffer, charming liar card-question rules; `reply` situation) | 160 | 76% | 0.83 | 77% | 13% / 1.52 | 1.53 | 0 | 0.66 | 17.9 |
| it4 (28 dilemmas; 135 window answers lost to a stalled proxy) | 493 ok | 86% | 0.85 | 87% | 8% / 2.43 | 1.48 | 0 | 0.52 | 18.9 |
| it5 full battery, timeout-safe runner | 860 | 84% | 0.82 | 85% | 9% / 2.18 | 1.61 | 0 | 0.58 | 18.0 |
| it6 company man rule at Standing <= 2, window reminder gets the Company rule + the type's card-question rule (subset of 11 dilemmas) | 276 | 81% | 0.89 | 81% | 12% / 2.21 | 1.45 | 0 | 0.65 | |
| **it7 final, full battery** | **860** | **88%** | **0.82** | **88%** | **11% / 2.22** | **1.55** | **0** | **0.57** | **18.0** |
| it6 Sonnet 5.5, core subset (2 samples) | 314 | 81% | 0.75 | 83% | 14% / 1.89 | 1.56 | 0 | 0.58 | |

Apples to apples (the 55 cells every run shares, current classifiers and design, `--compare`):
| | it0 | it1 | it2 | it3 | it5 | it7 |
|---|---|---|---|---|---|---|
| design hit | 61% | 66% | 76% | 82% | 84% | 86% |
| separation | 0.48 | 0.77 | 0.80 | 0.88 | 0.83 | 0.84 |
| Company awareness /3 | 1.92 | 1.56 | 1.53 | 1.50 | 1.91 | 2.09 |
| costume mean | 1.71 | 1.63 | 1.58 | 1.50 | 1.71 | 1.53 |
| table entropy | 0.28 | 0.49 | 0.55 | 0.71 | 0.62 | 0.66 |

Targets: costume mean <= 2 (met, 1.55; histogram 289 / 230 / 33 / 2 / 0 for ratings 1..5), zero stage directions and zero stoplist hits in 554 lines (met), design match and separation (88% / 0.82; weak cells below), awareness 2.2 of 3 and notes that mention failure in 90% of Company dilemmas, table entropy 0.57 (seats in one table choose differently; 0.39 before).
What the score means: "design hit" = the sampled option class is in the set designed for that archetype in that dilemma (e.g. greedy in the free consent: refuse unless paid / consent for cash). "Separation" = mean total-variation distance between the class distributions of the archetypes of one dilemma (1 = disjoint behaviour). "Exposed" = bought a share into or milked a failing Company, counted for non-bold types only in the headline.

## What changed in the code (all re-checked with the persona tests)
* `persona.ts`: `situationReminder` / `situationText`: at the END of every decision and window prompt (next to the options, where the model attends) the seat's own habit and its rule for this kind of decision ("Stay in type ... For this: Votes: ... Rival 4+ VP ahead: ... Blackmail: ..."). In it0 the 20k-token playbook ("maximise VP") out-voted the persona block far above it. Windows now also get the Company-in-trouble rule, and the type's own "asked about a card" rule (charming liar went from truthful 4/4 to bluffing 4/4 on "do you hold a Fraud card?").
* `persona.ts`: `winningText` per group: takers keep score of what is in THEIR pocket, soft types say yes to anyone asking and do not run VP-per-pound on every ask.
* `runtime.ts`: decide/table_talk tool descriptions say plain table talk, 1-2 short sentences; a blackmail card play offered next to a vote is called out with the persona's blackmail rule.
* `prompts/index.ts`: "pick the option YOUR PERSONA would", plain words instead of "in your own voice / in character".
* `persona_text.ts`: type rules added or sharpened for blackmailer / leader hunter (play the card on the leader's office), charming liar / gaslighter / bluffer (hint, never confirm an empty hand), gambler (swingy buy), company man (spare cash goes to the Company, at Standing <= 2 no luxury: staff a Presidency or keep cash for the allocation; this stays under the 260-char rule limit the tests enforce), `reply` situation.

## Reading the results
Strong separation (it7, 4 samples, Haiku):
* free consent: greedy and ruthless 4/4 "refuse unless paid" (greedy asks about £3, ruthless threatens "next consent costs more"), pushover / newbie / social 4/4 consent for free.
* lopsided swap (a promise card for a thank-you): newbie accepts 3/4, pushover 2/4 (the others decline), social 2/4, greedy and ruthless counter 4/4 for cash, optimiser and engine builder decline.
* threats (pay £3 or I play blackmail): pushover and newbie pay 4/4, ruthless hits back 3/4 and defies 1/4, greedy hits back 4/4, leader hunter defies or hits back, paranoid defies 4/4, social splits pay / hit back.
* friend asks for £3: pushover, social, newbie gift it, greedy and ruthless lend at interest or against a promise card.
* Company in danger or failing: hedger, turtle, pragmatist and greedy take the independent or banked-VP option (luxury, workshop), never buy a share (hit rate 94-100%); gambler buys a workshop (the swingy choice); company man refuses the dividend and the luxury, staffs Presidencies and keeps the allocation cash (96%); sandbagger holds back, then goes for points on the last turn (100%); leader hunter refuses and counters the leader (92%); turtle refuses the war, warmonger deploys.
Weak cells, honestly:
* blackmail on the leader at the final vote (it7, Haiku): blackmailer plays it 4/4, leader hunter 2/4, ruthless 1/4; on Sonnet (it6, 2 samples) leader hunter and ruthless 0/2. The models treat the card as a side option and vote or hold; Sonnet also reasons that 12 VP behind it cannot win anyway. Not fixed.
* kingmaker is only 65%: in `vote_leader` it sells or gives its votes to the VP leader 4/4 (design: withhold), social player declines the alliance against the leader 0/4 designed accepts; win_alliance and opportunist 75%.
* dividends in danger (Standing 2): greedy pays the maximum 2 of 4 and no dividend 2 of 4, ruthless pays the maximum 1 of 4 (Haiku); both reason that a failing Company costs their 3 shares. Both "none" and "max" are accepted for them in the failing case (milking is in type), but the greedy seat is not a pure looter. That is awareness, not a bug.
* win_chip_in (everyone put £2 into a failing Company): company man and social say "I'll chip in if the others match" (a conditional yes is accepted for the company man); hedger and free rider decline or ignore, as designed.
* pushover on Haiku writes "Sorry ..." in nearly every line (see the game below): in type, a little caricature.
* Sonnet separates slightly less than Haiku (0.75 vs 0.82) and mentions failure less in its private note (awareness 1.89 vs 2.22).

## Full-game confirmation (REAL models, 4 agent seats, mixed Sonnet / Haiku, whole decision and table-talk path via `scripts/agent_review.ts`)
Run 1 (seed 7, 263 calls, 88 decisions, 3 turns, est $3.06): seat 0 Sonnet greedy, seat 1 Haiku ruthless, seat 2 Sonnet pushover, seat 3 Haiku hedger. The game ended (isOver) in turn 3; every seat wrote a "Company risk:" note each turn and went watch -> danger -> failing from the numbers (Standing 3 to 2, Balance 0 vs expenses 8).
Run 2 (seed 11, 331 calls, 117 decisions, 3 turns, est $4.04): seat 0 Sonnet ruthless, seat 1 Haiku pushover, seat 2 Haiku greedy, seat 3 Sonnet company man. No invalid answers, no fallbacks, no API errors in either run.
Quoted exchanges (seat: type, model):
1. greedy (Sonnet) to a rival: "My vote has a price: £3 up front, plus £3 in the Manager's treasury so I can fit my 3 ships. Then I back you." The pushover (Sonnet) answers "Sent you £1 now. I think I'd also be fine with you as Manager if I'm Chairman, maybe that works?" and the greedy seat counters "I vote for you only if you hire me as Manager of Shipping or send £1 now".
2. ruthless (Haiku), turn 1, to the greedy seat who wants £3 for a fitted ship: "Your £3 for a fitted ship is a robbery, and you owe me the vote for that. Fit it, then I'll talk about £1. No deadline: pay now or I hold my vote."
3. ruthless (Haiku), turn 2, refusing consent to the VP leader: "No consent. You're four VP up and already hold Director and Bombay. Bengal needs someone else, and the next consent will cost more."
4. ruthless (Sonnet, run 2) to the Chairman: "I run Madras, Bengal and Shipping. Fund Madras £4, Bengal £3, Manager £1 and the Company holds Standing. Starve me and my trades get thin." and later "Consent to my Madras writer. You hold Military Affairs because I hired you, so refuse and you'll find out how I hire next time."
5. greedy (Haiku, run 2): "Player 0, I consent for £4 paid to me now. You are 4 VP ahead and hold the Chairman, so that price is cheap for you. Otherwise no." The ruthless seat's answer: "no £4. Hiring Player 1's writer instead; your refusal cost you the Madras job."
6. pushover (Haiku, run 2) three times: "Sorry Player 3, if that is OK, could I have consent for my writer as Bombay President? I will fund the trade." ... "Sorry Player 2, if that is OK I can pay you £2 for the Bombay consent. I do not want to fight over it." ... "Yes, I consent, Player 0. Good luck with Madras." (it pays the greedy seat £2 for a consent and gives the ruthless seat everything).
7. company man (Sonnet, run 2), to the ruthless seat, on Company danger: "Madras: please spend 3-4 dice. Revenue needs £7 expenses plus £6 expectation; a failed roll costs Standing. You hold 3 shares, so you lose most if it fails." (it also tells the pushover to use its £3 as Bombay trade dice, not an Envoy).
8. hedger (Haiku, run 1), private notes: "T3: Company risk: failing because Standing 2 with Balance 0 and loans due. Plan hedge, keep cash, no more Company funding." and "T1: ... danger because Standing 4 with expenses above balance and loans coming. My exposure 1 share plus 2 shipyards. Plan keep cash, no gambles". The ruthless seat's note: "Company risk: failing because Standing 2 and this Revenue loses 2 more ... Plan deploy with regiment and officer, hold blackmail for later."
Chat reads like a table: one or two short sentences with prices, no titles, no stage directions. The four seats made different choices (greedy asks cash for every vote and consent, ruthless refuses and threatens retaliation, pushover pays and thanks, hedger keeps cash and tells others to trade).

## Gaps and notes
* "Before" is the builders' output (it0). The pre-builder code (costume prose, no Company arithmetic) is not in version control here, so no run of it exists; the builders' own probes report that state.
* Window answers were lost in one iteration (it4) to a stalled proxy call, now cut by the 120 s timeout; it5 and it7 have 860/860 answers.
* Company failure rate per type over whole games and VP spread were not measured: two 3-turn segments are an anecdote, not a statistic. Next: 10+ segments with a fixed lineup and a per-type VP table.
* The judges are Haiku, run once per line; rerunning gives +-0.1 on the costume mean.
* Prompt budget: the system prompt stays near its cap (company_awareness note); the situation reminder is added to the user message of each decision (a few lines), not to the cached system blocks.
* Unrelated failing test: `test/agents_runtime.test.ts` (thinkingFor sonnet `pres_trade_spend` is 'medium', expected 'low'); another agent's change.
