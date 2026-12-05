// Hot-seat privacy shield: shown between two human players so nobody sees the other's face-down information.
// The next player is greeted with their own printed family board.
import { actorsNow, claimViewer, needsHandover, session } from '../session.js'
import { useStore } from '../lib/store.js'
import { playerName } from '../lib/format.js'
import { familyOfPlayer } from '../lib/families.js'
import { FamilyThumb } from './FamilyArt.js'
import { Art } from './Art.js'
import '../styles/shield.css'

export function Shield() {
  const s = useStore(session, (x) => x)
  if (!s.state || !needsHandover(s)) return null
  const p = actorsNow(s.state)[0] ?? s.state.pending!.player! // a shared Crown favor window is handed to whoever has not yet passed
  const name = playerName(s.state, p)
  const fam = familyOfPlayer(s.state, p)
  return (
    <div class="shield" role="dialog" aria-modal="true" aria-label={`Pass the device to ${name}`}>
      <div class="shield-card" style={{ '--pc': fam.colour }}>
        <Art k="board/cover_ornament" class="shield-orn" alt="" loading="eager" />
        <div class="shield-main">
          <div class="shield-kicker">Pass the device to</div>
          <h1>{name}</h1>
          <div class="shield-fam">{fam.isCrown ? fam.name : `of the ${fam.name} family`}</div>
          <FamilyThumb fam={fam} eager class="shield-board" />
          <p>It is your decision. Make sure the other players are not looking at the screen.</p>
          <button class="btn primary big" onClick={() => claimViewer(p)}>
            I am {name}
          </button>
        </div>
      </div>
    </div>
  )
}
