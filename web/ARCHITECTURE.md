# John Company web client: architecture

A Preact + TypeScript client over the deterministic rules engine in `../engine` (protocol: `../engine/ARCHITECTURE.md`). The look and every design decision: `DESIGN.md`. Agent-facing rules and commands: `../AGENTS.md`.

Run `node web/serve.mjs` (http://localhost:5173; esbuild rebuilds on every request, so just reload). Check with `cd web && npx tsc --noEmit -p .` and `npm run test:fast` (about 17 s); `npm run test:slow` runs the agent, soak and full-game tests.

## Core idea: the UI only ever selects among engine-provided options

`session.options` is `legalActions(state)` for the pending decision; `session.side` is `legalSideActions(state)` (trades, promise calls, blackmail plays). A view renders the options and calls `act(options[i])`; it never builds `{type: ...}` itself. A richer control (a slider, a map click, a piece picker) finds the option whose fields match its state (`options.find((a) => a.type === 'trade_spend' && a.amount === 5)`). The engine enumerates legal combinations, so the UI cannot offer an illegal move, and `components/Decision.tsx` renders every option a view did not mark as handled, so nothing legal is unreachable. One documented exception: the Parliament vote tally sends `{...template, side, cash, cards}`, which the engine validates.

## Screens

- **Menus** (`components/menu/`): title menu, new game, load, settings. Dark tokens from `styles/tokens.css`, styles in `styles/menu.css`.
- **The table** (`components/table/TableShell.tsx`), the only game screen:
  - `Header` (`components/Header.tsx`): the slim top bar and the game menu (`MenuContent`).
  - `Table` and `layers/`: the printed board, with every piece at its board-point anchor (`src/boardLayout.ts`, viewBox 2353x1191).
  - **Where a decision shows** (human seats only):
    - `LiftedCard` + `lift_specs.ts`: a decision about a printed card picks the card up (mode `hold`), or keeps an acting office's card small at the side (mode `aside`).
    - `FrontDecision`: every other decision on wide screens. A front sheet over the dimmed table, or a note at the right edge when the decision is answered on the board. It keeps `<Decision/>` mounted even when hidden, because the view puts the hotspots on the board.
    - `Dock`: on wide screens the log drawer (Guide, Log, Trade, Crown), hidden by default and never showing a decision. On narrow screens it is still the bottom sheet carrying the decision.
  - `Tray`: Parliament below the board (dial, Opposition, the law on the floor, laws in force).
  - `MiniBar` + `MatDock`: the family strip along the bottom; hover or click a chip to raise that family's mat.
  - `Cinema`: replays the last move's beats.
- **Dev pages**: `/?fixture=<kind>-<n>` (one decision, every seat human), `/?gallery` (every decision kind), `/?assets=<prefix>`, `/?pieces`.

## Files

```
src/main.tsx                 entry: menus, the table, dev pages
src/session.ts               THE store: state, options, side, history, undo (replay), autosave, agent/bot runner, viewer and privacy
src/ui.ts                    transient UI state: boardTargets (clickable board things), tabs, modals; useBoardTargets(t)
src/lib/format.ts            names, colours and labels for engine ids (never print raw ids)
src/components/table/        the table screen (above), its layers, the lifted card, the front decision, cinema, drag
src/components/Decision.tsx  renders the pending decision's view plus the unhandled options
src/views/registry.ts        registerView(kind | kinds, view); views/*.tsx register as a side effect (views/index.ts)
src/agents/                  LLM opponents; the server half is in web/serve.mjs (the API key never reaches the browser)
src/styles/                  one CSS file per component; tokens.css (dark tokens), desk.css (in-game chrome), base.css (older shared rules)
fixtures/*.json              sampled engine states per decision kind (regenerate: cd engine && npx tsx scripts/fixtures.ts 500 3)
```

## Decision views

```ts
registerView('ops_chairman_action', ({ state, pending, options, act, viewer }) => ({
  node: <MyView … />,
  handled: [/* indexes into options that this view's controls can trigger */],
}))
```

- `pending.data` has kind-specific hints (see the fixtures and the engine module that creates the pending).
- Views are pure renders of (state, pending, options) plus local `useState`. Mark as `handled` exactly the options your controls trigger; the rest show automatically.
- `useBoardTargets({ orders, regions, zones, anchors, hint })` makes board things clickable. A view that sets targets is shown in the board note, so keep the same options reachable from the view itself (keyboard, small screens).
- A printed-card decision should get a lift spec in `lift_specs.ts`; `test/lift_specs.test.ts` checks every choice maps to a real option.
- Labels come from `lib/format.ts`. Money is £. Explain consequences the rules give (odds, Standing, costs) in plain words. Never show raw ids or JSON.
- Private information: check `canSeePrivate(session.get(), owner)` before showing face-down blackmail or secret firm strategies.

## Styling

Follow `DESIGN.md`: dark only, Libre Caslon Display headings, Source Serif 4 text, 2px radius, brass hairlines, no boxes in boxes, no pills, no all-caps tracked eyebrows, no interpuncts or em dashes in copy. New in-game surfaces use the `desk` class (`styles/desk.css`), which maps the older `base.css` names (`--paper`, `--ink`, `--muted`, `--line`, `--accent`) onto the dark tokens; the board art keeps its own colours.

## Testing

- `test/table_shell.test.tsx`, `test/render.test.tsx` and `test/soak.test.tsx` render `TableShell` for fixtures and for full bot games at every step; keep them green.
- `test/table_truth.test.tsx` checks the board never lies: every quantity drawn matches the state.
- Add focused tests (`test/<area>.test.tsx`, `renderToString` plus string assertions, or pure functions) for anything with logic.
- `window.__jc` exposes `{state, options, side, session, act(a), undo(), startGame(setup), loadFixture(name)}` for scripted checks in the browser.
