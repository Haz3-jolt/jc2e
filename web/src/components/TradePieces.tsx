// The things on the negotiating table, drawn with the real art: card faces, face-down backs, coins, the printed Company-share icon.
// Every piece is a real <button> (click / Enter / Space moves it between the shelf and the offer table); mouse users can also drag it.
// A small magnifier opens the full-size viewer. Nothing here knows about the engine: callers pass what to draw and what a click does.
import type { ComponentChildren } from 'preact'
import { asset } from '../lib/assets.js'
import { coinsFor } from './ui.js'
import { Art, useManifestTick } from './Art.js'
import { ZoomGlyph, openZoom } from './ArtKit.js'

/** Card width (px) by orientation: portrait cards are narrower than the sideways-printed promise/shipyard/luxury/workshop cards. */
export function cardWidth(key: string, big = false): number {
  const a = asset(key)
  const land = !!a && a.w > a.h
  return Math.round((land ? 86 : 58) * (big ? 1.18 : 1))
}

/** One drag payload: which side it belongs to and what it is. */
export const dragData = (side: string, what: string): string => `jc-trade|${side}|${what}`
export function readDrag(e: DragEvent): { side: string; what: string } | null {
  const t = e.dataTransfer?.getData('text/plain') ?? ''
  const [tag, side, what] = t.split('|')
  return tag === 'jc-trade' && side && what ? { side, what } : null
}

export interface PieceProps {
  /** manifest key of the picture (card face, back, icon) */
  art: string
  alt: string
  caption: string
  /** longer text for the tooltip */
  tip?: string
  placed: boolean
  ok?: boolean
  /** why it cannot be moved (shown instead of the caption styling, and in the tooltip) */
  reason?: string
  onToggle: () => void
  side: string
  what: string
  /** zoom target (defaults to `art`) */
  zoom?: string
  big?: boolean
  /** replaces the picture when the manifest has none */
  fallback?: ComponentChildren
  /** a small stamp over the corner, e.g. "seen" */
  stamp?: string
  /** do not allow the click to move the piece (read-only displays) */
  readOnly?: boolean
}
export function Piece(p: PieceProps) {
  useManifestTick()
  const ok = p.ok !== false
  const w = cardWidth(p.art, p.big)
  const a = asset(p.art)
  const h = a ? Math.round((w * a.h) / a.w) : undefined
  return (
    <div class={`tp ${p.placed ? 'placed' : ''} ${ok ? '' : 'blocked'} ${p.readOnly ? 'ro' : ''}`} style={{ width: `${Math.max(w, 64)}px` }}>
      <div class="tp-art">
        {p.readOnly ? (
          <span class="tp-main" title={p.tip}>
            <Art k={p.art} alt={p.alt} width={w} height={h} fallback={p.fallback ?? <span class="tp-nofb" style={{ width: `${w}px` }}>{p.caption}</span>} />
          </span>
        ) : (
          <button
            type="button"
            class="tp-main"
            aria-pressed={p.placed}
            disabled={!ok}
            title={!ok ? p.reason : (p.tip ?? p.caption)}
            aria-label={`${p.caption}${ok ? (p.placed ? ': in the offer, press to take it back' : ': press to put it in the offer') : `: cannot be traded now. ${p.reason ?? ''}`}`}
            draggable={ok}
            onDragStart={(e) => {
              e.dataTransfer?.setData('text/plain', dragData(p.side, p.what))
              if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move'
            }}
            onClick={p.onToggle}
          >
            <Art k={p.art} alt={p.alt} width={w} height={h} fallback={p.fallback ?? <span class="tp-nofb" style={{ width: `${w}px` }}>{p.caption}</span>} />
          </button>
        )}
        {a ? (
          <button type="button" class="tp-zoom" aria-label={`View ${p.alt} full size`} title="Enlarge" onClick={() => openZoom({ k: p.zoom ?? p.art, caption: p.alt })}>
            <ZoomGlyph />
          </button>
        ) : null}
        {p.stamp ? <span class="tp-stamp">{p.stamp}</span> : null}
      </div>
      <span class="tp-cap">{p.caption}{!ok && p.reason ? <em class="tp-why">{p.reason}</em> : null}</span>
    </div>
  )
}

/** A set of coins as one button per denomination, stacked like the real treasury; `onPick(v)` is called with the denomination's value. */
export function CoinStacks(p: { amount: number; onPick?: (v: number) => void; size?: number; label: string; side: string; draggable?: boolean }) {
  const size = p.size ?? 36
  const step = Math.round(size / 6)
  const stacks = coinsFor(p.amount)
  return (
    <span class="tc-stacks" role="group" aria-label={p.label}>
      {stacks.map((st) => {
        const shown = Math.min(st.count, 5)
        return (
          <button
            key={st.v}
            type="button"
            class="tc-stack"
            style={{ width: `${size}px`, height: `${size + (shown - 1) * step}px` }}
            disabled={!p.onPick}
            draggable={!!p.onPick}
            onDragStart={(e) => {
              e.dataTransfer?.setData('text/plain', dragData(p.side, `coin:${st.v}`))
              if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move'
            }}
            title={`${st.count} x £${st.v}`}
            aria-label={`${st.count} coin${st.count > 1 ? 's' : ''} of £${st.v}${p.onPick ? ': press to move one' : ''}`}
            onClick={() => p.onPick?.(st.v)}
          >
            {Array.from({ length: shown }, (_, i) => (
              <span key={i} class="tc-coin" style={{ bottom: `${i * step}px` }}>
                <Art k={`coins/coin_${st.v}_back`} alt="" width={size} height={size} loading="lazy" fallback={<span class="tc-nofb" style={{ width: `${size}px`, height: `${size}px` }}>£{st.v}</span>} />
              </span>
            ))}
            {st.count > 1 ? <i class="tc-n">×{st.count}</i> : null}
          </button>
        )
      })}
    </span>
  )
}

/** The purse on the shelf: one real coin per denomination you could still add; pressing it adds that much. */
export function CoinPicker(p: { left: number; onAdd: (v: number) => void; side: string }) {
  const denoms = [1, 2, 5, 10].filter((d) => d <= p.left)
  if (!denoms.length) return null
  return (
    <span class="tc-purse" role="group" aria-label="Coins in the purse">
      {denoms.map((d) => (
        <button
          key={d}
          type="button"
          class="tc-pick"
          draggable
          onDragStart={(e) => {
            e.dataTransfer?.setData('text/plain', dragData(p.side, `coin:${d}`))
            if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move'
          }}
          title={`Add £${d}`}
          aria-label={`Add £${d} to the offer`}
          onClick={() => p.onAdd(d)}
        >
          <Art k={`coins/coin_${d}_back`} alt="" width={36} height={36} loading="lazy" fallback={<span class="tc-nofb" style={{ width: '36px', height: '36px' }}>£{d}</span>} />
        </button>
      ))}
    </span>
  )
}

/** The Company-share icon with a count; pressing it moves one share. */
export function ShareStack(p: { n: number; onPick?: () => void; label: string; side: string; blocked?: string; draggable?: boolean }) {
  if (p.n <= 0) return null
  const shown = Math.min(p.n, 3)
  return (
    <button
      type="button"
      class={`ts-stack ${p.blocked ? 'blocked' : ''}`}
      disabled={!p.onPick || !!p.blocked}
      draggable={!!p.onPick && !p.blocked}
      onDragStart={(e) => {
        e.dataTransfer?.setData('text/plain', dragData(p.side, 'share'))
        if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move'
      }}
      title={p.blocked ?? p.label}
      aria-label={`${p.n} Company share${p.n > 1 ? 's' : ''}${p.blocked ? `: cannot be traded now. ${p.blocked}` : p.onPick ? ': press to move one' : ''}`}
      onClick={() => p.onPick?.()}
    >
      <span class="ts-icons" aria-hidden="true">
        {Array.from({ length: shown }, (_, i) => (
          <span key={i} class="ts-icon" style={{ left: `${i * 9}px` }}><Art k="icons/icon_company_share" alt="" width={30} height={47} loading="lazy" fallback={<span class="tc-nofb" style={{ width: '30px', height: '40px' }}>S</span>} /></span>
        ))}
      </span>
      <span class="ts-n">×{p.n}</span>
      <span class="tp-cap">Company share{p.n > 1 ? 's' : ''}{p.blocked ? <em class="tp-why">{p.blocked}</em> : null}</span>
    </button>
  )
}
