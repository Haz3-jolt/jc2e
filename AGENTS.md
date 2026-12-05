# John Company 2e: agent guide

A digital John Company: Second Edition (Cole Wehrle / Wehrlegig Games). A deterministic TypeScript rules engine, a Preact web client drawn with the real print-and-play art, and LLM agent opponents. Non-commercial, CC BY-NC-SA 4.0 (credit the authors, share alike).

## Layout

| path | what |
|---|---|
| `engine/` | Rules engine, no runtime deps. Pure `apply(state, action)`, seeded PRNG, plain-JSON state. Protocol: `engine/ARCHITECTURE.md`. Rule interpretations: `engine/NOTES/`. |
| `web/` | Preact client. Contract: `web/ARCHITECTURE.md`. Design system and every design decision: `web/DESIGN.md` (read before any UI work). |
| `web/src/components/table/` | The one in-game screen: `TableShell.tsx` (board, top bar, Parliament tray, family strip, side panel, lifted card). |
| `web/src/components/menu/` | Title menu, new game, load, settings. |
| `web/src/views/` | One file per decision family; each registers a view for its pending kinds (`views/registry.ts`). |
| `web/src/agents/` | LLM opponents (prompting, tools, negotiation windows, runtime). Server side of the API lives in `web/serve.mjs`. |
| `web/assets/` | Art extracted from the PDFs (`manifest.json` indexes it). Re-extraction scripts: `web/scripts/assets/`. |
| `web/fixtures/` | Sampled engine states, one per decision kind (`<kind>-<n>.json`). |
| `data/verified/`, `docs/text/` | Extracted game data and rulebook text: the source of truth for rules questions. |
| `assests/` (sic, not in git) | The original print-and-play download. |

## Commands

```bash
node web/serve.mjs                       # dev server, http://localhost:5173 (esbuild rebuilds per request: just reload)
cd web && npx tsc --noEmit -p .          # typecheck the client (fast; run after every change)
cd web && npm run test:fast              # UI tests without the agent, soak and full-game ones (~17 s)
cd web && npm run test:slow              # the agent, soak and full-game tests (minutes)
cd web && npx vitest run test/<file>     # one test file
cd engine && npx tsc --noEmit && npx vitest run   # engine typecheck and tests
cd engine && npx tsx scripts/fixtures.ts 500 3    # regenerate web/fixtures
```

Dev URLs: `/?fixture=<kind>-<n>` loads one decision in isolation with every seat human (safe to click through), `/?gallery` lists every decision kind, `/?assets=<prefix>` browses the art.

## How the client works

- The UI only ever selects among engine-provided options. `session.options` is `legalActions(state)` for the pending decision; a view renders them and calls `act(option)`. Never build an action by hand except where the engine documents free-form fields (the Parliament vote tally builds `{...template, side, cash, cards}`, which the engine validates).
- Decisions come to the front. A printed-card decision is a **lifted card** (`components/table/LiftedCard.tsx`; which card and which choices per pending kind in `lift_specs.ts`, checked by `test/lift_specs.test.ts`). Every other decision is shown by `components/table/FrontDecision.tsx`: a sheet over the dimmed table, or a note at the right edge when it is answered on the board. The side panel (`Dock.tsx`) is only the log, hidden by default; on narrow screens it is still the bottom sheet carrying the decision. Details: `web/ARCHITECTURE.md`.
- Board geometry is in board points (`web/src/boardLayout.ts`, viewBox 2353x1191). Pieces are layered in `components/table/layers/`.
- Styles: one CSS file per component under `web/src/styles/`. New screens use the dark tokens (`styles/tokens.css`) and the in-game chrome uses the `desk` class (`styles/desk.css`), which maps the older cream names from `styles/base.css` onto them.

## Owner rules (standing)

- Copy: no interpunct (·) and no em dash in anything a player reads; commas and full stops, sentence case. Everything themed to the era.
- Design: follow `web/DESIGN.md` (principle 7: tight, one thing at a time, no boxes in boxes, no pills, 2px radius, progressive disclosure). Record every design decision in its Decisions log. The owner decides taste: show changes in a design review round before treating them as done.
- Opponents are LLM agents only. Rule bots stay hidden in the UI.
- Test agent play with real models (Sonnet or Haiku), never fakes.
- UI-only work: typecheck, then capture screens with real game data (fixtures) plus the empty states. No full test runs for UI-only changes (`npm run test:fast` when behaviour changed).
- Secrets: the Anthropic key is in the repo-root `.env.local`, read only by `web/serve.mjs` on the server. Never print it, log it or send it to the browser.
- Git: commit or push only when the owner asks. No attribution lines in commit messages or PR bodies.
- In standard mode never press "Start the game" during tests (it spends real agent calls); fixtures are safe.
