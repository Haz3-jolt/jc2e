// The five real prize paintings (board/prize_1..5) with the retired family pieces on them. Cost, VP, upkeep and window-tax icons are
// printed on the art itself, so nothing here repeats them. As a picker (retirement ladder) the art IS the button. (Owner: dial_tracks.)
import { PRIZES } from '../../../engine/src/data/index.js'
import type { GameState } from '../../../engine/src/types.js'
import { gbp } from '../lib/format.js'
import { Art } from './Art.js'
import { FamilyDot } from './Tracks.js'
import '../styles/tracks.css'

export interface PrizeBoxesProps {
  s: GameState
  /** make the paintings buttons; called with the prize index 0..4 */
  onPick?: (prize: number) => void
  /** per prize: why it cannot be chosen (dims the painting and shows the reason) */
  disabled?: Record<number, string | undefined>
  /** what the player would actually pay per prize (after discounts); shown on the painting when it differs from the printed cost */
  costs?: Record<number, number>
  /** highlight the best-scoring affordable prize */
  best?: number | null
  selected?: number | null
  /** text of the call-to-action chip on a pickable painting */
  cta?: string
  class?: string
  /** fewer, smaller columns */
  compact?: boolean
}

export function PrizeBoxes(p: PrizeBoxesProps) {
  return (
    <div class={`pz-list pz-compact ${p.class ?? ''}`} role="list" aria-label="Prizes">
      {PRIZES.map((pz, i) => {
        const on = p.s.prizes[i] ?? []
        const why = p.disabled?.[i]
        const off = p.onPick ? why !== undefined : false
        const paid = p.costs?.[i]
        const label = `Prize ${i + 1}: £${pz.cost}, ${pz.vp} VP, upkeep £${pz.upkeep}${pz.windows ? `, ${pz.windows} window${pz.windows === 1 ? '' : 's'}` : ''}${on.length ? `; ${on.length} retired here` : ''}`
        const art = (
          <span class="pz-art">
            <Art k={`board/prize_${i + 1}`} alt={label} width="100%" fallback={<span class="pz-fb">{label}</span>} />
            {on.length ? (
              <span class="pz-fam" aria-hidden="true">{on.map((id, k) => <FamilyDot key={k} s={p.s} id={id} />)}</span>
            ) : null}
            {p.onPick && !off ? <span class="pz-cta">{p.cta ?? 'Retire here'}{paid !== undefined ? `, ${gbp(paid)}` : ''}</span> : null}
            {off ? <span class="pz-why">{why}</span> : null}
          </span>
        )
        return p.onPick ? (
          <div key={i} role="listitem">
            <button type="button" class={`pz ${off ? 'off' : ''} ${p.selected === i ? 'sel' : ''} ${p.best === i ? 'best' : ''}`} disabled={off} onClick={() => p.onPick!(i)} aria-label={`${label}${off ? ` (not available: ${why})` : paid !== undefined ? `. Retire here for ${gbp(paid)}` : '. Retire here'}`}>
              {art}
            </button>
            <div class="pz-meta" style={{ display: 'block' }}>{pz.vp} VP, upkeep {gbp(pz.upkeep)}{pz.windows ? `, ${pz.windows} window${pz.windows === 1 ? '' : 's'}` : ''}</div>
          </div>
        ) : (
          <div key={i} role="listitem" class="pz">{art}</div>
        )
      })}
    </div>
  )
}
