# Conformance: data cross-check (data vs. printed components)

Method: re-rendered Bridge card fronts/backs (p1-11), the Game Board, punchboard sheets 1-6 (loot, alliances), Ganjifa tiles (fronts+backs) and rules p5/p9 at 100-250 dpi and compared every number with `src/data/index.ts` / `src/data/json/*.json`.
Tests: `test/conformance/data_crosscheck.test.ts` (D1..D9, expected values typed from the images).

| # | Item | Result |
|---|------|--------|
| D1.1 | 17 office cards; hiring order on backs (Chairman 1, Dir/GG 2, MoS 3, MA 4, Presidents 5-7, China 8, Governors 9-16 Bombay..Mysore) | PASS |
| D1.2 | Attrition: only Chairman has "+1" | PASS |
| D1.3 | Governor initial dice: Bombay 3, Madras 4, Bengal 4, Punjab 3, Delhi 4, Maratha 3, Hyderabad 3, Mysore 3 | PASS |
| D1.4 | Office treasuries: board boxes with coins are Director/GG, Shipping, 3 Presidencies. Military Affairs box shows barracks+musket (no coins) | FIXED: `military_affairs.hasTreasury` was true so setup put £3 (£4 in 1758) into a non-existent treasury and the Chairman could allocate cash to it. Now false (test D1 "setup"). |
| D1.5 | Failure cards (6) text/numbers | PASS |
| D1.6 | Back-of-card hiring pools/"chosen by" | N/A here: covered by conformance_hiring |
| D2.1 | Prize boxes £2/0, £4/2/1/1w, £8/4/2/2w, £14/8/3/3w, £20/12/4/4w | PASS |
| D2.2 | Standing track F + 7 spaces, lined 1-3, star on 1, S on 4, expectations 4..16 | PASS |
| D2.3 | Debt track 0-8, lined 5-8, star 8 | PASS |
| D2.4 | Stock Exchange 2,3,3,4,5 flowing into the Court | PASS |
| D2.5 | Power track 2/1/0/0 and Power Award table 3/1, 5/2, 8/4 | PASS |
| D2.6 | Turn track: starts 1/3/5, ends after 5/7/8; engine ends game after final turn | PASS |
| D3.1 | Expectations per Standing space (engine-driven through Revenue) | PASS |
| D3.2 | Debt expense £1 per Debt (£2 Company Aids) | PASS |
| D3.3 | Lined spaces -> weak shares; star spaces force Deregulation, lined allow it | PASS |
| D4 | 7 alliances: army box, strength, cost | PASS |
| D5.1 | Loot tokens Punjab 6, Delhi 8, Bengal 6, Bombay 4, Maratha 3, Mysore 5, Madras 5, Hyderabad 7 | PASS |
| D5.2 | 17 orders (value, small value, home ports), 20 links, export icons (5), border markers | PASS |
| D6 | 20 event tiles: type/modifier/windfall/shape and region pairing (front painting <-> back miniature), Pocket Guide | PASS |
| D7 | 26 laws: number, support, policy icon / TAX-POWER-BONUS label, extra action, dilemma; Deregulation +2/+6 | PASS |
| D8.1 | Blackmail power icons (Envoy to the Mughals has none) | PASS |
| D8.2 | Spouses VP/discount; Becky Sharp = round Power icon 2 | PASS |
| D8.3 | Prestige enterprises (type, votes 4/4/3, windows) | PASS |
| D8.4 | Scottish Castle badge is the round Power icon (legend, rules p9), value 3 | PASS (data already corrected concurrently by the cards auditor: power 3, VP 0; independent re-derivation agrees). Rules text "some blackmail cards and one spouse are worth power" omits it: minor rulebook inconsistency, printed icon followed. |
| D9 | Scenario cards: Standing (above £10/£12/£10), Debt 0/3/0, treasuries £3/£4/£3, regiments, ships, passed laws, towers/flags/closed orders/Elephant for 1710/1758/1813 | PASS |
