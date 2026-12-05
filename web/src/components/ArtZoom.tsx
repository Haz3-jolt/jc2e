// Thin wrapper over the shared lightbox (ArtKit.openZoom): `<Zoomable k=... />` is a real-art thumbnail that opens the full-size viewer on click.
// Several keys make a small set of pages (front/back of the player aid) that the viewer pages through. Other components import this too.
import type { ComponentChildren } from 'preact'
import { asset } from '../lib/assets.js'
import { Art } from './Art.js'
import { openZoom } from './ArtKit.js'
import '../styles/marks.css'

export function Zoomable(p: { k: string | string[]; alt: string; width?: number; class?: string; caption?: string; fallback?: ComponentChildren }) {
  const keys = Array.isArray(p.k) ? p.k : [p.k]
  const a = asset(keys[0]!)
  const h = a && p.width ? Math.round((p.width * a.h) / a.w) : undefined
  return (
    <button
      type="button"
      class={`zoomable ${p.class ?? ''}`}
      aria-label={`View ${p.alt} full size`}
      title="Click to enlarge"
      onClick={() => openZoom(keys.map((k, i) => ({ k, caption: i === 0 ? (p.caption ?? p.alt) : undefined })))}
    >
      <Art k={keys[0]!} alt={p.alt} width={p.width} height={h} fallback={p.fallback} />
    </button>
  )
}
