# Table: court layer (task table_court)

Files: `src/components/table/layers/CourtLayer.tsx` (renderer), `layers/court_plan.ts` (pure state -> placements + anchor helpers), `src/styles/table_court.css`, `test/table_court.test.tsx`.

## What is on the board (all pieces, no panels)
- Stock Exchange: one `FamilyPiece` (50 pt, portrait stable per owner) on each of the five printed ovals that `state.stock[i]` gives to a player; the title says the price.
- Court of Directors: one family piece per `state.court` entry on `court.slots.i` (38 pt, fill order). Immature shares (`state.immatureShares`, created this turn: the owner's most recent shares) are dimmed with a dashed ring. More than 20 collapse into 19 pieces plus an Ink `+n` on the last slot.
- Pensioners: family pieces on `pensioners.slots.i` (34 pt; same `+n` overflow).
- Debtors' Prison: **the printed board has none** (checked on the table image: only Pensioners / Vacant Offices / Court tabs exist). It is a thin ruled box in the free right-hand strip of the Vacant Offices box (`PRISON.rect` 995,676 58x224, clear of the vacant-card area `vacantOffices.stack`), titled "Debtors' Prison" in the printed tab style, with 14 family-piece slots (2 columns, 28 pt). Only existing pieces/art are used; no new asset.
- London Season Display: `state.londonDisplay[0..2]` as real card faces (`CardArt`) centred on `londonSeason.cards.i` (153x240; the printed slot is 172x240). Blackmail is always the real blackmail back (identity never rendered, same rule as the old CompanyPanel `LondonSeason`).
- Piles in the two free gaps between the display cards: prestige deck + prestige discard (red `back_prestige`), law deck + law discard (green `back_law`); thickness grows with the count (up to 5 layers), an Ink count under each; a discard shows its top card face (blackmail shows the back); an empty pile is a dashed outline with no number.

## Not drawn here (on purpose, same physical pieces are drawn by OfficesLayer)
- The Chairman's piece (`state.chairman` / `chairmanShare`): "The Chairman's piece IS the share in the Chairman slot" (engine ARCHITECTURE), and OfficesLayer already draws the holder at `offices.chairman.holder` = `court.chairman`. Drawing it here too doubled the portrait (verified in the DOM), so CourtLayer skips it. The anchor `court.chairman` is still a valid hotspot.
- Vacant Offices card backs: OfficesLayer draws them (`vacantSlot`). The count is the number of backs.

## Interaction
- Hotspots (rings, camera framing) come from `ui.boardTargets.anchors` through `Hotspots.tsx`; anchors of this layer: `court.stock.<i>.center`, `court.chairman`, `court.slots.<i>`, `pensioners.slots.<i>`, `londonSeason.cards.<i>`. Helpers for decision views (`court_plan.ts`): `stockAnchor(i)`, `courtSlotAnchor(i)`, `chairmanAnchor`, `pensionerAnchor(i)`, `londonCardAnchor(i)`, `anchorsOf(state, owner)` (all stock/court/pensioner anchors of one player's pieces). Verified live: `hiring_fallback-1` (Make Chairman rings on the Court slots) and `london_prestige-1` (Take rings on the display cards).
- No decision target: clicking a display card opens the card viewer (`openCardViewer`, whole display as a set, blackmail face-down), clicking a discard pile opens the discard (newest first). Verified live. When a ring is on top (z 900) the ring wins.

## Checked
- vitest `test/table_court.test.tsx` (211 tests: renders all fixtures, pieces on printed anchors, unique keys, overflow, prison geometry, immature flags, blackmail face-down, piles). tsc clean.
- Browser (own tab, light and dark): `parl_fail_policy-2` (stock, court, display, piles), `events_defend-1/3` (prison, immature share), `london_prestige-1` (hotspots), `hiring_fallback-1`.

## Gaps
- Pieces keep a stable portrait per (owner, nth piece) within this layer only, not matched to other layers.
- When `chairmanShare` is false but a Chairman exists, OfficesLayer still shows the piece (it does not read `chairmanShare`).
- Pensioners, Debtors' Prison and stock pieces are small at fit zoom (zoom in to read the portraits); titles carry the owner and place.
- The Debtors' Prison box is our own placement, not printed art.
