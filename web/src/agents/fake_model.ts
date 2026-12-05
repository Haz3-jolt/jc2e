// A deterministic (seeded) FAKE language model behind the same LlmClient interface as the real proxy client: zero cost, no key.
// It picks a random LEGAL choice from the structured facts the runtime attaches to the request (`meta.choices`, never sent to Anthropic),
// fills option parameters inside their ranges, sometimes talks (say / whisper), writes notes, and sometimes misbehaves (invalid answer, text
// instead of a tool call, thrown API error, a "doomed" decision that is invalid on every attempt) so retries and the bot fallback get exercised.
// Also used by web/serve.mjs (bundled on demand with esbuild) when FAKE_LLM=1 or the request carries `x-fake-llm: 1`.
import { LlmError } from './types.js'
import type { FakeMeta, LlmClient, LlmContentBlock, LlmRequest, LlmResponse, LlmUsage } from './types.js'
import type { ChoiceInfo, ParamSpec } from './view_text.js'

export interface FakeOptions {
  seed?: number
  /** first attempt answers with a number that is not an option (or a bad parameter) */
  invalidRate?: number
  /** the call throws a retryable 529 */
  throwRate?: number
  /** the answer is prose instead of a tool call */
  textOnlyRate?: number
  /** the decision is invalid on EVERY attempt (forces the bot fallback) */
  doomedRate?: number
  sayRate?: number
  whisperRate?: number
  /** chance to pick a deal / card play instead of a main option when deals are offered */
  dealRate?: number
  /** chance to follow meta.hint (the rule bot's answer) when one is attached */
  hintRate?: number
  /** chance that a negotiation window is answered with "pass" */
  passRate?: number
  noteRate?: number
  /** simulated latency per call */
  latencyMs?: number
}
export const DEFAULT_FAKE: Required<FakeOptions> = {
  seed: 1, invalidRate: 0.04, throwRate: 0.02, textOnlyRate: 0.02, doomedRate: 0.004, sayRate: 0.25, whisperRate: 0.08, dealRate: 0.06, passRate: 0.78, hintRate: 0.85, noteRate: 0.4, latencyMs: 0,
}
/** every fault switched off (deterministic happy path) */
export const NO_FAULTS: FakeOptions = { invalidRate: 0, throwRate: 0, textOnlyRate: 0, doomedRate: 0 }

export interface FakeStats {
  calls: number
  invalid: number
  thrown: number
  textOnly: number
  doomed: number
  deals: number
  says: number
  notes: number
  summaries: number
  cacheReads: number
}
export const zeroFakeStats = (): FakeStats => ({ calls: 0, invalid: 0, thrown: 0, textOnly: 0, doomed: 0, deals: 0, says: 0, notes: 0, summaries: 0, cacheReads: 0 })

function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
function hash32(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}
const approxTok = (s: string): number => Math.ceil(s.length / 3.9)

/** the subset of an LlmRequest the fake reads (the server passes the raw JSON body) */
export type FakeBody = Pick<LlmRequest, 'model' | 'system' | 'messages' | 'tools'> & Partial<Pick<LlmRequest, 'meta' | 'thinking' | 'label'>>

function textOf(m: { content: string | LlmContentBlock[] } | undefined): string {
  if (!m) return ''
  if (typeof m.content === 'string') return m.content
  return m.content.map((b) => (b.type === 'text' ? b.text : b.type === 'tool_result' ? b.content : '')).join('\n')
}

/** Fallback when the request carries no `meta` (server-side fake called by something else): read the numbered options out of the prompt text. */
function parseChoices(text: string): { choices: ChoiceInfo[]; mainCount: number } {
  const choices: ChoiceInfo[] = []
  const dealAt = text.indexOf('DEALS AND CARD PLAYS')
  const re = /^(\d+)\. (.*)$/gm
  let m: RegExpExecArray | null
  let mainCount = 0
  while ((m = re.exec(text))) {
    const n = Number(m[1])
    if (n !== choices.length + 1) continue
    const side = dealAt >= 0 && m.index > dealAt
    choices.push({ n, label: m[2]!.slice(0, 80), group: '', side, covers: 1 })
    if (!side) mainCount++
  }
  return { choices, mainCount }
}

export class FakeModel {
  readonly opts: Required<FakeOptions>
  readonly stats: FakeStats = zeroFakeStats()
  private rng: () => number
  private counter = 0
  /** prompt-cache simulation: prefix keys already written */
  private cached = new Map<string, number>()
  constructor(opts: FakeOptions = {}) {
    this.opts = { ...DEFAULT_FAKE, ...opts }
    this.rng = mulberry32(this.opts.seed)
  }

  private pick<T>(xs: T[]): T {
    return xs[Math.floor(this.rng() * xs.length)]!
  }

  private fillParams(params: ParamSpec[] | undefined, safe: boolean): Record<string, unknown> {
    const out: Record<string, unknown> = {}
    for (const p of params ?? []) {
      if (p.optional && !safe && this.rng() < 0.5) continue
      if (p.type === 'int') {
        const lo = p.min ?? 0
        const hi = Math.max(lo, p.max ?? lo + 3)
        out[p.name] = safe ? Math.max(lo, Math.min(hi, 1)) : lo + Math.floor(this.rng() * (Math.min(hi, lo + 40) - lo + 1))
      } else if (p.type === 'seat') {
        const al = p.allowed ?? []
        if (al.length) out[p.name] = safe ? al[0] : this.pick(al)
      } else {
        const al = p.allowed ?? []
        if (!al.length) {
          if (!p.optional) out[p.name] = []
          continue
        }
        if (safe) out[p.name] = p.optional ? [] : [al[0]!]
        else {
          const sub = al.filter(() => this.rng() < 0.5)
          out[p.name] = sub.length || p.optional ? sub : [this.pick(al)]
        }
      }
    }
    return out
  }

  /** simulate prompt caching: returns usage with cache read / write split like the real API */
  private usageFor(req: FakeBody, outTok: number): LlmUsage {
    const sysTexts = req.system.map((s) => s.text)
    const toolsKey = JSON.stringify(req.tools)
    const toolsTok = approxTok(toolsKey)
    let prefix = req.model + '|' + toolsKey
    let tokens = toolsTok
    let read = 0
    let write = 0
    let lastBreak = 0
    const marks: { key: string; tok: number }[] = []
    req.system.forEach((s, i) => {
      prefix += '|' + sysTexts[i]
      tokens += approxTok(sysTexts[i]!)
      if ((s as { cache?: boolean }).cache) marks.push({ key: String(hash32(prefix)) + ':' + prefix.length, tok: tokens })
      lastBreak = i
    })
    void lastBreak
    let prevTok = 0
    for (const mk of marks) {
      const have = this.cached.get(mk.key)
      if (have !== undefined) {
        read = mk.tok
        prevTok = mk.tok
      } else {
        write += mk.tok - Math.max(prevTok, read)
        this.cached.set(mk.key, mk.tok)
        prevTok = mk.tok
      }
    }
    if (read > 0) this.stats.cacheReads++
    const total = tokens + req.messages.reduce((n, m) => n + approxTok(textOf(m)) + (typeof m.content === 'string' ? 0 : approxTok(JSON.stringify(m.content.filter((b) => b.type === 'tool_use' || b.type === 'thinking')))), 0)
    const lastTok = marks.length ? marks[marks.length - 1]!.tok : 0
    return { input_tokens: Math.max(1, total - lastTok), output_tokens: outTok, cache_read_input_tokens: read, cache_creation_input_tokens: write }
  }

  respond(req: FakeBody): LlmResponse {
    this.stats.calls++
    const o = this.opts
    const n = ++this.counter
    // summaries (no tools): plain text
    if (!req.tools || req.tools.length === 0) {
      this.stats.summaries++
      const src = textOf(req.messages[req.messages.length - 1])
      const text = 'EARLIER (fake summary): ' + src.replace(/\s+/g, ' ').slice(0, 220)
      return { content: [{ type: 'text', text }], stop_reason: 'end_turn', usage: this.usageFor(req, approxTok(text)), ms: o.latencyMs, model: req.model }
    }
    if (this.rng() < o.throwRate) {
      this.stats.thrown++
      throw new LlmError('fake upstream overloaded (529)', 529, true)
    }
    const first = textOf(req.messages[0])
    const isRetry = req.messages.length > 1
    const doomed = mulberry32(hash32(first + '#doomed'))() < o.doomedRate
    const isReply = !!req.meta?.reply || (req.label ?? '').startsWith('window:')
    const toolName = isReply ? 'table_talk' : 'decide'
    const meta: FakeMeta | { choices: ChoiceInfo[]; mainCount: number; kind?: string; seat?: number; players?: number } = req.meta ?? { ...parseChoices(first), seat: 0 }
    const seat = (meta as { seat?: number }).seat ?? 0
    const players = (meta as { players?: number }).players ?? 4
    const choices = meta.choices
    const mainCount = meta.mainCount
    const mains = choices.filter((c) => c.n <= mainCount)
    const sides = choices.filter((c) => c.n > mainCount)
    const thinkBlocks: LlmContentBlock[] = req.thinking && req.thinking.type === 'adaptive' ? [{ type: 'thinking', thinking: `FAKE-THINK-s${seat}-${n}`, signature: 'fake-signature' }] : []
    const safe = isRetry && !doomed

    // misbehaviour on the first attempt only (a doomed decision misbehaves every time)
    if (!isRetry || doomed) {
      if (doomed) this.stats.doomed++
      const r = this.rng()
      if (doomed || r < o.invalidRate) {
        this.stats.invalid++
        const bad = this.rng() < 0.5 ? { choice: 9999 } : { choice: mains.length ? mains[0]!.n : 1, amount: 99999, votes: 99999, to: 77 }
        const out: LlmContentBlock = { type: 'tool_use', id: `toolu_fake_${n}`, name: toolName, input: isReply ? { act: 'act', deals: [bad] } : bad }
        return { content: [...thinkBlocks, out], stop_reason: 'tool_use', usage: this.usageFor(req, 30), ms: o.latencyMs, model: req.model }
      }
      if (r < o.invalidRate + o.textOnlyRate) {
        this.stats.textOnly++
        const text = mains.length ? `I would go for option ${mains[0]!.n}.` : 'Fine.'
        return { content: [{ type: 'text', text }], stop_reason: 'end_turn', usage: this.usageFor(req, 12), ms: o.latencyMs, model: req.model }
      }
    }

    if (isReply) {
      // a negotiation window: mostly pass (silence is the cheap default), sometimes talk / whisper / make a deal
      const input: Record<string, unknown> = { act: 'pass', private_reason: `FAKE-REASON-s${seat}-${n}` }
      if (this.rng() >= o.passRate) {
        input.act = 'act'
        const others = Array.from({ length: players }, (_, i) => i).filter((i) => i !== seat)
        const priv = others.length > 0 && this.rng() < 0.4
        this.stats.says++
        input.utterances = [{ to: priv ? String(this.pick(others)) : 'all', text: `SAY-s${seat}-${n}: fake window talk`, ...(this.rng() < 0.3 ? { promise: true } : {}) }]
        if (sides.length && this.rng() < o.dealRate * 3) {
          this.stats.deals++
          const c = this.pick(sides)
          input.deals = [{ choice: c.n, ...this.fillParams(c.params, safe) }]
        }
      }
      if (this.rng() < o.noteRate / 4) {
        this.stats.notes++
        input.notebook_note = `NB-s${seat}-${n} window note`
      }
      const block: LlmContentBlock = { type: 'tool_use', id: `toolu_fake_${n}`, name: toolName, input }
      return { content: [...thinkBlocks, block], stop_reason: 'tool_use', usage: this.usageFor(req, 30 + JSON.stringify(input).length / 4), ms: o.latencyMs, model: req.model }
    }
    const input: Record<string, unknown> = {}
    const say = this.rng() < o.sayRate
    if (say) {
      this.stats.says++
      input.say = `SAY-s${seat}-${n}: fake table talk`
      if (players > 1 && this.rng() < o.whisperRate) {
        const others = Array.from({ length: players }, (_, i) => i).filter((i) => i !== seat)
        input.sayTo = this.pick(others)
      }
    }
    if (this.rng() < o.noteRate) {
      this.stats.notes++
      input.note = (this.rng() < 0.12 ? 'PLAN: ' : '') + `NB-s${seat}-${n} fake note about the table`
    }
    const withParams = (c: ChoiceInfo): Record<string, unknown> => ({ choice: c.n, ...this.fillParams(c.params, safe) })
    const hint = (req.meta as FakeMeta | undefined)?.hint
    if (hint && mains.length && !isRetry && this.rng() < o.hintRate) {
      Object.assign(input, hint)
    } else if (mains.length) {
      let c: ChoiceInfo
      if (sides.length && !safe && this.rng() < o.dealRate) {
        this.stats.deals++
        c = this.pick(sides)
      } else c = this.pick(mains)
      Object.assign(input, withParams(c))
    } else if (sides.length) {
      Object.assign(input, withParams(this.pick(sides)))
    } else input.choice = 1
    const block: LlmContentBlock = { type: 'tool_use', id: `toolu_fake_${n}`, name: toolName, input }
    return { content: [...thinkBlocks, block], stop_reason: 'tool_use', usage: this.usageFor(req, 40 + JSON.stringify(input).length / 4), ms: o.latencyMs, model: req.model }
  }
}

export interface FakeClient extends LlmClient {
  readonly model: FakeModel
  /** every request received, in order (tests inspect prompts) */
  readonly requests: LlmRequest[]
}
export function createFakeClient(opts: FakeOptions = {}): FakeClient {
  const model = new FakeModel(opts)
  const requests: LlmRequest[] = []
  return {
    model,
    requests,
    async call(req, opt) {
      if (opt?.signal?.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' })
      requests.push(req)
      if (model.opts.latencyMs > 0) await new Promise((r) => setTimeout(r, model.opts.latencyMs))
      if (opt?.signal?.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' })
      return model.respond(req)
    },
  }
}

// ── server hook: one process-wide fake for serve.mjs ──
let serverModel: FakeModel | null = null
/** serve.mjs: body = the raw JSON the browser sent (with `meta`). Returns the proxy's success shape (without ms). */
export function fakeResponseForServer(body: FakeBody): { content: LlmContentBlock[]; stop_reason: string; usage: LlmUsage; model: string } {
  // fault-free unless FAKE_FAULTS=1 (then it throws / misbehaves like the in-process fake, to exercise the client's retry paths over HTTP)
  const faults = typeof process !== 'undefined' && process.env?.FAKE_FAULTS === '1'
  serverModel ??= new FakeModel({ seed: 7, ...(faults ? {} : NO_FAULTS) })
  const r = serverModel.respond(body)
  return { content: r.content, stop_reason: r.stop_reason, usage: r.usage, model: body.model }
}
