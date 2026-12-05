# Agent personas (web/src/agents/persona.ts, persona_text.ts)

Pure TS (no DOM, no engine imports). Deterministic from (gameSeed, seat, opts).

## API
```ts
makePersona(gameSeed, seat, opts?: { archetype?: string /*id or name*/; model?: PersonaModel; difficulty?: 'novice'|'standard'|'sharp'; seats?: number /*table size, default 6*/ }): Persona
makeTable(gameSeed, seats, opts?): Persona[]
personaPrompt(p): string          // persona section of the system prompt (~530-640 words, ~3.1-3.6k chars, ~700-850 tokens). PRIVATE.
opponentProfile(p): string        // one-paragraph blurb for AFTER the game
personaReveal(p): string[]        // bullet lines for a debrief (archetype, lie threshold, extremes, secret goal)
nameForSeat(seed, seat): string   // distinct Georgian names per game
archetypeLineup(seed, seats?): string[]   // archetype ids in seat order (without replacement)
ARCHETYPES / ARCHETYPE_IDS / archetypeById / archetypeTagline(id)
lieThresholdVP(honesty), earlyConcessionVP, grudgeTurns, horizonTurns, chatBudget(traits), lieDisposition, lieClassOf(p), bandOf/bandWord
```
`Persona` = `{ id, archetype (display name), displayName, traits, style, secretGoal?, model, archetypeId, difficulty, seed, seat }` (JSON-safe).
`Traits` (17, all 0..1): risk, honesty, deceitSkill, gaslighting, greed, loyalty, grudge, patience, sociability, aggression, trustingness,
flexibilityOnEarlyDeals, paranoia, vanity, companyLoyalty (1 = Company first, 0 = family first), parliamentScheming, blackmailLove.

## Design
* 18 archetypes, each a `[lo,hi]` range per trait; the per-seed value is drawn triangularly inside the range (clusters near centre), 2 dp, independent sub-stream per trait.
  Each archetype has a `lieClass` (deceptive 6 / mixed 7 / honest 5) derived from the honesty centre.
* Lineup: `archetypeLineup(seed, seats)` draws without replacement; the number of deceptive and honest seats is binomial-ish (about 36% / 40%), so tables range from
  all-honest to liar-heavy, usually mixed (>70% of 6-seat tables have >=1 liar and >=1 honest agent; tested). Seat i takes lineup[i]; depends only on (seed, seats).
  If the caller knows the table size it should pass `seats` (the same value to every seat) so that the mix is stratified for that size; makeTable does this.
* Difficulty only nudges deceitSkill/patience (+-0.1), trustingness (-+0.1), paranoia (+-0.05) and swaps the one-line skill instruction. Default model: Sonnet 5.5,
  except `novice` which defaults to Haiku 5.5 (override with `opts.model`). Haiku-vs-Sonnet quality for long-horizon play is untested here.
* Prompt: trait numbers become concrete rules. Always present: win condition, binding/non-binding rules (only immediate transfers and issued promise cards bind),
  a lie threshold in VP ("break a verbal promise when it gains about X VP", X = 0.3 + 6*honesty^1.5), deception skill, gaslighting behaviour, early-deal concession (up to
  3 VP worse than fair in the first third), grudge memory, planning horizon, chat budget, voice, fourth-wall guard (never reveal persona; do not deny being a machine if sincerely asked).
  Variable: the 9 most extreme (furthest from 0.5) trait rules, then the secret goal (80% of personas).
* Text lives in persona_text.ts (voices, blurbs, goals, per-trait 5-band rules). Add an archetype = one `A(...)` in persona.ts + one ARCHETYPE_TEXT entry (tests enforce both).
* "Never import agents code into the engine": satisfied; this module imports nothing else.

## Integration hints (for the agent runner)
* Call `personaPrompt(persona)` once per seat and put it in the cached system prefix (stable per game, so prompt caching works).
* Show `opponentProfile`/`personaReveal` only when `state.over`; the UI must not display `persona.traits` or archetype during play.
* Seat display name: `persona.displayName` is a nickname for chat; the game's own family names (playerName) remain the authority in the log.

## Gaps
* No per-game learning/memory of opponents (that belongs to the runner's notes).
* Prompt says "VP" thresholds in rough VP-equivalents; the runner may add the current £-per-VP rate. Trait mapping is untested against real model behaviour (no API calls made here).
* A forced `opts.archetype` can duplicate another seat's archetype; the caller is responsible for distinctness then.
