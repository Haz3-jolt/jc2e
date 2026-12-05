# Conformance audit: prestige cards (10 spouses + 10 enterprise cards)

Sources: Bridge Cards (Fronts) pp2-3 (text + page images at 110 and 300 dpi), rulebook p3 (card list), p8 (negotiation / transfers), p9 (Final Scoring, **Victory Point Icon = diamond, Power Icon = round badge with ribbon**), p11-12 (London Season, spouses, retirement discounts), p13-14 (family actions), p34-36 (Parliament), p37 (special retirement).
Tests: `test/conformance/prestige.test.ts` (88 tests, ids P1..P86 below; P50 unused). Every test drives the real engine through `apply()` from a hand-edited plain-JSON state (London Season, Family, Parliament, Operation and Final phases); the only direct query calls are `powerOf` / `windowsWithPrizes` / `powerAward` cross-checks next to a real Final Scoring run.

Statuses: PASS (engine already conformed), FIXED (engine changed), AMBIGUOUS (rulebook unclear, reading recorded), N/A (not testable through the engine).

## Findings that changed the engine
1. **Scottish Castle is worth 3 POWER, not 3 VP (FIXED, P4 / P83).** The badge on the card face is the round ribbon "Power Icon" (identical to Becky Sharp's 2 and to the blackmail power badges); VP badges are the diamond shape (every spouse, the luxury). Rulebook p9 shows both icons in its legend. The data had `victory_points: 3`, which also made the Castle's 3 VP move around with transfers. Now: `law_prestige_cards.json` Castle `victory_points 0, power_value 3`; `data/index.ts` takes `power` from `power_value` for every prestige card; `mech/scoring.powerOf` adds the printed power of a prestige enterprise on top of its Power-track value; `scripts/audit_lib.ts powerRef` updated accordingly; the old test in `cards.test.ts` ("3 VP move with it") rewritten. The Castle's 2 window icons and social type were already right.
2. **Stock Broker permission outlived its granter (FIXED, P81).** "Other players may use this power with your permission": permission granted by player A stayed valid after A traded the card away (the new owner never gave it). `cards_state.broker` now records the granting `owner`; `brokerAllows` requires it to equal the current owner (`side.ts` grant sets it).

## Checklist

### Badges and data (images checked: spouse VP diamonds, purple discount badges, power badge, type icons, vote icons, window icons)
* P1 spouse VP: Highgate 3, Glencora 2, Collins 2, Becky 0, Sedley 2, Violet 3, Thorpe 2, Esther 2, Rochester 2, Newcome 3 - PASS
* P2 retirement discounts: Highgate -2, Glencora -2, Collins -1, Becky none, Sedley -1, Violet -1, Thorpe -2, Esther -1, Rochester -2, Newcome -2 - PASS
* P3 Becky Sharp: round power badge 2, no VP, no discount; no other spouse has a power badge ("one spouse is worth power", p9) - PASS
* P4 Scottish Castle: power 3 (round), 0 VP, 2 windows, social - FIXED (see above)
* P5 enterprise cards: Shipbuilders anchor/shipping; Tax Collectors, Labour Newspaper, Foundry gear/manufacturing; Stock Broker, Social Magazine, Castle, 3 Rotten Boroughs top hat/social; vote icons Labour 4 (conditional), Magazine 4 (conditional), Borough 3; no window icons except the Castle - PASS
* P6 all 20 prestige + 10 blackmail cards are in the deck at setup - PASS
* "SPOUSE - You cannot transfer this card" (text on the 10 spouse faces; rules p8) - P9 PASS (spouses are not transferable; enterprise cards are).
* Card art, flavour text, "Law before Parliament" backs: N/A.

### Taking a card (London Season, Prestige Cards step)
* P7 a spouse's diamond VP are added when it is taken; the spouse stays with the family - PASS (all 10)
* P8 an enterprise card becomes the taker's enterprise of its type, no VP - PASS (all 10)
* P9/P10 enterprise cards (all 10) can be transferred and move no VP (the Castle formerly moved 3) - PASS/FIXED
* P47 if the display is empty all remaining players are skipped, the display is refilled to 3 even if cards were taken - PASS
* Becky Sharp deck-top option: P45 (takes top of deck instead, display untouched, card effects apply), P46 (only her holder), P47 (not offered when display is empty because the step is skipped), P48 (empty deck reshuffles the discard), P44 (+ Esther: drawn blackmail is discarded) - PASS

### Retirement discounts (p12)
* P11 each discount equals the badge amount (Becky none) - PASS
* P12 discounts stack; each usable once per London Season - PASS
* P13 a discount is not wasted beyond cost 0 (largest-first, stops when cost is 0) - PASS
* P14 using them is optional (`useDiscounts:false`) - PASS (engine extra)
* P15 only the owner benefits - PASS
* P16 available again next London Season - PASS
* P17 discounted spending decides the Prestige Cards order - PASS
* P18 Final Scoring final retirement: discount applies and is once per Final Scoring (stale usage reset at Final start) - PASS
* P86 special retirement (Deregulation): discounts stack and can reach prizes above the dividend (p37 note) - PASS

### Lord Highgate
* P19-P21 only the 8 or 12 VP prizes (indexes 3, 4) in London Season and Final Scoring; P85 also in the special retirement - PASS
* P22 too poor for those prizes: only `skip_retirement` is offered - PASS
* P23 pieces already on lower prizes are untouched - PASS

### Lady Glencora
* P24 marker removed when taken - PASS; P25 never placed again (no repeat/double action) - PASS; P26 still gets law extra actions - PASS; P27 still gets the second writer with 4+ vacancies - PASS

### William Collins / Mr. Rochester
* P28 no officer enlisting as family action; P29 Army Spending extra officer still allowed - PASS
* P30 no writer enlisting as family action; P31 Tenure Limits extra single writer still allowed (single writer only) - PASS
* P32 other families/actions unaffected - PASS

### John Thorpe / Violet Effingham
* P33 no workshop purchase (also not the Calico Acts extra action); P34 owned workshops must be traded or discarded right after taking (transfer or `force_discard`; London resumes with the next player) - PASS
* P35 cannot receive workshops by transfer (other enterprises still can) - PASS
* P36 no shipyard purchase (also not the Ship Subsidy extra action); P37 owned shipyards traded/discarded, the fitted ship stays in play, its yard cannot be bought while the ship is in play (`orphaned`); P38 cannot receive shipyards - PASS

### Joseph Sedley
* P39 no seeking shares (also not via Debt Restructure extra action) - PASS
* P40 as Chairman: office vacated, the Chairman's piece goes back into the Court as a share, then all Court shares must be traded or removed (`force_discard` / `xfer_share`); invariants hold - PASS
* P41 cannot receive shares later; pieces sitting on the Stock Exchange are returned - AMBIGUOUS: the card says "seek or own"; a piece on the Stock Exchange is neither yet but would become a share at the end of the Family phase, so it is returned to the supply (the seek price is not refunded). Kept.

### Esther Summerson
* P42 faceup blackmail discarded at once, facedown traded or discarded - PASS
* P43 cannot take blackmail from the display (may still discard it), cannot receive it by transfer - PASS
* P44 deck-top blackmail drawn with Becky is discarded - PASS

### Lady Newcome
* P55 her enterprises have no vote icons - PASS; P56 enterprises she transfers cannot vote that turn, usable next turn - PASS
* P57 her "Vote with my Enterprises" promise leaves the game even when held by another player; other promises untouched - PASS; P58 without her the promise lends votes, with her as guarantor nothing - PASS

### Enterprise powers (every call site)
* Shipbuilders: P69 leased extra ship £1 and bought Company ship £1 each, P70 to the current owner also when he is the Manager himself, P71 fitting pays nothing, P72 no owner no payment. Governor "ship" rewards and the Governor General's ship are not the Manager of Shipping and do not pay (call sites: `ops/shipping.ts` lease/buy only) - PASS
* Tax Collectors: P59 owner asked before voting, PM consents -> window tax; P60 PM refuses / owner declines -> none; P61 owner is the PM -> no consent; P62 not offered on non-tax or already-window policies; P63 Opposition Leader owner may add a window tax to the policy he decides; P64 an OL without the card gets no option - PASS. Reading recorded: "additional window tax" only makes sense on a Tax consequence without a printed window (and, with Window Tax Repeal in effect, the printed windows are void so one may be added) - AMBIGUOUS (kept).
* Labour Newspaper: P51 (4 votes only on manufacturing/shipping policies) - PASS; Social Magazine: P52 (social/Company share) - PASS; Rotten Boroughs: P53 (3 each, 1 each after Masses Demand Franchise!), P54 votes move the marker, ineligible cards rejected - PASS
* Foundry: P73 workshop bought by anyone (family action and Calico Acts extra action), P74 incl. the owner himself and no payment for other purchases or for plain transfers (P74b), P75 Army Spending (6 regiments, £6), P76 Governor Administer regiment, P76b Governor General regiment (call sites: `family.ts`, `laws.ts`, `ops/administer.ts`, `ops/director.ts`) - PASS
* Stock Broker: P77 owner pays £1 on every space, P77b also for the Debt Restructure extra seek-share, P78 affordability uses the £1 price, P79 permission by the owner for the turn (grant/revoke, only the owner can grant), P80 power follows the card - PASS; P81 FIXED.
* Scottish Castle: P4/P83 (FIXED) power 3; windows: P66/P67/P68 window tax counts 2 per Castle and the Castle can be returned when the tax cannot be paid; no VP to lose - PASS.
* Enterprises as enterprises: P65 tax targets by type (3 manufacturing: Foundry, Labour, Tax Collectors; Shipbuilders shipping; castle/magazine/borough/broker social), P82 Power-track value by type, P84 no other prestige card carries a badge - PASS

### Not testable / out of scope
* Physical card layout and artwork, "Law before Parliament" card backs - N/A.
* Letters of Introduction (blackmail) discounts - belongs to the blackmail slice (cards.test.ts covers it).
* Cards that cross over: Man on the Inside vs. Letters of Introduction - blackmail slice.
