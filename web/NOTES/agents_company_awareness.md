# agents_company_awareness: will the Company survive, and what does that do to ME?

User feedback this answers: "the agent players all lean too much into the roleplay and dont realise company is failing or dont hedge enough". Models saw raw tracks but
never the arithmetic of the next Revenue, never their own exposure to failure, and the playbook converged on "buy a luxury". This layer adds two derived blocks to every
decision, a survival/hedging section to the static prompt, decision-specific advice per kind, and a one-line risk note each turn.

## Files
| file | what |
|---|---|
| `src/agents/company_health.ts` (new) | `revenueOutcome` (the engine's Revenue replayed on paper), `stageOf`, `companyHealth`, `exposures` / `failureDeltas`, `scoreboard`, `healthText` / `scoreboardText` / `companyAndScoreText`, `publicPower` (moved here from view.ts, re-exported there), `pastRevenues` (trend from the log), `resetLooks` |
| `src/agents/view.ts` | `agentObservation` gets `companyHealth` and `scoreboard` (right after `game`); `derived.balanceAfterExpenses` / `emergencyLoansIfNoMoreIncome` now go through `revenueOutcome` (they include Calico Acts) |
| `src/agents/view_text.ts` | `describeDecision` puts the two blocks as text under the `TURN n of m` header, before the decision itself (every decision, windows included; `{ health: false }` switches it off) |
| `src/agents/prompts/strategy.ts` | section C rewritten ("Is the Company going to survive? Do this EVERY turn ..."), section K is now a persona-neutral framework for the family action, share EV in section A, dividend/Debt rules in D, trims elsewhere to stay inside the 24k-token budget |
| `src/agents/prompts/kinds_playbook.ts` | rewritten / extended entries: `family_action`, `ops_chairman_action`, `ops_chairman_consent`, `ops_shipping_action`, `pres_trade_spend`, `pres_alliance(_consent)`, `pres_admin_choose`, `econ_dividends`, `parl_law`, `parl_policy`, `parl_vote`, `parl_special_call`, `hiring_vote`, `hiring_pick`, `ops_military_transfer`, `ops_gg_action`, `events_defend`, `cards_fraud_offer`, `cards_reroll_offer`, `parl_impeach_pick` |
| `src/agents/prompts/phases_playbook.ts`, `index.ts` | "every turn: read COMPANY HEALTH and SCOREBOARD"; `ANSWER_CONTRACT` note rule; `PROMPT_VERSION` = `jc2e-agent-knowledge-5` |
| `src/agents/prompts/rules.ts` (outside my list, one sentence) and `test/agents_prompts.test.ts` (one array entry) | section 14 names the two new JSON sections; the "documented sections" test lists them |
| `test/agents_runtime_polish.test.ts` (outside my list, one test) | the "strategic variety text" test now expects section K "The family action: a decision framework" (persona-neutral) instead of "Engines by temperament" |
| `test/agents_company_health.test.ts` | the verification below |
| `scripts/company_awareness_probe.ts`, `scripts/company_awareness_game.ts` | REAL-model probes (safe / danger / failing position per persona; a whole Haiku game) |

## What fails the Company in THIS engine (engine/src/phases/revenue.ts, mech/basic.ts, final.ts)
* Only **Standing reaching F (index 0)** (`adjustStanding` -> `failCompany`). Standing falls by: Check Expectations missed -1 (Balance after expenses below `STANDING.expectations[standing]`
  = £4, 6, 8, 10, 12, 14, 16 for index 1..7); emergency loans -1 (-2 with 3+ loans) **and then** Expectations are checked again against Balance 0, so a loan Revenue costs 2 or 3;
  every Company region lost this turn -1, -2, -3 (`regionsLostThisTurn`); a failed Public Demands Impeachment -1. It rises +1 with dividends above the Expectation.
* **Debt never fails the Company.** It only adds `debt x (2 under Aids to Government)` to the expenses. Debt 5+ is "weak", Debt 8 forces the Deregulation vote (1758/Long), which halves Debt and
  resets Standing to index 4 (the one income-free rescue). There is no legislated failure.
* Revenue order: `laws` (Calico Acts takes floor(Balance/7) unless deregulated) -> `expenses` (`companyExpenses`: Debt + every officer + every regiment unless Sepoy Recruitment + every ship
  in a zone or China; loans = ceil(shortfall/5), Balance then wiped, Royal Protection lets the Chairman discard it instead) -> `expectations` -> `dividends` (Chairman).
* The Chairman must allocate the **whole** Balance to treasuries at the start of Operation (`ops/chairman.ts` `canFinish`), so before that the Company starts Revenue with only what Operation earns.
  A vacant Chairman allocates nothing (the Balance carries). Storms and lost regions come after Revenue (Events), so they change the NEXT Revenue.
* Final scoring when failed (`phases/final.ts`): shares score `-shareValue` (+ under the Court of Directors Blameless card), uninvested workshops +1 (not under Industry's Greed), one of six failure
  cards hits (shipyards -1 each; law tokens -1 and PM -2; half of officers+Commanders+trophies; Governors 4/2 each), the final retirement/attrition is skipped, and the turn's Parliament and Upkeep never happen.

## The blocks
`companyHealth` (JSON in the observation and text at the top of every decision; about 350-450 estimated tokens, p90 412 in 8 games):
`level` safe / watch / danger / failing (failed after the fact), `chanceOfFailureByEndOfNextTurn` in words, `headline`, `standing {now, stepsToFailure, expectationNow}`, `debt`, `balanceNow`,
`nextRevenue {turn, expenses {debt, armies, ships, shipsByZone, total}, basis, balanceAtRevenue | mustEarn {noLoans, keepStanding}, shortfall, loans, calico, expectation, missedExpectation,
standingAfter, debtAfter, fails, royalProtection}`, `pace` (Standing lost per Revenue and the turn it fails), `regionThreat` (Elephant), `trend` (the last 2 Revenues parsed from the log),
`you` (shares and their VP if it lives / fails, uninvested workshops, shipyards, law tokens, officers+trophies, pensioners and the final-retirement VP a failure cancels, expected and worst swing),
`others` (leader, most exposed, who gains from failure).
* `stage`: before the Chairman allocates the number to beat is `mustEarn` (and, when an earlier Revenue exists, the outcome IF Operation earns what the last two Revenues did, labelled as such);
  from the Chairman's allocation on, and at Revenue, the Balance is final and the outcome is the engine's (`revenueOutcome`); after Revenue it looks at next turn's Revenue.
* Levels: failing = the projected Standing is 0; danger = projected Standing <= 2, or it loses Standing and ends <= 3; watch = it loses Standing, ends <= 4, Debt 5+ or a region is threatened; else safe.
* Exposure is computed by running the engine's own `applyFailureCard` on a throw-away copy for each of the six cards (mean and worst), plus shares +-shareValue, workshops and the final retirement.

`scoreboard` (about 300 estimated tokens for 4 seats): rows ranked by VP with cash, shares, enterprise count, offices, public power, votes, pensioners, prize VP, gap to the leader and to you,
`ifCompanyFails` (expected VP swing) and `moved` (VP change since this seat's previous look). `moved` needs memory: `vpAtLastLook` keeps (action count, VP) per (seed, scenario, seats, seat) in a
module-level map (max 400 looks, strictly earlier action counts only, so repeated calls at one moment agree); `resetLooks()` clears it. It is public information only.

Public-info guarantee: nothing but public state and the seat's own power is read. `publicPower` excludes other families' face-down blackmail icons. The failure-card dry run reads only
public fields. Tested by the no-leak harness (887 seat views, Crown games included) and by invariance (rng, law / event / prestige deck order do not change either block).

## Verification (`cd web && npx vitest run test/agents_company_health`)
1. **Revenue replay**: 100 bot games (all scenarios, 3-6 players), at every Revenue start the real Revenue phase is played with "nothing else changes" answers (pass the Fraud offer, take the loans,
   no dividends) and compared with `revenueOutcome`: Standing, Debt, loans, Balance seen by Check Expectations, failure. Each start is also replayed with 5 shaken variants (random Balance 0-60, Standing 1-7,
   Debt 0-8, Calico / Royal Protection / Aids / Sepoy on or off): 120 starts + 600 variants, 393 with loans, 60 with Calico, 122 with Royal Protection, 139 failures, all equal.
   Cases where it cannot be exact: a face-down Company Fraud card (hidden by design; the text says "barring a hidden blackmail card"), income still to come before Revenue (the block then gives `mustEarn`
   and a labelled "if income repeats" outcome), region losses and storms (they happen after Revenue and change the next one), the Crown's Royal Privilege hooks (solo/two-player Crown games use the same
   arithmetic but are not part of the replay).
2. **Failure cards**: for 4 mid-game states and 40 rng seeds each, the real final scoring of a failed game is run; per player, VP gained minus the Power Award equals `failureDeltas` for all six cards (640 results).
3. **No leak** and **hidden-variable invariance** (above); the old suites still pass (`agents_view`, `agents_view_adversarial`, `agents_prompts`).
4. **Observation docs**: the test asserts the seat sees Balance, Debt, Standing with the Expectation, turn and phase, every player's VP and cash, offices with treasuries, armies, ships, and the two new blocks.

## Real-model evidence (Haiku 5.5 and Sonnet 5.5 through the proxy; `scripts/company_awareness_probe.ts`)
Same position (1710 seed 7, bot game fast-forwarded to the first decision of the kind), only the public Company tracks changed (safe: Standing 6 Debt 1; danger: Standing 2 Debt 5; failing: Standing 1 Debt 6).
* Haiku, 54 answers, family_action + ops_chairman_action, personas hedger / greedy / pushover: the "Company risk:" note line in 53/54, with the level of the block, the reason in words, the exposure and a plan
  ("danger because Standing 2 and expenses exceed income; my exposure 1 share and 1 shipyard; plan no shares, bank VP"). No answer sought a share in danger or failing.
* Haiku, turn 2, £12 in hand, 4 personas x 3 situations x 4 samples: the choices are no longer one action (luxury, workshop, shipyard, writer all occur); hedger moves from a luxury to a workshop
  (the failure hedge) as the situation gets worse (workshop chosen safe 1 of 4 -> danger 2 of 4 -> failing 3 of 4).
* Sonnet, 36 answers: before the note rule was made mandatory 23/36 had the literal line (the rest wrote the same content under "PLAN:"); after ("MUST start with"), 36/36.
* Whole game, 4 Haiku seats, 1758 seed 21, table talk quiet (`scripts/company_awareness_game.ts`, 228 calls, 534 s): 141/162 decisions carried a note and 137 of those the "Company risk:" line; levels written
  watch 10 / danger 95 / failing 32 (the block's own labels). Typical lines: "danger because Standing 4 and Revenue expenses £14 exceed Operation income; my exposure 1 share, 2 shipyards, 1 workshop;
  plan hedge, no new shares, fund only trade that pays", later "failing because Standing 2 and this Revenue takes it to 0 with 3 loans; my exposure 1 share, 2 workshops (about -0.2 VP net); plan ... keep cash
  for the final-turn value". The Company failed on turn 6 (Standing 0, Debt 6); the seats had said so from turn 3. Caveat: 'danger' was the level for most of the game (95 of 137), so the label is
  coarse at Standing 3-4 with a thin income history; a finer split (danger now vs danger soon) is the obvious next step.

## Gaps / notes for others
* Persona text still decides HOW agents speak and how greedy / ruthless / pushover they are; this layer only makes the facts visible and the hedge available. A persona that never reads the risk line is
  a persona-prompt problem (`persona_text.ts`).
* `note_clean.ts` keeps the risk line (checked on real notes) but strips "cash 4 / Standing 2" statistics after a comma: the prompt asks for words, not numbers, in that line.
* The static prompt is at its 24k-token cap (23.9k): every addition to the rules/persona/strategy text must be paid for elsewhere.
* The `window` (table talk) prompts also show the two blocks (via `describeDecision`), ~700 tokens per poll; switch off with `{ health: false }` in `windows` if the cost matters.
* `vpAtLastLook` is process-global; a harness that replays the same seed with different choices in one process should call `resetLooks()` between games.
* Firms (deregulated games) are not in the failure exposure (firm shares score either way except under Industry's Greed Condemned).
