import '../../engine/src/engine.js' // load the engine first: web views import engine internals, and the engine's module registry must initialise before them

import { render } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import { AssetGallery } from './components/AssetGallery.js'
import { Gallery } from './components/Gallery.js'
import { TableShell } from './components/table/TableShell.js'
import { PiecesGallery } from './components/PiecesGallery.js'
import { loadManifest } from './lib/assets.js'
import { stripStickyHover } from './lib/touch.js'
import { installA11y } from './lib/a11y.js'
import { TitleMenu } from './components/menu/TitleMenu.js'
import { installFonts } from './lib/fonts.js'
import { useStore } from './lib/store.js'
import { chooseAction, makeRng } from '../../engine/src/bot.js'
import { mountRules } from './rules/index.js'
import { startAgentSession } from './agents/driver_session.js'
import { PLAYER_ONLY } from './lib/flags.js'
import { askConfirm } from './lib/autoadvance.js'
import { registerPwa } from './lib/pwa.js'
import { act, loadFixture, loadSavedGame, session, startBotRunner, startGame, undo } from './session.js'
import './styles/base.css'
import './styles/mobile.css'

const params = new URLSearchParams(location.search)
if (PLAYER_ONLY) for (const k of ['fixture', 'gallery', 'assets', 'pieces']) params.delete(k) // developer views are not part of the player build
const botRng = makeRng(77)

function App() {
  const hasGame = useStore(session, (s) => s.state !== null)
  const [ready, setReady] = useState(!params.get('fixture'))
  useEffect(() => {
    const f = params.get('fixture')
    if (f) loadFixture(f).then(() => setReady(true)).catch((e) => { session.set({ error: String(e) }); setReady(true) })
  }, [])
  if (params.has('gallery')) return <Gallery />
  if (params.has('assets')) return <AssetGallery />
  if (params.has('pieces')) return <PiecesGallery />
  if (!ready) return <main class="setup"><p>Loading fixture…</p></main>
  // The table (the printed board with everything on it) is the game screen.
  if (!hasGame) return <TitleMenu />
  return <TableShell />
}
loadManifest()
installFonts()
installA11y()
stripStickyHover()
// A page reload mid-game resumes the autosaved game (the title menu's Continue stays for people who left on purpose).
if (!params.has('fixture') && !params.has('gallery') && !params.has('assets') && !params.has('new')) loadSavedGame()
startBotRunner()
mountRules() // Cmd/Ctrl-click anything for its rulebook page (rules/)
startAgentSession() // games with 'agent' seats: the LLM runner takes over the bot seats (session.setBotsDriven); a no-op stub in the player-only build
if (PLAYER_ONLY) registerPwa() // offline support + the 'Update ready' toast (lib/pwa.ts)
render(<App />, document.getElementById('app')!)

// Handle for scripted playtesting / automation (devtools, the browser tool, tests).
;(window as unknown as Record<string, unknown>).__jc = {
  get session() { return session.get() },
  get state() { return session.get().state },
  get options() { return session.get().options },
  get side() { return session.get().side },
  get error() { return session.get().error },
  act, undo, startGame, loadFixture, loadSavedGame,
  /** testing: show every seat's hidden cards (no hand-over screen between hot-seat players) */
  reveal(on = true) { session.set({ revealAll: on }) },
  /** testing: ask one of the table's confirmations (to see how it looks) */
  askConfirm,
  /** play the current human decisions with the engine bot until a pending of one of `kinds` appears (or n steps) */
  botUntil(kinds: string[], n = 2000, skip = 0) {
    const rng = botRng
    let seen = 0
    for (let i = 0; i < n; i++) {
      const s = session.get()
      if (!s.state?.pending) break
      if (kinds.includes(s.state.pending.kind) && s.seatKinds[s.state.pending.player ?? -1] === 'human' && seen++ >= skip) return s.state.pending.kind
      if (s.seatKinds[s.state.pending.player ?? -1] !== 'human') { session.set({ botDelayMs: 0 }); return 'bot-turn' }
      if (!act(chooseAction(s.state, s.options, rng))) break
    }
    return session.get().state?.pending?.kind ?? 'over'
  },
}
if (PLAYER_ONLY) { const jc = (window as unknown as { __jc: Record<string, unknown> }).__jc; delete jc.botUntil; delete jc.loadFixture; delete jc.reveal; delete jc.askConfirm } // dev helpers (rule bot, fixture fetch) are not in the player build
