# Beats: independent review (engine)

Harness: `npx tsx scripts/beats_review.ts [games=300] [seed0=1000] [-v]` (env `DBG=<seed>:<step>` dumps one apply beat by beat, `DEPTH=n` widens the state-diff paths).
Plays plain / draft / Deregulation-from-the-start (firms) / Crown solo / Crown two-player games (random + bot mix, ~4% side actions) and checks, for every apply:
parity (state + log + input not mutated), text lint (raw / lowercase ids, NaN, undefined, grammar), `data` aliasing the live state, flows == snapshot money change (per beat),
each beat's data == its own snapshot (mutation already done), which state paths each beat kind changes, and which change AFTER the last beat of an apply.
Regression tests: `test/beats_review.test.ts`.

## Result (300 games x several seed ranges, ~57k applies each): parity, aliasing, texts clean. Fixed:
* `Game.beat()` now copies `data` (dice arrays of trade/deploy/administer beats were the live `ctx` arrays).
* `windfall` beats had no `flows` (every other money beat has): now `order:<id> -> player:<n>` per order.
* Defense beat said "earns a trophy" but the trophy was added AFTER the beat (leaked into the next beat's snapshot): moved before.
* Texts: raw lowercase presidency in `defense` / `commander_tarnished` ("Army of bengal"), "trophyies", "1 dice", "1 trophies" (helpers `cap`, `diceWord`, `trophyWord` in `beats.ts`).
* Unnarrated money, now narrated: Company Fraud (`money`, reason `company_fraud`), special retirement in London / Final Scoring and normal Final Scoring retirement (`retire`), Crown favors,
  Royal Privilege and firm emergency measures (new helper `watchMoney` in `phases/beats_econ.ts`: one `money` beat with exact flows for money no inner beat narrated; only in events / revenue / bonuses / upkeep / london / operation).

## Known gaps left (none are in the five scoped areas; the cinema simply sees the final state)
* Parliament money (taxes, policy bonuses, window tax, Crown Royal Privilege tax) and Firms-phase / Hiring / Family actions have no beats; when an apply runs Parliament -> Upkeep/Revenue the first beat after it
  carries the Parliament money as unnarrated difference (so `flows` only reconcile between beats of the SAME phase).
* Blackmail card effects (scandals, cancel, Letters of Introduction ...), Hiring picks inside Operation (new Governor / Superintendent), Military Affairs appointments by Parliament, firm treasury sweep, firm dissolution's
  Debtor's Prison / ships.
* Announcement beats (`rebellion`, `invasion`, `foreign_invasion`) state the result in text/data before their consequence beats (`region_change`, `tower`, `order_close`) - by design.
