# rules_lookup: Cmd/Ctrl-click anything for its rule

Cmd-click (macOS) / Ctrl-click (elsewhere) on any piece, place, track, card or dock control, or a 500 ms long-press on touch, opens a popover with a plain-language summary, the verbatim rulebook paragraph(s), the page, an "Open rulebook at page N" button (the real PDF, `#page=N`, new tab) and "Related" chips. Keyboard: Cmd/Ctrl+Enter on a focused control. Esc, a click elsewhere, or the x closes it.

## Files (all mine; shared files got tiny additive edits, listed below)
| file | what |
|---|---|
| `scripts/rules_extract.mjs` + `rules_lib.mjs` + `rules_specs_{a,b,c}.mjs` | builds `src/rules/rules_text.ts` from `docs/text/*.txt`. A spec = id, title, section, page, `from`..`to` phrases, summary, related. The excerpt is CUT out of the text (never retyped); the script fails on a missing phrase, > 120 words, a wrong page, a duplicate id or an unknown related id. `node web/scripts/rules_extract.mjs` (`--check` verifies only). |
| `src/rules/rules_text.ts` | GENERATED: 247 topics (rules book pp. 2-46 and four Crown Handbook topics). More than the ~100 asked for: finer topics make the popover land on the exact paragraph. |
| `topics.ts` | lookup, `pdfHref`, `searchTopics`, phase / pending-decision -> topic, `GLOSSARY_TOPIC`, `ATTRIBUTION` |
| `resolve.ts`, `dom_probe.ts` | element -> topics (below) |
| `rules_hook.ts` | document-level CAPTURE listeners + the popover store (`rulesPop`, `openRules`, `gotoTopic`, `backTopic`, `closeRules`) |
| `RulesPopover.tsx`, `RuleLink.tsx` (`RuleLink`, `RulesHint`), `rule_attr.ts` (`ruleAttr(id)`, `ruleOfCard(id)`), `index.ts` (`mountRules()`) | UI |
| `styles/rules.css` | tokens only; bottom sheet at <= 640 px |
| `assets/rules/*.pdf`, `NOTICE.txt` | the PDFs and the credit |

## How an element becomes a topic (first ancestor with an answer wins)
1. `data-rule="topic.id[,id2]"` (see `ruleAttr`; `CardThumb` carries `ruleOfCard(id)`, Guide glossary terms carry `GLOSSARY_TOPIC[term]`)
2. class names (`CLASS_RULES`: tray, dial, mat chips, Guide phase rows, mat labels via `LABEL_RULES`)
3. what the piece says about itself: `title` / `aria-label` / `alt` / SVG `<title>` (`WORD_RULES`: "Company Debt £4", "Rajput Prince: strength 3, costs £5", "Player 2's writer (Bengal)")
4. WHERE on the printed board: pointer -> board points (`.table-stage` rect) -> nearest point anchor within 30 pt or smallest containing rectangle of `boardLayout.allAnchors()` (`tracks.debt.3`, `armies.bombay.ready.2`, `offices.president_madras.treasury.spot`, `phase.*`, prizes, court...), else a region outline by its state (Company-controlled / capital / dominated / independent)
5. the open decision's kind (`pendingTopic`, longest prefix) then the phase.
The first topic is shown; the others become the first chips. The modified click is stopped in the capture phase (`stopImmediatePropagation`): the piece's own handler (card viewer, hotspot `act`) never runs. Verified: Ctrl-click on a decision hotspot leaves the pending decision unchanged; a long press suppresses the click that follows it; a short tap does nothing.

## Accuracy
`test/rules_text.test.ts` re-checks every excerpt against the text dump with its own normaliser (separate from `rules_lib.mjs`): verbatim on the stated page, <= 120 words, no ligature / bullet glyphs, unique ids, existing related ids, PDF page counts (48 / 16) = text pages, the printed folio at the foot of each page = its marker (so printed page == PDF page), PDFs exist and are < 16 MB, NOTICE credits Wehrlegig Games / CC BY-NC-SA 4.0. `test/rules_resolve.test.tsx`: every table only names existing topics, every boardLayout anchor resolves, a point on each anchor resolves, regions by state, every fixture decision kind has a phase / decision topic, popover content (PDF href, credit), placement, the store. The PDF page links were checked by rendering page 11 (London Season) of the shipped PDF.

## PDFs
`assets/rules/John_Company_Rules.pdf` (9.9 MB, was 64.6 MB) and `John_Company_Crown_Handbook.pdf` (3.2 MB, was 23.8 MB): the originals re-rendered page by page (pdftoppm 130 / 120 dpi, JPEG) and re-wrapped with a small Swift CoreGraphics script, so they are image-only (no text selection); page N = printed page N. Keep the originals in `assests/Rulebooks/`.

## Edits outside my files (additive, one line or so each)
`main.tsx` (`mountRules()`), `components/CardParts.tsx` (`data-rule` on the card button / span), `components/GuideTerm.tsx` (`data-rule` on a term, "Cmd-click for the rulebook" line in its card), `components/Header.tsx` (`<RulesHint/>` line in the Menu), `components/Help.tsx` ("Look up a rule" section), `serve.mjs` (`.pdf` -> `application/pdf`).

## Gaps / decisions
* `serve.mjs` was edited but the running server was not restarted (told not to): until it is, the dev server sends the PDFs as `application/octet-stream` (the browser downloads instead of showing page N). Any static host with the normal MIME type is fine.
* The popover is `data-hud="rules-pop"` (not "popover"): `hud_audit.ts` treats `*pop` as a popover. It does not close the chat or a pinned mat (Cmd-clicking a piece inside them must not remove it).
* Empty slots of a family mat that carry no printed label fall back to the mat's own topic (family pieces); the tower / dome pieces on the map answer "Region strength", while the printed Court, prizes etc. rely on position, so a very small window with the camera far out can pick a neighbouring anchor.
* Cmd-click is only active while a game is on screen (setup screens are untouched) and never inside inputs / textareas. Ctrl-click on macOS goes through `contextmenu` (taken only with Ctrl and no Cmd).
* The Crown Handbook has four topics only (its layout does not extract cleanly); Crown play is otherwise explained from rules pp. 43-46.
* Checked in the Browser pane at 1500x900 dark and light, and 390x844 (sheet). Real touch hardware not available: the long press was driven with synthetic touch pointer events.
