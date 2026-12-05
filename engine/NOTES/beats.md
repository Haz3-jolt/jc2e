# Beats (cinema narration)

Opt-in, read-only narration of what one `apply()` did, one *moment* at a time, for the web "cinema".

```ts
const res = apply(state, action, { beats: true })   // res.beats?: Beat[]  (absent without the flag)
interface Beat { i: number; kind: BeatKind; phase: Phase; actor?: PlayerId | null; text: string; data: Record<string, unknown>; state: GameState }
```

* `state` is a full snapshot (`cloneJson`) taken **after** that moment's mutation. Consecutive snapshots differ by that moment only, so the web can
  animate by diffing them. A beat that announces something without changing anything (a comparison, a cascade start) repeats the previous snapshot.
* Without `{beats:true}`: `Game.beat()` is a no-op (one boolean test), nothing is stored, `res.beats` is absent. With it the final `state` and `log` are
  **byte-identical** (test: 200 random games incl. Crown, `test/beats.test.ts`). Beats never touch RNG or state; never mutate state to emit one.
* One `apply()` can span several phases (the last Revenue answer runs Events up to the next decision), so `beat.phase` says which phase emitted it.
  Beats from a decision answered later (e.g. the Army defense) arrive in the apply that answers it.
* `text` is plain English: region names, `playerName` (the player's `name`), office/ship names; no raw ids.
* Emitters: `g.beat(kind, data, text?, actor?)`; `actor` defaults to `data.player` when it is a number. Guard expensive argument building with `if (g.beatsOn)`.
  Events code uses `ebeat()` (phases/events_core.ts) which also adds `eventNo` / `eventTotal`.
* Types + docs of every kind: `src/beats.ts` (`BeatDataMap`); web re-export: `web/src/lib/beats_types.ts`. `BEAT_GROUP[kind]` = events | revenue | london | bonuses | upkeep | operation
  (use it for the Cinema "Brief" filter; inside Events, `data.eventNo` groups beats per tile).
* Only the Events-in-India family and the order closing/cascade code are instrumented by engine_core. **Revenue / London / Bonuses / Upkeep / Operation kinds are defined here
  but emitted by their owners** (shapes below are the contract).

## Ordering guarantees (Events)
`storm` (phase die) -> `storm_ship`* -> for each tile: `event_draw` (tile already off the stack, **not yet** in the discard, effects not yet applied) -> effect beats in the
engine's real order of effects -> (tile moves to the discard silently). `eventNo` increases by one at each `event_draw`.
Region Loss order: `region_loss` -> `note{commander_tarnished}` -> `event_dice{officer_rout}`* -> `governor_lost` -> `region_change{company_lost}` -> `tower` -> `order_close` (or cascade) -> `standing`.
`defense` comes first for a region attacked by a Company-region rebellion/invasion/foreign invasion; the attack itself is announced by the earlier `rebellion` / `invasion` / `foreign_invasion` beat
(`companyTarget:true`), and the Commander's decision happens in between (the beats after it arrive with the next apply).

## Data shapes (all plain JSON; `EventInfo` = `eventNo?`, `eventTotal?` on every Events beat once a tile is being resolved)
Events:
* `event_draw` {tileId, tileType (turmoil|windfall|leader|peace|crisis|foreign_invasion|shuffle), modifier, windfall, shape, region (null for Shuffle), backRegion (region pictured on the tile's back), stackCount, discardCount, reshuffled}
* `shuffle` {stackCount, discardsPlacedOnTop}
* `storm` {purpose:'events'|'foreign_invasion', die (1-6), face (0-5), zones ('W'|'S'|'E')[], events}
* `storm_ship` {ship, owner, zone, die, result:'unharmed'|'fatigued'|'sunk'}; actor = owner
* `event_dice` {purpose ('officer_rout'), dice[], result, region, player}
* `order_close` {cause:'turmoil'|'cascade'|'rebellion_fell'|'foreign_invasion'|'region_loss'|'other', orderId, region, orders:[{id,region,writerLost:{player,presidency}|null,hadFilled}], openLeft, from?, via?, linked?, root?}
  cascade hops: `from` = region the cascade came from, `via` = the order there whose dotted line leads on, `linked` = the order the line leads to (if it was already closed, the
  northernmost open order of that region closes instead, so `orderId !== linked`), `root` = cause of the chain. `actor` = owner of a lost writer.
* `order_open` {cause, region, orders[]} (reserved; Peace uses `peace`)
* `cascade` {region, cause (root cause), from?, via?} - the region has no open order left and overflows (once per region per tile)
* `windfall` {region, regions[], perOrder, player (null = no writers), orders[], total}; one beat per paid player
* `leader` {region, modifier, outcome:'tower', tower:{before,after}} (sovereign region); Leader rebellions are `rebellion` beats with `source:'leader'`
* `peace` {region, facing, opened[], unrestRemoved}; the tower gains follow as `tower` beats
* `tower` {region, delta, before, level, cause, supplyLimited?}; `unrest` {region, delta, before, after, cause}
* `rebellion` {kind:'company'|'dominated'|'unrest', region, attack?, defense?, modifier?, success?, capital?, regions?, source?}
  (`company`: attack incl. the unrest there, resolved by a later `defense`; `dominated`: rebels vs capital, resolved at once; `unrest`: further rebellions in `regions`)
* `invasion` {from, to, modifier, attack, defense?, companyTarget, success?}; `foreign_invasion` {region, roll, defense?, attack?, companyTarget, success?, tower}
* `defense` {region, kind, presidency, strength, exhausted, pieces:[{kind,owner?,strength}], repelled, commander}
* `region_loss` {region, presidency}; `governor_lost` {region, player}
* `region_change` {region, what:'conquered'|'flag_removed'|'empire_shattered'|'empire_declined'|'sovereign_again'|'company_lost'|'fell_to_invaders', capital?, newEmpire?, taken?, cause?}
* `elephant` {from:{region,facing}, to:{region,facing}, why:'march'|'imperial_ambitions'|'normalize', mood:'invasion'|'rebellion'|'rebellion_fully'|'fully_formed_empire'} (silent re-placements that change nothing are not emitted)
* `note` {topic, ...} (`turmoil_nothing`, `commander_tarnished`)

Revenue (owner: econ). `Anchor` = `'bank'|'balance'|'debt'|'standing'|'armies'|'ships'|'player:<id>'|'office:<officeId>'|'region:<id>'|'firm:<playerId>'`.
* `money` {from, to, amount, reason, balanceBefore?, balanceAfter?} - generic flow (e.g. `player:2 -> bank`, `balance -> armies`)
* `expense` {category:'debt'|'armies'|'ships'|'law'|'other', label, count, each, amount, balanceBefore, balanceAfter, shortfall, totalDue?, paidSoFar?} - one beat per category, in the engine's order (debt, armies, ships); snapshot has the Balance already reduced
* `calico` {balanceBefore, penalty, balanceAfter}; `expectations` {balance, expected, standingBefore, standingAfter, met}
* `loan` {loans, cash, debtBefore, debtAfter, balanceAfter, royalProtection?}; `dividend` {count, perShare, total, payouts:[{player,shares,amount}], enthusiasm}
* `standing` {before, after, delta, reason}; `debt` {before, after, delta, reason}
London / Bonuses / Upkeep (owner: econ / london):
* `london_attrition_roll` {office, holder, roll, fatigue, attrition, total, retires}; `retire` {player, prize, cost, paid, skipped?}
* `bonus` {player, ships, workshops, prize, total}; `upkeep` {player, owed, paid, lost?}; `refresh` {writersReturned, filledCleared, extraShipsCleared, armiesReady}
Operations (owner: ops):
* `trade_roll` / `deploy_roll` / `administer_roll` {player, office?, presidency?, order?|region?, dice[], target?, success, result?}; `payout` {from, to, amount, reason, player?}

## Files
`src/beats.ts` (types/helpers), `src/game.ts` (`beatsOn`, `beats`, `beat()`), `src/engine.ts` (`apply(state, action, opts)`), `src/types.ts` (`ApplyResult.beats?`), `src/index.ts` (exports),
`src/mech/world.ts` (`closeOrderById(g,id,why?)`, new `closeOrdersBatch`, `closeNorthernmost/cascade(...,why?)`, `addEventInfo`), `src/phases/events*.ts` (instrumentation).
Signature changes are append-only optional parameters (`why`, `cause`, `quiet`). Events ctx gained an optional `total` (tiles in this phase; cinema counter only).

## Decisions / assumptions
* `order_close` of several orders at once (rebellion fell, region loss, foreign invasion) is **one** beat with `orders[]`; single closings (turmoil, cascade hops) are one beat each.
* Dice: every d6 the Events phase rolls has a beat (storm die, each ship's storm roll, Foreign Invasion strength, officer rout). Tile modifiers are in `event_draw.modifier` and the headline beats.
* No beat is emitted for the tile moving to the discard pile (the web can diff `state.events` after the last beat of the tile).
* `turmoilIn` with nothing left to close emits `note{turmoil_nothing}` so the cinema never has a tile with no resolution beat.
* Beats from the web's point of view when the game is loaded/undone: nothing to do; cinema is UI-only.

## Tests
`test/beats.test.ts`: byte-identical state/log over 200 random games (all scenarios, Crown solo and 2p), monotonic/consistent snapshots, draw -> dice -> effects order, cascade/windfall/region-loss
specifics, off-cost micro bench. `cd engine && npx vitest run test/beats.test.ts`.

## Revenue / London / Bonuses / Upkeep (engine_revenue)
Instrumented: see `NOTES/beats_revenue.md` (money `flows` contract, expense lines, loans, dividends, attrition rolls, retirements, new kind `prestige_pick`, refresh steps).

## Review
Independent review (harness, fixes, remaining gaps): `NOTES/beats_review.md`. `Game.beat()` copies `data`; `windfall` carries `flows`; `watchMoney` (beats_econ.ts) narrates leftover money.
