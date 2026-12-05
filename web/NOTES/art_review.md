# Art review (task: polish_review)

Reviewer/integrator notes. PASS 1 = audit of the UI before the art agents landed + the global restyle (my files). PASS 2 (bottom of file) = re-audit after the others landed, cross-cutting fixes and fix requests for other people's files.

## PASS 1 audit (prioritised) at 1440 and 390, light and dark

### P0: reads as generic UI instead of the printed game
1. **Emoji used as UI glyphs everywhere** (DOM scan found ~50 distinct ones): map badges (`pn-ico`, `dglyph`: hat/shield/anchor/cog), family-action icons (`fa-ico` writer/officer/shares/ship/workshop/luxury), enterprise tiles (`et-ico`, `et-pow`), office tags (`🖋`), `cc-ico` (card chips), `army-str`/`ally-str` (crossed swords), log icons (`log-ic`), Callout `icon=` props in ~20 views (⚠ ⛵ 🎖 🏛 ✉ 📜 🎩 💡 ⛓ ...), dice font glyphs. Real replacements exist: `icons/icon_*` (anchor, cog, top_hat, heart_shield, writer, officer, commander, vote, export, trophy, unrest_cube, policy_*), coins, tokens.
2. **Cards were drawn as HTML boxes** (`.cface`, `.fcc-card`, `.ev-face`, promise cards, law cards) with gradients and 12px radii instead of the real faces (`cards/*`, `tiles/*`). The real faces must be the primary representation, click to zoom.
3. **Tracks, dial and power tree redrawn in CSS/SVG** although `board/track_*`, `board/power_tree`, `mats/pm_dial_wheel`+`pm_dial_arm`, `board/prize_*` carry `centers` for exact overlays.
4. **Money as bare `£n` text** in treasuries, costs and sliders: use `<Money/>` (now real coins) and `MoneyStack`.

### P1: "AI dashboard" chrome
5. Rounded-pill chips/badges: `co-pill`, `subribbon li`, `.mpc`, `.ally`, `.dlg`, `.mat-turn`, `.fcc-climate`, `.log-fam`, `.board-hint`, odds/meter bars (99px). A printed ledger uses square boxed labels and flat hairline bars.
6. Gradients and glows: `body` radial brass glow, `.cface`/`.fcc-card`/`.ev-face` linear gradients, `.pips .cur` box-shadow ring, `.decision` glow ring, `backdrop-filter: blur` on the topbar, `.choice.on`/`.choicecard.on` 2px translucent halo, `.mat.active` halo. (Global ones fixed, see below.)
7. Heavy elevation (`--shadow` 18px soft blur on every panel). Replaced by hairline double-rule frames.
8. Radius 8-14px everywhere (`--radius: 10px`, modals 14px, shield 16px): the printed look is nearly square (2-3px).
9. Sans body copy at 14px made the whole client look like a SaaS dashboard; headings were the only serif. Body is now the Palatino/Georgia stack with lining tabular numerals; small-caps labels carry the structure.

### P1: layout
10. Middle column ended right below the map with a large void while the left column was 3 screens tall: **the map is now sticky** (and scaled so it never exceeds the window height), decision column stays sticky with its own scroll, the left column (Company + families) scrolls past it.
11. Mobile order was decision -> log -> board: the log (very long) sat between the decision and the map. Now decision, map, log/trade tabs, Company and families. Header is not sticky on phones (it used 110px of 844).
12. `.col-right` overlapped the left column between 760 and 1100px (sticky + 3 columns); now static below 1150.
13. Sticky offsets were hard-coded (58px); `--topbar-h` is now measured from the real header (Shell.tsx `useTopbarHeight`).

### P2: consistency
14. Dark mode: printed icons are black ink on transparent and vanished on the dark panels; flat boards/tracks are light rectangles. Fixed globally with a parchment tile behind `/icons/` and flat `board/track_*|phase_*|power_tree` images in dark mode (`--art-paper`), plus `.on-paper` / `.art-frame` utilities for any art block that should sit on parchment in both themes.
15. Focus/hover were inconsistent (some buttons translateY on active, some halo rings). Now: hover = oxblood hairline + 6% oxblood wash, active = 12% wash, selected = 1px inset oxblood, focus = 2px oxblood outline everywhere.
16. Type scale was ad hoc (10/11/12/12.5/13/14/15/16/17/22). Tokens `--fs-xs/sm/md/lg/xl` (11/12/15/17/22) and a `.caps` small-caps label class; use them.
17. Contrast: `--muted` on `--paper` was 4.1:1 (light) -> now 5.2:1; borders get a stronger `--line-2`/`--rule` tier.
18. Dead CSS: ~25 `.map .o-*/.r-*/.z-*/.e-*` rules in base.css (board.css has its own) removed.

## What I changed (my files)
- `styles/base.css`: full token layer (surfaces, ink, accent, `--art-paper`, spacing `--s1..s6`, type `--fs-*`, radii 2/3px, `--lift` = contact shadow for printed art), ledger chrome (double-rule panels, double-rule header, small-caps ribbon/tabs/section titles), flat controls, global art treatment (`.art` contact shadow that follows the alpha cut-out; no gloss), dark-mode parchment backing for icons/strips, new layout (sticky board, sticky decision, phone order, `--topbar-h`).
- `styles/ui.css`, `components/ui.tsx`: dice drawn as bone-faced SVG dice (no font glyphs), Callout shows a printed icon (or nothing) instead of emoji and carries its tone as a heavy left rule, flat odds/meter bars, `.choicecard`/`.vsection` restyled.
- `components/Shell.tsx`: `decision-slot` / `side-slot` wrappers (phone reordering), measured header height.

## Conventions for everyone (use these, do not re-invent)
- Printed art on a surface: `<div class="art-frame">` or `.on-paper` (parchment in both themes).
- Cards at reading size: `<CardArt id=... width=...>` + click opens the card modal. Tokens: `<Token/>`. Money: `<Money/>`/`<MoneyStack/>`. Icons: `<Icon name=.../>` (inline icon in dark mode automatically gets a parchment tile; add class `icon-bare` to opt out).
- Labels: `.caps` or `font-variant-caps: all-small-caps; letter-spacing: .1em`. Radius: 2-3px (`var(--radius)`, `var(--radius-sm)`); `border-radius: 99px` only for real round things (dots, coins, tokens).
- No `box-shadow` blur > 2px, no gradients (except hatch patterns that mean something, e.g. the lined track spaces), no `backdrop-filter`.

---

# PASS 2 (after the other engineers landed: cards, dial/tracks, map/tokens, mats/families, negotiation/log/help)

Re-audited at 1440x900, 1280x760, 820, 390; light and dark; every decision kind via the fixtures (scripted scans, see "Checks") plus a hand-played game (setup -> bots -> Hiring/Operation) and an all-bot game to Game Over in the browser.

## Verdict
The client now reads as the printed game: real cards (zoomable viewer), coins, tokens, board strips, dial wheel, family nameplates, phase badges, prize paintings; the chrome is hairline rules and small caps. Remaining slop is small and listed below.

## What I changed in pass 2 (my files unless noted)
* **Shell layout.** Columns are now: Company (tracks, dial, parliament, offices) | map + armies + family mats | decision (sticky, own scroll) + log/trade/crown tabs. Moving the families under the map (they were stacked under the Company panel in a 300 px column: 3 screens tall, art unreadable) gives the real family boards ~600 px and balances the page. Only the decision column is sticky: a sticky map column is taller than the window (map + armies + mats ~ 3000 px) and would hide its own bottom. The map is capped to the window height so the armies start on the first screen. Tablet (761-1150): map/mats + decision (sticky) side by side, Company underneath. Phone: decision, map + armies, log/trade tabs, family mats, Company (via `display: contents` on the column wrappers). The sticky header is released on phones and on short laptop windows (<= 840 px tall); `--topbar-h` is measured.
* **`Shell.tsx`**: scroll to top when a game/fixture mounts (the setup screen's scroll position used to carry over).
* **`Decision.tsx`**: engine prompts embed raw ids ("Army of bengal", "vote on law_zamindar_taxes"); `humanize()` (appended to `lib/format.ts`) prints them as names. Undo label has no glyph.
* **`ui.tsx` / `ui.css`**: `DieFace` (red printed-style die, ivory pips; low rolls ringed in brass, high rolls faded) replaces the font dice; `Callout` maps legacy emoji `icon=` props to real printed icons (or shows none) so no view can reintroduce emoji; flat odds/meter bars.
* **`Art.tsx`**: `aspect-ratio` from the manifest on every `<img>` (no layout shift when only a CSS width is given).
* **`base.css` integration patches** (loaded last, so they win): candidate-row status tags wrap instead of crushing the name (`.ev-cand-row`), `.rb-now/.ev-you/.pv-mk b` rectangular, scrollbars themed.
* **Galleries**: `?assets=` has folder tabs with counts, a parchment/dark/felt/checker surface switcher, tile-size slider, click-to-copy keys, de-duplicated (bare alias ids hidden); `?gallery` is grouped by phase.
* `views/early_london.tsx`: removed the last decorative emoji (one-line).

## Checks (scripted, all fixtures x first sample)
* 390 px: no horizontal page overflow in any of the 67 decision kinds; no squeezed-text columns (elements < 70 px wide holding >= 9 characters over >= 3.5 lines) at 1440 or 390; no broken images in any decision panel.
* Decision-panel images wider than 280 px at 390: army banners (cropped, intended), the dial wheel (330 px, fine), family charters cropped to a header strip. Nothing else.
* Emoji scan of the rendered DOM over all kinds: only typographic chrome glyphs remain (`↶ ☰ ☀ ☾ ◐ ▶ ⏸ → ↻ ↺`). Pill-radius scan: only `.rb-now` (fixed above).
* Final run after all six art engineers landed: `npx tsc --noEmit` clean; `npx vitest run` 21 files / 1036 tests green (render.test + soak.test render the whole UI over every decision kind and full games with the real manifest).
* Perf: first game screen loads ~110 images / 2.6 MB (map.jpg 615 KB, pm_dial_wheel 209 KB are the heavy ones); cards use 240 px thumbs below 130 px; all below the fold images are lazy.

## Fix requests for other people's files (not blocking)
1. **`components/Header.tsx`** (header owner): chrome still uses text glyphs `☰ ↶ ☀ ☾ ◐ ▶ ⏸`. They are typographic, not emoji, but they are the last "app chrome" tells. Replace by small-caps text on desktop and the printed `icons/icon_vote`/`icon_crown`-style marks or plain words on phones; or three hairline rules drawn in CSS for the menu.
2. **`views/parl_vote.tsx`**: the law card in the vote header is 118 px wide at 1440; raise to 150-170 px (a law's text is only readable at that size without opening the viewer).
3. **`views/late_econ.tsx` (and any "so far" list)**: log-derived lists show separators like "— Turn 2 —" as an item ("Upkeep so far (1) 1. — Turn 2 —"): filter them out.
4. **`views/crown_choose.tsx`**: the engine prompt "War Against France!: ..." keeps a stray colon after the "!"; strip `!:` -> `!` in the callout title.
5. **`components/Cards.tsx` / `Tracks.tsx` / `views/parl_shared.tsx`**: legacy emoji exports (`FAMILY_ACTION_ICON`, `TARGET_ICON`, `CONSEQUENCE_ICON`, `CLIMATE_ICON`) still exist; nothing should render them any more: delete when the last importer is gone (`PlayerMats.tsx` imports two of them unused?).
6. **`ops_military_*` army banner crop**: the cropped Army card in the military decision shows only the painting with no title on phones (width 346 px); crop a little lower so "ARMY OF MADRAS" is visible, as in the map's Armies panel.
7. Dark mode, all art owners: art must stay on parchment (`--art-paper`). `.art-frame` and `.on-paper` utilities in base.css exist for this; the icons get a tile automatically.
8. **Naming**: lower-case region/office ids still appear in a few `title=` tooltips and `aria-label`s produced from raw ids (grep for `${region}`); use `regionName()`.

## Open design ideas (not done)
* Pin a compact "Balance / Standing / Debt" strip under the header while scrolling the Company panel (the tracks are far from the decision).
* A mini-map (sticky, 160 px) beside the decision when a decision wants a map click and the map has scrolled away.
* Preload the four most common card faces and the dial wheel with `<link rel=preload>` for the first turn; downscale `pm_dial_wheel` (shown at <= 330 px) to a 480 px copy.

## Screenshot caveat for the next reviewer
In the Browser pane the first screenshot after a navigation often shows blank art strips and blank card slots (lazy + async-decoded images, and the pane throttles hidden tabs). The DOM is right (`img.complete`, natural sizes); take a second screenshot or scroll once.
