// The player-only build (scripts/build_static.mjs): bundled in memory with the real esbuild options, it must contain NO agent / LLM / bot code, the Setup it renders must offer people only,
// and the art URLs must be base-aware. Dev behaviour (flag off) is covered by every other test. See NOTES/player_only.md.
import { describe, expect, it } from 'vitest'
// @ts-ignore: plain ESM script without types
import { loadEsbuild, playerBuildOptions, webDir } from '../scripts/player_plugin.mjs'
import { join, relative } from 'node:path'
import { createRequire } from 'node:module'

const esbuild = loadEsbuild()

describe('player-only build', () => {
  it('bundles without any agent, bot or developer module and without the agent strings', async () => {
    const r = await esbuild.build(playerBuildOptions({ outdir: join(webDir, '.player-test-out'), entryNames: '[name]', splitting: true, write: false, metafile: true }))
    const inputs = Object.keys(r.metafile.inputs).map((p: string) => p.replace(/\\/g, '/'))
    const real = inputs.filter((p: string) => /(^|\/)src\/agents\//.test(p) && !/\/agents\/stub\//.test(p))
    expect(real).toEqual([])
    for (const banned of ['engine/src/bot.ts', 'components/AgentBits.tsx', 'components/AgentSetup.tsx', 'components/TableTalkSetting.tsx', 'components/PaceBar.tsx', 'table/ChatPanel.tsx', 'table/ChatPopover.tsx', 'table/chat_state.ts', 'components/Gallery.tsx', 'components/AssetGallery.tsx', 'components/PiecesGallery.tsx', 'cinema_dev.ts']) {
      expect(inputs.filter((p: string) => p.endsWith(banned) && !p.includes('/agents/stub/')), banned).toEqual([])
    }
    expect(inputs.some((p: string) => p.endsWith('agents/stub/driver_session.ts'))).toBe(true)
    const text = (r.outputFiles as { text: string }[]).map((f) => f.text).join('\n')
    for (const s of ['anthropic', 'claude-sonnet', 'claude-haiku', 'api/llm', 'RULES_DIGEST', 'x-api-key', 'fake_model']) expect(text.toLowerCase().includes(s.toLowerCase()), s).toBe(false)
    expect(text.length).toBeGreaterThan(500_000) // the game itself is there
  }, 60_000)

  it('fails loudly when an agent module has no stub (nothing can leak in by accident)', async () => {
    const r = await esbuild.build({
      ...playerBuildOptions({ outdir: join(webDir, '.player-test-out'), write: false }), logLevel: 'silent',
      entryPoints: undefined, stdin: { contents: "import './agents/runtime.js'", resolveDir: join(webDir, 'src'), sourcefile: 'leak.ts', loader: 'ts' },
    }).then(() => null, (e: { errors: { text: string }[] }) => e)
    expect(r?.errors.map((e: { text: string }) => e.text).join('\n')).toMatch(/agent module .*runtime\.ts.* has no stub/)
  }, 60_000)

  it('the New game screen offers people only (no agents, bots or API key), and the art paths are relative to the page', async () => {
    const r = await esbuild.build({
      ...playerBuildOptions({ write: false, format: 'cjs', platform: 'node' }),
      entryPoints: undefined, loader: { '.json': 'json', '.css': 'empty' },
      stdin: {
        resolveDir: join(webDir, 'src'), sourcefile: 'probe.tsx', loader: 'tsx',
        contents: `import { h } from 'preact'\nimport { render } from 'preact-render-to-string'\nimport { NewGame } from './components/menu/NewGame.js'\nimport { defaultSetup } from './session.js'\nimport { assetPath } from './lib/assets.js'\nimport { PLAYER_ONLY } from './lib/flags.js'\nmodule.exports = { html: render(h(NewGame, { onBack: () => {} })), seats: defaultSetup().seats.map((s) => s.kind), PLAYER_ONLY, art: assetPath('cards/x.webp') }`,
      },
    })
    const mod: { exports: { html: string; seats: string[]; PLAYER_ONLY: boolean; art: string } } = { exports: { html: '', seats: [], PLAYER_ONLY: false, art: '' } }
    const req = createRequire(join(webDir, 'package.json'))
    new Function('module', 'exports', 'require', r.outputFiles[0]!.text)(mod, mod.exports, req)
    const { html, seats, PLAYER_ONLY, art } = mod.exports
    expect(PLAYER_ONLY).toBe(true)
    expect(seats).toEqual(['human', 'human', 'human', 'human'])
    expect(html.length).toBeGreaterThan(200)
    expect(html).not.toMatch(/\bAgent\b|\bBot\b|Table talk|API key|Haiku|Sonnet|Estimated cost/i)
    expect(art).toBe('assets/cards/x.webp') // no document in node: a page-relative URL (in a browser: absolute from document.baseURI)
    expect(relative(webDir, join(webDir, 'src'))).toBe('src')
  }, 60_000)
})
