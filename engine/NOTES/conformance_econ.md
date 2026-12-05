# Conformance audit: econ slice (rules p27 Bonuses/Revenue, p36 Upkeep & Refresh, p9 Final Scoring/Game End, failure cards)

Tests: `test/conformance/econ.test.ts` (ids below match test names). Sources re-read: rules p9/p27/p36/p37-38, board (Standing/Debt tracks, End Game Scoring box,
prize upkeep/VP printed values), Bridge card images p9/p10 (failure cards 77-82), law cards 31/36/38/49/50. Status: PASS unless stated. No engine change was needed
in this slice by the audit (the cards auditor had already gated negotiation during Final Scoring in `phases/side.ts`; F24 covers it).

## Bonuses (p27)
- B1 PASS £1 per shipyard with a fitted ship (unfitted yard pays nothing)
- B2 PASS £1 per workshop owned, all players collect
- B3 PASS invested workshop pays nothing (p38)
- B4 PASS bonuses stack; phase ends afterwards
- B5 PASS Inclosure Acts: £1 per family member on a prize
- B6 PASS no Inclosure Acts -> prize members earn nothing
- B7 PASS golden rule: paid to the owner at the time of the phase (a transferred item pays once)

## Revenue (p27)
- R1 PASS expenses: £1 per Debt value
- R2 PASS regiments and officers in an Army £1 each; Commanders and alliances free
- R3 PASS each ship in W/S/E zones (player, extra, Company, China-office) £1
- R4 PASS ships still on a shipyard cost nothing
- R5 PASS Company Aids Government: Debt costs £2 each
- R6 PASS Sepoy Recruitment: regiments free, officers still cost
- R7 PASS Calico Acts: -£1 per £7 at the start (before expenses); skipped after deregulation
- R8 PASS no spurious decision; phase advances
- R9 PASS emergency loans: enough £5 loans to cover shortfall, Debt +1 each, then Balance set to zero
- R10 PASS exact multiple of £5 shortfall -> exact number of loans
- R11 PASS loan-driven Debt advance incurs no expense this turn
- R12 PASS Debt already on rightmost space: loans still taken, Debt stays
- R13 PASS Public Embarrassment: 1-2 loans -1 Standing, 3+ -2
- R14/R15 PASS Check Expectations for every printed Standing (4,6,8,10,12,14,16): lowered only when Balance is LESS than the value
- R16 PASS Expectations compare the Balance after expenses (before dividends)
- R17/R18 PASS Standing to F during Revenue = Company failed, Final Scoring immediately (no dividends)
- R19 PASS Standing cannot exceed rightmost space
- R20-R22 PASS Royal Protection: asked of the Chairman only when loans would be taken; discard avoids loans + cancels remaining expenses (Standing still lowered by Expectations); declining takes loans
- R23-R25 PASS dividends: cost = number of Company shares incl. Chairman slot, multiple dividends, each player £1 per share, bounded by Balance; Public Enthusiasm only for MORE than Expectations
- R26 PASS Public Enthusiasm uses the Expectations of the Standing after Check Expectations
- R27 PASS Expectations checked before dividends
- R28-R30 PASS zero dividends allowed; no Chairman = no dividend step; none offered when one is unaffordable; only the Chairman pays

## Upkeep and Refresh (p36)
- U1 PASS prize upkeep 0/1/2/3/4 and VP 0/2/4/8/12 match the printed board
- U2 PASS each member paid individually at its prize's upkeep
- U3 PASS unpayable: member returns to supply, owner loses that prize's VP
- U4 PASS must pay for every member they can afford (maximal keep); remaining lost
- U5 PASS £0-upkeep prize members never lost
- U6 PASS transfers are possible while the decision is pending
- U7 PASS Refresh: writers back to Presidency, filled orders/dividers cleared, extra ships removed
- U8 PASS exhausted officers/regiments active; active alliances exhausted; Company ships stay
- U9 PASS turn marker advances, next turn begins (special session check then London)
- U10 PASS final turn: upkeep paid, Refresh skipped, Final Scoring follows
- "Presidency dividers" physical token: N/A (represented by `orders[].filled` only).

## Final Scoring (p9)
- F1-F4 PASS power sources: Power track (2/1/0/0, bottom two 0), Company shares incl. Chairman, passed law tokens +1, PM +2, trophies +1, blackmail face-up or down, Becky Sharp (the one spouse worth power)
- F5 PASS award table: turns 1-3 = 3/1, 4-6 = 5/2, 7-8 = 8/4 (matches board)
- F6/F7 PASS tie for most: lower value to the tied only, no other award; F8 PASS tie for second: nothing
- F9 PASS award applied by Final Scoring using the turn the game ended
- F10/F11 PASS survived: each share worth Court value (+1..+3)
- F12 PASS failed: shares subtract Court value; scores may go negative
- F13 PASS failed: 1 VP per non-invested workshop; survived: none
- F14 PASS survived: final attrition (d6 + fatigue + office modifier, Chairman +1; >=5 retires); no prestige cards
- F15/F16 PASS final retirement from the Chairman (or former Chairman) clockwise; pay cost, gain VP; may decline
- F17/F18 PASS firms scored at the start of Final Scoring (deregulated), Debtor's Prison -1, fractions totalled then rounded down
- F20-F22 PASS ranking: VP, then window icons (enterprise + prize windows), then PM order clockwise from PM; exactly one winner
- F23/F24 PASS after game over / during Final Scoring no negotiation or promise calls
- F25 PASS Company failure mid-game uses the turn it ended
- F26 PASS scenario end turns 1710=5, 1758=7, 1813=8
- Game-end "Company failure during Events/Parliament: finish the phase then Final Scoring": flow.ts (`finishPhase`), owned by events/parliament; engine INTERRUPTIBLE list covers Revenue.

## Company failure cards (images p9/p10 checked: VP values 1/1/2/half/2/4/2)
- C1 PASS Court of Directors Blameless (shares +value although failed; workshops still score)
- C2 PASS Careless Shipbuilders: -1 per shipyard owned (fitted or not)
- C3/C3b/C3c PASS Industry's Greed: no workshops; deregulated: no firm shares / Debtor's Prison
- C4 PASS Parliament Exposed: -1 per law token, PM -2 more
- C5 PASS Military Rebuked: floor(half of officers + Commanders + trophies)
- C6 PASS British Despots: -2 per Governor, -4 Governor General, -2 per Governor removed in Region Loss on the final turn
- C7 PASS exactly one card drawn on failure, none on survival

## AMBIGUOUS (chosen reading kept)
- Invested workshops and Power: p38 says an invested workshop is not scored on failure and no longer generates a bonus; nothing about power. Engine (mech/scoring.ts) gives it 0 power (flipped token treated as spent). Literal reading would keep its power; kept current behaviour, flag if playtests disagree.
- Military Rebuked "officers": counted = officers in Army boxes (+ Commanders + trophies). Officers in training/office-holders are not counted.
- Upkeep "paid for individually": the player chooses which members to keep when cash is short (maximal affordable set), rather than a fixed order.
- Loans then "set Balance to zero" is applied literally (a loan turn therefore also fails Expectations unless Expectations are met by 0, which never happens).
