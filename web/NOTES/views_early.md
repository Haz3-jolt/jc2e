# views_early

Files: `src/views/early.tsx` (imports the rest), `early_common.tsx` (Who/Pieces/Fact/Windows), `early_family.tsx`, `early_london.tsx`, `early_hiring.tsx`, `early_setup.tsx`, `src/styles/views_early.css`, `test/early.test.tsx`.

## What is built
* **family_action** — six action cards (cost, what you get, engine-derived "why not" via `viability()` or a "need £X more" line). Marker rule banner ("take it twice"), repeat stage banner, optional extra action (law name + Skip), free bonus writer banner when 4+ offices are vacant. Simple actions are one click; Writer opens a Presidency picker (President, waiting writers; 1 vs 2 writers toggle that picks the matching `presidencies` option), Seek Share opens the Stock Exchange row (price incl. Stock Broker, occupant, "→ share now" prediction from Company Debt). If the engine offers `fromPrize` variants (no pieces in supply) a prize picker shows the VP you give up.
* **london_retire / econ_retire / firms_special_retire** — prize ladder (VP, price with struck-through base when discounts apply, upkeep, window-tax icons, who is already there, why disabled: Lord Highgate / over the special-retirement cap / need £X more). A single "use my discounts / save them" toggle picks the `useDiscounts` option. Skip button explains pensioners return to supply.
* **london_prestige** — Display as cards: spouse (VP, discount, restriction, warnings about what you must trade/discard), enterprise (votes/power/windows/text), blackmail face-down with a Peek button gated by `canSeePrivate(session, chooser)`, Becky Sharp deck-top card, Take/Discard per card.
* **hiring_pick** — office explainer, candidates grouped by pool (officeholders, writers, commanders, officers, OITs), nepotism callout + per-card badge when picking your own family, fatigue carry-over notice.
* **hiring_consent**, **hiring_vote** (tally meters vs shares required, who has voted from `state.ext.hiring.cur`, "elects them" hint), **hiring_fallback** (candidate cards with shares/cash/VP).
* **setup_draft / crown_setup_keep** — setup cards as visual cards listing every item (`SETUP_CARDS`), drafted-so-far, keep-N toggle with confirm (keep 1 = one click).
Every option index is marked `handled` (all controls together cover every engine option), so the generic fallback never shows for these kinds.

## Decisions / notes
* Views call `viability`, `workshopPrice`, `seekSharePrice`, `allowedPrizes`, `discountedCost`, `cannotTakeCard`, `extraDiscounts` from the engine read-only (`new Game(state)` just to satisfy the signature; nothing is mutated). The harness requires the engine module registry to be initialised first (main.tsx imports `engine.js` first).
* The map is not used (no map targets in these kinds).
* Discounts: the engine only enumerates `useDiscounts` true/false (not subsets), so the UI offers one toggle.

## Known gaps
* `econ_retire` and `firms_special_retire` have no sampled fixtures; they share `RetireView` and are covered by a test on `london_retire` states.
* Spouse warnings cover the engine's documented side effects but do not compute exactly which of your shares/enterprises would be forced away.
* The "→ share now" prediction assumes nobody else adds a piece to the right of yours afterwards.
