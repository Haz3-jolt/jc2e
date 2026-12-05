# Conformance audit: firms (rules p37-42)

Independent sentence-level audit. Tests: `engine/test/conformance/firms.test.ts` (ids below are used as test-name prefixes).
Sources read: rules p37-42, firm strategy cards and invested-workshop card back (MiniEuro card sheets), firm charter (punchboard back, sheet 1, rendered at 200 dpi).
Statuses: PASS, FIXED, AMBIGUOUS (current behaviour kept), MISSING, N/A.

## Deregulation (p37)
* D1 1813 starts deregulated; 1710/1758 do not (vote can trigger) — PASS
* D2 A passed Deregulation vote switches firms on (`applyDeregulation`) — PASS
* D3 Firms phase sits between Family and Hiring and is skipped when not deregulated — PASS

## Treasuries (p37)
* T1 Forming puts £5 into the London treasury — PASS
* T2 Investment cash goes to London — PASS
* T3 No transfer of family cash to/from firm treasuries (no side action touches firm cash; `xfer_cash` to a firm is rejected) — PASS
* T4 India treasury: trade revenue; pays expenses and dividends; remainder moved to London. p42 example reproduced exactly (London £4 + India £16, expenses £7 leave India £13, 3 dividends of £4, £1 swept to London) — PASS
* T5 Expenses can be paid from either treasury (engine order: emergency cash, London, India; the p42 example is only consistent with London first) — AMBIGUOUS (no choice offered to the manager; matches the example)
* X1 Voluntary dissolution needs every shareholder's consent — PASS
* X2 Only a shareholder may propose it — PASS (reasonable reading)
* X3 Dissolution: shares to Debtor's Prison, ships to yards, charter flips, cash lost, invested workshops stay invested — PASS

## Special Retirement (p37, p42)
* S1 Every player with >= 1 firm share (not only managers) may take one — PASS
* S2/S10 Piece from supply (not a pensioner); pays the prize cost, piece on the prize, VP gained like a normal retirement — PASS
* S3 Spend <= highest dividend of a firm in which the player holds a share — PASS
* S4 Only one per player even with several firms — PASS
* S5 Spouse discounts may be used to retire on a prize costing more than the dividend (p42 £12 / £14 prize) — PASS
* S6 Disreputable firm (cube unplaced = null, or 0) gives nothing — PASS
* S7 London: after the normal retirements, before prestige cards; spent cash counts for prestige order — PASS
* S8 Needs a piece in the supply — PASS
* S9 "Retire to any prize up to £12" also in Final Scoring (see F5) — PASS

## Firms in Final Scoring (p37)
* F1 Value track VP per share (-1,0,1/2,1/2,1,1,1,1.5,1.5,2); fractions rounded down only after totalling — PASS
* F1b Halves of different firms are totalled before rounding — PASS
* F2 Debtor's Prison pieces -1 VP each — PASS
* F3 Negative Value and prison totalled together — PASS
* F4 Scored regardless of Company success — PASS
* F5 Special retirement afterwards, also if the Company failed, no London Season cards — PASS
* F6 Firm VP scored before the special retirement — PASS
* C1 Charter Value track from the punchboard image: spaces 1..10 = -1, 0, 1/2, 1/2, 1, 1, 1, 1 1/2, 1 1/2, (2). Space 10 is cut off in the render; the Player Aid/charter text gives 2 — PASS

## Firms phase: investments (p38)
* P1 No set order; every player may act; ends when all pass — PASS (implemented as clockwise rounds from the PM, see engine limits)
* P2 After any action everyone gets another chance — PASS
* P3 Weak Company shares (Standing or Debt on a lined space) cannot form/invest; workshops still can (P3b) — PASS
* P4 Immature shares (created this turn) cannot be used and trading them does not cure it — PASS
* P5 Forming: return a mature Company share or flip a workshop; share piece placed, Value cube leftmost, £5 London; already a manager cannot form again; the Chairman-slot share cannot be returned (P5b); workshop route needs a free piece (P5c) — PASS
* P6 Investing needs the manager's consent; +£5 London and a share; share or workshop funds it; manager investing in own firm needs no consent (P6b) — PASS
* P7 Invested workshop: no £1 bonus, no failure score — PASS
* P7b Invested workshop still counts 2 votes and manufacturing Power/policy effects — FIXED. The printed invested side (MiniEuro card back) still shows the two vote cubes and the manufacturing icon and drops only the £1 income and the "1 if fail" score. Engine had zeroed votes (`scoring.ts`, `parliament_vote.ts`, `cards_votes.ts`), Power (`scoring.ts powerOf`) and policy effects (`bot.ts`). Changed those; `scripts/audit_lib.ts` references updated accordingly.
* P8 10-share cap: a full firm can still be invested in for £5 and the investor's Company share is still returned, no new piece — PASS

## Acquiring ships (p39)
* H1 Fit costs £3 from London to the bank, owner's consent, ship on the charter; manager's own yard needs no consent (H1b); cannot pay -> illegal; only managers; fitted ship cannot be fitted (H1c) — PASS
* H1d Unowned shipyards cannot be fitted by a firm (nobody can consent) — AMBIGUOUS (kept: no owner, no consent)
* H2 Buyback of a player-owned Company ship with owner consent: £3 / £2 fatigued into the Shipping treasury — PASS
* H2b Buyback of a player-owned ship in China — FIXED (was refused although the ship is in the Company)
* H3 Firms cannot take unowned Company ships or extra ships — PASS
* H4 Shipyard bonus (£1 per shipyard with a fitted ship) keeps being paid while its ship sits on a firm charter — AMBIGUOUS (rules silent; kept)

## Hostile takeovers, mergers (p39)
* K1 Majority consent (taker's own shares count towards the majority); ships, treasuries, shares and both cubes move to the taker; taker flips, previous manager returns — PASS (the taker's own shares counting is a reading: AMBIGUOUS)
* K2 No majority, no takeover — PASS
* K3 Only a non-manager may initiate — PASS
* M1 Primary = highest value; treasuries, shares, ships consolidate; secondary flips back — PASS
* M2 Ties: participants choose; non-tied primary illegal — PASS
* M3 All shareholders of all involved firms must consent — PASS
* M4 Excess over 10 shares returned to owners' supplies (exactly the excess) — PASS
* M5 Any number of firms in one merger — PASS (apply accepts n firms; options list only pairs)
* M6 Secondary firm's dividend marker is dropped, primary keeps its own — AMBIGUOUS

## Firm Strategy (p40)
* G1 Every firm manager chooses (sail+zone+bid or Hobnob) after investments — PASS (sequential but hidden; rules say simultaneous: UI concern)
* G2 Needs >= 1 ship to sail; Hobnob always possible — PASS
* G3 Bid from the London treasury, whole amount, cannot exceed it — PASS (cash is only removed when the Presidency rolls it; see firms.md)
* G4 Hobnob carries no cash; strategy hidden until the Presidency reveals it — PASS
* G5 A zone may be selected even if its home port is closed — PASS

## Filling orders as a firm (p40-41)
* R1 At the start of the Presidency's Operations the firm reveals, pays the bid to the bank, rolls dice = bid; initiative = ships − successes (can be negative) — PASS
* R2 Other zones do not roll; no success = no trade, bid still spent — PASS
* R3 p41 example (firm −1, President 2, £16 + Value +2, President takes half + Maratha = £9) — PASS
* R4 Up to ships + 1 orders — PASS; R5 closed home port fills nothing — PASS; R6 each order once per firm — PASS
* R7 Previously filled orders pay half rounded down — PASS; also Company-after-firm (R3) and firm-after-Company (R12) — PASS
* R8 Value +1 per full £6 — PASS
* R9/R9b Vacant President (or declined/failed trade): firms fill after Commander/Governors have acted; ties by Chairman marker (clockwise from the Chairman) — PASS; "decided by the Chairman marker" is read as seat order — AMBIGUOUS
* R10/R10b Ties are decided by the operating President (the President is one of the tied entries too) — PASS
* R13 Home port by zone: W Bombay, S Madras, E Bengal (strategy cards) — PASS
* R14 Orders connect through filled orders — PASS
* R15 Home Region Privileges ("a President may not fill an order in another President's home region") also bind firms in the engine; the text states it for Presidents only — AMBIGUOUS (kept; only matters when a firm with enough ships reaches another home region)
* R16 A firm with 0 ships at roll time cannot trade (cannot happen: storms come after Revenue) — N/A

## Expenses, dissolution, emergency (p41)
* E1 Expenses = ships + max(shares, Value space) — PASS (p42 example: 7 and 8 with 6 shares)
* E2 Paid from either treasury — PASS
* E3 Cannot pay -> dissolve — PASS
* E4/E4b Emergency investments from any player (share or workshop), manager's own without consent; +£5, share, Value −1 per investment after paying, leftover emergency money lost — PASS (the leftover reading is AMBIGUOUS: "any cash remaining after expenses" is applied to the investment cash only)
* E5 Two investments −2 Value — PASS; E6 10-share firm: no new share — PASS
* E7 Emergency merger: partner first pays own expenses, then the debtor's — PASS; E8 impossible if partner cannot pay — PASS

## Dividends (p42)
* V1 Example 1 (£4 per dividend; 3 dividends: £6/£3/£3; cube on 12) — PASS
* V2 Manager paid as one extra share; only India cash used — PASS
* V3 Example 2 (Blue 2+manager, Yellow 2, £8, Blue forgoes twice -> £4 each) — PASS
* V3b Forgoing shareholder must consent — PASS; V4 forgo limits — PASS
* V5 Recorded total = cash actually paid; rest of India to London — PASS
* V6 Hobnob: no dividends, keeps marker — PASS; V7 sailed but nothing paid -> marker 0 — PASS
* V8 Order: initiative, then others by windows, then clockwise from PM — PASS
* V9 Before the Company's own expenses — PASS

## Storms (p42)
* W1 Firm ships count in the strategy zone; Hobnob/no strategy unaffected — PASS
* W2 Storm roll fatigues/sinks firm ships in that zone only — PASS

## Engine limits and notes (not rules)
* Firm Investments is capped at 12 + 4n actions per phase (safety cap against endless loops); the rulebook has no cap.
* Firm Strategy is chosen one manager at a time; hidden information is tracked in `ext.firms.revealed`.
* Debtor's Prison pieces cost VP only in Final Scoring (p37 wording; p41 says "lower a player's score by one victory point" without timing) — AMBIGUOUS, kept.
