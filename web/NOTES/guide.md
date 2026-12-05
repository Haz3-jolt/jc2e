# Guide (tutorial helper)

A compact card at the top of the decision column (inside `.decision-slot`, above `<Decision/>`, mounted in `Shell.tsx` and `table/TableShell.tsx`) that explains the pending decision in plain words: who acts (family and role), what they decide, why it matters, a tip and what comes next. Works for human, bot and Crown seats.

## Files
- `src/lib/guide/types.ts` shared shapes (`GuideText`, `GuideEntry`, `PhaseGuide`).
- `src/lib/guide/g_early.ts`, `g_operation.ts`, `g_late.ts`, `g_other.ts` content: `ENTRIES` (kind -> text + optional `focus` anchors); `g_early` also exports `PHASES`; `g_other` also exports `ALT_ENTRIES` (alternative wording for kinds another file covers).
- `src/lib/guide/index.ts` merges them: `guideFor(state, seatKinds?)` -> `{ phase, text, focus, bot, crown, kind, player, generic }`, plus `roadmap(state)`, `operationRoad(state)`, `phaseGuide(id)`, `entryFor(kind)`, `fallbackText`, and the persisted preferences `guidePrefs` / `setGuidePrefs`.
- `src/components/Guide.tsx` the card; `src/styles/guide.css` its styles (tokens only; light and dark).
- `test/guide.test.tsx` coverage and rendering tests.

## Behaviour
- Roadmap strip: the turn's printed phase badges (manifest `board/phase_*`) with the current one lit; Firms only once the Company is deregulated. During Company Operation a second strip shows the offices (Chairman ... China) from `ctx.idx`.
- Body: headline "Now: <who>" with the acting family's piece (`FamilyPiece`), then What / Why / Tip / Next, a Crown note on Crown decisions, and a collapsible "About this phase" with the phase's steps.
- Bot seats: the headline is tagged "bot", a line says "<Family> (bot) is deciding..." and the same text explains the step.
- Levels: Brief (headline + first sentence of What), Full. Hide collapses to one line (`Now: ...`); Off hides the card down to a "Turn on" bar. Stored in `localStorage` key `jc2e.guide.v1` (every access in try/catch); default is ON, Full.
- The card region is `aria-live="polite"`; the roadmap is an ordered list with `aria-current="step"`.
- Hidden during the hot-seat handover and at game over.
- Camera: for human decisions, when the guide names anchors and the decision's own view set neither `boardTargets.focus` nor `boardTargets.anchors` (checked 80 ms after the decision appears, so the view's effect has run), the card calls `focusRect(anchorsBBox(focus))` from `components/table/view.ts`.
- Unknown kinds: `fallbackText` shows the engine prompt through `humanize`. The test asserts none of the engine's kinds needs it.

## Conflicts between content files
Only one entry per kind may exist across the four `ENTRIES` lists (`test/guide.test.tsx` asserts it). `parl_special_call` is owned by `g_late.ts` (the duplicate in `g_early.ts` was removed after the accuracy review). `ALT_ENTRIES` of `g_other` only fill kinds nobody else covers (currently none: they are unused alternative wordings).

## Known gaps
- Several content texts are written in the second person ("Choose your family's action ... You have £2"); on a bot seat the card says so ("worded as it would be put to a player").
- Crown decisions are resolved inside the engine and never become pending, so the Crown seat branch is only exercised by `crown_favor` / `crown_choose` and by unit tests.
- Camera framing only applies on the table screen (`?table` / default `TableShell`); the older `Shell` has no camera.


## Guide polish (task guide_polish)
Files: `lib/guide/glossary.ts` (definitions + markup parser), `lib/guide/preview.ts` (turn preview), `components/GuideTerm.tsx` (`Term`, `GlossText`), `lib/guide/index.ts` (roadmap skipped state, level defaults), `components/Guide.tsx`, `styles/guide.css`, `test/guide_polish.test.tsx`.

- **Glossary.** 17 terms (Presidency, Standing, Balance, Debt, Writer, Power, Opposition Leader, Chairman, Prime Minister, Company share, Dividend, Fatigue, Unrest, Order, Closed / Filled, Tower, Flag), one or two sentences each from `docs/text/John_Company_Rules.txt`, each with real art where it exists (printed icons and tracks from the manifest; wooden fatigue / unrest cubes, tower and flag from `TablePieces`). Texts may carry `{{term:Standing}}` or `{{term:Order|orders}}` (id, optional display text); the content files were NOT edited: `glossify` also finds the unambiguous plain spellings (capitalised "Standing", "Balance", "Debt", "Power"; "Company share", "writers", "dividends", "closed / filled / open order", "tower", "flag" ...). Only the FIRST occurrence of a term per card is marked (the card makes one `seen` set per render). Ordinary words ("in order", "balance", "power") are never marked. Hover, keyboard focus or a tap opens the gloss (`role="tooltip"`, `position: fixed`, clamped to the viewport, flips above near the bottom, Escape / outside tap / scroll closes it).
- **London Season on turn 1.** `roadmap()` gives the London item the state `skipped` (dashed, struck-through, "skipped this turn" for screen readers) when `turn === SCENARIOS[scenario].startTurn` (the engine's rule, `phases/flow.ts`). A Special Session on that turn still shows it as `now`.
- **Brief / Full.** Prefs `level` is now `'auto' | 'brief' | 'full'`; only an explicit choice is stored (`levelChosen`), so the old saved "full" default does not count. `auto` = Brief for a returning player, Full for a first game. "Returning" = the browser already recorded another game (`jc2e.guide.games.v1`, keyed by the setup seed, last 8). Brief is one line: the family piece, the headline, the first sentence of the step and a More button (More opens the Full card for that decision only, with a Less button). Full shows the headline and What, and folds Why / Tip / Next, About this phase, This turn and Explain this behind small toggle buttons with one panel below. The card has `max-height: 35svh` and its body scrolls, so it can never push the decision off the screen.
- **Turn preview** ("This turn" panel): the roadmap's phases in order, each with the printed badge and who acts, in plain words, with the Chairman's and the Prime Minister's family names and the office holders of Company Operation read from the state.
- **Explain this.** `<Guide lastMove="..." />` shows an "Explain this" button that opens the given text (glossed). Nothing passes `lastMove` yet: the spectate agent's session-event feed did not exist when this was written, so the prop is wired but unused. When the feed lands, `TableShell` (or `Shell`) only has to render `<Guide lastMove={...} />`.

## Known gaps (polish)
- Glossing is by pattern: a capitalised "Power" in a sentence start ("Power wins ...") is glossed once per card like any other; a term that only appears inside a closed panel is glossed when the panel opens.
- "Returning" is per browser, not per account; reloading the same game stays a first game, a second game flips the default to Brief.
- The 35svh cap applies to every level; with a Why panel open on a phone the panel scrolls inside the card.

## Coordination with the table dock (read before changing Dock.tsx / table_dock.css)
- `Dock.tsx` renders `<Guide compact />` and `table_dock.css` hides the card's road, its Brief / Full switch and its Hide button. `compact` is now only a style hook (`is-compact`): the level still follows `effectiveLevel` (first game Full, returning Brief, or the player's saved choice). Because the switch is hidden there, the card body carries its own buttons (CSS `.gd-lvl`, shown only inside `.dock`): "Brief" on a Full card, "Always full" next to "Less" on an expanded Brief card.
- "Explain this" is wired but nothing passes it yet. The spectate feed now exists (`components/table/Spectate.tsx`: `spectate.last` / `spectate.ticker` hold `Move`s with `.text`, `.kind` ('human' | 'bot' | 'crown') and `.local`); the dock only has to render `<Guide compact lastMove={m && !m.local ? m.text : undefined} />` with `m = useStore(spectate, s => s.last)`. Guide itself does not import the spectate module (it was still changing and has no tests).
