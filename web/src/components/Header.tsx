// The table screen's top bar (brand, turn, the Crown's cubes, playback, Undo, Menu) and the game menu.
import { useEffect, useRef, useState } from 'preact/hooks'
import { SCENARIOS, STANDING } from '../../../engine/src/data/index.js'
import type { GameState, OfficeId, Phase } from '../../../engine/src/types.js'
import { gbp, playerColor, playerName } from '../lib/format.js'
import { useStore } from '../lib/store.js'
import { setTheme, theme, type Theme } from '../lib/theme.js'
import { PHASE_INFO } from '../lib/phaseInfo.js'
import { PLAYER_ONLY } from '../lib/flags.js'
import { openAbout } from './About.js'
import { exportSave, importSave, importSaveFile, leaveGame, session, undo, undoLabel } from '../session.js'
import { openModal, ui } from '../ui.js'
import { RulesHint } from '../rules/RuleLink.js'
import { AgentMenu } from './AgentBits.js'
import { CinemaSetting } from './table/cinema/CinemaSetting.js'
import { PlaybackBar } from './PaceBar.js'
import { CrownCube } from './FamilyArt.js'
import '../styles/header.css'
import '../styles/tracks.css'
import { Art, Icon } from './Art.js'
import { Money, Segmented } from './ui.js'

export function standingLabel(i: number): string {
  return i <= STANDING.failure ? 'F' : String(i)
}

/** Promise cubes at a glance (solo / two-player): every human's count, then the Crown's; opens the Crown tab. */
function CubeReadout({ s }: { s: GameState }) {
  const c = s.crown!
  const mine = c.humans.map((h) => c.cubes.humans[h] ?? 0)
  return (
    <button type="button" class="co-cubes" onClick={() => ui.set({ tab: 'crown' })}
      title={`Promise cubes: ${c.humans.map((h, i) => `${playerName(s, h)} ${mine[i]}`).join(', ')}; the Crown ${c.cubes.crown}. Click for the Crown tab.`}
      aria-label={`Promise cubes: ${c.humans.map((h, i) => `${playerName(s, h)} ${mine[i]}`).join(', ')}, the Crown ${c.cubes.crown}`}>
      <CrownCube size={14} /> <b>{mine.join('/')}</b><span class="muted"> vs {c.cubes.crown}</span>
    </button>
  )
}

export function MenuContent(props: { onDone?: () => void }) {
  const botsPaused = useStore(session, (x) => x.botsPaused)
  const revealAll = useStore(session, (x) => x.revealAll)
  const delay = useStore(session, (x) => x.botDelayMs)
  const s = useStore(session, (x) => x.state)
  const fileRef = useRef<HTMLInputElement>(null)
  const [msg, setMsg] = useState('')
  const [confirming, setConfirming] = useState(false)
  if (!s) return null
  const download = () => {
    const blob = new Blob([exportSave()], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `john-company-${s.config.scenario}-t${s.turn}.json`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 2000)
  }
  const upload = async (e: Event) => {
    const input = e.currentTarget as HTMLInputElement // currentTarget is gone after the await
    const f = input.files?.[0]
    if (!f) return
    const ok = importSaveFile(await f.text())
    setMsg(ok ? 'Game loaded.' : 'That file is not a valid save.')
    if (ok) props.onDone?.()
    input.value = ''
  }
  return (
    <div class="menu-body">
      {/* the in-game menu reads like the title menu: a short list of Caslon words, the rarer settings folded away beneath */}
      {confirming ? (
        <div class="menu-confirm" role="alertdialog" aria-label="Leave this game?">
          <p class="menu-confirm-q">Leave this game? It stays saved on this device.</p>
          <div class="menu-confirm-a">
            <button type="button" class="btn primary" onClick={() => leaveGame()}>Leave for a new game</button>
            <button type="button" class="btn ghost" onClick={() => setConfirming(false)}>Keep playing</button>
          </div>
        </div>
      ) : (
        <ul class="menu-list">
          <li><button type="button" class="menu-item" onClick={() => setConfirming(true)}>New game</button></li>
          <li><button type="button" class="menu-item" onClick={download}>Save game<span class="menu-item-meta">Downloads it as a file</span></button></li>
          <li><button type="button" class="menu-item" onClick={() => fileRef.current?.click()}>Load game<span class="menu-item-meta">From a saved file</span></button></li>
          <li><button type="button" class="menu-item" onClick={() => { props.onDone?.(); openModal({ kind: 'help' }) }}>How to play</button></li>
          {PLAYER_ONLY ? <li><button type="button" class="menu-item" onClick={() => { props.onDone?.(); openAbout() }}>About and credits</button></li> : null}
        </ul>
      )}
      <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={upload} />
      {msg ? <p class="menu-msg" role="status">{msg}</p> : null}
      <RulesHint />
      <details class="menu-more">
        <summary>{PLAYER_ONLY ? 'Display options' : 'Pace and AI players'}</summary>
        {PLAYER_ONLY ? null : <div class="menu-row"><span class="menu-k">Pace</span>
          <label class="check"><input type="checkbox" checked={botsPaused} onChange={(e) => session.set({ botsPaused: (e.currentTarget as HTMLInputElement).checked })} /> Pause</label>
          <select aria-label="Opponent speed" value={delay} onChange={(e) => session.set({ botDelayMs: Number((e.currentTarget as HTMLSelectElement).value) })}>
            <option value={0}>Instant</option><option value={150}>Fast</option><option value={450}>Normal</option><option value={1100}>Slow</option>{![0, 150, 450, 1100].includes(delay) ? <option value={delay}>{delay} ms</option> : null}
          </select>
        </div>}
        <CinemaSetting />
        <AgentMenu />
        {PLAYER_ONLY ? null : <label class="check"><input type="checkbox" checked={revealAll} onChange={(e) => session.set({ revealAll: (e.currentTarget as HTMLInputElement).checked })} /> Show everyone's hidden cards (testing)</label>}
      </details>
    </div>
  )
}

/** The table screen's one slim top bar (Z1): brand, turn, the Crown's cubes, the playback group, Undo and Menu. Theme, help and the pause live in the
 * menu or the Playback popover; the printed board shows the phase, Standing, Balance and Debt. `compact` is accepted for older callers and changes nothing. */
export function Header(_props: { compact?: boolean } = {}) {
  const s = useStore(session, (x) => x.state)
  const canUndo = useStore(session, (x) => x.actions.length > 0)
  const undoText = useStore(session, undoLabel)
  const [open, setOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  const menuBtn = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => { if (menuRef.current && !menuRef.current.contains(e.target as Node)) setOpen(false) }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); menuBtn.current?.focus() } }
    // keyboard users: land on the first control of the opened menu
    menuRef.current?.querySelector<HTMLElement>('.menu-pop button, .menu-pop select, .menu-pop input')?.focus()
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey) }
  }, [open])
  if (!s) return null
  return (
    <header class="topbar compact desk" data-hud="topbar">
      <div class="brand">
        <Icon name="eic_seal" size={30} class="brand-seal" />
        <span class="brand-txt">
          <b>John Company</b>
          <span class="muted small">{SCENARIOS[s.config.scenario].name}</span>
        </span>
      </div>
      <div class="turnctr" title={`Turn ${s.turn} of ${s.finalTurn}; the game ends after the final turn.`}>
        Turn <b>{s.turn}</b> of {s.finalTurn}
      </div>
      {s.crown ? <CubeReadout s={s} /> : null}
      <div class="tb-mid"><PlaybackBar /></div>
      <div class="topbar-actions">
        <button type="button" class="btn ghost" onClick={undo} disabled={!canUndo} aria-label={undoText} title={undoText === 'Undo' ? 'Undo to your previous decision' : `${undoText}: takes back the last decision made on this table`}>Undo</button>
        <div class="menu" ref={menuRef}>
          <button type="button" class="btn" ref={menuBtn} onClick={() => setOpen(!open)} aria-expanded={open} aria-controls="game-menu" aria-label="Menu" aria-haspopup="true">Menu</button>
          {open ? <div class="menu-pop" id="game-menu" role="group" aria-label="Game menu" data-hud="menu-pop"><MenuContent onDone={() => setOpen(false)} /></div> : null}
        </div>
      </div>
    </header>
  )
}
