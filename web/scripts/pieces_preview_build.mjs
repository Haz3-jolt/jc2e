// Builds the throwaway preview harness: web/pieces-preview.{js,css} from src/components/PiecesGallery.tsx (open /pieces-preview.html on the dev server).
// Run: node web/scripts/pieces_preview_build.mjs   (the harness files are generated and may be deleted any time)
import { createRequire } from 'node:module'
import { readdirSync, writeFileSync, mkdtempSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
const web = join(dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(join(web, 'package.json'))
let esbuild
try { esbuild = require('esbuild') } catch {
  const store = join(web, 'node_modules/.pnpm')
  esbuild = require(join(store, readdirSync(store).filter((d) => d.startsWith('esbuild@')).sort().pop(), 'node_modules/esbuild'))
}
const dir = mkdtempSync(join(tmpdir(), 'pieces-'))
const entry = join(dir, 'entry.tsx')
writeFileSync(entry, `import { render } from 'preact'\nimport { PiecesGallery } from ${JSON.stringify(join(web, 'src/components/PiecesGallery.tsx'))}\nrender(<PiecesGallery />, document.getElementById('app')!)\n`)
const r = await esbuild.build({ entryPoints: [entry], bundle: true, write: false, outdir: join(dir, 'out'), format: 'esm', platform: 'browser', target: 'es2022', jsx: 'automatic', jsxImportSource: 'preact', nodePaths: [join(web, 'node_modules')], logLevel: 'error' })
for (const f of r.outputFiles) writeFileSync(join(web, 'pieces-preview' + (f.path.endsWith('.css') ? '.css' : '.js')), f.text)
console.log('built web/pieces-preview.js/.css')
