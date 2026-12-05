// Real game art. Every component falls back gracefully (to `fallback`, or nothing) when an asset is missing, so the UI never breaks.
import type { ComponentChildren } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import { asset, assetPath, assetUrl, cardKey, manifestVersion, onManifest } from '../lib/assets.js'

/** Re-render when the manifest finishes loading. */
export function useManifestTick(): void {
  const [, set] = useState(0)
  const seen = manifestVersion()
  useEffect(() => {
    if (manifestVersion() !== seen) set((n) => n + 1) // the manifest arrived between this render and the subscription
    return onManifest(() => set((n) => n + 1))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
}

export interface ArtProps {
  /** manifest key, e.g. 'cards/law_calico_acts', 'tokens/ship_atlas_fresh', 'board/prize_2' */
  k: string
  alt?: string
  class?: string
  /** CSS width/height (numbers = px) — the aspect ratio of the real image is kept */
  width?: number | string
  height?: number | string
  fallback?: ComponentChildren
  onClick?: (e: MouseEvent) => void
  title?: string
  draggable?: boolean
  loading?: 'lazy' | 'eager'
}
export function Art(p: ArtProps) {
  useManifestTick()
  const a = asset(p.k)
  if (!a) return <>{p.fallback ?? null}</>
  return (
    <img
      class={`art ${p.class ?? ''}`}
      src={assetPath(a.file)}
      width={typeof p.width === 'number' ? p.width : undefined}
      height={typeof p.height === 'number' ? p.height : undefined}
      style={{ width: typeof p.width === 'string' ? p.width : undefined, height: typeof p.height === 'string' ? p.height : undefined, aspectRatio: a.w && a.h ? `${a.w} / ${a.h}` : undefined }}
      alt={p.alt ?? (typeof a.alt === 'string' ? a.alt : p.k)}
      title={p.title}
      onClick={p.onClick as never}
      draggable={p.draggable ?? false}
      loading={p.loading ?? 'eager'}
      decoding="async"
    />
  )
}

/** A card face by engine id (law_*, spouse_*, ent_*, bm_*, office ids as office_<id>, ship:Name, setup card ids) or 'back_<kind>'. */
export function CardArt(p: Omit<ArtProps, 'k'> & { id: string }) {
  const key = p.id.startsWith('back_') || p.id.includes('/') ? (p.id.includes('/') ? p.id : `cards/${p.id}`) : cardKey(p.id)
  return <Art {...p} k={key} />
}

/** Printed icon glyph by name (anchor, cog, top_hat, heart_shield, …: see ?assets=icons/). */
export function Icon(p: { name: string; size?: number; title?: string; fallback?: ComponentChildren; class?: string }) {
  const s = p.size ?? 18
  return <Art k={`icons/icon_${p.name}`} width={s} height={s} class={`icon ${p.class ?? ''}`} title={p.title} alt={p.title ?? p.name.replace(/_/g, ' ')} loading="eager" fallback={p.fallback ?? null} />
}

/** A coin image for a denomination (1, 2, 5, 10); `front` = effigy side. */
export function Coin(p: { value: number; size?: number; front?: boolean; class?: string }) {
  const v = [1, 2, 5, 10].reduce((best, d) => (Math.abs(d - p.value) < Math.abs(best - p.value) ? d : best), 1)
  const s = p.size ?? 22
  return <Art k={p.front ? `coins/coin_${v}_front` : `coins/coin_${v}_back`} width={s} height={s} class={`coin ${p.class ?? ''}`} alt={`£${v} coin`} loading="eager" />
}

/** A punch-out token by name: 'ship_atlas_fresh', 'control_bengal', 'loot_madras', 'regiment', 'trophy', 'alliance_sikhs', … (see ?assets=tokens/). */
export function Token(p: Omit<ArtProps, 'k'> & { name: string }) {
  return <Art {...p} k={p.name.includes('/') ? p.name : `tokens/${p.name}`} />
}
