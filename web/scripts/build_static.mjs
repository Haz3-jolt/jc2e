// Player-only static build: web/dist-player/ = one folder you can host anywhere (GitHub Pages, Netlify, `python3 -m http.server`) and install as an app (PWA, works offline).
// No LLM agents, no API proxy, no rule bots, no network at run time. See web/NOTES/player_only.md.   Usage: node web/scripts/build_static.mjs [--out <dir>] [--no-assets]
//
//   dist-player/
//     index.html  manifest.webmanifest  sw.js  favicon.ico  icons/*.png        the app shell (all URLs relative: works from any sub-path)
//     app/main-<hash>.js|css  app/chunks/*                                      esbuild: minified, code-split ESM, CSS extracted
//     assets/...                                                                the art (manifest.json + webp) and the two rulebook PDFs (cached on first open)
//     README.md  LICENSE.md  NOTICE.txt  _headers  .nojekyll                    credits, licence, how to host / install
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import { loadEsbuild, playerBuildOptions, webDir } from './player_plugin.mjs'

const args = process.argv.slice(2)
const argOf = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined }
const out = argOf('--out') ?? join(webDir, 'dist-player')
const withAssets = !args.includes('--no-assets')
const esbuild = loadEsbuild()
const t0 = Date.now()
const posix = (p) => p.split(sep).join('/')
const sha = (b) => createHash('sha256').update(b).digest('hex')

rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })

// ── 1. the app: esbuild ──
const r = await esbuild.build(playerBuildOptions({
  absWorkingDir: webDir, outdir: join(out, 'app'), entryNames: '[name]-[hash]', chunkNames: 'chunks/[name]-[hash]', splitting: true, metafile: true, write: true, sourcemap: false,
}))
const outputs = Object.entries(r.metafile.outputs)
const entry = outputs.find(([, o]) => o.entryPoint)
const abs = (k) => join(webDir, k)
const rel = (k) => posix(relative(out, abs(k)))
const entryJs = rel(entry[0])
const entryCss = entry[1].cssBundle ? rel(entry[1].cssBundle) : null
const chunkImports = (entry[1].imports ?? []).filter((i) => i.kind === 'import-statement').map((i) => rel(i.path))

// ── 2. the art ──
const assetsSrc = join(webDir, 'assets')
const SKIP = (name) => name.startsWith('.') || name === '__pycache__' || (/^manifest\..+\.json$/.test(name) && name !== 'manifest.json') // part-manifests are build inputs, not served
function copyTree(from, to) {
  mkdirSync(to, { recursive: true })
  for (const e of readdirSync(from, { withFileTypes: true })) {
    if (SKIP(e.name)) continue
    if (e.isDirectory()) copyTree(join(from, e.name), join(to, e.name))
    else cpSync(join(from, e.name), join(to, e.name))
  }
}
if (withAssets) copyTree(assetsSrc, join(out, 'assets'))

// ── 3. static files: icons, manifest, docs, hosting hints ──
cpSync(join(webDir, 'pwa/icons'), join(out, 'icons'), { recursive: true })
cpSync(join(webDir, 'pwa/icons/favicon.ico'), join(out, 'favicon.ico'))
for (const [from, to] of [['player/README.md', 'README.md'], ['player/LICENSE.md', 'LICENSE.md'], ['player/NOTICE.txt', 'NOTICE.txt'], ['player/_headers', '_headers']]) cpSync(join(webDir, from), join(out, to))
writeFileSync(join(out, '.nojekyll'), '')
writeFileSync(join(out, 'manifest.webmanifest'), JSON.stringify({
  name: 'John Company', short_name: 'John Company', id: './', start_url: './', scope: './', display: 'standalone', orientation: 'any',
  background_color: '#efe6cf', theme_color: '#efe6cf', lang: 'en', categories: ['games'],
  description: 'John Company, Second Edition: an unofficial, free, non-commercial digital table. Pass and play with 2-6 players or solo against the Crown. Works offline.',
  icons: [
    { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
    { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ],
}, null, 2) + '\n')

const csp = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; worker-src 'self'; manifest-src 'self'; object-src 'self'; frame-src 'self'; base-uri 'self'; form-action 'none'"
const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>John Company</title>
<meta name="description" content="John Company, Second Edition: an unofficial, free, non-commercial digital table. Pass and play with 2-6 players or solo against the Crown. Works offline.">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="theme-color" content="#efe6cf" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#191612" media="(prefers-color-scheme: dark)">
<meta name="color-scheme" content="light dark">
<meta name="application-name" content="John Company">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="John Company">
<meta name="apple-mobile-web-app-status-bar-style" content="default">
<meta name="referrer" content="no-referrer">
<link rel="icon" href="favicon.ico" sizes="any">
<link rel="icon" type="image/png" sizes="32x32" href="icons/favicon-32.png">
<link rel="apple-touch-icon" href="icons/apple-touch-icon.png">
<link rel="manifest" href="manifest.webmanifest">
${entryCss ? `<link rel="stylesheet" href="${entryCss}">\n` : ''}${chunkImports.map((c) => `<link rel="modulepreload" href="${c}">\n`).join('')}</head>
<body>
<div id="app"></div>
<noscript>John Company needs JavaScript. It runs entirely in your browser and makes no network calls while you play.</noscript>
<script type="module" src="${entryJs}"></script>
</body>
</html>
`
writeFileSync(join(out, 'index.html'), html)

// ── 4. the service worker: precache list (everything except the PDFs) + a version from the content ──
function walk(dir, acc = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    if (e.isDirectory()) walk(p, acc)
    else acc.push(p)
  }
  return acc
}
const SHELL_SKIP = new Set(['sw.js', '_headers', '.nojekyll', 'README.md', 'LICENSE.md', 'NOTICE.txt'])
const all = walk(out).map((p) => posix(relative(out, p))).filter((p) => !SHELL_SKIP.has(p)).sort()
const precache = all.filter((p) => !p.endsWith('.pdf'))
const version = sha(precache.map((p) => p + ':' + sha(readFileSync(join(out, p)))).join('\n')).slice(0, 12)
const swSrc = readFileSync(join(webDir, 'player/sw.template.js'), 'utf8')
writeFileSync(join(out, 'sw.js'), swSrc.replace("'__VERSION__'", () => JSON.stringify(version)).replace('__PRECACHE__', () => JSON.stringify(precache)))

// ── 5. report ──
const files = walk(out).map((p) => ({ p: posix(relative(out, p)), n: statSync(p).size }))
const total = files.reduce((a, f) => a + f.n, 0)
const mb = (n) => (n / 1048576).toFixed(2) + ' MB'
const byTop = {}
for (const f of files) { const k = f.p.includes('/') ? f.p.split('/').slice(0, f.p.startsWith('assets/') ? 2 : 1).join('/') : '(root)'; byTop[k] = (byTop[k] ?? 0) + f.n }
console.log(`player build ${version} -> ${out}  (${((Date.now() - t0) / 1000).toFixed(1)} s)`)
console.log(`  files: ${files.length}   total: ${mb(total)}   precached: ${precache.length} files, ${mb(precache.reduce((a, p) => a + statSync(join(out, p)).size, 0))}   js entry: ${entryJs} (${mb(statSync(join(out, entryJs)).size)})`)
console.log('  by folder: ' + Object.entries(byTop).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${mb(v)}`).join(', '))
console.log('  biggest files:\n' + files.sort((a, b) => b.n - a.n).slice(0, 12).map((f) => `    ${mb(f.n).padStart(9)}  ${f.p}`).join('\n'))
