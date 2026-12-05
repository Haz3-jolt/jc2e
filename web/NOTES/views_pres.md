# views_pres (Presidency decisions)

Files: `src/views/pres.tsx` (imports), `pres_lib.ts` (pure helpers: best trade route, order values, deploy strength/loot preview, piece-set matching), `pres_bits.tsx`, `pres_trade.tsx`, `pres_army.tsx`, `pres_gov.tsx`, `styles/views_pres.css` (prefix `pr-`; `pv-` belongs to views_parl), `test/pres.test.tsx`.

Kinds: pres_next, pres_trade_regions, pres_trade_spend, pres_trade_tie, pres_trade_place, pres_deploy, pres_deploy_pieces, pres_alliance, pres_alliance_consent, pres_admin, pres_admin_choose. Every view only picks among engine options (matched by option fields) and marks them handled.

Decisions
- Cards act on one click (regions, deploy target, alliance, reward, placement). Dice amounts use ValueSlider over the engine's own amounts with quick picks (cheapest / ~90% / all in) and OddsBar + success/failure/catastrophe consequences.
- Deploy pieces: free piece picker; the "Deploy" button lights up only when the selection equals an engine-enumerated set (`findPiecesOption`); force shortcuts select those sets. Shows net dice, odds, per-family officer loss risk, loot split preview (local copy of divideLoot), catastrophe cost.
- Trade place: board targets for candidate orders (and writer-owner picker when the engine offers a `writer` choice, targets follow the picked owner).
- Previews read engine scratch state (`state.ctx.sub`, `state.ext.presidency`); if the engine changes those shapes, `pres_lib.ts subOf/ext` is the only place to adapt.

Known gaps / notes
- Importing `engine/src/ops/deploy.js` from the UI broke module initialisation in the esbuild bundle (import cycle -> "handlers of undefined"), so `divideLoot` is duplicated in pres_lib.ts. Keep in sync with the engine.
- Firm tie preview approximates the firm's best set (ignores writer/order interactions); Mercantile/Diplomatic Connection reroll windows are not part of these kinds.
- pres_next hint text about treasury ordering is advisory only.
