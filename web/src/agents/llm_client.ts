// HTTP client for the LLM proxy of web/serve.mjs (POST /api/llm). The browser never sees an API key: the server holds it.
// Works in the browser and in Node (global fetch). Also: usage -> dollars (approximate price table in prices.json) and a status helper.
import prices from './prices.json'
import { LlmError, zeroUsage } from './types.js'
import type { AgentModel, LlmClient, LlmRequest, LlmResponse, LlmUsage, UsageTotals } from './types.js'

export interface HttpClientOptions {
  /** '' (same origin, the browser) or e.g. 'http://localhost:5173' (node scripts) */
  baseUrl?: string
  /** route to the proxy's in-process fake model (no key, no cost) and send the FakeMeta the fake needs */
  fake?: boolean
  fetchImpl?: typeof fetch
  /** retries of a failed HTTP call on top of the proxy's own upstream retries (network errors and 5xx only) */
  retries?: number
  retryDelayMs?: number
}

const abortError = (): Error => Object.assign(new Error('aborted'), { name: 'AbortError' })
export const isAbort = (e: unknown): boolean => !!e && typeof e === 'object' && ((e as { name?: string }).name === 'AbortError' || (e as { code?: string }).code === 'ABORT_ERR')

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((res, rej) => {
    if (signal?.aborted) return rej(abortError())
    const t = setTimeout(res, ms)
    signal?.addEventListener('abort', () => { clearTimeout(t); rej(abortError()) }, { once: true })
  })
}

export function createHttpClient(opts: HttpClientOptions = {}): LlmClient {
  const base = (opts.baseUrl ?? '').replace(/\/$/, '')
  const f = opts.fetchImpl ?? ((...a: Parameters<typeof fetch>) => fetch(...a))
  const retries = opts.retries ?? 1
  const delay = opts.retryDelayMs ?? 600
  return {
    async call(req: LlmRequest, o = {}): Promise<LlmResponse> {
      const { meta, ...rest } = req
      const body = JSON.stringify(opts.fake ? { ...rest, meta } : rest)
      let last: LlmError | null = null
      for (let attempt = 0; attempt <= retries; attempt++) {
        if (o.signal?.aborted) throw abortError()
        try {
          const r = await f(`${base}/api/llm`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', ...(opts.fake ? { 'x-fake-llm': '1' } : {}) },
            body,
            signal: o.signal,
          })
          const text = await r.text()
          let json: any = null
          try { json = JSON.parse(text) } catch { /* not JSON */ }
          if (r.ok && json && Array.isArray(json.content)) return { content: json.content, stop_reason: json.stop_reason ?? 'end_turn', usage: json.usage ?? { input_tokens: 0, output_tokens: 0 }, ms: json.ms ?? 0, model: json.model }
          const msg = json?.error?.message ?? text.slice(0, 200) ?? `HTTP ${r.status}`
          // 5xx (proxy gave up after its own retries) and 429 are worth one more try; 4xx (bad request, budget, no key) are not
          last = new LlmError(`LLM proxy ${r.status}: ${msg}`, r.status, r.status >= 500 || r.status === 429)
          if (!last.retryable) throw last
        } catch (e) {
          if (isAbort(e) || o.signal?.aborted) throw abortError()
          if (e instanceof LlmError) {
            if (!e.retryable) throw e
            last = e
          } else last = new LlmError(`LLM proxy unreachable: ${(e as Error).message}`, null, true)
        }
        if (attempt < retries) await sleep(delay * (attempt + 1), o.signal)
      }
      throw last ?? new LlmError('LLM call failed', null, true)
    },
  }
}

export interface LlmStatus {
  ok: boolean
  hasKey: boolean
  fake?: boolean
  models: string[]
  budget: { spentUSD: number; limitUSD: number }
  totals: Record<string, unknown>
}
export async function fetchLlmStatus(baseUrl = '', fetchImpl: typeof fetch = (...a) => fetch(...a)): Promise<LlmStatus | null> {
  try {
    const r = await fetchImpl(`${baseUrl.replace(/\/$/, '')}/api/llm/status`)
    return r.ok ? ((await r.json()) as LlmStatus) : null
  } catch {
    return null
  }
}

// ───────────────────────────── cost ─────────────────────────────
interface Price { in: number; out: number; cacheRead: number; cacheWrite: number }
const PRICES = prices as unknown as Record<string, Price | string>
/** APPROXIMATE dollars for one response's usage (prices.json; Haiku above 100K prompt tokens is not modelled). */
export function usdFor(model: AgentModel | string, u: LlmUsage): number {
  const p = PRICES[model]
  if (!p || typeof p === 'string') return 0
  return ((u.input_tokens ?? 0) * p.in + (u.output_tokens ?? 0) * p.out + (u.cache_read_input_tokens ?? 0) * p.cacheRead + (u.cache_creation_input_tokens ?? 0) * p.cacheWrite) / 1e6
}
export function usageTotals(model: AgentModel | string, u: LlmUsage): UsageTotals {
  return { inTok: u.input_tokens ?? 0, outTok: u.output_tokens ?? 0, cacheRead: u.cache_read_input_tokens ?? 0, cacheWrite: u.cache_creation_input_tokens ?? 0, usd: usdFor(model, u) }
}
export { zeroUsage }
