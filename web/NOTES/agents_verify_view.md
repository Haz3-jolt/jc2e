# Adversarial verification of the agent view (`src/agents/view.ts`, `view_text.ts`)

Tests: `web/test/agents_view_adversarial.test.ts` (25 tests, about 40 s). Run: `cd web && npx vitest run test/agents_view_adversarial`.

## Method
1. **Hidden-variable invariance** (the strong leak test; the old forbidden-string detector cannot see counts, orders, ids, wording). For a real state and a seat,
   change everything the seat may not know and require observation JSON, decision text, choice labels and event digest to stay byte-identical:
   rng; order of the event stack (below the top tile), law deck, prestige deck, Crown AI deck (below the top card); which blackmail card is which (id and name
   swapped everywhere, log text included) for cards the seat cannot see; other families' unrevealed firm strategy zones; other seats' draft picks and hands;
   supply order. Run over sampled steps of bot games (all scenarios, std / solo / two-player Crown / draft, random peeks and gifts injected), over every Crown
   step of 6 games, and over all 202 fixtures x every seat x 3 perturbations (67 pending kinds). Positive controls prove the harness flags a leak.
2. **Engine-list completeness**: probed the engine's own `legalActions` / `legalSideActions` for legal answers it does not list (mutating numbers, booleans,
   arrays, recombining fields, then `apply`), and checked whether the view can express them.
3. **No illegal answer accepted**: 40 random garbage answers per decision (wrong types, NaN, out of range, duplicates, foreign seats) over all fixtures x seats and
   sampled game states: every answer is refused with a message or is an action `apply()` accepts for that seat.
4. Read all 316 engine `g.log(...)` call sites and all `pend(...)` prompts; scanned 60 full games for blackmail names in log lines.

## Leaks found and fixed
| # | leak | fix |
|---|---|---|
| 1 | `indiaEventStack.composition` was an object in stack-insertion order: the first key was the TYPE of the top (face-down) event tile and the key order gave the relative order of first appearances | keys sorted |
| 2 | digest line "Player N drafts setup card <id>" told every seat what each other seat picked in the draft variant | other seats see "drafts a setup card" |
| 3 | a face-down card the seat had peeked at was reported with its CURRENT holder after the holder passed it on, although the table cannot tell which of the family's cards moved | holder is reported only if no blackmail transfer happened in the log since the seat learned the location, else "unknown (a face-down card has changed hands since you saw it)" |
| 4 | the engine pauses for a card holder (`cards_*` offers); the waiting text said "a decision about playing a card" (somebody holds Company Fraud / a reroll card) | other seats get "the other players ... is resolving something" |
| 5 | prompt injection: player names (typed by players) went verbatim into every agent prompt (newlines, quotes, special tokens) | names sanitised (letters, digits, `.,'&-`, one line, 20 chars, unique) in observation, decision text and digest; the engine state is untouched |
| 6 | defence in depth: a log line naming a blackmail card nobody has played (a stale fixture log did: "takes Scandal on Leadenhall Street") | digest scrubs names/ids of unseen face-down cards |

Verified NOT leaking (invariance holds): rng, deck orders, other families' blackmail identities, strategy zones, supplies, Crown deck below the top card
(the back of the top AI card is public, the Crown previews depend on it only), `ext`, `ctx`.

## Expressiveness gaps found and fixed (legal in the engine, not reachable through the numbered choices)
* `econ_upkeep`: the engine lists the greedy maximal keeps only; about 11% of the legal keeps were unreachable. Added a free "keep1..keep5" choice (shown when the list is incomplete).
* `firms_dividend`: counts 7..max and everything beyond 6 were not listed. Range choice added.
* `parl_tax_return` / `parl_window_return`: the engine caps the selections at 40: free "items" choice when the cap is hit.
* `call_promise` "take up to £2": the engine lists £2 only; the card allows £1 or £2 (`amount` 1..2).
* `crown_cubes_xfer` (two-player Crown): engine lists n = 1; `amount` 1..cubes held.
* `xfer_share`: a family with both a mature and an immature share could only hand over the mature one; `item` 1/2.
New public information: `indiaEventStack.topTileBackRegion` (the region printed on the back of the top tile, visible to everybody).

## Remaining gaps (not fixable in the view)
* The engine pauses for the holder of a card (`pending.player` of `cards_*`). A harness that polls only the asked seat, or streams `state.pending.player`, tells
  everybody that somebody holds a card and who. Poll every seat uniformly (or add a delay) during `cards_*` pendings.
* A seat that peeked at / handed over a card cannot be told where it is after it moved (see #3); an agent should keep its own notes.
* Legal but equivalent or dominated and not offered: `sail` with bid 0 (dominated by Hobnob), custom `forgo` maps in firm dividends, `officeholder_bonus` for a single
  office, `call_promises` (several at once), `emergency_merge` custom `drops`, engine option lists for `events_defend` collapse identical pieces (equivalent) and cap at 120.
* `say` / `note` fields of the decide tool are free text for other agents: sanitise / quote them where chat is shown to other models (runner, not the view).
* Stale `pending.data` after deals is handled for votes / upkeep / dividends (live state), but not for every kind (the dry run refuses the answer with the engine's message).
* Fixtures in `web/fixtures` predate some engine log wording (a card name in a London log line); regenerate them when convenient.
