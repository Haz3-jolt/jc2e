# firms module notes (rules p37-42)

Files: `src/phases/firms.ts` (phase + strategy), `firms_core.ts` (state helpers, investments, merge, dissolve, consent chain), `firms_revenue.ts` (expenses/dividends), `firms_final.ts` (special retirement), `test/firms.test.ts`.

## Interface for other modules
* `getFirmZone(s, manager)` -> W/S/E or null (Hobnob / no strategy = unaffected by storms). `firmsInZone(s, zone)` -> managers.
* Trading (presidency module): strategy is `firm.strategy = {kind:'sail', zone, bid}`; home port is implied by the zone (HOME_PORT[ZONE_PRESIDENCY[zone]]).
  **The bid is NOT deducted when the strategy is chosen** (it is only validated <= London treasury); the presidency must subtract `bid` from `firm.london` when it rolls. Call
  `revealFirmStrategy(g, manager)` when revealing (sets `s.ext.firms.revealed[manager] = true`; UIs must hide strategy while false/undefined), set `firm.tradeInitiative`,
  and use `addFirmTradeRevenue(g, manager, amount)` (adds to India treasury and advances Value one space per full £6).
* Revenue (`firmRevenueAdvance` -> `firmRevenueRun`) is idempotent per turn (`ext.firms.revDoneTurn`) and clears all `tradeInitiative` when done.
* `runFirmFinalScoring(g)` (contracts.ts) ONLY performs the special retirements of Final Scoring; firm share/Debtor's Prison VP is scored by the econ module (final.ts), which also honours Industry's Greed Condemned.
* London: new step `special` (after normal retirements, before prestige). Special retirements count as retirements for prestige order (spent / retired are added to the London ctx).

## Decisions / assumptions
* Firm Investments (no set order) is run as rounds clockwise from the PM; each player with a legal action may act or pass; the step ends when everyone passes consecutively. A safety cap of 12+4n actions per phase forces passing.
* Players who cannot do anything are skipped automatically. Actions: `form_firm`, `invest`, `fit_ship`, `buyback`, `takeover`, `merge`, `dissolve`, `pass`. Consent chains use pending `firms_consent` (consent/refuse); refusal aborts silently (`ext.firms.lastOutcome`).
* Hostile takeover: the taker's own shares count towards the majority; others are asked in descending shareholding until a majority is secured or impossible. New manager's firm starts with strategy null.
* Merger: initiator proposes the full plan (firms, primary — must be highest value, ties chosen by initiator —, and which shares are returned to reach 10). All shareholders of all firms must consent to that plan. Options only list two-firm mergers with a default drop plan; apply accepts any set of >=2 firms.
* Voluntary dissolution (p37) is implemented literally as the p41 dissolution: all shares go to Debtor's Prison, ships return to yards, cash is lost. Requires consent of all shareholders.
* Buyback: ship becomes unfatigued on the firm charter. Fit ship: orphaned/unowned yards cannot be fitted.
* Expenses: ships + max(shares, Value-space number 1..10). Emergency investment cash is spent first (leftover emergency cash lost), then London, then India (to keep India cash for dividends). Value drops one space per emergency investment, after paying (floor at space 1).
* Emergency investment: the manager picks investor/means; the investor must consent (pending `firms_consent`); at most 3 refused proposals per firm then only consent-free options (self-investment, dissolve) are listed. Emergency mergers require that the partner can pay its own expenses and that the pooled treasuries cover both.
* Dividends: manager chooses count and per-player forgone payments; each forgoing player must consent. Recorded total = actual cash paid (dividend). Firms with a sail strategy always get a marker update (0 if nothing paid -> disreputable); hobnob/null strategy keep their marker. Left-over India always moves to London.
* Revenue order within ties: more windows first, then clockwise from the PM (rulebook says only "ties broken by manager's windows").
* Special retirement: piece from supply only (never from prizes), cost after spouse discounts <= max dividend among firms in which the player owns a share (dividend must be > 0). One per player per London Season / Final Scoring.
* Firm VP values: Value track -1,0,1/2,1/2,1,1,1,1.5,1.5,2 (spaces 1..10, charter image verified).

## Issues in other modules
* `src/phases/econ_firm.ts` FIRM_VP_PER_SHARE is `[-1, 0.5, 0.5, 0, 1, ...]` — wrong; printed charter is `[-1, 0, 0.5, 0.5, 1, 1, 1, 1.5, 1.5, 2]` (use `VALUE_HALVES` from firms_core.ts).

## Review
Independent audit of p37-42 against the implementation (value track checked against the charter image; Revenue and Trading worked examples re-derived; fuzz plus a firm-biased stress run (consent-heavy, every offered option applied) clean).

Deviations found and fixed:
1. **Ship Subsidy law ignored for firms.** The law card says fitting player ships costs £2 "for the Manager of Shipping and for private firms"; firms always paid £3. Now `shipCost(s)` (firms_core.ts) is used for validation, options and execution.
2. **Buyback cured fatigue.** Moving a bought-back ship to the charter reset `fatigued`; the token is only moved (storms still flip/sink firm ships by their fatigue state, and the £2 price exists because it is fatigued). Fatigue is now kept; it is only cleared when a ship returns to its yard (storm/dissolution).
3. **Firm shares could not be traded** (p38 "firm shares can be traded by players"). Added the negotiation side action `xfer_firm_share {player, from, to, firm}` (`firms_trade.ts`, registered by one line in `side.ts`): giver's piece returns to supply, recipient places one of theirs; needs an available piece. Cash can still never move to/from firm treasuries.
4. Invariants: firm shares must belong to real players, dividend marker null or integer >= 0, sail strategy has an integer bid >= 0 and a valid zone, initiative is an integer.

Verified as correct (no change): expense = ships + max(shares, Value space); dividend arithmetic incl. manager's extra share and forgone dividends (both p42 examples); recorded dividend = cash actually paid; Hobnob keeps the marker and pays no dividends, a sailing firm that pays nothing gets 0 (disreputable); emergency investments/mergers ordering; revenue order (initiative, then others, ties by windows then PM seat); Value +1 per full £6 of trade; storms use the strategy zone (Hobnob/none: unaffected); home ports match the strategy cards; weak/immature/Chairman-slot share limits; 10-share cap; final scoring order (VP first, then special retirements, also when the Company failed).

Open questions / known limits (left as is):
* Consent chains cache who must consent when proposed; a share traded mid-chain (side actions are always legal) can make the cached takeover majority / dissolution list stale. Rare; the executor re-validates legality but not the majority.
* Expenses are paid emergency cash, then London, then India (manager gets no choice); the rulebook says only "either treasury".
* Invested workshops lose votes/power in several other modules (scoring.ts, cards_votes.ts, parliament_vote.ts, parliament_util.ts); p38 only says "not scored if the Company fails and no longer generates a bonus". The card data note says the same. Owners of those modules should confirm against the printed invested side.
* Full suite currently has failures in cards.test.ts (3) and parliament.test.ts (1): invariant `card X is both in player N and deck` from the cards module, unrelated to firms.
