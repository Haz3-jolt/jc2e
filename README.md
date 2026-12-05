# John Company 2e: digital rules engine and client

A complete, deterministic TypeScript implementation of the rules of **John Company: Second Edition**
(Cole Wehrle / Wehrlegig Games), built from the print-and-play files in `assests/`.
The source material is licensed **CC BY-NC-SA 4.0**: keep this project non-commercial, credit the authors, share alike.

## Layout
| path | what |
|---|---|
| `engine/` | The rules engine (TypeScript, no runtime dependencies). `engine/ARCHITECTURE.md` explains the protocol. |
| `web/` | Browser client (Preact + TypeScript; bundles the engine with esbuild on request). `web/ARCHITECTURE.md` is the UI contract. |
| `data/verified/` | Machine-extracted game data (map, tiles, setup cards, laws, Crown tables) + `data/SPOTCHECK.md` (what was verified by hand). |
| `docs/text/` | Text extracted from the rulebook, handbook and card PDFs (source of truth for rules questions). |
| `assests/` | The original print-and-play files (unzipped). |

## Run it
```bash
cd engine
pnpm install                  # first time
npx vitest run                # tests (rules, conformance, robustness)
npx tsc --noEmit              # typecheck
npx tsx scripts/fuzz.ts 200 all 1     # random full games with invariants after every action (add --side for trades)
npx tsx scripts/sim.ts ...    # bot-vs-bot statistics
npx tsx scripts/narrate.ts 1710 4 3   # readable turn-by-turn narrative of a bot game
npx tsx scripts/bench.ts      # performance
cd ..
node web/serve.mjs            # http://localhost:5173  (hot-seat playtest UI; use the "Bot" buttons for AI seats)
```

## The web client
`node web/serve.mjs` → http://localhost:5173. Set up a game (scenario; standard, solo or two players against the Crown; people and/or bots; families; draft variant),
play with undo, autosave, save/load files and hot-seat privacy shields. Dev helpers: `/?gallery` (every decision kind), `/?fixture=<kind>-1.json`
(one decision in isolation; regenerate with `cd engine && npx tsx scripts/fixtures.ts 500 3`), `/?assets=<prefix>` (browse the extracted art).
`cd web && npx tsc --noEmit && npx vitest run` runs the UI tests (every decision kind and every step of full games render without errors).

### Real game art
The client shows the actual card faces, tokens, coins, event tiles, family boards, dial wheel and board sections, extracted from the print-and-play PDFs by the scripts
in `web/scripts/assets/` (PyMuPDF + Pillow; outputs in `web/assets/`, merged into `web/assets/manifest.json` by `node web/scripts/build-assets.mjs`; notes in `web/NOTES/assets_*.md`).
Art © Wehrlegig Games / Cole Wehrle and the credited artists; used here under CC BY-NC-SA 4.0 for non-commercial purposes.

## Player-only build (installable app, no AI opponents)
`cd web && npm run build:player` writes `web/dist-player/`: one static folder (PWA, about 48 MB with the art and the two rulebook PDFs) that any static host can serve and that installs as an app and then plays offline.
It has no LLM agents, no API proxy or key, no rule bots and no network calls while you play: every seat is a person (pass and play with the privacy screen, 3-6 families), or you play solo / two people against the Crown automaton.
`npm run preview:player` serves it on http://localhost:5199/ (`--prefix /johncompany/` to check a sub-path). The dev client above is unchanged. How it is built (compile-time `PLAYER_ONLY` flag, esbuild stub plugin, service worker, verification): `web/NOTES/player_only.md`.
The app has an "About & credits" screen; the folder carries `README.md` (hosting, install, offline), `LICENSE.md` and `NOTICE.txt`. Free and non-commercial only (CC BY-NC-SA 4.0).

## Using the engine
```ts
import { newGame, apply, legalActions, legalSideActions, isOver } from './engine/src/index.js'
let s = newGame({ scenario: '1710', players: 4, seed: 1 })   // scenarios: '1710' | '1758' | '1813' | 'long_1710'
while (!isOver(s)) {
  const options = legalActions(s)          // every legal action for the pending decision (s.pending: who/what)
  s = apply(s, options[0]!).state          // pure: returns a new state (plain JSON) + log lines
}
```
State is plain JSON; the engine is deterministic (seeded PRNG in the state), so games can be saved, replayed and diffed.
Players may negotiate at any time through *side actions* (`legalSideActions`): cash/enterprise/share/promise transfers, promise calls, blackmail plays.

## Solo and two-player (the Crown)
```ts
newGame({ scenario: '1710', players: 2, crown: true, difficulty: 'normal', seed: 1 })  // solo: you + the Crown
newGame({ scenario: '1710', players: 3, crown: true, difficulty: 'hard',   seed: 1 })  // two humans + the Crown
```
`players` counts the Crown. The Crown follows the Crown Handbook exactly (climate, AI cards, per-climate priority lists); its decisions never
reach `legalActions`. Before a Crown decision the engine may open a *favor window* (`crown_favor` pending): spend or earn promise cubes to
steer it. In the browser client pick **Mode → Solo vs Crown**.

## Status
All nine phases, all 26 laws, all prestige/blackmail/promise cards, firms (Deregulation), the four scenarios, the Draft Variant and the
solo/2-player Crown (all difficulties) are implemented. ~2,000 tests (rules conformance per rulebook sentence, robustness, replay/determinism),
random-play fuzzing (plain, with trades, solo, two-player) and a rules audit bot all pass. See `engine/NOTES/*.md` for each module's
interpretations and open questions (notably `conformance_*.md`, `integration.md`, `crown.md`).
Not done: the in-game decision views are mid-redesign (see `web/DESIGN.md`), and rules-level AI beyond the heuristic bot in `engine/src/bot.ts` (the opponents are LLM agents).
