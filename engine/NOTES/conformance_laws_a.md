# Conformance audit: laws_a (law cards 31-43)

Sources: Bridge fronts txt pages 4-5 + card images (bridge_front_4/5.png), rules p13 (extra actions), p20-26 (Trade, Deploy, Administer, China, GG), p27 (Revenue), p34-36 (Parliament), p11 (London).
Tests: `engine/test/conformance/laws_a.test.ts` (ids below are in the test names). Status: PASS / FIXED / AMBIGUOUS / MISSING / N/A.

## G. Common (all 13 laws)
| id | clause | status |
|---|---|---|
| G1 | number, starting support, bottom icon (target OR TAX/POWER/BONUS label), extra action match the printed card; none is a dilemma | PASS |
| G2 | PM stops at the first dial space matching the icon, cw or ccw, from every start position | PASS (start space itself never counts: the arm must move; see Ambiguities) |
| G3 | support >= 0 passes: law placed among passed laws, PM takes a passed-law token; policy consequence resolves before the law's immediate text | PASS |
| G4 | support <= -1 fails: law discarded (not passed), no immediate effect, Opposition Leader becomes PM, no token | PASS |
| G5 | boundary: -1 fails, 0 passes | PASS |
| G6 | only the most recently passed law that HAS an extra action grants one (laws without one are skipped) | PASS |
| G7 | laws without an extra action (32, 34, 36, 38, 40, 41, 42, 43) offer none | PASS |

## 31 Calico Acts (+1, gear/manufacturing, extra: buy a workshop)
| id | clause | status |
|---|---|---|
| C1 | extra action after the main action: buy a workshop for £5; opportunity marker not moved | PASS |
| C2 | extra workshop costs £5 even under Industry Subsidy (card 44 note) | PASS |
| C3 | extra is optional / skipped if unaffordable | PASS |
| C4 | extra does not benefit from the opportunity marker (a doubled main action still leaves exactly one extra) | PASS |
| C5 | when passed players gain £2 per manufacturing enterprise (workshops only, not luxuries/shipyards) | PASS |
| C6 | policy (Bonus/manufacturing) resolves first, then the £2 gains | PASS |
| C7 | failed law: no gain | PASS |
| C8 | start of Revenue: Balance -= floor(Balance/7) | PASS |
| C9 | penalty skipped after deregulation and when the law is not in effect | PASS |
| C10 | penalty applied before expenses | PASS |
| SC1 | 1758 / 1813 start with Calico Acts passed: extra action available | PASS |

## 32 Envoy to China (-3, anchor/shipping, no extra)
| E1 | when passed, if the office does not exist create it; hired immediately by the Chairman who may promote any writer (every writer of every Presidency offered, nepotism rule applies) | PASS |
| E2 | office already exists: nothing created/hired | PASS |
| E3 | Trade in China worth £5 per export icon (£4 without); Superintendent still takes £1/icon | PASS |

## 33 Army Spending (-4, TAX, extra: enlist an officer)
| A1 | extra action enlist officer | PASS |
| A2 | place 2 regiments in each Army | PASS |
| A3 | supply never blocks (rules p6 proxies; `regimentSupply` now has max(1,..) and `addRegiment` always adds) | PASS (another auditor changed the limit logic; test documents it) |
| A4 | failure: nothing placed | PASS |

## 34 Board of Control (0, POWER, no extra)
| B1 | once per turn, after an office other than the Chairman finishes acting the PM may remove its holder: piece to its supply (not pensioner), card to Vacant Offices | PASS |
| B2 | PM may decline; the same office is not asked again | PASS |
| B3 | once per turn: after a removal no more windows | PASS |
| B4 | never after the Chairman | PASS |
| B5 | not in effect unless passed | PASS |
| B6 | Governors are offices: a window opens after each Governor finishes acting | FIXED: `ops/presidency.ts` only offered the window after the whole Presidency unit (President). Now also called when a Governor position finishes (`boardOfControlWindow(g, governor_<region>)`); `acted` push made idempotent for re-entry. |

## 35 Debt Restructure (-3, TAX, extra: seek a share)
| D1 | extra seek a share (pays the Stock Exchange price) | PASS |
| D2 | Debt marker to the leftmost space (0) from any value | PASS |
| D3 | TAX label matches the first Tax space; consequence before the law text | PASS |

## 36 Inclosure Acts (-4, BONUS)
| I1 | each family member on a prize earns the family £1 in Bonuses | PASS |
| I2 | not without the law | PASS |
| I3 | stacks with workshop / fitted-ship bonuses | PASS |

## 37 Tenure Limits (0, POWER, extra: gain a single writer after any action other than enlist writer)
| T1 | extra = ONE writer (the >=4 vacancies double-writer bonus does not extend it) | PASS |
| T2 | no extra when the main action was enlist writer | PASS |
| T3 | doubled main action still gives a single extra writer | PASS |
| T4 | the Chairman always retires in the first step (Attrition) without a roll; goes to Pensioners, becomes former Chairman | PASS |
| T5 | without the law low die: no retirement | PASS |
| T6 | other offices still roll | PASS |

## 38 Sepoy Recruitment (-3, BONUS)
| S1 | regiments no longer add to Company expenses (officers do, Commanders never) | PASS |
| S2 | in attacks against the Company each unrest is worth +1 strength (2) | PASS |
| S3 | end-to-end Revenue expenses | PASS |

## 39 Ship Subsidy (-3, TAX, extra: buy a shipyard)
| SS1 | extra buy shipyard (£2) | PASS |
| SS2 | fitting costs the Manager of Shipping £2 (£3 without) | PASS |
| SS3 | private firms' fitting cost £2 | PASS |

## 40 Trade Regulations (-1, anchor/shipping)
| TR1 | the President's bonus (£1 per order filled) goes to the Company Balance instead of the President; writers' £1 unaffected | PASS |

## 41 Zamindar Taxes (-2, company share)
| Z1 | all Governors +1 die | PASS |
| Z2 | failed (and catastrophic) Administer places 2 unrest | PASS |
| Z3 | Governor General successful Govern: additional £3 as part of the bonus | PASS |
| Z4 | GG failed Govern: 2 unrest in each region | PASS |
| Z5 | the £3 is part of the officeholder bonus ledger (promise "take my officeholder's bonus") | PASS (ledger call was added by another auditor) |

## 42 Treasure Reform (-3, company share)
| TF1 | all loot (tower £4/level + faceup loot token) goes to the Company Balance; nobody and no bank share | PASS |
| TF2 | trophies / governorship unaffected | PASS |

## 43 Governor General (+1, anchor/shipping)
| GG1 | DoT becomes GG (fatigue, treasury, holder kept); all Governors become pensioners; Governor/DoT cards leave play; partially built Company ships returned; regions stay Company-controlled | PASS |
| GG2 | printed support / icon | PASS |
| GG3 | no new Governors when more regions become Company-controlled | PASS |
| GG4 | GG acts in the DoT slot: +£3 per Company-controlled region first | PASS |
| GG5/5b | region loss skips Governor Elimination (no Governor offices exist) | PASS |
| GG6 | vacant DoT: GG vacant, hired like the DoT | PASS |
| GG7 | GG subject to attrition | PASS |
| GG8 | Hiring phase: Chairman hires the GG | PASS |

## Ambiguities / chosen readings (behaviour kept)
* Dial start space: the PM must turn the arm at least one space; a match on the current space does not count. (Rules p34: "stop at the first space that matches".)
* Board of Control and the President: the window is offered after the whole Presidency unit (President, Commander, Governors) rather than directly after the President's Trade; the Commander is not an office. Governors now get their own window (FIXED above).
* Treasure Reform and the "Loot Minimum" (rules p23, bank tops loot up to officers+1): with Treasure Reform nobody is paid, so no top-up is made; the Balance gains exactly tower*4 + faceup loot.
* Calico Acts "players gain £2 per manufacturing enterprise": invested workshops are not enterprises (not counted), same as policy targets.
* Calico Acts penalty vs firms' start-of-Revenue expenses: firms act first (`firmRevenueAdvance`), then the law step; firm expenses never touch the Company Balance so the order is immaterial.
* The extra writer of Tenure Limits may go to any Presidency; it never gets the vacancy bonus.
