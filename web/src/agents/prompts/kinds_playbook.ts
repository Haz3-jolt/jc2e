// System-prompt knowledge for LLM agent players, part 3b: per-DECISION-KIND playbook.
// One entry per pending kind registered by the engine (test/agents_prompts.test.ts enforces full coverage).
// Each entry: what the choice means in THIS engine, a good default heuristic, and the main trap.
// Authoring rules: strings use double quotes; no double quotes, backticks or dollar-brace sequences inside the text.

export type KindGroup = { title: string; entries: [kind: string, text: string][] }

export const KIND_GROUPS: KindGroup[] = [
  {
    title: "SETUP AND LONDON SEASON",
    entries: [
      ["setup_draft", "Draft variant: pick one setup card, pass the rest left. Prefer a useful office (Chairman, President, Military Affairs) plus a share and cash; a Commander with writer and cash is steady income."],
      ["london_retire", "Retire a pensioner: retire {prize 0-4, useDiscounts} or skip_retirement (the piece returns to supply free; skipping ends ALL your retirements this season). Choose by VP per total cost including upkeep for the phases left (big prizes are cheapest per VP); keep cash for upkeep, taxes, next turn. Any retirement earns a prestige-card turn, so a £2 prize can buy a 2-3 VP spouse. Banked prize VP is safe from Company failure. Trap: upkeep you cannot pay next turn (VP lost)."],
      ["london_prestige", "take_prestige {index}, discard_prestige {index} (nobody gets it) or, with Becky Sharp, take_deck_top. Take spouses for VP and discounts if the restriction does not hurt your plan, enterprises for votes/income/power, blackmail for 1-2 power and a threat. Discard what would strongly help the next picker. Trap: a spouse whose restriction hits your plan (Sedley for a Chairman, Esther with blackmail)."],
      ["cards_force_trade", "A new spouse forbids something you own. The decision stays open so you can SELL the item first (side deals); otherwise force_discard {item,id} the least valuable."],
      ["cards_scandal_take", "You took a Scandal card: play_scandal {office} now (that holder's piece goes to supply with no retirement) or keep_card (2 power, a standing threat). Play only if the removal wins something concrete now (a rival's seat, a vacancy you can fill); never on an ally."],
    ],
  },
  {
    title: "FAMILY PHASE AND FIRMS",
    entries: [
      ["family_action", "Your family action (stage main, repeat or extra): enlist_writer {presidencies}, enlist_officer, seek_share {slot}, purchase_shipyard / workshop / luxury. ONE action a turn: ask what it BUILDS over the turns left T (this turn counts) and read the Company risk line first. By situation (your persona supplies the slant): Company safe or watch and T of 3+: engines. shipyard £2 (earns £1 a turn once the Manager fits it), writers (free, £1 per trade in a Presidency with ships; no more writers than ships there), workshop £5 (2 votes, +1 VP if the Company fails: a hedge), share only if the slot converts and risk is at most watch, officer where you can win the Commander seat. Company in danger or failing: no new shares; workshop or writer, a luxury if cash is spare after Upkeep, cash you can use. T of 1 or 2: take what turns into VP at once and keep Upkeep cash. A luxury (+2 VP for £4, builds nothing) is right when £4 is spare and nothing builds more, late, or to bank VP when the Company is in danger; it is wrong as a default. Repeating last turn's action takes it twice, but not by habit, and do not copy the other seats. Trap: spending below Upkeep; a share slot that will not convert; a share while the Company is in danger; a shipyard or workshop on the last turns."],
      ["firms_action", "Firms phase: form_firm, invest {firm, via share|workshop}, fit_ship, buyback, takeover, merge, dissolve or pass. Invest in a partner's firm whose Value will rise; never found a firm with no ship or while the Company is weak."],
      ["firms_consent", "Someone's firm proposal (ship fit, investment, takeover, merger, dissolution) needs your consent: consent if paid or allied, refuse if it dilutes you or helps a rival."],
      ["firms_strategy", "Secretly choose hobnob (no trade, keeps the dividend marker) or sail {zone, bid}. Sailing needs a ship; bid 2-4 dice when open orders are rich (cash is spent win or lose). Trap: bidding more than the orders return, or sailing where the home port is closed."],
      ["firms_dividend", "dividend {count, forgo}: each pays £1 per share and £1 to the manager. Pay enough to keep the dividend marker at the level your special retirement needs; leave next turn's expenses in London."],
      ["firms_emergency", "Firm cannot pay expenses: emergency_invest {investor, via} (+£5, a firm share, Value -1), emergency_merge, or dissolve_firm (all shares to Debtor's Prison, -1 VP each). Invest only when saving the firm beats the loss."],
      ["firms_special_retire", "special_retire {prize, useDiscounts} or skip_special_retirement: a firm shareholder retires one piece from SUPPLY to a prize costing at most the best dividend. Take it when VP per £ beats other uses."],
    ],
  },
  {
    title: "HIRING",
    entries: [
      ["hiring_pick", "You hire data.office from the listed candidates. Pick for payment or promises extracted, for competence in that seat (a Director/Manager who will fit your ships, a President who will trade and place your writers: in a weak Company the hire who earns matters), and to deny rivals. Hiring your own piece needs every other candidate-owner's consent: ask first."],
      ["hiring_consent", "A hirer wants his own piece and you own a candidate: consent true/false. Sell it (cash, promise card, a later vacancy). Refuse if it hands a rival a critical seat (Director, Manager of Shipping, a Presidency)."],
      ["hiring_vote", "Chairman election: hiring_vote {candidate} backs a candidate with ALL your shares, or null. The first candidate to reach a strict majority wins at once. If you hold swing shares make candidates pay before you vote; back yourself if you can win. The Chairman allocates the Balance and borrows: with the Company in danger and shares in hand, back whoever will fund trade and keep Debt modest; if failure pays you, whoever will starve or over-borrow. Trap: voting for someone who already has a majority, or splitting so the former Chairman chooses. Take a down payment through DEALS: a promised vote binds nobody."],
      ["hiring_fallback", "You are the former Chairman and nobody won: pick any share-holder (yourself allowed, no nepotism check). Pick whoever pays most or will keep funding your Presidents; remember the Chairman retires 50% each London Season."],
    ],
  },
  {
    title: "COMPANY OPERATION: CHAIRMAN, DIRECTOR, SHIPPING, MILITARY, CHINA",
    entries: [
      ["ops_chairman_action", "Chairman: seek_debt (+£5, +£1 expense every Revenue), allocate {office, amount} until the Balance is 0, then done (all of it must go; money waits in that treasury for later turns). DEBT VS SOLVENCY: the Balance you allocate is gone before Revenue, so Revenue is paid only from what Operation earns: fund Presidents with open reachable orders and ships (about £3-5), the Manager £3 per ship to fit, the Director only for a rich Envoy; money to an office with no orders earns nothing. Borrow 1-3 advances when treasuries cannot fund trade, but each is £1 more expense at every later Revenue: when the Company is in danger borrow only if the extra dice will earn about £5 each. Fund friends first, but a starved Presidency is a Company problem. You are asked again after every allocation: decide the WHOLE split on the first call, write it in note (SPLIT: Madras 9, Bombay 5, Manager 1), then carry it out. Allocation is your best bargaining chip: if you promised money, decide now whether to keep it and record the truth in note."],
      ["ops_chairman_consent", "The Chairman asks you to approve a 4th+ Debt advance (£5 now, £1 more expense at every Revenue). Consent if the Company is starved of trade money and Standing is not low; refuse when Debt is 4+ and Standing is 3 or less, when failure would pay you, or to extract a price."],
      ["ops_director_action", "envoy {spend N} (N dice, success opens one closed order outside Company regions or China) or done. The Director's treasury buys Envoy dice and nothing else: money left in it is worthless at game end, while the Company lives on open orders. Spend 3-4 dice (70-80%) whenever an order a President could trade is closed or the Company is weak, and all of it in the last two turns; China only if Company regions with export icons exist. Trap: 1 die (33% catastrophe loses the office)."],
      ["ops_director_envoy", "Envoy succeeded: open_china or open_order {order}. Pick a closed order on a connected path a President will fill this turn, or China if exports exist."],
      ["ops_director_transfer", "Up to 2 transfers: transfer_writer {from,to,owner} or transfer_ship {kind,ship?,from,to} or done. Move writers to the Presidency that will actually trade (limited by its ship count) and ships to where open orders are reachable; favour your own or friends' writers."],
      ["ops_gg_action", "Governor General: govern {spend N} or done. Every 6 rolled puts unrest in EVERY Company region and a failure puts unrest everywhere; success pays £1 per controlled region plus one benefit per region. Default: do NOT govern (simulated play lost about 20 points of Company survival). Govern only with 4+ dice, no unrest and strong Armies, or when failure pays you. Trap: governing while any region is near falling."],
      ["ops_gg_choice", "Benefit for one Company region: ship {zone}, regiment {army}, or tax {to, region} (£2 and one unrest in a DIFFERENT region each time). Pick what the Company lacks: ships for a trading President, regiments for an exposed Army."],
      ["ops_shipping_action", "lease {zone}, fit {ship, zone}, buy {zone}, done (only at £2 or less). Fit player ships first (cheapest capacity; the owner earns £1/turn) in the zone whose President can trade and whose home port is open; lease only for a President who will certainly trade (£2 plus £1 expense); buy Company ships (£5) once all player ships are fitted. EVERY ship costs the Company £1 at Revenue: when the risk line says danger, fit only what a President will fill this turn and do not buy."],
      ["ops_military_transfer", "transfer {from,to,kind officer|regiment} (up to 2) or skip. Check the Elephant's head region and any Invasion warning: an attacked Army must exhaust ready strength (officers and regiments 1 each, alliances their strength) of at least the attacker's empire + modifier (Crisis up to +3), else the region is LOST (Standing -1 to -3, orders closed, Governor and writers gone). Move regiments to the threatened Army. Otherwise shift regiments to a Commander about to deploy and your officers toward the Army where you can win the Commander seat. Each regiment and officer costs the Company £1 at Revenue."],
      ["ops_military_assign", "Assign an officer-in-training to an Army: where its owner (you or an ally) can become or stay Commander, or where defence is thin."],
      ["ops_military_commander", "Tie for most pieces: appoint {army, who}. Pick an ally or whoever pays; Commanders get loot and trophies (power) but lose half the trophies on catastrophe or region loss."],
      ["ops_china_action", "Superintendent: trade (dice = ships in China, once per turn) or pass. Success adds £4 per export icon (£5 with Envoy to China) to the Balance and £1 per icon to you. Trade whenever ships are 2+ (2 dice 56% success/11% catastrophe, 3 dice 70%/4%); with 1 ship the 33% catastrophe loses the office, so pass unless the stake is large. It is a once-per-turn roll and is the Company's best export income."],
    ],
  },
  {
    title: "PRESIDENCY: PRESIDENT, COMMANDER, GOVERNORS",
    entries: [
      ["pres_next", "Which position acts next: commander, gov:<region>, trade or finish. Things that open orders or add ships help Trade if done first; Trade first secures cash and leaves time to retry."],
      ["pres_trade_regions", "trade_regions {regions} (home included) or trade_cancel. Each extra region costs one die (about £1). COUNT: ships in your zone = orders you can fill. If the home region has fewer open orders than you have ships, each idle ship forfeits an order (£4-7 to the Balance, £1 to you): add the neighbouring region with the most open orders. Trading home-only with idle ships was the biggest Company income leak in tested games."],
      ["pres_trade_spend", "trade_spend {amount} or trade_cancel: dice = £ minus extra regions. Dice are Company money; an extra die pays when (gain in success chance) x (stake + about £3 for your office) is at least £1: 3 dice (70%) under about £8, 4 dice (80%) from about £8-10, 5 dice (87%) from about £14, nothing beyond 5-6 (unspent money stays). Revenue is paid from trade income, so when the Company is in danger do not skimp on dice. Trap: 1-2 dice on a big stake (catastrophe 33%/11% loses your office); a retry with 1 die."],
      ["pres_trade_place", "trade_place {order, writer?}: place the next writer on the best connected order (first on the home port). Use your own and allies' writers (each pays £1 to its owner); prefer orders less likely to close and keep the chain long."],
      ["pres_trade_tie", "trade_tie {entry}: initiative tie with firms; go first unless you want to deny a rival (later fills on shared orders get half)."],
      ["pres_alliance", "alliance_buy {id} (paid from the President's treasury, which is Company trade money; needs his consent) or alliance_done. It gives its strength once this turn and costs nothing at Revenue. Buy only if the Deploy it enables has real odds or a threatened region needs it; in a Company in danger, trade dice earn more."],
      ["pres_alliance_consent", "approve true/false: fund the Commander's alliance from your treasury (money that would be trade dice). Approve if the Deploy pays you, you are the Commander, or a region is about to fall; refuse to protect Trade dice, when the Company is in danger, or to extract a price."],
      ["pres_deploy", "deploy_target {region} or deploy_stop. Net dice = ready pieces (+ alliances) minus the region's empire strength; want 3+ and a defence reserve left. Good targets: high loot, low tower. Catastrophe loses the seat and half the trophies."],
      ["pres_deploy_pieces", "deploy_pieces {pieces: indices into the Army list} or deploy_back. Every exhausted OFFICER (any family's, no consent needed) rolls a loss die (a 6 removes it) and gets £1 of the loot; regiments are safe. Use regiments first, the fewest officers that give a good roll, and keep ready strength for defence."],
      ["pres_admin", "administer or admin_stop. Each roll costs a die; success pays £1 (£2 after a failure) plus a reward, failure adds unrest. Continue while the pool is 3+ and unrest is low; stop before one more unrest could lose the region. Trap: a pool of 1 (33% catastrophe)."],
      ["pres_admin_choose", "ship, regiment, tax_balance (+£2 Balance) or tax_treasury (+£2 to the President). A ship adds trade capacity and £1 expense at every Revenue; a regiment defends and costs the Company £1 at every Revenue; tax_balance directly helps Revenue and Expectations (right when the Company is in danger); a second Tax this turn adds unrest. Do not add expenses when the risk line is danger or failing."],
    ],
  },
  {
    title: "REVENUE, UPKEEP, EVENTS",
    entries: [
      ["econ_royal_protection", "discard_royal_protection (no loans, no Public Embarrassment; Expectations still missed) or take_loans. Almost always discard."],
      ["econ_dividends", "pay_dividends {count}: each round costs total shares and pays £1 per share (the Chairman usually holds the most). Pay when the total beats the current Expectation (Standing +1) and the Balance still funds next turn; on the final turn pay the maximum. In danger with shares in hand pay what lifts Standing and no more (a zero Balance invites loans); with few shares, dividends mostly enrich the Chairman."],
      ["econ_upkeep", "You cannot pay all upkeep: pay_upkeep {keep: counts per prize}. Keep the members with the best VP per upkeep. The decision stays open so raise cash by deals first; losing a member loses its VP."],
      ["econ_retire", "Final retirement (Company survived): retire {prize} or skip_retirement; no prestige card. Take the highest-VP prize you can afford for each pensioner: cash is worthless afterwards. Highgate allows only £14/£20."],
      ["events_defend", "events_defend {region, pieces: indices} must total at least the attack (officers/regiments 1, alliances by strength). Use the minimal set, regiments and cheap pieces before alliances (alliances stay spent until repurchased; others recover at Refresh). With several attacks defend the most valuable region first: each loss costs Standing 1, 2, 3 in turn, the Governor and the Commander's trophies."],
    ],
  },
  {
    title: "PARLIAMENT",
    entries: [
      ["parl_special_call", "parl_special_call {call}: Deregulation halves Debt and resets Standing to index 4 but ends the monopoly. Call it when the Company is in danger (Standing 1-3, Debt 5+) and the vote can pass (support +2/+6 plus votes): the one rescue that needs no income. Or call it to launch firms; a failure raises shareValue."],
      ["parl_law", "parl_select {law} or parl_draw (up to 3, a dilemma must be taken). Evaluate the law, the two dial spaces it allows, and the cost to pass it. COMPANY CHECK: laws that raise expenses or drain the Balance (Aids to Government doubles Debt interest, Calico Acts eats a seventh of the Balance, more regiments) push a weak Company toward failure; Royal Protection, Debt Restructure, Ship Subsidy and Sepoy Recruitment protect it. Choose by your exposure: protect it if it carries you, strain it only if failure pays you. Draw again if the revealed law is hopeless or hurts you."],
      ["parl_old_ideas", "PM: choose any law from the discard pile to bring back for the vote. Pick the strongest law for you whose support is passable."],
      ["parl_impeach_pick", "PM: name an officeholder for Public Demands Impeachment!. Pass: that piece goes to supply (office vacant). Fail: Standing -1 (a cost to the Company). Choose a rival's critical office, a failing Chairman, or an office you want rehired for a friend. The PM cannot vote against his own law, so passing depends on others' votes and your spending; with Standing low, do not risk the -1."],
      ["parl_policy", "parl_policy {dir cw|ccw}: compare the two spaces: who pays tax or window tax, who gets Bonus, which Power marker rises. Tax types rivals own, Bonus your types, Power swaps that lift your type. On the final turn it resolves right before scoring."],
      ["parl_taxcoll", "Tax Collectors owner: add true/false an extra window tax to a Tax policy before voting. Add it if rivals own more windows (luxuries, big prizes) than you; the PM must consent."],
      ["parl_taxcoll_consent", "PM: consent to the Tax Collectors adding a window tax. Consent if it hurts rivals more than you or you are paid."],
      ["parl_vote", "parl_vote {side for|against|none, cash, cards}. Votes = cash/price + rotated card votes (free, each card votes once per vote across all rounds). The law passes at support 0 or more. Spend cash only when it changes the outcome in your favour; use cards first and let the other side overspend. Voting against bars voting for; the most votes against makes you PM if the law fails; the PM cannot vote against. COMPANY CHECK: a law that raises expenses or taxes the Balance is a vote against for anyone holding Company shares when the risk line says watch or danger. Trap: cash into a vote that fails anyway; voting for something that taxes you."],
      ["parl_coalition", "Someone wants to cast votes against the law on your behalf: parl_coalition {consent}. Consent only if you are (or will be) in the opposition and want those votes in YOUR Opposition Leader total."],
      ["parl_continue", "PM: parl_continue {again}. Run another round if it can still flip the result to your advantage; stop when the outcome is as good as it will get. A round with no votes ends the vote anyway."],
      ["parl_fail_policy", "Law failed and you are the new PM: parl_fail_policy {dir, window}. Move the dial one step either way and enact that policy (window=add Tax Collectors' extra window). Choose the space that hurts rivals or helps you most; you do NOT get a law token."],
      ["parl_tax_return", "You cannot pay the tax: parl_tax_return {items}. Return the cheapest set (VP of luxuries and prestige enterprises goes with them). Cash deals are cheaper: try them first."],
      ["parl_window_return", "You cannot pay the window tax: parl_window_return {items}. Return the least valuable window items (a prize member loses that prize's VP; a luxury 2 VP). Raise cash by deals first."],
      ["parl_power_swap", "Power policy with the target already top: swap any two other markers: parl_power_swap {a,b} (positions 1..3 of the track). Raise the marker whose type you hold most of, or lower a rival's."],
      ["parl_war_ship", "War Against France passed: PM returns a ship: parl_war_ship {item}. Remove ships that hurt rivals or are fatigued/least useful; Company ships cost expenses and enable trade, player ships go back to yards (owner loses £1 per turn)."],
      ["parl_war_army", "War Against France passed: PM returns an officer or regiment: parl_war_army {item}. Remove regiments (they cost expenses) from Armies not under threat, or rivals' officers; keep your own officers if you are Commander."],
      ["parl_boc", "parl_boc {remove}: remove the holder of the office that just acted (piece to supply, no retirement). Use it to dislodge a rival from a good seat, not allies."],
      ["parl_mo_demote", "parl_mo_demote {army|null}: demote a Commander (a rival or a failure) and appoint another from that Army's officers."],
      ["parl_mo_appoint", "Military Oversight: PM appoints a new Commander from the Army's officers: parl_mo_appoint {who}. Choose an ally (your own piece needs consent from other officer-owners)."],
      ["parl_mo_consent", "Military Oversight: the PM wants to appoint his own piece as Commander and you own an officer in that Army: parl_mo_consent {consent true/false}. Sell the consent or refuse to block a rival."],
    ],
  },
  {
    title: "BLACKMAIL, PROMISE AND NEGOTIATION WINDOWS",
    entries: [
      ["cards_fraud_offer", "Start of Revenue, you hold Company Fraud: play_fraud or pass_fraud. A play lowers the Balance by twice the highest die (one die per office you hold, at most the whole Balance) and pays you that much; it can trigger emergency loans and Standing loss for everyone, you included if you hold shares. Play when the Balance is far above expenses plus Expectation, or when failure of the Company pays you."],
      ["cards_reroll_offer", "You hold Mercantile (Trade) or Diplomatic (Deploy) Connection and someone just rolled: play_reroll or pass_reroll. Reroll with half the dice. Play against a rival's roll that succeeded with several dice; never against an ally unless you profit. Zero dice is automatic failure. A failed Company Trade lowers the Balance, so do not reroll a Trade the Company needs."],
      ["cards_cancel_offer", "Another player played a blackmail card and you hold Man on the Inside: cancel_blackmail {cancel true/false}. Cancel if the card hurts you or helps a rival (the cancelled card goes face up to you). Do not cancel what your ally played."],
      ["cards_promise_choose", "Several players called your promise cards and you cannot honour all: choose_promise {id} chooses which to fulfil first. Honour the one that matters most for your alliances and safety; unfulfillable ones lapse."],
    ],
  },
  {
    title: "CROWN SEAT (solo and two-player)",
    entries: [
      ["crown_setup_keep", "Choose which drawn setup cards to keep (the rest go to the Crown). Keep the strongest offices and shares; the Crown gets the leftovers."],
      ["crown_favor", "crown_favor {favor, params} or crown_favor_pass. + costs earn promise cubes for things you do; - costs spend cubes to change what the Crown does. Buy favors that prevent bad Crown decisions; keep cubes for Chairman, voting and investment windows."],
      ["crown_choose", "The Crown is indifferent between candidates: crown_choose {index}. Pick for the Crown whichever helps you most within the offered set."],
    ],
  },
]

/** Map kind -> playbook line (for injecting only the entry of the pending decision). */
export const KIND_PLAYBOOK: Record<string, string> = Object.fromEntries(KIND_GROUPS.flatMap((g) => g.entries))

export const KINDS_PLAYBOOK: string =
  "# DECISION-KIND PLAYBOOK (every kind of decision the engine asks)\n" +
  "Each line: kind, then what it means here, the usual best answer and the main trap. Words in braces are the engine's field names, only to explain what a choice does; you answer with the option NUMBER plus the parameters that option lists (amount, votes, cards, item, to, ...).\n\n" +
  KIND_GROUPS.map((g) => "## " + g.title + "\n" + g.entries.map(([k, t]) => "- " + k + ": " + t).join("\n")).join("\n\n") +
  "\n"
