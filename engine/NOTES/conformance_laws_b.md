# Conformance audit: laws_b (law cards 44-56)
Source: Bridge Fronts pp5-7 (text + images), rules p34-36 (Parliament, vote to deregulate), p13 (family actions), p21 (Trade), p14-15 (hiring/nepotism).
Tests: `test/conformance/laws_b.test.ts` (ids below). Card data (support, icon/label, extra action, dilemma) verified against the images: all 13 PASS.

## 44 Industry Subsidy (-3, TAX label)
* L44.1 TAX label: first Tax space either way - PASS
* L44.2 token not on the workshop space + purchase workshop => £3 - PASS
* L44.3 token on workshop (action taken twice) or no law => £5 - PASS
* L44.4 player with no opportunity token (game start, Lady Glencora, Crown) always benefits - PASS
* L44.5 not for the Calico Acts extra-action workshop - PASS
* L44.6 discarded when deregulation occurs - PASS
* L44.7 "if deregulation has already occurred this law may still be passed" - FIXED: `family.workshopPrice` ignored the law after deregulation (`&& !deregulated`); a law passed after deregulation (e.g. 1813) now applies.
## 45 Writer Privileges (-3, manufacturing)
* L45.1 +£1 per writer placed by Trade - PASS (see AMBIGUOUS below)
* L45.2 discards Writer Graft Reform - PASS
* L45.3 +5 initial support in the Deregulation vote - PASS (L56.5)
* AMBIGUOUS: the extra £1 is paid only for Trade placements ("writers placed on an order"), not for Windfall (the Graft Reform card calls Windfall income separate from "writer bonuses"). Kept.
## 46 Window Tax Repeal (-5, social, extra action: buy a luxury)
* L46.1 policy social icon - PASS; L46.2 extra action purchase_luxury, most recent extra action wins - PASS
* L46.3 no window tax is paid even on a printed window space - PASS
* L46.4 Tax Collectors may still add a single window tax - PASS
* AMBIGUOUS: the repeal is already in effect when its own policy consequence resolves (law is placed before the consequence; rules order is placement, consequence, immediate effects, and repeal is a persistent rather than immediate effect). Kept.
## 47 Military Oversight (+5, company share)
* L47.1 data - PASS; L47.2 window right after Military Affairs finishes in Company Operation, before Presidencies, only while in effect - PASS
* L47.3 demote then appoint from the officers of that army (the demoted piece is an officer) - PASS
* L47.4 optional, once per turn - PASS; L47.5 Nepotism consent of every other player in the pool - PASS; L47.6 only armies with a Commander - PASS
## 48 Writer Graft Reform (0, POWER)
* L48.1 writer bonus goes to the Company Balance instead - PASS; L48.2 discards Writer Privileges - PASS
* L48.3 Windfall still pays writers (no law consulted by the events module) - PASS
## 49 Company Aids Government (+1, POWER)
* L49.1 share value advances (max 3) - PASS; L49.2/L49.3 each Debt costs £2 in Expenses (companyExpenses and the Revenue phase) - PASS
## 50 Royal Protection (-3, social)
* L50.1 Chairman may discard it when loans would be taken: no loans, remaining expenses cancelled - PASS
* L50.2 Standing not lowered by loans but still lowered for missing expectations; declining takes the loans - PASS
* L50.3/L50.4 no choice when expenses are paid or without the law - PASS
## 51 Public Demands Impeachment! (+1, POWER, dilemma)
* L51.1 PM picks one officeholder first (any held office, Chairman included) - PASS
* L51.2 passed: holder to supply (not pensioner), office vacant, PM law token - PASS
* L51.3 failed: Standing -1 - PASS; L51.4 may cause Company failure - PASS; L51.5 Chairman may be picked - PASS
## 52 Old Ideas Made New! (dilemma)
* L52.1 any discarded law incl. dilemmas; vote uses that law's support/policy - PASS
* L52.2 cards drawn this turn are not in the discard pile - PASS
* L52.3/L52.4 afterwards discards + drawn cards + this law shuffled into the deck (passed revived law stays passed) - PASS
* L52.5 empty discard: ignored, shuffled back, new law drawn - PASS (AMBIGUOUS whether the replacement draw counts toward the 3 draws; kept: it does not)
* L52.6 dilemma must be selected - PASS
## 53 Relief Demanded for Indian Famine! (+1, TAX, dilemma)
* L53.1 passed: consequence enacted a second time - PASS
* L53.3 failed: Turmoil in each home region then +1 unrest in every Company region; new PM then moves the policy - PASS
## 54 Masses Demand Franchise! (+1, social, dilemma)
* L54.1 Rotten Boroughs worth 1 vote - PASS; L54.2 votes cost £2 - PASS; L54.3 failed: nothing - PASS
## 55 War Against France! (+1, TAX, dilemma)
* L55.1 passed: PM picks 3 non-extra ships and 3 officers/regiments; ships to shipyards/supply - PASS
* L55.2 FIXED: ships on a firm's charter (`firm:N`) are non-extra ships and are now candidates (previously excluded). Ships still on a shipyard and extra ships are not candidates.
* L55.3 failed: storm die, Foreign Invasion in the home region(s) of each zone shown, blank = none - PASS
* AMBIGUOUS: which physical piece (ready vs exhausted) of a chosen owner/army is removed: exhausted first (deterministic). Officers in training and Commanders are not "officers/regiments in the Army" and are not candidates.
## 56 Deregulation special session
* L56.1 may be called if Standing or Debt lined; L56.2 must be if starred; L56.3 no policy; L56.4 support +2 / +6 (AMBIGUOUS reading of the printed circles: one lined => +2, both => +6; neither => no session); L56.5 +5 with Writer Privileges
* L56.6 passed: Debt halved (rounded down cleared), Standing on S, deregulated, PM token, Industry Subsidy discarded; L56.7 failed: PM stays, share value +1 (max 3), card not discarded; L56.8 PM may vote against; L56.9 only 1758 / long 1710 - all PASS
* N/A: flipping the card (Debtor's Prison side) is physical.
