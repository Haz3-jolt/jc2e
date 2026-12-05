# log_header_help — notes

## Built
* **LogPanel** ("Chronicle"): groups by turn then phase (collapsible; the newest group is open, a manual toggle wins), entries icon/colour-coded by kind
  (`lib/logfmt.ts classify`), family names replaced with the family colour ("Player 2" / "P2" -> name), raw ids ("president_bengal", "madras_1", "madras") -> labels,
  £ amounts highlighted, `Check with N dice: [..] → result` rendered as `<DiceRow/>` + result badge. Filters: family chips, phase select, free-text search (searches the
  rendered text). Auto-follows the newest entry while scrolled to the bottom, "Jump to latest" otherwise. Filtering expands all matching groups.
* **Toasts**: subscribes to `session` and summarises `session.lastLog` of each single action (`summarizeLog`: noise filtered, ranked by importance, max 3, dice attach to the
  next outcome). Auto-dismiss 5.5 s, paused while hovered/focused, dismiss button, "Recent" history (last 40). Undo / load do not toast (lastLog is empty or rev jumps).
* **Header**: turn counter with pips, Company pill (Standing x/7 + Balance, tooltip with Expectations), phase ribbon, Company Operation sub-ribbon (done / now / next, family
  colour dot of the office holder; China only once open) derived from `s.ctx.idx` (order list copied from engine/src/phases/operation.ts), bot pause/resume, undo, theme cycle
  button, Help button, menu popover (theme segmented control, bot pause + speed, reveal hidden cards, save to file, load from file via `importSave`, how to play, back to start).
  Closes on outside click and Escape. `MenuContent` is exported and also used for the `menu`/`settings` modal.
* **Theme** (`lib/theme.ts`): auto/light/dark via `data-theme` on `<html>`, persisted in localStorage (try/catch). `styles/header.css` adds the explicit
  `:root[data-theme="dark"]` token block (base.css only had dark tokens under the media query; an explicit dark choice on a light OS needed it).
* **HelpModal** (`ui.modal {kind:'help'}`, also `rules`): turn sequence (current phase marked), dice rule + odds table from `lib/odds.ts`, money flow, how to win, Company failure,
  hot-seat/bots/Crown notes. **`PhaseTip`** (exported from `components/Help.tsx`): collapsible "What is this phase?" card; `<PhaseTip/>` follows the game phase, or pass `phase=`.
  Text lives in `lib/phaseInfo.ts` (`PHASE_INFO[phase] = {title, blurb, tip}`), reusable anywhere. Decision.tsx is not edited, so nobody renders PhaseTip yet: a view (or the owner
  of Decision.tsx) can drop `<PhaseTip />` in.
* **Modals**: focus moves into the dialog, Tab/Shift-Tab trapped, Escape closes, focus restored. Kinds: card, region, help/rules, menu/settings, player. `registerModal(kind, Component)`
  lets others replace/extend content (`PlayerModal` is the default 'player' sheet: cash, VP, offices, spouses, blackmail count; face-down identities only if `canSeePrivate`).

## Decisions / deviations
* Added `import '../../engine/src/engine.js'` as the FIRST import of `src/main.tsx`: several views import engine internals (`mech/*`, `phases/*`, `ops/*`) directly, and in the browser
  bundle that initialised the engine's module registry in the wrong order (`Cannot read properties of undefined (reading 'handlers')` on every new game / fixture). Vitest was unaffected.
* header.css selectors use `header.topbar` because base.css is bundled after the component CSS and would otherwise win equal-specificity ties.
* The engine log says "Player N"; texts are rewritten at render time only (the engine log is untouched).

## Known gaps
* Toast wording is derived from engine log lines, so it is as good as those lines (e.g. "Chairman allocates £2 to President of Bengal"). No separate wording for each action type.
* Log search matches rendered text only (not kinds); there is no "by kind" filter.
* Toasts are not announced differently for bots vs humans; the first line of a bot action is used when nothing "important" was logged.
