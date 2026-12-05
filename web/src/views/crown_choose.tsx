// crown_choose: the Crown is indifferent between several candidates; the soloist (or the Player Button holder) picks for it.
import type { Action, GameState, RegionId } from '../../../engine/src/types.js'
import { CardThumb } from '../components/CardParts.js'
import { Callout, ChoiceCard } from '../components/ui.js'
import { cap, describeAction, fmtVal, regionName } from '../lib/format.js'
import { CubeBoard } from './crown_parts.js'
import { Q } from './firms_parts.js'
import { humanize } from './crown_util.js'
import { setLabel } from './late_defend.js'
import { registerView, type DecisionProps } from './registry.js'

/** An engine candidate action in words (no ids). */
export function candidateText(s: GameState, a: Action): { title: string; sub: string } {
  if (a.type === 'events_defend' && Array.isArray(a.pieces)) {
    // which Army pieces the Crown would exhaust (the engine lists piece indexes): name them
    const pres = s.regions[String(a.region) as RegionId]?.presidency
    const army = pres ? s.armies[pres] : undefined
    if (army) return { title: `Exhaust ${setLabel(s, army, a.pieces as number[])}`, sub: `Defending ${regionName(String(a.region))}` }
  }
  const d = describeAction(s, a)
  const bits = Object.entries(a)
    .filter(([k]) => k !== 'type' && k !== 'player')
    .map(([k, v]) => {
      if (typeof v === 'string' && v.startsWith('company:')) {
        const z = v.slice(8)
        return `Company ship in the ${z === 'china' ? 'China trade' : ({ W: 'west', S: 'south', E: 'east' } as Record<string, string>)[z] ?? z}`
      }
      if (typeof v === 'string' && /^[a-z_]+$/.test(v) && s.regions && v in s.regions) return regionName(v)
      return k === 'id' || k === 'item' ? fmtVal(s, k, v) : `${cap(k)}: ${fmtVal(s, k, v)}`
    })
  return bits.length ? { title: bits[0]!, sub: bits.slice(1).join(', ') } : { title: cap(d.title), sub: '' }
}

function CrownChoose(props: DecisionProps) {
  const { state, options, act, pending } = props
  const cands = (pending.data as { candidates: Action[] }).candidates ?? []
  const cr = state.crown!
  return (
    <div class="fcc ak">
      <Q>A free choice on the Crown's behalf</Q>
      <Callout tone="info" icon="crown">
        <div>
          <b>{humanize(state, pending.prompt)}</b>
          <div class="small">The Crown's rules find these equally good, so a free choice is yours{cr.mode === 'two' ? ' (the Player Button holder decides, and then passes the Button on)' : ''}. Pick whichever suits you best: the Crown will do it.</div>
        </div>
      </Callout>
      <div class="fcc-choices">
        {options.map((o, i) => {
          if (o.type !== 'crown_choose') return null
          const c = cands[Number(o.index)]
          const t = c ? candidateText(state, c) : { title: `Option ${i + 1}`, sub: '' }
          return <ChoiceCard key={i} title={t.title} sub={t.sub} onClick={() => act(o)} />
        })}
      </div>
      {cr.aiCurrent >= 1 ? <div class="fcc-aicard">
        <CardThumb id={`ai_${String(cr.aiCurrent).padStart(2, '0')}`} size="md" title="The Crown's current AI card" />
        <span class="small muted">The Crown’s AI card in play. Tap it to read it full size.</span>
      </div> : null}
      <CubeBoard state={state} />
    </div>
  )
}

registerView('crown_choose', (p) => ({ node: <CrownChoose {...p} />, handled: p.options.map((_, i) => i) }))
