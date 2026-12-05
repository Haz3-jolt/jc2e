// The title screen (DESIGN.md "Information architecture"): "John Company" over the drifting map, then Continue / New game / Load game / Settings / How to play.
// Screens behind it (new game, load, settings) are routed here; the game itself starts when the session has a state (main.tsx).
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { SCENARIOS } from '../../../../engine/src/data/index.js'
import type { ScenarioId } from '../../../../engine/src/types.js'
import { assetPath } from '../../lib/assets.js'
import { useStore } from '../../lib/store.js'
import { latestSave, loadSlot, session, type SaveSlot } from '../../session.js'
import { openModal } from '../../ui.js'
import { PLAYER_ONLY } from '../../lib/flags.js'
import { openAbout } from '../About.js'
import { Modals } from '../Modals.js'
import { LoadGame } from './LoadGame.js'
import { NewGame } from './NewGame.js'
import { SettingsSheet } from './SettingsSheet.js'
import { Diamond, ago, turnLine } from './menu_bits.js'
import '../../styles/tokens.css'
import '../../styles/menu.css'

export type MenuScreen = 'title' | 'new' | 'load' | 'settings'

export function TitleMenu() {
  const [screen, setScreen] = useState<MenuScreen>('title')
  useStore(session, (s) => s.rev) // a deleted or loaded slot re-renders Continue
  const back = () => setScreen('title')
  return (
    <div class="jc-menu">
      {screen === 'title' ? <Title go={setScreen} /> : screen === 'new' ? <NewGame onBack={back} /> : screen === 'load' ? <LoadGame onBack={back} onNew={() => setScreen('new')} /> : <SettingsSheet onBack={back} />}
      <Modals />
    </div>
  )
}

/** The slowly drifting board behind the title (and, dimmer, behind the other menu screens). */
export function MapBackdrop(p: { dim?: boolean }) {
  return (
    <div class={`mn-backdrop${p.dim ? ' dim' : ''}`} aria-hidden="true">
      <div class="mn-map" style={{ backgroundImage: `url(${assetPath('board/table.webp')})` }} />
      <div class="mn-shade" />
      <div class="mn-vig" />
    </div>
  )
}

function Title(p: { go: (s: MenuScreen) => void }) {
  const last: SaveSlot | null = latestSave()
  const error = useStore(session, (s) => s.error)
  const items: { id: string; label: string; meta?: string; run: () => void }[] = [
    ...(last ? [{ id: 'continue', label: 'Continue', meta: `${SCENARIOS[last.scenario as ScenarioId]?.name ?? last.scenario}, ${turnLine(last)}, ${ago(last.savedAt)}`, run: () => loadSlot(last.id) }] : []),
    { id: 'new', label: 'New game', run: () => p.go('new') },
    { id: 'load', label: 'Load game', run: () => p.go('load') },
    { id: 'settings', label: 'Settings', run: () => p.go('settings') },
    { id: 'help', label: 'How to play', run: () => openModal({ kind: 'help' }) },
    ...(PLAYER_ONLY ? [{ id: 'about', label: 'About and credits', run: openAbout }] : []),
  ]
  const [active, setActive] = useState(0)
  const listRef = useRef<HTMLUListElement>(null)
  const btns = useRef<(HTMLButtonElement | null)[]>([])
  const [markY, setMarkY] = useState<number | null>(null)
  useLayoutEffect(() => {
    const b = btns.current[active], ul = listRef.current
    if (!b || !ul) return
    const place = () => {
      const r = b.getBoundingClientRect(), u = ul.getBoundingClientRect()
      const line = parseFloat(getComputedStyle(b).lineHeight) || r.height
      setMarkY(r.top - u.top + parseFloat(getComputedStyle(b).paddingTop) + line / 2)
    }
    place()
    const ro = new ResizeObserver(place)
    ro.observe(ul)
    return () => ro.disconnect()
  }, [active, items.length])
  useEffect(() => { btns.current[0]?.focus({ preventScroll: true }) }, [])
  const onKey = (e: KeyboardEvent) => {
    const n = items.length
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const i = (active + (e.key === 'ArrowDown' ? 1 : n - 1)) % n
      setActive(i)
      btns.current[i]?.focus()
    }
  }
  return (
    <main class="mn-title" onKeyDown={onKey}>
      <MapBackdrop />
      <div class="mn-title-col">
        <div>
          <h1 class="mn-wordmark">John Company</h1>
          <p class="mn-tagline">The East India Company, 1710 to 1813</p>
        </div>
        <nav aria-label="Main menu">
          <ul class="mn-list" ref={listRef}>
            {markY !== null ? <Diamond class="mn-mark" style={{ transform: `translate(0, ${markY}px) translateY(-50%)` }} /> : null}
            {items.map((it, i) => (
              <li key={it.id}>
                <button
                  type="button"
                  ref={(el) => { btns.current[i] = el }}
                  class={`mn-item${i === active ? ' on' : ''}`}
                  onMouseEnter={() => setActive(i)}
                  onFocus={() => setActive(i)}
                  onClick={it.run}
                >
                  {it.label}
                  {it.meta ? <span class="mn-item-meta">{it.meta}</span> : null}
                </button>
              </li>
            ))}
          </ul>
        </nav>
        {error ? <p class="mn-error" role="alert">{error}</p> : null}
      </div>
      <p class="mn-credit">Game design by Cole Wehrle, published by Wehrlegig Games. Card, board and token art is from the print-and-play files. This is an unofficial non-commercial adaptation (CC BY-NC-SA 4.0).</p>
      <div class="mn-foot">Second edition</div>
    </main>
  )
}
