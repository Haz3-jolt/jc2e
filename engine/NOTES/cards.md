# Cards module notes (negotiation, promise cards, blackmail, spouses, prestige enterprises)

Files: `phases/side.ts` (registry), `negotiation.ts` (transfers + peek), `cards_promises.ts`, `cards_blackmail.ts`, `cards_prestige.ts`, `cards_votes.ts`,
`cards_state.ts` (state `s.ext.cards`, interrupt/stash), `cards_module.ts` (registers the `cards_*` pending handlers as a pseudo phase module), `hooks.ts`.
Tests: `test/cards.test.ts`; fuzz with side actions: `npx tsx scripts/fuzz_cards.ts [games] [seed] [sideProb]`.

## Side actions (all performed by the giver/holder; `player` field is the actor)
`xfer_cash {from,to,amount}`, `xfer_enterprise {from,to,id}`, `xfer_blackmail {from,to,id}` (face-down only), `xfer_share {from,to,immature?}`,
`xfer_promise {from,to,id}`, `peek_blackmail {player,to,id}`, `call_promise {player,id,...}`, `play_blackmail {player,id,...args}`,
`grant_stock_broker {player,to}` / `revoke_stock_broker {player}`.
`legalSideActions` lists one concrete example per (item x recipient) (cash: 1 and all).

## Pending kinds
`cards_force_trade` (spouse restriction: `force_discard {item,id|immature}` or trade via side actions; resolves by itself when nothing forbidden remains),
`cards_scandal_take` (`play_scandal {office}` / `keep_card` when a scandal is taken from the display), `cards_cancel_offer` (Man on the Inside:
`cancel_blackmail {cancel}`), `cards_reroll_offer` (`play_reroll` / `pass_reroll`), `cards_fraud_offer` (`play_fraud` / `pass_fraud`).
Becky Sharp adds `take_deck_top` to `london_prestige` (edit in london.ts).

## Interrupt / stash mechanism
A side action may need a decision while another decision is pending (Man on the Inside window, scandal-on-take through a promise-taken card, forced trades).
`cards_state.interrupt()` stashes the displaced pending in `ext.cards.stash`; every cards_* handler ends with `resumeStash()` which restores it. Invariant: stash
non-empty implies a pending exists. A played card is removed from its owner's hand while the cancel window is open and then lands face up with the player (or
the canceller). The window is only opened if another player holds a face-down Man on the Inside (Man itself is never cancelled; Letters of Introduction cannot be
cancelled in Final Scoring).

## Edits outside my files (minimal)
* `phases/flow.ts`: after `bonuses` -> `revenue`, calls `cardsRevenueWindow(g)` (Company Fraud "start of Revenue" window; no-op unless somebody holds Fraud).
* `phases/family.ts`: calls `onWorkshopBought` (Foundry) after a workshop purchase.
* `phases/london.ts`: Letters of Introduction discounts (`hooks.extraDiscounts`), Becky Sharp deck-top option, Esther cannot take blackmail (`hooks.cannotTakeCard`).
* `phases/index.ts`: registers `cardsModule` (pending handlers). `phases/contracts.ts`: `nepotismWaived` delegates; new contracts below. `invariants.ts`: card conservation.

## Contracts the OTHER modules must call (nothing calls them yet except family.ts)
* `onRegimentAdded(g, n)` (Foundry) – every place a regiment is added (mech/world.addRegiment callers: ops/administer.ts, phases/laws.ts).
* `onCompanyShipBought(g, n)` (Shipbuilders) – Manager of Shipping buying an extra ship / Company ship (ops/shipping.ts lines using placeExtraShip/placeCompanyShip).
* `offerReroll(g, 'trade'|'deploy', actor, dice)` then, when it returned true and the unit is re-entered, `takeRerollOutcome(...)` -> `{forced, dice}`;
  ops/trade.ts (President/firm Trade rolls) and the Deploy roll in ops/deploy.ts. If `forced`, reroll with `dice` dice (0 = failure).
* `noteOfficeBonus(g, player, office, amount)` when an officeholder personally earns cash for acting (President per-order bonus, Governor bonus...);
  `dropOfficeBonus` when a catastrophically failed office is removed. Without these the "Take my officeholder's bonus" promise has nothing to take.
* Parliament: `parliament_vote.cardVotes()` should treat `cards_votes.enterpriseCannotVote(g, id)` as 0 votes (Lady Newcome: enterprises she transferred away cannot
  vote that turn). Parliament already implements Tax Collectors, rotten boroughs etc. itself; `cards_votes.ts` helpers (`prestigeVoteBonus`,
  `baseEnterpriseVotes`, `totalEnterpriseVotes`) are alternates and are NOT required.
* "Cannot activate twice" (rules p8): a transferred enterprise must not pay again in the same phase. Bonuses/Revenue are automatic and nobody can transfer
  mid-phase while they run, so no tracking is needed in practice (transfers only happen when a decision is pending).
* Hiring: Hiring Preference works through the existing `hiring_pick` pending (the card forces that pick by calling the hiring handler); nepotism waivers use
  `nepotismWaived`. Nothing needed from the hiring module.

## Assumptions / ambiguities
* A called promise card returns to its guarantor (it is reusable); the card is only "spent" by the call. Multiple callers are served in call order (the guarantor
  is not asked which to honour).
* "Take £2 or less": caller chooses 1 or 2 (default 2) and takes min(choice, guarantor cash). The Family-phase "undo your action" clause is not modelled
  (actions are applied atomically when chosen). "Take my card from the London Season Display": usable only while it is the guarantor's `london_prestige` decision;
  the holder takes the chosen display card (with all its effects); if the display becomes empty the guarantor is skipped.
* "Vote with my enterprises": handled by the Parliament module through holding the card; `call_promise` refuses it. "My consent for nepotism": callable while a
  `hiring_pick`/`hiring_consent` is pending and the holder is the hirer; if the guarantor is being asked right now their consent is given automatically.
* "Take my officeholder's bonus": amount = personal bonuses recorded this turn for the guarantor (optionally one `office`), limited by the guarantor's cash,
  paid from the guarantor; only during the Operation phase.
* Man on the Inside: any other player with a face-down copy is asked in turn order from the player; one cancel stops the card; the cancelled card goes face up to the canceller.
* Company Fraud: "take that much from the bank" = the amount actually removed from the Balance (min zero). One die per office held (Chairman included).
* PM's Ear window: special session, London Season, or the first Family decision (so it is usable in a scenario's first turn); adjacent = positions i,i+1 on the 4 spaces.
* Scandals: playable after Revenue (events/parliament/upkeep) or at once when taken from the display (the holder is offered). Vacating uses `vacate(...,'supply')`
  (no retirement); the Chairman's piece returns to the supply. Offices may be those of the player themselves (not prevented).
* Envoy: legal Elephant position = centre when the region is Company-controlled, facing the sovereign when dominated, otherwise facing a neighbour that is not
  dominated by that region. Payment = highest value among orders of the tail region that are not closed (filled orders count as open).
* Letters of Introduction: virtual discounts `letters:<player>:<spouse>` equal to every other player's spouse discounts, tracked in `discountUsed`; London (this turn) or Final Scoring.
* Hiring Preference: only while `hiring_pick` is pending (not during a pending consent); a hirer holding it picks themselves without consent.
* Invested workshops can be traded (the rules say any enterprise card); discarding a workshop un-invests it. Shipyards returned by Violet keep their ship in play and are marked `orphaned`.
* Sedley: Stock Exchange pieces of the new holder are returned automatically; Court shares must be traded or removed (a choice of mature/new share). Esther: face-up blackmail is discarded
  automatically; a blackmail card drawn with Becky's deck-top power is discarded. Thorpe/Violet restrictions also block receiving the item by transfer.
* Shares: transferring a mature share is the default; the recipient needs a free piece (`availablePieces`) and the giver's piece returns to the supply. A new (immature) share stays immature.
* Stock Broker: permission lasts the current turn; `seekSharePrice` returns min(base, 1) for owner/permitted players.
* Scottish Castle window icons (2) are in `mech/scoring.enterpriseWindows` (someone already added it); it is worth 3 POWER (round badge), not VP (see conformance_prestige.md).
* The first-turn PM's Ear window (before any London) only exists when a decision is pending; there is no earlier stop in the engine loop.

## Known interplay issues (other modules' pending decisions go stale after transfers)
The fuzz (`fuzz_cards.ts`) finds: `hiring_vote`/`hiring_fallback` options built from a stored voter list that no longer hold a share after `xfer_share`; `parl_coalition` /
`parl_vote` consent applying a stored cash/card list after `xfer_cash`/`xfer_enterprise`. Those pending handlers should re-validate against current state in `options()`.

## Review
Independent audit against rules p8, p12-13, all 30 prestige/blackmail card texts and the promise-card TIMING AND CLARIFICATIONS. Fixed (each with a test in `test/cards.test.ts`, "review fixes"):
* `call_promise` was legal during Final Scoring (p8 forbids it): now refused in phases `final`/`over`.
* "Take my card from the London Season Display" ignored the holder's Esther Summerson restriction: now refuses blackmail for her.
* Hiring Preference could only be played while `hiring_pick` was pending; it is now also playable while a nepotism `hiring_consent` is pending (the candidate-owner is exactly who is asked), overriding the hirer's proposal. Not usable in the Chairman election.
* Display blackmail peek (p12 and the promise clarification): `canSeeBlackmail` now lets the player choosing at `london_prestige`, and holders of their "take my card" promise, see display blackmail.
* Cross-module one-liner: `laws.ts` Army Spending law now calls `onRegimentAdded` for each regiment placed (Foundry).
Checked and left as is (documented assumptions): Company Fraud "take that much" = amount actually removed from the Balance; multiple promise callers are served in call order (guarantor is not asked); the "undo your action" clause of Take-£2 is not modelled; power-track adjacency for PM's Ear is a chain 0-1-2-3; Letters of Introduction is playable only in the London retire step (not the Deregulation special retirement step).
