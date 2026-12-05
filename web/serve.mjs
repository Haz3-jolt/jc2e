// Dev server: bundles web/src/main.tsx (+ the engine and CSS) with esbuild on every request, serves static files,
// and hosts the LLM proxy for the agent players (POST /api/llm, GET /api/llm/status).
//
// SECRET HANDLING: the Anthropic key lives in <repo>/.env.local and is read ONLY here, on the server. It is never logged, never sent to the browser,
// never echoed in an error (every outgoing string is scrubbed) and dotfiles are never served statically.
import { createServer } from 'node:http'
import { readFileSync, existsSync, readdirSync, statSync, realpathSync } from 'node:fs'
import { dirname, join, extname, sep, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const here = dirname(fileURLToPath(import.meta.url))
const require = createRequire(join(here, 'package.json'))
let esbuild
try { esbuild = require('esbuild') } catch {
  const store = join(here, 'node_modules/.pnpm')
  const dir = readdirSync(store).filter((d) => d.startsWith('esbuild@')).sort().pop()
  esbuild = require(join(store, dir, 'node_modules/esbuild'))
}
const port = Number(process.env.PORT ?? 5173)
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.pdf': 'application/pdf', '.woff2': 'font/woff2' }

// ───────────────────────────── secrets / config ─────────────────────────────
/** Minimal .env parser: KEY=VALUE per line, optional quotes, '#' comments. Returns {} when the file is missing. */
function loadEnvFile(file) {
  const out = {}
  let text = ''
  try { text = readFileSync(file, 'utf8') } catch { return out }
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    const m = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line)
    if (!m) continue
    let v = m[2].trim()
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1)
    out[m[1]] = v
  }
  return out
}
const envFile = loadEnvFile(join(here, '..', '.env.local'))
const API_KEY = (process.env.ANTHROPIC_API_KEY || envFile.ANTHROPIC_API_KEY || '').trim()
const envNum = (name, dflt) => { const n = Number(process.env[name] ?? envFile[name]); return Number.isFinite(n) && n > 0 ? n : dflt }
const FAKE_ALL = (process.env.FAKE_LLM ?? '') === '1'
const BUDGET_USD = envNum('AGENT_BUDGET_USD', 0) // 0 = no spending cap (the user did not ask for one); set AGENT_BUDGET_USD only for tests
const CONCURRENCY = Math.max(1, Math.floor(envNum('LLM_CONCURRENCY', 6)))
const UPSTREAM = process.env.ANTHROPIC_BASE_URL_FOR_TESTS || 'https://api.anthropic.com/v1/messages'
/** Replace the key (and anything that looks like one) in any string that leaves this process. */
function scrub(s) {
  let t = String(s)
  if (API_KEY) t = t.split(API_KEY).join('[redacted]')
  return t.replace(/sk-ant-[A-Za-z0-9_-]{8,}/g, '[redacted]')
}

// ───────────────────────────── LLM proxy ─────────────────────────────
const MODELS = ['claude-sonnet-5-5', 'claude-haiku-5-5']
let PRICES = {}
try { PRICES = JSON.parse(readFileSync(join(here, 'src/agents/prices.json'), 'utf8')) } catch { /* budget guard then counts nothing: unknown models are refused anyway */ }
const costUSD = (model, u) => {
  const p = PRICES[model]
  if (!p) return 0
  return ((u.input_tokens ?? 0) * p.in + (u.output_tokens ?? 0) * p.out + (u.cache_read_input_tokens ?? 0) * p.cacheRead + (u.cache_creation_input_tokens ?? 0) * p.cacheWrite) / 1e6
}
const stats = { spentUSD: 0, calls: 0, fakeCalls: 0, errors: 0, retries: 0, inTok: 0, outTok: 0, cacheRead: 0, cacheWrite: 0, byModel: {} }

// concurrency limiter (FIFO)
let active = 0
const waiters = []
const acquire = (signal) => new Promise((resolveP, reject) => {
  const go = () => { active++; resolveP() }
  if (active < CONCURRENCY) return go()
  const w = { go, reject }
  waiters.push(w)
  signal?.addEventListener('abort', () => { const i = waiters.indexOf(w); if (i >= 0) { waiters.splice(i, 1); reject(new Error('aborted')) } }, { once: true })
})
const release = () => { active--; const w = waiters.shift(); if (w) w.go() }

const sleep = (ms, signal) => new Promise((res, rej) => {
  const t = setTimeout(res, ms)
  signal?.addEventListener('abort', () => { clearTimeout(t); rej(new Error('aborted')) }, { once: true })
})
const RETRY_STATUS = new Set([408, 409, 429, 500, 502, 503, 504, 529])
const MAX_ATTEMPTS = 5
const ATTEMPT_TIMEOUT_MS = Number(process.env.LLM_TIMEOUT_MS ?? 180000)

/** Validate the client body and build the upstream Messages API body (whitelisted fields only). Throws {status, message}. */
function buildUpstream(b) {
  const bad = (m) => { const e = new Error(m); e.status = 400; throw e }
  if (!b || typeof b !== 'object') bad('body must be a JSON object')
  if (!MODELS.includes(b.model)) bad(`model must be one of ${MODELS.join(', ')}`)
  if (!Array.isArray(b.messages) || b.messages.length === 0 || b.messages.length > 40) bad('messages must be a non-empty array (max 40)')
  for (const m of b.messages) if (!m || (m.role !== 'user' && m.role !== 'assistant') || !(typeof m.content === 'string' || Array.isArray(m.content))) bad('bad message')
  const maxTokens = Math.floor(Number(b.max_tokens))
  if (!(maxTokens >= 16 && maxTokens <= 16000)) bad('max_tokens must be 16..16000')
  const out = { model: b.model, max_tokens: maxTokens, messages: b.messages }
  if (b.system !== undefined) {
    if (!Array.isArray(b.system) || b.system.length > 6) bad('system must be an array of {text, cache?} (max 6)')
    out.system = b.system.map((s) => {
      if (!s || typeof s.text !== 'string' || !s.text) bad('system block needs text')
      const blk = { type: 'text', text: s.text }
      if (s.cache) blk.cache_control = { type: 'ephemeral' }
      return blk
    })
  }
  if (b.tools !== undefined) {
    if (!Array.isArray(b.tools) || b.tools.length > 8) bad('tools must be an array (max 8)')
    if (b.tools.length > 0) {
      out.tools = b.tools.map((t) => {
        if (!t || typeof t.name !== 'string' || typeof t.description !== 'string' || typeof t.input_schema !== 'object') bad('bad tool')
        return { name: t.name, description: t.description, input_schema: t.input_schema }
      })
    }
  }
  if (b.tool_choice !== undefined && out.tools) {
    const t = b.tool_choice
    if (!t || !['auto', 'any', 'tool', 'none'].includes(t.type)) bad('bad tool_choice')
    out.tool_choice = t.type === 'tool' ? { type: 'tool', name: String(t.name) } : { type: t.type }
  }
  if (b.thinking !== undefined) {
    const t = b.thinking
    if (!t || !['adaptive', 'between_tools', 'disabled'].includes(t.type)) bad('bad thinking')
    out.thinking = t.type === 'adaptive' && t.display ? { type: 'adaptive', display: t.display === 'omitted' ? 'omitted' : 'summarized' } : { type: t.type }
  }
  if (b.effort !== undefined) {
    if (!['low', 'medium', 'high'].includes(b.effort)) bad('bad effort')
    out.output_config = { effort: b.effort }
  }
  // `temperature` is accepted for compatibility and DROPPED: current models reject any sampling parameter.
  return out
}

/** One upstream call with retries (429/5xx/overloaded/network), exponential backoff with jitter, retry-after honoured, per-attempt timeout. */
async function callAnthropic(body, signal) {
  let lastErr = null
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    if (signal.aborted) throw new Error('aborted')
    let retryAfterMs = 0
    try {
      const r = await fetch(UPSTREAM, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-api-key': API_KEY, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify(body),
        signal: AbortSignal.any([signal, AbortSignal.timeout(ATTEMPT_TIMEOUT_MS)]),
      })
      const text = await r.text()
      let json = null
      try { json = JSON.parse(text) } catch { /* non-JSON error page */ }
      if (r.ok && json) return { json, attempts: attempt + 1 }
      const msg = json?.error?.message ?? text.slice(0, 300)
      lastErr = { status: r.status, type: json?.error?.type ?? 'error', message: scrub(msg) }
      if (!RETRY_STATUS.has(r.status)) break
      const ra = Number(r.headers.get('retry-after'))
      if (Number.isFinite(ra) && ra > 0) retryAfterMs = Math.min(ra * 1000, 30000)
    } catch (e) {
      if (signal.aborted) throw new Error('aborted')
      lastErr = { status: 0, type: 'network', message: scrub(e?.name === 'TimeoutError' ? 'upstream timeout' : e?.message ?? e) }
    }
    if (attempt + 1 >= MAX_ATTEMPTS) break
    stats.retries++
    const backoff = Math.min(1000 * 2 ** attempt, 16000) * (0.5 + Math.random() * 0.5)
    await sleep(Math.max(retryAfterMs, backoff), signal)
  }
  const e = new Error(lastErr?.message ?? 'upstream failure')
  e.upstream = lastErr
  throw e
}

// the in-process fake model (web/src/agents/fake_model.ts, bundled on demand with esbuild so there is only one implementation)
let fakeMod = null
let fakeStamp = 0
async function loadFake() {
  const file = join(here, 'src/agents/fake_model.ts')
  const stamp = statSync(file).mtimeMs
  if (fakeMod && stamp === fakeStamp) return fakeMod
  const r = await esbuild.build({ entryPoints: [file], bundle: true, write: false, format: 'esm', platform: 'node', target: 'es2022', logLevel: 'silent', loader: { '.json': 'json' } })
  const code = r.outputFiles[0].text
  fakeMod = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'))
  fakeStamp = stamp
  return fakeMod
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1'])
const LOCAL_ADDRS = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])
/** Localhost only: loopback peer, a loopback Host header (DNS-rebinding guard) and, when present, a loopback Origin (CSRF guard). */
function isLocalRequest(req) {
  if (!LOCAL_ADDRS.has(req.socket.remoteAddress ?? '')) return false
  const host = String(req.headers.host ?? '').replace(/:\d+$/, '')
  if (!LOCAL_HOSTS.has(host)) return false
  const origin = req.headers.origin
  if (origin) { try { if (!LOCAL_HOSTS.has(new URL(origin).hostname)) return false } catch { return false } }
  return true
}
const sendJson = (res, status, obj) => {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' })
  res.end(scrub(JSON.stringify(obj)))
}
function readBody(req, limit = 4_000_000) {
  return new Promise((resolveP, reject) => {
    const chunks = []
    let n = 0
    req.on('data', (c) => { n += c.length; if (n > limit) { reject(Object.assign(new Error('body too large'), { status: 413 })); req.destroy() } else chunks.push(c) })
    req.on('end', () => resolveP(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

async function handleLlm(req, res, url) {
  if (!isLocalRequest(req)) return sendJson(res, 403, { error: { type: 'forbidden', message: 'the LLM proxy is localhost only' } })
  if (url === '/api/llm/status') {
    if (req.method !== 'GET') return sendJson(res, 405, { error: { type: 'method', message: 'GET only' } })
    return sendJson(res, 200, {
      ok: true, hasKey: !!API_KEY, fake: FAKE_ALL, models: MODELS,
      budget: { spentUSD: Math.round(stats.spentUSD * 1e6) / 1e6, limitUSD: BUDGET_USD > 0 ? BUDGET_USD : null },
      totals: { calls: stats.calls, fakeCalls: stats.fakeCalls, errors: stats.errors, retries: stats.retries, inTok: stats.inTok, outTok: stats.outTok, cacheRead: stats.cacheRead, cacheWrite: stats.cacheWrite, byModel: stats.byModel },
      concurrency: { limit: CONCURRENCY, active, queued: waiters.length },
      pricesNote: 'approximate list prices (src/agents/prices.json)',
    })
  }
  if (req.method !== 'POST') return sendJson(res, 405, { error: { type: 'method', message: 'POST only' } })
  const ctype = String(req.headers['content-type'] ?? '')
  if (!ctype.startsWith('application/json')) return sendJson(res, 415, { error: { type: 'content-type', message: 'application/json required' } })
  const t0 = Date.now()
  let body
  try { body = JSON.parse(await readBody(req)) } catch (e) { return sendJson(res, e?.status === 413 ? 413 : 400, { error: { type: 'bad_request', message: e?.status === 413 ? 'body too large' : 'invalid JSON' } }) }
  const fake = FAKE_ALL || req.headers['x-fake-llm'] === '1'
  let upstream
  try { upstream = buildUpstream(body) } catch (e) { return sendJson(res, e.status ?? 400, { error: { type: 'bad_request', message: String(e.message) } }) }

  if (fake) {
    try {
      const mod = await loadFake()
      const out = mod.fakeResponseForServer(body)
      stats.fakeCalls++
      return sendJson(res, 200, { ...out, ms: Date.now() - t0, fake: true })
    } catch (e) {
      return sendJson(res, 500, { error: { type: 'fake_failed', message: String(e?.message ?? e) } })
    }
  }
  if (!API_KEY) return sendJson(res, 503, { error: { type: 'no_key', message: 'no ANTHROPIC_API_KEY configured on the server (see .env.local)' } })
  if (BUDGET_USD > 0 && stats.spentUSD >= BUDGET_USD) return sendJson(res, 402, { error: { type: 'budget', message: `agent budget of $${BUDGET_USD} exhausted for this server run (AGENT_BUDGET_USD)` } })

  const ac = new AbortController()
  res.on('close', () => { if (!res.writableEnded) ac.abort() })
  try {
    await acquire(ac.signal)
  } catch { return }
  try {
    const { json, attempts } = await callAnthropic(upstream, ac.signal)
    const u = json.usage ?? {}
    const usd = costUSD(upstream.model, u)
    stats.calls++
    stats.spentUSD += usd
    stats.inTok += u.input_tokens ?? 0
    stats.outTok += u.output_tokens ?? 0
    stats.cacheRead += u.cache_read_input_tokens ?? 0
    stats.cacheWrite += u.cache_creation_input_tokens ?? 0
    const bm = (stats.byModel[upstream.model] ??= { calls: 0, usd: 0 })
    bm.calls++
    bm.usd += usd
    const ms = Date.now() - t0
    console.log(`[llm] ${upstream.model} ${String(body.label ?? '').slice(0, 40)} ${ms}ms in=${u.input_tokens ?? 0} out=${u.output_tokens ?? 0} cr=${u.cache_read_input_tokens ?? 0} cw=${u.cache_creation_input_tokens ?? 0} stop=${json.stop_reason}${attempts > 1 ? ` attempts=${attempts}` : ''} spent=$${stats.spentUSD.toFixed(4)}`)
    sendJson(res, 200, { content: json.content, stop_reason: json.stop_reason, usage: u, ms, model: json.model })
  } catch (e) {
    if (ac.signal.aborted) return
    stats.errors++
    const up = e.upstream
    const status = up?.status && up.status >= 400 && up.status < 500 && up.status !== 429 && up.status !== 408 && up.status !== 409 ? up.status : 502
    console.log(`[llm] ${upstream.model} FAILED ${up?.status ?? '?'} ${up?.type ?? ''} ${scrub(up?.message ?? e.message).slice(0, 160)}`)
    sendJson(res, status, { error: { type: up?.type ?? 'upstream', upstreamStatus: up?.status ?? null, message: up?.message ?? scrub(e.message) } })
  } finally {
    release()
  }
}

// ───────────────────────────── bundling + static files ─────────────────────────────
async function bundle() {
  const r = await esbuild.build({
    entryPoints: [join(here, 'src/main.tsx')], bundle: true, write: false, outdir: join(here, 'out'), format: 'esm', platform: 'browser',
    target: 'es2022', sourcemap: 'inline', logLevel: 'silent', loader: { '.json': 'json' },
    jsx: 'automatic', jsxImportSource: 'preact',
  })
  const out = {}
  for (const f of r.outputFiles) out[extname(f.path)] = f.text
  return out
}

/** Map a URL path to a file inside web/ or null. Never serves dotfiles / dot-directories (any segment starting with '.'), anything outside web/, or directories. */
function staticFile(urlPath) {
  let p
  try { p = decodeURIComponent(urlPath) } catch { return null }
  if (p.includes('\0') || p.includes('\\')) return null
  const segs = p.split('/').filter((s) => s !== '')
  if (segs.some((s) => s.startsWith('.'))) return null
  const rel = segs.length === 0 ? 'index.html' : segs.join('/')
  const file = resolve(here, rel)
  if (!file.startsWith(here + sep)) return null
  try {
    if (!statSync(file).isFile()) return null
    const real = realpathSync(file)
    if (!real.startsWith(realpathSync(here) + sep)) return null
    if (real.split(sep).slice(realpathSync(here).split(sep).length).some((s) => s.startsWith('.'))) return null
  } catch { return null }
  return file
}

createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x').pathname
    if (url === '/api/llm' || url.startsWith('/api/llm/')) return await handleLlm(req, res, url)
    if (url.startsWith('/api/')) return sendJson(res, 404, { error: { type: 'not_found', message: 'no such endpoint' } })
    if (url === '/app.js' || url === '/app.css') {
      let out
      try { out = await bundle() } catch (e) {
        const msg = String(e?.errors ? e.errors.map((x) => `${x.location?.file}:${x.location?.line} ${x.text}`).join('\n') : e)
        res.writeHead(200, { 'content-type': url === '/app.js' ? 'text/javascript' : 'text/css', 'cache-control': 'no-store' })
        return res.end(url === '/app.js' ? `document.body.innerHTML = '<pre style="color:#b91c1c;padding:16px;white-space:pre-wrap">BUILD ERROR\\n' + ${JSON.stringify(msg)} + '</pre>'` : '')
      }
      res.writeHead(200, { 'content-type': url === '/app.js' ? 'text/javascript' : 'text/css', 'cache-control': 'no-store' })
      return res.end(out[url === '/app.js' ? '.js' : '.css'] ?? '')
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end('method not allowed') }
    const file = staticFile(url)
    if (!file) { res.writeHead(404); return res.end('not found') }
    res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' })
    res.end(req.method === 'HEAD' ? undefined : readFileSync(file))
  } catch (e) {
    res.writeHead(500, { 'content-type': 'text/plain' })
    res.end(scrub(String(e && e.message ? e.message : e)))
  }
}).listen(port, () => console.log(`jc2e web on http://localhost:${port}  (LLM proxy: ${API_KEY ? 'key loaded' : 'NO KEY'}${FAKE_ALL ? ', FAKE_LLM=1' : ''}, budget ${BUDGET_USD > 0 ? '$' + BUDGET_USD : 'none'}, concurrency ${CONCURRENCY})`))
