# John Company: player-only edition

A free, **unofficial, non-commercial** digital table for *John Company, Second Edition* (Cole Wehrle, Wehrlegig Games), shared under CC BY-NC-SA 4.0 (see `LICENSE.md` and `NOTICE.txt`).
This folder is the whole app: plain static files, no server code, no account, no API key, no tracking, **no network calls while you play**.

## What you can play

- **Pass and play**, 3 to 6 families on one device (a "pass the device" screen hides each player's face-down cards between turns).
- **Solo against the Crown**, or **two people against the Crown** (the Crown automaton from the Crown Handbook), on four difficulties.
- All four scenarios (1710, 1758, 1813, the long 1710 game) and the Draft Variant (standard mode).
- The whole rules engine, the table, the play-by-play of events, revenue and Parliament, the guide, family mats, trades between people, undo, autosave, save files (Menu: Save / Load) and the rules lookup (Ctrl / Cmd-click anything for its rulebook page).

**Not included:** AI opponents (the language-model players and the rule-based bots are not in this edition). Every seat is a person.

## Host it

Any static host works. Upload / serve the *contents of this folder*, with the folder's `index.html` at the page you want.

| Where | How |
|---|---|
| Your own computer | `cd` into this folder and run `python3 -m http.server 8080`, then open <http://localhost:8080/> (or `npx serve .`, or `node scripts/serve_dist.mjs` in the repository). |
| GitHub Pages | Put the contents in a branch / `docs/` folder and enable Pages (the `.nojekyll` file is already here). It works from `https://<you>.github.io/<repo>/`. |
| Netlify, Cloudflare Pages | Drag the folder in. `_headers` keeps `sw.js` and `index.html` always fresh. |
| Any web server | Copy the files. It works from the site root or any sub-folder (every path is relative). HTTPS is needed for installing and offline use (except on `localhost`). |

Opening `index.html` straight from the file system (`file://`) does not work: browsers do not run modules or service workers from files. Use one of the one-liners above.

## Install it as an app

- **Chrome / Edge (desktop and Android):** open the page, then use the *Install* icon in the address bar (or menu: *Install John Company* / *Add to Home screen*).
- **Safari on Mac:** *File > Add to Dock*. **Safari on iPhone / iPad:** *Share > Add to Home Screen*.
- **Firefox on Android:** menu > *Install*. (Firefox on desktop plays it fine but does not install web apps.)

## Play offline

The first visit downloads everything (about 40 MB of art) in the background: a small "Ready to play offline" note appears when it is done. After that the app starts and plays with no connection at all, installed or not.
The two rulebook PDFs (about 12 MB, behind the rules lookup) are saved the first time you open them while online.

## Updates

When you host a new build, the next time the app is opened it downloads the new version in the background and shows **Update ready: Reload**. Ignore it and the new version simply starts the next time you launch the app. Your autosaved game and save files carry over.

## Where your games are

Saved games live in this browser's local storage (this device and browser only). Use *Menu > Save* to keep a file you can load elsewhere.

## Rebuild

From the source repository: `cd web && npm run build:player` (writes `web/dist-player/`), `npm run preview:player` to try it on <http://localhost:5199/>.
