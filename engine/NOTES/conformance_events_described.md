# Conformance audit: Events Described (rules p31-33, Player Aid p2)

Tests: `test/conformance/events_described.test.ts` (63 tests, all drive the real engine from a constructed Events-phase state; dice are rigged by
scanning for an rng seed whose first d6 rolls are the wanted ones). Result: no engine deviations found; no engine edits made.
Legend: PASS / FIXED / AMBIGUOUS / MISSING / N/A.

## Event tile data (ganjifa PDFs rendered and compared tile by tile, back text, shape icon, corner region icon, mirrored front sheet)
- D1 PASS: 20 tiles; each id's type / modifier / windfall value / painted region / back shape equals the printed tile (Delhi +0 triangle, Punjab -1 circle, Maratha +3 circle, Bombay +1 square, Bengal +1 triangle, Mysore +2 square crisis; Hyderabad & Madras windfall £1; Delhi/Punjab/Maratha/Bombay turmoil; Leaders Hyderabad +4 triangle, Bengal +2 triangle, Punjab +3 circle, Bombay +2 square; Peace Mysore square, Madras triangle; Shuffle Madras circle; Foreign Invasion Maratha). Test D1.
- D2 PASS: composition 6/4/4/2/2/1/1. D3 PASS: all 20 in the stack at setup.
- D4 N/A: Pocket Guide card and Player Aid p2 restate the same tiles (checked by reading; no extra data).

## Turmoil (p31, PA)
- TU1 PASS close the northernmost open order in the region on top of the draw stack (location = new top after the flip, per p28 example).
- TU2 PASS skips closed orders. TU3 PASS writer returns to supply / filled token flips. TU4 PASS all closed => Cascade closes connected open orders.
- TU5 PASS Cascade onto an already-closed connected order closes the northernmost open one of that region. TU6 PASS additional Cascade, each region cascades once per tile.

## Windfall
- WF1 PASS £1 per writer in the pictured region and every adjacent region. WF2 PASS other windfall tile, non-adjacent ignored. WF3 PASS location is the stack top, not the Elephant.

## Shuffle
- SH1 PASS March first, tile shuffled into the stack, discards on top (tile not discarded). SH2 PASS next flip comes from a discard. SH3 PASS empty stack => March last.

## Leader
- LE1 PASS sovereign (no flag) +1 tower. LE2 PASS capital flag counts as sovereign. LE3 PASS dominated => Rebellion tower+modifier vs capital only, success clears flag / closes open orders.
- LE4 PASS tie fails, capital -1 tower. LE5 PASS no Elephant move otherwise. LE6 PASS Company region: Attack on the Company (modifier + unrest), held => unrest removed + trophy.
- LE7 PASS Elephant Redirect only if fully within the Company region that rebelled successfully (March with the tile's shape).

## Peace
- PE1 PASS printed example (Mysore/Madras border, Madras order opens, Mysore 2 -> 3, other Madras order and unrest untouched, March to Mysore pointing at Hyderabad via triangle).
- AMBIGUOUS (PE1b): "Open any orders that are connected through the border" opens BOTH ends of the connection (the example only mentions Madras' order; Mysore's end may simply have been open already). Kept: both ends.
- PE2 PASS only orders linked across that border. PE3 PASS +1 tower to each touching non-Company region. PE4 PASS location by Elephant, then March (top region, tile shape).
- PE5 PASS Elephant wholly within region: open all, remove unrest, no towers, then March.

## Crisis / Invasion / Rebellion
- CR1 PASS printed Mysore-invades-Hyderabad example (3 vs 2, new empire, Madras loses flag, Imperial Ambitions to Mysore's square border -> Madras).
- CR2 PASS ties favour the defender, failure -1 tower on attacker, then normal March. CR3 PASS attacker's empire adds, expansion keeps the colour. CR4 PASS defender's empire adds.
- CR5 PASS Shattered Empire only for a capital defender; conquered non-capital member leaves its empire. CR6 PASS capital with no empire left drops its flag.
- CR7 PASS no free flag => no flag on attacker or defender. CR8 PASS Crisis location by Elephant; Rebellion only vs capital (other members irrelevant), success closes open orders, March after, no Imperial Ambitions.
- CR9 PASS Rebellion tie fails, capital -1. CR10 PASS Rebellion success with all orders closed => Cascade. CR11 PASS negative modifier.
- AMBIGUOUS (CR12): the rules do not say whether a successful Invasion of a non-capital region of another empire keeps the old capital's flag when other members remain; engine keeps it (empire declines only when no dominated region is left, per Player Aid "Remove capital's flag if it no longer has an empire").

## Attacks Against the Company
- AC1 PASS printed Region Loss example (8 vs 6, officer rout 2/6, trophies 3 -> 1, Standing -1, new Maratha empire).
- AC2 PASS primary strength = attacker + empire + modifier + unrest; exactly that many pieces exhausted. AC3 PASS attacker empire counts. AC4 PASS "as many as possible". AC5 PASS equal repels: unrest removed, one trophy, failed Invasion -1 tower on attacker.
- AC6 PASS Rebellion Crisis in Company region = modifier + unrest. AC7 PASS successful Invasion follows empire growth. AC8 PASS order: primary, then Bombay, Madras, Bengal, each Commander deciding.
- AC9 PASS secondary Rebellion strength = unrest. AC10 PASS vacant Commander -> Military Affairs -> Chairman, no trophy change. AC11 PASS no trophy loss without a Commander. AC12 PASS only the Commander may answer, exact exhaustion. AC13 PASS exhausted / unpurchased pieces are not usable. AC14 PASS Company Humiliation 1 then 2 more.
- AMBIGUOUS (AC15): "exhaust pieces equal to the strength": engine accepts a minimal set whose total strength is >= the strength (overshoot only when alliance strengths force it).
- AMBIGUOUS (AC16): with several storm regions each Company primary is followed by its secondary Rebellions (unrest already cleared makes later ones empty).

## Foreign Invasion
- FI1 PASS W/S/E => Bombay/Madras/Bengal, strength = die, ties hold, fall => floor(roll/2). FI2 PASS three storms resolve in each region with own dice. FI3 PASS no storm (both blank faces) => top-card region.
- FI4 PASS close every open order, Cascade if all closed. FI5 PASS capital falls => flags of its colour returned. FI6 PASS defender empire strength counts; dominated region only loses its own flag. FI7 PASS roll 1 => strength 0.
- FI8 PASS Company region: roll + unrest vs exhausted pieces. FI9 PASS Company region lost: dome returns with floor(roll/2), no flag, orders closed, Region Loss steps. FI11 PASS several Company regions.
- FI10 PASS Elephant redirect (circle) when fully within an invaded Company region that fell; no move otherwise.
- AMBIGUOUS (FI12): redirect wording says "that was invaded" (Leader says "successfully rebelled"); engine redirects whenever the Elephant was fully inside an invaded Company region, even when the Army held. Kept (literal reading).
- AMBIGUOUS (FI13): the storm die faces / event counts belong to p28 (other slice); die net per NOTES/events.md.
