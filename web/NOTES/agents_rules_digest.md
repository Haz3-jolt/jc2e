# agents_rules_digest: system-prompt knowledge for LLM agent players

Files (all new, pure TypeScript, no DOM, no engine-rule imports; template-string modules instead of .md so esbuild and tsx import them identically):
`web/src/agents/prompts/rules.ts` (RULES_DIGEST), `strategy.ts` (STRATEGY_PLAYBOOK), `phases_playbook.ts` (PHASES_PLAYBOOK), `kinds_playbook.ts` (KIND_GROUPS, KIND_PLAYBOOK, KINDS_PLAYBOOK), `index.ts` (public API), test `web/test/agents_prompts.test.ts`.

## Public API (`web/src/agents/prompts/index.ts`)
- `RULES_DIGEST: string` (~8k tokens): scoring, ending, turn order, family actions and every office, economy and Revenue arithmetic, India/events/attacks, Parliament (dial, laws, voting), Power, cards, binding vs non-binding, Deregulation/firms, Crown, and how to read the observation JSON (section 14, matches `agentObservation`).
- `PLAYBOOK: string` = `STRATEGY_PLAYBOOK` (VP-equivalents, shape of a game, carry vs let the Company fail, Standing slack, Debt, dividends, office play, blackmail defence, negotiation craft with lying) + `PHASES_PLAYBOOK` + `KINDS_PLAYBOOK` (all 71 pending kinds: meaning, usual best answer, trap).
- `ANSWER_CONTRACT: string`: the `decide({choice, note?, say?, ...option params})` contract (1-based option numbers; main options end the decision; DEALS AND CARD PLAYS execute at once and re-ask; numeric ranges are one parametrised option).
- `systemKnowledge(): string` = RULES_DIGEST + PLAYBOOK + ANSWER_CONTRACT (~72k chars, ~17-18k tokens; byte-identical for every seat and decision: put it first and mark it cacheable; persona, notes, observation and decision text come after).
- `kindPlaybook(kind): string | undefined`, `KIND_PLAYBOOK: Record<kind, text>`: the single line for the pending kind, if the harness wants to repeat it next to the decision.
- `decideToolSchema(answerSchema?)`: adds `note` and `say` to `DecisionText.schema` (from `describeDecision`) and returns the Anthropic tool input schema; `DECIDE_TOOL_NAME = 'decide'`, `DECIDE_EXTRA_PROPERTIES`, `PROMPT_VERSION`, `approxTokens(text)`.

## Verification
- `test/agents_prompts.test.ts` (23 tests): every handler kind in the engine's MODULES has exactly one playbook entry (no extras); the digest's numbers are asserted against engine data (prize table, stock prices, Standing/Debt tracks, Power Award table, scenarios, policy dial and start spaces, regions/orders/exports/loot, alliances, Governor dice, storm die, 20 event tiles, all 26 laws with starting support and policy icon, spouses VP/discount, power and votes of prestige cards, blackmail power icons, 6 failure cards); token budget 12k-19.5k; no backticks/backslashes/dollar-brace/em dashes; section 14 matches the top-level keys of a real `agentObservation`.
- `cd web && npx tsc --noEmit` clean; `npx vitest run test/agents_prompts.test.ts` 23/23; module bundles with esbuild (browser, ESM) and imports in tsx.
- Claims were checked against engine code and NOTES (revenue.ts order, expenses, loans, expectations, dividends, family.ts/hiring/ops units, parliament_vote, final.ts, london.ts, cards notes), not only the rulebook. Engine readings that differ from a naive reading are stated in the digest: loans zero the Balance (so a loan turn also misses Expectations), Balance is allocated to treasuries before Revenue, Debt converts waiting Stock Exchange pieces, the GG gets no Envoy/transfers, Power track tree swap, Opposition Leader becomes PM only when the law fails with votes against, firm ships are not Company expenses.

## Notes for the harness owner
- The digest's section 14 describes the humanized observation of `view.ts` (names, not ids). `boardReference()` is referenced for borders/order links (the digest lists orders, loot and exports only); put both in the static prefix.
- The kind playbook uses engine field names in braces only to explain what a choice does; the agent answers with option numbers and the parameters named in the decision text.
- `agents_view.test.ts` had one failing test (another seat's blackmail name in the forbidden-strings check) at the time of my run; not related to these files.

## Gaps / judgement calls
- Strategy numbers are heuristics from the engine's own bot tuning notes (borrowing, no Governor General Govern, 3-4 trade dice, deploy at net dice 3+), not solved play; Haiku may follow the long text less well, in which case inject `kindPlaybook(kind)` next to the decision and trim `PHASES_PLAYBOOK`.
- Token counts are estimates (no tokenizer offline); budget test uses 3.9 chars per token.
- No hybrid logic: nothing here chooses an action; single-option decisions are resolved by `DecisionText.forced`.
- Firms, Crown and Draft Variant are summarised more thinly than the core game.

## Audit pass (verify:rules-digest), PROMPT_VERSION jc2e-agent-knowledge-2
Independent check of every claim in `prompts/*` against engine code (phases/ops/mech/data), engine NOTES and `docs/text/John_Company_Rules.txt`, plus a skeptical-player read of the strategy. Backup of the pre-audit files: scratchpad `prompts_backup/` (not in the repo).

Factual errors fixed (digest):
- Invested workshops: the digest said they are not enterprises for Tax/Bonus/Power. Engine and rulebook: an invested workshop keeps its manufacturing icon, 2 votes and counts for policies and Power; it only loses the £1 Bonus and the +1 VP on Company failure. Covered by a new test (`targetItems`).
- shareValue starts at 2 in 1813 (1 elsewhere).
- Company failure flow: Revenue failure still runs that turn's Events, then Final Scoring; failure in Events/Parliament skips the rest (no Parliament, NO Upkeep paid, Power Award row of the failure turn). The digest said only "after the current step".
- London display: unclaimed cards are DISCARDED and refilled (not just "refilled").
- Board of Control is once per turn; Tenure Limits' extra writer is not given after an Enlist writer action; extra actions never double.
- Commander seat: a challenger needs STRICTLY more pieces and at least one officer in the box.
- Writer on a closed order returns to the owner's supply (not "goes home" to the Presidency box).
Omissions that would have hurt play, now stated: Deploy needs at least 1 net die; ALL ready officers in the Army (other families' too, no consent) are used and roll the 6-loss die; China ships are Company ships only (Manager buys there, Director transfers, GG builds); officers in training cost nothing, officers in an Army cost £1/turn; failed Trade can be retried and unspent treasury money stays; vacant President (Chairman orders, cannot Trade/fund alliances); Expectations and dividends use THIS turn's income only (the whole Balance is re-allocated); scenario start states (Balance £5, treasuries, Royal Protection/Calico/Military Oversight at start, 1813 shareValue 2); dilemma dial icons (Impeachment POWER, Relief TAX, War TAX, Masses social, Old Ideas none); each enterprise card votes once per vote across rounds; Company Fraud is capped at the Balance; Mercantile/Diplomatic round the halved dice down and 0 dice fails; no atomic swap.
Kind playbook: skip_retirement ends ALL retirements of the season; Becky Sharp take_deck_top; emergency_merge (was merge); Chairman must allocate last turn's leftover too; others' officers in deploy_pieces; China ships; vote cards once per vote; Fraud cap.

Strategy changes (skeptical-expert read):
- Prize price per VP was "about £2 once upkeep is counted": true only for 1 upkeep left. Now a table (P5 £2.0/VP at U=1, £2.7 at U=3, £1.7 in the final retirement; P2/P3 £3.5 at U=3), prize window-tax exposure (P5 = £4 per window tax) and the 18-piece budget.
- Trade dice rule replaced by a marginal rule (extra die worth it when delta-P x (stake + about £3 office) >= £1: 3 dice under about £8, 4 from about £8-10, 5 from about £14); dice are Company money and unspent treasury stays, so 3 dice is not a safe default for rich orders. Matches the engine bot's own knobs (+1/+2 dice at stake 8/16).
- Added: Commander loot economics (personal income, round-robin starting with the Commander, others' officers), law-by-law good/bad notes, PM mechanics (hopeless law as a way to hand the dial to an ally, final-turn tax/window-tax stripping of cash-poor rivals), pipeline from writers/officers to offices (who hires what), seeker/Chairman Debt coordination, how to make future obligations binding (collateral, promise cards, staged payments) and rough price anchors, a firms section (founding cost, expenses, dissolution risk, special retirement), an endgame sequence, and a calibration paragraph from naive bot self-play (Company fails 28% in 1710, 44% in 1758/1813, 68% in Long 1710; about half of failures start with emergency loans; naive winners 14-20 VP).
- Token budget: static prompt is now about 84k chars (about 21.5k tokens by the 3.9 chars/token estimate); the budget test cap moved to 24k. Haiku may need `kindPlaybook(kind)` injection and a trimmed `PHASES_PLAYBOOK`; Sonnet should be fine.

Still open: Crown/draft/firm edge rules are thin; strategy numbers beyond the arithmetic are heuristics; `agents_view_adversarial.test.ts` positive-control test failed in my run (not related to the prompt files).
