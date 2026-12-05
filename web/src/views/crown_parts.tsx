// Shared Crown pieces: promise cubes drawn as little red blocks, the climate badge, the "state of play" strip.
import type { GameState, PlayerId } from '../../../engine/src/types.js'
import { ClimateHex, CrownCube } from '../components/FamilyArt.js'
import { playerColor, playerName } from '../lib/format.js'
import { CLIMATE_NAME } from './crown_util.js'
import '../styles/views_fcc.css'

/** n promise cubes (the printed Crown cube); `pay` rings n of them as "about to be paid", `gain` shows n faded ones as "about to arrive". */
export function Cubes(p: { n: number; pay?: number; gain?: number; label: string }) {
  const shown = Math.min(p.n, 12)
  const pay = Math.min(p.pay ?? 0, shown)
  return (
    <span class="fcc-cubeline" role="img" aria-label={`${p.label}: ${p.n} promise cube${p.n === 1 ? '' : 's'}`}>
      {Array.from({ length: shown }, (_, i) => <span key={i} class={`pcube ${i >= shown - pay ? 'pay' : ''}`}><CrownCube size={20} /></span>)}
      {Array.from({ length: Math.min(p.gain ?? 0, 12) }, (_, i) => <span key={`g${i}`} class="pcube ghost"><CrownCube size={20} /></span>)}
      {p.n === 0 && !p.gain ? <span class="muted small">none</span> : null}
    </span>
  )
}

export function ClimateBadge(p: { climate: number }) {
  return (
    <span class="fcc-climate" title={`The Crown's climate is the ${CLIMATE_NAME[p.climate]}`}>
      <ClimateHex climate={p.climate} size={26} /> {CLIMATE_NAME[p.climate]}
    </span>
  )
}

/** Who holds the promise cubes: the Crown and each human, optionally previewing a payment/gain by `who`. */
export function CubeBoard(p: { state: GameState; focus?: PlayerId; pay?: number; gain?: number }) {
  const c = p.state.crown
  if (!c) return null
  return (
    <div class="fcc-cubes">
      <span class="fcc-cubebox">
        <small>The Crown</small>
        <Cubes n={c.cubes.crown} gain={p.pay && p.focus !== undefined ? p.pay : 0} label="The Crown" />
      </span>
      {c.humans.map((h) => (
        <span key={h} class="fcc-cubebox" style={{ '--pc': playerColor(p.state, h) }}>
          <small><i class="dot" /> {playerName(p.state, h)}{c.button === h ? ', holds the Player Button' : ''}</small>
          <Cubes n={c.cubes.humans[h] ?? 0} pay={h === p.focus ? p.pay : 0} gain={h === p.focus ? p.gain : 0} label={playerName(p.state, h)} />
        </span>
      ))}
    </div>
  )
}
