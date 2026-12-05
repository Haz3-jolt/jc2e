# econ module notes (Bonuses, Revenue, Upkeep & Refresh, Final Scoring)

Pending kinds: `econ_royal_protection` (Chairman: `discard_royal_protection` | `take_loans`), `econ_dividends` (Chairman: `pay_dividends {count}`),
`econ_upkeep` (`pay_upkeep {keep:[n per prize]}`), `econ_retire` (final retirement; same actions as london: `retire`, `skip_retirement`).
Contracts added: `runFirmFinalScoring(g)` (firms to implement; special retirement), `noteGovernorLost(g, player)` (events should call it
when a Governor is removed in Region Loss; used by "British Despots of India").

## Assumptions
* Revenue order: firms (firmRevenueAdvance) -> Calico Acts (balance -= floor(balance/7), skipped when deregulated) -> expenses -> loans -> expectations -> dividends.
* Expenses = Debt (x2 with Company Aids Government) + officers + regiments in Armies (regiments excluded with Sepoy Recruitment; Commanders/alliances never)
  + all ships in W/S/E zones incl. extra, Company ships and China-office ships (allShipsCount). Loans do not add to expenses.
* Loans = ceil(shortfall/5); Debt advances up to the end of the track; Balance then set to zero (so a loan turn always also fails Expectations unless expectation is 0). This is the literal reading of "Finally, set the Company Balance to zero".
* Royal Protection: offered to the Chairman only when loans would be needed and a Chairman exists. Discarding removes it from passedLaws, puts it in the law discard, zeroes the Balance (remaining expenses cancelled); no loans, no Public Embarrassment. Expectations still checked (Balance 0). The PM keeps their law token.
* Dividends: only if a Chairman exists and Balance >= cost of one dividend (cost = total Company shares incl. Chairman slot). Public Enthusiasm compares total cash paid with the Expectations of the Standing after the Check Expectations step.
* Upkeep: automatic if the player can pay everything; otherwise pending lets them choose any affordable, maximal set of members to keep (pay for as many as possible; they may use side actions/trades first because the decision stays pending). Upkeep is paid even on the final turn; Refresh skipped on the final turn. Presidency dividers/filled-order tokens: `orders[].filled` is cleared.
* Refresh: all alliances become exhausted (purchased = not exhausted), regiments/officers ready, writers back to their Presidency box, extra ships removed. Company ships stay.
* Final Scoring order: (0) firm shares/Debtor's Prison + runFirmFinalScoring, (1) Power Award, (2) shares +/- value and workshops (failed only, non-invested), (3) final attrition + retirement or failure card.
  The failure card is drawn at the start of Final Scoring (hidden state) because Industry's Greed Condemned changes steps 0 and 2; it is announced at step 3.
* Power Award uses the turn the game ended (s.turn) for the table. Literal tie rules; a player with 0 power can still win an award.
* Firm VP per share uses the printed charter row `-1 | 1/2 | 1/2 | 0 | 1 | 1 | 1 | 1.5 | 1.5 | 2` indexed by value 1..10 (valueIndex+1); the extracted text order looks odd (0 after 1/2) - verify against the physical charter. Fractions are summed per player then rounded down; each piece in Debtor's Prison is -1.
* Final attrition uses the same formula as London (d6 + fatigue + office attrition, >=5 retires). Tenure Limits is London-only. Fatigue is not changed at the end. Promise cards / Letters of Introduction are not handled (cards module).
* Court of Directors Blameless: shares valued as if successful (+shareValue); workshops still score as the Company failed.
* Military Rebuked counts officers in Armies + Commanders + trophies (not officers in training).
* British Despots: -2 per Governor held, -4 for the Governor General; extra -2 per Governor removed by Region Loss on the final turn requires events to call noteGovernorLost.
* Winner: VP, then window icons (luxury enterprises + prize windows; same as London's count), then PM order. Exactly one winner id is always set.
* Wait-for-side-actions: no explicit window exists after Revenue for blackmail cards; pendings are the only windows.

## Review
Independent audit of p9, p27, p29, p36, p37 and the failure cards against the code. Findings:
* FIXED: firm Value track VP table was mis-ordered. Printed charter (punchback1.png) reads value 1..10 = -1, 0, 1/2, 1/2, 1, 1, 1, 1 1/2, 1 1/2, 2 (was -1, 1/2, 1/2, 0, ...). `econ_firm.ts`; test added.
* FIXED: Scottish Castle's 2 window icons were ignored by `enterpriseWindows` (mech/scoring.ts, one-line cross-module change; also affects London/firm tie-breaks and Final tie-break). Test added.
* FIXED: British Despots "Governor removed in Region Loss on the final turn" now also reads `ext.events.lostGovernors` (events module records it there and never calls `noteGovernorLost`); max of the two sources is used so nothing double counts. `applyFailureCard` exported; test added.
* VERIFIED OK (no change): expenses/loans/Royal Protection/Calico/Aids Government/Sepoy, expectations, dividends & Public Enthusiasm, Revenue failure -> Final (engine.run already interrupts; events->final and parliament->final are in flow.ts), upkeep (maximal-pay choice, VP loss, paid on final turn, refresh skipped), power award table and ties, court/workshop scoring, final attrition/retirement without prestige, six failure cards, tie-break order.
* OPEN: the one spouse worth power at Final Scoring is not identifiable in the data (power_value null for all spouses); not scored. Letters of Introduction / promise handling in Final Scoring belong to cards.
* econ_retire / econ_dividends are rarely reached by the fuzz; covered by unit tests.
