# John Company 2e

A digital edition of **John Company: Second Edition** by Cole Wehrle (Wehrlegig Games), playable in the browser against AI opponents driven by Claude.
It has a complete, deterministic rules engine and a client drawn with the game's own print-and-play art, and every family at the table can be a large language model that bargains, trades favours and votes like a player.

This is an unofficial, non-commercial fan adaptation under the game's CC BY-NC-SA 4.0 licence. If you like it, buy the game.

![The title menu](docs/screenshots/title-menu.jpg)

## What it looks like

**Choosing a scenario.** The map glides to where the Company begins, with that scenario's opening pieces on it: closed orders, towers at their levels, Company control.

![The scenario picker](docs/screenshots/scenario-picker.jpg)

**The table.** The full board as printed: India with its orders and armies, the Presidencies and offices along the ribbon, the London Season and the Court of Directors. Families sit along the bottom. What the other players just did slides in at the left edge.

![The table during a game](docs/screenshots/table.jpg)

**Deciding.** When the game needs your answer, the card in question is lifted to the front with your choices beside it. "Look at the board" (Esc) lets you check the table before you commit.

![A Parliament vote](docs/screenshots/decision.jpg)

## Features

- **The whole game.** All nine phases, all 26 laws, every prestige, blackmail and promise card, firms and Deregulation, the four scenarios (1710, 1758, 1813, Long 1710), the Draft Variant, and the solo and two-player Crown at every difficulty.
- **AI opponents.** The other families are played by Claude (Sonnet or Haiku). They read the table, negotiate in chat, make and call promises, and trade cash, shares and favours at any moment, as the rules allow.
- **The real art.** Cards, tokens, coins, event tiles, family boards and the board itself, extracted from the print-and-play files.
- **Deterministic engine.** State is plain JSON with a seeded random generator, so games save, load, replay and diff exactly. The client only ever chooses among the actions the engine offers.
- **Against the Crown.** Solo, or two players, against the Crown automaton from the Crown Handbook. The player-only build adds pass and play for three to six people on one device, with a privacy screen between turns.
- **Undo, autosave, and save files** you can load later.

## Run it

You need Node 20 or later and pnpm.

```bash
git clone https://github.com/Haz3-jolt/jc2e.git
cd jc2e
(cd engine && pnpm install)
(cd web && pnpm install)
```

For AI opponents, put an Anthropic API key in `.env.local` at the repository root. It is read only by the local server and never sent to the browser.

```bash
echo "ANTHROPIC_API_KEY=your-key-here" > .env.local
```

Then start the server and open http://localhost:5173.

```bash
node web/serve.mjs
```

The client is rebuilt on every request, so after a change you only reload the page. Without a key, solo and two-player games against the Crown still work.

### Player-only build

`cd web && npm run build:player` writes a static, installable web app to `web/dist-player/` that plays offline. It has no AI opponents and makes no network calls: every seat is a person, or you play against the Crown. See `web/NOTES/player_only.md`.

## Using the engine on its own

```ts
import { newGame, apply, legalActions, isOver } from './engine/src/index.js'

let s = newGame({ scenario: '1710', players: 4, seed: 1 })
while (!isOver(s)) {
  const options = legalActions(s)   // every legal action for the pending decision
  s = apply(s, options[0]!).state   // pure: returns a new state and its log lines
}
```

Players can also negotiate at any time through side actions (`legalSideActions`): transfers of cash, enterprises, shares and promises, promise calls and blackmail. For the Crown, pass `crown: true` and a `difficulty`; `players` counts the Crown.

## Repository

| Path | What |
|---|---|
| `engine/` | The rules engine. TypeScript, no runtime dependencies. Protocol in `engine/ARCHITECTURE.md`, rule interpretations in `engine/NOTES/`. |
| `web/` | The Preact client, the AI opponents (`web/src/agents/`) and the local server (`web/serve.mjs`). UI contract in `web/ARCHITECTURE.md`, design system and decisions in `web/DESIGN.md`. |
| `web/assets/` | Art extracted from the print-and-play PDFs, indexed by `manifest.json`. Extraction scripts in `web/scripts/assets/`. |
| `data/verified/` | Game data extracted from the components and checked by hand. |
| `docs/text/` | Text of the rulebook, Crown handbook and cards: the source of truth for rules questions. |

## Tests

```bash
cd engine && npx tsc --noEmit && npx vitest run   # engine: rules conformance, robustness, replay
cd web && npx tsc --noEmit -p . && npm run test:fast   # client, about 20 seconds
cd web && npm run test:slow   # AI opponents, soak and full-game tests (minutes, uses the API)
```

Around 2,000 engine tests check the rules sentence by sentence, alongside random-play fuzzing with invariants after every action. Development helpers in the browser: `/?gallery` lists every decision, `/?fixture=<kind>-1` opens one decision in isolation, `/?assets=<prefix>` browses the art.

## Credits and licence

John Company: Second Edition is designed by Cole Wehrle and published by Wehrlegig Games. The card, board and token art comes from the official print-and-play files; the art belongs to Wehrlegig Games, Cole Wehrle and the credited artists, and is used here under CC BY-NC-SA 4.0.

This project is not affiliated with or endorsed by Wehrlegig Games. It is free and non-commercial, and it is shared under the same licence, CC BY-NC-SA 4.0: credit the authors, do not sell it, and share changes alike.
