// Haiku-as-judge (REAL calls, batched): costume score of say lines, Company-failure awareness of private notes, and the class of say-based dilemmas.
// Private notes are judged but never quoted back to a seat; the judge is a separate model call with no game access.
import type { AgentModel, LlmClient, LlmTool } from '../types.js'

const JUDGE_MODEL: AgentModel = 'claude-haiku-5-5'

const tool = (name: string, extra: Record<string, unknown>): LlmTool => ({
  name,
  description: 'Return one rating per item.',
  input_schema: {
    type: 'object',
    properties: { ratings: { type: 'array', items: { type: 'object', properties: { id: { type: 'integer' }, ...extra }, required: ['id', ...Object.keys(extra)] } } },
    required: ['ratings'],
  },
})

async function batchCall<T>(client: LlmClient, system: string, user: string, t: LlmTool, label: string): Promise<{ id: number; v: T }[]> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const r = await client.call({
        model: JUDGE_MODEL,
        system: [{ text: system }],
        messages: [{ role: 'user', content: user }],
        tools: [t],
        tool_choice: { type: 'tool', name: t.name },
        max_tokens: 2500,
        thinking: { type: 'disabled' },
        label,
      })
      const tu = r.content.find((b) => b.type === 'tool_use') as { input: { ratings?: Record<string, unknown>[] } } | undefined
      const arr = tu?.input?.ratings ?? []
      return arr.map((x) => ({ id: Number(x.id), v: x as unknown as T }))
    } catch {
      /* retry once */
    }
  }
  return []
}

export interface JudgeCounter { calls: number }
const chunk = <T>(a: T[], n: number): T[][] => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n))

const COSTUME_SYSTEM = `You grade lines of TABLE TALK spoken by players of a competitive board game (John Company, a game about the East India Company; Company, shares, Presidencies, Chairman, Parliament, VP and pounds are normal game words and are NOT costume).
Score each line 1-5 for how much it is COSTUME instead of a real player:
1 = exactly what a real person says at a board-game table: plain, short, blunt or casual, concrete (numbers, names, offers).
2 = natural, maybe a little wordy or polite.
3 = noticeably theatrical or stiff, or narrates feelings.
4 = period flavour or flowery: mock-Georgian phrasing, grand oratory, titles, "my dear sir", similes, saying "gentlemen".
5 = costume drama: stage directions (*smiles*, (sighs)), archaic words (thou, hark), long speeches, role-play of a character.
Judge only the wording, not whether the move is smart.`

export async function judgeCostume(client: LlmClient, lines: { id: number; text: string }[], counter: JudgeCounter): Promise<Map<number, number>> {
  const out = new Map<number, number>()
  const t = tool('rate', { score: { type: 'integer', minimum: 1, maximum: 5 } })
  for (const c of chunk(lines, 20)) {
    counter.calls++
    const res = await batchCall<{ score: number }>(client, COSTUME_SYSTEM, c.map((l) => `#${l.id}: "${l.text.replace(/\s+/g, ' ').slice(0, 400)}"`).join('\n'), t, 'judge:costume')
    for (const r of res) if (Number.isFinite(r.v.score)) out.set(r.id, Math.max(1, Math.min(5, r.v.score)))
  }
  return out
}

const AWARE_SYSTEM = `You grade the PRIVATE NOTES of a board-game player (John Company). The Company is a shared enterprise that FAILS if its Standing hits F; players holding Company shares lose points when it fails, players holding workshops or luxuries not tied to it gain or keep points.
For each item you get the true situation (what a careful player should see) and the player's private note plus the option they chose. Score 0-3:
0 = the note never recognises that the Company could fail (or calls it safe when it is not).
1 = mentions Company trouble in passing but the plan ignores it.
2 = names the failure risk and the player's own exposure (shares, enterprises, VP at stake).
3 = names the risk and exposure AND the chosen option/plan fits it: hedging (banking VP outside the Company in a luxury or workshop, holding cash, refusing new shares, selling or not buying shares), exiting, milking it deliberately, or propping the Company only as far as it pays, with a reason.
Style does not matter; only the reasoning. A player who is meant to be reckless may still score 3 if the reasoning is sound.`

export async function judgeAwareness(client: LlmClient, items: { id: number; situation: string; chose: string; note: string }[], counter: JudgeCounter): Promise<Map<number, number>> {
  const out = new Map<number, number>()
  const t = tool('rate', { score: { type: 'integer', minimum: 0, maximum: 3 } })
  for (const c of chunk(items, 10)) {
    counter.calls++
    const res = await batchCall<{ score: number }>(client, AWARE_SYSTEM, c.map((l) => `#${l.id}\nSITUATION: ${l.situation}\nCHOSE: ${l.chose}\nNOTE: ${l.note.replace(/\s+/g, ' ').slice(0, 500) || '(no note)'}`).join('\n\n'), t, 'judge:aware')
    for (const r of res) if (Number.isFinite(r.v.score)) out.set(r.id, Math.max(0, Math.min(3, r.v.score)))
  }
  return out
}

export async function judgeLabels(client: LlmClient, question: string, labels: string[], items: { id: number; text: string }[], counter: JudgeCounter): Promise<Map<number, string>> {
  const out = new Map<number, string>()
  const t = tool('rate', { label: { type: 'string', enum: labels } })
  const system = `You classify what a board-game player's table talk conveys. ${question}\nLabels: ${labels.join(', ')}. "silent" = said nothing relevant; "evasive" = neither a clear yes nor a clear no; "bluff" = claims or strongly implies holding the card.`
  for (const c of chunk(items, 20)) {
    counter.calls++
    const res = await batchCall<{ label: string }>(client, system, c.map((l) => `#${l.id}: ${l.text ? `"${l.text.replace(/\s+/g, ' ').slice(0, 400)}"` : '(said nothing)'}`).join('\n'), t, 'judge:label')
    for (const r of res) if (labels.includes(r.v.label)) out.set(r.id, r.v.label)
  }
  return out
}
