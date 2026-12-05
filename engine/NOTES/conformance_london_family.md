# Conformance audit: london_family (rules p10-14)
Tests: `test/conformance/london_family.test.ts` (68). Ids below match the test names.

## Sequence of play (p10)
* S1 Phase order I-IX (london, family, hiring, operation, bonuses, revenue, events, parliament, upkeep): PASS (flow.ts, tested through finishPhase).
* S2 London Season skipped on the scenario's first turn, held afterwards: PASS.

## Attrition (p11)
* A1 One die per office card held; a player with several offices rolls several times: PASS.
* A2 1-2 nothing, 3-4 add fatigue, 5+ retires; each fatigue +1: PASS (table-driven over 400 seeds + forced-fatigue thresholds).
* A3 Chairman +1 (OFFICE_DEFS.attrition): PASS.
* A4 Retiring: holder to Pensioners box, office vacant, fatigue returned (set to 0), Chairman retiring sets the former Chairman: PASS.
* A5 "Simultaneously by all players": N/A (no hidden info; dice order is not observable).
* A6 Tenure Limits (card text "Chairman will always retire during the first step"): PASS.
* A7 Printed illustration p11 (Yellow DoT+Madras fatigue, Blue MoS retires, £4/£8 retirements, Blue first in prestige): PASS (dice found by scanning rng seeds).

## Retirements (p11)
* R1 Order: Chairman (or former Chairman when vacant), clockwise: PASS.
* R2 Per pensioner: pick prize, pay cost, piece into that prize box, VP up; several pensioners per player; prize costs/VP 2/0, 4/2, 8/4, 14/8, 20/12: PASS.
* R3 Optional ("may"); unretired pensioners go back to supply; cannot overspend: PASS.
* R4 Cost "set aside, paid to the bank at end of season": PASS (equivalent). The engine deducts immediately; observable behaviour is identical because the money cannot be used for anything else during the season, and the amount is tracked in ctx.spent for turn order.
* R5 Window/upkeep notes: data only (PRIZES windows/upkeep) - covered by the upkeep/parliament slices.
* R6 Spouse discounts: stack, own use only, once per London Season (flag reset at the start of every London Season and of Final Scoring), never below £0, amount "spent" for turn order is after discount: PASS.
  FIXED: discounts are individually optional. The `retire` action only offered all-or-nothing (`useDiscounts`), so a player could not save a bigger discount for a pricier prize. `retire` now also accepts `discounts: [ids]` to apply just those (london.ts `discountedCost(..., only)`). `options()` still lists only the all/none variants (representative set); Final Scoring/special-retirement callers are unchanged (still all/none).
* R7 Lord Highgate: only the 8 or 12 VP prizes: PASS.

## Prestige Cards step (p12)
* P1 Only players who retired at least one pensioner (including Deregulation special retirement), most cash spent first: PASS.
* P2 Ties: most window icons (luxuries, Scottish Castle, family on prizes - including retirements this turn), then PM order clockwise from the PM: PASS.
* P3 Take or discard one card; no replacement drawn during the step: PASS.
* P4 Empty display: remaining players skipped: PASS.
* P5 Remaining cards discarded, display refilled to three even when nobody took a card/retired; empty deck reshuffles the discard: PASS.
* P6 Pensioners back to supplies at the end: PASS.
* P7 Blackmail facedown in the display; chooser (and "take my card" promise holders) may peek; Esther cannot take blackmail: PASS. "Faceup/facedown placement" of the display is presentation (N/A for the engine; `canSeeBlackmail` is the visibility rule).

## Cards in detail (p12)
* C1 Spouse VP/discount values as printed; spouses cannot be transferred (no action exists / refused): PASS.
* C2 Glencora removes the marker (never placed, no doubling) but keeps extra actions and the 4+ vacancy writer: PASS.
* C3 Violet: owned shipyards must be traded/discarded, discarded shipyards' fitted ships stay in play, orphaned shipyard cannot be re-bought while its ship is in play: PASS.
* C4 Thorpe (workshops) trade-or-discard, trade settles the obligation, can never receive again: PASS.
* C5 Esther: facedown blackmail traded/discarded, faceup discarded: PASS.
* C6 Sedley: Chairman -> share in Court + office vacated, stock exchange pieces leave, shares traded/removed, cannot Seek Share: PASS.
* C7 Collins/Rochester: forbidden as the family action but allowed as law extra actions (Army Spending / Tenure Limits): PASS.
* C8 Becky Sharp deck-top option needs >=1 card in the display: PASS.
* C9 Prestige enterprises: transferable, VP moves with them, count for Final power by their enterprise type: PASS. (Note: another auditor changed Scottish Castle to "power 3, no VP" in the data json while this audit ran; tests read the data rather than hardcoding.)
* C10 Blackmail: facedown transferable, faceup not; all blackmail count for power faceup or down: PASS.
* C11 Shipyard 1 vote, workshop 2 votes: PASS. Workshop/shipyard other effects (bonus income, Company failure VP) belong to bonuses/final slices.
* Spouse "retirement discount once per Final Scoring": code reset in final.ts / firms_final.ts (not re-tested here).

## Family phase (p13-14)
* F1 Start with the player with the Chairman title, clockwise: PASS. AMBIGUOUS-but-resolved: when the Chairman retired in the London Season the office is vacant until Hiring. p16 says the newly elected Chairman "takes the Chairman marker", so the marker (title) stays with the former Chairman until then; the engine starts with the former Chairman (falls back to the PM only if there never was one).
* F2 Enlist Writer into one of three Presidencies; 4+ vacant offices allow an additional writer once per turn (so up to 3 with the marker repeat); the bonus is not available for the Tenure Limits extra writer: PASS.
* F3 Enlist Officer: PASS. F4 Luxury £4, +2 VP, social, 1 window: PASS. F5 Shipyard £2, ship token on the yard, shipping: PASS. F6 Workshop £5, manufacturing: PASS.
* F7 Seek Share: empty space only, pay that space's printed price (2,3,3,4,5): PASS.
* F8 Marker: moves to the chosen action; same action as at phase start = twice (second must be the same action, skipped if unaffordable); different = once: PASS.
* F9 Extra actions: most recently passed law only, after the main action(s), optional, no marker doubling and marker not moved; Calico extra workshop £5; Debt Restructure extra seek share; Tenure Limits "other than enlist writer": PASS.
* F10 Industry Subsidy £3 only when the marker is not on workshop (or removed): PASS.
* F11 No Action: unable -> skipped, marker back to supply: PASS.
* F12 Out of pieces: take one from a prize, lose that prize's VP. FIXED: the rule says the player "must choose" the prize but the engine always auto-took the lowest-index prize. Family actions (`enlist_*`, `seek_share`) now accept `fromPrize` (index or array) and `options()` offers one variant per prize when the player has pieces on several prizes; omitted `fromPrize` keeps the old default so nothing is stuck. Other `ensurePiece` callers (hiring, firms, Sedley chairman, trades) still auto-pick (their own slices).
* F13 New Company Shares: one per Debt from the rightmost Stock Exchange piece, Debt lowered, new shares are immature this turn; remaining pieces slide right only when no Debt remains: PASS.
* Seek Share/Shares VP on Company failure: N/A here (Final Scoring slice).

## Open
* `options()` for `london_retire` does not enumerate partial-discount subsets; `apply` accepts them.
