# views_parl — Parliament decisions

Files: `src/views/parl.tsx` (barrel), `parl_law.tsx` (law/old ideas/impeach/policy/fail policy/special call/Tax Collectors/Board of Control),
`parl_vote.tsx` (vote composer, coalition consent, continue), `parl_misc.tsx` (power swap, tax/window returns, war, Military Oversight),
`parl_shared.tsx` (law cards, DialRing, EffectTable, PowerTree, item labels), `components/ParliamentPanel.tsx` (support meter + voter strip), `styles/views_parl.css`.
Tests: `test/parl.test.tsx` (fixtures, composer mapping, helpers), `test/parl_play.test.tsx` (renders every parl_* decision in bot games).

## What it does
* parl_law / parl_old_ideas: full law cards (text, dilemma flag, starting support, icon, extra action, where the dial would land cw/ccw); one click picks.
* parl_policy / parl_fail_policy: policy ring (14 spaces, current arm, the two offered spaces clickable), option cards with plain-language consequence and "for you" cost, and a who-pays/gains table for every player. Fail policy adds a Tax Collectors window-tax toggle only when the engine offers `window:true` options.
* parl_vote: composer = side (support/oppose/abstain), cash slider, enterprise toggles (votes each), coalition "credit votes to", live support preview on the −10..+10 meter with the pass line, opposition-leader consequence, If-passes/If-fails boxes, one primary button. PM starts on "support 1 vote" (nothing is sent until the button is pressed).
* parl_coalition, parl_continue, parl_special_call (Deregulation), parl_boc, parl_taxcoll(+consent), parl_impeach_pick (also board office targets), parl_power_swap (click two markers, shows result), parl_tax_return/parl_window_return (toggle exactly what to return, VP loss shown), parl_war_ship/army, parl_mo_demote/appoint/consent.

## Decisions / known gaps
* The engine only enumerates a representative set of vote actions (cash 1, 2, half, max; each card alone; all cards; all cards + max cash; coalition = max cash + all cards). The composer maps controls to the nearest offered option (`nearest()`), so some combinations (e.g. £3 + one specific card) snap. A richer `options()` in the engine would fill the composer automatically.
* The header prompt shown by `Decision.tsx` is the engine's raw prompt (e.g. "vote on law_zamindar_taxes", "Player 2 (Prime Minister)"); it should be replaced by a formatted title in the shared Decision component (view could supply a `title`). Not changed here (shared file).
* The vote strip shows against-counts per player; per-player "for" counts are not in engine state, so only stance is shown.
* Tax-return option lists are capped at 40 combinations by the engine; the picker only enables a confirm when the selection matches one.
* Parl views do not use hidden information.
