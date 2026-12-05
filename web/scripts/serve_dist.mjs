// Tiny static server for the player-only build (web/dist-player/): correct MIME types (.webmanifest, .pdf, .webp, ...), no-cache for sw.js and index.html, long cache for the hashed files.
// Usage: node scripts/serve_dist.mjs [dir] [--port 5199] [--prefix /johncompany/]   (--prefix serves the app under a sub-path, to prove that every URL is relative)
import { createServer } from 'node:http'
import { createReadStream, existsSync, statSync } from 'node:fs'
import { dirname, extname, join, normalize, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const args = process.argv.slice(2)
const flag = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d }
const positional = args.filter((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--')))
const root = resolve(positional[0] ?? join(here, '..', 'dist-player'))
const port = Number(flag('--port', process.env.PORT ?? 5199))
let prefix = flag('--prefix', '/')
if (!prefix.startsWith('/')) prefix = '/' + prefix
if (!prefix.endsWith('/')) prefix += '/'

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8', '.webp': 'image/webp', '.woff2': 'font/woff2', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.pdf': 'application/pdf', '.txt': 'text/plain; charset=utf-8', '.md': 'text/markdown; charset=utf-8', '.map': 'application/json',
}
if (!existsSync(join(root, 'index.html'))) { console.error(`no index.html in ${root}: run "npm run build:player" first`); process.exit(1) }

createServer((req, res) => {
  let p
  try { p = decodeURIComponent(new URL(req.url, 'http://x').pathname) } catch { res.writeHead(400); return res.end('bad request') }
  if (p === prefix.slice(0, -1) && prefix !== '/') { res.writeHead(301, { location: prefix }); return res.end() }
  if (!p.startsWith(prefix)) { res.writeHead(404); return res.end('not found (the app is served under ' + prefix + ')') }
  let rel = p.slice(prefix.length)
  if (rel === '' || rel.endsWith('/')) rel += 'index.html'
  const file = normalize(join(root, rel))
  if ((file !== root && !file.startsWith(root + sep)) || rel.split('/').some((s) => s.startsWith('.') && s !== '.nojekyll')) { res.writeHead(403); return res.end('forbidden') }
  let st
  try { st = statSync(file) } catch { res.writeHead(404); return res.end('not found') }
  if (!st.isFile()) { res.writeHead(404); return res.end('not found') }
  const ext = extname(file)
  const cache = /(^|\/)(sw\.js|index\.html|manifest\.webmanifest)$/.test(rel) ? 'no-cache' : rel.startsWith('app/') ? 'public, max-age=31536000, immutable' : 'public, max-age=3600'
  const headers = { 'content-type': TYPES[ext] ?? 'application/octet-stream', 'content-length': st.size, 'cache-control': cache, 'x-content-type-options': 'nosniff' }
  // byte ranges (the browser's PDF viewer asks for them)
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '')
  if (range && st.size > 0) {
    const start = range[1] === '' ? Math.max(0, st.size - Number(range[2])) : Number(range[1])
    const end = range[1] === '' || range[2] === '' ? st.size - 1 : Math.min(Number(range[2]), st.size - 1)
    if (start > end || start >= st.size) { res.writeHead(416, { 'content-range': `bytes */${st.size}` }); return res.end() }
    res.writeHead(206, { ...headers, 'content-length': end - start + 1, 'content-range': `bytes ${start}-${end}/${st.size}`, 'accept-ranges': 'bytes' })
    return req.method === 'HEAD' ? res.end() : createReadStream(file, { start, end }).pipe(res)
  }
  res.writeHead(200, { ...headers, 'accept-ranges': 'bytes' })
  if (req.method === 'HEAD') return res.end()
  createReadStream(file).pipe(res)
}).listen(port, () => console.log(`John Company (player-only) on http://localhost:${port}${prefix}   serving ${root}`))
