# agents_persona_behaviour: personas as tabletop player types with decision policies, plain table talk

Supersedes the voice/trait-rule parts of `agents_persona.md` (API, determinism, jitter, difficulty and the lie threshold are unchanged).
User feedback that drove it: agents roleplay too much, do not notice the Company failing or hedge, and are not recognisably greedy / assholes / pushovers.

## What changed
| file | change |
|---|---|
| `src/agents/persona_text.ts` | `VOICES` -> `TELLS` (one plain clause, `VOICES` kept as alias). `ARCHETYPE_TEXT` entries now `{blurb, rules[3-6], tells, goals, profile}`. New `SITUATIONS` (13 banded rules), `TALK_VOLUME`, plain `SURNAMES`. `TRAIT_RULES`, `GIVEN_NAMES` removed. GRUDGE_* kept (+ entries for the new ids) |
| `src/agents/persona.ts` | 29 archetypes (below), `group` on each spec, `ARCHETYPE_ALIASES`, new `archetypeLineup` (composition rules), `dialsOf`, `situationRules`, `typeRules` (new exports), new `personaPrompt`; `personaReveal` / `opponentProfile` updated. Exports `makePersona makeTable personaPrompt opponentProfile personaReveal` unchanged in shape |
| `test/agents_persona.test.ts` (updated), `test/agents_persona_behaviour.test.ts` (new, 24 tests) | determinism, roster, composition, stoplist, length, per-type decision checks |
| `scripts/persona_real.ts` (new) | REAL-model decision probe (see Evidence) |

## 1. Table talk, not costume
* Prompt "Table talk" section is a contract for every persona: competitive board-gamer at a real table, 1-2 short plain sentences (<30 words), plain modern English, no period costume prose / titles / flourishes / stage directions / narrated feelings / markdown, concrete asks and offers with numbers (£, shares, votes, VP). Personality shows in WHAT you ask for, concede and refuse.
* `Persona.style` is now a "tell": one plain clause (14 of them: blunt, chatty, evasive, over-friendly, dry, apologetic, clipped, jokey, precise, hesitant, confident, cold, needling, pushy). Prompt prints `Manner: <tell>`. Each archetype lists 3 tells; the seed picks one.
* `displayName` is one plain family name (`Garner`, `Dalton`...), no titles; none of them collides with the six game families. The prompt still opens `You are <name>, head of a family` (runtime tests rely on it) and tells the agent never to use that name at the table.

## 2. Roster: 29 types, grouped
Group is used by `archetypeLineup`; `lieClass` is now derived from the honesty centre (<.4 deceptive, >.6 honest).
* exploit (6): greedy, ruthless, backstabber, blackmailer, gaslighter, charming_liar
* soft (3): pushover, naive_idealist (= Newbie), social_player
* skill (4): optimiser, engine_builder, pragmatic_realist, rules_lawyer
* other (16): cautious_accountant (= Turtle), empire_builder (= Warmonger), kingmaker, bluffer, leader_hunter, opportunist, sandbagger, hedger, loyal_company_man (= Company Man), free_rider, reckless_gambler (= Gambler), chaos_agent, paranoid_recluse (= Paranoid), honest_broker, grudge_holder, parliament_schemer
* Old ids/names keep working through `ARCHETYPE_ALIASES` (social_climber -> social_player, penny_pincher -> greedy, blunt_bully -> ruthless, long_con_artist -> sandbagger, fair_weather_friend -> opportunist, plus nicknames: turtle, warmonger, newbie, gambler, company_man, paranoid, doormat, asshole, min-maxer...). Ids that other tests/scripts use (charming_liar, grudge_holder, cautious_accountant, naive_idealist, empire_builder, honest_broker...) kept their trait ranges, so the grudge tests still hold.
* Lineup (`archetypeLineup(seed, seats)`, only depends on those two): 3+ seats always have >=1 exploit and >=1 soft; 4+ seats also >=1 skill; each is drawn from its group by seed (every member of every group occurs, over 1000 seeds), the remaining seats are drawn from everything left, so doubled exploiters / doubled soft players / near-empty mixes all occur (6 seats: >=6 different group mixes; <10% of 4-seat tables hold 3 exploiters). Jitter per trait is unchanged (triangular draw inside the range).

## 3. What the prompt now says (about 4.2-4.9k chars, 750-860 words, about 1000-1150 tokens)
`PERSONA` (type + one-sentence blurb) / skill line / `Winning` (VP, £2 per VP, "follow these habits even where a colder player would not; drop one only if it would ruin your family", rank by VP per £, do not repeat one purchase) / `How a <Type> plays` (3-6 type rules) / `What you do in these situations` / `Deals, promises and lies` (honesty threshold, deceit, gaslight, grudge memory) / `Table talk` / optional `Private ambition`.
Situation rules (one line each, band picked by a dial computed from the persona's traits): consent requests, offers, votes, treasury/allocation, hiring, blackmail, Company in trouble, debt and gambles, threatened, asked for money, rival 4+ VP ahead, endgame, own cash (only for very low / high vanity).
Dials (`dialsOf`): hard = avg(greed, aggression, 1-trustingness, 1-flexibility) for consent / offers / hiring; menace for votes; drain = avg(greed, 1-companyLoyalty) for treasuries; companyLoyalty for Company trouble (0 = treat as a wreck, sell, let it fail if failure scores better; 1 = keep it alive, but stop when the cost beats the VP at stake); nerve for threats; generous for money asks; hunt for the leader; patience for the endgame; risk, blackmailLove, vanity direct.
Company trouble text uses the share swing (+/- shareValue per share = 2x), workshops' +1 VP if the Company fails, independent assets, and the "stop when cost > VP at stake" cut-off. It does not depend on any view.ts wording.

## Evidence
* Unit: `npx vitest run test/agents_persona.test.ts test/agents_persona_behaviour.test.ts test/agents_grudge.test.ts` -> 68 passed. Checks: determinism, 1000-seed composition (E/S/skill present at 4/5/6 seats), the exploiter's hard dial > .5 and the soft seat's < .4 in every 4-seat table, stoplist over 4000 generated prompts + reveals + profiles + all text tables, name format, prompt length bounds, per-type bands (greedy: never-free consent + drain + wreck; ruthless: hard >= .75, refuse-unless-paid, hurt the leader, escalate; pushover: say yes, accept lopsided, give in, hand over money; hedger/company man/free rider/gambler/turtle/sandbagger).
* REAL models through the proxy (`scripts/persona_real.ts`): one forced decision per scenario with the actual persona prompt, 7 scenarios (consent, offer, Company in trouble, threat, money ask, treasury, rival ahead).
  * Haiku 5.5, 12 types x 3 seeds x 7 = 252/252 calls. Consent: greedy and ruthless ask £6-8 ("pay £8 or I block every consent you ask for"), optimiser £4, kingmaker £2, hedger / free rider / turtle £6, pushover / newbie / social player / company man grant free. Offer: pushover and newbie accept the lopsided swap, all others counter (greedy £5.7, ruthless £6). Company shaky: greedy, ruthless milk it; pushover, newbie, social, company man, kingmaker prop it up; hedger, turtle, leader hunter hedge (sell shares, buy a workshop); free rider holds. Threat: pushover / newbie / social pay, greedy / free rider / optimiser refuse, leader hunter and ruthless retaliate. Money: pushover / newbie / social / company man gift £4, ruthless and hedger refuse, others lend with interest.
  * Sonnet 5.5, 8 types x 2 seeds x 7 = 112/112 calls (Sonnet rejects a forced tool, so `tool_choice: auto` and 1200 max tokens): same pattern (ruthless £7 consent and "next consent costs more", pushover free consent / gift £4 / pays the threat, hedger hedges, company man props up, leader hunter refuses the leader and retaliates).
  * Speech: lines are one or two plain sentences with numbers ("£7, paid now, and I consent. Next consent costs more.").
* tsc --noEmit clean after the change.

## Gaps and notes
* Prompt is at the top of the 700-1000 token target (about 1000-1150). The densest are greedy, ruthless, charming_liar. If it must shrink, drop the `Your own cash` / `Debt and gambles` lines first.
* The full agent loop (many decisions per game, mixed tables, the Company actually failing) was not run here: this change was verified decision-by-decision. The eval agent should run whole games and check Company-failure rates and VP spread per type.
* A forced `opts.archetype` can still duplicate another seat's type.
* Existing saved games with old ids resolve through aliases; `GRUDGE_ARCHETYPE` looks up the raw id, so an old saved persona simply gets no archetype sentence there.
* `test/agents_runtime.test.ts` "Sonnet 5.5 never gets disabled thinking or a forced tool" failed in my last run (`expected 'medium' to be 'low'`): it is about runtime thinking settings, not persona text, and runtime.ts is being edited by another agent.
