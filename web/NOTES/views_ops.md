# views_ops — Company Operation decisions

Files: `src/views/ops.tsx` (imports the rest), `ops_common.tsx` (Who tag, zone/army names, SpendPicker, TransferPicker), `ops_chairman.tsx`,
`ops_trade.tsx` (Director envoy/transfers, Governor General, China), `ops_ships.tsx`, `ops_military.tsx`, `styles/views_ops.css`, `test/ops.test.tsx`.

## What each view does (all only SELECT engine options)
* **ops_chairman_action** — stats (Balance, Debt, expenses due at Revenue), "Seek Debt" card (consequences, free advances / Court consent maths), and an
  allocation PLAN: a stepper+slider per office treasury, an "£X to allocate" counter, "Spread evenly", and "Allocate £N and finish". The plan is played out as a
  sequence of the engine's own `allocate` options (largest offered amount <= still needed, since the engine only lists representative amounts when the Balance
  is > 10), then `done`. "Pay out £N now, keep planning" allocates only what is planned so the player can borrow more afterwards. Undo therefore steps one
  engine action at a time.
* **ops_chairman_consent** — shows the running vote (ctx.sub.consent), the majority needed, and the consequences of a further advance.
* **ops_director_action / ops_gg_action** — `SpendPicker` (chips with success % per amount + slider when there are many) and `OddsBar`; explains success,
  failure, catastrophe; GG also shows the chance of rolling at least one 6 (unrest in every region).
* **ops_director_envoy** — China card + closed orders grouped by region; orders are also clickable on the board (`useBoardTargets`); region hover highlights.
* **ops_director_transfer / ops_military_transfer** — `TransferPicker`: pick a piece in a column (writers per Presidency, ships per sea zone, officers/regiments
  per Army), then pick the destination; destinations come from the engine's option list.
* **ops_gg_choice** — category cards (ship / regiment / tax) then detail buttons; zones and regions are clickable on the board while relevant.
* **ops_shipping_action** — zone strip (ship counts by kind), cards for each ship waiting on a shipyard / lease / buy with costs and disabled reasons, then zone
  buttons (also clickable on the board); shows the "end at £2 or less" rule and the amount still to spend.
* **ops_military_assign / commander** — each Army's Commander/officers/regiments shown with a preview of who would lead after the assignment (uses the engine's
  `commanderCandidates` on a copy). **ops_china_action** — odds, expected payout, per-region export icons.

## Decisions / known gaps
* Expenses are mirrored locally in ops_chairman.tsx (`companyExpenses`); importing `phases/revenue.js` into the browser bundle created an import cycle that left
  the engine's `MODULES` undefined. Don't import engine `phases/*` from views.
* Orders in one region with the same £ value are indistinguishable in the list (hover on the board shows nothing for them); clicking the board is unambiguous.
* The Military Affairs "preview" ignores other officers still waiting in the training box.
* Transfers have no board targets (the picker is two clicks); GG/shipping/envoy do.
