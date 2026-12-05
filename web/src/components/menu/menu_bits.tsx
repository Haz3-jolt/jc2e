// Small shared pieces of the menu screens: the engraved diamond marker, the family piece cameo, time and turn wording.
import type { ComponentChildren, JSX } from 'preact'
import { familyColor } from '../../lib/familyColors.js'
import { assetPath } from '../../lib/assets.js'
import type { SaveSlot } from '../../session.js'

/** The engraved brass diamond (menu marker, step separators). */
export function Diamond(p: { class?: string; style?: JSX.CSSProperties; solid?: boolean }) {
  return (
    <svg class={p.class} style={p.style} viewBox="0 0 16 16" aria-hidden="true">
      {p.solid ? <path d="M8 1 L15 8 L8 15 L1 8 Z" fill="currentColor" /> : <><path d="M8 1 L15 8 L8 15 L1 8 Z" fill="none" stroke="currentColor" stroke-width="1.4" /><path d="M8 4.5 L11.5 8 L8 11.5 L4.5 8 Z" fill="currentColor" /></>}
    </svg>
  )
}

/** A family's wooden piece: its colour with an engraved portrait in its ink colour (the printed piece faces). */
export function Cameo(p: { family: string; size: number; face?: number }) {
  const c = familyColor(p.family)
  const face = String(p.face ?? 0).padStart(2, '0')
  return (
    <span class="mn-cameo" role="img" aria-label={`${c.name} family piece`} style={{ width: `${p.size}px`, height: `${Math.round(p.size * 1.17)}px`, '--bg': c.bg, '--ink': c.ink, '--face': `url(${assetPath(`pieces/face_${face}.webp`)})` }}>
      <span />
    </span>
  )
}

export const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI']

const NUM = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten']
/** "two hours ago", "yesterday at 23:14", "3 December" */
export function ago(t: number, now = Date.now()): string {
  const m = Math.round((now - t) / 60000)
  if (m < 1) return 'just now'
  if (m < 60) return m === 1 ? 'a minute ago' : `${m <= 10 ? NUM[m] : m} minutes ago`
  const h = Math.round(m / 60)
  const d = new Date(t)
  const today = new Date(now)
  const sameDay = d.toDateString() === today.toDateString()
  if (sameDay) return h === 1 ? 'an hour ago' : `${h <= 10 ? NUM[h] : h} hours ago`
  const y = new Date(now - 86400000)
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  if (d.toDateString() === y.toDateString()) return `yesterday at ${hm}`
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', ...(d.getFullYear() !== today.getFullYear() ? { year: 'numeric' } : {}) })
}

const PHASE_NAME: Record<string, string> = {
  setup: 'setting up', family: 'Family phase', firms: 'Firms', hiring: 'Hiring', operation: 'Company Operation', london: 'London Season',
  parliament: 'Parliament', events: 'Events in India', revenue: 'Revenue', bonuses: 'Bonuses', upkeep: 'Upkeep', china: 'China', over: 'finished',
}
export function turnLine(s: Pick<SaveSlot, 'turn' | 'finalTurn' | 'phase' | 'over'>): string {
  if (s.over) return 'game over'
  return `turn ${s.turn} of ${s.finalTurn}`
}
export const phaseName = (p: string): string => { const n = PHASE_NAME[p] ?? p; return n.charAt(0).toUpperCase() + n.slice(1) }

/** Back and Next in the step footer (round 3, A): Caslon words with brass chevrons; Next underlined in Company red. */
export function NavWord(p: { dir: 'back' | 'next'; onClick: () => void; disabled?: boolean; children: ComponentChildren }) {
  const chev = <svg viewBox="0 0 12 12" aria-hidden="true"><path d={p.dir === 'back' ? 'M8 1.5 L3.5 6 L8 10.5' : 'M4 1.5 L8.5 6 L4 10.5'} fill="none" stroke="currentColor" stroke-width="1.6" /></svg>
  return (
    <button type="button" class={`mn-nb ${p.dir}`} disabled={p.disabled} onClick={p.onClick}>
      {p.dir === 'back' ? chev : null}<span>{p.children}</span>{p.dir === 'next' ? chev : null}
    </button>
  )
}

