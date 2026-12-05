// Shared bits for the Company Operation views (views/ops_*.tsx): player tags, zone/army names, spend picker, a transfer picker.
import type { ComponentChildren } from 'preact'
import { useState } from 'preact/hooks'
import { PRESIDENCY_ZONE, ZONE_PRESIDENCY } from '../../../engine/src/data/index.js'
import type { GameState, PlayerId, Presidency } from '../../../engine/src/types.js'
import { checkOdds, pct } from '../lib/odds.js'
import { cap, playerColor, playerName } from '../lib/format.js'
import { Art } from '../components/Art.js'
import { Coins, PieceDisc } from '../components/ArtKit.js'
import { OddsBar } from '../components/ui.js'
import '../styles/views_ops.css'

/** A player's name with their colour dot. */
export const Who = (p: { s: GameState; id: PlayerId | null | undefined; n?: number; you?: boolean; poss?: boolean }) =>
  p.id === null || p.id === undefined ? (
    <span class="who muted">nobody</span>
  ) : (
    <span class="who" style={{ '--pc': playerColor(p.s, p.id) }}>
      <i class="dot" />
      {playerName(p.s, p.id)}{p.poss ? "'s" : ''}
      {p.n && p.n > 1 ? <b class="who-n"> ×{p.n}</b> : null}
    </span>
  )

export const presName = (p: string): string => cap(p)
export const ZONE_LABEL: Record<string, string> = { W: 'West Indian', S: 'South Indian', E: 'East Indian', china: 'China' }
export const zoneName = (z: string): string => ZONE_LABEL[z] ?? z
/** "West Indian (Bombay)" */
export const zoneWithPres = (z: string): string => (z === 'china' ? 'China' : `${zoneName(z)}, ${presName(ZONE_PRESIDENCY[z as 'W' | 'S' | 'E'])}`)
export const presZone = (p: Presidency): string => PRESIDENCY_ZONE[p]

/** Label/value tile. */
export const Stat = (p: { label: string; children: ComponentChildren; tone?: 'ok' | 'bad' | 'warn'; sub?: ComponentChildren }) => (
  <div class={`ops-stat ${p.tone ?? ''}`}>
    <span class="ops-stat-l">{p.label}</span>
    <b class="ops-stat-v">{p.children}</b>
    {p.sub ? <span class="ops-stat-s">{p.sub}</span> : null}
  </div>
)

/** Spend picker over the amounts the engine offers: quick chips (each showing its success chance) + a slider when there are many. */
export function SpendPicker(p: { amounts: number[]; value: number; onChange: (v: number) => void; unit?: string; noun?: string }) {
  const { amounts, value } = p
  const many = amounts.length > 8
  const i = Math.max(0, amounts.indexOf(value))
  return (
    <div class="spend">
      <div class="spend-now"><Coins n={value} size={24} /> <span class="small muted">{value} {value === 1 ? 'die' : 'dice'}</span></div>
      <div class="spend-chips" role="radiogroup" aria-label="Amount to spend">
        {(many ? amounts.filter((a, k) => k === 0 || k === amounts.length - 1 || a === value || amounts.length < 14) : amounts).map((a) => (
          <button type="button" role="radio" aria-checked={a === value} aria-label={`£${a}: ${pct(checkOdds(a).success)} chance of success`} key={a} class={`spend-chip ${a === value ? 'on' : ''}`} onClick={() => p.onChange(a)}>
            <b>£{a}</b>
            <span>{pct(checkOdds(a).success)}</span>
          </button>
        ))}
      </div>
      {many || amounts.length > 4 ? (
        <input class="spend-range" type="range" min={0} max={amounts.length - 1} step={1} value={i} aria-label="Amount to spend" aria-valuetext={`£${value}`} onInput={(e) => p.onChange(amounts[Number((e.currentTarget as HTMLInputElement).value)]!)} />
      ) : null}
      <OddsBar dice={value} label={`${value} ${value === 1 ? 'die' : 'dice'} for £${value}`} />
    </div>
  )
}

// ───────────────────────── transfer picker ─────────────────────────
export interface MovePiece {
  key: string
  label: ComponentChildren
  /** destination column id → option index */
  moves: { dest: string; idx: number }[]
}
export interface MoveCol {
  id: string
  title: string
  sub?: ComponentChildren
  pieces: MovePiece[]
  extra?: ComponentChildren
}
export interface MoveGroup {
  title: string
  cols: MoveCol[]
}
/**
 * Pick a piece in one column, then pick the column to move it to. Purely a presentation of the engine's transfer options:
 * a piece with no moves is shown but not selectable.
 */
export function TransferPicker(p: { groups: MoveGroup[]; destName: (id: string) => string; onMove: (idx: number) => void; noun: string }) {
  const [sel, setSel] = useState<string | null>(null)
  let selected: { col: MoveCol; piece: MovePiece } | null = null
  for (const g of p.groups) for (const c of g.cols) for (const pc of c.pieces) if (`${c.id}|${pc.key}` === sel) selected = { col: c, piece: pc }
  return (
    <div class="mv">
      {p.groups.map((g) => (
        <div class="mv-group" key={g.title}>
          <div class="ops-h">{g.title}</div>
          <div class="mv-cols" style={{ '--n': g.cols.length }}>
            {g.cols.map((c) => (
              <div class="mv-col" key={c.id} role="group" aria-label={c.title}>
                <div class="mv-col-h">{c.title}</div>
                {c.sub ? <div class="mv-col-s small muted">{c.sub}</div> : null}
                {c.extra}
                <div class="mv-pieces">
                  {c.pieces.length === 0 ? <span class="small muted">empty</span> : null}
                  {c.pieces.map((pc) => {
                    const k = `${c.id}|${pc.key}`
                    return (
                      <button type="button" key={k} class={`mv-piece ${sel === k ? 'on' : ''}`} disabled={pc.moves.length === 0} aria-pressed={sel === k} onClick={() => setSel(sel === k ? null : k)}>
                        {pc.label}
                      </button>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
      <div class="mv-dest" aria-live="polite">
        {selected ? (
          <>
            <span class="small">Move {selected.piece.label} from <b>{selected.col.title}</b> to:</span>
            <div class="mv-dest-btns">
              {selected.piece.moves.map((m) => (
                <button type="button" key={m.dest} class="btn primary" onClick={() => { setSel(null); p.onMove(m.idx) }}>
                  → {p.destName(m.dest)}
                </button>
              ))}
              <button type="button" class="btn ghost" onClick={() => setSel(null)}>Cancel</button>
            </div>
          </>
        ) : (
          <span class="small muted">Pick a {p.noun} to move, or stop.</span>
        )}
      </div>
    </div>
  )
}


/** A cropped strip of the real Army box (engraving + name banner). */
export function ArmyBanner(p: { army: Presidency; class?: string }) {
  return (
    <div class={`mil-banner ${p.class ?? ''}`}>
      <Art k={`board/army_${p.army}`} width="100%" alt={`Army of ${presName(p.army)}`} class="mil-banner-img" fallback={<b>Army of {presName(p.army)}</b>} />
    </div>
  )
}

/** A row of real regiment tokens (capped), with the count. */
export function Regiments(p: { n: number; size?: number }) {
  const size = p.size ?? 28
  return (
    <span class="tok-row" role="img" aria-label={`${p.n} regiment${p.n === 1 ? '' : 's'}`}>
      {Array.from({ length: Math.min(p.n, 8) }, (_, i) => <Art key={i} k="tokens/regiment" width={size} alt="" loading="eager" fallback={<span class="small">Reg.</span>} />)}
      {p.n > 8 ? <b class="small">+{p.n - 8}</b> : null}
      {p.n === 0 ? <span class="small muted">none</span> : null}
    </span>
  )
}

/** Officers of one family as printed officer discs (one per officer, capped), coloured by the owner. */
export function Officers(p: { s: GameState; owner: PlayerId; n: number; size?: number; icon?: string }) {
  const size = p.size ?? 26
  return (
    <span class="tok-row">
      {Array.from({ length: Math.min(p.n, 6) }, (_, i) => <PieceDisc key={i} state={p.s} owner={p.owner} icon={p.icon ?? 'officer'} size={size} title={`${playerName(p.s, p.owner)}’s officer`} />)}
    </span>
  )
}
