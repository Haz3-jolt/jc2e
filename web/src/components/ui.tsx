// Shared presentational primitives. Append new primitives; do not change existing signatures.
import type { ComponentChildren } from 'preact'
import { checkOdds, pct } from '../lib/odds.js'
import '../styles/ui.css'
import { Art, Icon } from './Art.js'

/** Coin denomination that best stands for an amount (copper £1, silver £2, gold £5, gold £10). */
export const coinFor = (n: number): 1 | 2 | 5 | 10 => (n >= 10 ? 10 : n >= 5 ? 5 : n >= 2 ? 2 : 1)

/** "£7" with a small real coin before it (plain "£7" when the art is not loaded). `bare` hides the coin. */
export const Money = (p: { n: number; class?: string; bare?: boolean }) => (
  <span class={`money ${p.class ?? ''}`}>
    {p.bare || p.n <= 0 ? null : <Art k={`coins/coin_${coinFor(p.n)}_back`} alt="" class="coin-inline" width="1.12em" height="1.12em" loading="lazy" />}
    £{p.n}
  </span>
)

/** Greedy split of an amount into the real denominations, largest first: 17 -> [10, 5, 2]. */
export function coinsFor(n: number): { v: 10 | 5 | 2 | 1; count: number }[] {
  const out: { v: 10 | 5 | 2 | 1; count: number }[] = []
  let left = Math.max(0, Math.floor(n))
  for (const v of [10, 5, 2, 1] as const) {
    const c = Math.floor(left / v)
    if (c > 0) out.push({ v, count: c })
    left -= c * v
  }
  return out
}

/** A treasury as stacks of real coins (one stack per denomination, at most `maxPerStack` shown) with the total printed beside it. */
export function MoneyStack(p: { n: number; size?: number; maxPerStack?: number; class?: string; label?: boolean }) {
  const size = p.size ?? 26
  const max = p.maxPerStack ?? 6
  const stacks = coinsFor(p.n)
  return (
    <span class={`moneystack ${p.class ?? ''}`} role="img" aria-label={`£${p.n}`}>
      <span class="ms-coins" aria-hidden="true">
        {stacks.map((st) => {
          const shown = Math.min(st.count, max)
          return (
            <span key={st.v} class="ms-stack" style={{ width: `${size}px`, height: `${size + (shown - 1) * Math.round(size / 6)}px` }} title={`${st.count} x £${st.v}`}>
              {Array.from({ length: shown }, (_, i) => (
                <span key={i} class="ms-coin" style={{ bottom: `${i * Math.round(size / 6)}px` }}><Art k={`coins/coin_${st.v}_back`} alt="" width={size} height={size} loading="lazy" /></span>
              ))}
              {st.count > shown ? <i class="ms-more">×{st.count}</i> : null}
            </span>
          )
        })}
      </span>
      {p.label === false ? null : <b class="ms-total money">£{p.n}</b>}
    </span>
  )
}

/** Pip positions on a 3x3 grid for each die face. */
const PIPS: Record<number, [number, number][]> = {
  1: [[1, 1]], 2: [[0, 0], [2, 2]], 3: [[0, 0], [1, 1], [2, 2]], 4: [[0, 0], [2, 0], [0, 2], [2, 2]],
  5: [[0, 0], [2, 0], [1, 1], [0, 2], [2, 2]], 6: [[0, 0], [2, 0], [0, 1], [2, 1], [0, 2], [2, 2]],
}
/** One printed die: bone-coloured face, ink pips (oxblood for a 1, the Company's lucky roll is low). */
export function DieFace(p: { n: number; class?: string }) {
  const pips = PIPS[p.n]
  return (
    <svg class={`die ${p.class ?? ''}`} viewBox="0 0 24 24" width="1em" height="1em" aria-hidden="true">
      <rect x="1.5" y="1.5" width="21" height="21" rx="3.5" class="die-face" />
      {pips ? pips.map(([x, y], i) => <circle key={i} cx={6.5 + x * 5.5} cy={6.5 + y * 5.5} r="2" class="die-pip" />) : <text x="12" y="16.5" text-anchor="middle" font-size="12" class="die-num">{p.n}</text>}
    </svg>
  )
}
/** Dice faces; with outcome colouring (1-2 good, 3-4 neutral, 5-6 bad). */
export function DiceRow(p: { rolls: number[]; small?: boolean }) {
  return (
    <span class={`dice ${p.small ? 'small' : ''}`} role="img" aria-label={`dice: ${p.rolls.join(', ')}`}>
      {p.rolls.map((r, i) => <DieFace key={i} n={r} class={r <= 2 ? 'good' : r >= 5 ? 'bad' : ''} />)}
    </span>
  )
}

/** "n dice: 70% success, 26% fail, 4% catastrophe" with a stacked bar. */
export function OddsBar(p: { dice: number; label?: string }) {
  const o = checkOdds(p.dice)
  return (
    <div class="odds" title={`${p.dice} ${p.dice === 1 ? 'die' : 'dice'}`}>
      <div class="odds-bar" role="img" aria-label={`${pct(o.success)} success, ${pct(o.failure)} failure, ${pct(o.catastrophe)} catastrophic`}>
        <i class="s" style={{ width: `${o.success * 100}%` }} /><i class="f" style={{ width: `${o.failure * 100}%` }} /><i class="c" style={{ width: `${o.catastrophe * 100}%` }} />
      </div>
      <div class="odds-txt small">{p.label ?? `${p.dice} ${p.dice === 1 ? 'die' : 'dice'}`}{': '}<b class="good">{pct(o.success)}</b> success, {pct(o.failure)} fail, <span class="bad">{pct(o.catastrophe)}</span> catastrophe</div>
    </div>
  )
}

export function Meter(p: { value: number; max: number; label?: string; tone?: 'brass' | 'ok' | 'bad' }) {
  return (
    <div class={`meter ${p.tone ?? 'brass'}`} role="meter" aria-valuemin={0} aria-valuemax={p.max} aria-valuenow={p.value} aria-label={p.label}>
      <i style={{ width: `${Math.max(0, Math.min(1, p.value / Math.max(1, p.max))) * 100}%` }} />
    </div>
  )
}

/** A selectable card-like button (title, optional subtitle/cost/body). */
export function ChoiceCard(p: { title: ComponentChildren; sub?: ComponentChildren; cost?: ComponentChildren; selected?: boolean; disabled?: boolean; reason?: string; onClick?: () => void; children?: ComponentChildren; tone?: 'danger' | 'primary' }) {
  return (
    <button type="button" class={`choicecard ${p.selected ? 'on' : ''} ${p.tone ?? ''}`} disabled={p.disabled} onClick={p.onClick} title={p.disabled ? p.reason : undefined}>
      <span class="cc-title">{p.title}</span>
      {p.cost !== undefined ? <span class="cc-cost">{p.cost}</span> : null}
      {p.sub ? <span class="cc-sub">{p.sub}</span> : null}
      {p.children}
      {p.disabled && p.reason ? <span class="cc-reason">{p.reason}</span> : null}
    </button>
  )
}

/** Labelled range slider over a discrete list of values (e.g. the amounts the engine offers). */
export function ValueSlider(p: { values: number[]; value: number; onChange: (v: number) => void; format?: (v: number) => string; label?: string }) {
  const i = Math.max(0, p.values.indexOf(p.value))
  const fmt = p.format ?? ((v: number) => String(v))
  return (
    <label class="vslider">
      {p.label ? <span class="small muted">{p.label}</span> : null}
      <input type="range" min={0} max={Math.max(0, p.values.length - 1)} step={1} value={i} aria-valuetext={fmt(p.value)} aria-label={p.label} onInput={(e) => p.onChange(p.values[Number((e.currentTarget as HTMLInputElement).value)]!)} />
      <output>{fmt(p.value)}</output>
    </label>
  )
}

export function Segmented<T extends string | number>(p: { options: { value: T; label: ComponentChildren; disabled?: boolean }[]; value: T; onChange: (v: T) => void; label?: string }) {
  return (
    <div class="seg" role="radiogroup" aria-label={p.label}>
      {p.options.map((o) => <button key={String(o.value)} type="button" role="radio" aria-checked={o.value === p.value} class={o.value === p.value ? 'on' : ''} disabled={o.disabled} onClick={() => p.onChange(o.value)}>{o.label}</button>)}
    </div>
  )
}

/** Printed-icon names that stand in for the emoji views used to pass as a Callout `icon` (anything else is simply not shown: the tone rule says enough). */
const CALLOUT_ICONS: Record<string, string> = { '⚓': 'shipping', '⛵': 'manager_of_shipping', '🎖': 'commander', '🪖': 'officer', '🏛': 'chairman', '✉': 'export', '🎩': 'social', '🏭': 'manufacturing', '🗳': 'vote', '⚔': 'military_affairs', '💰': 'company_share', '👑': 'crown' }
function calloutIcon(icon?: string): string | null {
  if (!icon) return null
  if (/^[a-z_0-9]+$/.test(icon)) return icon
  const k = Array.from(icon)[0]!.replace(/[\uFE0E\uFE0F]/g, '')
  return CALLOUT_ICONS[k] ?? null
}
export const Callout = (p: { tone?: 'info' | 'warn' | 'good' | 'bad'; children: ComponentChildren; icon?: string }) => {
  const ic = calloutIcon(p.icon)
  return <div class={`callout ${p.tone ?? 'info'}`}>{ic ? <Icon name={ic} size={18} class="callout-icon" /> : null}<div>{p.children}</div></div>
}
export const Section = (p: { title?: ComponentChildren; children: ComponentChildren; class?: string }) => (
  <div class={`vsection ${p.class ?? ''}`}>{p.title ? <div class="vsection-title">{p.title}</div> : null}{p.children}</div>
)
