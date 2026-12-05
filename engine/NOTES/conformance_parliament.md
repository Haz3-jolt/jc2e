# Conformance audit: Parliament (rules p34-36)
Tests: `test/conformance/parliament.test.ts` (42 tests, ids in brackets). Dial verified against punch sheet 8 render; all 24 law bottom icons/labels/supports verified against Bridge card renders (pp4-7).

## p34 selecting a law and policy
1. Draw/reveal one at a time, up to three, PM selects one, remainder discarded [1.1] PASS
2. PM may select without drawing more; only revealed laws selectable [1.2] PASS
3. Dilemma (1st/2nd/3rd) stops drawing, must be selected [1.3] PASS
4. Starting support = printed bottom-right number [1.4, 2.2] PASS (Old Ideas has no bar: uses the revived law's) [7.2] PASS
5. Dial 14 spaces, colours/targets/window icons/scenario marks [2.1] PASS
6. Icon vs label matching (icon -> target any consequence, label -> consequence any target), first match cw/ccw [2.4] PASS
7. Must move, stops at first match [2.5] PASS; only PM chooses [2.6] PASS
8. Worked example (social icon: cw Power, ccw Tax+window; pays per social enterprise and window) [2.3] PASS
9. Tax per target, unpaid returned incl. Chairman [3.1, 3.2] PASS; shipyard: ship stays, yard orphaned [3.3] PASS
10. Window Tax per icon on enterprises and prize members, unpayable returned [3.4] PASS
11. Bonus [3.5] PASS; Power swap / already highest swap any two others [3.6] PASS
12. Reading text aloud: N/A (UI)
## p35 voting
13. PM first, clockwise, £1 = 1 vote [4.1] PASS; extra round at PM's choice, empty round resolves [4.2] PASS
14. Cards worth vote icons, rotated, rotated back after resolve [4.3] PASS
15. Votes marker unlimited; cash on track: N/A physical, unbounded [4.4] PASS
16. Against = opposition; no later "for"; for-voter may switch [4.5] PASS
17. Opposition Leader = most against, tie -> previous holder [4.6, 4.7] PASS
18. Coalition votes with consent counted for beneficiary [4.8] PASS
19. PM's honor, promise exception [4.9, 4.10] PASS
20. Conditional prestige votes by policy target [4.11] PASS; Masses Demand Franchise effects [7.1] PASS
## p36 resolving
21. <= -1 fails, 0 passes [5.1] PASS
22. Fail: discard, If-Failed effects, OL becomes PM, moves policy to adjacent space, resolves [5.2, 5.4] PASS
23. Pass: law placed, PM gets token, policy then law effect [5.3, 5.5] PASS
24. Cards returned [4.3] PASS; Legislated Company Failure [5.6] PASS
25. Special session: scenarios, lined/star, forced, support +2/+6, pass/fail effects, PM may vote against, no policy [6.1-6.7] PASS (Standing/Debt lined/star positions verified on the board render)
## Ambiguities (kept as is)
* AMBIGUOUS: OL marker is a physical token; the engine resets it at the start of every vote and, if nobody votes against a failing law, the PM stays. A literal reading (token persists after a passed law, "previous holder" keeps ties across votes) is not implemented.
* AMBIGUOUS: dial space exactly equal to the current space is never "first match" (the arm must move).
* N/A: Crown (solo/2p AI) voting against as PM: Crown not in this module.
No engine changes were needed.
