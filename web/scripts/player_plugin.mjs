// esbuild setup for the PLAYER-ONLY build (no LLM agents, no API proxy, no rule bots). Shared by scripts/build_static.mjs and test/player_only_build.test.ts.
//
//  * `define`: globalThis.__PLAYER_ONLY__ = true (src/lib/flags.ts PLAYER_ONLY), so the few `if (PLAYER_ONLY)` branches fold.
//  * the stub plugin: every import that resolves to agent code is redirected to its stand-in in src/agents/stub/ (same exports, no behaviour):
//      - anything under src/agents/ (the real file of the same name must have a stub, otherwise the build FAILS: nothing agent-related can leak in by accident),
//      - the agent-only components (AgentBits, AgentSetup, TableTalkSetting, PaceBar, table/ChatPanel, table/ChatPopover, table/chat_state),
//      - engine/src/bot.ts (the rule bot: only the bot runner uses it) and the developer-only galleries / cinema_dev.
//    The dev build never uses this file: it bundles the real modules as before.
import { existsSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

export const webDir = join(dirname(fileURLToPath(import.meta.url)), '..')

export function loadEsbuild() {
  const require = createRequire(join(webDir, 'package.json'))
  try { return require('esbuild') } catch { /* pnpm keeps it under .pnpm */ }
  const store = join(webDir, 'node_modules/.pnpm')
  const dir = readdirSync(store).filter((d) => d.startsWith('esbuild@')).sort().pop()
  return require(join(store, dir, 'node_modules/esbuild'))
}

/** real file (relative to web/, posix) -> stub file in src/agents/stub/ for the files outside src/agents/ */
export const STUBBED = {
  'src/components/AgentBits.tsx': 'AgentBits.tsx',
  'src/components/AgentSetup.tsx': 'AgentSetup.tsx',
  'src/components/TableTalkSetting.tsx': null, // only AgentBits / AgentSetup import it: must never be reached
  'src/components/PaceBar.tsx': 'PaceBar.tsx',
  'src/components/table/ChatPanel.tsx': 'ChatPanel.tsx',
  'src/components/table/ChatPopover.tsx': 'ChatPopover.tsx',
  'src/components/table/chat_state.ts': 'chat_state.ts',
  'src/components/table/cinema/cinema_dev.ts': 'cinema_dev.ts',
  'src/components/Gallery.tsx': 'Galleries.tsx',
  'src/components/AssetGallery.tsx': 'Galleries.tsx',
  'src/components/PiecesGallery.tsx': 'Galleries.tsx',
  '../engine/src/bot.ts': 'bot.ts',
}

export function playerStubPlugin() {
  const stubDir = join(webDir, 'src/agents/stub')
  return {
    name: 'player-only-stubs',
    setup(build) {
      build.onResolve({ filter: /^\.\.?\// }, async (args) => {
        if (args.pluginData?.playerSkip || args.kind === 'entry-point') return undefined
        const r = await build.resolve(args.path, { importer: args.importer, namespace: args.namespace, resolveDir: args.resolveDir, kind: args.kind, pluginData: { playerSkip: true } })
        if (r.errors.length || !r.path || r.external) return r
        const rel = relative(webDir, r.path).split(sep).join('/')
        let stub
        if (rel.startsWith('src/agents/stub/')) return r
        if (rel.startsWith('src/agents/')) {
          stub = rel.split('/').pop()
          if (!existsSync(join(stubDir, stub))) return { errors: [{ text: `player-only build: agent module ${rel} is imported (from ${relative(webDir, args.importer)}) but has no stub in src/agents/stub/` }] }
        } else if (rel in STUBBED) {
          stub = STUBBED[rel]
          if (!stub) return { errors: [{ text: `player-only build: ${rel} must not be reachable (imported from ${relative(webDir, args.importer)})` }] }
        } else return r
        return { path: join(stubDir, stub) }
      })
    },
  }
}

/** The esbuild options of the player build (without outdir / entry names: the caller adds them). */
export function playerBuildOptions(extra = {}) {
  return {
    entryPoints: [join(webDir, 'src/main.tsx')],
    bundle: true, format: 'esm', platform: 'browser', target: 'es2022', minify: true, legalComments: 'none',
    loader: { '.json': 'json' }, jsx: 'automatic', jsxImportSource: 'preact', logLevel: 'silent',
    define: { 'globalThis.__PLAYER_ONLY__': 'true', 'process.env.NODE_ENV': '"production"' },
    plugins: [playerStubPlugin()],
    ...extra,
  }
}
