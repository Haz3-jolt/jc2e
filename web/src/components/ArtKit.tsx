// Shared building blocks for the decision views that show real game art: a lightbox ("click a card to read it"), card faces,
// coin stacks for money, medallions (printed icon on a ring) and piece discs (family-coloured ring + printed icon).
// Everything degrades to the plain-text `fallback` when an asset is missing. (Owner: views_art.)
import type { ComponentChildren } from 'preact'
import { render } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import type { GameState, PlayerId } from '../../../engine/src/types.js'
import { asset } from '../lib/assets.js'
import { playerColor } from '../lib/format.js'
import { cardTitle, faceKey, isLandscape } from '../lib/cardfaces.js'
import { Art, Coin, Icon, useManifestTick, type ArtProps } from './Art.js'
import { openCardViewer, type ViewerCard } from './CardViewer.js'
import { CardThumb, LANDSCAPE_K } from './CardParts.js'
import '../styles/artkit.css'
import '../styles/views_art.css'

// ───────────────────────────── lightbox ─────────────────────────────
export interface ZoomItem {
  /** manifest key ('cards/law_x', 'tokens/…', …) */
  k: string
  caption?: ComponentChildren
}
let lbHost: HTMLDivElement | null = null
let lbReturn: HTMLElement | null = null

export function closeZoom(): void {
  if (!lbHost) return
  render(null, lbHost)
  lbHost.remove()
  lbHost = null
  lbReturn?.focus?.()
  lbReturn = null
}

function Lightbox(p: { items: ZoomItem[]; start: number }) {
  const [i, setI] = useIndex(p.start, p.items.length)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    box.current?.querySelector<HTMLElement>('button.ak-lb-x')?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); closeZoom() }
      else if (e.key === 'ArrowRight') setI(1)
      else if (e.key === 'ArrowLeft') setI(-1)
      else if (e.key === 'Tab') { e.preventDefault(); box.current?.querySelector<HTMLElement>('button.ak-lb-x')?.focus() }
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [])
  const it = p.items[i]!
  const a = asset(it.k)
  return (
    <div class="ak-lb" role="dialog" aria-modal="true" aria-label={typeof a?.alt === 'string' ? a.alt : 'Enlarged art'} onClick={(e) => { if (e.target === e.currentTarget) closeZoom() }}>
      <div class="ak-lb-box" ref={box}>
        <button type="button" class="ak-lb-x" aria-label="Close" onClick={closeZoom}>×</button>
        <Art k={it.k} class="ak-lb-img" loading="eager" onClick={closeZoom} />
        {it.caption ? <div class="ak-lb-cap">{it.caption}</div> : null}
        {p.items.length > 1 ? (
          <div class="ak-lb-nav">
            <button type="button" aria-label="Previous" onClick={() => setI(-1)}>‹</button>
            <span>{i + 1} / {p.items.length}</span>
            <button type="button" aria-label="Next" onClick={() => setI(1)}>›</button>
          </div>
        ) : null}
      </div>
    </div>
  )
}
function useIndex(start: number, n: number): [number, (d: number) => void] {
  const [i, set] = useState(start)
  return [i, (d: number) => set((x) => (x + d + n) % n)]
}

/** Open the lightbox on one or several images (arrow keys / buttons page through the list). */
export function openZoom(items: ZoomItem | ZoomItem[] | string, start = 0): void {
  const list = typeof items === 'string' ? [{ k: items }] : Array.isArray(items) ? items : [items]
  if (!list.length || typeof document === 'undefined') return
  closeZoom()
  lbReturn = document.activeElement as HTMLElement | null
  lbHost = document.createElement('div')
  document.body.appendChild(lbHost)
  render(<Lightbox items={list} start={start} />, lbHost)
}

/** The magnifier glyph used on zoom buttons (a drawn mark, not an emoji). */
export const ZoomGlyph = () => (
  <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><circle cx="5.8" cy="5.8" r="4.2" fill="none" stroke="currentColor" stroke-width="1.5" /><path d="M9 9l4 4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" /></svg>
)

// ───────────────────────────── plates ─────────────────────────────
/** A parchment surface that keeps its light colour in dark mode (real art is light; it must sit on paper, not on felt). */
export const Plate = (p: { children?: ComponentChildren; class?: string; title?: string }) => (
  <div class={`ak-plate ${p.class ?? ''}`} title={p.title}>{p.children}</div>
)

/** Small-caps printed heading with a hairline rule. */
export const Rule = (p: { children: ComponentChildren; right?: ComponentChildren; class?: string }) => (
  <div class={`ak-rule ${p.class ?? ''}`}><span>{p.children}</span>{p.right ? <span class="ak-rule-r">{p.right}</span> : null}</div>
)

// ───────────────────────────── cards ─────────────────────────────
export interface CardFaceProps {
  /** engine card id (law_*, spouse_*, bm_*, office ids, ship:Name, setup card ids, ai_NN, firm_<family>_<zone>) or a back key ('cards/back_blackmail') */
  id: string
  /** width in px of a PORTRAIT card (landscape cards are scaled to the same long edge); default 118 */
  width?: number
  /** make the face a selectable button (a small "View" link opens the card viewer instead) */
  onSelect?: () => void
  selected?: boolean
  disabled?: boolean
  dim?: boolean
  /** short printed-style caption under the face */
  caption?: ComponentChildren
  /** cards the viewer pages through (default: just this one) and this card's index */
  set?: ViewerCard[]
  index?: number
  note?: string
  stamp?: string
  /** show the small "View card" link under a selectable face (default true) */
  viewLink?: boolean
  /** accessible name */
  label?: string
  class?: string
  loading?: 'lazy' | 'eager'
  /** rendered instead of the card when its art is missing (otherwise CardThumb's printed-paper placeholder shows the title) */
  fallback?: ComponentChildren
}
const BACKS: Record<string, 'blackmail' | 'prestige' | 'law'> = { 'cards/back_blackmail': 'blackmail', 'cards/back_prestige': 'prestige', 'cards/back_law': 'law' }
export function CardFace(p: CardFaceProps) {
  useManifestTick()
  const w = p.width ?? 118
  const back = BACKS[p.id]
  const other = p.id.includes('/') && !back
  const view = () => openCardViewer(p.set ?? [{ id: p.id, note: p.note }], p.index ?? 0)
  if (p.fallback !== undefined && !back && !other && !asset(faceKey(p.id))) return <>{p.fallback}</>
  const face = other ? (
    <Art k={p.id} width={w} alt={p.label} class="ak-face-img" loading={p.loading} onClick={() => openZoom({ k: p.id, caption: p.caption })} />
  ) : (
    <CardThumb id={p.id} size={w} faceDown={!!back} backKind={back} selected={p.selected} dim={p.dim || p.disabled} stamp={p.stamp} note={p.note} set={p.set} index={p.index} title={p.label}
      onClick={p.onSelect && !p.disabled ? () => p.onSelect!() : undefined} loading={p.loading} />
  )
  return (
    <figure class={`ak-face ${p.class ?? ''}`} style={{ width: `${Math.max(w, (isLandscape(p.id) && !back ? w * LANDSCAPE_K : w))}px` }}>
      {face}
      {p.onSelect && !back && !other && p.viewLink !== false ? <button type="button" class="ak-view" onClick={view} aria-label={`View card: ${back ? 'face-down card' : cardTitle(p.id)}`}>View card</button> : null}
      {p.caption ? <figcaption class="ak-face-cap">{p.caption}</figcaption> : null}
    </figure>
  )
}

/** A token/board image that opens enlarged when clicked. */
export function ZoomArt(p: { k: string; width?: number | string; alt?: string; caption?: ComponentChildren; class?: string; fallback?: ComponentChildren }) {
  useManifestTick()
  if (!asset(p.k)) return <>{p.fallback ?? null}</>
  return (
    <button type="button" class={`ak-zoomart ${p.class ?? ''}`} style={{ width: typeof p.width === 'number' ? `${p.width}px` : p.width }} onClick={() => openZoom({ k: p.k, caption: p.caption })} aria-label={`Enlarge ${p.alt ?? 'picture'}`}>
      <Art k={p.k} width="100%" alt={p.alt} />
    </button>
  )
}

// ───────────────────────────── money ─────────────────────────────
/** Greedy coin breakdown of an amount into the printed denominations (largest first), at most `max` coins. */
export function coinsFor(n: number, max = 6): number[] {
  const out: number[] = []
  let r = Math.max(0, Math.floor(n))
  for (const d of [10, 5, 2, 1]) while (r >= d && out.length < max) { out.push(d); r -= d }
  return out
}

/** Real coins for an amount, overlapping like a little pile, with the number beside it. */
export function Coins(p: { n: number; size?: number; max?: number; label?: boolean; class?: string }) {
  const s = p.size ?? 22
  const list = coinsFor(p.n, p.max ?? 5)
  return (
    <span class={`ak-coins ${p.class ?? ''}`} role="img" aria-label={`£${p.n}`}>
      {list.length ? (
        <span class="ak-coinrow" style={{ '--cs': `${s}px` }}>
          {list.map((d, i) => <Coin key={i} value={d} size={s} front={i % 2 === 1 && d !== 1} />)}
        </span>
      ) : null}
      {p.label === false ? null : <b class="ak-coin-n">£{p.n}</b>}
    </span>
  )
}

/** A price tag: coins plus figure, or "Free". */
export const Price = (p: { n: number; size?: number; free?: string }) => (p.n <= 0 ? <b class="ak-free">{p.free ?? 'Free'}</b> : <Coins n={p.n} size={p.size ?? 20} />)

// ───────────────────────────── medallions & pieces ─────────────────────────────
/** A printed icon inside a thin double ring, like a printed roundel: the icons are black engravings so they sit on the parchment plate. */
export function Medal(p: { icon: string; size?: number; title?: string; class?: string; tone?: 'ink' | 'red' | 'brass' }) {
  const s = p.size ?? 40
  return (
    <span class={`ak-medal ${p.tone ?? 'ink'} ${p.class ?? ''}`} style={{ width: `${s}px`, height: `${s}px` }} title={p.title} role={p.title ? 'img' : undefined} aria-label={p.title}>
      {p.icon.startsWith('storm_') ? <Art k={`icons/${p.icon}`} width={Math.round(s * 0.74)} height={Math.round(s * 0.74)} alt={p.title ?? ''} class="icon" loading="eager" /> : <Icon name={p.icon} size={Math.round(s * 0.66)} title={p.title} />}
    </span>
  )
}

/** A family piece: the printed icon (writer, officer, commander …) on a parchment disc ringed in the family's colour. */
export function PieceDisc(p: { state: GameState | null; owner: PlayerId | null; icon: string; size?: number; title?: string; class?: string; ghost?: boolean }) {
  const s = p.size ?? 36
  const col = p.owner === null ? 'var(--muted)' : playerColor(p.state, p.owner)
  return (
    <span class={`ak-piece ${p.ghost ? 'ghost' : ''} ${p.class ?? ''}`} style={{ width: `${s}px`, height: `${s}px`, '--pc': col }} title={p.title} role={p.title ? 'img' : undefined} aria-label={p.title}>
      <Icon name={p.icon} size={Math.round(s * 0.6)} title={p.title} />
    </span>
  )
}

/** The printed cartouche that names a phase / office on the board ribbon, at the head of a decision. */
export function Cartouche(p: { k: string; height?: number; label?: string }) {
  useManifestTick()
  if (!asset(p.k)) return null
  return (
    <span class="ak-cartouche" style={{ height: `${p.height ?? 56}px` }}>
      <Art k={p.k} height="100%" alt={p.label ?? ''} loading="eager" />
    </span>
  )
}

/** A key figure printed in small caps over a numeral ("Your cash / £8"). */
export const Figure = (p: { label: string; children: ComponentChildren; tone?: 'good' | 'bad' | 'warn'; class?: string }) => (
  <span class={`ak-fig ${p.tone ?? ''} ${p.class ?? ''}`}><span class="ak-fig-l">{p.label}</span><b>{p.children}</b></span>
)

/** An office card (real printed face, zoomable) beside a block of figures: the head of every Company Operation decision. */
export function OfficeHead(p: { office: string; title?: ComponentChildren; children?: ComponentChildren; width?: number }) {
  return (
    <div class="ak-ohead">
      <CardFace id={p.office} width={p.width ?? 92} label={typeof p.title === 'string' ? p.title : undefined} fallback={null} />
      <div class="ak-ohead-b">
        {p.title ? <h3>{p.title}</h3> : null}
        {p.children}
      </div>
    </div>
  )
}

/** A printed order oval: the order's £ value in a double plum ring (dashed and with a ½ when a firm already filled it; an anchor for a home port). */
export function OrderDisc(p: { value: number; half?: boolean; port?: boolean; size?: number; title?: string; class?: string }) {
  const s = p.size ?? 30
  return (
    <span class={`ak-order ${p.half ? 'half' : ''} ${p.class ?? ''}`} style={{ '--os': `${s}px` }} title={p.title} role="img" aria-label={`order worth £${p.value}${p.half ? ' (halved)' : ''}${p.port ? ', home port' : ''}`}>
      <b>£{p.value}</b>
      {p.half ? <i class="ak-order-h">½</i> : null}
      {p.port ? <Icon name="shipping" size={Math.round(s * 0.36)} class="ak-order-p" /> : null}
    </span>
  )
}

/** A manifest image at a fixed pixel width whose height is set from the real aspect ratio, so nothing shifts when it loads. */
export function Tok(p: Omit<ArtProps, 'width' | 'height'> & { width: number }) {
  useManifestTick()
  const a = asset(p.k)
  return <Art {...p} width={p.width} height={a ? Math.round((p.width * a.h) / a.w) : undefined} />
}
