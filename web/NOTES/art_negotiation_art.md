# art_negotiation_art: trade table, chronicle, notices, help drawn with the real art

Owner files: `components/{Negotiation,TradeComposer,TradeCards,TradeOffer,Toasts,LogPanel,Help,Modals}.tsx`, `lib/{trade,botTrade}.ts` (logic unchanged; only the `EntInfo.icon` strings are now manifest keys, not emoji),
`styles/{trade,log,help}.css`. New: `components/TradePieces.tsx`, `components/Marks.tsx`, `components/ArtZoom.tsx`, `lib/tradeArt.ts`, `styles/marks.css`, `test/negotiation_art.test.tsx`.
One small edit outside the list: `lib/logfmt.ts` `KIND_META.icon` emoji replaced by a plain dot (the marks are drawn by `Marks.tsx`).

## Trade: the negotiating table (`TradeComposer.tsx`, `TradePieces.tsx`)
* **Counterparty**: one button per family showing the printed family heading (`FamilyHeadFor`, the "Hastings Family" strip cut from the real board), name, purse, VP, "bot". The Crown shows its crown head and is disabled.
* **Offer table**: two columns, "You give" / "<name> gives", each a parchment sheet. **Shelves** below hold what each family could hand over (from `giveable()`, so availability and reasons are the engine's).
  Things move between shelf and table by **click / Enter / Space** (every piece is a real `<button aria-pressed>`) or by **drag** (HTML5 drag and drop; a drop on the table places, a drop on the shelf takes back; the payload carries the side so nothing can cross to the other family).
  A magnifier in the corner of every card opens the shared lightbox (`ArtKit.openZoom`).
* **Art per thing**: enterprises = real card faces (`cardfaces.faceKey(e.id)`: prestige by id, `ship:Name` shipyards, shared workshop/luxury); promises = `promise_<family>_<kind>` by the guarantor's family (`promiseCardId`);
  blackmail = the real face when `blackmailInfo().known` (own, peeked or revealAll), otherwise the real `cards/back_blackmail` (never the identity); Company shares = the printed `icon_company_share` with a count (`ShareStack`);
  cash = real `coins/coin_<v>_back` in stacks per denomination (`CoinStacks`, greedy 10/5/2/1 from `ui.coinsFor`); the shelf's `CoinPicker` has one coin per denomination you can still add, plus "All £n" / "Clear".
  Firm shares have no art of their own (text tag). Placed cards are 18% larger than shelf cards. Sizes come from the asset's real aspect ratio (no layout shift).
* **Result**: effects as a two-row ledger (coin / VP quatrefoil / vote / share icons, signed numbers) instead of coloured pills. **Bot answer**: a speech line (`botSpeech`, pure phrasing of the verdict's accept/gain/shortfall; `verdict.message` is kept for screen readers) next to the bot's family heading, with "Add £n" and the valuation ledger. Hot-seat human: `TradeOffer` overlay shows both bundles with the same art (`BundleList`).
* Logic is untouched: a deal is still `planDeal` -> the engine's own `xfer_*` options -> `commitDeal`. The UI only selects.
* `Note` (exported from TradeComposer) is the plain printed note that replaces the emoji `Callout`s in the Trade tab.

## Promises / Blackmail panels (`TradeCards.tsx`)
Each card is listed with its real face (promise 132 px wide, blackmail 92 px; zoomable) beside its title, effect, when it can be used and the engine's call/play controls. Other families' face-down cards are drawn as real backs (known/peeked ones as faces, played ones face-up).

## Chronicle and notices (`LogPanel.tsx`, `Toasts.tsx`, `Marks.tsx`)
* `LogMark`: category medallion = real icon on a fixed parchment disc (so black engravings read in dark mode): money = copper coin, dice = red die, trade = anchor, event = storm letter, war = musket, law = crown, retire = trophy, hiring = quill, standing = company-share heart, turn = EIC seal; "other" is a small brass diamond.
* `Die`/`Dice`: the printed die icons for 1, 3, 5 (the only faces in the print) and a drawn die in the same red (#bc1f2d, ivory pips, slight tilt) for 2, 4, 6; the lowest die (the one that counts) gets a brass ring. Used by the chronicle, notices and Help. (The shared `ui.DiceRow` is still the bone-coloured drawn die used by the decision views.)
* `£n` in log text renders via the shared `Money` (tiny real coin + figure). Family filter chips are underlined names (no pills); result stamps are rectangular small-caps; notices are printed slips with a coloured rule.
* `KIND_META.icon` (lib/logfmt.ts) is now only a text fallback.

## Help (`Help.tsx`) and Modals
* Turn sequence uses the real phase badges (`board/phase_*`; the Company Operation shows the four office cartouches). `PHASE_BADGE` / `PhaseBadge` are exported; `PhaseTip` now uses the badge instead of "ⓘ".
* The dice odds table is typeset like the printed "Chances of Success" on a parchment sheet (1d6-8d6, "<1%" as printed).
* "The printed player aid": front and back thumbnails (190 px) open the lightbox with both pages (arrows page through). The rulebook cover is a thumbnail in the header, on parchment because the webp is transparent.
* `Modals.tsx`: Escape / Tab trap ignore keys while the lightbox (`.ak-lb`) is open, so closing the viewer does not close Help. `PlayerModal` shows the family heading and the purse as coins; no emoji.

## Shared pieces I rely on / provide
* Uses `lib/families.ts` (`familyOfPlayer`, `FamilyHeadFor`), `lib/cardfaces.ts`, `ArtKit.openZoom/ZoomGlyph`, `ui.tsx Money/MoneyStack/coinsFor`. Provides `ArtZoom.Zoomable` (thumbnail -> lightbox; BoardParts and RegionDetail already import it), `Marks.Die/Dice/LogMark`, `Help.PhaseBadge`.
* Art always sits on a fixed parchment sheet (`--sheet*` tokens at the top of trade.css, same in light and dark) rather than the theme paper.

## Checked
Browser (own tab): light and dark, 1440 / 1100 / 800 / 390 wide; trade vs a bot (gift accepted, "add £n" refusal, deal committed, undo offered), hot-seat offer overlay, drag and drop via synthetic DragEvents, Help + player-aid lightbox (Esc closes only the viewer), chronicle with 400 entries (real dice, coins), solo game with the Crown row.
Tests: `test/negotiation_art.test.tsx` (dice icons, marks exist in the manifest, no emoji in the rendered Trade/Promise/Blackmail/Help/Log output, every enterprise/promise/blackmail card in the fixtures resolves to a real face, every fixture x counterparty renders).
`early.test.tsx > blackmail stays face-down until peeked` was failing at the time of writing because of another engineer's in-progress view edit (not this area).

## Known gaps
* Dice faces 2, 4, 6 are drawn (the print only has 1, 3, 5). Firm shares are text tags. The "other" log kind (e.g. buying a luxury) has no printed mark because `classify()` has no category for it.
* The corner magnifier is always visible on touch devices (no hover) and sits over the top-right of the card.
* Drag and drop is mouse only (touch uses taps); keyboard and touch use the buttons.
