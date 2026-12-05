// Shared bits for the early-phase decision views (London Season, Family, Hiring, Setup).
import type { ComponentChildren } from 'preact'
import type { GameState, PlayerId } from '../../../engine/src/types.js'
import { playerColor, playerName } from '../lib/format.js'
import '../styles/views_early.css'

/** Coloured player label; `you` adds a "you" marker when it is the deciding player. */
export function Who(p: { state: GameState; id: PlayerId | null; you?: PlayerId | null; strong?: boolean }) {
  if (p.id === null) return <span class="ev-who">–</span>
  const me = p.you !== undefined && p.you === p.id
  return (
    <span class={`ev-who ${p.strong ? 'strong' : ''}`} style={{ '--pc': playerColor(p.state, p.id) }}>
      <i class="dot" />
      {playerName(p.state, p.id)}
      {me ? <em class="ev-you">you</em> : null}
    </span>
  )
}

/** A row of little coloured family pieces (one per owner entry). */
export function Pieces(p: { state: GameState; owners: PlayerId[]; empty?: string }) {
  if (p.owners.length === 0) return <span class="muted small">{p.empty ?? 'none'}</span>
  return (
    <span class="ev-pieces">
      {p.owners.map((o, i) => (
        <i key={i} class="ev-piece" style={{ '--pc': playerColor(p.state, o) }} title={playerName(p.state, o)} />
      ))}
    </span>
  )
}

/** Small labelled fact: <Fact label="Upkeep">£2/turn</Fact>. */
export const Fact = (p: { label: string; children: ComponentChildren; tone?: 'good' | 'bad' | 'warn' }) => (
  <span class={`ev-fact ${p.tone ?? ''}`}>
    <span class="ev-fact-l">{p.label}</span>
    <b>{p.children}</b>
  </span>
)

/** Window-tax icons: one little window per tax icon. */
export const Windows = (p: { n: number }) => (
  <span class="ev-win" role="img" aria-label={`${p.n} window tax icon${p.n === 1 ? '' : 's'}`}>
    {p.n === 0 ? '–' : Array.from({ length: p.n }, (_, i) => (
      <svg key={i} width="11" height="13" viewBox="0 0 11 13" aria-hidden="true"><rect x="0.75" y="0.75" width="9.5" height="11.5" rx="1" fill="none" stroke="currentColor" stroke-width="1.5" /><path d="M5.5 1v11M1 6.5h9" stroke="currentColor" stroke-width="1.2" /></svg>
    ))}
  </span>
)

export const plural = (n: number, one: string, many = one + 's'): string => `${n} ${n === 1 ? one : many}`

/** Index list [0..n) – used to mark every option as handled when a view exposes all of them. */
export const allIdx = (n: number): number[] => Array.from({ length: n }, (_, i) => i)
