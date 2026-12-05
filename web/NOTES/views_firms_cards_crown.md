# views_firms_cards_crown

Files: `src/views/firms.tsx` (+ `firms_action/strategy/revenue/parts/util`), `cards.tsx` (+ `cards_offers/misc/parts`), `crown.tsx` (+ `crown_favor/choose/parts/util`), `src/components/CrownPanel.tsx`, `src/styles/views_fcc.css`, tests `test/fcc.test.tsx` (every fixture + logic) and `test/fcc_play.test.tsx` (8 whole games incl. Crown solo/2P, every decision of our kinds rendered).

## What is built
* **firms_action**: payment picker (Company share vs workshop, with what each costs), resources strip, firm "charter cards" (share pips, Value track with VP/share, London/India treasuries, expenses due), one-click Invest, Form a firm, ship fitting and buyback chips (consent noted), and two-step panels for hostile takeover (majority arithmetic), merger (surviving firm choice when tied, merged totals, excess shares) and dissolution (VP lost per owner). Every control is found in the engine's options (`indexFirmsOptions`).
* **firms_strategy**: secrecy banner and `canSeePrivate` guard, zone cards (home port open/closed, Company ships there), bid slider over the engine's bids with `<OddsBar/>`, expense forecast after the bid, Hobnob explained, two-step "Lock in".
* **firms_consent**: every proposal kind explained from the viewer's side (`describeProposal`), the firms involved, takeover tally from `ext.firms.consent`.
* **firms_dividend**: slider/chips over the engine's plans, who-gets-what table, forgo plans flagged as needing consent, special-retirement/disreputable consequence. Default = biggest plan that needs nobody's consent.
* **firms_emergency**: shortfall, per-investor cards (Value -1), merger previews, dissolution with VP loss.
* **cards_***: card faces (printed text), what the play does and to whom (`describePlay`), reroll odds before/after (`OddsBar`), Company Fraud outcome table + expectation, scandal target cards (holder, cash, VP), forced-trade list with a shortcut to the Trade tab, promise-choose list. Own face-down cards are shown only if `canSeePrivate`.
* **crown_favor**: exact cube costs come from the engine itself: `favorOffers()` runs `offersFor` on a throwaway clone of the state, so X-favors and climate-dependent costs are right. Favors grouped by player/favor, parameter selects when a favor has variants, "ask the Crown (pay)" vs "help the Crown (earn)", cube board, climate, what the Crown is about to decide (from `crown.held`), per-actor "no more favors" (2P). **crown_choose**: candidates in words.
* **CrownPanel**: climate strip + data-derived traits (Handbook tables), current AI card (chart with the matching row, measured value, London slot, region order), face-down deck count (top card/back kept hidden unless `revealAll`), cubes for the Crown and each human, Player Button with Pass/Give-cube side actions, family-board favors (side action `crown_family_favor`) in a collapsible list, difficulty text, "How the Crown decides".

## Decisions / workarounds
* The shell heading (`h2` = engine prompt) names players by number and window ids ("hiring_start"), so `views_fcc.css` hides it for our kinds and the view renders its own question (`<Q/>`). No shared file changed.
* `useBoardTargets` is not used: the strategy needs a zone AND a bid, and the firms have nothing on the map to click.
* The engine enumerates only the FIRST uninvested workshop for investments, so the UI shows which workshop will be used but cannot offer a choice.
* Views that hold state are components (hooks must not run inside the view function, which `Decision` calls during its own render).

## Known gaps / notes for others
* `Decision.tsx` footer prints the raw pending kind (e.g. `firms_strategy`), a shared-file matter.
* `crown_setup_keep` and `firms_special_retire` are not in my task (other views).
* The next AI card's back (Presidency order, direction) is deliberately hidden; the Crown tab shows it only with the "reveal all" debug switch.
* Cube preview ("you would have N left") is not shown on favor cards; costs are.
