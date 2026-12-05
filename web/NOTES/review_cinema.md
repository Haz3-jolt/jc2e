# Review: cinema + rulebook lookup (task: review:experience)

Played 1710, Hastings + 3 Sonnet agents (table talk Quiet, Auto pace after the first stop), own server on :5183, 1500x900 dark; audits at 1500x900, 1280x720 and 375x812 in light and dark. Screenshots in `NOTES/cinema_review/`.
Limit: the Browser pane was hidden, so rAF ran at ~1.5 fps: camera glides / flights looked late or half-done in screenshots (a "missing event card" and a "late camera" turned out to be that, not bugs). Dice tumbling and coin flights could not be judged for feel.

## Verified
* Events: storm die + ship roll (Sunk badge), tile drawn -> card over the map (readable, plain words, "Event 1 of 3 - 19 tiles left"), Continue -> corner thumbnail, leader / peace (orders ringed) / tower / elephant beats, Next one beat at a time, Skip event (end of this event; again = the next), Skip all, Brief, Play on (stops at the end of the line), Done. Phone: card + bar fit.
* Revenue: ledger chips (Debt interest, each Army, each sea) with running Balance, Balance pawn with "-GBP n" badge, dividends beat with per-family flows.
* Agents wait: 20 s with a replay open and a pending agent decision: 0 LLM calls; after Skip all they went on (13 calls, Parliament reached, no error).
* Undo during a replay ends it and returns to the human's own decision; reload during a replay resumes at the decision (no replay), by design.
* HUD audits (`__hudAudit`, `__uxAudit`): no problems at any size / theme, with the bar and the card up.
* Cmd/Ctrl-click, ~25 things, popover correct and the page right (PDF checked: p27 = Revenue / Dividends): Debt, Standing, Balance, order, dome, region, unrest, prize box, stock oval, Chairman slot, Court piece, sea tray, China lane, ship, office, army, regiment, commander, London card, Elephant, phase badge (Hiring), family chip, dividend hotspots. A modified click on a decision hotspot leaves the decision pending. Server on :5183 sends `application/pdf`.

## Fixed here
1. Revenue bar hid the Balance pawn (the thing that must visibly go down) when a line framed Balance + Debt: `Cinema.tsx withBarRoom()` grows the camera frame on the bar's side.
2. Foreign Invasion card said "Strikes Mysore" (the tile's printed region): no region for foreign_invasion / shuffle (`narrate.ts`, `camera.ts`, `Cinema.tsx`; test adjusted).
3. Family chips showed the END of the Revenue purse while coins were still flying: `MatDock.tsx` reads the beat's snapshot (`cash` prop).
4. Brief for an invasion tile kept only draw + Elephant and lost the result: it keeps the last non-Elephant moment too (`cinema_state.ts briefFilter`).
5. Cmd-click: office card title "(fatigue 1 ...)" resolved to Attrition (regex now only a fatigue marker); a commander token resolved to generic "Family members" (a generic family-member answer now yields to a more specific ancestor); dividend hotspots resolved to Company Balance (now Dividends). `rules/resolve.ts`.

## Remaining
* Restart the :5173 dev server: it still serves `.pdf` as octet-stream. (The Browser pane itself cannot display PDFs: it offers a download.)
* A Chairman allocation, a trade fill etc. each start their own 1-beat replay (one "Done" per act in Operation); consider merging replays of the same actor within a phase or a "Replay: results only" setting.
* Hold-Space autoplay, reduced-motion media query, dice / coin feel: not testable in this pane.
* Narration text is clamped to two lines in the bar (long Revenue lines end in "..."): the ledger chip carries the numbers, but the full sentence is unreadable.
* `tsc`: only `src/agents/eval/*` errors (not ours); vitest: 1 failure, `agents_runtime.test.ts` (thinking effort for `pres_trade_spend`), not ours.
