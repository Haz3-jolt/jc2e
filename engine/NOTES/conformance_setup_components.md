# Conformance audit: setup & components (rules p1-9)

Tests: `test/conformance/setup_components.test.ts` (150 tests; ids `[S..] [T..] [N..] [C..] [K..] [P..] [G..] [D..]` below appear in the test names).
Sources re-read from scratch: rulebook p1-9 (text + page-5 icon legend rendered), ALL 54 setup cards (MiniEuro Fronts pdf pages 6-9 rendered and compared card by card
with the engine data), the three scenario cards (Bridge Fronts p9 text, Bridge "Backs" p9 Situation-in-India maps rendered at 330 dpi; note the backs sheet is mirrored:
blue=1758, pink=1710, green=1813), the punchboard Policy dial (sheet 8), the Military Affairs page (p19, for the treasury question).

Verdicts: PASS / FIXED / AMBIGUOUS / MISSING->implemented / N/A.

## A. Setup cards (p3, p5) - all 54 printed cards
| # | item | verdict |
|---|---|---|
| S1 | 54 cards = 3 scenarios x (12 base + 6 extra) (p3 "18 each") | PASS |
| S2 | every card's items (office, share, cash, shipyard+zone/unfitted, workshop, luxury, writer, officer, officer-in-training, commander, trophy, prize, firm, Company ship, PM, blackmail) equal an independent transcription of the printed card (54 sub-tests) | PASS (data was already right; all 54 images re-read, incl. the officer vs officer-in-training icon, which is the pistol with a crate) |
| S3 | base cards always used; +3 random extras at 5 players, all 6 at 6; shuffled; dealt evenly; each player gets everything on their cards (captures the real deck via a shuffle spy and checks every player's cash/VP/trophies/shares/offices/writers/officers/OiT/commander/ships+zones/workshops/blackmail/PM/prize/firm/China ship) for 3 scenarios x 3-6 players | PASS |
| S4 | which 3 extras (5 players) varies with the seed | PASS |
| S5 | 3-6 players (Crown seat belongs to the Crown Handbook, not implemented) | PASS (documented limit) |
| S6 | deterministic per seed, different per seed | PASS |
| S7 | each starting luxury +2 VP | PASS |
| S8 | shipyard anchor: matching ship placed in the named sea zone; "(unfitted)" stays on the shipyard; not fatigued | PASS |
| S9 | Chairman card = office + share icon | AMBIGUOUS, see below |
| S10 | "Random blackmail card" is dealt facedown from the blackmail pile (never duplicated, never also in the display; all 10 accounted for) | PASS |
| S11 | 1813 private firm: 1 share, £8 in the firm's London treasury ("or £3 if dealt to the Crown" belongs to the Crown solo mode) | PASS |
| S12 | S. of Trade in China card: office + 1 Company ship on the China overlay | PASS |
| S13 | "Prize worth 2": piece in the VP-2 box (box 2), VP marker +2 | AMBIGUOUS (the p5 icon legend does not explain the prize icon; read as "family member already retired to the 2-VP prize") |
| S14 | officers to the Army box, OiT to the OiT box, commanders to the Army slot (no office card) | PASS |

**S9 reading kept.** The Chairman's piece lives in the Chairman slot and "still counts as a Company share" (p15), so the Chairman card's share icon is the slot piece itself
(1 piece for office + share). Literal alternative (slot piece + one more Court piece = 6 shares in 1710) would contradict the p15 example "5 shares in the Court" less clearly, but every
other module (hiring, Chairman election, dividends, total share counts, the invariants) is built on the one-piece reading; kept.

## B. Setup steps (p4-5)
| # | item | verdict |
|---|---|---|
| T2 | step 2: 20 event tiles shuffled | PASS |
| T3 | step 3: 7 alliances in the Army boxes where listed, unpurchased; strengths/costs | PASS |
| T4 | step 4: Balance 5 in all scenarios | PASS |
| T5 | step 5: power tokens Social 2 / Company share 1 / Shipping 0 / Manufacturing 0 | PASS |
| T6 | step 6: per player 18 pieces, 5 promise cards (the 5 printed kinds, held by their guarantor), VP marker 0 | PASS |
| T7 | step 7: 20 tower levels, 8 domes (region without dome iff Company-controlled), 3 flag sets | PASS |
| T9 | step 9: loot tokens in their regions, £ side up (token on the Presidency for controlled regions); printed £ values | PASS |
| T10 | step 10: start turn, final turn, PM dial arm on the matching date (dial marks 1758/1813/1710 checked on the punchboard image) | PASS |
| T10b | Long 1710 starts identically to 1710, up to 8 turns, Deregulation available | PASS |
| T11 | step 11: unissued office cards are vacant (not in play: China, GG, uncontrolled Governors) | PASS |
| T12 | step 12: Season Display = 3 cards from the shuffled prestige+blackmail pile; no card lost/duplicated (20+10) | PASS |
| T13 | step 13: remaining laws shuffled (26 less passed laws / Deregulation card / GG law set aside in 1813) | PASS |
| D1/D2 | Draft Variant (p5): each player picks one card and passes the rest to the left until none remain | MISSING -> implemented (see changes) |

## C. Scenario cards (Bridge fronts/backs p9)
| # | item | verdict |
|---|---|---|
| N1 x3 | "Situation in India" maps for 1710/1758/1813: tower levels, flags (capital star / dominated, same colour), closed orders, control tokens/Governor overlay, unrest 0 (read from 330 dpi renders and transcribed independently) | PASS |
| N2 | closed orders by printed £ value (which of the two Delhi £5s etc.) | PASS |
| N3 | Elephant: 1710 Maratha->Delhi (tail Maratha), 1758 Delhi->Bengal, 1813 Mysore->Madras | PASS |
| N4 | Elephant meaning p7 (border = Invasion by the tail region; faces dominator / centre = Rebellion) incl. placeElephant in controlled / dominated / sovereign regions | PASS |
| N5 | 1710 text: Standing above £10, Debt 0, £3 in every Company treasury, Royal Protection, 1 regiment per Army, no Company ships | PASS (treasuries: the offices with a treasury box are DoT, Manager, 3 Presidents (+GG); Military Affairs holds no funds per p19, Chairman/Governors/China none) |
| N6 | 1758 text: Standing above £12, Debt 3, £4 treasuries, Calico Acts, regiments, 1 Company ship in East Indian, Bengal control token (Governor of Bengal office in play) | PASS |
| N7 | 1813 text: £10/0/£3, Military Oversight + Deregulation + Calico passed, GG law to the box, GG overlay over DoT, 2 regiments/Army, 1 Company ship per zone, share token +2/-2, China office, 3 control tokens | PASS |
| N8 | Governors only for Company-controlled regions (none 1710, Bengal 1758, none with a GG) | PASS |
| N9 | Standing track index <-> £ expectation (F, 4..16) | PASS |
| N10, N11 | failure-card count/ids, scenario table | PASS |

## D. Components and limits (p2-4, p6)
| # | item | verdict |
|---|---|---|
| C1 | counts: 22 shipyards/ships, 20 workshops, 16 luxuries, 20 prestige, 10 blackmail, 26 laws, 17 offices, 6 failure cards, 20 tiles, 17 orders, 7 alliances, 8 regions | PASS |
| C2 | supplies after setup = totals minus dealt | PASS |
| C3 | bank / Balance / VP / votes unlimited, VP may go negative | PASS (invariants tolerate any value) |
| C4 | 14 Extra/Company ship tokens are one shared supply | PASS |
| C5 | 20 regiments in the pool | PASS |
| C6 | proxies when regiments run out (p6) | FIXED: `addRegiment` returned false and `regimentSupply` blocked Governor/Director/Army Spending regiment actions at 20; now a proxy regiment is always available (`mech/world.ts`), the "regiments exceed the pool" invariant (and its mutation test row) was removed |
| C7 | tower levels stop at 20 ("complete as much of the action as possible") | PASS |
| C8 | the 30 orange cubes are ONE pool (fatigue + unrest, p2) | FIXED: unrest ignored fatigue cubes; `cubesInUse` added (`mech/world.ts`), `addUnrest` uses it |
| C9 | attrition fatigue takes a cube from the pool (none left: no fatigue) | FIXED (`phases/london.ts`) |
| C10 | 3 flag sets: a 4th empire cannot form | PASS |
| C11/C12 | Chairman/Opposition markers, ship/shipyard pairing | PASS |
| C13 | Presidencies: Army, writers, ships in own zone, home port/region/zone, Governors subordinate | PASS |
| C14 | enterprise anatomy (votes: shipyard 1, workshop 2, luxury 0; luxury window 1) | PASS |
| C15 | 17 office cards (8 Governors, 3 Presidents, ...) | PASS |
| C16 | empty shipyard/workshop/luxury supply: family purchase not offered | PASS |
| - | trophy / passed-law tokens and dice proxies | N/A (plain counters / RNG: unbounded by construction) |
| - | physical pieces (pawns, dividers, coins, trays, 2 firm cubes + 4 strategy cards per family, Crown AI cards) | N/A |
| - | hidden information: everything public except facedown blackmail | N/A (state is complete; UIs must hide `blackmail[].id` with `faceUp:false` and respect `ext.cards.peek`) |

## E. Concepts (p6-7)
| # | item | verdict |
|---|---|---|
| K1 | cash has a location (family vs office treasury vs Company Balance); family transfers never touch office cash | PASS (structural) |
| K2 | 17 orders, 3 home ports (bengal_2, bombay_3, madras_1), the READING INDIA example (£7 order, small number 3 for Deregulation) | PASS |
| K3 | closed orders cannot be filled | PASS |
| K4 | sovereign (large flag / dome without flag) vs dominated (small flag); controlled = neither | PASS |
| K5 | READING INDIA example reproduced exactly: Hyderabad+Mysore empire strength 3 (2+1), Bombay sovereign 0, Madras controlled with 2 unrest raises attack strength (+1 per cube, +2 with Sepoy) | PASS |
| K6 | conquest forms / expands an empire, same flag colour | PASS |
| K7 | Empire Decline: capital alone returns its flag | PASS |
| K8 | the Elephant is always in play | PASS |

## F. Negotiation, promises, golden rule (p8)
| # | item | verdict |
|---|---|---|
| P1 | transferable: enterprises, facedown blackmail, family cash, shares, promise cards | PASS |
| P2 | not transferable: officeholders, writers, officers, prize pieces, spouses, passed laws, played blackmail, PM dial, trophies, Chairman (no such action exists; unknown types and spouse/law ids rejected) | PASS |
| P3 | cash: any amount up to what you have, positive, not to yourself | PASS |
| P4 | enterprises, luxury VP moves with the card | PASS |
| P5 | facedown blackmail tradeable (and peekable on consent), faceup refused | PASS |
| P6 | share: receiver places a piece from their supply, giver's returns; the Chairman slot piece cannot be traded | PASS |
| P7 | promise cards to any player, third party, back to the guarantor | PASS |
| P8 | promise call-in forces the guarantor "if they can" (Take £2 or less) | PASS |
| P9 | simultaneous calls: guarantor chooses | PASS (submission tested here; the full matrix is `conformance/blackmail_promises.test.ts`) |
| P10 | golden rule, Bonuses example (workshop paid before the sale does not pay the buyer again) | PASS (Bonuses is one automatic step, so no sale can interleave) |
| P11 | golden rule, voting: an enterprise that already voted cannot vote again for its new owner | PASS (`v.used`) |
| P12 | immediate transfers are binding (no escrow) | PASS |
| - | Parliament tax collected from the CURRENT owner in turn order (an item taxed for A and then sold to B is taxed again) | AMBIGUOUS: the golden rule speaks of an asset "activating" (income/votes); a tax is not an activation, so current behaviour kept (owned by the parliament slice) |

## G. Game End / Final Scoring (p9)
| # | item | verdict |
|---|---|---|
| G1 | game ends after the scenario's final turn (Upkeep of final turn -> Final Scoring) | PASS |
| G2 | Standing reaching F fails the Company at once (Events/Parliament finish first, rules p38/p35) | PASS |
| G3 | after the game is over: no negotiation, promise calls or blackmail (except card text that allows it) | PASS (already enforced in `phases/side.ts` by a concurrent auditor; tests here) |
| G4/G5 | Power Award table by final turn; tie for most = lower award to the tied only; tie for second = nothing | PASS |
| G6 | power sources: track value, +1 law token, +2 PM, +1 trophy, blackmail faceup or down, Becky Sharp | PASS |
| G7 | survived: power award, Court shares +value, final retirement | PASS |
| G8 | failed: shares -value, workshops +1, failure card | PASS |
| G9 | final ties: most window icons, then clockwise from the PM | PASS |

## Engine changes made
* `src/mech/world.ts`: regiment proxies (C6); shared 30-cube pool `cubesInUse` used by `addUnrest` (C8).
* `src/phases/london.ts`: fatigue only while a cube is left (C9).
* `src/invariants.ts` + `test/invariants.test.ts`: dropped the 20-regiment cap (proxies allowed).
* Draft Variant (D1): `src/phases/setup_draft.ts` (new, phase `setup`/step `draft`, pending kind `setup_draft`, action `{type:'setup_pick', card}`), `src/setup.ts` (`dealSetupHands`,
  `giveSetupCards`, `completeSetupFromDraft`; with `config.draftSetup` the dealt cards are kept as hands in `ext.draft` and handed out after the draft; the pick record stays in
  `ext.draftResult`), `src/engine.ts` newGame enters the draft, `src/phases/index.ts` registers the module, `src/bot.ts` has a `setup_draft` policy,
  `test/robustness.test.ts` lists `setup_draft` as a scripted kind (random play never enables the draft). Without `draftSetup` nothing changes (same RNG sequence, deterministic games identical).

## Notes / open questions
* The Chairman setup piece (S9) and the setup prize (S13) are the two reading calls; both documented above.
* Setup-card data was already correct (no card deviated), as were all three situation maps.
