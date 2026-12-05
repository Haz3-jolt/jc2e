// The Menu rows: Replay Auto | Click | Off and its detail Full | Brief (both remembered). Mounted by Header.tsx's MenuContent inside the folded "Pace and AI players" area.
import { useStore } from '../../../lib/store.js'
import { Segmented } from '../../ui.js'
import { cinema, playChoiceOf, setCinemaMode, setCinemaPlay, type CinemaPlayChoice } from './cinema_state.js'

export function CinemaSetting() {
  const choice = useStore(cinema, playChoiceOf)
  const mode = useStore(cinema, (x) => x.mode)
  return (
    <>
      <div class="menu-row" title="How India, Revenue and the Company's dice are shown: Auto goes on by itself (Hold or Space to look), Click needs a click for every moment, Off resolves them at once">
        <span class="menu-k">Replay</span>
        <Segmented<CinemaPlayChoice> label="How the replay of events, revenue and rolls plays" value={choice} onChange={setCinemaPlay}
          options={[{ value: 'auto', label: 'Auto' }, { value: 'click', label: 'Click' }, { value: 'off', label: 'Off' }]} />
      </div>
      {mode === 'off' ? null : (
        <div class="menu-row" title="Every moment, or one per event or line">
          <span class="menu-k">Detail</span>
          <Segmented<'full' | 'brief'> label="Replay detail" value={mode === 'brief' ? 'brief' : 'full'} onChange={setCinemaMode}
            options={[{ value: 'full', label: 'Full' }, { value: 'brief', label: 'Brief' }]} />
        </div>
      )}
    </>
  )
}
