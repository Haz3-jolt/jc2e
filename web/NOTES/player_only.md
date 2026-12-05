# player_only: the installable, player-only static build (no agents, no API, no network)

Deliverable: `web/dist-player/`, one static folder (PWA: installable, works offline after the first load). Humans only (pass and play with the privacy shield) plus solo / two people against the Crown automaton (the game's own rules, kept).
Public, free, NON-COMMERCIAL, CC BY-NC-SA 4.0 (credits + licence inside the app and in the folder). The dev app at `node web/serve.mjs` is unchanged (flag off).

## Commands
```
cd web
npm run build:player        # node scripts/build_static.mjs  -> web/dist-player/ (about 1 s)
npm run preview:player      # node scripts/serve_dist.mjs [dir] [--port 5199] [--prefix /johncompany/]  (MIME types, no-cache sw.js, byte ranges for the PDF viewer)
node scripts/make_pwa_icons.mjs   # only to regenerate web/pwa/icons/* from assets/icons/icon_eic_seal.webp (needs dwebp); outputs are committed
```

## How the agents are kept out (one seam, no sprinkled conditionals)
* `src/lib/flags.ts` `PLAYER_ONLY` = `globalThis.__PLAYER_ONLY__ === true`; esbuild `define`s `globalThis.__PLAYER_ONLY__ = true` (scripts/player_plugin.mjs). Undefined everywhere else (dev server, vitest): false.
* `scripts/player_plugin.mjs` is an esbuild plugin that redirects every import resolving to agent code to a stand-in in `src/agents/stub/` (same exported names, no behaviour):
  anything under `src/agents/` (a real file WITHOUT a stub fails the build: "agent module ... has no stub"), `AgentBits`, `AgentSetup`, `TableTalkSetting` (unreachable), `PaceBar`, `table/ChatPanel`, `table/ChatPopover`, `table/chat_state`,
  `engine/src/bot.ts` (the rule bot: only the bot runner used it), `cinema_dev.ts` and the three developer galleries. The map is `STUBBED` in the plugin.
* **When you add an export to one of those real modules that non-agent code imports, add it to the stub too** (the player build, and test/player_only_build.test.ts, fail with "No matching export" otherwise).
* The few real conditionals (all `PLAYER_ONLY`): `session.ts` (`defaultSetup` = four people; `kindsFor` turns any bot/agent seat of a loaded dev save into a person), `Setup.tsx` (no Person/Agent switch, new seats are people, About button, `<Modals/>`),
  `Header.tsx` MenuContent (no Pace row, no "show everyone's cards", About & credits), `main.tsx` (developer URL params ignored, no classic view, `registerPwa()`, drops `__jc.botUntil` / `loadFixture`).
* What the player sees: Setup has only people (standard 3-6 pass and play, solo vs Crown, two people vs Crown, scenarios, draft variant); no Chat button / strip preview / popover; the top bar's playback group is only the Playback popover (camera, replay, frame decision; the speed / pause rows hide themselves when no seat is a bot);
  no Step | Auto, no Confirm stop, no cost / API rows, no thinking dots, no Debrief. Trading between people stays in the dock's Trade tab (Negotiation). The Crown plays itself through the engine (not a "bot" seat).
* Bundle check (test + manual): no `anthropic`, `claude-sonnet`, `claude-haiku`, `api/llm`, `RULES_DIGEST`, `x-api-key`, `fake_model` in `dist-player/app/*`; metafile inputs contain no `src/agents/*` except `stub/`, no `engine/src/bot.ts`.
  (`agents.css` still ships because GameOver.tsx imports it: a few unused `.ag-*` rules, no strings of interest.)

## Base-aware URLs
`lib/assets.ts` `assetPath(rel)` is the one place that knows where `assets/` lives: `/assets/<rel>` in dev, and in the player build an ABSOLUTE URL made from `document.baseURI` (`<page dir>/assets/<rel>`), so inline `url()` custom properties (piece masks) resolve the same way
as `<img src>`. All former literal `/assets/...` sites use it (boardLayout TABLE_IMG, mapLayout, DialWheel, Pieces, TrackStrip, TablePieces `pieceUrl`, CardViewer, MapGlyphs, CardParts, Art, mat_pieces, families `familyUrl`, rules `pdfHref`, the manifest fetch).
Everything else in `index.html` / manifest / sw.js is relative. Proven from `http://localhost:5198/johncompany/`.

## Output (`web/dist-player/`)
`index.html` (CSP meta: `default-src 'self'`, `connect-src 'self'`: the browser itself refuses any other host; theme-color light/dark; icons; modulepreload), `manifest.webmanifest` (standalone, `start_url ./`, `scope ./`, 192 / 512 / maskable), `sw.js`, `favicon.ico`, `icons/`,
`app/main-<hash>.js|css` (minified ESM, splitting on: only a tiny stub chunk exists because the app has no real lazy boundary), `assets/` (the manifest + all webp + `map.jpg` + the two rulebook PDFs), `README.md`, `LICENSE.md`, `NOTICE.txt`, `_headers` (Netlify), `.nojekyll`.
Not shipped: `manifest.*.json` part files, fixtures, the dev galleries, scripts.
**Assets are not pruned**: every file is referenced by the manifest or derived from it (`cards/t`, `tiles/t` thumbnails, `pieces/` via `pieceUrl`, `map.jpg`, PDFs) and keys are built dynamically (`cardKey`, `tokenKey`, ...), so a static "unused" test would be unsafe. Size is 48.4 MB (PDFs 12.4 MB), well under the 80 MB target.

## Service worker (`player/sw.template.js`, filled in by the build)
Precache = every file except the PDFs (1055 files, 35.9 MB), versioned cache `jc-app-<content hash>`, 8 parallel fetches with `cache: 'reload'`; cache-first `fetch` (navigations get the cached `index.html`); the two rulebook PDFs go to `jc-runtime-v1` on first open (full 200 even for range requests; a friendly 503 text if never opened and offline);
`activate` deletes older `jc-app-*` caches and claims clients; **no skipWaiting**: a new version waits and takes over on the next launch, or when the player taps Reload in the toast (`lib/pwa.ts`, plain DOM pill centred under the top bar, outside the HUD zones, `styles/pwa.css`).
"Ready to play offline" shows once after the first install. `window.__pwa` has the state (supported, registered, offlineReady, updateReady, error). Registered with a relative `sw.js`, scope `./`.

## Verification (real Chromium for Testing via playwright-core + the Browser pane; scripts were throw-away in the session scratchpad)
* hot-seat 3 people: Setup (4 seat cards, no Agent/Bot text), Start, pass-the-device shield, 130-155 random legal actions through all phases (placement, decisions, Parliament, revenue, events cinema), Undo, play to game over, autosave resume after reload (same action count), Menu Save (download) / Load (file input) round trip;
  solo vs Crown (67-250 actions); Ctrl/Cmd lookup popover + PDF link `assets/rules/John_Company_Rules.pdf#page=18` (200 application/pdf).
* network: 1344 requests during play, 0 outside the origin, 0 `/api/*`, 0 `/fixtures`; no console errors or CSP violations.
* offline: after the SW installed (1055 entries) the static server was KILLED; reload rendered the Setup, a solo game played 61-77 actions, 111/111 images decoded, 0 failed requests; same at `/johncompany/`. Crown Handbook PDF served from the runtime cache; the never-opened Rules PDF gives the 503 note.
* update: changing `VERSION` in `sw.js` -> "Update ready. Reload" toast (y = 52 px, under the bar) -> Reload -> new SW controls, old cache deleted.
* manifest + icons all 200; `display standalone`; `window` 390x844 and 768x1024: no sideways scroll, `__hudAudit()` reports no problems.
* note: the Browser pane (Electron) cannot register service workers ("unknown error when fetching the script"), and it is a background page (animations stall, so the cinema looks frozen there); SW / offline were therefore checked in Chromium for Testing.

## Gaps
* No Lighthouse run (not installed); the install criteria were checked by hand (manifest, icons, HTTPS-or-localhost, SW with fetch handler).
* iOS Safari "Add to Home Screen" and a real touch device were not tested; the SW needs HTTPS off localhost.
* The first visit downloads ~36 MB for offline use (no "lite" tier). The icons are the 200 px EIC seal scaled up (soft at 512).
* A save from the dev build that has agent / bot seats loads with all seats as people (their agent memory and chat are ignored).
* `agents.css` and a few unreferenced board crops ship; `Shell` (`?classic`) is unreachable but not tree-shaken (it shares modules).
