# Conformance: presidency_trade (rules p20-21, p40-41 firm trade)
Tests: `test/conformance/presidency_trade.test.ts` (35 tests, all green). No engine deviation was found; no engine edits were needed.

| # | Rule item | Status | Test |
|---|---|---|---|
| 1 | President decides the order of Commander / Governor(s) / Trade | PASS | 1 |
| 2 | Commander/Governors need not act but must be offered (Finish refused while they can act; a position may stop at once) | PASS | 2 |
| 3 | Each position finishes before the next begins | PASS | 3/4 |
| 4 | Trade may be taken before or after any position, never inside one | PASS | 3/4 |
| 5 | Vacant President: Chairman orders positions; Chairman cannot Trade | PASS | 5 |
| 5b | Chairman cannot approve local alliance purchases | PASS | 5b |
| 6 | Declared regions must include home region; never another President's home region | PASS | 6 |
| 7 | Regions need enough ships (distance from home port <= ships) | PASS | 7 |
| 8 | Region behind a closed connecting order cannot be declared; closed home port = no Trade | PASS | 8, 8b, 8c |
| 9 | £1 = 1 die, minus 1 per declared non-home region; £ leaves the Presidency treasury | PASS | 9 |
| 10 | Spend must cover the penalty and not exceed the treasury | PASS (engine requires >=1 die: see ambiguity A) | 10, 11 |
| 12 | Failed check may be re-attempted while resources last | PASS | 12 |
| 13 | Catastrophe removes the President, no further Trade, Chairman then orders | PASS | 13, 13b |
| 14 | One writer per ship, first on home port, rest adjacent to a placed writer, only declared regions, open+empty orders only | PASS | 14, 17 |
| 15 | Must place as many writers as possible (ends only when no legal order remains) | PASS | 15 |
| 16 | Out of Writers: filled-order tokens for remaining ships | PASS | 16 |
| 18 | Home Region Privileges (also when the other President is vacant) | PASS | 6, 18 |
| 19 | One successful Trade per turn | PASS | 19 |
| 20 | Balance += order values; President £1 per order filled (tokens count); each writer's owner £1 per writer | PASS | 20, 23 |
| 21 | Law modifiers (Writer Graft Reform) keep one payout per writer | PASS | 21 |
| 22 | Association of Writers (divider): affiliation kept for Refresh | PASS (no physical divider: `writer.presidency` carries it, Refresh returns each writer to its own box) | 22 |
| 23 | Worked example p21 (Madras, £6, 4 dice, 3 writers + 1 token, Balance +£22, President £5, Yellow £2) | PASS | 23 |
| 24 | Firm strategy: Hobnob always (no cash); sea zone needs >=1 ship even with closed home port; bid <= London treasury | PASS | 24 |
| 25 | Firm reveals at start of Presidency Ops, pays bid to bank, rolls; initiative = ships - successes (negative allowed) | PASS | 25 |
| 26 | No success = no trade, bid still paid; other zones / Hobnob untouched | PASS | 26 |
| 27 | Firm fills up to ships+1 connected orders from its home port; previously-filled orders at half, rounded down; Value +1 per £6; Company may fill orders filled by firms | PASS | 27 |
| 28 | Firms may fill orders previously filled by other firms (half) | PASS | 28 |
| 29 | Firms obey the other-home-region rule | PASS (rule says "President"; applied to firms too) | 29 |
| 30 | Firm with closed home port fills nothing | PASS | 30 |
| 31 | President vacant/declines/fails: firms fill after Commander and Governors have acted, ties by Chairman marker | PASS | 31 (+ test/presidency.test.ts) |
| 32 | Worked example p41 (Green init -1 / President init 2, £16 +2 Value, £9, bonus £4, writers) | PASS | 32 |
| 33 | Initiative ties with the Company decided by the operating President | PASS | test/presidency.test.ts "initiative tie" |
| N/A | Physical: facedown-flip of family members, hiding cash with hands, Presidency divider token | N/A |  |

## Ambiguities (current behaviour kept)
A. Dice: a Trade needing 0 dice is not offered (a hopeless roll); rules do not forbid it but it can never succeed.
B. Region eligibility is evaluated per region ("could not trade in because not enough ships / closed connection"); the engine does not require all declared regions to be reachable simultaneously with the ship count. Writers are still limited to ships, so the check is only a declaration filter.
C. A firm's order set is chosen automatically as the best-value connected set (manager not asked).
D. A firm that fills a second order set adjacent to previously-filled (by other firms/Company) orders may route through them (they are "filled orders" for tracing only for its own fills; engine traces through orders the firm itself fills, per p40).
