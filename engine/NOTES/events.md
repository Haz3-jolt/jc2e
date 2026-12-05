# Events in India (module `events`): notes

Files: `src/phases/events.ts` (phase flow, tile effects), `events_core.ts` (storms, cascade bookkeeping, empires/flags, Elephant, Region Loss),
`events_attack.ts` (Attacks against the Company, defense decision), `src/data/ext_storm.ts` (STORM_DIE), `contracts.ts` `loseRegion` delegates to `loseRegionImpl`.
Pending kind: `events_defend` (action `{type:'events_defend', player, region, pieces:number[]}`; `pieces` = indices into `armies[pres].pieces`).

## PROMINENT UNCERTAINTY: the storm die faces
The face distribution is not in the rulebook text and could not be read from the page images. `STORM_DIE` in `src/data/ext_storm.ts` assumes
W/S/E = 2 events each, W+S+E = 3 events, two blank faces with 1 and 2 events. Change only that constant to correct it. Blank faces: no storms; Foreign Invasion then uses the top tile's region.

## Assumptions
* Event location = region pictured on the NEW top tile after the flip (ARCHITECTURE). If the stack is empty at flip time or when a location/March needs the top, the discards (excluding the tile being resolved) are reshuffled into the stack. Fallback if still empty: the tile's own region.
* Tiles are put on the discard pile at the END of their resolution (Shuffle tiles go into the stack instead).
* Shuffle: March first (shape = Shuffle tile's), then tile shuffled into the stack, then shuffled discards on top; if the stack was empty, March last.
* Elephant model: `{region, facing}`; `region` is the tail (attacker), `facing` the head. `facing:null` = fully inside a Company-controlled region.
  * Dominated region: faces the neighbour on the shortest path (inside its empire) to its capital (the capital itself if adjacent). The Rebellion defender is always the capital, whatever it faces.
  * Fully formed empire (all neighbours dominated by the acting capital): Elephant stands in the neighbour across the shape border and points at the capital (so a dominated region "rebels" against the capital).
  * "Skip dominated neighbours, clockwise": starts at the shape border and walks `neighborsClockwise`.
* The Elephant may become inconsistent between its placement and use (region became Company-controlled, flags changed). Before Crisis/Peace it is re-placed with the current tile's shape (`normalizeElephant`). Also dominated flags whose capital lost its capital flag / became Company-controlled are dropped.
* If the Elephant is left fully inside a region that stopped being Company-controlled during a tile (e.g. lost to a secondary Rebellion), an extra March (tile's shape) happens at the end of that tile.
* Empire decline: any capital flag left with no dominated region is returned (`tidyEmpires`) after every flag change. Flag colours = 3 (`LIMITS.flags`); a colour is "free" if no flag on the board uses it. Shattering is applied before the new empire picks a colour.
* Peace (border case): opens both ends of every order link across the border; +1 tower for each of the two regions that is not Company-controlled (supply limited). Fully-inside case (Company region): open all, clear unrest, no towers.
* Leader on a Company-controlled region = Attack on the Company (Rebellion type, strength = modifier + unrest). Elephant redirect (March with the tile shape) only if the Elephant was fully inside and the region fell.
* Foreign Invasion on a Company region: attack strength = roll + unrest; on loss the dome gets floor(roll/2) towers (may be 0), no flag. Elephant redirect (shape circle) is applied whenever the Elephant was fully inside an invaded Company region (literal reading of "that was invaded", whether or not it fell). With several storm regions, secondary Rebellions follow each Company primary (already-cleared unrest means later ones are mostly empty).
* Foreign Invasion on a non-Company region: roll > empire strength wins (defender wins ties); success closes all open orders (Cascade if none open), strips the flag (shattering an empire if capital) and sets the tower level to floor(roll/2). No attacker, so nothing happens on failure.
* Attack on the Company, Sepoy Recruitment: each unrest counts 2 instead of 1 (the base rule adds 1 per unrest; the law "each unrest is worth +1 strength" is read as +1 on top).
* Defense: the pieces to exhaust must total >= attack strength and be minimal (no redundant piece); if the Army's ready strength is below the attack, all ready pieces are exhausted automatically (the only legal answer). Alliances count their printed strength. The Commander (else Military Affairs, else Chairman, else former Chairman) chooses; with several attacks on one Presidency, the same decision also chooses which region is defended next ("any order"). Automatic when there is no real choice. Substitute deciders neither gain nor lose trophies. A held region: unrest cleared, Commander +1 trophy (no cap on trophy supply is modelled).
* Secondary Rebellions are built AFTER the primary resolves: every other Company-controlled region with unrest, grouped Bombay, Madras, Bengal. A region lost to the primary has no unrest left, so is not attacked again.
* Region Loss: Commander piece is removed from the commander slot and the Presidency link of the region is cleared; officers roll a die each (including exhausted ones). Governor office: holder removed to supply, `inPlay=false`. If a Governor General exists there is no Governor to remove. Loot token -> `'spent'`. Orders are closed for every cause (Invasion, Rebellion, Foreign): the rules say Rebellion/Foreign "close by default"; the effect is the same. Standing drops by `regionsLostThisTurn` (1, then 2 more, ...). Company failure sets `companyFailed` and the phase continues; `finishPhase` then goes to final scoring.
* "British Despots of India!" (final turn scoring): lost Governors are recorded in `s.ext.events.lostGovernors = [{turn, player, region}]` for the card owner to read.
* Storms: ships at `'china'` count as East; firm ships (`firm:<p>`) use the firm's `sail` zone, Hobnob / no strategy = immune; Company ships (`companyShips`, China-office ship counter) and extra ships are never rolled. Ships roll in sorted ship-name order, zones W, S, E.
* Test hook: `s.ext.events.forcedFace` (0..5) forces the storm die for the phase's initial roll.

## Helpers for other modules
* `marchElephant(g, tile|{shape}|null, to?)`, `placeElephant`, `loseRegion` (contracts), `loseRegionImpl`.
* `resolveTurmoil(g, region)` (events.ts re-export of `turmoilIn`): for the "Relief Demanded for Indian Famine!" failure ("Turmoil in each home region"; the law's extra unrest is the parliament module's job).
* `foreignInvasionByStormAuto(g)`: War Against France failure (rolls storm die, no storm = no invasion, attacks resolved with a greedy automatic defense via `resolveAttackOnCompanyAuto`, no decision).
* `resolveAttackOnCompany(g, attack)` queues an attack for the running Events phase; `resolveAttackOnCompanyAuto` resolves at once.

## Not implemented / out of scope
* Cards that move the Elephant ("Envoy to the Mughals") or otherwise hook events belong to the cards module; no hook points were added.
* No cross-module failures were observed in fuzz runs (120 games, all completed).

## Review
Independent rules audit against rules p6-7, p17, p28-33, Player Aid p2, `data/verified/events.json`.
* FIXED: storm die faces. They ARE printed: the Wood Manifest p4 shows the die net: 2 with E storm, 1 with three storms, 3 with S storm, 2 with W storm, and two blank faces showing 4.
  `STORM_DIE` now is W:2, S:3, E:2, WSE:1, blank:4, blank:4 (the earlier assumption gave the wrong event counts). Added test hook `s.ext.events.forcedEvents`; test for every face.
* FIXED (one-line cross-module, `ops/region_control.ts formGovernorship`): Elephant Redirect when the Company conquers a region (p23): an Elephant standing in the invaded region and facing another one is placed in its centre. Test added.
* Verified OK (no change): Region Loss five steps/order and Standing (n for the nth loss), Rebellion/Invasion strengths, tie rule, shattered/new empire, flag supply, Imperial Ambitions, Shuffle ordering, Peace/Windfall/Turmoil/Cascade, Leader, Foreign Invasion (incl. blank face -> top tile, Elephant redirect), defence decision and vacant-Commander substitution, Sepoy Recruitment (+1 extra per unrest), storms (D6 table, fatigue, Company/Extra exempt, China=East, firm ships by strategy), determinism.
* Still assumed: number of flag colours (LIMITS.flags = 3) and map data (borders by shape) were not re-verified; discards are reshuffled when the stack runs dry (rules silent).
* Other modules' tests (cards, parliament) were failing at review time (mid-change); not related to events.
