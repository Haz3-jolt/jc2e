# Conformance audit: blackmail cards, promise cards, negotiation

Sources: rules p8 (Negotiation, Promise Cards), p9 (Game End / Final Scoring), p12 (Prestige and Blackmail Cards in Detail), p14-15 (Nepotism, hiring example), p35 (PM's Honor);
Bridge fronts p1-2 (blackmail text + power icons); MiniEuro fronts p4-6 and backs p4-6 (promise card faces and TIMING AND CLARIFICATIONS).
Tests: `test/conformance/blackmail_promises.test.ts` (ids below match the test names). Status: PASS / FIXED / AMBIGUOUS / N/A.

## Negotiation (p8)
* N1 Cash in the family treasury transfers freely, at any time, giver must have it, not to self, giver acts — PASS
* N2 Any enterprise card is tradable; "adjust the VP total if transferring luxuries" (luxury 2 VP moves, shipyard keeps its ship) — PASS
* N2b Prestige-card enterprises tradable. Scottish Castle's ring badge is 3 POWER (conformance_prestige decision), so no VP moves — PASS
* N3 Face-down blackmail tradable; face-up (played) not — PASS
* N4 Owner may let others peek at face-down blackmail — PASS
* N5 Shares: recipient returns the previous owner's piece to the supply and places one of their own — PASS
* N6 The Chairman (slot piece) cannot be transferred — PASS
* N7 Promise cards: trade with anyone, back to guarantor, to a third party — PASS
* N8 Not transferable: officeholders, writers, officers, pieces on prizes, spouses, passed laws, played blackmail, PM dial, trophies — PASS (no such side action exists; spouse/office ids refused)
* N9 Golden rule "something transferred cannot activate twice": automatic phases (Bonuses, Revenue) have no pending decision so no transfer window exists; the one interactive activation is voting with enterprise cards, tracked by card id for the whole vote so a transferred card cannot vote again — PASS
* N10 "Once the game is over players may not negotiate, cash in promises, or play blackmail cards (unless a card's text explicitly allows it)": Final Scoring (phase `final`) and `over` — FIXED. Before: only `call_promise` was refused in `final`; trades, peeks, firm-share trades and any blackmail card (checkPlay) were still accepted. Now `side.ts` gates every negotiation side action behind `phase not in final/over`, and `cards_blackmail.checkPlay` allows only Letters of Introduction in `final` (its text names Final Scoring).
* N11 "Immediate transfers are binding, other negotiations non-binding" — N/A (table talk)

## Promise cards (p8 + backs)
* P1 Five per player (one of each kind), initially held by the guarantor — PASS
* P2 Only the holder may call; never one's own promise — PASS
* P3 "Take £2 or less from me" (any time; 1 or 2; limited by guarantor's cash; card returns to guarantor) — PASS
* P3b "If you prevent a player from purchasing something during their turn in the Family phase, they may undo their action and take another" — PASS in effect (actions are atomic; the pending decision is re-planned from current cash by `replanStale`, so no stale/unaffordable decision survives). A literal "undo" of an already-applied action is N/A.
* P4 "Take my card from the London Season Display": start of the guarantor's turn in the Prestige step; the guarantor still takes their own card; holder may peek at display blackmail; Esther Summerson holder cannot take blackmail; Becky Sharp's deck-top power does not apply to the call — PASS
* P5 "My consent for nepotism": only the hiring player, only while an office is hired (hiring_pick / hiring_consent); not for Commander appointment, not for the Chairman election; consent of the called guarantor is waived (incl. while that consent is being asked) — PASS
* P5b Rulebook p15 hiring example (promise instead of £ to a consenter) — PASS
* P6 "Take my officeholder's bonus": Company phase only, after the office acted, amount = personal bonus recorded, no share of loot, a catastrophic removal forfeits the bonus, limited by guarantor's cash — PASS
* P6b FIXED: only the Presidents' per-order £ and Governors' Administer £ were recorded as bonuses. The Superintendent in China's "£1 per export icon" and the Governor General's "£1 per Company-controlled region (+Zamindar)" were missing (so the promise found nothing to take); both now `noteOfficeBonus`, and a catastrophic failure of either office `dropOfficeBonus`.
* P7 "Vote with my enterprises as if you owned them": holder rotates the guarantor's enterprises when voting; the Prime Minister's enterprises may be used AGAINST the law (PM's Honor, p35); card returns to guarantor after the vote — PASS (Parliament owns the mechanics; Lady Newcome removal is covered by cards.test)
* P7b "You may choose to not let these votes be used by anyone" / "play after law and policy are proposed but before votes are cast" — N/A (holding the card and not using it; no UI window)
* P8 "If multiple players call in at the same time, the guarantor chooses which to fulfil if they cannot fulfil all" — MISSING, IMPLEMENTED: new side action `call_promises {player, calls:[{id, player, amount?, index?|card?, office?}]}`; when the guarantor can pay all, everything resolves at once; otherwise the guarantor gets pending `cards_promise_choose` (`choose_promise {id}`), the chosen call is honoured first, the rest are re-evaluated (unaffordable ones are dropped and keep their card). Single `call_promise` is unchanged (calls arriving one after another are served in order).
* P9 No calling after the game is over (final/over) — PASS (existing) and now also for `call_promises`

## Blackmail cards (Bridge fronts p1-2, rules p12)
* B0 Ten cards; power icons 2,2,1,2,2,1,none,1,2,1 (Ear, Fraud, Letters, Scandal LS, Scandal India, Hiring Pref, Envoy, Mercantile, Diplomatic, Man); face-up and face-down both count for power; played cards go face up into the player area and cannot be transferred — PASS
* B1 Prime Minister's Ear: "anytime on a turn before the Family phase", swap two ADJACENT power markers. Adjacency = top–second, second–bottom-left, second–bottom-right, bottom-left–bottom-right (board tree) — PASS. AMBIGUOUS: the window is special session, London Season, and the first Family decision (the engine has no stop between London and Family); the board geometry is as documented in `data/json/tracks_and_dial.json`.
* B2 Company Fraud: start of Revenue; one die per officeholder; Balance −2×highest (min zero), take that much — PASS. AMBIGUOUS: "take that much" read as the amount actually removed from the Balance (not 2×highest when the Balance is lower). Optional (may pass).
* B3 Letters of Introduction: when retiring (London retire step with a pensioner, or Final Scoring); discounts equal to all OTHER players' spouses; once per season/scoring — PASS
* B4 Scandal on Leadenhall Street: when taken from the display or after Revenue (events/parliament/upkeep); any office except President/Governor/GG; vacates WITHOUT retirement (piece to supply) — PASS
* B5 Scandal in India: same timing; only President/Governor/GG — PASS
* B6 Hiring Preference: during hiring (also while a nepotism consent is pending) if you are a candidate; hirer must choose you; ignores Nepotism; not the Chairman election — PASS
* B7 Envoy to the Mughals: any time before Events in India (London..Revenue); any LEGAL Elephant position; take £ = highest OPEN (not closed; filled counts open) order in the tail region — PASS. FIXED: a dominated region's legal position listed the capital even when not adjacent; now it faces the next region toward its sovereign through its empire (same rule as the Elephant's March). A fully formed empire's capital position is expressed by its members (they face the adjacent capital).
* B8 Mercantile Connection: after a Trade check (President and firm) the holder may force a reroll with half the dice (round down); zero dice = failure — PASS (President path driven through the real Trade action: 4 dice → 2, 1 die → 0 dice → "Trade fails")
* B9 Diplomatic Connection: same for the Commander's Deploy roll — PASS (contract level; deploy.ts uses the same window)
* B10 Man on the Inside: cancels a played blackmail card; the cancelled card goes face up to the canceller; other holders asked in turn; cannot cancel Letters of Introduction in Final Scoring; works on scandals played on being taken — PASS
* B11 Played blackmail: face up, stays with the player, cannot be traded or replayed — PASS
* B12 Cards are playable only by the holder, face down — PASS
* B13 No blackmail after the game is over (except Letters in Final Scoring) — FIXED (see N10)

## Engine edits
`phases/side.ts` (gate + `call_promises`), `phases/cards_blackmail.ts` (checkPlay final gate, elephantPositions), `phases/cards_promises.ts` (`call_promises`, `cards_promise_choose`), `phases/cards_module.ts` (registers the handler), `ops/china.ts`, `ops/director.ts` (office bonuses).
