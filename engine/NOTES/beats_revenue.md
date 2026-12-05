# Beats: Revenue, London, Bonuses, Upkeep & Refresh (owner: engine_revenue)

Narration for the money/turn-bookkeeping phases. Opt-in like all beats (`apply(s, a, { beats: true })`), no behaviour change (state/log byte-identical, tested). Types live in `src/beats.ts`
(`BeatDataMap`, new `EconInfo` / `Flow` re-use, new kind `prestige_pick`). Helpers: `src/phases/beats_econ.ts` (`beatAt`, `flowFields`, `moveStanding`), `src/phases/revenue_beats.ts` (the bill).

## Money flows (the contract for the coin animations)
Every beat that moves money has `data.flows: {from, to, amount, reason}[]` (plus `data.from` / `data.to` = the first flow). **The sum of `flows` equals, anchor by anchor, the change of the tracked
anchors between the previous snapshot and this beat's snapshot** (tracked = `balance`, `player:<id>` cash, `office:<id>` treasury, `firm:<id>` london+india treasury). Anchors that are not tracked
(`bank`, `debt`, `armies`, `ships`) are only sinks / sources for the animation. Tested over 100 random games (`test/beats_revenue.test.ts`): a beat with no `flows` moved nothing.
Gaps (not narrated by this module, so the check skips them): the first beat of an apply whose action is not one of ours (e.g. Company Fraud, dissolving a firm, the last Parliament action), and
Crown favors that hand money between families during these phases (`crown/favors.ts`, `royalPrivilege`).

## Revenue, in the engine's real order
`calico` -> `expense`* -> [`loan` -> `money`] -> `standing`(Public Embarrassment) -> `expectations` -> `standing` -> `dividend` -> `standing`(Public Enthusiasm). Firms pay their own expenses/dividends first (start of the phase).
* `expense` (Company): one beat per non-empty line: `Debt interest`, then `<Presidency> Army` (Bombay, Madras, Bengal), then `Western|Southern|Eastern seas`. Data: `category` (debt|armies|ships), `label`, `count`,
  `each`, `amount`, `balanceBefore`, `balanceAfter`, `shortfall` (part the Balance cannot cover), `totalDue`, `paidSoFar`, `from:'balance'`, `to:'debt'|'armies'|'ships'`, `flows` (only the PAID part).
  armies add `presidency, regiments, regimentsPaid, officers, alliances` (alliances cost nothing; Sepoy Recruitment makes regiments free); ships add `zone (W|S|E), company, leased, family, familyShips[], china`;
  debt adds `debt, doubled` (Company Aids Government). The **snapshot shows the Balance already reduced by this line** (the engine deducts the whole bill in one go; the beats show it line by line, the last one equals
  the real state). When the Balance runs out the later lines have `balanceAfter: 0` and `shortfall > 0`. Firm expenses: `category:'other'`, `label:'Firm expenses'`, `firm`, `from:'firm:<id>'` -> `bank`
  (`balanceBefore/After` = the firm treasury; `emergencyCash` = the part paid with emergency investments, not in `flows`).
  Zero total: one `note{topic:'no_expenses'}`.
* `calico` {balanceBefore, penalty, balanceAfter} `balance -> bank`.
* Shortfall: `loan` {loans, cash, debtBefore, debtAfter, balanceAfter (= cash), royalProtection:null|'declined'} flows `debt -> balance` (snapshot: Balance = the loan money), then `money` {used (rest of the bill),
  wasted (loan money not needed, lost), balanceAfter: 0} flows `balance -> bank` x2, then `standing{reason:'Public Embarrassment...'}` (-1, or -2 from 3 loans).
* Royal Protection: the apply that reaches the decision ends with `note{topic:'royal_protection_offer', total, balance, shortfall, loans}` (real state, bill still unpaid, nothing moved). The apply that answers
  it narrates the bill (`expense`*), then `loan{loans:0, royalProtection:'discarded'}` (discard: remaining expenses cancelled, Balance 0) or `loan{royalProtection:'declined'}` -> `money` -> `standing`.
* `expectations` {balance, expected, standingBefore, standingAfter, met} (comparison only, snapshot unchanged; skipped when the Company already failed) followed by `standing` when it was missed.
* `dividend` {count, perShare:1, cost (per dividend = total shares), total, payouts:[{player, shares, amount}], enthusiasm, expected, balanceBefore, balanceAfter}; one beat, flows `balance -> player:<id>` per family.
  `count:0` = "pays no dividends" (no flows). Firm dividend: same shape plus `firm`, flows `firm:<id> -> player:<id>`.
* `standing` {before, after, delta, reason, failed?}; `failed:true` and the text ends "THE COMPANY HAS FAILED" when this move failed the Company.

## Bonuses
One `bonus` beat per family with `total > 0` (in player order, `bank -> player:<id>`): {player, ships, workshops, prize (Inclosure Acts), total, items:[{type,count,amount}]}. Nobody earns anything: `note{topic:'no_bonuses'}`.

## London Season
* `london_attrition_roll` per office roll, in the engine's order (by family, then office): {office, holder, roll, dice:[roll], fatigue (before the roll), attrition (office modifier), total, outcome:'nothing'|'fatigue'|'retire',
  retires, fatigueAdded (false when the 30 cubes ran out)}. Snapshot has the outcome (holder in pensioners / fatigue cube). Tenure Limits: same kind with `tenure:true, roll:0, dice:[]`.
* `retire` per retirement: {player, prize (0-based index; the board shows prize N+1), cost, paid, vp, discountsUsed}, flows `player:<id> -> bank`; waiting instead of buying: `retire{skipped:true, prize:null, flows:[]}`.
* `note{topic:'prestige_order', order:[{player, spent, windows}], display:[card ids, null for facedown blackmail]}` when the pick order is fixed (most spent first), then `prestige_pick` per pick:
  {player, action:'take'|'discard'|'take_deck_top', card (null if facedown blackmail), cardName, facedown, order (1-based), of, spent, displayIndex?, displayLeft, declinedBecause?}. Facedown blackmail stays anonymous in `data`.
* `note{topic:'london_over'}` at the cleanup (display discarded and refilled, pensioners back to supply).

## Upkeep & Refresh
* `upkeep` per family that owes something: {player, owed, paid, lost? (prize indexes, one per member who left), vpLost, perPrize:[{prize, members, each, kept}]}, flows `player:<id> -> bank` (paid). A family that cannot pay
  decides first (pending); the beat arrives in the answering apply.
* `refresh`, one beat per step that did something, in order: `step:'writers'` (writers on orders back to the Presidency boxes), `'orders'` (filled-order markers cleared), `'ships'` (leased extra ships back),
  `'armies'` (Armies ready again). Fields: cumulative `writersReturned, filledCleared, extraShipsCleared, armiesReady` plus `orders[]` / `zones` / `pieces`. Nothing to do: one `refresh{step:'armies'}` "nothing to put back".
  Skipped on the final turn (no beats).

## Tests
`cd engine && npx vitest run test/beats_revenue.test.ts`: 100 random games (flows == snapshot deltas for every beat of these phases, bill lines add up to `companyExpenses`, state unchanged with the flag), plus rigged
cases: bill order and per-line Balance, Calico, shortfall/loans/Standing, Royal Protection discard and decline, expectations/dividends/Enthusiasm, Company failure, bonuses, upkeep loss, refresh steps, attrition rolls, retirement/prestige order, Tenure Limits, flag off.

## Gaps / decisions
* Crown (solo) specifics are not narrated: Royal Privilege (Crown paying from the Balance / taking loans), Crown favors that give money, Crown dividends use the normal `dividend` beat.
* Firm emergency investments / mergers / dissolutions and the firm treasury sweep (India -> London) have no beats; only firm expenses and firm dividends do.
* The Final Scoring retirements (`firms_final`, `final.ts`) are not narrated.
