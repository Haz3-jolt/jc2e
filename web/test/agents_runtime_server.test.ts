// web/serve.mjs LLM proxy, exercised as a real second instance (PORT 5174) against a mock upstream and with a FAKE key (the real key is never read here).
import { spawn, type ChildProcess } from 'node:child_process'
import { createServer, request, type IncomingMessage, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import '../../engine/src/engine.js'
import { createHttpClient, fetchLlmStatus } from '../src/agents/llm_client.js'
import { runAgentGame, seatConfigsFor } from '../src/agents/orchestrate.js'

const PORT = 5174
const BASE = `http://localhost:${PORT}`
const FAKE_KEY = 'sk-ant-api03-FAKEKEYFORTESTS0123456789abcdef'
let child: ChildProcess
let upstream: Server
let upstreamBase = ''
let seen: { headers: IncomingMessage['headers']; body: any }[] = []
let script: ((n: number) => { status: number; headers?: Record<string, string>; body: unknown })[] = []

const post = (path: string, body: unknown, headers: Record<string, string> = {}): Promise<{ status: number; json: any; text: string }> =>
  fetch(BASE + path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) }).then(async (r) => {
    const text = await r.text()
    let json: any = null
    try { json = JSON.parse(text) } catch { /* */ }
    return { status: r.status, json, text }
  })
const okBody = (usage = { input_tokens: 1000, output_tokens: 100, cache_read_input_tokens: 5000, cache_creation_input_tokens: 0 }) => ({
  id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-sonnet-5-5', content: [{ type: 'tool_use', id: 'tu', name: 'decide', input: { choice: 1 } }], stop_reason: 'tool_use', usage,
})
const reqBody = (over: Record<string, unknown> = {}) => ({
  model: 'claude-sonnet-5-5',
  system: [{ text: 'STATIC', cache: true }, { text: 'PERSONA', cache: true }, { text: 'MEMORY' }],
  messages: [{ role: 'user', content: 'hello' }],
  tools: [{ name: 'decide', description: 'd', input_schema: { type: 'object', properties: { choice: { type: 'integer' } } } }],
  tool_choice: { type: 'auto' },
  max_tokens: 500,
  thinking: { type: 'between_tools' },
  effort: 'low',
  temperature: 0.9,
  label: 'test',
  ...over,
})

beforeAll(async () => {
  upstream = createServer((req, res) => {
    const chunks: Buffer[] = []
    req.on('data', (c) => chunks.push(c))
    req.on('end', () => {
      seen.push({ headers: req.headers, body: JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') })
      const step: (typeof script)[number] = script[Math.min(seen.length - 1, script.length - 1)] ?? (() => ({ status: 200, body: okBody() }))
      const out = step(seen.length)
      res.writeHead(out.status, { 'content-type': 'application/json', ...(out.headers ?? {}) })
      res.end(JSON.stringify(out.body))
    })
  })
  await new Promise<void>((r) => upstream.listen(0, '127.0.0.1', r))
  upstreamBase = `http://127.0.0.1:${(upstream.address() as AddressInfo).port}/v1/messages`
  child = spawn('node', [join(__dirname, '..', 'serve.mjs')], {
    env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', PORT: String(PORT), ANTHROPIC_API_KEY: FAKE_KEY, ANTHROPIC_BASE_URL_FOR_TESTS: upstreamBase, AGENT_BUDGET_USD: '0.02', LLM_CONCURRENCY: '2' },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  await new Promise<void>((res, rej) => {
    const t = setTimeout(() => rej(new Error('serve.mjs did not start')), 15000)
    child.stdout!.on('data', (d: Buffer) => { if (String(d).includes('jc2e web on')) { clearTimeout(t); res() } })
    child.on('exit', (c) => rej(new Error('serve.mjs exited ' + c)))
  })
}, 20000)
afterAll(async () => {
  child?.kill('SIGTERM')
  await new Promise<void>((r) => upstream?.close(() => r()))
})

describe('serve.mjs LLM proxy', () => {
  it('status says whether a key exists, never the key', async () => {
    const r = await fetch(BASE + '/api/llm/status')
    const text = await r.text()
    const j = JSON.parse(text)
    expect(j).toMatchObject({ ok: true, hasKey: true, models: ['claude-sonnet-5-5', 'claude-haiku-5-5'], budget: { spentUSD: 0, limitUSD: 0.02 } })
    expect(text).not.toContain(FAKE_KEY)
    expect(text).not.toMatch(/sk-ant/)
  })

  it('never serves dotfiles or anything outside web/', async () => {
    for (const p of ['/.env.local', '/.env', '/%2eenv.local', '/../.env.local', '/..%2f.env.local', '/.git/config', '/src/../.env', '/%2e%2e/.env.local', '/src/.hidden/x']) {
      const r = await fetch(BASE + p)
      expect([404, 400]).toContain(r.status)
      expect(await r.text()).not.toMatch(/ANTHROPIC|sk-ant/)
    }
    expect((await fetch(BASE + '/index.html')).status).toBe(200)
  })

  it('is localhost only', async () => {
    const status = await new Promise<number>((res, rej) => {
      const q = request({ host: '127.0.0.1', port: PORT, path: '/api/llm/status', headers: { host: 'evil.example.com' } }, (r) => { r.resume(); res(r.statusCode ?? 0) })
      q.on('error', rej)
      q.end()
    })
    expect(status).toBe(403)
    const cors = await fetch(BASE + '/api/llm/status', { headers: { origin: 'http://evil.example.com' } })
    expect(cors.status).toBe(403)
  })

  it('validates the request', async () => {
    expect((await post('/api/llm', reqBody({ model: 'claude-opus-5-5' }))).status).toBe(400)
    expect((await post('/api/llm', reqBody({ messages: [] }))).status).toBe(400)
    expect((await post('/api/llm', reqBody({ max_tokens: 5 }))).status).toBe(400)
    expect((await post('/api/llm', reqBody({ max_tokens: 99999 }))).status).toBe(400)
    expect((await post('/api/llm', reqBody({ thinking: { type: 'enabled', budget_tokens: 1000 } }))).status).toBe(400)
    expect((await post('/api/llm', 'not json')).status).toBe(400)
    expect((await fetch(BASE + '/api/llm', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: 'x' })).status).toBe(415)
    expect((await fetch(BASE + '/api/llm')).status).toBe(405)
    expect((await fetch(BASE + '/api/nope')).status).toBe(404)
    expect(seen.length).toBe(0)
  })

  it('the fake model needs no key and no upstream (x-fake-llm: 1)', async () => {
    const r = await post('/api/llm', reqBody({ meta: { kind: 'family_action', seat: 1, mainCount: 2, players: 4, choices: [{ n: 1, label: 'a', group: '', covers: 1 }, { n: 2, label: 'b', group: '', covers: 1 }] } }), { 'x-fake-llm': '1' })
    expect(r.status).toBe(200)
    expect(r.json.fake).toBe(true)
    expect(r.json.content.some((b: any) => b.type === 'tool_use' && b.name === 'decide')).toBe(true)
    expect(r.json.usage.input_tokens).toBeGreaterThan(0)
    expect(seen.length).toBe(0)
    const s = await (await fetch(BASE + '/api/llm/status')).json()
    expect(s.totals.fakeCalls).toBeGreaterThan(0)
    expect(s.budget.spentUSD).toBe(0)
  })

  it('forwards a whitelisted body upstream with the key in a header, cache_control on marked blocks, and drops sampling parameters', async () => {
    seen = []
    script = [() => ({ status: 200, body: okBody() })]
    const r = await post('/api/llm', reqBody())
    expect(r.status).toBe(200)
    expect(r.json.content[0]).toMatchObject({ type: 'tool_use', name: 'decide' })
    expect(r.json.usage.cache_read_input_tokens).toBe(5000)
    expect(typeof r.json.ms).toBe('number')
    expect(r.text).not.toContain(FAKE_KEY)
    expect(seen).toHaveLength(1)
    const { headers, body } = seen[0]!
    expect(headers['x-api-key']).toBe(FAKE_KEY)
    expect(headers['anthropic-version']).toBe('2023-06-01')
    expect(body.system).toEqual([
      { type: 'text', text: 'STATIC', cache_control: { type: 'ephemeral' } },
      { type: 'text', text: 'PERSONA', cache_control: { type: 'ephemeral' } },
      { type: 'text', text: 'MEMORY' },
    ])
    expect(body.temperature).toBeUndefined()
    expect(body.label).toBeUndefined()
    expect(body.thinking).toEqual({ type: 'between_tools' })
    expect(body.output_config).toEqual({ effort: 'low' })
    expect(body.tool_choice).toEqual({ type: 'auto' })
    expect(body.tools[0].name).toBe('decide')
    // no tools at all: tool_choice is dropped too
    seen = []
    await post('/api/llm', reqBody({ tools: [], tool_choice: { type: 'tool', name: 'decide' } }))
    expect(seen[0]!.body.tools).toBeUndefined()
    expect(seen[0]!.body.tool_choice).toBeUndefined()
  })

  it('retries overloaded / 5xx answers with backoff and succeeds', async () => {
    seen = []
    script = [() => ({ status: 529, body: { type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } } }), () => ({ status: 500, body: { error: { type: 'api_error', message: 'boom' } } }), () => ({ status: 200, body: okBody({ input_tokens: 10, output_tokens: 5 } as never) })]
    const t0 = Date.now()
    const r = await post('/api/llm', reqBody())
    expect(r.status).toBe(200)
    expect(seen).toHaveLength(3)
    expect(Date.now() - t0).toBeGreaterThan(700) // 0.5-1s + 1-2s of backoff with jitter
  }, 20000)

  it('does not retry client errors, and scrubs the key from upstream messages', async () => {
    seen = []
    script = [() => ({ status: 400, body: { type: 'error', error: { type: 'invalid_request_error', message: `bad thing for key ${FAKE_KEY} sk-ant-api03-ANOTHERLEAKEDKEY99999` } } })]
    const r = await post('/api/llm', reqBody())
    expect(r.status).toBe(400)
    expect(seen).toHaveLength(1)
    expect(r.text).not.toContain(FAKE_KEY)
    expect(r.text).not.toContain('ANOTHERLEAKEDKEY')
    expect(r.text).toContain('[redacted]')
  })

  it('counts cost per run and refuses calls once the budget is spent (HTTP 402)', async () => {
    seen = []
    // 1.5M cached-read tokens at $0.2/M = $0.3 > the $0.02 limit
    script = [() => ({ status: 200, body: okBody({ input_tokens: 100000, output_tokens: 1000, cache_read_input_tokens: 1500000, cache_creation_input_tokens: 0 }) })]
    const first = await post('/api/llm', reqBody())
    expect(first.status).toBe(200)
    const s = await (await fetch(BASE + '/api/llm/status')).json()
    expect(s.budget.spentUSD).toBeGreaterThan(0.02)
    const second = await post('/api/llm', reqBody())
    expect(second.status).toBe(402)
    expect(second.json.error.type).toBe('budget')
    expect(seen).toHaveLength(1)
    // the fake model is still free
    const fake = await post('/api/llm', reqBody({ tools: [] }), { 'x-fake-llm': '1' })
    expect(fake.status).toBe(200)
  })

  it('the HTTP client plays agents through the proxy fake (meta travels, tool calls parse, forced decisions skip)', async () => {
    const client = createHttpClient({ baseUrl: BASE, fake: true, retries: 0 })
    const st = await fetchLlmStatus(BASE)
    expect(st?.ok).toBe(true)
    const res = await runAgentGame({
      config: { scenario: '1710', players: 3, seed: 9 }, seats: seatConfigsFor(9, 3, [0, 1, 2]), client, mode: 'normal', seed: 9, maxSteps: 60,
      driver: { fakeHints: true, retryBaseMs: 0 },
    })
    expect(res.steps).toBe(60)
    expect(res.table.driver.stats.fallbacks).toBe(0)
    expect(res.table.driver.stats.modelDecisions).toBeGreaterThan(20)
    expect(res.table.driver.stats.apiErrors).toBe(0)
  }, 30000)
})
