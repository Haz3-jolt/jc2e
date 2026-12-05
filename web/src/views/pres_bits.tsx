// Small presentational bits shared by the Presidency views.
import type { ComponentChildren } from 'preact'
import type { GameState, PlayerId } from '../../../engine/src/types.js'
import { ORDER_DEFS } from '../../../engine/src/data/index.js'
import { Die } from '../components/Marks.js'
import { Figure, OrderDisc } from '../components/ArtKit.js'
import { playerColor, playerName, regionName } from '../lib/format.js'
import { halved, orderValue } from './pres_lib.js'

/** A player's name with their colour dot. */
export function Who(p: { state: GameState; id: PlayerId | null | undefined; you?: boolean }) {
  if (p.id === null || p.id === undefined) return <span class="pr-who vacant">Vacant</span>
  return (
    <span class="pr-who" style={{ '--pc': playerColor(p.state, p.id) }}>
      <i class="dot" />{playerName(p.state, p.id)}{p.you ? ' (you)' : ''}
    </span>
  )
}

export function Facts(p: { items: { label: string; value: ComponentChildren; tone?: 'good' | 'bad' | 'warn' }[] }) {
  return (
    <div class="ak-figs">
      {p.items.map((it) => <Figure key={it.label} label={it.label} tone={it.tone}>{it.value}</Figure>)}
    </div>
  )
}

/** One trade order as its printed oval with the region beside it (a ½ ring when a firm already filled it this turn). */
export function OrderChip(p: { state: GameState; id: string; strong?: boolean; /** the value actually credited (an order this trade already filled): never re-derive it from the fill markers */ value?: number }) {
  const def = ORDER_DEFS[p.id]!
  const v = p.value ?? orderValue(p.state, p.id)
  const half = p.value !== undefined ? p.value < def.value : halved(p.state, p.id)
  return (
    <span class={`pr-order ${p.strong ? 'strong' : ''} ${half ? 'half' : ''}`} title={half ? `Worth half (£${v} instead of £${def.value}) because it was already filled this turn` : undefined}>
      <OrderDisc value={v} half={half} port={!!def.homePort} size={30} />
      <span class="pr-order-r">{regionName(def.region)}</span>
    </span>
  )
}

/** A chain of orders: A → B → C. */
export function Route(p: { state: GameState; ids: string[]; values?: number[] }) {
  if (p.ids.length === 0) return <span class="muted small">no order can be filled</span>
  return (
    <span class="pr-route">
      {p.ids.map((id, i) => <span key={id} class="pr-step">{i > 0 ? <i aria-hidden="true">›</i> : null}<OrderChip state={p.state} id={id} value={p.values?.[i]} /></span>)}
    </span>
  )
}

/** n printed dice (a count, not a roll). */
export function DicePips(p: { n: number; max?: number }) {
  const shown = Math.min(p.n, p.max ?? 12)
  return (
    <span class="pr-pips" role="img" aria-label={`${p.n} ${p.n === 1 ? 'die' : 'dice'}`}>
      {Array.from({ length: shown }, (_, i) => <Die key={i} n={3} size={18} />)}
      {p.n > shown ? <small>+{p.n - shown}</small> : null}
    </span>
  )
}

/** A line: coloured marker + text, for listing success / failure / catastrophe consequences. */
export function Outcome(p: { tone: 'good' | 'warn' | 'bad'; title: string; pct?: string; children: ComponentChildren }) {
  return (
    <div class={`pr-outcome ${p.tone}`}>
      <span class="pr-out-head"><i aria-hidden="true" />{p.title}{p.pct ? <b>{p.pct}</b> : null}</span>
      <span class="pr-out-body">{p.children}</span>
    </div>
  )
}
