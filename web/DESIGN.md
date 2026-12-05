# John Company: design system

Decided with the owner on 2026-12-05 (design rounds 1–3). Tokens: `web/design/tokens.json` (checked with `contrast.py`, all pass) → `web/src/styles/tokens.css`.

## What the UI is for

A digital copy of a negotiation board game played against LLM agents. The printed art (board, cards, portraits, pieces) is the game; the UI is the table it sits on and the hands that move it. Every screen should feel like a video game about the 1700s East India Company, never like a web page or dashboard.

## Principles

1. **The art is the brightest thing on screen.** Surfaces are dark and quiet; the board, card art and portraits carry colour. No coloured panels competing with the map.
2. **Candlelit study.** A dark lacquered desk at night: warm walnut-black surfaces, brass rules and frames, parchment only where you read (cards, rule excerpts, letters). Dark only; there is no light theme.
3. **One loud thing per screen.** Company red marks the single main action (Start, the active choice). Brass marks structure and focus. Everything else is quiet.
4. **Thematic of the era, plain words.** Every menu screen should feel 18th century: Roman-numbered steps (I. The Scenario), engraved ornaments and rules, parchment sheets written in ink for things you read and fill in (settings, the family register). Use real art over generic cards; when a live view of the game can show something better than a printed card, show that. Caslon for titles (the Company's own era), Source Serif for everything you read. Button labels are plain English ("New game", "Continue"); the period feel comes from type and art, not from decoding labels.
5. **Slow and weighty motion.** Things settle, they do not bounce. Every motion respects `prefers-reduced-motion`.
6. **Played like a console game.** Menus work with arrow keys and Enter; Esc goes back.
7. **Tight, and one thing at a time (the table, owner 2026-12-05).** The old table UI failed on roundels everywhere, boxes inside boxes, bento grids, rounded corners on everything and information overload. The table should feel like the menus: themed, tight, progressive disclosure. Show the decision with its real card and only the words needed to choose; group like choices on one line (vote counts as numbers, not seven rows); put detail behind a click (turn the card over, look at the board). Labels and chips are square-cornered (2px at most); no pills, no nested frames.

## Information architecture (pass 1)

Title menu (full screen, the board drifting behind):
- **Continue** (only when a save exists): opens the most recent game. First item when present.
- **New game** → three full-screen steps: 1 Scenario (the printed scenario cards), 2 Mode (Standard / Solo vs the Crown / 2 players vs the Crown), 3 Players and families → Start. Back always works; Advanced (AI models, table talk, seed) is a fold on step 3.
- **Load game**: every save slot (a slot per game, autosaved; plus named saves): scenario card thumbnail, family crests, turn, last played, Delete.
- **Settings**: playback speed, replays (cinema), table talk, AI players, rules help, credits.
- **How to play**.

Pass 2 (later, reviewed the same way): in-game top bar, dock, mats, chat, cinema.

## Type

| Role | Face | Size / line | Notes |
|---|---|---|---|
| Title (menu wordmark) | Libre Caslon Display 400 | clamp(56px, 8vw, 112px) / 1 | small caps via `font-variant: small-caps` is NOT used: real capitals + letterspacing 0.04em |
| Screen title | Libre Caslon Display | 40 / 1.1 | |
| Section title | Libre Caslon Display | 26 / 1.2 | |
| Menu item | Libre Caslon Display | 30 / 1.15 | |
| Body | Source Serif 4 (opsz auto) | 17 / 1.5 | |
| UI label / button | Source Serif 4 600 | 15 / 1.2 | letterspacing 0.02em; no all-caps except tiny eyebrow-free labels on pieces |
| Small / meta | Source Serif 4 | 13.5 / 1.4 | colour `text-3` |
| Numbers (money, turns) | Source Serif 4 | inherit | `font-variant-numeric: tabular-nums lining-nums` |

Fonts are bundled in `web/assets/fonts/` (OFL) so the offline player build works. No system sans anywhere in the game UI.

## Colour tokens (dark only)

| Token | Hex | Use |
|---|---|---|
| `--canvas` | #110b07 | the table under everything |
| `--surface` | #1c140f | panels, dock |
| `--raised` | #271e18 | cards, inputs, menus on panels |
| `--hover` | #322820 | hover on surfaces |
| `--selected` | #422520 | selected row / chosen card (red-tinted) |
| `--line` | #41352d | quiet dividers |
| `--line-brass` | #8c703f | frames, focus ring base, structural rules |
| `--text` | #f0e7d3 | primary text (14.8:1 on surface) |
| `--text-2` | #c9bca7 | secondary text |
| `--text-3` | #9f907c | meta, hints (5.8:1 on surface) |
| `--brass` | #d9b165 | focus, active marker, small highlights |
| `--accent` | #ae2e2a | Company red: the one main action |
| `--accent-hover` | #c63d34 | |
| `--on-accent` | #f8f1e3 | text on red |
| `--accent-text` | #ea8470 | red as text on dark |
| `--ok` / `--bad` / `--warn` | #76c788 / #ed756e / #f2b95a | status only, never decoration |
| `--paper` / `--paper-2` | #efe5d2 / #e4d7c0 | reading surfaces (rule excerpts, letters) |
| `--ink` / `--ink-2` / `--ink-red` | #2c1c13 / #5f4b3e / #972622 | text on paper |

## Space, shape, depth

- 4px base; steps 4 8 12 16 24 32 48 64 96.
- Radius: 2px (printed components have square-ish corners); 999px only for round pieces (coins, pawns).
- Frames: 1px `--line-brass` hairline, optionally doubled (1px, 3px gap, 1px) for the one framed thing per screen. No drop-shadow cards; depth comes from the vignette and from art.
- The table: `--canvas` with a soft radial vignette (lighter warm centre, as if lit by a candle). No textures generated in CSS (no noise, no fake wood grain).

## Components

- **Primary button**: Company red fill, `--on-accent` text, Source Serif 600, 2px radius, 44px tall; press scales to 0.97.
- **Secondary button**: transparent, 1px `--line-brass` frame, `--text`.
- **Ghost / text button**: `--text-2`, underline on hover (offset 3px).
- **Menu item** (title menu): Caslon 30px `--text-2`; the active item is `--text` with a brass marker (a small engraved fleuron/diamond) sliding to it on the left. Disabled items are omitted, not greyed.
- **Mode plate**: engraved plate, brass double rule, corner diamonds; chosen = brass inner rule + red ribbon hanging from the top edge.
- **Family board**: the printed family board (`mats/family_<id>_board.webp`) tilted on the desk; AI seats dimmed; hover straightens and lifts it.
- **Step footer word**: Caslon word with a brass chevron; Next underlined in `--accent`.
- **Save slot**: row with scenario card thumbnail, title "1710 Early Company", "Turn 3 of 5, Hiring", family crests of the seats, "last played 2 hours ago", Continue (primary on hover/focus) and Delete (text button, confirms inline).
- **Lifted card** (`components/table/LiftedCard.tsx`, which card and which choices: `lift_specs.ts`): a decision about a printed card picks that card up off the board (or from below the table) and holds it over the dimmed table. One card: card left, title and choices right. Several cards (law choice, London display, starting hand): a fan with Caslon word buttons under each card. A card with a printed back turns over on click; an office comes up on its hiring side; a face-down blackmail card comes up on its back. Gaining a card flies it to the family's chip; refusing returns it to the board; playing it lays it down.
- **Look at the board**: every held decision can be put down (word button, or Esc); its card waits at the bottom left with "Back to the decision" on a dark label; click it or press Esc to pick the decision up again.
- **Card held aside**: an office acting on the board (trade, deploy, govern) keeps its card small at the bottom left, no scrim; click it to look closely and turn it over.
- **Front decision** (`components/table/FrontDecision.tsx`): a decision with no printed card is written straight on the dimmed table (no box, up to 660px wide, insides per `decision_ink.css`), Caslon title, the same "Look at the board" / Esc / "Back to the decision" as the lifted card. A decision answered by clicking the board is a board note instead: 380px at the right edge, no scrim, so the board stays live.
- **Log drawer** (`Dock.tsx`, wide screens): hidden by default; a "Log" handle at the right edge opens it. A ledger bound in dark leather (`#2b1712`, `--dock-ground` for its sticky headings), square, a brass rule inset 8px from the edge. The Trade tab inside is unboxed like the log: its sections (Trade, Promises, Blackmail) are Caslon words underlined in brass, the families to deal with are their name plates over a hairline, notes are plain italic, fields underlined. Its tabs (Log, Trade, Crown, Caslon words, the open one underlined in brass) are its title, beside Hide; the Guide is two quiet lines; no frames, no tracked capitals; turn headings brass. It never carries a decision.
- **Desk** (`styles/desk.css`, class `desk`): the in-game chrome (top bar, game menu, Parliament tray, family strip, log drawer) on `--canvas`, the board lying on the same dark. `.desk` maps the old base.css names onto the jc tokens. Top bar: Caslon brand, scenario in `--text-3`, "Turn 3 of 7" in words (no dots), word buttons (no glyphs), 34px, 2px radius. Primary actions inside are Company red with cream text.
- **Family strip** (`MiniBar.tsx`, `MatDock.tsx` chips): along the bottom on the dark wood under a brass hairline. Each family is its printed name plate (`families/<id>_head.webp`, 33px tall, 22px between families, 6px inside one) with its wooden piece, the office cards it holds and its purse beside it; no tabs, no rounded chips. Yours wears a 2px brass line, a pinned mat adds a soft brass halo; hover lifts the plate 2px. Chat and Parliament are Caslon words with a brass underline. Phone: the same strip at the top, pieces only.
- **Office holders** (`offices_geom.ts`): the holder's family piece covers the office's roundel on the red ribbon (66pt, the roundel's full size), the way a Closed token covers its order oval; the silver phase pawn stands on the roundel above it. The Chairman's piece is also the Chairman's share, so the share anchor sits on the Chairman roundel too. The China overlay keeps its holder on the overlay's medallion.
- **Order tokens and writers** (`map_orders.tsx`): Closed and Filled tokens and a writer's family piece each cover the whole printed order oval (56x66pt); hovering a token lifts it to show the order beneath.
- **Front decisions** (`FrontDecision.tsx`): every decision on wide screens comes to the front over a blurred black scrim (blur 5px). When an office or printed card is acting, its card stands large on the left (22vw, tilted 1.5deg) with the question beside it: a Caslon title, one plain sentence, the choices as words. "Look at the board" (Esc) puts it away.
- **Trade sheet** (`TradeSheet.tsx`): Trade opens at the front like a decision. The families to deal with go across the top, your holdings on the left and theirs on the right, every card, coin and share pressable or draggable, and the offer on a leather table between them. Opened from the Trade word in the strip.
- **Table talk** (`ChatPopover.tsx`): the same dark leather as the log, square, an inset brass rule; Caslon header and tabs underlined in brass, messages unboxed, fields underlined, Send a word.
- **Family mat** (`MatDock.tsx`): rises from the strip on hover and falls when the pointer leaves; one brass pin icon in its head pins it open (filled when pinned). No Close button.
- **Scenario picker map** (`NewGame.tsx`): the zoomed India map shows the chosen scenario's opening pieces (closed orders, towers at their levels, control), drawn by the table's own piece layers from a fresh game of that scenario and scaled with the map. Each scenario has one fixed view; moving between them zoom and pan glide together as one transform, and the hover waits a moment so sweeping the list never swings the map. The in-game ground stays the plain dark desk.
- **Notices** (`SpectateDock.tsx` Ticker, `table_spectate.css`): side pop-ups in the manner of a strategy game's notifications. Each move by another seat slides in from the left edge as a dark leather slip flush with the edge, brass hairlines above and below, a 3px family-colour edge on its inner end, and the family's round portrait (their printed face, centred, in their ink on their colour) in a brass ring at its left end. Up to three stack, newest on top; each stays 6 s and slides back out; press one to look at the move again, hover shows a dismiss cross. A sealed letter tab at the edge, with a brass count of unread moves, opens the last twelve as the same slips. Never faded under a hotspot. Your own moves are not announced (Z and the top bar's Undo take them back); the few confirmations (retire onto a prize, spend all your cash) appear beside the letter tab in the same dark leather, the answer in Caslon with a brass underline. Phones show one at a time. A decision at the front puts them away.
- **Family action** (`early_family.tsx`): the actions side by side in a three-column grid of roundel, name, price and verb; the rules for each come on hover (after 220 ms) or focus, inline under 700px.
- **Board highlights**: a hotspot is a soft gold glow round the printed thing, its label on hover or focus only.
- **Game menu** (in game): a short sheet of Caslon words (New game, Save game, Load game, How to play), meta lines beneath in `--text-3`, the rule tip, then "Pace and AI players" folded. No theme row (dark only). New game confirms inline.
- **Tray objects**: Parliament below the board as loose objects on the Commons green leather (gilt tooled line, the printed Parliament Meets badge by the title), no frames round the objects. Each has an italic caption beneath ("Prime Minister, Player 1", "On the floor", "Law deck, 22", "In force"); an absent thing is one line of `--text-3` ("No law on the floor"), never a dashed slot or a grey tile.
- **Focus**: 2px `--brass` outline, offset 3px, on every interactive element.

## Motion

- Title: board drifts (pan + slight zoom) over ~90 s, ease-in-out, alternating; items fade up once, staggered 60 ms.
- Menu marker slides 220 ms `cubic-bezier(.2,.7,.2,1)`.
- Step changes in New game: cross-fade + 24px slide in the direction of travel, 280 ms.
- `prefers-reduced-motion`: no drift, no slide; fades only.

## Copy

No interpuncts (·) and no em dashes anywhere in copy: use commas and full stops (owner, round 1). Plain, short, sentence case. "New game", "Continue", "Load game", "Settings", "How to play", "Back", "Start game". No exclamation marks, no "Let's", no emoji.

## Banned

Emoji as icons · system sans or Inter · all-caps tracked eyebrows above titles · pills/tags for status · gradient text or gradient buttons · glassmorphism · coloured left-border cards · cards inside cards · generic CSS-drawn icons where real art exists · grey placeholder boxes · light theme · drop-shadow card stacks · "dashboard" stat tiles.

## Decisions log

| Date | Round | Item | Decision |
|---|---|---|---|
| 2026-12-05 | 1 | Title screen | Layout A: menu on the left, the map drifting on the right |
| 2026-12-05 | 1 | Menu marker | A: engraved brass diamond that slides to the active item |
| 2026-12-05 | 1 | Typefaces, colours, buttons | Locked as specified above |
| 2026-12-05 | 1 | Save slots, empty Load | Locked (copy without interpuncts) |
| 2026-12-05 | 1 | Mode step | Locked; the two-crown card must stay inside its box at any width |
| 2026-12-05 | 1 | Scenario step | Rejected cards: hovering a scenario repaints the whole screen (the map moves to where it begins) and shows its starting position; round 2 |
| 2026-12-05 | 1 | Families step, step header, settings | Rejected as plain: make them thematic of the era; round 2 |
| 2026-12-05 | 2 | Settings | Locked: a parchment sheet, sections in red ink, choices underlined in red |
| 2026-12-05 | 2 | Mode step | Kept, but make it more of the era; round 3 (engraved plates, red ribbon) |
| 2026-12-05 | 2 | Scenario step | Full-screen repaint loved. Facts must read better over the map (owner: mild background blur); Back/Next too big and not themed; round 3 |
| 2026-12-05 | 2 | Step header and footer | Header fine; the footer buttons "throw me off"; reopened the locked buttons for the step footer only; round 3 (three variants) |
| 2026-12-05 | 2 | Families step | Register and calling cards both rejected ("ai slop"); round 3 tries the real family boards and engraved portraits |
| 2026-12-05 | 3 | Step footer | A: Back and Next as Caslon words with brass chevrons, Next underlined in Company red; used on every menu screen footer |
| 2026-12-05 | 3 | Families step | A: each family's real printed board laid on the desk at a slight tilt; You/AI written beneath; click a board to choose another family |
| 2026-12-05 | 3 | Mode step | Locked: engraved plates with a brass double rule, corner diamonds and a red ribbon on the chosen one; icons side by side, never overlapping |
| 2026-12-05 | 3 | Scenario step | No panel and no blur behind the facts: the darkened map is enough. Icons without white backing (dark glyphs shown as light engravings). Year numeral on the right. Law card images shown |
| 2026-12-05 | T1 | Table chrome, vote panel | Rejected: reskinning the side panel dark or as a parchment slip is not the direction. Use the game board and its real components |
| 2026-12-05 | T1 | Log | Accepted: brass turn headings, one line per event with the family diamond; empty state with the Company watermark |
| 2026-12-05 | T2 | Hiring on the board | Locked: the office card is picked up off the board, turned to face you and held over the dimmed table; candidates beside it as their real pieces, cards or family name strips; the hired card flies to that family's chip in the bottom row, which shows the office cards each family holds |
| 2026-12-05 | T2 | Front of the screen | Owner: bringing the decision to the front is right and much better than the side panel; give a way to put it down and look at the board (now 'Look at the board' / Esc) |
| 2026-12-05 | T2 | Old table UI | Owner: too many roundels, boxes in boxes, bento grid, rounded corners, no progressive disclosure; see principle 7 |
| 2026-12-05 | T2 | Power tokens | Owner: the Power track tokens were wrongly oriented; they now lie landscape in the printed slots, icons upright |
| 2026-12-05 | T2 | Card sides | The held card comes up on its back (the landscape hiring side: chosen by, candidates); click it to turn it over to the portrait face |
| 2026-12-05 | T3 | Lifted card for every card decision | Locked: law choice, Board of Control (two cards), London Season spread (blackmail face down), blackmail card, setup draft, office card held aside while acting on the board, Power tokens upright |
| 2026-12-05 | T3 | Parliament vote | Rejected the row of preset counts (1, 2, 3, 5: 'how am I supposed to select how many votes I want?'). Now a tally: For / Against, the votes bought set with − and + (arrow keys too), cards added by clicking them, where Support would land, one Cast button; votes on another's behalf one click away |
| 2026-12-05 | T4 | Board fixes (owner) | Region outlines traced from the print; unbought alliances at printed-hex size (side by side since round 7); Closed token covers the order and lifts on hover; a governed region's control token lies on its Presidency's box. In review round 7 |
| 2026-12-05 | T4 | Desk chrome (owner: "fix the menu, the round marker, everything") | Top bar, game menu, tray and family strip moved to the dark desk (see Components). Side panel darkened as a stopgap only (T1 rejected reskinning it); its retirement asked in round 7 |
| 2026-12-05 | 7 | Vote tally | Locked. The Cast button "is very bad, should be themed": three themed buttons in round 8 |
| 2026-12-05 | 7 | Top bar and game menu, closed orders, who governs what | Locked |
| 2026-12-05 | 7 | Alliances | Owner: "please have them not piled, hard to see". Unbought alliances now lie side by side at full size, the first on the printed hexagon, the rest to its left; the tired slots under them are left out. In round 8 |
| 2026-12-05 | 7 | Tray, borders, side panel | Not judged: the pictures did not load (specimen images in a shadow root resolve against the page root; use absolute `/specimens/...` paths). Shown again in round 8 |
| 2026-12-05 | 8 | Cast button | B locked: the rulebook's ballot box and Caslon words underlined in Company red; Abstain beside it as a quiet word |
| 2026-12-05 | 8 | Borders, alliances side by side | Locked |
| 2026-12-05 | 8 | Decision sheet | Rejected the boxed sheet ("boxy and stuff, this one is claude like"). The box is gone, and the inside of every decision is written like the lifted card (`styles/decision_ink.css`): no boxes, badges or tracked capitals; buttons are Caslon words, the one action underlined in Company red; hints plain italic. In round 9 |
| 2026-12-05 | 8 | Tray | "Fine but wanted a more thematic one": round 9 offers the board's Parliament Meets badge on the dark table, Commons green leather, or a further box of the printed board |
| 2026-12-05 | 9 | Decisions without the box, Cast button in the game | Locked |
| 2026-12-05 | 9 | Tray | B locked: Parliament lies on the green leather of the Commons benches with a gilt tooled line, titled with the board's printed Parliament Meets badge and "House of Commons" in italic |
| 2026-12-05 | 9 | Setup cards (owner: "make sure animations are proper, its very stucky at times") | The held card took its width from its picture, so before the picture loaded it measured 0 wide and the lift-in scaled from infinity, then the fan reflowed. Card pictures now carry their manifest size, so the card has its true shape from the first frame |
| 2026-12-05 | 10 | Setup cards animation, log drawer unboxed, Commons tray in the game | Locked |
| 2026-12-05 | T4 | Side panel (owner: "I just didn't like the panel for making decisions at all. Having it be the log is fine, but it should be hidden by default") | On wide screens the panel is only the log (Guide, Log, Trade, Crown), hidden by default behind a "Log" handle at the right edge. Every decision comes to the front: a printed card is lifted; a decision answered on the board is a small note at the right edge; any other decision is a sheet over the dimmed table that can be put down (Esc, "Look at the board"). Narrow screens still carry the decision in the bottom sheet for now |
| 2026-12-05 | 11 | Family strip (owner: "super bad, the rounded corners, no thematic feeling") | B locked: the printed name plates, square, Chat and Parliament as Caslon words |
| 2026-12-05 | 11 | Log and trade drawer | B locked: dark ledger leather with an inset brass rule, square |
| 2026-12-05 | 11 | Office holders (owner: "instead of having the family piece floating above it, I want it to cover it, similar to how the closed orders now cover the slot") | The holder now covers its card's printed medallion at the medallion's size; Military Affairs' strip moved to the left of its box so the holder stays clear of the officers in training. In round 12 |
| 2026-12-05 | 12 | Office holders (owner: "no i wanted it to cover the circle in the red ribbon lines") | Holders cover the ribbon roundels at 66pt; the phase pawn above; the Chairman's share anchor moved onto its roundel. In round 13 |
| 2026-12-05 | 12 | Trade (owner: "trade should cover the screen like decisions does and it should show all your stuff eligible for trade as a selectable thing") | The trade sheet at the front: holdings either side, the offer in the middle. In round 13 |
| 2026-12-05 | 12 | Decisions (owner: "i prefer the one like you had for voting or picking setup cards ... the black bg with then blur") | Every decision at the front over a blurred scrim, the acting card on the left; the board-note placement is retired. Owner on the vote sheet: "this was lovely. more like this" |
| 2026-12-05 | 12 | Family mat (owner: "pin should be a pin symbol, and close idk why it exists") | A pin icon; Close removed. In round 13 |
| 2026-12-05 | 12 | Chat (owner: "chat UI is bad") | Restyled as the leather desk. In round 13 |
| 2026-12-05 | 12 | Background (owner: "based on the start scenarios can you change the background here") | The scenario picker's darkened map behind the board (A soft blur, B the zoomed map, B default). In round 13 |
| 2026-12-05 | 13 | Order pieces (owner: "the pieces for trade also should fill respective ovals") | Filled tokens and writers cover their order ovals like Closed tokens. In round 13 |
| 2026-12-05 | 13 | Decisions, glow, pieces (towers and elephant in the printed colours), trade spacing, chat and mat | Locked |
| 2026-12-05 | 13 | Family action (owner: "do side by side instead of one long ass list") | Grid with hover notes. Locked |
| 2026-12-05 | 13 | Next event marker (owner: "the top tile is the event revealed. check rulebook") | Removed: the event strikes the region on the back of the new top tile; the stack caption names it |
| 2026-12-05 | 13 | Background (owner: "i asked for scenario picker ... i just wanted some pieces like closed order and tower levels") | In-game ground reverted; the picker map shows each scenario's setup pieces. In round 14 |
| 2026-12-05 | 13 | Notices (owner: "looks low res and ass") | Redrawn in vector (rods, scroll glyph, grain); A leather and B parchment in round 14 |
| 2026-12-05 | 13 | Scenario picker motion (owner: "flickers around should go to fixed points instead of back and forth flicker between 2 points ... for the first start year selection") | One fixed view per scenario; zoom and pan glide as one transform (the width used to snap); hover waits 140 ms, leaving the list waits 450 ms. In round 14 |
| 2026-12-05 | 14 | Scenario picker: setup pieces and fixed views | Locked |
| 2026-12-05 | 14 | Notices (owner: "both ass, i want anno type side pop up") | Rebuilt as side pop-ups at the right edge with family portraits; the scroll and its two looks retired. In round 15 |
| 2026-12-05 | 15 | Notices as side pop-ups (owner: "yes", with "left side not right side") | Moved to the left edge; the undo slip moved up beside the letter tab. In round 16 |
| 2026-12-05 | 16 | Notices on the left (owner: "yes", with "face centre it, i dont want the extra white old ones") | Faces centred in the portraits; the cream slip announcing your own move removed; confirmations restyled in dark leather. In round 17 |
| 2026-12-06 | 17 | Notices: side pop-ups on the left, faces centred, no move slip, dark confirmations | Locked |
| 2026-12-06 | 17 | Prize pictures (layout bug: on the London retire sheet "Need £N more" broke onto three lines above the cards, over the lead text and the "cannot afford" line) | The picture frame `.pz-art` is a span and was left inline around a block image, so its price and reason labels were placed against a split inline box; newer Chromium (159) made that box 16px wide above the picture. The frame is now `display: block`, so each label spans its own picture on one line along the bottom edge, as it always looked in the app. No change to copy or styling |

## Open items

- Pass 2: lifted card now covers hiring, Parliament, London, blackmail, setup and office actions (locked in round T3). Still to do: firm and event cards (no reliable card id yet), the policy dial. The decision panel is retired on wide screens (T4); narrow screens still use the bottom sheet, and the decision views' insides keep their old styling (tracked caps, pills, boxed rows) until they are restyled to principle 7.
- Sound (menu clicks, coin sounds): not decided; none for now.
