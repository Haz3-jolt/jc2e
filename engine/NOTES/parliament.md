# Parliament module notes (rules p34-36, p26, p37)

Files: `src/phases/parliament.ts` (phase machine, law/policy selection, fail/pass resolution), `parliament_vote.ts` (voting), `parliament_policy.ts`
(Tax / Window Tax / Bonus / Power), `laws.ts` (immediate effects of all 26 laws + Deregulation), `parliament_special.ts` (special session),
`parliament_contracts.ts` (Governor General, Board of Control and Military Oversight windows), `parliament_util.ts`. Tests: `test/parliament.test.ts`
(51 tests incl. 120 random full Parliament meetings). `src/invariants.ts` got `checkParliamentInvariants` (each law card in exactly one place, dial range, no rotated cards after the vote).

## Pending kinds (all prefixed `parl_`) and actions
| kind | player | actions |
|---|---|---|
| `parl_law` | PM | `parl_select {law}` / `parl_draw` |
| `parl_old_ideas` | PM | `parl_old_ideas {law}` (from the discard pile) |
| `parl_impeach_pick` | PM | `parl_impeach_pick {office}` |
| `parl_policy` | PM | `parl_policy {dir:'cw'|'ccw'}` (cw = increasing dial index) |
| `parl_taxcoll` / `parl_taxcoll_consent` | Tax Collectors owner / PM | `{add}` / `{consent}` |
| `parl_vote` | each voter | `parl_vote {side:'for'|'against'|'none', cash, cards:[enterprise ids], onBehalf?:player}` |
| `parl_coalition` | beneficiary | `{consent}` |
| `parl_continue` | PM | `{again}` |
| `parl_fail_policy` | new PM (Opposition Leader) | `{dir, window}` |
| `parl_tax_return` / `parl_window_return` | payer who cannot pay | `{items:[...]}` (enterprise ids, `share:court`, `share:chairman`, `prize:<i>`) |
| `parl_power_swap` | PM | `{a,b}` positions 1..3 |
| `parl_war_ship` / `parl_war_army` | PM | `{item}` (one piece per decision) |
| `parl_special_call` | PM | `{call}` |
| `parl_boc`, `parl_mo_demote`, `parl_mo_appoint`, `parl_mo_consent` | PM / consenters | Company Operation windows (see below) |

`cash` in `parl_vote` is the £ spent (must be a multiple of the vote price: £1, or £2 under Masses Demand Franchise!), votes = cash / price + card votes.

## Contracts (phases/contracts.ts)
* `enactGovernorGeneral(g)` implemented (all Governors -> pensioners, `inPlay=false`; `buildingShip=false`; GG takes the DoT's holder, fatigue, treasury, ships; DoT `inPlay=false`).
* NEW `boardOfControlWindow(g, afterOffice): boolean` and `militaryOversightWindow(g): boolean`. Call right after an office (Board of Control: any office except the
  Chairman; Military Oversight: Military Affairs) has finished acting. Return true = nothing (more) to do; false = a decision is pending, call again when advance() is re-entered. Once per
  turn per law; they are no-ops when the law is not in effect. Already wired by ops-core (fuzz shows `parl_boc` / `parl_mo_*` decisions).
* NEW `rollStormZones(g)` and `resolveForeignInvasion(g, region)` (OWNER: events) used by War Against France! when it fails. Defaults: a stand-in die (1 W, 2 S, 3 E, 4 all, 5-6 none) and a log-only no-op.
  The events module should replace both (storm-die faces are not printed in the rules text).
* `discardPassedLaw(g, id)` (exported from `phases/laws.ts` and `phases/parliament.ts`) moves an in-effect law to the law discard pile: use it for Royal Protection when the Chairman discards it.

## Persistent laws other modules read (`s.company.passedLaws.includes(id)`)
`law_calico_acts` (Revenue penalty), `law_inclosure_acts`, `law_tenure_limits`, `law_sepoy_recruitment`, `law_ship_subsidy`, `law_trade_regulations`, `law_zamindar_taxes`,
`law_treasure_reform`, `law_industry_subsidy`, `law_writer_privileges` / `law_writer_graft_reform` (mutually exclusive), `law_window_tax_repeal`, `law_royal_protection`,
`law_company_aids_government` (Debt costs £2 in Expenses; the share value itself is advanced immediately), `law_masses_demand_franchise`, `law_war_against_france` (no lasting effect, only listed among passed laws),
`law_governor_general`, `law_deregulation`. Extra actions follow `currentExtraAction` (last passed law with an extra action).

## Assumptions / ambiguities (decisions taken)
* Clockwise on the dial = increasing index (tracks json). The first matching space is searched starting one step away from the current space (a full turn if it is the only match).
* A law with a printed target icon matches the dial's target; one with only a TAX/POWER/BONUS label matches the consequence. Laws with neither (Old Ideas, Deregulation) have no policy.
* Old Ideas Made New!: the PM picks any law in the discard pile (not this turn's rejected ones); the vote is for that law; afterwards (pass or fail) every discard, this turn's rejected laws and Old Ideas
  itself are shuffled into the deck. A passed revived law stays among the passed laws. Empty discard when drawn: the card is shuffled back into the deck and another law drawn (does not count toward the three draws).
* Rejected laws are held until the vote is resolved and only then go to the discard pile (so they are not searchable by Old Ideas).
* No Opposition Leader when a law fails (nobody voted against): the PM remains, no policy is enacted (the rules only describe the Opposition Leader taking over).
* Voting: nobody can vote against as PM (except in the special session, where the rules allow it). Coalition votes: the voter spends their own resources, they are credited to the beneficiary's
  against-total, the beneficiary must not have voted for and must consent (`parl_coalition`); on refusal the voter votes again.
* "Vote with my enterprises" promise: the holder may rotate the guarantor's enterprises during this vote (also against, even for the PM's enterprises); the promise is returned to its guarantor when the vote ends
  (assumed one use per vote). Lady Newcome: her owner's enterprises have 0 votes; her `vote_with_enterprises` promise is removed from the game at the start of every vote. NOT implemented: "enterprises you transfer cannot be
  used to vote with that turn" (the trade/side module would have to record transfers).
* Cards are used whole (partial use of a card is not possible); luxuries (0 votes) cannot be rotated.
* Labour Newspaper counts 4 votes when the selected policy's target is manufacturing/shipping, Social Magazine when social/company_share, nothing in the special session. Rotten Boroughs 3, or 1 under Masses.
* Tax Collectors: usable only on a Tax policy with no window printed (or with Window Tax Repeal in force), asked before voting; owner proposes, the PM consents (or owner is PM). The Opposition Leader after a failed vote may add it himself (`window` flag of `parl_fail_policy`).
  A tax-collector window still applies under Window Tax Repeal ("single window tax exempt from this law").
* Tax: invested workshops are not enterprises (not taxed, no bonus, no power). A player who cannot pay for all targets pays for as many as he can and chooses which `unpaid` targets are returned
  (shown in `parl_tax_return`; side-action payments made while it is pending are taken into account). Luxuries and prestige enterprises lose their VP when returned (−2 / printed VP);
  shipyards keep their ship in play (`orphaned` flag; Family cannot rebuy while the ship is out). Prestige enterprises return to `prestigeDiscard`.
* Window tax: counted per window icon (luxury 1, Scottish Castle 2 — via the prestige json —, family member on a prize = prize's windows). Unpayable: the player returns the smallest set of items so the rest is payable
  (each returned item must be one he could not have kept); a returned prize member also loses the prize's VP. NOTE for london/final: `mech/scoring.enterpriseWindows` only counts luxuries (misses Scottish Castle's 2 windows).
* Power: if the target marker is already first, the PM chooses the two other markers to swap (positions 1..3). Otherwise it swaps with the marker one position higher automatically.
* Relief Demanded: enacts the whole policy consequence (incl. window tax) a second time. Its failure resolves Turmoil (close northernmost open order + cascade) in Bombay, Madras and Bengal, then +1 unrest in every Company region.
* War Against France!: ships to return = player ships at sea (W/S/E/China), Company ships (per zone) and Company ships in the China office (extra ships and firm ships excluded); army pieces = officers and regiments (not Commanders/alliances);
  exhausted pieces are removed first. The PM picks one piece per decision.
* Public Demands Impeachment!: the officeholder is picked before the vote; passing sends the piece to its owner's supply and vacates the office. Any office incl. the Chairman.
* Governor General: Governors are `inPlay=false` and their holders become pensioners; Company-controlled regions stay controlled. If the DoT is vacant the GG office is vacant (hired like the DoT by the Chairman).
* Military Oversight: PM may demote any Commander that has at least one officer to replace him; the demoted player's piece returns to the Army as a ready officer; new Commander chosen from the players with officers in that army
  (the demoted piece is not a candidate). Nepotism: if the PM picks his own family, every other player with an officer in that army must consent unless `nepotismWaived` says otherwise; refusal removes that choice; if no choice is left the post stays vacant.
* Board of Control: removed officeholder goes to the supply (`vacate(.., 'supply')`).
* Deregulation: Debt lowered by floor(Debt/2) (leaves ceil(Debt/2)); Standing marker on S (index 4); Industry Subsidy discarded. A failed vote only raises the share value (max ±3); the card is neither discarded nor shuffled anywhere.
* The special session is offered at the start of every turn that begins with `special_session` (including a scenario's first turn) while the Standing/Debt condition holds.
* Legislated Company Failure (Public Demands failing at Standing 1 etc.) only sets `companyFailed`; the flow module sends the game to Final Scoring after the phase finishes.
* The PM always takes a passed-law token for laws that pass (also dilemmas, Old Ideas revivals and the Deregulation vote).

## Known gaps / for other modules
* events: replace `rollStormZones` / `resolveForeignInvasion`.
* trade/cards: transferred enterprises cannot vote that turn (Lady Newcome text) is not tracked.
* Promise-card calling in general belongs to the cards module; Parliament only consumes `vote_with_enterprises` as described.

## Review
Independent audit of rules p34-37, p26, p9 and all law/prestige card texts. Fixed:
* **Power track topology**: the board's Power track is a tree (Social / Company Share / Shipping + Manufacturing both under Company Share). A bottom marker's "next higher" marker is the one in Company Share's position (index 1), not the other bottom marker (index 3 previously swapped with index 2, a no-op in value). Test added. (cards module: Prime Minister's Ear "adjacent" markers should also treat 1-2, 1-3 and the 2-3 link as adjacent; it uses a linear list.)
* **Lady Newcome "transferred enterprises cannot vote that turn"** now honoured via `cards_votes.enterpriseCannotVote` (cards module tracks the transfer). Test added.
* **Coalition**: a player who already voted for may be the beneficiary of a coalition vote (consenting = committing to the opposition, p35 "join the opposition").
* **War Against France! failed** now calls the events module's `foreignInvasionByStormAuto` (real storm die + Foreign Invasion) instead of the stand-in contracts (`rollStormZones` / `resolveForeignInvasion` in contracts.ts are now unused).
* **Military Oversight**: literal reading of the law: the Commander is demoted to an officer first and then the new Commander is chosen from the officers in that army, so the demoted player is a candidate (and counts in the nepotism consent pool); any army with a Commander may be targeted. Tests updated.
Open ambiguities kept as documented above: Tax Collectors only on Tax spaces without a window; OL marker reset per vote; no OL when nobody votes against a failed law.
