# Hiring module notes

Files: src/phases/hiring.ts, contracts.ts (beginHire/hireActive delegate; new `nepotismWaived` default false, owner: cards), test/hiring.test.ts.

State: `s.ext.hiring = { cur, skipped }`. One machine drives both the Hiring phase and immediate hires (China). Pending kinds: hiring_pick, hiring_consent, hiring_vote, hiring_fallback.

## Assumptions
- Chairman election is modelled as one round of support declarations, clockwise from the former Chairman (all of a player's shares go to one candidate, or `candidate:null` = support nobody). The election ends the moment a candidate reaches a strict majority (the Chairman slot is empty during an election, so total = Court size). If nobody does, the former Chairman picks any share-holder (hiring_fallback; no nepotism). Free-form campaigning/split shares are left to negotiation (side actions) and are not modelled.
- Director of Trade / Governor General pool: officeholders except Chairman and Governors. Rule says "if all offices are vacant any writer"; implemented as: if there is no eligible officeholder at all, any writer is allowed.
- Governor pool: writers and officers (not Commanders, not officers-in-training) of the Presidency owning the region (home Presidency, else `regions[r].presidency`); if unknown the hirer is missing => skipped. Writers sitting on orders are not candidates.
- Officers in Army boxes are candidates; an exhausted and a ready officer of one owner are distinct options.
- Nepotism: consenters = every other player owning any candidate in the full pool. Each is asked in id order; a refusal bars ALL of the hirer's own members for that office (so options never run out); earlier consents are remembered. `nepotismWaived(g, hirer, owner, consenter)` (contracts.ts) skips asking; cards should implement the "Consent to Nepotism" promise there (and consume it).
- A pending with a single legal answer is resolved automatically (single candidate, no consent needed).
- Offices vacated by promotions are hired later in the same phase, in ascending card order; offices that are skipped (no hirer/candidates) stay vacant for the turn.
- Fatigue on the promoted office moves to the new office (added to any there); the vacated office has 0.
- Empty Court: former Chairman becomes Chairman via ensurePiece (auto-picks the first prize to take from); if no piece is available there is no Chairman.
- Immediate hire (`beginHire`): same pools; skipped offices are not remembered.

## Not in scope / open
- Commander appointments belong to the military operation unit.
- Players choosing which prize to take a piece from is `ensurePiece`'s TODO (mech).

## Review
Audited against rules p14-16 (+p7-8, p17, p18, p25, p26) and the printed examples (Chairman election p15, DoT promotion with Consent to Nepotism p16). Numbers/orders/pools/fatigue carry-over/promotion re-hire order/skip rules/nepotism scope all match; the interpretations above stand.
Fixed:
- Chairman election moved an arbitrary court share into the Chairman slot; `s.immatureShares` (this turn's new shares) was left untouched, making `matureTradableShares` wrong/negative. Now an immature share is moved first and removed from the list.
- A lone share-holder was still asked to vote (single-answer decision). Now elected automatically (log: "only Company share-holder").
Open for other modules:
- cards: "Hiring Preference" card (play during hiring if you are a candidate: hirer must choose you, ignoring Nepotism) has no hook yet; would need a forced-candidate option in hiring_pick.
- cards: implement `nepotismWaived` for the "Consent to Nepotism" promise (and consume it).
- Writers sitting on orders are never candidates (only matters for a mid-operation China hire).
Verification: vitest 107 pass (hiring 21), tsc clean for hiring files (only an unrelated ops_core.test.ts error), fuzz 80 games all completed, no hiring failures. No interactive browser session was run.
