# Conformance audit: presidency_military (rules pp22-24)

Tests: `test/conformance/presidency_military.test.ts` (71 tests, all through `apply()`). Sources: rules p22-24, Player Aid (Commander/Governor boxes), Bridge cards (Governor cards p8-9, alliance values on the board table setup, rules p5 checks, p7 empires).
Result: no engine deviation found in this slice; no engine code was changed. Ambiguities are listed at the end.

## Commander: local alliances (p22)
1. Before Deploying the Commander may request alliances located in the Army box. — PASS (C1)
2. Cost (printed on the piece) is paid from the President's treasury, not by the Commander. — PASS (C1, C5)
3. Not requestable when cost > treasury; vacant President funds nothing. — PASS (C2; presidency.test "vacant President")
4. "Request ... from your President" = the President consents; refusal means no payment and no purchase. — PASS (C3); Commander == President needs no consent — PASS (C4)
5. Any number of alliances may be bought. — PASS (C5)
6. Purchased piece becomes ready (top of the Army box). — PASS (C1)
7. Alliance dice = strength printed on the piece (Deploy). — PASS (C6)
8. Each piece usable once the turn it is purchased; strength cannot be split between purposes: using it in Deploy exhausts it (so it cannot defend). — PASS (C6); unpurchased/exhausted alliances cannot be used (C7)
9. Alliance values (strength/cost per piece). — PASS (C50)

## Commander: Deploy (p22)
10. May Deploy as many times as wished and can afford. — PASS (C20)
11. Targets: President's home region; region associated with the Presidency; region bordering an associated region. — PASS (C8, C12)
12. Not another President's home region; not a Company-controlled region of another Presidency. — PASS (C10, C11)
13. Company-controlled target needs >=1 closed order or unrest (no dead actions). — PASS (C9, C13)
14. p22 worked example target list (Madras controlled, Hyderabad, Mysore; Hyderabad loot £15 str 2, Mysore £9 str 3). — PASS (C8, C15, C28, C51)
15. Each officer/regiment exhausted = 1 die; alliance = its strength. — PASS (C14, C6)
16. Subtract region strength (tower levels); for an empire the strength of every associated region (capital + dominated). — PASS (C14, C15)
17. Company-controlled regions have strength 0 (also as members of an empire). — PASS (C16, C17)
18. Exhausting = pieces move to exhausted half; cannot be reused in the same turn. — PASS (C18)
19. Failed check may be retried unless catastrophic and resources remain. — PASS (C19)
20. Check for losses: one die per exhausted OFFICER only (never regiments/alliances), each 6 returns an officer to the owner's supply; applies also after failure/catastrophe, and before loot. — PASS (C22-C25, C49)
21. p22 worked example (3 officers + 2 regiments = 5 dice − 2, success, no sixes). — PASS (C27)

## Commander: success (p23)
22. Divide Loot: £4 per tower level + loot modifier if faceup (spent/face-down adds nothing). — PASS (C28)
23. Loot minimum: officers (used and surviving) + 1, topped up from the bank. — PASS (C29, C30)
24. Distribution: Commander £1 share + £1 per own officer, then clockwise players £1 per officer; then £1 to the bank per regiment/alliance; repeat; stop when cash runs out (partial payments). — PASS (C31, C32, C33)
25. p23 worked example (£15: Pink 6, Yellow 3, Blue 2, bank 4; 3rd round Pink 2 / Yellow 1). — PASS (C26 function, C27 through the engine)
26. Take Trophies: one per tower level, to the Commander; tower and dome removed. — PASS (C34, C35)
27. Capital conquered: all matching flags removed; dominated conquered: only its flag (+ Empire Decline p7 when only the capital remains); rest of a larger empire intact. — PASS (C36, C37, C38)
28. Impose Order: open all orders of the region, remove all unrest (other regions untouched); also for an already Company-controlled target. — PASS (C39, C40)
29. Form Governorship (not already controlled): region Company-controlled, associated with the Deploying Presidency, loot token placed as control token (`loot:'controlled'`), Governor card moved to Vacant Offices (`inPlay`, holder null). — PASS (C41, C42)
30. Elephant Redirect: Elephant in the invaded region facing another region → centre of the region. Elephant elsewhere untouched. — PASS (C43, C44)
31. Catastrophic failure: return half (round up) of the Commander's trophies, return the Commander to the supply, no further Deploy; other players' trophies untouched. — PASS (C46, C47, C48)
32. Plain failure: nothing changes, no payments, pieces remain exhausted. — PASS (C45)

## Governors (p24)
33. Initial dice pool = number on the Governor card (Bombay 3, Madras 4, Bengal 4, Punjab 3, Delhi 4, Maratha 3, Hyderabad 3, Mysore 3). — PASS (G1)
34. Check uses all dice remaining in the pool; no penalty. — PASS (G2); 1-2 success / 3-4 failure / 5-6 catastrophe — PASS (G4)
35. Success: £1 to the Governor then one of ship/regiment/tax; £2 if the previous roll was not a success (first roll: £1). — PASS (G3, G5, G6)
36. Failure ("did not succeed"): +1 unrest in the region; pool −1 regardless of result. — PASS (G7, G8)
37. Build Company Ship: first success places a (partly built) ship in the region, second moves it to the sea zone of the Governor's President (W/S/E). — PASS (G9, G10); not offered when the 14-token pool is exhausted unless one is already being built — PASS (G18)
38. Commission Regiment: regiment into the Army of the President (proxies when the supply runs out, p6). — PASS (G11, G18)
39. Tax: £2 to the Company Balance or the President's treasury, not split; each Tax after the first this turn adds 1 unrest (counted across balance/treasury; ship/regiment results do not count). — PASS (G12, G13, G14)
40. Stop conditions: catastrophe, out of dice, or voluntary stop. Catastrophe (p17): unrest (did not succeed), Governor returned to supply, office vacant, region stays Company-controlled. — PASS (G15, G16)
41. p24 worked example (4 dice: tax, tax + unrest, failure + unrest, success after failure = £2, ship placed in region, total bonus £4). — PASS (G17)
42. Vacant Governor office does not Administer. — PASS (G19)
43. Physical components (placing overlays/tokens, moving pieces to the top of the Army box, proxies). — N/A (UI/physical)

## Ambiguities (current behaviour kept)
* Deploy with net dice <= 0: rules p5 "No Dead Actions" mentions "deploying without a dice to trigger potential officer losses" but also says no chance of success is dead; the engine requires net dice >= 1.
* Which officer is returned on a 6: the engine removes the exhausted officer of that player that rolled (the participating one), the text says "one of their officers".
* Elephant Redirect on a Deploy to an already Company-controlled region: the engine performs it only when the region was actually invaded (rule text: "invaded region"); an Elephant fully within a controlled region faces nowhere anyway.
* Home region is treated as a region "associated with the Presidency" for target selection even when not Company-controlled (Player Aid lists "Home region" as a target).
* Treasure Reform (law) sends the base loot to the Balance (outside this slice; checked by the presidency module notes).
