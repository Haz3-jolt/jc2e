// Printed marks for the chronicle, notices and help: the real red dice (icons 1, 3, 5 are printed art; 2, 4, 6 are drawn to match),
// category medallions built from the real icons, and money with a tiny real coin. Everything falls back to a plain glyph/text.
import type { LogKind } from '../lib/logfmt.js'
import { hasAsset } from '../lib/assets.js'
import { Art, Icon } from './Art.js'
import '../styles/marks.css'

const PIPS: Record<number, [number, number][]> = {
  1: [[1, 1]], 2: [[0, 0], [2, 2]], 3: [[0, 0], [1, 1], [2, 2]], 4: [[0, 0], [2, 0], [0, 2], [2, 2]],
  5: [[0, 0], [2, 0], [1, 1], [0, 2], [2, 2]], 6: [[0, 0], [2, 0], [0, 1], [2, 1], [0, 2], [2, 2]],
}
const TILT: Record<number, number> = { 2: -9, 4: 11, 6: -6 }

/** One red die: the printed die icon where the print has that face, otherwise a drawn die in the same red with ivory pips. */
export function Die(p: { n: number; size?: number; class?: string }) {
  const size = p.size ?? 22
  const key = `icons/icon_die_${p.n}`
  const pips = PIPS[p.n]
  const drawn = (
    <svg class={`die-drawn ${p.class ?? ''}`} width={size} height={size} viewBox="0 0 24 24" role="img" aria-label={`die showing ${p.n}`}>
      <g transform={`rotate(${TILT[p.n] ?? 0} 12 12)`}>
        <rect x="2.2" y="2.2" width="19.6" height="19.6" rx="4.2" fill="#bc1f2d" stroke="#8d1520" stroke-width=".7" />
        {pips ? pips.map(([x, y], i) => <circle key={i} cx={7 + x * 5} cy={7 + y * 5} r="1.9" fill="#f7f7f7" />) : <text x="12" y="16" text-anchor="middle" font-size="11" fill="#f7f7f7">{p.n}</text>}
      </g>
    </svg>
  )
  return hasAsset(key) ? <Icon name={`die_${p.n}`} size={size} title={`die showing ${p.n}`} class={`die-real ${p.class ?? ''}`} fallback={drawn} /> : drawn
}

/** A row of dice. The lowest die decides a check, so it gets a thin ink ring. */
export function Dice(p: { rolls: number[]; size?: number; lowest?: boolean }) {
  const low = p.lowest === false || !p.rolls.length ? -1 : p.rolls.indexOf(Math.min(...p.rolls))
  return (
    <span class="dice-row" role="img" aria-label={`dice: ${p.rolls.join(', ')}`}>
      {p.rolls.map((r, i) => <span key={i} class={`dice-cell ${i === low ? 'lowest' : ''}`}><Die n={r} size={p.size ?? 22} /></span>)}
    </span>
  )
}

interface MarkDef { icon?: string; coin?: boolean; glyph: string }
/** Log category -> printed icon (coin, dice, trophy, ship, quill, crown, ...). */
export const MARK: Record<LogKind, MarkDef> = {
  dice: { icon: 'icons/icon_die_3', glyph: '•' },
  money: { coin: true, glyph: '£' },
  trade: { icon: 'icons/icon_shipping', glyph: '•' },
  event: { icon: 'icons/storm_e', glyph: '•' },
  war: { icon: 'icons/icon_officer', glyph: '•' },
  law: { icon: 'icons/icon_crown', glyph: '•' },
  retire: { icon: 'icons/icon_trophy', glyph: '•' },
  hiring: { icon: 'icons/icon_writer', glyph: '•' },
  standing: { icon: 'icons/icon_company_share', glyph: '•' },
  turn: { icon: 'icons/icon_eic_seal', glyph: '•' },
  other: { glyph: '•' },
}
const COLOURED = new Set(['icons/icon_die_3', 'icons/icon_trophy', 'icons/storm_e', 'icons/icon_eic_seal'])

/** The small round mark in front of a log line or notice. */
export function LogMark(p: { kind: LogKind; size?: number; label?: string }) {
  const m = MARK[p.kind]
  const size = p.size ?? 14
  return (
    <span class={`logmark km-${p.kind} ${m.icon && COLOURED.has(m.icon) ? 'colour' : ''}`} style={{ '--mk': `${size + 8}px` }} aria-hidden="true" title={p.label}>
      {m.coin ? <Art k="coins/coin_1_front" width={size + 4} height={size + 4} alt="" loading="eager" fallback={<span>{m.glyph}</span>} />
        : m.icon ? <Art k={m.icon} width={size} alt="" loading="eager" fallback={<span>{m.glyph}</span>} />
        : <span>{m.glyph}</span>}
    </span>
  )
}
