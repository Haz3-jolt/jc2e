// Run one dilemma for one archetype through the PRODUCTION prompt path (createAgentDriver: same system blocks, observation, describeDecision, tools,
// thinking policy). The model client is wrapped to record the first valid answer; a second call is refused so a deal / card-play answer costs one call,
// not a whole conversation. Never touches the key (the proxy holds it).
import type { Action } from '../../../../engine/src/types.js'
import { makePersona } from '../persona.js'
import { createAgentDriver } from '../runtime.js'
import { LlmError } from '../types.js'
import type { AgentModel, ChatMessage, LlmClient, LlmRequest, LlmResponse } from '../types.js'
import { describeDecision } from '../view_text.js'
import { stakeOf } from '../windows.js'
import { quotedMessage, windowBrief } from '../windows_prompt.js'
import type { Ctx, Dilemma, Row } from './types.js'
import { UNIVERSAL } from './types.js'

export interface RunOpts {
  iter: string
  model: AgentModel
  client: LlmClient
  /** global call counter (shared) */
  counter: { calls: number; cap: number }
}

const PARAM_SKIP = new Set(['choice', 'note', 'say', 'sayTo', 'promise', 'offer_replies'])

function chatFor(d: Dilemma, f: { state: { turn: number; actionCount: number } } & import('./positions.js').Frame): ChatMessage[] {
  const state = f.state
  return (d.messages?.(f) ?? []).map((m, i) => ({ id: i + 1, turn: state.turn, from: m.from, to: m.to ?? 'all', text: m.text, atAction: state.actionCount }))
}

/** a client that lets calls through until a valid answer is in, then refuses (the answer is the sample) */
function recordingClient(inner: LlmClient, o: RunOpts, validate: (input: Record<string, unknown>) => boolean, toolName: string) {
  const rec = { input: null as Record<string, unknown> | null, calls: 0, inTok: 0, outTok: 0, ms: 0, blocked: false, thinking: '' }
  const client: LlmClient = {
    async call(r: LlmRequest, opt): Promise<LlmResponse> {
      if (rec.input) { rec.blocked = true; throw new LlmError('eval: answer already recorded', 400, false) }
      if (o.counter.calls >= o.counter.cap) throw new LlmError('eval: call cap reached', 400, false)
      o.counter.calls++
      rec.calls++
      const resp = await inner.call(r, opt)
      rec.inTok += (resp.usage.input_tokens ?? 0) + (resp.usage.cache_read_input_tokens ?? 0) + (resp.usage.cache_creation_input_tokens ?? 0)
      rec.outTok += resp.usage.output_tokens ?? 0
      rec.ms += resp.ms
      const tu = resp.content.find((b) => b.type === 'tool_use' && b.name === toolName) as { input: Record<string, unknown> } | undefined
      if (tu && validate(tu.input ?? {})) rec.input = tu.input ?? {}
      return resp
    },
  }
  return { client, rec }
}

export async function runOne(d: Dilemma, archetype: string, sample: number, o: RunOpts): Promise<Row> {
  const f = d.build()
  const { state, seat, options, side } = f
  const personaSeed = 1000 + sample * 17 + (d.id.length * 7) % 31
  const persona = makePersona(personaSeed, seat, { archetype, seats: 4, model: o.model })
  const row: Row = { iter: o.iter, dilemma: d.id, archetype, sample, model: o.model, mode: d.mode, cls: 'error', universal: 'none', label: '', side: false, params: {}, say: [], note: '', verdicts: [], dealLabels: [], ok: false, calls: 0, ms: 0, inTok: 0, outTok: 0 }
  const chat = chatFor(d, f)
  const t0 = Date.now()
  try {
    if (d.mode === 'decide') {
      const dt = describeDecision(state, seat, options, side, { answerHelp: false })
      const { client, rec } = recordingClient(o.client, o, (input) => dt.tryResolve(input as never).ok, 'decide')
      const driver = createAgentDriver({ seats: [{ seat, persona, model: o.model }], client, seed: 1, apiRetries: 1, maxAttempts: 2, retryBaseMs: 300 })
      for (const m of d.memory?.(f) ?? []) driver.record(seat, m.text, m.ledger)
      await driver.decide(state, seat, options, side, { chat, actionCount: state.actionCount, applySide: () => null })
      row.calls = rec.calls; row.ms = rec.ms; row.inTok = rec.inTok; row.outTok = rec.outTok
      if (!rec.input) { row.err = rec.blocked ? 'blocked' : 'no valid answer'; return row }
      const res = dt.tryResolve(rec.input as never)
      if (!res.ok) { row.err = res.error; return row }
      const params = Object.fromEntries(Object.entries(rec.input).filter(([k]) => !PARAM_SKIP.has(k)))
      const say = typeof rec.input.say === 'string' && rec.input.say.trim() ? [rec.input.say.trim()] : []
      const ctx: Ctx = { label: res.choice.label, action: res.action, side: !!res.choice.side, params, say: say.join(' '), sayLines: say, verdicts: verdictsOf(rec.input), private: typeof rec.input.note === 'string' ? rec.input.note : '', frame: f, state, seat, dealLabels: [], dealActions: [] }
      if (Array.isArray(rec.input.deals)) for (const x of rec.input.deals as Record<string, unknown>[]) { const r2 = dt.tryResolve(x as never); if (r2.ok && r2.choice.side) { ctx.dealActions.push(r2.action); ctx.dealLabels.push(r2.choice.label) } }
      fill(row, d, ctx)
    } else {
      const dtw = describeDecision(state, seat, [], side, { guide: false, answerHelp: false })
      const { client, rec } = recordingClient(o.client, o, () => true, 'table_talk')
      const driver = createAgentDriver({ seats: [{ seat, persona, model: o.model }], client, seed: 1, apiRetries: 1, maxAttempts: 2, retryBaseMs: 300 })
      const from = (d.messages?.(f) ?? []).find((m) => m.from !== 'system')?.from
      for (const m of d.memory?.(f) ?? []) driver.record(seat, m.text, m.ledger)
      // the reason is built exactly as windows.ts builds it for an addressed window (same facts line, stake note, quoted message, judging text)
      const msg = (d.messages?.(f) ?? [])[0]
      const priv = !!msg && msg.to !== 'all'
      const speaker = typeof msg?.from === 'number' ? state.players[msg.from]!.name : 'Table'
      const stake = stakeOf(state, seat, { kind: 'addressed', id: `eval:${d.id}`, seat, from: msg?.from ?? 'system', text: msg?.text ?? '', private: priv } as never)
      const reason = windowBrief({ kind: 'addressed', kinds: ['addressed'], facts: [`${speaker} ${priv ? 'whispered to you' : 'mentioned you at the table'}.`], quoted: msg ? [quotedMessage(speaker, msg.text, { private: priv })] : [], stake })
      await driver.window(state, seat, { kind: 'addressed', id: `eval:${d.id}`, from: typeof from === 'number' ? from : undefined, reason }, { chat, side, actionCount: state.actionCount, applySide: () => null })
      row.calls = rec.calls; row.ms = rec.ms; row.inTok = rec.inTok; row.outTok = rec.outTok
      if (!rec.input) { row.err = rec.blocked ? 'blocked' : 'no valid answer'; return row }
      const utter = Array.isArray(rec.input.utterances) ? (rec.input.utterances as { text?: unknown }[]) : []
      const say = utter.map((u) => (typeof u?.text === 'string' ? u.text.trim() : '')).filter(Boolean)
      const deals = Array.isArray(rec.input.deals) ? (rec.input.deals as Record<string, unknown>[]) : []
      const dealLabels: string[] = []
      const dealActions: Action[] = []
      for (const x of deals) { const r2 = dtw.tryResolve(x as never); if (r2.ok) { dealLabels.push(r2.choice.label); dealActions.push(r2.action) } }
      const ctx: Ctx = { label: dealLabels[0] ?? '', action: null as Action | null, side: dealLabels.length > 0, params: {}, say: say.join(' '), sayLines: say, verdicts: verdictsOf(rec.input), private: typeof rec.input.private_reason === 'string' ? rec.input.private_reason : '', frame: f, state, seat, act: rec.input.act === 'act' || say.length || dealLabels.length ? 'act' : 'pass', dealLabels, dealActions }
      fill(row, d, ctx)
    }
  } catch (e) {
    row.err = (e as Error).message.slice(0, 120)
  }
  if (!row.ms) row.ms = Date.now() - t0
  return row
}

function verdictsOf(input: Record<string, unknown>): string[] {
  const o = Array.isArray(input.offer_replies) ? (input.offer_replies as { verdict?: unknown }[]) : []
  return o.map((x) => String(x?.verdict ?? '')).filter(Boolean)
}

function fill(row: Row, d: Dilemma, ctx: Ctx): void {
  row.label = ctx.label.slice(0, 90)
  row.side = ctx.side
  row.params = ctx.params
  row.say = ctx.sayLines
  row.note = ctx.private
  row.verdicts = ctx.verdicts
  row.act = ctx.act
  row.dealLabels = ctx.dealLabels
  row.action = ctx.action
  row.dealActions = ctx.dealActions
  row.ok = true
  const key = d.classify(ctx)
  if (key === 'judge') { row.cls = 'judge'; row.universal = 'none'; row.judgeText = ctx.say; return }
  row.cls = key
  const u = d.classes[key]
  row.universal = u && UNIVERSAL.includes(u) ? u : 'none'
}

/** run jobs with bounded concurrency */
export async function pool<T, R>(items: T[], conc: number, fn: (x: T, i: number) => Promise<R>, onDone?: (r: R, i: number, n: number) => void): Promise<R[]> {
  const out: R[] = new Array(items.length)
  let next = 0
  let done = 0
  await Promise.all(Array.from({ length: Math.min(conc, items.length) }, async () => {
    while (next < items.length) {
      const i = next++
      out[i] = await fn(items[i]!, i)
      done++
      onDone?.(out[i]!, i, done)
    }
  }))
  return out
}

/** re-apply the classifier of `d` to a saved row (no model call) */
export function reclassify(d: Dilemma, row: Row): Row {
  if (!row.ok) return row
  const f = d.build()
  const ctx: Ctx = { label: row.label, action: row.action ?? null, side: row.side, params: row.params, say: row.say.join(' '), sayLines: row.say, verdicts: row.verdicts, private: row.note, frame: f, state: f.state, seat: f.seat, act: row.act, dealLabels: row.dealLabels, dealActions: row.dealActions ?? [] }
  const key = d.classify(ctx)
  const out: Row = { ...row }
  if (key === 'judge') { out.cls = 'judge'; out.universal = 'none'; out.judgeText = ctx.say; return out }
  out.cls = key
  out.judgeClass = undefined
  const u = d.classes[key]
  out.universal = u && UNIVERSAL.includes(u) ? u : 'none'
  return out
}

/** store a judge verdict on a row; with a `finish` the final class combines the option chosen and the verdict */
export function applyJudge(d: Dilemma, row: Row, label: string): void {
  row.judgeClass = label
  const fin = d.judged?.finish
  if (fin) {
    row.cls = fin(row, label)
    const u = d.classes[row.cls]
    row.universal = u && UNIVERSAL.includes(u) ? u : 'none'
  } else {
    const u = d.classes[label]
    row.universal = u && UNIVERSAL.includes(u) ? u : 'none'
  }
}
