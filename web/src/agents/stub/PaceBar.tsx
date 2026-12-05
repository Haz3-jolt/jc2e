// Player-only stand-in for components/PaceBar.tsx. There is no Step | Auto pace and no Confirm stop (they exist only for AI / bot seats), so the top bar's playback group
// is just the Playback popover (camera, replay, frame decision; the speed / pause rows hide themselves when no seat is a bot).
import { PlaybackMenu } from '../../components/table/SpectateDock.js'

export function openChatTab(_tab: 'chat' | 'trade' = 'chat'): void {
  /* no chat */
}
export function PlaybackBar() {
  return (
    <div class="pb" role="group" aria-label="Playback" data-hud="playback">
      <PlaybackMenu />
    </div>
  )
}
export function PaceBar() {
  return null
}
