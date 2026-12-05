// Settings, written on a parchment sheet (DESIGN.md decisions, round 2): sections in red ink, choices underlined in red.
import { useEffect } from 'preact/hooks'
import { setTableTalkMode, talkSetting } from '../../agents/talk_mode.js'
import { assetPath } from '../../lib/assets.js'
import { PLAYER_ONLY } from '../../lib/flags.js'
import { useStore } from '../../lib/store.js'
import { session } from '../../session.js'
import { cinema, playChoiceOf, setCinemaPlay, type CinemaPlayChoice } from '../table/cinema/cinema_state.js'
import { MapBackdrop } from './TitleMenu.js'
import { NavWord } from './menu_bits.js'
import { InkChoice } from './ink.js'

const SPEEDS: { value: number; label: string }[] = [{ value: 1100, label: 'Slow' }, { value: 450, label: 'Normal' }, { value: 150, label: 'Fast' }, { value: 0, label: 'Instant' }]
const TALK = [{ value: 'quiet', label: 'Quiet' }, { value: 'normal', label: 'Normal' }, { value: 'lively', label: 'Lively' }] as const

export function SettingsSheet(p: { onBack: () => void }) {
  const delay = useStore(session, (s) => s.botDelayMs)
  const revealAll = useStore(session, (s) => s.revealAll)
  const replay = useStore(cinema, (c) => playChoiceOf(c))
  const talk = useStore(talkSetting, (t) => t.mode)
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') p.onBack() }
    addEventListener('keydown', k)
    return () => removeEventListener('keydown', k)
  }, [])
  const speed = SPEEDS.reduce((a, b) => (Math.abs(b.value - delay) < Math.abs(a.value - delay) ? b : a)).value
  return (
    <main class="mn-screen">
      <MapBackdrop dim />
      <div class="mn-sheet-wrap">
        <section class="mn-sheet" aria-labelledby="mn-settings-h">
          <div class="mn-orn" aria-hidden="true" style={{ backgroundImage: `url(${assetPath('board/cover_ornament.webp')})` }} />
          <h2 id="mn-settings-h" class="mn-sheet-title">Settings</h2>
          <h3 class="mn-sheet-h">Pace</h3>
          {PLAYER_ONLY ? null : (
            <Row label="Speed of the other players" help="How long the table waits between AI moves.">
              <InkChoice label="Speed of the other players" value={speed} options={SPEEDS} onChange={(v) => session.set({ botDelayMs: v })} />
            </Row>
          )}
          <Row label="Replays" help="Events in India, Revenue and London play out step by step on the board.">
            <InkChoice<CinemaPlayChoice> label="Replays" value={replay} options={[{ value: 'auto', label: 'Auto' }, { value: 'click', label: 'Click through' }, { value: 'off', label: 'Off' }]} onChange={setCinemaPlay} />
          </Row>
          {PLAYER_ONLY ? null : (
            <>
              <h3 class="mn-sheet-h">The AI players</h3>
              <Row label="Table talk" help="How often the AI families stop to negotiate.">
                <InkChoice label="Table talk" value={talk} options={[...TALK]} onChange={(v) => setTableTalkMode(v)} />
              </Row>
              <Row label="Show everyone’s hidden cards" help="For testing. Reveals blackmail cards and secret strategies.">
                <InkChoice label="Show everyone’s hidden cards" value={revealAll} options={[{ value: true, label: 'On' }, { value: false, label: 'Off' }]} onChange={(v) => session.set({ revealAll: v })} />
              </Row>
            </>
          )}
        </section>
        <footer class="mn-foot-bar rule"><NavWord dir="back" onClick={p.onBack}>Back</NavWord></footer>
      </div>
    </main>
  )
}

function Row(p: { label: string; help: string; children: preact.ComponentChildren }) {
  return (
    <div class="mn-row">
      <div><div class="mn-row-l">{p.label}</div><div class="mn-row-h">{p.help}</div></div>
      {p.children}
    </div>
  )
}
