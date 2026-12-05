# John Company 2e rules engine — architecture & contributor contract

Goal: a complete, deterministic, fast TypeScript implementation of the rules of **John Company: Second Edition**
(3-6 players; Crown solo/2p AI comes later). Source of truth for rules:

* Rulebook text: `docs/text/John_Company_Rules.txt` (page markers `=== PAGE n ===`). Page images: `/private/tmp/claude-501/jc2e/img/rules_p*.png` may exist; you can re-render any PDF page with PyMuPDF
  (`/private/tmp/claude-501/jc2e/venv/bin/python -I -W ignore`, `pymupdf.open('assests/Rulebooks/John Company Rules.pdf')[page-1].get_pixmap(dpi=130).save(...)`).
* Card text: `docs/text/asset_John_Company_Cards_(Bridge,_Fronts).txt`; normalised data: `engine/src/data/` (loaders) and `engine/src/data/json/*.json`.
* Player aid: `docs/text/John_Company_Player_Aid_(Front_and_Back).txt`.
* If the rulebook is ambiguous, pick the most plausible reading, implement it, and record it in `engine/NOTES/<module>.md`
  (assumptions + open questions). Never silently invent rules.

## Layout
```
engine/src/
  types.ts        GameState & protocol types (plain JSON only!)
  game.ts         Game: mutable working copy used while applying ONE action (rng, log, pend, goto)
  engine.ts       newGame / apply / legalActions / legalSideActions; the run() loop
  protocol.ts     PendingHandler, PhaseModule, SideHandler, OpUnit interfaces
  setup.ts        createInitialState (done)
  data/index.ts   typed data (map, tiles, laws, cards, offices, scenarios, tracks)
  mech/           shared mechanics (cash, pieces, offices, dice, company tracks, regions/orders/cascade, armies, ships, scoring queries)
  phases/         one module per phase (+ flow.ts sequencing, hooks.ts, contracts.ts)
  ops/            Company Operation units (chairman, director, shipping, military, presidency, china)
engine/test/      vitest tests    engine/scripts/fuzz.ts   random-play harness    engine/NOTES/  per-module notes
```

## How the engine works
* `GameState` is plain JSON (no Map/Set/class/Date/functions). `apply(state, action)` structuredClone()s it, wraps it in a `Game`,
  runs a handler, then `run()` loops `PhaseModule.advance(g)` until a decision is **pending** or the game is over.
* `s.phase` / `s.step` / `s.ctx` = the position in the state machine. `g.goto(phase, step, ctx)` / `g.step(step, ctx?)` move it. Scratch data for the current step lives in `s.ctx`;
  anything that must survive a phase boundary lives in `s.ext.<yourModule>` (plain JSON) or a proper typed field in `types.ts` (add optional fields only; keep edits tiny).
* A decision = `g.pend(kind, player|null, prompt, data)`. The engine stores it in `s.pending`. Each pending `kind` (globally unique; prefix with your module, e.g. `hiring_choose`) has a
  `PendingHandler { options(g,p): Action[]; apply(g,p,a) }` registered in your module's `handlers` map. `engine.apply` verifies `action.player === pending.player`, clears `s.pending`, calls `apply`, then `run()`.
* **options() must list every legal action** (it is what UIs and the fuzz harness use). For huge spaces (e.g. numeric amounts) list a representative set (all values if ≤ ~30, else min/max/some middle ones),
  but `apply` must accept every action that is legal by the rules. **options() must never return an action that `apply` rejects, and must return ≥1 action whenever the decision is pending**
  (include an explicit `{type:'pass'}`/skip when the player may decline; if a decision has exactly one legal answer, still offer it — or better, resolve it automatically in `advance` and never pend).
* `apply` validates with `assert(cond, msg)` / `illegal(msg)` (throws `IllegalAction`; the state is untouched because the engine works on a clone).
* Determinism: ALL randomness through `g.rand()/g.d6()/g.rollDice(n)/g.shuffle()`; never `Math.random`, never iteration-order-dependent code on unordered data. Same seed + same actions ⇒ same game.
* **Side actions** (`SIDE_HANDLERS`, file `phases/side.ts`): actions legal at any time (trades, promise calls, playing blackmail cards). They do not touch `s.pending`.
* `OpUnit`s (`ops/*`): the Company Operation phase (`phases/operation.ts`) calls `unit.advance(g)` for each office/Presidency in ribbon order; unit scratch state is `g.s.ctx.sub` (reset between units).
  `advance` returns true when the unit is finished; it may `pend()` and return false; it is called again after the answer.
* Use `g.log(text)` for anything a player should see (dice results, payments, effects). Keep it short and informative.
* Piece accounting: each player has 18 family pieces. Their supply is derived (`mech/basic.ts supply()`); never store it. The Chairman's piece IS the share in the Chairman slot
  (`s.chairman`, `s.chairmanShare`); other Company shares are `s.court[]` entries (owner ids). When you place a piece use `ensurePiece(g,p)` / `availablePieces()`; check availability **before** mutating.
* Money: family cash is `players[p].cash`; office treasuries are `s.offices[o].treasury` (only offices with `OFFICE_DEFS[o].hasTreasury`); Company Balance is `s.company.balance`. "Pay the bank" = just subtract.
* Invariants (`src/invariants.ts`) are checked after every action by the fuzz harness: add new ones when you introduce structure that must always hold.

## Shared mechanics you should reuse (do not re-implement)
`mech/basic.ts` pay/gain/transferCash/addVp, piecesOnBoard/supply/availablePieces/ensurePiece, sharesOf/totalShares/companyIsWeak, holderOf/vacantOffices/vacate/appoint, rollCheck (success=lowest die 1-2, failure 3-4,
catastrophe 5-6), failCompany/adjustStanding/addBalance/advanceDebt/addTreasury.
`mech/world.ts` isSovereign/isDominated/capitalOf/empireMembers/empireStrength/towerOf/addTowerLevel/addUnrest, orders (closeOrderById, closeNorthernmost, cascade, openAllOrders), armies, ships.
`mech/scoring.ts` enterprisesOf/powerOf/enterpriseVotes/enterpriseWindows/fittedShipsOf. `data/index.ts` for all printed values. If you need a new shared helper, add it to the relevant `mech/*.ts` file **append-only** (do not change existing signatures)
or keep it private to your module.

## Data semantics worth knowing
* Event tiles (`EVENT_TILES`): `type/modifier/windfall/shape` are printed on the tile's event side; `region` is the picture on its face-down side. When a tile T is flipped from the top of the stack, the event
  happens in the region pictured on the NEW top tile of the stack (rules p28: "this card is now the top tile"). The Elephant's March uses the region pictured on the top of the stack and the SHAPE of the tile just resolved (rules p30).
  Foreign Invasion redirect uses the circle. If the stack is empty when a location is needed, reshuffle the discards (excluding tiles being resolved) — record in NOTES.
* Region state: `tower` levels, `flag` (capital|dominated by capital), `controlled` (Company), `unrest`, `loot` ('loot' = £ side up, 'controlled' = token on a Presidency, 'spent' = loot side face down). A region has a dome iff it is not Company-controlled.
  Loot token £ values are `REGION_DEFS[r].lootValue` (per-region config).
* Governor Offices exist (`inPlay`) for each Company-controlled region while no Governor General exists; Governor General replaces Director of Trade (the DoT office stays but `inPlay=false` once GG exists).
* Alliances (`ALLIANCES`) sit in Army boxes with `exhausted: true` until purchased by the Commander (`exhausted:false`); Refresh makes them exhausted again.
* Orders: `s.orders[id] = {closed, filled, writer}`. `ORDER_NEIGHBORS` = dotted links. `HOME_PORT[pres]`.
* Policy dial: `DIAL[i] = {consequence, windowTax, target}`; `s.parliament.dial`; a law's bottom icon is `LawDef.target` (match first dial space with that target) or `LawDef.label` (match first dial space with that consequence).
* Scenarios: `SCENARIOS`; `s.config.scenario`; `s.finalTurn`; deregulation = `s.company.deregulated`.

## Module ownership (edit only your files; read others)
| module | files | rules |
|---|---|---|
| hiring | `phases/hiring.ts` | p14-16 |
| ops-core | `ops/chairman.ts director.ts shipping.ts military.ts china.ts` | p17-19, p25-26 |
| presidency | `ops/presidency.ts` (+ new `ops/trade.ts` etc.) | p20-24, p40-41 (firm trading) |
| econ | `phases/bonuses.ts revenue.ts upkeep.ts final.ts` | p27, p36, p9 |
| events | `phases/events.ts` (+ `phases/events_*.ts`) | p28-33 |
| parliament | `phases/parliament.ts` (+ `phases/laws.ts`) incl. special session | p34-36 |
| firms | `phases/firms.ts`, `phases/firms_revenue.ts` | p37-42 |
| cards | `phases/side.ts`, `phases/hooks.ts` (+ `phases/cards_*.ts`) | p8, p12 + all card texts |
Already done (extend carefully if you must): `setup.ts`, `phases/london.ts`, `phases/family.ts`, `phases/flow.ts`, `mech/*`, `data/index.ts`.

## Cross-module contracts (`phases/contracts.ts`)
Defaults are no-ops; the owner replaces the body: `firmRevenueAdvance` (firms), `beginHire/hireActive` (hiring), `enactGovernorGeneral` (parliament), `createChinaOffice` (ops-core),
`loseRegion` (events). Hooks in `phases/hooks.ts` (owner: cards) for spouse restrictions etc. If you need something from another module that does not exist, add a clearly named function with a safe default to
`phases/contracts.ts` (append-only), call it, and mention it in NOTES so the owner implements it.

## Testing
* `cd engine && npx tsc --noEmit` — typecheck (other modules may be mid-edit; filter to your files: `npx tsc --noEmit 2>&1 | grep -E 'your/file'`).
* `npx vitest run test/<yourmodule>.test.ts` — write focused tests that build a state with `newGame()` and then edit the plain-JSON state directly to set up the situation, call handlers through `apply()`.
  Test the exact worked examples printed in the rulebook (they are the best oracles) plus edge cases.
* `npx tsx scripts/fuzz.ts 60 all 1` — random full games (invariants + no dead ends). Run it before you finish; if failures are in another module's pending kinds, report them in NOTES rather than fixing them.
  A fuzz failure inside your module is a bug you must fix (illegal option offered, dead end, thrown error, invariant break).

## Crown (solo / two-player automaton)
`GameConfig.crown` games add `s.crown` (see `src/crown/`, `NOTES/crown.md` 'API'): the engine resolves every pending decision addressed to the Crown seat itself
(favor window -> `CROWN_POLICY[kind]` -> generic fallback), so modules just `g.pend(kind, crownSeat, ...)` like for any player. Seats: `players` counts the Crown; the Crown is always the last seat id.
