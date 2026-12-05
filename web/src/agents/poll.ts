// The poll: ONE short model call that asks a seat whether a window is worth interfering in. It rides on the core runtime on purpose:
//   * the request is built by runtime.ts (`driver.window`): tools = the fixed [decide, table_talk] pair, system = cached rules + cached persona + the seat's own
//     private notebook, then a compact situation line and only the table talk the seat has not seen. A pass therefore costs ~1.4-2k uncached tokens;
//   * the words that make it a negotiation judgement (stake note, direct benefit vs longer-term narrative, kind-specific reasons, quoted human lines) arrive in
//     `TalkWindow.reason`, built by windows_prompt.ts;
//   * usage, the seat's memory (notebook_note, the ledger of promises it made), retries, privacy and the abort signal are the runtime's, so the budget the
//     table enforces sees every poll.
// The tool schema is NOT redefined here: a different tool list would invalidate the prompt cache of every seat. TALK_TOOL below is the one in runtime.ts.
import type { Action, GameState, PlayerId } from '../../../engine/src/types.js'
import { TALK_TOOL, TALK_TOOL_NAME } from './runtime.js'
import type { RuntimeDriver } from './runtime.js'
import type { TalkResult, TalkWindow } from './types.js'

export { TALK_TOOL, TALK_TOOL_NAME }

/** The part of the runtime driver the windows use (tests may supply a stub). */
export type WindowDriver = Pick<RuntimeDriver, 'seats' | 'isAgent' | 'window' | 'record' | 'usage'> & Partial<Pick<RuntimeDriver, 'config' | 'memory'>>
export type PollHelpers = Parameters<RuntimeDriver['window']>[3]
export type PollFn = (driver: WindowDriver, state: GameState, seat: PlayerId, win: TalkWindow, helpers: PollHelpers) => Promise<TalkResult>

/**
 * Ask `seat` about `win`. Resolves with its TalkResult (deals NOT yet applied: windows.ts applies the replies in seat order). Rejects only on abort
 * (timebox or leave); model / API trouble comes back as a pass with `skipped` set. `act` is always consistent with the content: a reply that says nothing
 * and deals nothing is a pass, whatever the model wrote in `act`.
 */
export const pollSeat: PollFn = async (driver, state, seat, win, helpers) => {
  const r = await driver.window(state, seat, win, helpers)
  const act: TalkResult['act'] = r.say.length > 0 || r.deals.length > 0 ? 'act' : 'pass'
  return act === r.act ? r : { ...r, act }
}

// ───────────────────────────── schema check (tests, debug panel) ─────────────────────────────
/** Violations of the table_talk schema by a raw tool input (empty = fine). The runtime is lenient on purpose (it drops what it cannot use); this is the strict reading. */
export function checkTalkInput(input: unknown, seats: number): string[] {
  const bad: string[] = []
  if (!input || typeof input !== 'object') return ['input is not an object']
  const o = input as Record<string, unknown>
  const allowed = new Set(['act', 'private_reason', 'utterances', 'deals', 'notebook_note'])
  for (const k of Object.keys(o)) if (!allowed.has(k)) bad.push(`unknown field ${k}`)
  if (o.act !== 'pass' && o.act !== 'act') bad.push('act must be "pass" or "act"')
  if (o.utterances !== undefined) {
    if (!Array.isArray(o.utterances)) bad.push('utterances must be an array')
    else {
      if (o.utterances.length > 4) bad.push('more than 4 utterances')
      for (const u of o.utterances as Record<string, unknown>[]) {
        if (typeof u?.text !== 'string' || !u.text.trim()) bad.push('an utterance has no text')
        else if (u.text.length > 400) bad.push('an utterance is longer than 400 characters')
        const to = u?.to
        const n = typeof to === 'string' && /^\d+$/.test(to) ? Number(to) : NaN
        if (to !== 'all' && !(n >= 0 && n < seats)) bad.push(`an utterance addresses ${String(to)}`)
      }
    }
  }
  if (o.deals !== undefined) {
    if (!Array.isArray(o.deals)) bad.push('deals must be an array')
    else {
      if (o.deals.length > 3) bad.push('more than 3 deals')
      for (const d of o.deals as Record<string, unknown>[]) if (!Number.isInteger(d?.choice) || (d.choice as number) < 1) bad.push('a deal has no valid choice number')
    }
  }
  if (o.act === 'pass' && (((o.utterances as unknown[] | undefined)?.length ?? 0) > 0 || ((o.deals as unknown[] | undefined)?.length ?? 0) > 0)) bad.push('act "pass" with utterances or deals')
  return bad
}

export type { Action }
