# Agent view builder (`web/src/agents/view.ts`, `view_text.ts`)

What an LLM seat sees and how it answers. Pure TypeScript, no DOM, nothing imported by the engine. Tests: `web/test/agents_view.test.ts`.

## Public API

```ts
// view.ts (re-exports describeDecision / tokenEstimate / types from view_text.ts)
agentObservation(state: GameState, seat: PlayerId): Observation            // compact JSON, exactly what `seat` may know
eventDigest(prev: GameState, next: GameState, log: GameLogEntry[], seat?: PlayerId, maxLines = 60): string[]
boardReference(): string                                                     // static map facts + promise-card glossary: put in the system prompt ONCE
plainLogLine(state, text): string                                            // "Player 1 ... bombay_3" -> "Hastings ... Bombay #3 £5"
publicPower(state, p, withHidden = false): number                            // power as every seat can compute it (face-down blackmail icons excluded)
tokenEstimate(text: string): number

// view_text.ts
describeDecision(state, seat, options: Action[], side: Action[], opt?: { guide?: boolean; guideChars?: number; answerHelp?: boolean }): DecisionText
interface DecisionText {
  kind: string; seat: PlayerId
  yourTurn: boolean                 // the engine is waiting for this seat (otherwise only deals are offered)
  text: string                      // the whole prompt: header, rules paragraph, numbered options, numbered deals, answer instruction
  choices: ChoiceInfo[]             // {n, label, group, side?, params?: ParamSpec[], covers}
  mainCount: number                 // choices 1..mainCount end the decision; the rest (side:true) are deals / card plays
  resolve(answer: AgentAnswer): Action            // throws ChoiceError with a message the model can read
  tryResolve(answer): { ok: true; action; choice } | { ok: false; error }
  encode(action: Action): AgentAnswer | null      // inverse (engine action -> answer); tests use it to prove reachability
  schema: JSON schema of the answer object        // for a tool definition
  forced: Action | null                           // exactly one parameter-free turn-ending option: the harness may auto-play it
}
type AgentAnswer = number | string | { choice: number | string; amount?: number; to?: number; item?: number; items...; votes?; cards?: number[]; pieces?: number[]; variant?: number; ... }
```

### Answer protocol
The model answers `{"choice": 3}` or `{"choice": 3, "amount": 4}` etc. The parameters each choice takes are named in its line and in `choices[i].params`
(`int` with min/max, `seat` with the allowed seats, `ints` = list of listed item numbers). Everything is validated; parametrised answers are dry-run through
the real `apply()` so `resolve()` never returns an illegal action; errors read like `option 2: parameter "amount" must be between 1 and 5 (got 9)`.

* **Main options 1..mainCount** end the pending decision. **Deals/card plays** (mainCount+1..) are side actions: applied at once, they do NOT end the
  decision; the harness applies them, rebuilds the state and calls `describeDecision` again (numbering is only valid within one call).
* A seat that is **not on turn** still gets the deals (mainCount = 0, `yourTurn=false`), so agents can negotiate while others act.
* Only IMMEDIATE transfers and cards are binding in the engine; the text tells the model that. Nothing here enforces or records chat promises.

### Numeric / composite decisions (lossless parametrisation, not a sample)
| decision | one choice per | parameters |
|---|---|---|
| Chairman `allocate` | office | `amount` 1..Balance (engine lists ~6 values) |
| Special Envoy / Govern | - | `amount` 1..treasury (odds table in the line) |
| trade dice (`pres_trade_spend`) | - | `amount` penalty+1..treasury |
| dividends (`econ_dividends`) | - | listed one by one up to 8, else `amount` 1..max |
| firm strategy `sail` | sea zone | `amount` = bid 1..London treasury |
| `parl_vote` | side (for / against) | `votes` 0..cash/cost, `cards` (listed enterprise cards), `onBehalf` seat (coalition) |
| `deploy_pieces`, `events_defend` (> 8 options) | target / attack | `pieces`: any subset of the ready Army pieces (engine lists a sample only) |
| `merge` firms | - | `firms` (any set), `primary`, `drops` |
| deals | asset | `to` seat, `amount` (cash 1..cash), `item` (which enterprise / promise card / blackmail card), `variant` (card plays with arguments) |
Everything else is one numbered line per engine option (identical wording merged only when the options differ solely in `useDiscounts`; otherwise the
differing fields are appended so no option is silently unreachable).

## What an observation contains (and does not)
Rules p6: "All information (including discard piles) is public except facedown blackmail cards" => **cash, VP, shares, enterprises, spouses, prizes, promise
cards, offices, treasuries, armies, ships, laws, dial, tracks, discards are public**. The seat additionally gets: its face-down blackmail (name, power, text),
blackmail of others it was allowed to peek at (`ext.cards.peek`, which also remembers cards it gave away), its own firm strategy card, its draft hand.

Decisions taken where the rules were silent (see also `engine/NOTES/events.md`):
* **India event stack**: only its size, the discard count and the *composition* (a multiset: derivable from the public discard) are shown, never the order.
  The back of the top tile shows the location of the event ALREADY resolved (the Elephant stands there), so no extra "next event" information exists.
* **Firm strategy cards** (p40): face-down for everybody but the manager until revealed at the Presidency; once all managers have chosen, the cash each
  committed is public ("reveal the amount they have spent") but zone / Hobnob stay hidden. Reveal flag = `ext.firms.revealed`.
* **Blackmail in the London Display** is named only to the player choosing (or a holder of a "take my card" promise), as in `canSeeBlackmail`.
* **Power** of other families excludes their face-down blackmail icons (`publicPower`); the seat's own power includes them.
* **Offers to play a face-down card** (`cards_*` pending kinds) are only made to the holder by the engine: the prompt names the card, so every other seat is
  told only "waiting for the other players" (neither who nor what: the pause itself would otherwise say that somebody holds Company Fraud / a reroll card). The fact that the engine PAUSES for that player is an engine-level
  signal the harness should not broadcast either (gap, see below).
* Never included: `rng`, any deck/stack order (law deck, prestige deck, event stack, Crown AI deck), `ext`, parked Crown decisions (`crown.held`, `memo`).
  Crown games add `crown: {climate, face-up AI card, discard count, promise cubes}` only.

`derived` (saves the model arithmetic): Company expenses at Revenue and the emergency loans they would cost, cost of one dividend round, power per family and
the Power Award if scored now, projected final VP per family (VP + power award + shares at the share value + firm shares), votes from enterprises.

## `pending.data` is a hint
After a deal (cash given, enterprise given) `pending.data` can be stale (the engine only drops a decision whose options became empty). Everything that
depends on cash / cards / votes is therefore recomputed from the live state (`parl_vote` uses the engine's `eligibleCards/allowedSides/voteCost`).

## Verification (`cd web && npx tsc --noEmit && npx vitest run test/agents_`)
1. **No leak**: 40 bot games over 1710/1758/1813/long_1710, 3-6 players, solo + two-player Crown, draft setup, random deals injected (peeks, gifts, promise
   transfers); at every 9th step and at each new pending kind, for every seat: observation, decision text and digest are searched for the forbidden set built
   from the state (hidden law/prestige/blackmail names and ids, event-tile ids, rng value, 3 consecutive ids of any deck order, engine key names such as
   `"ext"`). About 10 900 seat views, average 77 forbidden strings each; the detector is itself tested on seeded leaks (law deck, rng, tile id, deck order,
   blackmail of another seat, `"ext"`). Printed card texts that mention other cards ("cannot cancel Letters of Introduction") are exempt; law/prestige names
   that other printed texts also mention are only checked in their quoted form.
2. **Every option reachable**: all 201 fixtures (67 pending kinds) x every seat, and 30 random games (about 11 000 engine options and 247 000 side actions,
   every seat): `encode(option)` exists and `resolve(encode(option))` returns the same action; every fixed choice resolves to an engine option; every
   parametrised choice resolves at its minimum and maximum to an action that `apply()` accepts; every integer of the Chairman/Envoy/trade/vote/dividend ranges;
   synthetic big Armies (piece subsets) and three-firm mergers.
3. **Size** (12 games, 3-6 players, all scenarios): observation + decision text, tokens: p50 3.6k, p90 4.3k, p99 4.8k, max 5.0k (observation p50 3.1k /
   max 4.3k, decision p50 0.5k / max 1.0k). Worst cases are 6-player late turns (family_action, parl_vote). `boardReference()` is about 0.8k tokens, once.
   Cost: `agentObservation` ~0.15 ms, `describeDecision` ~0.1 ms.

## Known gaps / notes for the harness
* Numbering of choices is per call; after a deal rebuild the description from the new state.
* The engine's turn-order information leaks which player holds a card for `cards_*` offers (it asks only holders); `waiting.on` hides the name, but a harness
  that streams `state.pending.player` to every seat would undo it.
* `emergency_merge`, `crown_family_favor` parameters and `crown_cubes_xfer` amounts are single fixed lines as the engine lists them (no free parameter).
* `call_promises` (several calls at once) is not offered; single `call_promise` lines are.
* Token counts are an estimate (`tokenEstimate`, ~3 chars/token for JSON, ~4.3 for prose); real tokenizers will differ by +-20%.
* The rules paragraph ("About this decision") comes from `lib/guide` (`entryFor(kind).text`), truncated to 700 chars; switch it off with `{guide:false}` if the
  persona prompt already contains a playbook.
* Names: players are named by their family name; in Crown games the engine reorders seats after setup so a name may not match its seat number
  ("seat 1 = Player 0"); parameters always use seat numbers, and every line that needs one prints the mapping.

## Adversarial review (see NOTES/agents_verify_view.md)
Changes made after an adversarial pass: canonical key order of `indiaEventStack.composition` (the insertion order spelled out the stack), draft picks of other
seats are not announced in the digest, hidden blackmail names are scrubbed from log lines, player names are sanitised (prompt injection), a peeked card is not
traced to its new holder after a transfer, extra free choices for upkeep / firm dividends / tax returns / promise cubes / `take up to £2` / immature shares,
`indiaEventStack.topTileBackRegion`. Tests: `test/agents_view_adversarial.test.ts`.
