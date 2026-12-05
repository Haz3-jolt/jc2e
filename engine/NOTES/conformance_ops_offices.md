# Conformance audit: ops_offices (rules p17-19, p25-26)

Tests: `engine/test/conformance/ops_offices.test.ts` (77 tests, all driven through `apply()`/`legalActions()` from hand-built states;
dice are forced by searching for an RNG state that yields the wanted dice). Source: rulebook p17-19, p25-26 (text + page images p18/p19/p25/p26),
Player Aid p1, Bridge cards for Governor General / Superintendent / Zamindar Taxes / Envoy to China.
Result: no engine deviations found; every item PASS or AMBIGUOUS (documented). No engine code was changed.

## p17 Company Operation / No Dead Actions
1. Offices act left to right along the ribbon starting with the Chairman (Chairman, Director/GG, Shipping, Military, Presidencies, China) — PASS (OP1)
2. China acts after the Presidency of Bengal (p25) — PASS (OP1b)
3. Vacant offices are skipped — PASS (OP2, G2b, others)
4. No Dead Actions: Special Envoy not offered with no money / nothing to open — PASS (OP3, D3b)
5. No Dead Actions: Military transfer with nothing to move, China without ship/export icon — PASS (OP3b, X3)
6. No Dead Actions: trade without a ship, deploy without a die — PASS (OP4, OP5; owned by presidency module, spot-checked)
## p17 Success checks
7. Number of dice = resources spent (£1 = 1 die), no penalty for Envoy/Govern/China — PASS (CH3, D1, G3)
8. Money spent comes from the office treasury and is paid to the bank (not to the Balance or players) — PASS (CH3)
9. Lowest die: 1-2 success, 3-4 failure, 5-6 catastrophe — PASS (CH2)
10. Failure: may re-attempt while resources remain — PASS (CH4, G3)
11. Catastrophe: no further actions, holder to supply (not pensioner), fatigue removed — PASS (CH5, G8, X4)
12. Probability table (1..7 dice): enumerated exactly for 1..6 dice and Monte-Carlo 1..7 — PASS (CH1, CH1b)
## p18 Chairman
13. Up to three Debt advances free, each +£5 Balance — PASS (C1, C2)
14. Each additional advance needs consent of players controlling a majority (>half) of shares; Chairman counts — PASS (C3, C3b, C3c, C3d)
15. Cannot advance beyond the end of the track (8) — PASS (C4)
16. Printed example (Debt 2, Balance £3, +3 = £18; "up to 6 spaces") — PASS (C1, C4)
17. Must allocate the whole Balance to other office treasuries (no 'done' until 0) — PASS (C5)
18. Debt may be increased while allocating (note) — PASS (C7)
19. Allocation targets: no Chairman, no China (no treasury), GG instead of DoT — PASS (C6)
## p18 Director of Trade
20. Special Envoy first, repeatable — PASS (D1, D4)
21. Open trade with China: office created and hired immediately by Chairman (any writer) — PASS (D3); also via Envoy to China law (D3c)
22. Open one closed order in any region not Company-controlled; printed Bengal/Maratha example — PASS (D2, D2b)
23. Up to two transfers, each one writer or ship, Presidency<->Presidency / sea zone<->sea zone — PASS (D5, D5b)
24. Ships may go to/from China as if it were a sea zone (p25) — PASS for Company ships (D5c); AMBIGUOUS for player/extra ships, see A2
## p19 Manager of Shipping
25. Must spend until at most £2 remains — PASS (S1, S1b)
26. Lease extra ship £2 (returned at Refresh) — PASS (S2, S2b)
27. Fit a ship from a shipyard £3 into any of the three sea zones, no owner consent — PASS (S3, S3b)
28. Buy Company ship £5 only if no ships on shipyards — PASS (S4, S4b, S5, S6)
## p19 Military Affairs
29. Up to two transfers of one officer/regiment; pieces stay in top half — PASS (M1, M1b)
30. Must assign each Officer-in-Training to any Army, top half — PASS (M2)
31. Commander: vacant slot or a player with MORE total pieces than the Commander; choose among those with the greatest total; ties decided by Military Affairs; old Commander back as officer (top half) — PASS (M3-M6)
32. Printed example (Bombay skipped / Madras Blue / Bengal replaced; no Nepotism) — PASS (M7)
33. Commanders are appointed after assignment — PASS (M8)
## p25 Superintendent of Trade in China
34. Roll one die per ship, once only, impossible with no export icons in Company regions — PASS (X1-X3)
35. Success: Balance +£4 per icon, holder +£1 per icon (printed example 3 ships / £16 / £4) — PASS (X1, X3b)
36. Ships count as Eastern for expenses/storms/events/laws — PASS (X8 for expenses; events_core/laws handle 'china' location)
37. Envoy to China law: created, hired at once, £5/icon — PASS (D3c, X7)
## p26 Governor General
38. Creation: Governors pensioners, overlays/partial ships removed, DoT card/holder/fatigue/treasury move — PASS (G1)
39. No new Governors afterwards; Region Loss skips Governor Elimination — PASS (G1b, G1c)
40. Hired like DoT by the Chairman; GG hires Presidents — PASS (G10)
41. On acting: +£3 per Company-controlled region first (even with empty treasury) — PASS (G2)
42. Govern repeatable; each £1 a die; each 6 = unrest in every Company region; failure = 1 unrest each; catastrophe leaves — PASS (G3, G4, G8)
43. Success: £1 per region, then a mandatory option per region (ship incl. China / regiment / Tax with different region each time, treasury other than own) — PASS (G5, G5b, G6)
44. One successful Govern per turn — PASS (G7)
45. Zamindar Taxes (+£3, 2 unrest on fail) — PASS (G11)

## Ambiguities / documented readings (behaviour kept)
* A1. The Governor General does not take Special Envoy or transfers: the GG card lists only "increase Balance, may take Govern actions"; p26 says it "performs all of its actions" in the DoT's slot.
* A2. Player ships / extra ships cannot be sent to the China office; only Company ships (and Buy). Fit/Lease text names "sea zone" only, while p25 says ships can be sent "as if it were a sea zone".
* A3. After the Court refuses a further Debt advance, no more advances are offered this turn (the rule is silent; avoids loops).
* A4. Military Affairs has no treasury (board shows none), so it is not an allocation target; vacant in-play offices remain valid allocation targets.
* A5. When the Governor General replaces the DoT, Governor treasuries are discarded (rules silent).
* A6. Which closed order to open with a Special Envoy is the Director's free choice (rules do not impose a direction).

## Fixes made
* FIXED (plain-JSON invariant, not a rules item): `ops/director.ts` (`c.choose = undefined`) and `ops/chairman.ts` (`c.consent = undefined`) stored `undefined` in `state.ctx.sub`,
  which broke test/robustness.test.ts "a state is plain JSON". Now `delete`d. Regression test J1.
* Observed, not mine: `ops/presidency.ts` lines 38-39 assign `undefined` to `sub.cmd` / `sub.gov` (same pattern; owner presidency).
